"use client";
// The page's grid, drawn on a canvas so it reacts: the lines near the mouse light up
// and stretch with it, and a click or tap sends a wave through them.
import { useEffect, useRef } from "react";
import { bend, CELL, MAX_DRAG, type Mouse, type Point, REACH, type Ripple, RIPPLE_LIFE } from "@/lib/grid";

export function GridBackground() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    let w = 0;
    let h = 0;
    let gridColor = "";
    let litColor = "";
    let ripples: Ripple[] = [];
    let frame = 0;
    let last = performance.now();
    /** What the idle picture on screen shows; null while something moves. */
    let drawn: string | null = null;
    const mouse: Mouse = { x: 0, y: 0, dragX: 0, dragY: 0, force: 0 };
    const target = { x: 0, y: 0, force: 0 };
    const spring = { vx: 0, vy: 0 };
    const pull = { x: 0, y: 0, vx: 0, vy: 0 };

    const readColors = () => {
      const css = getComputedStyle(document.documentElement);
      const read = (name: string) => css.getPropertyValue(name).trim();
      gridColor = read("--grid");
      litColor = read("--grid-lit");
    };

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = w * ratio;
      canvas.height = h * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };

    const at = (x: number, y: number) => bend(x, y, mouse, ripples);

    /** Adds a horizontal or vertical line to the path, curved only between `from` and `to`. */
    const trace = (fixed: number, length: number, vertical: boolean, from: number, to: number) => {
      const p = (d: number): Point => (vertical ? at(fixed, d) : at(d, fixed));
      ctx.moveTo(...p(0));
      for (let d = Math.max(0, from); d < Math.min(length, to); d += 8) ctx.lineTo(...p(d));
      ctx.lineTo(...p(length));
    };
    const gridPath = (scroll: number, onlyNear: boolean) => {
      const active = mouse.force > 0.005;
      const waves = ripples.length > 0;
      ctx.beginPath();
      const each = (fixed: number, length: number, vertical: boolean) => {
        const near = active && Math.abs(fixed - (vertical ? mouse.x : mouse.y)) < REACH;
        if (onlyNear && !near) return;
        const centre = vertical ? mouse.y : mouse.x;
        if (waves) trace(fixed, length, vertical, 0, length);
        else if (near) trace(fixed, length, vertical, centre - REACH, centre + REACH);
        else trace(fixed, length, vertical, 0, 0);
      };
      for (let x = 0.5; x <= w; x += CELL) each(x, h, true);
      for (let y = 0.5 - (scroll % CELL); y <= h; y += CELL) each(y, w, false);
    };

    const drawGrid = (scroll: number) => {
      ctx.lineWidth = 1;
      ctx.strokeStyle = gridColor;
      gridPath(scroll, false);
      ctx.stroke();
      if (mouse.force <= 0.005) return;
      // The same lines again, brighter, fading away from the mouse.
      const light = ctx.createRadialGradient(mouse.x, mouse.y, 0, mouse.x, mouse.y, REACH);
      light.addColorStop(0, litColor);
      light.addColorStop(1, "transparent");
      ctx.globalAlpha = mouse.force;
      ctx.strokeStyle = light;
      gridPath(scroll, true);
      ctx.stroke();
      ctx.fillStyle = light;
      const firstX = Math.ceil((mouse.x - REACH) / CELL) * CELL + 0.5;
      const firstY = Math.ceil((mouse.y - REACH + (scroll % CELL)) / CELL) * CELL + 0.5 - (scroll % CELL);
      for (let x = firstX; x < mouse.x + REACH; x += CELL)
        for (let y = firstY; y < mouse.y + REACH; y += CELL) {
          const [px, py] = at(x, y);
          ctx.fillRect(px - 1.5, py - 1.5, 3, 3);
        }
      ctx.globalAlpha = 1;
    };

    const tick = (now: number) => {
      // After a hidden tab, continue where it was instead of jumping ahead.
      const dt = Math.min((now - last) / 1000, 0.033);
      last = now;
      // A loose spring: the bend trails the mouse and settles with a small bounce.
      spring.vx += ((target.x - mouse.x) * 130 - spring.vx * 15) * dt;
      spring.vy += ((target.y - mouse.y) * 130 - spring.vy * 15) * dt;
      mouse.x += spring.vx * dt;
      mouse.y += spring.vy * dt;
      mouse.force += (target.force - mouse.force) * (1 - Math.exp(-dt * 5));
      const speed = Math.hypot(spring.vx, spring.vy);
      // The grid is pulled the way the mouse goes, and bounces back when it stops.
      const drag = speed > 0 ? Math.min(MAX_DRAG, speed * 0.06) / speed : 0;
      pull.vx += ((spring.vx * drag - pull.x) * 110 - pull.vx * 10) * dt;
      pull.vy += ((spring.vy * drag - pull.y) * 110 - pull.vy * 10) * dt;
      pull.x += pull.vx * dt;
      pull.y += pull.vy * dt;
      mouse.dragX = pull.x * mouse.force;
      mouse.dragY = pull.y * mouse.force;
      ripples = ripples.map((r) => ({ ...r, age: r.age + dt })).filter((r) => r.age < RIPPLE_LIFE);

      frame = requestAnimationFrame(tick);
      // Nothing moves: keep the last picture and save battery.
      const scroll = window.scrollY;
      const still = mouse.force < 0.005 && ripples.length === 0 ? `${scroll} ${w} ${h} ${gridColor}` : null;
      if (still !== null && still === drawn) return;
      drawn = still;
      ctx.clearRect(0, 0, w, h);
      drawGrid(scroll);
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      if (mouse.force < 0.02) {
        mouse.x = e.clientX;
        mouse.y = e.clientY;
        spring.vx = spring.vy = 0;
      }
      target.x = e.clientX;
      target.y = e.clientY;
      target.force = 1;
    };
    const onDown = (e: PointerEvent) => {
      ripples = [...ripples.slice(-2), { x: e.clientX, y: e.clientY, age: 0 }];
    };
    // A double click on the empty page would select the nearest text or picture.
    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0 || !(e.target as Element).matches("html, body, main, .container, .header, .footer")) return;
      e.preventDefault();
      window.getSelection()?.removeAllRanges();
      (document.activeElement as HTMLElement | null)?.blur();
    };
    const onLeave = () => (target.force = 0);
    const dark = window.matchMedia("(prefers-color-scheme: dark)");

    readColors();
    resize();
    frame = requestAnimationFrame(tick);
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown, { passive: true });
    document.addEventListener("mousedown", onMouseDown);
    document.documentElement.addEventListener("pointerleave", onLeave);
    dark.addEventListener("change", readColors);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      document.removeEventListener("mousedown", onMouseDown);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      dark.removeEventListener("change", readColors);
    };
  }, []);

  return <canvas ref={ref} className="grid-background" aria-hidden="true" />;
}
