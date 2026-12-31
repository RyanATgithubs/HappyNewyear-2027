import * as THREE from 'three';

const NOISE = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
`;

/** Lighter flame: blue oxygen base, white-yellow inner tear, flickering orange tip. */
export function createFlameMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uBend: { value: 0 } },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uBend;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        float h = uv.y * uv.y;
        p.x += (uBend * 0.012 + sin(uTime * 13.0) * 0.0009) * h;
        p.z += sin(uTime * 17.0 + 1.3) * 0.0008 * h;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      ${NOISE}
      void main() {
        float x = (vUv.x - 0.5) * 2.0;
        float y = vUv.y;
        float n = noise(vec2(x * 3.0, y * 5.0 - uTime * 9.0));
        // Teardrop outline, ragged toward the tip.
        float width = sqrt(clamp(y * 3.2, 0.0, 1.0)) * (1.0 - smoothstep(0.3, 0.98, y + (n - 0.5) * 0.3 * y));
        float body = 1.0 - smoothstep(width * 0.55, width * 0.95 + 0.001, abs(x));
        float inner = (1.0 - smoothstep(0.0, width * 0.6 + 0.001, abs(x))) * (1.0 - smoothstep(0.25, 0.65, y));
        float blue = body * (1.0 - smoothstep(0.08, 0.32, y));
        vec3 orange = vec3(3.2, 1.25, 0.18) * body * smoothstep(0.1, 0.45, y);
        vec3 col = orange * (0.75 + n * 0.5) + vec3(4.6, 3.6, 1.7) * inner * smoothstep(0.04, 0.2, y)
                 + vec3(0.12, 0.32, 1.5) * blue;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/** Katol ember: grey porous ash crust with glowing fissures underneath. */
export function createEmberMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPulse: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec3 vLocal;
      void main() {
        vLocal = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uPulse;
      varying vec3 vLocal;
      ${NOISE}
      void main() {
        vec2 p = vec2(vLocal.x + vLocal.z * 0.7, vLocal.y - vLocal.z * 0.4) * 720.0;
        float n = noise(p) * 0.65 + noise(p * 2.3 + 7.0) * 0.35;
        float crack = 1.0 - smoothstep(0.02, 0.17, abs(n - 0.5));
        float pores = noise(p * 4.0);
        vec3 ash = vec3(0.11, 0.1, 0.095) * (0.5 + pores);
        float breathe = uPulse * (0.85 + 0.3 * noise(p * 0.6 + uTime * 2.0));
        vec3 glow = vec3(4.6, 1.2, 0.16) * breathe;
        gl_FragColor = vec4(mix(ash, glow, crack), 1.0);
      }
    `,
  });
}
