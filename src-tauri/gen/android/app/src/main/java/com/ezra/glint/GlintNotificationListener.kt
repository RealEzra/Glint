package com.ezra.glint

import android.service.notification.NotificationListenerService

/**
 * Required by Android's MediaSessionManager.getActiveSessions() so Glint
 * can read live now-playing metadata, artwork, and playback controls from
 * any media app on the device (Spotify, TIDAL, YouTube Music, VLC, etc.).
 */
class GlintNotificationListener : NotificationListenerService() {
  override fun onListenerConnected() {
    // Android restarts this by itself, so it can clean up if Glint was closed while docked
    if (DockMode.activity == null) DockMode.setQuiet(this, false)
    DockMode.watchCharger(this)
  }
}
