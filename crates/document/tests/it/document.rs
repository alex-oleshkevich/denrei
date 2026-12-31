use std::collections::BTreeSet;

use denrei_document::{Block, TooComplex, apply, load, read, write};
use yrs::types::text::YChange;
use yrs::updates::decoder::Decode;
use yrs::{
    Any, Assoc, Doc, GetString, IndexedSequence, Out, ReadTxn, StateVector, Text, Transact, Update, Xml,
    XmlElementPrelim, XmlFragment, XmlFragmentRef, XmlOut, XmlTextPrelim, XmlTextRef,
};

const FIXTURES: [&str; 2] = [include_str!("fixtures/text.md"), include_str!("fixtures/blocks.md")];
const NODES: usize = 24;
const MARKS: usize = 5;

fn fragment(doc: &Doc) -> XmlFragmentRef {
    doc.get_or_insert_xml_fragment("default")
}

fn put(doc: &Doc, target: &Block) {
    let fragment = fragment(doc);
    apply(&fragment, &mut doc.transact_mut(), target);
}

fn loaded(doc: &Doc) -> Block {
    let fragment = fragment(doc);
    load(&fragment, &doc.transact())
}

fn sync(from: &Doc, to: &Doc) {
    let update = from.transact().encode_state_as_update_v1(&StateVector::default());
    fragment(to);
    to.transact_mut()
        .apply_update(Update::decode_v1(&update).unwrap())
        .unwrap();
}

fn names(block: &Block, nodes: &mut BTreeSet<String>, marks: &mut BTreeSet<String>) {
    nodes.insert(block.name.to_string());
    marks.extend(block.marks.keys().map(ToString::to_string));
    for child in &block.content {
        names(child, nodes, marks);
    }
}

// A page never changes by itself, on the first save or a later one.
// GIVEN markdown that holds every node and mark of the editor
// WHEN it is read, applied to a Yjs document, loaded and written
// THEN the markdown is the same
// AND reading it again gives the same document
#[test]
fn every_node_and_mark_survives_a_round_trip() {
    let (mut nodes, mut marks) = (BTreeSet::new(), BTreeSet::new());

    for markdown in FIXTURES {
        let document = read(markdown).unwrap();
        let doc = Doc::new();
        put(&doc, &document);

        assert_eq!(loaded(&doc), document);
        assert_eq!(write(&document), markdown.trim_end());
        assert_eq!(read(&write(&document)).as_ref(), Ok(&document));
        names(&document, &mut nodes, &mut marks);
    }

    assert_eq!((nodes.len(), marks.len()), (NODES, MARKS), "{nodes:?} {marks:?}");
}

// A change applied by the server keeps what a person does at the same time.
// GIVEN two copies of "one", "two", "friday", an empty paragraph and "drop", with an upload that still runs
// WHEN a person types in "one", after "friday", in the empty one and after "drop"
// AND the server changes "two" and the end of "friday", and empties "drop"
// THEN both copies hold every change and the upload, and no letter is between the person's
#[test]
fn apply_keeps_a_concurrent_edit() {
    // With these ids, what is typed after a replaced letter lands before its replacement if that hangs on it.
    let (server, person) = (Doc::with_client_id(2), Doc::with_client_id(1));
    put(&server, &read("one\n\ntwo\n\nfriday\n\n&nbsp;\n\ndrop").unwrap());
    {
        let fragment = fragment(&server);
        let mut txn = server.transact_mut();
        let upload = fragment.insert(&mut txn, 1, XmlElementPrelim::empty("media"));
        upload.insert_attribute(&mut txn, "state", "uploading");
    }
    sync(&server, &person);

    {
        let fragment = fragment(&person);
        let mut txn = person.transact_mut();
        text_at(&fragment, &txn, 0).push(&mut txn, " typed");
        text_at(&fragment, &txn, 3).push(&mut txn, " and test");
        // The server made a text for the empty paragraph, so two people who start there share it.
        text_at(&fragment, &txn, 4).push(&mut txn, "new");
        text_at(&fragment, &txn, 5).push(&mut txn, " kept");
    }
    put(
        &server,
        &read("one\n\ntwo changed\n\nfridau\n\n&nbsp;\n\n&nbsp;").unwrap(),
    );
    sync(&person, &server);
    sync(&server, &person);

    assert_eq!(
        write(&loaded(&server)),
        "one typed\n\ntwo changed\n\nfridau and test\n\nnew\n\nkept"
    );
    assert_eq!(loaded(&person), loaded(&server));
    assert_eq!(&*loaded(&server).content[1].name, "media");
}

// One run of text that Yjs keeps in two nodes, as when two people start a paragraph at once, loses nothing.
// GIVEN a paragraph whose text "See here " is in two nodes before a reference
// WHEN the server applies markdown that changes only the reference
// THEN the whole text is still there
#[test]
fn apply_keeps_a_run_of_text_held_in_two_nodes() {
    let server = Doc::new();
    put(&server, &read("See [[issue:DEN-1]]").unwrap());
    {
        let fragment = fragment(&server);
        let mut txn = server.transact_mut();
        let Some(XmlOut::Element(paragraph)) = fragment.get(&txn, 0) else {
            panic!("no paragraph");
        };
        paragraph.insert(&mut txn, 1, XmlTextPrelim::new("here "));
    }

    put(&server, &read("See here [[issue:DEN-2]]").unwrap());

    assert_eq!(write(&loaded(&server)), "See here [[issue:DEN-2]]");
}

// The fragment is taken before the transaction: asking the document for it inside one never returns.
fn text_at(fragment: &XmlFragmentRef, txn: &impl ReadTxn, block: u32) -> XmlTextRef {
    let Some(XmlOut::Element(paragraph)) = fragment.get(txn, block) else {
        panic!("no paragraph");
    };
    let Some(XmlOut::Text(text)) = paragraph.get(txn, 0) else {
        panic!("no text");
    };

    text
}

// A server's change leaves what it did not change, down to the place of each character.
// GIVEN a person's paragraph that ends in a space, and one with the words "brown" between two others
// WHEN the server applies markdown that changes another paragraph and both of those words
// THEN the space is still there
// AND a cursor at "brown" is still at "brown"
#[test]
fn apply_leaves_untouched_text_where_it_is() {
    let doc = Doc::new();
    put(&doc, &read("old\n\nhello\n\nquick brown fox").unwrap());
    let fragment = fragment(&doc);
    let cursor = {
        let mut txn = doc.transact_mut();
        text_at(&fragment, &txn, 1).push(&mut txn, " ");
        let text = text_at(&fragment, &txn, 2);
        text.sticky_index(&txn, 6, Assoc::After).unwrap()
    };

    put(&doc, &read("new\n\nhello\n\nslow brown dog").unwrap());

    let txn = doc.transact();
    assert_eq!(text_at(&fragment, &txn, 1).get_string(&txn), "hello ");
    assert_eq!(text_at(&fragment, &txn, 2).get_string(&txn), "slow brown dog");
    assert_eq!(cursor.get_offset(&txn).unwrap().index, 5);
}

// The server learns where it changed text, so open pages can show an agent's edit there.
// GIVEN a document "öne friend of two", "two" and an open task "task"
// WHEN the server applies two changes to the first, bolds "two", ticks the task and adds "four" and "five"
// THEN it reports one place for each of these texts, in the order of the document
#[test]
fn apply_reports_the_text_it_changed() {
    let doc = Doc::new();
    put(&doc, &read("öne friend of two\n\ntwo\n\n- [ ] task").unwrap());
    let fragment = fragment(&doc);
    let mut txn = doc.transact_mut();
    let target = read("öne góod friend of thrée\n\n**two**\n\n- [x] task\n\nfour\n\nfive").unwrap();

    let changed = apply(&fragment, &mut txn, &target);

    let written: Vec<String> = changed
        .iter()
        .map(|place| {
            let start = place.start.get_offset(&txn).unwrap();
            let end = place.end.get_offset(&txn).unwrap();
            let text: String = XmlTextRef::from(start.branch)
                .diff(&txn, YChange::identity)
                .into_iter()
                .filter_map(|chunk| match chunk.insert {
                    Out::Any(Any::String(value)) => Some(value.to_string()),
                    _ => None,
                })
                .collect();
            text[start.index as usize..end.index as usize].to_owned()
        })
        .collect();
    assert_eq!(written, ["góod friend of thrée", "two", "task", "four", "five"]);
}

// Hostile nesting is refused instead of followed.
// GIVEN quotes or lists nested 33 deep, or 100000 quote markers
// WHEN the markdown is read
// THEN it is refused as too complex
#[test]
fn nesting_past_the_limit_is_refused() {
    let lists: String = (0..33).map(|level| format!("{}- a\n", "  ".repeat(level))).collect();

    for markdown in [format!("{} a", "> ".repeat(33)), lists, ">".repeat(100_000)] {
        assert_eq!(read(&markdown), Err(TooComplex));
    }
    assert!(read(&format!("{} a", "> ".repeat(32))).is_ok());
}
