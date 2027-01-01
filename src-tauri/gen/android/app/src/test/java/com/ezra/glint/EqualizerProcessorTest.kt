package com.ezra.glint

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.AudioProcessor.AudioFormat
import androidx.media3.common.util.UnstableApi
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test
import java.nio.ByteBuffer
import java.nio.ByteOrder

@OptIn(UnstableApi::class)
class EqualizerProcessorTest {
  @Test
  fun soundThatBeginsWithNothingStillPlays() {
    val processor = EqualizerProcessor(Equalizer())
    processor.configure(AudioFormat(48000, 2, C.ENCODING_PCM_16BIT))
    processor.flush(AudioProcessor.StreamMetadata.DEFAULT)
    processor.queueInput(AudioProcessor.EMPTY_BUFFER)
    assertFalse(processor.output.hasRemaining())

    val sound = ByteBuffer.allocateDirect(4).order(ByteOrder.nativeOrder()).putShort(7).putShort(-7)
    sound.flip()
    processor.queueInput(sound)
    val output = processor.output
    assertEquals(listOf<Short>(7, -7), listOf(output.getShort(), output.getShort()))
  }
}
