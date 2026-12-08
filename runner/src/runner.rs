use std::fmt::Display;
use std::io;
use std::os::unix::process::ExitStatusExt;
use std::process::{ExitStatus, Stdio};
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use futures_util::{SinkExt, StreamExt};
use serde_json::json;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::TcpStream;
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::signal::unix::{Signal, SignalKind, signal};
use tokio::sync::mpsc::{self, error::TrySendError};
use tokio::time::{Instant, sleep, sleep_until, timeout};
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::{HeaderValue, Request, Response, header};
use tokio_tungstenite::tungstenite::protocol::CloseFrame;
use tokio_tungstenite::tungstenite::{Error, Message};
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async};
use tracing::{error, info, warn};

use crate::options::Options;

const RECONNECT_FIRST_DELAY: Duration = Duration::from_secs(1);
const RECONNECT_MAX_DELAY: Duration = Duration::from_secs(30);
const BACKOFF_RESET: Duration = Duration::from_secs(60);
const PING_TIMEOUT: Duration = Duration::from_secs(30);
const CLOSE_WAIT: Duration = Duration::from_secs(1);
const MAX_LINE_BYTES: usize = 256 * 1024;
const LINE_QUEUE: usize = 64;
const CLOSE_NORMAL: u16 = 1000;
const STOP_STATUSES: [u16; 4] = [400, 401, 403, 429];
const SIGNAL_EXIT_BASE: i32 = 128;
const REFUSAL_LOG_CHARS: usize = 200;
const STOP_CLOSE_CODES: [u16; 7] = [4401, 4403, 4409, 4422, 4429, 1003, 1009];
const RESERVED_LABELS: [&str; 2] = ["os", "arch"];

type Connected = (Socket, Response<Option<Vec<u8>>>);
type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

pub struct Timing {
    pub ping_timeout: Duration,
    pub close_wait: Duration,
}

impl Default for Timing {
    fn default() -> Self {
        Self {
            ping_timeout: PING_TIMEOUT,
            close_wait: CLOSE_WAIT,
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

pub async fn run(options: &Options, token: &str, timing: &Timing) -> i32 {
    if options
        .labels
        .iter()
        .any(|(key, _)| RESERVED_LABELS.contains(&key.as_str()))
    {
        error!("the labels os and arch are set by the runner");
        return 2;
    }

    let request = match build_request(options, token) {
        Ok(request) => request,
        Err(error) => {
            error!(%error, "invalid configuration");
            return 2;
        }
    };

    let mut stop = match Stop::new() {
        Ok(stop) => stop,
        Err(error) => {
            error!(%error, "cannot listen for signals");
            return 2;
        }
    };

    connect_loop(options, &request, timing, &mut stop).await
}

async fn connect_loop(options: &Options, request: &Request<()>, timing: &Timing, stop: &mut Stop) -> i32 {
    let mut backoff = Backoff::new();
    loop {
        let mut uptime = Duration::ZERO;

        let Some(connected) = connect(options, request, stop).await else {
            return 0;
        };

        match connected {
            Ok((socket, _)) => {
                info!("connected");
                let connected_at = Instant::now();
                match session(socket, options, timing, stop).await {
                    End::Exit(code) => return code,
                    End::Reconnect => uptime = connected_at.elapsed(),
                }
            }
            Err(Error::Http(response)) if STOP_STATUSES.contains(&response.status().as_u16()) => {
                log_refusal(&response);
                return 1;
            }
            Err(error) => warn!(error = %format_args!("{error:#}"), "connect failed"),
        }

        if !wait_to_reconnect(backoff.next_delay(uptime), stop).await {
            return 0;
        }
    }
}

async fn wait_to_reconnect(delay: Duration, stop: &mut Stop) -> bool {
    warn!(delay_ms = delay.as_millis() as u64, "reconnecting");

    tokio::select! {
        () = sleep(delay) => true,
        () = stop.recv() => false,
    }
}

async fn connect(options: &Options, request: &Request<()>, stop: &mut Stop) -> Option<Result<Connected, Error>> {
    info!(
        url = %options.url.origin().ascii_serialization(),
        agent = %options.agent,
        name = %options.name,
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

fn build_request(options: &Options, token: &str) -> Result<Request<()>, String> {
    let mut url = options.url.clone();
    let scheme = if url.scheme() == "https" { "wss" } else { "ws" };
    url.set_scheme(scheme)
        .map_err(|()| "the URL scheme is not supported".to_string())?;
    url.set_path("/runner/ws");

    let mut request = url.as_str().into_client_request().map_err(|error| error.to_string())?;

    let mut authorization =
        HeaderValue::from_str(&format!("Bearer {token}")).map_err(|_| "DENREI_TOKEN is not a valid header value")?;
    authorization.set_sensitive(true);
    let hello = HeaderValue::from_str(&hello(options)).map_err(|error| error.to_string())?;

    request.headers_mut().insert(header::AUTHORIZATION, authorization);
    request.headers_mut().insert("denrei-runner", hello);

    Ok(request)
}

pub fn hello(options: &Options) -> String {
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

    let hello = json!({ "agent": options.agent, "name": options.name, "labels": labels });

    URL_SAFE_NO_PAD.encode(hello.to_string())
}

async fn session(mut socket: Socket, options: &Options, timing: &Timing, stop: &mut Stop) -> End {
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
                    Some(Ok(Message::Close(frame))) => return host_closed(frame),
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

fn host_closed(frame: Option<CloseFrame>) -> End {
    let Some(frame) = frame else {
        return connection_failed(&"host closed the connection without a code");
    };

    let code = u16::from(frame.code);
    let reason = frame.reason.as_str();
    if !STOP_CLOSE_CODES.contains(&code) {
        warn!(code, ?reason, "host closed the connection");
        return End::Reconnect;
    }

    let hint = if code == 4401 { "create a new API key" } else { "" };
    error!(code, ?reason, hint, "host closed the connection");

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
