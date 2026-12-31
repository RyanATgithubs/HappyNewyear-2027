declare module 'threejs-tree-gen' {
  import * as THREE from 'three';

  export type WindFieldTuple = [
    number, // x
    number, // y
    number, // z
    number, // radius
    number, // vx
    number, // vz
    number, // flutter (0..2)
    number, // pulseHz (0..12)
  ];

  export interface WindUpdateOptions {
    direction?: number;
    speed?: number;
    flutter?: number;
    flutterHz?: number;
    loopSeconds?: number;
    fields?: WindFieldTuple[];
  }

  export interface TreeGroup extends THREE.Group {
    updateWind(seconds: number, strength?: number, options?: WindUpdateOptions): void;
    dispose(): void;
  }

  export function createTree(recipe: Record<string, unknown>): TreeGroup;

  export function createForestModel(
    recipe: Record<string, unknown>,
    options?: {
      detail?: number;
      resolution?: number;
      meshlets?: boolean;
    },
  ): unknown;

  export interface ForestInstancePlacement {
    model: number;
    x: number;
    y: number;
    z: number;
    yaw: number;
    width: number;
    height: number;
    depth: number;
    tint: [number, number, number];
  }

  export interface ForestPlan {
    site: { radius: number };
    config: { count: number };
    models: Array<Record<string, unknown>>;
    instances: ForestInstancePlacement[];
  }

  export interface ForestGroup extends THREE.Group {
    plan: ForestPlan;
    updateWind(seconds: number, strength?: number, options?: WindUpdateOptions): void;
    prewarm?(renderer: THREE.WebGLRenderer, camera: THREE.Camera, scene: THREE.Scene): void;
    dispose(): void;
  }

  export function assembleForest(plan: ForestPlan, models: unknown[]): ForestGroup;

  export interface ForestCapsuleShape {
    instance: number;
    part: 'trunk' | 'branch';
    radius: number;
    start: [number, number, number];
    end: [number, number, number];
  }

  export interface ForestColliderIndex {
    mode: string;
    count: number;
    capsules?: ForestCapsuleShape[];
    query(x: number, z: number, radius: number, out?: ForestCapsuleShape[]): ForestCapsuleShape[];
  }

  export function createForestColliders(
    forest: ForestGroup,
    mode?: 'trunk' | 'branches' | 'none',
  ): ForestColliderIndex;

  export interface SkinnedTreeBatch extends THREE.Group {
    updateWind(seconds: number, strength?: number, options?: WindUpdateOptions): void;
    push(
      index: number,
      point: THREE.Vector3,
      impulse: THREE.Vector3,
      radius: number,
    ): number;
    dispose(): void;
  }

  export function createTreeRig(
    source: TreeGroup,
    options?: { maxBones?: number; profile?: 'full' | 'game' | 'mobile' },
  ): THREE.Group & { dispose(): void };

  export function createSkinnedInstances(
    model: THREE.Object3D,
    matrices: THREE.Matrix4[],
  ): SkinnedTreeBatch;

  export function createSurface(positionsFloat32: Float32Array): unknown;

  export interface HangingPlantMesh extends THREE.Mesh {
    stats?: { leaves: number; flowers: number; triangles: number };
    dispose(): void;
  }

  export function createHangingPlants(
    config: {
      plants: Array<{ name: string; amount?: number; colour?: string }>;
      area?: Array<[number, number, number, number, number, number, number]>;
      roots?: Array<[number, number, number, number, number, number, number]>;
      climb?: number;
      spread?: number;
      length?: number;
      flowers?: number;
      density?: number;
      style?: 'Automatic' | 'Hang' | 'Climb' | 'Climb and hang';
      seed?: number;
    },
    surface: unknown,
  ): HangingPlantMesh | null;

  export function attachTreeWind(object: THREE.Object3D): {
    update(seconds: number, strength?: number, options?: WindUpdateOptions): void;
    dispose(): void;
  };

  export function createGrassTile(
    options?: {
      preset?: string;
      quality?: 'mobile' | 'balanced' | 'high';
      size?: number;
      height?: number;
      dryness?: number;
      patchiness?: number;
      seed?: number;
    },
    resolution?: number,
  ): THREE.Group & {
    updateWind(seconds: number, strength?: number): void;
    dispose(): void;
  };
}
