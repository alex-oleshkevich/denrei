use std::borrow::Cow;
use std::sync::Arc;

use yrs::Any;

use crate::{Block, read};

/// Outermost first.
const MARKS: [&str; 5] = ["link", "bold", "italic", "strike", "code"];
/// Text that reads differently by where it stands, which reading one line alone cannot show.
const NEEDS_ESCAPE: [&str; 9] = [
    "[!",
    "[ ]",
    "[x]",
    "[X]",
    "<!",
    "<pre",
    "<script",
    "<style",
    "</details>",
];

#[derive(Clone, Copy, PartialEq)]
enum Form {
    Plain,
    Escaped,
    Html,
}

#[derive(Clone, Copy, PartialEq)]
enum Place {
    Paragraph,
    Heading,
    Cell,
}

pub fn write(document: &Block) -> String {
    match document.content.as_slice() {
        [only] if &*only.name == "paragraph" && only.content.is_empty() => String::new(),
        content => blocks(content, false),
    }
}

/// In a list item, a list sits right under the text that it belongs to.
fn blocks(nodes: &[Block], in_item: bool) -> String {
    let mut output = String::new();
    // Two lists of one kind in a row would read as one, so the second takes another marker.
    let mut last_list = None;

    for node in nodes {
        let is_list = matches!(&*node.name, "bulletList" | "taskList" | "orderedList");
        let is_ordered = &*node.name == "orderedList";
        let other_marker = is_list && last_list == Some((is_ordered, false));
        last_list = is_list.then_some((is_ordered, other_marker));
        let markdown = block(node, other_marker);

        if markdown.is_empty() {
            continue;
        }
        if !output.is_empty() {
            let starts_empty = node
                .content
                .first()
                .and_then(|item| item.content.first())
                .is_none_or(|paragraph| paragraph.content.is_empty());
            let is_list = matches!(&*node.name, "bulletList" | "taskList")
                || (&*node.name == "orderedList" && node.number("start") == Some(1));
            output.push_str(if in_item && is_list && !starts_empty {
                "\n"
            } else {
                "\n\n"
            });
        }
        output.push_str(&markdown);
    }

    output
}

fn block(node: &Block, other_marker: bool) -> String {
    match &*node.name {
        "paragraph" => match trimmed(&node.content).as_ref() {
            [] => "&nbsp;".into(),
            content => inline(content, Place::Paragraph),
        },
        "heading" => {
            let hashes = "#".repeat(node.number("level").unwrap_or(1).clamp(1, 6) as usize);
            format!("{hashes} {}", inline(&trimmed(&node.content), Place::Heading))
        }
        "blockquote" => quoted(&blocks(&node.content, false)),
        "callout" => {
            let kind = node.string("kind").to_uppercase();
            format!("> [!{kind}]\n{}", quoted(&blocks(&node.content, false)))
        }
        "details" => {
            let [summary, body] = node.content.as_slice() else {
                return String::new();
            };
            let summary: String = summary.content.iter().map(|text| text.text.as_str()).collect();
            let summary = summary.replace('&', "&amp;").replace('<', "&lt;").replace('\n', " ");
            let body = blocks(&body.content, false);
            format!("<details>\n<summary>{summary}</summary>\n\n{body}\n\n</details>")
        }
        "codeBlock" => {
            let code: String = node.content.iter().map(|text| text.text.as_str()).collect();
            let inside = code
                .lines()
                .map(|line| line.trim_start())
                .map(|line| line.len() - line.trim_start_matches('`').len());
            let fence = "`".repeat(inside.max().unwrap_or(0).max(2) + 1);
            format!("{fence}{}\n{code}\n{fence}", node.string("language"))
        }
        "horizontalRule" => "---".into(),
        "bulletList" | "orderedList" | "taskList" => list(node, other_marker),
        "table" => table(node),
        "media" if matches!(node.string("state"), "" | "ready") => {
            let image = |name: &str| format!("![{name}](file:{})", node.string("file_id"));
            let plain = image(node.string("name"));
            let reads_back = read(&plain).is_ok_and(|document| document.content.first() == Some(node));
            if reads_back {
                plain
            } else {
                image(&escape(node.string("name"), "", true))
            }
        }
        "embed" => node.string("url").into(),
        _ => String::new(),
    }
}

fn quoted(markdown: &str) -> String {
    let lines: Vec<String> = markdown
        .split('\n')
        .map(|line| {
            if line.is_empty() {
                ">".into()
            } else {
                format!("> {line}")
            }
        })
        .collect();

    lines.join("\n")
}

fn list(node: &Block, other_marker: bool) -> String {
    let start = node.number("start").unwrap_or(1).clamp(0, 999_999_999);
    let items = node.content.iter().zip(start..).map(|(item, number)| {
        let marker = match &*node.name {
            "orderedList" => format!("{number}{} ", if other_marker { ')' } else { '.' }),
            _ if other_marker => "* ".into(),
            _ => "- ".into(),
        };
        let task = match &*item.name {
            "taskItem" if item.flag("checked") => "[x] ",
            "taskItem" => "[ ] ",
            _ => "",
        };
        let mut body = blocks(&item.content, true);
        // A marker with nothing after it is an empty item, but not an empty task.
        if body == "&nbsp;" && task.is_empty() {
            body.clear();
        }
        let indent = " ".repeat(marker.len());
        let body = body.split('\n').enumerate().map(|(index, line)| match index {
            0 => line.into(),
            _ if line.is_empty() => String::new(),
            _ => format!("{indent}{line}"),
        });

        format!("{marker}{task}{}", body.collect::<Vec<_>>().join("\n"))
            .trim_end_matches(' ')
            .into()
    });

    items.collect::<Vec<String>>().join("\n")
}

fn table(node: &Block) -> String {
    let line = |cells: Vec<String>| format!("| {} |", cells.join(" | "));
    let columns = node.content.iter().map(|row| row.content.len()).max().unwrap_or(0);
    let mut lines: Vec<String> = node
        .content
        .iter()
        .map(|row| line(row.content.iter().map(cell).collect()))
        .collect();

    if let Some(header) = node.content.first() {
        let delimiters = (0..columns).map(|column| {
            match header.content.get(column).map_or("", |cell| cell.string("align")) {
                "left" => ":---",
                "right" => "---:",
                "center" => ":---:",
                _ => "---",
            }
            .into()
        });
        lines.insert(1, line(delimiters.collect()));
    }

    lines.join("\n")
}

/// A cell is one line: the blocks inside it are joined with line breaks.
fn cell(node: &Block) -> String {
    fn texts(node: &Block, lines: &mut Vec<String>) {
        if node
            .content
            .iter()
            .any(|child| child.is_text() || matches!(&*child.name, "reference" | "hardBreak"))
        {
            lines.push(inline(&trimmed(&node.content), Place::Cell));
        } else {
            node.content.iter().for_each(|child| texts(child, lines));
        }
    }

    let mut lines = Vec::new();
    texts(node, &mut lines);
    lines.join("<br>").replace('|', "\\|")
}

/// Markdown has no space at the edges of a block, and writing it as an entity would not bring it back.
/// Inside a code span the space stays.
fn trimmed(nodes: &[Block]) -> Cow<'_, [Block]> {
    let is_plain = |node: &&mut Block| node.is_text() && !node.marks.contains_key("code");
    let is_spaced = |node: Option<&Block>, trim: fn(&str) -> &str| {
        node.is_some_and(|node| !node.marks.contains_key("code") && trim(&node.text).len() < node.text.len())
    };
    if !is_spaced(nodes.first(), str::trim_start) && !is_spaced(nodes.last(), str::trim_end) {
        return Cow::Borrowed(nodes);
    }

    let mut nodes = nodes.to_vec();
    while let Some(first) = nodes.first_mut().filter(is_plain) {
        first.text = first.text.trim_start().into();
        if !first.text.is_empty() {
            break;
        }
        nodes.remove(0);
    }
    while let Some(last) = nodes.last_mut().filter(is_plain) {
        last.text.truncate(last.text.trim_end().len());
        if !last.text.is_empty() {
            break;
        }
        nodes.pop();
    }

    Cow::Owned(nodes)
}

/// The plainest markdown that reads back as these nodes.
fn inline(nodes: &[Block], place: Place) -> String {
    let written = |form| {
        let mut markdown = render(nodes, place != Place::Paragraph, form);
        // A closing "#" would be read as part of the heading's marker.
        if place == Place::Heading && form != Form::Plain && markdown.ends_with('#') {
            markdown.insert(markdown.len() - 1, '\\');
        }
        markdown
    };

    [Form::Plain, Form::Escaped]
        .into_iter()
        .map(|form| (form, written(form)))
        .find(|(form, markdown)| {
            let is_exposed = *form == Form::Plain
                && markdown
                    .lines()
                    .any(|line| NEEDS_ESCAPE.iter().any(|start| line.starts_with(start)));
            !is_exposed && reads_back(markdown, nodes, place)
        })
        .map_or_else(|| written(Form::Html), |(_, markdown)| markdown)
}

fn reads_back(markdown: &str, nodes: &[Block], place: Place) -> bool {
    let source = match place {
        Place::Paragraph => markdown.into(),
        Place::Heading => format!("# {markdown}"),
        Place::Cell => format!("| {} |\n| --- |", markdown.replace('|', "\\|")),
    };
    let Ok(document) = read(&source) else {
        return false;
    };
    let [block] = document.content.as_slice() else {
        return false;
    };
    let text_block = match (place, &*block.name) {
        (Place::Paragraph, "paragraph") | (Place::Heading, "heading") => Some(block),
        (Place::Cell, "table") => block
            .content
            .first()
            .and_then(|row| row.content.first())
            .and_then(|cell| cell.content.first()),
        _ => None,
    };

    text_block.is_some_and(|text_block| text_block.content == nodes)
}

fn marks_of(node: &Block) -> Vec<(&'static str, &Any)> {
    MARKS
        .iter()
        .filter_map(|name| Some((*name, node.marks.get(*name)?)))
        .collect()
}

fn render(nodes: &[Block], one_line: bool, form: Form) -> String {
    let html = form == Form::Html;
    let marks: Vec<_> = nodes.iter().map(marks_of).collect();
    let mut output = String::new();
    let mut open: Vec<((&str, &Any), String)> = Vec::new();

    for (index, node) in nodes.iter().enumerate() {
        // A mark stays open across a reference or a line break that sits inside it.
        let wanted: Vec<(&str, &Any)> = if node.is_text() {
            marks[index].clone()
        } else {
            let next = marks.get(index + 1);
            open.iter()
                .map(|(mark, _)| *mark)
                .filter(|mark| mark.0 != "code" && next.is_some_and(|next| next.contains(mark)))
                .collect()
        };
        let kept = open.iter().take_while(|(mark, _)| wanted.contains(mark)).count();

        while open.len() > kept {
            output.push_str(&open.pop().map(|(_, closing)| closing).unwrap_or_default());
        }

        let mut opening: Vec<_> = wanted
            .into_iter()
            .filter(|mark| !open.iter().any(|(other, _)| other == mark))
            .collect();
        // The mark that goes on longest goes outside, and code always inside.
        opening.sort_by_key(|mark| {
            let run = marks[index..].iter().take_while(|marks| marks.contains(mark)).count();
            (mark.0 == "code", std::cmp::Reverse(run))
        });
        for mark in opening {
            let code = nodes[index..]
                .iter()
                .zip(&marks[index..])
                .take_while(|(_, marks)| marks.contains(&mark))
                .map(|(node, _)| node.text.as_str());
            let (before, after) = delimiters(mark, html, &code.collect::<String>());
            // A "!" before a link would make it an image.
            if mark.0 == "link" && output.ends_with('!') {
                output.insert(output.len() - 1, '\\');
            }
            output.push_str(&before);
            open.push((mark, after));
        }

        match &*node.name {
            "text" if !html && node.marks.contains_key("code") => output.push_str(&node.text),
            "text" => output.push_str(&escape(&node.text, &output, form != Form::Plain)),
            "hardBreak" if one_line || index + 1 == nodes.len() => output.push_str("<br>"),
            "hardBreak" => output.push_str("\\\n"),
            "reference" => {
                output.push_str(&format!("[[{}:{}]]", node.string("kind"), node.string("id")));
            }
            _ => {}
        }
    }
    while let Some((_, closing)) = open.pop() {
        output.push_str(&closing);
    }

    let lines = output.split('\n');
    let lines: Vec<String> = match form {
        Form::Plain => lines.map(Into::into).collect(),
        Form::Escaped | Form::Html => lines.map(guard_line).collect(),
    };
    lines.join(if one_line { "&#10;" } else { "\n" })
}

fn delimiters((name, attrs): (&str, &Any), html: bool, code: &str) -> (String, String) {
    let pair = |mark: &str| (mark.to_string(), mark.to_string());
    let tag = |tag: &str| (format!("<{tag}>"), format!("</{tag}>"));

    match name {
        "link" => ("[".into(), link_end(attrs)),
        "bold" if html => tag("strong"),
        "italic" if html => tag("em"),
        "strike" if html => tag("s"),
        "code" if html => tag("code"),
        "bold" => pair("**"),
        "italic" => pair("*"),
        "strike" => pair("~~"),
        _ => {
            let has_run = |length| code.split(|c| c != '`').any(|run| run.len() == length);
            let ticks = "`".repeat((1..).find(|length| !has_run(*length)).unwrap_or(1));
            let is_padded = code.starts_with('`')
                || code.ends_with('`')
                || (code.starts_with(' ') && code.ends_with(' ') && !code.trim().is_empty());
            let space = if is_padded { " " } else { "" };
            (format!("{ticks}{space}"), format!("{space}{ticks}"))
        }
    }
}

fn link_end(attrs: &Any) -> String {
    let attr = |key: &str| match attrs {
        Any::Map(map) => match map.get(key) {
            Some(Any::String(value)) => Arc::clone(value),
            _ => "".into(),
        },
        _ => "".into(),
    };
    let (mut href, title) = (attr("href").replace('\\', "\\\\"), attr("title"));

    // Only with a ";" can a "&" be read as an entity.
    if href.contains(';') {
        href = href.replace('&', "\\&");
    }
    if href.contains(|c: char| c.is_whitespace() || "()<>".contains(c)) {
        href = format!("<{}>", href.replace('<', "\\<").replace('>', "\\>"));
    }
    if title.is_empty() {
        format!("]({href})")
    } else {
        format!("]({href} \"{}\")", title.replace('\\', "\\\\").replace('"', "\\\""))
    }
}

fn escape(text: &str, before: &str, has_markup: bool) -> String {
    let mut escaped = String::with_capacity(text.len());
    let mut previous = before.chars().next_back();
    let mut chars = text.chars().peekable();

    while let Some(c) = chars.next() {
        // An underscore inside a word never starts or ends emphasis.
        let in_word = c == '_'
            && previous.is_some_and(char::is_alphanumeric)
            && chars.peek().is_some_and(|next| next.is_alphanumeric());
        // A second newline in a row would end the paragraph.
        if c == '\n' && previous.is_none_or(|previous| previous == '\n') {
            escaped.push_str("&#10;");
        } else {
            if has_markup && "\\`*_[]~<&".contains(c) && !in_word {
                escaped.push('\\');
            }
            escaped.push(c);
        }
        previous = Some(c);
    }

    escaped
}

fn guard_line(line: &str) -> String {
    let mut line = line.to_string();
    let digits = line.len() - line.trim_start_matches(|c: char| c.is_ascii_digit()).len();

    if line.starts_with(['#', '>', '-', '+', '=', '|', ':']) {
        line.insert(0, '\\');
    } else if digits > 0 && line[digits..].starts_with(['.', ')']) {
        line.insert(digits, '\\');
    }
    for (space, entity) in [(' ', "&#32;"), ('\t', "&#9;")] {
        if line.ends_with(space) {
            line.replace_range(line.len() - 1.., entity);
        }
        if line.starts_with(space) {
            line.replace_range(..1, entity);
        }
    }

    line
}
