import { imageSize, pageArtBytes, type FrameImage, type FrameInk } from './page-art-schema.ts';

/** Count the visible decoration rather than the empty centre. Antialiased pixels are weighted by opacity. */
export function frameDecorationColors(rgba: ArrayLike<number>): FrameInk | undefined {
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
  const distance = (a: number[], b: number[]) => a.reduce((d, channel, i) => d + (channel - b[i]) ** 2, 0);
  const secondary = colors.find((color, i) => tonesByMass[i].mass >= tonesByMass[0].mass * .06
    && distance(color, primary) > 55 ** 2) ?? primary;
  const opposite = colors.find((color, i) => tonesByMass[i].mass >= tonesByMass[0].mass * .06
    && distance(color, primary) > 55 ** 2 && distance(color, secondary) > 55 ** 2) ?? secondary;
  const hex = (rgb: number[]) => '#' + rgb.map(c => c.toString(16).padStart(2, '0')).join('').toUpperCase();
  return { primary: hex(primary), secondary: hex(secondary), opposite: hex(opposite) };
}

const sampledFrames = new Map<string, { pending: Promise<FrameInk | undefined>; ink?: FrameInk }>();

export function knownFrameColors(frame: FrameImage) {
  return frame.palette ?? sampledFrames.get(frame.data)?.ink;
}

export function frameImageColors(frame: FrameImage): Promise<FrameInk | undefined> {
  if (frame.palette) return Promise.resolve(frame.palette);
  const cached = sampledFrames.get(frame.data);
  if (cached) return cached.pending;
  if (sampledFrames.size >= 4) sampledFrames.delete(sampledFrames.keys().next().value!);
  const entry: { pending: Promise<FrameInk | undefined>; ink?: FrameInk } = {
    pending: sampleFrame(frame).then(ink => (entry.ink = ink)).catch(() => undefined),
  };
  sampledFrames.set(frame.data, entry);
  return entry.pending;
}

async function sampleFrame(frame: FrameImage): Promise<FrameInk | undefined> {
  if (frame.data.length > 800_000) return;
  const bytes = pageArtBytes(frame);
  const size = imageSize(bytes, 'image/png');
  if (!size || size.width !== frame.widthPx || size.height !== frame.heightPx || Math.max(size.width, size.height) > 6000) return;
  const width = 192, height = Math.round(width * size.height / size.width);
  if (height < 1 || height > 300) return;
  if (typeof document === 'undefined') {
    if (typeof process === 'undefined' || !process.versions?.node || !process.getBuiltinModule) return;
    // The native decoder is a server dependency. Keep it outside browser bundles.
    const load = process.getBuiltinModule('node:module').createRequire(import.meta.url);
    const sharp: typeof import('sharp').default = load('sharp');
    const rgba = await sharp(bytes, { limitInputPixels: size.width * size.height })
      .ensureAlpha().resize(width, height, { fit: 'fill' }).raw().toBuffer();
    return frameDecorationColors(rgba);
  }
  if (typeof createImageBitmap !== 'function') return;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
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
