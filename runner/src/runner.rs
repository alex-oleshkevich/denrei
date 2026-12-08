use std::fmt::Display;
use std::io::{self, Write};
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
use tokio_tungstenite::tungstenite::http::{HeaderValue, header};
use tokio_tungstenite::tungstenite::protocol::CloseFrame;
use tokio_tungstenite::tungstenite::{Error, Message};
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async};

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
const RESERVED_LABELS: [&str; 2] = ["os", "arch"];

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
        tokio::select! {
            _ = self.interrupt.recv() => {}
            _ = self.terminate.recv() => {}
            _ = self.hangup.recv() => {}
        }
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
        say("the labels os and arch are set by the runner");
        return 2;
    }

    let request = match build_request(options, token) {
        Ok(request) => request,
        Err(error) => {
            say(error);
            return 2;
        }
    };

    let mut stop = match Stop::new() {
        Ok(stop) => stop,
        Err(error) => {
            say(format!("cannot listen for signals: {error}"));
            return 2;
        }
    };

    let mut backoff = Backoff::new();
    loop {
        let mut uptime = Duration::ZERO;

        match connect_async(request.clone()).await {
            Ok((socket, _)) => {
                say(format!("connected to {}", options.url.host_str().unwrap_or_default()));
                let connected_at = Instant::now();
                match session(socket, options, timing, &mut stop).await {
                    End::Exit(code) => return code,
                    End::Reconnect => uptime = connected_at.elapsed(),
                }
            }
            Err(Error::Http(response)) if STOP_STATUSES.contains(&response.status().as_u16()) => {
                let body = response.body().as_deref().unwrap_or_default();
                say(format!(
                    "host refused: {} {}",
                    response.status(),
                    String::from_utf8_lossy(body)
                ));
                return 1;
            }
            Err(error) => say(format!("cannot connect to {}: {error}", request.uri())),
        }

        tokio::select! {
            () = sleep(backoff.next_delay(uptime)) => {}
            () = stop.recv() => return 0,
        }
    }
}

fn build_request(options: &Options, token: &str) -> Result<tokio_tungstenite::tungstenite::http::Request<()>, String> {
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
        Err(error) => {
            say(format!("cannot start the agent: {error}"));
            close(&mut socket, "runner stopped", timing).await;
            return End::Exit(1);
        }
    };

    let mut last_seen = Instant::now();
    loop {
        tokio::select! {
            frame = socket.next() => {
                last_seen = Instant::now();
                match frame {
                    Some(Ok(Message::Text(text))) => {
                        if let Err(TrySendError::Full(_)) = agent.input.try_send(text.to_string()) {
                            say("the agent does not read its input");
                            close(&mut socket, "runner stopped", timing).await;
                            return End::Exit(1);
                        }
                    }
                    Some(Ok(Message::Close(frame))) => return host_closed(frame),
                    Some(Ok(_)) => {}
                    Some(Err(_)) | None => return End::Reconnect,
                }
            }
            Some(output) = agent.lines.recv() => match output {
                AgentOutput::Line(line) => {
                    if socket.send(Message::text(line)).await.is_err() {
                        return End::Reconnect;
                    }
                }
                AgentOutput::TooLong => {
                    say("the agent wrote a line that is too long");
                    close(&mut socket, "runner stopped", timing).await;
                    return End::Exit(1);
                }
            },
            status = agent.child.wait() => return agent_exited(&mut socket, &mut agent.lines, status, timing).await,
            () = sleep_until(last_seen + timing.ping_timeout) => return End::Reconnect,
            () = stop.recv() => {
                close(&mut socket, "runner stopped", timing).await;
                return End::Exit(0);
            }
        }
    }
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
        return End::Reconnect;
    };

    let code = u16::from(frame.code);
    match code {
        4401 => say("the API key is revoked or expired: create a new API key"),
        4403 => say("agent removed"),
        4409 | 4422 | 4429 | 1003 | 1009 => say(format!("host closed the connection ({code}): {}", frame.reason)),
        _ => return End::Reconnect,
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
        Ok((Some(code), _)) => (format!("agent exited (code {code})"), code),
        Ok((None, signal)) => (
            "agent killed by signal".to_string(),
            SIGNAL_EXIT_BASE + signal.unwrap_or(0),
        ),
        Err(_) => ("agent status unavailable".to_string(), 1),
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

fn say(message: impl Display) {
    let _ = writeln!(io::stderr(), "{message}");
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
