pub mod guarded;
pub mod login;
pub mod mcp;

pub use reqwest::{Body, Client, Error as HttpError, Method, RequestBuilder, Response, StatusCode, Url};

pub fn client_without_redirects() -> reqwest::Result<Client> {
    Client::builder().redirect(reqwest::redirect::Policy::none()).build()
}
