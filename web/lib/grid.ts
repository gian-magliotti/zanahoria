// Geometry of the animated background: how the grid bends.
// Pure functions; components/grid-background.tsx draws with them.
export const CELL = 32;

export type Point = [number, number];

export const REACH = 128;
const PUSH = 15;
/** The furthest the grid is pulled the way the mouse goes (px); its bounce may pass it a little. */
export const MAX_DRAG = 32;
export const RIPPLE_LIFE = 1.7;
const RIPPLE_SPEED = 560;
const RIPPLE_WIDTH = 110;
const RIPPLE_PUSH = 15;

export interface Mouse {
  x: number;
  y: number;
  /** How far the grid is dragged along with the mouse (px). */
  dragX: number;
  dragY: number;
  /** 0 = no mouse on the page, 1 = fully bent. */
  force: number;
}
export interface Ripple {
  x: number;
  y: number;
  age: number;
}

/** Where a point of the flat grid lands, bent by the mouse and by the waves of recent clicks. */
export function bend(x: number, y: number, mouse: Mouse, ripples: Ripple[]): Point {
  let outX = x;
  let outY = y;
  const dx = x - mouse.x;
  const dy = y - mouse.y;
  const dist = Math.hypot(dx, dy);
  if (mouse.force > 0.005 && dist < REACH) {
    const near = 1 - dist / REACH;
    const soft = near * near * (3 - 2 * near);
    if (dist > 0) {
      // Zero at the mouse and at the edge, so lines never cross or jump.
      const push = PUSH * mouse.force * Math.sin((Math.PI * dist) / REACH) * near;
      outX += (dx / dist) * push;
      outY += (dy / dist) * push;
    }
    outX += mouse.dragX * soft;
    outY += mouse.dragY * soft;
  }
  for (const r of ripples) {
    const rx = x - r.x;
    const ry = y - r.y;
    const d = Math.hypot(rx, ry);
    const off = d - r.age * RIPPLE_SPEED;
    if (d === 0 || Math.abs(off) >= RIPPLE_WIDTH) continue;
    const fade = (1 - r.age / RIPPLE_LIFE) ** 2;
    const push = RIPPLE_PUSH * fade * Math.cos((Math.PI * off) / (2 * RIPPLE_WIDTH)) ** 2;
    outX += (rx / d) * push;
    outY += (ry / d) * push;
  }
  return [outX, outY];
}
