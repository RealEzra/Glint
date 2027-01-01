package com.ezra.glint

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.AudioPlaybackConfiguration
import android.os.Handler
import android.os.Looper
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap

/**
 * Turns single apps down. Runs inside Shizuku's process, because Android only tells the shell
 * which app owns which player. The methods it needs aren't public, so they are looked up by name.
 */
class AppVolumes(context: Context) {
  private val audio = context.getSystemService(AudioManager::class.java)
  private val packages = context.packageManager
  private val levels = ConcurrentHashMap<String, Float>()
  private var watching = false

  private val watcher = object : AudioManager.AudioPlaybackCallback() {
    // Apps start a new player for many songs, and it begins at full volume
    override fun onPlaybackConfigChanged(configs: MutableList<AudioPlaybackConfiguration>) {
      apply(configs)
    }
  }

  /** Apps that are playing or paused, and any that were turned down. */
  fun list(): JSONArray {
    val names = audio.activePlaybackConfigurations
      .filter { isMedia(it) && (call(it, "getPlayerState") as? Int) in PLAYING..PAUSED }
      .mapNotNull(::owner)
    val out = JSONArray()
    for (name in (names + levels.keys).distinct().sorted()) {
      val label = try {
        packages.getApplicationLabel(packages.getApplicationInfo(name, 0)).toString()
      } catch (_: Throwable) {
        name
      }
      out.put(JSONObject().put("app", name).put("label", label).put("volume", (levels[name] ?: 1f).toDouble()))
    }
    return out
  }

  @Synchronized
  fun set(name: String, volume: Float): Boolean {
    if (!watching) {
      watching = true
      audio.registerAudioPlaybackCallback(watcher, Handler(Looper.getMainLooper()))
    }
    levels[name] = volume
    val changed = apply(audio.activePlaybackConfigurations)
    if (volume >= 1f) levels.remove(name)
    return changed
  }

  fun reset() {
    levels.keys.forEach { levels[it] = 1f }
    apply(audio.activePlaybackConfigurations)
  }

  /** False when Android refused one of the changes. */
  private fun apply(configs: List<AudioPlaybackConfiguration>): Boolean {
    if (levels.isEmpty()) return true
    return configs.filter(::isMedia).all { config ->
      val volume = levels[owner(config)] ?: return@all true
      try {
        val player = call(config, "getPlayerProxy") ?: return@all false
        player.javaClass.getMethod("setVolume", Float::class.javaPrimitiveType).invoke(player, volume)
        true
      } catch (_: Throwable) {
        false
      }
    }
  }

  /** Leaves calls, alarms and notifications alone. */
  private fun isMedia(config: AudioPlaybackConfiguration) = config.audioAttributes.usage in
    setOf(AudioAttributes.USAGE_MEDIA, AudioAttributes.USAGE_GAME, AudioAttributes.USAGE_UNKNOWN)

  private fun owner(config: AudioPlaybackConfiguration): String? {
    val uid = call(config, "getClientUid") as? Int ?: return null
    return if (uid < FIRST_APP_UID) null else packages.getPackagesForUid(uid)?.firstOrNull()
  }

  private fun call(config: AudioPlaybackConfiguration, method: String): Any? = try {
    AudioPlaybackConfiguration::class.java.getMethod(method).invoke(config)
  } catch (_: Throwable) {
    null
  }

  private companion object {
    const val PLAYING = 2
    const val PAUSED = 3
    const val FIRST_APP_UID = 10_000
  }
}
