import * as THREE from 'three';

/** Air drag on thrown firecrackers, shared with the throw solver so aimed throws land on target. */
export const CRACKER_DRAG = 0.22;

/**
 * Launch velocity that carries a thrown cracker from `from` to `to` in `time` seconds, allowing for
 * gravity and Rapier's linear damping.
 */
export function solveThrow(from: THREE.Vector3, to: THREE.Vector3, time: number): THREE.Vector3 {
  const k = CRACKER_DRAG;
  const reach = (1 - Math.exp(-k * time)) / k;
  const g = 9.81;
  return new THREE.Vector3(
    (to.x - from.x) / reach,
    (to.y - from.y + (g * time) / k) / reach - g / k,
    (to.z - from.z) / reach,
  );
}

/** Speed (m/s) a blast gives a prop right beside it. Heavy props move less than light ones. */
export function blastSpeed(peakSpeed: number, massKg: number): number {
  return peakSpeed * Math.sqrt(0.5 / (0.5 + massKg));
}
