import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MAX_PYRO_LIGHTS, PyroLightPool } from '../src/rendering/PyroLightPool';
import { computeRadialWedgeSelection, WHEEL_WEDGES } from '../src/ui/RadialWheelHud';
import { createSinturonChainPlan } from '../src/weapons/items/SinturonItem';

describe('PyroLightPool (16-Slot Fixed Uniform Aggregator)', () => {
  it('reserves Slot 0 exclusively for handheld Katol / Luces and centroid-merges 60 Sinturon pops', () => {
    const pool = new PyroLightPool(MAX_PYRO_LIGHTS);
    const camPos = new THREE.Vector3(0, 1.6, 4);

    // Set handheld Katol ember at Slot 0
    pool.setHandheldLight(
      new THREE.Vector3(-0.2, 1.4, 3.6),
      new THREE.Color(1, 0.4, 0.1),
      0.85,
      1.8,
    );

    // Spawn 60 simultaneous rapid Sinturon ni Hudas explosions clustered along a 3m belt!
    for (let i = 0; i < 60; i++) {
      pool.addTransientFlash({
        position: new THREE.Vector3((i / 60) * 3.0 - 1.5, 0.05, 0),
        color: new THREE.Color(1, 0.75, 0.4),
        peakIntensity: 10,
        range: 8,
        duration: 0.12,
      });
    }

    pool.update(0.01, camPos, 1.5);

    expect(pool.getVirtualEmitterCount()).toBe(61);
    expect(pool.getActiveSlotCount()).toBeLessThanOrEqual(MAX_PYRO_LIGHTS);

    // Slot 0 must remain the handheld Katol!
    const slot0Pos = pool.uniforms.uPyroPosRange.value[0];
    expect(slot0Pos.x).toBeCloseTo(-0.2, 3);
    expect(slot0Pos.w).toBeCloseTo(1.8, 3);

    // Clustered 3m belt with 1.5m merge radius should merge cleanly into <= 4 world slots!
    expect(pool.getActiveSlotCount()).toBeLessThanOrEqual(5);
    expect(pool.uniforms.uPyroColor.value[1].w).toBeGreaterThan(10);
  });
});

describe('RadialWheelHud Virtual Pointer-Lock Selector', () => {
  it('exposes all 6 requested Filipino firecracker groups and sub-variants', () => {
    expect(WHEEL_WEDGES).toHaveLength(6);
    const allIds = WHEEL_WEDGES.flatMap((w) => w.variants.map((v) => v.id));
    expect(allIds).toEqual(
      expect.arrayContaining([
        'kwitis',
        'baby_rocket',
        'el_diablo',
        'bawang',
        'small_triangulo',
        'sinturon',
        'fountain',
        'luces_gold',
      ]),
    );
  });

  it('respects 22px deadzone, clamps to 90px radius, and selects all 6 clockwise wedges with hysteresis', () => {
    // Inside deadzone keeps current slot
    const dead = computeRadialWedgeSelection(8, -10, 3);
    expect(dead.selectedSlot).toBe(3);

    // Straight up (12 o'clock) -> Slot 0 (Kwitis) & clamped to 90px
    const top = computeRadialWedgeSelection(0, -200, 3);
    expect(top.selectedSlot).toBe(0);
    expect(Math.hypot(top.clampedVx, top.clampedVy)).toBeCloseTo(90, 3);

    // Straight down (6 o'clock) -> Slot 3 (Sinturon ni Hudas)
    const bottom = computeRadialWedgeSelection(0, 80, 0);
    expect(bottom.selectedSlot).toBe(3);

    // Boundary hysteresis: 32° clockwise from 12 o'clock stays in Slot 0 when currentSlot is 0 (hysteresis = 4°)
    const rad32 = (32 * Math.PI) / 180;
    const nearEdge = computeRadialWedgeSelection(Math.sin(rad32) * 60, -Math.cos(rad32) * 60, 0);
    expect(nearEdge.selectedSlot).toBe(0);

    // Past hysteresis (38°) transitions cleanly to Slot 1 (Baby Rocket / El Diablo)
    const rad38 = (38 * Math.PI) / 180;
    const pastEdge = computeRadialWedgeSelection(Math.sin(rad38) * 60, -Math.cos(rad38) * 60, 0);
    expect(pastEdge.selectedSlot).toBe(1);
  });
});

describe('Sinturon ni Hudas Chain Timing & Hopping Physics Plan', () => {
  it('generates rapid chain packets followed by a delayed terminal Bawang finale', () => {
    let seed = 12345;
    const rng = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const plan = createSinturonChainPlan(44, 2.0, rng);
    expect(plan).toHaveLength(45);

    const finale = plan[plan.length - 1];
    const lastRegular = plan[plan.length - 2];
    expect(finale.isFinaleBawang).toBe(true);
    expect(finale.detonateTime - lastRegular.detonateTime).toBeGreaterThanOrEqual(0.2);

    const hoppingCount = plan.filter((n) => n.detachesAndHops).length;
    expect(hoppingCount).toBeGreaterThan(0);
  });
});

describe('Resource & Hosting File Size Budget', () => {
  it('keeps every static asset in public/ under 8 MB (Cloudflare Pages 25 MiB cap & budget check)', () => {
    const publicDir = path.resolve(__dirname, '../public');
    const walk = (dir: string): Array<{ file: string; bytes: number }> => {
      const out: Array<{ file: string; bytes: number }> = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walk(full));
        else out.push({ file: full, bytes: fs.statSync(full).size });
      }
      return out;
    };

    const files = walk(publicDir);
    expect(files.length).toBeGreaterThan(30); // 36 KTX2 textures + HDRI + Basis WASM + _headers

    let medTexTotal = 0;
    let highTexTotal = 0;
    for (const f of files) {
      // Every single file must be strictly < 8 MB
      expect(f.bytes).toBeLessThan(8 * 1024 * 1024);
      if (f.file.includes('tex-med')) medTexTotal += f.bytes;
      if (f.file.includes('tex-high')) highTexTotal += f.bytes;
    }

    // Visual quality comes first (UASTC textures); these ceilings only catch runaway growth.
    expect(medTexTotal).toBeLessThan(24 * 1024 * 1024);
    expect(highTexTotal).toBeLessThan(80 * 1024 * 1024);
  });
});
