package com.ezra.glint

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.ParcelFileDescriptor
import android.provider.DocumentsContract
import org.json.JSONObject
import java.io.File

/**
 * Finds the .lrc file next to a song. Since Android 10, apps can't see those with only access to music,
 * so the person can choose a folder that Glint may read. Android remembers the choice.
 */
object LyricsFolder {
  private const val PHONE_FILES = "com.android.externalstorage.documents"
  private val needed = Build.VERSION.SDK_INT >= 29

  /** Where the folder chooser starts. */
  val musicFolder: Uri = DocumentsContract.buildDocumentUri(PHONE_FILES, "primary:Music")

  private fun chosen(context: Context): Uri? =
    context.contentResolver.persistedUriPermissions
      .firstOrNull { it.isReadPermission && it.uri.authority == PHONE_FILES }?.uri

  /** False when the folder isn't on this phone or its memory card, such as one in an online drive. */
  fun choose(context: Context, folder: Uri): Boolean {
    if (folder.authority != PHONE_FILES) return false
    val old = chosen(context)
    context.contentResolver.takePersistableUriPermission(folder, Intent.FLAG_GRANT_READ_URI_PERMISSION)
    if (old != null && old != folder) release(context, old)
    return true
  }

  fun forget(context: Context) {
    chosen(context)?.let { release(context, it) }
  }

  private fun release(context: Context, folder: Uri) =
    context.contentResolver.releasePersistableUriPermission(folder, Intent.FLAG_GRANT_READ_URI_PERMISSION)

  /** `folder` is empty when none is chosen. */
  fun toJson(context: Context): JSONObject {
    val id = chosen(context)?.let(DocumentsContract::getTreeDocumentId)
    return JSONObject().put("needed", needed).put("folder", id?.let(::folderName) ?: "")
  }

  fun open(context: Context, songPath: String): ParcelFileDescriptor? {
    val folder = if (needed) chosen(context) ?: return null else null
    // Not every memory card treats these as the same name
    return listOf("lrc", "LRC", "Lrc").firstNotNullOfOrNull { ending ->
      try {
        if (folder != null) {
          val id = lyricsDocument(songPath, DocumentsContract.getTreeDocumentId(folder), ending)
          id?.let { context.contentResolver.openFileDescriptor(DocumentsContract.buildDocumentUriUsingTree(folder, it), "r") }
        } else {
          ParcelFileDescriptor.open(File(lyricsPath(songPath, ending)), ParcelFileDescriptor.MODE_READ_ONLY)
        }
      } catch (_: Exception) {
        null // most songs have no such file
      }
    }
  }
}

private fun lyricsPath(songPath: String, ending: String): String =
  "${songPath.substringBeforeLast('/')}/${File(songPath).nameWithoutExtension}.$ending"

/** Android's ID for the .lrc file of a song, or null when the song isn't in the folder. */
internal fun lyricsDocument(songPath: String, folderId: String, ending: String = "lrc"): String? {
  val path = lyricsPath(songPath, ending)
  if ("/../" in path) return null
  // /storage/emulated/0/Music/Song.mp3, or /storage/1234-ABCD/Song.mp3 on a memory card
  val match = Regex("^/storage/(?:emulated/\\d+|([^/]+))/(.+)$").find(path) ?: return null
  val id = "${match.groupValues[1].ifEmpty { "primary" }}:${match.groupValues[2]}"
  val inside = if (folderId.endsWith(":")) folderId else "$folderId/"
  return id.takeIf { it.startsWith(inside, ignoreCase = true) }
}

internal fun folderName(folderId: String): String = folderId.substringAfter(':').ifEmpty { "Memory card" }
