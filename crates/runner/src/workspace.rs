use std::fs::Metadata;
use std::io;
use std::os::unix::fs::MetadataExt;
use std::os::unix::net::SocketAddr;
use std::path::{Path, PathBuf};

use tokio::fs::{self, DirBuilder};

use crate::git;
use crate::options::RunOptions;

const DATA_DIR_MODE: u32 = 0o700;
const OTHER_ACCESS: u32 = 0o077;
const OTHER_WRITE: u32 = 0o022;
const UUID_LENGTH: usize = 36;
const UUID_HYPHENS: [usize; 4] = [8, 13, 18, 23];

pub async fn prepare_session(workspace: &Path, session_id: &str) -> io::Result<PathBuf> {
    check_session_id(session_id)?;
    check_workspace_path(workspace)?;
    let owner = check_managed_dir(workspace, OTHER_WRITE, None).await?;
    let sessions = workspace.join("sessions");
    prepare_sessions(&sessions, owner.uid()).await?;

    let work_dir = sessions.join(session_id);
    create_private_dir(&work_dir, false).await?;
    check_managed_dir(&work_dir, OTHER_WRITE, Some(owner.uid())).await?;

    Ok(work_dir)
}

pub async fn prepare_host(options: &mut RunOptions) -> Result<(), String> {
    options.workspace = prepare_workspace(&options.workspace)
        .await
        .map_err(|error| format!("cannot prepare --workspace {}: {error}", options.workspace.display()))?;

    Ok(())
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

async fn prepare_workspace(workspace: &Path) -> io::Result<PathBuf> {
    if workspace.to_str().is_none_or(|path| path.contains(':')) {
        return Err(io::Error::other("workspace paths must be UTF-8 paths without ':'"));
    }

    let mut existing = workspace;
    while !existing.as_os_str().is_empty() && !path_exists(existing).await? {
        if existing.ends_with("..") {
            return Err(io::Error::other(
                "use a --workspace path without '..' after a missing directory",
            ));
        }
        if existing.ends_with(".git") {
            return Err(io::Error::other(
                "this path would create a Git checkout marker. Use a separate directory for --workspace",
            ));
        }
        existing = existing.parent().unwrap_or(Path::new(""));
    }

    if existing != workspace {
        if existing.as_os_str().is_empty() {
            existing = Path::new(".");
        }
        let parent = fs::canonicalize(existing).await?;
        check_workspace_path(&parent)?;
        check_outside_checkout(&parent).await?;
        create_private_dir(workspace, true).await?;
    }

    let workspace = fs::canonicalize(workspace).await?;
    check_workspace_path(&workspace)?;
    SocketAddr::from_pathname(git::socket_path(&workspace, &"0".repeat(UUID_LENGTH))).map_err(|_| {
        io::Error::other("this path is too long. Use a shorter one for --workspace, such as ~/denrei-work")
    })?;
    if let Err(error) = check_outside_checkout(&workspace).await {
        if error.kind() == io::ErrorKind::PermissionDenied {
            check_managed_dir(&workspace, OTHER_WRITE, None).await?;
        }
        return Err(error);
    }
    let owner = check_managed_dir(&workspace, OTHER_WRITE, None).await?;
    prepare_sessions(&workspace.join("sessions"), owner.uid()).await?;

    Ok(workspace)
}

async fn check_outside_checkout(path: &Path) -> io::Result<()> {
    for ancestor in path.ancestors() {
        if path_exists(&ancestor.join(".git")).await? {
            return Err(io::Error::other(
                "this path is inside a Git checkout. Use a separate directory for --workspace, such as ~/denrei-work",
            ));
        }
    }
    Ok(())
}

pub(crate) fn check_workspace_path(path: &Path) -> io::Result<()> {
    if !path.is_absolute() || path.to_str().is_none_or(|path| path.contains(':')) {
        return Err(io::Error::other(
            "workspace and session paths must be absolute UTF-8 paths without ':'",
        ));
    }
    Ok(())
}

pub(crate) async fn create_private_dir(path: &Path, recursive: bool) -> io::Result<()> {
    match DirBuilder::new()
        .mode(DATA_DIR_MODE)
        .recursive(recursive)
        .create(path)
        .await
    {
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => Ok(()),
        result => result,
    }
}

async fn prepare_sessions(sessions: &Path, uid: u32) -> io::Result<()> {
    create_private_dir(sessions, false).await?;
    check_managed_dir(sessions, OTHER_ACCESS, Some(uid)).await.map(drop)
}

async fn check_managed_dir(path: &Path, forbidden_mode: u32, uid: Option<u32>) -> io::Result<Metadata> {
    let metadata = fs::symlink_metadata(path).await?;
    if !metadata.is_dir() {
        return Err(io::Error::other(format!(
            "{} must be a directory without a symlink",
            path.display()
        )));
    }
    if uid.is_none() && metadata.uid() == 0 {
        return Err(io::Error::other("the workspace must be owned by a normal user"));
    }
    if uid.is_some_and(|uid| metadata.uid() != uid) {
        return Err(io::Error::other(format!(
            "{} must have the same owner as --workspace",
            path.display()
        )));
    }
    if metadata.mode() & (DATA_DIR_MODE | forbidden_mode) != DATA_DIR_MODE {
        return Err(io::Error::other(format!(
            "{} has unsafe or insufficient permissions. If you own this directory, run chmod 700 on it, or choose another --workspace",
            path.display()
        )));
    }
    Ok(metadata)
}

async fn path_exists(path: &Path) -> io::Result<bool> {
    match fs::symlink_metadata(path).await {
        Ok(_) => Ok(true),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error),
    }
}
