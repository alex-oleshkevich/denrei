pub mod guarded;
pub mod login;
pub mod mcp;
pub mod protocol;

pub use reqwest::{Client, Error as HttpError, Response, StatusCode, Url};

pub fn client_without_redirects() -> reqwest::Result<Client> {
    Client::builder().redirect(reqwest::redirect::Policy::none()).build()
}
