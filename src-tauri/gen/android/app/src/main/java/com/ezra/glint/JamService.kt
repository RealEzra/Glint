package com.ezra.glint

import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * Keeps the app's own process running while the page is in a Jam, also with the screen off.
 * LocalPlaybackService only keeps the player's process, and Android would freeze the page
 * that hears from the Jam. It does nothing else: the page still does all the work.
 */
class JamService : Service() {
  private var wakeLock: PowerManager.WakeLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    current = this
    val type = if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK else 0
    ServiceCompat.startForeground(this, NOTIFICATION, notification(), type)
    // The Jam may have ended before Android got here, and it insists on the line above either way
    if (!wanted) stopSelf()
    else if (wakeLock == null) {
      // Between two songs, and while the Jam is paused, the player doesn't keep the phone awake
      wakeLock = (getSystemService(Context.POWER_SERVICE) as PowerManager)
        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "glint:jam")
        .apply { acquire() }
    }
    return START_NOT_STICKY
  }

  /** Swiping Glint away ends its page, and the Jam with it. */
  override fun onTaskRemoved(rootIntent: Intent?) = stop(this)

  override fun onDestroy() {
    wakeLock?.release()
    wakeLock = null
    if (current === this) current = null
    super.onDestroy()
  }

  private fun notification() = NotificationCompat.Builder(this, CHANNEL)
    .setSmallIcon(R.drawable.ic_jam)
    .setContentTitle("You're in a Jam")
    .setContentText("Glint keeps you in sync with your friends.")
    .setContentIntent(
      PendingIntent.getActivity(
        this,
        0,
        Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
      )
    )
    .setOngoing(true)
    .setSilent(true)
    .build()

  /** All of this runs on the main thread. */
  companion object {
    private const val CHANNEL = "jam"
    private const val NOTIFICATION = 2001
    private var current: JamService? = null
    private var wanted = false

    /** False when Android doesn't allow it, such as when Glint isn't on the screen. */
    fun start(context: Context): Boolean {
      if (current != null && wanted) return true
      NotificationManagerCompat.from(context).createNotificationChannel(
        NotificationChannelCompat.Builder(CHANNEL, NotificationManagerCompat.IMPORTANCE_LOW).setName("Glint Jam").build()
      )
      wanted = true
      return try {
        ContextCompat.startForegroundService(context, Intent(context, JamService::class.java))
        true
      } catch (_: IllegalStateException) {
        wanted = false
        false
      }
    }

    fun stop(context: Context) {
      wanted = false
      if (current != null) context.stopService(Intent(context, JamService::class.java))
    }
  }
}
