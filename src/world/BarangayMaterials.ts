import * as THREE from 'three';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { loadKtx2 } from '../rendering/loadKtx2';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import type { GraphicsTierConfig } from '../config/GraphicsTier';
import type { PyroLightPool } from '../rendering/PyroLightPool';
import { applyWetStreet, applyWorldProjection, setTriplanar } from './SurfaceShaders';

export type MaterialSetKey = 'yero' | 'chb' | 'plaster' | 'asphalt' | 'wood' | 'mud';

export interface BarangayMaterialPalette {
  yero: THREE.MeshStandardMaterial;
  chb: THREE.MeshStandardMaterial;
  plaster: THREE.MeshStandardMaterial;
  asphaltWet: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  mud: THREE.MeshStandardMaterial;
  darkSteel: THREE.MeshStandardMaterial;
  rubberTire: THREE.MeshStandardMaterial;
  plasticBlue: THREE.MeshStandardMaterial;
  monoblocWhite: THREE.MeshStandardMaterial;
  gatePaint: THREE.MeshStandardMaterial;
  tinCan: THREE.MeshStandardMaterial;
  concreteCurb: THREE.MeshStandardMaterial;
  setTriplanar(enabled: boolean): void;
  sariSign: THREE.MeshStandardMaterial;
  envMap: THREE.Texture | null;
  dispose(): void;
}

function createSariSariTarpaulinTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Classic Filipino faded red-yellow-blue PVC tarpaulin store banner!
  const grad = ctx.createLinearGradient(0, 0, 512, 256);
  grad.addColorStop(0, '#b71c1c');
  grad.addColorStop(0.65, '#d32f2f');
  grad.addColorStop(1, '#1565c0');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  ctx.strokeStyle = '#ffd54f';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 492, 236);

  ctx.fillStyle = '#ffeb3b';
  ctx.font = '900 34px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('ALING NENA SARI-SARI', 256, 76);

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 22px system-ui, sans-serif';
  ctx.fillText('YELO · LOAD · SOFTDRINKS · KATOL', 256, 125);

  ctx.fillStyle = '#ffe082';
  ctx.font = '900 30px system-ui, sans-serif';
  ctx.fillText('★ MANIGONG BAGONG TAON 2027! ★', 256, 188);

  // Sun-bleached weather grime speckles
  ctx.fillStyle = 'rgba(20, 16, 12, 0.16)';
  for (let i = 0; i < 160; i++) {
    ctx.fillRect(Math.random() * 512, Math.random() * 256, 6 + Math.random() * 18, 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Loads GPU-compressed Basis Universal `.ktx2` CC0 PBR textures + `preller_drive` 1K night HDRI,
 * adds procedural rain-puddle specular wetness to the concrete street, and injects the 16-slot
 * firework light pool across all neighborhood materials.
 */
export async function loadBarangayMaterials(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  tier: GraphicsTierConfig,
  pyroLights: PyroLightPool,
  onProgress?: (fraction: number, msg: string) => void,
): Promise<BarangayMaterialPalette> {
  const ktx2 = new KTX2Loader();
  ktx2.setTranscoderPath('./basis/');
  ktx2.detectSupport(renderer);

  const disposableTextures: THREE.Texture[] = [];
  const disposableMaterials: THREE.Material[] = [];
  const worldProjected: THREE.MeshStandardMaterial[] = [];

  // 1. Night HDRI environment reflections (PMREM)
  let envMap: THREE.Texture | null = null;
  try {
    onProgress?.(0.08, 'Filtering night street reflections (PMREM)…');
    const rgbe = new RGBELoader();
    const hdrTex = await rgbe.loadAsync('./assets/env/preller_drive_1k.hdr');
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    envMap = pmrem.fromEquirectangular(hdrTex).texture;
    scene.environment = envMap;
    scene.environmentIntensity = 0.46;
    hdrTex.dispose();
    pmrem.dispose();
    disposableTextures.push(envMap);
  } catch (err) {
    console.warn('[materials] HDRI load skipped, using hemisphere ambient fallback:', err);
  }

  // 2. Load the 6 KTX2 PBR material sets
  const keys: MaterialSetKey[] = ['yero', 'chb', 'plaster', 'mud', 'asphalt', 'wood'];
  const loadedSets: Partial<Record<MaterialSetKey, THREE.MeshStandardMaterial>> = {};

  const loadTex = async (path: string, srgb: boolean, repeatX: number, repeatY: number) => {
    const tex = await loadKtx2(ktx2, path);
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = tier.id === 'high' ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 2;
    disposableTextures.push(tex);
    return tex;
  };

  const repeats: Record<MaterialSetKey, [number, number]> = {
    yero: [2.2, 2.2],
    chb: [2.5, 2.0],
    plaster: [1.8, 1.8],
    asphalt: [1.0, 1.0], // the ground mesh carries world-scale UVs
    wood: [2.0, 2.0],
    mud: [12.0, 12.0],
  };

  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    onProgress?.(
      0.14 + (i / keys.length) * 0.42,
      `Transcoding KTX2 PBR texture: ${key.toUpperCase()} (${tier.textureFolder})…`,
    );
    const [rx, ry] = repeats[key];
    const base = `./assets/${tier.textureFolder}/${key}`;

    const [albedo, normal, orm] = await Promise.all([
      loadTex(`${base}_albedo.ktx2`, true, rx, ry),
      loadTex(`${base}_normal.ktx2`, false, rx, ry),
      loadTex(`${base}_orm.ktx2`, false, rx, ry),
    ]);

    const mat = new THREE.MeshStandardMaterial({
      map: albedo,
      normalMap: normal,
      aoMap: orm,
      roughnessMap: orm,
      metalnessMap: orm,
      aoMapIntensity: 0.85,
      roughness: 1.0,
      metalness: key === 'yero' ? 0.85 : 0.05,
    });

    if (key === 'asphalt') {
      // Wet-street hook goes on BEFORE the PyroLightPool hook.
      const soil = loadedSets.mud!;
      applyWetStreet(mat, { map: soil.map!, normalMap: soil.normalMap! });
    } else if (key !== 'mud') {
      applyWorldProjection(mat, tier.triplanar, key === 'yero' ? 'rust' : key === 'plaster' ? 'peel' : undefined);
      worldProjected.push(mat);
    }

    pyroLights.injectMaterial(mat, key);
    disposableMaterials.push(mat);
    loadedSets[key] = mat;
  }

  // 3. Secondary prop materials (also Pyro-lit)
  onProgress?.(0.54, 'Transcoding KTX2 prop textures…');
  const loadSet = async (key: string) => {
    const base = `./assets/${tier.textureFolder}/${key}`;
    const [albedo, normal, orm] = await Promise.all([
      loadTex(`${base}_albedo.ktx2`, true, 1, 1),
      loadTex(`${base}_normal.ktx2`, false, 1, 1),
      loadTex(`${base}_orm.ktx2`, false, 1, 1),
    ]);
    return { map: albedo, normalMap: normal, aoMap: orm, roughnessMap: orm, metalnessMap: orm };
  };
  const [steel, rubber, concrete, plastic] = await Promise.all(
    ['metal_painted', 'rubber_tread', 'concrete_curb', 'plastic_scuffed'].map(loadSet),
  );
  ktx2.dispose();

  const prop = (
    tag: string,
    maps: typeof steel,
    params: THREE.MeshStandardMaterialParameters,
  ): THREE.MeshStandardMaterial => {
    const mat = pyroLights.injectMaterial(
      new THREE.MeshStandardMaterial({ ...maps, roughness: 1, metalness: 1, ...params }),
      tag,
    );
    disposableMaterials.push(mat);
    return mat;
  };

  const darkSteel = prop('steel', steel, { color: 0x6d7686, metalness: 0.9 });
  const gatePaint = prop('gate', steel, { color: 0x2f7fd6, metalness: 0.45 });
  const tinCan = prop('tin', steel, { color: 0xd8dde2, roughness: 0.75 });
  const rubberTire = prop('tire', rubber, { metalness: 0 });
  const plasticBlue = prop('drum', plastic, { color: 0x1565c0, metalness: 0 });
  const monoblocWhite = prop('chair', plastic, { color: 0xe4e2da, metalness: 0 });

  const concreteCurb = new THREE.MeshStandardMaterial({ ...concrete, roughness: 1, metalness: 0 });
  applyWorldProjection(concreteCurb, tier.triplanar);
  worldProjected.push(concreteCurb);
  pyroLights.injectMaterial(concreteCurb, 'curb');
  disposableMaterials.push(concreteCurb);

  const sariTex = createSariSariTarpaulinTexture();
  disposableTextures.push(sariTex);
  const sariSign = pyroLights.injectMaterial(
    new THREE.MeshStandardMaterial({ map: sariTex, roughness: 0.42 }),
    'tarp',
  );

  disposableMaterials.push(sariSign);

  return {
    yero: loadedSets.yero!,
    chb: loadedSets.chb!,
    plaster: loadedSets.plaster!,
    asphaltWet: loadedSets.asphalt!,
    wood: loadedSets.wood!,
    mud: loadedSets.mud!,
    darkSteel,
    rubberTire,
    plasticBlue,
    monoblocWhite,
    gatePaint,
    tinCan,
    concreteCurb,
    sariSign,
    envMap,
    setTriplanar(enabled: boolean) {
      for (const m of worldProjected) setTriplanar(m, enabled);
    },
    dispose() {
      for (const t of disposableTextures) t.dispose();
      for (const m of disposableMaterials) m.dispose();
    },
  };
}
