// Deterministic CPU bakers for every texture that does not come from Poly Haven.
// Each function returns { data: Buffer (RGBA8), size } so build-assets.mjs can encode it to KTX2.
// Image row 0 is the TOP of the image and is sampled at v = 0 at runtime.

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function hash3(x, y, z) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function noise3(x, y, z) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);
  const layer = (k) =>
    lerp(
      lerp(hash3(ix, iy, k), hash3(ix + 1, iy, k), ux),
      lerp(hash3(ix, iy + 1, k), hash3(ix + 1, iy + 1, k), ux),
      uy,
    );
  return lerp(layer(iz), layer(iz + 1), uz);
}

function fbm3(x, y, z, octaves = 4) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise3(x, y, z);
    norm += amp;
    x = x * 2.03 + 17.1;
    y = y * 2.03 + 3.7;
    z = z * 2.03 + 9.2;
    amp *= 0.55;
  }
  return sum / norm;
}

/** Inverted Worley noise: 1 at a feature point, falling to 0 (billowing cauliflower lobes). */
function billow3(x, y, z) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  let best = 9;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cx = ix + dx;
        const cy = iy + dy;
        const cz = iz + dz;
        const px = cx + hash3(cx, cy, cz) - x;
        const py = cy + hash3(cy, cz, cx) - y;
        const pz = cz + hash3(cz, cx, cy) - z;
        const d = px * px + py * py + pz * pz;
        if (d < best) best = d;
      }
    }
  }
  return clamp01(1 - Math.sqrt(best));
}

const image = (size) => ({ data: Buffer.alloc(size * size * 4), size });

function put(img, x, y, r, g, b, a = 1) {
  const i = (y * img.size + x) * 4;
  img.data[i] = Math.round(clamp01(r) * 255);
  img.data[i + 1] = Math.round(clamp01(g) * 255);
  img.data[i + 2] = Math.round(clamp01(b) * 255);
  img.data[i + 3] = Math.round(clamp01(a) * 255);
}

/** Tangent-space normal map (+Y = up in the image) from a height function sampled on a grid. */
function normalFromHeight(size, height, strength) {
  const img = image(size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const at = (dx, dy) => height[((y + dy + size) % size) * size + ((x + dx + size) % size)];
      const nx = (at(-1, 0) - at(1, 0)) * strength;
      const ny = (at(0, 1) - at(0, -1)) * strength;
      const len = Math.hypot(nx, ny, 1);
      put(img, x, y, (nx / len) * 0.5 + 0.5, (ny / len) * 0.5 + 0.5, (1 / len) * 0.5 + 0.5);
    }
  }
  return img;
}

/* ------------------------------------------------------------------ smoke */

/** 8x8 flipbook of a billowing puff: density atlas (R density, G wisps, B thickness) + normal atlas (A = AO). */
export function bakeSmokeAtlases(size = 1024) {
  const grid = 8;
  const cell = size / grid;
  const density = image(size);
  const normal = image(size);
  const field = new Float32Array(cell * cell);

  for (let frame = 0; frame < grid * grid; frame++) {
    const life = frame / (grid * grid - 1);
    const z = frame * 0.055;
    const ox = (frame % grid) * cell;
    const oy = Math.floor(frame / grid) * cell;

    for (let y = 0; y < cell; y++) {
      for (let x = 0; x < cell; x++) {
        const u = (x / (cell - 1)) * 2 - 1;
        const v = 1 - (y / (cell - 1)) * 2;
        const warp = fbm3(u * 1.7 + 5, v * 1.7, z, 3) - 0.5;
        const wu = u * (1.05 - life * 0.18) + warp * 0.45;
        const wv = v * (1.05 - life * 0.18) - warp * 0.4;
        const lobes = billow3(wu * 2.4 + 11, wv * 2.4 + 4, z * 1.6);
        const detail = billow3(wu * 5.2, wv * 5.2 + 7, z * 2.4);
        const grain = fbm3(wu * 4.5, wv * 4.5, z * 2, 4);
        const r = Math.hypot(wu, wv);
        const body = smooth(0.0, 0.55, 0.78 + (lobes - 0.45) * 0.55 + (grain - 0.5) * 0.3 - r);
        // Hard guarantee of zero density at the cell border so frames never show a disc edge.
        const border = 1 - smooth(0.74, 0.96, Math.hypot(u, v));
        field[y * cell + x] = body * border * (0.55 + 0.3 * lobes + 0.25 * detail);
      }
    }

    for (let y = 0; y < cell; y++) {
      for (let x = 0; x < cell; x++) {
        const at = (dx, dy) =>
          field[Math.min(cell - 1, Math.max(0, y + dy)) * cell + Math.min(cell - 1, Math.max(0, x + dx))];
        const d = at(0, 0);
        const u = (x / (cell - 1)) * 2 - 1;
        const v = 1 - (y / (cell - 1)) * 2;
        const wisp = fbm3(u * 3.4 + warpPhase(life), v * 3.4, z * 1.3 + 31, 4);
        const thick = clamp01((d + at(-4, 0) + at(4, 0) + at(0, -4) + at(0, 4)) / 4.2);
        put(density, ox + x, oy + y, d, smooth(0.25, 0.75, wisp), thick);

        const nx = u * 0.55 + (at(-2, 0) - at(2, 0)) * 3.2;
        const ny = v * 0.55 + (at(0, 2) - at(0, -2)) * 3.2;
        const nz = Math.sqrt(Math.max(0.12, 1 - Math.min(0.9, nx * nx + ny * ny)));
        const len = Math.hypot(nx, ny, nz);
        const cavity = (at(-6, 0) + at(6, 0) + at(0, -6) + at(0, 6)) / 4 - d;
        const ao = clamp01(0.82 - cavity * 1.6 + v * 0.18);
        put(
          normal,
          ox + x,
          oy + y,
          (nx / len) * 0.5 + 0.5,
          (ny / len) * 0.5 + 0.5,
          (nz / len) * 0.5 + 0.5,
          Math.max(0.3, ao),
        );
      }
    }
  }
  return { density, normal };
}

function warpPhase(life) {
  return life * 1.8;
}

/* --------------------------------------------------------------- fireball */

/** 4x4 flipbook of turbulent flash-powder plasma: R density, G temperature, B erosion mask. */
export function bakeFireballAtlas(size = 1024) {
  const grid = 4;
  const cell = size / grid;
  const img = image(size);
  for (let frame = 0; frame < 16; frame++) {
    const life = frame / 15;
    const ox = (frame % grid) * cell;
    const oy = Math.floor(frame / grid) * cell;
    for (let y = 0; y < cell; y++) {
      for (let x = 0; x < cell; x++) {
        const u = (x / (cell - 1)) * 2 - 1;
        const v = 1 - (y / (cell - 1)) * 2;
        const r = Math.hypot(u, v);
        const z = frame * 0.16;
        const turb = fbm3(u * 2.6 + 3, v * 2.6 - life * 1.4, z, 5);
        const lobes = billow3(u * 3.3, v * 3.3 - life * 1.1, z);
        const reach = 0.42 + life * 0.36 + (turb - 0.5) * 0.85 + (lobes - 0.4) * 0.3;
        const border = 1 - smooth(0.72, 0.97, r);
        const d = smooth(-0.08, 0.34, reach - r) * border;
        const temp = clamp01(1.15 - r / Math.max(0.2, reach) - life * 0.45 + (turb - 0.5) * 0.9);
        const erosion = smooth(0.22, 0.8, fbm3(u * 5.5, v * 5.5 - life * 2, z + 40, 4));
        put(img, ox + x, oy + y, d * (0.62 + lobes * 0.55), temp * d, erosion);
      }
    }
  }
  return img;
}

/* ----------------------------------------------------------------- scorch */

/** Ground blast mark: sooty radial streaks, gritty speckles, chalky potassium-ash centre. */
export function bakeScorchDecal(size = 512) {
  const albedo = image(size);
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / (size - 1)) * 2 - 1;
      const v = (y / (size - 1)) * 2 - 1;
      const r = Math.hypot(u, v);
      const a = Math.atan2(v, u);
      const cx = Math.cos(a);
      const cy = Math.sin(a);
      const ray = fbm3(cx * 7 + 20, cy * 7 + 20, r * 1.2, 4);
      const reach = 0.38 + smooth(0.3, 0.72, ray) * 0.58;
      const soot = smooth(0.0, 0.34, reach - r) * (1 - smooth(0.82, 0.98, r));
      const grit = fbm3(u * 26, v * 26, 2.5, 3);
      const speck = hash3(x >> 2, y >> 2, 7) > 0.965 ? 1 : 0;
      const ash = smooth(0.34, 0.02, r + (fbm3(u * 7, v * 7, 9, 4) - 0.5) * 0.5);
      const shade = 0.045 + grit * 0.05 + ash * (0.36 + grit * 0.3);
      const alpha = clamp01(soot * (0.72 + grit * 0.55) + speck * soot * 0.6 + ash * 0.5);
      put(albedo, x, y, shade * 1.04, shade, shade * 0.95, alpha);
      height[y * size + x] = (grit * 0.7 + ash * 0.3 + speck * 0.4) * soot;
    }
  }
  return { albedo, normal: normalFromHeight(size, height, 2.4) };
}

/* ------------------------------------------------- tyre rubber + plastics */

/** Procedural PBR set from one height function. Poly Haven has no tyre-tread or scuffed-plastic scans. */
function bakeSet(size, sample) {
  const albedo = image(size);
  const orm = image(size);
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const s = sample(x / size, y / size);
      height[y * size + x] = s.h;
      put(albedo, x, y, s.r, s.g, s.b);
      put(orm, x, y, s.ao, s.rough, s.metal ?? 0);
    }
  }
  return { albedo, orm, height };
}

export function bakeRubberTread(size = 512) {
  const set = bakeSet(size, (u, v) => {
    const chevron = (u * 6 + Math.abs(v - 0.5) * 3.2) % 1;
    const groove = smooth(0.18, 0.3, chevron) * (1 - smooth(0.82, 0.94, chevron));
    const centre = smooth(0.015, 0.04, Math.abs(v - 0.5));
    const block = groove * centre;
    const dirt = fbm3(u * 14, v * 14, 1, 4);
    const tone = 0.11 + block * 0.045 + smooth(0.55, 0.8, dirt) * 0.07;
    return {
      h: block + dirt * 0.18,
      r: tone * 1.03,
      g: tone,
      b: tone * 0.97,
      ao: 0.55 + block * 0.45,
      rough: 0.86 + dirt * 0.12,
    };
  });
  return { albedo: set.albedo, orm: set.orm, normal: normalFromHeight(size, set.height, 2.6) };
}

export function bakePlasticScuffed(size = 512) {
  const scratch = new Float32Array(size * size);
  for (let i = 0; i < 240; i++) {
    let x = hash3(i, 1, 2) * size;
    let y = hash3(i, 3, 4) * size;
    const a = hash3(i, 5, 6) * Math.PI;
    const len = 8 + hash3(i, 7, 8) * 60;
    for (let t = 0; t < len; t++) {
      scratch[((Math.floor(y) + size) % size) * size + ((Math.floor(x) + size) % size)] = 1;
      x += Math.cos(a);
      y += Math.sin(a);
    }
  }
  const set = bakeSet(size, (u, v) => {
    const s = scratch[Math.floor(v * size) * size + Math.floor(u * size)];
    const grime = smooth(0.5, 0.82, fbm3(u * 7, v * 7, 4, 5));
    const tone = 0.93 - grime * 0.22 + s * 0.07;
    return {
      h: fbm3(u * 60, v * 60, 8, 2) * 0.12 - s * 0.35,
      r: tone,
      g: tone * (1 - grime * 0.03),
      b: tone * (1 - grime * 0.08),
      ao: 1 - grime * 0.12,
      rough: 0.32 + grime * 0.34 + s * 0.3,
    };
  });
  return { albedo: set.albedo, orm: set.orm, normal: normalFromHeight(size, set.height, 1.6) };
}

/* ------------------------------------------------------ pyro prop atlas */

/**
 * 4x4 atlas shared by every firecracker mesh. Cell order must match PYRO_CELL in src/weapons/PyroAtlas.ts.
 */
export function bakePyroAtlas(size = 1024) {
  const grid = 4;
  const cell = size / grid;
  const albedo = image(size);
  const orm = image(size);
  const height = new Float32Array(size * size);

  const paper = (u, v, r, g, b, rough = 0.85) => {
    const crinkle = billow3(u * 9, v * 9, 3);
    const k = 0.82 + crinkle * 0.3;
    return { r: r * k, g: g * k, b: b * k, rough, metal: 0, h: crinkle };
  };
  const foil = (u, v, base, stripe) => {
    const band = (v * 5) % 1 < 0.22 || Math.abs(((u * 8 + v * 8) % 1) - 0.5) < 0.07;
    const c = band ? stripe : base;
    const seam = Math.abs(u - 0.5) < 0.012 ? 0.6 : 1;
    const wrinkle = fbm3(u * 11, v * 11, 6, 4);
    const k = (0.8 + wrinkle * 0.4) * seam;
    return { r: c[0] * k, g: c[1] * k, b: c[2] * k, rough: 0.28 + wrinkle * 0.14, metal: 0.75, h: wrinkle * 0.5 + (seam < 1 ? 0.6 : 0) };
  };
  const bamboo = (u, v) => {
    const grain = fbm3(u * 34, v * 2.2, 12, 4);
    const node = Math.abs(((v * 2.5) % 1) - 0.5) < 0.025 ? 0.7 : 1;
    const k = (0.72 + grain * 0.55) * node;
    return { r: 0.72 * k, g: 0.58 * k, b: 0.33 * k, rough: 0.62, metal: 0, h: grain };
  };

  const cells = [
    // 0: woven abaca hemp twine
    (u, v) => {
      const a = Math.abs(Math.sin((u + v) * Math.PI * 11));
      const b = Math.abs(Math.sin((u - v) * Math.PI * 11));
      const over = (Math.floor((u + v) * 11) + Math.floor((u - v) * 11)) & 1 ? a : b;
      const fibre = fbm3(u * 60, v * 60, 1, 3);
      const k = 0.45 + over * 0.5 + fibre * 0.35;
      return { r: 0.66 * k, g: 0.53 * k, b: 0.34 * k, rough: 0.92, metal: 0, h: over + fibre * 0.4 };
    },
    // 1: folded newsprint with faint ink columns and creases
    (u, v) => {
      const column = Math.floor(u * 4);
      const inColumn = (u * 4) % 1 > 0.1 && (u * 4) % 1 < 0.9;
      const line = (v * 26) % 1 < 0.45;
      const word = hash3(column, Math.floor(v * 26), Math.floor(u * 46)) > 0.3;
      const headline = v > 0.08 && v < 0.17 && inColumn && hash3(Math.floor(u * 22), 2, 9) > 0.25;
      const ink = (inColumn && line && word) || headline ? 0.45 : 0;
      const crease = Math.abs(v - u * 0.55 - 0.2) < 0.008 || Math.abs(u - 0.62) < 0.006;
      const s = paper(u, v, 0.8, 0.77, 0.69);
      const k = (1 - ink * 0.7) * (crease ? 0.78 : 1);
      return { ...s, r: s.r * k, g: s.g * k, b: s.b * k, h: s.h * 0.4 - (crease ? 0.6 : 0) };
    },
    // 2: crimson tissue with a gold-stamped character band
    (u, v) => {
      const inBand = v > 0.36 && v < 0.64;
      const gx = (u * 6) % 1;
      const gy = (v - 0.4) / 0.2;
      let stroke = false;
      if (inBand && gy > 0 && gy < 1 && gx > 0.18 && gx < 0.82) {
        const col = Math.floor((gx - 0.18) / 0.128);
        const row = Math.floor(gy * 5);
        const id = Math.floor(u * 6);
        stroke = row % 2 === 0 ? hash3(id, row, 5) > 0.25 : col === 2 || hash3(id, row, col) > 0.72;
      }
      const edge = Math.abs(v - 0.34) < 0.012 || Math.abs(v - 0.66) < 0.012;
      const s = paper(u, v, 0.74, 0.07, 0.08, 0.8);
      if (stroke || edge) return { r: 0.92, g: 0.7, b: 0.22, rough: 0.35, metal: 0.8, h: s.h };
      return s;
    },
    // 3: chalky grey clay plug
    (u, v) => {
      const n = fbm3(u * 18, v * 18, 22, 4);
      const k = 0.75 + n * 0.45;
      return { r: 0.6 * k, g: 0.57 * k, b: 0.52 * k, rough: 0.97, metal: 0, h: n };
    },
    // 4: red-and-gold festive foil
    (u, v) => foil(u, v, [0.78, 0.06, 0.07], [0.95, 0.72, 0.2]),
    // 5: split bamboo
    bamboo,
    // 6: sparkling grey iron-filings slurry
    (u, v) => {
      const n = fbm3(u * 40, v * 40, 5, 3);
      const fleck = hash3(Math.floor(u * 90), Math.floor(v * 90), 3) > 0.9 ? 1 : 0;
      const k = 0.3 + n * 0.3 + fleck * 0.45;
      return { r: k, g: k * 1.01, b: k * 1.05, rough: 0.9 - fleck * 0.55, metal: 0.15 + fleck * 0.8, h: n + fleck * 0.8 };
    },
    // 7: pitted black oxidised slag
    (u, v) => {
      const pit = billow3(u * 14, v * 14, 8);
      const k = 0.05 + pit * 0.12;
      return { r: k * 1.1, g: k, b: k * 0.95, rough: 0.98, metal: 0.1, h: -pit };
    },
    // 8: grey tissue wick
    (u, v) => paper(u, v, 0.55, 0.54, 0.52, 0.95),
    // 9: red-dipped paint
    (u, v) => paper(u, v, 0.8, 0.1, 0.08, 0.6),
    // 10: blue-and-gold foil
    (u, v) => foil(u, v, [0.08, 0.36, 0.82], [0.95, 0.74, 0.24]),
    // 11: gold foil
    (u, v) => foil(u, v, [0.93, 0.68, 0.14], [0.98, 0.82, 0.36]),
  ];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const index = Math.floor(y / cell) * grid + Math.floor(x / cell);
      const s = (cells[index] ?? cells[3])((x % cell) / cell, (y % cell) / cell);
      put(albedo, x, y, s.r, s.g, s.b);
      put(orm, x, y, 0.8 + clamp01(s.h) * 0.2, s.rough, s.metal);
      height[y * size + x] = s.h;
    }
  }
  return { albedo, orm, normal: normalFromHeight(size, height, 2.0) };
}
