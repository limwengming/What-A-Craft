import * as THREE from 'three';
import { MAX_MOBS, MobEntity, MobKind } from './mobs';

interface ArticulatedZombie {
  root: THREE.Group;
  headPivot: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  fireGroup: THREE.Group;
  bodyMeshes: THREE.Mesh[];
}

interface ArticulatedQuadruped {
  root: THREE.Group;
  headPivot: THREE.Group;
  legFL: THREE.Group;
  legFR: THREE.Group;
  legBL: THREE.Group;
  legBR: THREE.Group;
  bodyMeshes: THREE.Mesh[];
  woolMeshes?: THREE.Mesh[];
}

interface ArticulatedVillager {
  root: THREE.Group;
  headPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  bodyMeshes: THREE.Mesh[];
}

interface MobRig {
  root: THREE.Group;
  zombie: ArticulatedZombie;
  pig: ArticulatedQuadruped;
  sheep: ArticulatedQuadruped;
  villager: ArticulatedVillager;
  wasHurt: boolean;
  lastKind: MobKind | null;
}

/**
 * Zero-GC pre-allocated 3D visual pool for all pooled mobs (Zombies, Pigs, Sheep).
 * Shares all geometries and materials across every rig so spawning/despawning
 * and animating mobs incurs ZERO allocations inside requestAnimationFrame.
 */
export class MobVisualPool {
  readonly group = new THREE.Group();
  private readonly rigs: MobRig[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly hurtMat: THREE.MeshStandardMaterial;

  constructor(scene: THREE.Scene) {
    this.hurtMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xff4b4b,
        emissive: 0x991111,
        emissiveIntensity: 0.65,
        roughness: 0.75,
      }),
    );

    // Shared materials
    const zombieSkin = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x5c8f4b, roughness: 0.9 }));
    const zombieEye = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x162214, roughness: 0.8 }));
    const zombieShirt = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x2c8c96, roughness: 0.88 }));
    const zombiePants = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x3b4886, roughness: 0.92 }));
    const fireMatOuter = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff7b1c,
        transparent: true,
        opacity: 0.82,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const fireMatInner = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffe45c,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );

    const pigPink = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xf1a1a8, roughness: 0.88 }));
    const pigSnout = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xe3848e, roughness: 0.86 }));
    const pigDark = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x5e2c33, roughness: 0.85 }));
    const eyeWhite = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xfafafa, roughness: 0.6 }));
    const eyePupil = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.6 }));

    const sheepWool = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xf2efe7, roughness: 0.96 }));
    const sheepFace = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xdab89c, roughness: 0.9 }));
    const sheepHoof = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x4b4642, roughness: 0.92 }));

    const villagerSkin = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xbd8b67, roughness: 0.88 }));
    const villagerRobe = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x6b472b, roughness: 0.92 }));
    const villagerTrim = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x4b321e, roughness: 0.94 }));
    const villagerEye = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x2d9c52, roughness: 0.6 }));

    // Shared Zombie geometries
    const zHeadGeo = this.trackGeo(new THREE.BoxGeometry(0.46, 0.46, 0.46));
    const zEyeGeo = this.trackGeo(new THREE.BoxGeometry(0.11, 0.06, 0.04));
    const zTorsoGeo = this.trackGeo(new THREE.BoxGeometry(0.48, 0.68, 0.26));
    const zArmGeo = this.trackGeo(new THREE.BoxGeometry(0.2, 0.62, 0.2));
    const zLegGeo = this.trackGeo(new THREE.BoxGeometry(0.21, 0.68, 0.21));
    const zFireGeo = this.trackGeo(new THREE.PlaneGeometry(0.92, 1.45));
    const zFireInnerGeo = this.trackGeo(new THREE.PlaneGeometry(0.62, 1.05));

    // Shared Pig geometries
    const pBodyGeo = this.trackGeo(new THREE.BoxGeometry(0.62, 0.5, 0.94));
    const pHeadGeo = this.trackGeo(new THREE.BoxGeometry(0.48, 0.46, 0.46));
    const pSnoutGeo = this.trackGeo(new THREE.BoxGeometry(0.24, 0.16, 0.12));
    const pNostrilGeo = this.trackGeo(new THREE.BoxGeometry(0.05, 0.06, 0.03));
    const pEarGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 0.14, 0.08));
    const pEyeGeo = this.trackGeo(new THREE.BoxGeometry(0.08, 0.07, 0.04));
    const pLegGeo = this.trackGeo(new THREE.BoxGeometry(0.18, 0.36, 0.18));

    // Shared Sheep geometries
    const sBodyGeo = this.trackGeo(new THREE.BoxGeometry(0.74, 0.62, 0.98));
    const sShavedBodyGeo = this.trackGeo(new THREE.BoxGeometry(0.58, 0.48, 0.84));
    const sHeadGeo = this.trackGeo(new THREE.BoxGeometry(0.42, 0.4, 0.48));
    const sCrownGeo = this.trackGeo(new THREE.BoxGeometry(0.48, 0.22, 0.52));
    const sEarGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 0.12, 0.08));
    const sLegUpperGeo = this.trackGeo(new THREE.BoxGeometry(0.21, 0.24, 0.21));
    const sLegLowerGeo = this.trackGeo(new THREE.BoxGeometry(0.16, 0.24, 0.16));

    // Shared Villager geometries
    const vHeadGeo = this.trackGeo(new THREE.BoxGeometry(0.44, 0.54, 0.44));
    const vNoseGeo = this.trackGeo(new THREE.BoxGeometry(0.12, 0.22, 0.14));
    const vBrowGeo = this.trackGeo(new THREE.BoxGeometry(0.36, 0.06, 0.04));
    const vRobeGeo = this.trackGeo(new THREE.BoxGeometry(0.5, 0.88, 0.32));
    const vBeltGeo = this.trackGeo(new THREE.BoxGeometry(0.52, 0.1, 0.34));
    const vArmsGeo = this.trackGeo(new THREE.BoxGeometry(0.54, 0.2, 0.24));
    const vLegGeo = this.trackGeo(new THREE.BoxGeometry(0.2, 0.58, 0.2));

    const makeMesh = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      bag: THREE.Mesh[],
    ): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.userData.baseMat = mat;
      m.castShadow = true;
      m.receiveShadow = true;
      bag.push(m);
      return m;
    };

    for (let i = 0; i < MAX_MOBS; i++) {
      const root = new THREE.Group();
      root.visible = false;

      // ---------- 1. ZOMBIE RIG ----------
      const zRoot = new THREE.Group();
      const zMeshes: THREE.Mesh[] = [];

      const zTorso = makeMesh(zTorsoGeo, zombieShirt, zMeshes);
      zTorso.position.set(0, 1.02, 0);
      zRoot.add(zTorso);

      const zHeadPivot = new THREE.Group();
      zHeadPivot.position.set(0, 1.36, 0);
      const zHead = makeMesh(zHeadGeo, zombieSkin, zMeshes);
      zHead.position.set(0, 0.23, 0);
      zHeadPivot.add(zHead);

      const zEyeL = makeMesh(zEyeGeo, zombieEye, zMeshes);
      zEyeL.position.set(-0.11, 0.25, -0.23);
      zHeadPivot.add(zEyeL);
      const zEyeR = makeMesh(zEyeGeo, zombieEye, zMeshes);
      zEyeR.position.set(0.11, 0.25, -0.23);
      zHeadPivot.add(zEyeR);
      zRoot.add(zHeadPivot);

      const zLeftArmPivot = new THREE.Group();
      zLeftArmPivot.position.set(-0.34, 1.28, 0);
      const zLeftArm = makeMesh(zArmGeo, zombieSkin, zMeshes);
      zLeftArm.position.set(0, -0.24, 0);
      zLeftArmPivot.add(zLeftArm);
      zRoot.add(zLeftArmPivot);

      const zRightArmPivot = new THREE.Group();
      zRightArmPivot.position.set(0.34, 1.28, 0);
      const zRightArm = makeMesh(zArmGeo, zombieSkin, zMeshes);
      zRightArm.position.set(0, -0.24, 0);
      zRightArmPivot.add(zRightArm);
      zRoot.add(zRightArmPivot);

      const zLeftLegPivot = new THREE.Group();
      zLeftLegPivot.position.set(-0.13, 0.68, 0);
      const zLeftLeg = makeMesh(zLegGeo, zombiePants, zMeshes);
      zLeftLeg.position.set(0, -0.34, 0);
      zLeftLegPivot.add(zLeftLeg);
      zRoot.add(zLeftLegPivot);

      const zRightLegPivot = new THREE.Group();
      zRightLegPivot.position.set(0.13, 0.68, 0);
      const zRightLeg = makeMesh(zLegGeo, zombiePants, zMeshes);
      zRightLeg.position.set(0, -0.34, 0);
      zRightLegPivot.add(zRightLeg);
      zRoot.add(zRightLegPivot);

      // Flame aura for sunlight burning
      const fireGroup = new THREE.Group();
      fireGroup.visible = false;
      fireGroup.position.set(0, 0.9, 0);
      const f1 = new THREE.Mesh(zFireGeo, fireMatOuter);
      f1.rotation.y = Math.PI * 0.25;
      const f2 = new THREE.Mesh(zFireGeo, fireMatOuter);
      f2.rotation.y = -Math.PI * 0.25;
      const f3 = new THREE.Mesh(zFireInnerGeo, fireMatInner);
      f3.rotation.y = 0;
      fireGroup.add(f1, f2, f3);
      zRoot.add(fireGroup);

      zRoot.visible = false;
      root.add(zRoot);

      // ---------- 2. PIG RIG ----------
      const pRoot = new THREE.Group();
      const pMeshes: THREE.Mesh[] = [];

      const pBody = makeMesh(pBodyGeo, pigPink, pMeshes);
      pBody.position.set(0, 0.6, 0);
      pRoot.add(pBody);

      const pHeadPivot = new THREE.Group();
      pHeadPivot.position.set(0, 0.72, -0.46);
      const pHead = makeMesh(pHeadGeo, pigPink, pMeshes);
      pHead.position.set(0, 0, -0.18);
      pHeadPivot.add(pHead);

      const pSnout = makeMesh(pSnoutGeo, pigSnout, pMeshes);
      pSnout.position.set(0, -0.06, -0.45);
      pHeadPivot.add(pSnout);

      const pNosL = makeMesh(pNostrilGeo, pigDark, pMeshes);
      pNosL.position.set(-0.06, -0.05, -0.51);
      pHeadPivot.add(pNosL);
      const pNosR = makeMesh(pNostrilGeo, pigDark, pMeshes);
      pNosR.position.set(0.06, -0.05, -0.51);
      pHeadPivot.add(pNosR);

      const pEyeL = makeMesh(pEyeGeo, eyePupil, pMeshes);
      pEyeL.position.set(-0.15, 0.06, -0.41);
      pHeadPivot.add(pEyeL);
      const pEyeR = makeMesh(pEyeGeo, eyePupil, pMeshes);
      pEyeR.position.set(0.15, 0.06, -0.41);
      pHeadPivot.add(pEyeR);

      const pEarL = makeMesh(pEarGeo, pigSnout, pMeshes);
      pEarL.position.set(-0.22, 0.19, -0.12);
      pEarL.rotation.z = 0.3;
      pHeadPivot.add(pEarL);
      const pEarR = makeMesh(pEarGeo, pigSnout, pMeshes);
      pEarR.position.set(0.22, 0.19, -0.12);
      pEarR.rotation.z = -0.3;
      pHeadPivot.add(pEarR);

      pRoot.add(pHeadPivot);

      const pLegFL = new THREE.Group();
      pLegFL.position.set(-0.19, 0.36, -0.3);
      const pLegFLMesh = makeMesh(pLegGeo, pigPink, pMeshes);
      pLegFLMesh.position.set(0, -0.18, 0);
      pLegFL.add(pLegFLMesh);

      const pLegFR = new THREE.Group();
      pLegFR.position.set(0.19, 0.36, -0.3);
      const pLegFRMesh = makeMesh(pLegGeo, pigPink, pMeshes);
      pLegFRMesh.position.set(0, -0.18, 0);
      pLegFR.add(pLegFRMesh);

      const pLegBL = new THREE.Group();
      pLegBL.position.set(-0.19, 0.36, 0.32);
      const pLegBLMesh = makeMesh(pLegGeo, pigPink, pMeshes);
      pLegBLMesh.position.set(0, -0.18, 0);
      pLegBL.add(pLegBLMesh);

      const pLegBR = new THREE.Group();
      pLegBR.position.set(0.19, 0.36, 0.32);
      const pLegBRMesh = makeMesh(pLegGeo, pigPink, pMeshes);
      pLegBRMesh.position.set(0, -0.18, 0);
      pLegBR.add(pLegBRMesh);

      pRoot.add(pLegFL, pLegFR, pLegBL, pLegBR);
      pRoot.visible = false;
      root.add(pRoot);

      // ---------- 3. SHEEP RIG ----------
      const sRoot = new THREE.Group();
      const sMeshes: THREE.Mesh[] = [];
      const sWoolMeshes: THREE.Mesh[] = [];

      const sShavedBody = makeMesh(sShavedBodyGeo, sheepFace, sMeshes);
      sShavedBody.position.set(0, 0.72, 0);
      sRoot.add(sShavedBody);

      const sBody = makeMesh(sBodyGeo, sheepWool, sMeshes);
      sBody.position.set(0, 0.74, 0);
      sWoolMeshes.push(sBody);
      sRoot.add(sBody);

      const sHeadPivot = new THREE.Group();
      sHeadPivot.position.set(0, 0.88, -0.48);
      const sHead = makeMesh(sHeadGeo, sheepFace, sMeshes);
      sHead.position.set(0, -0.02, -0.2);
      sHeadPivot.add(sHead);

      const sCrown = makeMesh(sCrownGeo, sheepWool, sMeshes);
      sCrown.position.set(0, 0.14, -0.16);
      sWoolMeshes.push(sCrown);
      sHeadPivot.add(sCrown);

      const sEyeL = makeMesh(pEyeGeo, eyeWhite, sMeshes);
      sEyeL.position.set(-0.13, 0.02, -0.44);
      sHeadPivot.add(sEyeL);
      const sEyeR = makeMesh(pEyeGeo, eyeWhite, sMeshes);
      sEyeR.position.set(0.13, 0.02, -0.44);
      sHeadPivot.add(sEyeR);
      const sPupL = makeMesh(pNostrilGeo, eyePupil, sMeshes);
      sPupL.position.set(-0.13, 0.02, -0.46);
      sHeadPivot.add(sPupL);
      const sPupR = makeMesh(pNostrilGeo, eyePupil, sMeshes);
      sPupR.position.set(0.13, 0.02, -0.46);
      sHeadPivot.add(sPupR);

      const sEarL = makeMesh(sEarGeo, sheepFace, sMeshes);
      sEarL.position.set(-0.24, 0.06, -0.14);
      sEarL.rotation.z = 0.25;
      sHeadPivot.add(sEarL);
      const sEarR = makeMesh(sEarGeo, sheepFace, sMeshes);
      sEarR.position.set(0.24, 0.06, -0.14);
      sEarR.rotation.z = -0.25;
      sHeadPivot.add(sEarR);
      sRoot.add(sHeadPivot);

      const buildSheepLeg = (lx: number, lz: number): THREE.Group => {
        const pivot = new THREE.Group();
        pivot.position.set(lx, 0.46, lz);
        const upper = makeMesh(sLegUpperGeo, sheepWool, sMeshes);
        upper.position.set(0, -0.12, 0);
        sWoolMeshes.push(upper);
        const lower = makeMesh(sLegLowerGeo, sheepHoof, sMeshes);
        lower.position.set(0, -0.34, 0);
        const upperShaved = makeMesh(sLegLowerGeo, sheepFace, sMeshes);
        upperShaved.position.set(0, -0.12, 0);
        pivot.add(upperShaved, upper, lower);
        return pivot;
      };

      const sLegFL = buildSheepLeg(-0.21, -0.31);
      const sLegFR = buildSheepLeg(0.21, -0.31);
      const sLegBL = buildSheepLeg(-0.21, 0.33);
      const sLegBR = buildSheepLeg(0.21, 0.33);

      sRoot.add(sLegFL, sLegFR, sLegBL, sLegBR);
      sRoot.visible = false;
      root.add(sRoot);

      // ---------- 4. VILLAGER RIG ----------
      const vRoot = new THREE.Group();
      const vMeshes: THREE.Mesh[] = [];

      const vRobe = makeMesh(vRobeGeo, villagerRobe, vMeshes);
      vRobe.position.set(0, 0.96, 0);
      vRoot.add(vRobe);

      const vBelt = makeMesh(vBeltGeo, villagerTrim, vMeshes);
      vBelt.position.set(0, 0.78, 0);
      vRoot.add(vBelt);

      const vArms = makeMesh(vArmsGeo, villagerRobe, vMeshes);
      vArms.position.set(0, 1.06, -0.18);
      vArms.rotation.x = 0.42;
      vRoot.add(vArms);

      const vHeadPivot = new THREE.Group();
      vHeadPivot.position.set(0, 1.4, 0);
      const vHead = makeMesh(vHeadGeo, villagerSkin, vMeshes);
      vHead.position.set(0, 0.27, 0);
      vHeadPivot.add(vHead);

      const vBrow = makeMesh(vBrowGeo, villagerTrim, vMeshes);
      vBrow.position.set(0, 0.34, -0.22);
      vHeadPivot.add(vBrow);

      const vEyeL = makeMesh(pEyeGeo, villagerEye, vMeshes);
      vEyeL.position.set(-0.1, 0.27, -0.22);
      vHeadPivot.add(vEyeL);
      const vEyeR = makeMesh(pEyeGeo, villagerEye, vMeshes);
      vEyeR.position.set(0.1, 0.27, -0.22);
      vHeadPivot.add(vEyeR);

      const vNose = makeMesh(vNoseGeo, villagerSkin, vMeshes);
      vNose.position.set(0, 0.17, -0.27);
      vHeadPivot.add(vNose);
      vRoot.add(vHeadPivot);

      const vLeftLegPivot = new THREE.Group();
      vLeftLegPivot.position.set(-0.12, 0.58, 0);
      const vLeftLeg = makeMesh(vLegGeo, villagerTrim, vMeshes);
      vLeftLeg.position.set(0, -0.29, 0);
      vLeftLegPivot.add(vLeftLeg);
      vRoot.add(vLeftLegPivot);

      const vRightLegPivot = new THREE.Group();
      vRightLegPivot.position.set(0.12, 0.58, 0);
      const vRightLeg = makeMesh(vLegGeo, villagerTrim, vMeshes);
      vRightLeg.position.set(0, -0.29, 0);
      vRightLegPivot.add(vRightLeg);
      vRoot.add(vRightLegPivot);

      vRoot.visible = false;
      root.add(vRoot);

      this.group.add(root);
      this.rigs.push({
        root,
        zombie: {
          root: zRoot,
          headPivot: zHeadPivot,
          leftArmPivot: zLeftArmPivot,
          rightArmPivot: zRightArmPivot,
          leftLegPivot: zLeftLegPivot,
          rightLegPivot: zRightLegPivot,
          fireGroup,
          bodyMeshes: zMeshes,
        },
        pig: {
          root: pRoot,
          headPivot: pHeadPivot,
          legFL: pLegFL,
          legFR: pLegFR,
          legBL: pLegBL,
          legBR: pLegBR,
          bodyMeshes: pMeshes,
        },
        sheep: {
          root: sRoot,
          headPivot: sHeadPivot,
          legFL: sLegFL,
          legFR: sLegFR,
          legBL: sLegBL,
          legBR: sLegBR,
          bodyMeshes: sMeshes,
          woolMeshes: sWoolMeshes,
        },
        villager: {
          root: vRoot,
          headPivot: vHeadPivot,
          leftLegPivot: vLeftLegPivot,
          rightLegPivot: vRightLegPivot,
          bodyMeshes: vMeshes,
        },
        wasHurt: false,
        lastKind: null,
      });
    }

    scene.add(this.group);
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  private applyHurtTint(meshes: THREE.Mesh[], hurt: boolean): void {
    for (let i = 0; i < meshes.length; i++) {
      const m = meshes[i];
      m.material = hurt ? this.hurtMat : (m.userData.baseMat as THREE.Material);
    }
  }

  private getMeshesForKind(rig: MobRig, kind: MobKind): THREE.Mesh[] {
    if (kind === 'zombie') return rig.zombie.bodyMeshes;
    if (kind === 'villager') return rig.villager.bodyMeshes;
    if (kind === 'pig') return rig.pig.bodyMeshes;
    return rig.sheep.bodyMeshes;
  }

  /** Syncs all pre-allocated 3D mob rigs with the pure pooled simulation state (ZERO allocations). */
  syncAll(pool: MobEntity[], elapsedSec: number): void {
    for (let i = 0; i < this.rigs.length; i++) {
      const rig = this.rigs[i];
      const mob = pool[i];
      if (!mob || !mob.active) {
        if (rig.root.visible) {
          rig.root.visible = false;
          if (rig.wasHurt && rig.lastKind) {
            this.applyHurtTint(this.getMeshesForKind(rig, rig.lastKind), false);
            rig.wasHurt = false;
          }
        }
        continue;
      }

      rig.root.visible = true;
      rig.root.position.set(mob.x, mob.y, mob.z);
      rig.root.rotation.y = mob.yaw;

      const isZombie = mob.kind === 'zombie';
      const isVillager = mob.kind === 'villager';
      const isPig = mob.kind === 'pig';
      const isSheep = mob.kind === 'sheep';

      if (rig.lastKind !== mob.kind) {
        if (rig.wasHurt && rig.lastKind) {
          this.applyHurtTint(this.getMeshesForKind(rig, rig.lastKind), false);
          rig.wasHurt = false;
        }
        rig.zombie.root.visible = isZombie;
        rig.villager.root.visible = isVillager;
        rig.pig.root.visible = isPig;
        rig.sheep.root.visible = isSheep;
        rig.lastKind = mob.kind;
      }

      const speed = Math.hypot(mob.vx, mob.vz);
      const strideAmp = Math.min(1, speed / 2.2) * 0.65;
      const swing = Math.sin(mob.walkPhase) * strideAmp;
      const isHurt = mob.hurtFlash > 0.12;

      if (isZombie) {
        const z = rig.zombie;
        z.headPivot.rotation.y = mob.headYaw;
        z.leftLegPivot.rotation.x = swing;
        z.rightLegPivot.rotation.x = -swing;
        const armSway = Math.sin(elapsedSec * 3.2 + i) * 0.08;
        z.leftArmPivot.rotation.x = -Math.PI * 0.48 + armSway;
        z.rightArmPivot.rotation.x = -Math.PI * 0.48 - armSway;
        z.fireGroup.visible = mob.onFire;
        if (mob.onFire) {
          const flicker = 0.88 + Math.sin(elapsedSec * 22 + i * 1.7) * 0.18;
          z.fireGroup.scale.set(1, flicker, 1);
          z.fireGroup.rotation.y = elapsedSec * 2.4;
        }
        if (isHurt !== rig.wasHurt) {
          this.applyHurtTint(z.bodyMeshes, isHurt);
          rig.wasHurt = isHurt;
        }
      } else if (isVillager) {
        const v = rig.villager;
        v.headPivot.rotation.y = mob.headYaw;
        v.headPivot.rotation.x = Math.sin(elapsedSec * 1.5 + i) * 0.04;
        v.leftLegPivot.rotation.x = swing * 0.85;
        v.rightLegPivot.rotation.x = -swing * 0.85;
        if (isHurt !== rig.wasHurt) {
          this.applyHurtTint(v.bodyMeshes, isHurt);
          rig.wasHurt = isHurt;
        }
      } else {
        const q = isPig ? rig.pig : rig.sheep;
        q.headPivot.rotation.y = mob.headYaw;
        q.headPivot.rotation.x = Math.sin(elapsedSec * 1.6 + i) * 0.05;
        q.legFL.rotation.x = swing;
        q.legBR.rotation.x = swing;
        q.legFR.rotation.x = -swing;
        q.legBL.rotation.x = -swing;
        if (isSheep && q.woolMeshes) {
          const showWool = !mob.sheared;
          for (let w = 0; w < q.woolMeshes.length; w++) {
            q.woolMeshes[w].visible = showWool;
          }
        }
        if (isHurt !== rig.wasHurt) {
          this.applyHurtTint(q.bodyMeshes, isHurt);
          rig.wasHurt = isHurt;
        }
      }
    }
  }

  dispose(): void {
    this.group.parent?.remove(this.group);
    for (let i = 0; i < this.geometries.length; i++) {
      this.geometries[i].dispose();
    }
    for (let i = 0; i < this.materials.length; i++) {
      this.materials[i].dispose();
    }
  }
}
