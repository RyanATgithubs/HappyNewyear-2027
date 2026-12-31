import * as THREE from 'three';
import { attachSoftDepth, SOFT_FRAGMENT_PARS, SOFT_VERTEX_PARS } from '../rendering/SoftDepth';
import { placeholderTexture } from './FxTextures';

export type FireballType = 'fireball' | 'glare' | 'tongue';

export interface FireballSpawnParams {
  x: number;
  y: number;
  z: number;
  /** Half-width in metres. */
  size: number;
  life: number;
  r: number;
  g: number;
  b: number;
  type: FireballType;
  vy?: number;
}

const TYPE_CODE: Record<FireballType, number> = { fireball: 0, glare: 1, tongue: 2 };
const CAPACITY = 256;

/**
 * Single-draw-call additive billboard pool for combustion: turbulent flash-powder fireballs,
 * anamorphic glare streaks, and fountain plasma tongues.
 */
export class FireballFlashPool {
  public readonly mesh: THREE.Mesh;
  public enableGlare = true;
  private limit = CAPACITY;
  private next = 0;
  private elapsed = 0;

  private readonly age = new Float32Array(CAPACITY);
  private readonly life = new Float32Array(CAPACITY);
  private readonly vy = new Float32Array(CAPACITY);
  private readonly posSize = new Float32Array(CAPACITY * 4);
  private readonly param = new Float32Array(CAPACITY * 4); // life01 (>=1 dead), rotation, type, seed
  private readonly color = new Float32Array(CAPACITY * 3);

  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly attributes: THREE.InstancedBufferAttribute[];
  private readonly material: THREE.ShaderMaterial;

  constructor() {
    for (let i = 0; i < CAPACITY; i++) this.param[i * 4] = 2;

    const quad = new THREE.PlaneGeometry(1, 1);
    this.geo.index = quad.index;
    this.geo.attributes.position = quad.attributes.position;
    this.geo.attributes.uv = quad.attributes.uv;
    this.geo.instanceCount = CAPACITY;

    this.attributes = [
      new THREE.InstancedBufferAttribute(this.posSize, 4),
      new THREE.InstancedBufferAttribute(this.param, 4),
      new THREE.InstancedBufferAttribute(this.color, 3),
    ];
    ['aPosSize', 'aParam', 'aColor'].forEach((name, i) => {
      this.attributes[i].setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(name, this.attributes[i]);
    });

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      uniforms: {
        uAtlas: { value: placeholderTexture() },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        ${SOFT_VERTEX_PARS}
        attribute vec4 aPosSize;
        attribute vec4 aParam;
        attribute vec3 aColor;
        varying vec2 vUv;
        varying vec3 vColor;
        varying vec3 vParam;
        varying float vSize;

        void main() {
          float life = aParam.x;
          if (life >= 1.0) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }
          vUv = uv;
          vColor = aColor;
          vParam = vec3(life, aParam.z, aParam.w);
          vSize = aPosSize.w;

          float type = aParam.z;
          vec2 p = position.xy;
          if (type < 0.5) {
            // Fireball: expands fast, then holds.
            float grow = 0.45 + 0.55 * sqrt(life);
            float c = cos(aParam.y), s = sin(aParam.y);
            p = vec2(p.x * c - p.y * s, p.x * s + p.y * c) * (aPosSize.w * 2.0 * grow);
          } else if (type < 1.5) {
            p *= vec2(aPosSize.w * 2.0, aPosSize.w * 0.09);
          } else {
            // Tongue: anchored at its base and stretched upward.
            p = vec2(p.x * aPosSize.w * 1.3, (p.y + 0.5) * aPosSize.w * 2.6 * (0.6 + 0.4 * life));
          }

          vec4 mvPosition = viewMatrix * vec4(aPosSize.xyz, 1.0);
          mvPosition.xy += p;
          // Pull the flash toward the camera so the pavement under it does not swallow half of it.
          mvPosition.xyz *= 1.0 - min(0.3, aPosSize.w * 0.6 / max(0.5, -mvPosition.z));
          vViewZ = -mvPosition.z;
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        ${SOFT_FRAGMENT_PARS}
        uniform sampler2D uAtlas;
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vColor;
        varying vec3 vParam;
        varying float vSize;

        vec3 frameSample(float frame, vec2 uv) {
          vec2 tile = vec2(mod(frame, 4.0), floor(frame / 4.0));
          return texture2D(uAtlas, (tile + clamp(uv, 0.005, 0.995)) / 4.0).rgb;
        }

        void main() {
          float life = vParam.x;
          float type = vParam.y;
          vec3 out_;

          if (type > 0.5 && type < 1.5) {
            vec2 p = vUv * 2.0 - 1.0;
            float streak = exp(-p.y * p.y * 9.0) * pow(max(0.0, 1.0 - abs(p.x)), 2.4);
            float core = exp(-dot(p * vec2(9.0, 1.2), p * vec2(9.0, 1.2)));
            out_ = vColor * (streak * 0.55 + core) * pow(1.0 - life, 1.5);
          } else {
            vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
            float scroll = 0.0;
            if (type > 1.5) {
              // Tongues sway and pinch toward the tip.
              float t = vUv.y;
              uv.x += sin(t * 9.0 - uTime * 17.0 + vParam.z * 40.0) * 0.09 * t;
              uv.x = (uv.x - 0.5) * (1.0 + t * 0.9) + 0.5;
              scroll = vParam.z * 7.0;
            }
            float f = mod(life * 15.0 + scroll, 15.0);
            vec3 s = mix(frameSample(floor(f), uv), frameSample(min(15.0, floor(f) + 1.0), uv), fract(f));
            float erode = smoothstep(0.35, 1.0, life);
            float body = s.r * smoothstep(erode - 0.3, erode + 0.02, s.b);
            if (type > 1.5) body *= smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
            float temp = s.g;
            vec3 hot = vec3(1.0, 0.92, 0.78) * dot(vColor, vec3(0.45));
            vec3 col = mix(vColor * (0.35 + temp), hot, smoothstep(0.55, 0.95, temp));
            out_ = col * body * (1.0 - smoothstep(0.7, 1.0, life));
          }

          out_ *= softFade(max(0.04, vSize * 0.45));
          gl_FragColor = vec4(out_, 1.0);
        }
      `,
    });

    this.mesh = new THREE.Mesh(this.geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9;
    attachSoftDepth(this.mesh, this.material);
  }

  public setAtlas(atlas: THREE.Texture): void {
    this.material.uniforms.uAtlas.value = atlas;
  }

  public setLimit(limit: number): void {
    this.limit = Math.min(CAPACITY, limit);
    this.geo.instanceCount = this.limit;
    this.next = 0;
  }

  public spawn(p: FireballSpawnParams): void {
    if (p.type === 'glare' && !this.enableGlare) return;
    const i = this.next;
    this.next = (i + 1) % this.limit;

    this.age[i] = 0;
    this.life[i] = Math.max(0.016, p.life);
    this.vy[i] = p.vy ?? 0;
    this.posSize.set([p.x, p.y, p.z, p.size], i * 4);
    const rotation = p.type === 'fireball' ? Math.random() * Math.PI * 2 : 0;
    this.param.set([0, rotation, TYPE_CODE[p.type], Math.random()], i * 4);
    this.color.set([p.r, p.g, p.b], i * 3);
  }

  public update(dt: number): void {
    this.elapsed += dt;
    this.material.uniforms.uTime.value = this.elapsed;

    for (let i = 0; i < CAPACITY; i++) {
      if (this.param[i * 4] >= 1) continue;
      this.age[i] += dt;
      this.param[i * 4] = this.age[i] / this.life[i];
      this.posSize[i * 4 + 1] += this.vy[i] * dt;
    }
    for (const attribute of this.attributes) attribute.needsUpdate = true;
  }

  public dispose(): void {
    this.geo.dispose();
    this.material.dispose();
  }
}
