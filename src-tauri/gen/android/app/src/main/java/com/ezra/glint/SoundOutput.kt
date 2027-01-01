package com.ezra.glint

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Handler

/** What music comes out of right now: a headset, a car, or the phone itself. */
object SoundOutput {
  private const val PHONE = "Phone speaker"
  /** Android says that a device is there a moment before it plays through it. */
  private const val SETTLED_MS = 700L

  private val music by lazy {
    AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build()
  }

  // In the order Android prefers them. The numbers of newer types are written out, since older versions don't have them.
  private val BLUETOOTH = listOf(AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, 26 /* BLE headset */, 27 /* BLE speaker */, 23 /* hearing aid */)
  private val WIRED = listOf(AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_WIRED_HEADSET)
  private val PLUGGED = listOf(22 /* USB headset */, AudioDeviceInfo.TYPE_USB_DEVICE, AudioDeviceInfo.TYPE_HDMI, AudioDeviceInfo.TYPE_LINE_ANALOG)

  /** The name to keep an equalizer for. Empty when Android doesn't say. */
  fun name(context: Context): String = try {
    val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val devices = if (Build.VERSION.SDK_INT >= 33) audio.getAudioDevicesForAttributes(music)
      else audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).toList()
    pick(devices.map { it.type to it.productName?.toString().orEmpty() })
  } catch (_: Throwable) {
    ""
  }

  /** Of all devices with their names, the one that plays music. */
  fun pick(devices: List<Pair<Int, String>>): String {
    for (type in BLUETOOTH + WIRED + PLUGGED) {
      val (_, name) = devices.firstOrNull { it.first == type } ?: continue
      // The socket has no idea what's plugged in, and says the name of the phone
      return if (type in WIRED) "Wired headphones" else name.ifBlank { "Headphones" }
    }
    return if (devices.any { it.first == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }) PHONE else ""
  }

  /** Calls `onChange` on the handler's thread after the music moved. Returns what ends it. */
  fun watch(context: Context, handler: Handler, onChange: (String) -> Unit): () -> Unit {
    val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    var last = name(context)
    val look = Runnable {
      val now = name(context)
      if (now != last) {
        last = now
        onChange(now)
      }
    }
    val callback = object : AudioDeviceCallback() {
      override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>) = lookSoon()
      override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>) = lookSoon()
      private fun lookSoon() {
        handler.removeCallbacks(look)
        handler.postDelayed(look, SETTLED_MS)
      }
    }
    audio.registerAudioDeviceCallback(callback, handler)
    return {
      audio.unregisterAudioDeviceCallback(callback)
      handler.removeCallbacks(look)
    }
  }
}
