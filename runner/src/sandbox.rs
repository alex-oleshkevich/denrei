use std::fs::Permissions;
use std::io;
use std::os::unix::fs::{MetadataExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use tokio::io::{AsyncBufReadExt, AsyncReadExt, BufReader};
use tokio::process::{Child, ChildStderr, ChildStdin, ChildStdout, Command};
use tokio::time::{sleep, timeout};
use tracing::info;

use crate::options::RunOptions;

const PIDS_LIMIT: u32 = 1024;
const STOP_SECONDS: u32 = 10;
const REMOVE_WAIT: Duration = Duration::from_secs(10);
const REMOVE_POLL: Duration = Duration::from_millis(100);
const MAX_STDERR_BYTES: u64 = 64 * 1024;
const DATA_DIR_MODE: u32 = 0o700;
const SANDBOX_ENV_NAMES: [&str; 6] = [
    "HOME",
    "PATH",
    "GIT_AUTHOR_NAME",
    "GIT_AUTHOR_EMAIL",
    "GIT_COMMITTER_NAME",
    "GIT_COMMITTER_EMAIL",
];

const UUID_LENGTH: usize = 36;
const UUID_HYPHENS: [usize; 4] = [8, 13, 18, 23];

pub struct SandboxSpec {
    pub runner: String,
    pub session_id: String,
    pub data_dir: PathBuf,
    pub uid: u32,
    pub gid: u32,
    pub cpus: String,
    pub memory: String,
    pub image: String,
    pub agent_name: String,
    pub agent_email: String,
    pub env: Vec<String>,
}

pub struct Sandbox {
    pub child: Child,
    pub stdin: ChildStdin,
    pub stdout: ChildStdout,
}

pub fn slug(runner_name: &str) -> String {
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

pub fn container_name(runner: &str, session_id: &str) -> String {
    format!("denrei-{runner}-{session_id}")
}

pub fn home_volume(runner: &str, session_id: &str) -> String {
    format!("{}-home", container_name(runner, session_id))
}

pub fn data_dir(runner: &str) -> Result<PathBuf, String> {
    let data_home = std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".local").join("share")))
        .ok_or("Set XDG_DATA_HOME or HOME.")?;

    Ok(data_home.join("denrei-runner").join(runner))
}

pub fn run_args(spec: &SandboxSpec) -> Vec<String> {
    let clone = clone_dir(&spec.data_dir, &spec.session_id);
    let identity = |field: &str, value: &str| format!("GIT_{field}={value}");
    let flags = [
        ("--name", container_name(&spec.runner, &spec.session_id)),
        ("--label", format!("denrei.runner={}", spec.runner)),
        ("--label", format!("denrei.session={}", spec.session_id)),
        ("--user", format!("{}:{}", spec.uid, spec.gid)),
        ("--cpus", spec.cpus.clone()),
        ("--memory", spec.memory.clone()),
        ("--pids-limit", PIDS_LIMIT.to_string()),
        ("--cap-drop", "ALL".to_owned()),
        ("--security-opt", "no-new-privileges".to_owned()),
        ("-v", format!("{}:/work", clone.display())),
        (
            "-v",
            format!("{}:/home/agent", home_volume(&spec.runner, &spec.session_id)),
        ),
        ("-e", "HOME=/home/agent".to_owned()),
        ("-w", "/work".to_owned()),
        ("-e", identity("AUTHOR_NAME", &spec.agent_name)),
        ("-e", identity("AUTHOR_EMAIL", &spec.agent_email)),
        ("-e", identity("COMMITTER_NAME", &spec.agent_name)),
        ("-e", identity("COMMITTER_EMAIL", &spec.agent_email)),
    ];

    ["run", "-i", "--init", "--rm"]
        .into_iter()
        .map(String::from)
        .chain(flags.into_iter().flat_map(|(flag, value)| [flag.to_owned(), value]))
        .chain(spec.env.iter().flat_map(|name| ["-e".to_owned(), name.clone()]))
        .chain([spec.image.clone()])
        .collect()
}

pub fn start(spec: &SandboxSpec) -> io::Result<Sandbox> {
    check_session_id(&spec.session_id)?;
    let mut child = Command::new("docker")
        .args(run_args(spec))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()?;

    let (Some(stdin), Some(stdout), Some(stderr)) = (child.stdin.take(), child.stdout.take(), child.stderr.take())
    else {
        return Err(io::Error::other("docker did not open its pipes"));
    };
    tokio::spawn(log_stderr(spec.session_id.clone(), stderr));

    Ok(Sandbox { child, stdin, stdout })
}

pub async fn stop(name: &str) -> io::Result<()> {
    docker(&["stop", "-t", &STOP_SECONDS.to_string(), name])
        .await
        .map(drop)
        .map_err(io::Error::other)
}

pub async fn remove(name: &str) -> io::Result<()> {
    let filter = format!("name=^{name}$");

    timeout(REMOVE_WAIT, async {
        loop {
            // `--rm` can win the race, so `rm -f` fails while the container is still going away
            let _ = docker(&["rm", "-f", name]).await;
            if docker(&["ps", "-aq", "--filter", &filter])
                .await
                .map_err(io::Error::other)?
                .trim()
                .is_empty()
            {
                return Ok(());
            }
            sleep(REMOVE_POLL).await;
        }
    })
    .await
    .map_err(|_| io::Error::other("the container was not removed in time"))?
}

pub async fn sweep(runner: &str) -> Result<(), String> {
    let label = format!("label=denrei.runner={runner}");
    let left = docker(&["ps", "-aq", "--filter", &label])
        .await
        .map_err(|error| format!("cannot remove old containers: {error}"))?;

    let mut arguments = vec!["rm", "-f"];
    arguments.extend(left.split_whitespace());
    if arguments.len() == 2 {
        return Ok(());
    }

    docker(&arguments).await.map(drop).or_else(|error| {
        // `--rm` removes exited containers concurrently, so `rm -f` can lose that race
        if error.contains("is already in progress") {
            return Ok(());
        }
        Err(format!("cannot remove old containers: {error}"))
    })
}

pub async fn prepare_clone(workspace: &Path, data_dir: &Path, session_id: &str) -> io::Result<PathBuf> {
    check_session_id(session_id)?;
    let clone = clone_dir(data_dir, session_id);

    if !tokio::fs::try_exists(&clone).await? {
        let output = Command::new("git")
            .args(["clone", "--local", "--no-hardlinks", "--dissociate", "--"])
            .arg(workspace)
            .arg(&clone)
            .output()
            .await?;
        if !output.status.success() {
            return Err(io::Error::other(first_line(&output.stderr)));
        }
    }

    Ok(clone)
}

pub async fn prepare_host(options: &RunOptions, runner_name: &str) -> Result<(), String> {
    check_env(&options.env)?;

    let runner = slug(runner_name);
    prepare_data_dir(&data_dir(&runner)?).await?;

    if !is_work_tree(&options.workspace).await {
        return Err(format!(
            "--workspace must be a git repository: {}",
            options.workspace.display()
        ));
    }

    docker(&["info"])
        .await
        .map_err(|error| format!("Docker is not running: {error}"))?;
    ensure_image(&options.image).await?;

    sweep(&runner).await
}

pub fn check_session_id(session_id: &str) -> io::Result<()> {
    let is_uuid = session_id.len() == UUID_LENGTH
        && session_id.bytes().enumerate().all(|(index, byte)| {
            if UUID_HYPHENS.contains(&index) {
                byte == b'-'
            } else {
                byte.is_ascii_hexdigit()
            }
        });
    if is_uuid {
        return Ok(());
    }

    Err(io::Error::new(io::ErrorKind::InvalidInput, "session id is not a UUID"))
}

fn clone_dir(data_dir: &Path, session_id: &str) -> PathBuf {
    data_dir.join("sessions").join(session_id)
}

fn check_env(names: &[String]) -> Result<(), String> {
    for name in names {
        if !is_variable_name(name) {
            return Err("--env takes a variable name; the value comes from the runner's environment".into());
        }
        if SANDBOX_ENV_NAMES.contains(&name.as_str()) {
            return Err(format!("{name} is set by the sandbox; pass another name with --env"));
        }
        if std::env::var_os(name).is_none() {
            return Err(format!("{name} is not set"));
        }
    }

    Ok(())
}

fn is_variable_name(name: &str) -> bool {
    let mut bytes = name.bytes();

    bytes
        .next()
        .is_some_and(|first| first.is_ascii_alphabetic() || first == b'_')
        && bytes.all(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
}

async fn prepare_data_dir(dir: &Path) -> Result<(), String> {
    let failed = |error: io::Error| format!("cannot prepare {}: {error}", dir.display());

    tokio::fs::create_dir_all(dir).await.map_err(failed)?;
    tokio::fs::set_permissions(dir, Permissions::from_mode(DATA_DIR_MODE))
        .await
        .map_err(failed)?;

    if tokio::fs::metadata(dir).await.map_err(failed)?.uid() == 0 {
        return Err("run denrei-runner as a normal user".into());
    }

    Ok(())
}

async fn is_work_tree(dir: &Path) -> bool {
    Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(["rev-parse", "--is-inside-work-tree"])
        .output()
        .await
        .is_ok_and(|output| output.stdout.trim_ascii() == b"true")
}

async fn ensure_image(image: &str) -> Result<(), String> {
    if docker(&["image", "inspect", image]).await.is_ok() {
        return Ok(());
    }

    info!(image, "pulling the agent image");
    docker(&["pull", image])
        .await
        .map(drop)
        .map_err(|error| format!("cannot use image {image}: {error}"))
}

async fn docker(arguments: &[&str]) -> Result<String, String> {
    let output = Command::new("docker")
        .args(arguments)
        .output()
        .await
        .map_err(|error| format!("cannot run docker: {error}"))?;

    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    } else {
        Err(first_line(&output.stderr))
    }
}

fn first_line(stderr: &[u8]) -> String {
    String::from_utf8_lossy(stderr)
        .lines()
        .next()
        .unwrap_or("no error output")
        .trim()
        .to_owned()
}

async fn log_stderr(session_id: String, stderr: ChildStderr) {
    let mut logged = BufReader::new(stderr.take(MAX_STDERR_BYTES));
    let mut line = Vec::new();

    loop {
        line.clear();
        match logged.read_until(b'\n', &mut line).await {
            Ok(0) | Err(_) => break,
            Ok(_) => {
                let text = String::from_utf8_lossy(&line);
                info!(%session_id, line = ?text.trim_end(), "agent stderr");
            }
        }
    }

    let _ = tokio::io::copy(&mut logged.into_inner().into_inner(), &mut tokio::io::sink()).await;
}
