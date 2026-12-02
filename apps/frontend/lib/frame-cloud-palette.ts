import { imageSize, pageArtBytes, type FrameImage } from './page-art-schema.ts';

export type FrameInk = { primary: string; secondary: string; opposite: string };

/** Count the visible decoration rather than the empty centre. Antialiased pixels are weighted by opacity. */
export function frameDecorationColors(rgba: Uint8ClampedArray): FrameInk | undefined {
  const tones = new Map<number, { mass: number; red: number; green: number; blue: number }>();
  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2], a = rgba[i + 3];
    if (a < 16 || Math.min(r, g, b) > 237) continue;
    const bucket = (r >> 4) * 256 + (g >> 4) * 16 + (b >> 4);
    const tone = tones.get(bucket) ?? { mass: 0, red: 0, green: 0, blue: 0 };
    tone.mass += a;
    tone.red += r * a;
    tone.green += g * a;
    tone.blue += b * a;
    tones.set(bucket, tone);
  }
  const tonesByMass = [...tones.values()].sort((a, b) => b.mass - a.mass);
  if (!tonesByMass.length) return;
  const colors = tonesByMass.map(tone => [tone.red, tone.green, tone.blue].map(channel => Math.round(channel / tone.mass)));
  const primary = colors[0];
  const secondary = colors.find((color, i) => tonesByMass[i].mass >= tonesByMass[0].mass * .06
    && color.reduce((d, channel, c) => d + (channel - primary[c]) ** 2, 0) > 55 ** 2) ?? primary;
  const hex = (rgb: number[]) => '#' + rgb.map(c => c.toString(16).padStart(2, '0')).join('').toUpperCase();
  return { primary: hex(primary), secondary: hex(secondary), opposite: hex(secondary) };
}

let lastFrame: { data: string; colors: Promise<FrameInk | undefined> } | undefined;

export function browserFrameColors(frame: FrameImage): Promise<FrameInk | undefined> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return Promise.resolve(undefined);
  if (lastFrame?.data === frame.data) return lastFrame.colors;
  const colors = sampleFrame(frame).catch(() => undefined);
  lastFrame = { data: frame.data, colors };
  return colors;
}

async function sampleFrame(frame: FrameImage): Promise<FrameInk | undefined> {
  if (frame.data.length > 800_000) return;
  const bytes = pageArtBytes(frame);
  const size = imageSize(bytes, 'image/png');
  if (!size || size.width !== frame.widthPx || size.height !== frame.heightPx || Math.max(size.width, size.height) > 6000) return;
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = Math.round(canvas.width * size.height / size.width);
  if (canvas.height < 1 || canvas.height > 300) return;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  const bitmap = await createImageBitmap(new Blob([Uint8Array.from(bytes)], { type: 'image/png' }), {
    resizeWidth: canvas.width, resizeHeight: canvas.height, resizeQuality: 'high',
  });
  try {
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return frameDecorationColors(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
  } finally {
    bitmap.close();
  }
}
