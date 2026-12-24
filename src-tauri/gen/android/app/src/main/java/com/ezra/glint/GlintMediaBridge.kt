package com.ezra.glint

import android.Manifest
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.SystemClock
import android.provider.Settings
import android.util.Base64
import android.webkit.JavascriptInterface
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

class GlintMediaBridge(
  private val activity: MainActivity,
  private val shizuku: ShizukuManager,
  private val visualizer: AudioVisualizerCapture,
  private val library: LocalLibrary,
  private val player: LocalPlaybackClient
) {
  private val context: Context = activity.applicationContext
  private val savedQueue = SavedQueue(context.filesDir)
  private var lastTrackKey: String = ""
  private var lastCoverDataUrl: String? = null

  private fun componentName(): ComponentName =
    ComponentName(context, GlintNotificationListener::class.java)

  @JavascriptInterface
  fun isAndroidNative(): Boolean = true

  @JavascriptInterface
  fun hasNotificationAccess(): Boolean {
    return try {
      val enabled = Settings.Secure.getString(
        context.contentResolver,
        "enabled_notification_listeners"
      ) ?: return false
      enabled.contains(context.packageName)
    } catch (_: Throwable) {
      false
    }
  }

  @JavascriptInterface
  fun openNotificationAccessSettings() {
    try {
      val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      context.startActivity(intent)
    } catch (_: Throwable) {
      // ignore if settings activity cannot be opened
    }
  }

  private fun pickActiveController(): MediaController? {
    if (!hasNotificationAccess()) return null
    return try {
      val mgr = context.getSystemService(Context.MEDIA_SESSION_SERVICE) as? MediaSessionManager
        ?: return null
      // Glint's own player reports to the page directly
      val controllers = mgr.getActiveSessions(componentName())
        .filter { it.packageName != context.packageName }
      if (controllers.isEmpty()) return null

      // 1. Prefer whichever session is actively playing
      controllers.firstOrNull {
        it.playbackState?.state == PlaybackState.STATE_PLAYING
      }
        // 2. Otherwise pick the first session with a track title
        ?: controllers.firstOrNull {
          !it.metadata?.getString(MediaMetadata.METADATA_KEY_TITLE).isNullOrBlank()
        }
        ?: controllers.firstOrNull()
    } catch (_: Throwable) {
      null
    }
  }

  private fun appLabelForPackage(pkg: String?): String {
    if (pkg.isNullOrBlank()) return "Android Media"
    return try {
      val pm = context.packageManager
      val info = pm.getApplicationInfo(pkg, 0)
      pm.getApplicationLabel(info)?.toString()?.takeIf { it.isNotBlank() } ?: pkg
    } catch (_: Throwable) {
      pkg.substringAfterLast('.')
    }
  }

  private fun encodeBitmapDataUrl(bmp: Bitmap): String? {
    return try {
      val maxDim = 384
      val scaled = if (bmp.width > maxDim || bmp.height > maxDim) {
        val ratio = maxDim.toFloat() / maxOf(bmp.width, bmp.height).toFloat()
        Bitmap.createScaledBitmap(
          bmp,
          (bmp.width * ratio).toInt().coerceAtLeast(1),
          (bmp.height * ratio).toInt().coerceAtLeast(1),
          true
        )
      } else {
        bmp
      }
      val baos = ByteArrayOutputStream()
      scaled.compress(Bitmap.CompressFormat.JPEG, 82, baos)
      val b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)
      "data:image/jpeg;base64,$b64"
    } catch (_: Throwable) {
      null
    }
  }

  private fun readCoverDataUrl(meta: MediaMetadata): String? {
    val bmp = meta.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART)
      ?: meta.getBitmap(MediaMetadata.METADATA_KEY_ART)
      ?: meta.getBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON)
    if (bmp != null) {
      return encodeBitmapDataUrl(bmp)
    }
    val uri = meta.getString(MediaMetadata.METADATA_KEY_ALBUM_ART_URI)
      ?: meta.getString(MediaMetadata.METADATA_KEY_ART_URI)
      ?: meta.getString(MediaMetadata.METADATA_KEY_DISPLAY_ICON_URI)
    if (!uri.isNullOrBlank() && (uri.startsWith("http://") || uri.startsWith("https://"))) {
      return uri
    }
    return null
  }

  private fun readVolumePercent(): Int {
    return try {
      val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return 80
      val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
      val cur = am.getStreamVolume(AudioManager.STREAM_MUSIC)
      ((cur.toFloat() / max.toFloat()) * 100f).toInt().coerceIn(0, 100)
    } catch (_: Throwable) {
      80
    }
  }

  @JavascriptInterface
  fun getMediaSessionJson(): String {
    val hasPerm = hasNotificationAccess()
    val vol = readVolumePercent()
    val json = JSONObject()
    json.put("hasPermission", hasPerm)
    json.put("volumePercent", vol)

    val controller = pickActiveController()
    val meta = controller?.metadata
    val title = meta?.getString(MediaMetadata.METADATA_KEY_TITLE)
      ?: meta?.getString(MediaMetadata.METADATA_KEY_DISPLAY_TITLE)
      ?: ""

    if (controller == null || meta == null || title.isBlank()) {
      json.put("active", false)
      json.put("sourceApp", "")
      json.put("title", "")
      json.put("artist", "")
      json.put("album", "")
      json.put("coverDataUrl", JSONObject.NULL)
      json.put("isPlaying", false)
      json.put("positionMs", 0)
      json.put("durationMs", 0)
      return json.toString()
    }

    val artist = meta.getString(MediaMetadata.METADATA_KEY_ARTIST)
      ?: meta.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST)
      ?: meta.getString(MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE)
      ?: "Unknown Artist"
    val album = meta.getString(MediaMetadata.METADATA_KEY_ALBUM) ?: ""
    val durationMs = meta.getLong(MediaMetadata.METADATA_KEY_DURATION).coerceAtLeast(0L)

    val pb = controller.playbackState
    val isPlaying = pb?.state == PlaybackState.STATE_PLAYING
    var positionMs = pb?.position?.coerceAtLeast(0L) ?: 0L
    if (isPlaying && pb != null && pb.lastPositionUpdateTime > 0L) {
      val elapsed = (SystemClock.elapsedRealtime() - pb.lastPositionUpdateTime).coerceAtLeast(0L)
      val speed = if (pb.playbackSpeed > 0f) pb.playbackSpeed else 1f
      positionMs = (positionMs + (elapsed * speed).toLong()).coerceAtLeast(0L)
      if (durationMs > 0L) positionMs = positionMs.coerceAtMost(durationMs)
    }

    val trackKey = "$title::$artist::$album"
    if (trackKey != lastTrackKey) {
      lastTrackKey = trackKey
      lastCoverDataUrl = readCoverDataUrl(meta)
    }

    json.put("active", true)
    json.put("sourceApp", appLabelForPackage(controller.packageName))
    json.put("title", title)
    json.put("artist", artist)
    json.put("album", album)
    json.put("coverDataUrl", lastCoverDataUrl ?: JSONObject.NULL)
    json.put("isPlaying", isPlaying)
    json.put("positionMs", positionMs)
    json.put("durationMs", durationMs)
    return json.toString()
  }

  @JavascriptInterface
  fun togglePlay(): Boolean {
    val c = pickActiveController() ?: return false
    return try {
      if (c.playbackState?.state == PlaybackState.STATE_PLAYING) {
        c.transportControls.pause()
      } else {
        c.transportControls.play()
      }
      true
    } catch (_: Throwable) {
      false
    }
  }

  @JavascriptInterface
  fun nextTrack(): Boolean {
    val c = pickActiveController() ?: return false
    return try {
      c.transportControls.skipToNext()
      true
    } catch (_: Throwable) {
      false
    }
  }

  @JavascriptInterface
  fun previousTrack(): Boolean {
    val c = pickActiveController() ?: return false
    return try {
      c.transportControls.skipToPrevious()
      true
    } catch (_: Throwable) {
      false
    }
  }

  @JavascriptInterface
  fun seekMs(positionMs: Long): Boolean {
    val c = pickActiveController() ?: return false
    return try {
      c.transportControls.seekTo(positionMs.coerceAtLeast(0L))
      true
    } catch (_: Throwable) {
      false
    }
  }

  @JavascriptInterface
  fun setVolume(percent: Int): Boolean {
    return try {
      val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return false
      val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
      val target = ((percent.coerceIn(0, 100) / 100f) * max).toInt().coerceIn(0, max)
      am.setStreamVolume(AudioManager.STREAM_MUSIC, target, 0)
      true
    } catch (_: Throwable) {
      false
    }
  }

  @JavascriptInterface
  fun setAppIcon(iconId: String): Boolean {
    val aliasMap = mapOf(
      "radial-halo" to "${context.packageName}.IconRadialHalo",
      "prism-play" to "${context.packageName}.IconPrismPlay",
      "vinyl-glint" to "${context.packageName}.IconVinylGlint",
      "sonic-prism" to "${context.packageName}.IconSonicPrism",
      "tactile-deck" to "${context.packageName}.IconTactileDeck"
    )
    val targetAlias = aliasMap[iconId] ?: aliasMap["radial-halo"]!!
    return try {
      val pm = context.packageManager
      // Enable target alias first so Android never removes the launcher shortcut
      val targetComp = ComponentName(context.packageName, targetAlias)
      if (pm.getComponentEnabledSetting(targetComp) != PackageManager.COMPONENT_ENABLED_STATE_ENABLED) {
        pm.setComponentEnabledSetting(
          targetComp,
          PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
          PackageManager.DONT_KILL_APP
        )
      }
      for ((_, aliasClass) in aliasMap) {
        if (aliasClass == targetAlias) continue
        val comp = ComponentName(context.packageName, aliasClass)
        if (pm.getComponentEnabledSetting(comp) != PackageManager.COMPONENT_ENABLED_STATE_DISABLED) {
          pm.setComponentEnabledSetting(
            comp,
            PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
            PackageManager.DONT_KILL_APP
          )
        }
      }
      true
    } catch (_: Throwable) {
      false
    }
  }

  // ---- Audio Visualizer ----

  @Volatile private var audioPermissionPending = false

  /** "granted", "pending" while the system prompt is open, or "denied". */
  @JavascriptInterface
  fun getAudioPermissionState(): String = when {
    visualizer.hasPermission() -> "granted"
    audioPermissionPending -> "pending"
    else -> "denied"
  }

  @JavascriptInterface
  fun requestAudioPermission() {
    if (visualizer.hasPermission() || audioPermissionPending) return
    audioPermissionPending = true
    activity.runOnUiThread {
      try {
        activity.requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO)) {
          audioPermissionPending = false
        }
      } catch (_: Throwable) {
        audioPermissionPending = false
      }
    }
  }

  @JavascriptInterface
  fun startAudioVisualizer(): Boolean = visualizer.start()

  @JavascriptInterface
  fun stopAudioVisualizer() = visualizer.stop()

  @JavascriptInterface
  fun readAudioVisualizerFrame(): String = visualizer.readFrame()

  // ---- Local music ----

  @JavascriptInterface
  fun getMusicPermissionState(): String = if (library.hasPermission()) "granted" else "denied"

  /** Asks for access, then tells the page with a "glint-music-permission" event. */
  @JavascriptInterface
  fun requestMusicPermission() {
    activity.runOnUiThread { activity.requestMusicPermission(library) }
  }

  @JavascriptInterface
  fun requestLocalLibrary(requestId: Int, includeShort: Boolean) {
    library.load(includeShort) { batches, error ->
      val detail = JSONObject().put("id", requestId).put("batches", batches)
      if (error != null) detail.put("error", error)
      activity.sendToPage("glint-local-library", detail)
    }
  }

  @JavascriptInterface
  fun readLocalLibraryBatch(index: Int): String = library.batch(index)

  @JavascriptInterface
  fun requestLocalCover(requestId: Int, mediaId: Double) {
    library.cover(mediaId.toLong()) { bitmap ->
      val detail = JSONObject().put("id", requestId)
      bitmap?.let(::encodeBitmapDataUrl)?.let { detail.put("url", it) }
      activity.sendToPage("glint-local-cover", detail)
    }
  }

  /** Reads the details of a song in the library, or its lyrics, and answers with a "glint-song-file" event. */
  @JavascriptInterface
  fun requestSongFile(requestId: Int, path: String, lyrics: Boolean) {
    library.songFile(path, lyrics) { result ->
      activity.sendToPage("glint-song-file", JSONObject().put("id", requestId).put("result", result ?: JSONObject.NULL))
    }
  }

  @JavascriptInterface
  fun getLyricsFolderJson(): String = LyricsFolder.toJson(context).toString()

  /** Asks for the folder with .lrc files, then answers with a "glint-lyrics-folder" event. */
  @JavascriptInterface
  fun chooseLyricsFolder() = activity.chooseLyricsFolder()

  @JavascriptInterface
  fun forgetLyricsFolder() = LyricsFolder.forget(context)

  @JavascriptInterface
  fun startLocalPlayback(json: String) {
    player.sendTracks("start", json)
  }

  @JavascriptInterface
  fun addLocalTracks(json: String, next: Boolean) {
    player.sendTracks(if (next) "playNext" else "append", json)
  }

  @JavascriptInterface
  fun controlLocalPlayback(action: String, value: String) {
    player.send(action, value)
  }

  @JavascriptInterface
  fun getLocalPlaybackJson(): String = player.playbackJson(readVolumePercent())

  @JavascriptInterface
  fun getLocalQueueJson(): String = player.queueJson

  /** The whole queue, for saving it as a playlist. */
  @JavascriptInterface
  fun getSavedQueueJson(): String = savedQueue.readQueue()?.toString() ?: "null"

  /** The queue from last time in short: {track, upcoming}. */
  @JavascriptInterface
  fun getQueueOfferJson(): String = savedQueue.offer()?.toString() ?: "null"

  @JavascriptInterface
  fun resumeSavedQueue(json: String) {
    player.sendTracks("resume", json)
  }

  @JavascriptInterface
  fun forgetSavedQueue() = savedQueue.forget()

  /** Asks for something under MusicBrainz's recordings and answers with a "glint-musicbrainz" event. Status 0 means no connection. */
  @JavascriptInterface
  fun requestMusicBrainz(requestId: Int, path: String) {
    thread {
      val answer = JSONObject().put("id", requestId).put("status", 0)
      try {
        require(path.startsWith("?") || path.startsWith("/") && !path.contains(".."))
        val version = context.packageManager.getPackageInfo(context.packageName, 0).versionName
        val connection = URL("https://musicbrainz.org/ws/2/recording$path").openConnection() as HttpURLConnection
        connection.connectTimeout = 10_000
        connection.readTimeout = 15_000
        // MusicBrainz wants to know which app is asking
        connection.setRequestProperty("User-Agent", "Glint/$version ( https://glintmedia.app )")
        try {
          val status = connection.responseCode
          if (status == 200) answer.put("body", connection.inputStream.bufferedReader().use { it.readText() })
          answer.put("status", status)
        } finally {
          connection.disconnect()
        }
      } catch (_: Exception) {
      }
      activity.sendToPage("glint-musicbrainz", answer)
    }
  }

  /** Asks where to save, then answers with a "glint-file-saved" event. PNG files are sent as base64. */
  @JavascriptInterface
  fun saveFile(name: String, contents: String) = activity.saveFile(name, contents)

  // ---- Permissions and Shizuku ----

  private val setup = PhoneSetup(context)

  @JavascriptInterface
  fun getPhoneSetupJson(): String = setup.toJson()

  @JavascriptInterface
  fun openPhoneSetup(item: String) = open(setup.settingsIntent(item))

  @JavascriptInterface
  fun getShizukuStatusJson(): String = shizuku.getStatusJson()

  @JavascriptInterface
  fun requestShizukuPermission(): Boolean = shizuku.requestPermission()

  /** Opens Shizuku, or its download page when it isn't installed. */
  @JavascriptInterface
  fun openShizuku() = open(shizuku.openIntent())

  /**
   * Runs one of a fixed set of actions and answers with a "glint-shizuku" event.
   * The page must never be able to choose the command itself.
   */
  @JavascriptInterface
  fun runShizuku(requestId: Int, action: String, value: String) {
    shizuku.run(action, value) { result ->
      activity.sendToPage("glint-shizuku", result.put("id", requestId))
    }
  }

  private fun open(intent: Intent) {
    try {
      context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: Throwable) {
    }
  }

  @JavascriptInterface
  fun getSafeAreaJson(): String = activity.safeAreaJson

  @JavascriptInterface
  fun setFullscreen(enabled: Boolean, lightTheme: Boolean) {
    activity.runOnUiThread { activity.setFullscreen(enabled, lightTheme) }
  }

  // ---- Dock mode ----

  /** Brightness goes from 0 to 1, or below 0 to keep the phone's own. */
  @JavascriptInterface
  fun setDock(enabled: Boolean, quiet: Boolean, brightness: Float, landscape: Boolean) {
    val options = if (enabled) DockOptions(quiet, brightness.coerceIn(-1f, 1f), landscape) else null
    activity.runOnUiThread { activity.setDock(options) }
  }

  @JavascriptInterface
  fun setOpenOnCharge(enabled: Boolean) = DockMode.setOpenOnCharge(context, enabled)

  @JavascriptInterface
  fun takeDockRequest(): Boolean = activity.takeDockRequest()

  /** The page handles Back, and asks for this when it has nothing left to go back to. */
  @JavascriptInterface
  fun leaveApp() = activity.runOnUiThread { activity.moveTaskToBack(true) }
}
