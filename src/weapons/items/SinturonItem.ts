import * as THREE from 'three';
import type { PhysicsWorld } from '../../physics/PhysicsWorld';
import type { PyroVfxManager } from '../../vfx/PyroVfxManager';
import type { SoundEngine } from '../../audio/SoundEngine';
import { mapToPyroCell, pyroMesh, pyroPropMaterial } from '../PyroAtlas';

export interface SinturonNodePlan {
  index: number;
  isFinaleBawang: boolean;
  detonateTime: number;
  detachesAndHops: boolean;
  hopTriggerTime: number;
}

/**
 * Pure deterministic/seeded planner for Sinturon ni Hudas chain timing (unit-tested in Vitest).
 * Generates 40–48 rapid-fire herringbone packets (15–28 bangs/sec) with 12–16% hopping
 * packets and a dramatic 0.42s pause before the heavy terminal Bawang finale!
 */
export function createSinturonChainPlan(
  packetCount = 44,
  leadFuseSeconds = 2.0,
  rng: () => number = Math.random,
): SinturonNodePlan[] {
  const nodes: SinturonNodePlan[] = [];
  let cursor = leadFuseSeconds;

  for (let i = 0; i < packetCount; i++) {
    // Uneven quick-match spine burn (cluster bursts + tiny gaps)
    const dtStep = 0.032 + rng() * 0.048 + (i % 7 === 0 ? rng() * 0.06 : 0);
    cursor += dtStep;

    const detachesAndHops = i > 1 && rng() < 0.14;
    const hopDelay = detachesAndHops ? 0.14 + rng() * 0.22 : 0;

    nodes.push({
      index: i,
      isFinaleBawang: false,
      detonateTime: cursor + hopDelay,
      detachesAndHops,
      hopTriggerTime: Math.max(leadFuseSeconds, cursor - 0.03),
    });
  }

  // Dramatic 0.42s pause after the last regular/hopping cracker before the 4x Bawang tail finale!
  const lastPop = nodes.reduce((m, n) => Math.max(m, n.detonateTime), cursor);
  nodes.push({
    index: packetCount,
    isFinaleBawang: true,
    detonateTime: lastPop + 0.42,
    detachesAndHops: false,
    hopTriggerTime: lastPop + 0.42,
  });

  return nodes;
}

interface LiveSinturonNode {
  plan: SinturonNodePlan;
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  groundY: number;
  hopped: boolean;
  exploded: boolean;
}

interface ActiveSinturonBelt {
  group: THREE.Group;
  spineMesh: THREE.Mesh;
  nodes: LiveSinturonNode[];
  elapsed: number;
  leadFuseSeconds: number;
  fusePath: THREE.Curve<THREE.Vector3>;
  fuseLightId: number;
  hanging: boolean;
}

/**
 * Sinturon ni Hudas (Judas's Belt):
 * - LMB (or LMB drag): Unrolls a braided herringbone red cracker belt ending in a large Bawang finale
 * - RMB on wall/pole: Hangs the belt vertically so exploding crackers cascade downward!
 */
export class SinturonSystem {
  public readonly viewMesh: THREE.Group;
  private readonly scene: THREE.Scene;
  private readonly belts: ActiveSinturonBelt[] = [];

  private readonly packetGeo = mapToPyroCell(new THREE.ConeGeometry(0.016, 0.034, 3), 'crimsonTissue');
  private readonly finaleGeo = mapToPyroCell(new THREE.ConeGeometry(0.038, 0.06, 5), 'twine');

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.viewMesh = this.buildCoiledViewMesh();
  }

  public deployBelt(
    waypoints: THREE.Vector3[],
    hanging: boolean,
    vfx: PyroVfxManager,
    sound: SoundEngine,
  ): void {
    const curve = new THREE.CatmullRomCurve3(waypoints);
    const group = new THREE.Group();

    // Red paper quick-match central spine
    const spineGeo = new THREE.TubeGeometry(curve, 36, 0.0045, 5, false);
    const spineMesh = pyroMesh(spineGeo, 'crimsonTissue');
    group.add(spineMesh);

    const plan = createSinturonChainPlan(44, 1.9);
    const liveNodes: LiveSinturonNode[] = [];
    const totalPackets = plan.length - 1;
    const tangent = new THREE.Vector3();
    const sideVec = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);

    for (let i = 0; i < plan.length; i++) {
      const p = plan[i];
      const u = p.isFinaleBawang ? 1.0 : Math.min(0.97, (i + 1) / (totalPackets + 2));
      const basePt = curve.getPointAt(u);
      curve.getTangentAt(u, tangent);

      if (hanging) {
        sideVec.set(Math.cos(i * 1.9), 0, Math.sin(i * 1.9)).multiplyScalar(0.025);
      } else {
        sideVec.crossVectors(tangent, up).normalize();
        const herringboneSide = i % 2 === 0 ? 1 : -1;
        sideVec.multiplyScalar(herringboneSide * 0.028);
      }

      const nodePos = basePt.clone().add(sideVec);
      if (!hanging) nodePos.y += 0.014;

      const mesh = new THREE.Mesh(
        p.isFinaleBawang ? this.finaleGeo : this.packetGeo,
        pyroPropMaterial,
      );
      mesh.position.copy(nodePos);
      if (!p.isFinaleBawang) {
        mesh.rotation.set(
          Math.PI * 0.5,
          Math.atan2(sideVec.x, sideVec.z) + (Math.random() - 0.5) * 0.3,
          0,
        );
      }
      group.add(mesh);

      liveNodes.push({
        plan: p,
        mesh,
        pos: nodePos,
        vel: new THREE.Vector3(),
        groundY: hanging ? 0.01 : basePt.y,
        hopped: false,
        exploded: false,
      });
    }

    this.scene.add(group);

    const startPt = waypoints[0];
    sound.playFuseIgnite(startPt);
    vfx.emitFuseSparks(startPt, new THREE.Vector3(0, 1, 0), 8, startPt.y);

    const fuseLightId = vfx.lightPool.createPersistentLight(
      startPt,
      new THREE.Color(1, 0.52, 0.16),
      1.2,
      2.4,
    );

    this.belts.push({
      group,
      spineMesh,
      nodes: liveNodes,
      elapsed: 0,
      leadFuseSeconds: 1.9,
      fusePath: curve,
      fuseLightId,
      hanging,
    });
  }

  public update(
    dt: number,
    cameraPos: THREE.Vector3,
    physics: PhysicsWorld,
    vfx: PyroVfxManager,
    sound: SoundEngine,
  ): void {
    const up = new THREE.Vector3(0, 1, 0);

    for (let bIdx = this.belts.length - 1; bIdx >= 0; bIdx--) {
      const belt = this.belts[bIdx];
      belt.elapsed += dt;

      const lastDetonateTime = belt.nodes[belt.nodes.length - 1].plan.detonateTime;
      const spineProgress = Math.min(1, belt.elapsed / lastDetonateTime);
      const fuseHeadPos = belt.fusePath.getPointAt(spineProgress);

      if (belt.elapsed < lastDetonateTime) {
        if (Math.random() < 0.85) {
          vfx.emitFuseSparks(fuseHeadPos, up, 3, belt.hanging ? 0 : fuseHeadPos.y);
        }
        vfx.lightPool.updatePersistentLight(
          belt.fuseLightId,
          fuseHeadPos,
          new THREE.Color(1, 0.58, 0.18),
          1.4 + Math.random() * 0.8,
          2.8,
        );
      }

      let allExploded = true;

      for (let i = 0; i < belt.nodes.length; i++) {
        const n = belt.nodes[i];
        if (n.exploded) continue;
        allExploded = false;

        // Neighbor blast kicks unexploded cracker hopping across the street!
        if (n.plan.detachesAndHops && !n.hopped && belt.elapsed >= n.plan.hopTriggerTime) {
          n.hopped = true;
          const ang = Math.random() * Math.PI * 2;
          const hSpd = 1.6 + Math.random() * 2.6;
          n.vel.set(Math.cos(ang) * hSpd, 1.8 + Math.random() * 1.9, Math.sin(ang) * hSpd);
        }

        if (n.hopped) {
          n.vel.y -= 9.81 * dt;
          n.pos.addScaledVector(n.vel, dt);
          if (n.pos.y < n.groundY + 0.012) {
            n.pos.y = n.groundY + 0.012;
            n.vel.y = -n.vel.y * 0.35;
            n.vel.x *= 0.65;
            n.vel.z *= 0.65;
          }
          n.mesh.position.copy(n.pos);
          n.mesh.rotation.x += dt * 14;
          n.mesh.rotation.z += dt * 11;
        }

        if (belt.elapsed >= n.plan.detonateTime) {
          n.exploded = true;
          n.mesh.visible = false;

          if (n.plan.isFinaleBawang) {
            vfx.triggerExplosion({
              position: n.pos.clone(),
              strength: 'heavy',
              groundY: n.groundY,
            });
            sound.playExplosion(n.pos, cameraPos, 'heavy');
          } else {
            physics.applyExplosionImpulse(n.pos, 1.1, 2.4);
            // Staccato machine-gun cracker blast + dense red confetti & waist-high sulfur smoke!
            vfx.fireballs.spawn({
              x: n.pos.x,
              y: n.pos.y + 0.05,
              z: n.pos.z,
              size: 0.2 + Math.random() * 0.08,
              life: 0.065 + Math.random() * 0.03,
              r: 4.6,
              g: 2.9,
              b: 1.4,
              type: 'fireball',
            });
            vfx.lightPool.addTransientFlash({
              position: n.pos,
              color: new THREE.Color(1.0, 0.76, 0.4),
              peakIntensity: 11.5,
              range: 8.5,
              duration: 0.085,
            });

            for (let s = 0; s < 18; s++) {
              const theta = Math.random() * Math.PI * 2;
              const spd = 2.5 + Math.random() * 7.5;
              vfx.sparks.spawn({
                x: n.pos.x,
                y: n.pos.y + 0.02,
                z: n.pos.z,
                vx: Math.cos(theta) * spd,
                vy: 0.8 + Math.random() * 4.5,
                vz: Math.sin(theta) * spd,
                r: 7.5,
                g: 4.2,
                b: 1.2,
                size: 0.015,
                life: 0.1 + Math.random() * 0.14,
                drag: 5.2,
                stretch: 0.034,
                canBounce: true,
                groundY: n.groundY,
              });
            }

            if (i % 2 === 0) {
              vfx.smoke.spawn({
                x: n.pos.x,
                y: n.pos.y + 0.08,
                z: n.pos.z,
                vx: (Math.random() - 0.5) * 0.75,
                vy: 0.25 + Math.random() * 0.45,
                vz: (Math.random() - 0.5) * 0.75,
                startSize: 0.12,
                endSize: 1.25,
                life: 5 + Math.random() * 3.5,
                opacity: 0.3,
                tint: [0.92, 0.89, 0.8],
                heat: 0.7,
                drag: 1.9,
                groundY: n.groundY,
              });
            }

            if (i % 4 === 0 && n.pos.y - n.groundY < 0.35) {
              vfx.decalsAndDebris.stampScorch(n.pos.x, n.groundY, n.pos.z, 0.15);
            }
            vfx.decalsAndDebris.spawnPaperBurst(n.pos, 6, 'red_cracker', 3.4, n.groundY);
            sound.playExplosion(n.pos, cameraPos, 'mild');
          }
        }
      }

      if (allExploded) {
        vfx.lightPool.removePersistentLight(belt.fuseLightId);
        // Remove burnt central spine mesh after finale
        this.scene.remove(belt.group);
        belt.spineMesh.geometry.dispose();
        this.belts.splice(bIdx, 1);
      }
    }
  }

  private buildCoiledViewMesh(): THREE.Group {
    const g = new THREE.Group();
    const ringGeo = new THREE.TorusGeometry(0.055, 0.015, 7, 16);
    const coil = pyroMesh(ringGeo, 'crimsonTissue');
    coil.rotation.x = Math.PI * 0.35;
    g.add(coil);

    const bawangHead = new THREE.Mesh(this.finaleGeo, pyroPropMaterial);
    bawangHead.position.set(0, -0.045, 0.03);
    g.add(bawangHead);
    return g;
  }
}
