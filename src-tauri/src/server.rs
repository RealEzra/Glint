use crate::media::{self, NativeMediaState};
use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, RwLock};
use std::time::Duration;

pub const COMPANION_SERVER_PORT: u16 = 4190;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OverlayState {
    pub media: NativeMediaState,
    pub current_lyric: String,
    pub next_lyric: String,
    pub accent_hex: String,
    pub ui_style: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ControlRequest {
    action: String,
    position_ms: Option<u64>,
}

const OBS_HTML: &str = r##"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Glint OBS Overlay</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 100%; height: 100%; overflow: hidden;
    background: transparent !important;
    font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
    color: #fff;
  }
  body { display: flex; align-items: center; padding: 16px; }
  body.align-center { justify-content: center; }
  body.align-right { justify-content: flex-end; }
  .widget {
    display: flex; align-items: center; gap: 14px;
    max-width: 520px; width: fit-content; min-width: 300px;
    padding: 12px 18px 12px 12px; border-radius: 22px;
    background: linear-gradient(135deg, rgba(22,22,28,0.78), rgba(14,14,18,0.62));
    backdrop-filter: blur(22px) saturate(160%);
    -webkit-backdrop-filter: blur(22px) saturate(160%);
    border: 1px solid rgba(255,255,255,0.16);
    box-shadow: 0 12px 36px rgba(0,0,0,0.45);
    transition: opacity 420ms ease, transform 420ms cubic-bezier(0.22,1,0.36,1);
  }
  .widget.hidden { opacity: 0; transform: translateY(14px) scale(0.97); pointer-events: none; }
  .widget.material-card {
    background: rgba(24, 30, 26, 0.92);
    border: 1px solid rgba(255,255,255,0.12);
    border-radius: 28px;
  }
  .widget.compact { min-width: 220px; padding: 8px 14px 8px 8px; border-radius: 999px; gap: 10px; }
  .widget.lyrics-bar {
    flex-direction: column; align-items: flex-start; gap: 4px;
    min-width: 360px; max-width: 680px; padding: 14px 22px;
  }
  .cover {
    width: 64px; height: 64px; border-radius: 14px; overflow: hidden;
    flex-shrink: 0; background: rgba(255,255,255,0.08);
    display: flex; align-items: center; justify-content: center; font-size: 24px;
  }
  .compact .cover { width: 42px; height: 42px; border-radius: 999px; }
  .vinyl .cover {
    width: 68px; height: 68px; border-radius: 999px;
    border: 6px solid #141418; box-shadow: 0 0 0 2px rgba(255,255,255,0.15);
    animation: spin 12s linear infinite;
  }
  .vinyl.paused .cover { animation-play-state: paused; }
  @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
  .cover img { width: 100%; height: 100%; object-fit: cover; }
  .meta { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 3px; }
  .title-row { display: flex; align-items: center; gap: 8px; }
  .title { font-size: 16px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .compact .title { font-size: 14px; }
  .artist { font-size: 12.5px; color: rgba(255,255,255,0.72); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lyric { font-size: 12px; color: var(--accent, #1db954); font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px; }
  .lyrics-bar .lyric-main { font-size: 22px; font-weight: 800; color: #fff; text-shadow: 0 2px 14px rgba(0,0,0,0.6); }
  .lyrics-bar .lyric-next { font-size: 14px; color: rgba(255,255,255,0.55); }
  .bar-track { width: 100%; height: 3.5px; background: rgba(255,255,255,0.16); border-radius: 999px; overflow: hidden; margin-top: 5px; }
  .bar-fill { height: 100%; width: 0%; background: var(--accent, #1db954); transition: width 450ms linear; }
  .eq { display: inline-flex; align-items: flex-end; gap: 2px; height: 13px; flex-shrink: 0; }
  .eq span { width: 2.5px; height: 100%; background: var(--accent, #1db954); border-radius: 99px; transform-origin: bottom; animation: eq 640ms ease-in-out infinite; }
  .eq span:nth-child(2) { animation-duration: 480ms; animation-delay: -200ms; }
  .eq span:nth-child(3) { animation-duration: 760ms; animation-delay: -380ms; }
  .paused .eq span { animation: none; transform: scaleY(0.25); opacity: 0.45; }
  @keyframes eq { 0%,100% { transform: scaleY(0.25); } 50% { transform: scaleY(1); } }
</style>
</head>
<body>
  <div id="widget" class="widget hidden"></div>
<script>
  const p = new URLSearchParams(location.search);
  const layout = p.get("layout") || "glass-pill";
  const autohide = p.get("autohide") !== "0";
  const showLyrics = p.get("lyrics") !== "0";
  const showEq = p.get("eq") !== "0";
  const showProgress = p.get("progress") !== "0";
  const align = p.get("align") || "left";
  if (align === "center") document.body.classList.add("align-center");
  if (align === "right") document.body.classList.add("align-right");
  const w = document.getElementById("widget");
  w.classList.add(layout);

  async function poll() {
    try {
      const res = await fetch("/api/state");
      const data = await res.json();
      const m = data.media || {};
      const accent = p.get("accent") || data.accentHex || "#1db954";
      document.documentElement.style.setProperty("--accent", accent);
      const visible = Boolean(m.active && m.title && (!autohide || m.isPlaying));
      w.classList.toggle("hidden", !visible);
      w.classList.toggle("paused", !m.isPlaying);
      if (!m.active || !m.title) return;

      const pct = m.durationMs > 0 ? Math.min(100, (m.positionMs / m.durationMs) * 100) : 0;
      if (layout === "lyrics-bar") {
        w.innerHTML = `
          <div style="font-size:11px;color:rgba(255,255,255,0.6)">${m.title} · ${m.artist}</div>
          <div class="lyric-main">${data.currentLyric || "♪"}</div>
          ${data.nextLyric ? `<div class="lyric-next">${data.nextLyric}</div>` : ""}
        `;
      } else {
        w.innerHTML = `
          <div class="cover">${m.coverDataUrl ? `<img src="${m.coverDataUrl}" />` : "♪"}</div>
          <div class="meta">
            <div class="title-row">
              ${showEq ? '<div class="eq"><span></span><span></span><span></span></div>' : ""}
              <div class="title">${m.title}</div>
            </div>
            <div class="artist">${m.artist || ""}</div>
            ${showLyrics && data.currentLyric ? `<div class="lyric">${data.currentLyric}</div>` : ""}
            ${showProgress && layout !== "compact" ? `<div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>` : ""}
          </div>
        `;
      }
    } catch {}
  }
  poll();
  setInterval(poll, 550);
</script>
</body>
</html>"##;

const DESKTHING_HTML: &str = r##"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<title>Glint DeskThing (800x480)</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; user-select: none; }
  html, body {
    width: 100%; height: 100%; overflow: hidden;
    background: #0b0c10; color: #fff;
    font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
  }
  .bg {
    position: fixed; inset: -40px; background-size: cover; background-position: center;
    filter: blur(48px) saturate(160%); opacity: 0.42; transition: background-image 600ms ease;
  }
  .vignette { position: fixed; inset: 0; background: linear-gradient(120deg, rgba(10,10,14,0.72), rgba(10,10,14,0.9)); }
  .shell {
    position: relative; z-index: 2; width: 100%; height: 100%;
    display: grid; grid-template-columns: 300px 1fr; gap: 28px;
    align-items: center; padding: 28px 34px;
  }
  .art {
    width: 290px; height: 290px; border-radius: 26px; overflow: hidden;
    background: rgba(255,255,255,0.08); box-shadow: 0 20px 50px rgba(0,0,0,0.6);
    border: 1px solid rgba(255,255,255,0.16);
    display: flex; align-items: center; justify-content: center; font-size: 64px;
  }
  .art img { width: 100%; height: 100%; object-fit: cover; }
  .right { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
  .badge { font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--accent, #1db954); font-weight: 700; }
  .title { font-size: 34px; font-weight: 800; line-height: 1.1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .artist { font-size: 20px; color: rgba(255,255,255,0.75); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lyric {
    margin-top: 4px; padding: 10px 16px; border-radius: 16px;
    background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.14);
    font-size: 18px; font-weight: 600; color: #fff;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .bar { height: 8px; width: 100%; background: rgba(255,255,255,0.16); border-radius: 999px; overflow: hidden; margin-top: 4px; }
  .fill { height: 100%; width: 0%; background: var(--accent, #1db954); transition: width 400ms linear; }
  .controls { display: flex; align-items: center; gap: 18px; margin-top: 6px; }
  button {
    border: 0; cursor: pointer; color: #fff;
    background: rgba(255,255,255,0.12); border: 1px solid rgba(255,255,255,0.16);
    width: 62px; height: 62px; border-radius: 999px; font-size: 22px;
    display: flex; align-items: center; justify-content: center;
    transition: transform 120ms ease, background 150ms ease;
  }
  button:active { transform: scale(0.92); }
  button.play { width: 76px; height: 76px; background: var(--accent, #1db954); color: #0a0a0e; font-size: 26px; font-weight: 800; border: 0; }
</style>
</head>
<body>
  <div id="bg" class="bg"></div>
  <div class="vignette"></div>
  <div class="shell">
    <div id="art" class="art">♪</div>
    <div class="right">
      <div id="source" class="badge">Glint DeskThing</div>
      <div id="title" class="title">Waiting for Spotify...</div>
      <div id="artist" class="artist">Play a track on your PC</div>
      <div id="lyric" class="lyric" style="display:none"></div>
      <div class="bar"><div id="fill" class="fill"></div></div>
      <div class="controls">
        <button onclick="send('previous')">⏮</button>
        <button id="playBtn" class="play" onclick="send('toggle_play')">▶</button>
        <button onclick="send('next')">⏭</button>
      </div>
    </div>
  </div>
<script>
  async function send(action) {
    await fetch("/api/control", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action })
    });
    setTimeout(poll, 180);
  }
  // Support Car Thing rotary dial / keyboard events
  window.addEventListener("wheel", (e) => {
    if (e.deltaY > 0) send("next");
    else if (e.deltaY < 0) send("previous");
  }, { passive: true });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") send("toggle_play");
    if (e.key === "ArrowRight") send("next");
    if (e.key === "ArrowLeft") send("previous");
  });

  async function poll() {
    try {
      const res = await fetch("/api/state");
      const data = await res.json();
      const m = data.media || {};
      document.documentElement.style.setProperty("--accent", data.accentHex || "#1db954");
      document.getElementById("source").textContent = m.sourceApp ? `Glint · ${m.sourceApp}` : "Glint DeskThing";
      document.getElementById("title").textContent = m.title || "Waiting for Spotify...";
      document.getElementById("artist").textContent = m.artist || "Play a track on your PC";
      document.getElementById("playBtn").textContent = m.isPlaying ? "⏸" : "▶";
      const art = document.getElementById("art");
      const bg = document.getElementById("bg");
      if (m.coverDataUrl) {
        art.innerHTML = `<img src="${m.coverDataUrl}" />`;
        bg.style.backgroundImage = `url(${m.coverDataUrl})`;
      }
      const lyricEl = document.getElementById("lyric");
      if (data.currentLyric) {
        lyricEl.style.display = "block";
        lyricEl.textContent = data.currentLyric;
      } else {
        lyricEl.style.display = "none";
      }
      const pct = m.durationMs > 0 ? Math.min(100, (m.positionMs / m.durationMs) * 100) : 0;
      document.getElementById("fill").style.width = pct + "%";
    } catch {}
  }
  poll();
  setInterval(poll, 550);
</script>
</body>
</html>"##;

fn write_response(stream: &mut TcpStream, status: &str, content_type: &str, body: &str) {
    let resp = format!(
        "HTTP/1.1 {}\r\nContent-Type: {}; charset=utf-8\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\nCache-Control: no-store\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        status,
        content_type,
        body.len(),
        body
    );
    let _ = stream.write_all(resp.as_bytes());
    let _ = stream.flush();
}

fn handle_connection(mut stream: TcpStream, shared: Arc<RwLock<OverlayState>>) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
    let mut reader = BufReader::new(&stream);

    let mut request_line = String::new();
    if reader.read_line(&mut request_line).is_err() || request_line.is_empty() {
        return;
    }

    let mut content_length: usize = 0;
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line).is_err() || line == "\r\n" || line.is_empty() {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            if k.trim().eq_ignore_ascii_case("content-length") {
                content_length = v.trim().parse().unwrap_or(0).min(65536);
            }
        }
    }

    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("GET");
    let raw_path = parts.next().unwrap_or("/");
    let path = raw_path.split('?').next().unwrap_or("/");

    if method == "OPTIONS" {
        write_response(&mut stream, "204 No Content", "text/plain", "");
        return;
    }

    match (method, path) {
        ("GET", "/api/state") => {
            let json = shared
                .read()
                .ok()
                .and_then(|s| serde_json::to_string(&*s).ok())
                .unwrap_or_else(|| "{}".to_string());
            write_response(&mut stream, "200 OK", "application/json", &json);
        }
        ("POST", "/api/control") => {
            let mut body_bytes = vec![0u8; content_length];
            if content_length > 0 {
                let _ = reader.read_exact(&mut body_bytes);
            }
            let result = serde_json::from_slice::<ControlRequest>(&body_bytes)
                .map_err(|e| e.to_string())
                .and_then(|cmd| match cmd.action.as_str() {
                    "toggle_play" => media::toggle_play(),
                    "next" => media::next_track(),
                    "previous" => media::previous_track(),
                    "seek" => media::seek_ms(cmd.position_ms.unwrap_or(0)),
                    _ => Err("Unknown action".into()),
                });
            match result {
                Ok(()) => write_response(&mut stream, "200 OK", "application/json", r#"{"ok":true}"#),
                Err(e) => {
                    let body = serde_json::json!({ "ok": false, "error": e }).to_string();
                    write_response(&mut stream, "400 Bad Request", "application/json", &body);
                }
            }
        }
        ("GET", "/obs") => {
            write_response(&mut stream, "200 OK", "text/html", OBS_HTML);
        }
        ("GET", "/deskthing") | ("GET", "/") => {
            write_response(&mut stream, "200 OK", "text/html", DESKTHING_HTML);
        }
        _ => {
            write_response(&mut stream, "404 Not Found", "text/plain", "Not Found");
        }
    }
}

pub fn start_companion_server(shared: Arc<RwLock<OverlayState>>) {
    std::thread::spawn(move || {
        let addr = format!("127.0.0.1:{}", COMPANION_SERVER_PORT);
        let Ok(listener) = TcpListener::bind(&addr) else {
            return;
        };
        for stream in listener.incoming().flatten() {
            let state_ref = Arc::clone(&shared);
            std::thread::spawn(move || handle_connection(stream, state_ref));
        }
    });
}
