# Happy New Year 2027 — Game Design & Technical Specification

**Working Title:** *Salubong 2027* (Happy New Year 2027)  
**Genre:** First-Person Filipino Pyrotechnic Sandbox (*Paputok* & *Pailaw* Simulator)  
**Platform:** Native Web Browser (Desktop & Mobile WebGL2, Zero Signup, Pure Static Site)  
**Target Hosting:** Cloudflare Pages (Primary, Free Tier) — 100% portable to GitHub Pages and itch.io  

---

## 1. High-Level Vision & Player Experience

It is **11:55 PM on December 31st** (*Media Noche*) inside a dense, rain-dampened Filipino *barangay* neighborhood (~100m × 100m). Warm light spills through the steel bars of a corner *sari-sari* store, star-shaped *parol* lanterns glow under rusted tin (*yero*) eaves, and distant fireworks rumble across the humid night sky.

You walk freely through the concrete street clearing and narrow alleys (*eskinitas*). In your left hand, you hold a smoldering green mosquito coil (*katol*) with a glowing orange tip. Holding `Q` or `Tab` opens a crisp radial wheel to equip six classic Filipino firecrackers in your right hand—from handheld branching *Luces* sparklers and ground *Fountains* to whistling *Baby Rockets*, soaring *Kwitis* bottle rockets, ear-ringing *Bawang*, and rapid-fire *Sinturon ni Hudas* belts that fill the wet street with strobe flashes, shredded red paper, and glowing sulfur smoke.

---

## 2. Tech Stack & Hosting Decisions

### 2.1 Static Web Hosting: Why Cloudflare Pages Wins (While Keeping GitHub Pages Compatibility)

All game files remain **100% static frontend files** (`dist/`) with zero backend, zero database, and zero login.

| Requirement | **Cloudflare Pages (Recommended Primary)** | **GitHub Pages (Supported Mirror)** | **Netlify / Vercel Free** |
| :--- | :--- | :--- | :--- |
| **Monthly Bandwidth** | **Unlimited** static bandwidth (survives viral New Year's Eve traffic) | 100 GB soft limit (~6,500 cold loads/month) | Netlify pauses site at ~15 GB (~1,000 loads); Vercel pauses at 100 GB |
| **Philippine Latency** | Edge servers in **Manila & Cebu** (`< 20 ms`) | Fastly CDN (`~35–60 ms`) | Moderate |
| **Browser Asset Caching** | **1-year immutable cache** via `public/_headers` | Locked to **10 minutes** (`max-age=600`) | 1-year cache supported |
| **Multi-Core Memory (`SharedArrayBuffer`)** | **Native on first load** via HTTP headers (`COOP`/`COEP`) | Needs a service-worker forced reload hack | Native via config file |
| **WebAssembly (`.wasm`) Compression** | **Automatic Brotli** (`1.4 MB` physics shrinks to `~430 KB`) | Sent uncompressed unless wrapped in `.gz` | Automatic Brotli |
| **Max Single File Size** | **25 MiB per file** (up to 20,000 files) | 100 MB per file (1 GB repo limit) | 50–100 MB |

> **Portability Rule:** Every asset file in our project stays under **8 MB**, Vite uses relative paths (`base: './'`), and binary `.glb` models use browser-native gzip streaming (`DecompressionStream('gzip')`). That means the exact same build deploys to **Cloudflare Pages**, **GitHub Pages**, and **itch.io** without changing a line of code.

---

### 2.2 Core Engine & Libraries

```mermaid
flowchart LR
    Vite["Vite 8 + TypeScript"] --> Three["Three.js r187 (WebGL2 Renderer)"]
    Three --> TreeGen["ProcThreeTree v2.33.1 (WebGL2 Foliage + Shockwave Wind)"]
    Three --> PostFX["pmndrs/postprocessing (HDR Bloom + AgX + GTAO)"]
    Three --> PyroGPU["5 Pooled GPU Pyro Systems (Sparks, Lit Smoke, 16-Slot Lights, Decals, Confetti)"]
    Vite --> Physics["Rapier3D WASM (~430 KB Brotli: Cans, Chairs & Launch Bottles)"]
    Vite --> Builder["TypeScript Modular Barangay Builder + CC0 KTX2 Textures"]
    Vite --> Audio["Native Web Audio API (Samples + Procedural Cracks + Alley Reverb)"]
    Vite --> HUD["Vanilla HTML/CSS/SVG Radial Wheel (Pointer Lock Active)"]
```

1. **3D Renderer — Three.js (`three@0.187.0`) using `THREE.WebGLRenderer` (WebGL2):**
   - **Why Native Three.js instead of Unity WebGL:** Unity WebGL ships an 18–35 MB engine download that stalls browser startup for 10–20 seconds and cannot run `ProcThreeTree` directly. Three.js boots into a loading screen in `< 0.3s` with a `~300 KB` core script.
   - **Why WebGL2 (`THREE.WebGLRenderer`) instead of WebGPU (`WebGPURenderer`):** Inspecting `D:\GithubRepositories\ProcThreeTree` revealed that its best realism features—**8 dynamic 3D spherical explosion wind zones** (`options.fields`), **physical branch bending** (`createSkinnedInstances.push()`), **wall-climbing Bougainvillea** (`createHangingPlants`), **close-up bark depth relief** (parallax occlusion), and **translucent backlit banana leaves** (`applyLeafLighting`)—only exist in its WebGL2 shaders. WebGL2 also runs reliably on 100% of desktop and mobile browsers today.
2. **Physics Engine — Raw Rapier3D WebAssembly (`@dimforge/rapier3d`, Locked In):**
   - Uses the raw `.wasm` package (~430 KB over the wire with Cloudflare Pages Brotli compression—avoiding `-compat`'s 2.8 MB base64 bloat).
   - Drives first-person player capsule movement, thrown firecracker spin and bounce, `ProcThreeTree` trunk capsules (`createForestColliders`), and **interactive physical street props** so a *Bawang* can launch tin cans into the air, knock over plastic *monobloc* chairs, or tip a glass launch bottle (*bote*).
3. **Environment Pipeline — TypeScript Modular *Barangay* Builder + CC0 PBR Textures (Locked In):**
   - Builds all 22 architectural modules (hollow-block walls, peeling pastel plaster, cantilevered *yero* tin roofs, concrete street slabs with puddle depressions, Meralco poles, sagging catenary overhead wires, and *estero* canal) directly in TypeScript geometry code with UV mapping, vertex ambient occlusion, and warm window/store vertex bounce lighting, paired with optional free CC0 `.glb` hero props (like a parked tricycle or *monobloc* chair).
   - Keeps iteration instant with zero external Blender modeling bottleneck.
4. **Realistic Lighting & Camera Post-Processing (`pmndrs/postprocessing`):**
   - **High Dynamic Range (`HalfFloatType` HDR) Framebuffer:** Lets dark concrete sit at `0.05` brightness while firework cores shine at `50.0+` brightness.
   - **Mipmap Bloom (`threshold: 1.0`):** Creates soft, multi-layered camera glow strictly around real light sources (sparks, fuses, *parols*, and wet puddle reflections) without making walls look blurry.
   - **AgX Tone Mapping (`THREE.AgXToneMapping`):** Smoothly rolls bright red, green, and gold firework cores into white-hot centers while keeping saturated color halos (avoiding the fake neon-yellow color shift of older ACES Filmic tone mapping).
   - **Baked Night Lightmaps + Half-Res Ambient Occlusion (`N8AO` / `GTAO`):** Pre-baked lightmaps (textures that store static warm bounce light from streetlights and indoor windows) cost zero GPU math per frame, while ambient occlusion darkens tight contact corners under curbs, tires, and chairs.
5. **Asset Compression Pipeline:**
   - **GPU-Compressed Textures (`KTX2` / Basis Universal):** Standard PNG/JPG textures unpack to huge raw bitmaps in graphics memory (VRAM) and crash mobile browsers. `KTX2` textures stay compressed directly on the graphics card (`BC7` on desktop, `ASTC` on phones), cutting texture memory by **75–80%**.
   - **Fast Mesh Compression (`MeshoptDecoder` + `.glb.gz`):** Shrinks any imported CC0 3D street prop geometry by ~70% and decodes in `< 10 ms` using an `8 KB` decoder (10× smaller and faster than Google Draco).
6. **Audio Engine — Native Web Audio API (Zero Library Bloat):**
   - Layers `< 400 KB` of crisp `.opus` recordings (paper snap, bottle clink, rocket whistle, crowd *torotot* horns) with **procedural sound synthesis** (randomized noise bursts for firecracker snaps + low sine-wave pitch drops for *Bawang* chest thumps) so 50 consecutive bangs never sound repetitive.
   - Adds **speed-of-sound delay** (`distance / 343` seconds so high *Kwitis* bursts flash before the boom reaches you) and a **concrete alley echo** (`ConvolverNode` impulse response).
7. **UI Layer — Vanilla HTML / CSS / SVG:**
   - Zero React/Vue bundle weight or garbage-collection stutters.

---

## 3. First-Person Controls, *Katol* Igniter & Radial Wheel

### 3.1 The Off-Hand *Katol* (Mosquito Coil) Loop
- **Left Hand:** Holds a smoldering green *katol* broken into a curve (press `F` to swap flavor to a disposable lighter or *posporo* match). Its glowing orange tip uses **Light Slot 0** to cast constant warm light across your fingers and nearby walls while trailing a thin ribbon of lazy white smoke.
- **Right Hand:** Holds the equipped *paputok* (explosive firecracker) or *pailaw* (visual light pyrotechnic).

### 3.2 Pointer-Lock Virtual Radial Wheel (`Hold Q` or `Hold Tab`)
> **Critical Browser Rule:** Never unlock the mouse (`exitPointerLock()`) when opening the wheel. Unlocking flashes the Windows cursor, triggers a browser *"Press ESC"* banner, and causes browser security lockouts if tapped quickly.

- **How It Works:** Keep Pointer Lock active. While `Q` or `Tab` is held, freeze camera turning and add raw mouse movement (`movementX`, `movementY`) to a virtual 2D selector clamped to a `90px` circle with a `22px` center deadzone.
- **6 Clean 60° Wedges (Plus `[R]` or Double-Tap Sub-Variant Toggle):**
  - **12 o'clock (Key `1`):** **Kwitis** *(Sky Rocket)*
  - **2 o'clock (Key `2`):** **Baby Rocket ⇄ El Diablo** *(Press `R` or tap `2` again to flip)*
  - **4 o'clock (Key `3`):** **Bawang ⇄ Small Triangulo** *(Press `R` or tap `3` again to flip)*
  - **6 o'clock (Key `4`):** **Sinturon ni Hudas** *(Judas's Belt)*
  - **8 o'clock (Key `5`):** **Fountain** *(Conical Ground Shower)*
  - **10 o'clock (Key `6`):** **Luces** *(Handheld Sparkler — `R` cycles Gold / Red / Green)*

---

## 4. The Six Filipino Firecrackers: Behavior & GPU VFX Recipes

To hold **60 FPS** even during a 30-bangs-per-second *Sinturon ni Hudas* chain, individual explosions **never** allocate new Three.js objects or `THREE.PointLight` instances (which freeze WebGL for 100–400 ms to recompile shaders). Everything runs through **5 pre-allocated global pools**:

1. **Stretched-Quad Spark & Bouncing Ember Pool (`1 draw call`, `32,768` max sparks):** Stretches each spark along its screen velocity for natural motion blur and bounces hot embers off `y = groundHeight` (`vel.y *= -0.42`).
2. **Subsurface-Lit Soft Smoke Pool (`1 draw call`, `2,048` max puffs):** Normal-mapped smoke billboards that fade softly against ground depth and **glow bright orange-white from the inside** whenever a nearby firecracker flashes.
3. **16-Slot Shader Light Pool (`MAX_PYRO_LIGHTS = 16`, `0` shader recompiles):** Every world and smoke shader pre-compiles a 16-light uniform array. Every frame, a CPU scorer reserves **Slot 0** for your handheld *katol*/*Luces* and merges 50+ rapid explosions into **Slots 1–15** using brightness-weighted centroids (nearby pops within `1.5m` merge cleanly into one shifting light).
4. **Scorch & White Flash-Ash Decal Ring-Buffer (`1 draw call`, `256` ground marks):** Stamps persistent radial soot marks that overwrite oldest marks smoothly.
5. **Shredded Newspaper & Red Confetti Ring-Buffer (`1 draw call`, `2,048` strips):** Flutters down with sine-wave air drag, then freezes physics once settled on the wet concrete.

### Per-Item Specification

| Item | Authentic Physical Detail | Primary (`LMB`) & Secondary (`RMB`) Action | Signature Visual & Audio Detail |
| :--- | :--- | :--- | :--- |
| **1. Kwitis** *(Sky Rocket)* | `75 cm` split-bamboo stick + foil rocket head; launched from empty glass beer/soda bottles (*bote*) propped by hollow blocks. | **`RMB`:** Place/aim launch *bote* (`35°–90°`).<br>**`LMB`:** Slot & light *mitsa* fuse (or hand-launch skyward). | `0.2s` motor chug puff around bottle neck, corkscrew climb `25–40m` at `26 m/s`, blinding aerial break, `0.1s` acoustic boom delay, falling charcoal-gold stars. |
| **2a. Baby Rocket** | Tiny `3.8 cm` tube on a thin `28 cm` bamboo sliver. | **`LMB`:** Light & flick-launch or skitter down alley.<br>**`RMB`:** Slot into small bottle/fence hole. | Piercing whistle composition (*"Pweeeet!"*), wild erratic corkscrew flight (`8–15m`, bounces off alley walls!), crisp mid-air pop. |
| **2b. El Diablo** *(*Labintador*)* | Cigarette-filter-sized (`3.2 cm`) red paper cylinder with gray *mitsa* wick. | **`LMB`:** Quick light & casual toss (great for rapid throwing).<br>**`RMB`:** Place neatly on curb. | Minimal bounce, `2.8s` fuse fizz, dry snappy pop (`1.2–4.5 kHz`), splits red paper tube down the middle. |
| **3a. Small Triangulo** | `3.5 cm` equilateral pillow folded from recycled Filipino newspaper (*dyaryo*). | **`Hold LMB`:** Light with *katol* & cook fuse; release to throw.<br>**`RMB`:** Place on pavement. | Light skittering bounce (`e = 0.42`), side-jet fuse sparks, whip-sharp high crack, newspaper confetti burst. |
| **3b. Bawang** *("Garlic")* | Plump `6 cm` pyramid tightly caged in criss-cross *abaca* hemp twine. | **`Hold LMB`:** Light, cook (`~3.2s` max before panic drop!), aim & throw.<br>**`RMB`:** Set by tin can / prop. | Heavy low bounce (`e = 0.25`), magnesium-white flash, shockwave distortion, camera trauma shake, `60 Hz` chest thump + alley echo, black star scorch + twine shreds, shakes nearby tree leaves! |
| **4. Sinturon ni Hudas** *(Judas's Belt)* | `2m–4m` herringbone braid of 40–80 red crackers along a fast red paper spine, ending in a large **Bawang** finale. | **`Drag LMB`:** Unroll snaking belt across wet street & light tail.<br>**`RMB`:** Hang vertically from post/branch/hook. | `10–30 bangs/sec` uneven burst; blasts kick 10–15% of unexploded packets hopping across concrete; `0.4s` pause before 4× *Bawang* finale; red confetti carpet + glowing waist-high sulfur smoke bank. |
| **5. Fountain** | `16 cm` flat-bottomed festive Bocaue paper cone. | **`LMB`:** Place upright on street & light top tissue.<br>**`RMB`:** Place unlit (set up rows for a synchronized show!). | `2s` low sputter -> `12s` escalating `1.5m–3m` pressurized jet of green/red/gold plasma + titanium sparks bouncing across wet puddles -> `8s` cooling cherry-red slag crater at cone tip. |
| **6. Luces** *(Sparkler)* | `30 cm` stiff iron wire dipped in gray iron-filings pyrotechnic slurry (`Gold`, `Red`, or `Green`). | **`LMB`:** Ignite (`40s` burn); move mouse to draw glowing trails in the air.<br>**`RMB`:** Spin arm in a pinwheel circle! | Advancing `1100°C` molten bead, close-range illumination on wet walls, and **branching iron sparks** (30% hero sparks split mid-air into 5–7 secondary needle rays + 70% starburst SDF streaks). |

---

## 5. The 100m × 100m Filipino Barangay / *Eskinita* Environment

### 5.1 Spatial Layout (Zero Invisible Walls)
The outer `15–20m` ring forms believable urban blockers + background skyline, keeping the player naturally inside a dense **`65m × 65m` walkable core** with long visual sightlines out to `100m × 100m`:

```mermaid
flowchart TD
    North["North Perimeter: 6m Oily Estero Canal (Reflects Aerial Fireworks!) + Stilted Shanties Across Water"]
    West["West Choke: Parked Tricycle + Wooden Kariton + Blue Water Drums"]
    Center["Central Clearing (16m x 18m): Barangay Half-Court, Plywood Hoop, Banderitas & Media Noche Table"]
    Store["Hero Corner: Sari-Sari Store (Steel Rehas Grille, Warm 2700K Glow, Tarp Sign, Meralco Pole Hub)"]
    East["East Choke: Locked Blue/Yellow Steel Barangay Curfew Gate"]
    Alleys["South Branching Eskinitas (1.5m - 2.2m Wide): Overhanging 2nd-Floor Yero Eaves, Parol Lanterns & Laundry"]
    South["South Perimeter: Corrugated Yero Hoarding & Unpainted Hollow-Block Wall"]

    North --- Center
    West --- Center --- East
    Center --- Store --- Alleys --- South
```

### 5.2 Modular Kit & CC0 Open-Source PBR Texture Palette
Instead of unique textures per house, the entire block uses **22 building modules + 16 street props** batched via `THREE.BatchedMesh` and `THREE.InstancedMesh` across **8–10 `KTX2` texture sets** from **Poly Haven** and **ambientCG** (100% CC0 Public Domain):

- **Corrugated Tin Roofs (*Yero*) + Old Tire Roof Weights:** Poly Haven `rusty_corrugated_iron` / ambientCG `CorrugatedSteel007A`.
- **Concrete Hollow Blocks (*CHB*):** ambientCG `Bricks104` / Poly Haven `concrete_brick_wall_001` scaled to `40 cm × 20 cm` courses.
- **Peeling Pastel Plaster (*Palitada*):** Poly Haven `peeling_painted_wall` / ambientCG `PaintedPlaster017` kept neutral off-white and tinted per house via `instanceColor` (faded mint `#b8d8be`, peach `#e6bea5`, sky blue `#a6c8d8`, canary `#e3d28d`), letting gray concrete peek through peeled patches.
- **Wet Cracked Street & Puddles:** ambientCG `Concrete012` + `Asphalt012` blended with a vertex-painted **puddle wetness mask** (darkens wet concrete `× 0.55`, flattens micro-bumps, and drops `roughness` to `0.06` for mirror-sharp firework reflections).
- **Weathered Plywood & Lumber:** Poly Haven `plywood` / ambientCG `Wood087`.
- **Meralco "Spaghetti" Wires:** Concrete utility poles (`InstancedMesh`) + 100+ sagging catenary black cable splines & coiled service loops merged into **4 static quadrant meshes** (`4 draw calls` total).
- **Night Sky & Reflections:** `512×256` `KTX2`/HDR environment map of Poly Haven `preller_drive` (or `satara_night_no_lamps`) for subtle metallic/wet reflections, paired with a custom night-sky dome + exponential street haze (`THREE.FogExp2`) that **pulses softly with the RGB color of exploding fireworks** as smoke builds up!

---

## 6. `ProcThreeTree` Integration Plan (`D:\GithubRepositories\ProcThreeTree`)

All species names, build times, and triangle counts below were benchmarked directly against `D:\GithubRepositories\ProcThreeTree` (`threejs-tree-gen@2.33.1`).

### 6.1 Clean Packaging (Skipping the 52 MB Editor)
Run `npm pack` once inside `D:\GithubRepositories\ProcThreeTree` to output `vendor/threejs-tree-gen-2.33.1.tgz` into this repository. Because `ProcThreeTree`'s `package.json` restricts `"files"` to `["src", "docs/phenology/michigan-phenology.json"]`, the 52 MB standalone `index.html` and BERT model are completely excluded. The runtime code-splits into a **`~1.04 MB` gzipped JS chunk** loaded asynchronously behind the loading bar, requiring **0 KB of tree 3D model or foliage texture downloads**.

### 6.2 Verified Philippine Barangay Flora Roster (`8` Shared Templates → `~30` Instances)
Never generate a unique mesh per tree. Generate **8 shared low-poly templates** (`createForestModel` at `detail: 0.12–0.18`, `resolution: 256`; `detail: 0.05` for bamboo) in **`~1.1 seconds` total** during the loading screen, then place 25–35 instances using `assembleForest(plan, models)`:

| Filipino Name & Placement | Verified `ProcThreeTree` Species Key | Measured Gen Time | Game LOD Triangles |
| :--- | :--- | :---: | :---: |
| **Saging** (Alley corners & vacant pockets) | `'Banana'` | `65 ms` | `2,428` tris |
| **Niyog** (Perimeter skyline overhanging roofs) | `'Coconut Palm'` | `211 ms` | `8,372` tris |
| **Palmera** (Gated house fronts & planters) | `'Golden Cane Palm'` | `~140 ms` | `~4,800` tris |
| **Mangga** (Large courtyard/estero canopy) | `'Mango'` | `266 ms` | `21,732` tris |
| **Talisay** (Street-side tiered shade tree) | `'Indian Almond'` | `190 ms` | `15,328` tris |
| **Kawayan** (Creaking creek-bank clump) | `'Striped Bamboo'` *(at `detail: 0.05`)* | `85 ms` | `~14,500` tris |
| **San Francisco** (Colorful tin-can house shrub) | `'Croton'` | `48 ms` | `1,920` tris |
| **Gumamela & Gabi** (Shrubs & *estero* ditch banks) | `'Hawaiian Hibiscus'` & `'Elephant Ear'` | `35–230 ms` | `760–2,128` tris |
| **Talahib** (Vacant-lot & curb weeds) | `'Cogon Grass'` *(+ `createGrassTile` `'tussock'`)* | `~40 ms` | Instanced cards |
| **Bogambilya & Pothos** (Draped over concrete walls/grilles) | `createHangingPlants`: `'Bougainvillea'` (`#d6178c`) + `'Golden Pothos'` | `~90 ms` | Wall-hugging mesh |

> **Species Guardrail:** `'Papaya'`, `'Narra'`, and `'Kalachuchi'` are not named keys in `speciesCatalog` and will throw if passed raw (use `'Kiaat'` if a *Narra* cousin is ever needed).

### 6.3 Collision & Firecracker Blast Shockwaves on Trees
1. **Trunk Collision:** Call `createForestColliders(stand, 'trunk')` once at startup for sub-millisecond 2D circle-vs-capsule player and thrown-firecracker collision.
2. **GPU Explosion Wind Gusts (`options.fields`):** When a *Bawang*, *Triangulo*, or low *Kwitis* detonates, push an 8-number spherical gust zone `[x, y, z, radius, vx, vz, flutter, 11.5]` with a `0.6s` exponential decay into `stand.updateWind(elapsed, 0.45, { fields })` and `vineWind.update(...)` so nearby banana fronds and hanging Bougainvillea violently shudder when a blast goes off!
3. **Hero Branch Recoil (`createSkinnedInstances.push`):** Use a 24-bone rig (`createTreeRig`) on 2–3 close-up *Banana* clumps in the main alley so close explosions physically bend individual leaves away from the blast origin.

---

## 7. Strict Two-Tier Resource & Performance Budget

Auto-detect device tier at startup (`window.devicePixelRatio`, screen size, and WebGL `WEBGL_debug_renderer_info` / frame-time probe) with a manual **Graphics: High / Medium** toggle in the `ESC` pause menu.

| Budget Category | **Tier 1: Desktop High** *(1080p–1440p @ 60 FPS, max DPR `2.0`)* | **Tier 2: Laptop / Mobile Medium** *(720p–1080p @ 30–60 FPS, max DPR `1.35`)* | How We Stay Under Budget |
| :--- | :--- | :--- | :--- |
| **Initial Download (To Playable)** | **≤ 14 – 16 MB** | **≤ 8.5 – 10 MB** | Core JS (`~400 KB`) + `ProcThreeTree` chunk (`1.04 MB`) + `Meshopt` `.glb.gz` street (`~3 MB`) + `2K` (`High`) or `1K` (`Med`) `KTX2` textures + `400 KB` core Opus audio. |
| **Background Lazy-Load** | **+4 – 6 MB** *(ambient barangay chatter, extra distant loops)* | **+2 – 3 MB** *(compressed `96 kbps` mono audio sprites)* | Streamed after the player spawns into the street. |
| **Total GPU Memory (VRAM)** | **≤ 300 MB** *(Hard cap: `380 MB`)* | **≤ 135 MB** *(Hard cap: `175 MB` for iOS Safari safety)* | Zero uncompressed `2K` PNGs in VRAM; all world maps in `KTX2` (`BC7` / `ASTC`) + `ProcThreeTree` shared `256px` procedural maps (`~18 MB` total). |
| ├─ *World `KTX2` + Lightmaps* | `~145 MB` *(8–10 `2K` atlases + `2K` night lightmap)* | `~55 MB` *(Same atlases at `1K`/`512`)* | Pack `AO + Roughness + Metalness` into single `ORM` textures. |
| ├─ *`ProcThreeTree` Foliage Maps* | `~22 MB` *(8 shared models @ `256px`, 1 hero @ `512px`)* | `~14 MB` *(7 shared models @ `256px`/`128px`)* | Share `assembleForest` models across all 30+ placements. |
| ├─ *Geometry & Particle Buffers* | `~45 MB` | `~25 MB` | `Int16` quantized mesh vertices + pre-allocated `Float32Array` particle ring-buffers. |
| └─ *HDR Framebuffers & Post-FX* | `~85 MB` *(HalfFloat HDR + Mipmap Bloom + 1/2-res GTAO + Planar Puddle target)* | `~40 MB` *(HalfFloat HDR + 1/2-res Mipmap Bloom only; no GTAO/Planar target)* | `pmndrs/postprocessing` merges bloom, AgX tone mapping, and lens trauma into 1–2 passes. |
| **Triangles Rendered Per Frame** | **350k – 520k tris** | **140k – 210k tris** | Narrow *eskinita* corners + `BatchedMesh` per-instance frustum culling naturally hide >60% of the map. |
| **Draw Calls Per Frame** | **≤ 160 draw calls** *(Target: `~85`)* | **≤ 85 draw calls** *(Target: `~55`)* | `4–6` `BatchedMesh` buildings + `16` `assembleForest` tree calls + `4` wire quadrants + `12` `InstancedMesh` props + `5` global VFX pools + post-FX. |
| **Dynamic Lights & Shadows** | **16 Shader-Pooled Pyro Lights** + **max 1 Shadow Caster** | **8 Shader-Pooled Pyro Lights** + **0 Dynamic Shadow Casters** *(static baked shadows only)* | Zero `THREE.PointLight` creation at runtime; *parols* and *sari-sari* store use `emissive` + baked lightmap + Bloom. |
| **16.6 ms Frame-Time Budget (60 FPS)** | **≤ 12.5 ms** typical / **≤ 15.5 ms** during *Sinturon* finale | **≤ 16.0 ms** (`60 FPS` laptop) / **≤ 28 ms** (`30+ FPS` mid-phone) | CPU game/physics/VFX ring-buffer `< 2.5 ms`; scene opaque pass `< 4.5 ms`; foliage `< 2.0 ms`; particles `< 2.0 ms`; post-FX `< 2.5 ms`. |

---

## 8. Suggested Build Slices (Mechanism First)

1. **Slice 1 — Core First-Person Sandbox & Greybox *Barangay* Clearing:** Vite + Three.js r187 WebGL2 + HDR Mipmap Bloom + AgX Tone Mapping + Pointer-Lock FPS walk controller + virtual 6-wedge radial wheel + smoldering *katol* in left hand.
2. **Slice 2 — Pooled GPU Pyro Engine & First 3 Firecrackers:** Unified spark pool, 16-slot dynamic light aggregator, subsurface-lit soft smoke, Web Audio procedural-hybrid engine, plus **Luces**, **Fountain**, and **Bawang / Small Triangulo**.
3. **Slice 3 — Remaining Firecrackers (*Kwitis*, *Baby Rocket / El Diablo*, *Sinturon ni Hudas*):** Launch *bote* placement, whistling corkscrew rockets, and Verlet-chain *Sinturon* rapid-fire hop physics + confetti/scorch ring-buffers.
4. **Slice 4 — Authentic 100m × 100m PBR *Barangay* & `ProcThreeTree` Flora:** Modular `KTX2`-textured *CHB*/*yero* houses, wet puddle reflections, *sari-sari* store, Meralco overhead wires, *estero* canal, and `ProcThreeTree` tropical trees + hanging Bougainvillea reacting to explosion shockwaves.
5. **Slice 5 — Polish, Graphics Tier Auto-Scaler & Cloudflare Pages Deploy:** Midnight ambient soundscape, `ESC` quality settings, loading bar shader pre-warm (`renderer.compileAsync`), and `public/_headers` production deployment.
