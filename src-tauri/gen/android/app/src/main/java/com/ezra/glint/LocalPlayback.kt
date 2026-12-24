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
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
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
  private val onStop: () -> Unit
) {
  private class Entry(val uid: String, val json: JSONObject)

  private val main = Handler(Looper.getMainLooper())
  /** Reads long track lists off the main thread, and keeps commands in order. */
  private val commands = Executors.newSingleThreadExecutor()

  private val queue = LocalQueue<Entry>()
  private var nextUid = 1L
  private var yielded = false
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

  /** For the media session: its buttons follow Glint's queue, not the two loaded songs. */
  val sessionPlayer: Player = object : ForwardingPlayer(player) {
    override fun seekToNext() = this@LocalPlayback.next()
    override fun seekToNextMediaItem() = this@LocalPlayback.next()
    override fun seekToPrevious() = this@LocalPlayback.previous()
    override fun seekToPreviousMediaItem() = this@LocalPlayback.previous()
  }

  // ---- Commands ----

  /** `value` is what the action needs, or a file for long track lists. */
  fun run(action: String, value: String) = commands.execute {
    when (action) {
      // {tracks, startIndex (-1 for none), shuffle (or null to leave it), sound}
      "start" -> {
        val request = JSONObject(readFile(value))
        val entries = readEntries(request.getJSONArray("tracks"))
        val startIndex = request.optInt("startIndex", -1)
        val shuffle = if (request.isNull("shuffle")) null else request.getBoolean("shuffle")
        val sound = request.getJSONObject("sound")
        main.post {
          setSound(sound)
          if (queue.load(entries, startIndex, shuffle) != null) playCurrent()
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
        val last = saved.readQueue()?.let { json -> SavedQueue.fromJson(json) { Entry((nextUid++).toString(), it) } }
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
        queue.undo()
        queueEdited()
      }
      "shuffle" -> {
        queue.changeShuffle(value == "true")
        queueEdited()
      }
      "sound" -> setSound(JSONObject(value))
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
    yielded = false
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

  /** {evenVolume, speed, gains (or null when the equalizer is off), headroom} */
  private fun setSound(sound: JSONObject) {
    evenVolume = sound.getString("evenVolume")
    player.volume = gain.volume(evenVolume)
    player.setPlaybackSpeed(sound.getDouble("speed").toFloat())
    val gains = sound.optJSONArray("gains")
    equalizer.set(gains?.let { FloatArray(it.length()) { i -> it.getDouble(i).toFloat() } }, sound.optDouble("headroom", 0.0).toFloat())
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

    override fun onPlaybackStateChanged(state: Int) {
      if (state != Player.STATE_ENDED) return
      // The queue is finished: wait at the start of the last song
      player.pause()
      player.seekTo(0)
    }

    override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
      main.removeCallbacks(savePlace)
      main.post(savePlace)
      yielded = !playWhenReady && reason == Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_FOCUS_LOSS
    }

    override fun onPlayerError(e: PlaybackException) {
      // The next song may fail while the player is moving on to it
      if (player.currentMediaItemIndex > 0) queue.next()
      val title = queue.current?.json?.optString("title").orEmpty()
      val wasPlaying = player.playWhenReady
      queue.discardCurrent()
      if (queue.current != null) {
        playCurrent()
        if (!wasPlaying) player.pause()
      } else {
        player.clearMediaItems()
        saved.forget()
      }
      publishQueue()
      fail("Couldn't play “$title”. The file may be damaged, moved, or in a format this phone doesn't support.")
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
    putBoolean("yielded", yielded)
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
    const val SAVE_DELAY_MS = 500L
    const val PLACE_EVERY_MS = 10_000L
  }
}
