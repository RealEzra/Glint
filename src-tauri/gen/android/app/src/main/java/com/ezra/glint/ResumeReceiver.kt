package com.ezra.glint

import android.content.Context
import android.content.Intent
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaButtonReceiver

/** Play on a headset while Glint is closed. Android starts LocalPlaybackService for it, which carries on with the last queue. */
@OptIn(UnstableApi::class)
class ResumeReceiver : MediaButtonReceiver() {
  /** Android ends an app that starts its service for this and then plays nothing. */
  override fun shouldStartForegroundService(context: Context, intent: Intent): Boolean =
    SavedQueue(DevTools.filesDir(context)).offer() != null
}
