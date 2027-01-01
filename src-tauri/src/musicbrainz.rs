//! Song credits from MusicBrainz. The page does the matching. Requests go through here because
//! MusicBrainz wants to know which app is asking, and a web page can't set its User-Agent.
use serde::Serialize;
use std::{sync::OnceLock, time::Duration};

const RECORDINGS: &str = "https://musicbrainz.org/ws/2/recording";
const USER_AGENT: &str = concat!("Glint/", env!("CARGO_PKG_VERSION"), " ( https://glintmedia.app )");

#[derive(Serialize)]
pub struct Answer {
    status: u16,
    body: String,
    /// Seconds to wait before asking again, when MusicBrainz says so.
    #[serde(rename = "retryAfter")]
    retry_after: Option<u64>,
}

/// Keeps the page to looking up recordings.
fn address(path: &str) -> Option<String> {
    (path.starts_with('?') || path.starts_with('/') && !path.contains("..")).then(|| format!("{RECORDINGS}{path}"))
}

fn client(user_agent: &str) -> Result<reqwest::Client, String> {
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        // Fails only when the updater has just set the same one
        // Marked deprecated for lacking post-quantum keys, but the updater uses it too, so the app needs only one
        #[allow(deprecated)]
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    reqwest::Client::builder()
        .user_agent(user_agent)
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| e.to_string())
}

async fn get(client: &reqwest::Client, path: &str) -> Result<Answer, String> {
    let url = address(path).ok_or("Not a recording.")?;
    let failed = |e: reqwest::Error| {
        crate::problems::warn("MusicBrainz", e.without_url());
        String::from("Glint couldn't reach MusicBrainz.")
    };
    let response = client.get(url).send().await.map_err(failed)?;
    let retry_after = response.headers().get("retry-after").and_then(|v| v.to_str().ok()?.trim().parse().ok());
    Ok(Answer { status: response.status().as_u16(), retry_after, body: response.text().await.map_err(failed)? })
}

#[tauri::command]
pub async fn ask_musicbrainz(path: String) -> Result<Answer, String> {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    let client = match CLIENT.get() {
        Some(client) => client,
        None => {
            let new = client(USER_AGENT)?;
            CLIENT.get_or_init(|| new)
        }
    };
    get(client, &path).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_asks_for_recordings() {
        assert_eq!(address("?query=a").unwrap(), "https://musicbrainz.org/ws/2/recording?query=a");
        assert!(address("/123?fmt=json").is_some());
        for path in ["", ".evil.example/", "@evil.example/", "/../artist"] {
            assert!(address(path).is_none(), "{path}");
        }
    }

    /// Needs the internet: `cargo test --lib musicbrainz -- --ignored`
    #[test]
    #[ignore]
    fn reaches_musicbrainz() {
        let client = client("credits-lookup-test/0.1").unwrap();
        let answer = tauri::async_runtime::block_on(get(&client, "/833f00e1-781f-4edd-90e4-e52712618862?fmt=json")).unwrap();
        assert!(answer.status == 503 || answer.body.contains("Get Lucky"), "{}", answer.status);
    }
}
