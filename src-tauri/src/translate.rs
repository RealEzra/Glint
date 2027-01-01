//! Sends lyrics to the translation server that someone entered in Settings. The page builds the request.
//! It goes through here because the webview can block plain http addresses on the home network.
use crate::home_network::{HomeOnly, OUTSIDE, is_safe};
use reqwest::{Client, Url, redirect::Policy};
use serde::Serialize;
use std::{error::Error, time::Duration};

/// Much more than the lyrics of any song.
const MAX_BYTES: usize = 1_000_000;

#[derive(Serialize)]
pub struct Answer {
    status: u16,
    body: String,
}

/// Lyrics and the key only leave this network encrypted. Without a body it's the list of languages.
fn address(url: &str, has_body: bool) -> Option<Url> {
    let url = Url::parse(url).ok()?;
    (is_safe(&url) && url.path().ends_with(if has_body { "/translate" } else { "/languages" })).then_some(url)
}

#[tauri::command]
pub async fn translate_lyrics(url: String, body: Option<String>) -> Result<Answer, String> {
    let url = address(&url, body.is_some()).ok_or("Glint can't send lyrics to this address.")?;
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        // The same one as the updater, see musicbrainz.rs
        #[allow(deprecated)]
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    // Another address could be one that isn't allowed
    let mut client = Client::builder().redirect(Policy::none()).timeout(Duration::from_secs(60));
    if url.scheme() == "http" {
        // A proxy is outside this network
        client = client.no_proxy().dns_resolver(HomeOnly);
    }
    let failed = |e: reqwest::Error| {
        // The address can be private, so it stays out of the log
        let e = e.without_url();
        let mut reason: Option<&dyn Error> = Some(&e);
        while reason.is_some_and(|r| r.to_string() != OUTSIDE) {
            reason = reason.and_then(Error::source);
        }
        let outside = reason.is_some();
        crate::problems::warn("Translation", e);
        if outside {
            return "This server's name leads outside your network, where Glint needs https://. Try its IP address instead.".into();
        }
        String::from("Glint couldn't reach the translation server. Check its address and that it's running.")
    };
    let client = client.build().map_err(failed)?;
    let request = match body {
        Some(body) => client.post(url).header("Content-Type", "application/json").body(body),
        None => client.get(url),
    };
    let mut response = request.send().await.map_err(failed)?;
    let status = response.status().as_u16();
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(failed)? {
        if bytes.len() + chunk.len() > MAX_BYTES {
            return Err("The translation server's answer is too long.".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(Answer { status, body: String::from_utf8_lossy(&bytes).into_owned() })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{Read, Write},
        net::TcpListener,
    };

    #[test]
    fn plain_http_stays_on_the_network() {
        for ok in [
            "https://translate.example.com/translate",
            "http://localhost:5000/translate",
            "http://127.0.0.1:5000/translate",
            "http://192.168.1.4/api/translate",
            "http://10.0.0.2/translate",
            "http://172.31.0.1/translate",
            "http://[::1]:5000/translate",
            "http://[fd00::1]/translate",
            "http://libretranslate.local:5000/translate",
        ] {
            assert!(address(ok, true).is_some(), "{ok}");
        }
        for bad in [
            "http://translate.example.com/translate",
            "http://192.168.1.4.example.com/translate",
            "http://localhost@example.com/translate",
            "http://172.32.0.1/translate",
            "http://8.8.8.8/translate",
            "file:///translate",
            "https://example.com/other",
            "translate",
        ] {
            assert!(address(bad, true).is_none(), "{bad}");
        }
        assert!(address("http://nas:5000/languages", false).is_some());
        assert!(address("http://nas:5000/languages", true).is_none());
    }

    #[test]
    fn sends_the_request_and_does_not_follow_redirects() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut seen = String::new();
            let mut part = [0; 4096];
            while !seen.ends_with("{\"q\":[\"Hallo\"]}") {
                let n = stream.read(&mut part).unwrap();
                assert!(n > 0, "{seen}");
                seen.push_str(&String::from_utf8_lossy(&part[..n]));
            }
            stream.write_all(b"HTTP/1.1 302 Found\r\nLocation: http://example.com/\r\nContent-Length: 2\r\nConnection: close\r\n\r\nhi").unwrap();
            seen
        });
        let url = format!("http://127.0.0.1:{port}/translate");
        let answer = tauri::async_runtime::block_on(translate_lyrics(url, Some("{\"q\":[\"Hallo\"]}".into()))).unwrap();
        assert_eq!((answer.status, answer.body.as_str()), (302, "hi"));
        assert!(server.join().unwrap().starts_with("POST /translate HTTP/1.1"));
    }
}
