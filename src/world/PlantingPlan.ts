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
  /** Potted plants stand on paving. The value is the height of the surface under the pot. */
  potOn?: number;
}

export const POT_HEIGHT = 0.42;
const SIDEWALK = 0.14;

const plant = (model: number, x: number, z: number, yaw: number, scale: number, potOn?: number): Planting => ({
  model, x, z, yaw, scale, potOn,
});

export const PLANTINGS: Planting[] = [
  // 0: Banana clumps in the court beds and back lots
  plant(0, -8.7, -13.7, 0.5, 1.0),
  plant(0, 8.75, -13.9, 2.1, 1.05),
  plant(0, -8.5, 21.25, 1.4, 0.95),
  plant(0, 14.8, 21.25, 3.8, 1.05),
  // 1: Coconut palms leaning over the estero, and on the far bank
  plant(1, -18.0, -20.2, 0.8, 1.05),
  plant(1, -4.5, -20.4, 2.4, 1.12),
  plant(1, 9.2, -20.1, 1.7, 1.0),
  plant(1, 22.5, -19.8, 4.1, 1.08),
  plant(1, -24.0, -32.0, 1.1, 1.15),
  plant(1, 12.0, -32.5, 3.3, 1.1),
  // 2: Golden cane palms: two in the court beds, two in pots at the alley mouths
  plant(2, -8.7, -4.9, 0.4, 0.85),
  plant(2, 8.7, -4.9, 1.9, 0.88),
  plant(2, 7.35, 4.75, 2.7, 0.7, 0),
  plant(2, -3.35, 5.4, 0.9, 0.7, SIDEWALK),
  // 3: Mango trees on the estero bank, the vacant lot and the far bank
  plant(3, -8.4, -18.9, 0.6, 0.95),
  plant(3, -27.8, 8.4, 2.2, 0.92),
  plant(3, -6.0, -32.0, 1.5, 1.05),
  // 4: Talisay
  plant(4, 8.4, -18.8, 1.3, 0.85),
  plant(4, -27.2, 14.6, 2.9, 0.9),
  // 5: Striped bamboo at the ends of the bank
  plant(5, -23.0, -19.2, 0.7, 0.88),
  plant(5, 23.6, -19.0, 2.5, 0.85),
  // 6: San Francisco shrubs in pots by the doorways
  plant(6, 12.7, 4.95, 0.5, 0.85, SIDEWALK),
  plant(6, -9.5, 4.9, 2.1, 0.88, SIDEWALK),
  plant(6, 3.0, 6.3, 1.2, 0.8, SIDEWALK),
  plant(6, -4.15, 13.4, 3.5, 0.85, SIDEWALK),
  // 7: Gabi along the damp parapet
  plant(7, -13.2, -20.6, 0.4, 1.0),
  plant(7, 2.2, -20.6, 2.0, 1.1),
  plant(7, 15.8, -20.5, 3.1, 0.95),
];

/** Rigged bananas that recoil from blasts, in the beds either side of the court. */
export const HERO_BANANAS: Array<[number, number]> = [
  [-8.7, -9.6],
  [8.7, -9.9],
];
