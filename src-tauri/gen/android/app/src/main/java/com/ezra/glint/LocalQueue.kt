package com.ezra.glint

import kotlin.random.Random

/** Playback order for local files. Follows the same rules as src/lib/local/localQueue.ts. */
class LocalQueue<T : Any>(private val random: Random = Random.Default) {
  var current: T? = null
    private set
  var upcoming: MutableList<T> = mutableListOf()
    private set
  var history: MutableList<T> = mutableListOf()
    private set
  var shuffle = false
    private set
  /** "off", "context" or "track". */
  var repeat = "off"
    set(value) {
      field = value
      nextLap = null
    }

  /** Every loaded track in its original order. */
  private var all: MutableList<T> = mutableListOf()
  /** The order for the next round, chosen early so its first song can be prepared. */
  private var nextLap: List<T>? = null

  /** Starts a new queue. With a valid `startIndex`, that track plays first. */
  fun load(tracks: List<T>, startIndex: Int = -1, shuffle: Boolean? = null): T? {
    if (shuffle != null) this.shuffle = shuffle
    nextLap = null
    all = tracks.toMutableList()
    history = mutableListOf()
    if (startIndex in tracks.indices) {
      val before = tracks.subList(0, startIndex)
      val after = tracks.subList(startIndex + 1, tracks.size)
      current = tracks[startIndex]
      if (this.shuffle) {
        upcoming = arrange(before + after)
      } else {
        history = before.toMutableList()
        upcoming = after.toMutableList()
      }
      return current
    }
    upcoming = arrange(tracks)
    current = upcoming.removeFirstItem()
    return current
  }

  fun append(tracks: List<T>) {
    nextLap = null
    all.addAll(tracks)
    upcoming.addAll(arrange(tracks))
  }

  /** Plays these right after the current track, in the given order even while shuffling. */
  fun playNext(tracks: List<T>) {
    nextLap = null
    all.addAll(all.indexOfFirst { it === current } + 1, tracks)
    upcoming.addAll(0, tracks)
  }

  fun clear() {
    load(emptyList())
  }

  /** The track `next()` would move to. */
  fun peekNext(): T? {
    upcoming.firstOrNull()?.let { return it }
    if (repeat != "context") return null
    return (nextLap ?: arrange(all).also { nextLap = it }).firstOrNull()
  }

  fun next(): T? {
    if (peekNext() == null) return null
    if (upcoming.isEmpty()) upcoming = nextLap.orEmpty().toMutableList()
    nextLap = null
    current?.let { history.add(it) }
    current = upcoming.removeFirstItem()
    return current
  }

  fun previous(): T? {
    if (history.isEmpty()) return null
    nextLap = null
    current?.let { upcoming.add(0, it) }
    current = history.removeAt(history.size - 1)
    return current
  }

  /** Plays an upcoming track, passing over the ones before it. */
  fun jumpTo(index: Int): T? {
    if (index !in upcoming.indices) return null
    nextLap = null
    current?.let { history.add(it) }
    history.addAll(upcoming.subList(0, index))
    current = upcoming[index]
    upcoming = upcoming.subList(index + 1, upcoming.size).toMutableList()
    return current
  }

  fun removeAt(index: Int) {
    if (index !in upcoming.indices) return
    nextLap = null
    val removed = upcoming.removeAt(index)
    all.removeAll { it === removed }
  }

  /** Drops the current track for good, e.g. because it cannot be played. */
  fun discardCurrent(): T? {
    val dropped = current
    nextLap = null
    all.removeAll { it === dropped }
    current = null
    return next()
  }

  fun move(from: Int, to: Int) {
    if (from !in upcoming.indices || to !in upcoming.indices) return
    upcoming.add(to, upcoming.removeAt(from))
  }

  fun changeShuffle(on: Boolean) {
    shuffle = on
    nextLap = null
    if (on) {
      upcoming = arrange(upcoming)
    } else if (all.isNotEmpty()) {
      // Carry on from the current track, and leave the ones before it for last
      val position = java.util.IdentityHashMap<T, Int>()
      all.forEachIndexed { i, track -> position[track] = i }
      val start = current?.let { position[it] } ?: 0
      upcoming.sortBy { ((position[it] ?: 0) - start + all.size) % all.size }
    }
  }

  private fun arrange(tracks: List<T>): MutableList<T> =
    (if (shuffle) tracks.shuffled(random) else tracks).toMutableList()

  // Not removeFirst(): built against SDK 35+, that crashes on older phones
  private fun MutableList<T>.removeFirstItem(): T? = if (isEmpty()) null else removeAt(0)
}
