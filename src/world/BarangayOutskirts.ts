import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GraphicsTierConfig } from '../config/GraphicsTier';
import type { PyroLightPool } from '../rendering/PyroLightPool';
import { attachSoftDepth, PARTICLE_LAYER, SOFT_FRAGMENT_PARS, SOFT_VERTEX_PARS } from '../rendering/SoftDepth';
import type { BarangayMaterialPalette } from './BarangayMaterials';
import { OUTER_LAMPS, PUDDLE_GLSL } from './SurfaceShaders';

/** Half-width of the ground. Fog is fully opaque well before this, so the edge can never be seen. */
const WORLD_HALF = 230;
const CANAL_NORTH_Z = -30.95;
const CANAL_SOUTH_Z = -21.6;
const WATER_Y = -1.15;
const PARAPET_TOP = 1.35;
const SKYLINE_RADIUS = 172;

export interface OuterHouse {
  x: number;
  z: number;
  w: number;
  d: number;
  floors: number;
  rotY: number;
}

export interface HaloSpot {
  position: THREE.Vector3;
  color: THREE.Color;
  size: number;
  /** 0 = steady, otherwise blinks per second. */
  blink: number;
}

/** Small seeded generator so the neighbourhood is identical on every load. */
export function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Houses beyond the playable block: both ends of the kalsada, the blocks behind, and the far bank. */
export function planOuterHouses(): OuterHouse[] {
  const rand = seededRandom(2027);
  const out: OuterHouse[] = [];
  const row = (fromX: number, toX: number, frontZ: number, facing: 1 | -1, gap: number) => {
    const dir = Math.sign(toX - fromX);
    let x = fromX;
    while ((toX - x) * dir > 0) {
      const w = 5.6 + rand() * 2.4;
      const d = 5.6 + rand() * 1.8;
      out.push({
        x: x + (dir * w) / 2,
        z: frontZ - facing * (d / 2),
        w,
        d,
        floors: rand() < 0.38 ? 3 : 2,
        rotY: (rand() - 0.5) * 0.07,
      });
      x += dir * (w + 0.7 + rand() * gap);
    }
  };
  for (const side of [-1, 1]) {
    row(side * 31.5, side * 150, -3.1, 1, 1.4); // north side of the street, facing south
    row(side * 31.5, side * 150, 5.6, -1, 1.4); // south side of the street, facing north
    row(side * 32, side * 95, -11.8, 1, 3);
    row(side * 32, side * 95, 15.5, -1, 3);
    row(side * 27, side * 80, 25, -1, 4);
    row(side * 38.5, side * 130, -31.8, 1, 2.2); // far bank, either side of the original row
  }
  row(-60, 60, 34, -1, 3);
  row(-60, 60, 45, -1, 5);
  row(-70, 70, -41.5, 1, 3);
  row(-70, 70, -52, 1, 5);
  return out;
}

function groundPlane(minX: number, maxX: number, minZ: number, maxZ: number, y: number): THREE.BufferGeometry {
  const w = maxX - minX;
  const d = maxZ - minZ;
  const geo = new THREE.PlaneGeometry(w, d, Math.ceil(w / 23), Math.ceil(d / 23));
  geo.rotateX(-Math.PI / 2);
  geo.translate((minX + maxX) / 2, y, (minZ + maxZ) / 2);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 3.2, -pos.getZ(i) / 3.2);
  return geo;
}

const WATER_NOISE = /* glsl */ `
  // Slow oily swell: gradient of two drifting noise layers.
  vec2 waterSlope(vec2 p, float t) {
    vec2 a = p * 0.9 + vec2(t * 0.10, t * 0.05);
    vec2 b = p * 2.7 - vec2(t * 0.07, t * 0.16);
    float e = 0.12;
    float n0 = puddleNoise(a) * 0.65 + puddleNoise(b) * 0.35;
    float nx = puddleNoise(a + vec2(e, 0.0)) * 0.65 + puddleNoise(b + vec2(e, 0.0)) * 0.35;
    float nz = puddleNoise(a + vec2(0.0, e)) * 0.65 + puddleNoise(b + vec2(0.0, e)) * 0.35;
    return vec2(nx - n0, nz - n0) / e;
  }
`;

/** Rippled, murky canal water built on the planar reflector. */
const ESTERO_SHADER = {
  name: 'EsteroWater',
  uniforms: {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    uTime: { value: 0 },
  },
  vertexShader: /* glsl */ `
    #include <fog_pars_vertex>
    uniform mat4 textureMatrix;
    varying vec4 vReflectUv;
    varying vec3 vWorld;
    void main() {
      vReflectUv = textureMatrix * vec4(position, 1.0);
      vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }
  `,
  fragmentShader: /* glsl */ `
    #include <fog_pars_fragment>
    ${PUDDLE_GLSL}
    ${WATER_NOISE}
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform float uTime;
    varying vec4 vReflectUv;
    varying vec3 vWorld;
    void main() {
      vec2 slope = waterSlope(vWorld.xz, uTime);
      vec3 view = normalize(cameraPosition - vWorld);
      vec2 uv = vReflectUv.xy / vReflectUv.w + slope * vec2(0.022, 0.045);
      vec3 mirror = texture2D(tDiffuse, clamp(uv, 0.001, 0.999)).rgb;
      float fresnel = 0.12 + 0.88 * pow(1.0 - clamp(view.y + slope.y * 0.12, 0.0, 1.0), 4.0);
      // Silt, algae film and drifting scum.
      float film = smoothstep(0.52, 0.72, puddleField(vWorld.xz * 1.3 + vec2(uTime * 0.03, 0.0)));
      vec3 silt = mix(color, color * vec3(1.5, 1.9, 0.9), film);
      gl_FragColor = vec4(mix(silt, mirror, fresnel * (1.0 - film * 0.45)), 1.0);
      #include <fog_fragment>
    }
  `,
};

/** True when a sight line over the parapet can reach the water, so the mirror is worth rendering. */
export function canSeeEstero(eye: THREE.Vector3): boolean {
  const run = eye.z - CANAL_SOUTH_Z;
  if (run <= 0.2) return true;
  if (eye.y <= PARAPET_TOP) return false;
  const waterHitZ = CANAL_SOUTH_Z - ((PARAPET_TOP - WATER_Y) * run) / (eye.y - PARAPET_TOP);
  return waterHitZ > CANAL_NORTH_Z;
}

function buildEstero(root: THREE.Group, tier: GraphicsTierConfig): { tick(t: number): void; dispose(): void } {
  const geo = new THREE.PlaneGeometry(WORLD_HALF * 2, 9.6);
  const place = (mesh: THREE.Mesh) => {
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(0, WATER_Y, -26.3);
    root.add(mesh);
  };

  if (tier.enableEsteroReflection) {
    const water = new Reflector(geo, {
      clipBias: 0.003,
      textureWidth: Math.floor(window.innerWidth * 0.5),
      textureHeight: Math.floor(window.innerHeight * 0.5),
      color: 0x10160f,
      shader: ESTERO_SHADER,
    });
    const material = water.material as THREE.ShaderMaterial;
    material.fog = true;
    // Sparks, smoke and fireballs live on their own layer; keep them in the canal reflection.
    const mirror = water as Reflector & { getReflectionCamera(source: THREE.Camera): THREE.Camera };
    const renderMirror = water.onBeforeRender;
    const eye = new THREE.Vector3();
    water.onBeforeRender = function (...args) {
      // The mirror redraws the whole scene, so skip it while the parapet hides the water.
      if (!canSeeEstero(eye.setFromMatrixPosition(args[2].matrixWorld))) return;
      const reflection = mirror.getReflectionCamera(args[2]);
      reflection.layers.enable(PARTICLE_LAYER);
      reflection.userData.isMainView = false; // clone() copied the main camera's flag
      renderMirror.apply(this, args);
    };
    place(water);
    return {
      tick: (t) => (material.uniforms.uTime.value = t),
      dispose: () => {
        geo.dispose();
        water.dispose();
      },
    };
  }

  const time = { value: 0 };
  const material = new THREE.MeshStandardMaterial({ color: 0x10160f, roughness: 0.09, metalness: 0.1 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader =
      'varying vec3 vWaterWorld;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvWaterWorld = (modelMatrix * vec4(position, 1.0)).xyz;',
      );
    shader.fragmentShader =
      `uniform float uTime;\nvarying vec3 vWaterWorld;\n${PUDDLE_GLSL}${WATER_NOISE}` +
      shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        `vec2 slope = waterSlope(vWaterWorld.xz, uTime) * 0.12;
        normal = normalize((viewMatrix * vec4(-slope.x, 1.0, -slope.y, 0.0)).xyz);`,
      );
  };
  place(new THREE.Mesh(geo, material));
  return {
    tick: (t) => (time.value = t),
    dispose: () => {
      geo.dispose();
      material.dispose();
    },
  };
}

/**
 * Paints the district around the barangay. Red marks coverage, green marks lit windows and blue
 * marks how near the layer is. The shader turns those into colours that follow the live fog.
 */
function paintSkyline(): THREE.CanvasTexture {
  const W = 4096;
  const H = 256;
  const rand = seededRandom(1231);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);

  const tower = (x: number, w: number, h: number, near: number, litChance: number) => {
    ctx.fillStyle = `rgb(255,0,${near})`;
    ctx.fillRect(x, H - h, w, h);
    if (rand() < 0.4) ctx.fillRect(x + w * 0.3, H - h - 5, w * 0.35, 5);
    for (let wy = H - h + 4; wy < H - 30; wy += 5) {
      for (let wx = x + 2; wx < x + w - 3; wx += 4) {
        if (rand() > litChance) continue;
        ctx.fillStyle = `rgb(255,${90 + Math.floor(rand() * 165)},${near})`;
        ctx.fillRect(wx, wy, 2, 2);
      }
    }
  };

  // Hazy far condominiums, bunched into two business districts.
  for (const [centre, spread, count] of [[900, 420, 26], [2900, 520, 30], [3800, 200, 7]]) {
    for (let i = 0; i < count; i++) {
      const offset = (rand() + rand() - 1) * spread;
      const tall = 1 - Math.abs(offset) / spread;
      tower(centre + offset, 16 + rand() * 24, 62 + rand() * 40 + tall * 90, 60, 0.16);
    }
  }
  // Low-rise town.
  for (let x = 0; x < W; ) {
    const w = 18 + rand() * 34;
    tower(x, w, 34 + rand() * 30, 150, 0.035);
    x += w * (0.8 + rand() * 0.4);
  }
  // Tree crowns and coconut palms in front.
  const canopy = (x: number, y: number, r: number) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  ctx.fillStyle = 'rgb(255,0,255)';
  for (let i = 0; i < 150; i++) {
    const x = rand() * W;
    const top = 26 + rand() * 24;
    for (let k = 0; k < 9; k++) canopy(x + (rand() - 0.5) * 44, H - top + rand() * 18, 7 + rand() * 9);
    ctx.fillRect(x - 24, H - top + 10, 48, top);
  }
  ctx.strokeStyle = 'rgb(255,0,255)';
  for (let i = 0; i < 46; i++) {
    const x = rand() * W;
    const h = 52 + rand() * 38;
    const lean = (rand() - 0.5) * 14;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, H);
    ctx.quadraticCurveTo(x, H - h * 0.6, x + lean, H - h);
    ctx.stroke();
    ctx.lineWidth = 1.6;
    for (let f = 0; f < 11; f++) {
      const a = (f / 11) * Math.PI * 2;
      const reach = 13 + rand() * 5;
      ctx.beginPath();
      ctx.moveTo(x + lean, H - h);
      ctx.quadraticCurveTo(
        x + lean + Math.cos(a) * reach * 0.6,
        H - h - 7 + Math.sin(a) * 5,
        x + lean + Math.cos(a) * reach,
        H - h + 5 + Math.sin(a) * 8,
      );
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function buildSkyline(root: THREE.Group, fogColor: THREE.Color): () => void {
  const height = 46;
  const map = paintSkyline();
  const geo = new THREE.CylinderGeometry(SKYLINE_RADIUS, SKYLINE_RADIUS, height, 96, 1, true);
  geo.translate(0, height / 2 - 2, 0);
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { uMap: { value: map }, uFogColor: { value: fogColor } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uFogColor;
      varying vec2 vUv;
      void main() {
        vec3 layers = texture2D(uMap, vUv).rgb;
        if (layers.r < 0.5) discard;
        // Nearer layers are darker. Everything dissolves into the fog toward the ground.
        float haze = mix(0.8, 0.34, layers.b) + 0.45 * (1.0 - smoothstep(0.02, 0.34, vUv.y));
        vec3 col = uFogColor * min(haze, 1.0);
        col += vec3(1.0, 0.68, 0.34) * layers.g * 0.32 * smoothstep(0.06, 0.3, vUv.y);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -5;
  root.add(mesh);
  return () => {
    map.dispose();
    geo.dispose();
    material.dispose();
  };
}

/** Humid glow around bulbs, lanterns and rooftop beacons: one instanced draw. */
function buildHalos(root: THREE.Group, spots: HaloSpot[]): { material: THREE.ShaderMaterial; dispose(): void } {
  const geo = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  geo.index = quad.index;
  geo.setAttribute('position', quad.attributes.position);
  geo.instanceCount = spots.length;
  const centre = new Float32Array(spots.length * 4);
  const tint = new Float32Array(spots.length * 4);
  spots.forEach((s, i) => {
    centre.set([s.position.x, s.position.y, s.position.z, s.size], i * 4);
    tint.set([s.color.r, s.color.g, s.color.b, s.blink], i * 4);
  });
  geo.setAttribute('aCentre', new THREE.InstancedBufferAttribute(centre, 4));
  geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 4));

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      ${SOFT_VERTEX_PARS}
      attribute vec4 aCentre;
      attribute vec4 aTint;
      uniform float uTime;
      varying vec2 vQuad;
      varying vec3 vTint;
      void main() {
        vQuad = position.xy * 2.0;
        float blink = aTint.w > 0.0 ? smoothstep(-0.2, 0.6, sin(uTime * 6.2832 * aTint.w + aCentre.x)) : 1.0;
        vec4 mv = viewMatrix * vec4(aCentre.xyz, 1.0);
        float dist = -mv.z;
        vTint = aTint.rgb * blink * exp(-dist * 0.011) * smoothstep(0.4, 2.5, dist);
        mv.xy += position.xy * aCentre.w;
        vViewZ = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      ${SOFT_FRAGMENT_PARS}
      varying vec2 vQuad;
      varying vec3 vTint;
      void main() {
        float r = length(vQuad);
        float edge = max(0.0, 1.0 - r);
        float glow = edge * edge * (0.12 + 0.5 * exp(-r * r * 26.0));
        gl_FragColor = vec4(vTint * glow * softFade(0.35), 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 7;
  attachSoftDepth(mesh, material);
  root.add(mesh);
  return {
    material,
    dispose: () => {
      geo.dispose();
      quad.dispose();
      material.dispose();
    },
  };
}

/** Low drifting banks of humidity and firecracker smoke that give the streets depth. */
function buildMist(
  root: THREE.Group,
  tier: GraphicsTierConfig,
  fogColor: THREE.Color,
): { material: THREE.ShaderMaterial; applyTier(t: GraphicsTierConfig): void; dispose(): void } {
  // x, y, z, width
  const banks: Array<[number, number, number, number]> = [
    [-27, 1.0, 1, 15], [27, 1.0, 1, 15], [0, 0.9, -17, 17], [-13, 0.8, 1.2, 12],
    [14, 0.8, 1, 12], [4.8, 0.9, 15, 8], [-40, 1.4, 1, 18], [40, 1.4, 1, 18],
    [-14, 0.6, -20, 15], [14, 0.6, -20, 15], [-5.7, 0.9, 15, 8], [0, 0.7, -6, 14],
    [-56, 1.8, 1, 24], [56, 1.8, 1, 24], [-20, 0.2, -26, 20], [18, 0.2, -26, 20],
  ];
  const geo = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  geo.index = quad.index;
  geo.setAttribute('position', quad.attributes.position);
  geo.setAttribute('aBank', new THREE.InstancedBufferAttribute(new Float32Array(banks.flat()), 4));

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: { value: 0 }, uFogColor: { value: fogColor } },
    vertexShader: /* glsl */ `
      ${SOFT_VERTEX_PARS}
      attribute vec4 aBank;
      uniform float uTime;
      varying vec2 vQuad;
      varying vec2 vDrift;
      varying float vHeight;
      void main() {
        vQuad = position.xy * 2.0;
        vec3 centre = aBank.xyz;
        centre.x += sin(uTime * 0.05 + aBank.z) * 1.6;
        vDrift = position.xy * vec2(aBank.w, 3.4) + aBank.xz * 3.1;
        vec4 mv = viewMatrix * vec4(centre, 1.0);
        mv.xy += position.xy * vec2(aBank.w, 3.4);
        vHeight = centre.y + position.y * 3.4;
        vViewZ = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      ${SOFT_FRAGMENT_PARS}
      ${PUDDLE_GLSL}
      uniform float uTime;
      uniform vec3 uFogColor;
      varying vec2 vQuad;
      varying vec2 vDrift;
      varying float vHeight;
      void main() {
        vec2 p = vDrift * 0.42 + vec2(uTime * 0.05, -uTime * 0.012);
        float n = puddleNoise(p) * 0.55 + puddleNoise(p * 2.3 + 7.0) * 0.3 + puddleNoise(p * 5.1) * 0.15;
        float shape = max(0.0, 1.0 - dot(vQuad, vQuad));
        float alpha = shape * smoothstep(0.3, 0.8, n) * 0.34;
        // Thin out toward the ground so the card never draws a line across the street.
        alpha *= softFade(4.0) * smoothstep(0.0, 1.1, vHeight) * smoothstep(2.0, 9.0, vViewZ);
        gl_FragColor = vec4(uFogColor * 1.7, alpha);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  attachSoftDepth(mesh, material);
  root.add(mesh);
  const applyTier = (t: GraphicsTierConfig) => (geo.instanceCount = t.id === 'high' ? banks.length : 8);
  applyTier(tier);
  return {
    material,
    applyTier,
    dispose: () => {
      geo.dispose();
      quad.dispose();
      material.dispose();
    },
  };
}

/** Fiesta banderitas strung over the street and laundry left out in the eskinitas, in one mesh. */
function buildBunting(root: THREE.Group, pyroLights: PyroLightPool): { tick(t: number): void; dispose(): void } {
  const rand = seededRandom(77);
  const pos: number[] = [];
  const col: number[] = [];
  const uv: number[] = []; // v = how freely this vertex swings
  const nrm: number[] = [];
  const colour = new THREE.Color();
  const tri = (pts: THREE.Vector3[], swing: number[], hex: number) => {
    colour.setHex(hex);
    const n = pts[1].clone().sub(pts[0]).cross(pts[2].clone().sub(pts[0])).normalize();
    pts.forEach((p, i) => {
      pos.push(p.x, p.y, p.z);
      col.push(colour.r, colour.g, colour.b);
      uv.push(0, swing[i]);
      nrm.push(n.x, n.y, n.z);
    });
  };
  const at = (a: THREE.Vector3, b: THREE.Vector3, t: number, sag: number) =>
    a.clone().lerp(b, t).add(new THREE.Vector3(0, -4 * sag * t * (1 - t), 0));
  const cord = (a: THREE.Vector3, b: THREE.Vector3, sag: number) => {
    const up = new THREE.Vector3(0, 0.014, 0);
    for (let i = 0; i < 12; i++) {
      const p = at(a, b, i / 12, sag);
      const q = at(a, b, (i + 1) / 12, sag);
      tri([p, q, q.clone().add(up)], [0, 0, 0], 0x9a958a);
      tri([p, q.clone().add(up), p.clone().add(up)], [0, 0, 0], 0x9a958a);
    }
  };

  const flags = [0xd8232f, 0xf2c230, 0x1f6fd0, 0x1fa05a, 0xe86fa6, 0xe9e6dc];
  const strings: Array<[number, number, number, number, number]> = [
    // x0, z0, x1, z1, height
    [-20, -3, -17, 5.4, 5.0], [-14, 5.4, -10.4, -3.2, 5.1], [-9.6, -3.4, -3, 5.6, 5.3],
    [2, 5.6, 9.4, -3.4, 5.2], [10, -3.4, 14.5, 5.4, 5.0], [18, 5.4, 21, -3, 5.1],
    [-9.8, -8, 9.6, -5.2, 5.4], [-9.8, -5, 9.6, -9, 5.6],
    [-33, -3, -29, 5.6, 5.0], [33, -3, 29, 5.6, 5.0], [-44, 5.6, -40, -3, 5.1], [44, 5.6, 40, -3, 5.1],
  ];
  for (const [x0, z0, x1, z1, y] of strings) {
    const a = new THREE.Vector3(x0, y, z0);
    const b = new THREE.Vector3(x1, y, z1);
    const len = a.distanceTo(b);
    const sag = len * 0.045;
    cord(a, b, sag);
    const count = Math.floor(len / 0.34);
    for (let i = 0; i < count; i++) {
      if (rand() < 0.07) continue; // a few have torn off
      const p = at(a, b, (i + 0.12) / count, sag);
      const q = at(a, b, (i + 0.8) / count, sag);
      const tip = p.clone().add(q).multiplyScalar(0.5);
      tip.y -= 0.27 + rand() * 0.06;
      tri([p, tip, q], [0, 1, 0], flags[(i + Math.floor(rand() * 2)) % flags.length]);
    }
  }

  const cloth = [0xcfd6dc, 0x4f6f94, 0xa84a45, 0xd9c27a, 0x6d8f78, 0x8a5f8f];
  for (const [x0, x1, z, y] of [[2.7, 6.9, 10.6, 3.5], [2.7, 7.0, 15.2, 3.7], [-7.8, -3.8, 11.4, 3.6], [-7.6, -3.6, 16.2, 3.4]]) {
    const a = new THREE.Vector3(x0, y, z);
    const b = new THREE.Vector3(x1, y, z + 0.15);
    cord(a, b, 0.14);
    for (let i = 0; i < 6; i++) {
      const t0 = (i + 0.15) / 6;
      const p = at(a, b, t0, 0.14);
      const q = at(a, b, t0 + 0.1 + rand() * 0.02, 0.14);
      const drop = new THREE.Vector3(0, -(0.45 + rand() * 0.4), 0);
      const hex = cloth[Math.floor(rand() * cloth.length)];
      tri([p, p.clone().add(drop), q.clone().add(drop)], [0, 0.5, 0.5], hex);
      tri([p, q.clone().add(drop), q], [0, 0.5, 0], hex);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const time = { value: 0 };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.65 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader =
      'uniform float uTime;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float gust = 0.6 + 0.4 * sin(uTime * 0.6 + position.x * 0.12);
        float swing = sin(uTime * 3.1 + position.x * 2.3 + position.z * 1.7) * gust * uv.y;
        transformed += vec3(0.05, 0.02 * abs(swing), 0.09) * swing;`,
      );
  };
  pyroLights.injectMaterial(material, 'bunting');
  root.add(new THREE.Mesh(geo, material));
  return {
    tick: (t) => (time.value = t),
    dispose: () => {
      geo.dispose();
      material.dispose();
    },
  };
}

/** World positions of the lamps that run along the street beyond the playable block. */
export function outerLampPositions(): Array<{ x: number; poleZ: number; bulb: THREE.Vector3 }> {
  const lamps: Array<{ x: number; poleZ: number; bulb: THREE.Vector3 }> = [];
  for (const side of [-1, 1]) {
    for (let k = 0; k < OUTER_LAMPS.count; k++) {
      const x = side * (OUTER_LAMPS.firstX + k * OUTER_LAMPS.spacing);
      const north = k % 2 === 0;
      const z = north ? OUTER_LAMPS.northZ : OUTER_LAMPS.southZ;
      lamps.push({ x, poleZ: z + (north ? -0.95 : 0.95), bulb: new THREE.Vector3(x, OUTER_LAMPS.height, z) });
    }
  }
  return lamps;
}

/**
 * Everything that makes the barangay sit inside a bigger town instead of ending at a cliff: one
 * continuous ground, the canal and its seawalls, the skyline, halos, mist and banderitas.
 */
export function buildOutskirts(
  root: THREE.Group,
  tier: GraphicsTierConfig,
  mats: BarangayMaterialPalette,
  pyroLights: PyroLightPool,
  fogColor: THREE.Color,
  halos: HaloSpot[],
): { update(elapsed: number): void; applyTier(t: GraphicsTierConfig): void; dispose(): void } {
  const ground = new THREE.Mesh(
    mergeGeometries([
      groundPlane(-WORLD_HALF, WORLD_HALF, CANAL_SOUTH_Z, WORLD_HALF, 0),
      groundPlane(-WORLD_HALF, WORLD_HALF, -WORLD_HALF, CANAL_NORTH_Z, 0.2),
    ]),
    mats.asphaltWet,
  );
  ground.receiveShadow = true;
  root.add(ground);

  // Parapet, plus the seawalls that drop from both banks into the water.
  const box = (h: number, d: number, y: number, z: number) => {
    const g = new THREE.BoxGeometry(WORLD_HALF * 2, h, d);
    g.translate(0, y, z);
    return g;
  };
  const walls = new THREE.Mesh(
    mergeGeometries([
      box(PARAPET_TOP + 2.2, 0.36, (PARAPET_TOP - 2.2) / 2, CANAL_SOUTH_Z),
      box(0.1, 0.52, PARAPET_TOP, CANAL_SOUTH_Z),
      box(2.5, 0.5, -0.95, CANAL_NORTH_Z - 0.1),
    ]),
    mats.concreteCurb,
  );
  walls.castShadow = true;
  walls.receiveShadow = true;
  root.add(walls);

  const estero = buildEstero(root, tier);
  const disposeSkyline = buildSkyline(root, fogColor);
  const halo = buildHalos(root, halos);
  const mist = buildMist(root, tier, fogColor);
  const bunting = buildBunting(root, pyroLights);

  return {
    update(elapsed) {
      estero.tick(elapsed);
      bunting.tick(elapsed);
      halo.material.uniforms.uTime.value = elapsed;
      mist.material.uniforms.uTime.value = elapsed;
    },
    applyTier: mist.applyTier,
    dispose() {
      ground.geometry.dispose();
      walls.geometry.dispose();
      estero.dispose();
      disposeSkyline();
      halo.dispose();
      mist.dispose();
      bunting.dispose();
    },
  };
}
