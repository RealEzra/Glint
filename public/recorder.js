/* Hands on what comes in, in pieces of 16-bit samples, with the place of each one. It has to be a file of its own, since that's how browsers load it. */
const PIECE = 1024;
/** Nobody hears more than 48,000 samples a second, and they'd only take up memory. */
const STEP = sampleRate > 96000 ? 4 : sampleRate > 48000 ? 2 : 1;

registerProcessor("glint-recorder", class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.piece = new Int16Array(PIECE * 2);
    this.filled = 0;
    this.from = 0;
    this.done = false;
    this.port.onmessage = () => {
      this.send();
      this.port.postMessage(null);
      this.done = true;
    };
  }

  send() {
    if (this.filled === 0) return;
    const samples = this.piece.slice(0, this.filled * 2);
    this.port.postMessage({ frame: this.from, samples }, [samples.buffer]);
    this.filled = 0;
  }

  process([input]) {
    if (this.done) return false;
    // Nothing that comes in is silence
    const left = input[0];
    const right = input[1] ?? left;
    for (let i = 0; i < 128; i += STEP) {
      if (this.filled === 0) this.from = (currentFrame + i) / STEP;
      this.piece[this.filled * 2] = left ? Math.max(-1, Math.min(1, left[i])) * 32767 : 0;
      this.piece[this.filled * 2 + 1] = right ? Math.max(-1, Math.min(1, right[i])) * 32767 : 0;
      if (++this.filled === PIECE) this.send();
    }
    return true;
  }
});
