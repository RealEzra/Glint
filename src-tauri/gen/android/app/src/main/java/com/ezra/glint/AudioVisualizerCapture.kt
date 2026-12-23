package com.ezra.glint

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.audiofx.Visualizer
import android.util.Base64
import androidx.core.content.ContextCompat

/**
 * Reads the frequency spectrum of whatever the device is playing.
 * Android requires the microphone permission for this, but the microphone itself is never used.
 */
class AudioVisualizerCapture(private val context: Context) {
  private var visualizer: Visualizer? = null
  private var fft = ByteArray(0)
  /** True while the user has the visualizer switched on, including while the app is in the background. */
  private var wanted = false

  fun hasPermission(): Boolean =
    ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) ==
      PackageManager.PERMISSION_GRANTED

  @Synchronized
  fun start(): Boolean {
    wanted = true
    if (visualizer != null) return true
    if (!hasPermission()) return false
    var created: Visualizer? = null
    return try {
      // Session 0 is the device's mixed output
      created = Visualizer(0)
      created.enabled = false
      created.captureSize = Visualizer.getCaptureSizeRange()[1].coerceAtMost(1024)
      created.scalingMode = Visualizer.SCALING_MODE_NORMALIZED
      created.enabled = true
      fft = ByteArray(created.captureSize)
      visualizer = created
      true
    } catch (_: Throwable) {
      created?.release()
      false
    }
  }

  @Synchronized
  fun stop() {
    wanted = false
    release()
  }

  @Synchronized
  fun onPause() = release()

  @Synchronized
  fun onResume() {
    if (wanted) start()
  }

  /** "<sample rate in Hz>,<base64 FFT bytes>", or an empty string when no data is available. */
  @Synchronized
  fun readFrame(): String {
    val v = visualizer ?: return ""
    return try {
      if (v.getFft(fft) != Visualizer.SUCCESS) return ""
      "${v.samplingRate / 1000},${Base64.encodeToString(fft, Base64.NO_WRAP)}"
    } catch (_: Throwable) {
      ""
    }
  }

  private fun release() {
    try {
      visualizer?.release()
    } catch (_: Throwable) {
      // already released
    }
    visualizer = null
  }
}
