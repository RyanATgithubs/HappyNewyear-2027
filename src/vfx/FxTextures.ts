import * as THREE from 'three';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { loadKtx2 } from '../rendering/loadKtx2';
import type { GraphicsTierConfig } from '../config/GraphicsTier';

export interface FxTextures {
  smokeDensity: THREE.Texture;
  smokeNormal: THREE.Texture;
  fireball: THREE.Texture;
  scorchAlbedo: THREE.Texture;
  scorchNormal: THREE.Texture;
  pyroAlbedo: THREE.Texture;
  pyroNormal: THREE.Texture;
  pyroOrm: THREE.Texture;
}

/** 1x1 stand-in so shaders compile with their samplers before the KTX2 files arrive. */
export function placeholderTexture(r = 0, g = 0, b = 0, a = 255): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1);
  tex.needsUpdate = true;
  return tex;
}

export async function loadFxTextures(
  renderer: THREE.WebGLRenderer,
  tier: GraphicsTierConfig,
): Promise<FxTextures> {
  const ktx2 = new KTX2Loader();
  ktx2.setTranscoderPath('./basis/');
  ktx2.detectSupport(renderer);

  const load = async (name: string, srgb = false) => {
    const tex = await loadKtx2(ktx2, `./assets/${tier.textureFolder}/${name}.ktx2`);
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = 4;
    return tex;
  };

  const [
    smokeDensity,
    smokeNormal,
    fireball,
    scorchAlbedo,
    scorchNormal,
    pyroAlbedo,
    pyroNormal,
    pyroOrm,
  ] = await Promise.all([
    load('smoke_flipbook_density'),
    load('smoke_flipbook_normal'),
    load('fireball_flipbook'),
    load('scorch_albedo', true),
    load('scorch_normal'),
    load('pyro_props_albedo', true),
    load('pyro_props_normal'),
    load('pyro_props_orm'),
  ]);
  ktx2.dispose();

  return {
    smokeDensity,
    smokeNormal,
    fireball,
    scorchAlbedo,
    scorchNormal,
    pyroAlbedo,
    pyroNormal,
    pyroOrm,
  };
}
