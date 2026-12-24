package com.ezra.glint

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.log10
import kotlin.math.sin

class EqualizerTest {
  private val flat = FloatArray(10)
  private fun only(band: Int, db: Float) = FloatArray(10) { if (it == band) db else 0f }

  /** How much louder a tone gets, in decibels. */
  private fun change(gains: FloatArray, hertz: Double, headroom: Float = 0f, rate: Int = 48000): Double {
    val equalizer = Equalizer().apply { set(gains, headroom); start(rate, 2) }
    assertTrue(equalizer.prepare())
    var loudest = 0f
    for (i in 0 until rate) {
      val out = equalizer.apply(1, (sin(2 * PI * hertz * i / rate) * 1000).toFloat())
      if (i > rate / 2) loudest = maxOf(loudest, abs(out))
    }
    return 20 * log10(loudest / 1000.0)
  }

  @Test
  fun changesOnlyTheChosenTones() {
    assertEquals(0.0, change(flat, 1000.0), 0.01)
    assertEquals(6.0, change(only(5, 6f), 1000.0), 0.05)
    assertEquals(-12.0, change(only(2, -12f), 125.0), 0.05)
    assertEquals(0.0, change(only(5, 12f), 60.0), 0.2)
  }

  @Test
  fun headroomTurnsEverythingDown() = assertEquals(0.0, change(only(5, 6f), 1000.0, headroom = 6f), 0.05)

  @Test
  fun lowSampleRatesSkipTonesTheyCannotHold() = assertEquals(0.0, change(only(9, 12f), 1000.0, rate = 22050), 0.01)

  @Test
  fun channelsStayApart() {
    val equalizer = Equalizer().apply { set(only(0, 12f), 0f); start(48000, 2) }
    equalizer.prepare()
    repeat(1000) {
      equalizer.apply(0, 1000f)
      assertEquals(0f, equalizer.apply(1, 0f), 0f)
    }
  }

  @Test
  fun canBeTurnedOffAndOnWhilePlaying() {
    val equalizer = Equalizer().apply { start(48000, 1) }
    assertFalse(equalizer.prepare())
    equalizer.set(flat, 0f)
    assertTrue(equalizer.prepare())
    equalizer.set(FloatArray(3), 0f)
    assertFalse(equalizer.prepare())
  }
}
