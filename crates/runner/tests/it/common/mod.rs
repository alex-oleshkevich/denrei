use std::os::unix::fs::DirBuilderExt;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};

const SCRATCH_MODE: u32 = 0o700;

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
