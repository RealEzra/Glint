package com.ezra.glint

import android.app.ActivityManager
import android.content.ComponentName
import android.content.Context
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.annotation.OptIn
import androidx.core.content.ContextCompat
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaController
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionResult
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

/** The app's connection to LocalPlaybackService, which plays music in its own process. */
@OptIn(UnstableApi::class)
class LocalPlaybackClient(private val context: Context, private val onChange: () -> Unit) {
  private val main = Handler(Looper.getMainLooper())
  /** Writes long track lists off the main thread, and keeps commands in order. */
  private val outbox = Executors.newSingleThreadExecutor()
  private var connection: ListenableFuture<MediaController>? = null
  private var nextFile = 0
  private var failures = 0

  /** Replaced as a whole, because the page reads it from the WebView's own thread. */
  @Volatile private var state = Bundle.EMPTY

  val queueJson: String
    get() = state.getString("queue") ?: EMPTY_QUEUE

  fun playbackJson(volumePercent: Int): String {
    val s = state
    val duration = s.getLong("durationMs")
    val speed = s.getFloat("speed", 1f)
    var position = s.getLong("positionMs")
    if (s.getBoolean("advancing")) position += ((SystemClock.elapsedRealtime() - s.getLong("takenAt")) * speed).toLong()
    if (duration > 0) position = position.coerceAtMost(duration)
    return JSONObject()
      .put("active", s.getBoolean("active"))
      .put("isPlaying", s.getBoolean("isPlaying"))
      .put("yielded", s.getBoolean("yielded"))
      .put("positionMs", position)
      .put("durationMs", duration)
      .put("speed", speed.toDouble())
      .put("volumePercent", volumePercent)
      .put("shuffle", s.getBoolean("shuffle"))
      .put("repeat", s.getString("repeat", "off"))
      .put("errorId", s.getInt("errorId"))
      .put("error", s.getString("error", ""))
      .toString()
  }

  /** A whole library doesn't fit in one message between processes, so it goes through a file. */
  fun sendTracks(action: String, json: String) = outbox.execute {
    val file = File(context.cacheDir, "local-queue-${nextFile++}.json")
    file.writeText(json)
    main.post { deliver(action, file.path) }
  }

  fun send(action: String, value: String) = outbox.execute {
    main.post { if (connection != null) deliver(action, value) }
  }

  /** Picks up music that kept playing while Glint was closed. */
  fun reconnect() {
    val manager = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
    // Deprecated for looking at other apps, but it still lists our own services
    @Suppress("DEPRECATION")
    val running = manager.getRunningServices(Int.MAX_VALUE)
      .any { it.service.className == LocalPlaybackService::class.java.name }
    if (running) connect()
  }

  fun release() {
    outbox.shutdownNow()
    disconnect()
  }

  private fun deliver(action: String, value: String) {
    val future = connect()
    future.addListener({
      val controller = try {
        Futures.getDone(future)
      } catch (_: Exception) {
        return@addListener // reported by connect()
      }
      val args = Bundle().apply {
        putString("action", action)
        putString("value", value)
      }
      val sent = controller.sendCustomCommand(LocalPlaybackService.CONTROL, args)
      // The service can only close once nothing is connected to it
      if (action == "stop") {
        sent.addListener({ if (connection === future) disconnect() }, ContextCompat.getMainExecutor(context))
      }
    }, ContextCompat.getMainExecutor(context))
  }

  /** Starts the service if it isn't running. */
  private fun connect(): ListenableFuture<MediaController> {
    connection?.let { return it }
    val token = SessionToken(context, ComponentName(context, LocalPlaybackService::class.java))
    val future = MediaController.Builder(context, token).setListener(listener).buildAsync()
    connection = future
    future.addListener({
      try {
        Futures.getDone(future)
      } catch (_: Exception) {
        if (connection !== future) return@addListener
        connection = null
        update(Bundle().apply {
          putInt("errorId", --failures)
          putString("error", "Android couldn't start Glint's music player. Try again.")
        })
      }
    }, ContextCompat.getMainExecutor(context))
    return future
  }

  private fun disconnect() {
    connection?.let { MediaController.releaseFuture(it) }
    connection = null
    update(Bundle.EMPTY)
  }

  private fun update(next: Bundle) {
    state = next
    onChange()
  }

  private val listener = object : MediaController.Listener {
    override fun onCustomCommand(
      controller: MediaController,
      command: SessionCommand,
      args: Bundle
    ): ListenableFuture<SessionResult> {
      if (command == LocalPlaybackService.STATE && connection != null) update(args)
      return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
    }

    override fun onDisconnected(controller: MediaController) {
      if (connection != null) disconnect()
    }
  }

  private companion object {
    const val EMPTY_QUEUE = """{"current":null,"upcoming":[],"history":[]}"""
  }
}
