package com.ezra.glint

import org.junit.Assert.assertEquals
import org.junit.Test

class ReplayGainTest {
  private fun gain(vararg tags: Pair<String, String>) =
    ReplayGain().apply { tags.forEach { (key, value) -> read(key, value) } }

  @Test
  fun turnsSongsDown() {
    val both = gain("replaygain_track_gain" to "-6.00 dB", "REPLAYGAIN_ALBUM_GAIN" to "-12 dB", "TITLE" to "-1")
    assertEquals(1f, both.volume("off"), 0f)
    assertEquals(0.501f, both.volume("song"), 0.001f)
    assertEquals(0.251f, both.volume("album"), 0.001f)
    assertEquals(0.501f, gain("REPLAYGAIN_TRACK_GAIN" to "-6").volume("album"), 0.001f)
  }

  @Test
  fun neverGoesOverFullVolume() = assertEquals(1f, gain("REPLAYGAIN_TRACK_GAIN" to "+4.5 dB").volume("song"), 0f)

  @Test
  fun readsOpusValues() {
    assertEquals(0.501f, gain("R128_TRACK_GAIN" to "-2816").volume("song"), 0.001f)
    assertEquals(0.708f, gain("REPLAYGAIN_TRACK_GAIN" to "-3 dB", "R128_TRACK_GAIN" to "-2816").volume("song"), 0.001f)
  }

  @Test
  fun unknownSongsAreTurnedDownALittle() {
    for (value in listOf("", "loud", "NaN", "-900 dB")) {
      assertEquals(0.447f, gain("REPLAYGAIN_TRACK_GAIN" to value).volume("song"), 0.001f)
    }
  }
}
