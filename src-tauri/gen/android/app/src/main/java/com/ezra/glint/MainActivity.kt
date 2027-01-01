package com.ezra.glint

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.graphics.Color
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.provider.DocumentsContract
import android.provider.Settings
import android.util.Base64
import android.view.View
import android.view.WindowManager
import android.webkit.WebView
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONObject
import kotlin.concurrent.thread

class MainActivity : TauriActivity() {
  private lateinit var shizukuManager: ShizukuManager
  private val visualizer by lazy { AudioVisualizerCapture(applicationContext) }
  private val player by lazy {
    LocalPlaybackClient(
      applicationContext,
      onChange = { sendToPage("glint-local-playback") },
      onButton = { action, positionMs ->
        sendToPage("glint-media-button", JSONObject().put("action", action).put("positionMs", positionMs))
      }
    )
  }
  private val library by lazy { LocalLibrary(applicationContext) }
  private val windowPrefs by lazy { getSharedPreferences("glint_window", Context.MODE_PRIVATE) }
  private var fileContents: ByteArray? = null
  // This type keeps the file name as it is. Others can get a second extension.
  private val filePicker =
    registerForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")) { uri -> writeFile(uri) }
  // Gallery apps look for this type
  private val picturePicker =
    registerForActivityResult(ActivityResultContracts.CreateDocument("image/png")) { uri -> writeFile(uri) }
  private val lyricsFolderPicker =
    registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri -> useLyricsFolder(uri) }
  private var webView: WebView? = null
  private val audioManager by lazy { getSystemService(Context.AUDIO_SERVICE) as AudioManager }
  /** Tells the page when headphones or a speaker come and go, so it doesn't have to keep asking. */
  private val outputWatcher = object : AudioDeviceCallback() {
    override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>?) = sendToPage("glint-audio-output")
    override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>?) = sendToPage("glint-audio-output")
  }
  private var fullscreen = true
  private var dock: DockOptions? = null
  private var started = false
  private var inJam = false
  val jamSocket = JamSocket { sendToPage("glint-jam-socket", it) }
  private val ticker = Handler(Looper.getMainLooper())

  @Volatile
  private var dockRequested = false

  /** Space the page must keep clear of bars and the camera cutout, in CSS pixels. */
  @Volatile
  var safeAreaJson: String = "{}"
    private set

  override fun onCreate(savedInstanceState: Bundle?) {
    // Remembered natively, so the bars and the background don't flash before the page loads
    val bars =
      if (windowPrefs.getBoolean("light", false)) SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)
      else SystemBarStyle.dark(Color.TRANSPARENT)
    enableEdgeToEdge(statusBarStyle = bars, navigationBarStyle = bars)
    super.onCreate(savedInstanceState)
    fullscreen = windowPrefs.getBoolean("fullscreen", true)
    applySystemBars()

    shizukuManager = ShizukuManager(this)
    shizukuManager.init()
    DockMode.activity = this
    DockMode.watchCharger(this)
    DockMode.setQuiet(this, false)
    val fromRecents = intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0
    if (savedInstanceState == null && !fromRecents) handleDockIntent(intent)

    val rootView = findViewById<View>(android.R.id.content)
    rootView?.setBackgroundColor(startColor())
    if (rootView != null) {
      ViewCompat.setOnApplyWindowInsetsListener(rootView) { view, insets ->
        val bars = insets.getInsets(
          WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
        )
        // The page draws behind the bars and cutout, and pads its own content
        publishSafeArea(bars, view.resources.displayMetrics.density)
        insets
      }
      ViewCompat.requestApplyInsets(rootView)
    }
  }

  fun setFullscreen(enabled: Boolean, lightTheme: Boolean) {
    fullscreen = enabled
    windowPrefs.edit().putBoolean("fullscreen", enabled).putBoolean("light", lightTheme).apply()
    // Android keeps this for the next start too
    if (Build.VERSION.SDK_INT >= 31) {
      splashScreen.setSplashScreenTheme(if (lightTheme) R.style.Theme_glint_Light else R.style.Theme_glint)
    }
    WindowCompat.getInsetsController(window, window.decorView).apply {
      isAppearanceLightStatusBars = lightTheme
      isAppearanceLightNavigationBars = lightTheme
    }
    applySystemBars()
  }

  /** 0 leaves the choice to Android. */
  fun limitRefreshRate(hz: Int) {
    window.attributes = window.attributes.apply { preferredRefreshRate = hz.toFloat() }
  }

  /** Takes #rrggbb. */
  fun rememberBackground(color: String) {
    if (!Regex("#[0-9a-f]{6}").matches(color)) return
    windowPrefs.edit().putString("background", color).apply()
    findViewById<View>(android.R.id.content)?.setBackgroundColor(startColor())
  }

  /** The page's background from last time. */
  private fun startColor(): Int = Color.parseColor(windowPrefs.getString("background", null) ?: "#08090c")

  /** Sends an event to the page. Safe to call from any thread. */
  fun sendToPage(event: String, detail: JSONObject? = null) {
    runOnUiThread {
      webView?.evaluateJavascript("window.dispatchEvent(new CustomEvent('$event',{detail:$detail}))", null)
    }
  }

  /** Text is saved as it is. Pictures arrive as base64, since the page can only send text. */
  fun saveFile(name: String, contents: String) {
    val picture = name.endsWith(".png")
    val bytes = try {
      if (picture) Base64.decode(contents, Base64.DEFAULT) else contents.toByteArray()
    } catch (_: IllegalArgumentException) {
      return sendFileResult("error")
    }
    runOnUiThread { pickFile(if (picture) picturePicker else filePicker, name, bytes) }
  }

  private fun pickFile(picker: ActivityResultLauncher<String>, name: String, bytes: ByteArray) {
    fileContents = bytes
    try {
      picker.launch(name)
    } catch (_: Throwable) {
      fileContents = null
      sendFileResult("error") // no app on this phone can choose a folder
    }
  }

  private fun writeFile(uri: Uri?) {
    val contents = fileContents
    fileContents = null
    if (uri == null) return sendFileResult("cancelled")
    thread {
      val saved = contents != null && try {
        contentResolver.openOutputStream(uri, "wt")!!.use { it.write(contents) }
        true
      } catch (_: Throwable) {
        false
      }
      // Android has already made the file, and an empty one could be mistaken for a saved one
      if (!saved) runCatching { DocumentsContract.deleteDocument(contentResolver, uri) }
      sendFileResult(if (saved) "saved" else "error")
    }
  }

  private fun sendFileResult(result: String) =
    sendToPage("glint-file-saved", JSONObject().put("result", result))

  fun chooseLyricsFolder() = runOnUiThread {
    try {
      lyricsFolderPicker.launch(LyricsFolder.musicFolder)
    } catch (_: Throwable) {
      sendLyricsFolderResult("error") // no app on this phone can choose a folder
    }
  }

  private fun useLyricsFolder(uri: Uri?) {
    if (uri == null) return sendLyricsFolderResult("cancelled")
    val chosen = try {
      LyricsFolder.choose(this, uri)
    } catch (_: SecurityException) {
      false
    }
    sendLyricsFolderResult(if (chosen) "chosen" else "error")
  }

  private fun sendLyricsFolderResult(result: String) =
    sendToPage("glint-lyrics-folder", JSONObject().put("result", result))

  fun requestMusicPermission(library: LocalLibrary) {
    val asked = windowPrefs.getBoolean("music_asked", false)
    val couldAsk = shouldShowRequestPermissionRationale(library.permission)
    windowPrefs.edit().putBoolean("music_asked", true).apply()
    requestPermissions(arrayOf(library.permission)) {
      // Android stops showing its prompt after two refusals, so only its settings can help then
      val blocked = asked && !couldAsk && !shouldShowRequestPermissionRationale(library.permission)
      if (!library.hasPermission() && blocked) {
        startActivity(
          Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null))
        )
      }
      sendToPage("glint-music-permission")
    }
  }

  /** Applies to Glint's own window only, so Android undoes all of it when Glint closes. Null leaves dock mode. */
  fun setDock(options: DockOptions?) {
    if (options == dock) return
    dock = options
    if (options != null) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    window.attributes = window.attributes.apply {
      screenBrightness = options?.brightness ?: WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
    }
    requestedOrientation =
      if (options?.landscape == true) ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
      else ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
    applySystemBars()
    updateQuiet()
  }

  /** While the page is in a Jam, it keeps running with the screen off or behind other apps. */
  fun setInJam(on: Boolean) {
    if (on) inJam = JamService.start(this)
    else {
      inJam = false
      JamService.stop(this)
    }
    updateTicks()
  }

  /** Android slows down the timers of a page that nobody sees, and a Jam needs one every second. */
  private fun updateTicks() {
    ticker.removeCallbacksAndMessages(null)
    if (started || !inJam) return
    ticker.postDelayed(object : Runnable {
      override fun run() {
        sendToPage("glint-jam-tick")
        ticker.postDelayed(this, 1000)
      }
    }, 1000)
  }

  private fun updateQuiet() = DockMode.setQuiet(this, started && dock?.quiet == true)

  private fun handleDockIntent(intent: Intent?) {
    if (intent?.action != DockMode.ACTION_OPEN) return
    dockRequested = true
    sendToPage("glint-dock", JSONObject().put("open", true))
  }

  /** True once after the charger opened Glint. The page may still be loading when that happens. */
  fun takeDockRequest(): Boolean = dockRequested.also { dockRequested = false }

  fun closeDock() {
    dockRequested = false
    sendToPage("glint-dock", JSONObject().put("open", false))
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    handleDockIntent(intent)
  }

  override fun onStart() {
    super.onStart()
    started = true
    audioManager.registerAudioDeviceCallback(outputWatcher, null)
    updateQuiet()
    updateTicks()
  }

  override fun onStop() {
    started = false
    updateTicks()
    audioManager.unregisterAudioDeviceCallback(outputWatcher)
    updateQuiet()
    super.onStop()
  }

  private fun applySystemBars() {
    val controller = WindowCompat.getInsetsController(window, window.decorView)
    if (fullscreen || dock != null) {
      controller.systemBarsBehavior =
        WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
      controller.hide(WindowInsetsCompat.Type.systemBars())
    } else {
      controller.show(WindowInsetsCompat.Type.systemBars())
    }
  }

  private fun publishSafeArea(insets: Insets, density: Float) {
    val json = JSONObject()
      .put("top", insets.top / density)
      .put("right", insets.right / density)
      .put("bottom", insets.bottom / density)
      .put("left", insets.left / density)
      .toString()
    if (json == safeAreaJson) return
    safeAreaJson = json
    webView?.evaluateJavascript("window.dispatchEvent(new Event('glint-safe-area'))", null)
  }

  /** Ends every process of Glint, so nothing keeps files of the other data open, and opens it again. */
  fun restartApp() {
    val again = packageManager.getLaunchIntentForPackage(packageName)?.component?.let(Intent::makeRestartActivityTask) ?: return
    stopService(Intent(this, LocalPlaybackService::class.java))
    setInJam(false)
    val manager = getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
    val own = Process.myPid()
    manager.runningAppProcesses?.forEach { if (it.uid == Process.myUid() && it.pid != own) Process.killProcess(it.pid) }
    startActivity(again)
    Runtime.getRuntime().exit(0)
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    // Some phones bring the bars back after a system dialog or app switch
    if (hasFocus) applySystemBars()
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
    if (DockMode.activity === this) DockMode.activity = null
    setInJam(false)
    jamSocket.close()
    player.release()
    library.close()
    webView = null
    visualizer.stop()
    if (::shizukuManager.isInitialized) {
      shizukuManager.destroy()
    }
    super.onDestroy()
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    this.webView = webView
    webView.setBackgroundColor(startColor())
    player.reconnect()
    if (!::shizukuManager.isInitialized) {
      shizukuManager = ShizukuManager(this)
      shizukuManager.init()
    }
    webView.addJavascriptInterface(GlintMediaBridge(this, shizukuManager, visualizer, library, player), "__GLINT_ANDROID__")
  }
}
