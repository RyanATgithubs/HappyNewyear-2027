import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d';

export type PropKind = 'can' | 'chair' | 'bottle' | 'crate' | 'drum' | 'tire' | 'ball';

/** Air drag on thrown firecrackers, shared with the throw solver so aimed throws land on target. */
export const CRACKER_DRAG = 0.22;

/**
 * Launch velocity that carries a thrown cracker from `from` to `to` in `time` seconds, allowing for
 * gravity and Rapier's linear damping.
 */
export function solveThrow(from: THREE.Vector3, to: THREE.Vector3, time: number): THREE.Vector3 {
  const k = CRACKER_DRAG;
  const reach = (1 - Math.exp(-k * time)) / k;
  const g = 9.81;
  return new THREE.Vector3(
    (to.x - from.x) / reach,
    (to.y - from.y + (g * time) / k) / reach - g / k,
    (to.z - from.z) / reach,
  );
}

/** Speed (m/s) a blast gives a prop right beside it. Heavy props move less than light ones. */
export function blastSpeed(peakSpeed: number, massKg: number): number {
  return peakSpeed * Math.sqrt(0.5 / (0.5 + massKg));
}

export interface DynamicPropEntry {
  id: number;
  kind: PropKind;
  body: RAPIER.RigidBody;
  mesh: THREE.Object3D;
  /** For launch bottles: whether a rocket can currently slot into this bottle */
  uprightCheck?: boolean;
}

/**
 * Fixed-timestep (60 Hz) Rapier3D physics wrapper for:
 * - First-person player kinematic capsule movement (steps smoothly over 0.22m curbs)
 * - Static barangay architecture, street curbs, and ProcThreeTree trunk capsules
 * - Thrown rigid-body firecrackers (Bawang, Triangulo, El Diablo)
 * - Physical knockable street props (tin cans, monobloc chairs, glass launch bottles)
 */
export class PhysicsWorld {
  public readonly world: RAPIER.World;
  public readonly characterController: RAPIER.KinematicCharacterController;
  public readonly playerBody: RAPIER.RigidBody;
  public readonly playerCollider: RAPIER.Collider;

  private accumulator = 0;
  private readonly fixedDt = 1 / 60;
  private props: DynamicPropEntry[] = [];
  private nextPropId = 1;

  private playerHalfHeight = 0.55;
  private playerRadius = 0.32;
  private verticalVelocity = 0;
  private isGrounded = true;

  constructor(spawnPos = new THREE.Vector3(0, 1.6, 5)) {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });

    // Ground safety plane at y = -3.0 (below -2.0m estero canal bed)
    const safetyGround = RAPIER.ColliderDesc.cuboid(80, 0.5, 80).setTranslation(0, -3.0, 0);
    this.world.createCollider(safetyGround);

    // Kinematic player capsule
    const bodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
      spawnPos.x,
      spawnPos.y,
      spawnPos.z,
    );
    this.playerBody = this.world.createRigidBody(bodyDesc);
    const colDesc = RAPIER.ColliderDesc.capsule(this.playerHalfHeight, this.playerRadius)
      .setFriction(0.0)
      .setRestitution(0.0);
    this.playerCollider = this.world.createCollider(colDesc, this.playerBody);

    this.characterController = this.world.createCharacterController(0.03);
    this.characterController.enableAutostep(0.26, 0.18, false);
    this.characterController.enableSnapToGround(0.25);
    this.characterController.setApplyImpulsesToDynamicBodies(true);
    this.characterController.setCharacterMass(65);
  }

  public addStaticBox(
    center: THREE.Vector3,
    halfExtents: THREE.Vector3,
    rotationY = 0,
    friction = 0.75,
    restitution = 0.25,
  ): RAPIER.Collider {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotationY);
    const desc = RAPIER.ColliderDesc.cuboid(halfExtents.x, halfExtents.y, halfExtents.z)
      .setTranslation(center.x, center.y, center.z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setFriction(friction)
      .setRestitution(restitution);
    return this.world.createCollider(desc);
  }

  public addStaticCylinder(
    center: THREE.Vector3,
    halfHeight: number,
    radius: number,
  ): RAPIER.Collider {
    const desc = RAPIER.ColliderDesc.cylinder(halfHeight, radius)
      .setTranslation(center.x, center.y, center.z)
      .setFriction(0.7)
      .setRestitution(0.2);
    return this.world.createCollider(desc);
  }

  public addTreeCapsuleSegment(
    start: [number, number, number],
    end: [number, number, number],
    radius: number,
  ): void {
    const p0 = new THREE.Vector3(start[0], start[1], start[2]);
    const p1 = new THREE.Vector3(end[0], end[1], end[2]);
    const mid = p0.clone().add(p1).multiplyScalar(0.5);
    const diff = p1.clone().sub(p0);
    const len = diff.length();
    const halfHeight = Math.max(0.05, len * 0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      len > 1e-4 ? diff.normalize() : new THREE.Vector3(0, 1, 0),
    );
    const desc = RAPIER.ColliderDesc.capsule(halfHeight, Math.max(0.06, radius))
      .setTranslation(mid.x, mid.y, mid.z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setFriction(0.7);
    this.world.createCollider(desc);
  }

  /**
   * Registers a physical knockable street prop (tin can, monobloc chair, or launch bottle).
   */
  public registerDynamicProp(
    kind: DynamicPropEntry['kind'],
    mesh: THREE.Object3D,
    colliderDesc: RAPIER.ColliderDesc,
    massKg: number,
    linearDamping = 0.35,
    angularDamping = 0.45,
  ): DynamicPropEntry {
    const pos = mesh.position;
    const quat = mesh.quaternion;
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(pos.x, pos.y, pos.z)
      .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
      .setLinearDamping(linearDamping)
      .setAngularDamping(angularDamping)
      .setCcdEnabled(kind === 'can' || kind === 'bottle' || kind === 'ball');

    const body = this.world.createRigidBody(bodyDesc);
    colliderDesc.setMass(massKg);
    this.world.createCollider(colliderDesc, body);

    const entry: DynamicPropEntry = {
      id: this.nextPropId++,
      kind,
      body,
      mesh,
    };
    this.props.push(entry);
    return entry;
  }

  /**
   * Spawns a thrown firecracker rigid body with realistic spin, mass, and bounce restitution.
   */
  public createThrownCrackerBody(
    origin: THREE.Vector3,
    velocity: THREE.Vector3,
    angularVel: THREE.Vector3,
    radius: number,
    restitution: number,
    friction = 0.65,
  ): RAPIER.RigidBody {
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(origin.x, origin.y, origin.z)
      .setLinvel(velocity.x, velocity.y, velocity.z)
      .setAngvel({ x: angularVel.x, y: angularVel.y, z: angularVel.z })
      .setLinearDamping(CRACKER_DRAG)
      .setAngularDamping(0.55)
      .setCcdEnabled(true);

    const body = this.world.createRigidBody(bodyDesc);
    const colDesc = RAPIER.ColliderDesc.ball(radius)
      .setRestitution(restitution)
      .setFriction(friction)
      .setMass(0.045);
    this.world.createCollider(colDesc, body);
    return body;
  }

  public removeBody(body: RAPIER.RigidBody): void {
    if (this.world.bodies.contains(body.handle)) {
      this.world.removeRigidBody(body);
    }
  }

  /**
   * Applies a concussive radial explosion shockwave to all nearby dynamic street props
   * (launching tin cans skyward, tipping bottles, and skidding chairs and crates).
   * Distance is measured to the prop's surface, and walls shield what is behind them.
   */
  public applyExplosionImpulse(origin: THREE.Vector3, radius: number, peakSpeed: number): number {
    let hitCount = 0;

    for (const prop of this.props) {
      const centre = prop.body.worldCom();
      const dx = centre.x - origin.x;
      const dy = centre.y - origin.y;
      const dz = centre.z - origin.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > radius + 1) continue;
      const gap = this.distanceToProp(prop, origin);
      if (gap > radius) continue;

      let push = blastSpeed(peakSpeed, prop.body.mass()) * Math.pow(1 - gap / radius, 1.6);
      if (this.isShielded(origin, centre)) push *= 0.15;
      if (push < 0.05) continue;

      // Bias the push upward so cans beside a Bawang leap into the air.
      const invLen = 1 / Math.max(0.08, dist);
      const dirX = dx * invLen;
      const dirY = Math.max(0.4, dy * invLen + 0.5);
      const dirZ = dz * invLen;
      const impulse = (push * prop.body.mass()) / Math.hypot(dirX, dirY, dirZ);

      // Pushing off-centre, on the side facing the blast, makes the prop tumble as it flies.
      const size = Math.min(0.25, dist * 0.3);
      prop.body.applyImpulseAtPoint(
        { x: dirX * impulse, y: dirY * impulse, z: dirZ * impulse },
        {
          x: centre.x + (Math.random() - 0.5) * size,
          y: centre.y - size * 0.3,
          z: centre.z + (Math.random() - 0.5) * size,
        },
        true,
      );
      hitCount++;
    }

    return hitCount;
  }

  /** True when a wall, not another prop, stands between a blast and a point. */
  private isShielded(origin: THREE.Vector3, target: RAPIER.Vector): boolean {
    // Lift the start off the pavement so the ground itself never counts as cover.
    const from = { x: origin.x, y: origin.y + 0.12, z: origin.z };
    const to = { x: target.x - from.x, y: target.y - from.y, z: target.z - from.z };
    return (
      this.world.castRay(new RAPIER.Ray(from, to), 0.95, false, RAPIER.QueryFilterFlags.ONLY_FIXED) !== null
    );
  }

  /** Metres from a point to a prop's surface, or 0 inside it. */
  public distanceToProp(prop: DynamicPropEntry, point: THREE.Vector3): number {
    const hit = prop.body.collider(0).projectPoint({ x: point.x, y: point.y, z: point.z }, true);
    return hit ? Math.hypot(hit.point.x - point.x, hit.point.y - point.y, hit.point.z - point.z) : Infinity;
  }

  /** The prop whose surface is within `margin` of a point, if any. */
  public findPropTouching(point: THREE.Vector3, margin: number): DynamicPropEntry | null {
    for (const prop of this.props) {
      const c = prop.body.worldCom();
      if (Math.hypot(c.x - point.x, c.y - point.y, c.z - point.z) > margin + 1) continue;
      if (this.distanceToProp(prop, point) <= margin) return prop;
    }
    return null;
  }

  public propCentre(prop: DynamicPropEntry): THREE.Vector3 {
    const c = prop.body.worldCom();
    return new THREE.Vector3(c.x, c.y, c.z);
  }

  /**
   * Finds the prop under the crosshair. Small props get a little forgiveness, but only when nothing
   * blocks the view of them.
   */
  public findAimedProp(origin: THREE.Vector3, dir: THREE.Vector3, maxDist = 26): DynamicPropEntry | null {
    const direct = this.raycastSurface(origin, dir, maxDist);
    const directProp = direct && this.propForCollider(direct.collider);
    if (directProp) return directProp;

    let best: DynamicPropEntry | null = null;
    let bestMiss = 1;
    const toProp = new THREE.Vector3();
    for (const prop of this.props) {
      toProp.copy(this.propCentre(prop)).sub(origin);
      const along = toProp.dot(dir);
      if (along < 0.4 || along > maxDist) continue;
      const closest = origin.clone().addScaledVector(dir, along);
      const miss = this.distanceToProp(prop, closest) / (0.08 + along * 0.014);
      if (miss >= bestMiss) continue;
      const seen = this.raycastSurface(origin, toProp.clone().normalize(), maxDist);
      if (!seen || this.propForCollider(seen.collider) !== prop) continue;
      bestMiss = miss;
      best = prop;
    }
    return best;
  }

  public propForCollider(collider: RAPIER.Collider): DynamicPropEntry | null {
    const body = collider.parent();
    return body ? (this.props.find((p) => p.body.handle === body.handle) ?? null) : null;
  }

  public getProps(): readonly DynamicPropEntry[] {
    return this.props;
  }

  /**
   * Moves the player capsule horizontally + integrates gravity, then steps Rapier at 60 Hz
   * and syncs dynamic prop meshes.
   */
  public movePlayerAndStep(
    dt: number,
    horizontalDisp: THREE.Vector3,
    jumpRequested: boolean,
  ): THREE.Vector3 {
    const safeDt = Math.min(0.1, dt);

    if (this.isGrounded && jumpRequested) {
      this.verticalVelocity = 4.2;
      this.isGrounded = false;
    } else if (this.isGrounded && this.verticalVelocity < 0) {
      this.verticalVelocity = -1.5;
    } else {
      this.verticalVelocity = Math.max(-22, this.verticalVelocity - 9.81 * safeDt);
    }

    const desiredMove = {
      x: horizontalDisp.x,
      y: this.verticalVelocity * safeDt,
      z: horizontalDisp.z,
    };

    this.characterController.computeColliderMovement(
      this.playerCollider,
      desiredMove,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
    );

    const corrected = this.characterController.computedMovement();
    this.isGrounded = this.characterController.computedGrounded();

    const cur = this.playerBody.translation();
    const nextPos = {
      x: cur.x + corrected.x,
      y: cur.y + corrected.y,
      z: cur.z + corrected.z,
    };
    this.playerBody.setNextKinematicTranslation(nextPos);

    this.accumulator += safeDt;
    let subSteps = 0;
    while (this.accumulator >= this.fixedDt && subSteps < 4) {
      this.world.step();
      this.accumulator -= this.fixedDt;
      subSteps++;
    }

    // Sync physical street props to Three.js meshes
    for (let i = 0; i < this.props.length; i++) {
      const p = this.props[i];
      if (p.body.isSleeping()) continue;
      const t = p.body.translation();
      const r = p.body.rotation();
      p.mesh.position.set(t.x, t.y, t.z);
      p.mesh.quaternion.set(r.x, r.y, r.z, r.w);
    }

    return new THREE.Vector3(nextPos.x, nextPos.y, nextPos.z);
  }

  /**
   * Casts a ray against static & dynamic colliders (excluding the player capsule)
   * for accurate ground/wall placement of Fountains, Launch Bottles, and Sinturon belts.
   */
  public raycastSurface(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    maxDist: number,
  ): { point: THREE.Vector3; normal: THREE.Vector3; distance: number; collider: RAPIER.Collider } | null {
    const ray = new RAPIER.Ray(
      { x: origin.x, y: origin.y, z: origin.z },
      { x: direction.x, y: direction.y, z: direction.z },
    );
    const hit = this.world.castRayAndGetNormal(
      ray,
      maxDist,
      true,
      undefined,
      undefined,
      this.playerCollider,
    );
    if (!hit) return null;
    const pt = ray.pointAt(hit.timeOfImpact);
    return {
      point: new THREE.Vector3(pt.x, pt.y, pt.z),
      normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z),
      distance: hit.timeOfImpact,
      collider: hit.collider,
    };
  }
}
