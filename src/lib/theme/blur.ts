// WebKit, which macOS and Linux use, has no `filter` for canvases, so small pictures are blurred here.

/** Three box blurs of these sizes look like a Gaussian blur of 6 pixels. */
const BOX_RADII = [5, 5, 6];

/** Blurs one line of pixels. Past the ends, the last pixel goes on. */
function blurLine(from: Float32Array, to: Float32Array, start: number, step: number, length: number, radius: number) {
  const at = (i: number) => from[start + Math.max(0, Math.min(length - 1, i)) * step];
  let sum = 0;
  for (let i = -radius; i <= radius; i++) sum += at(i);
  for (let i = 0; i < length; i++) {
    to[start + i * step] = sum / (radius * 2 + 1);
    sum += at(i + radius + 1) - at(i - radius);
  }
}

/** Blurs RGBA pixels by 6 pixels and makes their colors stronger, in place. The picture has to be opaque. */
export function blurPixels(data: Uint8ClampedArray, width: number, height: number, saturation: number) {
  const channels = [0, 1, 2].map((c) => {
    const a = Float32Array.from({ length: width * height }, (_, i) => data[i * 4 + c]);
    const b = new Float32Array(a.length);
    for (const radius of BOX_RADII) {
      for (let y = 0; y < height; y++) blurLine(a, b, y * width, 1, width, radius);
      for (let x = 0; x < width; x++) blurLine(b, a, x, width, height, radius);
    }
    return a;
  });
  const [r, g, b] = channels;
  for (let i = 0; i < r.length; i++) {
    // The same weights as saturate() in CSS
    const gray = 0.213 * r[i] + 0.715 * g[i] + 0.072 * b[i];
    channels.forEach((channel, c) => {
      data[i * 4 + c] = gray + (channel[i] - gray) * saturation;
    });
  }
}
