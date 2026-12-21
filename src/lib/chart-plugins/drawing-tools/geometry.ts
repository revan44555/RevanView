export interface Pt {
  x: number;
  y: number;
}

export function dist(a: Pt, b: Pt): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Distance from point p to the line segment a→b. */
export function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;
  if (lenSq === 0) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / lenSq));
  return dist(p, { x: a.x + t * abx, y: a.y + t * aby });
}

/** True when p is inside an axis-aligned ellipse, including a pixel tolerance. */
export function pointInEllipse(
  p: Pt,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  tolerance = 0,
): boolean {
  const rx = Math.abs(x2 - x1) / 2 + tolerance;
  const ry = Math.abs(y2 - y1) / 2 + tolerance;
  if (rx <= 0 || ry <= 0) return false;
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  const dx = (p.x - cx) / rx;
  const dy = (p.y - cy) / ry;
  return dx * dx + dy * dy <= 1;
}

/** Point-in-triangle test using signed edge areas, with edge hit tolerance. */
export function pointInTriangle(
  p: Pt,
  a: Pt,
  b: Pt,
  c: Pt,
  tolerance = 0,
): boolean {
  const cross = (u: Pt, v: Pt, w: Pt) =>
    (v.x - u.x) * (w.y - u.y) - (v.y - u.y) * (w.x - u.x);
  const area = cross(a, b, c);
  if (Math.abs(area) < 1e-8) {
    return (
      distToSegment(p, a, b) <= tolerance ||
      distToSegment(p, b, c) <= tolerance ||
      distToSegment(p, c, a) <= tolerance
    );
  }

  const ab = cross(a, b, p);
  const bc = cross(b, c, p);
  const ca = cross(c, a, p);
  const inside = (ab >= 0 && bc >= 0 && ca >= 0) || (ab <= 0 && bc <= 0 && ca <= 0);
  if (inside) return true;
  return (
    tolerance > 0 &&
    (distToSegment(p, a, b) <= tolerance ||
      distToSegment(p, b, c) <= tolerance ||
      distToSegment(p, c, a) <= tolerance)
  );
}

/** Constrain p to the nearest 45° increment around anchor (Shift-snap). */
export function snapAngle(anchor: Pt, p: Pt): Pt {
  const dx = p.x - anchor.x;
  const dy = p.y - anchor.y;
  const r = Math.hypot(dx, dy);
  if (r < 1) return p;
  const step = Math.PI / 4;
  const angle = Math.round(Math.atan2(dy, dx) / step) * step;
  return { x: anchor.x + r * Math.cos(angle), y: anchor.y + r * Math.sin(angle) };
}

/** True if p is inside the box spanned by two corners, expanded by tolerance. */
export function pointInBox(
  p: Pt,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  tolerance: number,
): boolean {
  const minX = Math.min(x1, x2) - tolerance;
  const maxX = Math.max(x1, x2) + tolerance;
  const minY = Math.min(y1, y2) - tolerance;
  const maxY = Math.max(y1, y2) + tolerance;
  return p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY;
}
