import * as THREE from 'three';
import {
  BloomEffect,
  ChromaticAberrationEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { installHeightFog } from './HeightFog';
import { ParticlePass } from './SoftDepth';
import type { GraphicsTierConfig } from '../config/GraphicsTier';
import { createNightAtmosphereSky } from './NightAtmosphereSky';

const MOON_HALF_EXTENT = 28;

/**
 * Manages the WebGL2 Half-Float HDR Render Pipeline:
 * - N8AO ambient occlusion (High tier), then the particle layer, then post effects and SMAA
 * - Physical Mipmap Bloom (threshold 1.05 so only real light sources & wet reflections glow)
 * - AgX Tone Mapping (preserves rich pyrotechnic colors around white-hot cores)
 * - Concussive Blast Trauma (radial lens aberration + micro auto-iris exposure dip)
 * - Dynamic Barangay Night Sky & Smoke-Reactive Fog
 */
export class RendererPipeline {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly composer: EffectComposer;
  public readonly fog: THREE.FogExp2;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly streetSunLight: THREE.DirectionalLight;

  private bloomEffect: BloomEffect;
  private chromaticEffect: ChromaticAberrationEffect;
  private aoPass: N8AOPostPass;
  private skyMat: THREE.ShaderMaterial;
  private moonTex: THREE.DataTexture;

  private baseFogDensity = 0.0072;
  private smokeHazeAccum = 0;
  private blastTrauma = 0;
  private baseExposure = 1.1;
  // Matched to AtTheEndOfTheLine NightHorizon / NightZenith sRGB -> Linear deep dark teal-slate night air!
  private baseFogColor = new THREE.Color().setRGB(0.06, 0.12, 0.14, THREE.SRGBColorSpace);
  private baseHemiSky = new THREE.Color().setRGB(0.13, 0.23, 0.27, THREE.SRGBColorSpace);

  private readonly moonDirection = new THREE.Vector3(0.42, 0.56, -0.71).normalize();
  private readonly moonRight = new THREE.Vector3();
  private readonly moonUp = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement, tier: GraphicsTierConfig) {
    installHeightFog();
    const preserveDrawingBuffer =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('capture') === '1';

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      powerPreference: 'high-performance',
      antialias: false,
      stencil: false,
      depth: true,
      preserveDrawingBuffer,
    });

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // ToneMappingEffect in postprocessing handles AgX so we avoid double tone-mapping
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.toneMappingExposure = this.baseExposure;
    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.enabled = tier.enableShadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2(this.baseFogColor.getHex(), this.baseFogDensity);
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(
      72,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.08,
      260,
    );
    this.camera.userData.isMainView = true;

    // Subtle tropical night moonlight + cool NightGround bounce (matched to AtTheEndOfTheLine SkyPainter)
    this.hemiLight = new THREE.HemisphereLight(0x1c3540, 0x0c1418, 0.62);
    this.scene.add(this.hemiLight);

    // Moon directional light aligned with the sky dome's cratered 3D Moon!
    const moonDirection = this.moonDirection;
    this.moonRight.crossVectors(new THREE.Vector3(0, 1, 0), moonDirection).normalize();
    this.moonUp.crossVectors(moonDirection, this.moonRight);
    this.streetSunLight = new THREE.DirectionalLight(0xd9e6ff, 0.58);
    this.streetSunLight.position.copy(moonDirection).multiplyScalar(36);
    this.streetSunLight.castShadow = tier.enableShadows;
    this.streetSunLight.shadow.mapSize.set(tier.shadowMapSize, tier.shadowMapSize);
    this.streetSunLight.shadow.camera.near = 2;
    this.streetSunLight.shadow.camera.far = 85;
    const d = MOON_HALF_EXTENT;
    this.streetSunLight.shadow.camera.left = -d;
    this.streetSunLight.shadow.camera.right = d;
    this.streetSunLight.shadow.camera.top = d;
    this.streetSunLight.shadow.camera.bottom = -d;
    this.streetSunLight.shadow.bias = -0.0004;
    this.streetSunLight.shadow.normalBias = 0.025;
    this.scene.add(this.streetSunLight, this.streetSunLight.target);

    // Ported AtTheEndOfTheLine Night Sky Gradient + 3D Voxel Stars + Cratered Moon (no clouds)
    const skyBuild = createNightAtmosphereSky(moonDirection);
    this.skyMat = skyBuild.material;
    this.moonTex = skyBuild.moonTexture;
    this.scene.add(skyBuild.mesh);

    // Half-Float HDR Post-Processing Composer
    this.composer = new EffectComposer(this.renderer, {
      frameBufferType: THREE.HalfFloatType,
      multisampling: tier.msaaSamples,
    });

    const renderPass = new RenderPass(this.scene, this.camera);
    this.bloomEffect = new BloomEffect({
      mipmapBlur: tier.bloomMipmap,
      luminanceThreshold: 1.05,
      luminanceSmoothing: 0.28,
      intensity: 0.78,
      radius: 0.74,
    });

    this.chromaticEffect = new ChromaticAberrationEffect({
      offset: new THREE.Vector2(0, 0),
      radialModulation: true,
      modulationOffset: 0.2,
    });

    const toneMappingEffect = new ToneMappingEffect({
      mode: ToneMappingMode.AGX,
    });

    const effectPass = new EffectPass(
      this.camera,
      this.bloomEffect,
      this.chromaticEffect,
      new VignetteEffect({ darkness: 0.36, offset: 0.32 }),
      toneMappingEffect,
    );
    // SMAA and chromatic aberration are both convolution effects, so they cannot share one pass.
    // SMAA runs last, on the tone-mapped image, and that pass dithers away dark-sky banding.
    const smaaPass = new EffectPass(this.camera, new SMAAEffect({ preset: SMAAPreset.HIGH }));
    smaaPass.dithering = true;

    this.aoPass = new N8AOPostPass(this.scene, this.camera, window.innerWidth, window.innerHeight);
    const ao = this.aoPass.configuration;
    ao.halfRes = true;
    ao.aoRadius = 1.6;
    ao.distanceFalloff = 1.2;
    ao.intensity = 2.2;
    ao.color = new THREE.Color(0x05080d);
    ao.transparencyAware = false;
    this.aoPass.autoDetectTransparency = false;

    this.composer.addPass(renderPass);
    this.composer.addPass(this.aoPass);
    this.composer.addPass(new ParticlePass(this.scene, this.camera));
    this.composer.addPass(effectPass);
    this.composer.addPass(smaaPass);

    this.applyTier(tier);
    window.addEventListener('resize', this.onResize);
  }

  public applyTier(tier: GraphicsTierConfig): void {
    const dpr = Math.min(window.devicePixelRatio || 1, tier.maxDpr);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.composer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = tier.enableShadows;
    this.streetSunLight.castShadow = tier.enableShadows;
    this.aoPass.enabled = tier.enableAO;
    this.composer.multisampling = tier.msaaSamples;
  }

  /** Keeps the tight moon shadow frustum on the player, stepped in whole texels so edges never shimmer. */
  private followMoonShadow(): void {
    const texel = (MOON_HALF_EXTENT * 2) / this.streetSunLight.shadow.mapSize.x;
    const focus = new THREE.Vector3(this.camera.position.x, 0, this.camera.position.z);
    const r = Math.round(focus.dot(this.moonRight) / texel) * texel;
    const u = Math.round(focus.dot(this.moonUp) / texel) * texel;
    const along = focus.dot(this.moonDirection);
    const target = this.streetSunLight.target.position;
    target
      .copy(this.moonRight)
      .multiplyScalar(r)
      .addScaledVector(this.moonUp, u)
      .addScaledVector(this.moonDirection, along);
    this.streetSunLight.position.copy(target).addScaledVector(this.moonDirection, 36);
  }

  public addBlastTrauma(amount: number): void {
    this.blastTrauma = Math.min(1.0, this.blastTrauma + amount);
  }

  public addSmokeHaze(amount: number): void {
    this.smokeHazeAccum = Math.min(0.012, this.smokeHazeAccum + amount);
  }

  public updateAndRender(dt: number, elapsed: number, skyFlashTint: THREE.Color): void {
    this.skyMat.uniforms.uTime.value = elapsed;
    this.skyMat.uniforms.uFlashColor.value.lerp(skyFlashTint, Math.min(1, dt * 16));

    // Slowly dissipate accumulated midnight street smoke haze
    this.smokeHazeAccum = Math.max(0, this.smokeHazeAccum - dt * 0.00035);
    this.fog.density = this.baseFogDensity + this.smokeHazeAccum;

    // Tint street fog & hemisphere sky slightly with active firework hues (zero draw-call volumetric feel!)
    this.fog.color.setRGB(
      this.baseFogColor.r + skyFlashTint.r * 0.22,
      this.baseFogColor.g + skyFlashTint.g * 0.22,
      this.baseFogColor.b + skyFlashTint.b * 0.22,
    );
    this.hemiLight.color.setRGB(
      this.baseHemiSky.r + skyFlashTint.r * 0.65,
      this.baseHemiSky.g + skyFlashTint.g * 0.65,
      this.baseHemiSky.b + skyFlashTint.b * 0.65,
    );

    // Keep sky horizon fog band synchronized with current street fog color
    this.skyMat.uniforms.uFogBandColor.value.copy(this.fog.color);
    // Decay concussive blast trauma (chromatic aberration + micro exposure dip)
    this.blastTrauma = Math.max(0, this.blastTrauma - dt * 3.8);
    const ab = this.blastTrauma * this.blastTrauma * 0.0055;
    this.chromaticEffect.offset.set(ab, ab * 0.7);
    this.renderer.toneMappingExposure = this.baseExposure * (1 - this.blastTrauma * 0.14);

    this.followMoonShadow();
    this.renderer.info.reset();
    this.composer.render(dt);
  }

  private onResize = (): void => {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
  };

  public dispose(): void {
    window.removeEventListener('resize', this.onResize);
    this.moonTex.dispose();
    this.skyMat.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}
