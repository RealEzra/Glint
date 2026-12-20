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
    font-family: var(--font, system-ui, -apple-system, Segoe UI, Roboto, sans-serif);
    color: #fff;
  }
  body { display: flex; align-items: center; padding: 16px; }
  body.align-center { justify-content: center; }
  body.align-right { justify-content: flex-end; }
  .wrap {
    transform-origin: left center;
    transition: opacity 420ms ease, transform 420ms cubic-bezier(0.22,1,0.36,1);
  }
  body.align-center .wrap { transform-origin: center center; }
  body.align-right .wrap { transform-origin: right center; }
  .wrap.hidden { opacity: 0; pointer-events: none; }
  .wrap.hidden.anim-slide-up { transform: translateY(14px) scale(0.96); }
  .wrap.hidden.anim-slide-left { transform: translateX(-22px); }
  .wrap.hidden.anim-pop { transform: scale(0.88); }
  .wrap.hidden.anim-fade { transform: none; }
  .widget {
    display: flex; align-items: center; gap: 14px;
    max-width: 520px; width: fit-content; min-width: 300px;
    padding: 12px 18px 12px 12px; border-radius: var(--radius, 20px);
    background: linear-gradient(135deg, rgba(22,22,30,var(--op,0.84)), rgba(12,12,18,calc(var(--op,0.84)*0.82)));
    backdrop-filter: blur(20px) saturate(160%);
    -webkit-backdrop-filter: blur(20px) saturate(160%);
    border: 1px solid rgba(255,255,255,0.16);
    box-shadow: 0 14px 36px rgba(0,0,0,0.45);
  }
  .widget.has-glow { box-shadow: 0 14px 36px rgba(0,0,0,0.45), 0 0 28px color-mix(in srgb, var(--accent, #1db954) 24%, transparent); }
  .widget.flip { flex-direction: row-reverse; text-align: right; padding: 12px 12px 12px 18px; }
  .widget.flip .title-row { flex-direction: row-reverse; }
  /* Surface Themes */
  .widget.theme-material { background: rgba(24,28,26,var(--op,0.88)); border-color: rgba(255,255,255,0.14); border-radius: max(var(--radius,20px), 24px); }
  .widget.theme-liquid { background: linear-gradient(145deg, rgba(255,255,255,calc(var(--op,0.84)*0.3)), rgba(255,255,255,calc(var(--op,0.84)*0.1))); border: 1px solid rgba(255,255,255,0.38); box-shadow: 0 16px 40px rgba(0,0,0,0.36), inset 0 1.5px 1px rgba(255,255,255,0.55); }
  .widget.theme-hardware { background: rgba(26,28,32,min(1,calc(var(--op,0.84)+0.08))); border: 1px solid rgba(255,255,255,0.16); border-radius: min(var(--radius,20px), 10px); box-shadow: 0 3px 0 rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.09); }
  .widget.theme-brutalist { background: rgba(20,20,24,min(1,calc(var(--op,0.84)+0.12))); border: 2.5px solid #f4f1e6; border-radius: min(var(--radius,20px), 10px); box-shadow: 5px 5px 0 var(--accent, #1db954); }
  .widget.theme-hifi { background: repeating-linear-gradient(0deg, rgba(255,255,255,0.02) 0 1px, transparent 1px 3px), linear-gradient(180deg, rgba(22,26,32,0.94), rgba(10,12,16,0.97)); border: 1px solid var(--accent, #1db954); border-radius: min(var(--radius,20px), 8px); }
  .widget.theme-swiss { background: rgba(8,8,10,min(1,calc(var(--op,0.84)+0.08))); border: 1px solid rgba(255,255,255,0.22); border-radius: min(var(--radius,20px), 4px); box-shadow: none; }
  .widget.theme-light { background: linear-gradient(135deg, rgba(255,255,255,calc(var(--op,0.84)*0.94)), rgba(242,244,248,calc(var(--op,0.84)*0.86))); border: 1px solid rgba(15,23,42,0.14); color: #111318; }
  .widget.theme-light .artist, .widget.theme-light .times { color: rgba(17,19,24,0.68); }
  .widget.theme-light .bar-track { background: rgba(17,19,24,0.14); }
  /* Layouts */
  .widget.compact { min-width: 220px; max-width: 380px; padding: 8px 16px 8px 8px; border-radius: 999px; gap: 10px; }
  .widget.ticker { min-width: 340px; max-width: 640px; padding: 8px 16px 8px 10px; border-radius: 999px; gap: 10px; }
  .widget.poster { flex-direction: column; align-items: stretch; width: 240px; min-width: 240px; padding: 14px; gap: 12px; }
  .widget.poster .cover { width: 100%; height: auto; aspect-ratio: 1 / 1; border-radius: 14px; }
  .widget.minimal { background: transparent !important; border: 0 !important; box-shadow: none !important; backdrop-filter: none !important; padding: 4px; filter: drop-shadow(0 2px 10px rgba(0,0,0,0.85)); }
  .widget.lyrics-bar { flex-direction: column; align-items: flex-start; gap: 4px; min-width: 360px; max-width: 680px; padding: 16px 22px; }
  .cover {
    position: relative; width: 64px; height: 64px; border-radius: 14px; overflow: hidden;
    flex-shrink: 0; background: rgba(255,255,255,0.08);
    display: flex; align-items: center; justify-content: center; font-size: 24px;
  }
  .compact .cover, .ticker .cover { width: 38px; height: 38px; border-radius: 999px; }
  .vinyl .cover {
    width: 68px; height: 68px; border-radius: 999px;
    border: 5px solid #101014; box-shadow: 0 0 0 2px rgba(255,255,255,0.18);
    animation: spin 12s linear infinite;
  }
  .vinyl .cover::after {
    content: ""; position: absolute; inset: 0; border-radius: 999px;
    background-image: repeating-radial-gradient(circle at center, transparent 0 2px, rgba(0,0,0,0.28) 2px, rgba(255,255,255,0.08) 3px);
  }
  .paused .cover { animation-play-state: paused; }
  @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
  .cover img { width: 100%; height: 100%; object-fit: cover; }
  .meta { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 3px; }
  .title-row { display: flex; align-items: center; gap: 8px; }
  .title { font-size: 16px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .compact .title, .ticker .title { font-size: 14px; }
  .artist { font-size: 12.5px; color: rgba(255,255,255,0.72); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lyric { font-size: 12px; color: var(--accent, #1db954); font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px; }
  .lyrics-bar .lyric-main { font-size: 22px; font-weight: 800; text-shadow: 0 2px 14px rgba(0,0,0,0.45); }
  .lyrics-bar .lyric-next { font-size: 14px; opacity: 0.58; }
  .bar-track { width: 100%; height: 3.5px; background: rgba(255,255,255,0.16); border-radius: 999px; overflow: hidden; margin-top: 5px; }
  .bar-fill { height: 100%; width: 0%; background: var(--accent, #1db954); transition: width 450ms linear; }
  .times { display: flex; justify-content: space-between; font-size: 10px; font-variant-numeric: tabular-nums; color: rgba(255,255,255,0.65); margin-top: 3px; }
  .eq { display: inline-flex; align-items: flex-end; gap: 2px; height: 13px; flex-shrink: 0; }
  .eq span { width: 2.5px; height: 100%; background: var(--accent, #1db954); border-radius: 99px; transform-origin: bottom; animation: eq 640ms ease-in-out infinite; }
  .eq span:nth-child(2) { animation-duration: 480ms; animation-delay: -200ms; }
  .eq span:nth-child(3) { animation-duration: 760ms; animation-delay: -380ms; }
  .paused .eq span { animation: none; transform: scaleY(0.25); opacity: 0.45; }
  @keyframes eq { 0%,100% { transform: scaleY(0.25); } 50% { transform: scaleY(1); } }
</style>
</head>
<body>
  <div id="wrap" class="wrap hidden">
    <div id="widget" class="widget"></div>
  </div>
<script>
  const p = new URLSearchParams(location.search);
  const layout = p.get("layout") || "glass-pill";
  const theme = p.get("theme") || (layout === "material-card" ? "material" : "glass");
  const font = p.get("font") || "system";
  const anim = p.get("anim") || "slide-up";
  const autohide = p.get("autohide") !== "0";
  const showLyrics = p.get("lyrics") !== "0";
  const showEq = p.get("eq") !== "0";
  const showProgress = p.get("progress") !== "0";
  const showAlbum = p.get("album") === "1";
  const showTime = p.get("time") === "1";
  const showCover = p.get("cover") !== "0";
  const flip = p.get("flip") === "1";
  const glow = p.get("glow") !== "0";
  const scale = Math.max(0.7, Math.min(1.5, parseFloat(p.get("scale") || "1") || 1));
  const opacity = Math.max(0, Math.min(1, parseFloat(p.get("opacity") ?? "0.84")));
  const radius = Math.max(0, Math.min(36, parseInt(p.get("radius") ?? "20", 10) || 20));
  const align = p.get("align") || "left";

  const FONTS = {
    system: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    mono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
    serif: 'Georgia, "Times New Roman", Cambria, serif',
    display: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
  };
  document.documentElement.style.setProperty("--font", FONTS[font] || FONTS.system);
  document.documentElement.style.setProperty("--op", String(opacity));
  document.documentElement.style.setProperty("--radius", radius + "px");
  if (align === "center") document.body.classList.add("align-center");
  if (align === "right") document.body.classList.add("align-right");

  const wrap = document.getElementById("wrap");
  const w = document.getElementById("widget");
  wrap.classList.add("anim-" + anim);
  w.classList.add(layout, "theme-" + theme);
  if (flip) w.classList.add("flip");
  if (glow) w.classList.add("has-glow");

  function fmt(ms) {
    const s = Math.max(0, Math.floor((ms || 0) / 1000));
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  }
  function esc(str) {
    return String(str || "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
  }

  async function poll() {
    try {
      const res = await fetch("/api/state");
      const data = await res.json();
      const m = data.media || {};
      const accent = p.get("accent") || data.accentHex || "#1db954";
      document.documentElement.style.setProperty("--accent", accent);
      const visible = Boolean(m.active && m.title && (!autohide || m.isPlaying));
      wrap.classList.toggle("hidden", !visible);
      wrap.style.transform = visible ? `scale(${scale})` : "";
      w.classList.toggle("paused", !m.isPlaying);
      if (!m.active || !m.title) return;

      const pct = m.durationMs > 0 ? Math.min(100, (m.positionMs / m.durationMs) * 100) : 0;
      const eqHtml = showEq ? '<div class="eq"><span></span><span></span><span></span></div>' : "";
      const coverHtml = showCover ? `<div class="cover">${m.coverDataUrl ? `<img src="${m.coverDataUrl}" />` : "♪"}</div>` : "";
      const artistLine = esc(m.artist) + (showAlbum && m.album ? " · " + esc(m.album) : "");
      const progressHtml = showProgress && layout !== "compact"
        ? `<div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>${showTime ? `<div class="times"><span>${fmt(m.positionMs)}</span><span>${fmt(m.durationMs)}</span></div>` : ""}`
        : "";

      if (layout === "lyrics-bar") {
        w.innerHTML = `
          <div class="title-row" style="font-size:11px;opacity:0.68">${eqHtml}<span>${esc(m.title)} · ${artistLine}</span></div>
          <div class="lyric-main">${esc(data.currentLyric || "♪")}</div>
          ${data.nextLyric ? `<div class="lyric-next">${esc(data.nextLyric)}</div>` : ""}
          ${progressHtml}
        `;
      } else if (layout === "ticker") {
        w.innerHTML = `
          ${coverHtml}${eqHtml}
          <div style="display:flex;align-items:baseline;gap:8px;min-width:0;flex:1;overflow:hidden">
            <span class="title">${esc(m.title)}</span>
            <span class="artist">— ${esc(m.artist)}</span>
            ${showLyrics && data.currentLyric ? `<span class="lyric" style="margin:0">· ${esc(data.currentLyric)}</span>` : ""}
          </div>
          ${showTime ? `<span class="times" style="margin:0">${fmt(m.positionMs)}</span>` : ""}
        `;
      } else {
        w.innerHTML = `
          ${coverHtml}
          <div class="meta">
            <div class="title-row">${eqHtml}<div class="title">${esc(m.title)}</div></div>
            <div class="artist">${artistLine}</div>
            ${showLyrics && layout !== "compact" && data.currentLyric ? `<div class="lyric">${esc(data.currentLyric)}</div>` : ""}
            ${progressHtml}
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
