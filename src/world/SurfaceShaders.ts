import * as THREE from 'three';
import { SOIL_BEDS } from './PlantingPlan';

/** World-space rain puddle mask, shared by the street and the court paint so they line up. */
export const PUDDLE_GLSL = /* glsl */ `
  float puddleHash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float puddleNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(puddleHash(i), puddleHash(i + vec2(1.0, 0.0)), u.x),
      mix(puddleHash(i + vec2(0.0, 1.0)), puddleHash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }
  float puddleField(vec2 xz) {
    return puddleNoise(xz * 0.24) * 0.65 + puddleNoise(xz * 0.75) * 0.35;
  }
`;

/** Street lamps that line the kalsada beyond the playable area. The pole builder reads the same numbers. */
export const OUTER_LAMPS = { firstX: 34, spacing: 18, count: 6, northZ: -1.6, southZ: 3.9, height: 6.2 };

const glslFloat = (n: number) => n.toFixed(3);

/**
 * Lights the far street from evenly spaced lamps computed in closed form, so a dozen distant lamps
 * cost no real lights and no draw calls.
 */
const OUTER_LAMP_GLSL = /* glsl */ `
  vec3 outerLampLight(vec3 wp, vec3 n) {
    float ax = abs(wp.x);
    if (ax < ${glslFloat(OUTER_LAMPS.firstX - 14)}) return vec3(0.0);
    // The two lamps either side of this point, so their pools blend instead of switching.
    float slot = (ax - ${glslFloat(OUTER_LAMPS.firstX)}) / ${glslFloat(OUTER_LAMPS.spacing)};
    float sum = 0.0;
    for (int i = 0; i < 2; i++) {
      float k = floor(slot) + float(i);
      if (k < 0.0 || k > ${glslFloat(OUTER_LAMPS.count - 1)}) continue;
      float lampZ = mod(k, 2.0) < 0.5 ? ${glslFloat(OUTER_LAMPS.northZ)} : ${glslFloat(OUTER_LAMPS.southZ)};
      vec3 lamp = vec3(sign(wp.x) * (${glslFloat(OUTER_LAMPS.firstX)} + k * ${glslFloat(OUTER_LAMPS.spacing)}), ${glslFloat(OUTER_LAMPS.height)}, lampZ);
      vec3 toLamp = lamp - wp;
      float d2 = dot(toLamp, toLamp);
      float window = max(0.0, 1.0 - d2 / 256.0);
      sum += max(dot(n, toLamp / sqrt(d2)), 0.0) * window * window / (1.0 + d2 * 0.22);
    }
    return vec3(1.0, 0.62, 0.27) * (9.0 * sum);
  }
`;

const GROUND_PARS = /* glsl */ `
  uniform sampler2D uSoilMap;
  uniform sampler2D uSoilNormal;
  float gPaved;
  float gNear;

  // 1 on paving, 0 on packed soil: the barangay block plus the kalsada running out both ends.
  float pavedMask(vec2 p) {
    float ragged = (puddleNoise(p * 0.8) - 0.5) * 1.5 + (puddleNoise(p * 3.7) - 0.5) * 0.5;
    vec2 d = abs(p - vec2(0.0, 5.4)) - vec2(30.0, 24.2);
    float block = -max(d.x, d.y);
    float lane = 3.9 - abs(p.y - 1.1);
    float paved = smoothstep(-0.3, 0.3, max(block, lane) + ragged);
    // Planting beds cut into the paving, with only a slightly uneven edge beside their curbs.
    float bed = -100.0;
    ${SOIL_BEDS.map((b) => {
      const c = `vec2(${glslFloat((b.minX + b.maxX) / 2)}, ${glslFloat((b.minZ + b.maxZ) / 2)})`;
      const h = `vec2(${glslFloat((b.maxX - b.minX) / 2)}, ${glslFloat((b.maxZ - b.minZ) / 2)})`;
      return `d = abs(p - ${c}) - ${h}; bed = max(bed, -max(d.x, d.y));`;
    }).join('\n    ')}
    return min(paved, 1.0 - smoothstep(-0.1, 0.1, bed + ragged * 0.14));
  }
`;

/**
 * The one ground surface: wet cracked paving with mirror-slick puddles that breaks up into packed
 * soil and weeds, so no seam or edge shows where the playable area ends.
 */
export function applyWetStreet(
  material: THREE.MeshStandardMaterial,
  soil: { map: THREE.Texture; normalMap: THREE.Texture },
): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSoilMap = { value: soil.map };
    shader.uniforms.uSoilNormal = { value: soil.normalMap };
    shader.fragmentShader =
      PUDDLE_GLSL +
      OUTER_LAMP_GLSL +
      GROUND_PARS +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `vec2 wetXZ = vPyroWorldPos.xz;
          gPaved = pavedMask(wetXZ);
          gNear = 1.0 - smoothstep(14.0, 48.0, length(cameraPosition - vPyroWorldPos));
          // Second rotated, larger sample hides the texture tiling.
          vec2 farUv = mat2(0.8, -0.6, 0.6, 0.8) * vMapUv * 0.37 + 0.31;
          float breakup = smoothstep(0.3, 0.7, puddleNoise(wetXZ * 0.31 + 4.0));
          vec3 paving = mix(texture2D(map, vMapUv).rgb, texture2D(map, farUv).rgb, breakup * 0.75);
          vec3 soilCol = mix(texture2D(uSoilMap, wetXZ * 0.36).rgb, texture2D(uSoilMap, wetXZ.yx * 0.13).rgb, 0.4);
          float weeds = smoothstep(0.42, 0.68, puddleNoise(wetXZ * 0.4 + 17.0) * 0.6 + puddleNoise(wetXZ * 2.9) * 0.4);
          soilCol = mix(soilCol * 0.85, soilCol * vec3(0.42, 0.62, 0.24), weeds * 0.8);
          // Older repair patches of paler concrete, and dirt washed over the edges.
          float patchy = smoothstep(0.58, 0.62, puddleNoise(floor(wetXZ * 0.42) * 7.3)) ;
          paving *= mix(1.0, 1.35, patchy * 0.6);
          paving = mix(paving, soilCol, (1.0 - smoothstep(0.45, 0.8, puddleNoise(wetXZ * 0.17 + 40.0) + 0.25)) * 0.45);
          diffuseColor.rgb *= mix(soilCol, paving, gPaved);`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          roughnessFactor = mix(0.93, roughnessFactor, gPaved);
          float pN = puddleField(wetXZ);
          float puddleMask = smoothstep(0.56, 0.66, pN) * mix(0.55, 1.0, gPaved);
          float dampRim = smoothstep(0.47, 0.56, pN) * (1.0 - puddleMask);
          float crack = 1.0 - smoothstep(0.0, 0.022, abs(puddleNoise(wetXZ * 0.9 + 31.0) - puddleNoise(wetXZ * 2.3) * 0.35 - 0.32));
          crack *= smoothstep(0.45, 0.7, puddleNoise(wetXZ * 0.13 + 9.0)) * gPaved * gNear;
          diffuseColor.rgb *= 0.8 + 0.4 * puddleNoise(wetXZ * 0.11);
          diffuseColor.rgb *= 1.0 - crack * 0.45;
          diffuseColor.rgb *= 1.0 - dampRim * 0.38;
          diffuseColor.rgb *= mix(1.0, 0.5, puddleMask);
          roughnessFactor = mix(roughnessFactor, 0.3, dampRim);
          roughnessFactor = mix(roughnessFactor, mix(0.16, 0.05, gNear), puddleMask);`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          vec3 soilN = texture2D(uSoilNormal, wetXZ * 0.36).xyz * 2.0 - 1.0;
          vec3 soilView = normalize((viewMatrix * vec4(soilN.x, max(soilN.z, 0.2), soilN.y, 0.0)).xyz);
          normal = normalize(mix(soilView, normal, gPaved));
          float pFlat = smoothstep(0.56, 0.68, pN) * mix(0.55, 1.0, gPaved);
          vec3 worldUpView = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
          normal = normalize(mix(normal, worldUpView, max(pFlat * 0.96, (1.0 - gNear) * 0.7)));
          vec2 ripple = vec2(
            puddleNoise(wetXZ * 7.0) - puddleNoise(wetXZ * 7.0 + vec2(5.2, 1.3)),
            puddleNoise(wetXZ * 7.0 + vec2(2.8, 9.1)) - 0.5
          );
          normal = normalize(normal + (viewMatrix * vec4(ripple.x, 0.0, ripple.y, 0.0)).xyz * mix(0.05, 0.022, pFlat) * gNear);`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          totalEmissiveRadiance += diffuseColor.rgb * outerLampLight(vPyroWorldPos, vec3(0.0, 1.0, 0.0));`,
        );
  };
}

const WEATHER_PARS = /* glsl */ `
  varying vec3 vSurfaceNormal;
  vec2 gUvX, gUvY, gUvZ;
  vec3 gTriW;
  float gDamp;
  float gRust;

  float wHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  float wNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(wHash(i), wHash(i + vec2(1.0, 0.0)), u.x),
               mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float wFbm(vec2 p) {
    return wNoise(p) * 0.55 + wNoise(p * 2.7 + 13.0) * 0.3 + wNoise(p * 6.1 + 5.0) * 0.15;
  }

  void setupWorldUv() {
    vec3 n = normalize(vSurfaceNormal);
    vec3 wp = vPyroWorldPos / 2.2; // one texture tile = 2.2 m on every building
    vec3 s = sign(n + vec3(1e-4));
    gUvX = vec2(-wp.z * s.x, -wp.y);
    gUvY = vec2(wp.x, wp.z);
    gUvZ = vec2(wp.x * s.z, -wp.y);
    vec3 w = pow(abs(n), vec3(6.0));
    #ifdef PYRO_TRIPLANAR
      gTriW = w / (w.x + w.y + w.z);
    #else
      gTriW = w.x >= w.y && w.x >= w.z ? vec3(1.0, 0.0, 0.0) : (w.y >= w.z ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0));
    #endif
  }

  vec4 worldSample(sampler2D map_) {
    #ifdef PYRO_TRIPLANAR
      return texture2D(map_, gUvX) * gTriW.x + texture2D(map_, gUvY) * gTriW.y + texture2D(map_, gUvZ) * gTriW.z;
    #else
      return texture2D(map_, gTriW.x > 0.5 ? gUvX : (gTriW.y > 0.5 ? gUvY : gUvZ));
    #endif
  }

  // Whiteout blend of one projection's tangent normal onto the geometric normal.
  vec3 whiteout(vec3 t, vec3 tangent, vec3 bitangent, vec3 n) {
    return tangent * t.x + bitangent * t.y + n * max(t.z, 0.05);
  }

  vec3 worldNormalSample(sampler2D map_, vec2 scale) {
    vec3 n = normalize(vSurfaceNormal);
    vec3 s = sign(n + vec3(1e-4));
    vec3 acc = vec3(0.0);
    #ifdef PYRO_TRIPLANAR
      vec3 tx = texture2D(map_, gUvX).xyz * 2.0 - 1.0; tx.xy *= scale;
      vec3 ty = texture2D(map_, gUvY).xyz * 2.0 - 1.0; ty.xy *= scale;
      vec3 tz = texture2D(map_, gUvZ).xyz * 2.0 - 1.0; tz.xy *= scale;
      acc += whiteout(tx, vec3(0.0, 0.0, -s.x), vec3(0.0, 1.0, 0.0), n) * gTriW.x;
      acc += whiteout(ty, vec3(1.0, 0.0, 0.0), vec3(0.0, 0.0, -1.0), n) * gTriW.y;
      acc += whiteout(tz, vec3(s.z, 0.0, 0.0), vec3(0.0, 1.0, 0.0), n) * gTriW.z;
    #else
      vec3 t = worldSample(map_).xyz * 2.0 - 1.0; t.xy *= scale;
      vec3 tangent = gTriW.x > 0.5 ? vec3(0.0, 0.0, -s.x) : (gTriW.y > 0.5 ? vec3(1.0, 0.0, 0.0) : vec3(s.z, 0.0, 0.0));
      vec3 bitangent = gTriW.y > 0.5 ? vec3(0.0, 0.0, -1.0) : vec3(0.0, 1.0, 0.0);
      acc = whiteout(t, tangent, bitangent, n);
    #endif
    return normalize(acc);
  }
`;

/**
 * World-space (triplanar or box) projection so scaled InstancedMesh boxes never stretch their
 * textures, plus rising damp, rain streaks and macro grime. Requires the pyro light injection,
 * which declares vPyroWorldPos.
 */
export function applyWorldProjection(
  material: THREE.MeshStandardMaterial,
  triplanar: boolean,
  weathering?: 'rust' | 'peel',
): void {
  setTriplanar(material, triplanar);
  if (weathering) (material.defines ??= {})[weathering === 'rust' ? 'SURF_RUST' : 'SURF_PEEL'] = '';
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      `varying vec3 vSurfaceNormal;\n` +
      shader.vertexShader.replace(
        '#include <defaultnormal_vertex>',
        `#include <defaultnormal_vertex>
        vec3 surfaceN = objectNormal;
        #ifdef USE_INSTANCING
          mat3 surfaceBasis = mat3( instanceMatrix );
          surfaceN /= vec3( dot( surfaceBasis[0], surfaceBasis[0] ), dot( surfaceBasis[1], surfaceBasis[1] ), dot( surfaceBasis[2], surfaceBasis[2] ) );
          surfaceN = surfaceBasis * surfaceN;
        #endif
        vSurfaceNormal = normalize( mat3( modelMatrix ) * surfaceN );`,
      );

    shader.fragmentShader =
      WEATHER_PARS +
      OUTER_LAMP_GLSL +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `setupWorldUv();
          diffuseColor *= worldSample( map );

          vec3 wp = vPyroWorldPos;
          float vertical = 1.0 - smoothstep(0.5, 0.85, abs(normalize(vSurfaceNormal).y));
          float along = wp.x + wp.z;
          // Rising damp and street splash, with a ragged noise-driven tide line.
          float height = wp.y + (wFbm(vec2(along * 1.6, wp.y * 2.0)) - 0.5) * 0.55;
          gDamp = (1.0 - smoothstep(0.35, 0.95, height)) * vertical;
          float algae = (1.0 - smoothstep(0.05, 0.5, height)) * vertical * smoothstep(0.35, 0.7, wFbm(vec2(along * 3.0, wp.y * 4.0)));
          diffuseColor.rgb *= mix(1.0, 0.64, gDamp);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.55, 0.72, 0.42), algae);
          // Macro tonal variation and water runoff streaks.
          float macro = wFbm(vec2(along, wp.y - wp.x * 0.3) * 0.12 * 6.0);
          diffuseColor.rgb *= 0.72 + macro * 0.52;
          float streak = smoothstep(0.55, 0.85, wNoise(vec2(along * 5.0, wp.y * 0.22))) * wNoise(vec2(along * 1.3, wp.y * 0.9));
          diffuseColor.rgb *= 1.0 - streak * 0.38 * vertical;`,
        )
        .replace(
          '#include <color_fragment>',
          // After the per-house tint, so bare cement and rust do not take the paint colour.
          `#include <color_fragment>
          vec2 face = mix(wp.xz, vec2(along, wp.y), vertical);
          gRust = 0.0;
          #ifdef SURF_RUST
            // Rust blooms in patches and bleeds downhill along the corrugation.
            gRust = smoothstep(0.46, 0.68, wFbm(face * vec2(1.3, 0.55) + 3.0) + streak * 0.15);
            float rustLum = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
            vec3 rustCol = mix(vec3(0.62, 0.27, 0.11), vec3(0.3, 0.13, 0.07), wNoise(face * 5.0));
            diffuseColor.rgb = mix(diffuseColor.rgb * 0.62, rustCol * (0.25 + rustLum), gRust * 0.88);
          #endif
          #ifdef SURF_PEEL
            // Paint has flaked off to bare cement, mostly low on the wall, with a dark lifted edge.
            float peelN = wFbm(face * 0.9 + 21.0) * 0.72 + wNoise(face * 11.0) * 0.17 + wNoise(face * 27.0) * 0.11;
            peelN += (1.0 - smoothstep(0.0, 2.2, wp.y)) * 0.09;
            float peel = smoothstep(0.62, 0.65, peelN);
            float lip = smoothstep(0.595, 0.62, peelN) * (1.0 - peel);
            float cementLum = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.9, 0.82) * (cementLum * 0.72 + 0.02), peel * 0.8);
            diffuseColor.rgb *= 1.0 - lip * 0.3;
          #endif`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          totalEmissiveRadiance += diffuseColor.rgb * outerLampLight(vPyroWorldPos, normalize(vSurfaceNormal));`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `float roughnessFactor = roughness * worldSample( roughnessMap ).g;
          roughnessFactor *= mix(1.0, 0.55, gDamp);
          roughnessFactor = mix(roughnessFactor, 0.94, gRust);`,
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `float metalnessFactor = metalness * worldSample( metalnessMap ).b * (1.0 - gRust * 0.9);`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `normal = normalize( ( viewMatrix * vec4( worldNormalSample( normalMap, normalScale ), 0.0 ) ).xyz );`,
        )
        .replace(
          '#include <aomap_fragment>',
          `float ambientOcclusion = ( worldSample( aoMap ).r - 1.0 ) * aoMapIntensity + 1.0;
          reflectedLight.indirectDiffuse *= ambientOcclusion;
          reflectedLight.indirectSpecular *= ambientOcclusion;`,
        );
  };
}

export function setTriplanar(material: THREE.MeshStandardMaterial, triplanar: boolean): void {
  const defines = (material.defines ??= {});
  if (triplanar === 'PYRO_TRIPLANAR' in defines) return;
  if (triplanar) defines.PYRO_TRIPLANAR = '';
  else delete defines.PYRO_TRIPLANAR;
  material.needsUpdate = true;
}
