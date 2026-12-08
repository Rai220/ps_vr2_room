// Only the ambient light needs pixels on the CPU. The screen uses the original video texture.
const canvas = new OffscreenCanvas(8, 8);
const ctx = canvas.getContext('2d', { willReadFrequently: true });
if (!ctx) throw new Error('Offscreen 2D canvas unavailable');

self.onmessage = ({ data: frame }) => {
  try {
    ctx.drawImage(frame, 0, 0, 8, 8);
    const pixels = ctx.getImageData(0, 0, 8, 8).data;
    self.postMessage(pixels, [pixels.buffer]);
  } catch {
    self.postMessage(null);
  } finally {
    frame.close();
  }
};
