//! Philips Hue bridges, over their local API v2. Signify's documentation needs an account, so this follows the open
//! description of the same API at https://github.com/openhue/openhue-api and what openHAB does.
//!
//! The Entertainment API would allow fast changes, but it needs DTLS with a shared key, which rustls doesn't have.
use super::bulbs::{Bulb, Hub, Look, Pace, Shows};
use super::{net, Probed, Rgb};
use net::{DeviceCert, Rule, Trust};
use reqwest::Client;
use rustls::pki_types::{pem::PemObject, CertificateDer};
use rustls::RootCertStore;
use serde_json::{json, Value};
use std::sync::Arc;
use std::time::Duration;

/// Signify signs the certificate of every bridge with one of these.
const ROOTS: &[u8] = include_bytes!("hue_roots.pem");
const CHANGED: &str = "This isn't the bridge that you paired. Pair it again.";

pub fn roots() -> Result<RootCertStore, String> {
    let mut roots = RootCertStore::empty();
    for cert in CertificateDer::pem_slice_iter(ROOTS) {
        roots.add(cert.map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    }
    Ok(roots)
}

pub struct Hue {
    client: Client,
    cert: Arc<DeviceCert>,
    at: String,
    key: String,
}

impl Hue {
    /// The bridge's ID is in its certificate. Without one, any real bridge is fine.
    pub fn new(address: &str, key: &str, id: Option<String>, roots: RootCertStore) -> Result<Self, String> {
        let at = net::resolve(address, 443)?.to_string();
        let cert = DeviceCert::new(Rule::Signed(roots, id));
        Ok(Self { client: net::client(Trust::Device(cert.clone()))?, cert, at, key: key.into() })
    }

    fn ask(&self, method: &str, path: &str, body: Option<&Value>) -> Result<net::Answer, String> {
        let url = format!("https://{}{path}", self.at);
        let headers = [("hue-application-key", self.key.as_str())];
        let headers = if self.key.is_empty() { &[][..] } else { &headers[..] };
        net::ask(&self.client, method, &url, headers, body.and_then(net::json)).map_err(|_| {
            if self.cert.was_refused() { CHANGED.into() } else { "Glint can't reach the Hue Bridge.".to_string() }
        })
    }

    /// The new key and the bridge's ID, or None until someone presses the button.
    pub fn pair(&self) -> Result<Option<(String, String)>, String> {
        let answer = self.ask("POST", "/api", Some(&json!({ "devicetype": "glint#computer" }))).map_err(|e| {
            if e == CHANGED { "This isn't a Hue Bridge, or it needs an update in the Hue app.".into() } else { e }
        })?;
        let first = &answer.body[0];
        if let Some(key) = first["success"]["username"].as_str() {
            return Ok(Some((key.into(), self.cert.seen().ok_or(CHANGED)?)));
        }
        match first["error"]["type"].as_u64() {
            Some(101) => Ok(None),
            _ => Err("The Hue Bridge didn't accept Glint.".into()),
        }
    }

    fn lights(&self, path: &str) -> Result<Vec<Bulb>, String> {
        let answer = self.ask("GET", &format!("/clip/v2/resource/light{path}"), None)?;
        check(&answer)?;
        Ok(answer.body["data"].as_array().into_iter().flatten().filter_map(bulb).collect())
    }
}

fn check(answer: &net::Answer) -> Result<(), String> {
    match answer.status {
        200..300 => Ok(()),
        401 | 403 => Err("The Hue Bridge doesn't know Glint anymore. Pair it again.".into()),
        429 | 503 => Err("The Hue Bridge is busy.".into()),
        status => Err(format!("The Hue Bridge answered with error {status}.")),
    }
}

fn bulb(light: &Value) -> Option<Bulb> {
    let white = &light["color_temperature"];
    let mirek = |key: &str| white["mirek_schema"][key].as_u64().filter(|m| *m > 0).map(|m| 1_000_000 / m as u32);
    let mut back = json!({ "dimming": { "brightness": light["dimming"]["brightness"] }, "dynamics": { "duration": 1000 } });
    if white["mirek_valid"] == true {
        back["color_temperature"] = json!({ "mirek": white["mirek"] });
    } else if light["color"]["xy"].is_object() {
        back["color"] = json!({ "xy": light["color"]["xy"] });
    }
    // Such as candle or fireplace. Its colors are its own, so only its name counts
    if let Some(effect) = light["effects"]["status"].as_str().filter(|e| *e != "no_effect") {
        back = json!({ "dimming": back["dimming"], "effects": { "effect": effect } });
    }
    let id = light["id"].as_str()?;
    let at = |key: &str| light["color"]["xy"][key].as_f64().map(|v| v as f32);
    let shows = match at("x").zip(at("y")) {
        Some(_) if light["dimming"]["brightness"].as_f64().is_none_or(|b| b <= 1.5) => Shows::Unknown,
        Some(_) if white["mirek_valid"] == true => Shows::White,
        Some((x, y)) => Shows::Color(from_xy(x, y)),
        None => Shows::Unknown,
    };
    Some(Bulb {
        id: id.into(),
        name: light["metadata"]["name"].as_str().unwrap_or("Light").into(),
        on: light["on"]["on"] == true,
        dims: light["dimming"]["brightness"].is_number(),
        color: light["color"]["xy"].is_object(),
        whites: white.is_object().then(|| (mirek("mirek_maximum").unwrap_or(2000), mirek("mirek_minimum").unwrap_or(6500))),
        back: vec![back],
        shows,
        ..Default::default()
    })
}

/// CIE xy, from a color for the eye.
fn xy(color: [f32; 3]) -> [f32; 2] {
    let [r, g, b] = color.map(|v| v.powf(2.2));
    let x = 0.4124 * r + 0.3576 * g + 0.1805 * b;
    let y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    let z = 0.0193 * r + 0.1192 * g + 0.9505 * b;
    let sum = (x + y + z).max(1e-6);
    [x / sum, y / sum].map(|v| (v * 10_000.0).round() / 10_000.0)
}

/// The other way around, as an even amount of light with at least one part at 1.
fn from_xy(x: f32, y: f32) -> Rgb {
    let y = y.max(1e-3);
    let (big_x, z) = (x / y, (1.0 - x - y) / y);
    let color = [3.2406 * big_x - 1.5372 - 0.4986 * z, -0.9689 * big_x + 1.8758 + 0.0415 * z, 0.0557 * big_x - 0.204 + 1.057 * z];
    let peak = color.iter().fold(1e-3f32, |a, b| a.max(*b));
    color.map(|v| v.max(0.0) / peak)
}

impl Hub for Hue {
    fn list(&self) -> Result<Vec<Bulb>, String> {
        self.lights("")
    }

    fn look(&self, id: &str) -> Result<Bulb, String> {
        self.lights(&format!("/{id}"))?.pop().ok_or_else(|| "A chosen light isn't on the Hue Bridge anymore.".into())
    }

    fn commands(&self, bulb: &Bulb, look: &Look) -> Vec<Value> {
        let mut command = json!({
            "dimming": { "brightness": (look.level * 100.0).max(1.0).round() },
            "dynamics": { "duration": look.fade.as_millis() as u64 },
        });
        if look.level == 0.0 {
            return vec![command];
        }
        if bulb.color {
            let [x, y] = xy(look.color);
            command["color"] = json!({ "xy": { "x": x, "y": y } });
        } else if bulb.whites.is_some() {
            command["color_temperature"] = json!({ "mirek": (1_000_000 / look.kelvin.max(1)).clamp(153, 500) });
        }
        vec![command]
    }

    fn send(&self, id: &str, command: &Value) -> Result<(), String> {
        check(&self.ask("PUT", &format!("/clip/v2/resource/light/{id}"), Some(command))?)
    }

    /// Hue allows about ten commands a second. This stays well below.
    fn pace(&self) -> Pace {
        Pace { gap: Duration::from_millis(200), each: Duration::from_millis(2500), fade: Duration::from_secs(2) }
    }
}

pub fn probe(hue: &Hue) -> Result<Probed, String> {
    Ok(Probed { name: "Hue Bridge".into(), parts: hue.list()?.iter().map(Bulb::part).collect() })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::lights::net::tests::{https, roots as test_roots, LEAF_NAME};
    use std::sync::atomic::{AtomicUsize, Ordering};

    const LIGHT: &str = r#"{"errors":[],"data":[{"id":"l1","metadata":{"name":"Lamp"},"on":{"on":true},"dimming":{"brightness":40.5},
        "color":{"xy":{"x":0.3,"y":0.3}},"color_temperature":{"mirek":366,"mirek_valid":true,"mirek_schema":{"mirek_minimum":153,"mirek_maximum":500}}}]}"#;

    #[test]
    fn pairs_with_the_button_then_uses_the_key() {
        let presses = AtomicUsize::new(0);
        let (address, seen) = https(move |request| match (request.method.as_str(), request.path.as_str()) {
            ("POST", "/api") if presses.fetch_add(1, Ordering::Relaxed) == 0 => {
                (200, r#"[{"error":{"type":101,"address":"","description":"link button not pressed"}}]"#.into())
            }
            ("POST", "/api") => (200, r#"[{"success":{"username":"secret-key"}}]"#.into()),
            _ if !request.head.contains("hue-application-key: secret-key\n") => (403, "{}".into()),
            ("GET", "/clip/v2/resource/light" | "/clip/v2/resource/light/l1") => (200, LIGHT.into()),
            ("PUT", "/clip/v2/resource/light/l1") => (207, "{}".into()),
            _ => (404, "{}".into()),
        });
        let new = Hue::new(&address, "", None, test_roots()).unwrap();
        assert_eq!(new.pair().unwrap(), None);
        let (key, id) = new.pair().unwrap().unwrap();
        assert_eq!((key.as_str(), id.as_str()), ("secret-key", LEAF_NAME));
        assert!(new.list().err().unwrap().contains("Pair it again"));

        let hue = Hue::new(&address, &key, Some(id), test_roots()).unwrap();
        let lamp = hue.look("l1").unwrap();
        assert_eq!((lamp.on, lamp.color, lamp.whites), (true, true, Some((2000, 6535))));
        assert_eq!(lamp.back, [json!({ "dimming": { "brightness": 40.5 }, "dynamics": { "duration": 1000 }, "color_temperature": { "mirek": 366 } })]);
        let look = Look { level: 0.5, color: [1.0, 0.0, 0.0], kelvin: 0, fade: Duration::from_secs(2) };
        let command = hue.commands(&lamp, &look).remove(0);
        assert_eq!(command["dimming"]["brightness"], 50.0);
        assert!((command["color"]["xy"]["x"].as_f64().unwrap() - 0.64).abs() < 0.001);
        assert_eq!(hue.commands(&lamp, &Look { level: 0.0, ..look }), [json!({ "dimming": { "brightness": 1.0 }, "dynamics": { "duration": 2000 } })]);
        hue.send("l1", &command).unwrap();
        assert!(seen.try_iter().any(|r| r.method == "PUT" && r.body.contains("duration")));

        let other = Hue::new(&address, &key, Some("ecb5fafffe000000".into()), test_roots()).unwrap();
        assert_eq!(other.list().err().unwrap(), CHANGED);
    }

    #[test]
    fn effects_come_back_too() {
        let mut light: Value = serde_json::from_str::<Value>(LIGHT).unwrap()["data"][0].clone();
        let still = bulb(&light).unwrap().back;
        light["effects"] = json!({ "status": "no_effect", "status_values": ["no_effect", "candle"] });
        assert_eq!(bulb(&light).unwrap().back, still);
        light["effects"]["status"] = "candle".into();
        assert_eq!(bulb(&light).unwrap().back, [json!({ "dimming": { "brightness": 40.5 }, "effects": { "effect": "candle" } })]);
    }

    #[test]
    fn reads_the_color_of_a_bulb() {
        for color in [[1.0, 0.0, 0.0], [1.0, 0.5, 0.0], [0.0, 0.3, 1.0], [0.6, 1.0, 0.8]] {
            let [x, y] = xy(color);
            let mut light: Value = serde_json::from_str::<Value>(LIGHT).unwrap()["data"][0].clone();
            assert_eq!(bulb(&light).unwrap().shows, Shows::White);
            light["color"]["xy"] = json!({ "x": x, "y": y });
            light["color_temperature"]["mirek_valid"] = false.into();
            let Shows::Color(seen) = bulb(&light).unwrap().shows else { panic!() };
            assert!((0..3).all(|i| (seen[i] - color[i].powf(2.2)).abs() < 0.02), "{color:?} {seen:?}");
            light["dimming"]["brightness"] = 1.into();
            assert_eq!(bulb(&light).unwrap().shows, Shows::Unknown);
        }
    }

    #[test]
    fn knows_signifys_certificates() {
        assert_eq!(roots().unwrap().len(), 2);
    }
}
