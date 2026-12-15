#![expect(clippy::unwrap_used, reason = "test helpers panic on failure")]

#[path = "common/fake_http.rs"]
mod fake_http;

use std::collections::BTreeMap;
use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::PathBuf;
use std::sync::mpsc;
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use denrei_client::login::{
    Credential, Credentials, LoginError, browser_flow, exchange_code, lock_credentials, prepare_directory, token,
    write_credentials,
};
use fake_http::{fake_http, install_crypto_provider};
use reqwest::Url;
use serde_json::json;
use sha2::{Digest, Sha256};

const CLIENT_ID: &str = "denrei-cli";
const KEY: &str = "https://denrei.example";
const MIN_VALID: Duration = Duration::from_secs(60);

fn issued_tokens() -> serde_json::Value {
    json!({ "access_token": "dr_at_new", "refresh_token": "dr_rt_new", "expires_in": 3600 })
}

fn credentials_file(name: &str, expires_at: i64) -> PathBuf {
    let path = std::env::temp_dir()
        .join(format!("denrei-client-{name}-{}", std::process::id()))
        .join("denrei")
        .join("credentials.json");
    let mut credentials = Credentials::new();
    credentials.insert(
        KEY.to_owned(),
        Credential {
            access_token: "dr_at_old".to_owned(),
            refresh_token: "dr_rt_old".to_owned(),
            expires_at,
        },
    );
    prepare_directory(&path).unwrap();
    write_credentials(&path, &credentials).unwrap();

    path
}

fn remove_root(path: &std::path::Path) {
    std::fs::remove_dir_all(path.parent().unwrap().parent().unwrap()).unwrap();
}

fn form(request: &str) -> BTreeMap<String, String> {
    let body = request.split_once("\r\n\r\n").unwrap().1;

    Url::parse(&format!("http://form.invalid/?{body}"))
        .unwrap()
        .query_pairs()
        .into_owned()
        .collect()
}

fn query(url: &str) -> BTreeMap<String, String> {
    Url::parse(url).unwrap().query_pairs().into_owned().collect()
}

fn visit(redirect_uri: &str, query: &str) -> String {
    let address = Url::parse(redirect_uri).unwrap();
    let mut stream = TcpStream::connect((address.host_str().unwrap(), address.port().unwrap())).unwrap();
    write!(stream, "GET /callback?{query} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").unwrap();
    let mut answer = String::new();
    stream.read_to_string(&mut answer).unwrap();

    answer
}

// GIVEN an expired credential
// WHEN two tasks ask for a token at once
// THEN the endpoint sees exactly one refresh request and both tasks get the new access token
#[tokio::test]
async fn two_refreshes_at_once_send_one_request() {
    install_crypto_provider();
    let path = credentials_file("refresh", 0);
    let mut fake = fake_http(vec![(200, issued_tokens())]).await;

    let (first, second) = tokio::join!(
        token(&path, KEY, &fake.url, CLIENT_ID, MIN_VALID),
        token(&path, KEY, &fake.url, CLIENT_ID, MIN_VALID)
    );

    assert_eq!(first.unwrap().access_token, "dr_at_new");
    assert_eq!(second.unwrap().access_token, "dr_at_new");
    assert!(fake.requests.recv().await.unwrap().contains("grant_type=refresh_token"));
    assert!(fake.requests.try_recv().is_err());
    remove_root(&path);
}

// GIVEN a std thread that holds the credentials lock
// WHEN a task awaits a token on a current-thread runtime
// THEN a second spawned task finishes before the lock is released
#[tokio::test]
async fn a_task_waiting_for_the_lock_does_not_block_the_runtime() {
    let path = credentials_file("lock", i64::MAX);
    let (held_sender, held) = mpsc::channel();
    let (release, released) = mpsc::channel::<()>();
    let holder = std::thread::spawn({
        let path = path.clone();
        move || {
            let _lock = lock_credentials(&path).unwrap();
            held_sender.send(()).unwrap();
            released.recv().unwrap();
        }
    });
    held.recv().unwrap();

    let waiting = tokio::spawn({
        let path = path.clone();
        async move { token(&path, KEY, "http://unused.invalid", CLIENT_ID, MIN_VALID).await }
    });
    let other = tokio::spawn(async { 1 });

    assert_eq!(other.await.unwrap(), 1);
    assert!(!waiting.is_finished());
    release.send(()).unwrap();
    assert_eq!(waiting.await.unwrap().unwrap().access_token, "dr_at_old");
    holder.join().unwrap();
    remove_root(&path);
}

// GIVEN a token endpoint
// WHEN an authorization code is exchanged
// THEN the body carries the code, the verifier, the exact redirect URI and the client id, and the result holds the tokens
#[tokio::test]
async fn the_code_exchange_posts_the_verifier_and_the_exact_redirect_uri() {
    install_crypto_provider();
    let mut fake = fake_http(vec![(200, issued_tokens())]).await;

    let credential = exchange_code(
        &fake.url,
        "denrei-runner",
        "code_1",
        "verifier_1",
        "http://127.0.0.1:53117/callback",
    )
    .await
    .unwrap();

    let body = form(&fake.requests.recv().await.unwrap());
    assert_eq!(body["grant_type"], "authorization_code");
    assert_eq!(body["code"], "code_1");
    assert_eq!(body["code_verifier"], "verifier_1");
    assert_eq!(body["redirect_uri"], "http://127.0.0.1:53117/callback");
    assert_eq!(body["client_id"], "denrei-runner");
    assert_eq!(credential.access_token, "dr_at_new");
    assert_eq!(credential.refresh_token, "dr_rt_new");
}

// GIVEN an opener that visits the redirect URI with a code and the right state
// WHEN the browser flow runs
// THEN it returns the credential, and the authorize URL carries an S256 challenge of 43 characters
#[tokio::test]
async fn the_browser_flow_returns_after_the_callback() {
    install_crypto_provider();
    let mut fake = fake_http(vec![(200, issued_tokens())]).await;
    let (visited_sender, visited) = mpsc::channel();

    let credential = browser_flow(&fake.url, "denrei-runner", move |authorize_url| {
        let authorize_url = authorize_url.to_owned();
        std::thread::spawn(move || {
            let params = query(&authorize_url);
            let answer = visit(
                &params["redirect_uri"],
                &format!("code=code_1&state={}", params["state"]),
            );
            visited_sender.send((params, answer)).unwrap();
        });

        Ok(())
    })
    .await
    .unwrap();

    let (params, answer) = visited.recv().unwrap();
    let body = form(&fake.requests.recv().await.unwrap());
    assert_eq!(credential.access_token, "dr_at_new");
    assert_eq!(params["code_challenge_method"], "S256");
    assert_eq!(params["code_challenge"].len(), 43);
    assert_eq!(
        URL_SAFE_NO_PAD.encode(Sha256::digest(body["code_verifier"].as_bytes())),
        params["code_challenge"]
    );
    assert_eq!(body["code"], "code_1");
    assert_eq!(body["redirect_uri"], params["redirect_uri"]);
    assert!(answer.contains("Signed in. You can close this tab."));
}

// GIVEN an opener that visits the redirect URI with another state
// WHEN the browser flow runs
// THEN it fails with the mismatch message and sends no token request
#[tokio::test]
async fn a_callback_with_another_state_is_refused() {
    let mut fake = fake_http(vec![(200, issued_tokens())]).await;

    let result = browser_flow(&fake.url, "denrei-runner", |authorize_url| {
        let redirect_uri = query(authorize_url)["redirect_uri"].clone();
        std::thread::spawn(move || visit(&redirect_uri, "code=code_1&state=another"));

        Ok(())
    })
    .await;

    let Err(LoginError::Message(text)) = result else {
        panic!("expected a message error");
    };
    assert_eq!(text, "The sign-in answer did not match. Run the command again.");
    assert!(fake.requests.try_recv().is_err());
}
