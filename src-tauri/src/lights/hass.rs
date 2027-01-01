//! Lights in Home Assistant, which reaches almost every brand, and Matter bulbs that another app such as Google Home
//! shares with it: https://developers.home-assistant.io/docs/api/rest/
use super::bulbs::{for_light, Bulb, Hub, Look, Pace, Shows};
use super::{net, Probed};
use reqwest::{Client, Url};
use serde_json::{json, Value};
use std::time::Duration;

const REFUSED: &str = "Home Assistant doesn't accept this token. Create a new one in your Home Assistant profile, under Security.";

pub struct Hass {
    client: Client,
    /// Such as `http://homeassistant.local:8123`.
    origin: String,
    token: String,
}

/// Which addresses to try. New installations use port 80 instead of 8123, and people often leave the port out.
fn origins(address: &str) -> Result<Vec<String>, String> {
    let bad = "This address isn't valid. It looks like http://homeassistant.local:8123.";
    let address = address.trim();
    let full = if address.contains("://") { address.to_string() } else { format!("http://{address}") };
    let url = Url::parse(&full).map_err(|_| bad)?;
    let host = url.host_str().filter(|h| !h.is_empty()).ok_or(bad)?;
    if !["http", "https"].contains(&url.scheme()) || !url.username().is_empty() {
        return Err(bad.into());
    }
    let main = |port: u16| format!("{}://{host}:{port}", url.scheme());
    // The usual port of http and https is hidden
    let named = full.split_once("://").and_then(|(_, rest)| rest.split('/').next()).is_some_and(|h| h.ends_with(":80") || h.ends_with(":443"));
    Ok(match url.port() {
        Some(port) => vec![main(port)],
        None if named => vec![main(url.port_or_known_default().unwrap_or(80))],
        None if url.scheme() == "https" => vec![main(443), main(8123)],
        None => vec![main(8123), main(80)],
    })
}

impl Hass {
    fn new(origin: &str, token: &str) -> Result<Self, String> {
        let mut origin = origin.to_string();
        let client = if origin.starts_with("http://") {
            // Without encryption, the token only goes to a device on this network. It's looked up once, so it can't change after this check.
            let at = net::resolve(&origin, 8123).map_err(|e| {
                if e.contains("own network") { "Use an https address for Home Assistant outside your network.".into() } else { e }
            })?;
            origin = format!("http://{at}");
            net::client(net::Trust::Web)?
        } else {
            net::client(net::Trust::Internet)?
        };
        Ok(Self { client, origin, token: token.trim().into() })
    }

    /// Finds which address works, and keeps the name in it, since the number of a device can change.
    pub fn connect(address: &str, token: &str) -> Result<(Self, String), String> {
        if token.trim().is_empty() || !token.trim().bytes().all(|b| b.is_ascii_graphic()) {
            return Err(REFUSED.into());
        }
        let mut problem = String::new();
        for origin in origins(address)? {
            let found = Self::new(&origin, token).and_then(|hass| hass.check().map(|()| hass));
            match found {
                Ok(hass) => return Ok((hass, origin)),
                Err(e) if e == REFUSED => return Err(e),
                // The first address is the likely one
                Err(e) if problem.is_empty() => problem = e,
                Err(_) => {}
            }
        }
        Err(problem)
    }

    fn check(&self) -> Result<(), String> {
        let answer = self.ask("GET", "/api/", None)?;
        if answer["message"].is_string() { Ok(()) } else { Err("This address isn't Home Assistant.".into()) }
    }

    fn ask(&self, method: &str, path: &str, body: Option<&Value>) -> Result<Value, String> {
        let key = format!("Bearer {}", self.token);
        let url = format!("{}{path}", self.origin);
        let answer = net::ask(&self.client, method, &url, &[("Authorization", &key)], body.and_then(net::json)).map_err(|_| {
            if self.origin.starts_with("https") {
                "Glint can't reach Home Assistant, or its certificate isn't trusted. On your own network, you can use its http address."
            } else {
                "Glint can't reach Home Assistant. Check the address and that it's running."
            }
        })?;
        match answer.status {
            200..300 => Ok(answer.body),
            401 => Err(REFUSED.into()),
            403 => Err("Home Assistant blocked this computer, usually after too many wrong tries. Its log says more.".into()),
            404 if path.starts_with("/api/states/") => Err("A chosen light isn't in Home Assistant anymore.".into()),
            404 => Err("This address isn't Home Assistant.".into()),
            status => Err(format!("Home Assistant answered with error {status}.")),
        }
    }
}

fn bulb(state: &Value) -> Option<Bulb> {
    let id = state["entity_id"].as_str().filter(|id| id.starts_with("light."))?;
    let about = &state["attributes"];
    let modes: Vec<&str> = about["supported_color_modes"].as_array().into_iter().flatten().filter_map(Value::as_str).collect();
    let kelvin = |key: &str| about[key].as_u64().map(|k| k as u32);
    let brightness = &about["brightness"];
    let mut back = json!({ "entity_id": id, "transition": 1 });
    let effect = about["effect"].as_str().filter(|e| !["off", "none"].contains(&e.to_lowercase().as_str()));
    if let Some(effect) = effect {
        back["effect"] = effect.into();
    }
    let mode = about["color_mode"].as_str().unwrap_or_default();
    if mode == "white" {
        // From version 2027.7 on this can't be the brightness anymore. Every version uses the one below for it
        back["white"] = true.into();
    }
    if brightness.is_number() {
        back["brightness"] = brightness.clone();
    }
    let color = match mode {
        "color_temp" => "color_temp_kelvin".to_string(),
        "hs" | "xy" | "rgb" | "rgbw" | "rgbww" => format!("{mode}_color"),
        _ => String::new(),
    };
    if effect.is_none() && !about[&color].is_null() {
        back[&color] = about[&color].clone();
    }
    let rgb: Option<Vec<f32>> = about["rgb_color"].as_array().map(|c| c.iter().filter_map(Value::as_f64).map(|v| for_light(v as f32 / 255.0)).collect());
    let shows = match (mode, rgb.as_deref()) {
        _ if brightness.as_u64().is_none_or(|b| b <= 3) => Shows::Unknown,
        ("color_temp" | "white", _) => Shows::White,
        (_, Some(&[r, g, b])) => Shows::Color([r, g, b]),
        _ => Shows::Unknown,
    };
    let color = modes.iter().any(|m| ["hs", "xy", "rgb", "rgbw", "rgbww"].contains(m));
    Some(Bulb {
        id: id.into(),
        name: about["friendly_name"].as_str().unwrap_or(id).into(),
        on: state["state"] == "on",
        dims: modes.iter().any(|m| !["onoff", "unknown"].contains(m)),
        color,
        lost: state["state"] == "unavailable",
        shows: if color { shows } else { Shows::Unknown },
        whites: modes.contains(&"color_temp").then(|| (kelvin("min_color_temp_kelvin").unwrap_or(2200), kelvin("max_color_temp_kelvin").unwrap_or(6500))),
        back: vec![back],
    })
}

impl Hub for Hass {
    fn list(&self) -> Result<Vec<Bulb>, String> {
        let states = self.ask("GET", "/api/states", None)?;
        let mut bulbs: Vec<_> = states.as_array().ok_or("This address isn't Home Assistant.")?.iter().filter_map(bulb).collect();
        bulbs.sort_by_key(|b| b.name.to_lowercase());
        Ok(bulbs)
    }

    fn look(&self, id: &str) -> Result<Bulb, String> {
        bulb(&self.ask("GET", &format!("/api/states/{id}"), None)?).ok_or_else(|| "A chosen light isn't in Home Assistant anymore.".into())
    }

    fn commands(&self, bulb: &Bulb, look: &Look) -> Vec<Value> {
        let mut command = json!({
            "entity_id": bulb.id,
            "brightness": ((look.level * 255.0).round() as u32).max(1),
            "transition": look.fade.as_secs_f32(),
        });
        if look.level == 0.0 {
            return vec![command];
        }
        if bulb.color {
            command["rgb_color"] = json!(look.color.map(|v| (v * 255.0).round() as u32));
        } else if bulb.whites.is_some() {
            command["color_temp_kelvin"] = look.kelvin.into();
        }
        vec![command]
    }

    fn send(&self, _id: &str, command: &Value) -> Result<(), String> {
        self.ask("POST", "/api/services/light/turn_on", Some(command)).map(|_| ())
    }

    fn pace(&self) -> Pace {
        Pace { gap: Duration::from_millis(500), each: Duration::from_secs(5), fade: Duration::from_secs(4) }
    }
}

pub fn probe(address: &str, token: &str) -> Result<(Probed, String), String> {
    let (hass, address) = Hass::connect(address, token)?;
    let parts = hass.list()?.iter().map(Bulb::part).collect();
    Ok((Probed { name: "Home Assistant".into(), parts }, address))
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use crate::lights::net::tests::{http, Request};
    use std::sync::mpsc::Receiver;

    const STATES: &str = r#"[
        {"entity_id":"light.sofa","state":"on","attributes":{"friendly_name":"Sofa","supported_color_modes":["color_temp","xy"],"color_mode":"color_temp","brightness":90,"color_temp_kelvin":2700,"xy_color":[0.4,0.4],"min_color_temp_kelvin":2000,"max_color_temp_kelvin":6500}},
        {"entity_id":"light.hall","state":"off","attributes":{"friendly_name":"Hall","supported_color_modes":["brightness"],"color_mode":null,"brightness":null}},
        {"entity_id":"light.desk","state":"on","attributes":{"friendly_name":"Desk","supported_color_modes":["color_temp"],"color_mode":"color_temp","brightness":200,"color_temp_kelvin":4000,"min_color_temp_kelvin":2200,"max_color_temp_kelvin":4000}},
        {"entity_id":"light.party","state":"on","attributes":{"friendly_name":"Party","supported_color_modes":["hs"],"color_mode":"hs","brightness":50,"hs_color":[10,90],"effect":"off"}},
        {"entity_id":"light.shelf","state":"on","attributes":{"friendly_name":"Shelf","supported_color_modes":["rgb","white"],"color_mode":"white","brightness":70}},
        {"entity_id":"light.plug","state":"on","attributes":{"friendly_name":"Plug","supported_color_modes":["onoff"],"color_mode":"onoff"}},
        {"entity_id":"switch.fan","state":"on","attributes":{}}]"#;

    pub fn server() -> (String, Receiver<Request>) {
        http(|request| {
            if !request.head.contains("authorization: Bearer good\n") {
                return (401, "401: Unauthorized".into());
            }
            let states: Vec<Value> = serde_json::from_str(STATES).unwrap();
            match (request.method.as_str(), request.path.as_str()) {
                ("GET", "/api/") => (200, r#"{"message":"API running."}"#.into()),
                ("GET", "/api/states") => (200, STATES.into()),
                ("GET", path) => match states.iter().find(|s| path.strip_prefix("/api/states/") == s["entity_id"].as_str()) {
                    Some(state) => (200, state.to_string()),
                    None => (404, "{}".into()),
                },
                ("POST", "/api/services/light/turn_on") => (200, "[]".into()),
                _ => (404, String::new()),
            }
        })
    }

    #[test]
    fn lists_only_lights_and_what_they_can_do() {
        let (address, _seen) = server();
        let (found, kept) = probe(&address, " good\n").unwrap();
        assert_eq!(kept, format!("http://{address}"));
        let parts: Vec<_> = found.parts.iter().map(|p| (p.id.as_str(), p.note.as_str())).collect();
        assert_eq!(parts, [("light.desk", "warmth"), ("light.hall", "brightness"), ("light.party", ""), ("light.plug", "no-dim"), ("light.shelf", ""), ("light.sofa", "")]);
    }

    #[test]
    fn says_what_is_wrong() {
        let (address, _seen) = server();
        assert_eq!(probe(&address, "bad").err().unwrap(), REFUSED);
        assert_eq!(probe(&address, "").err().unwrap(), REFUSED);
        assert!(probe("127.0.0.1:1", "good").err().unwrap().contains("can't reach"));
        assert!(probe("http://8.8.8.8:8123", "good").err().unwrap().contains("https"));
        assert!(probe("ftp://127.0.0.1", "good").err().unwrap().contains("isn't valid"));
        let (other, _seen) = http(|_| (200, "<html>".into()));
        assert!(probe(&other, "good").err().unwrap().contains("isn't Home Assistant"));
    }

    #[test]
    fn tries_both_usual_ports() {
        assert_eq!(origins("homeassistant.local").unwrap(), ["http://homeassistant.local:8123", "http://homeassistant.local:80"]);
        assert_eq!(origins("http://ha.local:80/lovelace").unwrap(), ["http://ha.local:80"]);
        assert_eq!(origins("https://ha.example.com/").unwrap()[0], "https://ha.example.com:443");
        assert_eq!(origins(" 192.168.1.5:8123/ ").unwrap(), ["http://192.168.1.5:8123"]);
    }

    #[test]
    fn sends_what_each_bulb_can_show_and_how_to_go_back() {
        let (address, seen) = server();
        let (hass, _) = Hass::connect(&address, "good").unwrap();
        let look = Look { level: 0.5, color: [1.0, 0.5, 0.0], kelvin: 3000, fade: Duration::from_secs(4) };
        let command = |id: &str| hass.commands(&hass.look(id).unwrap(), &look).remove(0);
        assert_eq!(command("light.sofa"), json!({ "entity_id": "light.sofa", "brightness": 128, "transition": 4.0, "rgb_color": [255, 128, 0] }));
        assert_eq!(command("light.desk"), json!({ "entity_id": "light.desk", "brightness": 128, "transition": 4.0, "color_temp_kelvin": 3000 }));
        assert_eq!(command("light.hall"), json!({ "entity_id": "light.hall", "brightness": 128, "transition": 4.0 }));
        let dark = hass.commands(&hass.look("light.sofa").unwrap(), &Look { level: 0.0, ..look });
        assert_eq!(dark, [json!({ "entity_id": "light.sofa", "brightness": 1, "transition": 4.0 })]);
        let back = |id: &str| hass.look(id).unwrap().back.remove(0);
        assert_eq!(back("light.sofa"), json!({ "entity_id": "light.sofa", "transition": 1, "brightness": 90, "color_temp_kelvin": 2700 }));
        assert_eq!(back("light.party"), json!({ "entity_id": "light.party", "transition": 1, "brightness": 50, "hs_color": [10, 90] }));
        assert_eq!(back("light.shelf"), json!({ "entity_id": "light.shelf", "transition": 1, "white": true, "brightness": 70 }));
        hass.send("light.sofa", &command("light.sofa")).unwrap();
        let posted = seen.try_iter().find(|r| r.method == "POST").unwrap();
        assert_eq!(serde_json::from_str::<Value>(&posted.body).unwrap(), command("light.sofa"));
    }
}
