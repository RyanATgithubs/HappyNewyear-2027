import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d';
import type { DynamicPropEntry, PhysicsWorld } from '../../physics/PhysicsWorld';
import type { PyroVfxManager } from '../../vfx/PyroVfxManager';
import type { SoundEngine } from '../../audio/SoundEngine';
import { pyroMesh } from '../PyroAtlas';

export type RocketKind = 'kwitis' | 'baby_rocket';

export interface LaunchBottle {
  prop: DynamicPropEntry;
  slottedRocket: ActiveRocket | null;
}

interface ActiveRocket {
  kind: RocketKind;
  mesh: THREE.Group;
  state: 'slotted_unlit' | 'fuse' | 'thrust' | 'done';
  timer: number;
  position: THREE.Vector3;
  direction: THREE.Vector3;
  speed: number;
  wobblePhase: number;
  flightDuration: number;
  bottle: LaunchBottle | null;
  lightId: number;
  /** Prop this rocket was aimed at. It flies straight and bursts on arrival. */
  target: DynamicPropEntry | null;
}

/**
 * Manages Kwitis (Bocaue bamboo-stick sky rocket), Baby Rocket (whistling whip-stick mini rocket),
 * and physical Rapier3D glass launch bottles ("bote"):
 * - RMB on street: Places a brown glass beer bottle (or slots current rocket into a bottle aimed along view)
 * - LMB on slotted rocket: Touches Katol to light fuse inside the bottle
 * - LMB in open air: Quick hand-launch (skyward for Kwitis, aimed flick-zip down the alley for Baby Rocket!)
 */
export class RocketsSystem {
  private readonly scene: THREE.Scene;
  private readonly bottles: LaunchBottle[] = [];
  private readonly rockets: ActiveRocket[] = [];

  private readonly bottleMat = new THREE.MeshStandardMaterial({
    color: 0x4e2a14, // amber-brown Red Horse / San Miguel glass bote
    roughness: 0.14,
    metalness: 0.08,
    transparent: true,
    opacity: 0.86,
  });

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  public createRocketMesh(kind: RocketKind): THREE.Group {
    const g = new THREE.Group();
    const isKwitis = kind === 'kwitis';

    // Split-bamboo stabilizing stick
    const stickLen = isKwitis ? 0.68 : 0.28;
    const stickR = isKwitis ? 0.0032 : 0.0016;
    const stick = pyroMesh(new THREE.CylinderGeometry(stickR, stickR, stickLen, 5), 'bamboo');
    stick.position.set(isKwitis ? 0.011 : 0.0045, -stickLen * 0.32, 0);
    g.add(stick);

    // Cylindrical paper motor body
    const bodyLen = isKwitis ? 0.115 : 0.042;
    const bodyR = isKwitis ? 0.0135 : 0.0055;
    const body = pyroMesh(
      new THREE.CylinderGeometry(bodyR, bodyR, bodyLen, 10),
      isKwitis ? 'redFoil' : 'blueFoil',
    );
    body.position.y = bodyLen * 0.5;
    g.add(body);

    // Clay choke at the base of the motor
    const choke = pyroMesh(new THREE.CylinderGeometry(bodyR * 0.8, bodyR * 0.95, bodyLen * 0.07, 10), 'clay');
    choke.position.y = -bodyLen * 0.035;
    g.add(choke);

    // Decorative foil stripe + pointed nosecone
    const coneH = isKwitis ? 0.045 : 0.018;
    const cone = pyroMesh(new THREE.ConeGeometry(bodyR * 1.08, coneH, 10), 'goldFoil');
    cone.position.y = bodyLen + coneH * 0.5;
    g.add(cone);

    // Gray mitsa fuse hanging below clay choke
    const fuse = pyroMesh(new THREE.CylinderGeometry(0.0012, 0.0012, isKwitis ? 0.045 : 0.024, 5), 'wick');
    fuse.position.set(-0.003, -0.018, 0);
    fuse.rotation.z = 0.25;
    g.add(fuse);

    return g;
  }

  public spawnGlassBottle(pos: THREE.Vector3, physics: PhysicsWorld): LaunchBottle {
    const group = new THREE.Group();
    const baseGeo = new THREE.CylinderGeometry(0.036, 0.038, 0.16, 12);
    const base = new THREE.Mesh(baseGeo, this.bottleMat);
    base.position.y = 0.08;
    base.castShadow = true;
    group.add(base);

    const neckGeo = new THREE.CylinderGeometry(0.014, 0.034, 0.09, 10);
    const neck = new THREE.Mesh(neckGeo, this.bottleMat);
    neck.position.y = 0.205;
    group.add(neck);

    group.position.set(pos.x, pos.y + 0.01, pos.z);
    this.scene.add(group);

    // Rapier dynamic cylinder (slightly bottom-heavy mass so it stands upright until blasted!)
    const colDesc = RAPIER.ColliderDesc.cylinder(0.125, 0.038)
      .setTranslation(0, 0.125, 0)
      .setFriction(0.85)
      .setRestitution(0.2);

    const prop = physics.registerDynamicProp('bottle', group, colDesc, 0.48, 0.5, 0.75);
    const entry: LaunchBottle = { prop, slottedRocket: null };
    this.bottles.push(entry);
    return entry;
  }

  public findNearestBottle(
    rayOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
    maxDist = 2.8,
  ): LaunchBottle | null {
    let best: LaunchBottle | null = null;
    let bestPerp = 0.32;
    const toB = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);

    for (const b of this.bottles) {
      // Only slot into bottles that haven't been knocked sideways!
      up.set(0, 1, 0).applyQuaternion(b.prop.mesh.quaternion);
      if (up.y < 0.75) continue;

      toB.copy(b.prop.mesh.position).add(new THREE.Vector3(0, 0.18, 0)).sub(rayOrigin);
      const dist = toB.length();
      if (dist > maxDist) continue;
      const perp = toB.clone().cross(rayDir).length();
      if (perp < bestPerp) {
        bestPerp = perp;
        best = b;
      }
    }
    return best;
  }

  public slotRocketIntoBottle(
    bottle: LaunchBottle,
    kind: RocketKind,
    launchDir: THREE.Vector3,
    lightImmediately: boolean,
    vfx: PyroVfxManager,
    sound: SoundEngine,
  ): ActiveRocket {
    if (bottle.slottedRocket && bottle.slottedRocket.state === 'slotted_unlit') {
      this.scene.remove(bottle.slottedRocket.mesh);
      this.rockets.splice(this.rockets.indexOf(bottle.slottedRocket), 1);
    }

    const mesh = this.createRocketMesh(kind);
    const neckWorld = bottle.prop.mesh.position.clone().add(new THREE.Vector3(0, 0.24, 0));
    mesh.position.copy(neckWorld);

    const dir = launchDir.clone().normalize();
    // Ensure rocket points at least 18° above horizon when slotted in an upright bottle
    if (dir.y < 0.32) {
      dir.y = kind === 'kwitis' ? 0.94 : 0.42;
      dir.normalize();
    }
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    this.scene.add(mesh);

    sound.playBottleClink(neckWorld);

    const entry: ActiveRocket = {
      kind,
      mesh,
      state: 'slotted_unlit',
      timer: 0,
      position: neckWorld,
      direction: dir,
      speed: 0,
      wobblePhase: Math.random() * Math.PI * 2,
      flightDuration: kind === 'kwitis' ? 1.38 + Math.random() * 0.22 : 0.65 + Math.random() * 0.15,
      bottle,
      lightId: -1,
      target: null,
    };

    bottle.slottedRocket = entry;
    this.rockets.push(entry);

    if (lightImmediately) {
      this.igniteRocket(entry, vfx, sound);
    }
    return entry;
  }

  public igniteRocket(rocket: ActiveRocket, vfx: PyroVfxManager, sound: SoundEngine): void {
    if (rocket.state !== 'slotted_unlit') return;
    rocket.state = 'fuse';
    rocket.timer = 0;
    sound.playFuseIgnite(rocket.position);
    vfx.emitFuseSparks(rocket.position, new THREE.Vector3(0, -1, 0), 7, 0);
    rocket.lightId = vfx.lightPool.createPersistentLight(
      rocket.position,
      new THREE.Color(1, 0.58, 0.2),
      1.1,
      2.2,
    );
  }

  /**
   * Direct hand-launch without a bottle:
   * - Aimed at a prop, either rocket flies straight at it and bursts on contact
   * - Otherwise Kwitis launches steeply skyward (78°..86°)
   * - Baby Rocket flicks straight down the player's crosshair so it can zip & ricochet through alleys!
   */
  public handLaunch(
    kind: RocketKind,
    origin: THREE.Vector3,
    aimDir: THREE.Vector3,
    vfx: PyroVfxManager,
    sound: SoundEngine,
    target: DynamicPropEntry | null = null,
  ): void {
    const dir = aimDir.clone().normalize();
    if (!target && kind === 'kwitis' && dir.y < 0.82) {
      dir.set(dir.x * 0.35, 0.94, dir.z * 0.35).normalize();
    }

    const mesh = this.createRocketMesh(kind);
    mesh.position.copy(origin);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    this.scene.add(mesh);

    const entry: ActiveRocket = {
      kind,
      mesh,
      state: 'fuse',
      timer: kind === 'kwitis' ? 0.55 : 0.45, // quicker hand-held ignition!
      position: origin.clone(),
      direction: dir,
      speed: 0,
      wobblePhase: Math.random() * Math.PI * 2,
      flightDuration: kind === 'kwitis' ? 1.38 + Math.random() * 0.22 : 0.68 + Math.random() * 0.16,
      bottle: null,
      target,
      lightId: vfx.lightPool.createPersistentLight(
        origin,
        new THREE.Color(1, 0.58, 0.2),
        1.1,
        2.2,
      ),
    };

    sound.playFuseIgnite(origin);
    vfx.emitFuseSparks(origin, new THREE.Vector3(0, -1, 0), 6, 0);
    this.rockets.push(entry);
  }

  public update(
    dt: number,
    elapsed: number,
    cameraPos: THREE.Vector3,
    physics: PhysicsWorld,
    vfx: PyroVfxManager,
    sound: SoundEngine,
  ): void {
    const perpA = new THREE.Vector3();
    const perpB = new THREE.Vector3();
    const upRef = new THREE.Vector3(0, 1, 0);
    const altRef = new THREE.Vector3(1, 0, 0);

    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];

      if (r.state === 'slotted_unlit') {
        if (r.bottle) {
          r.position.copy(r.bottle.prop.mesh.position).add(new THREE.Vector3(0, 0.24, 0));
          r.mesh.position.copy(r.position);
        }
        continue;
      }

      r.timer += dt;

      if (r.state === 'fuse') {
        const fuseLimit = r.kind === 'kwitis' ? 1.35 : 0.85;
        if (Math.random() < 0.8) {
          vfx.emitFuseSparks(r.position, new THREE.Vector3(0, -1, 0), 3, 0);
        }
        if (r.lightId !== -1) {
          vfx.lightPool.updatePersistentLight(
            r.lightId,
            r.position,
            new THREE.Color(1, 0.55, 0.18),
            0.9 + Math.random() * 0.5,
            2.2,
          );
        }

        if (r.timer >= fuseLimit) {
          r.state = 'thrust';
          r.timer = 0;
          r.speed = r.kind === 'kwitis' ? 4.5 : 14.0;
          // The prop may have moved while the fuse burned.
          if (r.target) r.direction.copy(physics.propCentre(r.target)).sub(r.position).normalize();
          if (r.bottle) {
            sound.playBottleClink(r.position);
            r.bottle.slottedRocket = null;
            r.bottle = null;
          }
          sound.playRocketLaunch(r.position, r.kind);

          // Liftoff ground smoke chug puff!
          for (let s = 0; s < (r.kind === 'kwitis' ? 6 : 2); s++) {
            vfx.smoke.spawn({
              x: r.position.x,
              y: r.position.y,
              z: r.position.z,
              vx: (Math.random() - 0.5) * 1.1,
              vy: 0.25 + Math.random() * 0.6,
              vz: (Math.random() - 0.5) * 1.1,
              startSize: 0.14,
              endSize: 0.95,
              life: 2.8,
              opacity: 0.34,
            });
          }
        }
      } else if (r.state === 'thrust') {
        // Accelerate & apply helical bamboo-stick aerodynamic corkscrew wobble!
        const accel = r.kind === 'kwitis' ? 24.0 : 28.0;
        const maxSpd = r.kind === 'kwitis' ? 29.0 : 26.0;
        r.speed = Math.min(maxSpd, r.speed + accel * dt);

        const ref = Math.abs(r.direction.y) > 0.9 ? altRef : upRef;
        perpA.crossVectors(r.direction, ref).normalize();
        perpB.crossVectors(r.direction, perpA).normalize();

        const wobbleFreq = r.kind === 'kwitis' ? 15.0 : 29.0;
        // Baby Rocket corkscrews wildly, unless it was aimed at something.
        const wobbleAmp = r.target ? 0.03 : r.kind === 'kwitis' ? 0.045 : 0.26;
        const phase = elapsed * wobbleFreq + r.wobblePhase;

        const stepDir = r.direction
          .clone()
          .addScaledVector(perpA, Math.cos(phase) * wobbleAmp)
          .addScaledVector(perpB, Math.sin(phase) * wobbleAmp)
          .normalize();

        const stepDist = r.speed * dt;

        // Wall / ground ricochet check (especially hilarious for Baby Rockets down narrow alleys!)
        const hit = physics.raycastSurface(r.position, stepDir, stepDist + 0.08);
        if (hit) {
          if (physics.propForCollider(hit.collider)) {
            // Struck a prop: burst against it.
            r.position.copy(hit.point).addScaledVector(hit.normal, 0.04);
            r.timer = r.flightDuration + 1;
          } else if (r.kind === 'baby_rocket' && r.timer < r.flightDuration * 0.85) {
            // Ricochet off alley wall / pavement!
            r.direction.copy(stepDir).reflect(hit.normal).normalize();
            r.position.copy(hit.point).addScaledVector(hit.normal, 0.05);
          } else {
            // Kwitis hit an overhanging roof -> burst immediately!
            r.position.copy(hit.point).addScaledVector(hit.normal, 0.12);
            r.timer = r.flightDuration + 1;
          }
        } else {
          r.position.addScaledVector(stepDir, stepDist);
        }
        if (r.target && physics.distanceToProp(r.target, r.position) < 0.2) r.timer = r.flightDuration + 1;

        r.mesh.position.copy(r.position);
        r.mesh.quaternion.setFromUnitVectors(upRef, stepDir);

        // Motor exhaust ember tail + smoke ribbon
        if (r.lightId !== -1) {
          vfx.lightPool.updatePersistentLight(
            r.lightId,
            r.position,
            new THREE.Color(1, 0.64, 0.24),
            r.kind === 'kwitis' ? 5.5 : 2.6,
            r.kind === 'kwitis' ? 9.5 : 4.5,
          );
        }

        // Tight fiery exhaust plume below the clay choke.
        vfx.fireballs.spawn({
          x: r.position.x - stepDir.x * 0.07,
          y: r.position.y - stepDir.y * 0.07,
          z: r.position.z - stepDir.z * 0.07,
          size: r.kind === 'kwitis' ? 0.11 : 0.055,
          life: 0.07,
          r: 4.5,
          g: 2.3,
          b: 0.7,
          type: 'fireball',
        });

        const exhaustSparks = r.kind === 'kwitis' ? 6 : 3;
        for (let k = 0; k < exhaustSparks; k++) {
          vfx.sparks.spawn({
            x: r.position.x - stepDir.x * 0.05 * k,
            y: r.position.y - stepDir.y * 0.05 * k,
            z: r.position.z - stepDir.z * 0.05 * k,
            vx: -stepDir.x * 5.0 + (Math.random() - 0.5) * 1.8,
            vy: -stepDir.y * 5.0 + (Math.random() - 0.5) * 1.8,
            vz: -stepDir.z * 5.0 + (Math.random() - 0.5) * 1.8,
            r: 7.0,
            g: 3.8,
            b: 1.0,
            size: r.kind === 'kwitis' ? 0.022 : 0.012,
            life: 0.22 + Math.random() * 0.22,
            drag: 3.2,
            gravity: 3.5,
            stretch: 0.04,
            canBounce: false,
          });
        }

        if (r.kind === 'kwitis' || Math.random() < 0.5) {
          vfx.smoke.spawn({
            x: r.position.x,
            y: r.position.y,
            z: r.position.z,
            vx: -stepDir.x * 0.9 + (Math.random() - 0.5) * 0.4,
            vy: -stepDir.y * 0.6 + 0.2,
            vz: -stepDir.z * 0.9 + (Math.random() - 0.5) * 0.4,
            startSize: r.kind === 'kwitis' ? 0.07 : 0.03,
            endSize: r.kind === 'kwitis' ? 0.8 : 0.36,
            tint: [0.95, 0.92, 0.86],
            heat: 0.8,
            life: r.kind === 'kwitis' ? 3.2 : 1.6,
            opacity: 0.25,
          });
        }

        // Payload break!
        if (r.timer >= r.flightDuration) {
          const strength = r.kind === 'kwitis' ? 'aerial' : 'mild';
          vfx.triggerExplosion({
            position: r.position.clone(),
            strength,
          });
          sound.playExplosion(r.position, cameraPos, strength);

          if (r.lightId !== -1) vfx.lightPool.removePersistentLight(r.lightId);
          this.scene.remove(r.mesh);
          this.rockets[i] = this.rockets[this.rockets.length - 1];
          this.rockets.pop();
        }
      }
    }
  }
}
