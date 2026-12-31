import * as THREE from 'three';
import { attachSoftDepth, SOFT_FRAGMENT_PARS, SOFT_VERTEX_PARS } from '../rendering/SoftDepth';

/** Instanced lit window: wooden frame, jalousie louvers, room depth, curtain glow and TV flicker. */
export function createJalousieMaterial(shopCounter = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 } }]),
    defines: shopCounter ? { SHOP_COUNTER: '' } : {},
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      varying vec2 vUv;
      varying float vSeed;
      void main() {
        vUv = uv;
        vec4 local = vec4(position, 1.0);
        vec3 origin = modelMatrix[3].xyz;
        #ifdef USE_INSTANCING
          origin = instanceMatrix[3].xyz;
          local = instanceMatrix * local;
        #endif
        vSeed = fract(sin(dot(origin.xz, vec2(12.9898, 78.233))) * 43758.5453);
        vec4 mvPosition = modelViewMatrix * local;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>
      uniform float uTime;
      varying vec2 vUv;
      varying float vSeed;

      float hash(float x) { return fract(sin(x * 91.7) * 43758.5453); }

      void main() {
        vec2 uv = vUv;
        // Room seen through the glass: brighter around a tungsten bulb, darker floor and corners.
        vec2 bulb = uv - vec2(0.3 + vSeed * 0.4, 0.82);
        vec3 room = vec3(1.0, 0.66, 0.3) * (0.28 + 1.5 * exp(-dot(bulb, bulb) * 5.0));
        room *= 0.45 + 0.55 * smoothstep(0.0, 0.55, uv.y);

        #ifdef SHOP_COUNTER
          // Shelves of bottles and sachets behind the sari-sari counter.
          float shelf = fract(uv.y * 3.0);
          float item = floor(uv.x * 26.0);
          float h = 0.35 + 0.45 * hash(item + floor(uv.y * 3.0) * 31.0);
          float goods = step(shelf, h) * step(0.12, fract(uv.x * 26.0));
          vec3 tint = 0.25 + 0.75 * vec3(hash(item), hash(item + 3.0), hash(item + 7.0));
          room = mix(room, room * tint * 0.7, goods);
          room *= 1.0 - 0.75 * step(shelf, 0.07);
          vec3 col = room * 1.9;
        #else
          // Curtain folds drawn to one side.
          float edge = vSeed > 0.5 ? uv.x : 1.0 - uv.x;
          float curtain = 1.0 - smoothstep(0.32, 0.4, edge);
          float fold = 0.65 + 0.35 * sin(edge * 62.0 + vSeed * 20.0);
          room = mix(room, vec3(0.95, 0.36, 0.2) * fold * (0.5 + vSeed), curtain * 0.85);

          // Some households are watching the countdown on TV.
          if (vSeed > 0.72) {
            float t = floor(uTime * 7.0 + vSeed * 50.0);
            float tv = exp(-dot(uv - vec2(0.7, 0.3), uv - vec2(0.7, 0.3)) * 7.0);
            room += vec3(0.25, 0.45, 0.95) * tv * (0.35 + hash(t));
          }

          // Horizontal glass louver slats, each catching a highlight on its lower lip.
          float slat = fract(uv.y * 8.0);
          float lip = smoothstep(0.0, 0.08, slat) * (1.0 - smoothstep(0.1, 0.2, slat));
          vec3 col = room * (0.72 + 0.28 * smoothstep(0.1, 0.9, slat)) * 1.55;
          col += vec3(0.35, 0.42, 0.5) * lip * 0.35;
          col *= 1.0 - 0.8 * (1.0 - smoothstep(0.015, 0.045, slat));

          // Wooden outer frame and centre mullion.
          vec2 q = min(uv, 1.0 - uv);
          float frame = max(1.0 - step(0.07, min(q.x, q.y)), 1.0 - step(0.028, abs(uv.x - 0.5)));
          // Just over half the rooms are dark: dim glass with a faint moonlit sheen.
          float lit = step(0.45, fract(vSeed * 7.31));
          vec3 darkGlass = vec3(0.006, 0.008, 0.010) * (0.6 + slat) + vec3(0.016, 0.02, 0.025) * lip;
          col = mix(darkGlass, col * (0.5 + 0.5 * fract(vSeed * 13.7)), lit);
          col = mix(col, vec3(0.055, 0.03, 0.016) * (0.8 + 0.4 * hash(floor(uv.y * 60.0))), frame);
        #endif

        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }
    `,
  });
}

/**
 * Volumetric lamp beam. The fragment shader walks the view ray through a cone of lit humid air and
 * adds up the light, so the beam has no surface and no hard edge, even with the camera inside it.
 */
export function createLightCone(
  apex: THREE.Vector3,
  radius: number,
  color: THREE.Color,
  strength: number,
): { mesh: THREE.Mesh; material: THREE.ShaderMaterial } {
  const height = apex.y;
  // Only a bounding volume. Its back faces are drawn, so it still covers the view from inside.
  const geo = new THREE.CylinderGeometry(radius, radius, height, 20, 1);
  geo.translate(0, -height / 2, 0);

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: color },
      uStrength: { value: strength },
      uApex: { value: apex.clone() },
      uRadius: { value: radius },
      uTime: { value: 0 },
      uNoise: { value: 1 },
    },
    vertexShader: /* glsl */ `
      ${SOFT_VERTEX_PARS}
      varying vec3 vWorld;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vec4 mvPosition = viewMatrix * world;
        vViewZ = -mvPosition.z;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      ${SOFT_FRAGMENT_PARS}
      uniform vec3 uColor;
      uniform float uStrength;
      uniform vec3 uApex;
      uniform float uRadius;
      uniform float uTime;
      uniform float uNoise;
      varying vec3 vWorld;

      float hash(vec3 p) { return fract(sin(dot(p, vec3(17.1, 113.5, 41.7))) * 43758.5453); }
      float noise(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        vec3 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i), hash(i + vec3(1, 0, 0)), u.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), u.x), u.y),
          mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), u.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), u.x), u.y),
          u.z);
      }

      // Light scattered at a point: soft across the beam, fading with distance from the bulb.
      float beam(vec3 p) {
        vec3 q = p - uApex;
        float drop = -q.y / uApex.y;
        if (drop <= 0.0 || drop >= 1.0) return 0.0;
        float across = length(q.xz) / mix(0.12, uRadius, drop);
        float core = max(0.0, 1.0 - across * across);
        return core * core * smoothstep(0.0, 0.06, drop) * pow(1.0 - drop, 1.3) / (0.35 + drop * 1.6);
      }

      void main() {
        vec3 toFragment = vWorld - cameraPosition;
        float exitDist = length(toFragment);
        vec3 dir = toFragment / exitDist;

        // Enter the bounding cylinder where the ray first crosses it, or at the eye when inside.
        vec2 o = cameraPosition.xz - uApex.xz;
        float a = max(dot(dir.xz, dir.xz), 1e-6);
        float b = dot(o, dir.xz);
        float disc = max(0.0, b * b - a * (dot(o, o) - uRadius * uRadius));
        float enterDist = max(0.0, (-b - sqrt(disc)) / a);

        // Stop at the first solid thing in the way.
        if (uSoftOn > 0.5) {
          float d = texture2D(uSceneDepth, gl_FragCoord.xy / uSceneRes).r;
          float sceneZ = (uCamNear * uCamFar) / (uCamFar - d * (uCamFar - uCamNear));
          exitDist = min(exitDist, sceneZ * exitDist / max(vViewZ, 0.001));
        }
        float span = exitDist - enterDist;
        if (span <= 0.0) discard;

        const int STEPS = 14;
        float stepLen = span / float(STEPS);
        // A different start per pixel turns banding into grain too fine to see.
        float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        float light = 0.0;
        for (int i = 0; i < STEPS; i++) {
          light += beam(cameraPosition + dir * (enterDist + (float(i) + jitter) * stepLen));
        }
        light *= stepLen;

        if (uNoise > 0.5) {
          vec3 q = (cameraPosition + dir * (enterDist + span * 0.5)) * 0.9 + vec3(uTime * 0.12, -uTime * 0.07, uTime * 0.05);
          light *= 0.7 + 0.6 * noise(q);
        }
        gl_FragColor = vec4(uColor * light * uStrength, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.position.copy(apex);
  mesh.renderOrder = 6;
  attachSoftDepth(mesh, material);
  return { mesh, material };
}
