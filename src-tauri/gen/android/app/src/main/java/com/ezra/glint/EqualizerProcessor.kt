package com.ezra.glint

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor.AudioFormat
import androidx.media3.common.audio.AudioProcessor.StreamMetadata
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.common.util.UnstableApi
import java.nio.ByteBuffer
import kotlin.math.roundToInt

/** Runs the player's sound through the equalizer. */
@OptIn(UnstableApi::class)
class EqualizerProcessor(private val equalizer: Equalizer) : BaseAudioProcessor() {
  /** Stays in place while the equalizer is off, so turning it on doesn't interrupt the music. */
  override fun onConfigure(inputAudioFormat: AudioFormat): AudioFormat = when (inputAudioFormat.encoding) {
    C.ENCODING_PCM_16BIT, C.ENCODING_PCM_FLOAT -> inputAudioFormat
    else -> AudioFormat.NOT_SET
  }

  override fun onFlush(streamMetadata: StreamMetadata) =
    equalizer.start(inputAudioFormat.sampleRate, inputAudioFormat.channelCount.coerceAtLeast(0))

  override fun queueInput(inputBuffer: ByteBuffer) {
    // Some decoders, such as for Dolby Atmos, begin with nothing. The empty buffer can be the same one on both sides, which can't be copied.
    if (!inputBuffer.hasRemaining()) return
    val output = replaceOutputBuffer(inputBuffer.remaining())
    if (!equalizer.prepare()) {
      output.put(inputBuffer).flip()
      return
    }
    val channels = inputAudioFormat.channelCount
    var channel = 0
    if (inputAudioFormat.encoding == C.ENCODING_PCM_FLOAT) {
      while (inputBuffer.hasRemaining()) {
        output.putFloat(equalizer.apply(channel, inputBuffer.getFloat()))
        channel = (channel + 1) % channels
      }
    } else {
      while (inputBuffer.hasRemaining()) {
        val sample = equalizer.apply(channel, inputBuffer.getShort().toFloat()).roundToInt()
        output.putShort(sample.coerceIn(Short.MIN_VALUE.toInt(), Short.MAX_VALUE.toInt()).toShort())
        channel = (channel + 1) % channels
      }
    }
    output.flip()
  }
}
