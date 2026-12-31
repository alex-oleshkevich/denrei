//! `y-tiptap`'s layout: an element for each node, an `XmlText` for each run of text, no null attributes.

use std::ops::Range;

use yrs::types::Attrs;
use yrs::types::text::YChange;
use yrs::{
    Any, Assoc, IndexedSequence, Out, ReadTxn, StickyIndex, Text, TransactionMut, Xml, XmlElementPrelim, XmlElementRef,
    XmlFragment, XmlFragmentRef, XmlOut, XmlTextPrelim, XmlTextRef,
};

use crate::{Block, MAX_DEPTH, merge_text, read, write};

// The table that finds unchanged blocks and words grows with the square of the changed stretch.
const MAX_COMPARED: usize = 4_000_000;
const MAX_FORMATTED_RUNS: usize = 500;

pub fn load(fragment: &XmlFragmentRef, txn: &impl ReadTxn) -> Block {
    let content = fragment
        .children(txn)
        .flat_map(|child| load_node(&child, txn, 0))
        .collect();

    Block::new("doc", content)
}

fn load_node(node: &XmlOut, txn: &impl ReadTxn, depth: usize) -> Vec<Block> {
    match node {
        XmlOut::Element(element) if depth <= 2 * MAX_DEPTH => {
            let content = element
                .children(txn)
                .flat_map(|child| load_node(&child, txn, depth + 1))
                .collect();
            let mut block = Block::new(element.tag(), merge_text(content));
            block.attrs = element
                .attributes(txn)
                .filter_map(|(key, value)| match value {
                    Out::Any(value) => Some((key.into(), value)),
                    _ => None,
                })
                .collect();
            vec![block]
        }
        XmlOut::Text(text) => load_text(text, txn),
        _ => Vec::new(),
    }
}

fn load_text(text: &XmlTextRef, txn: &impl ReadTxn) -> Vec<Block> {
    text.diff(txn, YChange::identity)
        .into_iter()
        .filter_map(|chunk| match chunk.insert {
            Out::Any(Any::String(value)) => Some(Block::text(
                &*value,
                chunk.attributes.map(|marks| *marks).unwrap_or_default(),
            )),
            _ => None,
        })
        .collect()
}

/// Markdown has no form for an upload that still runs, so its body never names it.
fn is_unfinished_upload(node: &XmlOut, txn: &impl ReadTxn) -> bool {
    let XmlOut::Element(element) = node else {
        return false;
    };

    &**element.tag() == "media"
        && matches!(element.get_attribute(txn, "state"), Some(Out::Any(Any::String(state))) if &*state != "ready")
}

#[derive(PartialEq)]
enum Group<'a> {
    Element(&'a Block),
    Text(Vec<&'a Block>),
}

impl Group<'_> {
    fn fits(&self, child: &XmlOut) -> bool {
        match (child, self) {
            (XmlOut::Element(element), Group::Element(node)) => *element.tag() == node.name,
            (XmlOut::Text(_), Group::Text(_)) => true,
            _ => false,
        }
    }

    fn is_said_by(&self, child: &XmlOut, blocks: &[&Block]) -> bool {
        match self {
            Group::Element(node) => matches!(blocks, [block] if block == node),
            Group::Text(run) => matches!(child, XmlOut::Text(_)) && blocks == run.as_slice(),
        }
    }
}

fn groups(content: &[Block]) -> Vec<Group<'_>> {
    let mut groups: Vec<Group<'_>> = Vec::with_capacity(content.len());

    for node in content {
        match groups.last_mut() {
            Some(Group::Text(run)) if node.is_text() => run.push(node),
            _ if node.is_text() => groups.push(Group::Text(vec![node])),
            _ => groups.push(Group::Element(node)),
        }
    }

    groups
}

/// Makes the fragment say what `target` says. Markdown cannot hold a document exactly, so a block
/// that already reads as its target is left alone, and so is what people type in it.
/// Returns one place for each text it changed, in document order; an empty one is where it only removed text.
pub fn apply(fragment: &XmlFragmentRef, txn: &mut TransactionMut, target: &Block) -> Vec<Range<StickyIndex>> {
    let current = load(fragment, txn);
    let base = read(&write(&current)).unwrap_or(current);
    let mut written = Vec::new();
    apply_children(fragment, txn, "doc", &base.content, &target.content, 0, &mut written);

    written
}

/// What the markdown of each child says. A child the markdown has no match for speaks for itself.
fn views<'a>(
    children: &[&[XmlOut]],
    current: &'a [Vec<Block>],
    base: &'a [Block],
    txn: &impl ReadTxn,
) -> Vec<Vec<&'a Block>> {
    let mut views: Vec<Vec<&Block>> = current.iter().map(|blocks| blocks.iter().collect()).collect();
    let base = groups(base);
    // The body never names a running upload, so no part of it belongs to one.
    let live: Vec<usize> = (0..children.len())
        .filter(|index| !is_unfinished_upload(&children[*index][0], txn))
        .collect();
    // As many blocks on both sides pair up in order, which also holds for blocks that look alike.
    let mut kept = if live.len() == base.len() {
        Vec::new()
    } else {
        common(live.len(), base.len(), |old, new| {
            base[new].is_said_by(&children[live[old]][0], &views[live[old]])
        })
    };
    kept.push((live.len(), base.len()));

    let (mut old, mut new) = (0, 0);
    for (kept_old, kept_new) in kept {
        while old < kept_old && new < kept_new {
            if base[new].fits(&children[live[old]][0]) {
                views[live[old]] = match &base[new] {
                    Group::Element(node) => vec![node],
                    Group::Text(run) => run.clone(),
                };
                (old, new) = (old + 1, new + 1);
            } else if kept_old - old > kept_new - new {
                old += 1;
            } else {
                new += 1;
            }
        }
        (old, new) = (kept_old + 1, kept_new + 1);
    }

    views
}

fn apply_children<P: XmlFragment>(
    parent: &P,
    txn: &mut TransactionMut,
    name: &str,
    base: &[Block],
    content: &[Block],
    depth: usize,
    written: &mut Vec<Range<StickyIndex>>,
) {
    let nodes: Vec<XmlOut> = parent.children(txn).collect();
    // A child is an element, or the texts in a row that hold one run between them.
    let children: Vec<&[XmlOut]> = nodes
        .chunk_by(|a, b| matches!((a, b), (XmlOut::Text(_), XmlOut::Text(_))))
        .collect();
    let current: Vec<Vec<Block>> = children
        .iter()
        .map(|child| merge_text(child.iter().flat_map(|node| load_node(node, txn, depth)).collect()))
        .collect();
    let view = views(&children, &current, base, txn);
    let mut target = groups(content);
    // As `y-tiptap` does: without it, two people who start typing here each make a text of their own.
    if target.is_empty() && matches!(name, "paragraph" | "heading" | "detailsSummary" | "codeBlock") {
        target.push(Group::Text(Vec::new()));
    }
    let mut kept = common(children.len(), target.len(), |old, new| {
        target[new].is_said_by(&children[old][0], &view[old])
    });
    kept.push((children.len(), target.len()));

    // `index` is where the next child goes in the parent as it is being changed.
    let (mut old, mut new, mut index) = (0, 0, 0_u32);
    for (kept_old, kept_new) in kept {
        while old < kept_old || new < kept_new {
            // Markdown has nothing for a space or an empty text at the end of a block, so it stays.
            let is_unsaid = old + 1 == children.len()
                && new == target.len()
                && matches!(children[old][0], XmlOut::Text(_))
                && current[old].iter().all(|node| node.text.trim().is_empty());
            if old < kept_old && (is_unsaid || is_unfinished_upload(&children[old][0], txn)) {
                (old, index) = (old + 1, index + 1);
            } else if old < kept_old && new < kept_new && target[new].fits(&children[old][0]) {
                match (&children[old][0], &target[new]) {
                    (XmlOut::Element(element), Group::Element(node)) => {
                        if let [block] = view[old].as_slice() {
                            apply_element(element, txn, block, node, depth, written);
                        }
                    }
                    (XmlOut::Text(text), Group::Text(run)) => {
                        join(parent, txn, index, text, &children[old][1..]);
                        apply_text(text, txn, &view[old], run, written);
                    }
                    _ => {}
                }
                (old, new, index) = (old + 1, new + 1, index + 1);
            } else if old < kept_old && (new == kept_new || kept_old - old > kept_new - new) {
                parent.remove_range(txn, index, children[old].len() as u32);
                old += 1;
            } else {
                // Inserting by position walks there from the start, so a run of new nodes goes in
                // last first, each at the same place.
                let end = if old == kept_old { kept_new } else { new + 1 };
                let run_start = written.len();
                for group in target[new..end].iter().rev() {
                    let group_start = written.len();
                    match group {
                        Group::Element(node) => {
                            let element = parent.insert(txn, index, XmlElementPrelim::empty(node.name.clone()));
                            apply_element(&element, txn, &Block::default(), node, depth, written);
                        }
                        Group::Text(run) => {
                            let text = parent.insert(txn, index, XmlTextPrelim::new(""));
                            apply_text(&text, txn, &[], run, written);
                        }
                    }
                    // The groups go in last first: each one's places are turned here, and all of them back below.
                    written[group_start..].reverse();
                }
                written[run_start..].reverse();
                index += (end - new) as u32;
                new = end;
            }
        }
        if let Some(kept) = children.get(kept_old) {
            (old, new, index) = (old + 1, new + 1, index + kept.len() as u32);
        }
    }
}

/// Moves the text of `rest`, which follows `first` at `index`, to its end, as the browser does on an edit.
fn join<P: XmlFragment>(parent: &P, txn: &mut TransactionMut, index: u32, first: &XmlTextRef, rest: &[XmlOut]) {
    let moved: Vec<Block> = rest.iter().flat_map(|node| load_node(node, txn, 0)).collect();

    for node in moved {
        let end = first.len(txn);
        first.insert_with_attributes(txn, end, &node.text, node.marks);
    }
    parent.remove_range(txn, index + 1, rest.len() as u32);
}

/// The longest run of unchanged children, in order, as pairs of old and new positions.
fn common(old: usize, new: usize, same: impl Fn(usize, usize) -> bool) -> Vec<(usize, usize)> {
    let start = (0..old.min(new)).take_while(|i| same(*i, *i)).count();
    let end = (0..old.min(new) - start)
        .take_while(|i| same(old - 1 - i, new - 1 - i))
        .count();
    let (mut rows, mut columns) = (old - start - end, new - start - end);
    // Past the bound the changed stretch is paired by position.
    if rows.saturating_mul(columns) > MAX_COMPARED {
        (rows, columns) = (0, 0);
    }
    let mut lengths = vec![0_u32; (rows + 1) * (columns + 1)];
    let at = |row: usize, column: usize| row * (columns + 1) + column;

    for row in (0..rows).rev() {
        for column in (0..columns).rev() {
            lengths[at(row, column)] = if same(start + row, start + column) {
                lengths[at(row + 1, column + 1)] + 1
            } else {
                lengths[at(row + 1, column)].max(lengths[at(row, column + 1)])
            };
        }
    }

    let mut pairs: Vec<(usize, usize)> = (0..start).map(|i| (i, i)).collect();
    let (mut row, mut column) = (0, 0);
    while row < rows && column < columns {
        if same(start + row, start + column) {
            pairs.push((start + row, start + column));
            (row, column) = (row + 1, column + 1);
        } else if lengths[at(row + 1, column)] >= lengths[at(row, column + 1)] {
            row += 1;
        } else {
            column += 1;
        }
    }
    pairs.extend((0..end).rev().map(|i| (old - 1 - i, new - 1 - i)));

    pairs
}

/// Sets what differs from `base`, so an attribute that markdown cannot hold stays.
fn apply_element(
    element: &XmlElementRef,
    txn: &mut TransactionMut,
    base: &Block,
    node: &Block,
    depth: usize,
    written: &mut Vec<Range<StickyIndex>>,
) {
    if depth > 2 * MAX_DEPTH {
        return;
    }

    for key in base.attrs.keys() {
        if !node.attrs.contains_key(key) {
            element.remove_attribute(txn, key);
        }
    }
    for (key, value) in &node.attrs {
        if base.attrs.get(key) != Some(value) && *value != Any::Null {
            element.insert_attribute(txn, key.clone(), value.clone());
        }
    }

    let is_tick_changed = base
        .attrs
        .get("checked")
        .is_some_and(|checked| node.attrs.get("checked") != Some(checked));
    let item_start = written.len();
    apply_children(
        element,
        txn,
        &node.name,
        &base.content,
        &node.content,
        depth + 1,
        written,
    );
    // A tick changes no letter, so the item's own line stands for it.
    if is_tick_changed && let Some(line) = first_line(element, txn) {
        written.insert(item_start, line);
    }
}

/// The text of an element's first block.
fn first_line(element: &XmlElementRef, txn: &TransactionMut) -> Option<Range<StickyIndex>> {
    let XmlOut::Element(block) = element.get(txn, 0)? else {
        return None;
    };
    let texts: Vec<XmlTextRef> = block.children(txn).filter_map(XmlOut::into_xml_text).collect();
    let (first, last) = (texts.first()?, texts.last()?);

    Some(first.sticky_index(txn, 0, Assoc::After)?..last.sticky_index(txn, last.len(txn), Assoc::After)?)
}

fn tokens(text: &str) -> Vec<&str> {
    let mut tokens = Vec::new();
    let mut start = 0;
    let mut previous_is_word = false;

    for (at, c) in text.char_indices() {
        let is_word = c.is_alphanumeric();
        if at > start && !(is_word && previous_is_word) {
            tokens.push(&text[start..at]);
            start = at;
        }
        previous_is_word = is_word;
    }
    if start < text.len() {
        tokens.push(&text[start..]);
    }

    tokens
}

/// Words are compared and not letters, which would match by chance all over an unrelated word.
fn changes<'a>(old: &str, new: &'a str) -> Vec<(Range<usize>, &'a str)> {
    let (old_tokens, new_tokens) = (tokens(old), tokens(new));
    let mut kept = common(old_tokens.len(), new_tokens.len(), |i, j| {
        old_tokens[i] == new_tokens[j]
    });
    kept.push((old_tokens.len(), new_tokens.len()));
    let length = |tokens: &[&str]| tokens.iter().map(|token| token.len()).sum::<usize>();
    let mut changes = Vec::new();
    let (mut old_token, mut new_token, mut old_at, mut new_at) = (0, 0, 0, 0);

    for (kept_old, kept_new) in kept {
        let old_end = old_at + length(&old_tokens[old_token..kept_old]);
        let new_end = new_at + length(&new_tokens[new_token..kept_new]);
        let (removed, added) = (&old[old_at..old_end], &new[new_at..new_end]);
        let prefix: usize = removed
            .chars()
            .zip(added.chars())
            .take_while(|(a, b)| a == b)
            .map(|(a, _)| a.len_utf8())
            .sum();
        let suffix: usize = removed[prefix..]
            .chars()
            .rev()
            .zip(added[prefix..].chars().rev())
            .take_while(|(a, b)| a == b)
            .map(|(a, _)| a.len_utf8())
            .sum();
        if removed != added {
            changes.push((old_at + prefix..old_end - suffix, &added[prefix..added.len() - suffix]));
        }

        // Both sides hold the same token after the stretch.
        let same = old_tokens.get(kept_old).map_or(0, |token| token.len());
        (old_token, new_token) = (kept_old + 1, kept_new + 1);
        (old_at, new_at) = (old_end + same, new_end + same);
    }

    changes
}

/// Held by the letters themselves, so it stays right while others type around it.
fn place(text: &XmlTextRef, txn: &TransactionMut, bytes: Range<usize>) -> Option<Range<StickyIndex>> {
    let at = |index: usize| text.sticky_index(txn, index as u32, Assoc::After);

    Some(at(bytes.start)?..at(bytes.end)?)
}

fn apply_text(
    text: &XmlTextRef,
    txn: &mut TransactionMut,
    base: &[&Block],
    run: &[&Block],
    written: &mut Vec<Range<StickyIndex>>,
) {
    let plain = |nodes: &[&Block]| nodes.iter().map(|node| node.text.as_str()).collect::<String>();
    let old: String = load_text(text, txn).iter().map(|node| node.text.as_str()).collect();
    let base = plain(base);
    let mut run: Vec<Block> = run.iter().map(|node| (*node).clone()).collect();

    // Markdown drops the space at the edges of a block, which the person who types there keeps.
    let lead = &old[..old.len() - old.trim_start().len()];
    if let Some(first) = run.first_mut()
        && !base.starts_with(char::is_whitespace)
    {
        first.text.insert_str(0, lead);
    }
    let trail = &old[old.trim_end().len()..];
    if let Some(last) = run.last_mut()
        && !base.ends_with(char::is_whitespace)
        && !old.trim().is_empty()
    {
        last.text.push_str(trail);
    }
    let new: String = run.iter().map(|node| node.text.as_str()).collect();

    // Each format call walks the text from its start, so new or very finely marked text is written
    // whole, last piece first.
    if old.is_empty() || run.len() > MAX_FORMATTED_RUNS {
        let length = text.len(txn);
        if length > 0 {
            text.remove_range(txn, 0, length);
        }
        for node in run.iter().rev() {
            text.insert_with_attributes(txn, 0, &node.text, node.marks.clone());
        }
        if !new.is_empty() {
            written.extend(place(text, txn, 0..new.len()));
        }
        return;
    }
    let edits = changes(&old, &new);
    let removed_length: usize = edits.iter().map(|(range, _)| range.len()).sum();
    let added_length: usize = edits.iter().map(|(_, added)| added.len()).sum();
    // One place for the whole text, from its first change to its last, as `new` counts it.
    let mut span = edits
        .first()
        .zip(edits.last())
        .map(|((first, _), (last, _))| first.start..last.end + added_length - removed_length);
    // Last first, so that the places before stay where they are.
    for (range, added) in edits.into_iter().rev() {
        let at = range.start as u32;
        // Inserted first, so it hangs on a letter that stays, not on text that someone else adds meanwhile.
        if !added.is_empty() {
            text.insert(txn, at, added);
        }
        if !range.is_empty() {
            text.remove_range(txn, at + added.len() as u32, range.len() as u32);
        }
    }

    let current = load_text(text, txn);
    let mut current = current.iter().map(|node| (node.text.len(), &node.marks));
    let mut wanted = run.iter().map(|node| (node.text.len(), &node.marks));
    let (mut have, mut want) = (current.next(), wanted.next());
    let mut done = 0;

    while let (Some((have_left, have_marks)), Some((want_left, want_marks))) = (have, want) {
        let step = have_left.min(want_left);

        if have_marks != want_marks {
            let mut change: Attrs = want_marks.clone();
            for key in have_marks.keys() {
                change.entry(key.clone()).or_insert(Any::Null);
            }
            text.format(txn, done as u32, step as u32, change);
            let formatted = done..done + step;
            span = Some(match span {
                Some(span) => span.start.min(formatted.start)..span.end.max(formatted.end),
                None => formatted,
            });
        }
        done += step;
        have = if have_left > step {
            Some((have_left - step, have_marks))
        } else {
            current.next()
        };
        want = if want_left > step {
            Some((want_left - step, want_marks))
        } else {
            wanted.next()
        };
    }

    written.extend(span.and_then(|span| place(text, txn, span)));
}
