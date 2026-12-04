use std::net::IpAddr;
use std::str::FromStr;

use laravel::config::Section;
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AuthMode {
    None,
    Password,
    Clerk,
}

impl FromStr for AuthMode {
    type Err = String;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        match value {
            "none" => Ok(Self::None),
            "password" => Ok(Self::Password),
            "clerk" => Ok(Self::Clerk),
            other => Err(format!("`{other}` isn't one of: none, password, clerk")),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Signup {
    Open,
    Closed,
}

impl FromStr for Signup {
    type Err = String;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        match value {
            "open" => Ok(Self::Open),
            "closed" => Ok(Self::Closed),
            other => Err(format!("`{other}` isn't one of: open, closed")),
        }
    }
}

#[derive(Debug, Clone, Section)]
pub struct Auth {
    #[env("AUTH_MODE", default = AuthMode::None)]
    pub mode: AuthMode,
    #[env("AUTH_SIGNUP", default = Signup::Open)]
    pub signup: Signup,
}

impl Auth {
    /// None mode has a single local owner, so nobody signs up.
    pub fn signup_open(&self) -> bool {
        self.mode != AuthMode::None && self.signup == Signup::Open
    }

    /// None mode has no login, so anyone who can reach the port is the owner.
    pub fn check_bind(&self, host: &str, insecure_public: bool) -> Result<(), String> {
        if self.mode == AuthMode::None && !is_loopback(host) && !insecure_public {
            return Err(format!(
                "AUTH_MODE=none has no login, so it refuses to listen on `{host}`. Bind 127.0.0.1, set AUTH_MODE, or pass --insecure-public."
            ));
        }

        Ok(())
    }
}

/// Whether only this machine can reach an address.
pub fn is_loopback(host: &str) -> bool {
    host == "localhost" || host.parse::<IpAddr>().is_ok_and(|address| address.is_loopback())
}
