//! Shares lyrics with LRCLIB. Looking them up happens in the page, but LRCLIB doesn't let web pages send its publish token.
use reqwest::Client;
use serde::Serialize;
use std::time::Duration;

const LRCLIB: &str = "https://lrclib.net/api";

#[derive(Serialize)]
pub struct Answer {
    status: u16,
    body: String,
}

fn client() -> Result<Client, String> {
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        // The same one as the updater, see lights/net.rs
        #[allow(deprecated)]
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    Client::builder().timeout(Duration::from_secs(30)).build().map_err(|e| e.to_string())
}

async fn post(url: String, token: Option<String>, lyrics: Option<String>) -> Result<Answer, String> {
    let failed = |e: reqwest::Error| {
        crate::problems::warn("LRCLIB", e.without_url());
        String::from("Glint couldn't reach LRCLIB.")
    };
    let mut request = client()?.post(url).header("Lrclib-Client", "Glint");
    if let Some(token) = token {
        request = request.header("X-Publish-Token", token);
    }
    request = match lyrics {
        Some(lyrics) => request.header("Content-Type", "application/json").body(lyrics),
        // Servers may refuse a POST that doesn't say how long it is
        None => request.header("Content-Length", "0"),
    };
    let response = request.send().await.map_err(failed)?;
    Ok(Answer { status: response.status().as_u16(), body: response.text().await.map_err(failed)? })
}

/// The puzzle to solve before publishing.
#[tauri::command]
pub async fn get_lyrics_puzzle() -> Result<Answer, String> {
    post(format!("{LRCLIB}/request-challenge"), None, None).await
}

/// Only after the person confirmed it.
#[tauri::command]
pub async fn publish_lyrics(token: String, lyrics: String) -> Result<Answer, String> {
    post(format!("{LRCLIB}/publish"), Some(token), Some(lyrics)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{Read, Write},
        net::TcpListener,
    };

    /// Stands in for LRCLIB, which tests never write to. Gives back what it was asked.
    fn ask(token: Option<&str>, lyrics: Option<&str>, answer: &'static str) -> (Answer, String) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/api", listener.local_addr().unwrap());
        let end = lyrics.unwrap_or("\r\n\r\n").to_string();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut seen = String::new();
            let mut part = [0; 4096];
            while !seen.ends_with(&end) {
                let n = stream.read(&mut part).unwrap();
                assert!(n > 0, "{seen}");
                seen.push_str(&String::from_utf8_lossy(&part[..n]));
            }
            stream.write_all(answer.as_bytes()).unwrap();
            seen
        });
        let answer = tauri::async_runtime::block_on(post(url, token.map(Into::into), lyrics.map(Into::into))).unwrap();
        (answer, server.join().unwrap().to_lowercase())
    }

    #[test]
    fn asks_for_a_puzzle_and_publishes_with_the_token() {
        let (answer, seen) = ask(None, None, "HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}");
        assert_eq!((answer.status, answer.body.as_str()), (200, "{}"));
        assert!(seen.starts_with("post /api ") && seen.contains("content-length: 0") && !seen.contains("x-publish-token"), "{seen}");

        let (answer, seen) = ask(Some("abc:123"), Some("{\"a\":\"é\"}"), "HTTP/1.1 201 Created\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        assert_eq!(answer.status, 201);
        assert!(seen.contains("x-publish-token: abc:123") && seen.contains("content-type: application/json"), "{seen}");
    }
}
