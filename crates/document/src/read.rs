use std::borrow::Cow;
use std::collections::HashMap;
use std::ops::Range;
use std::sync::Arc;

use pulldown_cmark::{Alignment, BlockQuoteKind, Event, LinkType, Options, Parser, Tag, TagEnd};
use yrs::Any;
use yrs::types::Attrs;

use crate::{Block, MAX_DEPTH, TooComplex, merge_text};

const OPTIONS: Options = Options::ENABLE_TABLES
    .union(Options::ENABLE_STRIKETHROUGH)
    .union(Options::ENABLE_TASKLISTS)
    .union(Options::ENABLE_GFM)
    .union(Options::ENABLE_WIKILINKS);
/// The tags the writer uses where delimiters cannot say what is marked.
const HTML_MARKS: [(&str, &str); 4] = [("strong", "bold"), ("em", "italic"), ("s", "strike"), ("code", "code")];

pub fn read(markdown: &str) -> Result<Block, TooComplex> {
    let markdown = markdown.replace("\r\n", "\n").replace('\r', "\n");
    let mut content = parse(&escape_table_pipes(&markdown), 0)?;

    if content.is_empty() {
        content.push(Block::new("paragraph", Vec::new()));
    }

    Ok(Block::new("doc", content))
}

/// `tag` is empty for the whole source and for `<details>`.
#[derive(Default)]
struct Frame<'a> {
    tag: Option<Tag<'a>>,
    summary: Option<String>,
    content: Vec<Block>,
    inline: Vec<Block>,
    /// Where the last child ended, to count the blank lines before the next one.
    end: usize,
    checked: Option<bool>,
    raw: String,
}

struct Builder<'a> {
    source: &'a str,
    stack: Vec<Frame<'a>>,
    depth: usize,
    marks: Attrs,
    open: HashMap<&'static str, usize>,
    /// HTML tags that have no closing tag yet, and where their text starts.
    tags: Vec<(&'static str, &'static str, usize)>,
}

fn parse(source: &str, depth: usize) -> Result<Vec<Block>, TooComplex> {
    let mut builder = Builder {
        source,
        stack: vec![Frame::default()],
        depth,
        marks: Attrs::new(),
        open: HashMap::new(),
        tags: Vec::new(),
    };
    let mut events = Parser::new_ext(source, OPTIONS).into_offset_iter();

    while let Some((event, range)) = events.next() {
        match event {
            Event::Start(Tag::Link {
                link_type: LinkType::WikiLink { .. },
                dest_url,
                ..
            }) => {
                builder.reference(&dest_url, &source[range]);
                events.by_ref().find(|(event, _)| *event == Event::End(TagEnd::Link));
            }
            Event::Start(tag) => builder.start(tag, range)?,
            Event::End(end) => builder.end(end, range),
            Event::Text(text) => builder.text(&text),
            Event::Code(code) => {
                builder.mark("code", Any::Map(Arc::default()));
                builder.text(&code);
                builder.unmark("code");
            }
            Event::Html(html) => builder.top().raw.push_str(&html),
            Event::InlineHtml(html) => builder.inline_html(&html),
            Event::SoftBreak => builder.push("softBreak"),
            Event::HardBreak => builder.push("hardBreak"),
            Event::TaskListMarker(checked) => builder.task(checked),
            Event::Rule => {
                builder.before_block(range.start);
                builder.after_block(vec![Block::new("horizontalRule", Vec::new())], range);
            }
            _ => {}
        }
    }

    builder.close_toggles();
    builder.flush();
    builder.blank_lines(source.len(), 0);
    Ok(builder.stack.pop().map(|frame| frame.content).unwrap_or_default())
}

impl<'a> Builder<'a> {
    fn top(&mut self) -> &mut Frame<'a> {
        let last = self.stack.len() - 1;
        &mut self.stack[last]
    }

    fn mark(&mut self, name: &'static str, attrs: Any) {
        *self.open.entry(name).or_default() += 1;
        self.marks.insert(name.into(), attrs);
    }

    fn unmark(&mut self, name: &str) {
        if let Some(count) = self.open.get_mut(name) {
            *count = count.saturating_sub(1);
            if *count == 0 {
                self.marks.remove(name);
            }
        }
    }

    fn text(&mut self, text: &str) {
        if matches!(self.top().tag, Some(Tag::CodeBlock(_) | Tag::HtmlBlock)) {
            self.top().raw.push_str(text);
            return;
        }
        let node = Block::text(text, self.marks.clone());
        self.top().inline.push(node);
    }

    fn push(&mut self, name: &str) {
        let mut node = Block::new(name, Vec::new());
        if name == "softBreak" {
            node.marks = self.marks.clone();
        }
        self.top().inline.push(node);
    }

    fn reference(&mut self, target: &str, written: &str) {
        let parts = target
            .split_once(':')
            .filter(|(kind, id)| !kind.is_empty() && !id.is_empty() && !target.contains(char::is_whitespace));

        match parts {
            Some((kind, id)) if written == format!("[[{target}]]") => {
                let node = Block::new("reference", Vec::new()).with("kind", kind).with("id", id);
                self.top().inline.push(node);
            }
            _ => self.text(written),
        }
    }

    fn inline_html(&mut self, html: &str) {
        if matches!(html, "<br>" | "<br/>" | "<br />") {
            return self.push("hardBreak");
        }
        for (tag, mark) in HTML_MARKS {
            if html.strip_prefix('<').and_then(|rest| rest.strip_suffix('>')) == Some(tag) {
                let start = self.top().inline.len();
                self.tags.push((tag, mark, start));
                return self.mark(mark, Any::Map(Arc::default()));
            }
            if html.strip_prefix("</").and_then(|rest| rest.strip_suffix('>')) == Some(tag)
                && let Some(open) = self.tags.iter().rposition(|open| open.0 == tag)
            {
                self.tags.remove(open);
                return self.unmark(mark);
            }
        }
        if !html.starts_with("<!--") {
            self.text(html);
        }
    }

    /// The marker of a numbered task stays as text: the editor has no numbered task list.
    fn task(&mut self, checked: bool) {
        let is_numbered = self
            .stack
            .iter()
            .rev()
            .find_map(|frame| match frame.tag {
                Some(Tag::List(start)) => Some(start.is_some()),
                _ => None,
            })
            .unwrap_or_default();

        if is_numbered {
            self.text(if checked { "[x] " } else { "[ ] " });
        } else if let Some(item) = self.stack.iter_mut().rev().find(|frame| frame.tag == Some(Tag::Item)) {
            item.checked = Some(checked);
        }
    }

    fn start(&mut self, tag: Tag<'a>, range: Range<usize>) -> Result<(), TooComplex> {
        match tag {
            Tag::Emphasis => self.mark("italic", Any::Map(Arc::default())),
            Tag::Strong => self.mark("bold", Any::Map(Arc::default())),
            Tag::Strikethrough => self.mark("strike", Any::Map(Arc::default())),
            Tag::Link {
                link_type,
                dest_url,
                title,
                ..
            } => {
                let prefix = if link_type == LinkType::Email { "mailto:" } else { "" };
                self.mark("link", link_mark(&format!("{prefix}{dest_url}"), &title));
            }
            // The text inside an image is its name; `end` turns what follows into the image.
            Tag::Image { .. } => {
                let tag = Some(tag);
                self.stack.push(Frame {
                    tag,
                    ..Frame::default()
                });
            }
            _ => {
                if matches!(tag, Tag::BlockQuote(_) | Tag::Item) {
                    self.depth += 1;
                    if self.depth > MAX_DEPTH {
                        return Err(TooComplex);
                    }
                }
                if !matches!(tag, Tag::TableHead | Tag::TableRow | Tag::TableCell) {
                    self.before_block(range.start);
                }
                self.stack.push(Frame {
                    tag: Some(tag),
                    end: range.start,
                    ..Frame::default()
                });
            }
        }

        Ok(())
    }

    fn end(&mut self, end: TagEnd, range: Range<usize>) {
        match end {
            TagEnd::Emphasis => return self.unmark("italic"),
            TagEnd::Strong => return self.unmark("bold"),
            TagEnd::Strikethrough => return self.unmark("strike"),
            TagEnd::Link => return self.unmark("link"),
            TagEnd::Image => return self.image(),
            _ => {}
        }
        self.close_toggles();
        if !matches!(end, TagEnd::Paragraph | TagEnd::Heading(_) | TagEnd::TableCell) {
            self.flush();
        }
        let tags = std::mem::take(&mut self.tags);
        let Some(mut frame) = self.stack.pop() else {
            return;
        };
        literal_tags(&mut frame.inline, &tags);
        for (_, mark, _) in tags {
            self.unmark(mark);
        }

        let blocks = match frame.tag {
            Some(Tag::Paragraph) => paragraphs(frame.inline),
            Some(Tag::Heading { level, .. }) => heading(level as i64, frame.inline),
            Some(Tag::CodeBlock(kind)) => {
                let code = frame.raw.strip_suffix('\n').unwrap_or(&frame.raw);
                let node = Block::new("codeBlock", merge_text(vec![Block::text(code, Attrs::new())]));
                let language = match &kind {
                    pulldown_cmark::CodeBlockKind::Fenced(language) => language.trim(),
                    pulldown_cmark::CodeBlockKind::Indented => "",
                };
                vec![if language.is_empty() {
                    node
                } else {
                    node.with("language", language)
                }]
            }
            Some(Tag::HtmlBlock) => return self.html_block(&frame.raw, range),
            Some(Tag::BlockQuote(kind)) => {
                self.depth -= 1;
                vec![quote(kind, frame.content)]
            }
            Some(Tag::Item) => {
                self.depth -= 1;
                vec![item(frame.checked, frame.content)]
            }
            Some(Tag::List(start)) => lists(start, frame.content),
            Some(Tag::Table(alignments)) => vec![table(&alignments, frame.content)],
            Some(Tag::TableHead | Tag::TableRow) => vec![Block::new("tableRow", frame.content)],
            Some(Tag::TableCell) => {
                let content = vec![Block::new("paragraph", autolink(one_line(frame.inline)))];
                vec![Block::new("tableCell", content)]
            }
            _ => frame.content,
        };
        self.after_block(blocks, range);
    }

    fn image(&mut self) {
        let Some(frame) = self.stack.pop() else {
            return;
        };
        let Some(Tag::Image { dest_url, .. }) = frame.tag else {
            return;
        };
        let name: String = frame.inline.iter().map(|node| node.text.as_str()).collect();

        if let Some(id) = dest_url.strip_prefix("file:").filter(|id| is_uuid(id)) {
            let media = Block::new("media", Vec::new())
                .with("file_id", id.to_ascii_lowercase())
                .with("name", name.as_str())
                .with("state", "ready");
            self.top().inline.push(media);
        } else {
            // The editor has no node for another image, so it stays as a link to it.
            self.mark("link", link_mark(&dest_url, ""));
            self.text(if name.is_empty() { &dest_url } else { &name });
            self.unmark("link");
        }
    }

    fn before_block(&mut self, start: usize) {
        // Loose text is a tight list item, where no blank line can be.
        if self.top().inline.is_empty() {
            let between = usize::from(!self.top().content.is_empty());
            self.blank_lines(start, between);
        }
        self.flush();
    }

    /// Two newlines separate blocks; each further pair is an empty paragraph the person made.
    fn blank_lines(&mut self, start: usize, between: usize) {
        let frame = self.top();
        if frame.summary.is_some() || !matches!(frame.tag, None | Some(Tag::BlockQuote(_) | Tag::Item)) {
            return;
        }
        let from = self.top().end;
        let gap = self.source.get(from..start).unwrap_or_default();
        let empties = (gap.matches('\n').count() / 2).saturating_sub(between);
        let paragraphs = std::iter::repeat_with(|| Block::new("paragraph", Vec::new())).take(empties);
        self.top().content.extend(paragraphs);
    }

    fn after_block(&mut self, blocks: Vec<Block>, range: Range<usize>) {
        let end = range.start + self.source[range].trim_end().len();
        let frame = self.top();
        frame.end = end;
        frame.content.extend(blocks);
    }

    fn flush(&mut self) {
        if matches!(
            self.top().tag,
            Some(Tag::Paragraph | Tag::Heading { .. } | Tag::TableCell)
        ) {
            return;
        }
        let inline = std::mem::take(&mut self.top().inline);
        if !inline.is_empty() {
            let blocks = paragraphs(inline);
            self.top().content.extend(blocks);
        }
    }

    /// `<details>` is HTML to `CommonMark`, so its opening and closing lines arrive on their own.
    fn html_block(&mut self, html: &str, range: Range<usize>) {
        let html = html.trim();

        if let Some(rest) = html.strip_prefix("</details>")
            && self.top().summary.is_some()
        {
            self.close_toggle();
            self.after_block(Vec::new(), range.clone());
            self.html_block(rest, range);
        } else if let Some((summary, body)) = details_opening(html)
            && self.depth < MAX_DEPTH
        {
            self.depth += 1;
            let summary = Some(summary);
            self.stack.push(Frame {
                summary,
                ..Frame::default()
            });
            let (body, is_closed) = match body.strip_suffix("</details>") {
                Some(body) => (body.trim(), true),
                None => (body, false),
            };
            let content = parse(body, self.depth).unwrap_or_else(|_| vec![literal(body)]);
            self.top()
                .content
                .extend(content.into_iter().filter(|_| !body.is_empty()));
            if is_closed {
                self.close_toggle();
                self.after_block(Vec::new(), range);
            }
        } else if matches!(html, "<br>" | "<br/>" | "<br />") {
            let content = vec![Block::new("hardBreak", Vec::new())];
            self.after_block(vec![Block::new("paragraph", content)], range);
        } else if !html.is_empty() && !(html.starts_with("<!--") && html.ends_with("-->")) {
            self.after_block(vec![literal(html)], range);
        }
    }

    fn close_toggle(&mut self) {
        self.flush();
        let Some(frame) = self.stack.pop() else {
            return;
        };
        self.depth -= 1;
        let mut body = frame.content;
        if body.is_empty() {
            body.push(Block::new("paragraph", Vec::new()));
        }
        let summary = Block::text(frame.summary.unwrap_or_default(), Attrs::new());
        let summary = Block::new("detailsSummary", merge_text(vec![summary]));
        let details = Block::new("details", vec![summary, Block::new("detailsContent", body)]);
        self.top().content.push(details);
    }

    fn close_toggles(&mut self) {
        while self.top().summary.is_some() {
            self.flush();
            let Some(frame) = self.stack.pop() else {
                return;
            };
            self.depth -= 1;
            let opening = format!("<details> <summary>{}</summary>", frame.summary.unwrap_or_default());
            self.top().content.push(literal(&opening));
            self.top().content.extend(frame.content);
        }
    }
}

fn literal(text: &str) -> Block {
    Block::new("paragraph", vec![Block::text(text, Attrs::new())])
}

fn details_opening(html: &str) -> Option<(String, &str)> {
    let rest = html.strip_prefix("<details>")?.trim_start().strip_prefix("<summary>")?;
    let (summary, body) = rest.split_once("</summary>")?;
    let summary = summary.replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&");

    Some((summary, body.trim()))
}

fn literal_tags(inline: &mut Vec<Block>, tags: &[(&str, &str, usize)]) {
    if tags.is_empty() {
        return;
    }
    // The tags are in the order they were opened, so one pass puts them all back.
    let mut tags = tags.iter().peekable();
    let mut unmarked = Vec::new();

    for (index, mut node) in std::mem::take(inline).into_iter().enumerate() {
        while let Some((tag, mark, _)) = tags.next_if(|(_, _, start)| *start <= index) {
            if !unmarked.contains(mark) {
                unmarked.push(*mark);
            }
            node.marks.retain(|name, _| !unmarked.contains(&&**name));
            inline.push(Block::text(format!("<{tag}>"), node.marks.clone()));
        }
        node.marks.retain(|name, _| !unmarked.contains(&&**name));
        inline.push(node);
    }
    inline.extend(tags.map(|(tag, _, _)| Block::text(format!("<{tag}>"), Attrs::new())));
}

fn one_line(nodes: Vec<Block>) -> Vec<Block> {
    let nodes = nodes.into_iter().map(|node| match &*node.name {
        "media" => {
            let href = format!("file:{}", node.string("file_id"));
            let marks = Attrs::from([("link".into(), link_mark(&href, ""))]);
            Block::text(node.string("name"), marks)
        }
        "softBreak" => Block::text("\n", node.marks),
        _ => node,
    });

    merge_text(nodes.collect())
}

/// Images and embeds on their own line are blocks in the editor.
fn paragraphs(inline: Vec<Block>) -> Vec<Block> {
    fn close(blocks: &mut Vec<Block>, mut run: Vec<Block>) {
        // A code span keeps its spaces.
        let is_plain = |node: &&mut Block| !node.marks.contains_key("code");
        if let Some(first) = run.first_mut().filter(is_plain) {
            first.text = first.text.trim_start().into();
        }
        if let Some(last) = run.last_mut().filter(is_plain) {
            last.text.truncate(last.text.trim_end().len());
        }
        let run = autolink(merge_text(run));
        if !run.is_empty() {
            blocks.push(Block::new("paragraph", run));
        }
    }

    // `&nbsp;` alone is how an empty paragraph is written.
    if let [only] = inline.as_slice()
        && only.text == "\u{a0}"
        && only.marks.is_empty()
    {
        return vec![Block::new("paragraph", Vec::new())];
    }
    let mut blocks = Vec::new();
    let mut run: Vec<Block> = Vec::new();
    let mut line_break = None;

    for line in inline.split_inclusive(|node| &*node.name == "softBreak") {
        let (line, next_break) = match line.split_last() {
            Some((last, line)) if &*last.name == "softBreak" => (line, Some(last.marks.clone())),
            _ => (line, None),
        };
        let line = merge_text(line.to_vec());

        match line.as_slice() {
            [only] if only.is_text() && only.marks.is_empty() && is_embed(&only.text) => {
                close(&mut blocks, std::mem::take(&mut run));
                let embed = Block::new("embed", Vec::new()).with("url", only.text.as_str());
                blocks.push(embed);
            }
            _ => {
                if let Some(marks) = line_break.filter(|_| !run.is_empty()) {
                    run.push(Block::text("\n", marks));
                }
                for node in line {
                    if &*node.name == "media" {
                        close(&mut blocks, std::mem::take(&mut run));
                        blocks.push(node);
                    } else {
                        run.push(node);
                    }
                }
            }
        }
        line_break = next_break;
    }
    close(&mut blocks, run);

    blocks
}

fn heading(level: i64, inline: Vec<Block>) -> Vec<Block> {
    let content = autolink(one_line(inline));

    vec![if level <= 3 {
        Block::new("heading", content).with("level", level)
    } else {
        Block::new("paragraph", content)
    }]
}

fn quote(kind: Option<BlockQuoteKind>, mut content: Vec<Block>) -> Block {
    let callout = match kind {
        Some(BlockQuoteKind::Note) => Some("note"),
        Some(BlockQuoteKind::Tip) => Some("tip"),
        Some(BlockQuoteKind::Warning) => Some("warning"),
        Some(BlockQuoteKind::Caution) => Some("caution"),
        Some(BlockQuoteKind::Important) => {
            content.insert(0, literal("[!IMPORTANT]"));
            None
        }
        None => None,
    };
    if content.is_empty() {
        content.push(Block::new("paragraph", Vec::new()));
    }

    match callout {
        Some(kind) => Block::new("callout", content).with("kind", kind),
        None => Block::new("blockquote", content),
    }
}

/// A list item starts with a paragraph.
fn item(checked: Option<bool>, mut content: Vec<Block>) -> Block {
    match content.first_mut() {
        // "- # a" and a setext underline give a heading, but an item's text is a paragraph.
        Some(first) if &*first.name == "heading" => {
            first.name = "paragraph".into();
            first.attrs.clear();
        }
        Some(first) if &*first.name == "paragraph" => {}
        _ => content.insert(0, Block::new("paragraph", Vec::new())),
    }

    match checked {
        Some(checked) => Block::new("taskItem", content).with("checked", checked),
        None => Block::new("listItem", content),
    }
}

/// Tasks and plain items of one markdown list are separate lists in the editor.
fn lists(start: Option<u64>, items: Vec<Block>) -> Vec<Block> {
    if let Some(start) = start {
        let start = i64::try_from(start).unwrap_or(1);
        return vec![Block::new("orderedList", items).with("start", start)];
    }
    let mut lists: Vec<Block> = Vec::new();

    for item in items {
        let name = if &*item.name == "taskItem" {
            "taskList"
        } else {
            "bulletList"
        };
        match lists.last_mut() {
            Some(list) if &*list.name == name => list.content.push(item),
            _ => lists.push(Block::new(name, vec![item])),
        }
    }

    lists
}

fn table(alignments: &[Alignment], mut rows: Vec<Block>) -> Block {
    for (index, row) in rows.iter_mut().enumerate() {
        for (column, cell) in row.content.iter_mut().enumerate() {
            if index == 0 {
                cell.name = "tableHeader".into();
            }
            cell.attrs.insert("colspan".into(), 1.into());
            cell.attrs.insert("rowspan".into(), 1.into());
            let align = match alignments.get(column) {
                Some(Alignment::Left) => "left",
                Some(Alignment::Center) => "center",
                Some(Alignment::Right) => "right",
                _ => continue,
            };
            cell.attrs.insert("align".into(), align.into());
        }
    }

    Block::new("table", rows)
}

/// A `|` inside a code span of a table row would otherwise split the cell and lose text.
fn escape_table_pipes(source: &str) -> Cow<'_, str> {
    if !source.contains('`') || !source.contains('|') {
        return Cow::Borrowed(source);
    }

    let is_delimiter =
        |line: &str| line.contains('|') && line.contains('-') && line.chars().all(|c| " \t|:->".contains(c));
    let mut lines: Vec<Cow<'_, str>> = source.split('\n').map(Cow::Borrowed).collect();
    let mut in_table = false;

    for index in 0..lines.len() {
        in_table = (in_table && !lines[index].trim().is_empty())
            || (lines[index].contains('|') && lines.get(index + 1).is_some_and(|next| is_delimiter(next)));

        if in_table && lines[index].contains('`') {
            lines[index] = Cow::Owned(escape_code_pipes(&lines[index]));
        }
    }

    Cow::Owned(lines.join("\n"))
}

fn escape_code_pipes(line: &str) -> String {
    let mut output = String::with_capacity(line.len());
    let (mut fence, mut run, mut escaped) = (0, 0, false);

    for c in line.chars() {
        if c != '`' && run > 0 {
            fence = match fence {
                0 => run,
                open if open == run => 0,
                open => open,
            };
            run = 0;
        }
        if c == '`' && !escaped {
            run += 1;
        }
        if c == '|' && fence > 0 && !escaped {
            output.push('\\');
        }
        escaped = c == '\\' && !escaped;
        output.push(c);
    }

    output
}

fn is_uuid(id: &str) -> bool {
    id.len() == 36
        && id.bytes().enumerate().all(|(index, byte)| match index {
            8 | 13 | 18 | 23 => byte == b'-',
            _ => byte.is_ascii_hexdigit(),
        })
}

/// The same hosts and paths as the editor's `parseEmbed`.
fn is_embed(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://") else {
        return false;
    };
    if url.contains(|c: char| c.is_whitespace() || c == '<' || c == '>') {
        return false;
    }

    let rest = rest.split('#').next().unwrap_or_default();
    let (rest, query) = rest.split_once('?').unwrap_or((rest, ""));
    let (host, path) = rest.split_once('/').unwrap_or((rest, ""));
    let segments: Vec<&str> = path.strip_suffix('/').unwrap_or(path).split('/').collect();
    let alphanumeric =
        |id: &str, length: Range<usize>| length.contains(&id.len()) && id.chars().all(|c| c.is_ascii_alphanumeric());
    let is_youtube = |id: &str| id.len() == 11 && id.chars().all(|c| c.is_ascii_alphanumeric() || "_-".contains(c));
    let host = host.to_ascii_lowercase();

    match (host.strip_prefix("www.").unwrap_or(&host), segments.as_slice()) {
        ("youtu.be", [id]) => is_youtube(id),
        ("youtube.com" | "m.youtube.com", ["watch"]) => query
            .split('&')
            .find_map(|pair| pair.strip_prefix("v="))
            .is_some_and(is_youtube),
        ("youtube.com" | "m.youtube.com", ["shorts", id]) => is_youtube(id),
        ("vimeo.com", [id]) => (6..13).contains(&id.len()) && id.bytes().all(|byte| byte.is_ascii_digit()),
        ("loom.com", ["share", id]) => id.len() == 32 && id.bytes().all(|byte| b"0123456789abcdef".contains(&byte)),
        ("figma.com", ["file" | "design" | "proto" | "board", key, ..]) => alphanumeric(key, 10..41),
        _ => false,
    }
}

fn link_mark(href: &str, title: &str) -> Any {
    let title = if title.is_empty() { Any::Null } else { title.into() };

    Any::Map(Arc::new(HashMap::from([
        ("href".into(), href.into()),
        ("target".into(), "_blank".into()),
        ("rel".into(), "noopener noreferrer nofollow".into()),
        ("class".into(), Any::Null),
        ("title".into(), title),
    ])))
}

fn autolink(nodes: Vec<Block>) -> Vec<Block> {
    let mut linked = Vec::with_capacity(nodes.len());

    for node in nodes {
        if !node.is_text() || node.marks.contains_key("link") || node.marks.contains_key("code") {
            linked.push(node);
            continue;
        }

        let mut done = 0;
        for word in node.text.split_inclusive(|c: char| c.is_whitespace() || c == '<') {
            let start = word.as_ptr() as usize - node.text.as_ptr() as usize;
            let word = word.trim_end_matches(|c: char| c.is_whitespace() || c == '<');
            let Some((range, prefix)) = link_in(word) else {
                continue;
            };
            let (from, to) = (start + range.start, start + range.end);
            let mut marks = node.marks.clone();
            marks.insert(
                "link".into(),
                link_mark(&format!("{prefix}{}", &node.text[from..to]), ""),
            );
            linked.push(Block::text(&node.text[done..from], node.marks.clone()));
            linked.push(Block::text(&node.text[from..to], marks));
            done = to;
        }
        linked.push(Block::text(&node.text[done..], node.marks.clone()));
    }

    merge_text(linked)
}

fn link_in(word: &str) -> Option<(Range<usize>, &'static str)> {
    let url = ["https://", "http://", "www."]
        .into_iter()
        .filter_map(|scheme| Some((word.find(scheme)?, scheme)))
        .min();

    if let Some((start, scheme)) = url {
        let mut link = &word[start..];
        let opening = link.matches('(').count();
        let mut closing = link.matches(')').count();
        // The punctuation that closes the sentence around a URL is not part of it.
        loop {
            if let Some(shorter) = link.strip_suffix(['?', '!', '.', ',', ':', ';', '*', '_', '\'', '"', '~']) {
                link = shorter;
            } else if closing > opening && link.ends_with(')') {
                link = &link[..link.len() - 1];
                closing -= 1;
            } else {
                break;
            }
        }
        let prefix = if scheme == "www." { "http://" } else { "" };
        return (link.len() > scheme.len()).then_some((start..start + link.len(), prefix));
    }

    let (local, domain) = word.split_once('@')?;
    let is_local = |c: char| c.is_ascii_alphanumeric() || "._+-".contains(c);
    let start = local.len() - local.chars().rev().take_while(|c| is_local(*c)).count();
    let end = domain
        .find(|c: char| !(c.is_ascii_alphanumeric() || "._-".contains(c)))
        .unwrap_or(domain.len());
    let domain = domain[..end].trim_end_matches('.');
    let is_address = start < local.len() && domain.contains('.') && !domain.ends_with(['-', '_']);

    is_address.then(|| (start..local.len() + 1 + domain.len(), "mailto:"))
}
