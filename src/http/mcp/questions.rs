use rmcp::handler::server::wrapper::Parameters;
use rmcp::{schemars, tool, tool_router};
use serde::Deserialize;
use serde_json::json;

use super::{Caller, Denrei, ToolResult, parse_optional_id, reply};
use crate::actions::session_questions::ask_question;
use crate::models::AnswerOption;

#[derive(Deserialize, schemars::JsonSchema)]
struct QuestionAskParams {
    /// One line, at most 500 characters.
    question: String,
    /// 2 to 4 answers to choose from. Omit it for an open question.
    #[serde(default)]
    options: Vec<AnswerOption>,
    /// Let the person choose more than one option.
    #[serde(default)]
    multi_select: bool,
    /// Required with options: the one you recommend, counted from 0.
    recommended: Option<usize>,
    /// Your session id, the one in the path of your working folder. Needed when you have several running sessions.
    session: Option<String>,
}

#[tool_router(router = question_router, vis = "pub(super)")]
impl Denrei {
    #[tool(
        description = "Ask the person who started this session one question. End your turn right after: the answer \
                       arrives as your next message. Ask only what you cannot decide from the work itself."
    )]
    async fn question_ask(&self, Parameters(params): Parameters<QuestionAskParams>, caller: Caller) -> ToolResult {
        let session_id = parse_optional_id("session", params.session.as_deref())?;
        ask_question(
            &caller.author(),
            session_id,
            &params.question,
            params.options,
            params.recommended,
            params.multi_select,
        )
        .await?;

        reply(json!({ "asked": true, "next": "End your turn now. The answer arrives as your next message." }))
    }
}
