//! What a paired phone can do for the person at the computer: approve song requests, turn the lights on or off, and
//! play with the effects and pads.
//! Each device needs a permission of its own for each of these, which only the main window can give. It's looked up
//! again for every request, so taking it back counts right away. Nothing here knows a setting, an address or a key.

use crate::pairing::May;
use crate::remote::{Hands, Id, NoAnswer, RemoteRequest};
use serde::Deserialize;
use serde_json::{json, Value};

/// Everything a phone can send here.
#[derive(Debug, PartialEq, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum HostAction {
    /// Approves a request, or turns it down.
    Answer { id: Id, accept: bool },
    Lights { on: bool },
    /// What its fingers hold on the effects pad.
    Effects { hands: Hands },
    /// Puts what was just heard on the pads.
    CutPads {},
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
    Ok(json!({ "ok": true, "requests": requests, "lights": lights, "effects": may.effects }))
}

/// `from` is the device's ID, so two phones can play at once.
pub fn act(may: May, from: &str, action: HostAction, ask: Ask, lights: Lights) -> Result<Value, NotDone> {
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
        // These come many times a second, so the answer is only about the pad
        HostAction::Effects { hands } if may.effects => return ask_pad(&RemoteRequest::Effects { from: from.into(), hands }, ask),
        HostAction::CutPads {} if may.effects => return ask_pad(&RemoteRequest::CutPads {}, ask),
        _ => return Err(NotDone::NotAllowed),
    }
    state(may, ask, lights)
}

fn ask_pad(request: &RemoteRequest, ask: Ask) -> Result<Value, NotDone> {
    ask(request).map_err(|NoAnswer| NotDone::NoAnswer)
}
