//! Usage frames report cumulative counters for a single call. Keep the last
//! valid value of each counter, then aggregate across distinct model calls.
use serde_json::{json, Value};

const MAX: u64 = (1 << 53) - 1;

pub(super) fn safe_integer(value: &Value) -> Option<u64> {
    if let Some(n) = value.as_u64() {
        return (n <= MAX).then_some(n);
    }
    let n = value.as_f64()?;
    (n >= 0.0 && n <= MAX as f64 && n.fract() == 0.0).then_some(n as u64)
}

#[derive(Default)]
pub(super) struct CallUsage {
    anthropic: bool,
    responses: bool,
    input: Option<u64>,
    output: Option<u64>,
    cache_creation: Option<u64>,
    cache_read: Option<u64>,
}

impl CallUsage {
    pub(super) fn new(provider: &str) -> Self {
        Self {
            anthropic: provider == "anthropic",
            responses: provider == "responses",
            ..Self::default()
        }
    }

    pub(super) fn observe(&mut self, frame: &Value) {
        let kind = frame["type"].as_str().unwrap_or_default();
        let envelope = if self.responses {
            match kind {
                "response.completed" | "response.incomplete" => &frame["response"],
                _ if frame["object"] == "response" => frame,
                _ => return,
            }
        } else if self.anthropic {
            match kind {
                "message_start" => &frame["message"],
                "message_delta" | "message" => frame,
                _ => return,
            }
        } else {
            frame
        };
        let Some(usage) = envelope.get("usage").and_then(Value::as_object) else {
            return;
        };
        let update = |field: &str, counter: &mut Option<u64>| {
            if let Some(n) = usage.get(field).and_then(safe_integer) {
                *counter = Some(n)
            }
        };
        if self.anthropic || self.responses {
            update("input_tokens", &mut self.input);
            update("output_tokens", &mut self.output);
        } else {
            update("prompt_tokens", &mut self.input);
            update("completion_tokens", &mut self.output);
        }
        if self.anthropic {
            // Chat and Responses already include cached tokens in their totals.
            update("cache_creation_input_tokens", &mut self.cache_creation);
            update("cache_read_input_tokens", &mut self.cache_read);
        }
    }

    fn input(&self) -> Option<u64> {
        let n = self.input? + self.cache_creation.unwrap_or(0) + self.cache_read.unwrap_or(0);
        (n <= MAX).then_some(n)
    }
}

pub(super) fn aggregate(calls: &[CallUsage]) -> Option<Value> {
    let mut totals = json!({"calls": calls.len()});
    let mut reported = false;
    let mut partial = false;
    let fields: [(&str, fn(&CallUsage) -> Option<u64>); 2] =
        [("input", CallUsage::input), ("output", |call| call.output)];
    for (name, counter) in fields {
        let mut sum = 0;
        let mut count = 0;
        for n in calls.iter().filter_map(counter) {
            sum += n;
            count += 1;
            if sum > MAX {
                break;
            }
        }
        if count > 0 && sum <= MAX {
            totals[name] = json!(sum);
            reported = true;
        }
        partial |= count != calls.len() || sum > MAX;
    }
    if partial {
        totals["partial"] = Value::Bool(true);
    }
    reported.then_some(totals)
}
