mod read;
mod write;
mod yjs;

use std::sync::Arc;

use yrs::Any;
use yrs::types::Attrs;

pub use read::read;
pub use write::write;
pub use yjs::{apply, load};

const MAX_DEPTH: usize = 32;

#[derive(Debug, PartialEq, Eq)]
pub struct TooComplex;

/// ProseMirror's JSON, without the null attributes.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Block {
    pub name: Arc<str>,
    pub attrs: Attrs,
    pub content: Vec<Block>,
    pub text: String,
    /// Mark name to the mark's attributes, as Yjs stores formatting.
    pub marks: Attrs,
}

impl Block {
    fn new(name: &str, content: Vec<Block>) -> Self {
        Self {
            name: name.into(),
            content,
            ..Self::default()
        }
    }

    fn text(text: impl Into<String>, marks: Attrs) -> Self {
        Self {
            name: "text".into(),
            text: text.into(),
            marks,
            ..Self::default()
        }
    }

    fn with(mut self, key: &str, value: impl Into<Any>) -> Self {
        self.attrs.insert(key.into(), value.into());
        self
    }

    fn is_text(&self) -> bool {
        &*self.name == "text"
    }

    fn string(&self, key: &str) -> &str {
        match self.attrs.get(key) {
            Some(Any::String(value)) => value,
            _ => "",
        }
    }

    fn number(&self, key: &str) -> Option<i64> {
        match self.attrs.get(key)? {
            Any::Number(number) => Some(match *number {
                yrs::Number::Int(value) => value,
                yrs::Number::Float(value) => value as i64,
            }),
            _ => None,
        }
    }

    fn flag(&self, key: &str) -> bool {
        matches!(self.attrs.get(key), Some(Any::Bool(true)))
    }
}

fn merge_text(nodes: Vec<Block>) -> Vec<Block> {
    let mut merged: Vec<Block> = Vec::with_capacity(nodes.len());

    for node in nodes {
        match merged.last_mut() {
            Some(last) if last.is_text() && node.is_text() && last.marks == node.marks => {
                last.text.push_str(&node.text);
            }
            _ if node.is_text() && node.text.is_empty() => {}
            _ => merged.push(node),
        }
    }

    merged
}
