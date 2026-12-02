/**
 * Text widths in pixels, as a TextLayer label will draw them: measured with a 2D
 * canvas in the layer's font, or estimated (about 0.6 em per character) where there
 * is no canvas (tests, workers).
 */
let ctx: CanvasRenderingContext2D | null | undefined;

function context(): CanvasRenderingContext2D | null {
  if (ctx !== undefined) return ctx;
  try {
    // jsdom (tests) has no canvas: estimate there instead of logging its "not implemented".
    const browser =
      typeof document !== 'undefined' &&
      !(typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent));
    ctx = browser ? (document.createElement('canvas').getContext('2d') ?? null) : null;
  } catch {
    ctx = null;
  }
  return ctx;
}

const cache = new Map<string, number>();

export function textWidth(
  text: string,
  size: number,
  fontFamily = 'Helvetica, Arial, sans-serif',
  fontWeight: string | number = 'normal',
): number {
  if (!text) return 0;
  const key = `${fontWeight}|${size}|${fontFamily}|${text}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const c = context();
  let width: number;
  if (c) {
    c.font = `${fontWeight} ${size}px ${fontFamily}`;
    width = c.measureText(text).width;
  } else {
    width = text.length * size * (String(fontWeight) === 'bold' ? 0.62 : 0.56);
  }
  if (cache.size > 5000) cache.clear();
  cache.set(key, width);
  return width;
}
