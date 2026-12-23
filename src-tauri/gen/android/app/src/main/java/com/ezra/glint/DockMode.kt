package com.ezra.glint

import android.app.AutomaticZenRule
import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.Build
import android.service.notification.Condition
import androidx.core.content.ContextCompat

/** What the page asked for while the Ambient player is open. */
data class DockOptions(val quiet: Boolean, val brightness: Float, val landscape: Boolean)

/**
 * The parts of dock mode that outlive a screen: Do Not Disturb, and opening when the phone starts charging.
 * Shared by the activity and the notification listener, which Android keeps running in the background.
 */
object DockMode {
  const val ACTION_OPEN = "com.ezra.glint.OPEN_DOCK"
  private const val PREFS = "glint_dock"
  private const val KEY_ON_CHARGE = "open_on_charge"
  private const val KEY_QUIET = "quiet"

  /** The open activity, so unplugging can close the player it opened. */
  @Volatile
  var activity: MainActivity? = null

  private var watching = false

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  /**
   * Turns Glint's own Do Not Disturb rule on or off. The user's Do Not Disturb is separate,
   * so whatever they had before stays as it was.
   */
  @Synchronized
  fun setQuiet(context: Context, on: Boolean) {
    try {
      val manager = context.getSystemService(NotificationManager::class.java)
      if (!manager.isNotificationPolicyAccessGranted) return
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) setRule(context, manager, on)
      else setFilter(context, manager, on)
    } catch (_: Throwable) {
    }
  }

  @androidx.annotation.RequiresApi(Build.VERSION_CODES.Q)
  private fun setRule(context: Context, manager: NotificationManager, on: Boolean) {
    val existing = manager.automaticZenRules.entries.firstOrNull()
    if (existing == null && !on) return
    val condition = existing?.value?.conditionId ?: Uri.parse("condition://${context.packageName}/dock")
    val id = existing?.key ?: manager.addAutomaticZenRule(
      AutomaticZenRule(
        "Glint dock mode", null, ComponentName(context, MainActivity::class.java), condition, null,
        NotificationManager.INTERRUPTION_FILTER_PRIORITY, true
      )
    )
    val state = if (on) Condition.STATE_TRUE else Condition.STATE_FALSE
    manager.setAutomaticZenRuleState(id, Condition(condition, "Glint is docked", state))
  }

  /** Before Android 10 there is one switch for everything, so only undo it when Glint turned it on. */
  private fun setFilter(context: Context, manager: NotificationManager, on: Boolean) {
    val prefs = prefs(context)
    if (on) {
      if (manager.currentInterruptionFilter != NotificationManager.INTERRUPTION_FILTER_ALL) return
      prefs.edit().putBoolean(KEY_QUIET, true).commit()
      manager.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_PRIORITY)
    } else if (prefs.getBoolean(KEY_QUIET, false)) {
      manager.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_ALL)
      prefs.edit().remove(KEY_QUIET).commit()
    }
  }

  fun setOpenOnCharge(context: Context, enabled: Boolean) {
    prefs(context).edit().putBoolean(KEY_ON_CHARGE, enabled).apply()
  }

  /** Follows the charger for as long as Glint's process runs. Safe to call more than once. */
  @Synchronized
  fun watchCharger(context: Context) {
    if (watching) return
    watching = true
    val app = context.applicationContext
    val receiver = object : BroadcastReceiver() {
      override fun onReceive(ignored: Context?, intent: Intent?) {
        if (intent?.action == Intent.ACTION_POWER_DISCONNECTED) {
          activity?.closeDock()
        } else if (prefs(app).getBoolean(KEY_ON_CHARGE, false)) {
          try {
            app.startActivity(
              Intent(app, MainActivity::class.java).setAction(ACTION_OPEN).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            )
          } catch (_: Throwable) {
          }
        }
      }
    }
    val filter = IntentFilter(Intent.ACTION_POWER_CONNECTED).apply { addAction(Intent.ACTION_POWER_DISCONNECTED) }
    ContextCompat.registerReceiver(app, receiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
  }
}
