import * as THREE from 'three';
import type { SpecificFirecrackerId } from '../../ui/RadialWheelHud';
import type { PyroVfxManager } from '../../vfx/PyroVfxManager';
import type { SoundEngine } from '../../audio/SoundEngine';
import { pyroMesh } from '../PyroAtlas';

const LUCES_PALETTE: Record<
  'luces_gold' | 'luces_red' | 'luces_green',
  { core: THREE.Color; light: THREE.Color; hdr: [number, number, number] }
> = {
  luces_gold: {
    core: new THREE.Color(7.5, 4.8, 1.6),
    light: new THREE.Color(1.0, 0.74, 0.36),
    hdr: [7.5, 4.6, 1.35],
  },
  luces_red: {
    core: new THREE.Color(8.5, 1.6, 1.2),
    light: new THREE.Color(1.0, 0.26, 0.2),
    hdr: [8.5, 1.5, 1.1],
  },
  luces_green: {
    core: new THREE.Color(1.6, 8.2, 2.4),
    light: new THREE.Color(0.24, 1.0, 0.42),
    hdr: [1.5, 8.0, 2.3],
  },
};

/**
 * Handheld Luces (Sparkler — Pailaw):
 * - Advancing 1100°C molten slag bead creeping down a 30cm coated iron wire over 36 seconds
 * - Emits intense Slot-0 point light illuminating wet walls and puddles
 * - Spawns authentic carbon-iron mid-air branching sparks (`canBranch: true`)
 * - Mouse look waves the sparkler with spring lag; holding RMB spins a centrifugal pinwheel!
 */
export class LucesItem {
  public readonly group = new THREE.Group();
  private readonly coatingMesh: THREE.Mesh;
  private readonly burntCrustMesh: THREE.Mesh;
  private readonly beadMesh: THREE.Mesh;

  private isLit = false;
  private burnProgress = 0; // 0 (top tip) -> 1 (bottom end of slurry)
  private readonly burnDuration = 36.0;
  private spinAngle = 0;
  private sizzleLoopId = -1;
  private variant: 'luces_gold' | 'luces_red' | 'luces_green' = 'luces_gold';

  private readonly beadWorldPos = new THREE.Vector3();
  private readonly prevBeadWorldPos = new THREE.Vector3();
  private hasPrevPos = false;

  constructor() {
    // Bare iron handle wire (bottom 10cm + full core)
    const wireMesh = pyroMesh(new THREE.CylinderGeometry(0.0014, 0.0014, 0.31, 6), 'ironSlurry');
    wireMesh.position.y = 0.08;
    this.group.add(wireMesh);

    // Unburnt gritty gray pyrotechnic coating (top 21cm: y from 0.025 to 0.235)
    this.coatingMesh = pyroMesh(new THREE.CylinderGeometry(0.0032, 0.0032, 0.21, 8), 'ironSlurry');
    this.coatingMesh.position.y = 0.13;
    this.group.add(this.coatingMesh);

    // Burnt dark oxidized slag crust left behind above the advancing bead
    this.burntCrustMesh = pyroMesh(new THREE.CylinderGeometry(0.0024, 0.0028, 0.21, 7), 'slag');
    this.burntCrustMesh.visible = false;
    this.group.add(this.burntCrustMesh);

    // Molten 1100°C white-hot dross bead
    const beadGeo = new THREE.SphereGeometry(0.0068, 10, 10);
    const beadMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(7.5, 4.8, 1.6),
    });
    this.beadMesh = new THREE.Mesh(beadGeo, beadMat);
    this.beadMesh.visible = false;
    this.group.add(this.beadMesh);
  }

  public setVariant(id: SpecificFirecrackerId): void {
    if (id === 'luces_gold' || id === 'luces_red' || id === 'luces_green') {
      this.variant = id;
    }
  }

  public isActivelyBurning(): boolean {
    return this.isLit && this.burnProgress < 1.0;
  }

  public igniteOrReplace(sound: SoundEngine): void {
    if (!this.isLit || this.burnProgress >= 1.0) {
      // Pull fresh stick and ignite!
      this.burnProgress = 0;
      this.isLit = true;
      this.hasPrevPos = false;
      this.beadMesh.visible = true;
      this.coatingMesh.visible = true;
      this.burntCrustMesh.visible = true;

      this.beadMesh.getWorldPosition(this.beadWorldPos);
      sound.playFuseIgnite(this.beadWorldPos);
      if (this.sizzleLoopId !== -1) sound.stopPyroSizzleLoop(this.sizzleLoopId);
      this.sizzleLoopId = sound.startPyroSizzleLoop(this.beadWorldPos, 'luces');
    }
  }

  public stopAudio(sound: SoundEngine): void {
    if (this.sizzleLoopId !== -1) {
      sound.stopPyroSizzleLoop(this.sizzleLoopId);
      this.sizzleLoopId = -1;
    }
  }

  public update(
    dt: number,
    elapsed: number,
    handSway: THREE.Vector2,
    spinningPinwheel: boolean,
    vfx: PyroVfxManager,
    sound: SoundEngine,
  ): boolean {
    // Position right-hand sparkler with spring mouse-wave lag + optional RMB pinwheel spin!
    if (spinningPinwheel) {
      this.spinAngle += dt * 19.5;
      const r = 0.14;
      this.group.position.set(
        0.16 + Math.cos(this.spinAngle) * r,
        -0.14 + Math.sin(this.spinAngle) * r,
        -0.46,
      );
      this.group.rotation.set(-0.35, -0.15, this.spinAngle * 0.15);
    } else {
      this.group.position.set(
        0.22 + handSway.x * 0.55 + Math.sin(elapsed * 2.1) * 0.004,
        -0.23 + handSway.y * 0.55 + Math.cos(elapsed * 2.5) * 0.004,
        -0.42,
      );
      this.group.rotation.set(0.22 + handSway.y * 0.6, -0.2 - handSway.x * 0.7, 0.14);
    }

    if (!this.isLit) return false;

    this.burnProgress += dt / this.burnDuration;
    if (this.burnProgress >= 1.0) {
      this.burnProgress = 1.0;
      this.isLit = false;
      this.beadMesh.visible = false;
      this.coatingMesh.visible = false;
      this.stopAudio(sound);
      return false;
    }

    // Update coating vs burnt crust geometry split along [0.235 -> 0.025]
    const topY = 0.235;
    const botY = 0.025;
    const totalLen = topY - botY;
    const beadY = topY - this.burnProgress * totalLen;

    const remFrac = Math.max(0.001, 1 - this.burnProgress);
    this.coatingMesh.scale.y = remFrac;
    this.coatingMesh.position.y = botY + (totalLen * remFrac) * 0.5;

    const burntFrac = Math.max(0.001, this.burnProgress);
    this.burntCrustMesh.scale.y = burntFrac;
    this.burntCrustMesh.position.y = topY - (totalLen * burntFrac) * 0.5;

    const palette = LUCES_PALETTE[this.variant];
    const flicker = 0.82 + Math.random() * 0.38;
    this.beadMesh.position.y = beadY;
    this.beadMesh.scale.setScalar(0.9 + Math.random() * 0.28);
    (this.beadMesh.material as THREE.MeshBasicMaterial).color
      .copy(palette.core)
      .multiplyScalar(flicker);

    this.beadMesh.getWorldPosition(this.beadWorldPos);

    // Compute world velocity of tip for persistence-of-vision light trails & centrifugal fling!
    let tipVx = 0;
    let tipVy = 0;
    let tipVz = 0;
    if (this.hasPrevPos && dt > 1e-4) {
      tipVx = (this.beadWorldPos.x - this.prevBeadWorldPos.x) / dt;
      tipVy = (this.beadWorldPos.y - this.prevBeadWorldPos.y) / dt;
      tipVz = (this.beadWorldPos.z - this.prevBeadWorldPos.z) / dt;
    }
    this.prevBeadWorldPos.copy(this.beadWorldPos);
    this.hasPrevPos = true;

    // Override Pyro Light Slot 0 with intense flickering sparkler illumination (range 4.8m!)
    vfx.lightPool.setHandheldLight(
      this.beadWorldPos,
      palette.light,
      3.8 * flicker,
      4.8,
    );

    if (this.sizzleLoopId !== -1) {
      const waveBoost = Math.min(1.45, 1 + Math.hypot(tipVx, tipVy, tipVz) * 0.12);
      sound.updatePyroSizzleLoop(this.sizzleLoopId, this.beadWorldPos, waveBoost);
    }

    // Emit branching iron-filings sparks + starburst needles (interpolated along tip motion!)
    const sparksThisFrame = Math.min(28, Math.max(8, Math.round(dt * 520)));
    const [hr, hg, hb] = palette.hdr;

    for (let i = 0; i < sparksThisFrame; i++) {
      const lerpT = i / sparksThisFrame;
      const sx = this.beadWorldPos.x - tipVx * dt * (1 - lerpT);
      const sy = this.beadWorldPos.y - tipVy * dt * (1 - lerpT);
      const sz = this.beadWorldPos.z - tipVz * dt * (1 - lerpT);

      const theta = Math.random() * Math.PI * 2;
      const cosP = Math.random() * 2 - 1;
      const sinP = Math.sqrt(Math.max(0, 1 - cosP * cosP));
      const ejectSpd = 1.9 + Math.random() * 3.6;

      const isHeroBrancher = i % 3 === 0;
      vfx.sparks.spawn({
        x: sx,
        y: sy,
        z: sz,
        vx: tipVx * 0.38 + sinP * Math.cos(theta) * ejectSpd,
        vy: tipVy * 0.38 + cosP * ejectSpd,
        vz: tipVz * 0.38 + sinP * Math.sin(theta) * ejectSpd,
        r: hr,
        g: hg,
        b: hb,
        size: isHeroBrancher ? 0.011 : 0.0085,
        life: isHeroBrancher ? 0.19 + Math.random() * 0.14 : 0.12 + Math.random() * 0.12,
        drag: 5.2,
        gravity: 6.8,
        stretch: 0.036,
        canBounce: true,
        canBranch: isHeroBrancher,
        starburstMode: !isHeroBrancher,
        groundY: 0,
      });
    }

    if (Math.random() < 0.3) {
      vfx.smoke.spawn({
        x: this.beadWorldPos.x,
        y: this.beadWorldPos.y + 0.02,
        z: this.beadWorldPos.z,
        vx: (Math.random() - 0.5) * 0.15,
        vy: 0.28 + Math.random() * 0.18,
        vz: (Math.random() - 0.5) * 0.15,
        startSize: 0.035,
        endSize: 0.22,
        life: 1.4,
        opacity: 0.14,
      });
    }

    return true;
  }
}
