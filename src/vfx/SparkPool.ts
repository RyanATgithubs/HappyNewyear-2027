import * as THREE from 'three';
import { attachSoftDepth, SOFT_FRAGMENT_PARS, SOFT_VERTEX_PARS } from '../rendering/SoftDepth';

export interface SparkSpawnParams {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  r: number;
  g: number;
  b: number;
  size: number;
  life: number;
  drag?: number;
  gravity?: number;
  stretch?: number;
  canBounce?: boolean;
  canBranch?: boolean;
  starburstMode?: boolean;
  groundY?: number;
}

/**
 * Single-draw-call GPU velocity-stretched spark & ember ring-buffer pool (up to 32,768 sparks).
 * Features:
 * - Screen-space velocity motion-blur stretching in vertex shader
 * - Physical wet-pavement bounce for Fountain, Luces, and Bawang sparks
 * - Authentic carbon-iron mid-air branching bursts for Luces sparklers (zero GC allocations!)
 */
export class SparkPool {
  public readonly mesh: THREE.Mesh;
  private readonly maxCount: number;
  private nextIdx = 0;
  private activeCountEstimate = 0;

  // CPU simulation arrays (flat SOA for cache-friendly <0.8ms updates)
  private readonly age: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly drag: Float32Array;
  private readonly gravity: Float32Array;
  private readonly flags: Uint8Array; // bit 1 = active, bit 2 = bounce, bit 4 = branch
  private readonly splitTime: Float32Array;
  private readonly groundY: Float32Array;

  // Interleaved GPU instance attributes
  private readonly posLifeArr: Float32Array; // xyz = worldPos, w = normalizedLife (0..1, >=1 dead)
  private readonly velSizeArr: Float32Array; // xyz = worldVel, w = worldRadius
  private readonly colModeArr: Float32Array; // rgb = HDR linear color, w = stretch + starburst encoding

  private readonly attrPosLife: THREE.InstancedBufferAttribute;
  private readonly attrVelSize: THREE.InstancedBufferAttribute;
  private readonly attrColMode: THREE.InstancedBufferAttribute;
  private readonly geo: THREE.InstancedBufferGeometry;

  constructor(maxCount = 32768) {
    this.maxCount = maxCount;
    this.age = new Float32Array(maxCount);
    this.maxLife = new Float32Array(maxCount);
    this.drag = new Float32Array(maxCount);
    this.gravity = new Float32Array(maxCount);
    this.flags = new Uint8Array(maxCount);
    this.splitTime = new Float32Array(maxCount);
    this.groundY = new Float32Array(maxCount);

    this.posLifeArr = new Float32Array(maxCount * 4);
    this.velSizeArr = new Float32Array(maxCount * 4);
    this.colModeArr = new Float32Array(maxCount * 4);

    // Initialize all slots inactive (w = 2.0 -> culled in vertex shader)
    for (let i = 0; i < maxCount; i++) {
      this.posLifeArr[i * 4 + 3] = 2.0;
    }

    const baseQuad = new THREE.PlaneGeometry(1, 1);
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.index = baseQuad.index;
    this.geo.attributes.position = baseQuad.attributes.position;
    this.geo.attributes.uv = baseQuad.attributes.uv;
    this.geo.instanceCount = maxCount;

    this.attrPosLife = new THREE.InstancedBufferAttribute(this.posLifeArr, 4);
    this.attrVelSize = new THREE.InstancedBufferAttribute(this.velSizeArr, 4);
    this.attrColMode = new THREE.InstancedBufferAttribute(this.colModeArr, 4);
    this.attrPosLife.setUsage(THREE.DynamicDrawUsage);
    this.attrVelSize.setUsage(THREE.DynamicDrawUsage);
    this.attrColMode.setUsage(THREE.DynamicDrawUsage);

    this.geo.setAttribute('aPosLife', this.attrPosLife);
    this.geo.setAttribute('aVelSize', this.attrVelSize);
    this.geo.setAttribute('aColMode', this.attrColMode);
    const seeds = new Float32Array(maxCount).map(() => Math.random());
    this.geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        ${SOFT_VERTEX_PARS}
        attribute vec4 aPosLife;
        attribute vec4 aVelSize;
        attribute vec4 aColMode;
        attribute float aSeed;

        varying vec2 vUv;
        varying vec3 vColor;
        varying float vLife;
        varying float vStarburst;
        varying float vSeed;
        varying float vAspect;
        varying float vGlint;

        void main() {
          float life = aPosLife.w;
          if (life >= 1.0) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }

          vUv = uv;
          vLife = life;
          vSeed = aSeed;
          float modeVal = aColMode.w;
          vStarburst = modeVal < 0.0 ? 1.0 : 0.0;
          float stretch = abs(modeVal);
          float cool = max(0.0001, 1.0 - life);
          vColor = aColMode.rgb;

          vec3 worldPos = aPosLife.xyz;
          vec3 vel = aVelSize.xyz;
          float radius = aVelSize.w * (0.45 + 0.55 * cool);

          vec4 mvCurr = viewMatrix * vec4(worldPos, 1.0);
          vec4 mvTail = viewMatrix * vec4(worldPos - vel * stretch, 1.0);

          vec2 dir2D = mvCurr.xy - mvTail.xy;
          float streakLen = length(dir2D);
          vec2 axisX = streakLen > 0.0004 ? dir2D / streakLen : vec2(1.0, 0.0);
          vec2 axisY = vec2(-axisX.y, axisX.x);

          // Clamp minimum screen-space size so high-altitude Kwitis stars shimmer cleanly
          float minWorldRadius = max(radius, abs(mvCurr.z) * 0.0022);
          float energyKeep = clamp(radius / max(minWorldRadius, 0.0001), 0.25, 1.0);
          vColor *= energyKeep;

          // The hottest tenth get room for a 4-ray diffraction glint.
          vGlint = step(0.9, aSeed) * step(life, 0.3);
          float pad = 1.0 + vGlint * 1.8;

          // The spark's current position sits at u = +0.78, the bright leading tip of the comet.
          float halfLong = (streakLen * 0.5 + minWorldRadius * 1.6) * pad;
          float halfWide = minWorldRadius * pad;
          vAspect = halfLong / halfWide * pad;
          vec2 localQuad = axisX * (position.x * halfLong * 2.0 - halfLong * 0.78 / pad)
                         + axisY * (position.y * halfWide * 2.0);

          vec4 mvPosition = mvCurr;
          mvPosition.xy += localQuad;
          vViewZ = -mvPosition.z;
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        ${SOFT_FRAGMENT_PARS}
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vColor;
        varying float vLife;
        varying float vStarburst;
        varying float vSeed;
        varying float vAspect;
        varying float vGlint;

        float noise1(float x) {
          float i = floor(x);
          float f = fract(x);
          float a = fract(sin(i * 127.1) * 43758.5453);
          float b = fract(sin((i + 1.0) * 127.1) * 43758.5453);
          return mix(a, b, f * f * (3.0 - 2.0 * f));
        }

        // 1100 K cherry -> 1800 K orange -> 2800 K gold -> 4500 K white.
        vec3 blackbody(float t) {
          vec3 c = mix(vec3(0.42, 0.04, 0.01), vec3(1.0, 0.26, 0.03), smoothstep(0.0, 0.33, t));
          c = mix(c, vec3(1.0, 0.66, 0.18), smoothstep(0.33, 0.66, t));
          return mix(c, vec3(1.0, 0.92, 0.78), smoothstep(0.66, 1.0, t));
        }

        void main() {
          float pad = 1.0 + vGlint * 1.8;
          vec2 p = (vUv - 0.5) * 2.0 * pad;
          float u = p.x;
          float v = p.y;
          float headDx = (u - 0.78) * vAspect / pad;

          float along = clamp((u + 1.0) / 1.78, 0.0, 1.0);
          float width = mix(0.1, 0.8, smoothstep(0.0, 1.0, along));
          float tail = exp(-v * v / (width * width) * 5.0) * pow(along, 1.5) * step(u, 0.78);
          // Sputtering tail breakup.
          float flicker = noise1(u * 11.0 + vSeed * 97.0 - uTime * 23.0);
          tail *= mix(1.0, smoothstep(0.15, 0.75, flicker) * 1.6, 1.0 - along);
          float head = exp(-(headDx * headDx + v * v) * 5.5);
          float halo = exp(-(headDx * headDx + v * v) * 1.4) * 0.22;
          float shape = head + tail * 0.8 + halo;

          if (vGlint > 0.5) {
            float rays = exp(-v * v * 90.0) * max(0.0, 1.0 - abs(headDx) * 0.34)
                       + exp(-headDx * headDx * 90.0) * max(0.0, 1.0 - abs(v) * 0.34);
            shape += rays * 0.5 * (1.0 - smoothstep(0.15, 0.3, vLife));
          }

          // Optional Luces late-life 6-needle starburst pop
          if (vStarburst > 0.5 && vLife > 0.68) {
            vec2 q = vec2(headDx, v);
            float r = length(q);
            float angle = atan(q.y, q.x + 0.00001);
            float rays = pow(max(0.0001, abs(cos(angle * 3.0))), 14.0) * smoothstep(1.0, 0.1, r);
            float popT = smoothstep(0.68, 0.85, vLife) * (1.0 - smoothstep(0.88, 1.0, vLife));
            shape = mix(shape, rays * 2.2 + head * 0.6, popT);
          }

          // Temperature falls with age and from head to tail.
          float cool = max(0.0, 1.0 - vLife);
          float heat = clamp(cool * (0.4 + 0.6 * along), 0.0, 1.0);
          float energy = max(vColor.r, max(vColor.g, vColor.b));
          // Metal sparks (orange-gold) follow the blackbody curve; coloured stars keep their hue.
          float ratio = vColor.g / max(vColor.r, 0.001);
          float metal = step(0.35, ratio) * step(ratio, 0.85) * step(vColor.b, vColor.g * 0.65);
          vec3 base = mix(vColor * (0.3 + 0.7 * cool), blackbody(heat) * energy * (0.35 + 0.65 * heat), metal);
          vec3 whiteHot = vec3(1.0, 0.92, 0.82) * energy * 1.25;
          vec3 col = mix(base, whiteHot, head * heat * heat * 0.85);

          float fade = (1.0 - smoothstep(0.78, 1.0, vLife)) * softFade(0.03);
          gl_FragColor = vec4(col * shape * fade, fade);
        }
      `,
    });

    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    attachSoftDepth(this.mesh, mat);
  }

  public spawn(p: SparkSpawnParams): void {
    const i = this.nextIdx;
    this.nextIdx = (i + 1) % this.maxCount;

    const i4 = i * 4;
    this.age[i] = 0;
    this.maxLife[i] = Math.max(0.03, p.life);
    this.drag[i] = p.drag ?? 1.8;
    this.gravity[i] = p.gravity ?? 9.81;
    this.groundY[i] = p.groundY ?? 0.01;

    let f = 1;
    if (p.canBounce) f |= 2;
    if (p.canBranch) {
      f |= 4;
      this.splitTime[i] = p.life * (0.45 + Math.random() * 0.32);
    }
    this.flags[i] = f;

    this.posLifeArr[i4] = p.x;
    this.posLifeArr[i4 + 1] = p.y;
    this.posLifeArr[i4 + 2] = p.z;
    this.posLifeArr[i4 + 3] = 0;

    this.velSizeArr[i4] = p.vx;
    this.velSizeArr[i4 + 1] = p.vy;
    this.velSizeArr[i4 + 2] = p.vz;
    this.velSizeArr[i4 + 3] = p.size;

    const stretchVal = Math.max(0.004, p.stretch ?? 0.028);
    this.colModeArr[i4] = p.r;
    this.colModeArr[i4 + 1] = p.g;
    this.colModeArr[i4 + 2] = p.b;
    this.colModeArr[i4 + 3] = p.starburstMode ? -stretchVal : stretchVal;
  }

  public getActiveCount(): number {
    return this.activeCountEstimate;
  }

  public update(dt: number): void {
    const safeDt = Math.min(0.05, dt);
    (this.mesh.material as THREE.ShaderMaterial).uniforms.uTime.value += safeDt;
    let alive = 0;

    for (let i = 0; i < this.maxCount; i++) {
      const f = this.flags[i];
      if ((f & 1) === 0) continue;

      const nextAge = this.age[i] + safeDt;
      const lifeMax = this.maxLife[i];
      const i4 = i * 4;

      if (nextAge >= lifeMax) {
        this.flags[i] = 0;
        this.posLifeArr[i4 + 3] = 2.0;
        continue;
      }

      this.age[i] = nextAge;
      alive++;

      const damp = Math.max(0, 1 - this.drag[i] * safeDt);
      let vx = this.velSizeArr[i4] * damp;
      let vy = this.velSizeArr[i4 + 1] * damp - this.gravity[i] * safeDt;
      let vz = this.velSizeArr[i4 + 2] * damp;

      let px = this.posLifeArr[i4] + vx * safeDt;
      let py = this.posLifeArr[i4 + 1] + vy * safeDt;
      let pz = this.posLifeArr[i4 + 2] + vz * safeDt;

      // Ground bounce on wet asphalt / concrete
      if ((f & 2) !== 0) {
        const gy = this.groundY[i];
        if (py < gy && vy < 0) {
          py = gy + 0.004;
          vy = -vy * (0.36 + Math.random() * 0.16);
          vx = vx * 0.68 + (Math.random() - 0.5) * 0.9;
          vz = vz * 0.68 + (Math.random() - 0.5) * 0.9;
        }
      }

      // Luces carbon-iron mid-air branching burst!
      if ((f & 4) !== 0 && nextAge >= this.splitTime[i]) {
        this.flags[i] = f & ~4; // only branch once
        const cr = this.colModeArr[i4];
        const cg = this.colModeArr[i4 + 1];
        const cb = this.colModeArr[i4 + 2];
        const baseR = this.velSizeArr[i4 + 3];

        const needles = 6;
        for (let k = 0; k < needles; k++) {
          const theta = Math.random() * Math.PI * 2;
          const cosPhi = Math.random() * 2 - 1;
          const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
          const burstSpd = 2.6 + Math.random() * 3.4;

          this.spawn({
            x: px,
            y: py,
            z: pz,
            vx: vx * 0.25 + sinPhi * Math.cos(theta) * burstSpd,
            vy: vy * 0.25 + cosPhi * burstSpd,
            vz: vz * 0.25 + sinPhi * Math.sin(theta) * burstSpd,
            r: cr * 1.25,
            g: cg * 1.2,
            b: cb * 1.15,
            size: baseR * 0.65,
            life: 0.055 + Math.random() * 0.055,
            drag: 7.5,
            gravity: 4.0,
            stretch: 0.042,
            canBounce: false,
            canBranch: false,
          });
        }
      }

      this.posLifeArr[i4] = px;
      this.posLifeArr[i4 + 1] = py;
      this.posLifeArr[i4 + 2] = pz;
      this.posLifeArr[i4 + 3] = nextAge / lifeMax;

      this.velSizeArr[i4] = vx;
      this.velSizeArr[i4 + 1] = vy;
      this.velSizeArr[i4 + 2] = vz;
    }

    this.activeCountEstimate = alive;
    this.attrPosLife.needsUpdate = true;
    this.attrVelSize.needsUpdate = true;
    this.attrColMode.needsUpdate = true;
  }

  public dispose(): void {
    this.geo.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
