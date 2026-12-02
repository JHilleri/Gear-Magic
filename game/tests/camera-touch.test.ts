// Touch gestures on the map camera (render/camera.ts): one-finger drag pans, two fingers pinch to
// zoom and twist to rotate, a tap moves nothing, and the HUD footroom lets the map's near edge come
// up from under a bottom bar. No WebGL / DOM: the canvas and window are bare EventTargets.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { RtsCamera } from '../src/render/camera';

const g = globalThis as Record<string, unknown>;
const hadWindow = 'window' in g, hadDocument = 'document' in g;
let mod: typeof import('../src/render/camera');
let terrain: typeof import('../src/render/terrain');

beforeAll(async () => {
  if (!hadWindow) g.window = new EventTarget();
  if (!hadDocument) g.document = Object.assign(new EventTarget(), { hasFocus: () => true });
  mod = await import('../src/render/camera');
  terrain = await import('../src/render/terrain');
});
afterAll(() => {
  if (!hadWindow) delete g.window;
  if (!hadDocument) delete g.document;
});

const W = 390, H = 770;

function setup(): { rts: RtsCamera; canvas: EventTarget; fire: (type: string, id: number, x: number, y: number, primary?: boolean) => Event } {
  const canvas = Object.assign(new EventTarget(), { getBoundingClientRect: () => ({ left: 0, top: 0, right: W, bottom: H, width: W, height: H }) });
  const cam = new THREE.PerspectiveCamera(38, W / H, 0.3, 2500);
  const rts = new mod.RtsCamera({ camera: cam, canvas: canvas as unknown as HTMLCanvasElement, heightAt: () => 0 });
  rts.setBounds(terrain.mapWorldRect(26, 20), { slack: 1, headroom: 0.1 });
  rts.focusOn(20, 14, true, 14);
  rts.update(0, new Set());
  const win = g.window as EventTarget;
  const fire = (type: string, id: number, x: number, y: number, primary = true) => {
    const e = Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
      pointerId: id, pointerType: 'touch', isPrimary: primary, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1,
    });
    // pointerdown is listened for on the canvas, moves and releases on the window (as in the browser, where they bubble there)
    (type === 'pointerdown' ? canvas : win).dispatchEvent(e);
    return e;
  };
  return { rts, canvas, fire };
}

describe('touch camera', () => {
  it('a tap moves nothing and is not a drag', () => {
    const { rts, fire } = setup();
    const before = rts.target.clone();
    fire('pointerdown', 1, 200, 400);
    fire('pointermove', 1, 203, 402);   // a finger never holds perfectly still
    expect(rts.dragging).toBe(false);
    fire('pointerup', 1, 203, 402);
    expect(rts.dragging).toBe(false);
    expect(rts.target.x).toBeCloseTo(before.x, 6);
    expect(rts.target.z).toBeCloseTo(before.z, 6);
    rts.dispose();
  });

  it('one finger drags the map with it', () => {
    const { rts, fire } = setup();
    const before = rts.target.clone();
    fire('pointerdown', 1, 200, 400);
    for (let i = 1; i <= 10; i++) fire('pointermove', 1, 200 - i * 8, 400 - i * 6);
    expect(rts.dragging).toBe(true);
    // finger went left and up: the ground follows it, so the view centre moves right and down (+x, +z)
    expect(rts.target.x).toBeGreaterThan(before.x + 0.5);
    expect(rts.target.z).toBeGreaterThan(before.z + 0.5);
    const up = fire('pointerup', 1, 120, 340);
    expect(up.cancelBubble).toBe(true);   // the release is swallowed: it must not count as a tap
    rts.dispose();
  });

  it('two fingers pinch to zoom around the point between them, without rotating', () => {
    const { rts, fire } = setup();
    const d0 = rts.distance;
    fire('pointerdown', 1, 150, 400);
    fire('pointerdown', 2, 240, 400, false);
    expect(rts.dragging).toBe(true);
    for (let i = 1; i <= 10; i++) { fire('pointermove', 1, 150 - i * 6, 400); fire('pointermove', 2, 240 + i * 6, 400, false); }
    expect(rts.distance).toBeLessThan(d0 * 0.6);     // fingers apart: closer
    expect(rts.rotation).toBeCloseTo(0, 6);
    for (let i = 10; i >= -3; i--) { fire('pointermove', 1, 150 - i * 6, 400); fire('pointermove', 2, 240 + i * 6, 400, false); }
    expect(rts.distance).toBeGreaterThan(d0);         // fingers together: farther
    fire('pointerup', 1, 168, 400);
    const last = fire('pointerup', 2, 222, 400, false);
    expect(last.cancelBubble).toBe(true);             // no tap comes out of a pinch
    rts.dispose();
  });

  it('a twist past the dead zone rotates, a small one does not', () => {
    const { rts, fire } = setup();
    const at = (deg: number): [number, number, number, number] => {
      const a = (deg * Math.PI) / 180, r = 80;
      return [195 - Math.cos(a) * r, 400 - Math.sin(a) * r, 195 + Math.cos(a) * r, 400 + Math.sin(a) * r];
    };
    const [x1, y1, x2, y2] = at(0);
    fire('pointerdown', 1, x1, y1);
    fire('pointerdown', 2, x2, y2, false);
    for (let d = 2; d <= 10; d += 2) { const p = at(d); fire('pointermove', 1, p[0], p[1]); fire('pointermove', 2, p[2], p[3], false); }
    expect(rts.rotation).toBeCloseTo(0, 6);            // 10°: still a pinch
    for (let d = 12; d <= 60; d += 2) { const p = at(d); fire('pointermove', 1, p[0], p[1]); fire('pointermove', 2, p[2], p[3], false); }
    expect(rts.rotation).toBeGreaterThan(0.5);         // clockwise fingers: clockwise map
    expect(rts.rotation).toBeLessThan((60 * Math.PI) / 180);
    rts.dispose();
  });

  it('footroom lets the near edge of the map rise from under a bottom HUD', () => {
    const { rts } = setup();
    const plain = rts.effectiveBounds(14, 0);
    rts.setFootroom(0.22);
    const roomy = rts.effectiveBounds(14, 0);
    expect(roomy.maxZ).toBeGreaterThan(plain.maxZ + 0.5);   // the view centre may go farther south
    expect(roomy.minZ).toBeCloseTo(plain.minZ, 6);
    rts.setFootroom(0);
    expect(rts.effectiveBounds(14, 0).maxZ).toBeCloseTo(plain.maxZ, 6);
    rts.dispose();
  });
});

describe('fling', () => {
  it('glides at the speed of the last moves, capped', () => {
    const s = [{ t: 0, x: 0, z: 0 }, { t: 50, x: 1, z: 0 }, { t: 100, x: 2, z: 0.5 }];
    const v = mod.flingVelocity(s, 105, 100);
    expect(v.x).toBeCloseTo(20, 5);
    expect(v.z).toBeCloseTo(5, 5);
    const capped = mod.flingVelocity(s, 105, 10);
    expect(Math.hypot(capped.x, capped.z)).toBeCloseTo(10, 5);
  });
  it('does not glide when the finger rested before lifting, or after a single move', () => {
    const s = [{ t: 0, x: 0, z: 0 }, { t: 50, x: 1, z: 0 }];
    expect(mod.flingVelocity(s, 400, 100)).toEqual({ x: 0, z: 0 });
    expect(mod.flingVelocity([{ t: 0, x: 0, z: 0 }], 5, 100)).toEqual({ x: 0, z: 0 });
    expect(mod.flingVelocity([], 5, 100)).toEqual({ x: 0, z: 0 });
  });
  it('wraps angle differences', () => {
    expect(mod.angleDelta(0.1, -0.1)).toBeCloseTo(0.2, 9);
    expect(mod.angleDelta(-3.1, 3.1)).toBeCloseTo(2 * Math.PI - 6.2, 9);
  });
});
