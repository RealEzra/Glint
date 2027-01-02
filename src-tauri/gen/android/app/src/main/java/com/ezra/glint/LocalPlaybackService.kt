package com.ezra.glint

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaSession
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionResult
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture

/**
 * Keeps Glint's music playing in the background, with lock screen and headset controls. It has its
 * own process, because Tauri ends the app's process when the user swipes Glint away.
 * LocalPlaybackClient is the app's side of it. It's a library only because Android asks those for the last song,
 * to show it in Quick Settings after a restart. Nobody can browse in it.
 */
@OptIn(UnstableApi::class)
class LocalPlaybackService : MediaLibraryService() {
  private var session: MediaLibrarySession? = null
  private var playback: LocalPlayback? = null
  private var stopWatching = {}

  override fun onCreate() {
    super.onCreate()
    val audio = AudioAttributes.Builder()
      .setUsage(C.USAGE_MEDIA)
      .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
      .build()
    // Lets files without a seek table, such as some MP3s, still seek
    val extractors = DefaultExtractorsFactory().setConstantBitrateSeekingEnabled(true)
    val equalizer = Equalizer()
    val renderers = object : DefaultRenderersFactory(this) {
      override fun buildAudioSink(context: Context, floatOutput: Boolean, outputPlaybackParameters: Boolean): AudioSink =
        DefaultAudioSink.Builder(context)
          .setEnableFloatOutput(floatOutput)
          .setEnableAudioOutputPlaybackParameters(outputPlaybackParameters)
          .setAudioProcessors(arrayOf(EqualizerProcessor(equalizer)))
          .build()
    }
    val player = ExoPlayer.Builder(this, renderers, DefaultMediaSourceFactory(this, extractors))
      .setAudioAttributes(audio, true)
      .setHandleAudioBecomingNoisy(true)
      .setWakeMode(C.WAKE_MODE_LOCAL)
      .build()
    val openGlint = PendingIntent.getActivity(
      this,
      0,
      Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    )
    val playback = LocalPlayback(
      player,
      equalizer,
      SavedQueue(DevTools.filesDir(this)),
      onState = { session?.broadcastCustomCommand(STATE, it) },
      onButton = { action, positionMs ->
        session?.broadcastCustomCommand(BUTTON, Bundle().apply {
          putString("action", action)
          putLong("positionMs", positionMs)
        })
      },
      onStop = ::stopSelf
    )
    this.playback = playback
    stopWatching = SoundOutput.watch(this, Handler(Looper.getMainLooper()), playback::outputChanged)
    session = MediaLibrarySession.Builder(this, playback.sessionPlayer, callback)
      .setSessionActivity(openGlint)
      .build()
  }

  override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaLibrarySession? = session.takeIf { mayConnect(controllerInfo) }

  /** Glint itself, the system, and apps that may control media anyway. Older Androids don't say who it is. */
  private fun mayConnect(controller: MediaSession.ControllerInfo) =
    controller.packageName == packageName || controller.isTrusted || controller.packageName == MediaSession.ControllerInfo.LEGACY_CONTROLLER_PACKAGE_NAME

  private val callback = object : MediaLibrarySession.Callback {
    override fun onConnect(
      session: MediaSession,
      controller: MediaSession.ControllerInfo
    ): MediaSession.ConnectionResult {
      if (!mayConnect(controller)) return MediaSession.ConnectionResult.reject()
      if (controller.packageName != packageName) return super.onConnect(session, controller)
      val commands = MediaSession.ConnectionResult.DEFAULT_SESSION_COMMANDS.buildUpon()
        .add(STATE)
        .add(BUTTON)
        .add(CONTROL)
        .build()
      return MediaSession.ConnectionResult.AcceptedResultBuilder(session, controller)
        .setAvailableSessionCommands(commands)
        .build()
    }

    override fun onPostConnect(session: MediaSession, controller: MediaSession.ControllerInfo) {
      if (controller.packageName != packageName) return
      playback?.let { session.sendCustomCommand(controller, STATE, it.state()) }
    }

    override fun onPlaybackResumption(
      mediaSession: MediaSession,
      controller: MediaSession.ControllerInfo,
      isForPlayback: Boolean
    ): ListenableFuture<MediaSession.MediaItemsWithStartPosition> =
      playback?.lastSongs(isForPlayback) ?: Futures.immediateFailedFuture(UnsupportedOperationException())

    /** Without the page there's nobody to answer for the Jam. Android's own connection to the session has no FROM_PAGE. */
    override fun onDisconnected(session: MediaSession, controller: MediaSession.ControllerInfo) {
      if (controller.connectionHints.getBoolean(FROM_PAGE)) playback?.setInJam(false)
    }

    override fun onCustomCommand(
      session: MediaSession,
      controller: MediaSession.ControllerInfo,
      customCommand: SessionCommand,
      args: Bundle
    ): ListenableFuture<SessionResult> {
      if (customCommand != CONTROL) return super.onCustomCommand(session, controller, customCommand, args)
      playback?.run(args.getString("action").orEmpty(), args.getString("value").orEmpty())
      return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
    }
  }

  /** Swiping Glint away keeps music playing, but ends it if it was paused. */
  override fun onTaskRemoved(rootIntent: Intent?) {
    if (session?.player?.playWhenReady != true) playback?.stop()
  }

  override fun onDestroy() {
    stopWatching()
    session?.release()
    session = null
    playback?.release()
    playback = null
    super.onDestroy()
  }

  companion object {
    /** To the app: the latest state. */
    val STATE = SessionCommand("glint.STATE", Bundle.EMPTY)
    /** To the app: the "action" of a button pressed during a Jam, and "positionMs" for seeking. */
    val BUTTON = SessionCommand("glint.BUTTON", Bundle.EMPTY)
    /** Marks the app's connection. */
    const val FROM_PAGE = "glint.FROM_PAGE"
    /** From the app: an "action" and its "value". */
    val CONTROL = SessionCommand("glint.CONTROL", Bundle.EMPTY)
  }
}
