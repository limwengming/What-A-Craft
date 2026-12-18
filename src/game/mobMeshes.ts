import * as THREE from 'three';
import { EnderDragonState } from './dimensions';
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

interface ArticulatedChicken {
  root: THREE.Group;
  headPivot: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  wingL: THREE.Group;
  wingR: THREE.Group;
  bodyMeshes: THREE.Mesh[];
}

interface ArticulatedCreeper {
  root: THREE.Group;
  headPivot: THREE.Group;
  legFL: THREE.Group;
  legFR: THREE.Group;
  legBL: THREE.Group;
  legBR: THREE.Group;
  bodyMeshes: THREE.Mesh[];
}

interface ArticulatedSkeleton {
  root: THREE.Group;
  headPivot: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  fireGroup: THREE.Group;
  bodyMeshes: THREE.Mesh[];
}

interface ArticulatedSpider {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  legsL: THREE.Group[];
  legsR: THREE.Group[];
  bodyMeshes: THREE.Mesh[];
}

interface ArticulatedEnderman {
  root: THREE.Group;
  headPivot: THREE.Group;
  jawMesh: THREE.Mesh;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  bodyMeshes: THREE.Mesh[];
}

interface MobRig {
  root: THREE.Group;
  zombie: ArticulatedZombie;
  creeper: ArticulatedCreeper;
  skeleton: ArticulatedSkeleton;
  spider: ArticulatedSpider;
  enderman: ArticulatedEnderman;
  pig: ArticulatedQuadruped;
  sheep: ArticulatedQuadruped;
  cow: ArticulatedQuadruped;
  chicken: ArticulatedChicken;
  villager: ArticulatedVillager;
  wasHurt: boolean;
  wasWhiteFlash: boolean;
  lastKind: MobKind | null;
}

/**
 * Zero-GC pre-allocated 3D visual pool for all pooled mobs (Zombies, Creepers, Skeletons, Spiders, Pigs, Sheep, Cows, Chickens, Villagers).
 * Shares all geometries and materials across every rig so spawning/despawning
 * and animating mobs incurs ZERO allocations inside requestAnimationFrame.
 */
export class MobVisualPool {
  readonly group = new THREE.Group();
  private readonly rigs: MobRig[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly hurtMat: THREE.MeshStandardMaterial;
  private readonly whiteFlashMat: THREE.MeshStandardMaterial;

  constructor(scene: THREE.Scene) {
    this.hurtMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xff4b4b,
        emissive: 0x991111,
        emissiveIntensity: 0.65,
        roughness: 0.75,
      }),
    );
    this.whiteFlashMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xffffff,
        emissiveIntensity: 0.92,
        roughness: 0.4,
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

    const sheepWool = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.96 }));
    const sheepFace = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xe3bfa4, roughness: 0.9 }));
    const sheepHoof = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x4b4642, roughness: 0.92 }));

    const cowBrown = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x5c3c28, roughness: 0.92 }));
    const cowWhite = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xf3f0e8, roughness: 0.92 }));
    const cowMuzzle = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xc99c8e, roughness: 0.88 }));
    const cowHorn = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xd9cfb8, roughness: 0.82 }));

    const chickenWhite = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xfafaf6, roughness: 0.9 }));
    const chickenBeak = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xe8a828, roughness: 0.78 }));
    const chickenWattle = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xc92a2a, roughness: 0.82 }));

    const villagerSkin = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xbd8b67, roughness: 0.88 }));
    const villagerRobe = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x6b472b, roughness: 0.92 }));
    const villagerTrim = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x4b321e, roughness: 0.94 }));
    const villagerEye = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x2d9c52, roughness: 0.6 }));

    // Creeper, Skeleton & Spider materials
    const creeperMain = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x52a846, roughness: 0.92 }));
    const creeperDark = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x35782d, roughness: 0.94 }));
    const creeperLight = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x72c862, roughness: 0.9 }));
    const creeperFace = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x111510, roughness: 0.85 }));

    const skelBone = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xe6e3d8, roughness: 0.82 }));
    const skelDark = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x2c2e33, roughness: 0.85 }));
    const skelBowWood = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x7b4f26, roughness: 0.88 }));
    const skelBowString = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xefece4, roughness: 0.7 }));

    const spiderBody = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x2b2421, roughness: 0.9 }));
    const spiderDark = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x1c1715, roughness: 0.94 }));
    const spiderEyeRed = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xff2222,
        emissive: 0xff1111,
        emissiveIntensity: 1.4,
        roughness: 0.3,
      }),
    );

    const enderBlack = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x111015, roughness: 0.92 }));
    const enderDark = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x1d1824, roughness: 0.88 }));
    const enderEyeGlow = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf472ff,
        emissive: 0xd946ef,
        emissiveIntensity: 2.0,
        roughness: 0.2,
      }),
    );

    // Shared Zombie geometries
    const zHeadGeo = this.trackGeo(new THREE.BoxGeometry(0.46, 0.46, 0.46));
    const zEyeGeo = this.trackGeo(new THREE.BoxGeometry(0.11, 0.06, 0.04));
    const zTorsoGeo = this.trackGeo(new THREE.BoxGeometry(0.48, 0.68, 0.26));
    const zArmGeo = this.trackGeo(new THREE.BoxGeometry(0.2, 0.62, 0.2));
    const zLegGeo = this.trackGeo(new THREE.BoxGeometry(0.21, 0.68, 0.21));
    const zFireGeo = this.trackGeo(new THREE.PlaneGeometry(0.92, 1.45));
    const zFireInnerGeo = this.trackGeo(new THREE.PlaneGeometry(0.62, 1.05));

    // Shared Creeper geometries (tall green blocky body, mottled patches, 4 stubby feet, iconic frowning face)
    const crTorsoGeo = this.trackGeo(new THREE.BoxGeometry(0.46, 0.74, 0.28));
    const crHeadGeo = this.trackGeo(new THREE.BoxGeometry(0.46, 0.46, 0.46));
    const crPatchGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 0.14, 0.3));
    const crPatchSideGeo = this.trackGeo(new THREE.BoxGeometry(0.48, 0.14, 0.14));
    const crEyeGeo = this.trackGeo(new THREE.BoxGeometry(0.11, 0.11, 0.03));
    const crMouthMidGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 0.14, 0.03));
    const crMouthSideGeo = this.trackGeo(new THREE.BoxGeometry(0.07, 0.15, 0.03));
    const crFootGeo = this.trackGeo(new THREE.BoxGeometry(0.2, 0.38, 0.2));

    // Shared Skeleton geometries (slim white bone limbs, ribcage, skull, 3D wooden bow)
    const skHeadGeo = this.trackGeo(new THREE.BoxGeometry(0.44, 0.44, 0.44));
    const skSocketGeo = this.trackGeo(new THREE.BoxGeometry(0.11, 0.09, 0.03));
    const skMouthGeo = this.trackGeo(new THREE.BoxGeometry(0.22, 0.06, 0.03));
    const skSpineGeo = this.trackGeo(new THREE.BoxGeometry(0.16, 0.66, 0.14));
    const skRibGeo = this.trackGeo(new THREE.BoxGeometry(0.42, 0.09, 0.22));
    const skLimbGeo = this.trackGeo(new THREE.BoxGeometry(0.11, 0.68, 0.11));
    const skBowLimbGeo = this.trackGeo(new THREE.BoxGeometry(0.06, 0.46, 0.06));
    const skBowStrGeo = this.trackGeo(new THREE.BoxGeometry(0.02, 0.62, 0.02));

    // Shared Spider geometries (wide flat dark arachnid, 8 articulated legs, glowing red eyes)
    const spHeadGeo = this.trackGeo(new THREE.BoxGeometry(0.44, 0.36, 0.42));
    const spThoraxGeo = this.trackGeo(new THREE.BoxGeometry(0.36, 0.28, 0.34));
    const spAbdomenGeo = this.trackGeo(new THREE.BoxGeometry(0.58, 0.42, 0.66));
    const spLegGeo = this.trackGeo(new THREE.BoxGeometry(0.68, 0.09, 0.09));
    const spEyeGeo = this.trackGeo(new THREE.BoxGeometry(0.07, 0.06, 0.03));

    // Shared Enderman geometries (tall slender 2.9-block silhouette, glowing magenta eyes, hinged jaw)
    const emHeadGeo = this.trackGeo(new THREE.BoxGeometry(0.46, 0.46, 0.46));
    const emJawGeo = this.trackGeo(new THREE.BoxGeometry(0.44, 0.14, 0.44));
    const emEyeGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 0.06, 0.04));
    const emTorsoGeo = this.trackGeo(new THREE.BoxGeometry(0.42, 0.68, 0.22));
    const emLimbGeo = this.trackGeo(new THREE.BoxGeometry(0.12, 1.56, 0.12));

    // Shared Pig geometries (authentic chunky Minecraft pig with protruding 3D snout & pixel eyes)
    const pBodyGeo = this.trackGeo(new THREE.BoxGeometry(0.62, 0.5, 0.94));
    const pHeadGeo = this.trackGeo(new THREE.BoxGeometry(0.48, 0.46, 0.44));
    const pSnoutGeo = this.trackGeo(new THREE.BoxGeometry(0.24, 0.16, 0.09));
    const pNostrilGeo = this.trackGeo(new THREE.BoxGeometry(0.05, 0.06, 0.03));
    const pEyeWhiteGeo = this.trackGeo(new THREE.BoxGeometry(0.11, 0.06, 0.03));
    const pEyePupilGeo = this.trackGeo(new THREE.BoxGeometry(0.055, 0.06, 0.035));
    const pEyeGeo = this.trackGeo(new THREE.BoxGeometry(0.08, 0.07, 0.04));
    const pLegGeo = this.trackGeo(new THREE.BoxGeometry(0.18, 0.36, 0.18));

    // Shared Sheep geometries (puffy wool helmet + square tan bare face, zero beard)
    const sBodyGeo = this.trackGeo(new THREE.BoxGeometry(0.76, 0.64, 1.0));
    const sShavedBodyGeo = this.trackGeo(new THREE.BoxGeometry(0.58, 0.48, 0.84));
    const sHeadWoolGeo = this.trackGeo(new THREE.BoxGeometry(0.46, 0.44, 0.4));
    const sFaceGeo = this.trackGeo(new THREE.BoxGeometry(0.36, 0.36, 0.14));
    const sLegUpperGeo = this.trackGeo(new THREE.BoxGeometry(0.21, 0.24, 0.21));
    const sLegLowerGeo = this.trackGeo(new THREE.BoxGeometry(0.16, 0.24, 0.16));

    // Shared Cow geometries
    const cBodyGeo = this.trackGeo(new THREE.BoxGeometry(0.72, 0.66, 1.08));
    const cSpotSideGeo = this.trackGeo(new THREE.BoxGeometry(0.03, 0.3, 0.38));
    const cSpotBackGeo = this.trackGeo(new THREE.BoxGeometry(0.36, 0.03, 0.4));
    const cHeadGeo = this.trackGeo(new THREE.BoxGeometry(0.48, 0.46, 0.42));
    const cMuzzleGeo = this.trackGeo(new THREE.BoxGeometry(0.32, 0.16, 0.08));
    const cHornGeo = this.trackGeo(new THREE.BoxGeometry(0.07, 0.14, 0.07));
    const cLegGeo = this.trackGeo(new THREE.BoxGeometry(0.22, 0.54, 0.22));

    // Shared Chicken geometries
    const chBodyGeo = this.trackGeo(new THREE.BoxGeometry(0.36, 0.34, 0.46));
    const chHeadGeo = this.trackGeo(new THREE.BoxGeometry(0.24, 0.26, 0.24));
    const chBeakGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 0.08, 0.12));
    const chWattleGeo = this.trackGeo(new THREE.BoxGeometry(0.08, 0.1, 0.06));
    const chWingGeo = this.trackGeo(new THREE.BoxGeometry(0.06, 0.22, 0.34));
    const chLegGeo = this.trackGeo(new THREE.BoxGeometry(0.06, 0.24, 0.06));
    const chFootGeo = this.trackGeo(new THREE.BoxGeometry(0.1, 0.03, 0.12));
    const chEyeGeo = this.trackGeo(new THREE.BoxGeometry(0.05, 0.05, 0.03));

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
      pHeadPivot.position.set(0, 0.72, -0.44);
      const pHead = makeMesh(pHeadGeo, pigPink, pMeshes);
      pHead.position.set(0, 0.02, -0.16);
      pHeadPivot.add(pHead);

      const pSnout = makeMesh(pSnoutGeo, pigSnout, pMeshes);
      pSnout.position.set(0, -0.06, -0.42);
      pHeadPivot.add(pSnout);

      const pNosL = makeMesh(pNostrilGeo, pigDark, pMeshes);
      pNosL.position.set(-0.06, -0.05, -0.465);
      pHeadPivot.add(pNosL);
      const pNosR = makeMesh(pNostrilGeo, pigDark, pMeshes);
      pNosR.position.set(0.06, -0.05, -0.465);
      pHeadPivot.add(pNosR);

      // Authentic sideways Minecraft pig eyes (white sclera + outer black pupil)
      const pEyeWhiteL = makeMesh(pEyeWhiteGeo, eyeWhite, pMeshes);
      pEyeWhiteL.position.set(-0.155, 0.07, -0.382);
      pHeadPivot.add(pEyeWhiteL);
      const pEyeWhiteR = makeMesh(pEyeWhiteGeo, eyeWhite, pMeshes);
      pEyeWhiteR.position.set(0.155, 0.07, -0.382);
      pHeadPivot.add(pEyeWhiteR);

      const pEyeL = makeMesh(pEyePupilGeo, eyePupil, pMeshes);
      pEyeL.position.set(-0.185, 0.07, -0.387);
      pHeadPivot.add(pEyeL);
      const pEyeR = makeMesh(pEyePupilGeo, eyePupil, pMeshes);
      pEyeR.position.set(0.185, 0.07, -0.387);
      pHeadPivot.add(pEyeR);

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
      sHeadPivot.position.set(0, 0.88, -0.46);
      // Full puffy white wool helmet enclosing the back & top of head
      const sHeadWool = makeMesh(sHeadWoolGeo, sheepWool, sMeshes);
      sHeadWool.position.set(0, 0.02, -0.13);
      sWoolMeshes.push(sHeadWool);
      sHeadPivot.add(sHeadWool);

      // Square tan bare face poking out cleanly on -Z (no weird overhang or beard)
      const sFace = makeMesh(sFaceGeo, sheepFace, sMeshes);
      sFace.position.set(0, -0.01, -0.27);
      sHeadPivot.add(sFace);

      const sEyeL = makeMesh(pEyeWhiteGeo, eyeWhite, sMeshes);
      sEyeL.position.set(-0.115, 0.04, -0.343);
      sHeadPivot.add(sEyeL);
      const sEyeR = makeMesh(pEyeWhiteGeo, eyeWhite, sMeshes);
      sEyeR.position.set(0.115, 0.04, -0.343);
      sHeadPivot.add(sEyeR);
      const sPupL = makeMesh(pEyePupilGeo, eyePupil, sMeshes);
      sPupL.position.set(-0.14, 0.04, -0.348);
      sHeadPivot.add(sPupL);
      const sPupR = makeMesh(pEyePupilGeo, eyePupil, sMeshes);
      sPupR.position.set(0.14, 0.04, -0.348);
      sHeadPivot.add(sPupR);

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

      // ---------- 3B. COW RIG ----------
      const cRoot = new THREE.Group();
      const cMeshes: THREE.Mesh[] = [];

      const cBody = makeMesh(cBodyGeo, cowBrown, cMeshes);
      cBody.position.set(0, 0.87, 0);
      cRoot.add(cBody);

      const cSpotL = makeMesh(cSpotSideGeo, cowWhite, cMeshes);
      cSpotL.position.set(-0.355, 0.9, -0.14);
      cRoot.add(cSpotL);
      const cSpotR = makeMesh(cSpotSideGeo, cowWhite, cMeshes);
      cSpotR.position.set(0.355, 0.86, 0.22);
      cRoot.add(cSpotR);
      const cSpotBack = makeMesh(cSpotBackGeo, cowWhite, cMeshes);
      cSpotBack.position.set(0.08, 1.195, -0.18);
      cRoot.add(cSpotBack);

      const cHeadPivot = new THREE.Group();
      cHeadPivot.position.set(0, 0.98, -0.52);
      const cHead = makeMesh(cHeadGeo, cowBrown, cMeshes);
      cHead.position.set(0, 0.04, -0.18);
      cHeadPivot.add(cHead);

      const cMuzzle = makeMesh(cMuzzleGeo, cowMuzzle, cMeshes);
      cMuzzle.position.set(0, -0.09, -0.4);
      cHeadPivot.add(cMuzzle);

      const cNosL = makeMesh(pNostrilGeo, cowBrown, cMeshes);
      cNosL.position.set(-0.09, -0.08, -0.44);
      cHeadPivot.add(cNosL);
      const cNosR = makeMesh(pNostrilGeo, cowBrown, cMeshes);
      cNosR.position.set(0.09, -0.08, -0.44);
      cHeadPivot.add(cNosR);

      const cHornL = makeMesh(cHornGeo, cowHorn, cMeshes);
      cHornL.position.set(-0.24, 0.25, -0.14);
      cHeadPivot.add(cHornL);
      const cHornR = makeMesh(cHornGeo, cowHorn, cMeshes);
      cHornR.position.set(0.24, 0.25, -0.14);
      cHeadPivot.add(cHornR);

      const cEyeWL = makeMesh(pEyeWhiteGeo, eyeWhite, cMeshes);
      cEyeWL.position.set(-0.16, 0.1, -0.392);
      cHeadPivot.add(cEyeWL);
      const cEyeWR = makeMesh(pEyeWhiteGeo, eyeWhite, cMeshes);
      cEyeWR.position.set(0.16, 0.1, -0.392);
      cHeadPivot.add(cEyeWR);
      const cPupL = makeMesh(pEyePupilGeo, eyePupil, cMeshes);
      cPupL.position.set(-0.185, 0.1, -0.397);
      cHeadPivot.add(cPupL);
      const cPupR = makeMesh(pEyePupilGeo, eyePupil, cMeshes);
      cPupR.position.set(0.185, 0.1, -0.397);
      cHeadPivot.add(cPupR);

      cRoot.add(cHeadPivot);

      const buildCowLeg = (lx: number, lz: number): THREE.Group => {
        const pivot = new THREE.Group();
        pivot.position.set(lx, 0.54, lz);
        const legMesh = makeMesh(cLegGeo, cowBrown, cMeshes);
        legMesh.position.set(0, -0.27, 0);
        pivot.add(legMesh);
        return pivot;
      };

      const cLegFL = buildCowLeg(-0.22, -0.36);
      const cLegFR = buildCowLeg(0.22, -0.36);
      const cLegBL = buildCowLeg(-0.22, 0.38);
      const cLegBR = buildCowLeg(0.22, 0.38);

      cRoot.add(cLegFL, cLegFR, cLegBL, cLegBR);
      cRoot.visible = false;
      root.add(cRoot);

      // ---------- 3C. CHICKEN RIG ----------
      const chRoot = new THREE.Group();
      const chMeshes: THREE.Mesh[] = [];

      const chBody = makeMesh(chBodyGeo, chickenWhite, chMeshes);
      chBody.position.set(0, 0.41, 0);
      chRoot.add(chBody);

      const chHeadPivot = new THREE.Group();
      chHeadPivot.position.set(0, 0.52, -0.18);
      const chHead = makeMesh(chHeadGeo, chickenWhite, chMeshes);
      chHead.position.set(0, 0.12, -0.06);
      chHeadPivot.add(chHead);

      const chBeak = makeMesh(chBeakGeo, chickenBeak, chMeshes);
      chBeak.position.set(0, 0.1, -0.22);
      chHeadPivot.add(chBeak);

      const chWattle = makeMesh(chWattleGeo, chickenWattle, chMeshes);
      chWattle.position.set(0, 0.02, -0.19);
      chHeadPivot.add(chWattle);

      const chEyeL = makeMesh(chEyeGeo, eyePupil, chMeshes);
      chEyeL.position.set(-0.085, 0.15, -0.182);
      chHeadPivot.add(chEyeL);
      const chEyeR = makeMesh(chEyeGeo, eyePupil, chMeshes);
      chEyeR.position.set(0.085, 0.15, -0.182);
      chHeadPivot.add(chEyeR);
      chRoot.add(chHeadPivot);

      const chWingL = new THREE.Group();
      chWingL.position.set(-0.18, 0.53, 0);
      const chWingLMesh = makeMesh(chWingGeo, chickenWhite, chMeshes);
      chWingLMesh.position.set(-0.03, -0.1, 0.02);
      chWingL.add(chWingLMesh);

      const chWingR = new THREE.Group();
      chWingR.position.set(0.18, 0.53, 0);
      const chWingRMesh = makeMesh(chWingGeo, chickenWhite, chMeshes);
      chWingRMesh.position.set(0.03, -0.1, 0.02);
      chWingR.add(chWingRMesh);
      chRoot.add(chWingL, chWingR);

      const buildChickenLeg = (lx: number): THREE.Group => {
        const pivot = new THREE.Group();
        pivot.position.set(lx, 0.24, 0.02);
        const legMesh = makeMesh(chLegGeo, chickenBeak, chMeshes);
        legMesh.position.set(0, -0.12, 0);
        const footMesh = makeMesh(chFootGeo, chickenBeak, chMeshes);
        footMesh.position.set(0, -0.225, -0.03);
        pivot.add(legMesh, footMesh);
        return pivot;
      };

      const chLegL = buildChickenLeg(-0.09);
      const chLegR = buildChickenLeg(0.09);
      chRoot.add(chLegL, chLegR);
      chRoot.visible = false;
      root.add(chRoot);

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

      // ---------- 7. CREEPER RIG ----------
      const crRoot = new THREE.Group();
      const crMeshes: THREE.Mesh[] = [];

      const crTorso = makeMesh(crTorsoGeo, creeperMain, crMeshes);
      crTorso.position.set(0, 0.74, 0);
      crRoot.add(crTorso);
      // Mottled camouflage patches on torso
      const crPatch1 = makeMesh(crPatchGeo, creeperDark, crMeshes);
      crPatch1.position.set(-0.11, 0.88, 0);
      crRoot.add(crPatch1);
      const crPatch2 = makeMesh(crPatchGeo, creeperLight, crMeshes);
      crPatch2.position.set(0.12, 0.62, 0);
      crRoot.add(crPatch2);
      const crPatch3 = makeMesh(crPatchSideGeo, creeperDark, crMeshes);
      crPatch3.position.set(0, 0.76, 0.02);
      crRoot.add(crPatch3);

      const crHeadPivot = new THREE.Group();
      crHeadPivot.position.set(0, 1.11, 0);
      const crHead = makeMesh(crHeadGeo, creeperMain, crMeshes);
      crHead.position.set(0, 0.23, 0);
      crHeadPivot.add(crHead);
      // Iconic black frowning Creeper face (-Z forward)
      const crEyeL = makeMesh(crEyeGeo, creeperFace, crMeshes);
      crEyeL.position.set(-0.11, 0.28, -0.23);
      crHeadPivot.add(crEyeL);
      const crEyeR = makeMesh(crEyeGeo, creeperFace, crMeshes);
      crEyeR.position.set(0.11, 0.28, -0.23);
      crHeadPivot.add(crEyeR);
      const crMouthMid = makeMesh(crMouthMidGeo, creeperFace, crMeshes);
      crMouthMid.position.set(0, 0.16, -0.23);
      crHeadPivot.add(crMouthMid);
      const crMouthL = makeMesh(crMouthSideGeo, creeperFace, crMeshes);
      crMouthL.position.set(-0.1, 0.10, -0.23);
      crHeadPivot.add(crMouthL);
      const crMouthR = makeMesh(crMouthSideGeo, creeperFace, crMeshes);
      crMouthR.position.set(0.1, 0.10, -0.23);
      crHeadPivot.add(crMouthR);
      crRoot.add(crHeadPivot);

      const makeCreeperFoot = (fx: number, fz: number): THREE.Group => {
        const pivot = new THREE.Group();
        pivot.position.set(fx, 0.38, fz);
        const foot = makeMesh(crFootGeo, creeperDark, crMeshes);
        foot.position.set(0, -0.19, 0);
        pivot.add(foot);
        crRoot.add(pivot);
        return pivot;
      };
      const crLegFL = makeCreeperFoot(-0.12, -0.22);
      const crLegFR = makeCreeperFoot(0.12, -0.22);
      const crLegBL = makeCreeperFoot(-0.12, 0.22);
      const crLegBR = makeCreeperFoot(0.12, 0.22);
      crRoot.visible = false;
      root.add(crRoot);

      // ---------- 8. SKELETON RIG (with Bow & Sunlight Fire) ----------
      const skRoot = new THREE.Group();
      const skMeshes: THREE.Mesh[] = [];

      const skSpine = makeMesh(skSpineGeo, skelBone, skMeshes);
      skSpine.position.set(0, 1.02, 0);
      skRoot.add(skSpine);
      for (let r = 0; r < 3; r++) {
        const rib = makeMesh(skRibGeo, skelBone, skMeshes);
        rib.position.set(0, 0.84 + r * 0.18, 0);
        skRoot.add(rib);
      }

      const skHeadPivot = new THREE.Group();
      skHeadPivot.position.set(0, 1.36, 0);
      const skHead = makeMesh(skHeadGeo, skelBone, skMeshes);
      skHead.position.set(0, 0.22, 0);
      skHeadPivot.add(skHead);
      const skEyeL = makeMesh(skSocketGeo, skelDark, skMeshes);
      skEyeL.position.set(-0.1, 0.24, -0.22);
      skHeadPivot.add(skEyeL);
      const skEyeR = makeMesh(skSocketGeo, skelDark, skMeshes);
      skEyeR.position.set(0.1, 0.24, -0.22);
      skHeadPivot.add(skEyeR);
      const skMouth = makeMesh(skMouthGeo, skelDark, skMeshes);
      skMouth.position.set(0, 0.1, -0.22);
      skHeadPivot.add(skMouth);
      skRoot.add(skHeadPivot);

      const skLeftArmPivot = new THREE.Group();
      skLeftArmPivot.position.set(-0.28, 1.28, 0);
      const skLeftArm = makeMesh(skLimbGeo, skelBone, skMeshes);
      skLeftArm.position.set(0, -0.28, 0);
      skLeftArmPivot.add(skLeftArm);
      skRoot.add(skLeftArmPivot);

      const skRightArmPivot = new THREE.Group();
      skRightArmPivot.position.set(0.28, 1.28, 0);
      const skRightArm = makeMesh(skLimbGeo, skelBone, skMeshes);
      skRightArm.position.set(0, -0.28, 0);
      skRightArmPivot.add(skRightArm);
      // 3D wooden Bow held in right hand
      const skBowUpper = makeMesh(skBowLimbGeo, skelBowWood, skMeshes);
      skBowUpper.position.set(0, -0.56, -0.14);
      skBowUpper.rotation.x = 0.35;
      skRightArmPivot.add(skBowUpper);
      const skBowLower = makeMesh(skBowLimbGeo, skelBowWood, skMeshes);
      skBowLower.position.set(0, -0.56, 0.14);
      skBowLower.rotation.x = -0.35;
      skRightArmPivot.add(skBowLower);
      const skBowStr = makeMesh(skBowStrGeo, skelBowString, skMeshes);
      skBowStr.position.set(0, -0.56, 0.04);
      skBowStr.rotation.x = Math.PI * 0.5;
      skRightArmPivot.add(skBowStr);
      skRoot.add(skRightArmPivot);

      const skLeftLegPivot = new THREE.Group();
      skLeftLegPivot.position.set(-0.12, 0.68, 0);
      const skLeftLeg = makeMesh(skLimbGeo, skelBone, skMeshes);
      skLeftLeg.position.set(0, -0.34, 0);
      skLeftLegPivot.add(skLeftLeg);
      skRoot.add(skLeftLegPivot);

      const skRightLegPivot = new THREE.Group();
      skRightLegPivot.position.set(0.12, 0.68, 0);
      const skRightLeg = makeMesh(skLimbGeo, skelBone, skMeshes);
      skRightLeg.position.set(0, -0.34, 0);
      skRightLegPivot.add(skRightLeg);
      skRoot.add(skRightLegPivot);

      const skFireGroup = new THREE.Group();
      skFireGroup.visible = false;
      skFireGroup.position.set(0, 0.9, 0);
      const sf1 = new THREE.Mesh(zFireGeo, fireMatOuter);
      sf1.rotation.y = Math.PI * 0.25;
      const sf2 = new THREE.Mesh(zFireGeo, fireMatOuter);
      sf2.rotation.y = -Math.PI * 0.25;
      const sf3 = new THREE.Mesh(zFireInnerGeo, fireMatInner);
      skFireGroup.add(sf1, sf2, sf3);
      skRoot.add(skFireGroup);
      skRoot.visible = false;
      root.add(skRoot);

      // ---------- 9. SPIDER RIG (Wide 8-legged arachnid with glowing red eyes) ----------
      const spRoot = new THREE.Group();
      const spMeshes: THREE.Mesh[] = [];
      const spBodyPivot = new THREE.Group();
      spBodyPivot.position.set(0, 0.36, 0);

      const spHead = makeMesh(spHeadGeo, spiderBody, spMeshes);
      spHead.position.set(0, 0.02, -0.44);
      spBodyPivot.add(spHead);
      // 4 glowing red pixel eyes on front of Spider head
      const spEyesPos: Array<[number, number, number]> = [
        [-0.12, 0.07, -0.65],
        [0.12, 0.07, -0.65],
        [-0.05, -0.02, -0.65],
        [0.05, -0.02, -0.65],
      ];
      for (let e = 0; e < spEyesPos.length; e++) {
        const eye = makeMesh(spEyeGeo, spiderEyeRed, spMeshes);
        eye.position.set(spEyesPos[e][0], spEyesPos[e][1], spEyesPos[e][2]);
        spBodyPivot.add(eye);
      }

      const spThorax = makeMesh(spThoraxGeo, spiderDark, spMeshes);
      spThorax.position.set(0, 0.0, -0.04);
      spBodyPivot.add(spThorax);

      const spAbdomen = makeMesh(spAbdomenGeo, spiderBody, spMeshes);
      spAbdomen.position.set(0, 0.06, 0.44);
      spBodyPivot.add(spAbdomen);

      const spLegsL: THREE.Group[] = [];
      const spLegsR: THREE.Group[] = [];
      const legZOffsets = [-0.2, -0.08, 0.06, 0.2];
      const legYawSpread = [0.58, 0.22, -0.22, -0.58];
      for (let l = 0; l < 4; l++) {
        const lPivot = new THREE.Group();
        lPivot.position.set(-0.18, -0.02, legZOffsets[l]);
        lPivot.rotation.y = legYawSpread[l];
        lPivot.rotation.z = 0.42;
        const lMesh = makeMesh(spLegGeo, spiderDark, spMeshes);
        lMesh.position.set(-0.34, 0, 0);
        lPivot.add(lMesh);
        spBodyPivot.add(lPivot);
        spLegsL.push(lPivot);

        const rPivot = new THREE.Group();
        rPivot.position.set(0.18, -0.02, legZOffsets[l]);
        rPivot.rotation.y = -legYawSpread[l];
        rPivot.rotation.z = -0.42;
        const rMesh = makeMesh(spLegGeo, spiderDark, spMeshes);
        rMesh.position.set(0.34, 0, 0);
        rPivot.add(rMesh);
        spBodyPivot.add(rPivot);
        spLegsR.push(rPivot);
      }
      spRoot.add(spBodyPivot);
      spRoot.visible = false;
      root.add(spRoot);

      // ---------- 10. ENDERMAN RIG (2.9-block tall black silhouette with glowing purple eyes) ----------
      const emRoot = new THREE.Group();
      const emMeshes: THREE.Mesh[] = [];

      const emTorso = makeMesh(emTorsoGeo, enderBlack, emMeshes);
      emTorso.position.set(0, 1.92, 0);
      emRoot.add(emTorso);

      const emHeadPivot = new THREE.Group();
      emHeadPivot.position.set(0, 2.28, 0);
      const emHead = makeMesh(emHeadGeo, enderBlack, emMeshes);
      emHead.position.set(0, 0.30, 0);
      emHeadPivot.add(emHead);
      const emJaw = makeMesh(emJawGeo, enderDark, emMeshes);
      emJaw.position.set(0, 0.09, 0);
      emHeadPivot.add(emJaw);
      const emEyeL = makeMesh(emEyeGeo, enderEyeGlow, emMeshes);
      emEyeL.position.set(-0.12, 0.28, -0.235);
      emHeadPivot.add(emEyeL);
      const emEyeR = makeMesh(emEyeGeo, enderEyeGlow, emMeshes);
      emEyeR.position.set(0.12, 0.28, -0.235);
      emHeadPivot.add(emEyeR);
      emRoot.add(emHeadPivot);

      const emLeftArmPivot = new THREE.Group();
      emLeftArmPivot.position.set(-0.29, 2.22, 0);
      const emLeftArm = makeMesh(emLimbGeo, enderBlack, emMeshes);
      emLeftArm.position.set(0, -0.78, 0);
      emLeftArmPivot.add(emLeftArm);
      emRoot.add(emLeftArmPivot);

      const emRightArmPivot = new THREE.Group();
      emRightArmPivot.position.set(0.29, 2.22, 0);
      const emRightArm = makeMesh(emLimbGeo, enderBlack, emMeshes);
      emRightArm.position.set(0, -0.78, 0);
      emRightArmPivot.add(emRightArm);
      emRoot.add(emRightArmPivot);

      const emLeftLegPivot = new THREE.Group();
      emLeftLegPivot.position.set(-0.12, 1.56, 0);
      const emLeftLeg = makeMesh(emLimbGeo, enderBlack, emMeshes);
      emLeftLeg.position.set(0, -0.78, 0);
      emLeftLegPivot.add(emLeftLeg);
      emRoot.add(emLeftLegPivot);

      const emRightLegPivot = new THREE.Group();
      emRightLegPivot.position.set(0.12, 1.56, 0);
      const emRightLeg = makeMesh(emLimbGeo, enderBlack, emMeshes);
      emRightLeg.position.set(0, -0.78, 0);
      emRightLegPivot.add(emRightLeg);
      emRoot.add(emRightLegPivot);

      emRoot.visible = false;
      root.add(emRoot);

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
        creeper: {
          root: crRoot,
          headPivot: crHeadPivot,
          legFL: crLegFL,
          legFR: crLegFR,
          legBL: crLegBL,
          legBR: crLegBR,
          bodyMeshes: crMeshes,
        },
        skeleton: {
          root: skRoot,
          headPivot: skHeadPivot,
          leftArmPivot: skLeftArmPivot,
          rightArmPivot: skRightArmPivot,
          leftLegPivot: skLeftLegPivot,
          rightLegPivot: skRightLegPivot,
          fireGroup: skFireGroup,
          bodyMeshes: skMeshes,
        },
        spider: {
          root: spRoot,
          bodyPivot: spBodyPivot,
          legsL: spLegsL,
          legsR: spLegsR,
          bodyMeshes: spMeshes,
        },
        enderman: {
          root: emRoot,
          headPivot: emHeadPivot,
          jawMesh: emJaw,
          leftArmPivot: emLeftArmPivot,
          rightArmPivot: emRightArmPivot,
          leftLegPivot: emLeftLegPivot,
          rightLegPivot: emRightLegPivot,
          bodyMeshes: emMeshes,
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
        cow: {
          root: cRoot,
          headPivot: cHeadPivot,
          legFL: cLegFL,
          legFR: cLegFR,
          legBL: cLegBL,
          legBR: cLegBR,
          bodyMeshes: cMeshes,
        },
        chicken: {
          root: chRoot,
          headPivot: chHeadPivot,
          legL: chLegL,
          legR: chLegR,
          wingL: chWingL,
          wingR: chWingR,
          bodyMeshes: chMeshes,
        },
        villager: {
          root: vRoot,
          headPivot: vHeadPivot,
          leftLegPivot: vLeftLegPivot,
          rightLegPivot: vRightLegPivot,
          bodyMeshes: vMeshes,
        },
        wasHurt: false,
        wasWhiteFlash: false,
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

  private applyWhiteFlash(meshes: THREE.Mesh[], flash: boolean): void {
    for (let i = 0; i < meshes.length; i++) {
      const m = meshes[i];
      m.material = flash ? this.whiteFlashMat : (m.userData.baseMat as THREE.Material);
    }
  }

  private getMeshesForKind(rig: MobRig, kind: MobKind): THREE.Mesh[] {
    if (kind === 'zombie') return rig.zombie.bodyMeshes;
    if (kind === 'creeper') return rig.creeper.bodyMeshes;
    if (kind === 'skeleton') return rig.skeleton.bodyMeshes;
    if (kind === 'spider') return rig.spider.bodyMeshes;
    if (kind === 'enderman') return rig.enderman.bodyMeshes;
    if (kind === 'villager') return rig.villager.bodyMeshes;
    if (kind === 'pig') return rig.pig.bodyMeshes;
    if (kind === 'cow') return rig.cow.bodyMeshes;
    if (kind === 'chicken') return rig.chicken.bodyMeshes;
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
          rig.root.scale.set(1, 1, 1);
          if ((rig.wasHurt || rig.wasWhiteFlash) && rig.lastKind) {
            this.applyHurtTint(this.getMeshesForKind(rig, rig.lastKind), false);
            rig.wasHurt = false;
            rig.wasWhiteFlash = false;
          }
        }
        continue;
      }

      rig.root.visible = true;
      rig.root.position.set(mob.x, mob.y, mob.z);
      rig.root.rotation.y = mob.yaw;

      const isZombie = mob.kind === 'zombie';
      const isCreeper = mob.kind === 'creeper';
      const isSkeleton = mob.kind === 'skeleton';
      const isSpider = mob.kind === 'spider';
      const isEnderman = mob.kind === 'enderman';
      const isVillager = mob.kind === 'villager';
      const isPig = mob.kind === 'pig';
      const isSheep = mob.kind === 'sheep';
      const isCow = mob.kind === 'cow';
      const isChicken = mob.kind === 'chicken';

      if (rig.lastKind !== mob.kind) {
        if ((rig.wasHurt || rig.wasWhiteFlash) && rig.lastKind) {
          this.applyHurtTint(this.getMeshesForKind(rig, rig.lastKind), false);
          rig.wasHurt = false;
          rig.wasWhiteFlash = false;
        }
        rig.root.scale.set(1, 1, 1);
        rig.zombie.root.visible = isZombie;
        rig.creeper.root.visible = isCreeper;
        rig.skeleton.root.visible = isSkeleton;
        rig.spider.root.visible = isSpider;
        rig.enderman.root.visible = isEnderman;
        rig.villager.root.visible = isVillager;
        rig.pig.root.visible = isPig;
        rig.sheep.root.visible = isSheep;
        rig.cow.root.visible = isCow;
        rig.chicken.root.visible = isChicken;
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
      } else if (isCreeper) {
        const cr = rig.creeper;
        cr.headPivot.rotation.y = mob.headYaw;
        cr.legFL.rotation.x = swing;
        cr.legBR.rotation.x = swing;
        cr.legFR.rotation.x = -swing;
        cr.legBL.rotation.x = -swing;

        // Creeper fuse inflation & rapid bright-white flash!
        const fuseFrac = Math.min(1, Math.max(0, mob.fuseTimer / 1.5));
        if (fuseFrac > 0) {
          const swell = 1 + fuseFrac * fuseFrac * 0.28 + Math.sin(fuseFrac * Math.PI * 9) * 0.05;
          rig.root.scale.set(swell, 1 + fuseFrac * 0.12, swell);
        } else {
          rig.root.scale.set(1, 1, 1);
        }
        const whiteFlash = fuseFrac > 0 && Math.sin(fuseFrac * Math.PI * 10) > 0.1;
        if (isHurt) {
          if (!rig.wasHurt) {
            this.applyHurtTint(cr.bodyMeshes, true);
            rig.wasHurt = true;
            rig.wasWhiteFlash = false;
          }
        } else if (whiteFlash !== rig.wasWhiteFlash || rig.wasHurt) {
          this.applyWhiteFlash(cr.bodyMeshes, whiteFlash);
          rig.wasWhiteFlash = whiteFlash;
          rig.wasHurt = false;
        }
      } else if (isSkeleton) {
        const sk = rig.skeleton;
        sk.headPivot.rotation.y = mob.headYaw;
        sk.leftLegPivot.rotation.x = swing;
        sk.rightLegPivot.rotation.x = -swing;
        // Raise both arms forward aiming the wooden Bow
        sk.leftArmPivot.rotation.x = -Math.PI * 0.48;
        sk.leftArmPivot.rotation.y = 0.22;
        sk.rightArmPivot.rotation.x = -Math.PI * 0.5;
        sk.rightArmPivot.rotation.y = -0.1;
        sk.fireGroup.visible = mob.onFire;
        if (mob.onFire) {
          const flicker = 0.88 + Math.sin(elapsedSec * 22 + i * 1.7) * 0.18;
          sk.fireGroup.scale.set(1, flicker, 1);
          sk.fireGroup.rotation.y = elapsedSec * 2.4;
        }
        if (isHurt !== rig.wasHurt) {
          this.applyHurtTint(sk.bodyMeshes, isHurt);
          rig.wasHurt = isHurt;
        }
      } else if (isSpider) {
        const sp = rig.spider;
        // Pitch spider upward while climbing vertical walls!
        sp.bodyPivot.rotation.x = mob.isClimbing ? 0.68 : 0;
        const scuttleAmp = mob.isClimbing ? 0.42 : Math.min(0.45, speed * 0.15);
        for (let l = 0; l < 4; l++) {
          const phase = mob.walkPhase + (l % 2 === 0 ? 0 : Math.PI);
          const s = Math.sin(phase) * scuttleAmp;
          const lift = Math.abs(Math.cos(phase)) * scuttleAmp * 0.45;
          sp.legsL[l].rotation.z = 0.42 - lift;
          sp.legsL[l].rotation.y = [0.58, 0.22, -0.22, -0.58][l] + s;
          sp.legsR[l].rotation.z = -0.42 + lift;
          sp.legsR[l].rotation.y = [-0.58, -0.22, 0.22, 0.58][l] - s;
        }
        if (isHurt !== rig.wasHurt) {
          this.applyHurtTint(sp.bodyMeshes, isHurt);
          rig.wasHurt = isHurt;
        }
      } else if (isEnderman) {
        const em = rig.enderman;
        const aggroShake = mob.endermanAggro ? Math.sin(elapsedSec * 48 + i) * 0.06 : 0;
        em.headPivot.rotation.y = mob.headYaw + aggroShake;
        em.headPivot.position.y = mob.endermanAggro ? 2.42 : 2.28;
        em.jawMesh.position.y = mob.endermanAggro ? -0.02 : 0.09;
        em.leftLegPivot.rotation.x = swing * 0.72;
        em.rightLegPivot.rotation.x = -swing * 0.72;
        em.leftArmPivot.rotation.x = mob.endermanAggro ? -0.65 + swing * 0.45 : -swing * 0.4;
        em.rightArmPivot.rotation.x = mob.endermanAggro ? -0.65 - swing * 0.45 : swing * 0.4;
        if (isHurt !== rig.wasHurt) {
          this.applyHurtTint(em.bodyMeshes, isHurt);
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
      } else if (isChicken) {
        const ch = rig.chicken;
        ch.headPivot.rotation.y = mob.headYaw;
        ch.headPivot.rotation.x = Math.sin(elapsedSec * 2.4 + i) * 0.08;
        ch.legL.rotation.x = swing * 1.15;
        ch.legR.rotation.x = -swing * 1.15;
        const flapping = !mob.onGround || mob.fleeTimer > 0;
        const flap = flapping
          ? 0.52 + Math.sin(elapsedSec * 24 + i) * 0.46
          : 0.06 + Math.abs(swing) * 0.2;
        ch.wingL.rotation.z = flap;
        ch.wingR.rotation.z = -flap;
        if (isHurt !== rig.wasHurt) {
          this.applyHurtTint(ch.bodyMeshes, isHurt);
          rig.wasHurt = isHurt;
        }
      } else {
        const q = isPig ? rig.pig : isCow ? rig.cow : rig.sheep;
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

// ============================================================================
// Articulated Procedural 3D Ender Dragon Boss Rig
// ============================================================================

export interface EnderDragonRig {
  root: THREE.Group;
  wingInnerL: THREE.Group;
  wingOuterL: THREE.Group;
  wingInnerR: THREE.Group;
  wingOuterR: THREE.Group;
  neckSegments: THREE.Group[];
  headGroup: THREE.Group;
  jawGroup: THREE.Group;
  tailSegments: THREE.Group[];
  deathBeamsGroup: THREE.Group;
  bodyMeshes: THREE.Mesh[];
  hurtMat: THREE.MeshStandardMaterial;
  dispose: () => void;
}

export function createEnderDragonRig(scene: THREE.Object3D): EnderDragonRig {
  const root = new THREE.Group();
  root.visible = false;

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const bodyMeshes: THREE.Mesh[] = [];

  const trackG = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackM = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  const scaleBlack = trackM(new THREE.MeshStandardMaterial({ color: 0x14121b, roughness: 0.78, metalness: 0.18 }));
  const spineGrey = trackM(new THREE.MeshStandardMaterial({ color: 0x454052, roughness: 0.72 }));
  const wingMembrane = trackM(
    new THREE.MeshStandardMaterial({ color: 0x20192b, roughness: 0.85, side: THREE.DoubleSide }),
  );
  const eyeMagenta = trackM(
    new THREE.MeshStandardMaterial({
      color: 0xff66ff,
      emissive: 0xd946ef,
      emissiveIntensity: 2.2,
      roughness: 0.2,
    }),
  );
  const hurtMat = trackM(
    new THREE.MeshStandardMaterial({
      color: 0xff4d6d,
      emissive: 0xb91c1c,
      emissiveIntensity: 0.85,
      roughness: 0.5,
    }),
  );
  const beamMat = trackM(
    new THREE.MeshBasicMaterial({
      color: 0xe879f9,
      transparent: true,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );

  const mk = (geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.userData.baseMat = mat;
    bodyMeshes.push(m);
    return m;
  };

  // Main armored torso (facing +Z in local coordinates, yaw rotates to travel dir)
  const torso = mk(trackG(new THREE.BoxGeometry(2.1, 1.5, 4.6)), scaleBlack);
  root.add(torso);
  for (let s = -1.6; s <= 1.6; s += 0.8) {
    const spine = mk(trackG(new THREE.BoxGeometry(0.28, 0.55, 0.45)), spineGrey);
    spine.position.set(0, 0.96, s);
    root.add(spine);
  }

  // Segmented articulated neck (3 segments extending forward along +Z)
  const neckSegments: THREE.Group[] = [];
  let neckParent: THREE.Object3D = root;
  const neckGeo = trackG(new THREE.BoxGeometry(0.92, 0.88, 1.05));
  const neckSpineGeo = trackG(new THREE.BoxGeometry(0.22, 0.36, 0.4));
  for (let i = 0; i < 3; i++) {
    const seg = new THREE.Group();
    seg.position.set(0, i === 0 ? 0.25 : 0.06, i === 0 ? 2.55 : 1.02);
    const box = mk(neckGeo, scaleBlack);
    seg.add(box);
    const sp = mk(neckSpineGeo, spineGrey);
    sp.position.set(0, 0.56, 0);
    seg.add(sp);
    neckParent.add(seg);
    neckSegments.push(seg);
    neckParent = seg;
  }

  // Horned Dragon Head + Hinged Jaw + Glowing Magenta Eyes
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.08, 1.05);
  const skull = mk(trackG(new THREE.BoxGeometry(1.35, 1.1, 1.4)), scaleBlack);
  headGroup.add(skull);
  const snout = mk(trackG(new THREE.BoxGeometry(0.96, 0.52, 1.25)), scaleBlack);
  snout.position.set(0, 0.06, 1.15);
  headGroup.add(snout);
  const hornGeo = trackG(new THREE.BoxGeometry(0.2, 0.42, 0.55));
  const hornL = mk(hornGeo, spineGrey);
  hornL.position.set(-0.42, 0.65, -0.35);
  hornL.rotation.x = -0.3;
  const hornR = mk(hornGeo, spineGrey);
  hornR.position.set(0.42, 0.65, -0.35);
  hornR.rotation.x = -0.3;
  headGroup.add(hornL, hornR);

  const eyeGeo = trackG(new THREE.BoxGeometry(0.32, 0.16, 0.08));
  const eyeL = mk(eyeGeo, eyeMagenta);
  eyeL.position.set(-0.42, 0.18, 0.72);
  const eyeR = mk(eyeGeo, eyeMagenta);
  eyeR.position.set(0.42, 0.18, 0.72);
  headGroup.add(eyeL, eyeR);

  const jawGroup = new THREE.Group();
  jawGroup.position.set(0, -0.32, 0.4);
  const jawMesh = mk(trackG(new THREE.BoxGeometry(0.88, 0.28, 1.32)), scaleBlack);
  jawMesh.position.set(0, -0.1, 0.65);
  jawGroup.add(jawMesh);
  headGroup.add(jawGroup);
  neckParent.add(headGroup);

  // Articulated flapping Left & Right Wings (Inner bone + membrane, Outer hinged tip)
  const buildWing = (side: -1 | 1): { inner: THREE.Group; outer: THREE.Group } => {
    const inner = new THREE.Group();
    inner.position.set(side * 1.05, 0.55, 0.45);
    const sparIn = mk(trackG(new THREE.BoxGeometry(3.8, 0.34, 0.42)), spineGrey);
    sparIn.position.set(side * 1.9, 0, 0);
    const webIn = mk(trackG(new THREE.BoxGeometry(3.8, 0.08, 3.0)), wingMembrane);
    webIn.position.set(side * 1.9, -0.05, -1.4);
    inner.add(sparIn, webIn);

    const outer = new THREE.Group();
    outer.position.set(side * 3.8, 0, 0);
    const sparOut = mk(trackG(new THREE.BoxGeometry(4.2, 0.26, 0.32)), spineGrey);
    sparOut.position.set(side * 2.1, 0, -0.2);
    const webOut = mk(trackG(new THREE.BoxGeometry(4.2, 0.07, 2.5)), wingMembrane);
    webOut.position.set(side * 2.1, -0.04, -1.35);
    outer.add(sparOut, webOut);
    inner.add(outer);

    root.add(inner);
    return { inner, outer };
  };
  const wingL = buildWing(-1);
  const wingR = buildWing(1);

  // Segmented undulating spined tail (6 segments extending along -Z)
  const tailSegments: THREE.Group[] = [];
  let tailParent: THREE.Object3D = root;
  for (let i = 0; i < 6; i++) {
    const tSeg = new THREE.Group();
    tSeg.position.set(0, 0, i === 0 ? -2.55 : -1.02);
    const s = 1 - i * 0.11;
    const tBox = mk(trackG(new THREE.BoxGeometry(0.95 * s, 0.85 * s, 1.05)), scaleBlack);
    tSeg.add(tBox);
    const tSp = mk(trackG(new THREE.BoxGeometry(0.2 * s, 0.38 * s, 0.4)), spineGrey);
    tSp.position.set(0, 0.52 * s, 0);
    tSeg.add(tSp);
    tailParent.add(tSeg);
    tailSegments.push(tSeg);
    tailParent = tSeg;
  }

  // Violet/White radiant light beam cones for death explosion sequence
  const deathBeamsGroup = new THREE.Group();
  deathBeamsGroup.visible = false;
  const coneGeo = trackG(new THREE.ConeGeometry(1.1, 14, 6, 1, true));
  for (let b = 0; b < 10; b++) {
    const beam = new THREE.Mesh(coneGeo, beamMat);
    beam.rotation.set(
      (b * 1.17) % Math.PI,
      (b * 2.1) % (Math.PI * 2),
      (b * 0.83) % Math.PI,
    );
    deathBeamsGroup.add(beam);
  }
  root.add(deathBeamsGroup);

  scene.add(root);

  return {
    root,
    wingInnerL: wingL.inner,
    wingOuterL: wingL.outer,
    wingInnerR: wingR.inner,
    wingOuterR: wingR.outer,
    neckSegments,
    headGroup,
    jawGroup,
    tailSegments,
    deathBeamsGroup,
    bodyMeshes,
    hurtMat,
    dispose: () => {
      root.parent?.remove(root);
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}

export function updateEnderDragonRig(
  rig: EnderDragonRig,
  state: EnderDragonState,
  elapsedSec: number,
): void {
  if (!state.alive || state.phase === 'defeated') {
    rig.root.visible = false;
    return;
  }
  rig.root.visible = true;
  rig.root.position.set(state.x, state.y, state.z);
  rig.root.rotation.y = state.yaw;
  rig.root.rotation.x = -state.pitch;

  // Articulated flapping wings
  const flap = Math.sin(state.wingPhase);
  const outerFlap = Math.sin(state.wingPhase - 0.85);
  rig.wingInnerL.rotation.z = -flap * 0.58;
  rig.wingOuterL.rotation.z = -outerFlap * 0.52;
  rig.wingInnerR.rotation.z = flap * 0.58;
  rig.wingOuterR.rotation.z = outerFlap * 0.52;

  // Undulating neck, chomping jaw during swoop, and serpentine tail
  const jawOpen = state.phase === 'diving' ? 0.45 + Math.sin(elapsedSec * 12) * 0.14 : 0.14 + Math.sin(elapsedSec * 3.2) * 0.08;
  rig.jawGroup.rotation.x = jawOpen;
  for (let i = 0; i < rig.neckSegments.length; i++) {
    rig.neckSegments[i].rotation.x = Math.sin(state.wingPhase + i * 0.6) * 0.09;
    rig.neckSegments[i].rotation.y = Math.cos(elapsedSec * 2.2 + i * 0.5) * 0.07;
  }
  for (let i = 0; i < rig.tailSegments.length; i++) {
    rig.tailSegments[i].rotation.y = Math.sin(elapsedSec * 4.5 - i * 0.65) * 0.16;
    rig.tailSegments[i].rotation.x = Math.cos(state.wingPhase - i * 0.5) * 0.08;
  }

  // Hurt tint flash
  const isHurt = state.hurtTimer > 0.04;
  for (let i = 0; i < rig.bodyMeshes.length; i++) {
    const m = rig.bodyMeshes[i];
    m.material = isHurt ? rig.hurtMat : (m.userData.baseMat as THREE.Material);
  }

  // Dramatic violet/white explosion light beams during dying sequence!
  if (state.phase === 'dying') {
    rig.deathBeamsGroup.visible = true;
    const progress = Math.min(1, state.deathTimer / 3.2);
    const scale = 0.4 + progress * 2.1;
    rig.deathBeamsGroup.scale.set(scale, scale, scale);
    rig.deathBeamsGroup.rotation.y = elapsedSec * 3.8;
    rig.deathBeamsGroup.rotation.x = elapsedSec * 1.9;
    rig.root.scale.setScalar(Math.max(0.25, 1 - progress * 0.55));
  } else {
    rig.deathBeamsGroup.visible = false;
    rig.root.scale.set(1, 1, 1);
  }
}

// ============================================================================
// Glowing 3D Experience (EXP) Orb Pool
// ============================================================================

export interface XpOrbEntity {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  value: number;
  age: number;
}

export class XpOrbPool {
  readonly group = new THREE.Group();
  readonly orbs: XpOrbEntity[] = [];
  private readonly meshes: THREE.Mesh[] = [];
  private readonly geo: THREE.OctahedronGeometry;
  private readonly matGreen: THREE.MeshBasicMaterial;
  private readonly matGold: THREE.MeshBasicMaterial;

  constructor(parent: THREE.Object3D, count = 64) {
    this.geo = new THREE.OctahedronGeometry(0.16, 0);
    this.matGreen = new THREE.MeshBasicMaterial({ color: 0x80ff38 });
    this.matGold = new THREE.MeshBasicMaterial({ color: 0xffe84d });

    for (let i = 0; i < count; i++) {
      this.orbs.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        value: 1,
        age: 0,
      });
      const mesh = new THREE.Mesh(this.geo, i % 3 === 0 ? this.matGold : this.matGreen);
      mesh.visible = false;
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
    parent.add(this.group);
  }

  spawnBurst(x: number, y: number, z: number, totalXp: number, orbCount = 4): void {
    const count = Math.max(1, Math.min(24, orbCount));
    const perOrb = Math.max(1, Math.round(totalXp / count));
    let spawned = 0;
    for (let i = 0; i < this.orbs.length && spawned < count; i++) {
      const o = this.orbs[i];
      if (o.active) continue;
      const angle = (spawned / count) * Math.PI * 2 + Math.random() * 0.6;
      const speed = 1.4 + Math.random() * 2.2;
      o.active = true;
      o.x = x;
      o.y = y + 0.35;
      o.z = z;
      o.vx = Math.cos(angle) * speed;
      o.vy = 2.8 + Math.random() * 2.4;
      o.vz = Math.sin(angle) * speed;
      o.value = perOrb;
      o.age = 0;
      this.meshes[i].visible = true;
      spawned++;
    }
  }

  clear(): void {
    for (let i = 0; i < this.orbs.length; i++) {
      this.orbs[i].active = false;
      this.meshes[i].visible = false;
    }
  }

  step(
    dt: number,
    elapsedSec: number,
    playerX: number,
    playerY: number,
    playerZ: number,
    isSolidAt: (x: number, y: number, z: number) => boolean,
    onCollect: (xp: number) => void,
  ): void {
    const targetY = playerY + 0.85;
    for (let i = 0; i < this.orbs.length; i++) {
      const o = this.orbs[i];
      if (!o.active) continue;
      o.age += dt;
      if (o.age > 45) {
        o.active = false;
        this.meshes[i].visible = false;
        continue;
      }

      const dx = playerX - o.x;
      const dy = targetY - o.y;
      const dz = playerZ - o.z;
      const dist = Math.hypot(dx, dy, dz);

      if (dist < 1.15 && o.age > 0.18) {
        o.active = false;
        this.meshes[i].visible = false;
        onCollect(o.value);
        continue;
      }

      if (dist < 7.0 && o.age > 0.22) {
        // Magnetic pull toward player!
        const pull = (1 - dist / 7.0) * 18 + 6;
        o.vx += (dx / Math.max(0.01, dist)) * pull * dt;
        o.vy += (dy / Math.max(0.01, dist)) * pull * dt;
        o.vz += (dz / Math.max(0.01, dist)) * pull * dt;
        o.vx *= 0.92;
        o.vy *= 0.92;
        o.vz *= 0.92;
      } else {
        o.vy -= 14.5 * dt;
        o.vx *= Math.pow(0.18, dt);
        o.vz *= Math.pow(0.18, dt);
      }

      o.x += o.vx * dt;
      o.y += o.vy * dt;
      o.z += o.vz * dt;

      if (o.vy < 0 && isSolidAt(Math.floor(o.x), Math.floor(o.y - 0.18), Math.floor(o.z))) {
        o.y = Math.floor(o.y - 0.18) + 1.18;
        o.vy = Math.abs(o.vy) > 1.8 ? -o.vy * 0.42 : 0;
      }

      const mesh = this.meshes[i];
      const bob = Math.sin(elapsedSec * 5.2 + i) * 0.06;
      const pulse = 0.85 + Math.sin(elapsedSec * 8 + i * 1.4) * 0.18;
      mesh.position.set(o.x, o.y + bob, o.z);
      mesh.rotation.y = elapsedSec * 3.4 + i;
      mesh.scale.setScalar(pulse);
    }
  }

  dispose(): void {
    this.group.parent?.remove(this.group);
    this.geo.dispose();
    this.matGreen.dispose();
    this.matGold.dispose();
  }
}

// ============================================================================
// Genuine Rotating 3D End Crystals & Continuous Magenta Dragon Healing Beam
// ============================================================================

interface EndCrystalVisual {
  root: THREE.Group;
  outerCube: THREE.Mesh;
  outerWire: THREE.LineSegments;
  innerCube: THREE.Mesh;
  innerWire: THREE.LineSegments;
  core: THREE.Mesh;
  baseRim: THREE.Mesh;
}

const _beamZAxis = new THREE.Vector3(0, 0, 1);

export class EndCrystalPool {
  readonly group = new THREE.Group();
  private readonly visuals: EndCrystalVisual[] = [];
  private readonly beamGroup = new THREE.Group();
  private readonly beamOuter: THREE.Mesh;
  private readonly beamInner: THREE.Mesh;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly scratchFrom = new THREE.Vector3();
  private readonly scratchTo = new THREE.Vector3();
  private readonly scratchMid = new THREE.Vector3();

  constructor(scene: THREE.Object3D, count = 8) {
    const outerGeo = this.trackG(new THREE.BoxGeometry(1.16, 1.16, 1.16));
    const outerEdges = this.trackG(new THREE.EdgesGeometry(outerGeo));
    const innerGeo = this.trackG(new THREE.BoxGeometry(0.84, 0.84, 0.84));
    const innerEdges = this.trackG(new THREE.EdgesGeometry(innerGeo));
    const coreGeo = this.trackG(new THREE.OctahedronGeometry(0.36, 0));
    const rimGeo = this.trackG(new THREE.BoxGeometry(0.92, 0.14, 0.92));

    const outerGlassMat = this.trackM(
      new THREE.MeshBasicMaterial({
        color: 0xf5d0fe,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    const outerWireMat = this.trackM(
      new THREE.LineBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.9 }),
    );
    const innerGlassMat = this.trackM(
      new THREE.MeshBasicMaterial({
        color: 0xe879f9,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    const innerWireMat = this.trackM(
      new THREE.LineBasicMaterial({ color: 0xe879f9, transparent: true, opacity: 0.95 }),
    );
    const coreMat = this.trackM(
      new THREE.MeshBasicMaterial({ color: 0xff44ff }),
    );
    const rimMat = this.trackM(
      new THREE.MeshStandardMaterial({
        color: 0x261638,
        emissive: 0x6b21a8,
        emissiveIntensity: 0.55,
        roughness: 0.5,
      }),
    );

    for (let i = 0; i < count; i++) {
      const root = new THREE.Group();
      root.visible = false;

      const baseRim = new THREE.Mesh(rimGeo, rimMat);
      baseRim.position.set(0, -0.78, 0);
      root.add(baseRim);

      const outerCube = new THREE.Mesh(outerGeo, outerGlassMat);
      const outerWire = new THREE.LineSegments(outerEdges, outerWireMat);
      outerCube.add(outerWire);
      root.add(outerCube);

      const innerCube = new THREE.Mesh(innerGeo, innerGlassMat);
      const innerWire = new THREE.LineSegments(innerEdges, innerWireMat);
      innerCube.add(innerWire);
      root.add(innerCube);

      const core = new THREE.Mesh(coreGeo, coreMat);
      root.add(core);

      this.group.add(root);
      this.visuals.push({ root, outerCube, outerWire, innerCube, innerWire, core, baseRim });
    }

    // Continuous glowing magenta/white Healing Beam oriented along +Z so lookAt aims it cleanly
    const beamOuterGeo = this.trackG(new THREE.CylinderGeometry(0.36, 0.22, 1.0, 8, 1, true));
    beamOuterGeo.rotateX(Math.PI / 2);
    const beamInnerGeo = this.trackG(new THREE.CylinderGeometry(0.13, 0.08, 1.0, 8, 1, true));
    beamInnerGeo.rotateX(Math.PI / 2);

    const beamOuterMat = this.trackM(
      new THREE.MeshBasicMaterial({
        color: 0xe879f9,
        transparent: true,
        opacity: 0.52,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    const beamInnerMat = this.trackM(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );

    this.beamOuter = new THREE.Mesh(beamOuterGeo, beamOuterMat);
    this.beamInner = new THREE.Mesh(beamInnerGeo, beamInnerMat);
    this.beamGroup.add(this.beamOuter, this.beamInner);
    this.beamGroup.visible = false;
    this.group.add(this.beamGroup);

    scene.add(this.group);
  }

  private trackG<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private trackM<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  hideAll(): void {
    for (let i = 0; i < this.visuals.length; i++) {
      this.visuals[i].root.visible = false;
    }
    this.beamGroup.visible = false;
  }

  sync(
    crystals: ReadonlyArray<{ index: number; x: number; y: number; z: number; alive: boolean; spinPhase: number }>,
    dragon: { alive: boolean; x: number; y: number; z: number; healingCrystalIndex: number } | null,
    elapsedSec: number,
  ): void {
    let activeHealer: { x: number; y: number; z: number } | null = null;
    for (let i = 0; i < this.visuals.length; i++) {
      const v = this.visuals[i];
      const c = crystals[i];
      if (!c || !c.alive) {
        v.root.visible = false;
        continue;
      }
      const bob = Math.sin(elapsedSec * 2.6 + c.spinPhase) * 0.24;
      v.root.visible = true;
      v.root.position.set(c.x, c.y + bob, c.z);
      v.baseRim.position.y = -0.82 - bob;

      const t = elapsedSec * 1.85 + c.spinPhase;
      v.outerCube.rotation.set(t * 0.72, t * 1.15, t * 0.35);
      v.innerCube.rotation.set(-t * 1.1, -t * 1.55, t * 0.85);
      v.core.rotation.set(t * 2.0, -t * 2.4, 0);
      const pulse = 0.88 + Math.sin(elapsedSec * 6.5 + c.spinPhase) * 0.16;
      v.core.scale.setScalar(pulse);

      if (dragon && dragon.alive && dragon.healingCrystalIndex === c.index) {
        activeHealer = { x: c.x, y: c.y + bob, z: c.z };
      }
    }

    if (activeHealer && dragon && dragon.alive) {
      this.scratchFrom.set(activeHealer.x, activeHealer.y, activeHealer.z);
      this.scratchTo.set(dragon.x, dragon.y + 0.4, dragon.z);
      const dist = this.scratchFrom.distanceTo(this.scratchTo);
      if (dist > 0.4) {
        this.scratchMid.lerpVectors(this.scratchFrom, this.scratchTo, 0.5);
        this.beamGroup.visible = true;
        this.beamGroup.position.copy(this.scratchMid);
        this.scratchTo.sub(this.scratchFrom).divideScalar(dist);
        this.beamGroup.quaternion.setFromUnitVectors(_beamZAxis, this.scratchTo);
        const beamPulse = 0.85 + Math.sin(elapsedSec * 18) * 0.22;
        this.beamGroup.scale.set(beamPulse, beamPulse, dist);
        this.beamOuter.rotation.z = elapsedSec * 5.2;
        this.beamInner.rotation.z = -elapsedSec * 7.5;
      } else {
        this.beamGroup.visible = false;
      }
    } else {
      this.beamGroup.visible = false;
    }
  }

  dispose(): void {
    this.group.parent?.remove(this.group);
    for (let i = 0; i < this.geometries.length; i++) this.geometries[i].dispose();
    for (let i = 0; i < this.materials.length; i++) this.materials[i].dispose();
  }
}

// ============================================================================
// Lingering Purple Dragon Breath Particle Cloud Pool
// ============================================================================

export class DragonBreathPool {
  readonly group = new THREE.Group();
  private readonly rings: THREE.Group[] = [];
  private readonly outerMats: THREE.MeshBasicMaterial[] = [];
  private readonly innerMats: THREE.MeshBasicMaterial[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];

  constructor(scene: THREE.Object3D, capacity = 12) {
    const outerGeo = new THREE.CylinderGeometry(1.0, 1.0, 0.14, 16, 1, false);
    const innerGeo = new THREE.CylinderGeometry(0.62, 0.72, 0.34, 12, 1, false);
    this.geometries.push(outerGeo, innerGeo);

    for (let i = 0; i < capacity; i++) {
      const g = new THREE.Group();
      g.visible = false;
      const oMat = new THREE.MeshBasicMaterial({
        color: 0xc026d3,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const iMat = new THREE.MeshBasicMaterial({
        color: 0xf0abfc,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.outerMats.push(oMat);
      this.innerMats.push(iMat);

      const outer = new THREE.Mesh(outerGeo, oMat);
      const inner = new THREE.Mesh(innerGeo, iMat);
      inner.position.y = 0.16;
      g.add(outer, inner);
      this.group.add(g);
      this.rings.push(g);
    }
    scene.add(this.group);
  }

  hideAll(): void {
    for (let i = 0; i < this.rings.length; i++) this.rings[i].visible = false;
  }

  sync(
    clouds: ReadonlyArray<{ x: number; y: number; z: number; radius: number; life: number; maxLife: number }>,
    elapsedSec: number,
  ): void {
    for (let i = 0; i < this.rings.length; i++) {
      const g = this.rings[i];
      const c = clouds[i];
      if (!c || c.life <= 0) {
        g.visible = false;
        continue;
      }
      const frac = Math.max(0, Math.min(1, c.life / Math.max(0.01, c.maxLife)));
      const fade = Math.min(1, frac * 3.0);
      const pulse = 0.92 + Math.sin(elapsedSec * 7 + i * 1.7) * 0.08;
      g.visible = true;
      g.position.set(c.x, c.y + 0.08, c.z);
      g.scale.set(c.radius * pulse, 1.0 + (1 - frac) * 0.4, c.radius * pulse);
      g.rotation.y = elapsedSec * 1.4 + i;
      this.outerMats[i].opacity = 0.36 * fade;
      this.innerMats[i].opacity = 0.48 * fade;
    }
  }

  dispose(): void {
    this.group.parent?.remove(this.group);
    for (let i = 0; i < this.geometries.length; i++) this.geometries[i].dispose();
    for (let i = 0; i < this.outerMats.length; i++) this.outerMats[i].dispose();
    for (let i = 0; i < this.innerMats.length; i++) this.innerMats[i].dispose();
  }
}

// ============================================================================
// Thrown Ender Pearl & Eye of Ender 3D Projectile Pool
// ============================================================================

export type ThrownOrbKind = 'ender_pearl' | 'eye_of_ender';

export interface ThrownOrbEntity {
  active: boolean;
  kind: ThrownOrbKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  trailTimer: number;
}

export class ThrownOrbPool {
  readonly group = new THREE.Group();
  readonly orbs: ThrownOrbEntity[] = [];
  private readonly pearlMeshes: THREE.Group[] = [];
  private readonly eyeMeshes: THREE.Group[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  constructor(scene: THREE.Object3D, capacity = 16) {
    const sphereGeo = new THREE.IcosahedronGeometry(0.19, 1);
    const coreGeo = new THREE.IcosahedronGeometry(0.12, 0);
    const pupilGeo = new THREE.BoxGeometry(0.06, 0.24, 0.32);
    const ringGeo = new THREE.TorusGeometry(0.24, 0.025, 6, 12);
    this.geometries.push(sphereGeo, coreGeo, pupilGeo, ringGeo);

    const pearlShellMat = new THREE.MeshStandardMaterial({
      color: 0x0f5156,
      emissive: 0x10b981,
      emissiveIntensity: 0.45,
      roughness: 0.25,
    });
    const pearlCoreMat = new THREE.MeshBasicMaterial({ color: 0x6ee7b7 });

    const eyeShellMat = new THREE.MeshBasicMaterial({ color: 0x34d399 });
    const eyePupilMat = new THREE.MeshBasicMaterial({ color: 0x111827 });
    const eyeRingMat = new THREE.MeshBasicMaterial({
      color: 0xe879f9,
      transparent: true,
      opacity: 0.85,
    });
    this.materials.push(pearlShellMat, pearlCoreMat, eyeShellMat, eyePupilMat, eyeRingMat);

    for (let i = 0; i < capacity; i++) {
      this.orbs.push({
        active: false,
        kind: 'ender_pearl',
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        maxAge: 6,
        trailTimer: 0,
      });

      const pGroup = new THREE.Group();
      pGroup.add(new THREE.Mesh(sphereGeo, pearlShellMat), new THREE.Mesh(coreGeo, pearlCoreMat));
      pGroup.visible = false;
      this.group.add(pGroup);
      this.pearlMeshes.push(pGroup);

      const eGroup = new THREE.Group();
      const eShell = new THREE.Mesh(sphereGeo, eyeShellMat);
      const ePupil = new THREE.Mesh(pupilGeo, eyePupilMat);
      const eRing = new THREE.Mesh(ringGeo, eyeRingMat);
      eGroup.add(eShell, ePupil, eRing);
      eGroup.visible = false;
      this.group.add(eGroup);
      this.eyeMeshes.push(eGroup);
    }

    scene.add(this.group);
  }

  spawn(
    kind: ThrownOrbKind,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxAge = 5.5,
  ): ThrownOrbEntity | null {
    for (let i = 0; i < this.orbs.length; i++) {
      const o = this.orbs[i];
      if (o.active) continue;
      o.active = true;
      o.kind = kind;
      o.x = x;
      o.y = y;
      o.z = z;
      o.vx = vx;
      o.vy = vy;
      o.vz = vz;
      o.age = 0;
      o.maxAge = maxAge;
      o.trailTimer = 0;
      this.pearlMeshes[i].visible = kind === 'ender_pearl';
      this.eyeMeshes[i].visible = kind === 'eye_of_ender';
      return o;
    }
    return null;
  }

  deactivate(index: number): void {
    const o = this.orbs[index];
    if (!o) return;
    o.active = false;
    this.pearlMeshes[index].visible = false;
    this.eyeMeshes[index].visible = false;
  }

  clear(): void {
    for (let i = 0; i < this.orbs.length; i++) {
      this.deactivate(i);
    }
  }

  syncVisuals(elapsedSec: number): void {
    for (let i = 0; i < this.orbs.length; i++) {
      const o = this.orbs[i];
      if (!o.active) {
        this.pearlMeshes[i].visible = false;
        this.eyeMeshes[i].visible = false;
        continue;
      }
      if (o.kind === 'ender_pearl') {
        const m = this.pearlMeshes[i];
        m.visible = true;
        this.eyeMeshes[i].visible = false;
        m.position.set(o.x, o.y, o.z);
        m.rotation.set(elapsedSec * 9.5 + i, elapsedSec * 7.2, 0);
      } else {
        const m = this.eyeMeshes[i];
        m.visible = true;
        this.pearlMeshes[i].visible = false;
        m.position.set(o.x, o.y, o.z);
        m.rotation.set(elapsedSec * 2.5, elapsedSec * 5.4 + i, elapsedSec * 3.1);
      }
    }
  }

  dispose(): void {
    this.group.parent?.remove(this.group);
    for (let i = 0; i < this.geometries.length; i++) this.geometries[i].dispose();
    for (let i = 0; i < this.materials.length; i++) this.materials[i].dispose();
  }
}

