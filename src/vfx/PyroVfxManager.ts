import * as THREE from 'three';
import type { GraphicsTierConfig } from '../config/GraphicsTier';
import type { PyroLightPool } from '../rendering/PyroLightPool';
import { SparkPool } from './SparkPool';
import { LitSmokePool } from './LitSmokePool';
import { DecalAndDebrisPools } from './DecalAndDebrisPools';
import { FireballFlashPool } from './FireballFlashPool';
import type { FxTextures } from './FxTextures';

export interface BlastEvent {
  position: THREE.Vector3;
  strength: 'mild' | 'medium' | 'heavy' | 'aerial';
  color?: THREE.Color;
  groundY?: number;
}

/**
 * Coordinates all pooled GPU pyrotechnic visual systems (~5 draw calls total)
 * and broadcasts physical blast shockwaves to Rapier3D props, camera trauma, and ProcThreeTree wind.
 */
export class PyroVfxManager {
  public readonly sparks: SparkPool;
  public readonly smoke: LitSmokePool;
  public readonly decalsAndDebris: DecalAndDebrisPools;
  public readonly lightPool: PyroLightPool;
  public readonly fireballs = new FireballFlashPool();

  private readonly onShockwaveCallbacks: Array<(event: BlastEvent) => void> = [];

  constructor(scene: THREE.Scene, tier: GraphicsTierConfig, lightPool: PyroLightPool) {
    this.lightPool = lightPool;
    this.sparks = new SparkPool(tier.maxSparks);
    this.smoke = new LitSmokePool(tier.maxSmoke, lightPool.uniforms);
    this.decalsAndDebris = new DecalAndDebrisPools(tier.maxDecals, tier.maxDebris, lightPool);
    this.applyTier(tier);
    scene.add(this.fireballs.mesh);

    scene.add(this.sparks.mesh);
    scene.add(this.smoke.mesh);
    scene.add(this.decalsAndDebris.decalMesh);
    scene.add(this.decalsAndDebris.debrisMesh);
  }

  public applyTier(tier: GraphicsTierConfig): void {
    this.fireballs.setLimit(tier.maxFireballs);
    this.fireballs.enableGlare = tier.anamorphicGlare;
  }

  public setTextures(textures: FxTextures): void {
    this.smoke.setAtlases(textures.smokeDensity, textures.smokeNormal);
    this.fireballs.setAtlas(textures.fireball);
    this.decalsAndDebris.setScorchTextures(textures.scorchAlbedo, textures.scorchNormal);
  }

  /** Flash-powder fireball core: a few overlapping turbulent billboards. */
  private flashCore(pos: THREE.Vector3, size: number, life: number, color: THREE.Color, count: number): void {
    for (let i = 0; i < count; i++) {
      this.fireballs.spawn({
        x: pos.x + (Math.random() - 0.5) * size * 0.5,
        y: pos.y + size * 0.25 + (Math.random() - 0.5) * size * 0.4,
        z: pos.z + (Math.random() - 0.5) * size * 0.5,
        size: size * (0.75 + Math.random() * 0.45),
        life: life * (0.75 + Math.random() * 0.4),
        r: color.r,
        g: color.g,
        b: color.b,
        type: 'fireball',
      });
    }
  }

  public onBlastShockwave(cb: (event: BlastEvent) => void): void {
    this.onShockwaveCallbacks.push(cb);
  }

  /**
   * Emits fizzing blackpowder sparks + subtle smoke wisp from a burning fuse (mitsa).
   */
  public emitFuseSparks(pos: THREE.Vector3, dir: THREE.Vector3, count = 3, groundY = 0): void {
    for (let i = 0; i < count; i++) {
      const spd = 1.2 + Math.random() * 2.1;
      this.sparks.spawn({
        x: pos.x,
        y: pos.y,
        z: pos.z,
        vx: dir.x * spd + (Math.random() - 0.5) * 1.6,
        vy: dir.y * spd + Math.random() * 1.5,
        vz: dir.z * spd + (Math.random() - 0.5) * 1.6,
        r: 4.5,
        g: 2.3,
        b: 0.55,
        size: 0.011,
        life: 0.1 + Math.random() * 0.12,
        drag: 5.5,
        gravity: 7.5,
        stretch: 0.025,
        canBounce: true,
        groundY,
      });
    }
    if (Math.random() < 0.6) {
      this.smoke.spawn({
        x: pos.x,
        y: pos.y + 0.02,
        z: pos.z,
        vx: (Math.random() - 0.5) * 0.14,
        vy: 0.4 + Math.random() * 0.25,
        vz: (Math.random() - 0.5) * 0.14,
        startSize: 0.014,
        endSize: 0.17,
        life: 1.2 + Math.random() * 0.7,
        opacity: 0.15,
        tint: [0.95, 0.95, 1],
        drag: 0.8,
        turbulence: 0.7,
      });
    }
  }

  /**
   * Triggers a complete ground or aerial firecracker detonation across light, spark, smoke,
   * scorch-decal, paper-confetti, and shockwave pipelines.
   */
  public triggerExplosion(event: BlastEvent): void {
    const pos = event.position;
    const gy = event.groundY ?? 0;

    if (event.strength === 'mild') {
      this.flashCore(pos, 0.2, 0.08, new THREE.Color(4.8, 2.8, 1.2), 2);
      // El Diablo / Baby Rocket pop
      this.lightPool.addTransientFlash({
        position: pos,
        color: event.color ?? new THREE.Color(1.0, 0.72, 0.36),
        peakIntensity: 6.5,
        range: 6.5,
        duration: 0.09,
      });

      for (let i = 0; i < 26; i++) {
        const theta = Math.random() * Math.PI * 2;
        const cosP = Math.random() * 2 - 1;
        const sinP = Math.sqrt(Math.max(0, 1 - cosP * cosP));
        const spd = 2.5 + Math.random() * 6.5;
        this.sparks.spawn({
          x: pos.x,
          y: pos.y,
          z: pos.z,
          vx: sinP * Math.cos(theta) * spd,
          vy: Math.abs(cosP) * spd * 0.8 + 0.8,
          vz: sinP * Math.sin(theta) * spd,
          r: 6.0,
          g: 3.4,
          b: 1.1,
          size: 0.015,
          life: 0.12 + Math.random() * 0.16,
          drag: 5.0,
          stretch: 0.032,
          canBounce: true,
          groundY: gy,
        });
      }

      this.blastSmoke(pos, gy, 0.42);

      if (pos.y - gy < 0.35) {
        this.decalsAndDebris.stampScorch(pos.x, gy, pos.z, 0.13);
        this.decalsAndDebris.spawnPaperBurst(pos, 7, 'red_cracker', 3.0, gy);
      }
    } else if (event.strength === 'medium') {
      // Small Triangulo / Sinturon node
      this.flashCore(pos, 0.45, 0.1, new THREE.Color(5.5, 3.4, 1.5), 3);
      this.lightPool.addTransientFlash({
        position: pos,
        color: new THREE.Color(1.0, 0.78, 0.45),
        peakIntensity: 13.0,
        range: 10.5,
        duration: 0.12,
      });

      for (let i = 0; i < 55; i++) {
        const theta = Math.random() * Math.PI * 2;
        const cosP = Math.random() * 2 - 1;
        const sinP = Math.sqrt(Math.max(0, 1 - cosP * cosP));
        const spd = 4.0 + Math.random() * 10.0;
        this.sparks.spawn({
          x: pos.x,
          y: pos.y,
          z: pos.z,
          vx: sinP * Math.cos(theta) * spd,
          vy: Math.abs(cosP) * spd * 0.85 + 1.2,
          vz: sinP * Math.sin(theta) * spd,
          r: 7.5,
          g: 4.5,
          b: 1.6,
          size: 0.018,
          life: 0.15 + Math.random() * 0.22,
          drag: 4.5,
          stretch: 0.038,
          canBounce: true,
          groundY: gy,
        });
      }

      this.blastSmoke(pos, gy, 0.68);

      if (pos.y - gy < 0.45) {
        this.decalsAndDebris.stampScorch(pos.x, gy, pos.z, 0.22);
        this.decalsAndDebris.spawnPaperBurst(pos, 14, 'newspaper_twine', 4.4, gy);
      }
    } else if (event.strength === 'heavy') {
      // Bawang / Sinturon Finale — massive magnesium-white core flash & smoke bank
      this.flashCore(pos, 0.95, 0.13, new THREE.Color(7.5, 5.2, 2.8), 5);
      this.fireballs.spawn({
        x: pos.x,
        y: pos.y + 0.25,
        z: pos.z,
        size: 4.2,
        life: 0.09,
        r: 3.2,
        g: 2.6,
        b: 1.9,
        type: 'glare',
      });
      this.lightPool.addTransientFlash({
        position: pos,
        color: new THREE.Color(1.0, 0.86, 0.62),
        peakIntensity: 32.0,
        range: 20.0,
        duration: 0.2,
        decayPower: 2.0,
      });

      for (let i = 0; i < 150; i++) {
        const theta = Math.random() * Math.PI * 2;
        const cosP = Math.random() * 2 - 1;
        const sinP = Math.sqrt(Math.max(0, 1 - cosP * cosP));
        const spd = 6.0 + Math.random() * 17.0;
        this.sparks.spawn({
          x: pos.x,
          y: pos.y + 0.04,
          z: pos.z,
          vx: sinP * Math.cos(theta) * spd,
          vy: Math.abs(cosP) * spd * 0.9 + 1.8,
          vz: sinP * Math.sin(theta) * spd,
          r: 10.5,
          g: 6.8,
          b: 2.8,
          size: 0.024,
          life: 0.22 + Math.random() * 0.38,
          drag: 3.8,
          stretch: 0.048,
          canBounce: true,
          groundY: gy,
        });
      }

      this.blastSmoke(pos, gy, 1.15);

      if (pos.y - gy < 0.6) {
        this.decalsAndDebris.stampScorch(pos.x, gy, pos.z, 0.42);
        this.decalsAndDebris.spawnPaperBurst(pos, 34, 'newspaper_twine', 6.8, gy);
      }
    } else if (event.strength === 'aerial') {
      // Kwitis aerial chrysanthemum + charcoal-gold burst!
      const mainHue = event.color ?? new THREE.Color().setHSL(Math.random(), 0.9, 0.58);
      this.flashCore(pos, 2.2, 0.14, mainHue.clone().multiplyScalar(4.5), 3);
      this.lightPool.addTransientFlash({
        position: pos,
        color: mainHue,
        peakIntensity: 38.0,
        range: 48.0,
        duration: 0.65,
        decayPower: 1.8,
      });

      const starCount = 260;
      for (let i = 0; i < starCount; i++) {
        const theta = Math.random() * Math.PI * 2;
        const cosP = Math.random() * 2 - 1;
        const sinP = Math.sqrt(Math.max(0, 1 - cosP * cosP));
        const isGoldTail = i % 3 === 0;
        const spd = isGoldTail ? 7 + Math.random() * 9 : 13 + Math.random() * 6;

        this.sparks.spawn({
          x: pos.x,
          y: pos.y,
          z: pos.z,
          vx: sinP * Math.cos(theta) * spd,
          vy: cosP * spd,
          vz: sinP * Math.sin(theta) * spd,
          r: isGoldTail ? 7.0 : mainHue.r * 9.5,
          g: isGoldTail ? 4.2 : mainHue.g * 9.5,
          b: isGoldTail ? 1.1 : mainHue.b * 9.5,
          size: isGoldTail ? 0.055 : 0.075,
          life: isGoldTail ? 1.3 + Math.random() * 0.7 : 1.5 + Math.random() * 0.85,
          drag: 1.45,
          gravity: 5.2,
          stretch: 0.055,
          canBounce: false,
          starburstMode: !isGoldTail,
        });
      }

      this.aerialSmoke(pos, mainHue);
    }

    for (const cb of this.onShockwaveCallbacks) {
      cb(event);
    }
  }

  /**
   * Black-powder smoke in the layers a real cracker leaves: a hot dense core that billows out, a
   * skirt that rolls along the street, a few jets thrown clear, and a thin haze that hangs around.
   */
  private blastSmoke(pos: THREE.Vector3, groundY: number, power: number): void {
    const onGround = pos.y - groundY < 0.6;
    const floor = onGround ? groundY : undefined;
    const rnd = (range: number) => (Math.random() - 0.5) * range;
    const count = (n: number) => Math.max(2, Math.round(n * power));

    for (let i = 0; i < count(13); i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = (0.5 + Math.random() * 3.2) * power;
      const shade = 0.62 + Math.random() * 0.3;
      this.smoke.spawn({
        x: pos.x + rnd(0.14 * power),
        y: pos.y + 0.08 * power,
        z: pos.z + rnd(0.14 * power),
        vx: Math.cos(a) * speed,
        vy: (1.1 + Math.random() * 2.6) * power,
        vz: Math.sin(a) * speed,
        startSize: 0.13 * power,
        endSize: (0.95 + Math.random() * 0.75) * power,
        life: (2.8 + Math.random() * 2.4) * (0.6 + power * 0.5),
        opacity: 0.5,
        tint: [shade, shade * 0.97, shade * 0.9],
        heat: 0.9,
        drag: 3.6,
        turbulence: 1.2,
        groundY: floor,
      });
    }

    if (onGround) {
      const skirt = count(11);
      for (let i = 0; i < skirt; i++) {
        const a = ((i + Math.random()) / skirt) * Math.PI * 2;
        const speed = (3.2 + Math.random() * 2.8) * power;
        this.smoke.spawn({
          x: pos.x + Math.cos(a) * 0.12 * power,
          y: groundY + 0.06,
          z: pos.z + Math.sin(a) * 0.12 * power,
          vx: Math.cos(a) * speed,
          vy: 0.05,
          vz: Math.sin(a) * speed,
          startSize: 0.1 * power,
          endSize: (0.75 + Math.random() * 0.55) * power,
          life: (3.2 + Math.random() * 2.8) * (0.6 + power * 0.5),
          opacity: 0.3,
          tint: [0.9, 0.88, 0.8],
          heat: 0.25,
          drag: 3.1,
          turbulence: 0.7,
          groundY,
        });
      }
    }

    for (let i = 0; i < count(3); i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = (3.5 + Math.random() * 3) * power;
      const lift = (2.2 + Math.random() * 2.5) * power;
      for (let k = 0; k < 5; k++) {
        const share = 0.35 + k * 0.17;
        this.smoke.spawn({
          x: pos.x,
          y: pos.y + 0.05,
          z: pos.z,
          vx: Math.cos(a) * speed * share,
          vy: lift * share,
          vz: Math.sin(a) * speed * share,
          startSize: 0.05 * power,
          endSize: (0.5 - k * 0.07) * power,
          life: 1.5 + Math.random() * 1.1,
          opacity: 0.3,
          tint: [0.95, 0.93, 0.86],
          heat: 0.5,
          drag: 2.6,
          turbulence: 0.8,
          groundY: floor,
        });
      }
    }

    for (let i = 0; i < count(4); i++) {
      this.smoke.spawn({
        x: pos.x + rnd(0.8 * power),
        y: pos.y + (0.2 + Math.random() * 0.5) * power,
        z: pos.z + rnd(0.8 * power),
        vx: rnd(0.8 * power),
        vy: 0.2 + Math.random() * 0.25,
        vz: rnd(0.8 * power),
        startSize: 0.5 * power,
        endSize: (2.2 + Math.random() * 1.1) * power,
        life: 6 + power * 4 + Math.random() * 3,
        opacity: 0.11,
        tint: [0.92, 0.94, 0.98],
        turbulence: 1.5,
        groundY: floor,
      });
    }
  }

  /** A shell burst's smoke: a lit cloud at the centre with fingers trailing where the stars flew. */
  private aerialSmoke(pos: THREE.Vector3, hue: THREE.Color): void {
    const tint = [0.7 + hue.r * 0.3, 0.7 + hue.g * 0.3, 0.7 + hue.b * 0.3] as const;
    const dir = new THREE.Vector3();
    for (let i = 0; i < 6; i++) {
      dir.randomDirection();
      this.smoke.spawn({
        x: pos.x + dir.x * 0.6,
        y: pos.y + dir.y * 0.6,
        z: pos.z + dir.z * 0.6,
        vx: dir.x * 2.2,
        vy: dir.y * 1.8,
        vz: dir.z * 2.2,
        startSize: 0.6,
        endSize: 2.8 + Math.random() * 1.4,
        life: 5.5 + Math.random() * 3,
        opacity: 0.22,
        tint,
        heat: 0.6,
        drag: 1.8,
      });
    }
    for (let finger = 0; finger < 9; finger++) {
      dir.randomDirection();
      for (let k = 1; k <= 3; k++) {
        this.smoke.spawn({
          x: pos.x,
          y: pos.y,
          z: pos.z,
          vx: dir.x * k * 4.2,
          vy: dir.y * k * 4.2,
          vz: dir.z * k * 4.2,
          startSize: 0.18,
          endSize: 1.5 - k * 0.25,
          life: 3 + Math.random() * 2,
          opacity: 0.16,
          tint,
          drag: 1.7,
          turbulence: 0.6,
        });
      }
    }
  }

  public update(dt: number, elapsed: number): void {
    this.sparks.update(dt);
    this.fireballs.update(dt);
    this.smoke.update(dt);
    this.decalsAndDebris.update(dt, elapsed);
  }

  public dispose(): void {
    this.sparks.dispose();
    this.fireballs.dispose();
    this.smoke.dispose();
    this.decalsAndDebris.dispose();
  }
}
