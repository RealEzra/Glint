import { convertFileSrc, invoke } from "@/lib/ipc";
import { demoSongUrl } from "@/lib/demo/demoSound";
import { measuredGain } from "@/lib/local/measured";
import { playThrough } from "@/lib/local/outlets";
import type { ReplayGain } from "@/lib/local/replayGain";
import type { LocalTrack } from "@/lib/local/types";
import { isDemoMode } from "@/lib/runtime";
import { prepareServerSong, type ServerError, toServerError } from "@/lib/server/request";
import { readServerPath, type ServerSongId } from "@/lib/server/serverSong";

/** A cover larger than this isn't worth the wait. */
const MAX_TAG_BYTES = 20_000_000;

/** How long the tags at the start of an MP3 or FLAC file are, as far as `start` shows it. */
export function tagBytes(start: Uint8Array): number {
  const begins = (text: string) => start.length >= 10 && [...text].every((letter, i) => start[i] === letter.charCodeAt(0));
  // Only 7 bits of each byte count
  if (begins("ID3")) return 10 + start.subarray(6, 10).reduce((sum, byte) => sum * 128 + (byte & 0x7f), 0);
  if (!begins("fLaC")) return 0;
  let at = 4;
  for (let last = false; !last && at + 4 <= start.length; ) {
    last = start[at] >= 0x80;
    at += 4 + start[at + 1] * 65_536 + start[at + 2] * 256 + start[at + 3];
  }
  return at;
}

interface DeckEvents {
  onChange: (deck: Deck) => void;
  onEnd: (deck: Deck) => void;
  /** The song can't be played. */
  onFail: (deck: Deck) => void;
}

/** Plays one file, or one song from a music server. The player has two, so the next song can be ready before this one ends. */
export class Deck {
  /** Before the first click, browsers only play muted videos. The web demo opens with a song, so there it's one of those. */
  readonly audio: HTMLMediaElement = isDemoMode() ? document.createElement("video") : new Audio();
  track: LocalTrack | null = null;
  gain: ReplayGain | null = null;
  /** Part of the volume while songs blend, from 0 to 1. */
  fade = 1;
  /** How loud it would be without `fade`. */
  level = 1;
  /** Part of the speed while songs blend. 1 is the normal speed. */
  rate = 1;
  /** The pitch follows the speed, like on a record. */
  bends = false;
  failed = false;
  /** It played, and then couldn't go on although the whole file is there. */
  damaged = false;
  /** Why the music server can't play anything right now. The song can be opened again later. */
  blocked: ServerError | null = null;
  /** Reads whole files first, for webviews that can't stream them. */
  readsWhole = false;
  private events: DeckEvents;
  private opened = false;
  private wantsPlay = false;
  private triedWhole = false;
  private played = false;
  /** Where the song is read from. */
  private url = "";
  /** The same song converted by the music server, until that was tried. */
  private mp3Url: string | null = null;
  /** Where to go on, in seconds, after the song broke off. */
  private stoppedAt = 0;
  private blobUrl: string | null = null;
  /** Goes up with each new song, so slow answers for an earlier one are ignored. */
  private turn = 0;

  constructor(events: DeckEvents) {
    this.events = events;
    this.audio.preload = "auto";
    playThrough(this.audio);
    for (const event of ["play", "pause", "timeupdate", "seeked", "durationchange"]) {
      this.audio.addEventListener(event, () => this.opened && events.onChange(this));
    }
    this.audio.addEventListener("timeupdate", () => {
      // Some webviews forget the position once loading fails
      if (!this.opened || this.audio.currentTime <= 0) return;
      this.stoppedAt = this.audio.currentTime;
      if (!this.audio.paused && this.audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) this.played = true;
    });
    this.audio.addEventListener("ended", () => this.opened && events.onEnd(this));
    this.audio.addEventListener("error", () => this.opened && void this.handleError());
  }

  get positionMs(): number {
    // While it opens, the song is where it will go on
    if (this.blocked || (this.track && !this.opened)) return this.stoppedAt * 1000;
    return this.opened ? this.audio.currentTime * 1000 : 0;
  }

  get durationMs(): number {
    const { duration } = this.audio;
    return this.opened && Number.isFinite(duration) && duration > 0 ? duration * 1000 : this.track?.durationMs ?? 0;
  }

  /** Enough has loaded to start without a pause. */
  get ready(): boolean {
    return this.opened && !this.failed && this.audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA;
  }

  /** Opens a song. It only plays after `play()`. */
  async open(track: LocalTrack, atSeconds = 0) {
    this.close();
    this.track = track;
    this.stoppedAt = atSeconds;
    const turn = this.turn;
    const onServer = readServerPath(track.path);
    if (isDemoMode()) {
      const url = await demoSongUrl(track).catch(() => null);
      if (turn !== this.turn) return void (url && URL.revokeObjectURL(url));
      if (!url) return this.fail();
      this.url = this.blobUrl = url;
      return this.start(url);
    }
    if (onServer) {
      if (!(await this.prepare(onServer))) return;
    } else {
      this.url = convertFileSrc(track.path);
      let gain: ReplayGain | null = null;
      try {
        gain = await invoke<ReplayGain | null>("prepare_local_track", { path: track.path });
      } catch {
        // The load error reports it
      }
      if (turn !== this.turn) return;
      this.gain = gain?.song != null || gain?.album != null ? gain : measuredGain(track);
    }
    if (!this.readsWhole) this.start(this.url);
    else if (!(await this.openWhole(this.stoppedAt))) await this.tryMp3();
  }

  /** Asks the music server for the song first. False when it can't be opened. */
  private async prepare(song: ServerSongId): Promise<boolean> {
    const { turn } = this;
    try {
      const found = await prepareServerSong(song, (type) => this.audio.canPlayType(type) !== "");
      if (turn !== this.turn) return false;
      this.url = found.url;
      this.mp3Url = found.mp3Url;
      this.gain = found.gain;
      return true;
    } catch (err) {
      if (turn !== this.turn) return false;
      const error = toServerError(err);
      if (error.blocksAll) this.blocked = error;
      this.fail();
      return false;
    }
  }

  /** Opens the same song again at the same place, after something about the audio element changed. */
  reopen() {
    if (!this.track) return;
    const { wantsPlay } = this;
    void this.open(this.track, this.positionMs / 1000);
    this.wantsPlay = wantsPlay;
  }

  seek(seconds: number) {
    this.stoppedAt = seconds;
    if (this.opened) this.audio.currentTime = seconds;
  }

  play() {
    this.wantsPlay = true;
    // Load failures arrive through the "error" event
    if (this.opened) this.audio.play().catch(() => {});
  }

  pause() {
    this.wantsPlay = false;
    this.audio.pause();
  }

  /** Stops and lets go of the file. */
  close() {
    this.turn++;
    this.pause();
    if (this.opened) {
      this.opened = false;
      this.audio.removeAttribute("src");
      this.audio.load();
    }
    this.releaseBlob();
    this.track = null;
    this.gain = null;
    this.fade = 1;
    this.rate = 1;
    this.bends = false;
    this.failed = false;
    this.damaged = false;
    this.blocked = null;
    this.triedWhole = false;
    this.played = false;
    this.mp3Url = null;
  }

  /** The first part of the file, to look into it, with `bytes` of sound. Null when it can't be read. */
  async readStart(bytes: number): Promise<ArrayBuffer | null> {
    try {
      const res = await fetch(this.url);
      const reader = res.ok ? res.body?.getReader() : null;
      if (!reader) return null;
      const parts: Uint8Array<ArrayBuffer>[] = [];
      for (let size = 0, tags = 0; size < bytes + tags; ) {
        const { done, value } = await reader.read();
        if (done) break;
        // A large cover can come before the sound
        if (size === 0) tags = Math.min(MAX_TAG_BYTES, tagBytes(value));
        parts.push(value);
        size += value.length;
      }
      void reader.cancel().catch(() => {});
      return await new Blob(parts).arrayBuffer();
    } catch {
      return null;
    }
  }

  /** From `stoppedAt` on, which may have moved while the file was opening. */
  private start(src: string) {
    const { turn, stoppedAt } = this;
    this.audio.src = src;
    this.opened = true;
    if (stoppedAt > 0) {
      this.audio.currentTime = stoppedAt;
      // Some webviews forget that until they know how long the song is
      this.audio.addEventListener("loadedmetadata", () => {
        if (turn === this.turn && this.audio.currentTime < 0.5 && this.stoppedAt === stoppedAt) this.audio.currentTime = stoppedAt;
      }, { once: true });
    }
    this.events.onChange(this);
    if (this.wantsPlay) this.play();
  }

  private async handleError() {
    const turn = this.turn;
    // Linux webviews can refuse to stream from the asset protocol but still play a blob. In the middle of a song, the
    // connection to a music server can break, or a file can have a damaged spot.
    if (!this.triedWhole && (await this.openWhole(this.stoppedAt))) return;
    if (turn === this.turn) await this.tryMp3();
  }

  /** The last thing to try for songs on a music server, which can convert them. */
  private async tryMp3() {
    const { turn, mp3Url } = this;
    if (mp3Url && !this.blocked) {
      this.url = mp3Url;
      this.mp3Url = null;
      if (await this.openWhole(this.stoppedAt)) return;
    }
    if (turn === this.turn) this.fail();
  }

  /** False when the file can't be read. */
  private async openWhole(atSeconds: number): Promise<boolean> {
    const { track, turn } = this;
    if (!track) return true;
    this.triedWhole = true;
    this.stoppedAt = atSeconds;
    try {
      const res = await fetch(this.url);
      // The native app answers like this while the music server is away
      const away = res.status === 503 ? await res.text() : null;
      if (away !== null && turn === this.turn) this.blocked = toServerError({ kind: "offline", message: away });
      const blob = res.ok ? await res.blob() : null;
      if (turn !== this.turn) return true;
      if (!blob) return false;
      this.releaseBlob();
      this.blobUrl = URL.createObjectURL(blob);
      this.start(this.blobUrl);
      return true;
    } catch {
      return turn !== this.turn;
    }
  }

  private fail() {
    this.failed = true;
    this.damaged = this.played && this.blobUrl !== null && !this.blocked;
    this.events.onFail(this);
  }

  private releaseBlob() {
    if (this.blobUrl) URL.revokeObjectURL(this.blobUrl);
    this.blobUrl = null;
  }
}
