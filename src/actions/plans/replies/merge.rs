use std::collections::BTreeSet;

use serde_json::{Map, Value};

/// Moving an item or trashing it is no reason to keep what the agent added.
const PLACE_FIELDS: [&str; 7] = ["x", "y", "w", "h", "z", "sort_order", "deleted_at"];

fn field<'a>(value: &'a Value, name: &str) -> &'a Value {
    value.get(name).unwrap_or(&Value::Null)
}

fn field_names(values: &[&Value]) -> BTreeSet<String> {
    values
        .iter()
        .filter_map(|value| value.as_object())
        .flat_map(|fields| fields.keys().cloned())
        .collect()
}

pub(super) fn is_same_content(one: &Value, other: &Value) -> bool {
    let content = |row: &Value| {
        let mut row = row.clone();
        if let Some(fields) = row.as_object_mut() {
            fields.retain(|name, _| !PLACE_FIELDS.contains(&name.as_str()));
        }
        // The end of a round takes the options off a question.
        if let Some(body) = row.get_mut("body").and_then(Value::as_object_mut) {
            body.remove("asked");
        }

        row
    };

    content(one) == content(other)
}

/// For each field the agent touched: the oldest value before and the newest after.
/// `last` is what the previous call left, so where `before` differs, a person changed it. That field starts again
/// from the person's value, and `is_taken` says that they took over something the agent had written.
pub(super) fn folded(
    first: &Value,
    last: &Value,
    before: &Value,
    after: &Value,
    is_taken: &mut bool,
) -> (Value, Value) {
    if last == before {
        return (first.clone(), after.clone());
    }
    if [first, last, before, after].iter().all(|value| value.is_object()) {
        let (mut oldest, mut newest) = (Map::new(), Map::new());
        for name in field_names(&[first, last, before, after]) {
            let (old, new) = folded(
                field(first, &name),
                field(last, &name),
                field(before, &name),
                field(after, &name),
                is_taken,
            );
            if !old.is_null() {
                oldest.insert(name.clone(), old);
            }
            if !new.is_null() {
                newest.insert(name, new);
            }
        }

        return (Value::Object(oldest), Value::Object(newest));
    }
    *is_taken |= first != last && first != before;

    (before.clone(), after.clone())
}

/// What `now` is without the reply; a field that changed since stays and sets `is_kept`.
pub(super) fn without_reply(now: &Value, before: &Value, after: &Value, is_kept: &mut bool) -> Value {
    if before == after || now == before {
        return now.clone();
    }
    if now == after {
        return before.clone();
    }
    if [now, before, after].iter().all(|value| value.is_object()) {
        let fields = field_names(&[now, before, after]).into_iter().filter_map(|name| {
            let value = without_reply(field(now, &name), field(before, &name), field(after, &name), is_kept);

            (!value.is_null()).then_some((name, value))
        });

        return Value::Object(fields.collect());
    }
    *is_kept = true;

    now.clone()
}

/// The new `start` of a newer reply after the undo of an older one, so its own undo does not bring the older one back.
pub(super) fn rebased(start: &Value, end: &Value, before: &Value, after: &Value) -> Value {
    if before == after || start == end {
        return start.clone();
    }
    if [start, before, after].iter().all(|value| value.is_object()) {
        let fields = field_names(&[start, before, after]).into_iter().filter_map(|name| {
            let value = rebased(
                field(start, &name),
                field(end, &name),
                field(before, &name),
                field(after, &name),
            );

            (!value.is_null()).then_some((name, value))
        });

        return Value::Object(fields.collect());
    }
    if start == after || (before.is_null() && is_same_content(start, after)) {
        return before.clone();
    }

    start.clone()
}
