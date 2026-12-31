use std::net::SocketAddr;
use std::time::Duration;

use laravel::stream::StreamExt;
use laravel::testing::prelude::*;
use tokio::io::AsyncWriteExt;
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::{Error, Message};
use tokio_tungstenite::{WebSocketStream, client_async};

pub const APP_URL: &str = "http://localhost:8040";
pub const FIN_TEXT_FRAME: u8 = 0x81;
pub const FIN_BINARY_FRAME: u8 = 0x82;
const WAIT: Duration = Duration::from_secs(20);
const MASK_BIT: u8 = 0x80;
const SIXTEEN_BIT_LENGTH: u8 = 126;
const ZERO_MASK_KEY: [u8; 4] = [0; 4];

pub type Socket = WebSocketStream<TcpStream>;

pub async fn serving(app: Application) -> SocketAddr {
    app.boot().await.expect("a booted application");
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.expect("a listener");
    let address = listener.local_addr().expect("an address");
    laravel::task::spawn(async move { axum::serve(listener, app.into_router()).await });

    address
}

/// Sends the app's own origin, unless `header` replaces it.
pub async fn upgrade(address: SocketAddr, path: &str, header: (&'static str, &str)) -> Result<Socket, Error> {
    let mut request = format!("ws://localhost:8040{path}").into_client_request()?;
    request
        .headers_mut()
        .insert("origin", APP_URL.parse().expect("a header value"));
    request
        .headers_mut()
        .insert(header.0, header.1.parse().expect("a header value"));
    let stream = TcpStream::connect(address).await.expect("a connection");

    client_async(request, stream).await.map(|(socket, _)| socket)
}

pub async fn next_frame(socket: &mut Socket) -> Option<Message> {
    tokio::time::timeout(WAIT, socket.next())
        .await
        .expect("a frame in time")
        .and_then(Result::ok)
}

pub async fn closed_with(socket: &mut Socket) -> Option<(u16, String)> {
    loop {
        match next_frame(socket).await {
            Some(Message::Close(frame)) => return frame.map(|frame| (u16::from(frame.code), frame.reason.to_string())),
            Some(Message::Text(text)) => panic!("expected a close, got {text}"),
            Some(_) => {}
            None => return None,
        }
    }
}

// A masked frame with a zero mask; the client's sink needs a crate the tests do not have.
pub async fn send_frame(socket: &mut Socket, opcode: u8, payload: &[u8]) {
    let length = payload.len();
    let mut frame = vec![opcode];
    if length < usize::from(SIXTEEN_BIT_LENGTH) {
        frame.push(MASK_BIT | u8::try_from(length).expect("a short length"));
    } else {
        frame.push(MASK_BIT | SIXTEEN_BIT_LENGTH);
        frame.extend(u16::try_from(length).expect("a 16-bit length").to_be_bytes());
    }
    frame.extend(ZERO_MASK_KEY);
    frame.extend(payload);

    socket.get_mut().write_all(&frame).await.expect("a written frame");
}
