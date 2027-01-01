package com.ezra.glint

import android.content.Context
import org.json.JSONException
import org.json.JSONObject
import java.io.File

/**
 * Whether Glint's dev tools are on, and which data it uses. devtools.rs decides and writes the file. This reads it the
 * same way, because the page and the player need to know before Rust could tell them.
 */
object DevTools {
  /** With test data on, everything goes in here instead. */
  const val TEST_FOLDER = "test-data"

  data class State(val enabled: Boolean, val testData: Boolean)

  fun decide(settings: String?, development: Boolean): State {
    val saved = try {
      JSONObject(settings ?: "{}")
    } catch (_: JSONException) {
      JSONObject()
    }
    val enabled = development || saved.opt("enableDevToolsIKnowWhatImDoing") == true
    val choice = saved.opt(if (development) "dataInDevelopment" else "data")
    return State(enabled, enabled && if (development) choice != "mine" else choice == "test")
  }

  private fun settings(context: Context): String? =
    runCatching { File(context.dataDir, "devtools.json").readText() }.getOrNull()

  fun state(context: Context): State = decide(settings(context), BuildConfig.DEBUG)

  /** Where the player keeps its queue. */
  fun filesDir(context: Context): File =
    if (state(context).testData) File(context.dataDir, TEST_FOLDER).apply { mkdirs() } else context.filesDir

  fun json(context: Context): String {
    val settings = settings(context)
    val state = decide(settings, BuildConfig.DEBUG)
    // Without one, Rust is making the first test data right now
    val began = runCatching { JSONObject(settings ?: "{}").optJSONObject("began") }.getOrNull()
      ?: JSONObject().put("from", "copy").put("id", 1)
    return JSONObject()
      .put("enabled", state.enabled)
      .put("testData", state.testData)
      .put("development", BuildConfig.DEBUG)
      .put("reset", if (state.testData) began else JSONObject.NULL)
      .toString()
  }
}
