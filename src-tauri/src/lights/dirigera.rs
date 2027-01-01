//! IKEA's DIRIGERA hub. Its local API isn't official. This follows https://github.com/lpgera/dirigera and
//! https://github.com/Leggin/dirigera. The hub makes its own certificate, so pairing remembers it.
use super::bulbs::{for_light, from_hue, hue_saturation, Bulb, Hub, Look, Pace, Shows};
use super::{net, Probed};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use net::{DeviceCert, Rule, Trust};
use reqwest::Client;
use ring::rand::SecureRandom;
use ring::{digest, rand};
use serde_json::{json, Value};
use std::sync::Arc;
use std::time::Duration;

const CHANGED: &str = "The hub's certificate changed. If you reset or replaced it, pair it again.";

pub struct Dirigera {
    client: Client,
    cert: Arc<DeviceCert>,
    at: String,
    token: String,
}

impl Dirigera {
    pub fn new(address: &str, token: &str, pin: Option<String>) -> Result<Self, String> {
        let at = net::resolve(address, 8443)?.to_string();
        let cert = DeviceCert::new(Rule::Pinned(pin));
        Ok(Self { client: net::client(Trust::Device(cert.clone()))?, cert, at, token: token.into() })
    }

    fn ask(&self, method: &str, path: &str, body: Option<(&str, String)>) -> Result<net::Answer, String> {
        let key = format!("Bearer {}", self.token);
        let headers = [("Authorization", key.as_str())];
        let headers = if self.token.is_empty() { &[][..] } else { &headers[..] };
        net::ask(&self.client, method, &format!("https://{}/v1{path}", self.at), headers, body).map_err(|_| {
            if self.cert.was_refused() { CHANGED.into() } else { "Glint can't reach the DIRIGERA hub.".to_string() }
        })
    }

    fn json(&self, method: &str, path: &str, body: Option<&Value>) -> Result<Value, String> {
        let answer = self.ask(method, path, body.and_then(net::json))?;
        match answer.status {
            200..300 => Ok(answer.body),
            401 | 403 => Err("The hub doesn't know Glint anymore. Pair it again.".into()),
            status => Err(format!("The hub answered with error {status}.")),
        }
    }
}

/// One try at pairing. The hub gives the token once someone presses its action button.
pub struct Pairing {
    hub: Dirigera,
    code: String,
    verifier: String,
}

impl Pairing {
    pub fn start(address: &str) -> Result<Self, String> {
        let first = Dirigera::new(address, "", None)?;
        let mut random = [0; 96];
        rand::SystemRandom::new().fill(&mut random).map_err(|_| "No random numbers.")?;
        let verifier = URL_SAFE_NO_PAD.encode(random);
        let challenge = URL_SAFE_NO_PAD.encode(digest::digest(&digest::SHA256, verifier.as_bytes()));
        let path = format!("/oauth/authorize?audience=homesmart.local&response_type=code&code_challenge={challenge}&code_challenge_method=S256");
        let answer = first.ask("GET", &path, None)?;
        let code = answer.body["code"].as_str().filter(|_| answer.is_ok()).ok_or("This address isn't a DIRIGERA hub.")?;
        // The rest has to come from the same hub
        let hub = Dirigera::new(address, "", first.cert.seen())?;
        Ok(Self { hub, code: code.into(), verifier })
    }

    /// The token and the certificate to remember, or None until someone presses the button.
    pub fn check(&self) -> Result<Option<(String, String)>, String> {
        let code: String = reqwest::Url::parse_with_params("http://x/", [("code", &self.code)]).map_err(|e| e.to_string())?.query().unwrap_or_default().into();
        let form = format!("{code}&name=Glint&grant_type=authorization_code&code_verifier={}", self.verifier);
        let answer = self.hub.ask("POST", "/oauth/token", Some(("application/x-www-form-urlencoded", form)))?;
        let token = answer.body["access_token"].as_str().filter(|_| answer.is_ok());
        Ok(token.map(String::from).zip(self.hub.cert.seen()))
    }
}

/// Some bulbs give the limits of their white in mired instead of kelvin.
fn kelvin(v: &Value) -> Option<u32> {
    let v = v.as_f64().filter(|v| *v > 0.0)?;
    Some(if v < 1000.0 { 1_000_000.0 / v } else { v } as u32)
}

fn bulb(device: &Value) -> Option<Bulb> {
    if device["type"] != "light" {
        return None;
    }
    let is = &device["attributes"];
    let takes: Vec<&str> = device["capabilities"]["canReceive"].as_array().into_iter().flatten().filter_map(Value::as_str).collect();
    let color = takes.contains(&"colorHue") && takes.contains(&"colorSaturation");
    let limits = kelvin(&is["colorTemperatureMin"]).zip(kelvin(&is["colorTemperatureMax"]));
    let change = |attributes: Value| json!([{ "attributes": attributes, "transitionTime": 1000 }]);
    let mut back = vec![];
    if is["lightLevel"].is_number() {
        back.push(change(json!({ "lightLevel": is["lightLevel"] })));
    }
    if color && is["colorMode"] == "color" {
        back.push(change(json!({ "colorHue": is["colorHue"], "colorSaturation": is["colorSaturation"] })));
    } else if is["colorTemperature"].is_number() {
        back.push(change(json!({ "colorTemperature": is["colorTemperature"] })));
    }
    if device["adaptiveProfile"]["active"] == true {
        back = vec![json!([{ "adaptiveProfile": { "id": device["adaptiveProfile"]["id"], "active": true } }])];
    }
    let hue = is["colorHue"].as_f64().zip(is["colorSaturation"].as_f64()).filter(|_| color && is["lightLevel"].as_f64().is_some_and(|l| l > 1.0));
    let shows = match hue {
        None => Shows::Unknown,
        Some((hue, saturation)) if is["colorMode"] == "color" => Shows::Color(from_hue(hue as f32, saturation as f32).map(for_light)),
        Some(_) => Shows::White,
    };
    let name = is["customName"].as_str().filter(|n| !n.is_empty()).or(is["model"].as_str());
    Some(Bulb {
        id: device["id"].as_str()?.into(),
        name: name.unwrap_or("Light").into(),
        on: is["isOn"] == true && device["isReachable"] != false,
        dims: takes.contains(&"lightLevel"),
        color,
        whites: limits.filter(|_| takes.contains(&"colorTemperature")).map(|(a, b)| (a.min(b), a.max(b))),
        back,
        lost: device["isReachable"] == false,
        shows,
    })
}

impl Hub for Dirigera {
    fn list(&self) -> Result<Vec<Bulb>, String> {
        Ok(self.json("GET", "/devices", None)?.as_array().into_iter().flatten().filter_map(bulb).collect())
    }

    fn look(&self, id: &str) -> Result<Bulb, String> {
        bulb(&self.json("GET", &format!("/devices/{id}"), None)?).ok_or_else(|| "A chosen light isn't on the hub anymore.".into())
    }

    /// The hub takes brightness and color one after the other.
    fn commands(&self, bulb: &Bulb, look: &Look) -> Vec<Value> {
        let change = |attributes: Value| json!([{ "attributes": attributes, "transitionTime": look.fade.as_millis() as u64 }]);
        let mut commands = vec![change(json!({ "lightLevel": ((look.level * 100.0).round() as u32).max(1) }))];
        if look.level == 0.0 {
            return commands;
        }
        if bulb.color {
            let (hue, saturation) = hue_saturation(look.color);
            commands.push(change(json!({ "colorHue": hue.round() % 360.0, "colorSaturation": (saturation * 100.0).round() / 100.0 })));
        } else if bulb.whites.is_some() {
            commands.push(change(json!({ "colorTemperature": look.kelvin })));
        }
        commands
    }

    fn send(&self, id: &str, command: &Value) -> Result<(), String> {
        self.json("PATCH", &format!("/devices/{id}"), Some(command)).map(|_| ())
    }

    fn pace(&self) -> Pace {
        Pace { gap: Duration::from_millis(500), each: Duration::from_secs(5), fade: Duration::from_secs(4) }
    }
}

pub fn probe(hub: &Dirigera) -> Result<Probed, String> {
    Ok(Probed { name: "DIRIGERA hub".into(), parts: hub.list()?.iter().map(Bulb::part).collect() })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::lights::net::tests::https;
    use std::sync::atomic::{AtomicUsize, Ordering};

    const DEVICES: &str = r#"[
        {"id":"a_1","type":"light","isReachable":true,"attributes":{"customName":"Shelf","isOn":true,"lightLevel":60,"colorHue":20,"colorSaturation":0.8,"colorMode":"color","colorTemperature":2700,"colorTemperatureMin":4000,"colorTemperatureMax":2202},"capabilities":{"canReceive":["isOn","lightLevel","colorTemperature","colorHue","colorSaturation"]}},
        {"id":"b_1","type":"light","attributes":{"customName":"","model":"KAJPLATS","isOn":true,"lightLevel":10,"colorTemperature":2700,"colorTemperatureMin":153,"colorTemperatureMax":454},"capabilities":{"canReceive":["isOn","lightLevel","colorTemperature"]}},
        {"id":"c_1","type":"outlet","attributes":{},"capabilities":{"canReceive":["isOn"]}}]"#;

    #[test]
    fn pairs_then_only_trusts_that_hub() {
        let tries = AtomicUsize::new(0);
        let (address, seen) = https(move |request| match (request.method.as_str(), request.path.split('?').next().unwrap()) {
            ("GET", "/v1/oauth/authorize") => (200, r#"{"code":"a&b"}"#.into()),
            ("POST", "/v1/oauth/token") if tries.fetch_add(1, Ordering::Relaxed) == 0 => (403, r#"{"error":"Button not pressed"}"#.into()),
            ("POST", "/v1/oauth/token") => (200, r#"{"access_token":"secret-token"}"#.into()),
            _ if !request.head.contains("authorization: Bearer secret-token\n") => (401, "{}".into()),
            ("GET", "/v1/devices") => (200, DEVICES.into()),
            ("PATCH", "/v1/devices/a_1") => (202, String::new()),
            _ => (404, "{}".into()),
        });
        let pairing = Pairing::start(&address).unwrap();
        assert_eq!(pairing.check().unwrap(), None);
        let (token, pin) = pairing.check().unwrap().unwrap();
        let hub = Dirigera::new(&address, &token, Some(pin)).unwrap();
        let bulbs = hub.list().unwrap();
        assert_eq!(bulbs.iter().map(|b| (b.name.as_str(), b.color, b.whites)).collect::<Vec<_>>(), [
            ("Shelf", true, Some((2202, 4000))),
            ("KAJPLATS", false, Some((2202, 6535))),
        ]);
        assert_eq!(bulbs[0].back[1], json!([{ "attributes": { "colorHue": 20, "colorSaturation": 0.8 }, "transitionTime": 1000 }]));
        // Orange, as an even amount of light
        let Shows::Color([r, g, b]) = bulbs[0].shows else { panic!() };
        assert!(r == 1.0 && (g - 0.187).abs() < 0.01 && (b - 0.029).abs() < 0.01);
        assert_eq!(bulbs[1].shows, Shows::Unknown);
        let look = Look { level: 0.004, color: [0.0, 1.0, 0.0], kelvin: 3000, fade: Duration::from_secs(4) };
        assert_eq!(hub.commands(&bulbs[0], &look), [
            json!([{ "attributes": { "lightLevel": 1 }, "transitionTime": 4000 }]),
            json!([{ "attributes": { "colorHue": 120.0, "colorSaturation": 1.0 }, "transitionTime": 4000 }]),
        ]);
        // Rounded up to a whole circle, which is where it starts
        let red = Look { color: [1.0, 0.0, 0.001], ..look };
        assert_eq!(hub.commands(&bulbs[0], &red)[1][0]["attributes"]["colorHue"], 0.0);
        assert_eq!(hub.commands(&bulbs[0], &Look { level: 0.0, ..look }), hub.commands(&bulbs[0], &look)[..1]);
        hub.send("a_1", &hub.commands(&bulbs[0], &look)[0]).unwrap();
        let sent: Vec<_> = seen.try_iter().collect();
        assert!(sent.iter().any(|r| r.path.contains("code_challenge_method=S256")));
        assert!(sent.iter().any(|r| r.path == "/v1/oauth/token" && r.body.starts_with("code=a%26b&name=Glint&")));

        let other = Dirigera::new(&address, &token, Some("other".into())).unwrap();
        assert_eq!(other.list().err().unwrap(), CHANGED);
    }
}
