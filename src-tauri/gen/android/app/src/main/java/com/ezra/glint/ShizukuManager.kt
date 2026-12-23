package com.ezra.glint

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.IBinder
import org.json.JSONArray
import org.json.JSONObject
import rikka.shizuku.Shizuku
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException

class ShizukuManager(private val context: Context) {
  companion object {
    private const val SHIZUKU_PACKAGE = "moe.shizuku.privileged.api"
    private const val REQ_CODE_SHIZUKU = 4190
  }

  private val setup = PhoneSetup(context)
  private val worker = Executors.newSingleThreadExecutor()

  @Volatile
  private var binderReady = false

  @Volatile
  private var shellService: IShizukuShellService? = null

  @Volatile
  private var binding = false

  private val userServiceArgs by lazy {
    Shizuku.UserServiceArgs(ComponentName(context.packageName, ShizukuShellService::class.java.name))
      .daemon(false)
      .processNameSuffix("shizuku_shell")
      .debuggable(BuildConfig.DEBUG)
      .version(BuildConfig.VERSION_CODE)
  }

  private val serviceConnection = object : ServiceConnection {
    override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
      binding = false
      shellService = if (service != null && service.pingBinder()) {
        IShizukuShellService.Stub.asInterface(service)
      } else {
        null
      }
    }

    override fun onServiceDisconnected(name: ComponentName?) {
      binding = false
      shellService = null
    }
  }

  private val binderReceivedListener = Shizuku.OnBinderReceivedListener {
    binderReady = true
    if (hasPermission()) {
      ensureUserServiceBound()
    }
  }

  private val binderDeadListener = Shizuku.OnBinderDeadListener {
    binderReady = false
    binding = false
    shellService = null
  }

  private val permissionResultListener =
    Shizuku.OnRequestPermissionResultListener { requestCode, grantResult ->
      if (requestCode == REQ_CODE_SHIZUKU && grantResult == PackageManager.PERMISSION_GRANTED) {
        ensureUserServiceBound()
      }
    }

  fun init() {
    try {
      Shizuku.addBinderReceivedListenerSticky(binderReceivedListener)
      Shizuku.addBinderDeadListener(binderDeadListener)
      Shizuku.addRequestPermissionResultListener(permissionResultListener)
      if (Shizuku.pingBinder()) {
        binderReady = true
        if (hasPermission()) {
          ensureUserServiceBound()
        }
      }
    } catch (_: Throwable) {
      binderReady = false
    }
  }

  fun destroy() {
    worker.shutdownNow()
    try {
      Shizuku.removeBinderReceivedListener(binderReceivedListener)
      Shizuku.removeBinderDeadListener(binderDeadListener)
      Shizuku.removeRequestPermissionResultListener(permissionResultListener)
      if (shellService != null) {
        Shizuku.unbindUserService(userServiceArgs, serviceConnection, true)
      }
    } catch (_: Throwable) {
    } finally {
      shellService = null
      binding = false
    }
  }

  fun isInstalled(): Boolean {
    return try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        context.packageManager.getPackageInfo(
          SHIZUKU_PACKAGE,
          PackageManager.PackageInfoFlags.of(0)
        )
      } else {
        @Suppress("DEPRECATION")
        context.packageManager.getPackageInfo(SHIZUKU_PACKAGE, 0)
      }
      true
    } catch (_: Throwable) {
      false
    }
  }

  fun isBinderReady(): Boolean {
    return try {
      val alive = Shizuku.pingBinder()
      binderReady = alive
      alive
    } catch (_: Throwable) {
      binderReady = false
      false
    }
  }

  fun hasPermission(): Boolean {
    if (!isBinderReady()) return false
    return try {
      if (Shizuku.isPreV11()) return false
      Shizuku.checkSelfPermission() == PackageManager.PERMISSION_GRANTED
    } catch (_: Throwable) {
      false
    }
  }

  fun requestPermission(): Boolean {
    if (!isBinderReady()) return false
    return try {
      if (Shizuku.isPreV11()) return false
      if (Shizuku.checkSelfPermission() == PackageManager.PERMISSION_GRANTED) {
        ensureUserServiceBound()
        return true
      }
      Shizuku.requestPermission(REQ_CODE_SHIZUKU)
      true
    } catch (_: Throwable) {
      false
    }
  }

  fun ensureUserServiceBound(): Boolean {
    if (!hasPermission()) return false
    val current = shellService
    if (current != null && current.asBinder().pingBinder()) {
      return true
    }
    if (binding) return false
    return try {
      binding = true
      Shizuku.bindUserService(userServiceArgs, serviceConnection)
      true
    } catch (_: Throwable) {
      binding = false
      false
    }
  }

  private fun getServiceOrWait(timeoutMs: Long = 1500L): IShizukuShellService? {
    if (!hasPermission()) return null
    val existing = shellService
    if (existing != null && existing.asBinder().pingBinder()) return existing
    ensureUserServiceBound()
    val deadline = System.currentTimeMillis() + timeoutMs
    while (System.currentTimeMillis() < deadline) {
      val svc = shellService
      if (svc != null && svc.asBinder().pingBinder()) return svc
      try {
        Thread.sleep(50)
      } catch (_: InterruptedException) {
        break
      }
    }
    return shellService?.takeIf { it.asBinder().pingBinder() }
  }

  fun getStatusJson(): String {
    val granted = hasPermission()
    if (granted) ensureUserServiceBound()
    return JSONObject()
      .put("installed", isInstalled())
      .put("running", isBinderReady())
      .put("granted", granted)
      .put("appVolume", granted && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU)
      .toString()
  }

  fun openIntent(): Intent =
    context.packageManager.getLaunchIntentForPackage(SHIZUKU_PACKAGE)
      ?: Intent(Intent.ACTION_VIEW, Uri.parse("https://shizuku.rikka.app/download/"))

  /** Runs a named action away from the page's thread, because commands can take seconds. */
  fun run(action: String, value: String, done: (JSONObject) -> Unit) {
    try {
      worker.execute {
        val result = try {
          when (action) {
            "allow" -> allow(value.split(','))
            "audio" -> audioDetails()
            "volumes" -> appVolumes()
            "volume" -> setAppVolume(value.substringBeforeLast('='), value.substringAfterLast('=').toFloat())
            else -> failure("Unknown action")
          }
        } catch (t: Throwable) {
          failure(t.message ?: "Shizuku failed")
        }
        done(result)
      }
    } catch (_: RejectedExecutionException) {
      // Glint is closing
    }
  }

  private fun failure(message: String) = JSONObject().put("ok", false).put("error", message)

  /** Allows the given items, then checks with Android that each one really changed. */
  private fun allow(items: List<String>): JSONObject {
    var error = ""
    val failed = items.filterNot { item ->
      if (setup.isAllowed(item)) return@filterNot true
      val result = exec(setup.command(item) ?: return@filterNot false)
      val deadline = System.currentTimeMillis() + 1500
      while (!setup.isAllowed(item) && result.optBoolean("ok") && System.currentTimeMillis() < deadline) Thread.sleep(50)
      setup.isAllowed(item).also { if (!it) error = result.optString("stderr") }
    }
    return JSONObject().put("ok", failed.isEmpty()).put("failed", JSONArray(failed)).put("error", error)
  }

  private fun appVolumes(): JSONObject {
    val service = getServiceOrWait() ?: return failure("Shizuku isn't connected")
    return JSONObject().put("ok", true).put("apps", JSONArray(service.appVolumes))
  }

  private fun setAppVolume(packageName: String, volume: Float): JSONObject {
    val service = getServiceOrWait() ?: return failure("Shizuku isn't connected")
    return JSONObject().put("ok", service.setAppVolume(packageName, volume.coerceIn(0f, 1f)))
  }

  private fun exec(command: String): JSONObject {
    val svc = getServiceOrWait()
    if (svc == null) {
      return JSONObject().apply {
        put("ok", false)
        put("exitCode", -1)
        put("stdout", "")
        put("stderr", "Shizuku service not connected or permission not granted")
      }
    }
    return try {
      val raw = svc.exec(command)
      val parsed = JSONObject(raw)
      parsed.put("ok", parsed.optInt("exitCode", -1) == 0)
      parsed
    } catch (t: Throwable) {
      JSONObject().apply {
        put("ok", false)
        put("exitCode", -1)
        put("stdout", "")
        put("stderr", t.message ?: "Shizuku exec failed")
      }
    }
  }

  private fun audioDetails(): JSONObject {
    val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
    var outputDevice = "Speaker"
    var deviceType = "speaker"
    var sampleRateHz = 48000
    var bitDepth = 16
    var btCodec = ""
    var privileged = false

    // 1. Standard AudioManager output device detection
    if (am != null) {
      try {
        val outputs = am.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
        val preferred = outputs.firstOrNull {
          it.type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP ||
            it.type == AudioDeviceInfo.TYPE_BLE_HEADSET ||
            it.type == AudioDeviceInfo.TYPE_BLE_SPEAKER
        } ?: outputs.firstOrNull {
          it.type == AudioDeviceInfo.TYPE_USB_HEADSET ||
            it.type == AudioDeviceInfo.TYPE_USB_DEVICE
        } ?: outputs.firstOrNull {
          it.type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
            it.type == AudioDeviceInfo.TYPE_WIRED_HEADSET
        } ?: outputs.firstOrNull {
          it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
        }

        if (preferred != null) {
          val product = preferred.productName?.toString()?.trim().orEmpty()
          when (preferred.type) {
            AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
            AudioDeviceInfo.TYPE_BLE_HEADSET,
            AudioDeviceInfo.TYPE_BLE_SPEAKER -> {
              deviceType = "bluetooth"
              outputDevice = if (product.isNotBlank()) product else "Bluetooth"
            }
            AudioDeviceInfo.TYPE_USB_HEADSET,
            AudioDeviceInfo.TYPE_USB_DEVICE -> {
              deviceType = "usb"
              outputDevice = if (product.isNotBlank()) product else "USB DAC"
            }
            AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
            AudioDeviceInfo.TYPE_WIRED_HEADSET -> {
              deviceType = "wired"
              outputDevice = "Wired"
            }
            else -> {
              deviceType = "speaker"
              outputDevice = "Speaker"
            }
          }
          val rates = preferred.sampleRates
          if (rates != null && rates.isNotEmpty()) {
            sampleRateHz = rates.maxOrNull() ?: 48000
          }
        }
      } catch (_: Throwable) {
      }
    }

    // 2. Enrich with Shizuku privileged dumpsys inspection (live Bluetooth codec, sample rate, bit depth)
    if (hasPermission()) {
      if (deviceType == "bluetooth") {
        val btDump = exec("dumpsys bluetooth_manager | grep -iE 'mCodecType|codecName|mSampleRate|mBitsPerSample|Current Codec' | head -n 30")
        if (btDump.optBoolean("ok")) {
          privileged = true
          val text = btDump.optString("stdout", "")
          val codecRegex = Regex("""(?:codecName|mCodecType)\s*[:=]\s*([A-Za-z0-9_+\- ]+)""", RegexOption.IGNORE_CASE)
          val codecMatch = codecRegex.find(text)?.groupValues?.getOrNull(1)?.trim()
          if (!codecMatch.isNullOrBlank()) {
            btCodec = when {
              codecMatch.contains("LDAC", true) -> "LDAC"
              codecMatch.contains("LHDC", true) -> "LHDC"
              codecMatch.contains("APTX_HD", true) || codecMatch.contains("aptX HD", true) -> "aptX HD"
              codecMatch.contains("APTX_ADAPTIVE", true) -> "aptX Adaptive"
              codecMatch.contains("APTX", true) -> "aptX"
              codecMatch.contains("LC3", true) -> "LC3"
              codecMatch.contains("AAC", true) -> "AAC"
              codecMatch.contains("SBC", true) -> "SBC"
              else -> codecMatch.take(14)
            }
          }

          val rateMatch = Regex("""(?:SAMPLE_RATE_|mSampleRate\s*[:=]\s*)(\d{4,6})""", RegexOption.IGNORE_CASE)
            .find(text)?.groupValues?.getOrNull(1)?.toIntOrNull()
          if (rateMatch != null && rateMatch in 8000..384000) {
            sampleRateHz = rateMatch
          }

          val bitsMatch = Regex("""(?:BITS_PER_SAMPLE_|mBitsPerSample\s*[:=]\s*)(\d{2})""", RegexOption.IGNORE_CASE)
            .find(text)?.groupValues?.getOrNull(1)?.toIntOrNull()
          if (bitsMatch != null && bitsMatch in listOf(16, 24, 32)) {
            bitDepth = bitsMatch
          }
        }
      } else {
        val audioDump = exec("dumpsys media.audio_flinger | grep -iE 'Sample rate:|HAL format:|PCM_' | head -n 20")
        if (audioDump.optBoolean("ok")) {
          privileged = true
          val text = audioDump.optString("stdout", "")
          val rateMatch = Regex("""Sample rate:\s*(\d{4,6})""", RegexOption.IGNORE_CASE)
            .find(text)?.groupValues?.getOrNull(1)?.toIntOrNull()
          if (rateMatch != null && rateMatch in 8000..384000) {
            sampleRateHz = rateMatch
          }
          bitDepth = when {
            text.contains("PCM_32", true) || text.contains("PCM_FLOAT", true) -> 32
            text.contains("PCM_24", true) -> 24
            else -> 16
          }
        }
      }
    }

    val rateLabel = if (sampleRateHz % 1000 == 0) {
      "${sampleRateHz / 1000}kHz"
    } else {
      String.format("%.1fkHz", sampleRateHz / 1000.0)
    }

    val parts = mutableListOf<String>()
    if (btCodec.isNotBlank()) {
      parts.add(btCodec)
    } else {
      parts.add(outputDevice)
    }
    parts.add(rateLabel)
    if (privileged || bitDepth > 16) {
      parts.add("${bitDepth}-bit")
    }

    return JSONObject().apply {
      put("outputDevice", outputDevice)
      put("deviceType", deviceType)
      put("btCodec", btCodec)
      put("sampleRateHz", sampleRateHz)
      put("bitDepth", bitDepth)
      put("privileged", privileged)
      put("badge", parts.joinToString(" · "))
    }
  }
}
