pub mod actions;
mod app;
pub mod config;
pub mod console;
pub mod http;
pub mod mail;
pub mod models;
pub mod routes;
pub mod rules;
#[path = "../database/seeders/mod.rs"]
pub mod seeders;
pub mod testing;

pub use app::{configure, create};
