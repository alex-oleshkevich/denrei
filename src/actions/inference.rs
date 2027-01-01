use std::collections::{BTreeMap, HashSet};
use std::time::Duration;

use denrei_client::guarded::{check_url, guarded_client};
use denrei_client::login::{LoginError, read_capped};
use denrei_client::{HttpError, Method, RequestBuilder, Response};
use serde::Serialize;
use serde_json::{Map, Value, json};

use crate::actions::mcp_oauth::allow_private_urls;
use crate::models::AiProvider;

const TIMEOUT: Duration = Duration::from_secs(180);
const MAX_RESPONSE_BYTES: usize = 8 * 1024 * 1024;
const MAX_REPLY_BYTES: usize = 256 * 1024;
const MAX_TOKENS: i64 = 100_000_000;
const MAX_OUTPUT_TOKENS: usize = 16_384;
const MAX_CALLS: usize = 32;
const MODELS_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_MODELS: usize = 1000;
// The longest model that agent settings accept.
const MAX_MODEL_ID_CHARS: usize = 100;
const MAX_MODEL_NAME_CHARS: usize = 200;
const MAX_SEARCHES: usize = 5;

pub struct Turn {
    pub message: Value,
    pub input_tokens: i64,
    pub output_tokens: i64,
    /// The provider stopped a long search half way: send the history back to let it go on.
    pub is_paused: bool,
}

#[derive(Serialize)]
pub struct ModelChoice {
    pub id: String,
    pub name: String,
}

fn failed() -> laravel::Error {
    laravel::abort_with(502, "The AI provider could not complete the request.")
}

fn transport_error(error: HttpError) -> laravel::Error {
    if error.is_timeout() {
        laravel::abort(504)
    } else {
        failed()
    }
}

fn provider_request(provider: &AiProvider, method: Method, path: &str) -> laravel::Result<RequestBuilder> {
    let base = match provider.kind.as_str() {
        "openai" => "https://api.openai.com/v1",
        "openrouter" => "https://openrouter.ai/api/v1",
        "anthropic" => "https://api.anthropic.com/v1",
        "openai_compatible" | "anthropic_compatible" => provider.base_url.as_deref().ok_or_else(failed)?,
        _ => return Err(failed()),
    };
    let url = format!("{}/{path}", base.trim_end_matches('/'));
    let private = allow_private_urls();
    check_url(&url, private).map_err(|_| failed())?;
    let request = guarded_client(private)?.request(method, url);
    let key = provider.encrypted_api_key.as_str();

    Ok(
        if matches!(provider.kind.as_str(), "anthropic" | "anthropic_compatible") {
            request
                .header("x-api-key", key)
                .header("anthropic-version", "2023-06-01")
        } else {
            request.bearer_auth(key)
        },
    )
}

pub async fn list_models(provider: &AiProvider) -> laravel::Result<Vec<ModelChoice>> {
    let path = match provider.kind.as_str() {
        "anthropic" | "anthropic_compatible" => "models?limit=1000",
        _ => "models",
    };
    let request = provider_request(provider, Method::GET, path)?.timeout(MODELS_TIMEOUT);
    let response = request.send().await.map_err(transport_error)?;
    // The provider's status is not passed on: our own 401 would tell the browser that its session ended.
    if !response.status().is_success() {
        return Err(failed());
    }
    let body = read_capped(response, MAX_RESPONSE_BYTES)
        .await
        .map_err(|error| match error {
            LoginError::Http(error) => transport_error(error),
            _ => failed(),
        })?;
    let reply: Value = serde_json::from_slice(&body).map_err(|_| failed())?;
    let mut seen_ids = HashSet::new();
    let mut models: Vec<ModelChoice> = reply["data"]
        .as_array()
        .ok_or_else(failed)?
        .iter()
        .filter_map(model_choice)
        .filter(|model| seen_ids.insert(model.id.clone()))
        .collect();
    models.sort_by(|a, b| a.name.cmp(&b.name));
    models.truncate(MAX_MODELS);

    Ok(models)
}

fn model_choice(entry: &Value) -> Option<ModelChoice> {
    let id = entry["id"].as_str()?;
    if id.is_empty() || id.chars().count() > MAX_MODEL_ID_CHARS {
        return None;
    }
    let name = entry["display_name"].as_str().or(entry["name"].as_str()).unwrap_or(id);

    Some(ModelChoice {
        id: id.to_owned(),
        name: name.chars().take(MAX_MODEL_NAME_CHARS).collect(),
    })
}

pub async fn infer<F>(
    provider: &AiProvider,
    model: &str,
    effort: Option<&str>,
    messages: &[Value],
    tools: &[Value],
    can_search: &mut bool,
    on_text: impl FnMut(String) -> F + Send,
) -> laravel::Result<Turn>
where
    F: Future<Output = laravel::Result<()>> + Send,
{
    let kind = provider.kind.as_str();
    let path = match kind {
        "openai" => "responses",
        "anthropic" | "anthropic_compatible" => "messages",
        _ => "chat/completions",
    };
    let request = provider_request(provider, Method::POST, path)?.timeout(TIMEOUT);
    let mut body = json!({"model": model, "stream": true});
    if kind == "openai" {
        responses_body(&mut body, messages, tools, effort);
    } else if matches!(kind, "anthropic" | "anthropic_compatible") {
        anthropic_body(&mut body, messages, tools, effort)?;
    } else {
        body["messages"] = json!(messages);
        if !tools.is_empty() {
            body["tools"] = json!(tools);
        }
        if let Some(effort) = effort {
            if kind == "openrouter" {
                body["reasoning"] = json!({"effort": effort});
            } else {
                body["reasoning_effort"] = json!(effort);
            }
        }
    }
    let search = match kind {
        "openai" => Some(json!({"type":"web_search"})),
        // The basic version: the newer ones run the search inside code execution.
        "anthropic" => Some(json!({"type":"web_search_20250305","name":"web_search","max_uses":MAX_SEARCHES})),
        "openrouter" => Some(json!({"type":"openrouter:web_search","parameters":{"max_uses":MAX_SEARCHES}})),
        _ => None,
    };
    let response = send_with_search(request, body, search, can_search).await?;
    match response.status().as_u16() {
        200..=299 => {}
        status @ (400 | 401 | 403 | 404 | 422 | 429) => return Err(laravel::abort(status)),
        _ => return Err(failed()),
    }

    read_stream(response, on_text).await
}

/// A provider or key without web search refuses the whole request, so it goes once more without the tool.
pub async fn send_with_search(
    request: RequestBuilder,
    body: Value,
    search: Option<Value>,
    can_search: &mut bool,
) -> laravel::Result<Response> {
    if let Some(search) = search.filter(|_| *can_search) {
        let mut searching = body.clone();
        // OpenAI caps searches on the request, not on the tool. Our function tools do not count.
        if search["type"] == "web_search" {
            searching["max_tool_calls"] = json!(MAX_SEARCHES);
        }
        match searching["tools"].as_array_mut() {
            Some(tools) => tools.push(search),
            None => searching["tools"] = json!([search]),
        }
        let first = request.try_clone().ok_or_else(failed)?;
        let response = first.json(&searching).send().await.map_err(transport_error)?;
        if response.status().as_u16() != 400 {
            return Ok(response);
        }
        *can_search = false;
    }

    request.json(&body).send().await.map_err(transport_error)
}

pub async fn read_stream<F>(
    mut response: Response,
    mut on_text: impl FnMut(String) -> F + Send,
) -> laravel::Result<Turn>
where
    F: Future<Output = laravel::Result<()>> + Send,
{
    let mut stream = Stream::default();
    let mut pending = Vec::new();
    let mut size = 0;
    loop {
        let chunk = response.chunk().await.map_err(transport_error)?;
        let eof = chunk.is_none();
        size += chunk.as_ref().map_or(0, |bytes| bytes.len());
        if size > MAX_RESPONSE_BYTES {
            return Err(failed());
        }
        for bytes in chunk.as_deref().unwrap_or(b"\n").split_inclusive(|byte| *byte == b'\n') {
            pending.extend_from_slice(bytes);
            if !bytes.ends_with(b"\n") {
                continue;
            }
            let data = pending.strip_prefix(b"data:").unwrap_or_default().trim_ascii();
            if data.is_empty() {
                pending.clear();
                continue;
            }
            if data == b"[DONE]" {
                return stream.finish();
            }
            let event: Value = serde_json::from_slice(data).map_err(|_| failed())?;
            pending.clear();
            if event["type"] == "message_stop" {
                return stream.finish();
            }
            if event["type"] == "response.completed" {
                return stream.complete_response(event);
            }
            let text = stream.event(&event)?;
            if !text.is_empty() {
                if stream.text.len() + text.len() > MAX_REPLY_BYTES {
                    return Err(failed());
                }
                stream.text.push_str(text);
                on_text(text.to_owned()).await?;
            }
        }
        if eof {
            return if stream.finished {
                stream.finish()
            } else {
                Err(failed())
            };
        }
    }
}

fn responses_body(body: &mut Value, messages: &[Value], tools: &[Value], effort: Option<&str>) {
    let mut input = Vec::new();
    for message in messages {
        if let Some(output) = message["output"].as_array() {
            input.extend_from_slice(output);
        } else if message["role"] == "tool" {
            input.push(
                json!({"type":"function_call_output","call_id":message["tool_call_id"],"output":message["content"]}),
            );
        } else {
            input.push(message.clone());
        }
    }
    body["store"] = json!(false);
    body["include"] = json!(["reasoning.encrypted_content"]);
    body["input"] = Value::Array(input);
    let tools: Vec<Value> = tools
        .iter()
        .map(|tool| {
            let mut function = tool["function"].clone();
            function["type"] = json!("function");
            function["strict"] = json!(false);
            function
        })
        .collect();
    body["tools"] = Value::Array(tools);
    if let Some(effort) = effort {
        body["reasoning"] = json!({"effort":effort});
    }
}

fn anthropic_body(body: &mut Value, messages: &[Value], tools: &[Value], effort: Option<&str>) -> laravel::Result<()> {
    let mut history: Vec<Value> = Vec::new();
    let mut system = Vec::new();
    for message in messages {
        let content = &message["content"];
        match message["role"].as_str() {
            Some("system") => system.push(content.as_str().ok_or_else(failed)?),
            Some("assistant") if history.is_empty() => continue,
            Some("tool") => {
                let block = json!({"type":"tool_result","tool_use_id":message["tool_call_id"],"content":content});
                if let Some(last) = history.last_mut()
                    && last["role"] == "user"
                    && let Some(blocks) = last["content"].as_array_mut()
                {
                    blocks.push(block);
                } else {
                    history.push(json!({"role":"user","content":[block]}));
                }
            }
            Some("assistant") if message["content_blocks"].is_array() => {
                history.push(json!({"role":"assistant","content":message["content_blocks"]}));
            }
            Some("assistant") if message["tool_calls"].is_array() => {
                let mut blocks = Vec::new();
                if content.as_str().is_some_and(|text| !text.is_empty()) {
                    blocks.push(json!({"type":"text","text":content}));
                }
                for call in message["tool_calls"].as_array().ok_or_else(failed)? {
                    let function = &call["function"];
                    let args = function["arguments"].as_str().ok_or_else(failed)?;
                    let input: Value = serde_json::from_str(args).unwrap_or_else(|_| json!({}));
                    blocks.push(json!({"type":"tool_use","id":call["id"],"name":function["name"],"input":input}));
                }
                history.push(json!({"role":"assistant","content":blocks}));
            }
            _ => history.push(message.clone()),
        }
    }
    body["messages"] = Value::Array(history);
    body["max_tokens"] = json!(MAX_OUTPUT_TOKENS);
    if !system.is_empty() {
        body["system"] = json!(system.join("\n"));
    }
    if let Some(effort) = effort {
        body["output_config"] = json!({"effort":effort});
    }
    let tools: Vec<Value> = tools
        .iter()
        .map(|tool| {
            let function = &tool["function"];
            json!({"name":function["name"],"description":function["description"],"input_schema":function["parameters"]})
        })
        .collect();
    if !tools.is_empty() {
        body["tools"] = Value::Array(tools);
    }
    Ok(())
}

#[derive(Default)]
struct Stream {
    text: String,
    calls: BTreeMap<u64, Call>,
    input: i64,
    output: i64,
    finished: bool,
    is_paused: bool,
    follows_search: bool,
    // Anthropic's content blocks by index. A turn that searched sends them back as they came.
    blocks: BTreeMap<u64, Map<String, Value>>,
}

#[derive(Default)]
struct Call {
    id: String,
    name: String,
    arguments: String,
}

impl Stream {
    fn complete_response(mut self, mut event: Value) -> laravel::Result<Turn> {
        let response = event.get_mut("response").ok_or_else(failed)?;
        self.input = response["usage"]["input_tokens"].as_i64().unwrap_or_default();
        self.output = response["usage"]["output_tokens"].as_i64().unwrap_or_default();
        let output = response.get_mut("output").ok_or_else(failed)?.take();
        for item in output.as_array().ok_or_else(failed)? {
            if item["type"] == "function_call" {
                if self.calls.len() >= MAX_CALLS {
                    return Err(failed());
                }
                self.calls.insert(
                    self.calls.len() as u64,
                    Call {
                        id: item["call_id"].as_str().ok_or_else(failed)?.to_owned(),
                        name: item["name"].as_str().ok_or_else(failed)?.to_owned(),
                        arguments: item["arguments"].as_str().ok_or_else(failed)?.to_owned(),
                    },
                );
            }
        }
        let mut turn = self.finish()?;
        turn.message["output"] = output;
        Ok(turn)
    }

    fn event<'a>(&mut self, event: &'a Value) -> laravel::Result<&'a str> {
        if !event["error"].is_null() {
            return Err(failed());
        }
        let usage = &event["usage"];
        let delta = &event["delta"];
        match event["type"].as_str() {
            Some("response.failed" | "response.incomplete" | "error") => return Err(failed()),
            Some("response.output_text.delta" | "response.refusal.delta") => return delta.as_str().ok_or_else(failed),
            // OpenAI writes before and after a search in separate messages.
            Some("response.output_item.added") if event["item"]["type"] == "message" && !self.text.is_empty() => {
                return Ok("\n\n");
            }
            Some("message_start") => {
                self.input = event["message"]["usage"]["input_tokens"].as_i64().unwrap_or_default()
            }
            Some("message_delta") => {
                if delta["stop_reason"] == "max_tokens" {
                    return Err(failed());
                }
                self.is_paused = delta["stop_reason"] == "pause_turn";
                // A search adds its results to the input after the message starts.
                self.input = usage["input_tokens"].as_i64().unwrap_or(self.input);
                self.output = usage["output_tokens"].as_i64().unwrap_or_default();
            }
            Some("content_block_start") => {
                let index = event["index"].as_u64().ok_or_else(failed)?;
                let block = event["content_block"].as_object().ok_or_else(failed)?;
                self.blocks.insert(index, block.clone());
                // Text before and after a search comes in separate blocks, with nothing between them.
                match event["content_block"]["type"].as_str() {
                    Some("web_search_tool_result") => self.follows_search = true,
                    Some("text") if std::mem::take(&mut self.follows_search) && !self.text.is_empty() => {
                        return Ok("\n\n");
                    }
                    _ => {}
                }
            }
            Some("content_block_delta") => {
                if let Some(block) = event["index"].as_u64().and_then(|index| self.blocks.get_mut(&index)) {
                    extend_block(block, delta);
                }
                return Ok(delta["text"].as_str().unwrap_or_default());
            }
            None => {
                let choice = &event["choices"][0];
                self.finished |= matches!(choice["finish_reason"].as_str(), Some("stop" | "tool_calls"));
                if matches!(
                    choice["finish_reason"].as_str(),
                    Some("length" | "content_filter" | "error")
                ) {
                    return Err(failed());
                }
                self.input = usage["prompt_tokens"].as_i64().unwrap_or(self.input);
                self.output = usage["completion_tokens"].as_i64().unwrap_or(self.output);
                let delta = &choice["delta"];
                if let Some(calls) = delta["tool_calls"].as_array() {
                    for part in calls {
                        let call = self.call(part)?;
                        if let Some(id) = part["id"].as_str()
                            && call.id != id
                        {
                            call.id.push_str(id);
                        }
                        if let Some(name) = part["function"]["name"].as_str()
                            && call.name != name
                        {
                            call.name.push_str(name);
                        }
                        call.arguments
                            .push_str(part["function"]["arguments"].as_str().unwrap_or_default());
                    }
                }
                return Ok(delta["content"].as_str().unwrap_or_default());
            }
            _ => {}
        }
        Ok("")
    }

    fn call(&mut self, part: &Value) -> laravel::Result<&mut Call> {
        let index = part["index"].as_u64().ok_or_else(failed)?;
        if self.calls.len() >= MAX_CALLS && !self.calls.contains_key(&index) {
            return Err(failed());
        }
        Ok(self.calls.entry(index).or_default())
    }

    /// Reads our function calls out of the content blocks. Returns the blocks only when the turn searched.
    fn take_blocks(&mut self) -> laravel::Result<Option<Vec<Value>>> {
        let mut blocks = Vec::new();
        let mut has_searched = false;
        for (index, mut block) in std::mem::take(&mut self.blocks) {
            let arguments = match block.remove("partial_json") {
                Some(Value::String(arguments)) => arguments,
                _ => String::new(),
            };
            if !arguments.is_empty() {
                let input = serde_json::from_str(&arguments).unwrap_or_else(|_| json!({}));
                block.insert("input".to_owned(), input);
            }
            let field = |name| block.get(name).and_then(Value::as_str);
            match field("type") {
                Some("tool_use") => {
                    let call = Call {
                        id: field("id").ok_or_else(failed)?.to_owned(),
                        name: field("name").ok_or_else(failed)?.to_owned(),
                        arguments,
                    };
                    self.calls.insert(index, call);
                }
                Some("server_tool_use" | "web_search_tool_result") => has_searched = true,
                // The API refuses an empty text block in the history.
                Some("text") if field("text") == Some("") => continue,
                _ => {}
            }
            blocks.push(Value::Object(block));
        }

        Ok(has_searched.then_some(blocks))
    }

    fn finish(mut self) -> laravel::Result<Turn> {
        let blocks = self.take_blocks()?;
        if !(0..=MAX_TOKENS).contains(&self.input)
            || !(0..=MAX_TOKENS).contains(&self.output)
            || self.calls.len() > MAX_CALLS
            || (self.calls.is_empty() && self.text.is_empty() && !self.is_paused)
        {
            return Err(failed());
        }
        let mut message = json!({"role":"assistant","content":self.text});
        let mut calls = Vec::new();
        for call in self.calls.into_values() {
            if call.id.is_empty() || call.name.is_empty() {
                return Err(failed());
            }
            let args = if call.arguments.is_empty() {
                "{}"
            } else {
                &call.arguments
            };
            calls.push(json!({"id":call.id,"type":"function","function":{"name":call.name,"arguments":args}}));
        }
        if !calls.is_empty() {
            message["tool_calls"] = Value::Array(calls);
        }
        if let Some(blocks) = blocks {
            message["content_blocks"] = Value::Array(blocks);
        }
        Ok(Turn {
            message,
            input_tokens: self.input,
            output_tokens: self.output,
            is_paused: self.is_paused,
        })
    }
}

fn extend_block(block: &mut Map<String, Value>, delta: &Value) {
    if let Some(citation) = delta.get("citation") {
        match block.get_mut("citations").and_then(Value::as_array_mut) {
            Some(citations) => citations.push(citation.clone()),
            None => {
                block.insert("citations".to_owned(), json!([citation]));
            }
        }
    }
    for field in ["text", "thinking", "signature", "partial_json"] {
        let Some(more) = delta[field].as_str() else {
            continue;
        };
        match block.get_mut(field) {
            Some(Value::String(value)) => value.push_str(more),
            _ => {
                block.insert(field.to_owned(), json!(more));
            }
        }
    }
}
