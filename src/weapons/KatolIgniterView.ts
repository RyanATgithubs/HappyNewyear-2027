import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PyroVfxManager } from '../vfx/PyroVfxManager';
import { createEmberMaterial, createFlameMaterial } from './IgniterShaders';

/**
 * First-person left-hand igniter viewmodel:
 * - Default: Authentic smoldering green Filipino mosquito coil ("Katol") arc on a small wooden clip
 * - Press [F]: Toggle to a translucent blue disposable piezo lighter
 * Continuously feeds Pyro Light Slot 0 (unless overridden by a brighter lit Luces sparkler in right hand).
 */
export class KatolIgniterView {
  public readonly root = new THREE.Group();
  public mode: 'katol' | 'lighter' = 'katol';

  private readonly katolGroup = new THREE.Group();
  private readonly lighterGroup = new THREE.Group();
  private readonly emberMesh: THREE.Mesh;
  private readonly flameMesh: THREE.Mesh;
  private readonly emberWorldPos = new THREE.Vector3();

  private readonly camera: THREE.Camera;
  private readonly forward = new THREE.Vector3();
  private readonly prevForward = new THREE.Vector3();
  private bend = 0;
  private touchAnim = 0;
  private smokeTimer = 0;
  private readonly emberColor = new THREE.Color(1.0, 0.36, 0.08);
  private readonly lighterColor = new THREE.Color(1.0, 0.64, 0.22);

  constructor(camera: THREE.Camera) {
    this.camera = camera;
    // Attach viewmodel hierarchy to FPS camera
    camera.add(this.root);

    // 1. Build Curved Green Katol Arc + Glowing Orange Ember Tip
    const curvePts: THREE.Vector3[] = [];
    for (let i = 0; i <= 22; i++) {
      const t = i / 22;
      const angle = t * Math.PI * 1.18;
      const r = 0.055 + t * 0.042;
      curvePts.push(new THREE.Vector3(Math.cos(angle) * r - 0.04, Math.sin(angle) * r, -t * 0.02));
    }
    const coilCurve = new THREE.CatmullRomCurve3(curvePts);
    // Pressed green incense: slightly flattened, speckled, and scorched to ash near the ember.
    const coilGeo = new THREE.TubeGeometry(coilCurve, 64, 0.005, 10, false);
    const coilMat = new THREE.MeshStandardMaterial({ color: 0x3a6b3c, roughness: 0.95 });
    coilMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vCoil;\nvarying float vBurn;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCoil = position;\nvBurn = uv.x;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vCoil;\nvarying float vBurn;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          vec3 cell = floor(vCoil * 900.0);
          float grain = fract(sin(dot(cell, vec3(12.9, 78.2, 37.7))) * 43758.5);
          diffuseColor.rgb *= 0.72 + 0.5 * grain;
          float ash = smoothstep(0.93, 0.965, vBurn + (grain - 0.5) * 0.02);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.29, 0.27) * (0.6 + grain * 0.6), ash);`,
        );
    };
    this.katolGroup.add(new THREE.Mesh(coilGeo, coilMat));

    // The bamboo stick ("patpat") is built from the coil's own end point, so the two always meet:
    // it overlaps the coil by a centimetre and a wire twist binds the joint.
    const joint = curvePts[0];
    const stickTop = joint.clone().add(new THREE.Vector3(0.0015, 0.013, 0.004));
    const stickEnd = joint.clone().add(new THREE.Vector3(-0.03, -0.19, 0.012));
    const stickAxis = stickTop.clone().sub(stickEnd);
    const stickMat = new THREE.MeshStandardMaterial({ color: 0xa5824c, roughness: 0.85 });
    const alongStick = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      stickAxis.clone().normalize(),
    );
    const stickMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.0034, 0.0042, stickAxis.length(), 8), stickMat);
    stickMesh.position.copy(stickEnd).addScaledVector(stickAxis, 0.5);
    stickMesh.quaternion.copy(alongStick);
    this.katolGroup.add(stickMesh);

    const wire = mergeGeometries(
      [-0.002, 0.0022, 0.0064].map((y) =>
        new THREE.TorusGeometry(0.0062, 0.0011, 6, 16).rotateX(Math.PI / 2).translate(0, y, 0),
      ),
    );
    const wireMesh = new THREE.Mesh(
      wire,
      new THREE.MeshStandardMaterial({ color: 0x8d9299, roughness: 0.4, metalness: 0.8 }),
    );
    wireMesh.position.copy(joint).add(new THREE.Vector3(0.0003, 0.002, 0.002));
    wireMesh.quaternion.copy(alongStick);
    this.katolGroup.add(wireMesh);

    // Porous charcoal-ash cap with incandescent cracks underneath, turned to follow the coil
    const tipPos = curvePts[curvePts.length - 1];
    const emberGeo = new THREE.CapsuleGeometry(0.0054, 0.005, 4, 14);
    this.emberMesh = new THREE.Mesh(emberGeo, createEmberMaterial());
    this.emberMesh.position.copy(tipPos);
    this.emberMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), coilCurve.getTangentAt(1));
    this.katolGroup.add(this.emberMesh);

    this.root.add(this.katolGroup);

    // 2. Build Translucent Blue Disposable Lighter Alternative ([F] key)
    const bodyGeo = new THREE.BoxGeometry(0.024, 0.075, 0.014);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x1565c0,
      roughness: 0.25,
      metalness: 0.1,
    });
    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    bodyMesh.position.set(0, -0.02, 0);
    this.lighterGroup.add(bodyMesh);

    const hoodGeo = new THREE.BoxGeometry(0.022, 0.018, 0.013);
    const hoodMat = new THREE.MeshStandardMaterial({
      color: 0xcfd8dc,
      roughness: 0.3,
      metalness: 0.85,
    });
    const hoodMesh = new THREE.Mesh(hoodGeo, hoodMat);
    hoodMesh.position.set(0, 0.026, 0);
    this.lighterGroup.add(hoodMesh);

    // Two crossed planes carry the layered flame shader.
    const planeA = new THREE.PlaneGeometry(0.018, 0.042, 1, 10);
    const planeB = planeA.clone().rotateY(Math.PI / 2);
    const flameGeo = mergeGeometries([planeA, planeB]);
    this.flameMesh = new THREE.Mesh(flameGeo, createFlameMaterial());
    this.flameMesh.position.set(0, 0.054, 0);
    this.flameMesh.renderOrder = 12;
    this.lighterGroup.add(this.flameMesh);

    this.lighterGroup.visible = false;
    this.root.add(this.lighterGroup);

    window.addEventListener('keydown', this.onKeyDown);
  }

  public triggerTouchFuse(): void {
    this.touchAnim = 1.0;
  }

  public getTipWorldPosition(out = new THREE.Vector3()): THREE.Vector3 {
    const activeTip = this.mode === 'katol' ? this.emberMesh : this.flameMesh;
    activeTip.getWorldPosition(out);
    return out;
  }

  public update(
    dt: number,
    elapsed: number,
    vfx: PyroVfxManager,
    overrideHandheldLight: boolean,
  ): void {
    this.touchAnim = Math.max(0, this.touchAnim - dt * 4.5);
    const reach = Math.sin(this.touchAnim * Math.PI);

    // Subtle breathing idle + reach-across motion toward right-hand fuse when lighting!
    const idleX = Math.sin(elapsed * 1.9) * 0.004;
    const idleY = Math.cos(elapsed * 2.3) * 0.004;

    this.root.position.set(
      -0.23 + reach * 0.24 + idleX,
      -0.19 + reach * 0.04 + idleY,
      -0.38 - reach * 0.03,
    );
    this.root.rotation.set(0.18 - reach * 0.2, 0.35 - reach * 0.45, -0.12 - reach * 0.3);

    this.getTipWorldPosition(this.emberWorldPos);

    if (this.mode === 'katol') {
      const pulse = 0.85 + 0.25 * Math.sin(elapsed * 7.5) + reach * 0.8;
      const ember = (this.emberMesh.material as THREE.ShaderMaterial).uniforms;
      ember.uTime.value = elapsed;
      ember.uPulse.value = pulse;

      // Thin lazy thread of smoke: many tiny overlapping puffs read as one curling strand.
      this.smokeTimer += dt;
      while (this.smokeTimer >= 0.045) {
        this.smokeTimer -= 0.045;
        vfx.smoke.spawn({
          x: this.emberWorldPos.x,
          y: this.emberWorldPos.y + 0.006,
          z: this.emberWorldPos.z,
          vx: Math.sin(elapsed * 2.6) * 0.018,
          vy: 0.15 + Math.sin(elapsed * 1.7) * 0.02,
          vz: Math.cos(elapsed * 2.1) * 0.018,
          startSize: 0.003,
          endSize: 0.02,
          life: 1.5,
          opacity: 0.045,
          tintGray: 0.9,
          drag: 0.4,
          turbulence: 0.1,
        });
      }

      if (!overrideHandheldLight) {
        vfx.lightPool.setHandheldLight(this.emberWorldPos, this.emberColor, 0.75 * pulse, 1.8);
      }
    } else {
      const flicker = 0.88 + Math.random() * 0.24;
      this.flameMesh.scale.set(1, 0.94 + flicker * 0.08, 1);
      // The flame lags behind the camera: bend it against the turn direction.
      this.camera.getWorldDirection(this.forward);
      const turn = this.forward.z * this.prevForward.x - this.forward.x * this.prevForward.z;
      this.prevForward.copy(this.forward);
      this.bend += (THREE.MathUtils.clamp(turn * 14, -1, 1) - this.bend) * Math.min(1, dt * 8);
      const flame = (this.flameMesh.material as THREE.ShaderMaterial).uniforms;
      flame.uTime.value = elapsed;
      flame.uBend.value = this.bend;
      if (!overrideHandheldLight) {
        vfx.lightPool.setHandheldLight(this.emberWorldPos, this.lighterColor, 1.65 * flicker, 3.2);
      }
    }
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'KeyF' && !e.repeat) {
      this.mode = this.mode === 'katol' ? 'lighter' : 'katol';
      this.katolGroup.visible = this.mode === 'katol';
      this.lighterGroup.visible = this.mode === 'lighter';
    }
  };

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
  }
}
