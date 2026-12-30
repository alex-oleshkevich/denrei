use std::collections::HashMap;
use std::ops::RangeInclusive;

use laravel::db;
use laravel::model::update;
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::validation::invalid;
use serde::{Deserialize, Serialize};

use crate::actions::agent_sessions::{SendMode, send_prompt};
use crate::actions::members::lock_workspace;
use crate::actions::plans::write::{FactEntry, Names};
use crate::actions::plans::{find_plan, save_content};
use crate::actions::projects::ProjectScope;
use crate::models::{AgentSession, AnswerOption, Answered, Asked, FactKind, Plan, PlanItem, PlanItemKind};
use crate::rules::{NoHiddenCharacters, is_hidden};

const MAX_QUESTIONS: usize = 5;
const OPTION_COUNT: RangeInclusive<usize> = 2..=4;
// The question and its answer become one fact, which holds 1,000 characters.
const MAX_QUESTION_CHARS: usize = 500;
const MAX_FACT_CHARS: usize = 1000;
const MAX_LABEL_CHARS: usize = 100;
const MAX_HINT_CHARS: usize = 200;
const MODEL: &str = "plan_facts";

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
}

#[laravel::input]
#[validate(authenticated)]
pub struct RoundEndInput {
    #[validate(required)]
    pub end: RoundEnd,
}

#[derive(Serialize)]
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

/// Nothing for a fact that a person has rewritten by hand since.
fn question_of(row: &PlanItem) -> Option<QuestionView> {
    let (fact, asked) = (row.body.fact.as_ref()?, row.body.asked.as_ref()?);
    let question = match &asked.answered {
        Some(Answered { question, answer }) => {
            (fact.kind == FactKind::Decision && fact.text == decision(question, answer)).then_some(question)
        }
        None => (fact.kind == FactKind::Question).then_some(&fact.text),
    }?;

    Some(QuestionView {
        plan_item_id: row.id,
        question: question.clone(),
        options: asked.options.clone(),
        recommended: asked.recommended,
        answer: asked.answered.as_ref().map(|answered| answered.answer.clone()),
    })
}

async fn live_facts(plan: &Plan) -> laravel::Result<Vec<PlanItem>> {
    PlanItem::query()
        .filter(
            PlanItem::workspace_id.eq(plan.workspace_id)
                & PlanItem::plan_id.eq(plan.id)
                & PlanItem::kind.eq(PlanItemKind::Fact)
                & PlanItem::deleted_at.is_null(),
        )
        .order_by(PlanItem::created_at.asc())
        .order_by(PlanItem::id.asc())
        .get()
        .await
}

/// The questions that the agent waits for now.
pub async fn round_view(plan: &Plan) -> laravel::Result<Vec<QuestionView>> {
    Ok(live_facts(plan).await?.iter().filter_map(question_of).collect())
}

fn is_line(text: &str, max_chars: usize) -> bool {
    !text.trim().is_empty() && text.chars().count() <= max_chars && !text.chars().any(is_hidden)
}

fn checked(options: &[AnswerOption], recommended: Option<usize>) -> laravel::Result<Asked> {
    let is_valid = |option: &AnswerOption| {
        is_line(&option.label, MAX_LABEL_CHARS) && option.hint.as_ref().is_none_or(|hint| is_line(hint, MAX_HINT_CHARS))
    };
    if !OPTION_COUNT.contains(&options.len()) || !options.iter().all(is_valid) {
        invalid!(options => "Give 2 to 4 options, each with a label of at most 100 characters and a hint of at most 200.");
    }
    let Some(recommended) = recommended.filter(|index| *index < options.len()) else {
        invalid!(recommended => "Say which option you recommend, counted from 0.");
    };

    Ok(Asked {
        options: options.to_vec(),
        recommended,
        answered: None,
    })
}

/// The questions with options of one call are a round and replace the round before it, whose questions stay open facts.
pub(super) async fn ask_round(plan: &Plan, names: &Names, entries: &[FactEntry]) -> laravel::Result<()> {
    let mut asked = HashMap::new();
    for entry in entries.iter().filter(|entry| !entry.remove.unwrap_or_default()) {
        if let Some(options) = &entry.options {
            asked.insert(names.id(&entry.id)?, checked(options, entry.recommended)?);
        }
    }
    if asked.is_empty() {
        return Ok(());
    }
    if asked.len() > MAX_QUESTIONS {
        invalid!(facts => "Ask at most five questions with options at once.");
    }

    let rows = live_facts(plan).await?;
    let is_correction = asked
        .keys()
        .all(|item_id| rows.iter().any(|row| row.id == *item_id && row.body.asked.is_some()));
    for mut row in rows {
        let next = asked.remove(&row.id);
        let is_question = row
            .body
            .fact
            .as_ref()
            .is_some_and(|fact| fact.kind == FactKind::Question && fact.text.chars().count() <= MAX_QUESTION_CHARS);
        if next.is_some() && !is_question {
            invalid!(options => "Only a question of at most 500 characters has options.");
        }
        if next.is_none() && (is_correction || row.body.asked.is_none()) {
            continue;
        }
        let mut body = row.body.clone();
        body.0.asked = next;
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
        asked.answered = Some(Answered {
            question: question.to_owned(),
            answer: answer.to_owned(),
        });
    }
    update!(row { body }).await?;

    Ok(())
}

pub async fn answer_question(
    workspace_id: Uuid,
    plan_id: Uuid,
    item_id: Uuid,
    answer: &str,
    scope: &ProjectScope,
) -> laravel::Result<Vec<QuestionView>> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, scope, false).await?;
        let mut rows = live_facts(&plan).await?;
        let (row, asked) = rows
            .iter_mut()
            .find(|row| row.id == item_id)
            .and_then(|row| question_of(row).map(|asked| (row, asked)))
            .ok_or_else(|| laravel::abort(404))?;
        set_answer(row, &asked.question, answer).await?;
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
pub async fn end_round(workspace_id: Uuid, user_id: Uuid, plan_id: Uuid, end: RoundEnd) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, &ProjectScope::All, false).await?;
        let mut rows = live_facts(&plan).await?;
        rows.retain(|row| question_of(row).is_some());
        if rows.is_empty() {
            return Ok(());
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
        send_prompt(workspace_id, session.id, user_id, &text, &[], &[], SendMode::Queue).await?;

        Ok(())
    })
    .await
}
