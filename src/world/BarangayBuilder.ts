import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GraphicsTierConfig } from '../config/GraphicsTier';
import type { PhysicsWorld, PropKind } from '../physics/PhysicsWorld';
import type { RocketsSystem } from '../weapons/items/RocketsItem';
import type { BarangayMaterialPalette } from './BarangayMaterials';
import type { PyroLightPool } from '../rendering/PyroLightPool';
import { buildBarangayDetails } from './BarangayDetails';
import { createJalousieMaterial, createLightCone } from './NightLightShaders';
import { PUDDLE_GLSL } from './SurfaceShaders';
import { buildOutskirts, outerLampPositions, planOuterHouses, type HaloSpot } from './BarangayOutskirts';

export interface VineWallTarget {
  mesh: THREE.Mesh;
  dabs: Array<[number, number, number, number, number, number, number]>;
  primaryColor: string;
}

export interface BarangayBuildResult {
  group: THREE.Group;
  vineTargets: VineWallTarget[];
  update(elapsed: number): void;
  /** Call when a blast may have moved props, so cached shadows refresh. */
  disturbShadows(): void;
  applyTier(tier: GraphicsTierConfig): void;
  dispose(): void;
}

// Authentic Filipino barangay house pastel Boysen paint tints
const HOUSE_PASTELS = [
  0xb8d8be, // faded mint green
  0xe6bea5, // warm peach
  0xa6c8d8, // sky blue
  0xe3d28d, // canary yellow
  0xd8c2c8, // dusty rose
  0xc8c5bc, // raw palitada off-white
];

const STORE_HOUSE_X = 10.2;

type WallStyle = 'plaster' | 'chb' | 'wood' | 'yero';

// Weathered paint and bare-timber tints for plywood upper floors.
const WOOD_TINTS = [0xa39684, 0x7f9488, 0x8b9ba6, 0x94826e, 0xb5aa94];
// Bare galvanised, dulled, red-oxide and green-painted roofing.
const ROOF_TINTS = [0xb9bcbc, 0x9a9c9b, 0xa87465, 0x7f9484, 0xa9a196];

/**
 * Constructs the 100m × 100m Filipino Barangay / Eskinita New Year's Eve environment:
 * - Zero invisible walls: bounded naturally by the North Estero canal parapet, East Barangay gate,
 *   West Tricycle + Kariton choke, and South Yero construction hoarding + houses.
 * - Ultra-low draw calls: batches all 48 patchwork 1–3 story houses, roof tires, poles, and parols
 *   into shared InstancedMeshes + 1 merged catenary Meralco "spaghetti" wire mesh!
 * - Interactive Rapier3D street toybox: knockable tin-can pyramids, monobloc chairs, and glass launch bottles!
 */
export function buildBarangayEnvironment(
  scene: THREE.Scene,
  tier: GraphicsTierConfig,
  mats: BarangayMaterialPalette,
  physics: PhysicsWorld,
  rocketsSystem: RocketsSystem,
  pyroLights: PyroLightPool,
): BarangayBuildResult {
  const root = new THREE.Group();
  scene.add(root);

  const dummy = new THREE.Object3D();
  const colorTmp = new THREE.Color();

  // 1. Street collider. The visible ground, canal and distant town come from buildOutskirts().
  physics.addStaticBox(new THREE.Vector3(0, -0.2, 4), new THREE.Vector3(32, 0.2, 26), 0, 0.85, 0.3);

  // Glows for every bulb, lantern and beacon, drawn together at the end.
  const halos: HaloSpot[] = [];
  const SODIUM = new THREE.Color(1.0, 0.6, 0.26);

  // 2. North perimeter: the waist-high estero parapet stops the player at z = -21.5.
  // Taller collider (1.45m half-height = 2.9m) prevents hopping into the canal while keeping open sky view!
  physics.addStaticBox(new THREE.Vector3(0, 1.3, -21.6), new THREE.Vector3(31, 1.3, 0.25));

  // 3. Central Barangay Basketball Half-Court Clearing (x in [-8..8], z in [-10..8])
  const courtCanvas = document.createElement('canvas');
  courtCanvas.width = 512;
  courtCanvas.height = 512;
  const cctx = courtCanvas.getContext('2d')!;
  cctx.clearRect(0, 0, 512, 512);
  // Faded green key & red free-throw paint + worn white boundary stripes
  cctx.fillStyle = 'rgba(34, 96, 68, 0.48)';
  cctx.fillRect(176, 20, 160, 190);
  cctx.strokeStyle = 'rgba(235, 232, 220, 0.62)';
  cctx.lineWidth = 7;
  cctx.strokeRect(24, 20, 464, 468);
  cctx.strokeRect(176, 20, 160, 190);
  cctx.beginPath();
  cctx.arc(256, 210, 78, 0, Math.PI, false);
  cctx.stroke();
  cctx.beginPath();
  cctx.arc(256, 56, 195, 0.12 * Math.PI, 0.88 * Math.PI, false);
  cctx.stroke();

  // Wear the paint away in patches so the asphalt shows through.
  cctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 2600; i++) {
    cctx.fillStyle = `rgba(0, 0, 0, ${0.15 + Math.random() * 0.6})`;
    cctx.beginPath();
    cctx.arc(Math.random() * 512, Math.random() * 512, 0.6 + Math.random() ** 3 * 9, 0, Math.PI * 2);
    cctx.fill();
  }

  const courtTex = new THREE.CanvasTexture(courtCanvas);
  courtTex.colorSpace = THREE.SRGBColorSpace;
  courtTex.anisotropy = 8;
  const courtMat = new THREE.MeshStandardMaterial({
    map: courtTex,
    roughness: 0.7,
    metalness: 0,
    transparent: true,
    depthWrite: false,
    opacity: 0.85,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  courtMat.onBeforeCompile = (shader) => {
    shader.fragmentShader =
      PUDDLE_GLSL +
      shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float courtWet = smoothstep(0.54, 0.66, puddleField(vPyroWorldPos.xz));
        diffuseColor.a *= 1.0 - courtWet * 0.85;`,
      );
  };
  pyroLights.injectMaterial(courtMat, 'court');
  const courtOverlay = new THREE.Mesh(new THREE.PlaneGeometry(14.5, 14.5), courtMat);
  courtOverlay.rotation.x = -Math.PI / 2;
  courtOverlay.position.set(0, 0.003, -8.5);
  courtOverlay.receiveShadow = true;
  root.add(courtOverlay);

  // Improvised Steel-Pipe Basketball Goal + Plywood Backboard at (0, 0, -15.6)
  const postMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.065, 3.3, 8), mats.darkSteel);
  postMesh.position.set(0, 1.65, -15.8);
  root.add(postMesh);
  physics.addStaticCylinder(new THREE.Vector3(0, 1.65, -15.8), 1.65, 0.08);

  const backboard = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.95, 0.05), mats.wood);
  backboard.position.set(0, 3.15, -15.55);
  root.add(backboard);

  const rimMat = mats.darkSteel.clone();
  rimMat.color.set(0xff6a2a);
  pyroLights.injectMaterial(rimMat, 'rim');
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.016, 6, 16), rimMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.set(0, 2.92, -15.26);
  root.add(rim);

  // 4. Layout Plan for 46 Patchwork 1–3 Story Barangay Houses Defining Kalsada & Narrow Eskinitas!
  interface HouseSpec {
    x: number;
    z: number;
    w: number;
    d: number;
    floors: number;
    rotY: number;
    style: 'plaster' | 'chb';
    tint: number;
    collidable: boolean;
  }

  const houses: HouseSpec[] = [
    // North-West block flanking main kalsada (x: -24..-10, z: -17..-4)
    { x: -13.0, z: -13.5, w: 6.2, d: 6.5, floors: 2, rotY: 0, style: 'plaster', tint: HOUSE_PASTELS[0], collidable: true },
    { x: -19.5, z: -13.0, w: 6.4, d: 7.0, floors: 3, rotY: 0.03, style: 'chb', tint: 0xffffff, collidable: true },
    { x: -12.8, z: -6.2, w: 5.8, d: 5.6, floors: 2, rotY: -0.02, style: 'plaster', tint: HOUSE_PASTELS[1], collidable: true },
    { x: -19.6, z: -5.8, w: 6.6, d: 5.8, floors: 2, rotY: 0, style: 'plaster', tint: HOUSE_PASTELS[2], collidable: true },
    { x: -26.2, z: -10.5, w: 6.0, d: 11.0, floors: 2, rotY: 0, style: 'chb', tint: 0xffffff, collidable: true },

    // North-East block flanking half-court (x: 10..26, z: -17..-4)
    { x: 12.8, z: -13.8, w: 6.2, d: 6.4, floors: 2, rotY: 0.02, style: 'plaster', tint: HOUSE_PASTELS[3], collidable: true },
    { x: 19.4, z: -13.4, w: 6.4, d: 6.8, floors: 3, rotY: 0, style: 'chb', tint: 0xffffff, collidable: true },
    { x: 12.6, z: -6.2, w: 5.8, d: 5.8, floors: 2, rotY: -0.03, style: 'plaster', tint: HOUSE_PASTELS[4], collidable: true },
    { x: 19.5, z: -6.0, w: 6.5, d: 5.6, floors: 2, rotY: 0, style: 'plaster', tint: HOUSE_PASTELS[0], collidable: true },
    { x: 26.2, z: -10.2, w: 6.0, d: 11.5, floors: 2, rotY: 0, style: 'chb', tint: 0xffffff, collidable: true },

    // South-West Houses (leaves 4.0m main East-West kalsada along z = 0..4, and narrow 2.1m eskinitas running South!)
    { x: -20.5, z: 8.2, w: 7.4, d: 6.2, floors: 2, rotY: 0, style: 'plaster', tint: HOUSE_PASTELS[3], collidable: true },
    { x: -11.2, z: 8.0, w: 6.8, d: 6.0, floors: 3, rotY: -0.02, style: 'chb', tint: 0xffffff, collidable: true },
    // Narrow 2.2m West Eskinita at x = -5.5; Central Island block at x = 0.5!
    { x: -0.6, z: 9.2, w: 6.4, d: 6.8, floors: 2, rotY: 0.01, style: 'plaster', tint: HOUSE_PASTELS[2], collidable: true },
    // Hero Sari-Sari Store Building at (x = 10.2, z = 8.4) — leaves 2.4m Central Eskinita at x = 4.9!
    { x: STORE_HOUSE_X, z: 8.4, w: 6.6, d: 6.2, floors: 2, rotY: 0, style: 'plaster', tint: HOUSE_PASTELS[1], collidable: true },
    { x: 19.2, z: 8.4, w: 7.2, d: 6.4, floors: 3, rotY: 0.02, style: 'chb', tint: 0xffffff, collidable: true },
    { x: 26.5, z: 8.5, w: 5.8, d: 8.0, floors: 2, rotY: 0, style: 'plaster', tint: HOUSE_PASTELS[5], collidable: true },

    // Deep South Eskinita Row (z = 16.5..24.5)
    { x: -20.2, z: 16.8, w: 7.2, d: 6.8, floors: 3, rotY: 0.03, style: 'chb', tint: 0xffffff, collidable: true },
    { x: -11.0, z: 16.6, w: 6.8, d: 6.6, floors: 2, rotY: 0, style: 'plaster', tint: HOUSE_PASTELS[4], collidable: true },
    { x: -0.5, z: 17.5, w: 6.2, d: 6.4, floors: 3, rotY: -0.02, style: 'chb', tint: 0xffffff, collidable: true },
    { x: 10.4, z: 17.0, w: 6.6, d: 6.6, floors: 2, rotY: 0.02, style: 'plaster', tint: HOUSE_PASTELS[0], collidable: true },
    { x: 19.4, z: 17.2, w: 7.0, d: 6.6, floors: 2, rotY: 0, style: 'plaster', tint: HOUSE_PASTELS[3], collidable: true },

    // South Boundary Perimeter Houses (z = 25.8 — natural urban dead-end closure of the eskinitas!)
    { x: -18.0, z: 25.5, w: 12.0, d: 6.5, floors: 2, rotY: 0, style: 'chb', tint: 0xffffff, collidable: true },
    { x: -5.2, z: 25.5, w: 11.5, d: 6.5, floors: 3, rotY: 0, style: 'plaster', tint: HOUSE_PASTELS[1], collidable: true },
    { x: 7.2, z: 25.5, w: 11.5, d: 6.5, floors: 2, rotY: 0, style: 'chb', tint: 0xffffff, collidable: true },
    { x: 19.5, z: 25.5, w: 11.5, d: 6.5, floors: 3, rotY: 0, style: 'plaster', tint: HOUSE_PASTELS[2], collidable: true },

    // Across-Estero North Skyline Stilted Shanties (z = -34..-44, visual depth out to 100m!)
    { x: -30, z: -35, w: 7.5, d: 6.5, floors: 2, rotY: 0.05, style: 'chb', tint: 0xffffff, collidable: false },
    { x: -21, z: -34.5, w: 7.0, d: 6.0, floors: 3, rotY: -0.04, style: 'plaster', tint: HOUSE_PASTELS[1], collidable: false },
    { x: -12, z: -35.2, w: 7.2, d: 6.5, floors: 2, rotY: 0.02, style: 'yero' as 'chb', tint: 0xffffff, collidable: false },
    { x: -3, z: -34.2, w: 6.8, d: 6.2, floors: 2, rotY: -0.03, style: 'plaster', tint: HOUSE_PASTELS[3], collidable: false },
    { x: 6, z: -34.8, w: 7.4, d: 6.4, floors: 3, rotY: 0.04, style: 'chb', tint: 0xffffff, collidable: false },
    { x: 15, z: -34.4, w: 6.8, d: 6.0, floors: 2, rotY: -0.02, style: 'plaster', tint: HOUSE_PASTELS[0], collidable: false },
    { x: 24, z: -35.0, w: 7.5, d: 6.5, floors: 2, rotY: 0.03, style: 'chb', tint: 0xffffff, collidable: false },
    { x: 33, z: -35.5, w: 7.5, d: 6.5, floors: 3, rotY: 0, style: 'plaster', tint: HOUSE_PASTELS[2], collidable: false },
  ];

  // Every wall and roof is a unit box, instanced per material. Outer houses get their own meshes
  // because they are too far away to cast useful shadows.
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  unitBox.setAttribute('uv1', unitBox.attributes.uv);

  const tireGeo = new THREE.TorusGeometry(0.32, 0.11, 10, 20);
  // Repeat the tread around the circumference.
  const tireUv = tireGeo.attributes.uv;
  for (let i = 0; i < tireUv.count; i++) tireUv.setXY(i, tireUv.getX(i) * 6, tireUv.getY(i) * 2);
  tireGeo.rotateX(Math.PI / 2);

  interface Bucket {
    matrices: THREE.Matrix4[];
    colors: number[];
  }
  const newBuckets = (): Record<WallStyle, Bucket> => ({
    plaster: { matrices: [], colors: [] },
    chb: { matrices: [], colors: [] },
    wood: { matrices: [], colors: [] },
    yero: { matrices: [], colors: [] },
  });
  const nearWalls = newBuckets();
  const farWalls = newBuckets();
  const windowMatrices: THREE.Matrix4[] = [];
  const tireMatrices: THREE.Matrix4[] = [];

  const styleTint = (style: WallStyle, index: number): number =>
    style === 'plaster'
      ? HOUSE_PASTELS[(index * 5 + 2) % HOUSE_PASTELS.length]
      : style === 'chb'
        ? 0xc9c6bf
        : style === 'wood'
          ? WOOD_TINTS[index % WOOD_TINTS.length]
          : ROOF_TINTS[index % ROOF_TINTS.length];
  const upperStyles: WallStyle[] = ['wood', 'plaster', 'chb', 'wood', 'plaster', 'yero', 'plaster'];

  type HouseShell = Pick<HouseSpec, 'x' | 'z' | 'w' | 'd' | 'floors' | 'rotY'>;
  /** Emits walls, roof, awning and windows for one house. Returns the height of its roof line. */
  const addHouse = (h: HouseShell, index: number, ground: WallStyle, groundTint: number, buckets: Record<WallStyle, Bucket>): number => {
    const gfH = 2.85;
    const upperFloors = h.floors - 1;
    const upH = upperFloors * 2.55;
    const roofY = gfH + upH;
    const front = h.z > 0 ? -1 : 1; // faces the street
    const cos = Math.cos(h.rotY);
    const sin = Math.sin(h.rotY);
    const push = (style: WallStyle, tint: number) => {
      dummy.updateMatrix();
      buckets[style].matrices.push(dummy.matrix.clone());
      buckets[style].colors.push(tint);
    };

    dummy.position.set(h.x, gfH * 0.5, h.z);
    dummy.rotation.set(0, h.rotY, 0);
    dummy.scale.set(h.w, gfH, h.d);
    push(ground, groundTint);

    // Upper floors lean 0.27 m out over the eskinitas.
    const upper = upperStyles[index % upperStyles.length];
    dummy.position.set(h.x, gfH + upH * 0.5, h.z);
    dummy.scale.set(h.w + 0.55, upH, h.d + 0.55);
    push(upper, styleTint(upper, index));

    // Jalousie windows on the front and both sides of each upper floor.
    const addWindow = (lx: number, y: number, lz: number, turn: number) => {
      dummy.position.set(h.x + lx * cos + lz * sin, y, h.z - lx * sin + lz * cos);
      dummy.rotation.set(0, h.rotY + turn, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      windowMatrices.push(dummy.matrix.clone());
    };
    for (let f = 0; f < upperFloors; f++) {
      const y = gfH + 1.35 + f * 2.55;
      const faceZ = front * ((h.d + 0.55) * 0.5 + 0.03);
      for (const slot of h.w > 6.5 ? [-0.32, 0, 0.32] : [-0.24, 0.24]) {
        addWindow(slot * h.w, y, faceZ, front < 0 ? Math.PI : 0);
      }
      for (const side of [-1, 1]) {
        addWindow(side * ((h.w + 0.55) * 0.5 + 0.03), y, front * h.d * 0.18, (side * Math.PI) / 2);
      }
    }

    // Corrugated yero roof, lifted clear of the walls so its pitch never cuts through them.
    dummy.position.set(h.x, roofY + 0.4, h.z);
    dummy.rotation.set(0.07 * front, h.rotY, 0.02);
    dummy.scale.set(h.w + 1.15, 0.07, h.d + 1.15);
    push('yero', ROOF_TINTS[(index * 3) % ROOF_TINTS.length]);

    // Lower awning over the doorway. The sari-sari store has its tarpaulin sign there instead.
    if (h.x === STORE_HOUSE_X && h.z === 8.4) return roofY;
    dummy.position.set(h.x, gfH - 0.12, h.z + front * (h.d * 0.5 + 0.45));
    dummy.rotation.set(front * 0.22, h.rotY, 0);
    dummy.scale.set(h.w * 0.72, 0.05, 1.05);
    push('yero', ROOF_TINTS[(index * 3 + 1) % ROOF_TINTS.length]);
    return roofY;
  };

  houses.forEach((h, index) => {
    const ground = h.style as WallStyle;
    const roofY = addHouse(h, index, ground, ground === 'plaster' ? h.tint : 0xd8d6d0, nearWalls);

    // Old car tires weigh the roof down against typhoons.
    for (const [tx, tz] of [[-1.1, -0.8], [1.25, 0.9]]) {
      dummy.position.set(h.x + tx, roofY + 0.52, h.z + tz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      tireMatrices.push(dummy.matrix.clone());
    }

    if (h.collidable) {
      physics.addStaticBox(
        new THREE.Vector3(h.x, roofY * 0.5, h.z),
        new THREE.Vector3(h.w * 0.5, roofY * 0.5, h.d * 0.5),
        h.rotY,
      );
    }
  });

  const outerHouses = planOuterHouses();
  outerHouses.forEach((h, i) => {
    const ground: WallStyle = i % 3 === 0 ? 'chb' : 'plaster';
    addHouse(h, i, ground, ground === 'chb' ? 0xd8d6d0 : HOUSE_PASTELS[(i * 7) % HOUSE_PASTELS.length], farWalls);
  });

  const instanced: THREE.InstancedMesh[] = [];
  const emit = (geo: THREE.BufferGeometry, mat: THREE.Material, matrices: THREE.Matrix4[], colors?: number[]) => {
    const mesh = new THREE.InstancedMesh(geo, mat, matrices.length);
    matrices.forEach((m, i) => {
      mesh.setMatrixAt(i, m);
      if (colors) mesh.setColorAt(i, colorTmp.setHex(colors[i]));
    });
    mesh.computeBoundingSphere();
    instanced.push(mesh);
    root.add(mesh);
    return mesh;
  };
  for (const buckets of [nearWalls, farWalls]) {
    for (const style of ['plaster', 'chb', 'wood', 'yero'] as const) {
      const mesh = emit(unitBox, mats[style], buckets[style].matrices, buckets[style].colors);
      mesh.castShadow = buckets === nearWalls;
      mesh.receiveShadow = true;
    }
  }
  const roofTires = emit(tireGeo, mats.rubberTire, tireMatrices);
  roofTires.castShadow = true;
  roofTires.receiveShadow = true;
  const winMat = createJalousieMaterial();
  emit(new THREE.PlaneGeometry(1.05, 1.0), winMat, windowMatrices);

  // 5. Hero Corner Sari-Sari Store Facade on Building (10.2, 8.4) Facing North Street (z = 5.28)!
  const storeZ = 5.25;
  const storeX = 9.8;
  // Warm 2700K glowing interior counter niche
  const shopMat = createJalousieMaterial(true);
  const storeNiche = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.45), shopMat);
  storeNiche.rotation.y = Math.PI;
  storeNiche.position.set(storeX, 1.45, storeZ - 0.02);
  root.add(storeNiche);

  // Welded steel rehas security bars across store window
  const barGeos: THREE.BufferGeometry[] = [];
  for (let b = -6; b <= 6; b++) {
    const g = new THREE.CylinderGeometry(0.012, 0.012, 1.48, 5);
    g.translate(storeX + b * 0.2, 1.45, storeZ - 0.25);
    barGeos.push(g);
  }
  const mergedBars = mergeGeometries(barGeos);
  const rehas = new THREE.Mesh(mergedBars, mats.darkSteel);
  rehas.castShadow = true;
  root.add(rehas);

  // Sun-bleached PVC Tarpaulin Banner above Sari-Sari counter
  const tarpBanner = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 1.15), mats.sariSign);
  tarpBanner.rotation.y = Math.PI;
  tarpBanner.position.set(storeX, 2.75, storeZ - 0.3);
  root.add(tarpBanner);

  // Static warm tungsten PointLight spilling out of Sari-Sari store onto wet concrete
  const storeLight = new THREE.PointLight(0xffb75e, 4.5, 11.0, 1.8);
  // Just behind the rehas bars so they and the chairs throw shadows onto the wet street.
  storeLight.position.set(storeX, 1.95, storeZ - 0.12);
  storeLight.castShadow = tier.enableStoreShadow;
  storeLight.shadow.mapSize.set(512, 512);
  storeLight.shadow.camera.near = 0.08;
  storeLight.shadow.bias = -0.004;
  storeLight.shadow.normalBias = 0.02;
  // A point light shadow is six renders, so it refreshes only while something is moving nearby.
  storeLight.shadow.autoUpdate = false;
  storeLight.shadow.needsUpdate = true;
  let shadowRefresh = 2.0;
  let shadowFrame = 0;
  let lastElapsed = 0;
  root.add(storeLight);

  // 6. West & East Street Perimeter Chokes (Zero Invisible Walls!)
  // West Choke (x = -24.5, z = 0): Parked Filipino Tricycle + Wooden Kariton + Blue 200L Water Drums!
  const trikeGroup = new THREE.Group();
  const part = (geo: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, rz = 0) =>
    geo.rotateX(rx).rotateZ(rz).translate(x, y, z);
  const trikePart = (mat: THREE.Material, geos: THREE.BufferGeometry[]) => {
    const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    trikeGroup.add(mesh);
  };
  const rod = (len: number, r = 0.022) => new THREE.CylinderGeometry(r, r, len, 6);
  // Painted sheet-metal sidecar tub, nose, mudguard and arched roof on pipe posts.
  const trikePaint = mats.gatePaint.clone();
  trikePaint.userData = {}; // clone() copied the "already lit by fireworks" flag
  trikePaint.color.set(0xd8503a);
  trikePaint.metalness = 0.08;
  pyroLights.injectMaterial(trikePaint, 'trike');
  trikePart(trikePaint, [
    part(new THREE.BoxGeometry(1.12, 0.5, 1.5), 0, 0.6, 0.4),
    part(new THREE.CylinderGeometry(0.25, 0.25, 1.12, 12, 1, false, 0, Math.PI), 0, 0.6, 1.15, 0, Math.PI / 2),
    part(new THREE.BoxGeometry(1.12, 0.5, 0.05), 0, 1.05, -0.34, -0.12),
    part(new THREE.CylinderGeometry(1.15, 1.15, 1.95, 14, 1, false, -0.56, 1.12), 0, 0.68, 0.35, -Math.PI / 2),
    part(new THREE.BoxGeometry(0.24, 0.24, 0.52), -0.95, 0.92, 0.42),
  ]);
  trikePart(mats.darkSteel, [
    ...[[-0.52, 1.1], [0.52, 1.1], [-0.52, -0.35], [0.52, -0.35]].map(([x, z]) => part(rod(0.95), x, 1.2, z)),
    part(rod(1.05), 0, 1.02, 1.12, 0, Math.PI / 2),
    part(rod(1.7, 0.03), -0.95, 0.5, 0.3, Math.PI / 2),
    part(rod(0.95, 0.03), -0.95, 0.72, 1.02, -0.38),
    part(rod(0.72), -0.95, 1.14, 0.86, 0, Math.PI / 2),
    part(rod(0.8, 0.035), -0.82, 0.3, -0.35, Math.PI / 2),
    part(new THREE.BoxGeometry(0.3, 0.34, 0.42), -0.95, 0.46, 0.32),
    part(rod(0.5), -0.48, 0.42, 0.75, 0, Math.PI / 2),
    part(rod(0.5), -0.48, 0.42, -0.1, 0, Math.PI / 2),
  ]);
  trikePart(mats.rubberTire, [
    part(new THREE.BoxGeometry(0.95, 0.12, 0.5), 0, 0.9, -0.05),
    part(new THREE.BoxGeometry(0.27, 0.1, 0.72), -0.95, 0.9, -0.12),
    ...[[-0.95, 1.18], [-0.95, -0.5], [0.66, 0.35]].map(([x, z]) =>
      part(new THREE.TorusGeometry(0.27, 0.055, 8, 22).rotateY(Math.PI / 2), x, 0.325, z),
    ),
  ]);
  trikePart(mats.tinCan, [
    part(new THREE.CylinderGeometry(0.1, 0.07, 0.12, 14), -0.95, 0.98, 1.0, Math.PI / 2),
    ...[[-0.95, 1.18], [-0.95, -0.5], [0.66, 0.35]].map(([x, z]) =>
      part(new THREE.CylinderGeometry(0.21, 0.21, 0.03, 14), x, 0.325, z, 0, Math.PI / 2),
    ),
  ]);
  trikeGroup.position.set(-23.2, 0, -0.6);
  trikeGroup.rotation.y = 0.25;
  root.add(trikeGroup);

  // Blue 200L plastic water drums completing the West choke
  const drumGeo = new THREE.CylinderGeometry(0.29, 0.29, 0.92, 12);
  for (let d = 0; d < 4; d++) {
    const drum = new THREE.Mesh(drumGeo, mats.plasticBlue);
    drum.position.set(-23.5 + (d % 2) * 0.65, 0.46, 1.7 + d * 0.72);
    root.add(drum);
  }
  physics.addStaticBox(new THREE.Vector3(-23.4, 1.3, 0.8), new THREE.Vector3(1.4, 1.3, 6.2));

  // East Choke (x = +23.4, z = 0.8): Locked Steel Barangay Curfew Swing Gate
  const gateBars: THREE.BufferGeometry[] = [];
  for (let i = -12; i <= 12; i++) {
    const bar = new THREE.BoxGeometry(0.05, 2.35, 0.05);
    bar.translate(23.4, 1.18, 0.5 + i * 0.42);
    gateBars.push(bar);
  }
  const railTop = new THREE.BoxGeometry(0.08, 0.1, 10.6);
  railTop.translate(23.4, 2.25, 0.5);
  const railMid = new THREE.BoxGeometry(0.08, 0.12, 10.6);
  railMid.translate(23.4, 1.05, 0.5);
  gateBars.push(railTop, railMid);
  const brgyGate = new THREE.Mesh(mergeGeometries(gateBars), mats.gatePaint);
  brgyGate.castShadow = true;
  root.add(brgyGate);
  physics.addStaticBox(new THREE.Vector3(23.4, 1.3, 0.5), new THREE.Vector3(0.4, 1.3, 6.2));

  // 7. Meralco Concrete Utility Poles + 110 Merged Catenary "Spaghetti" Overhead Power Wires!
  const polePositions: Array<[number, number]> = [
    [-16.5, -2.5],
    [-6.2, -2.4],
    [6.8, -2.5],
    [17.5, -2.3],
    [-15.5, 4.8],
    [-5.8, 4.9],
    [5.8, 4.9],
    [16.2, 4.9],
    [-5.6, 13.5],
    [5.2, 13.8],
  ];

  const outerLamps = outerLampPositions();
  const poleGeo = new THREE.CylinderGeometry(0.11, 0.16, 8.8, 8);
  const polesInst = new THREE.InstancedMesh(poleGeo, mats.concreteCurb, polePositions.length + outerLamps.length);
  polesInst.castShadow = true;
  for (let i = 0; i < polePositions.length; i++) {
    const [px, pz] = polePositions[i];
    dummy.position.set(px, 4.4, pz);
    // Slight realistic 1.5° lean!
    dummy.rotation.set((i % 2 === 0 ? 1 : -1) * 0.022, 0, ((i + 1) % 2 === 0 ? 1 : -1) * 0.018);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    polesInst.setMatrixAt(i, dummy.matrix);
    physics.addStaticCylinder(new THREE.Vector3(px, 2.0, pz), 2.0, 0.18);
  }
  outerLamps.forEach((lamp, i) => {
    dummy.position.set(lamp.x, 4.4, lamp.poleZ);
    dummy.rotation.set(0.01, i, i % 2 ? 0.02 : -0.015);
    dummy.updateMatrix();
    polesInst.setMatrixAt(polePositions.length + i, dummy.matrix);
  });
  polesInst.computeBoundingSphere();
  polesInst.instanceMatrix.needsUpdate = true;
  root.add(polesInst);

  // Warm gooseneck streetlamps on 3 poles, each with a real light and a volumetric cone. The outer
  // lamps share the same arm and lens but are lit in closed form by the surface shaders.
  const cones: THREE.ShaderMaterial[] = [];
  const armGeos: THREE.BufferGeometry[] = [];
  const lensGeos: THREE.BufferGeometry[] = [];
  const addLampHead = (x: number, y: number, z: number, poleZ: number) => {
    const reach = z - poleZ;
    const arm = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(x, y - 0.35, poleZ),
      new THREE.Vector3(x, y + 0.28, poleZ + reach * 0.3),
      new THREE.Vector3(x, y + 0.12, z),
    );
    armGeos.push(new THREE.TubeGeometry(arm, 8, 0.03, 6));
    armGeos.push(new THREE.CylinderGeometry(0.07, 0.2, 0.14, 12).translate(x, y + 0.09, z));
    lensGeos.push(new THREE.SphereGeometry(0.13, 10, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).translate(x, y + 0.02, z));
    halos.push({ position: new THREE.Vector3(x, y - 0.05, z), color: SODIUM, size: 4.2, blink: 0 });
  };
  for (const idx of [1, 2, 6]) {
    const [px, pz] = polePositions[idx];
    const bulb = new THREE.Vector3(px, 6.3, pz + (pz < 0 ? 0.95 : -0.95));
    addLampHead(bulb.x, bulb.y, bulb.z, pz);

    const lampLight = new THREE.PointLight(0xffc070, 5.2, 18, 1.6);
    lampLight.position.set(bulb.x, bulb.y - 0.2, bulb.z);
    root.add(lampLight);

    const cone = createLightCone(bulb, 2.9, new THREE.Color(1.0, 0.68, 0.34), 0.1);
    cones.push(cone.material);
    root.add(cone.mesh);
  }
  for (const lamp of outerLamps) addLampHead(lamp.x, lamp.bulb.y, lamp.bulb.z, lamp.poleZ);
  const lampArms = new THREE.Mesh(mergeGeometries(armGeos), mats.darkSteel);
  const lensMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4.6, 3.0, 1.45) });
  root.add(lampArms, new THREE.Mesh(mergeGeometries(lensGeos), lensMat));
  const storeCone = createLightCone(
    new THREE.Vector3(storeX, 2.35, storeZ - 0.55),
    1.9,
    new THREE.Color(1.0, 0.66, 0.32),
    0.09,
  );
  cones.push(storeCone.material);
  root.add(storeCone.mesh);

  // Build 95 catenary overhead cables & house drop-wires merged into ONE single draw call!
  const wireGeos: THREE.BufferGeometry[] = [];
  const addWire = (p0: THREE.Vector3, p1: THREE.Vector3, sag: number) => {
    const mid = p0.clone().add(p1).multiplyScalar(0.5);
    mid.y -= sag;
    const curve = new THREE.QuadraticBezierCurve3(p0, mid, p1);
    wireGeos.push(new THREE.TubeGeometry(curve, 8, 0.013, 3, false));
  };

  for (let i = 0; i < polePositions.length - 1; i++) {
    const [ax, az] = polePositions[i];
    const [bx, bz] = polePositions[i + 1];
    if (Math.hypot(bx - ax, bz - az) > 16) continue;
    for (let strand = 0; strand < 7; strand++) {
      const hOff = 5.4 + (strand % 4) * 0.42;
      const lat = (strand - 3) * 0.09;
      addWire(
        new THREE.Vector3(ax + lat, hOff, az + lat),
        new THREE.Vector3(bx + lat, hOff + (strand % 2) * 0.15, bz + lat),
        0.35 + (strand % 3) * 0.24,
      );
    }
  }
  // Lines carry on from pole to pole down both ends of the street.
  for (const side of [-1, 1]) {
    const run = outerLamps.filter((l) => Math.sign(l.x) === side).map((l) => [l.x, l.poleZ]);
    run.unshift(side < 0 ? polePositions[0] : polePositions[3]);
    for (let i = 0; i < run.length - 1; i++) {
      for (let strand = 0; strand < 4; strand++) {
        const y = 7.2 + strand * 0.34;
        addWire(new THREE.Vector3(run[i][0], y, run[i][1]), new THREE.Vector3(run[i + 1][0], y, run[i + 1][1]), 0.6 + strand * 0.2);
      }
    }
  }
  // Cross-street house service drops
  for (let k = 0; k < 24; k++) {
    const [px, pz] = polePositions[k % polePositions.length];
    const targetH = houses[(k * 3) % 20];
    addWire(
      new THREE.Vector3(px, 5.2 + (k % 3) * 0.3, pz),
      new THREE.Vector3(targetH.x, 4.1, targetH.z),
      0.55 + (k % 4) * 0.18,
    );
  }
  const wireMat = new THREE.MeshBasicMaterial({ color: 0x0b0d11 });
  const mergedWires = new THREE.Mesh(mergeGeometries(wireGeos), wireMat);
  root.add(mergedWires);

  // 8. Glowing Pampanga-Style Parol Christmas Star Lanterns & Banderitas!
  const parolMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vColor;
      varying float vPhase;
      void main() {
        #ifdef USE_INSTANCING_COLOR
          vColor = instanceColor;
        #else
          vColor = vec3(1.0, 0.7, 0.2);
        #endif
        mat4 im = instanceMatrix;
        vPhase = im[3][0] * 0.7 + im[3][2] * 1.1;
        gl_Position = projectionMatrix * modelViewMatrix * im * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vColor;
      varying float vPhase;
      void main() {
        float blink = 0.72 + 0.38 * sin(uTime * 3.4 + vPhase);
        gl_FragColor = vec4(vColor * (2.2 * blink), 1.0);
      }
    `,
  });

  // 5-pointed star geometry extruded
  const starShape = new THREE.Shape();
  for (let p = 0; p < 10; p++) {
    const r = p % 2 === 0 ? 0.28 : 0.11;
    const a = (p / 10) * Math.PI * 2 - Math.PI / 2;
    if (p === 0) starShape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else starShape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  starShape.closePath();
  const parolGeo = new THREE.ExtrudeGeometry(starShape, { depth: 0.06, bevelEnabled: false });
  const parolColors = [0xff4081, 0xffca28, 0x00e676, 0xff5252, 0x40c4ff];
  const parolsInst = new THREE.InstancedMesh(parolGeo, parolMat, 22);
  let parolCount = 0;
  for (let i = 0; i < 22 && i < houses.length; i++) {
    const h = houses[i];
    const faceSign = h.z > 0 ? -1 : 1;
    dummy.position.set(h.x - h.w * 0.25, 2.65, h.z + faceSign * (h.d * 0.5 + 0.55));
    dummy.rotation.set(0, faceSign < 0 ? Math.PI : 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    parolsInst.setMatrixAt(parolCount, dummy.matrix);
    halos.push({
      position: new THREE.Vector3(dummy.position.x, 2.65, dummy.position.z + faceSign * 0.1),
      color: new THREE.Color(parolColors[i % parolColors.length]).multiplyScalar(0.5),
      size: 1.7,
      blink: 0,
    });
    parolsInst.setColorAt(parolCount, colorTmp.setHex(parolColors[i % parolColors.length]));
    parolCount++;
  }
  parolsInst.count = parolCount;
  parolsInst.instanceMatrix.needsUpdate = true;
  if (parolsInst.instanceColor) parolsInst.instanceColor.needsUpdate = true;
  root.add(parolsInst);

  // 9. Interactive Rapier3D Physical Street Toybox: Tin Cans ("Lata"), Monobloc Chairs & Launch Bottles!
  const canGeo = new THREE.CylinderGeometry(0.042, 0.042, 0.115, 10);
  const canMat = mats.tinCan;

  // Pyramid of 6 tin cans on a wooden crate near the court + loose cans along curbs for Bawang blasting!
  // Crates, drums, tires and a basketball are loose too: aim a firecracker at one and it moves.
  const addProp = (
    kind: PropKind,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    collider: RAPIER.ColliderDesc,
    massKg: number,
    spots: Array<[number, number, number]>,
  ) => {
    for (const [x, y, z] of spots) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);
      // Descriptors are read when the collider is made, so one can serve every copy.
      physics.registerDynamicProp(kind, mesh, collider, massKg);
    }
  };
  // The wall wood is textured in world space, which would slide across a moving crate.
  const crateMat = new THREE.MeshStandardMaterial({
    map: mats.wood.map,
    normalMap: mats.wood.normalMap,
    roughness: 0.85,
    color: 0xc4ab88,
  });
  pyroLights.injectMaterial(crateMat, 'crate');
  addProp(
    'crate',
    new THREE.BoxGeometry(0.75, 0.46, 0.55),
    crateMat,
    RAPIER.ColliderDesc.cuboid(0.375, 0.23, 0.275).setFriction(0.6).setRestitution(0.1),
    5,
    [[-3.8, 0.23, -3.2], [5.6, 0.23, -4.6], [5.6, 0.69, -4.6], [-9.0, 0.23, 2.6]],
  );
  addProp(
    'drum',
    new THREE.CylinderGeometry(0.29, 0.29, 0.92, 18),
    mats.plasticBlue,
    RAPIER.ColliderDesc.cylinder(0.46, 0.29).setFriction(0.5).setRestitution(0.25),
    7,
    [[-6.6, 0.46, -8.4], [13.2, 0.46, 2.9], [13.9, 0.46, 3.3]],
  );
  addProp(
    'tire',
    tireGeo,
    mats.rubberTire,
    RAPIER.ColliderDesc.cylinder(0.11, 0.43).setFriction(0.8).setRestitution(0.45),
    6,
    [[-10.6, 0.11, 0.2], [-10.6, 0.33, 0.2], [2.6, 0.11, -11.5]],
  );
  const ballMat = new THREE.MeshStandardMaterial({ color: 0xc4581c, roughness: 0.75 });
  pyroLights.injectMaterial(ballMat, 'ball');
  addProp(
    'ball',
    new THREE.SphereGeometry(0.12, 20, 14),
    ballMat,
    RAPIER.ColliderDesc.ball(0.12).setFriction(0.6).setRestitution(0.72),
    0.6,
    [[1.6, 0.12, -9.4]],
  );

  const canSpots: Array<[number, number, number]> = [
    // 3-2-1 Tin Can Pyramid atop crate (-3.8, 0.46, -3.2)
    [-3.92, 0.52, -3.2],
    [-3.8, 0.52, -3.2],
    [-3.68, 0.52, -3.2],
    [-3.86, 0.64, -3.2],
    [-3.74, 0.64, -3.2],
    [-3.8, 0.76, -3.2],
    // Street & eskinita loose cans
    [2.4, 0.06, -2.5],
    [2.55, 0.06, -2.42],
    [4.8, 0.06, 9.5],
    [-5.4, 0.06, 10.2],
    [6.5, 0.06, 3.8],
    [-1.8, 0.06, 2.2],
  ];

  for (const [cx, cy, cz] of canSpots) {
    const canMesh = new THREE.Mesh(canGeo, canMat);
    canMesh.position.set(cx, cy, cz);
    canMesh.castShadow = true;
    root.add(canMesh);
    const col = RAPIER.ColliderDesc.cylinder(0.0575, 0.042)
      .setFriction(0.55)
      .setRestitution(0.42);
    physics.registerDynamicProp('can', canMesh, col, 0.09);
  }

  // Physical knockable Monobloc plastic chairs outside Sari-Sari Store & Court
  const buildMonoblocMesh = () => {
    const g = new THREE.Group();
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.04, 0.44), mats.monoblocWhite);
    seat.position.y = 0.43;
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.42, 0.04), mats.monoblocWhite);
    back.position.set(0, 0.64, -0.2);
    back.rotation.x = -0.12;
    g.add(seat, back);
    for (const [lx, lz] of [
      [-0.19, -0.18],
      [0.19, -0.18],
      [-0.19, 0.18],
      [0.19, 0.18],
    ]) {
      const leg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.018, 0.015, 0.43, 6),
        mats.monoblocWhite,
      );
      leg.position.set(lx, 0.215, lz);
      g.add(leg);
    }
    g.traverse((part) => (part.castShadow = true));
    return g;
  };

  const chairSpots: Array<[number, number, number]> = [
    [7.6, 4.3, 0.4],
    [11.4, 4.4, -0.5],
    [-6.8, -5.5, 1.1],
    [6.6, -7.2, -1.2],
    [4.4, 12.2, 1.5],
  ];
  for (const [cx, cz, ry] of chairSpots) {
    const chair = buildMonoblocMesh();
    chair.position.set(cx, 0.01, cz);
    chair.rotation.y = ry;
    root.add(chair);
    const col = RAPIER.ColliderDesc.cuboid(0.23, 0.42, 0.22)
      .setTranslation(0, 0.42, 0)
      .setFriction(0.65)
      .setRestitution(0.22);
    physics.registerDynamicProp('chair', chair, col, 2.2);
  }

  // Pre-place 5 authentic glass beer launch bottles ("bote") in the court & street ready for Kwitis!
  for (const [bx, bz] of [
    [0.6, -3.5],
    [-1.4, -6.2],
    [3.2, -8.0],
    [-7.5, 1.2],
    [5.0, 2.4],
  ]) {
    rocketsSystem.spawnGlassBottle(new THREE.Vector3(bx, 0, bz), physics);
  }

  // 10. Prepare non-indexed world-space wall proxy meshes for ProcThreeTree Climbing/Hanging Bougainvillea!
  const makeWallProxy = (x: number, y: number, z: number, w: number, h: number, d: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d));
    m.position.set(x, y, z);
    m.updateMatrixWorld(true);
    return m;
  };

  const vineTargets: VineWallTarget[] = [
    {
      // Magenta Bougainvillea cascading over balcony beside Sari-Sari store!
      mesh: makeWallProxy(10.2, 2.8, 5.3, 6.6, 5.4, 0.4),
      dabs: [
        [8.2, 3.3, 5.05, 0, 0, -1, 0.55],
        [8.9, 3.4, 5.05, 0, 0, -1, 0.55],
        [9.6, 3.3, 5.05, 0, 0, -1, 0.5],
      ],
      primaryColor: '#d6178c',
    },
    {
      // Bright Orange-Red Bougainvillea hanging over half-court corner wall!
      mesh: makeWallProxy(-12.8, 2.8, -6.2, 5.8, 5.2, 5.6),
      dabs: [
        [-9.85, 3.1, -6.8, 1, 0, 0, 0.55],
        [-9.85, 3.2, -6.0, 1, 0, 0, 0.55],
      ],
      primaryColor: '#ff5a1f',
    },
    {
      // Narrow Eskinita Golden Pothos + White-Pink Bougainvillea draped over balcony!
      mesh: makeWallProxy(-0.6, 2.8, 9.2, 6.4, 5.2, 6.8),
      dabs: [
        [2.65, 3.0, 8.5, 1, 0, 0, 0.5],
        [2.65, 3.1, 9.3, 1, 0, 0, 0.5],
      ],
      primaryColor: '#e91e63',
    },
  ];

  const disposeDetails = buildBarangayDetails(
    root,
    [...houses, ...outerHouses.filter((h) => Math.abs(h.x) < 62 && h.z > -12 && h.z < 13).map((h) => ({ ...h, collidable: false }))],
    mats,
    physics,
  );

  // Aircraft warning beacons on the far condominiums.
  for (const [angle, height] of [[1.38, 27], [1.52, 31], [1.25, 24], [4.4, 29], [4.62, 33], [5.85, 26]]) {
    halos.push({
      position: new THREE.Vector3(Math.sin(angle) * 168, height, Math.cos(angle) * 168),
      color: new THREE.Color(9, 0.5, 0.35),
      size: 5,
      blink: 0.45,
    });
  }
  const outskirts = buildOutskirts(root, tier, mats, pyroLights, (scene.fog as THREE.FogExp2).color, halos);

  return {
    group: root,
    vineTargets,
    update(elapsed: number) {
      const dt = Math.min(0.1, Math.max(0, elapsed - lastElapsed));
      lastElapsed = elapsed;
      parolMat.uniforms.uTime.value = elapsed;
      winMat.uniforms.uTime.value = elapsed;
      outskirts.update(elapsed);
      for (const cone of cones) cone.uniforms.uTime.value = elapsed;
      if (shadowRefresh > 0) {
        shadowRefresh -= dt;
        if (shadowFrame++ % 4 === 0) storeLight.shadow.needsUpdate = true;
      }
    },
    disturbShadows() {
      shadowRefresh = 2.0;
    },
    applyTier(next: GraphicsTierConfig) {
      storeLight.castShadow = next.enableStoreShadow;
      if (next.enableStoreShadow) storeLight.shadow.needsUpdate = true;
      for (const cone of cones) cone.uniforms.uNoise.value = next.id === 'high' ? 1 : 0;
      mats.setTriplanar(next.triplanar);
      outskirts.applyTier(next);
    },
    dispose() {
      disposeDetails();
      outskirts.dispose();
      for (const mesh of instanced) mesh.dispose();
      lampArms.geometry.dispose();
      lensMat.dispose();
      winMat.dispose();
      shopMat.dispose();
      rimMat.dispose();
      trikePaint.dispose();
      crateMat.dispose();
      ballMat.dispose();
      courtTex.dispose();
      courtMat.dispose();
      parolGeo.dispose();
      parolMat.dispose();
      mergedWires.geometry.dispose();
      wireMat.dispose();
    },
  };
}
