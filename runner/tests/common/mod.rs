use std::fs::Permissions;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use tokio::process::Command;

const EXECUTABLE_MODE: u32 = 0o755;

pub const DOCKER_OK: &str = "#!/bin/sh\necho \"$@\" >> \"$0.log\"\n";

static SCRATCH_COUNT: AtomicU64 = AtomicU64::new(0);

pub struct Scratch {
    pub root: PathBuf,
}

impl Scratch {
    pub fn new(label: &str) -> Self {
        let number = SCRATCH_COUNT.fetch_add(1, Ordering::Relaxed);
        let root = std::env::temp_dir().join(format!("denrei-runner-{label}-{}-{number}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();

        Self { root }
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

pub fn fake_docker(scratch: &Scratch, script: &str) -> String {
    let bin = scratch.root.join("bin");
    std::fs::create_dir_all(&bin).unwrap();

    let docker = bin.join("docker");
    std::fs::write(&docker, script).unwrap();
    std::fs::set_permissions(&docker, Permissions::from_mode(EXECUTABLE_MODE)).unwrap();

    format!("{}:/usr/bin:/bin", bin.display())
}

pub async fn git_repo(dir: &Path, commits: usize) {
    std::fs::create_dir_all(dir).unwrap();
    git(dir, &["init"]).await;

    for number in 1..=commits {
        std::fs::write(dir.join(format!("file-{number}.txt")), format!("file {number}\n")).unwrap();
        git(dir, &["add", "."]).await;
        git(
            dir,
            &[
                "-c",
                "user.name=Test",
                "-c",
                "user.email=test@example.com",
                "-c",
                "commit.gpgsign=false",
                "commit",
                "-m",
                &format!("commit {number}"),
            ],
        )
        .await;
    }
}

async fn git(dir: &Path, arguments: &[&str]) {
    let output = Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(arguments)
        .output()
        .await
        .unwrap();

    assert!(
        output.status.success(),
        "git {arguments:?} failed: {}",
        String::from_utf8_lossy(&output.stderr)
    );
}
