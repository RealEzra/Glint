package com.ezra.glint

import android.content.ContentProvider
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.net.Uri
import android.os.Bundle
import android.os.Process
import android.provider.MediaStore
import java.io.File
import java.util.Timer
import kotlin.concurrent.schedule

/**
 * Reads what's inside a song with Glint's Rust code. It runs in a process of its own,
 * so a damaged file can never close Glint or stop the music.
 */
class SongFileProvider : ContentProvider() {
  private val rust by lazy { System.loadLibrary("glint_lib") }

  // Both take over the file descriptors and close them
  private external fun readDetails(song: Int, name: String): String?
  private external fun readLyrics(song: Int, name: String, lrc: Int): String?

  override fun onCreate() = true

  override fun call(method: String, arg: String?, extras: Bundle?): Bundle? {
    val context = context ?: return null
    val path = arg ?: return null
    val stuck = Timer(true)
    stuck.schedule(TIMEOUT_MS) { Process.killProcess(Process.myPid()) }
    try {
      val uri = findSong(context, path) ?: return null
      rust
      val song = context.contentResolver.openFileDescriptor(uri, "r")?.detachFd() ?: return null
      val name = File(path).name
      val json = when (method) {
        LYRICS -> readLyrics(song, name, LyricsFolder.open(context, path)?.detachFd() ?: -1)
        else -> readDetails(song, name)
      }
      return Bundle().apply { putString(RESULT, json) }
    } finally {
      stuck.cancel()
    }
  }

  /** Only songs in Android's music list can be read, whatever path the page asks for. */
  private fun findSong(context: Context, path: String): Uri? {
    val media = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
    val columns = arrayOf(MediaStore.Audio.Media._ID)
    val where = "${MediaStore.Audio.Media.DATA} = ? AND ${MediaStore.Audio.Media.IS_MUSIC} != 0"
    return context.contentResolver.query(media, columns, where, arrayOf(path), null)?.use {
      if (it.moveToFirst()) ContentUris.withAppendedId(media, it.getLong(0)) else null
    }
  }

  override fun query(uri: Uri, columns: Array<String>?, where: String?, args: Array<String>?, order: String?): Cursor? = null
  override fun getType(uri: Uri): String? = null
  override fun insert(uri: Uri, values: ContentValues?): Uri? = null
  override fun delete(uri: Uri, where: String?, args: Array<String>?) = 0
  override fun update(uri: Uri, values: ContentValues?, where: String?, args: Array<String>?) = 0

  companion object {
    private const val DETAILS = "details"
    private const val LYRICS = "lyrics"
    private const val RESULT = "json"
    private const val TIMEOUT_MS = 15_000L

    /** JSON with the song's details or lyrics, or null. Takes a moment, so not for the main thread. */
    fun read(context: Context, path: String, lyrics: Boolean): String? {
      // Android closes apps that hold a normal client when the other process stops
      val client = context.contentResolver.acquireUnstableContentProviderClient("${context.packageName}.songfile")
        ?: return null
      return client.use { it.call(if (lyrics) LYRICS else DETAILS, path, null)?.getString(RESULT) }
    }
  }
}
