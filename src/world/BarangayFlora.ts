import * as THREE from 'three';
import type {
  ForestGroup,
  ForestInstancePlacement,
  HangingPlantMesh,
  SkinnedTreeBatch,
  TreeGroup,
  WindFieldTuple,
} from 'threejs-tree-gen';
import type { GraphicsTierConfig } from '../config/GraphicsTier';
import type { PyroLightPool } from '../rendering/PyroLightPool';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { VineWallTarget } from './BarangayBuilder';
import { HERO_BANANAS, PLANTINGS, POT_HEIGHT } from './PlantingPlan';

interface ActiveBlastGust {
  x: number;
  y: number;
  z: number;
  radius: number;
  peakStrength: number;
  age: number;
  duration: number;
}

/**
 * Some generated leaf vertices have a zero-length normal. Lighting one produces a NaN pixel, and the
 * bloom blur then spreads it until the whole frame is black. Point those normals straight up.
 */
function repairZeroNormals(root: THREE.Object3D): void {
  root.traverse((child) => {
    const normal = (child as THREE.Mesh).geometry?.getAttribute('normal');
    if (!normal) return;
    for (let i = 0; i < normal.count; i++) {
      if (Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) < 1e-5) {
        normal.setXYZ(i, 0, 1, 0);
        normal.needsUpdate = true;
      }
    }
  });
}

/** Moonlight at a grazing angle turned whole leaves white, so give them a waxy sheen, not a mirror. */
function softenLeafShine(material: THREE.MeshStandardMaterial): void {
  if (material.userData.leafShineSoftened) return;
  material.userData.leafShineSoftened = true;
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_physical_fragment>',
      `#include <lights_physical_fragment>
      material.roughness = max( material.roughness, 0.55 );
      material.specularColor *= 0.3;
      material.specularF90 *= 0.15;`,
    );
  };
}

/**
 * Integrates `D:\GithubRepositories\ProcThreeTree` (`threejs-tree-gen@2.33.1`):
 * - Builds 8 shared verified Philippine tropical plant templates at startup (`0 KB` 3D downloads!)
 * - Places ~28 instanced trees/shrubs (`Banana`, `Coconut Palm`, `Golden Cane Palm`, `Mango`,
 *   `Indian Almond` / Talisay, `Striped Bamboo`, `Croton` / San Francisco, `Elephant Ear` / Gabi)
 * - Grows wall-conforming `Bougainvillea` & `Golden Pothos` vines over barangay walls
 * - Registers trunk capsule colliders into Rapier3D (`createForestColliders`)
 * - Drives live 3D explosion wind shockwaves (`options.fields`) AND rigged hero Banana branch recoil!
 */
export class BarangayFlora {
  private stand: ForestGroup | null = null;
  private heroBananaBatch: SkinnedTreeBatch | null = null;
  private heroBananaPositions: THREE.Vector3[] = [];
  private heroBananaRig: (THREE.Group & { dispose(): void }) | null = null;
  private heroBananaSource: TreeGroup | null = null;

  private vineMeshes: HangingPlantMesh[] = [];
  private vineWinds: Array<{
    center: THREE.Vector3;
    wind: { update(s: number, str?: number, opts?: { fields?: WindFieldTuple[] }): void; dispose(): void };
  }> = [];

  private pots: THREE.InstancedMesh | null = null;
  private grassTiles: Array<THREE.Group & { updateWind(s: number, str?: number): void; dispose(): void }> = [];
  private activeGusts: ActiveBlastGust[] = [];

  public async build(
    scene: THREE.Scene,
    tier: GraphicsTierConfig,
    pyroLights: PyroLightPool,
    physics: PhysicsWorld,
    vineTargets: VineWallTarget[],
    onProgress?: (fraction: number, msg: string) => void,
  ): Promise<void> {
    onProgress?.(0.58, 'Loading ProcThreeTree procedural botanical engine…');
    const TreeGen = await import('threejs-tree-gen');
    const yieldFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

    // 1. Build 8 shared low-poly Philippine flora models
    const specs: Array<{ label: string; recipe: Record<string, unknown>; detail: number }> = [
      { label: 'Saging (Banana)', recipe: { species: 'Banana', seed: 14 }, detail: tier.treeDetail + 0.04 },
      { label: 'Niyog (Coconut Palm)', recipe: { species: 'Coconut Palm', seed: 42 }, detail: tier.treeDetail },
      { label: 'Palmera (Golden Cane Palm)', recipe: { species: 'Golden Cane Palm', seed: 23 }, detail: tier.treeDetail },
      { label: 'Mangga (Mango Tree)', recipe: { species: 'Mango', seed: 101 }, detail: tier.treeDetail * 0.75 },
      { label: 'Talisay (Indian Almond)', recipe: { species: 'Indian Almond', seed: 64 }, detail: tier.treeDetail * 0.8 },
      { label: 'Kawayan (Striped Bamboo)', recipe: { species: 'Striped Bamboo', seed: 77 }, detail: 0.025 },
      { label: 'San Francisco (Croton)', recipe: { species: 'Croton', seed: 9 }, detail: tier.treeDetail + 0.03 },
      { label: 'Gabi (Elephant Ear)', recipe: { species: 'Elephant Ear', seed: 31 }, detail: tier.treeDetail + 0.05 },
    ];

    const models: unknown[] = [];
    for (let i = 0; i < specs.length; i++) {
      const s = specs[i];
      onProgress?.(
        0.6 + (i / specs.length) * 0.24,
        `Growing procedural ${s.label}…`,
      );
      await yieldFrame();
      models.push(
        TreeGen.createForestModel(s.recipe, {
          detail: s.detail,
          resolution: tier.treeResolution,
          meshlets: false,
        }),
      );
    }

    // 2. Hand-curated placements: in soil beds, or in pots where the ground is paved
    const instances: ForestInstancePlacement[] = PLANTINGS.map((p, idx) => ({
      model: p.model,
      x: p.x,
      y: p.potOn !== undefined ? p.potOn + POT_HEIGHT - 0.05 : p.z < -30 ? 0.15 : 0,
      z: p.z,
      yaw: p.yaw,
      width: p.scale,
      height: p.scale * (0.96 + (idx % 3) * 0.04),
      depth: p.scale,
      tint: [0.96 + (idx % 2) * 0.04, 1.0, 0.95 + (idx % 3) * 0.025],
    }));
    this.buildPots(scene, pyroLights, physics);

    this.stand = TreeGen.assembleForest(
      {
        site: { radius: 60 },
        config: { count: instances.length },
        models: specs.map((s) => s.recipe),
        instances,
      },
      models,
    );

    // Inject 16-slot PyroLightPool onto ProcThreeTree materials so fireworks illuminate leaves & bark!
    repairZeroNormals(this.stand);
    this.injectPyroIntoHierarchy(this.stand, pyroLights, 'flora');
    scene.add(this.stand);

    // Register trunk capsules into Rapier3D physics
    const colliderIndex = TreeGen.createForestColliders(this.stand, 'trunk');
    const nearShapes = colliderIndex.query(0, 0, 42);
    for (const shape of nearShapes) {
      physics.addTreeCapsuleSegment(shape.start, shape.end, shape.radius);
    }

    // 3. Rigged Hero Banana Clumps near Half-Court for Physical Per-Branch Blast Bending (`.push()`)!
    onProgress?.(0.86, 'Rigging hero banana fronds for explosion recoil…');
    await yieldFrame();
    this.heroBananaSource = TreeGen.createTree({
      species: 'Banana',
      seed: 29,
      resolution: tier.treeResolution,
    });
    this.heroBananaRig = TreeGen.createTreeRig(this.heroBananaSource, {
      maxBones: 24,
      profile: 'game',
    });

    this.heroBananaPositions = HERO_BANANAS.map(([x, z]) => new THREE.Vector3(x, 0, z));
    const heroMats = this.heroBananaPositions.map((pos, idx) =>
      new THREE.Matrix4()
        .makeRotationY(idx * 2.1 + 0.6)
        .setPosition(pos.x, pos.y, pos.z),
    );
    this.heroBananaBatch = TreeGen.createSkinnedInstances(this.heroBananaRig, heroMats);
    repairZeroNormals(this.heroBananaBatch);
    this.injectPyroIntoHierarchy(this.heroBananaBatch, pyroLights, 'herobanana');
    scene.add(this.heroBananaBatch);

    for (const p of this.heroBananaPositions) {
      physics.addStaticCylinder(new THREE.Vector3(p.x, 1.1, p.z), 1.1, 0.22);
    }

    // 4. Wall-Conforming Bougainvillea & Golden Pothos Hanging Vines!
    onProgress?.(0.91, 'Draping Bougainvillea & Golden Pothos over alley balconies…');
    await yieldFrame();
    for (const target of vineTargets) {
      const nonIndexed = target.mesh.geometry
        .clone()
        .toNonIndexed()
        .applyMatrix4(target.mesh.matrixWorld);
      const surface = TreeGen.createSurface(
        nonIndexed.attributes.position.array as Float32Array,
      );
      nonIndexed.dispose();
      target.mesh.geometry.dispose();

      const vine = TreeGen.createHangingPlants(
        {
          plants: [
            { name: 'Bougainvillea', amount: 0.85, colour: target.primaryColor },
            { name: 'Golden Pothos', amount: 0.35 },
          ],
          area: target.dabs,
          length: 1.85,
          flowers: 1.35,
          density: tier.id === 'high' ? 1.0 : 0.7,
          style: 'Automatic',
          seed: 19,
        },
        surface,
      );

      if (vine) {
        repairZeroNormals(vine);
        this.injectPyroIntoHierarchy(vine, pyroLights, 'vine');
        scene.add(vine);
        const wind = TreeGen.attachTreeWind(vine);
        const dab0 = target.dabs[0];
        this.vineMeshes.push(vine);
        this.vineWinds.push({
          center: new THREE.Vector3(dab0[0], dab0[1], dab0[2]),
          wind,
        });
      }
    }

    // 5. Patchy Vacant-Lot Talahib / Tussock Grass Patch by Estero Corner
    const grassPatch = TreeGen.createGrassTile(
      {
        preset: 'tussock',
        quality: 'mobile',
        size: 5,
        height: 0.36,
        dryness: 0.42,
        patchiness: 0.58,
        seed: 88,
      },
      128,
    );
    grassPatch.position.set(-16.0, 0.01, -19.2);
    repairZeroNormals(grassPatch);
    this.injectPyroIntoHierarchy(grassPatch, pyroLights, 'grass');
    scene.add(grassPatch);
    this.grassTiles.push(grassPatch);
  }

  /**
   * Registers an omnidirectional firecracker shockwave gust!
   * - Shakes all trees/shrubs/vines within `radius` via ProcThreeTree's 3D GPU spherical wind zones
   * - Physically bends individual rigged hero Banana fronds closest to the blast!
   */
  public triggerBlastShockwave(origin: THREE.Vector3, radius: number, peakStrength: number): void {
    this.activeGusts.push({
      x: origin.x,
      y: origin.y,
      z: origin.z,
      radius,
      peakStrength: Math.min(2.0, peakStrength),
      age: 0,
      duration: 0.75,
    });
    if (this.activeGusts.length > 7) {
      this.activeGusts.shift();
    }

    // Physical per-branch recoil on hero Banana clumps!
    if (this.heroBananaBatch) {
      for (let i = 0; i < this.heroBananaPositions.length; i++) {
        const treePos = this.heroBananaPositions[i];
        const dist = treePos.distanceTo(origin);
        if (dist < radius) {
          const factor = 1 - dist / radius;
          const impulse = treePos
            .clone()
            .sub(origin)
            .setY(0.35)
            .normalize()
            .multiplyScalar(1.85 * factor * Math.min(1.5, peakStrength));
          this.heroBananaBatch.push(i, origin, impulse, Math.max(4.5, radius * 0.7));
        }
      }
    }
  }

  public update(dt: number, elapsed: number): void {
    for (let i = this.activeGusts.length - 1; i >= 0; i--) {
      const g = this.activeGusts[i];
      g.age += dt;
      if (g.age >= g.duration) {
        this.activeGusts.splice(i, 1);
      }
    }

    // Build GPU spherical wind fields (up to 8 zones, strictly clamped to [0..2] & [0..12] per wind.js!)
    const hasGusts = this.activeGusts.length > 0;
    const fields: WindFieldTuple[] = [];

    if (hasGusts) {
      // Base gentle night breeze global zone (radius = 0)
      fields.push([0, 0, 0, 0, 0.32, 0.14, 0.75, 0]);

      for (const g of this.activeGusts) {
        if (fields.length >= 8) break;
        const env = Math.exp(-5.2 * g.age) * Math.min(1, g.age / 0.035);
        const mag = Math.min(1.95, g.peakStrength * env);
        // Dominant radial/alley blast pulse + intense 11.5 Hz leaf rattle!
        const angle = (g.x * 0.7 + g.z * 1.3);
        const vx = Math.cos(angle) * mag;
        const vz = Math.sin(angle) * mag;
        const flutter = Math.min(1.98, 0.7 + 1.28 * env);
        fields.push([g.x, g.y, g.z, g.radius, vx, vz, flutter, 11.5]);
      }
    }

    if (this.stand) {
      if (hasGusts) {
        this.stand.updateWind(elapsed, 0.85, { direction: 25, speed: 1.0, flutter: 1.1, fields });
      } else {
        this.stand.updateWind(elapsed, 0.38, { direction: 25, speed: 0.95, flutter: 0.85 });
      }
    }

    if (this.heroBananaBatch) {
      this.heroBananaBatch.updateWind(elapsed, hasGusts ? 0.95 : 0.42, {
        direction: 25,
        speed: 1.0,
      });
    }

    for (const vw of this.vineWinds) {
      if (hasGusts) {
        // Compute true outward radial gust direction specifically toward this balcony vine!
        const vineFields: WindFieldTuple[] = [[0, 0, 0, 0, 0.3, 0.12, 0.75, 0]];
        for (const g of this.activeGusts) {
          if (vineFields.length >= 8) break;
          const dist = vw.center.distanceTo(new THREE.Vector3(g.x, g.y, g.z));
          if (dist > g.radius + 4) continue;
          const env = Math.exp(-5.0 * g.age) * Math.min(1, g.age / 0.035);
          const dx = vw.center.x - g.x;
          const dz = vw.center.z - g.z;
          const len = Math.hypot(dx, dz) || 1;
          const mag = Math.min(1.95, g.peakStrength * env);
          vineFields.push([
            g.x,
            g.y,
            g.z,
            g.radius + 4,
            (dx / len) * mag,
            (dz / len) * mag,
            Math.min(1.98, 0.75 + 1.2 * env),
            11.5,
          ]);
        }
        vw.wind.update(elapsed, 0.85, { fields: vineFields });
      } else {
        vw.wind.update(elapsed, 0.42);
      }
    }

    for (const gt of this.grassTiles) {
      gt.updateWind(elapsed, 0.45);
    }
  }

  /** Clay pots for the plants that stand on paving. */
  private buildPots(scene: THREE.Scene, pyroLights: PyroLightPool, physics: PhysicsWorld): void {
    const h = POT_HEIGHT;
    const profile = [
      [0, 0], [0.2, 0], [0.29, h * 0.8], [0.33, h * 0.8], [0.34, h], [0.29, h], [0.28, h - 0.05], [0, h - 0.05],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    const potted = PLANTINGS.filter((p) => p.potOn !== undefined);
    const material = new THREE.MeshStandardMaterial({ color: 0x8f4c30, roughness: 0.88 });
    material.onBeforeCompile = (shader) => {
      // Dark soil fills the pot; the clay is stained by damp from below.
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vPot;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPot = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vPot;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float soil = step(length(vPot.xz), 0.281) * step(${(h - 0.06).toFixed(3)}, vPot.y);
          diffuseColor.rgb *= 0.65 + 0.35 * smoothstep(0.0, 0.25, vPot.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.02, 0.013), soil);`,
        );
    };
    pyroLights.injectMaterial(material, 'pot');
    const pots = new THREE.InstancedMesh(new THREE.LatheGeometry(profile, 20), material, potted.length);
    potted.forEach((p, i) => {
      pots.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.potOn!, p.z));
      physics.addStaticCylinder(new THREE.Vector3(p.x, p.potOn! + h / 2, p.z), h / 2, 0.33);
    });
    pots.castShadow = true;
    pots.receiveShadow = true;
    pots.computeBoundingSphere();
    scene.add(pots);
    this.pots = pots;
  }

  private injectPyroIntoHierarchy(
    obj: THREE.Object3D,
    pyroLights: PyroLightPool,
    tagPrefix: string,
  ): void {
    let idx = 0;
    obj.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          if (m.name === 'leaf') softenLeafShine(m as THREE.MeshStandardMaterial);
          pyroLights.injectMaterial(m as THREE.MeshStandardMaterial, `${tagPrefix}_${idx++}`);
        }
      }
    });
  }

  public dispose(): void {
    if (this.pots) {
      this.pots.geometry.dispose();
      (this.pots.material as THREE.Material).dispose();
      this.pots.dispose();
    }
    this.stand?.dispose();
    this.heroBananaBatch?.dispose();
    this.heroBananaRig?.dispose();
    this.heroBananaSource?.dispose();
    for (const vw of this.vineWinds) vw.wind.dispose();
    for (const vm of this.vineMeshes) vm.dispose();
    for (const gt of this.grassTiles) gt.dispose();
  }
}
