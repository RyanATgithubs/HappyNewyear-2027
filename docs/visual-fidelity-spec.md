# Sinturon ni Hudas — Visual Fidelity & Texture Overhaul Specification

This document specifies the visual, shader, texture, and post-processing upgrades needed to replace the current flat, stretched, and low-detail look with a realistic, atmospheric Filipino New Year's Eve (*Media Noche*) night scene while holding **60 FPS** on Desktop High and **45–60 FPS** on Laptop/Mobile Medium.

---

## 0. Root-Cause Audit (Why It Looks Bad Today)

| Complaint | Exact Root Cause in Current Code |
| :--- | :--- |
| **1. Fire lights look like stretched textures** | `src/vfx/SparkPool.ts` renders every spark as a single velocity-stretched quad with a symmetric mathematical oval (`exp(-r*r*7.5)`), so fast sparks look like stretched pills. There is no turbulent flash-powder fireball layer. `KatolIgniterView.ts` uses a flat `ConeGeometry` for the lighter flame and a flat `SphereGeometry` for the ember. All firecracker props (`ThrowablesItem.ts`, `FountainItem.ts`, `RocketsItem.ts`, `SinturonItem.ts`, `LucesItem.ts`) use untextured solid colors. |
| **2. Environment looks like flat "Roblox" blocks** | `src/world/BarangayBuilder.ts` scales a `1×1×1` `BoxGeometry` to different building dimensions (`5.8m` to `12m`), which stretches fixed `[0,1]` UVs unevenly across walls and roofs. Secondary materials (`darkSteel`, `rubberTire`, `plasticBlue`, `monoblocWhite`) have zero textures. Windows and the basketball court use unlit `MeshBasicMaterial` stickers. Walls have no street-level rising damp, rain streaks, macro variation, curbs, or trim. |
| **3. Flat lighting & missing high-fidelity effects** | `src/rendering/RendererPipeline.ts` has **no Ambient Occlusion pass** (despite `docs/design-spec.md` planning `N8AO/GTAO`), no anti-aliasing pass (`SMAA`), no dithering to prevent dark-sky banding, only one blurry `1024×1024` moon shadow map stretched over `76m × 76m`, and no volumetric streetlight cones or height-based fog. |
| **4. Smoke & VFX textures look really bad** | `src/vfx/LitSmokePool.ts` uses a single static `128×128` blurry circular blob rotated on every puff. It has **no depth-buffer soft-particle fade** (only a `y = 0` check), so smoke clips with razor-sharp lines into walls and props. Puffs fade uniformly like ghost stickers instead of eroding into wisps. Ground scorch decals (`DecalAndDebrisPools.ts`) are `128×128` unlit `MeshBasicMaterial` circles. |

---

## 1. Pillar 1 — Realistic Firecracker Lights, Sparks & 3D Prop Textures

### 1.1 Tapered Comet Sparks & Blackbody Cooling (`src/vfx/SparkPool.ts`)
Replace the symmetric stretched oval with a physically believable molten-metal streak shader:
- **Asymmetric Teardrop / Comet Profile:** Place the brightest, sharpest pinpoint core at the **leading tip** (`u = +0.78`) and taper both width and brightness smoothly down to a razor-thin tail (`u = -1.0`).
- **Per-Spark Flicker & Tail Breakup:** Pass a per-instance random seed (`aSeed`) and modulate the tail with high-frequency 1D noise along the streak length so sparks sputter and sparkle instead of looking like smooth plastic rods.
- **Blackbody Temperature Curve:** Drive color along both particle lifetime and head-to-tail position: white-hot core (`4500K`) -> bright gold-yellow (`2800K`) -> deep orange (`1800K`) -> dim cherry-red ember (`1100K`).
- **Micro-Sparks & Secondary Glint:** Keep the existing mid-air carbon-iron branching for *Luces* and *Fountains*, but add a subtle crisp cross-glint (`4-ray` optical diffraction spike) only on the hottest `10%` of sparks.

### 1.2 New Combustion Flash & Plasma Fireball Pool (`src/vfx/FireballFlashPool.ts`)
Add a dedicated single-draw-call instanced billboard pool (`256` max instances) for actual combustion and ignition visuals:
- **`4×4` (16-Frame) Turbulent Fireball / Flash-Powder Flipbook (`KTX2`, `1024×1024`):**
  - **R channel:** High-contrast turbulent plasma density.
  - **G channel:** Temperature gradient (hot core vs cooler smoky rim).
  - **B channel:** Alpha-erosion mask for crisp breakup.
- **Usage Across Items:**
  - **Bawang / Triangulo / Sinturon Blasts:** Spawn a `60–140 ms` blinding flash-powder fireball core + a brief `90 ms` horizontal optical glare streak (`anamorphic lens flash`) on heavy *Bawang* blasts.
  - **Fountain Base Plasma:** Spawn continuous rising turbulent plasma tongues at the nozzle (`0.15m–0.45m` tall) tinted by the active barium-green / strontium-crimson / gold stage.
  - **Kwitis & Baby Rocket Motor:** Spawn a tight fiery exhaust plume below the clay choke during launch and climb.
- **Depth-Buffer Soft Blending:** Reads the scene depth texture so ground blasts never clip harshly through the pavement or walls.

### 1.3 Animated Igniter Flame & Smoldering Ember (`src/weapons/KatolIgniterView.ts`)
- **Disposable Lighter Flame:** Replace the solid `ConeGeometry` with a custom double-crossed/billboarded **layered flame shader**: translucent blue oxygen-rich base, bright HDR yellow-white inner tear, and animated simplex-noise flickering orange tip that bends gently with camera movement.
- **Katol Ember Tip:** Replace the flat orange sphere with a textured charcoal-ash cap + pulsing incandescent crack shader (dark gray porous ash crust with glowing `1100°C` orange-red fissures underneath).

### 1.4 Textured 3D Firecracker Props (Shared `1024×1024` KTX2 Pyro Atlas)
Bake a single packed PBR atlas (`pyro_props_albedo.ktx2`, `pyro_props_normal.ktx2`, `pyro_props_orm.ktx2`) in `scripts/build-assets.mjs` and UV-map every firecracker mesh to it:
- **Bawang:** Woven *abaca* hemp twine criss-cross normal & fibrous tan albedo.
- **Small Triangulo:** Folded Filipino newsprint (*dyaryo*) with faint printed ink columns, creases, and red-dipped fuse corner.
- **El Diablo / Sinturon ni Hudas:** Crinkled crimson tissue paper, gold-stamped Chinese/Bocaue character band, and chalky gray clay end-plugs.
- **Fountain & Kwitis:** Festive red-and-gold metallic foil wrapper (`metalness: 0.75`) with paper seams and split-bamboo grain on the sticks.
- **Luces:** Coarse sparkling gray iron-filings slurry (high-frequency micro-normal) transitioning to pitted black oxidized slag crust.

---

## 2. Pillar 2 — Realistic Environment Textures & Anti-"Roblox" Architecture

### 2.1 World-Space Triplanar Mapping (`src/world/BarangayMaterials.ts`)
Eliminate stretched/warped UVs on all scaled `InstancedMesh` buildings (`plaster`, `chb`, `wood`, `yero`):
- Inject a lightweight **world-space triplanar UV projection** (using `vPyroWorldPos` and world-space geometric normal `vWorldNormal`) into the `onBeforeCompile` hook of the 4 building materials.
- Every wall, roof, and awning samples textures at a consistent real-world scale (e.g., `1.0` UV tile = `2.2m`), regardless of whether a house is `5.8m` or `12.0m` wide.
- Preserve existing `normalMap`, `aoMap`, `roughnessMap`, and `metalnessMap` quality using triplanar normal blending (UDN/Whiteout blend) on High tier and dominant-axis box projection (1 texture fetch instead of 3) on Medium tier.

### 2.2 Macro Weathering, Rising Damp & Wet-Street Realism (`src/world/BarangayMaterials.ts`)
Break up repeating wallpaper tiling and flat plastic surfaces with procedural world-space weathering in the fragment shader:
- **Rising Damp & Street Splash Zone (`y = 0.0m .. 0.95m`):** Darken albedo by `25–40%` and lower roughness near the pavement (`y < 0.85m`) using noise-modulated height, mimicking tropical rain splash and moss/algae stains at the base of concrete walls.
- **Macro Grime & Eave Streaks:** Multiply albedo by a low-frequency world-space FBM (`scale ~0.12/m`) and vertical streak noise so large walls have natural tonal variation and water-runoff marks.
- **Upgraded Wet Asphalt & Puddles:**
  - Replace `clean_asphalt` with a grittier weathered concrete/asphalt texture (e.g., Poly Haven `asphalt_02` or `concrete_floor_worn_001` mixed with macro crack detail).
  - Add **micro-puddle ripples / subtle normal variation** and **crisp specular edge rings** (damp dark concrete border around mirror-smooth `roughness = 0.05` puddles) so overhead parols and fireworks reflect dramatically across the street.

### 2.3 Real PBR Textures for Secondary Props & Lit Surfaces
Eliminate every remaining untextured "Roblox plastic" material:
- **New KTX2 PBR Sets (via `scripts/build-assets.mjs` from Poly Haven CC0):**
  - `metal_painted`: Chipped, slightly rusted steel for the barangay gate, basketball pole, tricycle frame, and store security bars (`rehas`).
  - `rubber_tread`: Grimy weathered tire rubber with normal tread relief for roof tires and tricycle wheels.
  - `concrete_curb`: Worn poured concrete for sidewalks, estero parapet, and Meralco utility poles.
  - `plastic_scuffed`: Subtle micro-roughness scratches & grime for blue 200L water drums and white *monobloc* chairs.
- **Lit PBR Basketball Court (`BarangayBuilder.ts`):** Convert the court overlay from unlit `MeshBasicMaterial` to a `MeshStandardMaterial` (injected into `PyroLightPool`) with worn-paint alpha mask so street cracks, puddles, moon shadows, and firework flashes show through the court paint naturally.
- **Procedural Lit Jalousie Window Shader (`BarangayBuilder.ts`):** Replace flat yellow `MeshBasicMaterial` window planes with a custom instanced shader rendering wooden window frames, horizontal glass jalousie louver slats, interior room depth gradient, warm tungsten curtain glow, and subtle TV-flicker variation per house.

### 2.4 Architectural Silhouette & Grounding Details (`src/world/BarangayBuilder.ts`)
Add low-draw-call instanced architectural trim so buildings stop reading as bare boxes:
- **Raised Concrete Sidewalks & Curbs (`0.14m` tall):** Frame the main *kalsada* and narrow *eskinitas*, with drainage grates along the gutter line.
- **Structural Trim:** Corner concrete pilasters, concrete door/window lintels, recessed dark wooden/metal doorways, PVC rainwater downspouts along building corners, and rooftop silhouettes (elevated blue water tanks, aluminum TV antennas).
- **Contact Shadow Decals:** Place soft dark ambient grounding decals under the tricycle, water drums, wooden crate, and house bases so objects sit firmly on the wet concrete.

---

## 3. Pillar 3 — Atmosphere, Ambient Occlusion & High-Fidelity Lighting

### 3.1 Real-Time Ambient Occlusion (`N8AO` / `GTAO`)
Add genuine screen-space ambient occlusion to `src/rendering/RendererPipeline.ts`:
- **Desktop High Tier:** Integrate **`n8ao`** (`N8AOPostPass`) directly into the `pmndrs/postprocessing` `EffectComposer` before `EffectPass`:
  - `halfRes: true` (renders AO at half resolution with a bilateral depth-aware denoiser — costs `~1.0–1.5 ms` at 1080p).
  - `aoRadius: 1.6`, `distanceFalloff: 1.2`, `intensity: 2.2`, `color: 0x05080d` (cool deep night crevice tint).
  - Grounds every curb, wall corner, tire, chair leg, and narrow *eskinita* crevice immediately.
- **Laptop/Mobile Medium Tier:** Disable real-time `N8AO` and rely on baked vertex/contact AO + ground shadow decals to preserve 60 FPS.

### 3.2 Shadow Rig & Volumetric Night Lights
- **Sharper Moon Shadows (High Tier):** Increase moon shadow map to `2048×2048`, tighten the frustum (`d = 28`, snapped to texel increments following the player's XZ position so shadows stay crisp everywhere without shimmering), and tune `normalBias = 0.025`.
- **Hero Practical Shadows:** Enable `castShadow = true` (`512×512`) on the Sari-Sari store point light (High tier) so the steel `rehas` bars and chairs cast warm dramatic shadows onto the wet street.
- **Volumetric Streetlamp & Store Light Cones:** Add lightweight custom-shader cone meshes under the 3 gooseneck streetlamps and Sari-Sari store awning using Fresnel edge fade + depth-buffer soft intersection + drifting tropical humidity noise. Zero extra shadow cost, massive atmospheric payoff.
- **Height-Based Humid Night Fog:** Upgrade the scene's flat `FogExp2` via a shared fog shader chunk so mist is denser near the ground and estero canal (`y < 5m`) while keeping the upper sky and aerial *Kwitis* bursts crystal clear.

### 3.3 Post-Processing Polish (`src/rendering/RendererPipeline.ts`)
Upgrade the `EffectComposer` pass stack:
1. `RenderPass` (Half-Float HDR + depth texture export for soft particles & AO)
2. `N8AOPostPass` *(High tier only)*
3. `EffectPass`:
   - **`SMAAEffect`** (Subpixel Morphological Anti-Aliasing — eliminates jagged shimmering on the 95 overhead Meralco wires and thin bamboo sticks)
   - **`BloomEffect`** (Mipmap blur, `luminanceThreshold: 1.05`, `luminanceSmoothing: 0.28`, `intensity: 0.78`, `radius: 0.74`)
   - **`ChromaticAberrationEffect`** (Blast trauma radial kick)
   - **`VignetteEffect`** (Subtle `darkness: 0.36`, `offset: 0.32` for cinematic night framing)
   - **`ToneMappingEffect`** (`ToneMappingMode.AGX` with 1-LSB dithering enabled to eliminate dark-sky 8-bit banding)

---

## 4. Pillar 4 — Volumetric-Style VFX Textures (Smoke & Scorch)

### 4.1 `8×8` (64-Frame) Animated Sulfur Smoke Flipbook + Directional Lighting (`src/vfx/LitSmokePool.ts`)
Replace the single `128×128` circular noise texture with a **two-atlas `KTX2` flipbook system** generated at build time in `scripts/build-assets.mjs` (or baked from high-res multi-octave curl/Worley cloud volume slices):
- **Smoke Density & Erosion Atlas (`smoke_flipbook_density.ktx2`, `1024×1024` High / `512×512` Med, `8×8` grid):**
  - **R:** Billowing cloud density (Worley + FBM cauliflower puffs, zero circular border artifacts).
  - **G:** Fine wispy turbulence noise used for **alpha-erosion dissipation**.
  - **B:** Internal thickness / optical depth (thick dark center, thin translucent edges).
- **Smoke Directional Lighting Atlas (`smoke_flipbook_normal.ktx2`, `1024×1024` High / `512×512` Med, `8×8` grid):**
  - Stores high-detail perturbed puff normals + ambient self-occlusion in `A` so puffs have real 3D cauliflower depth under moonlight and firework flashes.
- **Shader Upgrades in `LitSmokePool.ts`:**
  - **Frame-Blended Flipbook Playback:** Each puff advances smoothly through frames `0..63` over its lifetime with `mix(sampleFrameA, sampleFrameB, frac)` and randomized start offset/mirroring so no two puffs ever look identical.
  - **True Depth-Buffer Soft Particles:** Sample the scene depth texture (`uSceneDepth`), linearize both scene depth and fragment depth, and compute `softDepth = smoothstep(0.0, 0.55, sceneDepth - fragDepth)`. Completely eliminates hard clipping against walls, buildings, bottles, and streets!
  - **Wispy Alpha-Erosion Dissipation:** As `life` progresses from `0.4 -> 1.0`, erode `density` against the wispy `G` noise channel (`smoothstep(erodeThreshold, erodeThreshold + 0.25, density)`) so smoke shreds into realistic sulfur wisps instead of fading like a flat sticker.
  - **Multi-Light Subsurface Scattering:** Combine **Henyey-Greenstein forward scattering** (bright glowing rims when a firecracker explodes *behind* a smoke cloud) with **wrapped normal diffuse** and **dark self-shadowed undersides** so thick *Sinturon ni Hudas* smoke banks look genuinely volumetric!
  - **Curl-Noise Wind Drift:** Perturb smoke particle velocity with a lightweight 3D trigonometric curl field so plumes swirl organically down the *eskinitas*.

### 4.2 Lit PBR Ground Scorch & Ash Decals (`src/vfx/DecalAndDebrisPools.ts`)
- Upgrade scorch decal texture from `128×128` sine-wave star to a **`512×512` KTX2 PBR decal** with realistic radial blast streaks, gritty soot speckles, and chalky white potassium-ash center.
- Switch `decalMat` from unlit `MeshBasicMaterial` to a `MeshStandardMaterial` injected into `PyroLightPool` (`roughness: 0.96` so dry ash breaks up the wet puddle reflection beneath it!).

---

## 5. Graphics Tier Performance Matrix

| Feature | Desktop High (`60 FPS` Target) | Laptop / Mobile Medium (`45–60 FPS` Target) |
| :--- | :--- | :--- |
| **Ambient Occlusion** | `N8AO` Half-Res + Bilateral Denoise | Disabled (contact decals + baked AO only) |
| **Anti-Aliasing** | `SMAA` + 2× MSAA Composer | `SMAA` (0× MSAA) |
| **Building UV Projection** | Full Triplanar (3-tap + normal blend) | Dominant-Axis World Box Projection (1-tap) |
| **Moon Shadow Map** | `2048×2048` (player-snapped `d = 28`) | Disabled |
| **Sari-Sari Store Shadow** | `512×512` PointLight Shadow | Disabled |
| **Volumetric Light Cones** | Enabled (4 cones, depth-faded) | Enabled (simplified Fresnel fade) |
| **Smoke Flipbook** | `1024×1024` `8×8` Dual Atlas + Depth Soft Fade | `512×512` `8×8` Dual Atlas + Depth Soft Fade |
| **Fireball Flash Pool** | `256` instances + Anamorphic Glare | `128` instances |
| **Texture Resolution** | `1024px` KTX2 (`tex-high`) | `512px` KTX2 (`tex-med`) |

---

## 6. Phased Implementation Plan

1. **Phase 1 — Atmosphere, AO & Post-Processing (`RendererPipeline.ts`, `GraphicsTier.ts`)**
   - Expose depth texture from `RenderPass`, integrate `n8ao`, `SMAAEffect`, `VignetteEffect`, dithering, player-snapped `2048` moon shadows, height fog, and volumetric streetlamp cones.
2. **Phase 2 — VFX Overhaul: Smoke, Fireball Flashes & Comet Sparks (`build-assets.mjs`, `LitSmokePool.ts`, `SparkPool.ts`, `FireballFlashPool.ts`, `DecalAndDebrisPools.ts`)**
   - Bake `8×8` smoke flipbook + `4×4` fireball flipbook + `512` scorch decal to KTX2; implement depth-buffer soft particles, wispy alpha-erosion, comet-tapered sparks, and animated lighter/katol shaders.
3. **Phase 3 — Environment Textures & Anti-"Roblox" Upgrade (`build-assets.mjs`, `BarangayMaterials.ts`, `BarangayBuilder.ts`)**
   - Add triplanar world-space mapping, rising damp + macro weathering, new Poly Haven prop textures (`metal_painted`, `rubber_tread`, `concrete_curb`, `plastic_scuffed`), lit PBR court, procedural jalousie window shader, sidewalks/curbs, trim, and contact shadow decals.
4. **Phase 4 — 3D Firecracker Prop Textures & Polish (`build-assets.mjs`, `ThrowablesItem.ts`, `FountainItem.ts`, `RocketsItem.ts`, `SinturonItem.ts`, `LucesItem.ts`)**
   - Bake and apply the `1024×1024` Pyro Prop PBR Atlas across all 6 firecracker families; run full visual verification (`npm run build`, `npm test`, `verify:smoke`, and in-browser screenshot inspection).
