use std::collections::{BTreeSet, HashMap, HashSet, VecDeque};
use std::fmt::Display;
use std::hash::{BuildHasher, RandomState};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex as StdMutex, PoisonError};
use std::time::Duration;

use denrei_client::login::{self as oauth, LoginError};
use denrei_protocol::{
    self as protocol, Entries, Entry, ErrorReason, Hello, Incoming, MAX_CHECKOUTS, MAX_LIVE_SESSIONS, McpConfig,
    Prompt, Release, SessionState, State, SteerOutcome, is_valid_id,
};
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use tokio::fs;
use tokio::net::TcpStream;
use tokio::signal::unix::{Signal, SignalKind, signal};
use tokio::sync::{Mutex, OwnedMutexGuard, mpsc, oneshot, watch};
use tokio::task::{AbortHandle, JoinSet};
use tokio::time::{Instant, sleep, sleep_until, timeout};
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::{HeaderValue, Request, Response, header};
use tokio_tungstenite::tungstenite::protocol::{CloseFrame, WebSocketConfig};
use tokio_tungstenite::tungstenite::{Error, Message};
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async_with_config};
use tracing::{error, info, warn};
use url::Url;

use crate::acp::{self, Outbound, Steer};
use crate::agent::{AgentSpec, Host};
use crate::git;
use crate::mcp::{self, Forwarder};
use crate::options::{LoginOptions, RunOptions, base_url, credential_key, host_name};
use crate::workspace;

pub const CLIENT_ID: &str = "denrei-runner";

const RECONNECT_FIRST_DELAY: Duration = Duration::from_secs(1);
const RECONNECT_MAX_DELAY: Duration = Duration::from_secs(30);
const BACKOFF_RESET: Duration = Duration::from_secs(60);
const PING_TIMEOUT: Duration = Duration::from_secs(30);
const CLOSE_WAIT: Duration = Duration::from_secs(1);
const REFRESH_EVERY: Duration = Duration::from_secs(50 * 60);
const CONNECT_MIN_VALID: Duration = Duration::from_secs(60);
const UNAUTHORIZED: u16 = 401;
const CLOSE_UNAUTHENTICATED: u16 = 4401;
const CLOSE_NORMAL: u16 = 1000;
const STOP_STATUSES: [u16; 3] = [400, 401, 403];
const STOP_CLOSE_CODES: [u16; 6] = [CLOSE_UNAUTHENTICATED, 4403, 4409, 4422, 4426, 1009];
const HELLO_ID: u64 = 1;
const OUTBOUND_CAPACITY: usize = 256;
const MAX_SENDS_PER_SECOND: usize = 40;
const SEND_WINDOW: Duration = Duration::from_secs(1);
const INVALID_PROMPT: &str = "invalid prompt";
const INVALID_STOP: &str = "invalid stop";
const JITTER_FLOOR: f64 = 0.5;
const FRACTION_BITS: u32 = 53;
const RESERVED_LABELS: [&str; 3] = ["os", "arch", "sandbox"];
const MAX_CUSTOM_LABELS: usize = 13;
const DISCOVERY_ID: &str = "00000000-0000-0000-0000-000000000000";

type Connected = (Socket, Response<Option<Vec<u8>>>);
type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

pub struct Timing {
    pub ping_timeout: Duration,
    pub close_wait: Duration,
    pub refresh_every: Duration,
}

impl Default for Timing {
    fn default() -> Self {
        Self {
            ping_timeout: PING_TIMEOUT,
            close_wait: CLOSE_WAIT,
            refresh_every: REFRESH_EVERY,
        }
    }
}

pub struct Backoff {
    delay: Duration,
}

impl Backoff {
    pub fn new() -> Self {
        Self {
            delay: RECONNECT_FIRST_DELAY,
        }
    }

    pub fn next_delay(&mut self, uptime: Duration) -> Duration {
        if uptime >= BACKOFF_RESET {
            self.delay = RECONNECT_FIRST_DELAY;
        }

        let delay = self.delay;
        self.delay = (delay * 2).min(RECONNECT_MAX_DELAY);

        delay.mul_f64(JITTER_FLOOR + (1.0 - JITTER_FLOOR) * random_fraction())
    }
}

fn random_fraction() -> f64 {
    let bits = RandomState::new().hash_one(());

    (bits >> (u64::BITS - FRACTION_BITS)) as f64 / (1u64 << FRACTION_BITS) as f64
}

impl Default for Backoff {
    fn default() -> Self {
        Self::new()
    }
}

enum End {
    Exit(i32),
    Reconnect,
}

struct Stop {
    interrupt: Signal,
    terminate: Signal,
    hangup: Signal,
}

impl Stop {
    fn new() -> io::Result<Self> {
        Ok(Self {
            interrupt: signal(SignalKind::interrupt())?,
            terminate: signal(SignalKind::terminate())?,
            hangup: signal(SignalKind::hangup())?,
        })
    }

    async fn recv(&mut self) {
        let signal = tokio::select! {
            _ = self.interrupt.recv() => "SIGINT",
            _ = self.terminate.recv() => "SIGTERM",
            _ = self.hangup.recv() => "SIGHUP",
        };
        info!(signal, "runner stopped");
    }
}

pub struct Account {
    pub url: Url,
    pub name: String,
    pub credentials: PathBuf,
}

impl Account {
    pub async fn token(&self, min_valid: Duration) -> Result<oauth::Credential, LoginError> {
        oauth::token(
            &self.credentials,
            &credential_key(&self.url, &self.name),
            &base_url(&self.url),
            CLIENT_ID,
            min_valid,
        )
        .await
    }
}

fn slug(runner_name: &str) -> String {
    runner_name
        .to_lowercase()
        .chars()
        .map(|c| {
            if c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '_' | '.' | '-') {
                c
            } else {
                '-'
            }
        })
        .collect()
}

async fn agent_identity(account: &Account) -> Result<(String, String), LoginError> {
    let credential = account.token(CONNECT_MIN_VALID).await?;
    let name = oauth::user_name(&base_url(&account.url), &credential.access_token).await?;
    let email = format!("{}@agents.{}", slug(&name), account.url.host_str().unwrap_or_default());

    Ok((name, email))
}

#[derive(Clone)]
struct Launch {
    proxy: bool,
    account: Arc<Account>,
    workspace: PathBuf,
    host: Arc<Host>,
    outbound: mpsc::Sender<Outbound>,
    forwarder: Forwarder,
    executable: PathBuf,
    folders: Arc<StdMutex<HashMap<String, Arc<Mutex<()>>>>>,
}

impl Launch {
    async fn run(
        mut self,
        session_id: String,
        turns: mpsc::UnboundedReceiver<Prompt>,
        steers: mpsc::UnboundedReceiver<Steer>,
        stops: mpsc::UnboundedReceiver<()>,
        repositories: watch::Receiver<Vec<String>>,
        mut released: oneshot::Receiver<()>,
    ) {
        let _folder = self.lock_folder(&session_id).await;
        let Some(prepared) = Arc::clone(&self.host)
            .until_shutdown(self.prepare(&session_id, repositories))
            .await
        else {
            return;
        };
        match prepared {
            Ok((spec, git)) => {
                let branches = git.branches.clone();
                acp::run_session(spec, turns, steers, stops, self.outbound, self.forwarder, branches).await;
            }
            Err(error) => {
                warn!(%session_id, error = ?error, "cannot start the session");
                let state = acp::error_state(&session_id, ErrorReason::TurnFailed);
                let _ = self.outbound.send(Outbound::State(state)).await;
            }
        }

        released.close();
        if released.try_recv().is_ok() {
            delete_checkouts(&self.workspace, &session_id).await;
        }
    }

    // A prompt that follows a release waits here until the old agent and its folders are gone.
    async fn lock_folder(&self, session_id: &str) -> OwnedMutexGuard<()> {
        let folder = {
            let mut folders = self.folders.lock().unwrap_or_else(PoisonError::into_inner);
            Arc::clone(folders.entry(session_id.to_owned()).or_default())
        };

        folder.lock_owned().await
    }

    // Without git no push rule applies, and a host agent would push with the owner's login. So it does not start.
    async fn prepare(
        &mut self,
        session_id: &str,
        repositories: watch::Receiver<Vec<String>>,
    ) -> Result<(AgentSpec, git::Service), String> {
        let mut spec = self.spec(session_id).await?;
        let git = git::serve(&self.workspace, session_id, &self.executable, repositories)
            .await
            .map_err(|error| format!("cannot start git: {error}"))?;
        spec.git_run_dir = Some(git.run_dir.clone());
        self.forwarder
            .bind_session(session_id, &git.run_dir, self.proxy)
            .await
            .map_err(|error| format!("cannot prepare secrets: {error}"))?;

        Ok((spec, git))
    }

    async fn spec(&self, session_id: &str) -> Result<AgentSpec, String> {
        let (agent_name, agent_email) = if session_id == DISCOVERY_ID {
            Default::default()
        } else {
            agent_identity(&self.account)
                .await
                .map_err(|error| acp::capped(&error.to_string()))?
        };
        let work_dir = workspace::prepare_session(&self.workspace, session_id)
            .await
            .map_err(|error| error.to_string())?;

        Ok(AgentSpec {
            host: Arc::clone(&self.host),
            session_id: session_id.to_owned(),
            work_dir,
            agent_name,
            agent_email,
            git_run_dir: None,
        })
    }
}

struct SessionChannels {
    prompt_id: String,
    options: Option<protocol::AgentOptions>,
    turns: mpsc::UnboundedSender<Prompt>,
    steers: mpsc::UnboundedSender<Steer>,
    stops: mpsc::UnboundedSender<()>,
    repositories: watch::Sender<Vec<String>>,
    release: oneshot::Sender<()>,
}

struct TerminalState {
    prompt_id: String,
    frame: String,
}

struct Unconfirmed {
    request_id: u64,
    session_id: String,
    entry: Entry,
}

struct Agents {
    sessions: HashMap<String, SessionChannels>,
    seen_prompts: HashSet<String>,
    live: BTreeSet<String>,
    last_states: HashMap<String, TerminalState>,
    unconfirmed: Vec<Unconfirmed>,
    options: Option<protocol::AgentOptions>,
    discovery: Option<AbortHandle>,
    quota: Option<String>,
    tasks: JoinSet<()>,
    launch: Launch,
    inbox: mpsc::Receiver<Outbound>,
}

impl Agents {
    fn prompt(&mut self, mut prompt: Prompt) -> bool {
        if !self.seen_prompts.insert(prompt.prompt_id.clone()) {
            return false;
        }

        self.live.insert(prompt.session_id.clone());
        self.last_states.remove(&prompt.session_id);
        let repositories = git::repository_names(&prompt.repositories);
        if let Some(channels) = self.sessions.get_mut(&prompt.session_id) {
            channels.prompt_id.clone_from(&prompt.prompt_id);
            channels.repositories.send_if_modified(|current| {
                let is_changed = *current != repositories;
                current.clone_from(&repositories);
                is_changed
            });
            match channels.turns.send(prompt) {
                Ok(()) => return true,
                Err(returned) => prompt = returned.0,
            }
        }

        let (turns, turn_receiver) = mpsc::unbounded_channel();
        let (steers, steer_receiver) = mpsc::unbounded_channel();
        let (stops, stop_receiver) = mpsc::unbounded_channel();
        let (repositories, repository_receiver) = watch::channel(repositories);
        let (release, release_receiver) = oneshot::channel();
        let session_id = prompt.session_id.clone();
        let prompt_id = prompt.prompt_id.clone();
        let _ = turns.send(prompt);
        self.sessions.insert(
            session_id.clone(),
            SessionChannels {
                prompt_id,
                options: None,
                turns,
                steers,
                stops,
                repositories,
                release,
            },
        );
        while self.tasks.try_join_next().is_some() {}
        self.tasks.spawn(self.launch.clone().run(
            session_id,
            turn_receiver,
            steer_receiver,
            stop_receiver,
            repository_receiver,
            release_receiver,
        ));

        true
    }

    fn remember_options(&mut self, options: &protocol::AgentOptions) -> bool {
        let remembered = match &options.session_id {
            None => &mut self.options,
            Some(id) => match self.sessions.get_mut(id) {
                Some(session) => &mut session.options,
                None => return false,
            },
        };

        let is_changed = remembered.replace(options.clone()).as_ref() != Some(options);

        // A reconnect skips a list equal to the default, so the server needs it again once they differ.
        is_changed
            || options.session_id.is_some() && self.options.as_ref().is_some_and(|default| differs(options, default))
    }

    fn observe(&mut self, message: &mut Outbound) {
        if let Outbound::State(state) = message
            && state.state != State::Running
        {
            let Some(channels) = self.sessions.get(&state.session_id) else {
                return;
            };
            let usage = state.usage.get_or_insert_with(|| protocol::SessionUsage {
                prompt_id: channels.prompt_id.clone(),
                ..protocol::SessionUsage::default()
            });
            if usage.prompt_id != channels.prompt_id {
                return;
            }
            let prompt_id = usage.prompt_id.clone();
            self.live.remove(&state.session_id);
            self.last_states.insert(
                state.session_id.clone(),
                TerminalState {
                    prompt_id,
                    frame: state_frame(state),
                },
            );
        }
    }

    fn track(&mut self, request_id: u64, entries: &Entries) {
        for entry in &entries.entries {
            let stored = self
                .unconfirmed
                .iter_mut()
                .find(|stored| stored.session_id == entries.session_id && stored.entry.entry_id == entry.entry_id);
            // In place: a tool that started first can finish last, and the chat keeps first-sent order.
            match stored {
                Some(stored) => {
                    stored.request_id = request_id;
                    stored.entry = entry.clone();
                }
                None => self.unconfirmed.push(Unconfirmed {
                    request_id,
                    session_id: entries.session_id.clone(),
                    entry: entry.clone(),
                }),
            }
        }
    }

    fn confirm(&mut self, request_id: u64) {
        self.unconfirmed.retain(|stored| stored.request_id != request_id);
    }

    fn running(&self) -> Vec<String> {
        self.live.iter().chain(self.last_states.keys()).cloned().collect()
    }

    fn steer(&mut self, steer: Steer) -> Option<String> {
        let steer = match self.sessions.get(&steer.prompt.session_id) {
            Some(channels) => match channels.steers.send(steer) {
                Ok(()) => return None,
                Err(returned) => returned.0,
            },
            None => steer,
        };

        Some(protocol::reply(&steer.request_id, &steer.reply(SteerOutcome::Refused)))
    }

    fn stop(&mut self, request_id: &Value, session_id: &str) -> Vec<String> {
        info!(session_id, "session stop taken");
        let mut frames = vec![protocol::reply(request_id, &json!({}))];

        if !self.live.contains(session_id) {
            frames.push(state_frame(&acp::cancelled_state(session_id)));
        } else if let Some(channels) = self.sessions.get(session_id) {
            let _ = channels.stops.send(());
        }

        frames
    }

    fn release_notified(&mut self, params: Option<Value>) {
        match params.and_then(|params| serde_json::from_value::<Release>(params).ok()) {
            Some(release) => self.release(&release.session_id),
            None => warn!(method = protocol::SESSION_RELEASE, "host sent an invalid release"),
        }
    }

    fn release_listed(&mut self, hello_result: Option<&Value>) {
        let released = hello_result.and_then(|result| result["released"].as_array());
        for session_id in released
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .take(MAX_CHECKOUTS)
        {
            self.release(session_id);
        }
    }

    // The stop ends a running turn, and dropping the channels ends the session. Its task then deletes the folders.
    fn release(&mut self, session_id: &str) {
        if workspace::check_session_id(session_id).is_err() {
            return;
        }
        info!(session_id, "session released");
        self.live.remove(session_id);
        self.last_states.remove(session_id);
        self.unconfirmed.retain(|stored| stored.session_id != session_id);
        let is_deferred = self.sessions.remove(session_id).is_some_and(|channels| {
            let _ = channels.stops.send(());
            channels.release.send(()).is_ok()
        });
        if !is_deferred {
            let launch = self.launch.clone();
            let session_id = session_id.to_owned();
            self.tasks.spawn(async move {
                let _folder = launch.lock_folder(&session_id).await;
                delete_checkouts(&launch.workspace, &session_id).await;
            });
        }
    }
}

// Even ls-remote creates a bare copy. Only a working tree with remote refs indicates a clone.
async fn has_checkout(session: &Path) -> io::Result<bool> {
    let remote_refs = ".git/refs/remotes";
    if fs::try_exists(session.join(remote_refs)).await? {
        return Ok(true);
    }

    let mut entries = fs::read_dir(session).await?;
    while let Some(entry) = entries.next_entry().await? {
        if entry.file_type().await?.is_dir() && fs::try_exists(entry.path().join(remote_refs)).await? {
            return Ok(true);
        }
    }

    Ok(false)
}

async fn delete_checkouts(workspace: &Path, session_id: &str) {
    let git = workspace.join("git").join(session_id);
    let session = workspace.join("sessions").join(session_id);
    let has_copies = fs::try_exists(git.join("copies")).await.unwrap_or(false);
    let session = (has_copies && has_checkout(&session).await.unwrap_or(false)).then_some(session);

    // `git` goes last: hello lists it, so an interrupted delete is asked for again.
    for folder in session.into_iter().chain([git]) {
        match fs::remove_dir_all(folder).await {
            Err(error) if error.kind() != io::ErrorKind::NotFound => {
                warn!(session_id, %error, "cannot delete the checkouts");
                return;
            }
            _ => {}
        }
    }
}

async fn checkouts(workspace: &Path) -> Vec<String> {
    let mut session_ids = Vec::new();
    let Ok(mut entries) = fs::read_dir(workspace.join("git")).await else {
        return session_ids;
    };
    while session_ids.len() < MAX_CHECKOUTS
        && let Ok(Some(entry)) = entries.next_entry().await
    {
        if let Ok(name) = entry.file_name().into_string()
            && workspace::check_session_id(&name).is_ok()
        {
            session_ids.push(name);
        }
    }

    session_ids
}

fn handle_request(agents: &mut Agents, message: Incoming) -> Vec<String> {
    let Some((id, method)) = message.id.filter(is_valid_id).zip(message.method) else {
        return Vec::new();
    };
    if method == protocol::SESSION_STOP {
        return match checked_stop(message.params) {
            Some(session_id) => agents.stop(&id, &session_id),
            None => vec![protocol::error(&id, protocol::INVALID_PARAMS, INVALID_STOP)],
        };
    }
    if method != protocol::SESSION_PROMPT && method != protocol::SESSION_STEER {
        return vec![protocol::error(&id, protocol::METHOD_NOT_FOUND, "Method not found")];
    }

    let Some(prompt) = checked_prompt(message.params) else {
        return vec![protocol::error(&id, protocol::INVALID_PARAMS, INVALID_PROMPT)];
    };
    if method == protocol::SESSION_STEER {
        return agents.steer(Steer { request_id: id, prompt }).into_iter().collect();
    }

    let session_id = prompt.session_id.clone();
    let prompt_id = prompt.prompt_id.clone();
    if !agents.seen_prompts.contains(&prompt_id)
        && !agents.live.contains(&session_id)
        && !agents.last_states.contains_key(&session_id)
        && agents.live.len() + agents.last_states.len() >= MAX_LIVE_SESSIONS
    {
        return vec![protocol::error(
            &id,
            protocol::INVALID_PARAMS,
            "too many sessions awaiting completion",
        )];
    }
    let is_new = agents.prompt(prompt);
    let mut frames = vec![protocol::reply(&id, &json!({}))];
    if !is_new
        && !agents.live.contains(&session_id)
        && let Some(stored) = agents.last_states.get(&session_id)
        && stored.prompt_id == prompt_id
    {
        frames.push(stored.frame.clone());
    }

    frames
}

fn checked_prompt(params: Option<Value>) -> Option<Prompt> {
    let prompt: Prompt = serde_json::from_value(params?).ok()?;
    workspace::check_session_id(&prompt.session_id).ok()?;
    workspace::check_session_id(&prompt.prompt_id).ok()?;

    Some(prompt)
}

fn checked_stop(params: Option<Value>) -> Option<String> {
    let stop: protocol::Stop = serde_json::from_value(params?).ok()?;
    workspace::check_session_id(&stop.session_id).ok()?;

    Some(stop.session_id)
}

struct SendWindow {
    sent: VecDeque<Instant>,
    next_id: u64,
    receipts: HashMap<u64, (String, String)>,
}

impl SendWindow {
    fn new() -> Self {
        Self {
            sent: VecDeque::new(),
            next_id: HELLO_ID + 1,
            receipts: HashMap::new(),
        }
    }

    fn receipt(&mut self, session_id: &str, state: &TerminalState) -> String {
        let id = self.next_id;
        self.next_id += 1;
        self.receipts
            .retain(|_, (stored_session_id, _)| stored_session_id != session_id);
        self.receipts
            .insert(id, (session_id.to_owned(), state.prompt_id.clone()));

        // The reply proves the server consumed the preceding terminal notification in this socket's order.
        protocol::request(
            id,
            protocol::SESSION_ENTRIES,
            &protocol::Entries {
                session_id: session_id.to_owned(),
                entries: Vec::new(),
            },
        )
    }

    // Request ids restart on each socket, so every entry gets a new one. One entry each keeps a frame under the limit.
    fn resend(&mut self, unconfirmed: &mut [Unconfirmed]) -> Vec<String> {
        unconfirmed
            .iter_mut()
            .map(|stored| {
                stored.request_id = self.next_id;
                self.next_id += 1;

                protocol::request(
                    stored.request_id,
                    protocol::SESSION_ENTRIES,
                    &Entries {
                        session_id: stored.session_id.clone(),
                        entries: vec![stored.entry.clone()],
                    },
                )
            })
            .collect()
    }

    async fn send_outbound(
        &mut self,
        socket: &mut Socket,
        agents: &mut Agents,
        mut message: Outbound,
    ) -> Result<(), Error> {
        if let Outbound::Options(options) = &message
            && !agents.remember_options(options)
        {
            return Ok(());
        }
        agents.observe(&mut message);
        // Before the send, which can fail.
        if let Outbound::Entries(entries) = &message {
            agents.track(self.next_id, entries);
        }
        let frame = outbound_frame(&message, &mut self.next_id);
        if matches!(message, Outbound::Quota(_)) {
            if agents.quota.as_ref() == Some(&frame) {
                return Ok(());
            }
            agents.quota = Some(frame.clone());
        }
        self.send(socket, frame).await?;
        if let Outbound::State(state) = &message
            && state.state != State::Running
            && let Some(stored) = agents.last_states.get(&state.session_id)
        {
            let receipt = self.receipt(&state.session_id, stored);
            self.send(socket, receipt).await?;
        }
        Ok(())
    }

    async fn send(&mut self, socket: &mut Socket, text: String) -> Result<(), Error> {
        while self.sent.front().is_some_and(|at| at.elapsed() >= SEND_WINDOW) {
            self.sent.pop_front();
        }
        if self.sent.len() >= MAX_SENDS_PER_SECOND
            && let Some(oldest) = self.sent.pop_front()
        {
            sleep_until(oldest + SEND_WINDOW).await;
        }
        self.sent.push_back(Instant::now());

        socket.send(Message::text(text)).await
    }
}

fn route(agents: &mut Agents, text: &str, answered: &mut bool, window: &mut SendWindow) -> Vec<String> {
    let Ok(message) = serde_json::from_str::<Incoming>(text) else {
        return Vec::new();
    };
    if message.method.as_deref() == Some(protocol::MCP_CONFIG) {
        match message
            .params
            .and_then(|params| serde_json::from_value::<McpConfig>(params).ok())
        {
            Some(config) => agents.launch.forwarder.update_config(config),
            None => warn!(method = protocol::MCP_CONFIG, "host sent an invalid MCP config"),
        }

        return Vec::new();
    }
    if message.method.as_deref() == Some(protocol::SESSION_RELEASE) {
        agents.release_notified(message.params);
        return Vec::new();
    }
    if message.method.is_some() {
        return handle_request(agents, message);
    }
    if let Some(id) = message.id.as_ref().and_then(Value::as_u64)
        && (message.result.is_some() || message.error.is_some())
    {
        agents.confirm(id);
        if let Some((session_id, prompt_id)) = window.receipts.remove(&id)
            && agents
                .last_states
                .get(&session_id)
                .is_some_and(|state| state.prompt_id == prompt_id)
        {
            agents.last_states.remove(&session_id);
        }
    }

    if message.id == Some(json!(HELLO_ID)) && message.result.is_some() {
        *answered = true;
        agents.release_listed(message.result.as_ref());
        let mut frames = Vec::new();
        if let Some(options) = &agents.options {
            // The server falls back to the runner default, so equal session lists need no replay.
            let differing = agents
                .sessions
                .values()
                .filter_map(|session| session.options.as_ref())
                .filter(|session| differs(session, options));

            frames = std::iter::once(options)
                .chain(differing)
                .take(MAX_LIVE_SESSIONS + 1)
                .map(options_frame)
                .collect();
        }
        frames.extend(agents.quota.iter().cloned());
        frames.extend(window.resend(&mut agents.unconfirmed));
        for (session_id, state) in &agents.last_states {
            frames.push(state.frame.clone());
            frames.push(window.receipt(session_id, state));
        }
        if agents.options.is_none() && agents.discovery.as_ref().is_none_or(AbortHandle::is_finished) {
            let launch = agents.launch.clone();
            agents.discovery = Some(agents.tasks.spawn(async move {
                match launch.spec(DISCOVERY_ID).await {
                    Ok(spec) => acp::discover_options(spec, &launch.outbound).await,
                    Err(error) => warn!(error = ?error, "cannot start the options query"),
                }
            }));
        }
        return frames;
    } else if let Some(error) = message.error {
        warn!(code = error.code, reason = ?acp::capped(&error.message), "host refused a message");
    }

    Vec::new()
}

fn differs(session: &protocol::AgentOptions, default: &protocol::AgentOptions) -> bool {
    session.models != default.models || session.efforts != default.efforts
}

fn options_frame(options: &protocol::AgentOptions) -> String {
    json!({ "jsonrpc": "2.0", "method": protocol::RUNNER_OPTIONS, "params": options }).to_string()
}

fn state_frame(state: &SessionState) -> String {
    json!({ "jsonrpc": "2.0", "method": protocol::SESSION_STATE, "params": state }).to_string()
}

fn outbound_frame(message: &Outbound, next_id: &mut u64) -> String {
    match message {
        Outbound::Options(options) => options_frame(options),
        Outbound::State(state) => state_frame(state),
        Outbound::Quota(quota) => {
            json!({ "jsonrpc": "2.0", "method": protocol::RUNNER_QUOTA, "params": quota }).to_string()
        }
        Outbound::Entries(entries) => {
            let id = *next_id;
            *next_id += 1;

            protocol::request(id, protocol::SESSION_ENTRIES, entries)
        }
        Outbound::Steered { request_id, reply } => protocol::reply(request_id, reply),
        Outbound::McpStatus(status) => protocol::notification(protocol::MCP_STATUS, status),
    }
}

pub async fn login(options: &LoginOptions, credentials: &Path) -> i32 {
    let name = match name_or_host(options.name.as_deref()).await {
        Ok(name) => name,
        Err(error) => {
            error!("{error}");
            return 2;
        }
    };

    match sign_in(options, &name, credentials).await {
        Ok(()) => 0,
        Err(error) => {
            error!("{error}");
            1
        }
    }
}

async fn sign_in(options: &LoginOptions, name: &str, credentials: &Path) -> Result<(), LoginError> {
    let url = base_url(&options.url);
    let credential = if options.device {
        oauth::device_flow(&url, CLIENT_ID).await?
    } else {
        oauth::browser_flow(&url, CLIENT_ID, oauth::open_browser).await?
    };
    let user = oauth::user_name(&url, &credential.access_token).await?;
    oauth::store(credentials, &credential_key(&options.url, name), credential).await?;
    writeln!(io::stdout(), "Signed in as {user}. Runner name: {name}.")?;

    Ok(())
}

pub async fn name_or_host(name: Option<&str>) -> Result<String, String> {
    match name {
        Some(name) => Ok(name.to_owned()),
        None => host_name().await,
    }
}

fn sign_in_hint(url: &Url, name: &str) -> String {
    format!(
        "Sign in again: denrei-runner login --url {} --name {name}",
        base_url(url)
    )
}

pub fn check_labels(options: &RunOptions) -> Result<(), String> {
    let is_reserved = options
        .labels
        .iter()
        .any(|(key, _)| RESERVED_LABELS.contains(&key.as_str()));

    if is_reserved {
        return Err("the labels os, arch and sandbox are set by the runner".into());
    }
    if options.label_map().len() > MAX_CUSTOM_LABELS {
        return Err("too many labels".into());
    }

    Ok(())
}

async fn prepare(options: &RunOptions) -> Result<(String, Stop, PathBuf), i32> {
    check_labels(options).map_err(|error| {
        error!("{error}");
        2
    })?;

    let name = name_or_host(options.name.as_deref()).await.map_err(|error| {
        error!("{error}");
        2
    })?;
    let stop = Stop::new().map_err(|error| {
        error!(%error, "cannot listen for signals");
        2
    })?;
    // After an upgrade in place, asking later would name a deleted file.
    let executable = std::env::current_exe().map_err(|error| {
        error!(%error, "cannot find the runner's own program");
        2
    })?;

    Ok((name, stop, executable))
}

pub async fn run(options: &RunOptions, credentials: &Path, timing: &Timing) -> i32 {
    let host = match options
        .check_command()
        .and_then(|()| Host::new(options.agent_command.clone()).map_err(|error| error.to_string()))
    {
        Ok(host) => Arc::new(host),
        Err(error) => {
            error!("{error}");
            return 2;
        }
    };
    let (name, mut stop, executable) = match prepare(options).await {
        Ok(prepared) => prepared,
        Err(code) => return code,
    };

    let account = Arc::new(Account {
        url: options.url.clone(),
        name,
        credentials: credentials.to_owned(),
    });
    let (outbound, inbox) = mpsc::channel(OUTBOUND_CAPACITY);
    let mut agents = Agents {
        sessions: HashMap::new(),
        seen_prompts: HashSet::new(),
        live: BTreeSet::new(),
        last_states: HashMap::new(),
        unconfirmed: Vec::new(),
        options: None,
        discovery: None,
        quota: None,
        tasks: JoinSet::new(),
        launch: Launch {
            forwarder: Forwarder::new(Arc::clone(&account), outbound.clone(), mcp::guarded),
            proxy: options.proxy,
            account: Arc::clone(&account),
            workspace: options.workspace.clone(),
            host,
            outbound,
            executable,
            folders: Arc::default(),
        },
        inbox,
    };
    let (stop_refreshing, stopped) = oneshot::channel();
    let refresher = tokio::spawn(keep_fresh(Arc::clone(&account), timing.refresh_every, stopped));

    let code = connect_loop(options, &account, timing, &mut stop, &mut agents).await;

    agents.launch.host.shutdown();
    agents.inbox.close();
    while agents.tasks.join_next().await.is_some() {}

    drop(stop_refreshing);
    let _ = refresher.await;

    code
}

async fn keep_fresh(account: Arc<Account>, every: Duration, mut stopped: oneshot::Receiver<()>) {
    loop {
        tokio::select! {
            () = sleep(every) => {}
            _ = &mut stopped => return,
        }

        if let Err(error) = account.token(every).await {
            warn!(%error, "cannot refresh the sign-in");
        }
    }
}

async fn connect_loop(
    options: &RunOptions,
    account: &Account,
    timing: &Timing,
    stop: &mut Stop,
    agents: &mut Agents,
) -> i32 {
    let mut backoff = Backoff::new();
    let mut unauthorized = false;
    loop {
        let uptime = match attempt(options, account, timing, stop, &mut unauthorized, agents).await {
            Ok(uptime) => uptime,
            Err(code) => return code,
        };

        if !wait_to_reconnect(backoff.next_delay(uptime), stop).await {
            return 0;
        }
    }
}

async fn attempt(
    options: &RunOptions,
    account: &Account,
    timing: &Timing,
    stop: &mut Stop,
    unauthorized: &mut bool,
    agents: &mut Agents,
) -> Result<Duration, i32> {
    let min_valid = if *unauthorized {
        Duration::MAX
    } else {
        CONNECT_MIN_VALID
    };
    let Some(credential) = stored_credential(account, min_valid).await? else {
        return Ok(Duration::ZERO);
    };

    let request = build_request(options, &credential.access_token).map_err(|error| {
        error!(%error, "invalid configuration");
        2
    })?;
    let hint = sign_in_hint(&account.url, &account.name);

    let Some(connected) = connect(options, &account.name, &request, stop).await else {
        return Err(0);
    };

    match connected {
        Ok((socket, _)) => {
            info!("connected");
            *unauthorized = false;
            let connected_at = Instant::now();
            match session(socket, options, &account.name, timing, stop, &hint, agents).await {
                End::Exit(code) => Err(code),
                End::Reconnect => Ok(connected_at.elapsed()),
            }
        }
        Err(error) => refused(&error, unauthorized, &hint),
    }
}

async fn stored_credential(account: &Account, min_valid: Duration) -> Result<Option<oauth::Credential>, i32> {
    match account.token(min_valid).await {
        Ok(credential) => Ok(Some(credential)),
        Err(LoginError::NotSignedIn) => {
            error!(
                "Not signed in. Run `denrei-runner login --url {} --name {}`.",
                base_url(&account.url),
                account.name
            );
            Err(2)
        }
        Err(error) => {
            warn!(%error, "cannot read the sign-in");
            Ok(None)
        }
    }
}

fn refused(error: &Error, unauthorized: &mut bool, hint: &str) -> Result<Duration, i32> {
    let Error::Http(response) = error else {
        return retry(error);
    };
    let status = response.status().as_u16();

    if status == UNAUTHORIZED && !*unauthorized {
        *unauthorized = true;
        warn!("host answered 401, trying the stored sign-in again");
        return Ok(Duration::ZERO);
    }
    if !STOP_STATUSES.contains(&status) {
        return retry(error);
    }

    log_refusal(response);
    if status == UNAUTHORIZED {
        error!("{hint}");
    }

    Err(1)
}

fn retry(error: &Error) -> Result<Duration, i32> {
    warn!(error = %format_args!("{error:#}"), "connect failed");

    Ok(Duration::ZERO)
}

async fn wait_to_reconnect(delay: Duration, stop: &mut Stop) -> bool {
    warn!(delay_ms = delay.as_millis() as u64, "reconnecting");

    tokio::select! {
        () = sleep(delay) => true,
        () = stop.recv() => false,
    }
}

async fn connect(
    options: &RunOptions,
    name: &str,
    request: &Request<()>,
    stop: &mut Stop,
) -> Option<Result<Connected, Error>> {
    info!(
        url = %options.url.origin().ascii_serialization(),
        name,
        "connecting"
    );

    tokio::select! {
        connected = connect_async_with_config(request.clone(), Some(websocket_config()), false) => Some(connected),
        () = stop.recv() => None,
    }
}

fn websocket_config() -> WebSocketConfig {
    WebSocketConfig::default()
        .max_message_size(Some(protocol::MAX_MESSAGE_BYTES))
        .max_frame_size(Some(protocol::MAX_MESSAGE_BYTES))
}

fn log_refusal(response: &Response<Option<Vec<u8>>>) {
    let body = response.body().as_deref().unwrap_or_default();
    let body = acp::capped(&String::from_utf8_lossy(body));

    error!(status = response.status().as_u16(), body = ?body, "host refused the connection");
}

fn build_request(options: &RunOptions, access_token: &str) -> Result<Request<()>, String> {
    let mut url = options.url.clone();
    let scheme = if url.scheme() == "https" { "wss" } else { "ws" };
    url.set_scheme(scheme)
        .map_err(|()| "the URL scheme is not supported".to_string())?;
    url.set_path("/runner/ws");

    let mut request = url.as_str().into_client_request().map_err(|error| error.to_string())?;

    let mut authorization = HeaderValue::from_str(&format!("Bearer {access_token}"))
        .map_err(|_| "the access token is not a valid header value")?;
    authorization.set_sensitive(true);

    request.headers_mut().insert(header::AUTHORIZATION, authorization);

    Ok(request)
}

fn hello(options: &RunOptions, name: &str, running: Vec<String>, checkouts: Vec<String>) -> Hello {
    let mut labels = vec![
        format!("os={}", std::env::consts::OS),
        format!("arch={}", std::env::consts::ARCH),
        "sandbox=host".to_owned(),
    ];
    labels.extend(
        options
            .label_map()
            .into_iter()
            .map(|(key, value)| format!("{key}={value}")),
    );

    Hello {
        name: name.to_owned(),
        labels,
        runner_version: env!("CARGO_PKG_VERSION").to_owned(),
        max_running: options.max_running,
        running: Some(running),
        checkouts,
    }
}

fn hello_refusal(text: &str) -> Option<String> {
    let incoming: Incoming = serde_json::from_str(text).ok()?;
    let error = incoming.error?;
    if incoming.id != Some(json!(HELLO_ID)) || error.code != protocol::INVALID_PARAMS {
        return None;
    }

    Some(acp::capped(&error.message))
}

async fn session(
    mut socket: Socket,
    options: &RunOptions,
    name: &str,
    timing: &Timing,
    stop: &mut Stop,
    hint: &str,
    agents: &mut Agents,
) -> End {
    let checkouts = checkouts(&options.workspace).await;
    let hello = hello(options, name, agents.running(), checkouts);
    let message = protocol::request(HELLO_ID, protocol::HELLO, &hello);
    let mut window = SendWindow::new();
    if let Err(error) = window.send(&mut socket, message).await {
        return connection_failed(&error);
    }

    let mut last_seen = Instant::now();
    let mut answered = false;
    loop {
        tokio::select! {
            frame = socket.next() => {
                last_seen = Instant::now();
                match frame {
                    Some(Ok(Message::Text(text))) => {
                        if let Some(reason) = hello_refusal(&text) {
                            error!(reason = ?reason, "host refused the hello");
                            close(&mut socket, "runner stopped", timing).await;
                            return End::Exit(2);
                        }
                        for reply in route(agents, &text, &mut answered, &mut window) {
                            if let Err(error) = window.send(&mut socket, reply).await {
                                return connection_failed(&error);
                            }
                        }
                    }
                    Some(Ok(Message::Close(frame))) => return host_closed(frame, hint),
                    Some(Ok(_)) => {}
                    Some(Err(error)) => return connection_failed(&error),
                    None => return connection_failed(&"host dropped the connection"),
                }
            }
            Some(message) = agents.inbox.recv(), if answered => {
                if let Err(error) = window.send_outbound(&mut socket, agents, message).await {
                    return connection_failed(&error);
                }
            }
            () = sleep_until(last_seen + timing.ping_timeout) => return connection_failed(&"host went silent"),
            () = stop.recv() => {
                close(&mut socket, "runner stopped", timing).await;
                return End::Exit(0);
            }
        }
    }
}

fn connection_failed(error: &impl Display) -> End {
    warn!(error = %format_args!("{error:#}"), "connection lost");

    End::Reconnect
}

fn host_closed(frame: Option<CloseFrame>, hint: &str) -> End {
    let Some(frame) = frame else {
        return connection_failed(&"host closed the connection without a code");
    };

    let code = u16::from(frame.code);
    let reason = frame.reason.as_str();
    if !STOP_CLOSE_CODES.contains(&code) {
        warn!(code, ?reason, "host closed the connection");
        return End::Reconnect;
    }

    error!(code, ?reason, "host closed the connection");
    if code == CLOSE_UNAUTHENTICATED {
        error!("{hint}");
    }

    End::Exit(1)
}

async fn close(socket: &mut Socket, reason: &str, timing: &Timing) {
    let frame = CloseFrame {
        code: CLOSE_NORMAL.into(),
        reason: reason.into(),
    };

    if socket.send(Message::Close(Some(frame))).await.is_ok() {
        let _ = timeout(timing.close_wait, async {
            while let Some(Ok(_)) = socket.next().await {}
        })
        .await;
    }
}
