use std::fmt::Display;
use std::io::{self, Write};
use std::os::unix::process::ExitStatusExt;
use std::path::{Path, PathBuf};
use std::process::{ExitStatus, Stdio};
use std::sync::Arc;
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use denrei_client::login::{self as oauth, LoginError};
use futures_util::{SinkExt, StreamExt};
use serde_json::json;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::TcpStream;
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::signal::unix::{Signal, SignalKind, signal};
use tokio::sync::mpsc::{self, error::TrySendError};
use tokio::sync::oneshot;
use tokio::time::{Instant, sleep, sleep_until, timeout};
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::{HeaderValue, Request, Response, header};
use tokio_tungstenite::tungstenite::protocol::CloseFrame;
use tokio_tungstenite::tungstenite::{Error, Message};
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async};
use tracing::{error, info, warn};
use url::Url;

use crate::options::{LoginOptions, RunOptions, base_url, credential_key, host_name};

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
const MAX_LINE_BYTES: usize = 256 * 1024;
const LINE_QUEUE: usize = 64;
const CLOSE_NORMAL: u16 = 1000;
const STOP_STATUSES: [u16; 4] = [400, 401, 403, 429];
const SIGNAL_EXIT_BASE: i32 = 128;
const REFUSAL_LOG_CHARS: usize = 200;
const STOP_CLOSE_CODES: [u16; 7] = [CLOSE_UNAUTHENTICATED, 4403, 4409, 4422, 4429, 1003, 1009];
const RESERVED_LABELS: [&str; 2] = ["os", "arch"];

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

        delay
    }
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

enum AgentOutput {
    Line(String),
    TooLong,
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

struct Agent {
    child: Child,
    input: mpsc::Sender<String>,
    lines: mpsc::Receiver<AgentOutput>,
}

struct Account {
    url: Url,
    name: String,
    credentials: PathBuf,
}

impl Account {
    async fn token(&self, min_valid: Duration) -> Result<oauth::Credential, LoginError> {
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

async fn name_or_host(name: Option<&str>) -> Result<String, String> {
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

fn uses_reserved_label(options: &RunOptions) -> bool {
    options
        .labels
        .iter()
        .any(|(key, _)| RESERVED_LABELS.contains(&key.as_str()))
}

async fn prepare(options: &RunOptions) -> Result<(String, Stop), i32> {
    if uses_reserved_label(options) {
        error!("the labels os and arch are set by the runner");
        return Err(2);
    }

    let name = name_or_host(options.name.as_deref()).await.map_err(|error| {
        error!("{error}");
        2
    })?;
    let stop = Stop::new().map_err(|error| {
        error!(%error, "cannot listen for signals");
        2
    })?;

    Ok((name, stop))
}

pub async fn run(options: &RunOptions, credentials: &Path, timing: &Timing) -> i32 {
    let (name, mut stop) = match prepare(options).await {
        Ok(prepared) => prepared,
        Err(code) => return code,
    };

    let account = Arc::new(Account {
        url: options.url.clone(),
        name,
        credentials: credentials.to_owned(),
    });
    let (stop_refreshing, stopped) = oneshot::channel();
    let refresher = tokio::spawn(keep_fresh(Arc::clone(&account), timing.refresh_every, stopped));

    let code = connect_loop(options, &account, timing, &mut stop).await;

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

async fn connect_loop(options: &RunOptions, account: &Account, timing: &Timing, stop: &mut Stop) -> i32 {
    let mut backoff = Backoff::new();
    let mut unauthorized = false;
    loop {
        let uptime = match attempt(options, account, timing, stop, &mut unauthorized).await {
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
) -> Result<Duration, i32> {
    let min_valid = if *unauthorized {
        Duration::MAX
    } else {
        CONNECT_MIN_VALID
    };
    let Some(credential) = stored_credential(account, min_valid).await? else {
        return Ok(Duration::ZERO);
    };

    let request = build_request(options, &account.name, &credential.access_token).map_err(|error| {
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
            match session(socket, options, timing, stop, &hint).await {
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
        connected = connect_async(request.clone()) => Some(connected),
        () = stop.recv() => None,
    }
}

fn log_refusal(response: &Response<Option<Vec<u8>>>) {
    let body = response.body().as_deref().unwrap_or_default();
    let body: String = String::from_utf8_lossy(body).chars().take(REFUSAL_LOG_CHARS).collect();

    error!(status = response.status().as_u16(), body = ?body, "host refused the connection");
}

fn build_request(options: &RunOptions, name: &str, access_token: &str) -> Result<Request<()>, String> {
    let mut url = options.url.clone();
    let scheme = if url.scheme() == "https" { "wss" } else { "ws" };
    url.set_scheme(scheme)
        .map_err(|()| "the URL scheme is not supported".to_string())?;
    url.set_path("/runner/ws");

    let mut request = url.as_str().into_client_request().map_err(|error| error.to_string())?;

    let mut authorization = HeaderValue::from_str(&format!("Bearer {access_token}"))
        .map_err(|_| "the access token is not a valid header value")?;
    authorization.set_sensitive(true);
    let hello = HeaderValue::from_str(&hello(options, name)).map_err(|error| error.to_string())?;

    request.headers_mut().insert(header::AUTHORIZATION, authorization);
    request.headers_mut().insert("denrei-runner", hello);

    Ok(request)
}

pub fn hello(options: &RunOptions, name: &str) -> String {
    let mut labels = vec![
        format!("os={}", std::env::consts::OS),
        format!("arch={}", std::env::consts::ARCH),
    ];
    labels.extend(
        options
            .label_map()
            .into_iter()
            .map(|(key, value)| format!("{key}={value}")),
    );

    let hello = json!({ "name": name, "labels": labels });

    URL_SAFE_NO_PAD.encode(hello.to_string())
}

async fn session(mut socket: Socket, options: &RunOptions, timing: &Timing, stop: &mut Stop, hint: &str) -> End {
    let mut agent = match spawn(&options.agent_command) {
        Ok(agent) => agent,
        Err(error) => return abort(&mut socket, &format!("cannot start the agent: {error}"), timing).await,
    };

    let mut last_seen = Instant::now();
    loop {
        tokio::select! {
            frame = socket.next() => {
                last_seen = Instant::now();
                match frame {
                    Some(Ok(Message::Text(text))) => {
                        if let Err(TrySendError::Full(_)) = agent.input.try_send(text.to_string()) {
                            return abort(&mut socket, "the agent does not read its input", timing).await;
                        }
                    }
                    Some(Ok(Message::Close(frame))) => return host_closed(frame, hint),
                    Some(Ok(_)) => {}
                    Some(Err(error)) => return connection_failed(&error),
                    None => return connection_failed(&"host dropped the connection"),
                }
            }
            Some(output) = agent.lines.recv() => match output {
                AgentOutput::Line(line) => {
                    if let Err(error) = socket.send(Message::text(line)).await {
                        return connection_failed(&error);
                    }
                }
                AgentOutput::TooLong => {
                    return abort(&mut socket, "the agent wrote a line that is too long", timing).await;
                }
            },
            status = agent.child.wait() => return agent_exited(&mut socket, &mut agent.lines, status, timing).await,
            () = sleep_until(last_seen + timing.ping_timeout) => return connection_failed(&"host went silent"),
            () = stop.recv() => {
                close(&mut socket, "runner stopped", timing).await;
                return End::Exit(0);
            }
        }
    }
}

async fn abort(socket: &mut Socket, reason: &str, timing: &Timing) -> End {
    error!(reason, "session aborted");
    close(socket, "runner stopped", timing).await;

    End::Exit(1)
}

fn connection_failed(error: &impl Display) -> End {
    warn!(error = %format_args!("{error:#}"), "connection lost");

    End::Reconnect
}

fn spawn(command: &[String]) -> io::Result<Agent> {
    let (program, arguments) = command
        .split_first()
        .ok_or_else(|| io::Error::other("no agent command"))?;

    let mut child = Command::new(program)
        .args(arguments)
        .env_remove("DENREI_TOKEN")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .kill_on_drop(true)
        .spawn()?;
    let stdin = child.stdin.take().ok_or_else(|| io::Error::other("no stdin pipe"))?;
    let stdout = child.stdout.take().ok_or_else(|| io::Error::other("no stdout pipe"))?;

    let (sender, lines) = mpsc::channel(LINE_QUEUE);
    tokio::spawn(read_lines(stdout, sender));

    info!(pid = child.id(), program, "agent started");

    let (input, queued) = mpsc::channel(LINE_QUEUE);
    tokio::spawn(write_lines(stdin, queued));

    Ok(Agent { child, input, lines })
}

async fn read_lines(stdout: ChildStdout, lines: mpsc::Sender<AgentOutput>) {
    let mut reader = BufReader::new(stdout);
    let mut buffer = Vec::new();

    loop {
        buffer.clear();
        let read = (&mut reader)
            .take(MAX_LINE_BYTES as u64 + 1)
            .read_until(b'\n', &mut buffer)
            .await;

        let output = match read {
            Ok(0) | Err(_) => return,
            Ok(_) if buffer.len() > MAX_LINE_BYTES && !buffer.ends_with(b"\n") => AgentOutput::TooLong,
            Ok(_) => {
                let line = String::from_utf8_lossy(&buffer).trim_end().to_string();
                if line.is_empty() {
                    continue;
                }
                AgentOutput::Line(line)
            }
        };

        let too_long = matches!(output, AgentOutput::TooLong);
        if lines.send(output).await.is_err() || too_long {
            return;
        }
    }
}

async fn write_lines(mut stdin: ChildStdin, mut queued: mpsc::Receiver<String>) {
    while let Some(line) = queued.recv().await {
        let written = async {
            stdin.write_all(line.as_bytes()).await?;
            stdin.write_all(b"\n").await?;
            stdin.flush().await
        };
        if written.await.is_err() {
            return;
        }
    }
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

async fn agent_exited(
    socket: &mut Socket,
    lines: &mut mpsc::Receiver<AgentOutput>,
    status: io::Result<ExitStatus>,
    timing: &Timing,
) -> End {
    let (reason, code) = match status.map(|status| (status.code(), status.signal())) {
        Ok((Some(code), _)) => {
            info!(exit_code = code, "agent exited");
            (format!("agent exited (code {code})"), code)
        }
        Ok((None, signal)) => {
            warn!(signal, "agent killed by signal");
            (
                "agent killed by signal".to_string(),
                SIGNAL_EXIT_BASE + signal.unwrap_or(0),
            )
        }
        Err(error) => {
            error!(%error, "agent status unavailable");
            ("agent status unavailable".to_string(), 1)
        }
    };

    let _ = timeout(timing.close_wait, async {
        while let Some(AgentOutput::Line(line)) = lines.recv().await {
            if socket.send(Message::text(line)).await.is_err() {
                break;
            }
        }
    })
    .await;
    close(socket, &reason, timing).await;

    End::Exit(code)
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn backoff_doubles_to_the_cap_and_resets_after_a_long_uptime() {
        // GIVEN failed attempts WHEN the delay is read THEN it is 1 s, 2 s ... capped at 30 s, and 1 s again after 60 s up (AC-5)
        let mut backoff = Backoff::new();
        let seconds: Vec<u64> = (0..7).map(|_| backoff.next_delay(Duration::ZERO).as_secs()).collect();

        assert_eq!(seconds, [1, 2, 4, 8, 16, 30, 30]);
        assert_eq!(backoff.next_delay(BACKOFF_RESET), RECONNECT_FIRST_DELAY);
        assert_eq!(backoff.next_delay(Duration::ZERO), Duration::from_secs(2));
    }
}
