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

use common::{DOCKER_OK, Scratch, fake_docker, git_repo};
use denrei_client::login::read_credentials;
use fake_http::fake_http;
use serde_json::json;
use tokio::process::Command;

const PERMISSION_BITS: u32 = 0o777;

fn config_home(label: &str) -> PathBuf {
    std::env::temp_dir().join(format!("denrei-runner-login-{label}-{}", std::process::id()))
}

fn runner(config_home: &Path) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_denrei-runner"));
    command.env("XDG_CONFIG_HOME", config_home).kill_on_drop(true);

    command
}

// GIVEN a host that answers a device code, a token and the signed-in name
// WHEN `denrei-runner login --device --name laptop` runs
// THEN stdout says "Signed in as Builder. Runner name: laptop."
// AND runners.json holds the credential under "<url> laptop" with mode 0600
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
        (200, json!({ "name": "Builder" })),
    ])
    .await;
    let home = config_home("device");

    let output = runner(&home)
        .args(["login", "--url", &fake.url, "--device", "--name", "laptop"])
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

// GIVEN a passing fake docker, a git repo, an XDG data dir and no stored credential for "<url> nobody"
// WHEN `denrei-runner run --url <url> --name nobody --workspace <repo> --image denrei-agent-claude:0.117.1` runs
// THEN it exits 2
// AND stderr says to run `denrei-runner login --url <url> --name nobody`
// AND <data>/denrei-runner/nobody exists with mode 0700
// AND the fake docker saw `info`, `image inspect denrei-agent-claude:0.117.1` and `ps -aq --filter label=denrei.runner=nobody`, in that order
#[tokio::test]
async fn start_up_checks_run_before_the_sign_in_check() {
    let scratch = Scratch::new("start-up");
    let path = fake_docker(&scratch, DOCKER_OK);
    let repo = scratch.root.join("repo");
    std::fs::create_dir_all(&repo).unwrap();
    git_repo(&repo, 1).await;
    let data_home = scratch.root.join("data");

    let output = runner(&scratch.root.join("config"))
        .args(["run", "--url", "http://127.0.0.1:1", "--name", "nobody", "--workspace"])
        .arg(&repo)
        .args(["--image", "denrei-agent-claude:0.117.1"])
        .env("PATH", path)
        .env("HOME", &scratch.root)
        .env("XDG_DATA_HOME", &data_home)
        .output()
        .await
        .unwrap();

    let data_dir = data_home.join("denrei-runner").join("nobody");
    let docker_log = std::fs::read_to_string(scratch.root.join("bin").join("docker.log")).unwrap();
    assert_eq!(output.status.code(), Some(2));
    assert!(
        String::from_utf8_lossy(&output.stderr)
            .contains("Not signed in. Run `denrei-runner login --url http://127.0.0.1:1 --name nobody`.")
    );
    assert_eq!(
        std::fs::metadata(&data_dir).unwrap().permissions().mode() & PERMISSION_BITS,
        0o700
    );
    assert_eq!(
        docker_log.lines().collect::<Vec<_>>(),
        [
            "info",
            "image inspect denrei-agent-claude:0.117.1",
            "ps -aq --filter label=denrei.runner=nobody",
        ]
    );
}
