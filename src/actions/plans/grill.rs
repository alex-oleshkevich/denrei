use std::collections::HashMap;
use std::ops::RangeInclusive;

use laravel::db;
use laravel::model::update;
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::validation::{Validate, invalid};
use serde::{Deserialize, Serialize};

use crate::actions::agent_sessions::{NewPrompt, send_prompt};
use crate::actions::members::lock_workspace;
use crate::actions::plans::facts::fact_rows;
use crate::actions::plans::replies::{Author, Origin, running_prompt};
use crate::actions::plans::write::{FactEntry, Names};
use crate::actions::plans::{find_plan, save_content};
use crate::actions::projects::ProjectScope;
use crate::models::{AgentSession, AnswerOption, Asked, FactKind, Plan, PlanItem};
use crate::rules::{NoHiddenCharacters, is_hidden};

const MAX_QUESTIONS: usize = 5;
const OPTION_COUNT: RangeInclusive<usize> = 2..=4;
// The question and its answer become one fact, which holds 1,000 characters.
pub(crate) const MAX_QUESTION_CHARS: usize = 500;
const MAX_FACT_CHARS: usize = 1000;
const MAX_LABEL_CHARS: usize = 100;
const MAX_HINT_CHARS: usize = 200;
const MODEL: &str = "plan_facts";
const CHANGED: &str = "The questions changed. Look at them again.";

/// How a person finishes a round.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum RoundEnd {
    /// With the answers as they are.
    Answered,
    /// Every question without an answer takes the recommended one.
    Recommended,
    /// The rest stays open, and the agent drafts now.
    Draft,
}

#[laravel::input]
#[validate(authenticated)]
pub struct AnswerInput {
    #[validate(required, max_length(480), NoHiddenCharacters)]
    pub answer: String,
    /// The question that the person saw.
    #[validate(required, max_length(500))]
    pub question: String,
}

#[laravel::input]
#[validate(authenticated)]
pub struct RoundEndInput {
    #[validate(required)]
    pub end: RoundEnd,
    /// The round that the person saw.
    pub questions: Vec<QuestionView>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Validate)]
pub struct QuestionView {
    plan_item_id: Uuid,
    question: String,
    options: Vec<AnswerOption>,
    recommended: usize,
    answer: Option<String>,
}

fn decision(question: &str, answer: &str) -> String {
    let separator = if question.ends_with('?') { " " } else { ": " };

    format!("{question}{separator}{answer}")
}

/// Nothing for a fact that says something else since: a person sends only what the agent asked.
fn question_of(row: &PlanItem) -> Option<QuestionView> {
    let (fact, asked) = (row.body.fact.as_ref()?, row.body.asked.as_ref()?);
    let is_unchanged = match &asked.answer {
        Some(answer) => fact.kind == FactKind::Decision && fact.text == decision(&asked.question, answer),
        None => fact.kind == FactKind::Question && fact.text == asked.question,
    };

    is_unchanged.then(|| QuestionView {
        plan_item_id: row.id,
        question: asked.question.clone(),
        options: asked.options.clone(),
        recommended: asked.recommended,
        answer: asked.answer.clone(),
    })
}

/// Without the spaces at the ends of its texts, which a request loses on its way.
fn trimmed(asked: &QuestionView) -> QuestionView {
    let trim = |text: &String| text.trim().to_owned();

    QuestionView {
        question: trim(&asked.question),
        options: asked
            .options
            .iter()
            .map(|option| AnswerOption {
                label: trim(&option.label),
                hint: option.hint.as_ref().map(trim),
            })
            .collect(),
        answer: asked.answer.as_ref().map(trim),
        ..asked.clone()
    }
}

async fn round_rows(plan: &Plan) -> laravel::Result<Vec<PlanItem>> {
    let mut rows = fact_rows(plan).await?;
    rows.retain(|row| row.deleted_at.is_none() && question_of(row).is_some());

    Ok(rows)
}

/// The questions that the agent waits for now.
pub async fn round_view(plan: &Plan) -> laravel::Result<Vec<QuestionView>> {
    Ok(round_rows(plan).await?.iter().filter_map(question_of).collect())
}

pub(crate) fn is_line(text: &str, max_chars: usize) -> bool {
    !text.trim().is_empty() && text.chars().count() <= max_chars && !text.chars().any(is_hidden)
}

/// A person sends the round as their own message, so nothing outside the plan's chat may put words in it.
pub async fn ensure_answers_chat(author: &Author, plan_id: Uuid) -> laravel::Result<()> {
    if let Origin::Prompt { session_plan_id, .. } = author.origin
        && session_plan_id != Some(plan_id)
    {
        invalid!(options => "Use question_ask for plans outside this chat.");
    }
    if running_prompt(author, plan_id).await?.is_none() {
        invalid!(options => "Only the agent in the plan's chat can ask questions with options.");
    }

    Ok(())
}

pub(crate) fn ensure_valid(options: &[AnswerOption], recommended: Option<usize>) -> laravel::Result<usize> {
    let is_valid = |option: &AnswerOption| {
        is_line(&option.label, MAX_LABEL_CHARS) && option.hint.as_ref().is_none_or(|hint| is_line(hint, MAX_HINT_CHARS))
    };
    if !OPTION_COUNT.contains(&options.len()) || !options.iter().all(is_valid) {
        invalid!(options => "Give 2 to 4 options, each with a label of at most 100 characters and a hint of at most 200.");
    }
    let Some(recommended) = recommended.filter(|index| *index < options.len()) else {
        invalid!(recommended => "Say which option you recommend, counted from 0.");
    };

    Ok(recommended)
}

/// The questions with options of one call are a round and replace the round before it, whose questions stay open facts.
/// `rows` are the fact rows of the plan, and stay what the database has.
pub(super) async fn ask_round(names: &Names, entries: &[FactEntry], rows: &mut [PlanItem]) -> laravel::Result<()> {
    let mut asked = HashMap::new();
    for entry in entries.iter().filter(|entry| !entry.remove.unwrap_or_default()) {
        if let Some(options) = &entry.options {
            let recommended = ensure_valid(options, entry.recommended)?;
            asked.insert(names.id(&entry.id)?, (options, recommended));
        }
    }
    if asked.is_empty() {
        return Ok(());
    }
    if asked.len() > MAX_QUESTIONS {
        invalid!(facts => "Ask at most five questions with options at once.");
    }

    let is_correction = asked
        .keys()
        .all(|item_id| rows.iter().any(|row| row.id == *item_id && row.body.asked.is_some()));
    // The trashed ones too, or a question that comes back would join this round.
    for row in rows.iter_mut() {
        let next = asked.remove(&row.id);
        if next.is_none() && (is_correction || row.body.asked.is_none()) {
            continue;
        }
        let mut body = row.body.clone();
        body.0.asked = match (next, &row.body.fact) {
            (None, _) => None,
            (Some((options, recommended)), Some(fact))
                if fact.kind == FactKind::Question && fact.text.chars().count() <= MAX_QUESTION_CHARS =>
            {
                Some(Asked {
                    question: fact.text.clone(),
                    options: options.clone(),
                    recommended,
                    answer: None,
                })
            }
            _ => invalid!(options => "Only a question of at most 500 characters has options."),
        };
        update!(row { body }).await?;
    }

    Ok(())
}

async fn set_answer(row: &mut PlanItem, question: &str, answer: &str) -> laravel::Result<()> {
    let text = decision(question, answer);
    if text.chars().count() > MAX_FACT_CHARS {
        invalid!(answer => "The question and its answer are too long for one fact.");
    }
    let mut body = row.body.clone();
    if let (Some(fact), Some(asked)) = (&mut body.0.fact, &mut body.0.asked) {
        fact.kind = FactKind::Decision;
        fact.text = text;
        asked.answer = Some(answer.to_owned());
    }
    update!(row { body }).await?;

    Ok(())
}

pub async fn answer_question(
    workspace_id: Uuid,
    plan_id: Uuid,
    item_id: Uuid,
    input: &AnswerInput,
) -> laravel::Result<Vec<QuestionView>> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, &ProjectScope::All, false).await?;
        let mut rows = round_rows(&plan).await?;
        let (row, asked) = rows
            .iter_mut()
            .find(|row| row.id == item_id)
            .and_then(|row| question_of(row).map(|asked| (row, asked)))
            .filter(|(_, asked)| asked.question.trim() == input.question.trim())
            .ok_or_else(|| laravel::abort_with(409, CHANGED))?;
        set_answer(row, &asked.question, &input.answer).await?;
        save_content(tx, &mut plan, MODEL).await?;

        round_view(&plan).await
    })
    .await
}

fn message_of(round: &[QuestionView], end: RoundEnd) -> String {
    let answered: Vec<String> = round
        .iter()
        .filter_map(|asked| Some(format!("- {}", decision(&asked.question, asked.answer.as_ref()?))))
        .collect();
    let open: Vec<String> = round
        .iter()
        .filter(|asked| asked.answer.is_none())
        .map(|asked| format!("- {}", asked.question))
        .collect();

    let mut parts = Vec::new();
    if !answered.is_empty() {
        parts.push(format!("My answers:\n{}", answered.join("\n")));
    }
    if !open.is_empty() {
        parts.push(format!("Still open:\n{}", open.join("\n")));
    }
    if end == RoundEnd::Draft {
        parts.push("That is enough. Draft the plan now.".to_owned());
    }

    parts.join("\n\n")
}

/// Sends the round to the agent as one message of the person. A second press finds no round and sends nothing.
pub async fn end_round(workspace_id: Uuid, user_id: Uuid, plan_id: Uuid, input: &RoundEndInput) -> laravel::Result<()> {
    let end = input.end;

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, &ProjectScope::All, false).await?;
        let mut rows = round_rows(&plan).await?;
        if rows.is_empty() {
            return Ok(());
        }
        let waiting: Vec<QuestionView> = rows.iter().filter_map(question_of).collect();
        if !waiting.iter().map(trimmed).eq(input.questions.iter().map(trimmed)) {
            return Err(laravel::abort_with(409, CHANGED));
        }
        let session = AgentSession::first_where(
            AgentSession::workspace_id.eq(workspace_id)
                & AgentSession::plan_id.eq(plan.id)
                & AgentSession::closed_at.is_null(),
        )
        .await?
        .ok_or_else(|| laravel::abort_with(409, "Start a chat to send your answers."))?;

        for row in &mut rows {
            let Some(asked) = question_of(row).filter(|asked| asked.answer.is_none()) else {
                continue;
            };
            if end == RoundEnd::Recommended
                && let Some(option) = asked.options.get(asked.recommended)
            {
                set_answer(row, &asked.question, &option.label).await?;
            }
        }
        let round: Vec<QuestionView> = rows.iter().filter_map(question_of).collect();
        for mut row in rows {
            let mut body = row.body.clone();
            body.0.asked = None;
            update!(row { body }).await?;
        }
        save_content(tx, &mut plan, MODEL).await?;
        let text = message_of(&round, end);
        send_prompt(workspace_id, session.id, user_id, NewPrompt::queued(&text)).await?;

        Ok(())
    })
    .await
}
