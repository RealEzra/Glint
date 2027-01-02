package com.ezra.glint

import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * The last queue, kept so it can carry on after Glint or the phone restarts. LocalPlaybackService
 * writes it, and the app reads it from its own process. The whole queue can be long, so the song
 * and position, which change more often, are in a small file of their own.
 */
class SavedQueue(dir: File) {
  private val queueFile = File(dir, "last-queue.json")
  private val placeFile = File(dir, "last-queue-place.json")
  private val soundFile = File(dir, "last-sound.json")

  /** `queue` looks like QueueSnapshot in src/lib/local/localQueue.ts. */
  @Synchronized
  fun writeQueue(queue: JSONObject) = write(queueFile, queue)

  /** {track, upcoming, positionMs, finished} */
  @Synchronized
  fun writePlace(place: JSONObject) = write(placeFile, place)

  /** Speed, equalizer and so on, which the page sends with each queue. Without the page it's the last ones. */
  @Synchronized
  fun writeSound(sound: JSONObject) = write(soundFile, sound)

  fun readSound(): JSONObject? = read(soundFile)

  fun readQueue(): JSONObject? = read(queueFile)

  /** Where the song was, or 0 when the saved place belongs to another song. */
  fun positionIn(track: JSONObject): Long {
    val place = read(placeFile) ?: return 0
    return if (place.optJSONObject("track")?.optString("path") == track.optString("path")) place.optLong("positionMs") else 0
  }

  /** {track, upcoming}, or null when there's nothing left to play. */
  fun offer(): JSONObject? = read(placeFile)?.takeIf { !it.optBoolean("finished") && it.has("track") && queueFile.exists() }

  @Synchronized
  fun forget() {
    placeFile.delete()
    queueFile.delete()
  }

  private fun read(file: File): JSONObject? = try {
    JSONObject(file.readText())
  } catch (_: Exception) {
    null // missing or damaged
  }

  /** Replaces the file in one step, so a crash can't leave half of it. */
  private fun write(file: File, json: JSONObject) {
    try {
      val temp = File(file.path + ".tmp")
      temp.writeText(json.toString())
      temp.renameTo(file)
    } catch (_: Exception) {
      // Music matters more than remembering it
    }
  }

  companion object {
    fun <T : Any> toJson(queue: LocalQueue.Snapshot<T>, track: (T) -> JSONObject): JSONObject = JSONObject()
      .put("songs", JSONArray(queue.songs.map(track)))
      .put("history", JSONArray(queue.history))
      .put("unheard", queue.unheard)
      .put("passed", JSONArray(queue.passed))
      .put("current", queue.current)
      .put("upcoming", JSONArray(queue.upcoming))
      .put("shuffle", queue.shuffle)
      .put("repeat", queue.repeat)

    /** Null when it can't be used. */
    fun <T : Any> fromJson(json: JSONObject, entry: (JSONObject) -> T): LocalQueue.Snapshot<T>? = try {
      val songs = json.getJSONArray("songs").let { list -> List(list.length()) { entry(list.getJSONObject(it)) } }
      fun places(name: String) = json.getJSONArray(name).let { list -> List(list.length()) { list.getInt(it) } }
        .filter { it in songs.indices }
      val current = json.getInt("current")
      if (current !in songs.indices) null
      else LocalQueue.Snapshot(songs, places("history"), current, places("upcoming"), json.optBoolean("shuffle"), json.optString("repeat", "off"), json.optInt("unheard"),
        json.optJSONArray("passed")?.let { list -> List(list.length()) { list.optInt(it, -1) } }.orEmpty())
    } catch (_: Exception) {
      null
    }
  }
}
