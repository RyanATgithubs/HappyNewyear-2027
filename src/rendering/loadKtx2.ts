import type * as THREE from 'three';
import type { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';

/**
 * Loads a KTX2 texture, downloading it again if the browser's saved copy is broken.
 *
 * The host answers a missing file with the home page and a 200 status, so a browser that visited
 * during a faulty deploy can hold a web page under a texture's address long after it is fixed.
 */
export async function loadKtx2(loader: KTX2Loader, url: string): Promise<THREE.CompressedTexture> {
  try {
    return await loader.loadAsync(url);
  } catch (err) {
    console.warn(`[textures] ${url} was unreadable, downloading a fresh copy:`, err);
    const response = await fetch(url, { cache: 'reload' }); // also replaces the saved copy
    if (!response.ok) throw new Error(`Could not download ${url} (HTTP ${response.status})`);
    const data = await response.arrayBuffer();
    return new Promise((resolve, reject) => loader.parse(data, resolve, reject));
  }
}
