import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { canSeeEstero, outerLampPositions, planOuterHouses } from '../src/world/BarangayOutskirts';

describe('Barangay outskirts', () => {
  it('renders the canal mirror only when the water can be seen over the parapet', () => {
    expect(canSeeEstero(new THREE.Vector3(0, 1.65, 2.5))).toBe(false); // spawn point
    expect(canSeeEstero(new THREE.Vector3(0, 1.2, -21))).toBe(false); // crouched behind the wall
    expect(canSeeEstero(new THREE.Vector3(0, 1.7, -20.9))).toBe(true); // leaning over it
    expect(canSeeEstero(new THREE.Vector3(0, 20, 0))).toBe(true); // from above
  });

  it('keeps outer houses off the street and out of the canal', () => {
    for (const h of planOuterHouses()) {
      const north = h.z - h.d / 2;
      const south = h.z + h.d / 2;
      expect(south < -2.5 || north > 4.9).toBe(true);
      expect(south < -31 || north > -21.4).toBe(true);
    }
  });

  it('lines both ends of the street with lamps', () => {
    const lamps = outerLampPositions();
    expect(lamps.filter((l) => l.x < 0).length).toBe(lamps.filter((l) => l.x > 0).length);
  });
});
