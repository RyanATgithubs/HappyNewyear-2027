import { describe, expect, it } from 'vitest';
import { HERO_BANANAS, isSoil, PLANTINGS } from '../src/world/PlantingPlan';

describe('Planting plan', () => {
  it('never roots a plant in paving: each one is in soil or in a pot', () => {
    for (const p of PLANTINGS) expect(p.potOn !== undefined || isSoil(p.x, p.z, 0.4), `${p.model} at ${p.x}, ${p.z}`).toBe(true);
    for (const [x, z] of HERO_BANANAS) expect(isSoil(x, z, 0.4)).toBe(true);
  });

  it('keeps the kalsada clear', () => {
    for (const p of PLANTINGS) expect(p.z > -2.4 && p.z < 4.5).toBe(false);
  });
});
