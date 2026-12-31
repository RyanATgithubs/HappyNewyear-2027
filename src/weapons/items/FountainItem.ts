import * as THREE from 'three';
import type { PyroVfxManager } from '../../vfx/PyroVfxManager';
import type { SoundEngine } from '../../audio/SoundEngine';
import { createPyroGlowMaterial, mapToPyroCell, pyroMesh } from '../PyroAtlas';

export interface PlacedFountain {
  mesh: THREE.Group;
  nozzleMesh: THREE.Mesh;
  position: THREE.Vector3;
  groundY: number;
  state: 'unlit' | 'fuse' | 'erupting' | 'cooling' | 'spent';
  timer: number;
  lightId: number;
  soundLoopId: number;
  colorPhaseOffset: number;
}

/**
 * Bocaue Conical Fountain (Pailaw):
 * - Can be placed & lit immediately (LMB) OR placed unlit in rows (RMB) to light one-by-one with Katol!
 * - 1.6s fuse -> 2.0s sputter -> 13s 2-stage pressurized 1.8m..3.1m eruption with wet-street bouncing sparks
 * - Finishes with an 8s glowing cherry-red slag crater at the nozzle cooling down to dark ash.
 */
export class FountainSystem {
  public readonly viewMesh: THREE.Group;
  private readonly placed: PlacedFountain[] = [];
  private readonly scene: THREE.Scene;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.viewMesh = this.createConeMesh().group;
  }

  public placeFountain(
    pos: THREE.Vector3,
    lightImmediately: boolean,
    vfx: PyroVfxManager,
    sound: SoundEngine,
  ): PlacedFountain {
    const { group, nozzle } = this.createConeMesh();
    group.position.copy(pos);
    group.rotation.y = Math.random() * Math.PI * 2;
    this.scene.add(group);

    const entry: PlacedFountain = {
      mesh: group,
      nozzleMesh: nozzle,
      position: pos.clone(),
      groundY: pos.y,
      state: lightImmediately ? 'fuse' : 'unlit',
      timer: 0,
      lightId: -1,
      soundLoopId: -1,
      colorPhaseOffset: Math.random() * 10,
    };

    if (lightImmediately) {
      this.ignitePlaced(entry, vfx, sound);
    }

    this.placed.push(entry);
    return entry;
  }

  public ignitePlaced(entry: PlacedFountain, vfx: PyroVfxManager, sound: SoundEngine): void {
    if (entry.state !== 'unlit') return;
    entry.state = 'fuse';
    entry.timer = 0;
    const tip = entry.position.clone().add(new THREE.Vector3(0, 0.17, 0));
    sound.playFuseIgnite(tip);
    vfx.emitFuseSparks(tip, new THREE.Vector3(0, 1, 0), 8, entry.groundY);
  }

  public findNearestUnlit(rayOrigin: THREE.Vector3, rayDir: THREE.Vector3, maxDist = 2.6): PlacedFountain | null {
    let best: PlacedFountain | null = null;
    let bestScore = 0.28;
    const toObj = new THREE.Vector3();

    for (const f of this.placed) {
      if (f.state !== 'unlit') continue;
      toObj.copy(f.position).add(new THREE.Vector3(0, 0.1, 0)).sub(rayOrigin);
      const dist = toObj.length();
      if (dist > maxDist) continue;
      const perp = toObj.clone().cross(rayDir).length();
      if (perp < bestScore) {
        bestScore = perp;
        best = f;
      }
    }
    return best;
  }

  public update(dt: number, elapsed: number, vfx: PyroVfxManager, sound: SoundEngine): void {
    const upDir = new THREE.Vector3(0, 1, 0);
    const tipPos = new THREE.Vector3();
    const lightCol = new THREE.Color();

    for (const f of this.placed) {
      if (f.state === 'unlit' || f.state === 'spent') continue;

      f.timer += dt;
      tipPos.set(f.position.x, f.position.y + 0.17, f.position.z);

      if (f.state === 'fuse') {
        if (Math.random() < 0.65) {
          vfx.emitFuseSparks(tipPos, upDir, 2, f.groundY);
        }
        if (f.timer >= 1.5) {
          f.state = 'erupting';
          f.timer = 0;
          f.lightId = vfx.lightPool.createPersistentLight(
            tipPos,
            new THREE.Color(1, 0.72, 0.32),
            6.0,
            9.0,
          );
          f.soundLoopId = sound.startPyroSizzleLoop(tipPos, 'fountain');
        }
      } else if (f.state === 'erupting') {
        const totalDur = 14.5;
        if (f.timer >= totalDur) {
          f.state = 'cooling';
          f.timer = 0;
          if (f.soundLoopId !== -1) {
            sound.stopPyroSizzleLoop(f.soundLoopId);
            f.soundLoopId = -1;
          }
          vfx.decalsAndDebris.stampScorch(f.position.x, f.groundY, f.position.z, 0.28);
          continue;
        }

        // Stage 1 (0..2s): low sputter; Stage 2 (2..8s): emerald/crimson plasma + gold shower; Stage 3 (8..14.5s): 3m silver-titanium climax!
        const stage = f.timer < 2.0 ? 0 : f.timer < 8.2 ? 1 : 2;
        const thrustSpeed = stage === 0 ? 4.2 : stage === 1 ? 8.8 : 12.2;
        const coneSpread = stage === 0 ? 0.32 : stage === 1 ? 0.22 : 0.26;
        const flicker = 0.8 + Math.random() * 0.45;

        // Color cycling base plasma (classic Bocaue Mt. Mayon / Peacock fountain look)
        const hueWave = Math.sin(elapsed * 2.2 + f.colorPhaseOffset);
        if (stage === 1) {
          if (hueWave > 0) lightCol.setRGB(0.28, 1.0, 0.48); // barium emerald base
          else lightCol.setRGB(1.0, 0.3, 0.22); // strontium crimson base
        } else {
          lightCol.setRGB(1.0, 0.78, 0.42); // incandescent gold-titanium
        }

        (f.nozzleMesh.material as THREE.MeshBasicMaterial).color.setRGB(
          6.5 * flicker,
          3.2 * flicker,
          0.9 * flicker,
        );

        const lightIntensity = (stage === 0 ? 4.5 : stage === 1 ? 11.5 : 17.5) * flicker;
        vfx.lightPool.updatePersistentLight(
          f.lightId,
          tipPos,
          lightCol,
          lightIntensity,
          stage === 0 ? 6.5 : 14.0,
        );
        if (f.soundLoopId !== -1) {
          sound.updatePyroSizzleLoop(f.soundLoopId, tipPos, stage === 0 ? 0.45 : stage === 1 ? 0.85 : 1.25);
        }

        // Emit heavy bouncing titanium/iron flitter sparks + colored plasma base sparks!
        const rate = stage === 0 ? 180 : stage === 1 ? 580 : 880;
        const count = Math.min(36, Math.max(3, Math.round(dt * rate)));
        for (let i = 0; i < count; i++) {
          const ang = Math.random() * Math.PI * 2;
          const tilt = Math.random() * coneSpread;
          const spd = thrustSpeed * (0.68 + Math.random() * 0.48);
          const vx = Math.sin(tilt) * Math.cos(ang) * spd;
          const vy = Math.cos(tilt) * spd;
          const vz = Math.sin(tilt) * Math.sin(ang) * spd;

          const isPlasmaBase = i % 4 === 0 && stage >= 1;
          vfx.sparks.spawn({
            x: tipPos.x + (Math.random() - 0.5) * 0.015,
            y: tipPos.y,
            z: tipPos.z + (Math.random() - 0.5) * 0.015,
            vx,
            vy,
            vz,
            r: isPlasmaBase ? lightCol.r * 8.5 : stage === 2 ? 9.5 : 7.8,
            g: isPlasmaBase ? lightCol.g * 8.5 : stage === 2 ? 7.8 : 4.8,
            b: isPlasmaBase ? lightCol.b * 8.5 : stage === 2 ? 5.2 : 1.4,
            size: isPlasmaBase ? 0.022 : 0.014,
            life: isPlasmaBase ? 0.22 + Math.random() * 0.14 : 0.75 + Math.random() * 0.65,
            drag: isPlasmaBase ? 3.5 : 1.45,
            gravity: 9.81,
            stretch: 0.036,
            canBounce: !isPlasmaBase,
            canBranch: stage === 2 && i % 9 === 0,
            groundY: f.groundY,
          });
        }

        if (Math.random() < 0.55) {
          vfx.smoke.spawn({
            x: tipPos.x,
            y: tipPos.y + 0.3,
            z: tipPos.z,
            vx: (Math.random() - 0.5) * 0.55,
            vy: 1.4 + Math.random() * 0.9,
            vz: (Math.random() - 0.5) * 0.55,
            startSize: 0.16,
            endSize: 1.35,
            life: 3.4,
            opacity: 0.26,
          });
        }
        // Turbulent plasma tongues at the nozzle, tinted by the active powder stage.
        if (Math.random() < dt * (stage === 0 ? 14 : 30)) {
          const height = stage === 0 ? 0.15 : 0.22 + Math.random() * 0.23;
          vfx.fireballs.spawn({
            x: tipPos.x,
            y: tipPos.y - 0.01,
            z: tipPos.z,
            size: height * 0.5,
            life: 0.16 + Math.random() * 0.1,
            r: lightCol.r * 3.2,
            g: lightCol.g * 3.2,
            b: lightCol.b * 3.2,
            type: 'tongue',
            vy: 0.5,
          });
        }
        const skyTint = vfx.lightPool.getSkyFlashTint();
        skyTint.r += lightCol.r * 0.04 * dt;
        skyTint.g += lightCol.g * 0.04 * dt;
        skyTint.b += lightCol.b * 0.04 * dt;
      } else if (f.state === 'cooling') {
        // 8s cooling cherry-red slag crater at cone nozzle!
        const coolT = Math.min(1, f.timer / 8.0);
        const glow = Math.pow(1 - coolT, 2.2);
        (f.nozzleMesh.material as THREE.MeshBasicMaterial).color.setRGB(
          3.2 * glow + 0.06,
          0.55 * glow + 0.05,
          0.08 * glow + 0.05,
        );
        if (f.lightId !== -1) {
          vfx.lightPool.updatePersistentLight(
            f.lightId,
            tipPos,
            new THREE.Color(1.0, 0.22, 0.04),
            1.2 * glow,
            1.6,
          );
        }
        if (coolT >= 1) {
          f.state = 'spent';
          if (f.lightId !== -1) {
            vfx.lightPool.removePersistentLight(f.lightId);
            f.lightId = -1;
          }
        }
      }
    }
  }

  private createConeMesh(): { group: THREE.Group; nozzle: THREE.Mesh } {
    const g = new THREE.Group();

    // Truncated festive red-and-gold Bocaue volcano cone (17cm tall)
    const cone = pyroMesh(new THREE.CylinderGeometry(0.026, 0.068, 0.17, 14), 'redFoil');
    cone.position.y = 0.085;
    cone.castShadow = true;
    g.add(cone);

    // Decorative gold foil collar band
    const band = pyroMesh(new THREE.CylinderGeometry(0.039, 0.052, 0.048, 14), 'goldFoil');
    band.position.y = 0.105;
    g.add(band);

    // Clay nozzle / glowing crater tip
    const nozGeo = mapToPyroCell(new THREE.CylinderGeometry(0.015, 0.018, 0.012, 10), 'clay');
    const nozzle = new THREE.Mesh(nozGeo, createPyroGlowMaterial(0xd7ccc8));
    nozzle.position.y = 0.172;
    g.add(nozzle);

    return { group: g, nozzle };
  }
}
