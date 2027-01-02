package com.ezra.glint

import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.MediaStore
import androidx.annotation.OptIn
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.extractor.metadata.id3.InternalFrame
import androidx.media3.extractor.metadata.id3.TextInformationFrame
import androidx.media3.extractor.metadata.vorbis.VorbisComment
import androidx.media3.session.MediaSession
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Callable
import java.util.concurrent.Executors

/**
 * Plays Glint's queue inside LocalPlaybackService. The player only ever holds the current and the
 * next song, and the full order stays in `queue`. Everything runs on the main thread unless noted.
 */
@OptIn(UnstableApi::class)
class LocalPlayback(
  private val player: Player,
  private val equalizer: Equalizer,
  private val saved: SavedQueue,
  /** Called with the new state whenever there is something new to show. */
  private val onState: (Bundle) -> Unit,
  /** A button of the lock screen or of headphones that the page answers during a Jam. */
  private val onButton: (action: String, positionMs: Long) -> Unit,
  private val onStop: () -> Unit
) {
  private class Entry(val uid: String, val json: JSONObject)

  private val main = Handler(Looper.getMainLooper())
  /** Reads long track lists off the main thread, and keeps commands in order. */
  private val commands = Executors.newSingleThreadExecutor()

  private val queue = LocalQueue<Entry>()
  private var nextUid = 1L
  private var errorId = 0
  private var error = ""
  /** "off", "song" or "album". */
  private var evenVolume = "off"
  private var gain = ReplayGain()

  private var queueJson = ""
  private val sendState = Runnable { onState(state()) }
  /** The queue has changes that aren't in the file yet. */
  private var unsaved = false
  private val saveQueue = Runnable { save { commands.execute(it) } }
  private val savePlace = object : Runnable {
    override fun run() {
      place()?.let { commands.execute { saved.writePlace(it) } }
      if (player.playWhenReady) main.postDelayed(this, PLACE_EVERY_MS)
    }
  }

  /** The page is in a Jam, where these buttons are about everyone's song. */
  private var inJam = false

  /** For the media session: its buttons follow Glint's queue, not the two loaded songs. */
  val sessionPlayer: Player get() = buttons
  private val buttons = object : ForwardingPlayer(player) {
    private val watchers = mutableListOf<Player.Listener>()

    override fun seekToNext() = if (inJam) onButton("next", 0) else this@LocalPlayback.next()
    override fun seekToNextMediaItem() = seekToNext()
    override fun seekToPrevious() = if (inJam) onButton("previous", 0) else this@LocalPlayback.previous()
    override fun seekToPreviousMediaItem() = seekToPrevious()
    override fun seekTo(positionMs: Long) {
      if (!inJam) return super.seekTo(positionMs)
      onButton("seek", positionMs)
      // The page may say no, and then the lock screen has to go back to where the song is
      changed()
    }

    // A Jam loads one song at a time, and without a next one Android leaves out the button
    override fun getAvailableCommands(): Player.Commands {
      val commands = super.getAvailableCommands()
      return if (inJam) commands.buildUpon().add(Player.COMMAND_SEEK_TO_NEXT).build() else commands
    }
    override fun isCommandAvailable(command: Int) = availableCommands.contains(command)

    override fun addListener(listener: Player.Listener) {
      super.addListener(listener)
      watchers.add(listener)
    }
    override fun removeListener(listener: Player.Listener) {
      super.removeListener(listener)
      watchers.remove(listener)
    }

    /** Has the media session look at the buttons and the position again. */
    fun changed() = watchers.toList().forEach { it.onAvailableCommandsChanged(availableCommands) }
  }

  fun setInJam(on: Boolean) {
    if (inJam == on) return
    inJam = on
    buttons.changed()
  }

  // ---- Commands ----

  /** `value` is what the action needs, or a file for long track lists. */
  fun run(action: String, value: String) = commands.execute {
    when (action) {
      // {tracks, startIndex (-1 for none), shuffle (or null to leave it), undo (can bring back the last queue), sound}
      "start" -> {
        val request = JSONObject(readFile(value))
        val entries = readEntries(request.getJSONArray("tracks"))
        val startIndex = request.optInt("startIndex", -1)
        val shuffle = if (request.isNull("shuffle")) null else request.getBoolean("shuffle")
        val undo = request.optBoolean("undo", true)
        val sound = request.getJSONObject("sound")
        main.post {
          setSound(sound)
          val place = LocalQueue.Place(player.currentPosition.coerceAtLeast(0), player.playWhenReady)
          val first = queue.replace(entries, place, startIndex, shuffle)
          if (!undo) queue.forgetLastQueues()
          if (first != null) playCurrent()
          publishQueue()
        }
      }
      "append", "playNext" -> {
        val entries = readEntries(JSONArray(readFile(value)))
        main.post {
          if (action == "playNext") queue.playNext(entries) else queue.append(entries)
          queueEdited()
        }
      }
      // {sound}
      "resume" -> {
        val sound = JSONObject(readFile(value)).getJSONObject("sound")
        val last = readLastQueue()
        if (last == null) {
          // Nothing to play, so the service can close again
          main.post { if (queue.current == null) stop() }
        } else {
          val position = saved.positionIn(last.songs[last.current].json)
          main.post {
            setSound(sound)
            queue.restore(last)
            applyRepeat()
            playCurrent(position)
            publishQueue()
          }
        }
      }
      else -> main.post { control(action, value) }
    }
  }

  /** Only called on the `commands` thread. */
  private fun readLastQueue(): LocalQueue.Snapshot<Entry>? =
    saved.readQueue()?.let { json -> SavedQueue.fromJson(json) { Entry((nextUid++).toString(), it) } }

  /**
   * The last queue for Android, while the page isn't open: play on a headset, or the media card in Quick Settings. The
   * session puts the songs in the player itself. When Android only wants to show what would play, nothing changes here.
   */
  fun lastSongs(forPlayback: Boolean): ListenableFuture<MediaSession.MediaItemsWithStartPosition> {
    val last = Futures.submit(Callable {
      if (saved.offer() == null) null else readLastQueue()?.let { Triple(it, saved.positionIn(it.songs[it.current].json), saved.readSound()) }
    }, commands)
    return Futures.transform(last, { found ->
      val (songs, position, sound) = found ?: throw UnsupportedOperationException("There's nothing to carry on with")
      if (forPlayback) {
        sound?.let(::setSound)
        queue.restore(songs)
        applyRepeat()
        publishQueue()
      }
      val items = if (forPlayback) listOfNotNull(queue.current, queue.peekNext()) else listOf(songs.songs[songs.current])
      MediaSession.MediaItemsWithStartPosition(items.map(::mediaItem), 0, position)
    }, main::post)
  }

  private fun readFile(path: String): String {
    val file = File(path)
    return file.readText().also { file.delete() }
  }

  /** Only called on the `commands` thread. */
  private fun readEntries(tracks: JSONArray): List<Entry> =
    List(tracks.length()) { Entry((nextUid++).toString(), tracks.getJSONObject(it)) }

  private fun control(action: String, value: String) {
    fun upcomingIndex(uid: String) = queue.upcoming.indexOfFirst { it.uid == uid }
    when (action) {
      "stop" -> stop()
      "toggle" -> if (isPlaying()) player.pause() else resume()
      "next" -> next()
      "previous" -> previous()
      "seek" -> value.toLongOrNull()?.let { player.seekTo(it) }
      "jump" -> if (queue.jumpTo(upcomingIndex(value)) != null) {
        playCurrent()
        publishQueue()
      }
      "remove" -> {
        queue.removeAt(upcomingIndex(value))
        queueEdited()
      }
      "move" -> {
        val (from, to) = value.split(",").map(::upcomingIndex).takeIf { it.size == 2 } ?: return
        queue.move(from, to)
        queueEdited()
      }
      "clear" -> {
        queue.clearUpcoming()
        queueEdited()
      }
      "undo" -> {
        val place = queue.undo()
        if (place != null) {
          val plays = place.isPlaying && player.playWhenReady
          playCurrent(place.positionMs)
          // It was paused before, or someone paused since then
          if (!plays) player.pause()
          publishQueue()
        } else queueEdited()
      }
      "forgetLastQueues" -> {
        queue.forgetLastQueues()
        publishQueue()
      }
      "shuffle" -> {
        queue.changeShuffle(value == "true")
        queueEdited()
      }
      "sound" -> setSound(JSONObject(value))
      "jam" -> setInJam(value == "true")
      "repeat" -> {
        queue.repeat = value
        applyRepeat()
        queueEdited()
      }
    }
  }

  private fun applyRepeat() {
    player.repeatMode = if (queue.repeat == "track") Player.REPEAT_MODE_ONE else Player.REPEAT_MODE_OFF
  }

  fun stop() {
    saveNow()
    queue.clear()
    player.stop()
    player.clearMediaItems()
    publishQueue()
    onStop()
  }

  fun release() {
    saveNow()
    main.removeCallbacksAndMessages(null)
    commands.shutdownNow()
    player.removeListener(listener)
    player.release()
  }

  // ---- Playback ----

  private fun playCurrent(positionMs: Long = 0) {
    val current = queue.current ?: return
    player.setMediaItems(listOfNotNull(current, queue.peekNext()).map(::mediaItem), 0, positionMs)
    player.prepare()
    player.play()
  }

  private fun resume() {
    if (player.playbackState == Player.STATE_IDLE) player.prepare()
    player.play()
  }

  private fun next() {
    if (queue.next() == null) return
    playCurrent()
    publishQueue()
  }

  private fun previous() {
    if (player.currentPosition > RESTART_AFTER_MS || queue.previous() == null) {
      player.seekTo(0)
      return
    }
    playCurrent()
    publishQueue()
  }

  /** Makes sure the song waiting in the player is the one that's really next. */
  private fun queueEdited() {
    val next = queue.peekNext()
    val waiting = if (player.mediaItemCount > 1) player.getMediaItemAt(1).mediaId else null
    if (waiting != next?.uid) {
      if (player.mediaItemCount > 1) player.removeMediaItems(1, player.mediaItemCount)
      if (next != null) player.addMediaItem(mediaItem(next))
    }
    publishQueue()
  }

  /** The equalizer of each device that has one: {name: {gains, headroom}}. */
  private var devices: JSONObject? = null

  /** The page may be asleep when a headset connects, so its equalizer comes from here. A new device keeps what's on. */
  fun outputChanged(name: String) {
    devices?.optJSONObject(name)?.let(::setEqualizer)
  }

  private fun setEqualizer(from: JSONObject) {
    val gains = from.optJSONArray("gains")
    equalizer.set(gains?.let { FloatArray(it.length()) { i -> it.getDouble(i).toFloat() } }, from.optDouble("headroom", 0.0).toFloat())
  }

  /** {evenVolume, speed, gains (or null when the equalizer is off), headroom, devices} */
  private fun setSound(sound: JSONObject) {
    evenVolume = sound.getString("evenVolume")
    player.volume = gain.volume(evenVolume)
    player.setPlaybackSpeed(sound.getDouble("speed").toFloat())
    devices = sound.optJSONObject("devices")
    setEqualizer(sound)
    commands.execute { saved.writeSound(sound) }
  }

  private fun readGain(tracks: Tracks) = ReplayGain().apply {
    for (group in tracks.groups) for (i in 0 until group.length) {
      val tags = group.getTrackFormat(i).metadata ?: continue
      for (n in 0 until tags.length()) when (val tag = tags.get(n)) {
        is TextInformationFrame -> read(tag.description.orEmpty(), tag.values.firstOrNull().orEmpty())
        is VorbisComment -> read(tag.key, tag.value)
        is InternalFrame -> read(tag.description, tag.text)
      }
    }
  }

  private fun mediaItem(entry: Entry): MediaItem {
    val track = entry.json
    val mediaId = track.optLong("mediaId", 0)
    val uri = if (mediaId > 0) {
      MediaStore.Audio.Media.EXTERNAL_CONTENT_URI.buildUpon().appendPath(mediaId.toString()).build()
    } else {
      Uri.fromFile(File(track.getString("path")))
    }
    return MediaItem.Builder()
      .setMediaId(entry.uid)
      .setUri(uri)
      .setMediaMetadata(
        MediaMetadata.Builder()
          .setTitle(track.optString("title"))
          .setArtist(track.optString("artist"))
          .setAlbumTitle(track.optString("album"))
          .build()
      )
      .build()
  }

  private val listener = object : Player.Listener {
    override fun onMediaItemTransition(item: MediaItem?, reason: Int) {
      if (reason != Player.MEDIA_ITEM_TRANSITION_REASON_AUTO) return
      queue.next()
      player.removeMediaItem(0)
      queueEdited()
    }

    override fun onTracksChanged(tracks: Tracks) {
      // Empty while the next song is still loading
      if (tracks.isEmpty) return
      gain = readGain(tracks)
      player.volume = gain.volume(evenVolume)
    }

    override fun onIsPlayingChanged(isPlaying: Boolean) {
      if (isPlaying) queue.forgetBroken()
    }

    override fun onPlaybackStateChanged(state: Int) {
      if (state != Player.STATE_ENDED) return
      // The queue is finished: wait at the start of the last song
      player.pause()
      player.seekTo(0)
    }

    override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
      main.removeCallbacks(savePlace)
      main.post(savePlace)
    }

    override fun onPlayerError(e: PlaybackException) {
      // The next song may fail while the player is moving on to it
      if (player.currentMediaItemIndex > 0) queue.next()
      val title = queue.current?.json?.optString("title").orEmpty()
      val wasPlaying = player.playWhenReady
      queue.discardCurrent()
      val count = queue.brokenCount
      if (queue.current != null && count < MAX_BROKEN) {
        playCurrent()
        if (!wasPlaying) player.pause()
      } else {
        // More of the same is likely, such as after an SD card was taken out. The queue stays, and play tries again.
        queue.restoreBroken()
        player.pause()
        player.setMediaItems(listOfNotNull(queue.current, queue.peekNext()).map(::mediaItem), 0, 0)
      }
      publishQueue()
      fail(
        if (count < MAX_BROKEN) "Couldn't play “$title”. The file may be damaged, moved, or in a format this phone doesn't support."
        else "Couldn't play $count songs in a row, so Glint paused. If they're on an SD card, check that it's in, then press play."
      )
    }

    override fun onEvents(player: Player, events: Player.Events) = publish()
  }

  private fun fail(message: String) {
    errorId++
    error = message
    publish()
  }

  // ---- State for the page ----

  private fun isPlaying(): Boolean = player.isPlaying ||
    // Loading a song still counts, or the play button would flicker between songs
    (player.playWhenReady && player.playbackState == Player.STATE_BUFFERING &&
      player.playbackSuppressionReason == Player.PLAYBACK_SUPPRESSION_REASON_NONE)

  fun state(): Bundle = Bundle().apply {
    putBoolean("active", queue.current != null)
    putBoolean("isPlaying", isPlaying())
    putBoolean("advancing", player.isPlaying)
    putLong("positionMs", player.currentPosition.coerceAtLeast(0))
    putLong("takenAt", SystemClock.elapsedRealtime())
    putFloat("speed", player.playbackParameters.speed)
    putLong("durationMs", player.duration.coerceAtLeast(0))
    putBoolean("shuffle", queue.shuffle)
    putString("repeat", queue.repeat)
    putInt("errorId", errorId)
    putString("error", error)
    putString("queue", queueJson)
  }

  /** Several changes in a row are sent once. */
  private fun publish() {
    main.removeCallbacks(sendState)
    main.post(sendState)
  }

  private fun publishQueue() {
    fun json(entry: Entry) = JSONObject().put("uid", entry.uid).put("track", entry.json)
    queueJson = JSONObject()
      .put("current", queue.current?.let(::json) ?: JSONObject.NULL)
      .put("upcoming", JSONArray(queue.upcoming.take(UPCOMING_SHOWN).map(::json)))
      .put("history", JSONArray(queue.history.takeLast(HISTORY_SHOWN).map(::json)))
      .put("unheard", (queue.unheard - (queue.history.size - HISTORY_SHOWN).coerceAtLeast(0)).coerceAtLeast(0))
      .put("recent", JSONArray(queue.recent(HISTORY_SHOWN).map(::json)))
      .put("canUndo", queue.canUndo)
      .toString()
    publish()
    if (queue.current == null) return
    unsaved = true
    main.removeCallbacks(saveQueue)
    main.postDelayed(saveQueue, SAVE_DELAY_MS)
  }

  // ---- Kept for next time ----

  private fun place(): JSONObject? {
    val current = queue.current ?: return null
    val position = player.currentPosition.coerceAtLeast(0)
    return JSONObject()
      .put("track", current.json)
      .put("upcoming", queue.upcoming.size)
      .put("positionMs", position)
      .put("finished", queue.peekNext() == null && !player.playWhenReady && position < 1000)
  }

  /** Reads the queue here, then lets `run` choose where the files are written. */
  private fun save(run: (() -> Unit) -> Unit) {
    main.removeCallbacks(saveQueue)
    val place = place() ?: return
    val snapshot = if (unsaved) queue.snapshot() else null
    unsaved = false
    run {
      snapshot?.let { saved.writeQueue(SavedQueue.toJson(it, Entry::json)) }
      saved.writePlace(place)
    }
  }

  /** Before the queue is let go, when there's no time to wait for the other thread. */
  private fun saveNow() = save { it() }

  init {
    player.addListener(listener)
    publishQueue()
  }

  private companion object {
    const val UPCOMING_SHOWN = 50
    const val HISTORY_SHOWN = 6
    const val RESTART_AFTER_MS = 4000L
    /** After this many songs in a row that can't be played, the player waits. */
    const val MAX_BROKEN = 3
    const val SAVE_DELAY_MS = 500L
    const val PLACE_EVERY_MS = 10_000L
  }
}
