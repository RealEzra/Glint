#![cfg_attr(not(desktop), allow(dead_code))]

use crate::media::NativeMediaState;
#[cfg(desktop)]
use crate::{
    control_playback,
    pairing::{PairRequest, Refused, SharedPairing},
    ControlRequest,
};
use serde::{Deserialize, Serialize};
#[cfg(desktop)]
use std::io::{BufRead, BufReader, Read};
use std::io::Write;
#[cfg(desktop)]
use std::net::TcpListener;
use std::net::TcpStream;
use std::path::PathBuf;
#[cfg(desktop)]
use std::sync::{Arc, RwLock};
#[cfg(desktop)]
use std::time::{Duration, Instant};
use tauri::AppHandle;

pub const COMPANION_SERVER_PORT: u16 = 4190;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OverlayState {
    pub media: NativeMediaState,
    pub current_lyric: String,
    pub next_lyric: String,
    pub accent_hex: String,
    pub ui_style: String,
    /// Changes when `lyrics` does, so screens only fetch them again when they have to.
    pub lyrics_version: u64,
    /// The playing song's own lyrics, for /api/lyrics.
    #[serde(skip)]
    pub lyrics: serde_json::Value,
}

impl OverlayState {
    pub fn set_lyrics(&mut self, lyrics: serde_json::Value) {
        if self.lyrics == lyrics {
            return;
        }
        // Starting from the time keeps it different after Glint restarts
        let now = std::time::UNIX_EPOCH.elapsed().map_or(0, |d| d.as_millis() as u64);
        self.lyrics_version = now.max(self.lyrics_version + 1);
        self.lyrics = lyrics;
    }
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
    zoom: var(--scale, 1);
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
    display: flex; align-items: center; gap: 16px;
    width: 500px; max-width: calc(100vw - 32px);
    padding: 14px 20px 14px 14px; border-radius: var(--radius, 20px);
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
  /* Layouts (fixed widths prevent lyric-length resizing) */
  .widget.compact { width: 350px; padding: 10px 18px 10px 10px; border-radius: 999px; gap: 12px; }
  .widget.ticker { width: 600px; padding: 10px 18px 10px 12px; border-radius: 999px; gap: 12px; }
  .widget.poster { flex-direction: column; align-items: stretch; width: 264px; padding: 16px; gap: 12px; }
  .widget.poster .cover { width: 100%; height: auto; aspect-ratio: 1 / 1; border-radius: 14px; }
  .widget.minimal { width: 500px; background: transparent !important; border: 0 !important; box-shadow: none !important; backdrop-filter: none !important; padding: 4px; filter: drop-shadow(0 2px 10px rgba(0,0,0,0.85)); }
  .widget.lyrics-bar { flex-direction: column; align-items: stretch; gap: 4px; width: 660px; padding: 16px 24px; }
  .cover {
    position: relative; width: 74px; height: 74px; border-radius: 14px; overflow: hidden;
    flex-shrink: 0; background: rgba(255,255,255,0.08);
    display: flex; align-items: center; justify-content: center; font-size: 26px;
  }
  .compact .cover, .ticker .cover { width: 42px; height: 42px; border-radius: 999px; }
  .vinyl .cover {
    width: 76px; height: 76px; border-radius: 999px;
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
  .title-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .title { font-size: 18px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .compact .title, .ticker .title { font-size: 15px; }
  .artist { font-size: 13.5px; color: rgba(255,255,255,0.74); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lyric { font-size: 13px; line-height: 20px; height: 20px; min-height: 20px; color: var(--accent, #1db954); font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px; }
  .lyrics-bar .lyric-main { font-size: 24px; line-height: 34px; height: 34px; min-height: 34px; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-shadow: 0 2px 14px rgba(0,0,0,0.45); }
  .lyrics-bar .lyric-next { font-size: 14px; line-height: 20px; height: 20px; min-height: 20px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; opacity: 0.58; }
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
  if (location.hash.startsWith("#pair=")) history.replaceState(null, "", location.pathname + location.search);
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
  const scale = Math.max(0.7, Math.min(2.0, parseFloat(p.get("scale") || "1") || 1));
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
  document.documentElement.style.setProperty("--scale", String(scale));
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
      // This device was removed, so show the page to pair it again
      if (res.status === 401) return location.reload();
      const data = await res.json();
      const m = data.media || {};
      const accent = p.get("accent") || data.accentHex || "#1db954";
      document.documentElement.style.setProperty("--accent", accent);
      const visible = Boolean(m.active && m.title && (!autohide || m.isPlaying));
      wrap.classList.toggle("hidden", !visible);
      w.classList.toggle("paused", !m.isPlaying);
      if (!m.active || !m.title) return;

      const pct = m.durationMs > 0 ? Math.min(100, (m.positionMs / m.durationMs) * 100) : 0;
      const eqHtml = showEq ? '<div class="eq"><span></span><span></span><span></span></div>' : "";
      const coverHtml = showCover ? `<div class="cover">${m.coverDataUrl ? `<img src="${m.coverDataUrl}" />` : "♪"}</div>` : "";
      const artistLine = esc(m.artist) + (showAlbum && m.album ? " · " + esc(m.album) : "");
      const progressHtml = showProgress && layout !== "compact"
        ? `<div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>${showTime ? `<div class="times"><span>${fmt(m.positionMs)}</span><span>${fmt(m.durationMs)}</span></div>` : ""}`
        : "";
      const lyricText = data.currentLyric ? esc(data.currentLyric) : "&nbsp;";

      if (layout === "lyrics-bar") {
        w.innerHTML = `
          <div class="title-row" style="font-size:12px;opacity:0.68">${eqHtml}<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(m.title)} · ${artistLine}</span></div>
          <div class="lyric-main">${esc(data.currentLyric || "♪")}</div>
          <div class="lyric-next">${data.nextLyric ? esc(data.nextLyric) : "&nbsp;"}</div>
          ${progressHtml}
        `;
      } else if (layout === "ticker") {
        w.innerHTML = `
          ${coverHtml}${eqHtml}
          <div style="display:flex;align-items:baseline;gap:8px;min-width:0;flex:1;overflow:hidden">
            <span class="title" style="max-width:42%;flex-shrink:0">${esc(m.title)}</span>
            <span class="artist" style="max-width:26%;flex-shrink:0">— ${esc(m.artist)}</span>
            ${showLyrics ? `<span class="lyric" style="margin:0;flex:1;min-width:0">${data.currentLyric ? "· " + esc(data.currentLyric) : "&nbsp;"}</span>` : ""}
          </div>
          ${showTime ? `<span class="times" style="margin:0;flex-shrink:0">${fmt(m.positionMs)}</span>` : ""}
        `;
      } else {
        w.innerHTML = `
          ${coverHtml}
          <div class="meta">
            <div class="title-row">${eqHtml}<div class="title">${esc(m.title)}</div></div>
            <div class="artist">${artistLine}</div>
            ${showLyrics && layout !== "compact" ? `<div class="lyric">${lyricText}</div>` : ""}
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
<title>Glint DeskThing</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; user-select: none; -webkit-tap-highlight-color: transparent; }
  html, body {
    width: 100%; height: 100%; overflow: hidden;
    background: #0b0c10; color: #fff;
    font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
  }
  .bg {
    position: fixed; inset: -40px; background-size: cover; background-position: center;
    filter: blur(48px) saturate(160%); opacity: 0.42; transition: background-image 600ms ease, opacity 300ms ease;
  }
  .vignette { position: fixed; inset: 0; background: linear-gradient(120deg, rgba(10,10,14,0.72), rgba(10,10,14,0.9)); transition: background 300ms ease; }
  .stage {
    position: relative; z-index: 2; width: 100%; height: 100%;
    display: flex; align-items: center; justify-content: center; padding: 20px;
  }
  .shell {
    width: 100%; max-width: 860px;
    display: grid; grid-template-columns: 290px 1fr; gap: 28px;
    align-items: center; padding: 14px 18px;
    border-radius: 26px; transition: background 260ms ease, border-color 260ms ease, box-shadow 260ms ease, border-radius 260ms ease;
  }
  .art {
    position: relative; width: 290px; height: 290px; border-radius: 26px; overflow: hidden;
    background: rgba(255,255,255,0.08); box-shadow: 0 20px 50px rgba(0,0,0,0.6);
    border: 1px solid rgba(255,255,255,0.16);
    display: flex; align-items: center; justify-content: center; font-size: 64px;
    transition: border-radius 300ms ease;
  }
  .art.vinyl {
    border-radius: 999px; border: 12px solid #101014;
    box-shadow: 0 20px 50px rgba(0,0,0,0.7), 0 0 0 2px rgba(255,255,255,0.18);
    animation: spin 14s linear infinite;
  }
  .art.vinyl.paused { animation-play-state: paused; }
  .art.vinyl::after {
    content: ""; position: absolute; inset: 0; border-radius: 999px; pointer-events: none;
    background-image: repeating-radial-gradient(circle at center, transparent 0 2.5px, rgba(0,0,0,0.25) 2.5px, rgba(255,255,255,0.07) 3.5px);
  }
  .art .spindle {
    display: none; position: absolute; width: 28px; height: 28px; border-radius: 999px;
    background: #0b0c10; border: 3px solid rgba(255,255,255,0.3); z-index: 2;
  }
  .art.vinyl .spindle { display: block; }
  @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
  .art img { width: 100%; height: 100%; object-fit: cover; }
  .right { display: flex; flex-direction: column; gap: 13px; min-width: 0; }
  .badge { font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--accent, #1db954); font-weight: 700; }
  .title { font-size: 34px; font-weight: 800; line-height: 1.1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .artist { font-size: 20px; color: rgba(255,255,255,0.75); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lyric {
    margin-top: 2px; padding: 10px 16px; border-radius: 16px; min-height: 44px;
    background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.14);
    font-size: 18px; font-weight: 600; color: #fff;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .bar-wrap { padding: 6px 0; cursor: pointer; }
  .bar { height: 8px; width: 100%; background: rgba(255,255,255,0.16); border-radius: 999px; overflow: hidden; }
  .fill { height: 100%; width: 0%; background: var(--accent, #1db954); transition: width 400ms linear; }
  .times { display: flex; justify-content: space-between; font-size: 11px; font-variant-numeric: tabular-nums; color: rgba(255,255,255,0.6); margin-top: 4px; }
  .controls { display: flex; align-items: center; gap: 18px; margin-top: 4px; }
  button.ctrl {
    border: 1px solid rgba(255,255,255,0.16); cursor: pointer; color: #fff;
    background: rgba(255,255,255,0.12);
    width: 60px; height: 60px; border-radius: 999px; font-size: 21px;
    display: flex; align-items: center; justify-content: center;
    transition: transform 120ms ease, background 150ms ease, border-radius 240ms ease;
  }
  button.ctrl:active { transform: scale(0.92); }
  button.ctrl.play { width: 74px; height: 74px; background: var(--accent, #1db954); color: #0a0a0e; font-size: 25px; font-weight: 800; border: 0; }

  /* Floating Theme Picker */
  .theme-trigger {
    position: fixed; top: 14px; right: 14px; z-index: 20;
    border: 1px solid rgba(255,255,255,0.18); background: rgba(16,18,24,0.72); color: #fff;
    backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
    padding: 7px 13px; border-radius: 999px; font-size: 12px; font-weight: 600; cursor: pointer;
  }
  .theme-menu {
    position: fixed; top: 54px; right: 14px; z-index: 30; width: 290px;
    background: rgba(16,18,24,0.94); border: 1px solid rgba(255,255,255,0.16);
    border-radius: 20px; padding: 14px; box-shadow: 0 20px 50px rgba(0,0,0,0.65);
    backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px);
    display: none; flex-direction: column; gap: 10px;
  }
  .theme-menu.open { display: flex; }
  .menu-label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.08em; color: rgba(255,255,255,0.55); font-weight: 700; }
  .theme-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; }
  .chip {
    border: 1px solid rgba(255,255,255,0.14); background: rgba(255,255,255,0.06); color: rgba(255,255,255,0.85);
    padding: 7px 10px; border-radius: 10px; font-size: 12px; font-weight: 600; cursor: pointer; text-align: left;
  }
  .chip.active { border-color: var(--accent, #1db954); background: rgba(29,185,84,0.18); color: #fff; }

  /* Themes (Classic is default; all 9 Glint themes selectable) */
  body[data-theme="glass"] .shell {
    background: linear-gradient(135deg, rgba(255,255,255,0.12), rgba(255,255,255,0.04));
    border: 1px solid rgba(255,255,255,0.18); padding: 26px 30px;
    box-shadow: 0 20px 54px rgba(0,0,0,0.48), inset 0 1px 0 rgba(255,255,255,0.22);
    backdrop-filter: blur(22px); -webkit-backdrop-filter: blur(22px);
  }
  body[data-theme="material"] .shell {
    background: rgba(24,30,26,0.92); border: 1px solid rgba(255,255,255,0.12);
    border-radius: 32px; padding: 26px 30px; box-shadow: 0 16px 40px rgba(0,0,0,0.45);
  }
  body[data-theme="material"] button.ctrl.play { border-radius: 22px; }
  body[data-theme="liquid"] .shell {
    background: linear-gradient(145deg, rgba(255,255,255,0.24), rgba(255,255,255,0.08) 55%, rgba(255,255,255,0.15));
    border: 1px solid rgba(255,255,255,0.38); border-radius: 34px; padding: 26px 30px;
    box-shadow: 0 20px 56px rgba(0,0,0,0.38), inset 0 1.5px 1px rgba(255,255,255,0.58);
    backdrop-filter: blur(24px) saturate(180%); -webkit-backdrop-filter: blur(24px) saturate(180%);
  }
  body[data-theme="hardware"] { background: #141517; }
  body[data-theme="hardware"] .bg { opacity: 0.14; }
  body[data-theme="hardware"] .shell {
    background: #1c1e21; border: 1px solid #343840; border-radius: 10px; padding: 26px 30px;
    box-shadow: 0 3px 0 rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.08);
  }
  body[data-theme="hardware"] .times, body[data-theme="hardware"] .badge { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  body[data-theme="brutalist"] { background: #101012; }
  body[data-theme="brutalist"] .bg { opacity: 0.12; }
  body[data-theme="brutalist"] .shell {
    background: #18181c; border: 3px solid #f4f1e6; border-radius: 10px; padding: 26px 30px;
    box-shadow: 8px 8px 0 var(--accent, #1db954);
  }
  body[data-theme="brutalist"] button.ctrl { border: 2px solid #f4f1e6; box-shadow: 3px 3px 0 #f4f1e6; }
  body[data-theme="neumorphic"] { background: #1b1f26; }
  body[data-theme="neumorphic"] .bg, body[data-theme="neumorphic"] .vignette { opacity: 0; }
  body[data-theme="neumorphic"] .shell {
    background: #1e222a; border: 1px solid rgba(255,255,255,0.04); border-radius: 30px; padding: 28px 32px;
    box-shadow: 12px 12px 28px rgba(8,10,14,0.75), -10px -10px 24px rgba(46,53,66,0.42);
  }
  body[data-theme="hifi"] { background: #0b0d10; }
  body[data-theme="hifi"] .bg { opacity: 0.18; }
  body[data-theme="hifi"] .shell {
    background: repeating-linear-gradient(0deg, rgba(255,255,255,0.02) 0 1px, transparent 1px 3px), linear-gradient(180deg, #171b22, #0d1015);
    border: 1px solid var(--accent, #1db954); border-radius: 8px; padding: 26px 30px;
    box-shadow: 0 14px 36px rgba(0,0,0,0.7), 0 0 24px rgba(29,185,84,0.16);
  }
  body[data-theme="hifi"] .times, body[data-theme="hifi"] .lyric { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  body[data-theme="swiss"] { background: #060607; }
  body[data-theme="swiss"] .bg { opacity: 0.1; }
  body[data-theme="swiss"] .shell {
    background: rgba(11,11,13,0.96); border: 1px solid #2b2b32; border-radius: 4px; padding: 26px 30px; box-shadow: none;
  }
  body[data-theme="swiss"] .art { border-radius: 4px; box-shadow: none; }
  body[data-theme="fluent"] { background: #202020; }
  body[data-theme="fluent"] .shell {
    background: rgba(43,43,43,0.86); border: 1px solid rgba(255,255,255,0.08);
    border-top-color: rgba(255,255,255,0.2); border-radius: 14px; padding: 26px 30px;
    box-shadow: 0 10px 28px rgba(0,0,0,0.34);
  }

  /* Responsive Mobile Portrait Layout */
  @media (max-width: 720px) {
    .stage { padding: 14px; overflow-y: auto; }
    .shell { grid-template-columns: 1fr; gap: 18px; text-align: center; padding: 20px !important; }
    .art { width: min(68vw, 250px); height: min(68vw, 250px); margin: 0 auto; }
    .title { font-size: 24px; }
    .artist { font-size: 16px; }
    .lyric { font-size: 15px; }
    .controls { justify-content: center; }
  }
</style>
</head>
<body data-theme="classic">
  <div id="bg" class="bg"></div>
  <div class="vignette"></div>

  <button id="themeBtn" class="theme-trigger" type="button">Theme: Classic</button>
  <div id="themeMenu" class="theme-menu">
    <div class="menu-label">Theme</div>
    <div id="themeGrid" class="theme-grid"></div>
    <div class="menu-label">Artwork</div>
    <button id="vinylToggle" class="chip" type="button">Spinning Vinyl: Off</button>
  </div>

  <div class="stage">
    <div class="shell">
      <div id="art" class="art">♪<span class="spindle"></span></div>
      <div class="right">
        <div id="source" class="badge">Glint DeskThing</div>
        <div id="title" class="title">Waiting for media...</div>
        <div id="artist" class="artist">Play a track on your PC</div>
        <div id="lyric" class="lyric" style="display:none"></div>
        <div id="barWrap" class="bar-wrap">
          <div class="bar"><div id="fill" class="fill"></div></div>
          <div class="times"><span id="posTime">0:00</span><span id="durTime">0:00</span></div>
        </div>
        <div class="controls">
          <button class="ctrl" onclick="send('previous')">⏮</button>
          <button id="playBtn" class="ctrl play" onclick="send('toggle_play')">▶</button>
          <button class="ctrl" onclick="send('next')">⏭</button>
        </div>
      </div>
    </div>
  </div>
<script>
  const THEMES = [
    { id: "classic", label: "Classic" },
    { id: "glass", label: "Glass" },
    { id: "material", label: "Material" },
    { id: "liquid", label: "Liquid" },
    { id: "hardware", label: "Hardware" },
    { id: "brutalist", label: "Brutalist" },
    { id: "neumorphic", label: "Soft UI" },
    { id: "hifi", label: "Hi-Fi" },
    { id: "swiss", label: "Swiss" },
    { id: "fluent", label: "Fluent" },
  ];
  const params = new URLSearchParams(location.search);
  let currentTheme = params.get("theme") || localStorage.getItem("glint_dt_theme") || "classic";
  let vinylMode = localStorage.getItem("glint_dt_vinyl") === "1";
  let lastDurationMs = 0;

  const themeBtn = document.getElementById("themeBtn");
  const themeMenu = document.getElementById("themeMenu");
  const themeGrid = document.getElementById("themeGrid");
  const vinylToggle = document.getElementById("vinylToggle");
  const artEl = document.getElementById("art");

  function applyTheme(id) {
    const found = THEMES.find((t) => t.id === id) || THEMES[0];
    currentTheme = found.id;
    document.body.dataset.theme = currentTheme;
    themeBtn.textContent = "Theme: " + found.label;
    localStorage.setItem("glint_dt_theme", currentTheme);
    renderThemeMenu();
  }

  function applyVinyl(on) {
    vinylMode = on;
    artEl.classList.toggle("vinyl", vinylMode);
    vinylToggle.textContent = "Spinning Vinyl: " + (vinylMode ? "On" : "Off");
    vinylToggle.classList.toggle("active", vinylMode);
    localStorage.setItem("glint_dt_vinyl", vinylMode ? "1" : "0");
  }

  function renderThemeMenu() {
    themeGrid.innerHTML = "";
    THEMES.forEach((t) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip" + (t.id === currentTheme ? " active" : "");
      btn.textContent = t.label;
      btn.onclick = () => { applyTheme(t.id); themeMenu.classList.remove("open"); };
      themeGrid.appendChild(btn);
    });
  }

  themeBtn.onclick = (e) => { e.stopPropagation(); themeMenu.classList.toggle("open"); };
  vinylToggle.onclick = () => applyVinyl(!vinylMode);
  document.addEventListener("click", (e) => {
    if (!themeMenu.contains(e.target) && e.target !== themeBtn) themeMenu.classList.remove("open");
  });

  applyTheme(currentTheme);
  applyVinyl(vinylMode);

  function fmt(ms) {
    const s = Math.max(0, Math.floor((ms || 0) / 1000));
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  }

  async function send(action, extra) {
    await fetch("/api/control", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.assign({ action }, extra || {}))
    });
    setTimeout(poll, 180);
  }

  document.getElementById("barWrap").onclick = (e) => {
    if (!lastDurationMs) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    send("seek", { positionMs: Math.round(ratio * lastDurationMs) });
  };

  window.addEventListener("wheel", (e) => {
    if (themeMenu.classList.contains("open")) return;
    if (e.deltaY > 0) send("next");
    else if (e.deltaY < 0) send("previous");
  }, { passive: true });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") send("toggle_play");
    if (e.key === "ArrowRight") send("next");
    if (e.key === "ArrowLeft") send("previous");
  });

  let lastCover = "";
  async function poll() {
    try {
      const res = await fetch("/api/state");
      // This device was removed, so show the page to pair it again
      if (res.status === 401) return location.reload();
      const data = await res.json();
      const m = data.media || {};
      document.documentElement.style.setProperty("--accent", data.accentHex || "#1db954");
      document.getElementById("source").textContent = m.sourceApp || "System Media";
      document.getElementById("title").textContent = m.title || "Waiting for media...";
      document.getElementById("artist").textContent = m.artist || "Play a track on your PC";
      document.getElementById("playBtn").textContent = m.isPlaying ? "⏸" : "▶";
      artEl.classList.toggle("paused", !m.isPlaying);
      if (m.coverDataUrl && m.coverDataUrl !== lastCover) {
        lastCover = m.coverDataUrl;
        artEl.innerHTML = `<img src="${m.coverDataUrl}" /><span class="spindle"></span>`;
        document.getElementById("bg").style.backgroundImage = `url(${m.coverDataUrl})`;
      }
      const lyricEl = document.getElementById("lyric");
      if (data.currentLyric) {
        lyricEl.style.display = "block";
        lyricEl.textContent = data.currentLyric;
      } else {
        lyricEl.style.display = "none";
      }
      lastDurationMs = m.durationMs || 0;
      const pct = lastDurationMs > 0 ? Math.min(100, (m.positionMs / lastDurationMs) * 100) : 0;
      document.getElementById("fill").style.width = pct + "%";
      document.getElementById("posTime").textContent = fmt(m.positionMs);
      document.getElementById("durTime").textContent = fmt(lastDurationMs);
    } catch {}
  }
  poll();
  setInterval(poll, 550);
</script>
</body>
</html>"##;

fn write_response(stream: &mut TcpStream, status: &str, content_type: &str, body: &str) {
    write_bytes_response(stream, status, content_type, "", body.as_bytes());
}

/// `headers` are extra lines, each with its line ending.
fn write_bytes_response(stream: &mut TcpStream, status: &str, content_type: &str, headers: &str, body: &[u8]) {
    let header = format!(
        "HTTP/1.1 {}\r\nContent-Type: {}\r\nCache-Control: no-store\r\n{}Content-Length: {}\r\nConnection: close\r\n\r\n",
        status,
        content_type,
        headers,
        body.len()
    );
    let _ = stream.write_all(header.as_bytes());
    let _ = stream.write_all(body);
    let _ = stream.flush();
}

fn guess_mime(path: &str) -> &'static str {
    if path.ends_with(".html") {
        "text/html; charset=utf-8"
    } else if path.ends_with(".js") || path.ends_with(".mjs") {
        "application/javascript; charset=utf-8"
    } else if path.ends_with(".css") {
        "text/css; charset=utf-8"
    } else if path.ends_with(".svg") {
        "image/svg+xml"
    } else if path.ends_with(".png") {
        "image/png"
    } else if path.ends_with(".ico") {
        "image/x-icon"
    } else if path.ends_with(".json") {
        "application/json; charset=utf-8"
    } else if path.ends_with(".woff2") {
        "font/woff2"
    } else {
        "application/octet-stream"
    }
}

fn resolve_frontend_asset(app: &AppHandle, req_path: &str) -> Option<(Vec<u8>, String)> {
    let clean = req_path.trim_start_matches('/');
    let rel = if clean.is_empty() { "index.html" } else { clean };
    if rel.contains("..") {
        return None;
    }

    // 1. Production builds: read directly from Tauri's embedded frontendDist assets
    if let Some(asset) = app.asset_resolver().get(rel.to_string()) {
        return Some((asset.bytes, asset.mime_type));
    }

    // 2. Dev builds: fall back to the built ../dist directory on disk if present
    for base in [PathBuf::from("../dist"), PathBuf::from("dist")] {
        let candidate = base.join(rel);
        if candidate.is_file() {
            if let Ok(bytes) = std::fs::read(&candidate) {
                return Some((bytes, guess_mime(rel).to_string()));
            }
        }
    }
    None
}

fn resolve_deskthing_asset(app: &AppHandle, req_subpath: &str) -> Option<(Vec<u8>, String)> {
    let clean = req_subpath.trim_start_matches('/');
    let rel = if clean.is_empty() { "index.html" } else { clean };
    if rel.contains("..") {
        return None;
    }

    // 1. Production builds: check embedded deskthing/ bundle if included in frontendDist
    if let Some(asset) = app.asset_resolver().get(format!("deskthing/{rel}")) {
        return Some((asset.bytes, asset.mime_type));
    }

    // 2. Local / dev builds: serve the exact built deskthing-app/dist bundle
    for base in [
        PathBuf::from("../deskthing-app/dist"),
        PathBuf::from("deskthing-app/dist"),
    ] {
        let candidate = base.join(rel);
        if candidate.is_file() {
            if let Ok(bytes) = std::fs::read(&candidate) {
                return Some((bytes, guess_mime(rel).to_string()));
            }
        }
    }
    None
}

/// The name in a `Host` header, without the port.
fn host_name(host: &str) -> &str {
    if host.starts_with('[') {
        return host.split_inclusive(']').next().unwrap_or(host);
    }
    host.split(':').next().unwrap_or(host)
}

/// Whether a request may use the API. Websites can make a browser send requests here, so only Glint's own pages
/// and programs outside a browser, which send no origin, are let in.
fn is_trusted(host: &str, origin: Option<&str>) -> bool {
    let name = host_name(host);
    // A website can point its own domain at this computer, so only names that can't be bought are accepted
    let private_name = name.starts_with('[')
        || name.parse::<std::net::Ipv4Addr>().is_ok()
        || (!name.is_empty() && !name.contains('.'))
        || [".local", ".lan", ".home", ".internal", ".home.arpa", ".localdomain"].iter().any(|s| name.ends_with(s));
    private_name && origin.is_none_or(|o| o.strip_prefix("http://") == Some(host))
}

const PAIR_HTML: &str = include_str!("pair.html");
const DEVICE_COOKIE: &str = "glint_device";

/// A year. Each visit starts it again.
fn device_cookie(token: &str) -> String {
    format!("Set-Cookie: {DEVICE_COOKIE}={token}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax\r\n")
}

fn is_page(path: &str) -> bool {
    matches!(path, "/" | "/index.html" | "/obs" | "/deskthing" | "/deskthing/" | "/deskthing/index.html")
}

/// Programs on this computer, like OBS and DeskThing, don't have to pair. The addresses come from the connection
/// itself, and another device can't hold one with this computer's own address.
#[cfg(desktop)]
fn is_this_computer(stream: &TcpStream) -> bool {
    let Ok(from) = stream.peer_addr() else {
        return false;
    };
    let from = from.ip().to_canonical();
    from.is_loopback() || stream.local_addr().is_ok_and(|to| to.ip().to_canonical() == from)
}

#[cfg(desktop)]
struct Server {
    overlay: Arc<RwLock<OverlayState>>,
    pairing: SharedPairing,
    control: Box<dyn Fn(ControlRequest) -> Result<(), String> + Send + Sync>,
    /// A file of the web player, or of the DeskThing one when the first value is true.
    asset: Box<dyn Fn(bool, &str) -> Option<(Vec<u8>, String)> + Send + Sync>,
    is_this_computer: fn(&TcpStream) -> bool,
}

#[cfg(desktop)]
fn handle_connection(mut stream: TcpStream, server: &Server) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
    let mut reader = BufReader::new((&stream).take(128 * 1024));

    let mut request_line = String::new();
    if reader.read_line(&mut request_line).is_err() || request_line.is_empty() {
        return;
    }

    let mut content_length: usize = 0;
    let mut host = String::new();
    let mut origin = None;
    let mut agent = String::new();
    let mut tokens = Vec::new();
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line).is_err() || line == "\r\n" || line.is_empty() {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            let (k, v) = (k.trim(), v.trim());
            if k.eq_ignore_ascii_case("content-length") {
                content_length = v.parse().unwrap_or(0).min(65536);
            } else if k.eq_ignore_ascii_case("host") {
                host = v.to_ascii_lowercase();
            } else if k.eq_ignore_ascii_case("origin") {
                origin = Some(v.to_ascii_lowercase());
            } else if k.eq_ignore_ascii_case("user-agent") {
                agent = v.to_string();
            } else if k.eq_ignore_ascii_case("cookie") {
                let cookies = v.split(';').filter_map(|c| c.trim().split_once('='));
                tokens.extend(cookies.filter(|(name, _)| *name == DEVICE_COOKIE).map(|(_, token)| token.to_string()));
            }
        }
    }
    // Read before any answer, since closing with something unread can lose the answer
    let mut body = vec![0u8; content_length];
    let _ = reader.read_exact(&mut body);

    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("GET");
    let raw_path = parts.next().unwrap_or("/");
    let path = raw_path.split('?').next().unwrap_or("/");

    if path.starts_with("/api/") && !is_trusted(&host, origin.as_deref()) {
        write_response(&mut stream, "403 Forbidden", "text/plain; charset=utf-8", "Open Glint by its IP address");
        return;
    }

    let token = tokens.into_iter().find(|t| server.pairing.is_paired(t));
    let is_allowed = token.is_some() || (server.is_this_computer)(&stream) || server.pairing.allows_all();

    if (method, path) == ("POST", "/api/pair") {
        let request = serde_json::from_slice::<PairRequest>(&body).unwrap_or_default();
        let from = stream.peer_addr().map(|a| a.ip().to_canonical());
        let result = match (is_allowed, from) {
            // Nothing to do, so this keeps the code for another device
            (true, _) => Ok(None),
            (_, Ok(from)) => server.pairing.pair(&request, from, &agent, Instant::now()).map(Some),
            _ => return,
        };
        let (status, headers, body) = match result {
            Ok(token) => ("200 OK", token.map(|t| device_cookie(&t)).unwrap_or_default(), r#"{"ok":true}"#),
            Err(Refused::Wrong) => ("403 Forbidden", String::new(), r#"{"ok":false,"error":"Wrong or expired code"}"#),
            Err(Refused::TooManyTries) => ("429 Too Many Requests", String::new(), r#"{"ok":false,"error":"Too many wrong codes"}"#),
            Err(Refused::NotSaved) => ("500 Internal Server Error", String::new(), r#"{"ok":false,"error":"Couldn't save this device"}"#),
        };
        write_bytes_response(&mut stream, status, "application/json", &headers, body.as_bytes());
        return;
    }

    if !is_allowed {
        if method == "GET" && is_page(path) {
            write_response(&mut stream, "401 Unauthorized", "text/html; charset=utf-8", PAIR_HTML);
        } else {
            write_response(&mut stream, "401 Unauthorized", "application/json", r#"{"ok":false,"error":"Pair this device first"}"#);
        }
        return;
    }
    let cookie = token.filter(|_| is_page(path)).map(|t| device_cookie(&t)).unwrap_or_default();

    match (method, path) {
        ("GET", "/api/state") => {
            let json = server
                .overlay
                .read()
                .ok()
                .and_then(|s| serde_json::to_string(&*s).ok())
                .unwrap_or_else(|| "{}".to_string());
            write_response(&mut stream, "200 OK", "application/json", &json);
        }
        ("GET", "/api/lyrics") => {
            let json = server.overlay.read().map_or_else(|_| "null".into(), |s| s.lyrics.to_string());
            write_response(&mut stream, "200 OK", "application/json", &json);
        }
        ("POST", "/api/control") => {
            let result = serde_json::from_slice::<ControlRequest>(&body)
                .map_err(|e| e.to_string())
                .and_then(|cmd| (server.control)(cmd));
            match result {
                Ok(()) => write_response(&mut stream, "200 OK", "application/json", r#"{"ok":true}"#),
                Err(e) => {
                    let body = serde_json::json!({ "ok": false, "error": e }).to_string();
                    write_response(&mut stream, "400 Bad Request", "application/json", &body);
                }
            }
        }
        ("GET", "/obs") => {
            write_bytes_response(&mut stream, "200 OK", "text/html; charset=utf-8", &cookie, OBS_HTML.as_bytes());
        }
        ("GET", "/deskthing") => {
            // Redirect to /deskthing/ so relative ./assets/... URLs inside deskthing-app/dist/index.html resolve cleanly
            let redirect = "HTTP/1.1 302 Found\r\nLocation: /deskthing/\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
            let _ = stream.write_all(redirect.as_bytes());
            let _ = stream.flush();
        }
        ("GET", "/" | "/deskthing/") => {
            if let Some((bytes, mime)) = (server.asset)(path != "/", "index.html") {
                write_bytes_response(&mut stream, "200 OK", &mime, &cookie, &bytes);
            } else {
                write_bytes_response(&mut stream, "200 OK", "text/html; charset=utf-8", &cookie, DESKTHING_HTML.as_bytes());
            }
        }
        ("GET", other) => {
            let deskthing = other.strip_prefix("/deskthing/");
            if let Some((bytes, mime)) = (server.asset)(deskthing.is_some(), deskthing.unwrap_or(other)) {
                write_bytes_response(&mut stream, "200 OK", &mime, &cookie, &bytes);
            } else {
                write_response(&mut stream, "404 Not Found", "text/plain; charset=utf-8", "Not Found");
            }
        }
        _ => {
            write_response(&mut stream, "404 Not Found", "text/plain; charset=utf-8", "Not Found");
        }
    }
}

#[cfg(desktop)]
fn serve(listener: TcpListener, server: Server) {
    let server = Arc::new(server);
    for stream in listener.incoming().flatten() {
        let server = Arc::clone(&server);
        std::thread::spawn(move || handle_connection(stream, &server));
    }
}

#[cfg(desktop)]
pub fn start_companion_server(app: AppHandle, overlay: Arc<RwLock<OverlayState>>, pairing: SharedPairing) {
    std::thread::spawn(move || {
        // Bind on all interfaces so phones, tablets, and Car Thing on the LAN can connect
        let addr = format!("0.0.0.0:{}", COMPANION_SERVER_PORT);
        let listener = TcpListener::bind(&addr)
            .or_else(|_| TcpListener::bind(format!("127.0.0.1:{}", COMPANION_SERVER_PORT)));
        let Ok(listener) = listener else {
            return;
        };
        let assets = app.clone();
        serve(listener, Server {
            overlay,
            pairing,
            control: Box::new(move |cmd| control_playback(&app, cmd)),
            asset: Box::new(move |deskthing, path| {
                if deskthing { resolve_deskthing_asset(&assets, path) } else { resolve_frontend_asset(&assets, path) }
            }),
            is_this_computer,
        });
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pairing::tests::TestPairing;
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct TestServer {
        port: u16,
        pairing: TestPairing,
        controls: Arc<AtomicUsize>,
    }

    /// A real server on a free port. Tests can only connect from this computer, so `network` treats them as another device.
    fn start(name: &str, network: bool) -> TestServer {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let pairing = TestPairing::new(name);
        let controls = Arc::new(AtomicUsize::new(0));
        let mut overlay = OverlayState::default();
        overlay.media.title = "Secret song".into();
        overlay.set_lyrics(serde_json::json!({ "title": "Secret song" }));
        let server = Server {
            overlay: Arc::new(RwLock::new(overlay)),
            pairing: Arc::clone(&pairing.0),
            control: Box::new({
                let controls = Arc::clone(&controls);
                move |_| {
                    controls.fetch_add(1, Ordering::SeqCst);
                    Ok(())
                }
            }),
            asset: Box::new(|_, path| Some((format!("file {path}").into_bytes(), "text/plain".into()))),
            is_this_computer: if network { |_| false } else { is_this_computer },
        };
        std::thread::spawn(move || serve(listener, server));
        TestServer { port, pairing, controls }
    }

    impl TestServer {
        /// Returns the whole answer as text.
        fn ask(&self, method: &str, path: &str, headers: &str, body: &str) -> String {
            let mut stream = TcpStream::connect(("127.0.0.1", self.port)).unwrap();
            let host = format!("127.0.0.1:{}", self.port);
            write!(stream, "{method} {path} HTTP/1.1\r\nHost: {host}\r\n{headers}Content-Length: {}\r\n\r\n{body}", body.len()).unwrap();
            let mut answer = String::new();
            stream.read_to_string(&mut answer).unwrap();
            answer
        }
        fn get(&self, path: &str, headers: &str) -> String {
            self.ask("GET", path, headers, "")
        }
        fn control(&self, headers: &str) -> String {
            self.ask("POST", "/api/control", headers, r#"{"action":"next"}"#)
        }
        fn pair(&self, body: serde_json::Value) -> String {
            self.ask("POST", "/api/pair", "", &body.to_string())
        }
    }

    fn cookie_from(answer: &str) -> String {
        let line = answer.lines().find(|l| l.starts_with("Set-Cookie: ")).expect("a cookie");
        assert!(line.contains("; HttpOnly") && line.contains("; SameSite=Lax"));
        format!("Cookie: other=1; {}\r\n", line["Set-Cookie: ".len()..].split(';').next().unwrap())
    }

    #[test]
    fn unpaired_devices_only_get_the_pairing_page() {
        let server = start("http-unpaired", true);
        for path in ["/", "/index.html", "/obs?layout=vinyl", "/deskthing", "/deskthing/", "/?mode=obs"] {
            let answer = server.get(path, "");
            assert!(answer.starts_with("HTTP/1.1 401 ") && answer.contains("Pair this device with Glint"), "{path}");
        }
        for path in ["/api/state", "/api/lyrics", "/api/other", "/assets/index.js", "/deskthing/assets/index.js", "//", "/obs/"] {
            for headers in ["", "Cookie: glint_device=\r\n", "Cookie: glint_device=nope\r\n", "X-Forwarded-For: 127.0.0.1\r\n"] {
                let answer = server.get(path, headers);
                assert!(answer.starts_with("HTTP/1.1 401 "), "{path}");
                assert!(!answer.contains("Secret song") && !answer.contains("file "), "{path}");
            }
        }
        assert!(server.control("").starts_with("HTTP/1.1 401 "));
        assert_eq!(server.controls.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn a_device_pairs_and_can_be_removed() {
        let server = start("http-paired", true);
        let link = server.pairing.0.new_link(Instant::now()).unwrap();
        let answer = server.pair(serde_json::json!({ "link": link }));
        assert!(answer.starts_with("HTTP/1.1 200 "));
        let cookie = cookie_from(&answer);

        assert!(server.get("/api/state", &cookie).contains("Secret song"));
        assert!(server.get("/api/lyrics", &cookie).contains("Secret song"));
        assert!(server.get("/assets/index.js", &cookie).contains("file /assets/index.js"));
        assert!(server.get("/deskthing/assets/a.js", &cookie).ends_with("file assets/a.js"));
        assert!(server.control(&cookie).starts_with("HTTP/1.1 200 "));
        assert_eq!(server.controls.load(Ordering::SeqCst), 1);
        // Opening a page starts the cookie's year again
        assert_eq!(cookie_from(&server.get("/", &cookie)), cookie);
        assert!(server.get("/obs", &cookie).contains("Glint OBS Overlay"));
        // Websites are still kept out
        assert!(server.control(&format!("{cookie}Origin: http://example.com\r\n")).starts_with("HTTP/1.1 403 "));

        assert!(server.pair(serde_json::json!({ "link": link })).starts_with("HTTP/1.1 403 "));
        server.pairing.0.remove(None).unwrap();
        assert!(server.get("/api/state", &cookie).starts_with("HTTP/1.1 401 "));
        assert!(server.control(&cookie).starts_with("HTTP/1.1 401 "));
        assert_eq!(server.controls.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn wrong_codes_are_limited_over_http() {
        let server = start("http-guess", true);
        server.pairing.0.info(Instant::now()).unwrap();
        let statuses: Vec<_> = (0..7)
            .map(|_| server.pair(serde_json::json!({ "code": "12345" }))["HTTP/1.1 ".len()..][..3].to_string())
            .collect();
        assert_eq!(statuses, ["403", "403", "403", "403", "403", "429", "429"]);
        assert!(server.ask("POST", "/api/pair", "", "not json").starts_with("HTTP/1.1 429 "));
        // The link still works
        let link = server.pairing.0.new_link(Instant::now()).unwrap();
        assert!(server.pair(serde_json::json!({ "link": link })).starts_with("HTTP/1.1 200 "));
    }

    #[test]
    fn this_computer_and_everyone_allowed_need_no_pairing() {
        let local = start("http-local", false);
        assert!(local.get("/api/state", "").contains("Secret song"));
        assert!(local.get("/obs", "").contains("Glint OBS Overlay"));
        assert!(local.get("/deskthing", "").starts_with("HTTP/1.1 302 "));
        assert!(local.control("").starts_with("HTTP/1.1 200 "));

        let server = start("http-all", true);
        server.pairing.0.set_allow_all(true).unwrap();
        assert!(server.get("/api/state", "").contains("Secret song"));
        server.pairing.0.set_allow_all(false).unwrap();
        assert!(server.get("/api/state", "").starts_with("HTTP/1.1 401 "));
    }

    #[test]
    fn says_when_lyrics_change() {
        let mut state = OverlayState::default();
        state.set_lyrics(serde_json::json!({ "title": "A" }));
        let first = state.lyrics_version;
        state.set_lyrics(serde_json::json!({ "title": "A" }));
        assert_eq!(state.lyrics_version, first);
        state.set_lyrics(serde_json::json!({ "title": "B" }));
        assert!(state.lyrics_version > first);
        // They're only sent when they're asked for
        let sent = serde_json::to_value(&state).unwrap();
        assert!(sent.get("lyrics").is_none() && sent["lyricsVersion"].is_u64());
    }

    #[test]
    fn lets_in_glints_pages_and_other_programs() {
        for host in ["127.0.0.1:4190", "192.168.1.20:4190", "localhost:4190", "my-pc:4190", "my-pc.local:4190", "[::1]:4190"] {
            assert!(is_trusted(host, None), "{host}");
            assert!(is_trusted(host, Some(&format!("http://{host}"))), "{host}");
        }
    }

    #[test]
    fn keeps_websites_out() {
        let host = "127.0.0.1:4190";
        for origin in ["https://example.com", "http://example.com:4190", "null", "http://127.0.0.1:8080", "https://127.0.0.1:4190"] {
            assert!(!is_trusted(host, Some(origin)), "{origin}");
        }
        // A website whose own domain points at this computer
        assert!(!is_trusted("example.com:4190", Some("http://example.com:4190")));
        assert!(!is_trusted("example.com:4190", None));
        assert!(!is_trusted("127.0.0.1.example.com:4190", None));
        assert!(!is_trusted("", None));
    }
}
