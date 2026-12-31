import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { blastSpeed, CRACKER_DRAG, solveThrow } from '../src/physics/PhysicsWorld';

describe('Aimed throws', () => {
  it('lands on the target despite gravity and drag', () => {
    const from = new THREE.Vector3(0.1, 1.6, 0);
    const target = new THREE.Vector3(6, 0.4, -9);
    const time = 0.9;
    const v = solveThrow(from, target, time);
    const p = from.clone();
    const dt = 1 / 2000;
    for (let t = 0; t < time - dt / 2; t += dt) {
      v.y -= 9.81 * dt;
      v.multiplyScalar(1 - CRACKER_DRAG * dt);
      p.addScaledVector(v, dt);
    }
    expect(p.distanceTo(target)).toBeLessThan(0.02);
  });

  it('moves light props faster than heavy ones', () => {
    expect(blastSpeed(16, 0.09)).toBeGreaterThan(blastSpeed(16, 2.2));
    expect(blastSpeed(16, 7)).toBeGreaterThan(2);
  });
});
