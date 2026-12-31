import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { BarangayMaterialPalette } from './BarangayMaterials';

export interface DetailHouse {
  x: number;
  z: number;
  w: number;
  d: number;
  floors: number;
  rotY: number;
  collidable: boolean;
}

/** Collects transforms, then emits one InstancedMesh, so each kind of trim costs one draw call. */
class Instances {
  private readonly matrices: THREE.Matrix4[] = [];
  private readonly dummy = new THREE.Object3D();

  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, rotY = 0): void {
    this.dummy.position.set(x, y, z);
    this.dummy.rotation.set(0, rotY, 0);
    this.dummy.scale.set(sx, sy, sz);
    this.dummy.updateMatrix();
    this.matrices.push(this.dummy.matrix.clone());
  }

  build(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, shadows = true): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, this.matrices.length);
    this.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    parent.add(mesh);
    return mesh;
  }
}

function createAntennaGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const mast = new THREE.CylinderGeometry(0.018, 0.018, 1.6, 5);
  mast.translate(0, 0.8, 0);
  parts.push(mast);
  for (let i = 0; i < 4; i++) {
    const rod = new THREE.BoxGeometry(0.75 - i * 0.12, 0.018, 0.018);
    rod.translate(0, 1.15 + i * 0.14, 0);
    parts.push(rod);
  }
  return mergeGeometries(parts);
}

/** Soft rounded-rectangle alpha used for grounding contact shadows. */
function createContactTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 128, 128);
  ctx.filter = 'blur(11px)';
  ctx.fillStyle = '#fff';
  ctx.fillRect(22, 22, 84, 84);
  return new THREE.CanvasTexture(canvas);
}

/**
 * Sidewalks, curbs, gutters, structural trim, rooftop silhouettes and contact shadows that stop the
 * houses reading as bare boxes.
 */
export function buildBarangayDetails(
  root: THREE.Group,
  houses: DetailHouse[],
  mats: BarangayMaterialPalette,
  physics: PhysicsWorld,
): () => void {
  const box = new THREE.BoxGeometry(1, 1, 1);
  box.setAttribute('uv1', box.attributes.uv);
  const concrete = new Instances();
  const frames = new Instances();
  const doors = new Instances();
  const pipes = new Instances();
  const grates = new Instances();
  const tanks = new Instances();
  const tankLegs = new Instances();
  const antennas = new Instances();
  const contacts = new Instances();
  const aircons = new Instances();

  // Raised sidewalks (0.14 m; the player controller auto-steps them) framing the kalsada.
  const walks: Array<[number, number, number, number]> = [
    // x, z, length, depth
    [-16, -2.85, 14, 1.0],
    [16, -2.85, 14, 1.0],
    [-16, 4.95, 14, 0.55],
    [-0.6, 5.45, 6.4, 0.55],
    [17.5, 4.95, 11, 0.55],
  ];
  for (const [x, z, length, depth] of walks) {
    concrete.add(x, 0.07, z, length, 0.14, depth);
    physics.addStaticBox(new THREE.Vector3(x, 0.07, z), new THREE.Vector3(length / 2, 0.07, depth / 2));
    const gutterZ = z + (z < 0 ? depth / 2 + 0.14 : -(depth / 2 + 0.14));
    for (let gx = x - length / 2 + 1; gx < x + length / 2; gx += 3.4) {
      for (let s = 0; s < 5; s++) grates.add(gx + s * 0.11, 0.006, gutterZ, 0.045, 0.012, 0.24);
    }
  }
  // Narrow eskinita curbs running south.
  for (const x of [-7.3, -4.15, 3.0, 6.55]) {
    concrete.add(x, 0.07, 11.9, 0.28, 0.14, 12.4);
  }

  // Low curbs that hold the soil of the court beds and the estero bank.
  const curbs: Array<[number, number, number, number]> = [
    // x, z, size x, size z
    [-7.5, -10.4, 0.16, 13.2],
    [7.5, -10.4, 0.16, 13.2],
    [-8.65, -3.86, 2.3, 0.16],
    [8.65, -3.86, 2.3, 0.16],
    [0, -16.98, 14.9, 0.16],
  ];
  for (const [x, z, sx, sz] of curbs) {
    concrete.add(x, 0.05, z, sx, 0.16, sz);
    physics.addStaticBox(new THREE.Vector3(x, 0.05, z), new THREE.Vector3(sx / 2, 0.08, sz / 2));
  }

  // Block walls that close the neighbourhood wherever houses leave a gap to the outside. The smoke
  // test walks the whole map, so it fails if one goes missing.
  const blockWalls = new Instances();
  const perimeter: Array<[number, number, number, number]> = [
    // from x, z to x, z
    [-29, -21.5, -29, -15.9], // estero bank, west end
    [29, -21.5, 29, -15.8], // estero bank, east end
    [-31, 5.75, -24, 5.75], // vacant lot, behind the tricycle and water drums
    [-31, 5.65, -31, 22.5], // vacant lot, west side
    [-31, 22.4, -23.9, 22.4], // vacant lot, south side
    [-12.1, 22.5, -10.85, 22.5], // gaps between the south row houses
    [0.45, 22.5, 1.65, 22.5],
    [12.85, 22.5, 13.85, 22.5],
    [25, 12.4, 25, 22.5], // back lots, east end
  ];
  for (const [x0, z0, x1, z1] of perimeter) {
    const [x, z] = [(x0 + x1) / 2, (z0 + z1) / 2];
    const [sx, sz] = [Math.max(0.16, x1 - x0), Math.max(0.16, z1 - z0)];
    blockWalls.add(x, 1.15, z, sx, 2.3, sz);
    concrete.add(x, 2.34, z, sx + 0.08, 0.09, sz + 0.08);
    physics.addStaticBox(new THREE.Vector3(x, 1.5, z), new THREE.Vector3(sx / 2, 1.5, sz / 2));
  }

  houses.forEach((h, index) => {
    const cos = Math.cos(h.rotY);
    const sin = Math.sin(h.rotY);
    const front = h.z > 0 ? -1 : 1; // +1 faces south, -1 faces north, toward the street
    /** House-local offset to world space. */
    const at = (lx: number, lz: number): [number, number] => [h.x + lx * cos + lz * sin, h.z - lx * sin + lz * cos];
    const halfW = h.w / 2;
    const halfD = h.d / 2;
    const gfH = 2.85;
    const roofY = gfH + (h.floors - 1) * 2.55;

    const [cx, cz] = [h.x, h.z];
    contacts.add(cx, 0.008 + (index % 5) * 0.0004, cz, h.w + 1.3, 1, h.d + 1.3, h.rotY);

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const [px, pz] = at(sx * halfW, sz * halfD);
        concrete.add(px, gfH / 2, pz, 0.24, gfH, 0.24, h.rotY);
      }
    }
    // Ring beam between floors, corner boards above it, and sills under the upper windows.
    concrete.add(cx, gfH, cz, h.w + 0.66, 0.2, h.d + 0.66, h.rotY);
    const upH = (h.floors - 1) * 2.55;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const [px, pz] = at(sx * (halfW + 0.26), sz * (halfD + 0.26));
        doors.add(px, gfH + upH / 2, pz, 0.13, upH, 0.13, h.rotY);
      }
    }
    for (let f = 0; f < h.floors - 1; f++) {
      const y = gfH + 1.35 + f * 2.55;
      if (f > 0) doors.add(cx, gfH + f * 2.55, cz, h.w + 0.62, 0.16, h.d + 0.62, h.rotY);
      for (const slot of h.w > 6.5 ? [-0.32, 0, 0.32] : [-0.24, 0.24]) {
        const [sx, sz] = at(slot * h.w, front * (halfD + 0.34));
        concrete.add(sx, y - 0.56, sz, 1.25, 0.09, 0.2, h.rotY);
        doors.add(sx, y + 0.57, sz, 1.25, 0.1, 0.16, h.rotY);
      }
    }
    // Window-type aircon hanging off a side wall.
    if (index % 3 === 1) {
      const side = index % 2 ? 1 : -1;
      const [ux, uz] = at(side * (halfW + 0.45), -front * halfD * 0.35);
      aircons.add(ux, gfH + 1.2, uz, 0.45, 0.4, 0.6, h.rotY);
    }
    // Shallow railed balcony on some street fronts. The store keeps its sign clear.
    if (index % 4 === 0 && index < 26) {
      const lz = front * (halfD + 0.72);
      const [bx, bz] = at(0, lz);
      const bw = h.w * 0.86;
      concrete.add(bx, gfH + 0.16, bz, bw, 0.12, 0.95, h.rotY);
      const railZ = front * (halfD + 1.14);
      const [rx, rz] = at(0, railZ);
      frames.add(rx, gfH + 1.08, rz, bw, 0.05, 0.05, h.rotY);
      const bars = Math.floor(bw / 0.17);
      for (let b = 0; b <= bars; b++) {
        const [px, pz] = at((b / bars - 0.5) * bw, railZ);
        frames.add(px, gfH + 0.64, pz, 0.02, 0.86, 0.02, h.rotY);
      }
    }
    // Downspout on one front corner.
    const [dx, dz] = at((index % 2 ? 1 : -1) * (halfW - 0.3), front * (halfD + 0.06));
    pipes.add(dx, roofY / 2, dz, 1, roofY, 1);

    // Recessed doorway: dark leaf, frame and concrete lintel.
    const doorX = -h.w * 0.18;
    const [ox, oz] = at(doorX, front * (halfD + 0.015));
    doors.add(ox, 1.05, oz, 0.92, 2.1, 0.04, h.rotY);
    for (const side of [-0.52, 0.52]) {
      const [fx, fz] = at(doorX + side, front * (halfD + 0.05));
      frames.add(fx, 1.08, fz, 0.1, 2.16, 0.11, h.rotY);
    }
    const [lx, lz] = at(doorX, front * (halfD + 0.08));
    concrete.add(lx, 2.24, lz, 1.34, 0.16, 0.18, h.rotY);
    // Ground-floor window with lintel and sill. The sari-sari store front stays clear.
    if (!(Math.abs(h.x - 10.2) < 0.1 && Math.abs(h.z - 8.4) < 0.1)) {
      const winX = h.w * 0.22;
      const [wx, wz] = at(winX, front * (halfD + 0.015));
      doors.add(wx, 1.55, wz, 0.95, 0.85, 0.04, h.rotY);
      for (let bar = -3; bar <= 3; bar++) {
        const [bx, bz] = at(winX + bar * 0.13, front * (halfD + 0.07));
        frames.add(bx, 1.55, bz, 0.018, 0.85, 0.018, h.rotY);
      }
      const [tx, tz] = at(winX, front * (halfD + 0.07));
      concrete.add(tx, 2.05, tz, 1.15, 0.12, 0.16, h.rotY);
      concrete.add(tx, 1.08, tz, 1.15, 0.08, 0.16, h.rotY);
    }

    if (index % 3 === 0) {
      const [tx, tz] = at(halfW * 0.35, -front * halfD * 0.3);
      tanks.add(tx, roofY + 1.4, tz, 1, 1, 1);
      for (const [ax, az] of [[-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]]) {
        tankLegs.add(tx + ax, roofY + 0.65, tz + az, 0.06, 0.75, 0.06);
      }
    }
    if (index % 2 === 1) {
      const [ax, az] = at(-halfW * 0.4, front * halfD * 0.25);
      antennas.add(ax, roofY + 0.4, az, 1, 1, 1, index);
    }
  });

  // Grounding under the tricycle and parked water drums. Loose props cast real shadows instead.
  contacts.add(-23.4, 0.012, -0.4, 2.6, 1, 2.9, 0.25);
  for (let d = 0; d < 4; d++) contacts.add(-23.5 + (d % 2) * 0.65, 0.014 + d * 0.0005, 1.7 + d * 0.72, 0.95, 1, 0.95);

  concrete.build(root, box, mats.concreteCurb);
  blockWalls.build(root, box, mats.chb);
  frames.build(root, box, mats.darkSteel);
  doors.build(root, box, mats.wood, false);
  const pipeMat = mats.monoblocWhite;
  pipes.build(root, new THREE.CylinderGeometry(0.045, 0.045, 1, 8), pipeMat);
  aircons.build(root, box, mats.monoblocWhite);
  grates.build(root, box, mats.darkSteel, false);
  tanks.build(root, new THREE.CylinderGeometry(0.55, 0.55, 1.05, 14), mats.plasticBlue);
  tankLegs.build(root, box, mats.darkSteel);
  antennas.build(root, createAntennaGeometry(), mats.darkSteel, false);

  const contactTex = createContactTexture();
  const contactMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    alphaMap: contactTex,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const quad = new THREE.PlaneGeometry(1, 1);
  quad.rotateX(-Math.PI / 2);
  contacts.build(root, quad, contactMat, false);

  return () => {
    contactTex.dispose();
    contactMat.dispose();
  };
}
