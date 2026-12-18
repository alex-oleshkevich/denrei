use std::fs::Permissions;
use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};

const EXECUTABLE_MODE: u32 = 0o755;
const SCRATCH_MODE: u32 = 0o700;

pub const DOCKER_OK: &str = "#!/bin/sh\necho \"$@\" >> \"$0.log\"\n";

static SCRATCH_COUNT: AtomicU64 = AtomicU64::new(0);

pub struct Scratch {
    pub root: PathBuf,
}

impl Scratch {
    pub fn new(label: &str) -> Self {
        let number = SCRATCH_COUNT.fetch_add(1, Ordering::Relaxed);
        let root = std::env::temp_dir().join(format!("denrei-runner-{label}-{}-{number}", std::process::id()));
        std::fs::DirBuilder::new().mode(SCRATCH_MODE).create(&root).unwrap();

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
