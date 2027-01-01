//! What a paired phone can do for the person at the computer: approve song requests, and turn the lights on or off.
//! Each device needs a permission of its own for each of these, which only the main window can give. It's looked up
//! again for every request, so taking it back counts right away. Nothing here knows a setting, an address or a key.

use crate::pairing::May;
use crate::remote::{Id, NoAnswer, RemoteRequest};
use serde::Deserialize;
use serde_json::{json, Value};

/// Everything a phone can send here.
#[derive(Debug, PartialEq, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum HostAction {
    /// Approves a request, or turns it down.
    Answer { id: Id, accept: bool },
    Lights { on: bool },
}

#[derive(Debug, PartialEq)]
pub enum NotDone {
    NotAllowed,
    NoAnswer,
    Failed(String),
}

type Ask<'a> = &'a dyn Fn(&RemoteRequest) -> Result<Value, NoAnswer>;
/// Turns the lights on or off, or only looks. Nothing when there are none.
type Lights<'a> = &'a dyn Fn(Option<bool>) -> Result<Option<bool>, String>;

/// What this device may see here. A part it has no permission for is null, so its page doesn't show it.
pub fn state(may: May, ask: Ask, lights: Lights) -> Result<Value, NotDone> {
    let requests = if may.requests { ask(&RemoteRequest::Requests {}).map_err(|NoAnswer| NotDone::NoAnswer)? } else { Value::Null };
    let lights = if may.lights { lights(None).map_err(NotDone::Failed)?.map(|on| json!({ "on": on })) } else { None };
    Ok(json!({ "ok": true, "requests": requests, "lights": lights }))
}

pub fn act(may: May, action: HostAction, ask: Ask, lights: Lights) -> Result<Value, NotDone> {
    match action {
        HostAction::Answer { id, accept } if may.requests => {
            let answer = ask(&RemoteRequest::AnswerRequest { id, accept }).map_err(|NoAnswer| NotDone::NoAnswer)?;
            if answer["ok"] != true {
                return Err(NotDone::Failed(answer["error"].as_str().unwrap_or("That didn't work.").into()));
            }
        }
        HostAction::Lights { on } if may.lights => {
            lights(Some(on)).map_err(NotDone::Failed)?;
        }
        _ => return Err(NotDone::NotAllowed),
    }
    state(may, ask, lights)
}
