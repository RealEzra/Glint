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
