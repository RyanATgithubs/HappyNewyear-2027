/** Where plants may grow, and where each one stands. The ground shader paints soil in the same beds. */

export interface SoilBed {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export const SOIL_BEDS: SoilBed[] = [
  { minX: -30, maxX: 30, minZ: -21.6, maxZ: -17.0 }, // estero bank
  { minX: -9.8, maxX: -7.55, minZ: -17.0, maxZ: -3.9 }, // west side of the court
  { minX: 7.55, maxX: 9.8, minZ: -17.0, maxZ: -3.9 }, // east side of the court
  { minX: -24, maxX: 24, minZ: 20.3, maxZ: 22.2 }, // back lots behind the south row
  { minX: -31, maxX: -24.4, minZ: 5.6, maxZ: 22.2 }, // vacant lot at the west end
];

/** Everything north of the canal is open ground. */
export const FAR_BANK_Z = -30.95;

export function isSoil(x: number, z: number, margin = 0): boolean {
  if (z < FAR_BANK_Z - margin) return true;
  return SOIL_BEDS.some(
    (b) => x > b.minX + margin && x < b.maxX - margin && z > b.minZ + margin && z < b.maxZ - margin,
  );
}

export interface Planting {
  model: number;
  x: number;
  z: number;
  yaw: number;
  scale: number;
}

const plant = (model: number, x: number, z: number, yaw: number, scale: number): Planting => ({
  model, x, z, yaw, scale,
});

/** Every spot is clear of the houses: a crown that reaches a wall grows straight through it. */
export const PLANTINGS: Planting[] = [
  // 0: Coconut palms leaning over the estero, and on the far bank
  plant(0, -18.0, -20.2, 0.8, 1.05),
  plant(0, -4.5, -20.4, 2.4, 1.12),
  plant(0, 9.2, -20.1, 1.7, 1.0),
  plant(0, -24.0, -32.0, 1.1, 1.15),
  plant(0, 12.0, -32.5, 3.3, 1.1),
  // 1: Mango trees on the estero bank, the vacant lot and the far bank
  plant(1, -8.4, -18.9, 0.6, 0.95),
  plant(1, -27.8, 8.4, 2.2, 0.92),
  plant(1, -6.0, -32.0, 1.5, 1.05),
  // 2: Talisay
  plant(2, 8.4, -18.8, 1.3, 0.85),
  plant(2, -27.2, 14.6, 2.9, 0.9),
  // 3: Striped bamboo at the ends of the bank
  plant(3, -23.0, -19.2, 0.7, 0.88),
  plant(3, 23.6, -19.0, 2.5, 0.85),
  // 4: Gabi along the damp parapet
  plant(4, -13.2, -20.6, 0.4, 1.0),
  plant(4, 2.2, -20.6, 2.0, 1.1),
  plant(4, 15.8, -20.5, 3.1, 0.95),
];

/** Rigged bananas that recoil from blasts, in the beds either side of the court. */
export const HERO_BANANAS: Array<[number, number]> = [
  [-8.2, -9.6],
  [8.2, -9.9],
];
