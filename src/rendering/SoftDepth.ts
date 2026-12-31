import * as THREE from 'three';
import { Pass } from 'postprocessing';

/**
 * Transparent VFX (smoke, sparks, fireballs, light cones) live on this camera layer. They are drawn
 * after the opaque scene and after ambient occlusion, so they can read the scene depth texture.
 */
export const PARTICLE_LAYER = 1;

export const softUniforms = {
  uSceneDepth: { value: null as THREE.Texture | null },
  uSceneRes: { value: new THREE.Vector2(1, 1) },
  uCamNear: { value: 0.08 },
  uCamFar: { value: 260 },
};

export const SOFT_VERTEX_PARS = /* glsl */ `
  varying float vViewZ;
`;

export const SOFT_FRAGMENT_PARS = /* glsl */ `
  uniform sampler2D uSceneDepth;
  uniform vec2 uSceneRes;
  uniform float uCamNear;
  uniform float uCamFar;
  uniform float uSoftOn;
  varying float vViewZ;

  // 0 where the fragment is behind the opaque scene, ramping to 1 over \`range\` metres in front of it.
  float softFade(float range) {
    if (uSoftOn < 0.5) return 1.0;
    float d = texture2D(uSceneDepth, gl_FragCoord.xy / uSceneRes).r;
    float sceneZ = (uCamNear * uCamFar) / (uCamFar - d * (uCamFar - uCamNear));
    return smoothstep(0.0, range, sceneZ - vViewZ);
  }
`;

/**
 * Wires a particle material to the depth texture. In the main view the shader depth-tests itself
 * (softFade). Any other camera, such as the estero canal reflector, has no matching depth texture,
 * so the hardware depth test is used instead.
 */
export function attachSoftDepth(mesh: THREE.Mesh, material: THREE.ShaderMaterial): void {
  Object.assign(material.uniforms, softUniforms, { uSoftOn: { value: 1 } });
  material.depthTest = false;
  mesh.layers.set(PARTICLE_LAYER);
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    const main = camera.userData.isMainView === true;
    material.uniforms.uSoftOn.value = main ? 1 : 0;
    material.depthTest = !main;
    material.uniformsNeedUpdate = true;
  };
}

/** Renders the particle layer over the composed opaque image. */
export class ParticlePass extends Pass {
  private readonly worldScene: THREE.Scene;
  private readonly worldCamera: THREE.PerspectiveCamera;

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    super('ParticlePass');
    this.worldScene = scene;
    this.worldCamera = camera;
    this.needsSwap = false;
    this.needsDepthTexture = true;
  }

  public override setDepthTexture(depthTexture: THREE.Texture): void {
    softUniforms.uSceneDepth.value = depthTexture;
  }

  public override render(renderer: THREE.WebGLRenderer, inputBuffer: THREE.WebGLRenderTarget): void {
    const mask = this.worldCamera.layers.mask;
    const shadowAuto = renderer.shadowMap.autoUpdate;
    this.worldCamera.layers.set(PARTICLE_LAYER);
    renderer.shadowMap.autoUpdate = false;
    softUniforms.uSceneRes.value.set(inputBuffer.width, inputBuffer.height);
    softUniforms.uCamNear.value = this.worldCamera.near;
    softUniforms.uCamFar.value = this.worldCamera.far;
    renderer.setRenderTarget(this.renderToScreen ? null : inputBuffer);
    renderer.render(this.worldScene, this.worldCamera);
    this.worldCamera.layers.mask = mask;
    renderer.shadowMap.autoUpdate = shadowAuto;
  }
}
