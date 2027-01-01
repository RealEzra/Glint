// Runs in macOS's own `osascript`. Without arguments it keeps going for as long as Glint does, and
// prints what the music apps on this Mac are playing as one line of JSON after another. With an app,
// an action and a position in seconds, it controls that app once.
//
// macOS asks the person before Glint may talk to each app. An app that isn't open is never started.
ObjC.import("AppKit");
ObjC.import("unistd");

const PLAYERS = {
  "com.spotify.client": {
    read(app) {
      const state = app.playerState();
      if (state === "stopped") return null;
      const track = app.currentTrack;
      return {
        title: track.name(),
        artist: track.artist(),
        album: track.album(),
        coverUrl: track.artworkUrl(),
        isPlaying: state === "playing",
        position: app.playerPosition(),
        // Spotify counts this in milliseconds, whatever its dictionary says
        duration: track.duration() / 1000,
      };
    },
    toggle_play: (app) => app.playpause(),
    next: (app) => app.nextTrack(),
    previous: (app) => app.previousTrack(),
    seek: (app, seconds) => { app.playerPosition = seconds; },
  },
  "com.apple.Music": {
    read(app) {
      const state = app.playerState();
      if (state === "stopped") return null;
      const track = app.currentTrack;
      return {
        title: track.name(),
        artist: track.artist(),
        album: track.album(),
        isPlaying: state !== "paused",
        position: app.playerPosition(),
        duration: track.duration(),
      };
    },
    toggle_play: (app) => app.playpause(),
    next: (app) => app.nextTrack(),
    // Starts the song again first, like the button in Music
    previous: (app) => app.backTrack(),
    seek: (app, seconds) => { app.playerPosition = seconds; },
  },
  "org.videolan.vlc": {
    read(app) {
      const title = app.nameOfCurrentItem();
      if (!title) return null;
      return {
        title,
        isPlaying: app.playing(),
        position: app.currentTime(),
        duration: app.durationOfCurrentItem(),
      };
    },
    // VLC pauses with this too
    toggle_play: (app) => app.play(),
    next: (app) => app.next(),
    previous: (app) => app.previous(),
    seek: (app, seconds) => { app.currentTime = Math.round(seconds); },
  },
};

function isOpen(id) {
  return $.NSRunningApplication.runningApplicationsWithBundleIdentifier(id).count > 0;
}

function print(value) {
  const line = $(JSON.stringify(value) + "\n").dataUsingEncoding($.NSUTF8StringEncoding);
  $.NSFileHandle.fileHandleWithStandardOutput.writeData(line);
}

function readPlayers() {
  const found = [];
  for (const id in PLAYERS) {
    if (!isOpen(id)) continue;
    try {
      const song = PLAYERS[id].read(Application(id));
      if (song) found.push({ id, ...song });
    } catch {
      // Not allowed, between two songs, or closing
    }
  }
  return found;
}

function run([id, action, seconds]) {
  if (id) {
    if (!isOpen(id)) throw new Error("The music app was closed");
    PLAYERS[id][action](Application(id), Number(seconds));
    return;
  }
  const parent = $.getppid();
  // This process gets another parent once Glint is gone
  while ($.getppid() === parent) {
    print(readPlayers());
    delay(0.5);
  }
}
