use app::actions::runners::agent_options;
use serde_json::{Value, json};

fn reply(config_options: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": 2, "result": { "configOptions": config_options } })
}

fn models(options: Value) -> Value {
    reply(json!([{ "id": "model", "category": "model", "type": "select", "options": options }]))
}

fn names(options: &app::runner::AgentOptions) -> Vec<String> {
    options.models.iter().map(|choice| choice.name.clone()).collect()
}

// Each list comes from the first select entry of its category.
// GIVEN config options for model, thought_level and mode, grouped models, a boolean entry and an unknown category
// WHEN we read the options
// THEN the models are flattened in the agent's order
// AND the efforts and modes come from their own entries
// AND the boolean entry and the unknown category are ignored
#[test]
fn each_list_comes_from_the_first_select_entry_of_its_category() {
    let options = agent_options(&reply(json!([
        { "id": "fast", "category": "model", "type": "boolean", "currentValue": false },
        { "id": "agent", "category": "other", "type": "select", "options": [{ "value": "x", "name": "X" }] },
        { "id": "model", "category": "model", "type": "select", "options": [
            { "group": "g1", "name": "Group one", "options": [{ "value": "a", "name": "A" }, { "value": "b", "name": "B" }] },
            { "value": "c", "name": "C" },
            { "group": "g2", "name": "Group two", "options": [{ "value": "d", "name": "D" }] }
        ] },
        { "id": "model2", "category": "model", "type": "select", "options": [{ "value": "z", "name": "Z" }] },
        { "id": "effort", "category": "thought_level", "type": "select", "options": [{ "value": "low", "name": "Low" }] },
        { "id": "mode", "category": "mode", "type": "select", "options": [{ "value": "plan", "name": "Plan Mode" }] }
    ])));

    assert_eq!(names(&options), ["A", "B", "C", "D"]);
    assert_eq!(
        serde_json::to_value(&options).unwrap(),
        json!({
            "models": [
                { "id": "a", "name": "A" },
                { "id": "b", "name": "B" },
                { "id": "c", "name": "C" },
                { "id": "d", "name": "D" }
            ],
            "efforts": [{ "id": "low", "name": "Low" }],
            "modes": [{ "id": "plan", "name": "Plan Mode" }]
        })
    );
}

// A reply with nothing usable reports no options.
// GIVEN an error reply, and a reply with no config options
// WHEN we read the options
// THEN all three lists are empty
#[test]
fn a_reply_without_config_options_reports_empty_lists() {
    for reply in [
        json!({ "jsonrpc": "2.0", "id": 2, "error": { "code": -32601, "message": "no" } }),
        json!({ "jsonrpc": "2.0", "id": 2, "result": {} }),
    ] {
        assert_eq!(
            serde_json::to_value(agent_options(&reply)).unwrap(),
            json!({ "models": [], "efforts": [], "modes": [] })
        );
    }
}

// A list is capped.
// GIVEN 80 models
// WHEN we read the options
// THEN the first 50 are kept, in order
#[test]
fn a_list_keeps_the_first_50_choices() {
    let many: Vec<Value> = (0..80)
        .map(|number| json!({ "value": format!("m{number}"), "name": format!("Model {number}") }))
        .collect();

    let options = agent_options(&models(json!(many)));

    assert_eq!(options.models.len(), 50);
    assert_eq!(options.models[0].id, "m0");
    assert_eq!(options.models[49].id, "m49");
}

// Long text is cut.
// GIVEN a model whose name is 300 characters
// WHEN we read the options
// THEN the name is cut to 100 characters
#[test]
fn a_long_name_is_cut_to_100_characters() {
    let options = agent_options(&models(json!([{ "value": "big", "name": "n".repeat(300) }])));

    assert_eq!(options.models[0].name, "n".repeat(100));
}

// Bad choices are dropped one by one.
// GIVEN models whose value or name is missing, empty, not a string, or holds a control character
// AND one good model
// WHEN we read the options
// THEN only the good model is kept
#[test]
fn a_bad_choice_is_dropped_and_the_others_stay() {
    let options = agent_options(&models(json!([
        { "name": "No value" },
        { "value": "no-name" },
        { "value": "", "name": "Empty value" },
        { "value": "empty-name", "name": "" },
        { "value": 7, "name": "Number value" },
        { "value": "number-name", "name": 7 },
        { "value": "control\u{7}", "name": "Control value" },
        { "value": "control-name", "name": "Bad\nname" },
        { "value": "good", "name": "Good" }
    ])));

    assert_eq!(names(&options), ["Good"]);
}
