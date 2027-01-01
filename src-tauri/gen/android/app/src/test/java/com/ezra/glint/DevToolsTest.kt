package com.ezra.glint

import org.junit.Assert.assertEquals
import org.junit.Test

class DevToolsTest {
  private val off = DevTools.State(enabled = false, testData = false)

  @Test
  fun aReleaseNeedsTheSwitch() {
    assertEquals(off, DevTools.decide(null, false))
    assertEquals(off, DevTools.decide("broken {", false))
    assertEquals(off, DevTools.decide("""{"enableDevToolsIKnowWhatImDoing":"true","data":"test"}""", false))
    assertEquals(DevTools.State(true, false), DevTools.decide("""{"enableDevToolsIKnowWhatImDoing":true}""", false))
    assertEquals(DevTools.State(true, true), DevTools.decide("""{"enableDevToolsIKnowWhatImDoing":true,"data":"test"}""", false))
  }

  @Test
  fun developmentStartsWithTestData() {
    assertEquals(DevTools.State(true, true), DevTools.decide(null, true))
    assertEquals(DevTools.State(true, false), DevTools.decide("""{"dataInDevelopment":"mine"}""", true))
  }
}
