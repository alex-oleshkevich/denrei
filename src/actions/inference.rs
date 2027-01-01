use std::collections::{BTreeMap, HashSet};
use std::time::Duration;

use denrei_client::guarded::{check_url, guarded_client};
use denrei_client::login::{LoginError, read_capped};
use denrei_client::{HttpError, Method, RequestBuilder, Response};
use serde::Serialize;
use serde_json::{Value, json};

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

pub struct Turn {
    pub message: Value,
    pub input_tokens: i64,
    pub output_tokens: i64,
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

// Not the provider's status: a 401 would end the browser's session, and Cloudflare replaces a 502 or 504 body.
fn unlisted(message: &'static str) -> laravel::Error {
    laravel::abort_with(422, message)
}

fn list_failed() -> laravel::Error {
    unlisted("The AI provider could not complete the request.")
}

fn list_error(error: HttpError) -> laravel::Error {
    if error.is_timeout() {
        unlisted("The AI provider did not answer in time.")
    } else {
        list_failed()
    }
}

async fn read_from_provider(provider: &AiProvider, path: &str) -> laravel::Result<Response> {
    let request = provider_request(provider, Method::GET, path)
        .map_err(|_| list_failed())?
        .timeout(MODELS_TIMEOUT);
    let response = request.send().await.map_err(list_error)?;
    match response.status().as_u16() {
        200..=299 => Ok(response),
        401 | 403 => Err(unlisted("The AI provider refused the API key.")),
        404 => Err(unlisted("The AI provider has no model list at this base URL.")),
        _ => Err(list_failed()),
    }
}

pub async fn list_models(provider: &AiProvider) -> laravel::Result<Vec<ModelChoice>> {
    // OpenRouter lists its models without a key, so only this request shows a bad one.
    if provider.kind == "openrouter" {
        read_from_provider(provider, "key").await?;
    }
    let path = match provider.kind.as_str() {
        "anthropic" | "anthropic_compatible" => "models?limit=1000",
        _ => "models",
    };
    let response = read_from_provider(provider, path).await?;
    let body = read_capped(response, MAX_RESPONSE_BYTES)
        .await
        .map_err(|error| match error {
            LoginError::Http(error) => list_error(error),
            _ => list_failed(),
        })?;
    let reply: Value = serde_json::from_slice(&body).map_err(|_| list_failed())?;
    let mut seen_ids = HashSet::new();
    let mut models: Vec<ModelChoice> = reply["data"]
        .as_array()
        .ok_or_else(list_failed)?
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
    let response = request.json(&body).send().await.map_err(transport_error)?;
    match response.status().as_u16() {
        200..=299 => {}
        status @ (400 | 401 | 403 | 404 | 422 | 429) => return Err(laravel::abort(status)),
        _ => return Err(failed()),
    }

    read_stream(response, on_text).await
}

async fn read_stream<F>(mut response: Response, mut on_text: impl FnMut(String) -> F + Send) -> laravel::Result<Turn>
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
    body["tools"] = tools
        .iter()
        .map(|tool| {
            let mut function = tool["function"].clone();
            function["type"] = json!("function");
            function["strict"] = json!(false);
            function
        })
        .collect();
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
    if !tools.is_empty() {
        body["tools"] = tools.iter().map(|tool| {
            let function = &tool["function"];
            json!({"name":function["name"],"description":function["description"],"input_schema":function["parameters"]})
        }).collect();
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
            Some("message_start") => {
                self.input = event["message"]["usage"]["input_tokens"].as_i64().unwrap_or_default()
            }
            Some("message_delta") => {
                if delta["stop_reason"] == "max_tokens" {
                    return Err(failed());
                }
                self.output = usage["output_tokens"].as_i64().unwrap_or_default();
            }
            Some("content_block_start") if event["content_block"]["type"] == "tool_use" => {
                let block = &event["content_block"];
                let call = self.call(event)?;
                call.id = block["id"].as_str().ok_or_else(failed)?.to_owned();
                call.name = block["name"].as_str().ok_or_else(failed)?.to_owned();
            }
            Some("content_block_delta") => {
                if let Some(args) = delta["partial_json"].as_str() {
                    self.call(event)?.arguments.push_str(args);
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

    fn finish(self) -> laravel::Result<Turn> {
        if !(0..=MAX_TOKENS).contains(&self.input)
            || !(0..=MAX_TOKENS).contains(&self.output)
            || (self.calls.is_empty() && self.text.is_empty())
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
        Ok(Turn {
            message,
            input_tokens: self.input,
            output_tokens: self.output,
        })
    }
}
