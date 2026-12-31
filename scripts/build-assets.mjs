import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { encodeToKTX2 } from 'ktx2-encoder';
import {
  bakeFireballAtlas,
  bakePlasticScuffed,
  bakePyroAtlas,
  bakeRubberTread,
  bakeScorchDecal,
  bakeSmokeAtlases,
} from './bake-procedural.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const MATERIALS = [
  { key: 'yero', phId: 'corrugated_iron', desaturateAlbedo: false },
  { key: 'chb', phId: 'concrete_brick_wall_001', desaturateAlbedo: false },
  { key: 'plaster', phId: 'peeling_painted_wall', desaturateAlbedo: true },
  { key: 'asphalt', phId: 'asphalt_02', desaturateAlbedo: false },
  { key: 'wood', phId: 'plywood', desaturateAlbedo: false },
  { key: 'mud', phId: 'brown_mud', desaturateAlbedo: false },
  { key: 'metal_painted', phId: 'rusty_painted_metal', desaturateAlbedo: true },
  { key: 'concrete_curb', phId: 'concrete_wall_008', desaturateAlbedo: false },
];

const TIERS = [
  { folder: 'tex-high', size: 1024 },
  { folder: 'tex-med', size: 512 },
];

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function fetchBuffer(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

function pickPolyHavenMapUrl(filesJson, mapKey) {
  const entry = filesJson[mapKey];
  if (!entry) return null;
  const resBucket = entry['1k'] || entry['2k'];
  if (!resBucket) return null;
  const fmt = resBucket.png || resBucket.jpg;
  return fmt?.url ?? null;
}

async function copyBasisTranscoder() {
  const srcDir = path.join(ROOT, 'node_modules/three/examples/jsm/libs/basis');
  const dstDir = path.join(ROOT, 'public/basis');
  await fs.mkdir(dstDir, { recursive: true });
  for (const file of ['basis_transcoder.js', 'basis_transcoder.wasm']) {
    await fs.copyFile(path.join(srcDir, file), path.join(dstDir, file));
  }
  console.log('[assets] Copied Three.js Basis Universal KTX2 transcoder -> public/basis/');
}

async function downloadHdri() {
  const dstDir = path.join(ROOT, 'public/assets/env');
  await fs.mkdir(dstDir, { recursive: true });
  const dstFile = path.join(dstDir, 'preller_drive_1k.hdr');
  try {
    const st = await fs.stat(dstFile);
    if (st.size > 100_000) {
      console.log('[assets] HDRI already cached:', dstFile);
      return;
    }
  } catch {}

  const meta = await fetchJson('https://api.polyhaven.com/files/preller_drive');
  const url = meta.hdri?.['1k']?.hdr?.url;
  if (!url) throw new Error('Could not find preller_drive 1k HDR URL');
  console.log('[assets] Downloading CC0 night HDRI preller_drive_1k.hdr...');
  const buf = await fetchBuffer(url);
  await fs.writeFile(dstFile, buf);
  console.log(`[assets] Saved HDRI (${(buf.length / 1024 / 1024).toFixed(2)} MB)`);
}

async function encodeMapToKtx2(rawSourceBuffer, targetSize, mapKind, desaturate = false) {
  let pipeline = sharp(rawSourceBuffer).resize(targetSize, targetSize, { fit: 'fill' });
  if (desaturate) {
    // Keep plaster neutral warm off-white so per-house pastel instanceColor tinting works cleanly
    pipeline = pipeline.modulate({ saturation: 0.25, brightness: 1.05 });
  }
  const pngBuffer = await pipeline.png().toBuffer();

  const isAlbedo = mapKind === 'albedo';
  const isNormal = mapKind === 'normal';

  const ktx2Bytes = await encodeToKTX2(new Uint8Array(pngBuffer), {
    isKTX2File: true,
    generateMipmap: true,
    // Quality over download size: every map is UASTC with no rate-distortion loss.
    isUASTC: true,
    needSupercompression: true,
    uastcLDRQualityLevel: 2,
    isNormalMap: isNormal,
    isPerceptual: isAlbedo,
    isSetKTX2SRGBTransferFunc: isAlbedo,
    imageDecoder: async (buf) => {
      const { data, info } = await sharp(Buffer.from(buf))
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      return {
        width: info.width,
        height: info.height,
        data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
      };
    },
  });

  return Buffer.from(ktx2Bytes);
}

async function buildPbrMaterials() {
  const cacheDir = path.join(ROOT, '.cache/polyhaven');
  await fs.mkdir(cacheDir, { recursive: true });

  for (const tier of TIERS) {
    await fs.mkdir(path.join(ROOT, 'public/assets', tier.folder), { recursive: true });
  }

  for (const mat of MATERIALS) {
    console.log(`[assets] Processing CC0 PBR set: ${mat.key} (${mat.phId})...`);
    const filesJson = await fetchJson(`https://api.polyhaven.com/files/${mat.phId}`);

    const urls = {
      albedo: pickPolyHavenMapUrl(filesJson, 'Diffuse'),
      normal: pickPolyHavenMapUrl(filesJson, 'nor_gl'),
      orm: pickPolyHavenMapUrl(filesJson, 'arm'),
    };

    if (!urls.albedo || !urls.normal || !urls.orm) {
      throw new Error(`Missing map URLs for ${mat.phId}: ${JSON.stringify(urls)}`);
    }

    for (const [mapKind, url] of Object.entries(urls)) {
      const ext = url.endsWith('.png') ? 'png' : 'jpg';
      const cacheFile = path.join(cacheDir, `${mat.phId}_${mapKind}.${ext}`);
      let rawBuf;
      try {
        rawBuf = await fs.readFile(cacheFile);
      } catch {
        rawBuf = await fetchBuffer(url);
        await fs.writeFile(cacheFile, rawBuf);
      }

      for (const tier of TIERS) {
        const outPath = path.join(ROOT, 'public/assets', tier.folder, `${mat.key}_${mapKind}.ktx2`);
        try {
          const st = await fs.stat(outPath);
          if (st.size > 1024) continue;
        } catch {}

        const ktx2Buf = await encodeMapToKtx2(
          rawBuf,
          tier.size,
          mapKind,
          mapKind === 'albedo' && mat.desaturateAlbedo,
        );
        await fs.writeFile(outPath, ktx2Buf);
        console.log(
          `  -> ${tier.folder}/${mat.key}_${mapKind}.ktx2 (${(ktx2Buf.length / 1024).toFixed(1)} KB)`,
        );
      }
    }
  }
}

/** Encodes one baked RGBA image for both tiers. */
async function writeBaked(name, img, { srgb = false } = {}) {
  for (const tier of TIERS) {
    const outPath = path.join(ROOT, 'public/assets', tier.folder, `${name}.ktx2`);
    try {
      const st = await fs.stat(outPath);
      if (st.size > 1024) continue;
    } catch {}

    const target = Math.round((tier.size / 1024) * img.size);
    const png = await sharp(img.data, { raw: { width: img.size, height: img.size, channels: 4 } })
      .resize(target, target)
      .png()
      .toBuffer();
    const bytes = await encodeToKTX2(new Uint8Array(png), {
      isKTX2File: true,
      generateMipmap: true,
      isUASTC: true,
      needSupercompression: true,
      uastcLDRQualityLevel: 2,
      isPerceptual: srgb,
      isSetKTX2SRGBTransferFunc: srgb,
      imageDecoder: async (buf) => {
        const { data, info } = await sharp(Buffer.from(buf))
          .ensureAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true });
        return {
          width: info.width,
          height: info.height,
          data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
        };
      },
    });
    await fs.writeFile(outPath, Buffer.from(bytes));
    console.log(`  -> ${tier.folder}/${name}.ktx2 (${(bytes.length / 1024).toFixed(1)} KB)`);
  }
}

async function buildBakedTextures() {
  console.log('[assets] Baking smoke, fireball, scorch, rubber, plastic and pyro-prop textures...');
  const smoke = bakeSmokeAtlases(1024);
  await writeBaked('smoke_flipbook_density', smoke.density);
  await writeBaked('smoke_flipbook_normal', smoke.normal);
  await writeBaked('fireball_flipbook', bakeFireballAtlas(1024));

  const scorch = bakeScorchDecal(512);
  await writeBaked('scorch_albedo', scorch.albedo, { srgb: true });
  await writeBaked('scorch_normal', scorch.normal);

  for (const [key, set] of [
    ['rubber_tread', bakeRubberTread(1024)],
    ['plastic_scuffed', bakePlasticScuffed(1024)],
  ]) {
    await writeBaked(`${key}_albedo`, set.albedo, { srgb: true });
    await writeBaked(`${key}_normal`, set.normal);
    await writeBaked(`${key}_orm`, set.orm);
  }

  const pyro = bakePyroAtlas(1024);
  await writeBaked('pyro_props_albedo', pyro.albedo, { srgb: true });
  await writeBaked('pyro_props_normal', pyro.normal);
  await writeBaked('pyro_props_orm', pyro.orm);
}

async function writeNotices() {
  const notice = `# Third-Party Licences & Open-Source Asset Credits

## 1. CC0 1.0 Universal (Public Domain) PBR Textures & HDRI — Poly Haven
The following physically based textures and night environment map were sourced from [Poly Haven](https://polyhaven.com/) under the [CC0 1.0 Universal Public Domain Dedication](https://polyhaven.com/license):
- \`corrugated_iron\` (Rusted Corrugated GI / Yero)
- \`concrete_brick_wall_001\` (Concrete Hollow Blocks / CHB)
- \`peeling_painted_wall\` (Peeling Plaster / Palitada)
- \`asphalt_02\` (Barangay Concrete / Wet Asphalt Street)
- \`rusty_painted_metal\` (Gate, basketball pole, tricycle frame, security bars)
- \`concrete_wall_008\` (Sidewalks, curbs, estero parapet, utility poles)
- \`plywood\` (Weathered Plywood & Lumber)
- \`brown_mud\` (Alley Edge Soil & Estero Bank)
- \`preller_drive\` (Residential Night Street 1K HDRI)

## 2. Procedural Trees & Foliage — ProcThreeTree (\`threejs-tree-gen\`)
- **TreeGen Studio / ThreeJSTreeGen v2.33.1** — Copyright SamG-Coder, distributed under the **MIT License**.

## 3. Core Runtime Libraries
- **N8AO (\`n8ao\`)** — CC0 1.0 (ambient occlusion)
- **Three.js (\`three@0.187.0\`)** — MIT License
- **postprocessing (\`postprocessing@6.39.6\`)** — Zlib / MIT License
- **Rapier3D (\`@dimforge/rapier3d\`)** — Apache-2.0 License
`;
  await fs.writeFile(path.join(ROOT, 'THIRD_PARTY_NOTICES.md'), notice, 'utf8');
}

async function main() {
  await copyBasisTranscoder();
  await downloadHdri();
  await buildPbrMaterials();
  await buildBakedTextures();
  await writeNotices();
  console.log('[assets] All KTX2 textures and HDRI assets are ready.');
}

main().catch((err) => {
  console.error('[assets] Build failed:', err);
  process.exit(1);
});
