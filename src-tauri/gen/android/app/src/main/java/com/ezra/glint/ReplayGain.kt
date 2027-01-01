package com.ezra.glint

import kotlin.math.pow

/** Evens out the volume between songs. Keep in step with `src/lib/local/replayGain.ts` and `replay_gain` in `library.rs`. */
class ReplayGain {
  private var song: Float? = null
  private var album: Float? = null

  /** Takes any tag, and keeps it if it's a ReplayGain value. */
  fun read(key: String, value: String) {
    when (key.uppercase()) {
      "REPLAYGAIN_TRACK_GAIN" -> song = decibels(value) ?: song
      "REPLAYGAIN_ALBUM_GAIN" -> album = decibels(value) ?: album
      "R128_TRACK_GAIN" -> song = song ?: opusDecibels(value)
      "R128_ALBUM_GAIN" -> album = album ?: opusDecibels(value)
    }
  }

  /** The player's volume, from 0 to 1. `mode` is "off", "song" or "album". */
  fun volume(mode: String): Float {
    val gain = when (mode) {
      "song" -> song ?: album
      "album" -> album ?: song
      else -> return 1f
    } ?: UNKNOWN_GAIN
    return 10f.pow(gain / 20).coerceAtMost(1f)
  }

  private companion object {
    const val UNKNOWN_GAIN = -7f
    const val MOST = 60f

    /** Such as "-7.30 dB". */
    fun decibels(text: String): Float? =
      text.trim().lowercase().removeSuffix("db").trim().toFloatOrNull()?.takeIf { it in -MOST..MOST }

    /** Opus counts in 256ths of a decibel, from a level 5 dB lower. */
    fun opusDecibels(text: String): Float? =
      text.trim().toIntOrNull()?.let { it / 256f + 5 }?.takeIf { it in -MOST..MOST }
  }
}
