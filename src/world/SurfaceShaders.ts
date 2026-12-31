import * as THREE from 'three';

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

/** Mirror-slick puddles with a dark damp rim, crack lines, and subtle ripples. */
export function applyWetStreet(material: THREE.MeshStandardMaterial): void {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader =
      PUDDLE_GLSL +
      shader.fragmentShader
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          vec2 wetXZ = vPyroWorldPos.xz;
          float pN = puddleField(wetXZ);
          float puddleMask = smoothstep(0.56, 0.66, pN);
          float dampRim = smoothstep(0.47, 0.56, pN) * (1.0 - puddleMask);
          float crack = 1.0 - smoothstep(0.0, 0.022, abs(puddleNoise(wetXZ * 0.9 + 31.0) - puddleNoise(wetXZ * 2.3) * 0.35 - 0.32));
          crack *= smoothstep(0.45, 0.7, puddleNoise(wetXZ * 0.13 + 9.0));
          diffuseColor.rgb *= 0.8 + 0.4 * puddleNoise(wetXZ * 0.11);
          diffuseColor.rgb *= 1.0 - crack * 0.45;
          diffuseColor.rgb *= 1.0 - dampRim * 0.38;
          diffuseColor.rgb *= mix(1.0, 0.5, puddleMask);
          roughnessFactor = mix(roughnessFactor, 0.3, dampRim);
          roughnessFactor = mix(roughnessFactor, 0.05, puddleMask);`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          float pFlat = smoothstep(0.56, 0.68, puddleField(vPyroWorldPos.xz));
          vec3 worldUpView = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
          normal = normalize(mix(normal, worldUpView, pFlat * 0.96));
          vec2 ripple = vec2(
            puddleNoise(vPyroWorldPos.xz * 7.0) - puddleNoise(vPyroWorldPos.xz * 7.0 + vec2(5.2, 1.3)),
            puddleNoise(vPyroWorldPos.xz * 7.0 + vec2(2.8, 9.1)) - 0.5
          );
          normal = normalize(normal + (viewMatrix * vec4(ripple.x, 0.0, ripple.y, 0.0)).xyz * mix(0.05, 0.022, pFlat));`,
        );
  };
}

const WEATHER_PARS = /* glsl */ `
  varying vec3 vSurfaceNormal;
  vec2 gUvX, gUvY, gUvZ;
  vec3 gTriW;
  float gDamp;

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
export function applyWorldProjection(material: THREE.MeshStandardMaterial, triplanar: boolean): void {
  setTriplanar(material, triplanar);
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
          '#include <roughnessmap_fragment>',
          `float roughnessFactor = roughness * worldSample( roughnessMap ).g;
          roughnessFactor *= mix(1.0, 0.55, gDamp);`,
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `float metalnessFactor = metalness * worldSample( metalnessMap ).b;`,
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
