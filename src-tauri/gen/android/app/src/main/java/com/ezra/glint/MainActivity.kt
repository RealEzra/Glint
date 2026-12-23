package com.ezra.glint

import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.webkit.WebView
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  private lateinit var shizukuManager: ShizukuManager
  private val visualizer by lazy { AudioVisualizerCapture(applicationContext) }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
      navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT)
    )
    super.onCreate(savedInstanceState)

    shizukuManager = ShizukuManager(this)
    shizukuManager.init()

    val rootView = findViewById<View>(android.R.id.content)
    rootView?.setBackgroundColor(Color.parseColor("#0b0c10"))
    if (rootView != null) {
      ViewCompat.setOnApplyWindowInsetsListener(rootView) { view, insets ->
        val bars = insets.getInsets(
          WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
        )
        view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
        insets
      }
      ViewCompat.requestApplyInsets(rootView)
    }
  }

  override fun onPause() {
    visualizer.onPause()
    super.onPause()
  }

  override fun onResume() {
    super.onResume()
    visualizer.onResume()
  }

  override fun onDestroy() {
    visualizer.stop()
    if (::shizukuManager.isInitialized) {
      shizukuManager.destroy()
    }
    super.onDestroy()
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    if (!::shizukuManager.isInitialized) {
      shizukuManager = ShizukuManager(this)
      shizukuManager.init()
    }
    webView.addJavascriptInterface(GlintMediaBridge(this, shizukuManager, visualizer), "__GLINT_ANDROID__")
  }
}
