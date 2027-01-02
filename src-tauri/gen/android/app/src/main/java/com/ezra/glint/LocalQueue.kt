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
  /** How many songs at the start of the history came before the one that was picked. Previous goes back to them, but nobody heard them. */
  var unheard = 0
    private set
  /** Places in the history of songs that a jump passed over. Previous goes back to them too, but nobody heard them. */
  private var passed = mutableSetOf<Int>()
  var shuffle = false
    private set
  /** "off", "context" or "track". */
  var repeat = "off"
    set(value) {
      field = value
      nextLap = null
    }

  /** A whole queue as plain data: songs once, in their original order, and positions in that list. */
  class Snapshot<T>(
    val songs: List<T>,
    val history: List<Int>,
    val current: Int,
    val upcoming: List<Int>,
    val shuffle: Boolean,
    val repeat: String,
    /** How many songs at the start of the history nobody heard. */
    val unheard: Int = 0,
    /** Places in the history of songs that a jump passed over. */
    val passed: List<Int> = emptyList()
  )

  /** Songs taken out of or moved within `upcoming`, with enough to put them back. */
  private class Edit<T>(
    val songs: List<T>,
    val moved: Boolean,
    /** The song that came right after them, which finds the place again once others have played. */
    val before: T?,
    val index: Int,
    /** Every loaded track before the edit. */
    val all: List<T>,
    /** The whole queue from before another one replaced it. */
    val last: LastQueue<T>? = null
  )

  /** Where the music was when its queue was replaced. */
  class Place(val positionMs: Long, val isPlaying: Boolean)

  private class LastQueue<T>(
    val history: MutableList<T>,
    val unheard: Int,
    val passed: MutableSet<Int>,
    val current: T,
    val upcoming: MutableList<T>,
    val shuffle: Boolean,
    val place: Place,
    /** What replaced it. Songs that were added after that aren't in here. */
    val by: Set<T>
  )

  private val edits = ArrayDeque<Edit<T>>()
  val canUndo get() = edits.isNotEmpty()

  /** Songs in a row that couldn't be played, and where each one was in `all`. */
  private val broken = mutableListOf<Pair<T, Int>>()
  val brokenCount get() = broken.size

  /** Every loaded track in its original order. */
  private var all: MutableList<T> = mutableListOf()
  /** The order for the next round, chosen early so its first song can be prepared. */
  private var nextLap: List<T>? = null

  /** Starts a new queue. With a valid `startIndex`, that track plays first. */
  fun load(tracks: List<T>, startIndex: Int = -1, shuffle: Boolean? = null): T? {
    if (shuffle != null) this.shuffle = shuffle
    nextLap = null
    edits.clear()
    broken.clear()
    all = tracks.toMutableList()
    history = mutableListOf()
    unheard = 0
    passed = mutableSetOf()
    if (startIndex in tracks.indices) {
      val before = tracks.subList(0, startIndex)
      val after = tracks.subList(startIndex + 1, tracks.size)
      current = tracks[startIndex]
      if (this.shuffle) {
        upcoming = arrange(before + after)
      } else {
        history = before.toMutableList()
        unheard = before.size
        upcoming = after.toMutableList()
      }
      return current
    }
    upcoming = arrange(tracks)
    current = upcoming.removeFirstItem()
    return current
  }

  /** Like `load()`, but Undo can bring back the queue that was there, at its place. */
  fun replace(tracks: List<T>, place: Place, startIndex: Int = -1, shuffle: Boolean? = null): T? {
    val playing = current
    val kept = edits.toMutableList()
    if (playing != null && (upcoming.isNotEmpty() || (repeat == "context" && all.size > 1))) {
      kept.add(Edit(emptyList(), false, null, 0, all, LastQueue(history, unheard, passed, playing, upcoming, this.shuffle, place, identitySet(tracks))))
      if (kept.count { it.last != null } > LAST_QUEUES) kept.subList(0, kept.indexOfFirst { it.last != null } + 1).clear()
    } else {
      // Nothing gets lost now, so the queue before this one is still the one to go back to
      kept.subList(kept.indexOfLast { it.last != null } + 1, kept.size).clear()
    }
    val first = load(tracks, startIndex, shuffle)
    edits.addAll(kept)
    return first
  }

  /** Undo stays within the queue that's here now. */
  fun forgetLastQueues() {
    while (edits.any { it.last != null }) edits.removeAt(0)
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

  /** Empties `upcoming` and lets the current track finish. */
  fun clearUpcoming() {
    if (upcoming.isEmpty()) return
    remember(upcoming, moved = false, before = null, index = 0)
    nextLap = null
    upcoming = mutableListOf()
    // The songs before it go too, or repeating would bring them back
    all = listOfNotNull(current).toMutableList()
  }

  /**
   * Takes back the last removal, move or clearing. Songs that played since then stay played.
   * When that brings back a whole queue, it returns where its song was.
   */
  fun undo(): Place? {
    if (edits.isEmpty()) return null
    val edit = edits.removeAt(edits.size - 1)
    nextLap = null
    edit.last?.let { last ->
      // Such as songs that were queued since then
      val added = upcoming.filter { it !in last.by }
      all = (edit.all + added).toMutableList()
      history = last.history
      unheard = last.unheard
      passed = last.passed
      current = last.current
      upcoming = (last.upcoming + added).toMutableList()
      shuffle = last.shuffle
      broken.clear()
      return last.place
    }
    var songs = edit.songs
    if (edit.moved) {
      songs = songs.filter { song -> upcoming.any { it === song } }
      upcoming.removeAll { here -> songs.any { it === here } }
    } else {
      // Songs added since then come after the ones that were there
      val known = identitySet(edit.all)
      all = (edit.all + all.filter { it !in known }).toMutableList()
    }
    val found = edit.before?.let { next -> upcoming.indexOfFirst { it === next } } ?: -1
    upcoming.addAll(if (found >= 0) found else edit.index.coerceAtMost(upcoming.size), songs)
    return null
  }

  fun snapshot(): Snapshot<T>? {
    val playing = current ?: return null
    val position = java.util.IdentityHashMap<T, Int>()
    all.forEachIndexed { i, track -> position[track] = i }
    val songs = all.toMutableList()
    // Songs that were taken out can still be in the history. Only the rest is worth keeping.
    val firstKept = (history.size - HISTORY_KEPT).coerceAtLeast(unheard)
    val kept = mutableListOf<Int>()
    val skipped = mutableListOf<Int>()
    var above = 0
    history.forEachIndexed { i, track ->
      val place = position[track]
      if (place != null && (i < unheard || i >= firstKept)) {
        if (i < unheard) above++
        if (i in passed) skipped.add(kept.size)
        kept.add(place)
      }
    }
    fun at(track: T) = position.getOrPut(track) { songs.add(track); songs.size - 1 }
    return Snapshot(songs, kept, at(playing), upcoming.map(::at), shuffle, repeat, above, skipped)
  }

  fun restore(saved: Snapshot<T>): T? {
    load(saved.songs, saved.current, shuffle = false)
    shuffle = saved.shuffle
    repeat = saved.repeat
    history = saved.history.map { saved.songs[it] }.toMutableList()
    unheard = saved.unheard.coerceIn(0, history.size)
    passed = saved.passed.toMutableSet()
    upcoming = saved.upcoming.map { saved.songs[it] }.toMutableList()
    return current
  }

  /** The track `next()` would move to. */
  fun peekNext(): T? {
    upcoming.firstOrNull()?.let { return it }
    if (repeat != "context") return null
    return (nextLap ?: arrange(all).also { nextLap = it }).firstOrNull()
  }

  fun next(): T? {
    if (peekNext() == null) return null
    if (upcoming.isEmpty()) {
      upcoming = nextLap.orEmpty().toMutableList()
      // They're all in this round. That doesn't mean that anyone heard them in the last one.
      passed.addAll(0 until unheard)
      unheard = 0
    }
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
    passed.remove(history.size)
    unheard = unheard.coerceAtMost(history.size)
    return current
  }

  /** Plays an upcoming track, passing over the ones before it. */
  fun jumpTo(index: Int): T? {
    if (index !in upcoming.indices) return null
    nextLap = null
    current?.let { history.add(it) }
    for (track in upcoming.subList(0, index)) {
      passed.add(history.size)
      history.add(track)
    }
    current = upcoming[index]
    upcoming = upcoming.subList(index + 1, upcoming.size).toMutableList()
    return current
  }

  /** The last songs that were really played, newest first. */
  fun recent(most: Int): List<T> =
    (history.size - 1 downTo unheard).asSequence().filter { it !in passed }.take(most).map { history[it] }.toList()

  fun removeAt(index: Int) {
    if (index !in upcoming.indices) return
    remember(listOf(upcoming[index]), moved = false, before = upcoming.getOrNull(index + 1), index = index)
    nextLap = null
    val removed = upcoming.removeAt(index)
    all.removeAll { it === removed }
  }

  /** Takes out the current track because it can't be played. `restoreBroken()` can still bring it back. */
  fun discardCurrent(): T? {
    val dropped = current
    if (dropped != null) broken.add(dropped to all.indexOfFirst { it === dropped })
    nextLap = null
    all.removeAll { it === dropped }
    current = null
    return next()
  }

  /** Something plays again, so the songs that didn't stay out. */
  fun forgetBroken() = broken.clear()

  /** Puts the songs that couldn't be played back where they were, and goes back to the first one. */
  fun restoreBroken() {
    nextLap = null
    for ((track, index) in broken.asReversed()) {
      current?.let { upcoming.add(0, it) }
      current = track
      if (all.none { it === track }) all.add(index.coerceIn(0, all.size), track)
    }
    broken.clear()
  }

  fun move(from: Int, to: Int) {
    if (from == to || from !in upcoming.indices || to !in upcoming.indices) return
    remember(listOf(upcoming[from]), moved = true, before = upcoming.getOrNull(from + 1), index = from)
    upcoming.add(to, upcoming.removeAt(from))
  }

  fun changeShuffle(on: Boolean) {
    shuffle = on
    nextLap = null
    if (on) {
      // The songs above the one that was picked are still to come. Clearing the queue may have taken them out.
      val loaded = identitySet(all)
      val above = history.take(unheard).filter { it in loaded }
      history = history.drop(unheard).toMutableList()
      passed = passed.map { it - unheard }.toMutableSet()
      unheard = 0
      upcoming = arrange(above + upcoming)
    } else if (all.isNotEmpty()) {
      // Carry on from the current track, and leave the ones before it for last
      val position = java.util.IdentityHashMap<T, Int>()
      all.forEachIndexed { i, track -> position[track] = i }
      val start = current?.let { position[it] } ?: 0
      upcoming.sortBy { ((position[it] ?: 0) - start + all.size) % all.size }
    }
  }

  private fun remember(songs: List<T>, moved: Boolean, before: T?, index: Int) {
    edits.add(Edit(songs.toList(), moved, before, index, all.toList()))
    if (edits.size > UNDO_LIMIT) edits.removeAt(0)
  }

  private fun identitySet(tracks: List<T>): Set<T> =
    java.util.Collections.newSetFromMap(java.util.IdentityHashMap<T, Boolean>()).apply { addAll(tracks) }

  private fun arrange(tracks: List<T>): MutableList<T> =
    (if (shuffle) tracks.shuffled(random) else tracks).toMutableList()

  // Not removeFirst(): built against SDK 35+, that crashes on older phones
  private fun MutableList<T>.removeFirstItem(): T? = if (isEmpty()) null else removeAt(0)

  private companion object {
    const val UNDO_LIMIT = 20
    /** Each one can be a whole library. */
    const val LAST_QUEUES = 3
    const val HISTORY_KEPT = 1000
  }
}
