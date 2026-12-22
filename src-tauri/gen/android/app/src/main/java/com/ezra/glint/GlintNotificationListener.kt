package com.ezra.glint

import android.service.notification.NotificationListenerService

/**
 * Required by Android's MediaSessionManager.getActiveSessions() so Glint
 * can read live now-playing metadata, artwork, and playback controls from
 * any media app on the device (Spotify, TIDAL, YouTube Music, VLC, etc.).
 */
class GlintNotificationListener : NotificationListenerService()
