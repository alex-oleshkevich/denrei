#![expect(clippy::unwrap_used, reason = "test helpers panic on failure")]

#[path = "../../client/tests/common/fake_http.rs"]
#[expect(
    dead_code,
    reason = "this test starts the binary, which installs its own crypto provider"
)]
mod fake_http;

mod common;

use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};

use common::{DOCKER_OK, Scratch, fake_docker};
use denrei_client::login::read_credentials;
use fake_http::fake_http;
use serde_json::json;
use tokio::process::Command;

const PERMISSION_BITS: u32 = 0o777;
const EXECUTABLE_MODE: u32 = 0o700;

fn config_home(label: &str) -> PathBuf {
    std::env::temp_dir().join(format!("denrei-runner-login-{label}-{}", std::process::id()))
}

fn runner(config_home: &Path) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_denrei-runner"));
    command.env("XDG_CONFIG_HOME", config_home).kill_on_drop(true);

    command
}

fn fake_uname(scratch: &Scratch, script: &str) -> PathBuf {
    let bin = scratch.root.join("bin");
    std::fs::create_dir_all(&bin).unwrap();
    let uname = bin.join("uname");
    std::fs::write(&uname, script).unwrap();
    std::fs::set_permissions(&uname, std::fs::Permissions::from_mode(EXECUTABLE_MODE)).unwrap();

    bin
}

#[tokio::test]
async fn login_with_a_device_code_stores_the_credential() {
    let fake = fake_http(vec![
        (
            200,
            json!({ "device_code": "dc_1", "user_code": "ABCD-EFGH", "verification_uri": "http://host/device", "interval": 0 }),
        ),
        (
            200,
            json!({ "access_token": "dr_at_device", "refresh_token": "dr_rt_device", "expires_in": 3600 }),
        ),
        (200, json!({ "user_id": "user-1", "name": "Builder" })),
    ])
    .await;
    let home = config_home("device");
    let scratch = Scratch::new("login-host");
    let path = fake_uname(&scratch, "#!/bin/sh\n[ \"$1\" = -n ] || exit 1\necho '  laptop  '\n");

    let output = runner(&home)
        .args(["login", "--url", &fake.url, "--device"])
        .env("PATH", path)
        .output()
        .await
        .unwrap();

    let file = home.join("denrei").join("runners.json");
    let credentials = read_credentials(&file).unwrap();
    assert!(output.status.success());
    assert!(String::from_utf8_lossy(&output.stdout).contains("Signed in as Builder. Runner name: laptop."));
    assert_eq!(
        credentials[&format!("{} laptop", fake.url)].access_token,
        "dr_at_device"
    );
    assert_eq!(
        std::fs::metadata(&file).unwrap().permissions().mode() & PERMISSION_BITS,
        0o600
    );
    std::fs::remove_dir_all(&home).unwrap();
}

#[tokio::test]
async fn failed_host_name_detection_requires_an_explicit_name() {
    let scratch = Scratch::new("invalid-host");
    let path = fake_uname(&scratch, "#!/bin/sh\necho laptop\nexit 1\n");

    let output = runner(&scratch.root.join("config"))
        .args(["login", "--url", "http://127.0.0.1:1", "--device"])
        .env("PATH", path)
        .output()
        .await
        .unwrap();

    assert_eq!(output.status.code(), Some(2));
    assert!(String::from_utf8_lossy(&output.stderr).contains("cannot read the host name, pass --name"));
}

#[tokio::test]
async fn start_up_checks_run_before_the_sign_in_check() {
    let scratch = Scratch::new("start-up");
    fake_docker(&scratch, DOCKER_OK);
    let path = fake_uname(&scratch, "#!/bin/sh\n[ \"$1\" = -n ] || exit 1\necho nobody\n");
    let workspace = scratch.root.join("nested/workspace");

    let output = runner(&scratch.root.join("config"))
        .args(["run", "--workspace"])
        .arg(&workspace)
        .args(["--sandbox", "docker", "--", "denrei-agent-claude:0.117.1"])
        .env("PATH", path)
        .env("HOME", &scratch.root)
        .output()
        .await
        .unwrap();

    let docker_log = std::fs::read_to_string(scratch.root.join("bin").join("docker.log")).unwrap();
    assert_eq!(output.status.code(), Some(2));
    assert!(
        String::from_utf8_lossy(&output.stderr)
            .contains("Not signed in. Run `denrei-runner login --url https://denrei.dev --name nobody`.")
    );
    for directory in [workspace.join("sessions"), workspace] {
        assert_eq!(
            std::fs::metadata(directory).unwrap().permissions().mode() & PERMISSION_BITS,
            0o700
        );
    }
    assert_eq!(
        docker_log.lines().collect::<Vec<_>>(),
        [
            "info",
            "image inspect denrei-agent-claude:0.117.1",
            "ps -aq --filter label=denrei.runner=nobody",
        ]
    );
}
