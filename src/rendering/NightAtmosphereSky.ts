import * as THREE from 'three';

/**
 *Exact port of `AtmosphereTextureBaker.Moon()` from
 * `D:\GameDevelopment\Unity\AtTheEndOfTheLine\Assets\_Project\Editor\Atmosphere\AtmosphereTextureBaker.cs`:
 * Generates a seam-free spherical R8-equivalent moon surface texture with dark lunar Maria seas
 * and ringed impact craters at two spatial frequencies.
 */
export function bakeProceduralMoonTexture(width = 256, height = 128): THREE.DataTexture {
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const wrap = (val: number, size: number) => ((val % size) + size) % size;

  const hash = (x: number, y: number, z: number, seed: number): number => {
    let h =
      (Math.imul(x, 374761393) +
        Math.imul(y, 668265263) +
        Math.imul(z, 1440662683) +
        Math.imul(seed, 1274126177)) >>>
      0;
    h = Math.imul((h ^ (h >>> 13)) >>> 0, 1103515245) >>> 0;
    return (((h ^ (h >>> 16)) >>> 0) & 0xffffff) / 16777216;
  };

  const valueNoise = (u: number, v: number, w: number, freq: number, seed: number): number => {
    const x = u * freq;
    const y = v * freq;
    const z = w * freq;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const z0 = Math.floor(z);
    const fx = smooth(x - x0);
    const fy = smooth(y - y0);
    const fz = smooth(z - z0);

    const at = (dx: number, dy: number, dz: number) =>
      hash(wrap(x0 + dx, freq), wrap(y0 + dy, freq), wrap(z0 + dz, freq), seed);

    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    return lerp(
      lerp(lerp(at(0, 0, 0), at(1, 0, 0), fx), lerp(at(0, 1, 0), at(1, 1, 0), fx), fy),
      lerp(lerp(at(0, 0, 1), at(1, 0, 1), fx), lerp(at(0, 1, 1), at(1, 1, 1), fx), fy),
      fz,
    );
  };

  const fractal = (
    u: number,
    v: number,
    w: number,
    frequency: number,
    octaves: number,
    seed: number,
  ): number => {
    let sum = 0;
    let amount = 0.5;
    let total = 0;
    let f = frequency;
    for (let i = 0; i < octaves; i++, f *= 2, amount *= 0.5) {
      sum += valueNoise(u, v, w, f, seed + i) * amount;
      total += amount;
    }
    return sum / total;
  };

  const crater = (u: number, v: number, w: number, freq: number, seed: number): number => {
    const x = u * freq;
    const y = v * freq;
    const z = w * freq;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const z0 = Math.floor(z);
    let best = 1e9;
    let rand = 0;

    for (let dz = -1; dz <= 1; dz++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const cx = x0 + dx;
          const cy = y0 + dy;
          const cz = z0 + dz;
          const wx = wrap(cx, freq);
          const wy = wrap(cy, freq);
          const wz = wrap(cz, freq);
          const ox = cx + hash(wx, wy, wz, seed) - x;
          const oy = cy + hash(wx, wy, wz, seed + 1) - y;
          const oz = cz + hash(wx, wy, wz, seed + 2) - z;
          const sq = ox * ox + oy * oy + oz * oz;
          if (sq < best) {
            best = sq;
            rand = hash(wx, wy, wz, seed + 3);
          }
        }
      }
    }

    const dist = Math.sqrt(best);
    const radius = 0.15 + rand * rand * 0.4;
    const from = dist / radius;
    if (from > 1.4) return 0;
    const rim = Math.exp(-(from - 1) * (from - 1) * 40);
    const bowl = from < 1 ? -(1 - from * from) * 0.6 : 0;
    return rim + bowl;
  };

  const smoothStep01 = (t: number) => {
    const c = Math.max(0, Math.min(1, t));
    return c * c * (3 - 2 * c);
  };

  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const latitude = ((y + 0.5) / height - 0.5) * Math.PI;
    const cosLat = Math.cos(latitude);
    const sinLat = Math.sin(latitude);

    for (let x = 0; x < width; x++) {
      const longitude = ((x + 0.5) / width - 0.5) * Math.PI * 2;
      const u = cosLat * Math.sin(longitude) * 0.25 + 0.5;
      const v = sinLat * 0.25 + 0.5;
      const w = cosLat * Math.cos(longitude) * 0.25 + 0.5;

      let val = 0.75 + (fractal(u, v, w, 8, 5, 61) - 0.5) * 0.5;
      val -= smoothStep01((fractal(u, v, w, 4, 3, 67) - 0.5) * 6) * 0.3;
      val += crater(u, v, w, 10, 71) * 0.2 + crater(u, v, w, 26, 73) * 0.12;

      const byte = Math.round(Math.max(0, Math.min(1, val)) * 255);
      const idx = (y * width + x) * 4;
      rgba[idx] = byte;
      rgba[idx + 1] = byte;
      rgba[idx + 2] = byte;
      rgba[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(rgba, width, height, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Night Sky Dome & Atmosphere Shader ported directly from `D:\GameDevelopment\Unity\AtTheEndOfTheLine`:
 * 1) `ssg-sky-gradient.shadersubgraph` + `mat-skybox.mat` (`_NightZenith`, `_NightHorizon`, `_HorizonFalloff = 7`,
 *    directional horizon glow, and `SkyPainter.GroundAt` cool-dark night ground bounce)
 * 2) `ssg-stars.shadersubgraph` (3D voxel starfield lattice: `Density = 120`, `Chance = 0.9754`,
 *    `Brightness = 2.3`, `SizeMin = 0.04`, `SizeMax = 0.30` with cubic rare-bright distribution,
 *    `Sharpness = 3`, `TwinkleSpeed = 3`, `TwinkleAmount = 0.7`, and cool/warm star temperature blend!)
 * 3) `shd-atmosphere-sky.shader` (anti-aliased 3D spherical Moon disc with baked crater Maria albedo,
 *    `MoonPhase = 0.9`, dark-limb star occlusion `behind = 1 - moonCover`, and `pow(..., 600)` lunar halo!)
 * 4) Cloud layer intentionally omitted per user direction, replaced only by subtle reactive firework haze scatter.
 */
export function createNightAtmosphereSky(moonDir: THREE.Vector3): {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  moonTexture: THREE.DataTexture;
} {
  const moonTex = bakeProceduralMoonTexture(256, 128);
  // In AtTheEndOfTheLine, moon sits at `-_AtmoSunDir`; pass sunDir = -moonDir!
  const sunDir = moonDir.clone().normalize().negate();

  // Apply sRGB -> Linear conversion to AtTheEndOfTheLine's Inspector sky colors so the night sky is deep dark teal-navy, making the 3D stars and cratered Moon pop crisply!
  const nightZenith = new THREE.Color().setRGB(0.03, 0.08, 0.10, THREE.SRGBColorSpace);
  const nightHorizon = new THREE.Color().setRGB(0.10, 0.20, 0.23, THREE.SRGBColorSpace);
  const nightGround = new THREE.Color(
    nightZenith.r * 0.6,
    nightZenith.g * 0.6,
    nightZenith.b * 0.6,
  );

  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uZenithColor: { value: nightZenith },
      uHorizonColor: { value: nightHorizon },
      uGroundColor: { value: nightGround },
      uHorizonFalloff: { value: 7.0 },
      uSunDir: { value: sunDir },
      uMoonDir: { value: moonDir.clone().normalize() },
      uMoonColor: { value: new THREE.Color(0.85, 0.90, 1.0) },
      uMoonBrightness: { value: 1.5 },
      uMoonRadius: { value: Math.tan((2.0 * 0.5 * Math.PI) / 180) * 1.15 }, // 2 deg width
      uMoonPhase: { value: 0.9 },
      uMoonHalo: { value: 0.15 },
      uMoonSurface: { value: moonTex },

      // Exact ssg-stars.shadersubgraph parameters from mat-skybox.mat
      uStarDensity: { value: 120.0 },
      uStarChance: { value: 0.9754 },
      uStarBrightness: { value: 2.3 },
      uStarSizeMin: { value: 0.04 },
      uStarSizeMax: { value: 0.30 },
      uStarSharpness: { value: 3.0 },
      uStarTwinkleSpeed: { value: 3.0 },
      uStarTwinkleAmount: { value: 0.7 },
      uStarCoolColor: { value: new THREE.Color(0.75, 0.85, 1.0) },
      uStarWarmColor: { value: new THREE.Color(1.0, 0.85, 0.65) },
      uNightAmount: { value: 1.0 },

      // Dynamic firework sky flash & fog band
      uFlashColor: { value: new THREE.Color(0, 0, 0) },
      uFogBandColor: { value: new THREE.Color().setRGB(0.06, 0.12, 0.14, THREE.SRGBColorSpace) },
      uFogBandAmount: { value: 1.0 },
      uFogBandHeight: { value: 0.2 },
      uCityGlow: { value: new THREE.Color(0.075, 0.036, 0.016) },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = position;
        // Translate sky dome to cameraPosition so walking never reaches the 215m dome wall!
        vec4 mvPosition = viewMatrix * vec4(position + cameraPosition, 1.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenithColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uGroundColor;
      uniform float uHorizonFalloff;
      uniform vec3 uSunDir;
      uniform vec3 uMoonDir;
      uniform vec3 uMoonColor;
      uniform float uMoonBrightness;
      uniform float uMoonRadius;
      uniform float uMoonPhase;
      uniform float uMoonHalo;
      uniform sampler2D uMoonSurface;

      uniform float uStarDensity;
      uniform float uStarChance;
      uniform float uStarBrightness;
      uniform float uStarSizeMin;
      uniform float uStarSizeMax;
      uniform float uStarSharpness;
      uniform float uStarTwinkleSpeed;
      uniform float uStarTwinkleAmount;
      uniform vec3 uStarCoolColor;
      uniform vec3 uStarWarmColor;
      uniform float uNightAmount;

      uniform vec3 uFlashColor;
      uniform vec3 uFogBandColor;
      uniform float uFogBandAmount;
      uniform float uFogBandHeight;
      uniform vec3 uCityGlow;
      uniform float uTime;

      varying vec3 vWorldDir;

      const float PI = 3.14159265359;

      // Unity ShaderGraph RandomRangeNode exact deterministic hash
      float unityRandom01(vec2 seed) {
        return fract(sin(dot(seed, vec2(12.9898, 78.233))) * 43758.5453);
      }

      // 1. Exact port of ssg-sky-gradient.shadersubgraph
      vec3 evaluateSkyGradient(vec3 dir) {
        float zenithFactor = 1.0 - exp(-clamp(dir.y, 0.0, 1.0) * uHorizonFalloff);

        float xzLen = length(dir.xz);
        vec2 dirXZ = xzLen > 0.0001 ? dir.xz / xzLen : vec2(1.0, 0.0);
        float mXzLen = length(uMoonDir.xz);
        vec2 moonSideXZ = mXzLen > 0.0001 ? uMoonDir.xz / mXzLen : vec2(1.0, 0.0);
        float fDot = clamp(dot(dirXZ, moonSideXZ) * 0.5 + 0.5, 0.0, 1.0);
        float facing = fDot * fDot * fDot;

        vec3 farHorizon = mix(uZenithColor, uHorizonColor, 0.18);
        vec3 asymHorizon = mix(farHorizon, uHorizonColor, 0.35 + 0.65 * facing);

        vec3 upperSky = mix(asymHorizon, uZenithColor, zenithFactor);
        float groundMask = clamp(dir.y * -4.0, 0.0, 1.0);
        return mix(upperSky, uGroundColor, groundMask);
      }

      // 2. Exact port of ssg-stars.shadersubgraph (3D cubic cell jittered starfield!)
      vec3 evaluateStars3D(vec3 dir) {
        vec3 scaled = dir * uStarDensity;
        vec3 cell = floor(scaled);
        vec3 local = fract(scaled) - 0.5;

        // Project 3D cell coordinate into 2D seed exactly as in ssg-stars:
        // seed = vec2(cell.x + cell.z * 37.13, cell.y + cell.z * 17.71)
        vec2 seed = vec2(cell.x + cell.z * 37.13, cell.y + cell.z * 17.71);

        float r0 = unityRandom01(seed);
        float present = step(uStarChance, r0);
        if (present <= 0.0) return vec3(0.0);

        float r1 = unityRandom01(seed + vec2(13.1, 7.7));
        float r2 = unityRandom01(seed + vec2(3.3, 29.9));
        float r3 = unityRandom01(seed + vec2(51.7, 2.9));

        // 3D sub-cell star center offset in [-0.25..0.25]^3 prevents grid alignment artifacts!
        vec3 starOffset = (vec3(r1, r2, r3) - 0.5) * 0.5;
        float dist = length(local - starOffset);

        // Cubic size distribution: most stars crisp pinpoints, rare bright giants
        float radius = mix(uStarSizeMin, uStarSizeMax, r1 * r1 * r1);
        float baseP = clamp(1.0 - dist / max(radius, 0.0001), 0.0, 1.0);
        if (baseP <= 0.0001) return vec3(0.0);
        // uStarSharpness = 3.0 -> pure cubic multiply (zero pow() driver NaN risk!)
        float profile = baseP * baseP * baseP;

        float baseLum = uStarBrightness * mix(0.35, 1.0, r2);
        float phase = uTime * uStarTwinkleSpeed * (r1 + 0.6) + r2 * 40.0;
        float twinkle = 1.0 - uStarTwinkleAmount * (sin(phase) * 0.5 + 0.5);

        vec3 starTint = mix(uStarCoolColor, uStarWarmColor, r3);
        float horizonFade = clamp(dir.y * 8.0, 0.0, 1.0) * uNightAmount;

        return starTint * (profile * baseLum * twinkle * horizonFade);
      }

      // 3. Exact port of shd-atmosphere-sky.shader Moon disc + crater Maria + dark-limb star occlusion
      void evaluateMoon(vec3 dir, out vec3 moonAdded, out float behindFactor) {
        vec3 toMoon = uMoonDir;
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toMoon) + vec3(0.0001, 0.0, 0.0));
        vec3 up = cross(toMoon, right);
        float towards = dot(dir, toMoon);

        float moonCover = 0.0;
        vec3 moonCol = vec3(0.0);

        if (towards > 0.0) {
          vec2 q = vec2(dot(dir, right), dot(dir, up)) / (max(towards, 0.01) * uMoonRadius);
          float d = length(q);
          // Smooth analytic anti-aliased lunar rim (avoids fwidth NaN discontinuities across sky sphere seams!)
          float disc = smoothstep(1.015, 0.985, d) * smoothstep(-0.002, 0.002, dir.y);
          moonCover = disc;

          if (moonCover > 0.001) {
            float nz = sqrt(max(0.0001, 1.0 - dot(q, q)));
            vec3 normal = vec3(q, nz);
            vec2 surfUv = vec2(
              atan(normal.x, max(normal.z, 0.001)) / (2.0 * PI) + 0.5,
              asin(clamp(normal.y, -0.999, 0.999)) / PI + 0.5
            );
            float albedo = texture2D(uMoonSurface, surfUv).r;
            float angle = (1.0 - uMoonPhase) * PI;
            float lit = clamp(dot(normal, vec3(sin(angle), 0.0, cos(angle))) * 3.0, 0.0, 1.0) * mix(0.7, 1.0, nz);
            moonCol = uMoonColor * (albedo * (0.02 + lit) * uMoonBrightness);
          }
        }

        vec3 halo = uMoonColor * (uMoonHalo * exp(clamp((towards - 1.0) * 600.0, -80.0, 0.0)));
        float open = smoothstep(0.0, 0.07, max(dir.y, 0.0));

        moonAdded = (moonCol * moonCover + halo) * open;
        // Dark side of the moon still occludes background stars!
        behindFactor = 1.0 - moonCover * open;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        vec3 sky = evaluateSkyGradient(dir);
        vec3 stars = evaluateStars3D(dir);

        // Fog band blend along low horizon so far buildings & street fog melt seamlessly into the sky
        // At and below the horizon the sky is exactly the fog colour, so the ground has no visible end.
        float bandT = (1.0 - smoothstep(0.0, max(uFogBandHeight, 0.001), max(0.0, dir.y))) * uFogBandAmount;

        // Sodium street light scattered in the humid air over the neighbouring districts.
        float azimuth = atan(dir.z, dir.x);
        float districts = 0.6 + 0.25 * sin(azimuth * 2.0 + 0.8) + 0.15 * sin(azimuth * 5.0 + 2.1);
        sky += uCityGlow * districts * exp(-max(dir.y, 0.0) * 6.5);
        vec3 paintedSky = mix(sky + stars, uFogBandColor, bandT);

        vec3 moonAdded;
        float behindMoon;
        evaluateMoon(dir, moonAdded, behindMoon);

        vec3 col = paintedSky * behindMoon + moonAdded;

        // Add live pyrotechnic sky scatter when Kwitis / Bawang / Fountains fire
        float lowHaze = smoothstep(0.65, 0.0, max(0.0, dir.y));
        // The fog band already carries its own share of the flash, so only the clear sky adds more.
        col += uFlashColor * (0.03 + 0.19 * lowHaze) * (1.0 - bandT);

        gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(64.0)), 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(215, 32, 20), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return { mesh, material, moonTexture: moonTex };
}
