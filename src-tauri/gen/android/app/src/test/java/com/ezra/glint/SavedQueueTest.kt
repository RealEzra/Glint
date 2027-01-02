package com.ezra.glint

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** What a headset's play button needs while Glint is closed. */
class SavedQueueTest {
  @get:Rule val folder = TemporaryFolder()

  private fun place(finished: Boolean) =
    JSONObject("""{"track":{"path":"/b.mp3"},"upcoming":1,"positionMs":42000,"finished":$finished}""")

  @Test
  fun carriesOnWhereTheSongWas() {
    val saved = SavedQueue(folder.root)
    assertNull(saved.offer())
    saved.writeQueue(JSONObject("""{"songs":[{"path":"/a.mp3"},{"path":"/b.mp3"}],"history":[0],"current":1,"upcoming":[],"shuffle":false,"repeat":"context"}"""))
    saved.writePlace(place(finished = false))
    assertNotNull(saved.offer())
    val queue = SavedQueue.fromJson(saved.readQueue()!!) { it.getString("path") }!!
    assertEquals("/b.mp3", queue.songs[queue.current])
    assertEquals(42000L, saved.positionIn(JSONObject("""{"path":"/b.mp3"}""")))
    assertEquals(0L, saved.positionIn(JSONObject("""{"path":"/a.mp3"}""")))
    // After the last song there's nothing to carry on with
    saved.writePlace(place(finished = true))
    assertNull(saved.offer())
  }

  @Test
  fun keepsTheSoundForWhenThePageIsClosed() {
    val saved = SavedQueue(folder.root)
    assertNull(saved.readSound())
    saved.writeSound(JSONObject("""{"evenVolume":"album","speed":1.25}"""))
    assertEquals("album", SavedQueue(folder.root).readSound()!!.getString("evenVolume"))
    saved.forget()
    assertNotNull(saved.readSound())
  }
}
