import * as THREE from 'three';
import type { PyroLightPool } from '../rendering/PyroLightPool';
import { placeholderTexture, type FxTextures } from '../vfx/FxTextures';

/** Cell indices of the 4x4 prop atlas. Order matches bakePyroAtlas() in scripts/bake-procedural.mjs. */
export const PYRO_CELL = {
  twine: 0,
  newsprint: 1,
  crimsonTissue: 2,
  clay: 3,
  redFoil: 4,
  bamboo: 5,
  ironSlurry: 6,
  slag: 7,
  wick: 8,
  redDip: 9,
  blueFoil: 10,
  goldFoil: 11,
} as const;

export type PyroCell = keyof typeof PYRO_CELL;

/** One lit PBR material shared by every firecracker prop. Textures are swapped in after loading. */
export const pyroPropMaterial = new THREE.MeshStandardMaterial({
  map: placeholderTexture(180, 150, 120),
  normalMap: placeholderTexture(128, 128, 255),
  roughness: 1,
  metalness: 1,
});
const ormStandIn = placeholderTexture(255, 200, 0);
pyroPropMaterial.roughnessMap = ormStandIn;
pyroPropMaterial.metalnessMap = ormStandIn;
pyroPropMaterial.aoMap = ormStandIn;

/** Unlit nozzle craters tint this atlas with their HDR glow colour. */
const glowMaterials: THREE.MeshBasicMaterial[] = [];

export function createPyroGlowMaterial(color: number): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ color, map: pyroPropMaterial.map });
  glowMaterials.push(mat);
  return mat;
}

export function applyPyroAtlas(textures: FxTextures, pyroLights: PyroLightPool): void {
  pyroPropMaterial.map = textures.pyroAlbedo;
  pyroPropMaterial.normalMap = textures.pyroNormal;
  pyroPropMaterial.roughnessMap = textures.pyroOrm;
  pyroPropMaterial.metalnessMap = textures.pyroOrm;
  pyroPropMaterial.aoMap = textures.pyroOrm;
  pyroLights.injectMaterial(pyroPropMaterial, 'pyroprop');
  pyroPropMaterial.needsUpdate = true;
  for (const mat of glowMaterials) {
    mat.map = textures.pyroAlbedo;
    mat.needsUpdate = true;
  }
}

/** Rescales a geometry's UVs (whatever their range) into one atlas cell, inset to avoid mip bleeding. */
export function mapToPyroCell<T extends THREE.BufferGeometry>(geometry: T, cell: PyroCell): T {
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute;
  let minU = Infinity;
  let minV = Infinity;
  let maxU = -Infinity;
  let maxV = -Infinity;
  for (let i = 0; i < uv.count; i++) {
    minU = Math.min(minU, uv.getX(i));
    maxU = Math.max(maxU, uv.getX(i));
    minV = Math.min(minV, uv.getY(i));
    maxV = Math.max(maxV, uv.getY(i));
  }
  const index = PYRO_CELL[cell];
  const inset = 0.02;
  for (let i = 0; i < uv.count; i++) {
    const u = (uv.getX(i) - minU) / Math.max(1e-6, maxU - minU);
    const v = (uv.getY(i) - minV) / Math.max(1e-6, maxV - minV);
    uv.setXY(
      i,
      ((index % 4) + inset + u * (1 - inset * 2)) / 4,
      // Cylinder tops have v = 1, which should show the top of the image (v = 0 in texture space).
      (Math.floor(index / 4) + inset + (1 - v) * (1 - inset * 2)) / 4,
    );
  }
  return geometry;
}

export function pyroMesh(geometry: THREE.BufferGeometry, cell: PyroCell): THREE.Mesh {
  return new THREE.Mesh(mapToPyroCell(geometry, cell), pyroPropMaterial);
}
