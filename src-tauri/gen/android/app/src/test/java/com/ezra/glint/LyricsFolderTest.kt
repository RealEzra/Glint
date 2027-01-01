package com.ezra.glint

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class LyricsFolderTest {
  private val song = "/storage/emulated/0/Music/Album/01. Mr. Blue.mp3"

  @Test
  fun findsLyricsNextToSongsInTheFolder() {
    assertEquals("primary:Music/Album/01. Mr. Blue.lrc", lyricsDocument(song, "primary:Music"))
    assertEquals("primary:Music/Album/01. Mr. Blue.lrc", lyricsDocument(song, "primary:Music/Album"))
    assertEquals("1234-ABCD:Song.lrc", lyricsDocument("/storage/1234-ABCD/Song.flac", "1234-ABCD:"))
    assertEquals("1234-ABCD:Song.LRC", lyricsDocument("/storage/1234-ABCD/Song.flac", "1234-ABCD:", "LRC"))
  }

  @Test
  fun ignoresSongsOutsideTheFolder() {
    assertNull(lyricsDocument(song, "primary:Mus"))
    assertNull(lyricsDocument(song, "primary:Download"))
    assertNull(lyricsDocument(song, "1234-ABCD:"))
    assertNull(lyricsDocument("/storage/emulated/0/Music/../Private/a.mp3", "primary:Music"))
    assertNull(lyricsDocument("/data/song.mp3", "primary:"))
  }

  @Test
  fun namesFolders() {
    assertEquals("Music/Albums", folderName("primary:Music/Albums"))
    assertEquals("Memory card", folderName("1234-ABCD:"))
  }
}
