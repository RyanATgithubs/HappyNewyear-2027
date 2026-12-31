import * as THREE from 'three';

export const MAX_PYRO_LIGHTS = 16;

export interface TransientFlashInput {
  position: THREE.Vector3;
  color: THREE.Color;
  peakIntensity: number;
  range: number;
  duration: number;
  decayPower?: number;
}

interface ActiveTransientFlash {
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
  peakIntensity: number;
  range: number;
  age: number;
  duration: number;
  decayPower: number;
}

interface PersistentEmitter {
  id: number;
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
  intensity: number;
  range: number;
}

interface CandidateLight {
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
  intensity: number;
  range: number;
  score: number;
}

interface AssignedSlot {
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
  intensity: number;
  range: number;
  weightSum: number;
}

export interface PyroLightUniforms {
  uPyroPosRange: { value: THREE.Vector4[] };
  uPyroColor: { value: THREE.Vector4[] };
  uPyroActiveCount: { value: number };
}

/**
 * Fixed-size 16-slot GPU uniform light pool with spatial centroid merging.
 * Handles 50+ simultaneous Sinturon ni Hudas explosions with ZERO Three.js PointLight
 * mutations and ZERO runtime WebGL shader recompilations.
 *
 * Slot 0 is reserved exclusively for the player's handheld item (Katol / Luces / live fuse).
 */
export class PyroLightPool {
  public readonly uniforms: PyroLightUniforms;
  private maxActiveSlots: number;
  private flashes: ActiveTransientFlash[] = [];
  private persistent = new Map<number, PersistentEmitter>();
  private nextPersistentId = 1;

  private handheld = {
    active: false,
    x: 0,
    y: 0,
    z: 0,
    r: 1,
    g: 0.45,
    b: 0.12,
    intensity: 0,
    range: 1.2,
  };

  private skyTintAccum = new THREE.Color(0, 0, 0);
  private activeSlotCount = 0;

  constructor(maxActiveSlots = MAX_PYRO_LIGHTS) {
    this.maxActiveSlots = Math.min(MAX_PYRO_LIGHTS, Math.max(2, maxActiveSlots));
    this.uniforms = {
      uPyroPosRange: {
        value: Array.from({ length: MAX_PYRO_LIGHTS }, () => new THREE.Vector4(0, -100, 0, 0.001)),
      },
      uPyroColor: {
        value: Array.from({ length: MAX_PYRO_LIGHTS }, () => new THREE.Vector4(0, 0, 0, 0)),
      },
      uPyroActiveCount: { value: this.maxActiveSlots },
    };
  }

  public setMaxSlots(slots: number): void {
    this.maxActiveSlots = Math.min(MAX_PYRO_LIGHTS, Math.max(2, slots));
    this.uniforms.uPyroActiveCount.value = this.maxActiveSlots;
  }

  public setHandheldLight(
    pos: THREE.Vector3,
    color: THREE.Color,
    intensity: number,
    range: number,
  ): void {
    this.handheld.active = intensity > 0.001;
    this.handheld.x = pos.x;
    this.handheld.y = pos.y;
    this.handheld.z = pos.z;
    this.handheld.r = color.r;
    this.handheld.g = color.g;
    this.handheld.b = color.b;
    this.handheld.intensity = intensity;
    this.handheld.range = range;
  }

  public addTransientFlash(input: TransientFlashInput): void {
    this.flashes.push({
      x: input.position.x,
      y: input.position.y,
      z: input.position.z,
      r: input.color.r,
      g: input.color.g,
      b: input.color.b,
      peakIntensity: input.peakIntensity,
      range: input.range,
      age: 0,
      duration: Math.max(0.016, input.duration),
      decayPower: input.decayPower ?? 2.2,
    });
  }

  public createPersistentLight(
    pos: THREE.Vector3,
    color: THREE.Color,
    intensity: number,
    range: number,
  ): number {
    const id = this.nextPersistentId++;
    this.persistent.set(id, {
      id,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      r: color.r,
      g: color.g,
      b: color.b,
      intensity,
      range,
    });
    return id;
  }

  public updatePersistentLight(
    id: number,
    pos: THREE.Vector3,
    color: THREE.Color,
    intensity: number,
    range: number,
  ): void {
    const light = this.persistent.get(id);
    if (!light) return;
    light.x = pos.x;
    light.y = pos.y;
    light.z = pos.z;
    light.r = color.r;
    light.g = color.g;
    light.b = color.b;
    light.intensity = intensity;
    light.range = range;
  }

  public removePersistentLight(id: number): void {
    this.persistent.delete(id);
  }

  public getSkyFlashTint(): THREE.Color {
    return this.skyTintAccum;
  }

  public getActiveSlotCount(): number {
    return this.activeSlotCount;
  }

  public getVirtualEmitterCount(): number {
    return this.flashes.length + this.persistent.size + (this.handheld.active ? 1 : 0);
  }

  public update(dt: number, cameraPos: THREE.Vector3, mergeRadius = 1.5): void {
    // 1. Advance and prune transient flashes
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.age += dt;
      if (f.age >= f.duration) {
        this.flashes[i] = this.flashes[this.flashes.length - 1];
        this.flashes.pop();
      }
    }

    // 2. Clear all GPU uniform slots
    const posArr = this.uniforms.uPyroPosRange.value;
    const colArr = this.uniforms.uPyroColor.value;
    for (let i = 0; i < MAX_PYRO_LIGHTS; i++) {
      posArr[i].set(0, -100, 0, 0.001);
      colArr[i].set(0, 0, 0, 0);
    }

    let usedSlots = 0;
    this.skyTintAccum.setRGB(0, 0, 0);

    // 3. Slot 0: Always reserved for player's handheld Katol / Luces / live fuse
    if (this.handheld.active && this.handheld.intensity > 0.001) {
      posArr[0].set(this.handheld.x, this.handheld.y, this.handheld.z, this.handheld.range);
      colArr[0].set(
        this.handheld.r,
        this.handheld.g,
        this.handheld.b,
        this.handheld.intensity,
      );
      usedSlots = 1;
    }

    // 4. Gather and score all world candidates
    const candidates: CandidateLight[] = [];

    for (let i = 0; i < this.flashes.length; i++) {
      const f = this.flashes[i];
      const t = Math.min(1, f.age / f.duration);
      const intensity = f.peakIntensity * Math.pow(1 - t, f.decayPower);
      if (intensity <= 0.01) continue;

      const dx = f.x - cameraPos.x;
      const dy = f.y - cameraPos.y;
      const dz = f.z - cameraPos.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      const score = (intensity * f.range) / (1 + distSq * 0.06);

      candidates.push({
        x: f.x,
        y: f.y,
        z: f.z,
        r: f.r,
        g: f.g,
        b: f.b,
        intensity,
        range: f.range,
        score,
      });

      // Contribute high/bright bursts to ambient street haze flash
      const skyWeight = Math.min(0.35, intensity * 0.012 * (1 + Math.max(0, f.y) * 0.04));
      this.skyTintAccum.r += f.r * skyWeight;
      this.skyTintAccum.g += f.g * skyWeight;
      this.skyTintAccum.b += f.b * skyWeight;
    }

    for (const p of this.persistent.values()) {
      if (p.intensity <= 0.01) continue;
      const dx = p.x - cameraPos.x;
      const dy = p.y - cameraPos.y;
      const dz = p.z - cameraPos.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      const score = (p.intensity * p.range) / (1 + distSq * 0.06);

      candidates.push({
        x: p.x,
        y: p.y,
        z: p.z,
        r: p.r,
        g: p.g,
        b: p.b,
        intensity: p.intensity,
        range: p.range,
        score,
      });
    }

    // Sort highest perceptual score first
    candidates.sort((a, b) => b.score - a.score);

    // 5. Assign or centroid-merge into Slots 1..(maxActiveSlots - 1)
    const maxWorldSlots = this.maxActiveSlots - 1;
    const assigned: AssignedSlot[] = [];
    const mergeRadiusSq = mergeRadius * mergeRadius;

    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      let merged = false;

      for (let j = 0; j < assigned.length; j++) {
        const slot = assigned[j];
        const dx = c.x - slot.x;
        const dy = c.y - slot.y;
        const dz = c.z - slot.z;
        if (dx * dx + dy * dy + dz * dz <= mergeRadiusSq) {
          // Intensity-weighted spatial centroid merge
          const newWeight = slot.weightSum + c.intensity;
          const blend = c.intensity / newWeight;
          slot.x += (c.x - slot.x) * blend;
          slot.y += (c.y - slot.y) * blend;
          slot.z += (c.z - slot.z) * blend;
          slot.r = (slot.r * slot.weightSum + c.r * c.intensity) / newWeight;
          slot.g = (slot.g * slot.weightSum + c.g * c.intensity) / newWeight;
          slot.b = (slot.b * slot.weightSum + c.b * c.intensity) / newWeight;
          slot.intensity = Math.min(45, slot.intensity + c.intensity * 0.85);
          slot.range = Math.max(slot.range, c.range);
          slot.weightSum = newWeight;
          merged = true;
          break;
        }
      }

      if (!merged && assigned.length < maxWorldSlots) {
        assigned.push({
          x: c.x,
          y: c.y,
          z: c.z,
          r: c.r,
          g: c.g,
          b: c.b,
          intensity: c.intensity,
          range: c.range,
          weightSum: c.intensity,
        });
      }
    }

    for (let i = 0; i < assigned.length; i++) {
      const slotIdx = i + 1;
      const a = assigned[i];
      posArr[slotIdx].set(a.x, a.y, a.z, Math.max(0.25, a.range));
      colArr[slotIdx].set(a.r, a.g, a.b, a.intensity);
      usedSlots++;
    }

    this.activeSlotCount = usedSlots;
  }

  /**
   * Injects the 16-slot firework PBR diffuse + wet-specular lighting loop into any
   * MeshStandardMaterial while preserving existing onBeforeCompile hooks (e.g. ProcThreeTree wind).
   */
  public injectMaterial<T extends THREE.MeshStandardMaterial>(material: T, tag = ''): T {
    if (material.userData.__pyroLightsInjected) return material;
    material.userData.__pyroLightsInjected = true;

    const prevCompile = material.onBeforeCompile;
    const prevKey = material.customProgramCacheKey?.bind(material);

    material.customProgramCacheKey = () => {
      const base = prevKey ? prevKey() : '';
      return `${base}-pyro16-${tag}`;
    };

    material.onBeforeCompile = (shader, renderer) => {
      if (prevCompile) {
        prevCompile.call(material, shader, renderer);
      }

      shader.uniforms.uPyroPosRange = this.uniforms.uPyroPosRange;
      shader.uniforms.uPyroColor = this.uniforms.uPyroColor;
      shader.uniforms.uPyroActiveCount = this.uniforms.uPyroActiveCount;

      // Pass world position cleanly from vertex to fragment
      shader.vertexShader =
        `varying vec3 vPyroWorldPos;\n` +
        shader.vertexShader.replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
          vec4 pyroWp = vec4( transformed, 1.0 );
          #ifdef USE_INSTANCING
            pyroWp = instanceMatrix * pyroWp;
          #endif
          #ifdef USE_BATCHING
            pyroWp = batchingMatrix * pyroWp;
          #endif
          vPyroWorldPos = ( modelMatrix * pyroWp ).xyz;`,
        );

      shader.fragmentShader =
        `varying vec3 vPyroWorldPos;
        uniform vec4 uPyroPosRange[${MAX_PYRO_LIGHTS}];
        uniform vec4 uPyroColor[${MAX_PYRO_LIGHTS}];
        uniform int uPyroActiveCount;\n` +
        shader.fragmentShader.replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
          {
            float pyroViewLen = length( vViewPosition );
            vec3 pyroViewDir = pyroViewLen > 0.0001 ? vViewPosition / pyroViewLen : vec3( 0.0, 0.0, 1.0 );
            float pyroRough = clamp( material.roughness, 0.04, 1.0 );
            float specPower = mix( 180.0, 6.0, pyroRough * pyroRough );
            float specNorm = ( specPower + 2.0 ) * 0.045;

            for ( int i = 0; i < ${MAX_PYRO_LIGHTS}; i ++ ) {
              if ( i >= uPyroActiveCount ) break;
              vec4 pCol = uPyroColor[ i ];
              if ( pCol.w <= 0.002 ) continue;

              vec4 pPos = uPyroPosRange[ i ];
              vec3 toLightWorld = pPos.xyz - vPyroWorldPos;
              float distSq = dot( toLightWorld, toLightWorld );
              float rangeSq = pPos.w * pPos.w;
              if ( distSq >= rangeSq ) continue;

              float dist = sqrt( max( 0.0, distSq ) );
              vec3 lDirViewRaw = ( viewMatrix * vec4( toLightWorld / max( dist, 0.0001 ), 0.0 ) ).xyz;
              float lDirViewLen = length( lDirViewRaw );
              vec3 lDirView = lDirViewLen > 0.0001 ? lDirViewRaw / lDirViewLen : vec3( 0.0, 1.0, 0.0 );
              float nDotL = max( dot( geometryNormal, lDirView ), 0.0 );
              if ( nDotL <= 0.0 ) continue;

              // Smooth physically-plausible inverse-square window attenuation + AtTheEndOfTheLine logarithmic night distance dim
              float ratio = dist / max( pPos.w, 0.001 );
              float window = max( 0.0, 1.0 - ratio * ratio );
              float atten = ( window * window ) / ( 1.0 + distSq * 0.85 );
              vec3 irradiance = pCol.rgb * ( pCol.w * atten * nDotL );

              reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );

              vec3 halfRaw = lDirView + pyroViewDir;
              float halfLen = length( halfRaw );
              vec3 halfVec = halfLen > 0.0001 ? halfRaw / halfLen : pyroViewDir;
              float nDotH = max( dot( geometryNormal, halfVec ), 0.0001 );
              float specLobe = min( pow( nDotH, specPower ) * specNorm, 64.0 );
              reflectedLight.directSpecular += irradiance * mix( material.specularColor, vec3( 1.0 ), 0.35 ) * specLobe;
            }
            // AtTheEndOfTheLine NightDistanceDim: subtle logarithmic ambient distance falloff (8m..140m)
            // keeps distant shanties moody while bright direct firework flashes punch right through!
            float camDist = length( cameraPosition - vPyroWorldPos );
            float dimT = clamp( log2( max( camDist, 8.0 ) / 8.0 ) / 4.12928, 0.0, 1.0 );
            float dimShare = clamp( dimT * dimT * ( 3.0 - 2.0 * dimT ), 0.0001, 1.0 );
            float nightDim = exp2( -2.1844 * dimShare );
            reflectedLight.indirectDiffuse *= nightDim;
            reflectedLight.indirectSpecular *= mix( 1.0, nightDim, 0.65 );
          }`,
        );
    };

    material.needsUpdate = true;
    return material;
  }
}
