import * as THREE from 'three';
import type { FirstPersonController } from '../player/FirstPersonController';
import type { DynamicPropEntry, PhysicsWorld, PropKind } from '../physics/PhysicsWorld';
import { solveThrow } from '../physics/ThrowMath';
import type { SpecificFirecrackerId } from '../ui/RadialWheelHud';
import type { LoadingAndSettingsHud } from '../ui/LoadingAndSettingsHud';
import type { PyroVfxManager } from '../vfx/PyroVfxManager';
import type { SoundEngine } from '../audio/SoundEngine';
import { KatolIgniterView } from './KatolIgniterView';
import { LucesItem } from './items/LucesItem';
import { FountainSystem } from './items/FountainItem';
import { ThrowablesSystem, type ThrowableCrackerKind } from './items/ThrowablesItem';
import { RocketsSystem } from './items/RocketsItem';
import { SinturonSystem } from './items/SinturonItem';

const PROP_NAMES: Record<PropKind, string> = {
  can: 'Lata',
  chair: 'Monobloc',
  bottle: 'Bote',
  crate: 'Crate',
  drum: 'Drum',
  tire: 'Gulong',
  ball: 'Bola',
};

/**
 * Coordinates the left-hand Katol igniter, right-hand equipped Filipino firecracker viewmodels,
 * cooking/aiming/throwing, bottle slotting, belt unrolling, and context prompts.
 */
export class FirecrackerController {
  public readonly katol: KatolIgniterView;
  public readonly luces: LucesItem;
  public readonly fountains: FountainSystem;
  public readonly throwables: ThrowablesSystem;
  public readonly rockets: RocketsSystem;
  public readonly sinturon: SinturonSystem;

  private readonly rightHandRoot = new THREE.Group();
  private readonly viewMeshes: Record<string, THREE.Object3D>;
  private equippedId: SpecificFirecrackerId = 'kwitis';
  private equipSwapAnim = 0;

  // Cooking state for Bawang / Triangulo / El Diablo
  private isCooking = false;
  private cookFuseRemaining = 0;
  private cookHoldDuration = 0;
  private cookHissId = -1;

  // Drag-unrolling state for Sinturon ni Hudas
  private isDraggingBelt = false;
  private beltWaypoints: THREE.Vector3[] = [];

  private isRmbHeld = false;
  private readonly rayOrigin = new THREE.Vector3();
  private readonly rayDir = new THREE.Vector3();
  private readonly tempHandPos = new THREE.Vector3();

  private readonly camera: THREE.PerspectiveCamera;
  private readonly fps: FirstPersonController;
  private readonly physics: PhysicsWorld;
  private readonly vfx: PyroVfxManager;
  private readonly sound: SoundEngine;
  private readonly hud: LoadingAndSettingsHud;

  constructor(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    fps: FirstPersonController,
    physics: PhysicsWorld,
    vfx: PyroVfxManager,
    sound: SoundEngine,
    hud: LoadingAndSettingsHud,
  ) {
    this.camera = camera;
    this.fps = fps;
    this.physics = physics;
    this.vfx = vfx;
    this.sound = sound;
    this.hud = hud;

    this.katol = new KatolIgniterView(camera);
    this.luces = new LucesItem();
    this.fountains = new FountainSystem(scene);
    this.throwables = new ThrowablesSystem(scene);
    this.rockets = new RocketsSystem(scene);
    this.sinturon = new SinturonSystem(scene);

    camera.add(this.rightHandRoot);

    this.viewMeshes = {
      kwitis: this.rockets.createRocketMesh('kwitis'),
      baby_rocket: this.rockets.createRocketMesh('baby_rocket'),
      el_diablo: this.throwables.createCrackerMesh('el_diablo'),
      bawang: this.throwables.createCrackerMesh('bawang'),
      small_triangulo: this.throwables.createCrackerMesh('small_triangulo'),
      sinturon: this.sinturon.viewMesh,
      fountain: this.fountains.viewMesh,
      luces: this.luces.group,
    };

    for (const [key, obj] of Object.entries(this.viewMeshes)) {
      if (key !== 'luces') {
        this.rightHandRoot.add(obj);
      }
      obj.visible = false;
    }
    camera.add(this.luces.group);

    this.equip('kwitis');

    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  public equip(id: SpecificFirecrackerId): void {
    // Cancel active cook safely if switching slots
    this.isCooking = false;
    this.isDraggingBelt = false;

    const wasLuces = this.equippedId.startsWith('luces_');
    const isNowLuces = id.startsWith('luces_');
    if (wasLuces && !isNowLuces) {
      this.luces.stopAudio(this.sound);
    }

    this.equippedId = id;
    this.equipSwapAnim = 1.0;

    for (const obj of Object.values(this.viewMeshes)) {
      obj.visible = false;
    }

    if (isNowLuces) {
      this.luces.setVariant(id);
      this.luces.group.visible = true;
    } else {
      const vm = this.viewMeshes[id];
      if (vm) vm.visible = true;
    }
  }

  public getEquippedId(): SpecificFirecrackerId {
    return this.equippedId;
  }

  /**
   * Programmatic trigger hook used by automated smoke tests (and demo triggers)
   * to fire the currently equipped item cleanly.
   */
  public triggerPrimaryActionForTest(): void {
    this.handlePrimaryDown();
    this.handlePrimaryUp();
  }

  public update(dt: number, elapsed: number, wheelOpen: boolean): void {
    this.equipSwapAnim = Math.max(0, this.equipSwapAnim - dt * 6.0);

    // Update camera forward ray
    this.rayOrigin.copy(this.camera.position);
    this.rayDir.set(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();

    // Right-hand viewmodel pose (for non-Luces items)
    const dip = this.equipSwapAnim * 0.14;
    const cookPull = this.isCooking ? 0.05 : 0;
    this.rightHandRoot.position.set(
      0.23 + this.fps.handSwayOffset.x * 0.25,
      -0.23 - dip + cookPull + Math.sin(elapsed * 2.2) * 0.004,
      -0.43 - cookPull * 0.5,
    );
    this.rightHandRoot.rotation.set(0.12 + cookPull * 2.2, -0.22, 0.08);

    // Update handheld Luces sparkler if equipped
    let lucesOverridesSlot0 = false;
    if (this.equippedId.startsWith('luces_')) {
      lucesOverridesSlot0 = this.luces.update(
        dt,
        elapsed,
        this.fps.handSwayOffset,
        this.isRmbHeld && !wheelOpen,
        this.vfx,
        this.sound,
      );
    }

    // Update active cooking fuse in player's right hand!
    if (this.isCooking) {
      this.cookHoldDuration += dt;
      this.cookFuseRemaining -= dt;
      this.rightHandRoot.getWorldPosition(this.tempHandPos);
      this.tempHandPos.y += 0.04;

      if (Math.random() < 0.85) {
        this.vfx.emitFuseSparks(this.tempHandPos, new THREE.Vector3(0, 1, 0), 3, 0);
      }

      if (this.cookHissId === -1) this.cookHissId = this.sound.startPyroSizzleLoop(this.tempHandPos, 'fuse');
      this.sound.updatePyroSizzleLoop(this.cookHissId, this.tempHandPos, 1 + Math.max(0, 1 - this.cookFuseRemaining) * 0.8);

      // Funny safety panic fumble if player holds a lit Bawang/Triangulo past its fuse limit!
      if (this.cookFuseRemaining <= 0.16) {
        this.releaseCookedThrowable(true);
      }
    }
    if (!this.isCooking && this.cookHissId !== -1) {
      this.sound.stopPyroSizzleLoop(this.cookHissId);
      this.cookHissId = -1;
    }

    // Update Sinturon ground drag path while holding LMB
    if (this.isDraggingBelt) {
      const hit = this.physics.raycastSurface(this.rayOrigin, this.rayDir, 4.2);
      if (hit && hit.normal.y > 0.65) {
        const lastPt = this.beltWaypoints[this.beltWaypoints.length - 1];
        if (!lastPt || lastPt.distanceTo(hit.point) > 0.35) {
          if (this.beltWaypoints.length < 12) {
            this.beltWaypoints.push(hit.point.clone().add(new THREE.Vector3(0, 0.01, 0)));
          }
        }
      }
    }

    // Update left-hand Katol igniter
    this.katol.update(dt, elapsed, this.vfx, lucesOverridesSlot0);

    // Update all live placed/thrown pyrotechnics in the barangay street
    this.fountains.update(dt, elapsed, this.vfx, this.sound);
    this.throwables.update(dt, this.camera.position, this.physics, this.vfx, this.sound);
    this.rockets.update(dt, elapsed, this.camera.position, this.physics, this.vfx, this.sound);
    this.sinturon.update(dt, this.camera.position, this.physics, this.vfx, this.sound);

    // Context interaction prompt when looking at an unlit fuse or glass launch bottle!
    this.updateContextPrompt(wheelOpen);
  }

  private updateContextPrompt(wheelOpen: boolean): void {
    if (wheelOpen || !this.fps.isPointerLocked) {
      this.hud.setContextPrompt(null);
      this.hud.setCrosshairState('idle');
      return;
    }

    const aimed = this.canAimAtProps() ? this.findAimedProp() : null;
    if (this.isCooking) {
      this.hud.setContextPrompt(aimed ? `Release · Throw at ${PROP_NAMES[aimed.kind]}` : null);
      this.hud.setCrosshairState(aimed ? 'active' : 'cooking');
      return;
    }

    const unlitFountain = this.fountains.findNearestUnlit(this.rayOrigin, this.rayDir);
    if (unlitFountain) {
      this.hud.setContextPrompt('LMB · Ignite Fountain');
      this.hud.setCrosshairState('active');
      return;
    }

    const unlitCracker = this.throwables.findNearestUnlit(this.rayOrigin, this.rayDir);
    if (unlitCracker) {
      this.hud.setContextPrompt('LMB · Light Fuse');
      this.hud.setCrosshairState('active');
      return;
    }

    const bottle = this.rockets.findNearestBottle(this.rayOrigin, this.rayDir);
    if (bottle) {
      if (bottle.slottedRocket && bottle.slottedRocket.state === 'slotted_unlit') {
        this.hud.setContextPrompt('LMB · Launch Rocket');
        this.hud.setCrosshairState('active');
        return;
      }
      if (this.equippedId === 'kwitis' || this.equippedId === 'baby_rocket') {
        this.hud.setContextPrompt('LMB · Light in Bote  ·  RMB · Slot');
        this.hud.setCrosshairState('active');
        return;
      }
    }

    if (aimed) {
      const verb = this.isRocketEquipped() ? 'LMB · Fire at' : 'Hold LMB · Throw at';
      this.hud.setContextPrompt(`${verb} ${PROP_NAMES[aimed.kind]}`);
      this.hud.setCrosshairState('active');
      return;
    }

    this.hud.setContextPrompt(null);
    this.hud.setCrosshairState('idle');
  }

  private isRocketEquipped(): boolean {
    return this.equippedId === 'kwitis' || this.equippedId === 'baby_rocket';
  }

  private canAimAtProps(): boolean {
    return (
      this.isRocketEquipped() ||
      this.equippedId === 'bawang' ||
      this.equippedId === 'small_triangulo' ||
      this.equippedId === 'el_diablo'
    );
  }

  private findAimedProp(): DynamicPropEntry | null {
    return this.physics.findAimedProp(this.rayOrigin, this.rayDir);
  }

  private onMouseDown = (e: MouseEvent): void => {
    if (!this.fps.isPointerLocked || this.fps.suppressLook) return;
    if (e.button === 0) {
      this.handlePrimaryDown();
    } else if (e.button === 2) {
      this.isRmbHeld = true;
      this.handleSecondaryDown();
    }
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.handlePrimaryUp();
    } else if (e.button === 2) {
      this.isRmbHeld = false;
    }
  };

  private handlePrimaryDown(): void {
    // 1. Check if player is touching their Katol to an already-placed unlit fuse or bottle!
    const unlitFountain = this.fountains.findNearestUnlit(this.rayOrigin, this.rayDir);
    if (unlitFountain) {
      this.katol.triggerTouchFuse();
      this.fountains.ignitePlaced(unlitFountain, this.vfx, this.sound);
      return;
    }

    const unlitCracker = this.throwables.findNearestUnlit(this.rayOrigin, this.rayDir);
    if (unlitCracker) {
      this.katol.triggerTouchFuse();
      this.throwables.ignitePlaced(unlitCracker, this.vfx, this.sound);
      return;
    }

    const bottle = this.rockets.findNearestBottle(this.rayOrigin, this.rayDir);
    if (bottle && bottle.slottedRocket && bottle.slottedRocket.state === 'slotted_unlit') {
      this.katol.triggerTouchFuse();
      this.rockets.igniteRocket(bottle.slottedRocket, this.vfx, this.sound);
      return;
    }

    // 2. Otherwise act on currently equipped firecracker
    if (this.equippedId.startsWith('luces_')) {
      this.katol.triggerTouchFuse();
      this.luces.igniteOrReplace(this.sound);
      return;
    }

    if (this.equippedId === 'fountain') {
      const groundPos = this.resolvePlacementPoint(3.4);
      this.katol.triggerTouchFuse();
      this.fountains.placeFountain(groundPos, true, this.vfx, this.sound);
      return;
    }

    if (
      this.equippedId === 'bawang' ||
      this.equippedId === 'small_triangulo' ||
      this.equippedId === 'el_diablo'
    ) {
      this.katol.triggerTouchFuse();
      this.isCooking = true;
      this.cookHoldDuration = 0;
      this.cookFuseRemaining = this.throwables.defaultFuseTime(this.equippedId);
      this.rightHandRoot.getWorldPosition(this.tempHandPos);
      this.sound.playFuseIgnite(this.tempHandPos);
      return;
    }

    if (this.equippedId === 'kwitis' || this.equippedId === 'baby_rocket') {
      this.katol.triggerTouchFuse();
      if (bottle) {
        this.rockets.slotRocketIntoBottle(
          bottle,
          this.equippedId,
          this.rayDir,
          true,
          this.vfx,
          this.sound,
        );
      } else {
        const launchOrigin = this.camera.position
          .clone()
          .addScaledVector(this.rayDir, 0.55)
          .add(new THREE.Vector3(0, -0.1, 0));
        this.rockets.handLaunch(
          this.equippedId,
          launchOrigin,
          this.rayDir,
          this.vfx,
          this.sound,
          this.findAimedProp(),
        );
      }
      return;
    }

    if (this.equippedId === 'sinturon') {
      const startPt = this.resolvePlacementPoint(3.6);
      this.isDraggingBelt = true;
      this.beltWaypoints = [startPt.clone().add(new THREE.Vector3(0, 0.01, 0))];
    }
  }

  private handlePrimaryUp(): void {
    if (this.isCooking) {
      this.releaseCookedThrowable(false);
    }

    if (this.isDraggingBelt) {
      this.isDraggingBelt = false;
      this.katol.triggerTouchFuse();

      // If player clicked quickly without dragging, lay a classic 2.4m S-curve belt across the street!
      if (this.beltWaypoints.length < 3) {
        const base = this.beltWaypoints[0] ?? this.resolvePlacementPoint(3.2);
        const flatFwd = new THREE.Vector3(this.rayDir.x, 0, this.rayDir.z).normalize();
        if (flatFwd.lengthSq() < 0.1) flatFwd.set(0, 0, -1);
        const right = new THREE.Vector3(-flatFwd.z, 0, flatFwd.x);

        this.beltWaypoints = [
          base.clone(),
          base.clone().addScaledVector(flatFwd, 0.65).addScaledVector(right, 0.28),
          base.clone().addScaledVector(flatFwd, 1.35).addScaledVector(right, -0.28),
          base.clone().addScaledVector(flatFwd, 2.05).addScaledVector(right, 0.22),
          base.clone().addScaledVector(flatFwd, 2.65),
        ];
      }

      this.sinturon.deployBelt(this.beltWaypoints, false, this.vfx, this.sound);
      this.beltWaypoints = [];
    }
  }

  private handleSecondaryDown(): void {
    if (this.equippedId.startsWith('luces_')) {
      // Holding RMB spins pinwheel (handled in update)
      if (!this.luces.isActivelyBurning()) {
        this.katol.triggerTouchFuse();
        this.luces.igniteOrReplace(this.sound);
      }
      return;
    }

    if (this.equippedId === 'fountain') {
      // Place unlit so player can arrange a multi-fountain midnight show!
      const pos = this.resolvePlacementPoint(3.4);
      this.fountains.placeFountain(pos, false, this.vfx, this.sound);
      this.sound.playUiTick();
      return;
    }

    if (
      this.equippedId === 'bawang' ||
      this.equippedId === 'small_triangulo' ||
      this.equippedId === 'el_diablo'
    ) {
      const pos = this.resolvePlacementPoint(2.8);
      this.throwables.placeUnlitOnGround(this.equippedId, pos);
      this.sound.playUiTick();
      return;
    }

    if (this.equippedId === 'kwitis' || this.equippedId === 'baby_rocket') {
      const bottle = this.rockets.findNearestBottle(this.rayOrigin, this.rayDir);
      if (bottle) {
        this.rockets.slotRocketIntoBottle(
          bottle,
          this.equippedId,
          this.rayDir,
          false,
          this.vfx,
          this.sound,
        );
      } else {
        const pos = this.resolvePlacementPoint(3.0);
        const newBottle = this.rockets.spawnGlassBottle(pos, this.physics);
        this.rockets.slotRocketIntoBottle(
          newBottle,
          this.equippedId,
          this.rayDir,
          false,
          this.vfx,
          this.sound,
        );
      }
      return;
    }

    if (this.equippedId === 'sinturon') {
      // Hang Sinturon vertically from wall, post, or tree!
      const hit = this.physics.raycastSurface(this.rayOrigin, this.rayDir, 3.8);
      const topAnchor = hit
        ? hit.point.clone().addScaledVector(hit.normal, 0.06)
        : this.camera.position.clone().addScaledVector(this.rayDir, 2.0);
      topAnchor.y = Math.max(1.75, topAnchor.y);

      const pts = [
        topAnchor.clone(),
        topAnchor.clone().add(new THREE.Vector3(0.03, -0.42, 0.02)),
        topAnchor.clone().add(new THREE.Vector3(-0.03, -0.86, -0.02)),
        topAnchor.clone().add(new THREE.Vector3(0.02, -1.32, 0.01)),
        topAnchor.clone().add(new THREE.Vector3(0, -1.68, 0)),
      ];
      this.katol.triggerTouchFuse();
      this.sinturon.deployBelt(pts, true, this.vfx, this.sound);
    }
  }

  private releaseCookedThrowable(panicFumble: boolean): void {
    this.isCooking = false;
    const kind = this.equippedId as ThrowableCrackerKind;
    const spawnOrigin = this.camera.position
      .clone()
      .addScaledVector(this.rayDir, 0.45)
      .add(new THREE.Vector3(0.1, -0.08, 0));

    const charge = Math.min(1, this.cookHoldDuration / 0.75);
    const spd = 8.5 + charge * 6.5;
    const target = panicFumble ? null : this.resolveThrowTarget();
    let flightTime = Infinity;
    let throwVel: THREE.Vector3;
    if (target) {
      // Land exactly on what the crosshair points at. A longer hold gives a flatter, faster throw.
      flightTime = Math.max(0.16, spawnOrigin.distanceTo(target) / spd);
      throwVel = solveThrow(spawnOrigin, target, flightTime);
    } else if (panicFumble) {
      throwVel = this.rayDir.clone().multiplyScalar(1.6).add(new THREE.Vector3(0, 0.8, 0));
    } else {
      throwVel = this.rayDir.clone().multiplyScalar(spd).add(new THREE.Vector3(0, 2.1 + charge * 1.4, 0));
    }

    this.throwables.spawnThrown(
      kind,
      spawnOrigin,
      throwVel,
      Math.max(0.18, this.cookFuseRemaining),
      this.physics,
      this.vfx,
      flightTime,
    );
  }

  /** Prop under the crosshair, otherwise the surface it points at. Null when aiming at open sky. */
  private resolveThrowTarget(): THREE.Vector3 | null {
    const prop = this.findAimedProp();
    if (prop) return this.physics.propCentre(prop);
    const hit = this.physics.raycastSurface(this.rayOrigin, this.rayDir, 26);
    return hit ? hit.point.addScaledVector(hit.normal, 0.03) : null;
  }

  private resolvePlacementPoint(maxDist: number): THREE.Vector3 {
    const hit = this.physics.raycastSurface(this.rayOrigin, this.rayDir, maxDist);
    if (hit && hit.normal.y > 0.5) {
      return hit.point.clone();
    }
    // Fallback: project onto y = 0 street surface ~1.8m ahead of player
    const flat = new THREE.Vector3(this.rayDir.x, 0, this.rayDir.z).normalize();
    return new THREE.Vector3(
      this.camera.position.x + flat.x * 1.85,
      0,
      this.camera.position.z + flat.z * 1.85,
    );
  }
}
