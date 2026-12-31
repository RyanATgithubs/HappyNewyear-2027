import * as THREE from 'three';
import { MAX_PYRO_LIGHTS, type PyroLightUniforms } from '../rendering/PyroLightPool';
import { attachSoftDepth, SOFT_FRAGMENT_PARS, SOFT_VERTEX_PARS } from '../rendering/SoftDepth';
import { placeholderTexture } from './FxTextures';

export interface SmokeSpawnParams {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  startSize: number;
  endSize: number;
  life: number;
  opacity?: number;
  tintGray?: number;
}

/**
 * Single-draw-call flipbook sulfur smoke (up to 2,048 puffs): frame-blended 8x8 atlases, depth-soft
 * edges, wispy erosion, and the 16-slot firework lights with forward scattering through the cloud.
 */
export class LitSmokePool {
  public readonly mesh: THREE.Mesh;
  private readonly maxCount: number;
  private nextIdx = 0;

  private readonly age: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly vz: Float32Array;
  private readonly startSize: Float32Array;
  private readonly endSize: Float32Array;
  private readonly active: Uint8Array;

  private readonly posSizeArr: Float32Array; // xyz = worldPos, w = currentRadius (<=0 dead)
  private readonly rotAlphaArr: Float32Array; // x = angle, y = alpha, z = grayTint, w = life01

  private readonly attrPosSize: THREE.InstancedBufferAttribute;
  private readonly attrRotAlpha: THREE.InstancedBufferAttribute;
  private readonly geo: THREE.InstancedBufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly opacity: Float32Array;
  private readonly seedArr: Float32Array;
  private elapsed = 0;

  constructor(maxCount: number, pyroUniforms: PyroLightUniforms) {
    this.maxCount = maxCount;
    this.age = new Float32Array(maxCount);
    this.maxLife = new Float32Array(maxCount);
    this.vx = new Float32Array(maxCount);
    this.vy = new Float32Array(maxCount);
    this.vz = new Float32Array(maxCount);
    this.startSize = new Float32Array(maxCount);
    this.endSize = new Float32Array(maxCount);
    this.active = new Uint8Array(maxCount);
    this.opacity = new Float32Array(maxCount);
    this.seedArr = new Float32Array(maxCount * 2);

    this.posSizeArr = new Float32Array(maxCount * 4);
    this.rotAlphaArr = new Float32Array(maxCount * 4);

    const baseQuad = new THREE.PlaneGeometry(1, 1);
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.index = baseQuad.index;
    this.geo.attributes.position = baseQuad.attributes.position;
    this.geo.attributes.uv = baseQuad.attributes.uv;
    this.geo.instanceCount = maxCount;

    this.attrPosSize = new THREE.InstancedBufferAttribute(this.posSizeArr, 4);
    this.attrRotAlpha = new THREE.InstancedBufferAttribute(this.rotAlphaArr, 4);
    this.attrPosSize.setUsage(THREE.DynamicDrawUsage);
    this.attrRotAlpha.setUsage(THREE.DynamicDrawUsage);

    this.geo.setAttribute('aPosSize', this.attrPosSize);
    this.geo.setAttribute('aRotAlpha', this.attrRotAlpha);

    for (let i = 0; i < maxCount; i++) {
      this.seedArr[i * 2] = Math.random() * 7; // start-frame offset
      this.seedArr[i * 2 + 1] = Math.random() < 0.5 ? -1 : 1; // mirroring
    }
    this.geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(this.seedArr, 2));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: {
        uDensity: { value: placeholderTexture() },
        uNormal: { value: placeholderTexture(128, 128, 255) },
        uPyroPosRange: pyroUniforms.uPyroPosRange,
        uPyroColor: pyroUniforms.uPyroColor,
        uPyroActiveCount: pyroUniforms.uPyroActiveCount,
        uAmbientColor: { value: new THREE.Color(0x1f2638) },
        uMoonDir: { value: new THREE.Vector3(0.42, 0.56, -0.71).normalize() },
      },
      vertexShader: /* glsl */ `
        ${SOFT_VERTEX_PARS}
        attribute vec4 aPosSize;
        attribute vec4 aRotAlpha;
        attribute vec2 aSeed;

        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying float vAlpha;
        varying float vGray;
        varying float vRot;
        varying float vLife;
        varying float vFrame;
        varying float vMirror;
        varying float vRadius;

        void main() {
          float radius = aPosSize.w;
          if (radius <= 0.001 || aRotAlpha.y <= 0.001) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }

          vUv = uv;
          vRot = aRotAlpha.x;
          vAlpha = aRotAlpha.y;
          vGray = aRotAlpha.z;
          vLife = aRotAlpha.w;
          vFrame = min(63.0, vLife * 56.0 + aSeed.x);
          vMirror = aSeed.y;
          vRadius = radius;

          float c = cos(vRot);
          float s = sin(vRot);
          // The flipbook puff fills about 80% of its frame, so the quad is slightly oversized.
          vec2 rotated = vec2(
            position.x * c - position.y * s,
            position.x * s + position.y * c
          ) * (radius * 2.5);

          vec4 mvPosition = viewMatrix * vec4(aPosSize.xyz, 1.0);
          mvPosition.xy += rotated;
          vViewZ = -mvPosition.z;

          vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vWorldPos = aPosSize.xyz + camRight * rotated.x + camUp * rotated.y;

          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        ${SOFT_FRAGMENT_PARS}
        uniform sampler2D uDensity;
        uniform sampler2D uNormal;
        uniform vec4 uPyroPosRange[${MAX_PYRO_LIGHTS}];
        uniform vec4 uPyroColor[${MAX_PYRO_LIGHTS}];
        uniform int uPyroActiveCount;
        uniform vec3 uAmbientColor;
        uniform vec3 uMoonDir;

        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying float vAlpha;
        varying float vGray;
        varying float vRot;
        varying float vLife;
        varying float vFrame;
        varying float vMirror;
        varying float vRadius;

        vec2 frameUv(float frame, vec2 uv) {
          vec2 tile = vec2(mod(frame, 8.0), floor(frame / 8.0));
          return (tile + clamp(uv, 0.006, 0.994)) / 8.0;
        }

        // Henyey-Greenstein phase, scaled so the straight-through value is about 1.
        float henyey(float cosTheta) {
          const float g = 0.55;
          float denom = 1.0 + g * g - 2.0 * g * cosTheta;
          return (1.0 - g * g) / (denom * sqrt(denom)) * 0.29;
        }

        void main() {
          vec2 uv = vec2(vMirror > 0.0 ? vUv.x : 1.0 - vUv.x, 1.0 - vUv.y);
          float f0 = floor(vFrame);
          float f1 = min(63.0, f0 + 1.0);
          float blend = fract(vFrame);
          vec3 d = mix(texture2D(uDensity, frameUv(f0, uv)).rgb, texture2D(uDensity, frameUv(f1, uv)).rgb, blend);

          // Wispy alpha erosion: the G noise channel eats the puff from 40% of its life onward.
          float erode = smoothstep(0.4, 1.0, vLife) * 0.85;
          float density = d.r * smoothstep(erode - 0.25, erode + 0.02, d.g);
          float alpha = density * vAlpha;
          if (alpha <= 0.004) discard;
          alpha *= softFade(clamp(vRadius * 1.3, 0.02, 0.55));

          vec4 nTex = mix(texture2D(uNormal, frameUv(f0, uv)), texture2D(uNormal, frameUv(f1, uv)), blend);
          vec3 nLocal = nTex.rgb * 2.0 - 1.0;
          nLocal.x *= vMirror;
          float c = cos(vRot);
          float s = sin(vRot);
          vec2 nRot = vec2(nLocal.x * c - nLocal.y * s, nLocal.x * s + nLocal.y * c);
          vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vec3 camFwd = normalize(cameraPosition - vWorldPos);
          vec3 worldNormal = normalize(camRight * nRot.x + camUp * nRot.y + camFwd * nLocal.z);

          float ao = nTex.a;
          float underside = mix(0.45, 1.15, worldNormal.y * 0.5 + 0.5);
          vec3 moon = vec3(0.11, 0.13, 0.18) * max(0.0, dot(worldNormal, uMoonDir) * 0.6 + 0.4);
          vec3 litColor = (uAmbientColor * underside + moon) * ao * vGray;

          for (int i = 0; i < ${MAX_PYRO_LIGHTS}; i++) {
            if (i >= uPyroActiveCount) break;
            vec4 pCol = uPyroColor[i];
            if (pCol.w <= 0.005) continue;

            vec4 pPos = uPyroPosRange[i];
            vec3 toLight = pPos.xyz - vWorldPos;
            float distSq = dot(toLight, toLight);
            float rangeSq = pPos.w * pPos.w;
            if (distSq >= rangeSq) continue;

            float dist = sqrt(distSq);
            vec3 lDir = toLight / max(dist, 0.001);
            float ratio = dist / pPos.w;
            float window = max(0.0, 1.0 - ratio * ratio);
            float atten = (window * window) / (0.65 + distSq * 0.55);

            float wrapDiff = max(0.0, dot(worldNormal, lDir) * 0.6 + 0.4);
            // Bright rims when the burst is behind the cloud: thin edges (low B) transmit the most.
            float scatter = henyey(dot(-camFwd, lDir)) * (1.2 - d.b * 0.8);
            litColor += pCol.rgb * (pCol.w * atten * (wrapDiff * 0.45 * ao * underside + scatter * 0.75) * vGray);
          }

          gl_FragColor = vec4(litColor, alpha);
        }
      `,
    });

    this.material = mat;
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    attachSoftDepth(this.mesh, mat);
  }

  public setAtlases(density: THREE.Texture, normal: THREE.Texture): void {
    this.material.uniforms.uDensity.value = density;
    this.material.uniforms.uNormal.value = normal;
  }

  public spawn(p: SmokeSpawnParams): void {
    const i = this.nextIdx;
    this.nextIdx = (i + 1) % this.maxCount;
    const i4 = i * 4;

    this.active[i] = 1;
    this.age[i] = 0;
    this.maxLife[i] = Math.max(0.2, p.life);
    this.vx[i] = p.vx;
    this.vy[i] = p.vy;
    this.vz[i] = p.vz;
    this.startSize[i] = p.startSize;
    this.endSize[i] = p.endSize;

    this.posSizeArr[i4] = p.x;
    this.posSizeArr[i4 + 1] = p.y;
    this.posSizeArr[i4 + 2] = p.z;
    this.posSizeArr[i4 + 3] = p.startSize;

    this.opacity[i] = p.opacity ?? 0.36;
    this.rotAlphaArr[i4] = (Math.random() - 0.5) * 1.6;
    this.rotAlphaArr[i4 + 1] = 0;
    this.rotAlphaArr[i4 + 2] = p.tintGray ?? 0.85;
    this.rotAlphaArr[i4 + 3] = 0;
  }

  public update(dt: number, breezeX = 0.22, breezeZ = 0.09): void {
    const safeDt = Math.min(0.05, dt);
    this.elapsed += safeDt;
    const t0 = this.elapsed;

    for (let i = 0; i < this.maxCount; i++) {
      if (this.active[i] === 0) continue;
      const nextAge = this.age[i] + safeDt;
      const lifeMax = this.maxLife[i];
      const i4 = i * 4;

      if (nextAge >= lifeMax) {
        this.active[i] = 0;
        this.posSizeArr[i4 + 3] = 0;
        this.rotAlphaArr[i4 + 1] = 0;
        continue;
      }

      this.age[i] = nextAge;
      const t = nextAge / lifeMax;

      // Buoyant drift + gentle tropical night breeze
      const damp = Math.max(0, 1 - 1.35 * safeDt);
      this.vx[i] = this.vx[i] * damp + breezeX * safeDt * 0.45;
      this.vy[i] = this.vy[i] * damp + 0.38 * safeDt;
      this.vz[i] = this.vz[i] * damp + breezeZ * safeDt * 0.45;

      // Curl-noise style swirl so plumes wander down the eskinitas instead of rising in straight lines.
      const px = this.posSizeArr[i4];
      const py = this.posSizeArr[i4 + 1];
      const pz = this.posSizeArr[i4 + 2];
      const swirl = 0.32 * safeDt;
      this.vx[i] += (Math.cos(pz * 1.7 + t0 * 0.7) - Math.cos(py * 1.3 - t0 * 0.4)) * swirl;
      this.vy[i] += (Math.cos(px * 1.5 + t0 * 0.5) - Math.cos(pz * 1.1 + t0 * 0.6)) * swirl * 0.35;
      this.vz[i] += (Math.cos(py * 1.9 + t0 * 0.3) - Math.cos(px * 1.2 - t0 * 0.8)) * swirl;

      this.posSizeArr[i4] += this.vx[i] * safeDt;
      this.posSizeArr[i4 + 1] += this.vy[i] * safeDt;
      this.posSizeArr[i4 + 2] += this.vz[i] * safeDt;
      this.posSizeArr[i4 + 3] =
        this.startSize[i] + (this.endSize[i] - this.startSize[i]) * Math.pow(t, 0.65);

      this.rotAlphaArr[i4] += (i % 2 === 0 ? 0.12 : -0.12) * safeDt;
      const fadeIn = Math.min(1, t / 0.08);
      // Gentle fade: the shader's erosion does most of the dissipation.
      const fadeOut = Math.pow(1 - t, 0.85);
      this.rotAlphaArr[i4 + 1] = Math.min(0.85, this.opacity[i] * 1.6 * fadeIn * fadeOut);
      this.rotAlphaArr[i4 + 3] = t;
    }

    this.attrPosSize.needsUpdate = true;
    this.attrRotAlpha.needsUpdate = true;
  }

  public dispose(): void {
    this.geo.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
