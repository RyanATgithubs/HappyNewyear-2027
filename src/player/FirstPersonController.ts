import * as THREE from 'three';
import type { PhysicsWorld } from '../physics/PhysicsWorld';

/**
 * First-person barangay street movement & camera controller:
 * - WASD walk, Shift jog, Space hop, C crouch (for placing Fountains / Bote / Sinturon close up)
 * - Pointer Lock raw mouse look (suppressed cleanly while Radial Wheel is held open)
 * - 3-DOF rotational blast trauma shake (never clips camera through narrow alley walls!)
 */
export class FirstPersonController {
  public yaw = 0;
  public pitch = -0.05;
  public sensitivity = 1.0;
  public isPointerLocked = false;
  public suppressLook = false;

  private keys = new Set<string>();
  private jumpQueued = false;
  private isCrouching = false;
  private eyeOffsetCurrent = 0.72;
  private walkBobTime = 0;
  private shakeTrauma = 0;
  private shakeClock = 0;

  private readonly canvas: HTMLCanvasElement;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly moveVec = new THREE.Vector3();

  /** Smoothed screen-space mouse velocity used by Luces sparkler hand-waving! */
  public readonly handSwayOffset = new THREE.Vector2(0, 0);
  private readonly handSwayTarget = new THREE.Vector2(0, 0);

  constructor(canvas: HTMLCanvasElement, camera: THREE.PerspectiveCamera) {
    this.canvas = canvas;
    this.camera = camera;

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
  }

  public async lockPointer(): Promise<void> {
    if (document.pointerLockElement === this.canvas) return;
    try {
      await (
        this.canvas as HTMLCanvasElement & {
          requestPointerLock(opts?: { unadjustedMovement?: boolean }): Promise<void>;
        }
      ).requestPointerLock({ unadjustedMovement: true });
    } catch {
      try {
        this.canvas.requestPointerLock();
      } catch {}
    }
  }

  public addCameraTrauma(amount: number): void {
    this.shakeTrauma = Math.min(1.0, this.shakeTrauma + amount);
  }

  public isCrouched(): boolean {
    return this.isCrouching;
  }

  public update(dt: number, physics: PhysicsWorld): void {
    let forward = 0;
    let strafe = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) forward += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) forward -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) strafe += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) strafe -= 1;

    this.isCrouching = this.keys.has('KeyC') || this.keys.has('ControlLeft');
    const isJogging =
      !this.isCrouching && (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'));

    const speed = this.isCrouching ? 2.1 : isJogging ? 5.8 : 3.85;

    this.moveVec.set(0, 0, 0);
    if (forward !== 0 || strafe !== 0) {
      const len = Math.hypot(forward, strafe);
      const nf = forward / len;
      const ns = strafe / len;
      const sinY = Math.sin(this.yaw);
      const cosY = Math.cos(this.yaw);

      this.moveVec.x = (-sinY * nf + cosY * ns) * speed * dt;
      this.moveVec.z = (-cosY * nf - sinY * ns) * speed * dt;
      this.walkBobTime += dt * (isJogging ? 12.5 : 8.5);
    } else {
      this.walkBobTime += dt * 1.6;
    }

    const bodyPos = physics.movePlayerAndStep(dt, this.moveVec, this.jumpQueued);
    this.jumpQueued = false;

    const targetEye = this.isCrouching ? 0.34 : 0.72;
    this.eyeOffsetCurrent += (targetEye - this.eyeOffsetCurrent) * Math.min(1, dt * 12);

    const moving = forward !== 0 || strafe !== 0;
    const bobAmp = moving ? (isJogging ? 0.032 : 0.018) : 0.004;
    const bobY = Math.sin(this.walkBobTime) * bobAmp;

    this.camera.position.set(bodyPos.x, bodyPos.y + this.eyeOffsetCurrent + bobY, bodyPos.z);

    // 3-DOF rotational blast trauma shake
    this.shakeClock += dt * 36;
    this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 2.6);
    const shakeAmt = this.shakeTrauma * this.shakeTrauma;
    const kickPitch =
      (Math.sin(this.shakeClock * 1.3) * 0.6 + Math.cos(this.shakeClock * 2.7) * 0.4) *
      shakeAmt *
      0.065;
    const kickYaw =
      Math.sin(this.shakeClock * 1.9 + 1.2) * shakeAmt * 0.05;
    const kickRoll =
      Math.cos(this.shakeClock * 2.3 + 0.5) * shakeAmt * 0.045;

    this.euler.set(this.pitch + kickPitch, this.yaw + kickYaw, kickRoll, 'YXZ');
    this.camera.quaternion.setFromEuler(this.euler);

    // Smoothly spring hand-sway back toward neutral unless actively waving
    this.handSwayTarget.multiplyScalar(Math.pow(0.08, dt));
    this.handSwayOffset.lerp(this.handSwayTarget, Math.min(1, dt * 16));
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    this.keys.add(e.code);
    if (e.code === 'Space' && this.isPointerLocked) {
      this.jumpQueued = true;
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.isPointerLocked || this.suppressLook) return;
    const scale = 0.0021 * this.sensitivity;
    this.yaw -= e.movementX * scale;
    this.pitch = Math.max(-1.46, Math.min(1.48, this.pitch - e.movementY * scale));

    // Feed mouse velocity into hand-sway target (lets player draw shapes in the air with Luces!)
    this.handSwayTarget.x = Math.max(-0.32, Math.min(0.32, this.handSwayTarget.x + e.movementX * 0.0014));
    this.handSwayTarget.y = Math.max(-0.26, Math.min(0.26, this.handSwayTarget.y - e.movementY * 0.0014));
  };

  private onPointerLockChange = (): void => {
    this.isPointerLocked = document.pointerLockElement === this.canvas;
    if (!this.isPointerLocked) {
      this.keys.clear();
    }
  };

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
  }
}
