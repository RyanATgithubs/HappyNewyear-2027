import * as THREE from 'three';

/**
 * Upgrades every material that uses three.js fog to humid height fog: dense near the street and
 * estero (y < 5 m), thinning toward the sky so aerial Kwitis bursts stay crisp.
 * Must run before any material compiles.
 */
export function installHeightFog(): void {
  THREE.ShaderChunk.fog_pars_vertex = /* glsl */ `
    #ifdef USE_FOG
      varying float vFogDepth;
      varying float vFogHeight;
    #endif
  `;
  THREE.ShaderChunk.fog_vertex = /* glsl */ `
    #ifdef USE_FOG
      vFogDepth = - mvPosition.z;
      // World height recovered from view space (the view matrix rotation is orthonormal).
      vFogHeight = dot( viewMatrix[ 1 ].xyz, mvPosition.xyz - viewMatrix[ 3 ].xyz );
    #endif
  `;
  THREE.ShaderChunk.fog_pars_fragment = /* glsl */ `
    #ifdef USE_FOG
      uniform vec3 fogColor;
      varying float vFogDepth;
      varying float vFogHeight;
      #ifdef FOG_EXP2
        uniform float fogDensity;
      #else
        uniform float fogNear;
        uniform float fogFar;
      #endif
    #endif
  `;
  THREE.ShaderChunk.fog_fragment = /* glsl */ `
    #ifdef USE_FOG
      float fogHeightMul = mix( 1.55, 0.3, smoothstep( 1.0, 18.0, vFogHeight ) );
      #ifdef FOG_EXP2
        float fogD = fogDensity * fogHeightMul * vFogDepth;
        float fogFactor = 1.0 - exp( - fogD * fogD );
      #else
        float fogFactor = smoothstep( fogNear, fogFar, vFogDepth ) * min( 1.0, fogHeightMul );
      #endif
      gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
    #endif
  `;
}
