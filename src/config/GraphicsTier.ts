export type GraphicsTierId = 'high' | 'medium';
export type GraphicsTierPreference = 'auto' | GraphicsTierId;

export interface GraphicsTierConfig {
  id: GraphicsTierId;
  label: string;
  maxDpr: number;
  textureFolder: 'tex-high' | 'tex-med';
  maxPyroLights: number;
  maxSparks: number;
  maxSmoke: number;
  maxDebris: number;
  maxDecals: number;
  enableShadows: boolean;
  shadowMapSize: number;
  bloomMipmap: boolean;
  treeDetail: number;
  treeResolution: 256 | 128;
  enableEsteroReflection: boolean;
  enableAO: boolean;
  msaaSamples: number;
  triplanar: boolean;
  maxFireballs: number;
  anamorphicGlare: boolean;
  enableStoreShadow: boolean;
}

export const GRAPHICS_TIERS: Record<GraphicsTierId, GraphicsTierConfig> = {
  high: {
    id: 'high',
    label: 'Desktop High',
    maxDpr: 2.0,
    textureFolder: 'tex-high',
    maxPyroLights: 16,
    maxSparks: 32768,
    maxSmoke: 2048,
    maxDebris: 2048,
    maxDecals: 256,
    enableShadows: true,
    shadowMapSize: 2048,
    bloomMipmap: true,
    treeDetail: 0.08,
    treeResolution: 256,
    enableEsteroReflection: true,
    enableAO: true,
    msaaSamples: 2,
    triplanar: true,
    maxFireballs: 256,
    anamorphicGlare: true,
    enableStoreShadow: true,
  },
  medium: {
    id: 'medium',
    label: 'Laptop / Mobile Medium',
    maxDpr: 1.35,
    textureFolder: 'tex-med',
    maxPyroLights: 8,
    maxSparks: 12288,
    maxSmoke: 900,
    maxDebris: 900,
    maxDecals: 128,
    enableShadows: false,
    shadowMapSize: 512,
    bloomMipmap: true,
    treeDetail: 0.055,
    treeResolution: 256,
    enableEsteroReflection: false,
    enableAO: false,
    msaaSamples: 0,
    triplanar: false,
    maxFireballs: 128,
    anamorphicGlare: false,
    enableStoreShadow: false,
  },
};

export function detectInitialTier(): GraphicsTierId {
  if (typeof window === 'undefined') return 'high';
  const isCoarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const smallScreen = Math.min(window.innerWidth, window.innerHeight) < 760;
  const deviceMem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  const cores = navigator.hardwareConcurrency ?? 8;

  if (isCoarsePointer || smallScreen || deviceMem <= 4 || cores <= 4) {
    return 'medium';
  }
  return 'high';
}

/**
 * Monitors rolling frame times and steps down from High -> Medium once
 * if sustained frame times exceed 25 ms (~40 FPS) in auto mode.
 */
export class FrameTimeGovernor {
  private samples = new Float32Array(120);
  private index = 0;
  private filled = 0;
  private cooldown = 3.0;

  public recordFrame(dtSeconds: number, preference: GraphicsTierPreference, current: GraphicsTierId): GraphicsTierId | null {
    if (preference !== 'auto' || current === 'medium') return null;
    if (this.cooldown > 0) {
      this.cooldown -= dtSeconds;
      return null;
    }
    // Ignore tab-switch spikes > 200ms
    if (dtSeconds > 0.2) return null;

    this.samples[this.index] = dtSeconds * 1000;
    this.index = (this.index + 1) % this.samples.length;
    if (this.filled < this.samples.length) this.filled++;

    if (this.filled === this.samples.length) {
      let sum = 0;
      for (let i = 0; i < this.samples.length; i++) sum += this.samples[i];
      const avgMs = sum / this.samples.length;
      if (avgMs > 25.5) {
        return 'medium';
      }
    }
    return null;
  }
}
