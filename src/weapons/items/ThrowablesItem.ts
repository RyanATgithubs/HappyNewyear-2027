import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d';
import type { PhysicsWorld } from '../../physics/PhysicsWorld';
import type { PyroVfxManager } from '../../vfx/PyroVfxManager';
import type { SoundEngine } from '../../audio/SoundEngine';
import { pyroMesh } from '../PyroAtlas';

export type ThrowableCrackerKind = 'bawang' | 'small_triangulo' | 'el_diablo';

interface ActiveThrowable {
  kind: ThrowableCrackerKind;
  mesh: THREE.Group;
  body: RAPIER.RigidBody | null; // null if placed neatly on ground awaiting ignition
  fuseLit: boolean;
  fuseRemaining: number;
  lightId: number;
  /** Fuse hiss, or -1 while silent. */
  hissId: number;
  /** Seconds until an aimed throw should be on target, after which it stops rolling away. */
  settleIn: number;
  struckProp: boolean;
}

/**
 * Manages Bawang (abaca-twine garlic bomb), Small Triangulo (folded newspaper pillow),
 * and El Diablo / Labintador (small red paper cylinder):
 * - Hold LMB: Touch Katol to light mitsa fuse in hand & cook (up to ~3.2s before funny panic fumble!)
 * - Release LMB: Throw rigid body with spin & authentic bounce restitution
 * - Click RMB: Place neatly on pavement/curb/beside cans; LMB on placed cracker lights its fuse!
 */
export class ThrowablesSystem {
  private readonly scene: THREE.Scene;
  private readonly active: ActiveThrowable[] = [];

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  public createCrackerMesh(kind: ThrowableCrackerKind): THREE.Group {
    const g = new THREE.Group();

    if (kind === 'bawang') {
      // Plump garlic-clove 4-sided pyramid wrapped in criss-cross tan abaca twine!
      const bulb = pyroMesh(new THREE.ConeGeometry(0.036, 0.056, 5), 'twine');
      bulb.position.y = 0.024;
      g.add(bulb);

      // Criss-cross twine band ring
      const twineGeo = new THREE.TorusGeometry(0.025, 0.0038, 6, 12);
      twineGeo.rotateX(Math.PI / 2);
      const twine = pyroMesh(twineGeo, 'twine');
      twine.position.y = 0.018;
      g.add(twine);

      // Gray tissue mitsa wick poking from apex
      const wick = this.createMitsaWick(0.032);
      wick.position.y = 0.052;
      g.add(wick);
    } else if (kind === 'small_triangulo') {
      // Flat equilateral folded Filipino newspaper ("dyaryo") triangle pillow with red-painted fuse corner
      const triShape = new THREE.Shape();
      const s = 0.026;
      triShape.moveTo(0, s);
      triShape.lineTo(-s * 0.88, -s * 0.6);
      triShape.lineTo(s * 0.88, -s * 0.6);
      triShape.closePath();

      const triGeo = new THREE.ExtrudeGeometry(triShape, {
        depth: 0.009,
        bevelEnabled: true,
        bevelThickness: 0.002,
        bevelSize: 0.002,
        bevelSegments: 1,
      });
      triGeo.rotateX(Math.PI / 2);
      const triMesh = pyroMesh(triGeo, 'newsprint');
      triMesh.position.y = 0.008;
      g.add(triMesh);

      // Red corner tip marker
      const tipGeo = new THREE.ConeGeometry(0.008, 0.014, 3);
      tipGeo.rotateX(Math.PI / 2);
      const tip = pyroMesh(tipGeo, 'redDip');
      tip.position.set(0, 0.006, -s * 0.85);
      g.add(tip);

      const wick = this.createMitsaWick(0.024);
      wick.rotation.x = Math.PI * 0.42;
      wick.position.set(0, 0.008, -s * 1.05);
      g.add(wick);
    } else {
      // El Diablo / Labintador: cigarette-filter-sized red paper tube with clay ends
      const cylGeo = new THREE.CylinderGeometry(0.0065, 0.0065, 0.038, 10);
      cylGeo.rotateZ(Math.PI / 2);
      const cyl = pyroMesh(cylGeo, 'crimsonTissue');
      cyl.position.y = 0.007;
      g.add(cyl);

      for (const end of [-1, 1]) {
        const plugGeo = new THREE.CylinderGeometry(0.0067, 0.0067, 0.004, 10);
        plugGeo.rotateZ(Math.PI / 2);
        const plug = pyroMesh(plugGeo, 'clay');
        plug.position.set(end * 0.0195, 0.007, 0);
        g.add(plug);
      }

      const wick = this.createMitsaWick(0.022);
      wick.rotation.z = -Math.PI * 0.42;
      wick.position.set(0.024, 0.008, 0);
      g.add(wick);
    }

    return g;
  }

  public spawnThrown(
    kind: ThrowableCrackerKind,
    origin: THREE.Vector3,
    velocity: THREE.Vector3,
    fuseRemaining: number,
    physics: PhysicsWorld,
    vfx: PyroVfxManager,
    flightTime = Infinity,
  ): void {
    const mesh = this.createCrackerMesh(kind);
    mesh.position.copy(origin);
    this.scene.add(mesh);

    const restitution = kind === 'bawang' ? 0.24 : kind === 'small_triangulo' ? 0.42 : 0.3;
    const radius = kind === 'bawang' ? 0.032 : 0.018;
    const spin = new THREE.Vector3(
      (Math.random() - 0.5) * 14,
      (Math.random() - 0.5) * 14,
      (Math.random() - 0.5) * 14,
    );

    const body = physics.createThrownCrackerBody(origin, velocity, spin, radius, restitution);
    const lightId = vfx.lightPool.createPersistentLight(
      origin,
      new THREE.Color(1, 0.5, 0.15),
      0.8,
      1.6,
    );

    this.active.push({
      kind,
      mesh,
      body,
      fuseLit: true,
      fuseRemaining: Math.max(0.15, fuseRemaining),
      lightId,
      hissId: -1,
      settleIn: flightTime,
      struckProp: false,
    });
  }

  public placeUnlitOnGround(kind: ThrowableCrackerKind, pos: THREE.Vector3): void {
    const mesh = this.createCrackerMesh(kind);
    mesh.position.copy(pos);
    mesh.rotation.y = Math.random() * Math.PI * 2;
    this.scene.add(mesh);

    this.active.push({
      kind,
      mesh,
      body: null,
      fuseLit: false,
      fuseRemaining: this.defaultFuseTime(kind),
      lightId: -1,
      hissId: -1,
      settleIn: Infinity,
      struckProp: false,
    });
  }

  public findNearestUnlit(rayOrigin: THREE.Vector3, rayDir: THREE.Vector3, maxDist = 2.6): ActiveThrowable | null {
    let best: ActiveThrowable | null = null;
    let bestPerp = 0.24;
    const v = new THREE.Vector3();

    for (const c of this.active) {
      if (c.fuseLit) continue;
      v.copy(c.mesh.position).sub(rayOrigin);
      const dist = v.length();
      if (dist > maxDist) continue;
      const perp = v.clone().cross(rayDir).length();
      if (perp < bestPerp) {
        bestPerp = perp;
        best = c;
      }
    }
    return best;
  }

  public ignitePlaced(
    entry: ActiveThrowable,
    vfx: PyroVfxManager,
    sound: SoundEngine,
  ): void {
    if (entry.fuseLit) return;
    entry.fuseLit = true;
    sound.playFuseIgnite(entry.mesh.position);
    vfx.emitFuseSparks(entry.mesh.position, new THREE.Vector3(0, 1, 0), 6, entry.mesh.position.y);
    entry.lightId = vfx.lightPool.createPersistentLight(
      entry.mesh.position,
      new THREE.Color(1, 0.5, 0.15),
      0.85,
      1.7,
    );
  }

  public defaultFuseTime(kind: ThrowableCrackerKind): number {
    return kind === 'bawang' ? 3.2 : kind === 'small_triangulo' ? 2.8 : 2.4;
  }

  public update(
    dt: number,
    cameraPos: THREE.Vector3,
    physics: PhysicsWorld,
    vfx: PyroVfxManager,
    sound: SoundEngine,
  ): void {
    const fuseJetDir = new THREE.Vector3(0, 1, 0);

    for (let i = this.active.length - 1; i >= 0; i--) {
      const c = this.active[i];

      if (c.body) {
        const t = c.body.translation();
        const r = c.body.rotation();
        c.mesh.position.set(t.x, t.y, t.z);
        c.mesh.quaternion.set(r.x, r.y, r.z, r.w);
      }

      if (!c.fuseLit) continue;

      c.fuseRemaining -= dt;
      if (c.body) this.settleOnTarget(c, c.body, dt, physics);
      fuseJetDir.set(0.3, 0.9, 0.1).applyQuaternion(c.mesh.quaternion).normalize();

      if (Math.random() < 0.78) {
        vfx.emitFuseSparks(c.mesh.position, fuseJetDir, 2, 0);
      }
      if (c.lightId !== -1) {
        vfx.lightPool.updatePersistentLight(
          c.lightId,
          c.mesh.position,
          new THREE.Color(1, 0.52, 0.15),
          0.7 + Math.random() * 0.45,
          1.6,
        );
      }

      if (c.hissId === -1) c.hissId = sound.startPyroSizzleLoop(c.mesh.position, 'fuse');
      // The hiss swells as the fuse burns down.
      sound.updatePyroSizzleLoop(c.hissId, c.mesh.position, 1 + Math.max(0, 1 - c.fuseRemaining) * 0.8);

      if (c.fuseRemaining <= 0) {
        sound.stopPyroSizzleLoop(c.hissId);
        // Detonate!
        const blastPos = c.mesh.position.clone();
        const strength =
          c.kind === 'bawang' ? 'heavy' : c.kind === 'small_triangulo' ? 'medium' : 'mild';

        vfx.triggerExplosion({
          position: blastPos,
          strength,
          groundY: Math.max(0, Math.min(0.25, blastPos.y - 0.03)),
        });
        sound.playExplosion(blastPos, cameraPos, strength);

        // Cleanup mesh, physics body, and fuse light
        if (c.lightId !== -1) vfx.lightPool.removePersistentLight(c.lightId);
        if (c.body) physics.removeBody(c.body);
        this.scene.remove(c.mesh);

        this.active[i] = this.active[this.active.length - 1];
        this.active.pop();
      }
    }
  }

  /** Keeps a thrown cracker beside whatever it hits, so its blast lands on the thing aimed at. */
  private settleOnTarget(c: ActiveThrowable, body: RAPIER.RigidBody, dt: number, physics: PhysicsWorld): void {
    c.settleIn -= dt;
    if (!c.struckProp && physics.findPropTouching(c.mesh.position, 0.09)) {
      c.struckProp = true;
      c.settleIn = 0;
      const v = body.linvel();
      body.setLinvel({ x: v.x * 0.1, y: Math.min(0, v.y * 0.1), z: v.z * 0.1 }, true);
      // The knock jolts the fuse: a short beat, then the bang.
      c.fuseRemaining = Math.min(c.fuseRemaining, 0.28);
    }
    if (c.settleIn <= 0 && body.linearDamping() < 1) {
      body.setLinearDamping(2.6);
      body.setAngularDamping(6);
    }
  }

  private createMitsaWick(len: number): THREE.Mesh {
    return pyroMesh(new THREE.CylinderGeometry(0.0012, 0.0015, len, 5), 'wick');
  }
}
