import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { ArmorMaterial, BlockId, getBlockDef, InventorySlot } from '../game/blocks';

interface PlayerPaperdoll3DProps {
  armorSlots: ReadonlyArray<InventorySlot | null>;
  offhandSlot: InventorySlot | null;
  mainhandSlot: InventorySlot | null;
  className?: string;
}

function getArmorColors(material: ArmorMaterial | undefined): { main: number; trim: number } {
  if (material === 'diamond') return { main: 0x35e3eb, trim: 0x159ba8 };
  if (material === 'iron') return { main: 0xc8d1db, trim: 0x7a8490 };
  return { main: 0x9b5730, trim: 0x5c3018 };
}

function buildMiniHeldItemMesh(slot: InventorySlot | null): THREE.Group | null {
  if (!slot || slot.count <= 0) return null;
  const def = getBlockDef(slot.id);
  const group = new THREE.Group();

  if (def.toolKind === 'shield') {
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.72, 0.42),
      new THREE.MeshLambertMaterial({ color: 0xa37541 }),
    );
    const rim = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.76, 0.46),
      new THREE.MeshLambertMaterial({ color: 0x929da8 }),
    );
    rim.scale.set(0.75, 1.0, 1.0);
    const boss = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.16, 0.16),
      new THREE.MeshLambertMaterial({ color: 0xd9e1ea }),
    );
    group.add(rim, body, boss);
    return group;
  }

  if (def.toolKind === 'sword' || def.toolKind === 'pickaxe' || def.toolKind === 'axe' || def.toolKind === 'shovel') {
    const handleMat = new THREE.MeshLambertMaterial({ color: 0x7a5029 });
    const headColor =
      slot.id === BlockId.IronPickaxe || slot.id === BlockId.IronSword || slot.id === BlockId.IronAxe || slot.id === BlockId.IronShovel
        ? 0xd6dfe8
        : slot.id === BlockId.StonePickaxe || slot.id === BlockId.StoneSword || slot.id === BlockId.StoneAxe || slot.id === BlockId.StoneShovel
          ? 0x8b9098
          : 0xb68649;
    const headMat = new THREE.MeshLambertMaterial({ color: headColor });
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.56, 0.08), handleMat);
    shaft.position.y = 0.16;
    group.add(shaft);
    if (def.toolKind === 'sword') {
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.1), handleMat);
      guard.position.y = 0.06;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.48, 0.07), headMat);
      blade.position.y = 0.34;
      group.add(guard, blade);
    } else if (def.toolKind === 'pickaxe') {
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.1, 0.1), headMat);
      head.position.y = 0.44;
      group.add(head);
    } else {
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, 0.1), headMat);
      head.position.set(0.05, 0.38, 0);
      group.add(head);
    }
    group.rotation.x = Math.PI * 0.34;
    return group;
  }

  const cube = new THREE.Mesh(
    new THREE.BoxGeometry(0.26, 0.26, 0.26),
    new THREE.MeshLambertMaterial({ color: def.particleColor || 0x8f949c }),
  );
  group.add(cube);
  return group;
}

export const PlayerPaperdoll3D: React.FC<PlayerPaperdoll3DProps> = ({
  armorSlots,
  offhandSlot,
  mainhandSlot,
  className = '',
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const yawRef = useRef(0.32);
  const pitchRef = useRef(0.08);
  const draggingRef = useRef(false);
  const lastPtrRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const armorGroupRef = useRef<THREE.Group | null>(null);
  const renderNowRef = useRef<(() => void) | null>(null);

  // Sync armor & held items onto the 3D Steve rig
  const syncEquipmentRef = useRef<() => void>(() => {});
  syncEquipmentRef.current = () => {
    const root = armorGroupRef.current;
    if (!root) return;

    const headArmorPivot = root.getObjectByName('headArmor') as THREE.Group | undefined;
    const chestArmorPivot = root.getObjectByName('chestArmor') as THREE.Group | undefined;
    const legsArmorPivot = root.getObjectByName('legsArmor') as THREE.Group | undefined;
    const bootsArmorPivot = root.getObjectByName('bootsArmor') as THREE.Group | undefined;
    const rightHandMount = root.getObjectByName('rightHandMount') as THREE.Group | undefined;
    const leftHandMount = root.getObjectByName('leftHandMount') as THREE.Group | undefined;

    const clearGroup = (g?: THREE.Group) => {
      if (!g) return;
      while (g.children.length > 0) {
        const child = g.children[0];
        g.remove(child);
        child.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          mesh.geometry?.dispose?.();
          if (Array.isArray(mesh.material)) {
            mesh.material.forEach((m) => m.dispose());
          } else {
            mesh.material?.dispose?.();
          }
        });
      }
    };

    clearGroup(headArmorPivot);
    clearGroup(chestArmorPivot);
    clearGroup(legsArmorPivot);
    clearGroup(bootsArmorPivot);
    clearGroup(rightHandMount);
    clearGroup(leftHandMount);

    // 0: Helmet
    const helm = armorSlots[0];
    if (helm && headArmorPivot) {
      const def = getBlockDef(helm.id);
      if (def.armorSlot === 'helmet') {
        const { main, trim } = getArmorColors(def.armorMaterial);
        const cap = new THREE.Mesh(
          new THREE.BoxGeometry(0.56, 0.34, 0.56),
          new THREE.MeshLambertMaterial({ color: main }),
        );
        cap.position.y = 0.14;
        const visor = new THREE.Mesh(
          new THREE.BoxGeometry(0.58, 0.1, 0.58),
          new THREE.MeshLambertMaterial({ color: trim }),
        );
        visor.position.y = 0.04;
        const sideL = new THREE.Mesh(
          new THREE.BoxGeometry(0.1, 0.24, 0.56),
          new THREE.MeshLambertMaterial({ color: main }),
        );
        sideL.position.set(-0.23, -0.08, 0);
        const sideR = sideL.clone();
        sideR.position.x = 0.23;
        headArmorPivot.add(cap, visor, sideL, sideR);
      }
    }

    // 1: Chestplate
    const chest = armorSlots[1];
    if (chest && chestArmorPivot) {
      const def = getBlockDef(chest.id);
      if (def.armorSlot === 'chestplate') {
        const { main, trim } = getArmorColors(def.armorMaterial);
        const plate = new THREE.Mesh(
          new THREE.BoxGeometry(0.58, 0.72, 0.34),
          new THREE.MeshLambertMaterial({ color: main }),
        );
        const belt = new THREE.Mesh(
          new THREE.BoxGeometry(0.6, 0.12, 0.36),
          new THREE.MeshLambertMaterial({ color: trim }),
        );
        belt.position.y = -0.26;
        const pauldronL = new THREE.Mesh(
          new THREE.BoxGeometry(0.28, 0.3, 0.32),
          new THREE.MeshLambertMaterial({ color: trim }),
        );
        pauldronL.position.set(-0.4, 0.2, 0);
        const pauldronR = pauldronL.clone();
        pauldronR.position.x = 0.4;
        chestArmorPivot.add(plate, belt, pauldronL, pauldronR);
      }
    }

    // 2: Leggings
    const legs = armorSlots[2];
    if (legs && legsArmorPivot) {
      const def = getBlockDef(legs.id);
      if (def.armorSlot === 'leggings') {
        const { main, trim } = getArmorColors(def.armorMaterial);
        const waist = new THREE.Mesh(
          new THREE.BoxGeometry(0.56, 0.18, 0.32),
          new THREE.MeshLambertMaterial({ color: trim }),
        );
        waist.position.y = 0.66;
        const legL = new THREE.Mesh(
          new THREE.BoxGeometry(0.27, 0.44, 0.31),
          new THREE.MeshLambertMaterial({ color: main }),
        );
        legL.position.set(-0.13, 0.44, 0);
        const legR = legL.clone();
        legR.position.x = 0.13;
        legsArmorPivot.add(waist, legL, legR);
      }
    }

    // 3: Boots
    const boots = armorSlots[3];
    if (boots && bootsArmorPivot) {
      const def = getBlockDef(boots.id);
      if (def.armorSlot === 'boots') {
        const { main, trim } = getArmorColors(def.armorMaterial);
        const bootL = new THREE.Mesh(
          new THREE.BoxGeometry(0.28, 0.25, 0.33),
          new THREE.MeshLambertMaterial({ color: main }),
        );
        bootL.position.set(-0.13, 0.13, 0);
        const soleL = new THREE.Mesh(
          new THREE.BoxGeometry(0.29, 0.08, 0.35),
          new THREE.MeshLambertMaterial({ color: trim }),
        );
        soleL.position.set(-0.13, 0.04, 0);
        const bootR = bootL.clone();
        bootR.position.x = 0.13;
        const soleR = soleL.clone();
        soleR.position.x = 0.13;
        bootsArmorPivot.add(bootL, soleL, bootR, soleR);
      }
    }

    // Mainhand (right hand) & Offhand (left hand)
    if (rightHandMount) {
      const m = buildMiniHeldItemMesh(mainhandSlot);
      if (m) rightHandMount.add(m);
    }
    if (leftHandMount) {
      const o = buildMiniHeldItemMesh(offhandSlot);
      if (o) leftHandMount.add(o);
    }

    renderNowRef.current?.();
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, powerPreference: 'low-power' });
    } catch {
      setWebglFailed(true);
      return;
    }

    const gl = renderer.getContext();
    let isSoftware = false;
    try {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const rStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
      isSoftware = /swiftshader|llvmpipe|software/i.test(rStr);
    } catch {
      isSoftware = false;
    }

    const width = Math.max(120, host.clientWidth || 140);
    const height = Math.max(150, host.clientHeight || 180);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(width, height, false);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.setAttribute('data-testid', 'player-paperdoll-canvas');
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 20);
    camera.position.set(0, 1.05, 3.6);
    camera.lookAt(0, 0.92, 0);

    const hemi = new THREE.HemisphereLight(0xffffff, 0x3b424c, 1.15);
    const dir = new THREE.DirectionalLight(0xfff8e6, 0.85);
    dir.position.set(2.2, 3.4, 2.8);
    scene.add(hemi, dir);

    const rig = new THREE.Group();
    scene.add(rig);
    armorGroupRef.current = rig;

    const skinMat = new THREE.MeshLambertMaterial({ color: 0xc98e6a });
    const hairMat = new THREE.MeshLambertMaterial({ color: 0x3b2618 });
    const shirtMat = new THREE.MeshLambertMaterial({ color: 0x1aa3b8 });
    const pantsMat = new THREE.MeshLambertMaterial({ color: 0x2f357a });
    const shoeMat = new THREE.MeshLambertMaterial({ color: 0x4b4d52 });
    const whiteMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const eyeMat = new THREE.MeshLambertMaterial({ color: 0x3b35a6 });

    // Legs (y = 0 .. 0.72)
    const legGeo = new THREE.BoxGeometry(0.24, 0.62, 0.25);
    const shoeGeo = new THREE.BoxGeometry(0.245, 0.12, 0.255);
    const legL = new THREE.Mesh(legGeo, pantsMat);
    legL.position.set(-0.13, 0.41, 0);
    const legR = new THREE.Mesh(legGeo, pantsMat);
    legR.position.set(0.13, 0.41, 0);
    const shoeL = new THREE.Mesh(shoeGeo, shoeMat);
    shoeL.position.set(-0.13, 0.06, 0);
    const shoeR = new THREE.Mesh(shoeGeo, shoeMat);
    shoeR.position.set(0.13, 0.06, 0);
    rig.add(legL, legR, shoeL, shoeR);

    // Torso (y = 0.72 .. 1.42)
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.7, 0.26), shirtMat);
    torso.position.set(0, 1.07, 0);
    rig.add(torso);

    const chestArmor = new THREE.Group();
    chestArmor.name = 'chestArmor';
    chestArmor.position.copy(torso.position);
    rig.add(chestArmor);

    const legsArmor = new THREE.Group();
    legsArmor.name = 'legsArmor';
    rig.add(legsArmor);

    const bootsArmor = new THREE.Group();
    bootsArmor.name = 'bootsArmor';
    rig.add(bootsArmor);

    // Arms + hand mounts
    const sleeveGeo = new THREE.BoxGeometry(0.22, 0.24, 0.24);
    const armGeo = new THREE.BoxGeometry(0.21, 0.46, 0.23);

    const armLPivot = new THREE.Group();
    armLPivot.position.set(-0.37, 1.32, 0);
    const sleeveL = new THREE.Mesh(sleeveGeo, shirtMat);
    sleeveL.position.y = -0.02;
    const armL = new THREE.Mesh(armGeo, skinMat);
    armL.position.y = -0.35;
    const leftHandMount = new THREE.Group();
    leftHandMount.name = 'leftHandMount';
    leftHandMount.position.set(0, -0.52, 0.16);
    armLPivot.add(sleeveL, armL, leftHandMount);
    rig.add(armLPivot);

    const armRPivot = new THREE.Group();
    armRPivot.position.set(0.37, 1.32, 0);
    const sleeveR = new THREE.Mesh(sleeveGeo, shirtMat);
    sleeveR.position.y = -0.02;
    const armR = new THREE.Mesh(armGeo, skinMat);
    armR.position.y = -0.35;
    const rightHandMount = new THREE.Group();
    rightHandMount.name = 'rightHandMount';
    rightHandMount.position.set(0, -0.52, 0.16);
    armRPivot.add(sleeveR, armR, rightHandMount);
    rig.add(armRPivot);

    // Head (y = 1.42 .. 1.92)
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 1.67, 0);
    const headMesh = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.48, 0.48), skinMat);
    const hairTop = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.14, 0.49), hairMat);
    hairTop.position.set(0, 0.19, 0);
    const hairBack = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.28, 0.12), hairMat);
    hairBack.position.set(0, 0.08, -0.19);
    const eyeWhiteL = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.06, 0.02), whiteMat);
    eyeWhiteL.position.set(-0.11, 0.01, 0.245);
    const eyeIrisL = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.06, 0.025), eyeMat);
    eyeIrisL.position.set(-0.085, 0.01, 0.248);
    const eyeWhiteR = eyeWhiteL.clone();
    eyeWhiteR.position.x = 0.11;
    const eyeIrisR = eyeIrisL.clone();
    eyeIrisR.position.x = 0.085;
    const headArmor = new THREE.Group();
    headArmor.name = 'headArmor';
    headGroup.add(headMesh, hairTop, hairBack, eyeWhiteL, eyeIrisL, eyeWhiteR, eyeIrisR, headArmor);
    rig.add(headGroup);

    const drawFrame = (tSec: number) => {
      if (!draggingRef.current) {
        yawRef.current += isSoftware ? 0.02 : 0.008;
      }
      rig.rotation.y = yawRef.current;
      rig.rotation.x = pitchRef.current;
      const sway = Math.sin(tSec * 2.2) * 0.06;
      armLPivot.rotation.x = sway;
      armRPivot.rotation.x = -sway - 0.12;
      renderer.render(scene, camera);
    };

    renderNowRef.current = () => {
      drawFrame(performance.now() * 0.001);
    };

    syncEquipmentRef.current();

    let disposed = false;
    let rafId = 0;
    let timerId = 0;

    const loop = (now: number) => {
      if (disposed) return;
      drawFrame(now * 0.001);
      if (isSoftware) {
        timerId = window.setTimeout(() => loop(performance.now()), 220);
      } else {
        rafId = requestAnimationFrame(loop);
      }
    };
    if (isSoftware) {
      timerId = window.setTimeout(() => loop(performance.now()), 220);
    } else {
      rafId = requestAnimationFrame(loop);
    }

    return () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (timerId) clearTimeout(timerId);
      renderNowRef.current = null;
      armorGroupRef.current = null;
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose?.();
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((m) => m.dispose());
        } else {
          mesh.material?.dispose?.();
        }
      });
      renderer.dispose();
      if (renderer.domElement.parentElement === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, []);

  useEffect(() => {
    syncEquipmentRef.current();
  }, [armorSlots, offhandSlot, mainhandSlot]);

  return (
    <div
      ref={hostRef}
      data-testid="player-paperdoll"
      title="Drag to rotate 3D character"
      onMouseDown={(e) => {
        e.stopPropagation();
        draggingRef.current = true;
        lastPtrRef.current = { x: e.clientX, y: e.clientY };
      }}
      onMouseMove={(e) => {
        if (!draggingRef.current) return;
        const dx = e.clientX - lastPtrRef.current.x;
        const dy = e.clientY - lastPtrRef.current.y;
        lastPtrRef.current = { x: e.clientX, y: e.clientY };
        yawRef.current += dx * 0.02;
        pitchRef.current = Math.max(-0.4, Math.min(0.4, pitchRef.current + dy * 0.012));
        renderNowRef.current?.();
      }}
      onMouseUp={() => {
        draggingRef.current = false;
      }}
      onMouseLeave={() => {
        draggingRef.current = false;
      }}
      className={`relative bg-[#1b1d22] border-2 border-[#3c3f48] shadow-[inset_2px_2px_0_#0d0e12] cursor-grab active:cursor-grabbing overflow-hidden ${className}`}
    >
      {webglFailed && (
        <div className="w-full h-full flex flex-col items-center justify-center text-stone-300 text-[11px] font-bold">
          <span>Steve</span>
        </div>
      )}
    </div>
  );
};
