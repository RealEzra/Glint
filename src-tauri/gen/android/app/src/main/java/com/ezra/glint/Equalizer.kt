package com.ezra.glint

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.pow
import kotlin.math.sin

/** The equalizer's filters. Keep the bands and the filter in step with `src/lib/local/sound.ts`. */
class Equalizer {
  private class Settings(val gains: FloatArray, val headroomDb: Float)

  /** Null while it's off. Set by the main thread and read by the one that plays. */
  @Volatile private var settings: Settings? = null

  private var sampleRate = 0
  private var used: Settings? = null
  private var preamp = 1.0
  /** Five numbers for each band. */
  private var filters = DoubleArray(0)
  /** Two numbers for each band of each channel. */
  private var memory = DoubleArray(0)

  /** `headroomDb` is how much to turn everything down, so boosts can't distort. */
  fun set(gains: FloatArray?, headroomDb: Float) {
    settings = gains?.takeIf { it.size == BANDS.size }?.let { Settings(it, headroomDb) }
  }

  // ---- Only for the thread that plays ----

  /** Call when a new stream of sound starts. */
  fun start(sampleRate: Int, channels: Int) {
    this.sampleRate = sampleRate
    memory = DoubleArray(channels * BANDS.size * 2)
    used = null
  }

  /** Picks up new settings. False when the sound can stay as it is. */
  fun prepare(): Boolean {
    val wanted = settings
    if (wanted !== used) {
      if (used == null) memory.fill(0.0)
      used = wanted
      if (wanted != null) update(wanted)
    }
    return wanted != null
  }

  fun apply(channel: Int, sample: Float): Float {
    var x = sample * preamp
    var f = 0
    var m = channel * BANDS.size * 2
    while (f < filters.size) {
      val y = filters[f] * x + memory[m]
      memory[m] = filters[f + 1] * x - filters[f + 3] * y + memory[m + 1]
      memory[m + 1] = filters[f + 2] * x - filters[f + 4] * y
      x = y
      f += 5
      m += 2
    }
    return x.toFloat()
  }

  private fun update(settings: Settings) {
    preamp = 10.0.pow(-settings.headroomDb / 20.0)
    filters = DoubleArray(BANDS.size * 5)
    BANDS.forEachIndexed { i, hertz ->
      val at = i * 5
      filters[at] = 1.0
      // Files with a low sample rate have no such high tones
      if (hertz >= sampleRate * 0.49) return@forEachIndexed
      val w = 2 * PI * hertz / sampleRate
      val alpha = sin(w) / (2 * Q)
      val a = 10.0.pow(settings.gains[i] / 40.0)
      val a0 = 1 + alpha / a
      filters[at] = (1 + alpha * a) / a0
      filters[at + 1] = -2 * cos(w) / a0
      filters[at + 2] = (1 - alpha * a) / a0
      filters[at + 3] = -2 * cos(w) / a0
      filters[at + 4] = (1 - alpha / a) / a0
    }
  }

  private companion object {
    val BANDS = intArrayOf(31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000)
    const val Q = 1.41
  }
}
