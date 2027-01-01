package com.ezra.glint

import kotlin.math.roundToInt

/** Glint counts volume in percent, and phones in a few steps, such as 15. */
object VolumeSteps {
  fun toPercent(step: Int, max: Int): Int = (step * 100f / max).roundToInt().coerceIn(0, 100)

  fun fromPercent(percent: Int, max: Int): Int = (percent.coerceIn(0, 100) * max / 100f).roundToInt()
}
