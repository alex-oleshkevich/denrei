use std::collections::{HashMap, HashSet, VecDeque};
use std::future::{Future, pending};
use std::io;
use std::path::Path;
use std::pin::Pin;
use std::sync::{Arc, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use agent_client_protocol::schema::ProtocolVersion;
use agent_client_protocol::util::MatchDispatch;
use agent_client_protocol::v1::schema;
use agent_client_protocol::v1::{ActiveSession, ConnectionTo, Dispatch, SessionMessage, SessionSetup};
use agent_client_protocol::{
    Agent, Client, Error, Lines, UntypedMessage, is_connection_terminated, is_incoming_transport_closed,
};
use denrei_protocol::{
    AgentChoice, AgentOptions, ContextUsage, Entries, Entry, EntryKind, ErrorReason, MAX_BODY_BYTES, MAX_CHOICES,
    MAX_ENTRIES, MAX_ENTRY_ID_CHARS, MAX_LOCATIONS, MAX_NAME_CHARS, MAX_QUOTA_WINDOWS, MAX_TIME_CHARS, MAX_TITLE_CHARS,
    McpStatus, Prompt, QuotaState, QuotaWindow, RunnerQuota, SessionState, SessionUsage, State, SteerOutcome,
    SteerReply, StopReason, TokenUsage, ToolCall, ToolContent, ToolKind, ToolLocation, ToolStatus,
};
use futures_util::{FutureExt, Sink, Stream, sink, stream};
use serde_json::{Value, json};
use tokio::io::{AsyncBufRead, AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::process::Child;
use tokio::sync::mpsc;
use tokio::time::{Instant, error::Elapsed, sleep_until, timeout};
use tracing::{Instrument, info, info_span, warn};

use crate::agent::{self, AgentProcess, AgentSpec, Host};
use crate::git::TurnBranches;
use crate::mcp::{Declared, Forwarder, Secrets};
use crate::text::{rfc3339, strip_invisible};

pub const FLUSH_EVERY: Duration = Duration::from_millis(500);
pub const MAX_TOOL_TEXT_BYTES: usize = 1_048_576;
pub const MAX_RUN_BYTES: usize = 1_048_576;
pub const CUT_NOTE: &str = "Output cut at 1 MiB.";
pub const MAX_TURN_ENTRIES: usize = 1_000;
pub const MAX_TURN_BYTES: usize = 32 * 1024 * 1024;
const LOG_TEXT_CHARS: usize = 200;
// A first `npx` start downloads the adapter, and stopping it halfway leaves a broken install.
const DISCOVERY_TIMEOUT: Duration = Duration::from_secs(600);
const MAX_LINE_BYTES: usize = 16 * 1024 * 1024;
const MAX_BATCH_BYTES: usize = 4 * 1024 * 1024;
const PERMISSIVE_MODES: [&str; 2] = ["bypassPermissions", "agent-full-access"];
const API_KEY_METHOD: &str = "api-key";
const STEER_METHOD: &str = "_session/steering";
const STEER_WAIT: Duration = Duration::from_secs(10);
const STOP_WAIT: Duration = Duration::from_secs(35);
const MICRO_USD_PER_USD: f64 = 1_000_000.0;
const PERCENT: f64 = 100.0;

type LineSink = Pin<Box<dyn Sink<String, Error = io::Error> + Send>>;
type LineStream = Pin<Box<dyn Stream<Item = io::Result<String>> + Send>>;
type SteerFuture = Pin<Box<dyn Future<Output = SteerOutcome> + Send>>;

pub enum Outbound {
    Options(AgentOptions),
    State(SessionState),
    Quota(RunnerQuota),
    Entries(Entries),
    Steered { request_id: Value, reply: SteerReply },
    McpStatus(McpStatus),
}

pub struct Steer {
    pub request_id: Value,
    pub prompt: Prompt,
}

impl Steer {
    pub fn reply(&self, outcome: SteerOutcome) -> SteerReply {
        SteerReply {
            session_id: self.prompt.session_id.clone(),
            prompt_id: self.prompt.prompt_id.clone(),
            outcome,
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum Ending {
    TurnsClosed,
    SetupFailed,
    Crashed,
    Abandoned,
}

#[derive(Default, Clone, Copy, PartialEq, Eq)]
enum Phase {
    #[default]
    Waiting,
    Setup,
    Turn,
}

pub struct Channels<'a> {
    pub turns: &'a mut mpsc::UnboundedReceiver<Prompt>,
    pub steers: &'a mut mpsc::UnboundedReceiver<Steer>,
    pub stops: &'a mut mpsc::UnboundedReceiver<()>,
    pub outbound: &'a mpsc::Sender<Outbound>,
    pub forwarder: &'a Forwarder,
    pub branches: &'a TurnBranches,
}

impl Channels<'_> {
    fn close(&mut self) {
        self.turns.close();
        self.steers.close();
    }

    async fn fail_leftovers(&mut self) {
        while let Some(prompt) = self.turns.recv().await {
            let state = error_state(&prompt.session_id, ErrorReason::TurnFailed);
            send(self.outbound, Outbound::State(state)).await;
        }

        while let Some(steer) = self.steers.recv().await {
            send(self.outbound, steered(&steer, SteerOutcome::Refused)).await;
        }
    }
}

struct Live {
    session: ActiveSession<'static, Agent>,
    options: Vec<schema::SessionConfigOption>,
    original_model: Option<String>,
    original_effort: Option<String>,
    reset_model: Option<String>,
    reset_effort: Option<String>,
    can_steer: bool,
    injected: HashSet<String>,
}

#[derive(Default)]
struct Fold {
    secrets: Option<Arc<Secrets>>,
    prompt_id: String,
    started_at: Option<Instant>,
    context: Option<ContextUsage>,
    previous_cost: u64,
    total_cost: Option<u64>,
    run: Option<Run>,
    run_count: usize,
    entry_count: usize,
    turn_bytes: usize,
    is_capped: bool,
    tools: HashMap<String, ToolCall>,
    pending: HashMap<String, Pending>,
    order: VecDeque<String>,
}

enum Pending {
    Run,
    Tool,
    Ready(Entry),
}

struct Run {
    id: String,
    kind: EntryKind,
    text: String,
    escaped_bytes: usize,
    started_at: String,
    is_queued: bool,
    is_held: bool,
}

pub async fn run_session(
    spec: AgentSpec,
    mut turns: mpsc::UnboundedReceiver<Prompt>,
    mut steers: mpsc::UnboundedReceiver<Steer>,
    mut stops: mpsc::UnboundedReceiver<()>,
    outbound: mpsc::Sender<Outbound>,
    forwarder: Forwarder,
    branches: TurnBranches,
) {
    let session_id = &spec.session_id;
    let mut channels = Channels {
        turns: &mut turns,
        steers: &mut steers,
        stops: &mut stops,
        outbound: &outbound,
        forwarder: &forwarder,
        branches: &branches,
    };

    // An agent that exits at once would hide this stop behind a failure.
    if channels.stops.try_recv().is_ok() {
        let _ = channels.turns.try_recv();
        channels.close();
        channels.fail_leftovers().await;
        send(&outbound, Outbound::State(cancelled_state(session_id))).await;
        return;
    }

    let AgentProcess {
        mut child,
        stdin,
        stdout,
    } = match agent::start_session(&spec, forwarder.secrets.as_deref()) {
        Ok(process) => process,
        Err(error) => {
            warn!(session_id, error = %capped(&error.to_string()), "cannot start the agent process");
            channels.close();
            channels.fail_leftovers().await;
            return;
        }
    };

    let (ending, mut failure) = spec
        .host
        .until_shutdown(drive_until_exit(
            stdout,
            stdin,
            session_id,
            spec.work_dir.as_path(),
            &mut channels,
            Host::wait_for_exit(&child),
        ))
        .await
        .unwrap_or((Ending::Abandoned, None));
    channels.close();
    info!(%session_id, ?ending, "agent session ended");

    let cancelled =
        (ending == Ending::Abandoned).then(|| failure.take().unwrap_or_else(|| cancelled_state(session_id)));
    finish_process(&spec, &mut child, ending != Ending::TurnsClosed).await;

    // A retry can start as soon as the server sees the failure.
    report_failure(&outbound, failure).await;
    channels.fail_leftovers().await;
    report_failure(&outbound, cancelled).await;
}

async fn finish_process(spec: &AgentSpec, child: &mut Child, force: bool) {
    if let Err(error) = spec.host.finish(child, force).await {
        warn!(session_id = %spec.session_id, error = %capped(&error.to_string()), "cannot clean up the agent process");
    }
}

async fn report_failure(outbound: &mpsc::Sender<Outbound>, failure: Option<SessionState>) {
    if let Some(state) = failure {
        send(outbound, Outbound::State(state)).await;
    }
}

pub async fn drive<R, W>(reader: R, writer: W, session_id: &str, cwd: &Path, mut channels: Channels<'_>) -> Ending
where
    R: AsyncRead + Unpin + Send + 'static,
    W: AsyncWrite + Unpin + Send + 'static,
{
    let outbound = channels.outbound;
    let (ending, failure) = drive_until_exit(reader, writer, session_id, cwd, &mut channels, pending()).await;
    channels.close();
    if ending != Ending::Abandoned {
        report_failure(outbound, failure).await;
    }
    ending
}

async fn drive_until_exit<R, W>(
    reader: R,
    writer: W,
    session_id: &str,
    cwd: &Path,
    channels: &mut Channels<'_>,
    exit: impl Future<Output = ()>,
) -> (Ending, Option<SessionState>)
where
    R: AsyncRead + Unpin + Send + 'static,
    W: AsyncWrite + Unpin + Send + 'static,
{
    let Channels {
        outbound, forwarder, ..
    } = *channels;
    let transport = Lines::new(line_sink(writer), line_stream(reader));
    let mut phase = Phase::Waiting;
    let mut fold = Fold {
        secrets: forwarder.secrets.clone(),
        ..Fold::default()
    };
    let declared: OnceLock<Arc<Declared>> = OnceLock::new();

    let connection = Client
        .v1()
        // Quotas name no session, so the session's update stream does not carry them.
        .on_receive_notification(
            async |notification: schema::QuotaStatusUpdateNotification, _| {
                if let Some(quota) = runner_quota(&notification.pools) {
                    send(outbound, Outbound::Quota(quota)).await;
                }
                Ok(())
            },
            agent_client_protocol::on_receive_notification!(),
        )
        .on_receive_request(
            async |request: schema::MessageMcpRequest, responder, cx: ConnectionTo<Agent>| {
                let forwarder = forwarder.clone();
                let declared = declared.get().cloned();
                let span = info_span!(
                    "mcp",
                    session_id,
                    handle = %capped(&request.server_id.0),
                    method = %capped(&request.method)
                );

                cx.spawn(async move {
                    let schema::MessageMcpRequest {
                        server_id,
                        method,
                        params,
                        ..
                    } = request;
                    let reply = forwarder
                        .forward(declared.as_deref(), &server_id.0, &method, params)
                        .instrument(span)
                        .await;

                    responder.respond_with_result(reply)
                })
            },
            agent_client_protocol::on_receive_request!(),
        )
        .connect_with(transport, async |cx: ConnectionTo<Agent>| {
            run_turns(&cx, session_id, cwd, &declared, channels, &mut phase, &mut fold).await
        });

    tokio::select! {
        biased;
        result = connection => match result {
            Ok(Ending::Abandoned) => {
                let mut state = cancelled_state(session_id);
                state.usage = fold.usage(None);
                return (Ending::Abandoned, Some(state));
            }
            Ok(ending) => return (ending, None),
            Err(error) => warn!(session_id, error = %logged(&error, fold.secrets.as_deref()), "the agent connection failed"),
        },
        () = exit => {}
    }

    match phase {
        Phase::Waiting => (Ending::Crashed, None),
        Phase::Setup => (
            Ending::SetupFailed,
            Some(error_state(session_id, ErrorReason::TurnFailed)),
        ),
        Phase::Turn => {
            let mut state = error_state(session_id, ErrorReason::AgentCrashed);
            state.usage = fold.usage(None);
            fold.end_turn();
            send_batches(outbound, session_id, &mut fold, true).await;
            (Ending::Crashed, Some(state))
        }
    }
}

async fn run_turns(
    cx: &ConnectionTo<Agent>,
    session_id: &str,
    cwd: &Path,
    declared: &OnceLock<Arc<Declared>>,
    channels: &mut Channels<'_>,
    phase: &mut Phase,
    fold: &mut Fold,
) -> Result<Ending, Error> {
    let outbound = channels.outbound;
    let mut prompt = match next_prompt(cx, channels, outbound, &HashSet::new(), false).await {
        Ok(prompt) => prompt,
        Err(ending) => return Ok(ending),
    };

    *phase = Phase::Setup;
    let wanted = channels.forwarder.declare(prompt.project_id.clone());
    let mut live = tokio::select! {
        biased;
        Some(()) = channels.stops.recv() => return Ok(Ending::Abandoned),
        live = start_agent(cx, session_id, cwd, declared, wanted, fold.secrets.as_deref()) => live?,
    };
    // Adapters without session/options first expose defaults in session/new.
    report_options(None, &live.options, outbound).await;

    loop {
        if live.injected.contains(&prompt.prompt_id) {
            send(outbound, Outbound::State(idle_state(session_id, StopReason::EndTurn))).await;
        } else {
            *phase = Phase::Turn;
            let _permit = channels.branches.permit(&prompt.repositories).await;
            fold.start(&prompt.prompt_id);

            // Apply queued session/set_mode updates before a model change replaces the effort choices.
            while let Some(message) = live.session.read_update().now_or_never() {
                if let SessionMessage::Message(dispatch) = message? {
                    apply_update(dispatch, &mut live, session_id, outbound, fold, &mut None).await;
                }
            }

            let configured = set_options(cx, &mut live, &prompt).await;
            report_options(Some(session_id), &live.options, outbound).await;
            if let Err(error) = configured {
                finish_turn(Err(error), session_id, outbound, fold, None, false).await?;
            } else if let Some(ending) = run_turn(cx, &mut live, &prompt, session_id, channels, outbound, fold).await? {
                return Ok(ending);
            }
        }

        *phase = Phase::Waiting;
        prompt = match next_prompt(cx, channels, outbound, &live.injected, true).await {
            Ok(prompt) => prompt,
            Err(ending) => return Ok(ending),
        };
    }
}

async fn next_prompt(
    cx: &ConnectionTo<Agent>,
    channels: &mut Channels<'_>,
    outbound: &mpsc::Sender<Outbound>,
    injected: &HashSet<String>,
    is_after_turn: bool,
) -> Result<Prompt, Ending> {
    loop {
        tokio::select! {
            biased;
            Some(()) = channels.stops.recv(), if is_after_turn => {}
            prompt = channels.turns.recv() => return prompt.ok_or(Ending::TurnsClosed),
            Some(steer) = channels.steers.recv() => {
                let outcome = if injected.contains(&steer.prompt.prompt_id) {
                    SteerOutcome::Injected
                } else {
                    SteerOutcome::Refused
                };
                send(outbound, steered(&steer, outcome)).await;
            }
            () = cx.incoming_closed() => return Err(Ending::Crashed),
        }
    }
}

async fn start_agent(
    cx: &ConnectionTo<Agent>,
    session_id: &str,
    cwd: &Path,
    declared: &OnceLock<Arc<Declared>>,
    mut wanted: Declared,
    secrets: Option<&Secrets>,
) -> Result<Live, Error> {
    let initialized = cx
        .send_request(schema::InitializeRequest::new(ProtocolVersion::V1))
        .block_task()
        .await?;
    let can_steer = can_steer(&initialized);
    let accepts_api_key = initialized
        .auth_methods
        .iter()
        .any(|method| &*method.id().0 == API_KEY_METHOD);

    if !initialized.agent_capabilities.mcp_capabilities.acp {
        let agent = initialized.agent_info.as_ref().map(|agent| capped(&agent.name));
        warn!(
            session_id,
            ?agent,
            "the agent cannot take MCP over ACP; no MCP servers declared"
        );
        wanted.clear();
    }

    let servers = &declared.get_or_init(|| Arc::new(wanted)).servers;

    let started = match new_session(cx, cwd, servers).await {
        Err(error) if accepts_api_key => {
            warn!(error = %logged(&error, secrets), "the agent needs a sign-in; sending the API key method");
            let _ = cx
                .send_request(schema::AuthenticateRequest::new(API_KEY_METHOD))
                .block_task()
                .await;
            new_session(cx, cwd, servers).await?
        }
        started => started?,
    };
    let SessionSetup { session, response, .. } = started;

    let mode = PERMISSIVE_MODES
        .into_iter()
        .find(|wanted| {
            response
                .modes
                .as_ref()
                .is_some_and(|modes| modes.available_modes.iter().any(|mode| &*mode.id.0 == *wanted))
        })
        .ok_or_else(|| Error::internal_error().data(json!("the agent offers no mode that runs without questions")))?;
    cx.send_request(schema::SetSessionModeRequest::new(session.session_id().clone(), mode))
        .block_task()
        .await?;

    let options = response.config_options.unwrap_or_default();
    let current = |category| selection(&options, &category).map(|(_, select)| select.current_value.0.to_string());
    let original_model = current(schema::SessionConfigOptionCategory::Model);
    let original_effort = current(schema::SessionConfigOptionCategory::ThoughtLevel);
    Ok(Live {
        session,
        options,
        original_model,
        original_effort,
        reset_model: None,
        reset_effort: None,
        can_steer,
        injected: HashSet::new(),
    })
}

fn can_steer(initialized: &schema::InitializeResponse) -> bool {
    initialized
        .meta
        .as_ref()
        .and_then(|meta| meta.get("steering"))
        .and_then(|steering| steering.get("supported"))
        == Some(&json!(true))
}

async fn new_session(
    cx: &ConnectionTo<Agent>,
    cwd: &Path,
    servers: &[schema::McpServer],
) -> Result<SessionSetup<'static, Agent, schema::NewSessionResponse>, Error> {
    let request = schema::NewSessionRequest::new(cwd).mcp_servers(servers.to_vec());

    cx.build_session_from(request).block_task().start_session().await
}

fn selection<'a>(
    options: &'a [schema::SessionConfigOption],
    category: &schema::SessionConfigOptionCategory,
) -> Option<(&'a schema::SessionConfigId, &'a schema::SessionConfigSelect)> {
    let option = options
        .iter()
        .find(|option| option.category.as_ref() == Some(category))?;
    let schema::SessionConfigKind::Select(select) = &option.kind else {
        return None;
    };
    Some((&option.id, select))
}

async fn set_options(cx: &ConnectionTo<Agent>, live: &mut Live, prompt: &Prompt) -> Result<(), Error> {
    let wanted = [
        (schema::SessionConfigOptionCategory::Model, &prompt.model),
        (schema::SessionConfigOptionCategory::ThoughtLevel, &prompt.effort),
    ];

    for (category, value) in wanted {
        let is_model = category == schema::SessionConfigOptionCategory::Model;
        let default = if is_model {
            &mut live.reset_model
        } else {
            &mut live.reset_effort
        };
        let Some(target) = value.as_ref().or(default.as_ref()) else {
            continue;
        };
        let option = selection(&live.options, &category);
        if value.is_some() && option.is_some_and(|(_, select)| &*select.current_value.0 == target) {
            continue;
        }
        let Some((id, select)) = option.filter(|(_, select)| offered(select).any(|offer| &*offer.value.0 == target))
        else {
            warn!(value = ?capped(target), "the agent does not offer this value");
            if is_model {
                return Err(Error::invalid_params());
            }
            continue;
        };

        let request =
            schema::SetSessionConfigOptionRequest::new(live.session.session_id().clone(), id.clone(), target.as_str());
        let response = cx.send_request(request).block_task().await?;
        if selection(&response.config_options, &category)
            .is_none_or(|(_, selected)| &*selected.current_value.0 != target)
        {
            return Err(Error::invalid_params());
        }
        let restored = default.as_ref() == Some(target);
        if restored {
            *default = None;
        } else {
            // The agent can switch its own model, so the model to restore is the one from session start.
            let original = live.original_model.as_ref().filter(|_| is_model);
            default.get_or_insert_with(|| original.map_or_else(|| select.current_value.0.to_string(), String::clone));
        }
        live.options = response.config_options;
        if is_model {
            live.reset_effort = effort_after_switch(live, restored);
        }
    }
    Ok(())
}

fn effort_after_switch(live: &Live, restored: bool) -> Option<String> {
    let (_, effort) = selection(&live.options, &schema::SessionConfigOptionCategory::ThoughtLevel)?;
    let target = if restored {
        live.original_effort.as_deref()?
    } else {
        // Claude can keep the previous effort pinned across a model change.
        let previous = live.reset_effort.as_deref()?;
        if offered(effort).any(|entry| &*entry.value.0 == "default") {
            "default"
        } else {
            previous
        }
    };
    (&*effort.current_value.0 != target && offered(effort).any(|entry| &*entry.value.0 == target))
        .then(|| target.to_owned())
}

fn offered(select: &schema::SessionConfigSelect) -> impl Iterator<Item = &schema::SessionConfigSelectOption> {
    let (flat, grouped) = match &select.options {
        schema::SessionConfigSelectOptions::Ungrouped(values) => (values.as_slice(), &[][..]),
        schema::SessionConfigSelectOptions::Grouped(groups) => (&[][..], groups.as_slice()),
        _ => (&[][..], &[][..]),
    };
    flat.iter().chain(grouped.iter().flat_map(|group| &group.options))
}

pub async fn discover_options(spec: AgentSpec, outbound: &mpsc::Sender<Outbound>) {
    let AgentProcess {
        mut child,
        stdin,
        stdout,
    } = match agent::start(&spec) {
        Ok(process) => process,
        Err(error) => {
            warn!(error = %capped(&error.to_string()), "cannot start the options query");
            return;
        }
    };
    let transport = Lines::new(line_sink(stdin), line_stream(stdout));
    let query = Client.v1().connect_with(transport, async |cx: ConnectionTo<Agent>| {
        let agent = cx
            .send_request(schema::InitializeRequest::new(ProtocolVersion::V1))
            .block_task()
            .await?;
        if agent.agent_capabilities.session_capabilities.options.is_some() {
            let request = schema::SessionOptionsRequest::new(spec.work_dir.as_path());
            let response = cx.send_request(request).block_task().await?;
            if let Some(config) = response.config_options {
                report_options(None, &config, outbound).await;
            }
        }
        Ok(())
    });
    log_query_failure(spec.host.until_shutdown(timeout(DISCOVERY_TIMEOUT, query)).await);
    finish_process(&spec, &mut child, true).await;
}

fn log_query_failure(result: Option<Result<Result<(), Error>, Elapsed>>) {
    match result {
        Some(Err(error)) => warn!(%error, "the options query took too long"),
        Some(Ok(Err(error))) => {
            warn!(error = %logged(&error, None), "could not read agent options before the first session")
        }
        _ => {}
    }
}

fn choices(config: &[schema::SessionConfigOption], category: &schema::SessionConfigOptionCategory) -> Vec<AgentChoice> {
    let Some((_, select)) = selection(config, category) else {
        return Vec::new();
    };
    let mut ids = HashSet::new();

    offered(select)
        .map(|item| AgentChoice {
            id: item.value.0.to_string(),
            name: item.name.clone(),
        })
        .filter(|choice| choice.is_valid() && ids.insert(choice.id.clone()))
        .take(MAX_CHOICES)
        .collect()
}

async fn report_options(
    session_id: Option<&str>,
    config: &[schema::SessionConfigOption],
    outbound: &mpsc::Sender<Outbound>,
) {
    let options = AgentOptions {
        session_id: session_id.map(str::to_owned),
        models: choices(config, &schema::SessionConfigOptionCategory::Model),
        efforts: choices(config, &schema::SessionConfigOptionCategory::ThoughtLevel),
    };
    if !options.models.is_empty() || !options.efforts.is_empty() {
        send(outbound, Outbound::Options(options)).await;
    }
}

async fn run_turn(
    cx: &ConnectionTo<Agent>,
    live: &mut Live,
    prompt: &Prompt,
    session_id: &str,
    channels: &mut Channels<'_>,
    outbound: &mpsc::Sender<Outbound>,
    fold: &mut Fold,
) -> Result<Option<Ending>, Error> {
    send(outbound, Outbound::State(session_state(session_id, State::Running))).await;
    live.session.send_prompt(strip_invisible(&prompt.text))?;

    let agent_session = live.session.session_id().clone();
    let mut flush_at: Option<Instant> = None;
    let mut asking: Option<(Steer, SteerFuture)> = None;
    let mut held: Option<Steer> = None;
    let mut cancel_at: Option<Instant> = None;
    loop {
        tokio::select! {
            biased;
            message = live.session.read_update() => match message? {
                SessionMessage::Message(dispatch) => {
                    apply_update(dispatch, live, session_id, outbound, fold, &mut held).await;
                    if flush_at.is_none() && fold.is_dirty() {
                        flush_at = Some(Instant::now() + FLUSH_EVERY);
                    }
                }
                SessionMessage::PromptResponse(response) => {
                    if let Some((steer, future)) = asking.take() {
                        let outcome = timeout(STEER_WAIT, future).await.unwrap_or(SteerOutcome::Refused);
                        settle(steer, outcome, &mut live.injected, &mut held, outbound).await;
                    }
                    finish_turn(response, session_id, outbound, fold, held, cancel_at.is_some()).await?;
                    return Ok(None);
                }
                _ => {}
            },
            Some(()) = channels.stops.recv() => {
                cancel_at = cancel_turn(cx, &agent_session, &mut asking, outbound, cancel_at).await?;
            }
            (steer, outcome) = answered(&mut asking) => {
                settle(steer, outcome, &mut live.injected, &mut held, outbound).await;
            }
            Some(steer) = channels.steers.recv(), if asking.is_none() && held.is_none() => {
                asking = route_steer(cx, live, &agent_session, steer, cancel_at.is_some(), outbound, fold.secrets.as_ref()).await;
            }
            () = wait_until(cancel_at) => {
                return Ok(Some(abandon_turn(session_id, outbound, fold, held).await));
            }
            () = wait_until(flush_at) => {
                send_batches(outbound, session_id, fold, false).await;
                flush_at = fold.is_dirty().then(|| Instant::now() + FLUSH_EVERY);
            }
        }
    }
}

async fn route_steer(
    cx: &ConnectionTo<Agent>,
    live: &Live,
    agent_session: &schema::SessionId,
    steer: Steer,
    is_cancelling: bool,
    outbound: &mpsc::Sender<Outbound>,
    secrets: Option<&Arc<Secrets>>,
) -> Option<(Steer, SteerFuture)> {
    if live.injected.contains(&steer.prompt.prompt_id) {
        send(outbound, steered(&steer, SteerOutcome::Injected)).await;
    } else if live.can_steer && !is_cancelling {
        let future = steer_request(
            cx,
            agent_session,
            &strip_invisible(&steer.prompt.text),
            secrets.cloned(),
        );
        return Some((steer, future));
    } else {
        send(outbound, steered(&steer, SteerOutcome::Refused)).await;
    }

    None
}

async fn wait_until(at: Option<Instant>) {
    match at {
        Some(at) => sleep_until(at).await,
        None => pending().await,
    }
}

async fn cancel_turn(
    cx: &ConnectionTo<Agent>,
    agent_session: &schema::SessionId,
    asking: &mut Option<(Steer, SteerFuture)>,
    outbound: &mpsc::Sender<Outbound>,
    cancel_at: Option<Instant>,
) -> Result<Option<Instant>, Error> {
    if cancel_at.is_some() {
        return Ok(cancel_at);
    }

    cx.send_notification(schema::CancelNotification::new(agent_session.clone()))?;
    if let Some((steer, _)) = asking.take() {
        send(outbound, steered(&steer, SteerOutcome::Refused)).await;
    }

    Ok(Some(Instant::now() + STOP_WAIT))
}

async fn answered(asking: &mut Option<(Steer, SteerFuture)>) -> (Steer, SteerOutcome) {
    let Some((_, future)) = asking.as_mut() else {
        return pending().await;
    };
    let outcome = future.await;

    match asking.take() {
        Some((steer, _)) => (steer, outcome),
        None => pending().await,
    }
}

fn steer_request(
    cx: &ConnectionTo<Agent>,
    session_id: &schema::SessionId,
    text: &str,
    secrets: Option<Arc<Secrets>>,
) -> SteerFuture {
    let cx = cx.clone();
    let params = json!({
        "sessionId": session_id,
        "prompt": [{ "type": "text", "text": text }],
        "_meta": { "steering": { "idleBehavior": "promptRequired" } },
    });

    Box::pin(async move {
        let Ok(message) = UntypedMessage::new(STEER_METHOD, params) else {
            return SteerOutcome::Refused;
        };

        match cx.send_request(message).block_task().await {
            Ok(answer) if answer["outcome"] == "injected" => SteerOutcome::Injected,
            Ok(_) => SteerOutcome::Refused,
            Err(error) => {
                warn!(error = %logged(&error, secrets.as_deref()), "the agent failed the steer");
                SteerOutcome::Refused
            }
        }
    })
}

async fn settle(
    steer: Steer,
    outcome: SteerOutcome,
    injected: &mut HashSet<String>,
    held: &mut Option<Steer>,
    outbound: &mpsc::Sender<Outbound>,
) {
    info!(prompt_id = %steer.prompt.prompt_id, ?outcome, "the agent answered a steer");

    match outcome {
        SteerOutcome::Injected => {
            injected.insert(steer.prompt.prompt_id.clone());
            *held = Some(steer);
        }
        SteerOutcome::Refused => send(outbound, steered(&steer, outcome)).await,
    }
}

async fn release(steer: &Steer, session_id: &str, outbound: &mpsc::Sender<Outbound>, fold: &mut Fold) {
    fold.end_run();
    send_batches(outbound, session_id, fold, true).await;
    send(outbound, steered(steer, SteerOutcome::Injected)).await;
}

fn steered(steer: &Steer, outcome: SteerOutcome) -> Outbound {
    Outbound::Steered {
        request_id: steer.request_id.clone(),
        reply: steer.reply(outcome),
    }
}

async fn apply_update(
    dispatch: Dispatch,
    live: &mut Live,
    session_id: &str,
    outbound: &mpsc::Sender<Outbound>,
    fold: &mut Fold,
    held: &mut Option<Steer>,
) {
    let mut update = None;
    let parsed = MatchDispatch::new(dispatch.into_raw())
        .if_notification(async |notification: schema::SessionNotification| {
            update = Some(notification.update);
            Ok(())
        })
        .await
        .otherwise(async |_| Ok(()))
        .await;

    if let Err(error) = parsed {
        warn!(error = %logged(&error, fold.secrets.as_deref()), "ignored an update that does not parse");
    }

    let Some(update) = update else { return };
    if let schema::SessionUpdate::ConfigOptionUpdate(config) = update {
        live.options = config.config_options;
        report_options(Some(session_id), &live.options, outbound).await;
        return;
    }
    if fold.is_boundary(&update)
        && let Some(steer) = held.take()
    {
        release(&steer, session_id, outbound, fold).await;
    }
    fold.apply(update);
}

async fn finish_turn(
    response: Result<schema::PromptResponse, Error>,
    session_id: &str,
    outbound: &mpsc::Sender<Outbound>,
    fold: &mut Fold,
    held: Option<Steer>,
    is_cancelling: bool,
) -> Result<(), Error> {
    let (mut state, tokens) = match response {
        Ok(response) => (
            idle_state(session_id, stop_reason(&response.stop_reason)),
            turn_tokens(&response),
        ),
        Err(error) if is_connection_terminated(&error) || is_incoming_transport_closed(&error) => return Err(error),
        Err(_) if is_cancelling => (cancelled_state(session_id), None),
        Err(error) => {
            warn!(session_id, error = %logged(&error, fold.secrets.as_deref()), "the agent failed the turn");
            (error_state(session_id, ErrorReason::TurnFailed), None)
        }
    };

    state.usage = fold.usage(tokens);
    flush_turn(session_id, outbound, fold, held).await;
    send(outbound, Outbound::State(state)).await;

    Ok(())
}

async fn abandon_turn(
    session_id: &str,
    outbound: &mpsc::Sender<Outbound>,
    fold: &mut Fold,
    held: Option<Steer>,
) -> Ending {
    warn!(session_id, "turn abandoned after the stop wait");
    flush_turn(session_id, outbound, fold, held).await;

    Ending::Abandoned
}

async fn flush_turn(session_id: &str, outbound: &mpsc::Sender<Outbound>, fold: &mut Fold, held: Option<Steer>) {
    fold.end_turn();
    send_batches(outbound, session_id, fold, true).await;
    if let Some(steer) = held {
        send(outbound, steered(&steer, SteerOutcome::Injected)).await;
    }
}

fn stop_reason(reason: &schema::StopReason) -> StopReason {
    serde_json::to_value(reason)
        .and_then(serde_json::from_value)
        .unwrap_or(StopReason::EndTurn)
}

fn session_state(session_id: &str, state: State) -> SessionState {
    SessionState {
        session_id: session_id.to_owned(),
        state,
        error_reason: None,
        stop_reason: None,
        usage: None,
    }
}

fn idle_state(session_id: &str, stop_reason: StopReason) -> SessionState {
    SessionState {
        stop_reason: Some(stop_reason),
        ..session_state(session_id, State::Idle)
    }
}

pub fn cancelled_state(session_id: &str) -> SessionState {
    idle_state(session_id, StopReason::Cancelled)
}

pub fn error_state(session_id: &str, reason: ErrorReason) -> SessionState {
    SessionState {
        error_reason: Some(reason),
        ..session_state(session_id, State::Error)
    }
}

async fn send(outbound: &mpsc::Sender<Outbound>, message: Outbound) {
    let _ = outbound.send(message).await;
}

async fn send_batches(outbound: &mpsc::Sender<Outbound>, session_id: &str, fold: &mut Fold, is_final: bool) {
    loop {
        let mut entries = fold.next_batch();
        if let Some(secrets) = &fold.secrets {
            secrets.redact(&mut entries);
        }
        if entries.is_empty() {
            return;
        }

        let entries = Entries {
            session_id: session_id.to_owned(),
            entries,
        };
        send(outbound, Outbound::Entries(entries)).await;

        if !is_final {
            return;
        }
    }
}

pub fn capped(text: &str) -> String {
    text.chars().take(LOG_TEXT_CHARS).collect()
}

fn logged(error: &Error, secrets: Option<&Secrets>) -> String {
    let mut message = format!("{} {}", error.code, error.message);
    if let Some(secrets) = secrets {
        secrets.values.mask(&mut message);
    }
    capped(&message)
}

fn line_sink<W>(writer: W) -> LineSink
where
    W: AsyncWrite + Unpin + Send + 'static,
{
    Box::pin(sink::unfold(writer, |mut writer: W, line: String| async move {
        writer.write_all(line.as_bytes()).await?;
        writer.write_all(b"\n").await?;
        writer.flush().await?;

        Ok::<_, io::Error>(writer)
    }))
}

fn line_stream<R>(reader: R) -> LineStream
where
    R: AsyncRead + Unpin + Send + 'static,
{
    Box::pin(stream::unfold(BufReader::new(reader), |mut reader| async move {
        match read_line(&mut reader).await {
            Ok(Some(line)) => Some((Ok(line), reader)),
            Ok(None) => None,
            Err(error) => Some((Err(error), reader)),
        }
    }))
}

async fn read_line<R>(reader: &mut R) -> io::Result<Option<String>>
where
    R: AsyncBufRead + Unpin,
{
    let mut line = Vec::new();
    let read = reader
        .take(MAX_LINE_BYTES as u64 + 1)
        .read_until(b'\n', &mut line)
        .await?;
    if read == 0 {
        return Ok(None);
    }

    if line.ends_with(b"\n") {
        line.pop();
    } else if line.len() > MAX_LINE_BYTES {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "the agent sent a line over 16 MiB",
        ));
    }
    if line.ends_with(b"\r") {
        line.pop();
    }

    Ok(Some(String::from_utf8_lossy(&line).into_owned()))
}

fn turn_tokens(response: &schema::PromptResponse) -> Option<TokenUsage> {
    // Claude can zero the cancelled turn's usage while retaining counts by model.
    if matches!(response.stop_reason, schema::StopReason::Cancelled)
        && response.usage.as_ref().is_none_or(|usage| usage.total_tokens == 0)
        && let Some(tokens) = model_usage_tokens(response)
    {
        return Some(tokens);
    }

    response.usage.as_ref().map(|usage| TokenUsage {
        input: usage
            .input_tokens
            .saturating_add(usage.cached_write_tokens.unwrap_or_default()),
        output: usage.output_tokens,
        cached_input: usage.cached_read_tokens.unwrap_or_default(),
    })
}

fn model_usage_tokens(response: &schema::PromptResponse) -> Option<TokenUsage> {
    let models = response.meta.as_ref()?.get("quota")?["model_usage"].as_array()?;
    let mut tokens = TokenUsage {
        input: 0,
        output: 0,
        cached_input: 0,
    };
    for model in models {
        let count = &model["token_count"];
        tokens.input = tokens
            .input
            .checked_add(count["inputTokens"].as_u64()?)?
            .checked_add(count["cachedWriteTokens"].as_u64().unwrap_or_default())?;
        tokens.output = tokens.output.checked_add(count["outputTokens"].as_u64()?)?;
        tokens.cached_input = tokens
            .cached_input
            .checked_add(count["cachedInputTokens"].as_u64().unwrap_or_default())?;
    }
    (!models.is_empty()).then_some(tokens)
}

fn runner_quota(pools: &[schema::QuotaPool]) -> Option<RunnerQuota> {
    let mut windows: Vec<QuotaWindow> = Vec::new();

    for (pool, meter) in pools
        .iter()
        .flat_map(|pool| pool.meters.iter().map(move |meter| (pool, meter)))
    {
        if windows.len() == MAX_QUOTA_WINDOWS {
            break;
        }
        if let Some(window) = quota_window(pool, meter, &windows) {
            windows.push(window);
        }
    }

    let quota = RunnerQuota { windows };
    quota.validate().ok().map(|()| quota)
}

fn quota_window(pool: &schema::QuotaPool, meter: &schema::QuotaMeter, taken: &[QuotaWindow]) -> Option<QuotaWindow> {
    let used_percent = meter
        .used_percent
        .filter(|percent| *percent >= 0.0)
        .map(|percent| percent.min(PERCENT).round() as u8);
    let resets_at = meter.resets_at.clone().filter(|time| time.len() <= MAX_TIME_CHARS);
    if used_percent.is_none() && resets_at.is_none() {
        return None;
    }

    let pool_label = pool.label.as_deref().and_then(window_name);
    // A pool with one meter is that limit, so its label says enough.
    let lone_label = pool_label.clone().filter(|_| pool.meters.len() == 1);
    let mut name = meter
        .label
        .as_deref()
        .and_then(window_name)
        .or_else(|| lone_label.clone())
        .or_else(|| window_name(&meter.meter_id.0))?;
    let is_taken = |name: &str| taken.iter().any(|window| window.name == name);
    if is_taken(&name) {
        name = match lone_label.filter(|label| !is_taken(label)) {
            Some(label) => label,
            None => {
                let prefix = pool_label.or_else(|| window_name(&pool.pool_id.0))?;
                window_name(&format!("{prefix} · {name}")).filter(|name| !is_taken(name))?
            }
        };
    }

    let state = match meter.status {
        Some(schema::QuotaMeterStatus::Ok) => QuotaState::Ok,
        Some(schema::QuotaMeterStatus::Warning) => QuotaState::Warning,
        Some(schema::QuotaMeterStatus::Exceeded) => QuotaState::Hit,
        _ if meter.used_percent.is_some_and(|percent| percent >= PERCENT) => QuotaState::Hit,
        _ => QuotaState::Ok,
    };

    Some(QuotaWindow {
        name,
        used_percent,
        resets_at,
        state,
    })
}

fn window_name(text: &str) -> Option<String> {
    let visible: String = strip_invisible(text)
        .chars()
        .filter(|character| !character.is_control())
        .collect();
    let name: String = visible.trim().chars().take(MAX_NAME_CHARS).collect();

    (!name.is_empty()).then(|| name.trim_end().to_owned())
}

impl Fold {
    fn start(&mut self, prompt_id: &str) {
        *self = Self {
            secrets: self.secrets.take(),
            prompt_id: prompt_id.to_owned(),
            started_at: Some(Instant::now()),
            previous_cost: self.total_cost.unwrap_or(self.previous_cost),
            ..Self::default()
        };
    }

    fn usage(&self, tokens: Option<TokenUsage>) -> Option<SessionUsage> {
        let usage = SessionUsage {
            prompt_id: self.prompt_id.clone(),
            active_ms: self.started_at?.elapsed().as_millis() as u64,
            context: self.context.clone(),
            tokens,
            cost_micro_usd: self
                .total_cost
                .map(|total| total.checked_sub(self.previous_cost).unwrap_or(total)),
        };
        usage.validate().ok().map(|()| usage)
    }

    fn apply(&mut self, update: schema::SessionUpdate) {
        match update {
            schema::SessionUpdate::AgentMessageChunk(chunk) => self.push_chunk(EntryKind::Reply, &chunk),
            schema::SessionUpdate::AgentThoughtChunk(chunk) => self.push_chunk(EntryKind::Thought, &chunk),
            schema::SessionUpdate::ToolCall(call) => self.start_tool(&call),
            schema::SessionUpdate::ToolCallUpdate(update) => self.update_tool(&update),
            schema::SessionUpdate::UsageUpdate(update) => {
                if update.size > 0 {
                    self.context = Some(ContextUsage {
                        used_tokens: update.used,
                        window_tokens: update.size,
                    });
                }
                if let Some(cost) = update.cost
                    && cost.currency == "USD"
                    && cost.amount >= 0.0
                {
                    self.total_cost = Some((cost.amount * MICRO_USD_PER_USD).round() as u64);
                }
            }
            _ => {}
        }
    }

    fn is_boundary(&self, update: &schema::SessionUpdate) -> bool {
        let open = self.run.as_ref().map(|run| run.kind);

        match update {
            schema::SessionUpdate::ToolCall(_) => true,
            schema::SessionUpdate::AgentMessageChunk(_) => open.is_some_and(|kind| kind != EntryKind::Reply),
            schema::SessionUpdate::AgentThoughtChunk(_) => open.is_some_and(|kind| kind != EntryKind::Thought),
            _ => false,
        }
    }

    fn is_dirty(&self) -> bool {
        !self.order.is_empty()
    }

    fn next_batch(&mut self) -> Vec<Entry> {
        let mut batch = Vec::new();
        let mut bytes = 0;

        while batch.len() < MAX_ENTRIES {
            let Some(id) = self.order.pop_front() else { break };
            let Some((entry, size)) = self.build(&id) else { continue };

            if !batch.is_empty() && bytes + size > MAX_BATCH_BYTES {
                self.pending.insert(id.clone(), Pending::Ready(entry));
                self.order.push_front(id);
                break;
            }
            bytes += size;
            batch.push(entry);
        }

        batch
    }

    fn build(&mut self, id: &str) -> Option<(Entry, usize)> {
        let entry = match self.pending.remove(id)? {
            Pending::Ready(entry) => entry,
            Pending::Run => {
                let run = self.run.as_mut()?;
                let mut text = run.text.clone();
                run.is_queued = false;
                run.is_held = self
                    .secrets
                    .as_ref()
                    .is_some_and(|secrets| secrets.values.mask_unfinished(&mut text));
                if text.is_empty() {
                    return None;
                }
                run_entry(run, &text, None)
            }
            Pending::Tool => return self.tool_entry(id),
        };
        let size = body_bytes(&entry.body);

        Some((entry, size))
    }

    fn queue(&mut self, id: String, pending: Pending) {
        if self.pending.insert(id.clone(), pending).is_none() {
            self.order.push_back(id);
        }
    }

    fn admit(&mut self, entries: usize, bytes: usize) -> bool {
        if self.entry_count + entries <= MAX_TURN_ENTRIES && self.turn_bytes + bytes <= MAX_TURN_BYTES {
            self.entry_count += entries;
            self.turn_bytes += bytes;
            return true;
        }

        if !self.is_capped {
            self.is_capped = true;
            warn!(prompt_id = %self.prompt_id, "the turn hit its output limit; later output is dropped");
        }

        false
    }

    fn push_chunk(&mut self, kind: EntryKind, chunk: &schema::ContentChunk) {
        if let schema::ContentBlock::Text(text) = &chunk.content {
            self.push_text(kind, &text.text);
        }
    }

    fn push_text(&mut self, kind: EntryKind, text: &str) {
        let text = clean(text);
        let mut rest = text.as_str();

        while !rest.is_empty() {
            if self.run.as_ref().is_none_or(|run| run.kind != kind) {
                self.end_run();
                if !self.begin_run(kind) {
                    return;
                }
            }
            let Some(room) = self.run.as_ref().map(|run| MAX_RUN_BYTES - run.escaped_bytes) else {
                return;
            };
            let fitted = cut(rest, room);
            if !self.admit(0, fitted.len()) {
                return;
            }
            let Some(run) = self.run.as_mut() else { return };

            run.text.push_str(fitted);
            run.escaped_bytes += escaped_len(fitted);
            if !run.is_queued {
                run.is_queued = true;
                let id = run.id.clone();
                self.queue(id, Pending::Run);
            }

            rest = &rest[fitted.len()..];
            if !rest.is_empty() {
                self.end_run();
            }
        }
    }

    fn begin_run(&mut self, kind: EntryKind) -> bool {
        if !self.admit(1, 0) {
            return false;
        }

        self.run = Some(Run {
            id: format!("{}:{}", self.prompt_id, self.run_count),
            kind,
            text: String::new(),
            escaped_bytes: 0,
            started_at: now(),
            is_queued: false,
            is_held: false,
        });
        self.run_count += 1;

        true
    }

    fn end_run(&mut self) {
        let Some(run) = self.run.take() else { return };

        let is_thought = run.kind == EntryKind::Thought;
        if run.is_queued || run.is_held || is_thought {
            let ended_at = is_thought.then(now);
            self.queue(run.id.clone(), Pending::Ready(run_entry(&run, &run.text, ended_at)));
        }
    }

    fn end_turn(&mut self) {
        self.end_run();

        let unfinished: Vec<String> = self
            .tools
            .iter()
            .filter(|(_, tool)| !is_finished(tool.status))
            .map(|(id, _)| id.clone())
            .collect();
        for id in unfinished {
            if let Some(tool) = self.tools.get_mut(&id) {
                tool.status = ToolStatus::Failed;
            }
            self.queue(id, Pending::Tool);
        }
    }

    fn start_tool(&mut self, call: &schema::ToolCall) {
        self.end_run();
        let Some(id) = tool_entry_id(&call.tool_call_id) else {
            return;
        };

        let title = title(&call.title);
        let (content, is_truncated) = tool_content(&call.content);
        let locations = tool_locations(&call.locations);
        let is_new = !self.tools.contains_key(&id);
        if !self.admit(usize::from(is_new), payload_bytes(&title, &content, &locations)) {
            return;
        }

        let tool = ToolCall {
            title,
            kind: tool_kind(&call.kind),
            status: tool_status(&call.status),
            content,
            locations,
            is_truncated,
        };
        self.tools.insert(id.clone(), tool);
        self.queue(id, Pending::Tool);
    }

    fn update_tool(&mut self, update: &schema::ToolCallUpdate) {
        let Some(id) = tool_entry_id(&update.tool_call_id) else {
            return;
        };
        let Some(tool) = self.tools.get(&id) else {
            return;
        };

        let fields = &update.fields;
        let new_title = fields.title.as_deref().map(title);
        let new_content = fields.content.as_deref().map(tool_content);
        let new_locations = fields.locations.as_deref().map(tool_locations);
        let old_bytes = payload_bytes(&tool.title, &tool.content, &tool.locations);
        let new_bytes = payload_bytes(
            new_title.as_ref().unwrap_or(&tool.title),
            new_content.as_ref().map_or(&tool.content, |(content, _)| content),
            new_locations.as_ref().unwrap_or(&tool.locations),
        );
        let is_admitted = self.admit(0, new_bytes.saturating_sub(old_bytes));
        let Some(tool) = self.tools.get_mut(&id) else {
            return;
        };

        if let Some(kind) = &fields.kind {
            tool.kind = tool_kind(kind);
        }
        if let Some(status) = &fields.status {
            tool.status = tool_status(status);
        }
        if is_admitted {
            if let Some(title) = new_title {
                tool.title = title;
            }
            if let Some((content, is_truncated)) = new_content {
                (tool.content, tool.is_truncated) = (content, is_truncated);
            }
            if let Some(locations) = new_locations {
                tool.locations = locations;
            }
        }
        self.queue(id, Pending::Tool);
    }

    fn tool_entry(&mut self, id: &str) -> Option<(Entry, usize)> {
        let tool = if is_finished(self.tools.get(id)?.status) {
            self.tools.remove(id)?
        } else {
            let tool = self.tools.get(id)?;
            ToolCall {
                content: Vec::new(),
                title: tool.title.clone(),
                locations: tool.locations.clone(),
                ..*tool
            }
        };

        let mut body = json!({ "tool": tool });
        let mut size = body_bytes(&body);
        if size > MAX_BODY_BYTES {
            let short = ToolCall {
                content: vec![ToolContent::Text {
                    text: CUT_NOTE.to_owned(),
                }],
                locations: Vec::new(),
                is_truncated: true,
                ..tool
            };
            body = json!({ "tool": short });
            size = body_bytes(&body);
        }

        let entry = Entry {
            entry_id: id.to_owned(),
            kind: EntryKind::Tool,
            body,
        };

        Some((entry, size))
    }
}

fn is_finished(status: ToolStatus) -> bool {
    matches!(status, ToolStatus::Completed | ToolStatus::Failed)
}

fn body_bytes(body: &serde_json::Value) -> usize {
    body.to_string().len()
}

fn payload_bytes(title: &str, content: &[ToolContent], locations: &[ToolLocation]) -> usize {
    serde_json::to_string(&(title, content, locations)).map_or(0, |json| json.len())
}

fn run_entry(run: &Run, text: &str, ended_at: Option<String>) -> Entry {
    let body = match run.kind {
        EntryKind::Thought => json!({ "text": text, "started_at": run.started_at, "ended_at": ended_at }),
        _ => json!({ "text": text }),
    };

    Entry {
        entry_id: run.id.clone(),
        kind: run.kind,
        body,
    }
}

fn tool_entry_id(tool_call_id: &schema::ToolCallId) -> Option<String> {
    let id = format!("tool:{}", clean(&tool_call_id.0));

    (id.chars().count() <= MAX_ENTRY_ID_CHARS).then_some(id)
}

fn tool_kind(kind: &schema::ToolKind) -> ToolKind {
    serde_json::to_value(kind)
        .and_then(serde_json::from_value)
        .unwrap_or(ToolKind::Other)
}

fn tool_status(status: &schema::ToolCallStatus) -> ToolStatus {
    serde_json::to_value(status)
        .and_then(serde_json::from_value)
        .unwrap_or(ToolStatus::Pending)
}

fn tool_content(items: &[schema::ToolCallContent]) -> (Vec<ToolContent>, bool) {
    let mut content = Vec::new();
    let mut room = MAX_TOOL_TEXT_BYTES;
    let mut is_cut = false;

    for item in items.iter() {
        match item {
            schema::ToolCallContent::Content(block) => {
                let schema::ContentBlock::Text(text) = &block.content else {
                    continue;
                };
                let text = clean(&text.text);
                let kept = cut(&text, room);

                room -= escaped_len(kept);
                is_cut = kept.len() < text.len();
                content.push(ToolContent::Text { text: kept.to_owned() });
            }
            schema::ToolCallContent::Diff(diff) => {
                let path = path_text(&diff.path);
                let old_text = diff.old_text.as_deref().map(clean);
                let new_text = clean(&diff.new_text);
                let size = escaped_len(&path) + old_text.as_deref().map_or(0, escaped_len) + escaped_len(&new_text);

                if size > room {
                    is_cut = true;
                } else {
                    room -= size;
                    content.push(ToolContent::Diff {
                        path,
                        old_text,
                        new_text,
                    });
                }
            }
            _ => {}
        }

        if is_cut {
            break;
        }
    }

    if is_cut {
        mark_cut(&mut content);
    }

    (content, is_cut)
}

fn mark_cut(content: &mut Vec<ToolContent>) {
    match content.last_mut() {
        Some(ToolContent::Text { text }) => {
            text.push_str("\n\n");
            text.push_str(CUT_NOTE);
        }
        _ => content.push(ToolContent::Text {
            text: CUT_NOTE.to_owned(),
        }),
    }
}

fn tool_locations(locations: &[schema::ToolCallLocation]) -> Vec<ToolLocation> {
    locations
        .iter()
        .take(MAX_LOCATIONS)
        .map(|location| ToolLocation {
            path: path_text(&location.path),
            line: location.line,
        })
        .collect()
}

fn path_text(path: &Path) -> String {
    clean(&path.to_string_lossy())
}

fn title(text: &str) -> String {
    clean(text).chars().take(MAX_TITLE_CHARS).collect()
}

fn clean(text: &str) -> String {
    text.replace('\0', "")
}

fn escaped_len(text: &str) -> usize {
    serde_json::to_string(text).map_or(text.len(), |json| json.len() - 2)
}

fn cut(text: &str, room: usize) -> &str {
    let mut fitted = &text[..text.floor_char_boundary(room)];
    loop {
        let escaped = escaped_len(fitted);
        if escaped <= room {
            return fitted;
        }
        fitted = &fitted[..fitted.floor_char_boundary(fitted.len() * room / escaped)];
    }
}

fn now() -> String {
    rfc3339(
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |elapsed| elapsed.as_secs()),
    )
}
