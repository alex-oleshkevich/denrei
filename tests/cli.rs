use std::fs::{self, Permissions};
use std::os::unix::fs::PermissionsExt;
use std::process::Command;

#[path = "../client/tests/common/fake_http.rs"]
mod fake_http;

use app::cli::{Credentials, lock_credentials, prepare_directory, render_token, token_at, write_credentials};
use fake_http::{fake_http, install_crypto_provider};
use serde_json::json;

// GIVEN an access token
// WHEN it is rendered for Claude Code's headersHelper
// THEN the output is one JSON object of string pairs with the bearer header, and plain mode prints the token alone
#[test]
fn the_headers_output_is_one_json_object_with_the_bearer_header() {
    let output = render_token("dr_at_x", true);

    assert_eq!(
        serde_json::from_str::<serde_json::Value>(&output).expect("json"),
        json!({ "Authorization": "Bearer dr_at_x" })
    );
    assert!(!output.contains('\n'));
    assert_eq!(render_token("dr_at_x", false), "dr_at_x");
}

// GIVEN a credentials file that already exists with loose permissions
// WHEN the directory is prepared and the credentials are written
// THEN the directory is 0700 and the file is 0600
#[test]
fn the_credentials_directory_is_private_and_the_file_is_rewritten_private() {
    let root = std::env::temp_dir().join(format!("denrei-cli-test-{}", std::process::id()));
    let path = root.join("denrei").join("credentials.json");
    fs::create_dir_all(path.parent().expect("a directory")).expect("a directory");
    fs::write(&path, "{}").expect("a file");
    fs::set_permissions(&path, Permissions::from_mode(0o644)).expect("loose permissions");

    prepare_directory(&path).expect("a private directory");
    write_credentials(&path, &Credentials::new()).expect("credentials");

    let mode = |path: &std::path::Path| fs::metadata(path).expect("metadata").permissions().mode() & 0o777;
    assert_eq!(mode(path.parent().expect("a directory")), 0o700);
    assert_eq!(mode(&path), 0o600);
    fs::remove_dir_all(root).expect("cleanup");
}

// GIVEN a plain http server address that is not loopback
// WHEN denrei login runs
// THEN it fails before any request and names https
#[test]
fn login_rejects_plain_http_outside_loopback() {
    let output = Command::new(env!("CARGO_BIN_EXE_denrei"))
        .args(["login", "--device", "http://example.com"])
        .output()
        .expect("the binary runs");

    assert!(!output.status.success());
    assert!(String::from_utf8_lossy(&output.stderr).contains("https://"));
}

// GIVEN a credentials file for a server with a live access token
// WHEN the token command runs against it
// THEN it takes the lock, creates the private lock file, and prints the stored token without a refresh
#[tokio::test]
async fn token_reads_a_stored_credential_under_the_lock() {
    let root = std::env::temp_dir().join(format!("denrei-cli-token-{}", std::process::id()));
    let path = root.join("denrei").join("credentials.json");
    let expires_at = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .expect("a clock")
        .as_secs()
        + 3600;
    prepare_directory(&path).expect("a directory");
    fs::write(
        &path,
        json!({ "https://denrei.example": { "access_token": "dr_at_x", "refresh_token": "dr_rt_x", "expires_at": expires_at } })
            .to_string(),
    )
    .expect("credentials");

    drop(lock_credentials(&path).expect("a lock"));
    let plain = token_at(&path, None, false).await.expect("a token");
    let headers = token_at(&path, Some("https://denrei.example".to_owned()), true)
        .await
        .expect("a header");

    assert_eq!(plain, "dr_at_x");
    assert_eq!(headers, r#"{"Authorization":"Bearer dr_at_x"}"#);
    assert_eq!(
        fs::metadata(path.with_extension("lock"))
            .expect("a lock file")
            .permissions()
            .mode()
            & 0o777,
        0o600
    );
    fs::remove_dir_all(root).expect("cleanup");
}

// GIVEN a stored credential that has expired and a server that refuses its refresh token
// WHEN the token command runs
// THEN it asks the person to sign in again
#[tokio::test]
async fn a_refused_refresh_asks_to_sign_in_again() {
    install_crypto_provider();
    let mut fake = fake_http(vec![(400, json!({ "error": "invalid_grant" }))]).await;
    let root = std::env::temp_dir().join(format!("denrei-cli-refused-{}", std::process::id()));
    let path = root.join("denrei").join("credentials.json");
    prepare_directory(&path).expect("a directory");
    fs::write(
        &path,
        json!({ fake.url.clone(): { "access_token": "dr_at_old", "refresh_token": "dr_rt_old", "expires_at": 0 } })
            .to_string(),
    )
    .expect("credentials");

    let error = token_at(&path, Some(fake.url.clone()), false)
        .await
        .expect_err("a refused refresh");

    assert_eq!(
        error.to_string(),
        format!("Not signed in. Run `denrei login --device {}`.", fake.url)
    );
    assert!(
        fake.requests
            .recv()
            .await
            .expect("a request")
            .contains("grant_type=refresh_token")
    );
    fs::remove_dir_all(root).expect("cleanup");
}
