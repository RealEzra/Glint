package com.ezra.glint

import android.Manifest
import android.content.ContentUris
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.os.Build
import android.provider.MediaStore
import android.util.Size
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/** Finds the music on this phone through Android's media database. */
class LocalLibrary(private val context: Context) {
  private val listing = Executors.newSingleThreadExecutor()
  private val covers = Executors.newFixedThreadPool(3)
  private val files = Executors.newSingleThreadExecutor()
  /** The last answer, until the page has read it. A big library is several megabytes. */
  private val batches = ConcurrentHashMap<Int, String>()

  val permission: String =
    if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_AUDIO
    else Manifest.permission.READ_EXTERNAL_STORAGE

  fun hasPermission(): Boolean =
    ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

  /** Answers from a background thread with the number of batches to read. */
  fun load(includeShort: Boolean, done: (batches: Int, error: String?) -> Unit) = listing.execute {
    try {
      val found = query(includeShort)
      batches.clear()
      found.forEachIndexed { i, batch -> batches[i] = batch }
      done(found.size, null)
    } catch (e: Exception) {
      done(0, "Android couldn't list your music: ${e.message ?: e.javaClass.simpleName}")
    }
  }

  fun batch(index: Int): String = batches.remove(index) ?: "[]"

  /** Stays the same until music on this phone is added, changed or removed. Empty when Android can't tell. */
  fun version(): String =
    try {
      when {
        Build.VERSION.SDK_INT >= 30 ->
          "${MediaStore.getVersion(context, MediaStore.VOLUME_EXTERNAL_PRIMARY)}:" +
            MediaStore.getExternalVolumeNames(context).sorted().joinToString { "$it ${MediaStore.getGeneration(context, it)}" }
        else -> "" // The version alone doesn't change with single files
      }
    } catch (_: Exception) {
      ""
    }

  /** Answers from a background thread with the song's cover, or null. */
  fun cover(mediaId: Long, done: (Bitmap?) -> Unit) = covers.execute {
    done(
      try {
        readCover(mediaId)
      } catch (_: Throwable) {
        null
      }
    )
  }

  /** Answers from a background thread with JSON about what's inside a song, or null. */
  fun songFile(path: String, lyrics: Boolean, done: (JSONObject?) -> Unit) = files.execute {
    done(
      try {
        SongFileProvider.read(context, path, lyrics)?.let(::JSONObject)
      } catch (_: Exception) {
        null
      }
    )
  }

  fun close() {
    files.shutdownNow()
    listing.shutdownNow()
    covers.shutdownNow()
  }

  private fun query(includeShort: Boolean): List<String> {
    val media = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
    val detailed = Build.VERSION.SDK_INT >= 30
    val columns = mutableListOf(
      MediaStore.Audio.Media._ID,
      MediaStore.Audio.Media.DATA,
      MediaStore.Audio.Media.TITLE,
      MediaStore.Audio.Media.ARTIST,
      MediaStore.Audio.Media.ALBUM,
      MediaStore.Audio.Media.DURATION,
      MediaStore.Audio.Media.YEAR,
      MediaStore.Audio.Media.TRACK,
      MediaStore.Audio.Media.DATE_ADDED
    )
    if (detailed) {
      columns += MediaStore.Audio.Media.ALBUM_ARTIST
      columns += MediaStore.Audio.Media.GENRE
    }
    var where = "${MediaStore.Audio.Media.IS_MUSIC} != 0"
    if (!includeShort) {
      where += " AND (${MediaStore.Audio.Media.DURATION} IS NULL OR ${MediaStore.Audio.Media.DURATION} >= $SHORT_MS)"
    }

    val result = mutableListOf<String>()
    var batch = JSONArray()
    val cursor = context.contentResolver.query(media, columns.toTypedArray(), where, null, null)
      ?: throw IllegalStateException("the media database isn't available")
    cursor.use { c ->
      fun text(i: Int) = c.getString(i)?.trim()?.takeUnless { it.isEmpty() || it == UNKNOWN }
      while (c.moveToNext()) {
        val path = c.getString(1) ?: continue
        val artist = text(3)
        // Android names the album after the folder when a file has no tags
        val album = text(4)?.takeUnless { artist == null && it == File(path).parentFile?.name }
        val number = c.getInt(7) // disc * 1000 + track
        val track = JSONObject()
          .put("path", path)
          .put("mediaId", c.getLong(0))
          .put("title", text(2) ?: File(path).nameWithoutExtension)
          .put("artist", artist ?: "Unknown Artist")
          .put("album", album ?: "")
          .put("durationMs", c.getLong(5))
          .put("addedAt", c.getLong(8))
        if (c.getInt(6) > 0) track.put("year", c.getInt(6))
        if (number >= 1000) track.put("discNumber", number / 1000)
        if (number % 1000 > 0) track.put("trackNumber", number % 1000)
        if (detailed) {
          text(9)?.let { track.put("albumArtist", it) }
          text(10)?.let { track.put("genre", it) }
        }
        batch.put(track)
        if (batch.length() == BATCH_SIZE) {
          result += batch.toString()
          batch = JSONArray()
        }
      }
    }
    if (batch.length() > 0) result += batch.toString()
    return result
  }

  private fun readCover(mediaId: Long): Bitmap? {
    val uri = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, mediaId)
    if (Build.VERSION.SDK_INT >= 29) {
      // Also finds cover images in the song's folder, and Android keeps a cache of them
      try {
        return context.contentResolver.loadThumbnail(uri, Size(COVER_PX, COVER_PX), null)
      } catch (_: java.io.IOException) {
        // no cover there, so look inside the file
      }
    }
    val retriever = MediaMetadataRetriever()
    try {
      retriever.setDataSource(context, uri)
      val bytes = retriever.embeddedPicture ?: return null
      val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
      options.inSampleSize = (minOf(options.outWidth, options.outHeight) / COVER_PX).coerceAtLeast(1)
      options.inJustDecodeBounds = false
      return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
    } finally {
      retriever.release()
    }
  }

  private companion object {
    const val UNKNOWN = "<unknown>"
    const val SHORT_MS = 30_000
    const val BATCH_SIZE = 500
    const val COVER_PX = 384
  }
}
