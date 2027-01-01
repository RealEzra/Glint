package com.ezra.glint

import org.junit.Assert.assertEquals
import org.junit.Test

class VolumeStepsTest {
  @Test
  fun settingTheVolumeItReportsChangesNothing() {
    for (max in 1..100) for (step in 0..max) {
      assertEquals("$step of $max", step, VolumeSteps.fromPercent(VolumeSteps.toPercent(step, max), max))
    }
  }

  @Test
  fun staysWithinThePhonesSteps() {
    assertEquals(0, VolumeSteps.fromPercent(-5, 15))
    assertEquals(15, VolumeSteps.fromPercent(140, 15))
  }
}
