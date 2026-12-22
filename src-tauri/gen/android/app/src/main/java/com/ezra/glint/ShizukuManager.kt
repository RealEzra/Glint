package com.ezra.glint

import android.content.ComponentName
import android.content.Context
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.IBinder
import android.provider.Settings
import org.json.JSONObject
import rikka.shizuku.Shizuku

class ShizukuManager(private val context: Context) {
  companion object {
    private const val SHIZUKU_PACKAGE = "moe.shizuku.privileged.api"
    private const val REQ_CODE_SHIZUKU = 4190
  }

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
    val installed = isInstalled()
    val ready = isBinderReady()
    val granted = hasPermission()
    var uid = -1
    var version = -1
    var mode = "none"

    if (ready) {
      try {
        uid = Shizuku.getUid()
        version = Shizuku.getVersion()
        mode = when (uid) {
          0 -> "root"
          2000 -> "adb"
          else -> "other"
        }
      } catch (_: Throwable) {
      }
    }

    if (granted) {
      ensureUserServiceBound()
    }

    val bound = shellService?.asBinder()?.pingBinder() == true
    val canDrawOverlays = try {
      Settings.canDrawOverlays(context)
    } catch (_: Throwable) {
      false
    }

    return JSONObject().apply {
      put("installed", installed)
      put("binderReady", ready)
      put("granted", granted)
      put("uid", uid)
      put("version", version)
      put("mode", mode)
      put("userServiceBound", bound)
      put("canDrawOverlays", canDrawOverlays)
    }.toString()
  }

  fun exec(command: String): JSONObject {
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

  fun grantNotificationAccess(): JSONObject {
    val component = "${context.packageName}/${GlintNotificationListener::class.java.name}"
    val res = exec("cmd notification allow_listener $component")
    if (res.optBoolean("ok")) return res
    // Fallback for older Android versions where cmd notification allow_listener is unavailable
    val current = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners") ?: ""
    val next = if (current.isBlank()) {
      component
    } else if (current.contains(component)) {
      current
    } else {
      "$current:$component"
    }
    return exec("settings put secure enabled_notification_listeners '$next'")
  }

  fun whitelistBatteryOptimization(): JSONObject {
    return exec("cmd deviceidle whitelist +${context.packageName}")
  }

  fun grantOverlayPermission(): JSONObject {
    return exec("appops set ${context.packageName} SYSTEM_ALERT_WINDOW allow")
  }

  fun setDoNotDisturb(enabled: Boolean): JSONObject {
    return if (enabled) {
      exec("cmd notification set_dnd priority")
    } else {
      exec("cmd notification set_dnd off")
    }
  }

  fun getAudioHudJson(): String {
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
    }.toString()
  }
}
