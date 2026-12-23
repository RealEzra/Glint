package com.ezra.glint

import android.Manifest
import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import org.json.JSONObject

/** The things Glint can ask for on a phone: whether each is allowed, and where to allow it by hand. */
class PhoneSetup(private val context: Context) {
  private val packageName = context.packageName
  private val listener = ComponentName(context, GlintNotificationListener::class.java)
  private val musicPermission =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) Manifest.permission.READ_MEDIA_AUDIO
    else Manifest.permission.READ_EXTERNAL_STORAGE

  val items = listOf("notifications", "audio", "music", "battery", "dnd", "overlay")

  fun isAllowed(item: String): Boolean = try {
    when (item) {
      "notifications" -> Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners")
        .orEmpty().split(':').any { ComponentName.unflattenFromString(it) == listener }
      "audio" -> hasPermission(Manifest.permission.RECORD_AUDIO)
      "music" -> hasPermission(musicPermission)
      "battery" -> context.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(packageName)
      "dnd" -> context.getSystemService(NotificationManager::class.java).isNotificationPolicyAccessGranted
      "overlay" -> Settings.canDrawOverlays(context)
      else -> false
    }
  } catch (_: Throwable) {
    false
  }

  fun toJson(): String = JSONObject().apply { items.forEach { put(it, isAllowed(it)) } }.toString()

  /** The shell command that allows an item, or null when there is none for it. */
  fun command(item: String): String? = when (item) {
    "notifications" -> "cmd notification allow_listener ${listener.flattenToString()}"
    "audio" -> "pm grant $packageName ${Manifest.permission.RECORD_AUDIO}"
    "music" -> "pm grant $packageName $musicPermission"
    "battery" -> "cmd deviceidle whitelist +$packageName"
    "dnd" -> "cmd notification allow_dnd $packageName"
    "overlay" -> "appops set $packageName SYSTEM_ALERT_WINDOW allow"
    else -> null
  }

  /** Android's own page for an item. */
  fun settingsIntent(item: String): Intent {
    val app = Uri.fromParts("package", packageName, null)
    return when (item) {
      "notifications" -> Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
      "battery" -> Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
      "dnd" -> Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS)
      "overlay" -> Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, app)
      else -> Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app)
    }
  }

  private fun hasPermission(name: String) =
    context.checkSelfPermission(name) == PackageManager.PERMISSION_GRANTED
}
