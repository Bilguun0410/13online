import { spriteRects } from '@/lib/sprites';

/** Crisp pixel-art portrait for a character id (see lib/sprites.js). */
export function PixelSprite({ id, className = '', label }) {
  const rects = spriteRects(id);
  return (
    <svg
      viewBox="0 0 12 12" shapeRendering="crispEdges" className={className}
      role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : 'true'}
    >
      {rects.map((r, i) => <rect key={i} x={r.x} y={r.y} width={r.w} height="1" style={{ fill: r.fill }} />)}
    </svg>
  );
}
