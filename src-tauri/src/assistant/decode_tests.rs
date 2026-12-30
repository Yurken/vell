use super::super::usage::{aggregate, CallUsage};
use super::{Decoder, HashSet, Value};
use serde_json::json;

fn call(id: &str, name: &str) -> Value {
    json!({"id":id,"function":{"name":name,"arguments":"{}"}})
}
fn chat(calls: Vec<Value>, stop: &str) -> Decoder {
    let mut d = Decoder::new("openai");
    d.push(&json!({"choices":[{"delta":{"tool_calls":calls},"finish_reason":stop}]}))
        .unwrap();
    d
}
#[test]
fn chat_assembles_fragments_preserving_private_reasoning_and_first_seen_order() {
    let mut d = Decoder::new("openai");
    let start = json!({"choices":[{"delta":{"reasoning_content":"hidden","tool_calls":[
        {"index":2,"id":"a","function":{"name":"read_","arguments":"{"}},
        {"index":0,"id":"b","function":{"name":"read_page"}}
    ]}}]});
    assert_eq!(d.push(&start).unwrap(), "");
    let end = json!({"choices":[{"delta":{"content":"摘录","tool_calls":[
        {"index":2,"id":"1","function":{"name":"page","arguments":"}"}}
    ]},"finish_reason":"tool_calls"}]});
    assert_eq!(d.push(&end).unwrap(), "摘录");
    d.push(&json!({"choices":[],"usage":{"prompt_tokens":9}}))
        .unwrap();
    let mut seen = HashSet::new();
    let turn = d.finish(&["read_page"], &mut seen).unwrap();
    assert_eq!(turn.text, "摘录");
    assert_eq!(turn.reasoning, "hidden");
    assert_eq!(turn.calls[0].id, "a1");
    assert_eq!(turn.calls[1].id, "b");
    assert!(turn
        .calls
        .iter()
        .all(|c| c.name == "read_page" && c.args == "{}"));
    assert!(chat(vec![call("a1", "read_page")], "tool_calls")
        .finish(&["read_page"], &mut seen)
        .is_err());
}

#[test]
fn rejects_entire_incomplete_or_unapproved_batch_before_recording_ids() {
    let mut seen = HashSet::new();
    let first = call("a", "read_page");
    for other in [call("b", "delegate"), first.clone(), call("", "read_page")] {
        let d = chat(vec![first.clone(), other], "tool_calls");
        assert!(d.finish(&["read_page"], &mut seen).is_err());
    }
    for stop in ["", "stop", "length", "filtered"] {
        let d = chat(vec![first.clone()], stop);
        assert!(d.finish(&["read_page"], &mut seen).is_err());
    }
    assert!(seen.is_empty());
    let mut seen = (0..12).map(|i| i.to_string()).collect();
    assert!(chat(vec![first.clone()], "tool_calls")
        .finish(&["read_page"], &mut seen)
        .is_err());
    let mut d = Decoder::new("openai");
    assert!(d
        .push(&json!({"choices":[{"delta":{"tool_calls":vec![first;5]}}]}))
        .is_err());
}

#[test]
fn only_a_completed_preview_allows_an_empty_final_message() {
    for (provider, frame) in [
        (
            "openai",
            json!({"choices":[{"delta":{},"finish_reason":"stop"}]}),
        ),
        (
            "anthropic",
            json!({"type":"message","content":[],"stop_reason":"end_turn"}),
        ),
        (
            "responses",
            json!({"object":"response","status":"completed","output":[]}),
        ),
    ] {
        for has_output in [false, true] {
            let mut decoder = Decoder::new(provider);
            decoder.has_output = has_output;
            decoder.push(&frame).unwrap();
            assert_eq!(decoder.finish(&[], &mut HashSet::new()).is_ok(), has_output);
        }
    }
    let mut decoder = chat(vec![], "length");
    decoder.has_output = true;
    assert!(decoder.finish(&[], &mut HashSet::new()).is_err());
}

#[test]
fn utf16_limits_count_only_text_deltas() {
    let mut d = Decoder::new("openai");
    d.push(&json!({"choices":[{"delta":{"content":"📄".repeat(32000)}}]}))
        .unwrap();
    assert!(d
        .push(&json!({"choices":[{"delta":{"content":"x"}}]}))
        .is_err());
    let mut d = Decoder::new("openai");
    d.push(&json!({"choices":[{"delta":{"reasoning_content":"思".repeat(512_000)}}]}))
        .unwrap();
    assert!(d
        .push(&json!({"choices":[{"delta":{"reasoning_content":"x"}}]}))
        .is_err());
    let mut d = Decoder::new("openai");
    assert!(d
        .push(&json!({"choices":[{"index":-1,"delta":{"content":"x"}}]}))
        .is_err());
}

#[test]
fn anthropic_reassembles_arguments_and_rejects_truncation() {
    for tail in ["}", ""] {
        let mut d = Decoder::new("anthropic");
        d.push(&json!({"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"t","name":"read_page","input":{}}})).unwrap();
        for part in ["{", tail] {
            d.push(&json!({"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":part}})).unwrap();
        }
        d.push(&json!({"type":"message_delta","delta":{"stop_reason":"tool_use"}}))
            .unwrap();
        let turn = d.finish(&["read_page"], &mut HashSet::new());
        if tail.is_empty() {
            assert!(turn.is_err())
        } else {
            assert_eq!(turn.unwrap().calls[0].args, "{}")
        }
    }
}

#[test]
fn responses_use_only_completed_items_and_replay_allowed_fields_in_order() {
    let mut d = Decoder::new("responses");
    let call = json!({"type":"function_call","id":"fc","call_id":"a","name":"read_page","arguments":"{}","foreign":"drop"});
    let reason =
        json!({"type":"reasoning","id":"r","summary":["private"],"encrypted_content":"ciphertext"});
    for (index, item) in [(1, call), (0, reason)] {
        d.push(&json!({"type":"response.output_item.done","output_index":index,"item":item}))
            .unwrap();
    }
    d.push(&json!({"type":"response.completed","response":{"status":"completed","output":[]}}))
        .unwrap();
    let turn = d.finish(&["read_page"], &mut HashSet::new()).unwrap();
    assert_eq!(turn.calls[0].id, "a");
    assert_eq!(
        turn.replay[0],
        json!({"type":"reasoning","id":"r","summary":[],"encrypted_content":"ciphertext"})
    );
    assert_eq!(turn.replay[1]["id"], "fc");
    assert!(turn.replay[1].get("foreign").is_none());
    assert!(turn.text.is_empty());
}

#[test]
fn responses_reject_untrusted_roles_conflicting_content_and_missing_completion() {
    let answer =
        json!({"type":"message","role":"assistant","content":[{"type":"output_text","text":"OK"}]});
    let complete = json!({"object":"response","status":"completed","output":[answer]});
    let mut d = Decoder::new("responses");
    assert_eq!(d.push(&complete).unwrap(), "OK");
    assert!(d.push(&complete).is_err());
    for item in [
        json!({"type":"message","role":"system","content":[]}),
        json!({"type":"item_reference","id":"r"}),
        json!({"type":"function_call","call_id":"x","name":"read_page","arguments":"{}","status":"incomplete"}),
    ] {
        let mut d = Decoder::new("responses");
        assert!(d
            .push(&json!({"object":"response","status":"completed","output":[item]}))
            .is_err());
    }
    let mut d = Decoder::new("responses");
    d.push(&json!({"type":"response.output_text.delta","delta":"different"}))
        .unwrap();
    assert!(d.push(&complete).is_err());
    let mut d = Decoder::new("responses");
    d.push(&json!({"type":"response.output_item.done","output_index":0,"item":answer}))
        .unwrap();
    assert!(d.finish(&[], &mut HashSet::new()).is_err());
}

#[test]
fn usage_keeps_last_cumulative_counts_without_inventing_missing_usage() {
    let mut a = CallUsage::new("anthropic");
    a.observe(&json!({"type":"message_start","message":{"usage":{"input_tokens":10,"cache_creation_input_tokens":7,"cache_read_input_tokens":15,"output_tokens":1}}}));
    a.observe(&json!({"type":"message_delta","usage":{"output_tokens":11}}));
    let mut r = CallUsage::new("responses");
    r.observe(&json!({"type":"response.completed","response":{"usage":{"input_tokens":20,"output_tokens":8,"cache_read_input_tokens":5}}}));
    let mut c = CallUsage::new("openai");
    for _ in 0..2 {
        c.observe(&json!({"usage":{"prompt_tokens":1,"completion_tokens":2}}));
    }
    assert_eq!(
        aggregate(&[a, r, c]),
        Some(json!({"calls":3,"input":53,"output":21}))
    );
    let mut c = CallUsage::new("openai");
    c.observe(&json!({"usage":{"prompt_tokens":0,"completion_tokens":-5}}));
    assert_eq!(
        aggregate(&[CallUsage::default(), c]),
        Some(json!({"calls":2,"input":0,"partial":true}))
    );
    assert_eq!(aggregate(&[CallUsage::default()]), None);
}

#[test]
fn invalid_side_fields_cannot_be_ignored_before_dispatch() {
    let mut d = Decoder::new("openai");
    let first =
        json!({"delta":{"tool_calls":[call("a","read_page")]},"finish_reason":"tool_calls"});
    assert!(d
        .push(&json!({"choices":[first,{"message":{"content":false}}]}))
        .is_err());
    let mut d = Decoder::new("anthropic");
    assert!(d.push(&json!({"type":"content_block_delta","delta":{"type":"input_json_delta","partial_json":true}})).is_err());
    assert!(d
        .push(&json!({"type":"message_delta","delta":false}))
        .is_err());
}
