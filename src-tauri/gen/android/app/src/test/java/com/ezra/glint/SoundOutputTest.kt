package com.ezra.glint

import org.junit.Assert.assertEquals
import org.junit.Test

class SoundOutputTest {
  // android.media.AudioDeviceInfo's numbers
  private val speaker = 2 to "Test phone"
  private val wired = 3 to "Test phone"
  private val bluetooth = 8 to "Test Pods"
  private val usb = 22 to "Test DAC"

  @Test
  fun picksWhatMusicComesOutOf() {
    assertEquals("Phone speaker", SoundOutput.pick(listOf(1 to "Test phone", speaker)))
    assertEquals("Wired headphones", SoundOutput.pick(listOf(speaker, wired)))
    assertEquals("Test DAC", SoundOutput.pick(listOf(speaker, usb)))
    assertEquals("Test Pods", SoundOutput.pick(listOf(speaker, usb, bluetooth)))
    assertEquals("Headphones", SoundOutput.pick(listOf(speaker, 26 to "")))
    // Casting, or something nobody knows
    assertEquals("", SoundOutput.pick(emptyList()))
    assertEquals("", SoundOutput.pick(listOf(25 to "Test phone")))
  }
}
