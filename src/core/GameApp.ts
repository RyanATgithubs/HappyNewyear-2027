import * as THREE from 'three';
import {
  detectInitialTier,
  FrameTimeGovernor,
  GRAPHICS_TIERS,
  type GraphicsTierConfig,
  type GraphicsTierId,
  type GraphicsTierPreference,
} from '../config/GraphicsTier';
import { PyroLightPool } from '../rendering/PyroLightPool';
import { RendererPipeline } from '../rendering/RendererPipeline';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { FirstPersonController } from '../player/FirstPersonController';
import { RadialWheelHud, type SpecificFirecrackerId } from '../ui/RadialWheelHud';
import { LoadingAndSettingsHud } from '../ui/LoadingAndSettingsHud';
import { PyroVfxManager } from '../vfx/PyroVfxManager';
import { loadFxTextures } from '../vfx/FxTextures';
import { applyPyroAtlas } from '../weapons/PyroAtlas';
import { SoundEngine } from '../audio/SoundEngine';
import { FirecrackerController } from '../weapons/FirecrackerController';
import { loadBarangayMaterials, type BarangayMaterialPalette } from '../world/BarangayMaterials';
import { buildBarangayEnvironment, type BarangayBuildResult } from '../world/BarangayBuilder';
import { BarangayFlora } from '../world/BarangayFlora';

export class GameApp {
  public readonly canvas: HTMLCanvasElement;
  public readonly pipeline: RendererPipeline;
  public readonly pyroLights: PyroLightPool;
  public readonly physics: PhysicsWorld;
  public readonly fps: FirstPersonController;
  public readonly sound: SoundEngine;
  public readonly hud: LoadingAndSettingsHud;
  public readonly wheel: RadialWheelHud;
  public readonly vfx: PyroVfxManager;
  public readonly weapons: FirecrackerController;
  public readonly flora: BarangayFlora;

  private materials: BarangayMaterialPalette | null = null;
  private barangay: BarangayBuildResult | null = null;

  private tierPref: GraphicsTierPreference = 'auto';
  private activeTierId: GraphicsTierId;
  private activeTier: GraphicsTierConfig;
  private governor = new FrameTimeGovernor();

  private clock = new THREE.Clock();
  private elapsed = 0;
  private fpsFrameAccum = 0;
  private fpsTimeAccum = 0;
  private currentFps = 60;
  private ambientFireworkTimer = 2.8;
  private midnightSalubongCountdown = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.activeTierId = detectInitialTier();
    this.activeTier = GRAPHICS_TIERS[this.activeTierId];

    this.sound = new SoundEngine();
    this.pyroLights = new PyroLightPool(this.activeTier.maxPyroLights);
    this.pipeline = new RendererPipeline(canvas, this.activeTier);
    this.physics = new PhysicsWorld(new THREE.Vector3(0, 1.4, 2.5));
    this.fps = new FirstPersonController(canvas, this.pipeline.camera);

    this.hud = new LoadingAndSettingsHud({
      onEnterStreet: () => {
        this.sound.unlock();
        this.fps.lockPointer();
        this.hud.setPlayingOverlayVisible(true);
      },
      onTierPreferenceChange: (pref) => {
        this.setTierPreference(pref);
      },
      onVolumeChange: (vol) => {
        this.sound.setMasterVolume(vol);
      },
      onSensitivityChange: (sens) => {
        this.fps.sensitivity = sens;
      },
    });

    this.vfx = new PyroVfxManager(this.pipeline.scene, this.activeTier, this.pyroLights);
    this.flora = new BarangayFlora();

    this.weapons = new FirecrackerController(
      this.pipeline.scene,
      this.pipeline.camera,
      this.fps,
      this.physics,
      this.vfx,
      this.sound,
      this.hud,
    );

    this.wheel = new RadialWheelHud(
      (variant) => {
        this.weapons.equip(variant.id);
      },
      () => {
        this.sound.playUiTick();
      },
    );

    this.physics.onPropBlasted = (kind, position, speed) => {
      if (speed > 0.6) this.sound.playPropKnock(kind, position, speed);
    };

    // Connect explosion shockwaves -> Rapier3D dynamic street props + Camera Trauma + ProcThreeTree Wind!
    this.vfx.onBlastShockwave((ev) => {
      this.barangay?.disturbShadows();
      const dist = ev.position.distanceTo(this.pipeline.camera.position);

      if (ev.strength === 'heavy') {
        this.physics.applyExplosionImpulse(ev.position, 5.2, 16);
        this.flora.triggerBlastShockwave(ev.position, 14.0, 1.9);
        const trauma = Math.max(0, 1 - dist / 18) * 0.85;
        this.fps.addCameraTrauma(trauma);
        this.pipeline.addBlastTrauma(trauma);
        this.pipeline.addSmokeHaze(0.00055);
      } else if (ev.strength === 'medium') {
        this.physics.applyExplosionImpulse(ev.position, 3.0, 10);
        this.flora.triggerBlastShockwave(ev.position, 8.5, 1.15);
        const trauma = Math.max(0, 1 - dist / 11) * 0.38;
        this.fps.addCameraTrauma(trauma);
        this.pipeline.addBlastTrauma(trauma * 0.7);
        this.pipeline.addSmokeHaze(0.00022);
      } else if (ev.strength === 'mild') {
        this.physics.applyExplosionImpulse(ev.position, 1.6, 6);
        this.flora.triggerBlastShockwave(ev.position, 4.5, 0.55);
        this.pipeline.addSmokeHaze(0.00008);
      } else if (ev.strength === 'aerial') {
        this.physics.applyExplosionImpulse(ev.position, 5.0, 14);
        this.flora.triggerBlastShockwave(ev.position, 22.0, 0.85);
        const trauma = Math.max(0, 1 - dist / 55) * 0.32;
        this.fps.addCameraTrauma(trauma);
        this.pipeline.addSmokeHaze(0.0003);
      }
    });
  }

  public async init(): Promise<void> {
    this.hud.setLoadingProgress(5, 'Loading compressed KTX2 barangay textures…');

    this.materials = await loadBarangayMaterials(
      this.pipeline.renderer,
      this.pipeline.scene,
      this.activeTier,
      this.pyroLights,
      (frac, msg) => this.hud.setLoadingProgress(frac * 100, msg),
    );

    this.hud.setLoadingProgress(56, 'Constructing 100m × 100m barangay & eskinitas…');
    await new Promise<void>((r) => setTimeout(r, 0));

    this.barangay = buildBarangayEnvironment(
      this.pipeline.scene,
      this.activeTier,
      this.materials,
      this.physics,
      this.weapons.rockets,
      this.pyroLights,
    );
    this.barangay.applyTier(this.activeTier);

    this.hud.setLoadingProgress(57, 'Transcoding smoke, fire & firecracker textures…');
    const fx = await loadFxTextures(this.pipeline.renderer, this.activeTier);
    this.vfx.setTextures(fx);
    applyPyroAtlas(fx, this.pyroLights);

    await this.flora.build(
      this.pipeline.scene,
      this.activeTier,
      this.pyroLights,
      this.physics,
      this.barangay.vineTargets,
      (frac, msg) => this.hud.setLoadingProgress(frac * 100, msg),
    );

    this.hud.setLoadingProgress(92, 'Adding camera viewmodels to scene…');
    this.pipeline.scene.add(this.pipeline.camera);

    this.hud.setLoadingProgress(95, 'Pre-compiling WebGL2 HDR & firework shaders…');
    // Compile against the composer's HDR buffer, not the canvas, so these are the programs used in play.
    this.pipeline.renderer.setRenderTarget(this.pipeline.composer.inputBuffer);
    const compiled = this.pipeline.renderer.compileAsync(this.pipeline.scene, this.pipeline.camera);
    this.pipeline.renderer.setRenderTarget(null);
    await compiled;

    this.hud.markReadyToEnter();
    this.clock.start();
    this.pipeline.renderer.setAnimationLoop(this.tick);
  }

  public setTierPreference(pref: GraphicsTierPreference): void {
    this.tierPref = pref;
    const targetId = pref === 'auto' ? detectInitialTier() : pref;
    if (targetId !== this.activeTierId) {
      this.applyRuntimeTierSwitch(targetId);
    }
  }

  /**
   * Diagnostic & smoke-test API exposed on `window.__SALUBONG_APP__`.
   */
  public getDiagnostics() {
    const info = this.pipeline.renderer.info;
    return {
      tier: this.activeTierId,
      fps: Math.round(this.currentFps),
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      shaderPrograms: info.programs?.length ?? 0,
      activePyroLightSlots: this.pyroLights.getActiveSlotCount(),
      virtualPyroEmitters: this.pyroLights.getVirtualEmitterCount(),
      activeSparks: this.vfx.sparks.getActiveCount(),
      equipped: this.weapons.getEquippedId(),
    };
  }

  public testEquipAndFire(id: SpecificFirecrackerId): void {
    this.weapons.equip(id);
    this.weapons.triggerPrimaryActionForTest();
  }

  private applyRuntimeTierSwitch(nextId: GraphicsTierId): void {
    this.activeTierId = nextId;
    this.activeTier = GRAPHICS_TIERS[nextId];
    this.pyroLights.setMaxSlots(this.activeTier.maxPyroLights);
    this.pipeline.applyTier(this.activeTier);
    this.vfx.applyTier(this.activeTier);
    this.barangay?.applyTier(this.activeTier);
  }

  private tick = (): void => {
    const rawDt = this.clock.getDelta();
    const dt = Math.min(0.06, Math.max(0.0005, rawDt));
    this.elapsed += dt;

    // Auto-scale governor check
    const downgrade = this.governor.recordFrame(rawDt, this.tierPref, this.activeTierId);
    if (downgrade) {
      this.applyRuntimeTierSwitch(downgrade);
    }

    // FPS counter
    this.fpsFrameAccum++;
    this.fpsTimeAccum += rawDt;
    if (this.fpsTimeAccum >= 0.4) {
      this.currentFps = this.fpsFrameAccum / this.fpsTimeAccum;
      this.fpsFrameAccum = 0;
      this.fpsTimeAccum = 0;
    }

    // Suppress FPS camera rotation while the virtual radial selector wheel is held open!
    this.fps.suppressLook = this.wheel.isOpen;

    this.fps.update(dt, this.physics);
    this.weapons.update(dt, this.elapsed, this.wheel.isOpen);
    this.barangay?.update(this.elapsed);
    this.flora.update(dt, this.elapsed);
    this.vfx.update(dt, this.elapsed);

    // Distant neighbor fireworks & festive torotot horns over the 100m barangay skyline!
    this.updateNeighborSkyAmbiance(dt);

    // Aggregate virtual lights -> 16 GPU uniform slots
    this.pyroLights.update(dt, this.pipeline.camera.position);

    // Sync 3D audio listener
    this.sound.syncListener(this.pipeline.camera);

    // Render Half-Float HDR scene + Mipmap Bloom + AgX Tone Mapping
    this.pipeline.updateAndRender(dt, this.elapsed, this.pyroLights.getSkyFlashTint());

    // Update midnight clock & optional F3 budget monitor
    let perfText: string | undefined;
    if (this.hud.showPerfHud) {
      const d = this.getDiagnostics();
      perfText = [
        `TIER: ${d.tier.toUpperCase()}  |  FPS: ${d.fps}`,
        `DRAW CALLS: ${d.drawCalls} (Budget <= ${d.tier === 'high' ? 180 : 90})`,
        `TRIANGLES:  ${d.triangles.toLocaleString()} (Budget <= ${d.tier === 'high' ? '550k' : '220k'})`,
        `PYRO LIGHTS: ${d.activePyroLightSlots}/16 slots (${d.virtualPyroEmitters} virtual)`,
        `ACTIVE SPARKS: ${d.activeSparks.toLocaleString()}  |  SHADERS: ${d.shaderPrograms}`,
        `GPU MEM: ${d.textures} textures, ${d.geometries} geometries`,
      ].join('\n');
    }

    const { hitMidnightJustNow } = this.hud.updateClockAndPerf(dt, perfText);
    if (hitMidnightJustNow) {
      // Trigger 18 seconds of celebratory neighbor midnight Salubong fireworks!
      this.midnightSalubongCountdown = 18.0;
    }
  };

  private updateNeighborSkyAmbiance(dt: number): void {
    if (this.midnightSalubongCountdown > 0) {
      this.midnightSalubongCountdown -= dt;
    }

    this.ambientFireworkTimer -= dt;
    if (this.ambientFireworkTimer <= 0) {
      const isMidnightRush = this.midnightSalubongCountdown > 0;
      this.ambientFireworkTimer = isMidnightRush
        ? 0.45 + Math.random() * 0.75
        : 3.4 + Math.random() * 4.8;

      // Spawn a distant aerial shell over the neighboring barangay rooftops (48m..95m away)
      const angle = Math.random() * Math.PI * 2;
      const dist = 48 + Math.random() * 48;
      const pos = new THREE.Vector3(
        Math.cos(angle) * dist,
        24 + Math.random() * 22,
        Math.sin(angle) * dist,
      );

      const festiveColors = [0xff4081, 0xffca28, 0x00e676, 0x40c4ff, 0xff6e40];
      const hueCol = new THREE.Color(
        festiveColors[Math.floor(Math.random() * festiveColors.length)],
      );

      this.vfx.triggerExplosion({
        position: pos,
        strength: 'aerial',
        color: hueCol,
      });
      this.sound.playExplosion(pos, this.pipeline.camera.position, 'aerial');

      if (Math.random() < (isMidnightRush ? 0.65 : 0.3)) {
        const hornPos = new THREE.Vector3(
          (Math.random() - 0.5) * 44,
          3.5,
          (Math.random() - 0.5) * 44,
        );
        this.sound.playDistantTorotot(hornPos);
      }
    }
  }
}
