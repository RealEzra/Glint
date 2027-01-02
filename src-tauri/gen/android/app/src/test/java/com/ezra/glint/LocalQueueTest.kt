package com.ezra.glint

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import kotlin.random.Random

class LocalQueueTest {
  private val songs = listOf("a", "b", "c", "d", "e")
  private fun queue() = LocalQueue<String>(Random(1))

  @Test
  fun startsAtTheChosenSong() {
    val q = queue()
    assertEquals("c", q.load(songs, 2))
    assertEquals(listOf("a", "b"), q.history)
    assertEquals(listOf("d", "e"), q.upcoming)
    assertEquals("b", q.previous())
    assertEquals(listOf("c", "d", "e"), q.upcoming)
  }

  @Test
  fun shuffleKeepsEverySongAndUnshuffleContinuesInOrder() {
    val q = queue()
    q.load(songs, 2, shuffle = true)
    assertEquals(setOf("a", "b", "d", "e"), q.upcoming.toSet())
    q.changeShuffle(false)
    assertEquals(listOf("d", "e", "a", "b"), q.upcoming)
  }

  @Test
  fun shuffleIncludesTheSongsAboveTheChosenOne() {
    val q = queue()
    q.load(songs, 3)
    q.next()
    assertEquals(3, q.unheard)
    val copy = queue()
    copy.restore(q.snapshot()!!)
    for (queue in listOf(q, copy)) {
      queue.changeShuffle(true)
      assertEquals(listOf("d"), queue.history)
      assertEquals(setOf("a", "b", "c"), queue.upcoming.toSet())
      assertEquals(3, queue.upcoming.size)
    }
  }

  @Test
  fun shuffleLeavesOutWhatPlayedOrWasCleared() {
    val q = queue()
    q.load(songs, 2)
    q.previous()
    q.next()
    q.changeShuffle(true)
    assertEquals(listOf("b"), q.history)
    assertEquals(setOf("a", "d", "e"), q.upcoming.toSet())
    val cleared = queue()
    cleared.load(songs, 2)
    cleared.clearUpcoming()
    cleared.changeShuffle(true)
    assertEquals(emptyList<String>(), cleared.upcoming)
    val round = queue()
    round.repeat = "context"
    round.load(songs, 4)
    round.next()
    round.changeShuffle(true)
    assertEquals(4, round.upcoming.size)
  }

  @Test
  fun peekAlwaysMatchesNextWhileRepeating() {
    val q = queue()
    q.load(songs, shuffle = true)
    q.repeat = "context"
    repeat(23) { assertEquals(q.peekNext(), q.next()) }
  }

  @Test
  fun stopsAtTheEndWithoutRepeat() {
    val q = queue()
    q.load(songs, 4)
    assertNull(q.peekNext())
    assertNull(q.next())
    assertEquals("e", q.current)
  }

  @Test
  fun editsTheUpcomingSongs() {
    val q = queue()
    q.load(songs)
    q.playNext(listOf("x", "y"))
    q.append(listOf("z"))
    assertEquals(listOf("x", "y", "b", "c", "d", "e", "z"), q.upcoming)
    q.move(0, 2)
    q.removeAt(0)
    assertEquals(listOf("b", "x", "c", "d", "e", "z"), q.upcoming)
    assertEquals("c", q.jumpTo(2))
    assertEquals(listOf("a", "b", "x"), q.history)
    assertEquals("d", q.discardCurrent())
    assertEquals(listOf("a", "b", "x"), q.history)
  }

  @Test
  fun passedOverSongsAreNotRecent() {
    val q = queue()
    q.load(songs)
    q.next()
    q.jumpTo(1)
    assertEquals(listOf("a", "b", "c"), q.history)
    assertEquals(listOf("b", "a"), q.recent(6))
    val copy = queue()
    copy.restore(q.snapshot()!!)
    assertEquals(listOf("b", "a"), copy.recent(6))
    // Going back to it is hearing it
    assertEquals("c", q.previous())
    q.next()
    assertEquals(listOf("c", "b", "a"), q.recent(6))
  }

  @Test
  fun aSongNobodyHeardIsntRecentInTheNextRoundEither() {
    val q = queue()
    q.repeat = "context"
    q.load(listOf("a", "b", "c", "d"), 2)
    repeat(3) { q.next() }
    assertEquals("b", q.current)
    assertEquals(listOf("a", "d", "c"), q.recent(6))
  }

  @Test
  fun songsThatCantBePlayedComeBackInOrder() {
    val q = queue()
    q.load(listOf("a", "b", "c", "d"), 1)
    q.discardCurrent()
    q.discardCurrent()
    assertNull(q.discardCurrent())
    assertEquals(3, q.brokenCount)
    q.restoreBroken()
    assertEquals("b", q.current)
    assertEquals(listOf("c", "d"), q.upcoming)
    assertEquals(listOf("a"), q.history)
    assertEquals(listOf("a", "b", "c", "d"), q.snapshot()!!.songs)
    assertEquals(0, q.brokenCount)
  }

  @Test
  fun undoPutsSongsBackWhereTheyWere() {
    val q = queue()
    q.load(songs)
    q.move(0, 2)
    q.removeAt(3)
    q.clearUpcoming()
    assertEquals(emptyList<String>(), q.upcoming)
    assertEquals("a", q.current)
    q.undo()
    assertEquals(listOf("c", "d", "b"), q.upcoming)
    q.undo()
    assertEquals(listOf("c", "d", "b", "e"), q.upcoming)
    q.undo()
    assertEquals(listOf("b", "c", "d", "e"), q.upcoming)
    assertEquals(false, q.canUndo)
    q.removeAt(2)
    q.next()
    q.undo()
    assertEquals(listOf("c", "d", "e"), q.upcoming)
  }

  @Test
  fun aReplacedQueueComesBackAsItWas() {
    val place = LocalQueue.Place(42_000, true)
    val q = queue()
    q.load(songs)
    q.next()
    q.removeAt(0)
    assertEquals("y", q.replace(listOf("x", "y", "z"), place, 1, shuffle = true))
    // Nothing gets lost here, so the first queue is still the one to go back to
    q.clearUpcoming()
    q.replace(listOf("w"), place)
    q.append(listOf("added"))
    assertEquals(place, q.undo())
    assertEquals(listOf("a"), q.history)
    assertEquals("b", q.current)
    assertEquals(listOf("d", "e", "added"), q.upcoming)
    assertEquals(false, q.shuffle)
    assertEquals(listOf("a", "b", "d", "e", "added"), q.snapshot()!!.songs)
    assertNull(q.undo())
    assertEquals(listOf("c", "d", "e", "added"), q.upcoming)
    assertEquals(false, q.canUndo)
  }

  @Test
  fun onlyTheLastFewQueuesAreKept() {
    val place = LocalQueue.Place(0, true)
    val q = queue()
    q.load(listOf("a", "b"))
    for (n in 1..4) q.replace(listOf("$n", "$n+"), place)
    repeat(3) { q.undo() }
    assertEquals("1", q.current)
    assertEquals(false, q.canUndo)
    q.replace(songs, place)
    q.removeAt(0)
    q.forgetLastQueues()
    q.undo()
    assertEquals(listOf("b", "c", "d", "e"), q.upcoming)
    assertEquals(false, q.canUndo)
  }

  @Test
  fun aRestoredQueueGoesOnTheSame() {
    val q = queue()
    q.load(songs)
    q.repeat = "context"
    q.jumpTo(1)
    q.move(0, 1)
    val copy = queue()
    assertEquals("c", copy.restore(q.snapshot()!!))
    assertEquals(q.history, copy.history)
    assertEquals(List(12) { q.next() }, List(12) { copy.next() })
  }
}
