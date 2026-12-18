import * as THREE from 'three';
import { BlockId } from './blocks';
import { EntityAabbBox, PLAYER_HALF_WIDTH, PLAYER_HEIGHT } from './physics';
import { mapBoxGeometryToBlock } from './textures';

export interface RemotePlayerSnapshot {
  id: string;
  name: string;
  isAdmin?: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  isSneaking: boolean;
  isSprinting: boolean;
  heldBlockId: number;
}

interface RemoteSteveRig {
  id: string;
  name: string;
  isAdmin: boolean;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  torsoMesh: THREE.Mesh;
  headBoxMesh: THREE.Mesh;
  headPivot: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  heldMesh: THREE.Mesh;
  nametagSprite: THREE.Sprite;
  nametagTex: THREE.CanvasTexture;
  nametagMat: THREE.SpriteMaterial;
  curX: number;
  curY: number;
  curZ: number;
  curYaw: number;
  curPitch: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetYaw: number;
  targetPitch: number;
  isSneaking: boolean;
  isSprinting: boolean;
  heldBlockId: number;
  swingPhase: number;
  swingAmp: number;
  hurtFlash: number;
}

function shortestAngleDiff(from: number, to: number): number {
  let diff = (to - from) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function createNametagTexture(name: string, isAdmin: boolean): {
  tex: THREE.CanvasTexture;
  aspect: number;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 56;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const label = isAdmin ? `★ ${name}` : name;
  ctx.font = 'bold 26px ui-monospace, Menlo, Consolas, monospace';
  const metrics = ctx.measureText(label);
  const textW = Math.min(290, Math.ceil(metrics.width));
  const boxW = textW + 24;
  const boxH = 40;
  const boxX = (canvas.width - boxW) * 0.5;
  const boxY = (canvas.height - boxH) * 0.5;

  ctx.fillStyle = 'rgba(10, 12, 16, 0.62)';
  ctx.fillRect(boxX, boxY, boxW, boxH);
  ctx.strokeStyle = isAdmin ? 'rgba(255, 217, 74, 0.6)' : 'rgba(255, 255, 255, 0.2)';
  ctx.lineWidth = 2;
  ctx.strokeRect(boxX + 1, boxY + 1, boxW - 2, boxH - 2);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0, 0, 0, 0.85)';
  ctx.fillText(label, canvas.width * 0.5 + 2, canvas.height * 0.5 + 2);
  ctx.fillStyle = isAdmin ? '#ffe270' : '#ffffff';
  ctx.fillText(label, canvas.width * 0.5, canvas.height * 0.5);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.needsUpdate = true;

  return { tex, aspect: canvas.width / canvas.height };
}

/**
 * Zero-GC pooled 3D Voxel Steve multiplayer avatar renderer with smooth 60 FPS
 * interpolation, limb swing, head tracking, held blocks, and billboard nametags.
 */
export class RemotePlayerPool {
  readonly group = new THREE.Group();
  private readonly players = new Map<string, RemoteSteveRig>();

  // Shared pooled geometries & materials across all remote Steves
  private readonly sharedGeos: THREE.BufferGeometry[] = [];
  private readonly sharedMats: THREE.Material[] = [];
  private readonly heldBlockGeos = new Map<number, THREE.BoxGeometry>();

  private readonly headSkinGeo: THREE.BoxGeometry;
  private readonly hairCapGeo: THREE.BoxGeometry;
  private readonly hairBackGeo: THREE.BoxGeometry;
  private readonly eyeWhiteGeo: THREE.BoxGeometry;
  private readonly eyePupilGeo: THREE.BoxGeometry;
  private readonly torsoGeo: THREE.BoxGeometry;
  private readonly limbSleeveGeo: THREE.BoxGeometry;
  private readonly limbSkinGeo: THREE.BoxGeometry;
  private readonly legGeo: THREE.BoxGeometry;
  private readonly shoeGeo: THREE.BoxGeometry;

  private readonly skinMat: THREE.MeshStandardMaterial;
  private readonly hairMat: THREE.MeshStandardMaterial;
  private readonly shirtMat: THREE.MeshStandardMaterial;
  private readonly pantsMat: THREE.MeshStandardMaterial;
  private readonly shoeMat: THREE.MeshStandardMaterial;
  private readonly eyeWhiteMat: THREE.MeshStandardMaterial;
  private readonly eyePupilMat: THREE.MeshStandardMaterial;
  private readonly atlasBlockMat: THREE.MeshStandardMaterial;
  private readonly hurtFlashMat: THREE.MeshStandardMaterial;

  constructor(atlasTexture: THREE.Texture) {
    this.skinMat = new THREE.MeshStandardMaterial({ color: 0xd8a382, roughness: 0.9 });
    this.hairMat = new THREE.MeshStandardMaterial({ color: 0x3b2618, roughness: 0.95 });
    this.shirtMat = new THREE.MeshStandardMaterial({ color: 0x2a8c9e, roughness: 0.88 });
    this.pantsMat = new THREE.MeshStandardMaterial({ color: 0x2d3f85, roughness: 0.9 });
    this.shoeMat = new THREE.MeshStandardMaterial({ color: 0x3d3d42, roughness: 0.94 });
    this.eyeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });
    this.eyePupilMat = new THREE.MeshStandardMaterial({ color: 0x3b5dc9, roughness: 0.5 });
    this.atlasBlockMat = new THREE.MeshStandardMaterial({
      map: atlasTexture,
      color: 0xffffff,
      roughness: 0.86,
      metalness: 0.03,
    });
    this.hurtFlashMat = new THREE.MeshStandardMaterial({
      color: 0xff5a5a,
      emissive: 0x550000,
      roughness: 0.8,
    });
    this.sharedMats.push(
      this.skinMat,
      this.hairMat,
      this.shirtMat,
      this.pantsMat,
      this.shoeMat,
      this.eyeWhiteMat,
      this.eyePupilMat,
      this.atlasBlockMat,
      this.hurtFlashMat,
    );

    this.headSkinGeo = new THREE.BoxGeometry(0.48, 0.48, 0.48);
    this.hairCapGeo = new THREE.BoxGeometry(0.50, 0.14, 0.50);
    this.hairBackGeo = new THREE.BoxGeometry(0.50, 0.34, 0.16);
    this.eyeWhiteGeo = new THREE.BoxGeometry(0.11, 0.06, 0.02);
    this.eyePupilGeo = new THREE.BoxGeometry(0.055, 0.06, 0.025);
    this.torsoGeo = new THREE.BoxGeometry(0.50, 0.72, 0.25);
    this.limbSleeveGeo = new THREE.BoxGeometry(0.24, 0.26, 0.24);
    this.limbSkinGeo = new THREE.BoxGeometry(0.22, 0.46, 0.22);
    this.legGeo = new THREE.BoxGeometry(0.24, 0.58, 0.24);
    this.shoeGeo = new THREE.BoxGeometry(0.25, 0.14, 0.25);
    this.sharedGeos.push(
      this.headSkinGeo,
      this.hairCapGeo,
      this.hairBackGeo,
      this.eyeWhiteGeo,
      this.eyePupilGeo,
      this.torsoGeo,
      this.limbSleeveGeo,
      this.limbSkinGeo,
      this.legGeo,
      this.shoeGeo,
    );
  }

  private getHeldBlockGeometry(blockId: number): THREE.BoxGeometry {
    let geo = this.heldBlockGeos.get(blockId);
    if (!geo) {
      geo = new THREE.BoxGeometry(0.22, 0.22, 0.22);
      mapBoxGeometryToBlock(geo, blockId as BlockId);
      this.heldBlockGeos.set(blockId, geo);
    }
    return geo;
  }

  upsertPlayer(snap: RemotePlayerSnapshot): void {
    const existing = this.players.get(snap.id);
    if (existing) {
      existing.targetX = snap.x;
      existing.targetY = snap.y;
      existing.targetZ = snap.z;
      existing.targetYaw = snap.yaw;
      existing.targetPitch = snap.pitch;
      existing.isSneaking = snap.isSneaking;
      existing.isSprinting = snap.isSprinting;
      if (existing.heldBlockId !== snap.heldBlockId) {
        existing.heldBlockId = snap.heldBlockId;
        if (snap.heldBlockId > 0) {
          existing.heldMesh.geometry = this.getHeldBlockGeometry(snap.heldBlockId);
          existing.heldMesh.visible = true;
        } else {
          existing.heldMesh.visible = false;
        }
      }
      return;
    }

    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    // Torso (0.72 -> 1.44)
    const torso = new THREE.Mesh(this.torsoGeo, this.shirtMat);
    torso.position.set(0, 1.08, 0);
    torso.castShadow = true;
    bodyGroup.add(torso);

    // Head Pivot (neck at y=1.44; local -Z is forward)
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 1.44, 0);
    root.add(headPivot);

    const headBox = new THREE.Mesh(this.headSkinGeo, this.skinMat);
    headBox.position.set(0, 0.24, 0);
    headBox.castShadow = true;
    headPivot.add(headBox);

    const hairTop = new THREE.Mesh(this.hairCapGeo, this.hairMat);
    hairTop.position.set(0, 0.43, 0);
    headPivot.add(hairTop);

    const hairBack = new THREE.Mesh(this.hairBackGeo, this.hairMat);
    hairBack.position.set(0, 0.25, 0.18);
    headPivot.add(hairBack);

    // Pixel eyes facing -Z
    const leftWhite = new THREE.Mesh(this.eyeWhiteGeo, this.eyeWhiteMat);
    leftWhite.position.set(-0.11, 0.25, -0.24);
    headPivot.add(leftWhite);

    const rightWhite = new THREE.Mesh(this.eyeWhiteGeo, this.eyeWhiteMat);
    rightWhite.position.set(0.11, 0.25, -0.24);
    headPivot.add(rightWhite);

    const leftPupil = new THREE.Mesh(this.eyePupilGeo, this.eyePupilMat);
    leftPupil.position.set(-0.09, 0.25, -0.245);
    headPivot.add(leftPupil);

    const rightPupil = new THREE.Mesh(this.eyePupilGeo, this.eyePupilMat);
    rightPupil.position.set(0.09, 0.25, -0.245);
    headPivot.add(rightPupil);

    // Left & Right Arms (shoulder pivot at y=1.40)
    const leftArmPivot = new THREE.Group();
    leftArmPivot.position.set(-0.37, 1.40, 0);
    bodyGroup.add(leftArmPivot);
    const lSleeve = new THREE.Mesh(this.limbSleeveGeo, this.shirtMat);
    lSleeve.position.set(0, -0.13, 0);
    leftArmPivot.add(lSleeve);
    const lSkin = new THREE.Mesh(this.limbSkinGeo, this.skinMat);
    lSkin.position.set(0, -0.46, 0);
    leftArmPivot.add(lSkin);

    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(0.37, 1.40, 0);
    bodyGroup.add(rightArmPivot);
    const rSleeve = new THREE.Mesh(this.limbSleeveGeo, this.shirtMat);
    rSleeve.position.set(0, -0.13, 0);
    rightArmPivot.add(rSleeve);
    const rSkin = new THREE.Mesh(this.limbSkinGeo, this.skinMat);
    rSkin.position.set(0, -0.46, 0);
    rightArmPivot.add(rSkin);

    // Held Item Mesh attached to right hand
    const heldGeo = this.getHeldBlockGeometry(snap.heldBlockId > 0 ? snap.heldBlockId : BlockId.Grass);
    const heldMesh = new THREE.Mesh(heldGeo, this.atlasBlockMat);
    heldMesh.position.set(0.02, -0.64, -0.16);
    heldMesh.rotation.set(0.35, 0.45, 0);
    heldMesh.visible = snap.heldBlockId > 0;
    rightArmPivot.add(heldMesh);

    // Left & Right Legs (hip pivot at y=0.72)
    const leftLegPivot = new THREE.Group();
    leftLegPivot.position.set(-0.13, 0.72, 0);
    root.add(leftLegPivot);
    const lPants = new THREE.Mesh(this.legGeo, this.pantsMat);
    lPants.position.set(0, -0.29, 0);
    leftLegPivot.add(lPants);
    const lShoe = new THREE.Mesh(this.shoeGeo, this.shoeMat);
    lShoe.position.set(0, -0.65, 0);
    leftLegPivot.add(lShoe);

    const rightLegPivot = new THREE.Group();
    rightLegPivot.position.set(0.13, 0.72, 0);
    root.add(rightLegPivot);
    const rPants = new THREE.Mesh(this.legGeo, this.pantsMat);
    rPants.position.set(0, -0.29, 0);
    rightLegPivot.add(rPants);
    const rShoe = new THREE.Mesh(this.shoeGeo, this.shoeMat);
    rShoe.position.set(0, -0.65, 0);
    rightLegPivot.add(rShoe);

    // Overhead Billboard Nametag Sprite (automatically faces local camera)
    const isAdmin = Boolean(snap.isAdmin);
    const { tex, aspect } = createNametagTexture(snap.name, isAdmin);
    const nametagMat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: true,
      depthWrite: false,
    });
    const nametagSprite = new THREE.Sprite(nametagMat);
    const spriteHeight = 0.34;
    nametagSprite.scale.set(spriteHeight * aspect, spriteHeight, 1);
    nametagSprite.position.set(0, 2.26, 0);
    nametagSprite.renderOrder = 10;
    root.add(nametagSprite);

    root.position.set(snap.x, snap.y, snap.z);
    root.rotation.y = snap.yaw;
    this.group.add(root);

    this.players.set(snap.id, {
      id: snap.id,
      name: snap.name,
      isAdmin,
      root,
      bodyGroup,
      torsoMesh: torso,
      headBoxMesh: headBox,
      headPivot,
      leftArmPivot,
      rightArmPivot,
      leftLegPivot,
      rightLegPivot,
      heldMesh,
      nametagSprite,
      nametagTex: tex,
      nametagMat,
      curX: snap.x,
      curY: snap.y,
      curZ: snap.z,
      curYaw: snap.yaw,
      curPitch: snap.pitch,
      targetX: snap.x,
      targetY: snap.y,
      targetZ: snap.z,
      targetYaw: snap.yaw,
      targetPitch: snap.pitch,
      isSneaking: snap.isSneaking,
      isSprinting: snap.isSprinting,
      heldBlockId: snap.heldBlockId,
      swingPhase: 0,
      swingAmp: 0,
      hurtFlash: 0,
    });
  }

  applyMoveTuple(
    id: string,
    x: number,
    y: number,
    z: number,
    yaw: number,
    pitch: number,
    isSneaking: boolean,
    isSprinting: boolean,
    heldBlockId: number,
  ): void {
    const rig = this.players.get(id);
    if (!rig) return;
    rig.targetX = x;
    rig.targetY = y;
    rig.targetZ = z;
    rig.targetYaw = yaw;
    rig.targetPitch = pitch;
    rig.isSneaking = isSneaking;
    rig.isSprinting = isSprinting;
    if (rig.heldBlockId !== heldBlockId) {
      rig.heldBlockId = heldBlockId;
      if (heldBlockId > 0) {
        rig.heldMesh.geometry = this.getHeldBlockGeometry(heldBlockId);
        rig.heldMesh.visible = true;
      } else {
        rig.heldMesh.visible = false;
      }
    }
  }

  removePlayer(id: string): void {
    const rig = this.players.get(id);
    if (!rig) return;
    this.group.remove(rig.root);
    rig.nametagTex.dispose();
    rig.nametagMat.dispose();
    this.players.delete(id);
  }

  clear(): void {
    for (const id of Array.from(this.players.keys())) {
      this.removePlayer(id);
    }
  }

  getCount(): number {
    return this.players.size;
  }

  triggerHurtFlash(id: string): void {
    const rig = this.players.get(id);
    if (!rig) return;
    rig.hurtFlash = 1.0;
  }

  appendEntityBoxes(out: EntityAabbBox[]): void {
    for (const rig of this.players.values()) {
      out.push({
        x: rig.curX,
        y: rig.curY,
        z: rig.curZ,
        halfWidth: PLAYER_HALF_WIDTH,
        height: PLAYER_HEIGHT,
      });
    }
  }

  raycastRemotePlayers(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist = 4.2,
  ): { id: string; name: string; distance: number } | null {
    let best: { id: string; name: string; distance: number } | null = null;
    let bestT = maxDist;
    const invDx = Math.abs(dx) > 1e-6 ? 1 / dx : Infinity;
    const invDy = Math.abs(dy) > 1e-6 ? 1 / dy : Infinity;
    const invDz = Math.abs(dz) > 1e-6 ? 1 / dz : Infinity;

    for (const rig of this.players.values()) {
      const pad = 0.08;
      const minX = rig.curX - PLAYER_HALF_WIDTH - pad;
      const maxX = rig.curX + PLAYER_HALF_WIDTH + pad;
      const minY = rig.curY;
      const maxY = rig.curY + PLAYER_HEIGHT;
      const minZ = rig.curZ - PLAYER_HALF_WIDTH - pad;
      const maxZ = rig.curZ + PLAYER_HALF_WIDTH + pad;

      const tx1 = (minX - ox) * invDx;
      const tx2 = (maxX - ox) * invDx;
      let tmin = Math.min(tx1, tx2);
      let tmax = Math.max(tx1, tx2);

      const ty1 = (minY - oy) * invDy;
      const ty2 = (maxY - oy) * invDy;
      tmin = Math.max(tmin, Math.min(ty1, ty2));
      tmax = Math.min(tmax, Math.max(ty1, ty2));

      const tz1 = (minZ - oz) * invDz;
      const tz2 = (maxZ - oz) * invDz;
      tmin = Math.max(tmin, Math.min(tz1, tz2));
      tmax = Math.min(tmax, Math.max(tz1, tz2));

      if (tmax >= Math.max(0, tmin) && tmin < bestT) {
        bestT = Math.max(0, tmin);
        best = { id: rig.id, name: rig.name, distance: bestT };
      }
    }
    return best;
  }

  step(dt: number, elapsedSec: number): void {
    if (this.players.size === 0) return;
    const posBlend = 1 - Math.exp(-15 * dt);
    const rotBlend = 1 - Math.exp(-18 * dt);

    for (const rig of this.players.values()) {
      if (rig.hurtFlash > 0) {
        rig.hurtFlash = Math.max(0, rig.hurtFlash - dt * 3.5);
        const flashing = rig.hurtFlash > 0.35;
        rig.torsoMesh.material = flashing ? this.hurtFlashMat : this.shirtMat;
        rig.headBoxMesh.material = flashing ? this.hurtFlashMat : this.skinMat;
      }

      const prevX = rig.curX;
      const prevZ = rig.curZ;

      rig.curX += (rig.targetX - rig.curX) * posBlend;
      rig.curY += (rig.targetY - rig.curY) * posBlend;
      rig.curZ += (rig.targetZ - rig.curZ) * posBlend;

      rig.curYaw += shortestAngleDiff(rig.curYaw, rig.targetYaw) * rotBlend;
      rig.curPitch += (rig.targetPitch - rig.curPitch) * rotBlend;

      rig.root.position.set(rig.curX, rig.curY, rig.curZ);
      rig.root.rotation.y = rig.curYaw;
      rig.headPivot.rotation.x = Math.max(-1.4, Math.min(1.4, rig.curPitch));

      // Velocity-based walking / sprinting limb swing
      const dx = rig.curX - prevX;
      const dz = rig.curZ - prevZ;
      const horizSpeed = dt > 0.0005 ? Math.hypot(dx, dz) / dt : 0;
      const moving = horizSpeed > 0.22;

      const targetAmp = moving
        ? rig.isSprinting
          ? 0.96
          : rig.isSneaking
            ? 0.36
            : Math.min(0.74, horizSpeed * 0.14)
        : 0;
      rig.swingAmp += (targetAmp - rig.swingAmp) * Math.min(1, dt * 12);

      if (moving) {
        const freq = rig.isSprinting ? 2.4 : 1.9;
        rig.swingPhase += horizSpeed * dt * freq;
      }

      const swing = Math.sin(rig.swingPhase) * rig.swingAmp;
      const idleBreath = Math.sin(elapsedSec * 2.1) * 0.04;

      rig.leftLegPivot.rotation.x = swing;
      rig.rightLegPivot.rotation.x = -swing;
      rig.leftArmPivot.rotation.x = -swing * 0.85 + idleBreath;
      rig.rightArmPivot.rotation.x = swing * 0.85 - idleBreath;

      // Crouch posture when sneaking
      if (rig.isSneaking) {
        rig.bodyGroup.rotation.x = 0.36;
        rig.bodyGroup.position.y = -0.11;
        rig.headPivot.position.y = 1.30;
        rig.nametagSprite.position.y = 2.08;
        rig.nametagMat.opacity = 0.55;
      } else {
        rig.bodyGroup.rotation.x = 0;
        rig.bodyGroup.position.y = 0;
        rig.headPivot.position.y = 1.44;
        rig.nametagSprite.position.y = 2.26;
        rig.nametagMat.opacity = 1.0;
      }
    }
  }

  dispose(): void {
    this.clear();
    for (const g of this.sharedGeos) g.dispose();
    for (const g of this.heldBlockGeos.values()) g.dispose();
    this.heldBlockGeos.clear();
    for (const m of this.sharedMats) m.dispose();
  }
}
