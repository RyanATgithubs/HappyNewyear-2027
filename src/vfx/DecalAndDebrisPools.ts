import * as THREE from 'three';
import type { PyroLightPool } from '../rendering/PyroLightPool';
import { placeholderTexture } from './FxTextures';

/**
 * Persistent ring-buffer pools (2 draw calls total, zero runtime allocations):
 * 1) Ground scorch & flash-powder ash marks
 * 2) Shredded Filipino newspaper, abaca twine, and red firecracker confetti strips
 *    that flutter down and freeze physics once settled on the street!
 */
export class DecalAndDebrisPools {
  public readonly decalMesh: THREE.InstancedMesh;
  public readonly debrisMesh: THREE.InstancedMesh;

  private readonly maxDecals: number;
  private readonly maxDebris: number;
  private nextDecal = 0;
  private nextDebris = 0;

  private readonly debrisPos: Float32Array;
  private readonly debrisVel: Float32Array;
  private readonly debrisRot: Float32Array;
  private readonly debrisSpin: Float32Array;
  private readonly debrisGroundY: Float32Array;
  private readonly debrisState: Uint8Array; // 0 = unused, 1 = airborne, 2 = settled on pavement

  private readonly dummy = new THREE.Object3D();

  constructor(maxDecals: number, maxDebris: number, pyroLights: PyroLightPool) {
    this.maxDecals = maxDecals;
    this.maxDebris = maxDebris;

    // 1. Scorch Decals (lit, dry ash: high roughness kills the puddle reflection underneath)
    const decalGeo = new THREE.PlaneGeometry(1, 1);
    decalGeo.rotateX(-Math.PI / 2);
    const decalMat = new THREE.MeshStandardMaterial({
      map: placeholderTexture(20, 18, 16, 200),
      normalMap: placeholderTexture(128, 128, 255),
      roughness: 0.96,
      metalness: 0,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    pyroLights.injectMaterial(decalMat, 'scorch');
    this.decalMesh = new THREE.InstancedMesh(decalGeo, decalMat, maxDecals);
    this.decalMesh.frustumCulled = false;
    this.decalMesh.receiveShadow = true;

    const hiddenMat = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < maxDecals; i++) {
      this.decalMesh.setMatrixAt(i, hiddenMat);
    }
    this.decalMesh.instanceMatrix.needsUpdate = true;

    // 2. Paper Shreds & Red Confetti
    const stripGeo = new THREE.PlaneGeometry(0.036, 0.018);
    const stripMat = new THREE.MeshLambertMaterial({
      side: THREE.DoubleSide,
    });
    this.debrisMesh = new THREE.InstancedMesh(stripGeo, stripMat, maxDebris);
    this.debrisMesh.frustumCulled = false;

    this.debrisPos = new Float32Array(maxDebris * 3);
    this.debrisVel = new Float32Array(maxDebris * 3);
    this.debrisRot = new Float32Array(maxDebris * 3);
    this.debrisSpin = new Float32Array(maxDebris * 3);
    this.debrisGroundY = new Float32Array(maxDebris);
    this.debrisState = new Uint8Array(maxDebris);

    const defaultCol = new THREE.Color(0xd93025);
    for (let i = 0; i < maxDebris; i++) {
      this.debrisMesh.setMatrixAt(i, hiddenMat);
      this.debrisMesh.setColorAt(i, defaultCol);
    }
    this.debrisMesh.instanceMatrix.needsUpdate = true;
    if (this.debrisMesh.instanceColor) this.debrisMesh.instanceColor.needsUpdate = true;
  }

  public setScorchTextures(albedo: THREE.Texture, normal: THREE.Texture): void {
    const mat = this.decalMesh.material as THREE.MeshStandardMaterial;
    mat.map = albedo;
    mat.normalMap = normal;
    mat.needsUpdate = true;
  }

  public stampScorch(x: number, groundY: number, z: number, radius: number): void {
    const idx = this.nextDecal;
    this.nextDecal = (idx + 1) % this.maxDecals;

    this.dummy.position.set(x, groundY + 0.005 + idx * 0.00003, z);
    this.dummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
    const diameter = radius * 2;
    this.dummy.scale.set(diameter, 1, diameter);
    this.dummy.updateMatrix();
    this.decalMesh.setMatrixAt(idx, this.dummy.matrix);
    this.decalMesh.instanceMatrix.needsUpdate = true;
  }

  public spawnPaperBurst(
    origin: THREE.Vector3,
    count: number,
    style: 'red_cracker' | 'newspaper_twine',
    blastSpeed = 4.5,
    groundY = 0.005,
  ): void {
    const color = new THREE.Color();

    for (let k = 0; k < count; k++) {
      const idx = this.nextDebris;
      this.nextDebris = (idx + 1) % this.maxDebris;
      const i3 = idx * 3;

      const theta = Math.random() * Math.PI * 2;
      const spd = (0.3 + Math.random() * 0.7) * blastSpeed;

      this.debrisPos[i3] = origin.x + (Math.random() - 0.5) * 0.08;
      this.debrisPos[i3 + 1] = Math.max(groundY + 0.04, origin.y);
      this.debrisPos[i3 + 2] = origin.z + (Math.random() - 0.5) * 0.08;

      this.debrisVel[i3] = Math.cos(theta) * spd;
      this.debrisVel[i3 + 1] = 1.2 + Math.random() * blastSpeed * 0.85;
      this.debrisVel[i3 + 2] = Math.sin(theta) * spd;

      this.debrisRot[i3] = Math.random() * Math.PI * 2;
      this.debrisRot[i3 + 1] = Math.random() * Math.PI * 2;
      this.debrisRot[i3 + 2] = Math.random() * Math.PI * 2;

      this.debrisSpin[i3] = (Math.random() - 0.5) * 16;
      this.debrisSpin[i3 + 1] = (Math.random() - 0.5) * 16;
      this.debrisSpin[i3 + 2] = (Math.random() - 0.5) * 16;

      this.debrisGroundY[idx] = groundY;
      this.debrisState[idx] = 1; // airborne

      if (style === 'red_cracker') {
        const pick = Math.random();
        if (pick < 0.78) color.setHSL(0.99 + Math.random() * 0.03, 0.82, 0.42 + Math.random() * 0.12);
        else color.setRGB(0.68, 0.64, 0.58);
      } else {
        // Newsprint gray-white + abaca hemp twine tan
        if (Math.random() < 0.55) {
          const g = 0.62 + Math.random() * 0.22;
          color.setRGB(g, g * 0.98, g * 0.93);
        } else {
          color.setHSL(0.09, 0.38, 0.44 + Math.random() * 0.12);
        }
      }

      this.debrisMesh.setColorAt(idx, color);
    }

    if (this.debrisMesh.instanceColor) {
      this.debrisMesh.instanceColor.needsUpdate = true;
    }
  }

  public update(dt: number, elapsed: number): void {
    const safeDt = Math.min(0.05, dt);
    let dirty = false;

    for (let i = 0; i < this.maxDebris; i++) {
      if (this.debrisState[i] !== 1) continue;
      dirty = true;
      const i3 = i * 3;

      // High air drag + sinusoidal paper flutter
      const damp = Math.max(0, 1 - 4.2 * safeDt);
      this.debrisVel[i3] =
        this.debrisVel[i3] * damp + Math.sin(elapsed * 11 + i) * 1.35 * safeDt;
      this.debrisVel[i3 + 1] = Math.max(-1.85, this.debrisVel[i3 + 1] * damp - 6.2 * safeDt);
      this.debrisVel[i3 + 2] =
        this.debrisVel[i3 + 2] * damp + Math.cos(elapsed * 10.3 + i * 1.7) * 1.35 * safeDt;

      this.debrisPos[i3] += this.debrisVel[i3] * safeDt;
      this.debrisPos[i3 + 1] += this.debrisVel[i3 + 1] * safeDt;
      this.debrisPos[i3 + 2] += this.debrisVel[i3 + 2] * safeDt;

      this.debrisRot[i3] += this.debrisSpin[i3] * safeDt;
      this.debrisRot[i3 + 1] += this.debrisSpin[i3 + 1] * safeDt;
      this.debrisRot[i3 + 2] += this.debrisSpin[i3 + 2] * safeDt;

      const gy = this.debrisGroundY[i] + 0.007 + (i % 16) * 0.0002;
      if (this.debrisPos[i3 + 1] <= gy) {
        this.debrisPos[i3 + 1] = gy;
        this.debrisRot[i3] = Math.PI * 0.5 + (Math.random() - 0.5) * 0.14;
        this.debrisRot[i3 + 2] = (Math.random() - 0.5) * 0.14;
        this.debrisState[i] = 2; // freeze settled strip permanently at zero CPU cost!
      }

      this.dummy.position.set(this.debrisPos[i3], this.debrisPos[i3 + 1], this.debrisPos[i3 + 2]);
      this.dummy.rotation.set(this.debrisRot[i3], this.debrisRot[i3 + 1], this.debrisRot[i3 + 2]);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      this.debrisMesh.setMatrixAt(i, this.dummy.matrix);
    }

    if (dirty) {
      this.debrisMesh.instanceMatrix.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.decalMesh.geometry.dispose();
    (this.decalMesh.material as THREE.Material).dispose();
    this.debrisMesh.geometry.dispose();
    (this.debrisMesh.material as THREE.Material).dispose();
  }
}
