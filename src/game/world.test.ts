import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ADVANCEMENTS,
  ADVANCEMENT_TIER_META,
  BlockId,
  canHarvestBlock,
  computeTotalArmorPoints,
  createEmptyArmorSlots,
  createItemSlot,
  DIFFICULTY_META,
  getMeleeAttackDamage,
  getMiningSpeedMultiplier,
  normalizeDifficulty,
  resolveItemByName,
} from './blocks';
import { VoxelAudio } from './audio';
import {
  addItemToSlots,
  CRAFTING_RECIPES,
  createInitialFurnaceState,
  damageArmorSlots,
  damageToolInSlot,
  getFuelBurnTime,
  matchCraftingRecipe,
  quickCraftRecipe,
  SMELT_DURATION_SEC,
  stepFurnace,
} from './crafting';
import { ChunkWorkQueue } from './chunkQueue';
import {
  applyClampedMouseLook,
  LOCKED_GAME_KEYS,
  MAX_PITCH_ANGLE,
  shouldSuppressBrowserKey,
} from './inputGuard';
import {
  computeFloatingOrigin,
  computeLookDirection,
  FLOATING_ORIGIN_STEP,
  worldToLocalCoord,
} from './floatingOrigin';
import {
  applyArmorSlotClick,
  applyOffhandSlotClick,
  applyOutsideInventoryDrop,
  applySlotLeftClick,
  applySlotRightClick,
  canPlaceInArmorSlot,
  flushContainerItemsToInventory,
  quickTransferSlot,
  swapSlots,
  transferBetweenLists,
  tryShiftEquipFromInventory,
} from './inventoryActions';
import {
  computeChunkLightGrid,
  getBlockLightEmission,
  isDarkEnoughForHostileMob,
  sampleLightAt,
} from './lighting';
import {
  clampTouchHudCenter,
  cloneDefaultTouchHudLayout,
  computeDpadInput,
  computeDpadInputInto,
  computeGuiScale,
  computeTargetPixelRatio,
  detectMobileTouchDevice,
  isPortraitOrientation,
  resolveTouchHudElementRect,
} from './mobile';
import {
  attackMob,
  createMobPool,
  createMobStepEvents,
  despawnHostileMobs,
  getHostileCap,
  getMobBonusDropItem,
  getMobDisplayName,
  getMobDropItem,
  getWorldTimeTicks,
  HOSTILE_DESPAWN_RADIUS,
  isDaytimeWorldTime,
  isHostileMob,
  raycastMobs,
  rollHostileMobKind,
  sampleAnnularSpawnOffset,
  shearSheep,
  shouldMobBurnInDaylight,
  spawnMobInPool,
  stepMobs,
} from './mobs';
import { validateWsUrl } from './multiplayerClient';
import { SeededNoise } from './noise';
import { MAX_REDSTONE_POWER, recomputeRedstoneNetwork } from './redstone';
import {
  loadPersistedSettings,
  sanitizePlayerName,
  sanitizeSettings,
  savePersistedSettings,
} from './storage';
import {
  EMPTY_ROOM_GC_MS,
  MAX_PLAYERS_PER_ROOM,
  MAX_ROOMS,
  MOVE_MIN_INTERVAL_MS,
  MultiplayerRoomHub,
} from '../../server/ws-core';
import {
  blockKey,
  CHUNK_HEIGHT,
  computeStairShape,
  getDoorEffectiveEdge,
  getDoorHinge,
  isNightOrSunset,
  packChunkKey,
  RaycastHit,
  raycastVoxel,
  raycastVoxelInto,
  SEA_LEVEL,
  unpackChunkX,
  unpackChunkZ,
  VoxelWorld,
} from './world';
import {
  buildEndExitFountain,
  buildSafeReturnNetherPortal,
  computeEyeOfEnderVelocity,
  createDragonBreathCloud,
  createEnderDragonState,
  createInitialEndCrystals,
  damageEnderDragon,
  destroyEndCrystal,
  detectObsidianPortalFrame,
  DRAGON_DEATH_XP_TOTAL,
  END_CRYSTAL_BONUS_DRAGON_DAMAGE,
  END_DRAGON_MAX_HP,
  END_ISLAND_SURFACE_Y,
  END_PILLAR_COUNT,
  getEndPillarSpecs,
  stepDragonBreathClouds,
  stepEnderDragon,
  tryIgniteNetherPortal,
  tryInsertEyeAndActivateEndPortal,
} from './dimensions';
import {
  addPlayerXp,
  computeArmorProtectionReduction,
  computeEnderPearlDamage,
  getEfficiencyMultiplier,
  getEnchantmentOffers,
  getEquippedFeatherFallingLevel,
  getSharpnessBonus,
  performEnchantTransaction,
  xpToNextLevel,
} from './enchanting';
import {
  getWheatHarvestDrops,
  isFarmlandHydrated,
  plantWheatSeedsOnFarmland,
  resolveFluidCollisionResult,
  stepWheatCropGrowth,
  tillBlockToFarmland,
  WHEAT_MAX_STAGE,
} from './farming';
import {
  applyArmorReduction,
  applyPlayerDamage,
  AUTO_STEP_HEIGHT,
  blockIntersectsAnyEntity,
  blockIntersectsPlayer,
  collidesWithWorld,
  createInitialPlayerState,
  createPhysicsEvents,
  findGroundBelow,
  getCardinalFacing,
  GROUND_SNAP_TOLERANCE,
  isPlayerHeadSuffocating,
  PLAYER_EYE_SNEAKING,
  PlayerInput,
  resolveBlockPlayerOverlap,
  resolveDoorPlayerOverlap,
  resolvePlayerEntityCollisions,
  stepPlayerPhysics,
} from './physics';

const IDLE_INPUT: PlayerInput = {
  forward: false,
  backward: false,
  left: false,
  right: false,
  jumpHeld: false,
  jumpJustPressed: false,
  sneakHeld: false,
  sprintHeld: false,
};

test('seeded noise is deterministic and bounded', () => {
  const a = new SeededNoise('valley-seed');
  const b = new SeededNoise('valley-seed');
  const c = new SeededNoise('different-seed');

  for (let i = -10; i <= 10; i++) {
    assert.equal(a.fbm2D(i * 0.13, i * -0.09, 4), b.fbm2D(i * 0.13, i * -0.09, 4));
  }
  assert.notEqual(a.fbm2D(1.5, 2.5, 4), c.fbm2D(1.5, 2.5, 4));
});

test('terrain generates bedrock, walkable spawn, lookout tower chest & crafting table', () => {
  const world = new VoxelWorld('meadow-valley-42');
  world.ensureChunksAround(0, 0, 2);

  assert.equal(world.getBlock(0, 0, 0), BlockId.Bedrock);
  const spawnY = world.findSurfaceY(0, 4);
  assert.ok(spawnY >= SEA_LEVEL);
  assert.equal(world.isSolid(0, spawnY - 1, 4), true);

  const towerBase = world.getTerrainHeight(-9, -18);
  assert.equal(world.getBlock(-10, towerBase + 1, -19), BlockId.CraftingTable);
  assert.equal(world.getBlock(-8, towerBase + 1, -19), BlockId.Chest);
  assert.equal(world.getBlock(-9, towerBase + 10, -18), BlockId.Glowstone);
});

test('Shift-Sneak strictly prevents walking off cliff edges and lowers eye level', () => {
  const world = new VoxelWorld('sneak-cliff-test');
  world.ensureChunksAround(0, 0, 1);

  // Build an elevated 1x1 pillar at (5, 40, 5) surrounded by air
  world.setBlock(5, 40, 5, BlockId.Stone);
  const player = createInitialPlayerState(world);
  player.x = 5.5;
  player.y = 41.001;
  player.z = 5.5;
  player.yaw = 0; // facing -Z
  player.onGround = true;

  // Attempt to walk forward off the cliff while holding Shift (sneakHeld = true)
  for (let i = 0; i < 60; i++) {
    stepPlayerPhysics(player, { ...IDLE_INPUT, forward: true, sneakHeld: true }, world, 0.025, 'survival');
  }

  assert.equal(player.onGround, true, 'Sneaking player must not fall off ledge');
  assert.ok(player.y >= 41.0, `Sneaking player dropped off pillar: y=${player.y}`);
  assert.ok(player.z >= 4.7, `Sneaking player moved past edge: z=${player.z}`);
  assert.ok(player.eyeHeight < PLAYER_EYE_SNEAKING + 0.05, 'Eye height should lower while sneaking');
});

test('Ctrl Sprint increases speed by 1.3x, drains hunger, and stops when hunger <= 6', () => {
  const world = new VoxelWorld('sprint-test');
  world.ensureChunksAround(0, 0, 2);

  // Clear flat stone runway along -Z
  for (let z = -30; z <= 10; z++) {
    world.setBlock(0, 35, z, BlockId.Stone);
    world.setBlock(0, 36, z, BlockId.Air);
    world.setBlock(0, 37, z, BlockId.Air);
  }

  const walker = createInitialPlayerState(world);
  walker.x = 0.5;
  walker.y = 36.001;
  walker.z = 5.5;
  walker.yaw = 0;

  const sprinter = createInitialPlayerState(world);
  sprinter.x = 0.5;
  sprinter.y = 36.001;
  sprinter.z = 5.5;
  sprinter.yaw = 0;

  for (let i = 0; i < 80; i++) {
    stepPlayerPhysics(walker, { ...IDLE_INPUT, forward: true }, world, 0.025, 'survival');
    stepPlayerPhysics(sprinter, { ...IDLE_INPUT, forward: true, sprintHeld: true }, world, 0.025, 'survival');
  }

  assert.ok(sprinter.walkDistance > walker.walkDistance * 1.2, 'Sprinter should travel ~1.3x faster');
  assert.ok(sprinter.hunger < 20, 'Sprinting in Survival must consume hunger');

  // Starving player (hunger = 6) cannot sprint in Survival
  sprinter.hunger = 6;
  stepPlayerPhysics(sprinter, { ...IDLE_INPUT, forward: true, sprintHeld: true }, world, 0.025, 'survival');
  assert.equal(sprinter.sprinting, false);
});

test('TNT explodeSphere carves crater, preserves bedrock, and chains adjacent TNT', () => {
  const world = new VoxelWorld('tnt-test');
  world.ensureChunk(0, 0);
  const y = world.findSurfaceY(6, 6);
  world.setBlock(6, y, 6, BlockId.Stone);
  world.setBlock(8, y, 6, BlockId.TNT);

  const result = world.explodeSphere(6, y, 6, 3.0);
  assert.equal(world.getBlock(6, y, 6), BlockId.Air);
  assert.equal(world.getBlock(6, 0, 6), BlockId.Bedrock);
  assert.ok(result.destroyed.length > 0);
  assert.deepEqual(result.chainedTnt, [[8, y, 6]]);
});

test('crafting matches shifted 2x2 and 3x3 recipes and quickCraft consumes ingredients', () => {
  // Shifted 2x2 sticks in 3x3 grid
  const stickGrid = [
    null, { id: BlockId.OakPlanks, count: 1 }, null,
    null, { id: BlockId.OakPlanks, count: 1 }, null,
    null, null, null,
  ];
  const stickMatch = matchCraftingRecipe(stickGrid, 3);
  assert.equal(stickMatch?.id, 'sticks');
  assert.equal(stickMatch?.output.count, 4);

  // 3x3 Chest recipe
  const p = { id: BlockId.OakPlanks, count: 1 };
  const chestMatch = matchCraftingRecipe([p, p, p, p, null, p, p, p, p], 3);
  assert.equal(chestMatch?.id, 'chest');

  // Quick-craft Oak Planks from 1 Oak Log
  const planksRecipe = CRAFTING_RECIPES.find((r) => r.id === 'oak_planks')!;
  const inv = [{ id: BlockId.OakLog, count: 2 }, null, null];
  const crafted = quickCraftRecipe(inv, planksRecipe);
  assert.equal(crafted.crafted, true);
  assert.equal(crafted.nextSlots[0]?.count, 1);
  assert.deepEqual(crafted.nextSlots[1], { id: BlockId.OakPlanks, count: 4 });
});

test('raycast, damage/death, inventory stacking, and cardinal directions work accurately', () => {
  const world = new VoxelWorld('misc-test');
  world.ensureChunk(0, 0);
  const y = world.findSurfaceY(5, 5);
  world.setBlock(5, y, 5, BlockId.Cobblestone);

  const hit = raycastVoxel(world, [2.2, y + 0.5, 5.5], [1, 0, 0], 6);
  assert.deepEqual(hit?.block, [5, y, 5]);
  assert.deepEqual(hit?.normal, [-1, 0, 0]);

  const player = createInitialPlayerState(world);
  assert.equal(applyPlayerDamage(player, 10, 'creative'), 0);
  assert.equal(applyPlayerDamage(player, 20, 'survival'), 20);
  assert.equal(player.dead, true);

  assert.equal(getCardinalFacing(0), 'North (-Z)');
  assert.equal(getCardinalFacing(Math.PI), 'South (+Z)');
  assert.equal(blockIntersectsPlayer(4, 24, 4, { x: 4.5, y: 24, z: 4.5 }), true);

  const stacked = addItemToSlots([{ id: BlockId.Dirt, count: 60 }, null], BlockId.Dirt, 10);
  assert.equal(stacked.nextSlots[0]?.count, 64);
  assert.equal(stacked.nextSlots[1]?.count, 6);
  assert.ok(CHUNK_HEIGHT >= 64);
});

test('numeric chunk keys, chunk unloading, zero-GC raycastVoxelInto, and ChunkWorkQueue work accurately', () => {
  // Verify signed negative & positive chunk key roundtrip
  for (const [cx, cz] of [
    [-12, -34],
    [0, 0],
    [45, -7],
    [-1, 99],
  ]) {
    const key = packChunkKey(cx, cz);
    assert.equal(unpackChunkX(key), cx);
    assert.equal(unpackChunkZ(key), cz);
  }

  // Verify unloading frees chunk memory while preserving saved modifications upon reload
  const world = new VoxelWorld('perf-unload-test');
  world.ensureChunk(2, -3);
  world.setBlock(35, 30, -45, BlockId.TNT, true);
  assert.equal(world.hasChunk(2, -3), true);
  assert.equal(world.unloadChunk(2, -3), true);
  assert.equal(world.hasChunk(2, -3), false);
  world.ensureChunk(2, -3);
  assert.equal(world.getBlock(35, 30, -45), BlockId.TNT);

  // Verify zero-allocation raycastVoxelInto mutates caller-provided hit scratch in-place
  world.ensureChunk(0, 0);
  const sy = world.findSurfaceY(4, 4);
  world.setBlock(4, sy, 4, BlockId.Brick);
  const scratch: RaycastHit = {
    block: [0, 0, 0],
    normal: [0, 0, 0],
    adjacent: [0, 0, 0],
    blockId: BlockId.Air,
    distance: 0,
  };
  const hitOk = raycastVoxelInto(world, 1.5, sy + 0.5, 4.5, 1, 0, 0, 5.5, scratch);
  assert.equal(hitOk, true);
  assert.deepEqual(scratch.block, [4, sy, 4]);
  assert.equal(scratch.blockId, BlockId.Brick);

  // Verify outEvents reuse returns exact same object reference (zero per-frame GC)
  const player = createInitialPlayerState(world);
  const reusableEvents = createPhysicsEvents();
  const returned = stepPlayerPhysics(player, IDLE_INPUT, world, 0.016, 'survival', reusableEvents);
  assert.equal(returned, reusableEvents);

  // Verify ChunkWorkQueue spiral ordering, priority queue, and out-of-range geometry disposal
  const queue = new ChunkWorkQueue();
  queue.updateFocus(0, 0, 2, () => false);
  assert.equal(queue.genQueue.length, 25); // 5x5 chunks
  const firstGen = queue.popNextGeneration()!;
  assert.equal(unpackChunkX(firstGen), 0);
  assert.equal(unpackChunkZ(firstGen), 0);

  let disposedCount = 0;
  const fakeGeo = { dispose: () => { disposedCount++; } } as unknown as import('three').BufferGeometry;
  queue.pushReadyUpload({
    key: packChunkKey(10, 10),
    cx: 10,
    cz: 10,
    result: { opaque: fakeGeo, translucent: null, torches: [], redstoneProps: [], chests: [] },
  });
  queue.pruneOutOfRange(0, 0, 5);
  assert.equal(disposedCount, 1);
  assert.equal(queue.readyUploads.length, 0);
});

test('shouldSuppressBrowserKey blocks destructive shortcuts in active play and respects text inputs', () => {
  const mk = (code: string, ctrlKey = false, metaKey = false) => ({
    code,
    key: code,
    ctrlKey,
    metaKey,
    altKey: false,
  });

  // Destructive Ctrl/Cmd shortcuts must be suppressed while playing
  for (const code of ['KeyW', 'KeyR', 'KeyS', 'KeyP', 'KeyA', 'KeyD']) {
    assert.equal(shouldSuppressBrowserKey(mk(code, true, false), true, false), true, `Ctrl+${code} must be suppressed`);
    assert.equal(shouldSuppressBrowserKey(mk(code, false, true), true, false), true, `Cmd+${code} must be suppressed`);
  }

  // F3, F5, F11, Tab, Space, Arrow keys must be suppressed while playing
  for (const code of ['F3', 'F5', 'F11', 'Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
    assert.equal(shouldSuppressBrowserKey(mk(code), true, false), true, `${code} must be suppressed`);
  }

  // Plain movement keys without Ctrl/Cmd should NOT be suppressed
  assert.equal(shouldSuppressBrowserKey(mk('KeyW'), true, false), false);
  assert.equal(shouldSuppressBrowserKey(mk('KeyE'), true, false), false);

  // Never suppress while typing in an input or when game is inactive
  assert.equal(shouldSuppressBrowserKey(mk('KeyW', true), true, true), false);
  assert.equal(shouldSuppressBrowserKey(mk('KeyW', true), false, false), false);
  assert.equal(shouldSuppressBrowserKey(mk('Space'), true, true), false);

  // Keyboard Lock key list covers W, Ctrl, Escape, and Tab
  for (const required of ['KeyW', 'ControlLeft', 'ControlRight', 'Escape', 'Tab']) {
    assert.ok(LOCKED_GAME_KEYS.includes(required));
  }
});

test('3D caves beneath Y=40 carve hollow tunnels, deep Lava pockets, and exposed mineral veins', () => {
  const world = new VoxelWorld('caves-ores-seed-99');
  world.ensureChunksAround(2, 2, 2);

  let caveAir = 0;
  let lavaCount = 0;
  let coalCount = 0;
  let ironCount = 0;
  let diamondCount = 0;

  for (let x = 16; x < 64; x++) {
    for (let z = 16; z < 64; z++) {
      const surface = world.getTerrainHeight(x, z);
      const maxY = Math.min(surface - 3, 38);
      for (let y = 2; y < maxY; y++) {
        const b = world.getBlockInt(x, y, z);
        if (b === BlockId.Air) caveAir++;
        else if (b === BlockId.Lava) lavaCount++;
        else if (b === BlockId.CoalOre) coalCount++;
        else if (b === BlockId.IronOre) ironCount++;
        else if (b === BlockId.DiamondOre) diamondCount++;
      }
    }
  }

  assert.ok(caveAir > 200, `Expected substantial 3D cave carving, got ${caveAir} air voxels`);
  assert.ok(lavaCount > 0, 'Expected deep Lava pockets at Y <= 5 inside carved caves');
  assert.ok(coalCount > 0 && ironCount > 0 && diamondCount > 0, 'Expected Coal, Iron, and Diamond veins');
});

test('3x3 tool crafting, mining speed boosts, attack damage, and durability breakage work accurately', () => {
  const iron = { id: BlockId.IronIngot, count: 1 };
  const stick = { id: BlockId.Stick, count: 1 };
  const pickGrid = [iron, iron, iron, null, stick, null, null, stick, null];
  const pickMatch = matchCraftingRecipe(pickGrid, 3);
  assert.equal(pickMatch?.id, 'iron_pickaxe');
  assert.equal(pickMatch?.output.id, BlockId.IronPickaxe);

  const cobble = { id: BlockId.Cobblestone, count: 1 };
  const furnaceMatch = matchCraftingRecipe(
    [cobble, cobble, cobble, cobble, null, cobble, cobble, cobble, cobble],
    3,
  );
  assert.equal(furnaceMatch?.id, 'furnace');

  // Iron Pickaxe mines Stone/DiamondOre significantly faster than bare hands
  assert.ok(getMiningSpeedMultiplier(BlockId.IronPickaxe, BlockId.Stone) >= 5);
  assert.equal(getMiningSpeedMultiplier(null, BlockId.Stone), 1);
  assert.ok(getMeleeAttackDamage(BlockId.IronSword) > getMeleeAttackDamage(null));

  // Durability wear decrements and breaks tool at 0
  const toolSlot = createItemSlot(BlockId.WoodPickaxe, 1);
  toolSlot.durability = 2;
  const step1 = damageToolInSlot([toolSlot, null], 0, 1);
  assert.equal(step1.broke, false);
  assert.equal(step1.nextSlots[0]?.durability, 1);

  const step2 = damageToolInSlot(step1.nextSlots, 0, 1);
  assert.equal(step2.broke, true);
  assert.equal(step2.nextSlots[0], null);
});

test('Furnace smelts Raw Iron into Iron Ingot and Cobblestone into Stone using Coal fuel', () => {
  const f = createInitialFurnaceState();
  f.input = { id: BlockId.RawIron, count: 2 };
  f.fuel = { id: BlockId.Coal, count: 1 };

  let smeltedCount = 0;
  for (let i = 0; i < 100; i++) {
    const r = stepFurnace(f, 0.2);
    if (r.smelted) smeltedCount++;
  }

  assert.equal(smeltedCount, 2, `Expected 2 iron smelts over 20s (duration ${SMELT_DURATION_SEC}s)`);
  assert.equal(f.input, null);
  assert.equal(f.output?.id, BlockId.IronIngot);
  assert.equal(f.output?.count, 2);
  assert.ok(f.burnTime > 0, 'Coal should still have remaining burn time');

  // Switch input to Cobblestone -> Smooth Stone
  f.output = null;
  f.input = { id: BlockId.Cobblestone, count: 1 };
  for (let i = 0; i < 55; i++) stepFurnace(f, 0.2);
  const stoneOut = (f as { output: { id: BlockId; count: number } | null }).output;
  assert.equal(stoneOut?.id, BlockId.Stone);
  assert.equal(stoneOut?.count, 1);
});

test('Redstone BFS propagates power 15 blocks, lights Redstone Lamps, and ignites TNT via Lever & Pressure Plate', () => {
  const world = new VoxelWorld('redstone-bfs-test');
  world.ensureChunksAround(0, 0, 2);

  // Build flat floor at y = 30 from x = 0..20
  for (let x = 0; x <= 20; x++) {
    world.setBlock(x, 30, 5, BlockId.Stone);
    world.setBlock(x, 31, 5, BlockId.Air);
  }

  // Lever at x=0, Dust line x=1..16 (16 blocks long)
  world.setBlock(0, 31, 5, BlockId.Lever);
  for (let x = 1; x <= 16; x++) {
    world.setBlock(x, 31, 5, BlockId.RedstoneDust);
  }
  // Redstone Lamp next to dust at x=5, TNT next to dust at x=14
  world.setBlock(5, 31, 6, BlockId.RedstoneLamp);
  world.setBlock(14, 31, 6, BlockId.TNT);

  const leverStates = new Map<string, boolean>([[blockKey(0, 31, 5), true]]);
  const plateStates = new Map<string, boolean>();

  const resOn = recomputeRedstoneNetwork(world, leverStates, plateStates, world.trackedRedstoneBlocks);
  assert.equal(resOn.powerMap.get(blockKey(0, 31, 5)), MAX_REDSTONE_POWER);
  assert.equal(resOn.powerMap.get(blockKey(14, 31, 5)), 1);
  assert.equal(resOn.powerMap.get(blockKey(15, 31, 5)) ?? 0, 0, 'Signal must drop to 0 past 15 blocks');
  assert.equal(world.getBlockInt(5, 31, 6), BlockId.RedstoneLampLit);
  assert.deepEqual(resOn.ignitedTnts, [[14, 31, 6]]);

  // Flip lever OFF -> lamp turns back OFF
  leverStates.set(blockKey(0, 31, 5), false);
  recomputeRedstoneNetwork(world, leverStates, plateStates, world.trackedRedstoneBlocks);
  assert.equal(world.getBlockInt(5, 31, 6), BlockId.RedstoneLamp);

  // Pressure Plate placed next to lamp powers it ON when stepped on
  world.setBlock(5, 30, 7, BlockId.Stone);
  world.setBlock(5, 31, 7, BlockId.PressurePlate);
  plateStates.set(blockKey(5, 31, 7), true);
  recomputeRedstoneNetwork(world, leverStates, plateStates, world.trackedRedstoneBlocks);
  assert.equal(world.getBlockInt(5, 31, 6), BlockId.RedstoneLampLit);
});

test('Mobs: Zombie chases, attacks, takes knockback/flash, burns in sunlight; Pig avoids cliffs & drops porkchop', () => {
  const world = new VoxelWorld('mobs-ai-test');
  world.ensureChunksAround(0, 0, 2);

  // Flat stone arena at y = 35
  for (let x = -8; x <= 8; x++) {
    for (let z = -8; z <= 8; z++) {
      world.setBlock(x, 35, z, BlockId.Stone);
      world.setBlock(x, 36, z, BlockId.Air);
      world.setBlock(x, 37, z, BlockId.Air);
      world.setBlock(x, 38, z, BlockId.Air);
    }
  }

  const player = createInitialPlayerState(world);
  player.x = 0.5;
  player.y = 36.01;
  player.z = 0.5;

  const pool = createMobPool();
  const events = createMobStepEvents();
  const zombie = spawnMobInPool(pool, 'zombie', 5.5, 36.01, 0.5)!;
  const startDist = Math.abs(zombie.x - player.x);

  // Step during daytime (timeOfDay = 0.35): zombie chases player AND catches fire under open sky!
  for (let i = 0; i < 45; i++) {
    stepMobs(pool, world, player, 0.35, 0.04, 'survival', events);
  }
  assert.ok(Math.abs(zombie.x - player.x) < startDist - 1.2, 'Zombie should chase player');
  assert.equal(zombie.onFire, true, 'Exposed Zombie must burst into flames in direct sunlight');

  // Raycast & attack zombie with Iron Sword -> flashes red, gets knockback, dies on repeated hits
  const ray = raycastMobs(pool, zombie.x - 2, zombie.y + 1, zombie.z, 1, 0, 0, 4.5);
  assert.equal(ray?.mob, zombie);
  const hit1 = attackMob(zombie, getMeleeAttackDamage(BlockId.IronSword), 1, 0);
  assert.equal(hit1.killed, false);
  assert.equal(zombie.hurtFlash, 1.0);
  assert.ok(zombie.vx > 5, 'Attacked mob should receive knockback velocity');

  // Passive Pig cliff-avoidance on narrow 1-block pillar
  const pillarPool = createMobPool();
  world.setBlock(0, 46, 0, BlockId.Grass);
  const pig = spawnMobInPool(pillarPool, 'pig', 0.5, 47.001, 0.5)!;
  pig.onGround = true;
  pig.moveDirX = 1;
  pig.moveDirZ = 0;
  pig.aiTimer = 5;
  for (let i = 0; i < 25; i++) {
    stepMobs(pillarPool, world, player, 0.35, 0.03, 'survival', events);
  }
  assert.ok(pig.y >= 46.9, `Pig should avoid walking off cliff edge, y=${pig.y}`);

  // Slaying Pig drops Raw Porkchop
  const slay = attackMob(pig, 20, 1, 0);
  assert.equal(slay.killed, true);
  assert.equal(slay.drop?.id, BlockId.RawPorkchop);
});

test('applyClampedMouseLook strictly clamps pitch to ±Math.PI/2.05 and rejects movementY outliers > 100px', () => {
  const out = { yaw: 0, pitch: 0 };

  // Normal vertical movement updates pitch cleanly
  applyClampedMouseLook(0, 0, 10, -40, 0.003, out);
  assert.ok(out.pitch > 0.1 && out.pitch < MAX_PITCH_ANGLE);
  assert.ok(out.yaw < 0);

  // Extreme single-frame movementY outlier (> 100px) must be rejected so camera never snaps to sky/ground
  const prevPitch = 0.25;
  applyClampedMouseLook(1.0, prevPitch, 5, 450, 0.003, out);
  assert.equal(out.pitch, prevPitch, 'Outlier movementY > 100px must not alter pitch');
  applyClampedMouseLook(1.0, prevPitch, 5, -260, 0.003, out);
  assert.equal(out.pitch, prevPitch, 'Negative outlier movementY < -100px must not alter pitch');

  // Repeated valid look-up / look-down strictly clamps within [-MAX_PITCH_ANGLE, +MAX_PITCH_ANGLE]
  let pitch = 0;
  for (let i = 0; i < 40; i++) {
    applyClampedMouseLook(0, pitch, 0, -90, 0.01, out);
    pitch = out.pitch;
  }
  assert.equal(pitch, MAX_PITCH_ANGLE);

  for (let i = 0; i < 80; i++) {
    applyClampedMouseLook(0, pitch, 0, 90, 0.01, out);
    pitch = out.pitch;
  }
  assert.equal(pitch, -MAX_PITCH_ANGLE);
});

test('settings persistence sanitizes bounds and round-trips through localStorage', () => {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };

  const sanitized = sanitizeSettings({
    renderDistance: 99,
    fov: 15,
    mouseSensitivity: 9.5,
    volume: -1,
    musicVolume: 2.5,
    graphicsQuality: 'fast',
  });
  assert.equal(sanitized.renderDistance, 12);
  assert.equal(sanitized.fov, 60);
  assert.equal(sanitized.mouseSensitivity, 3.0);
  assert.equal(sanitized.volume, 0);
  assert.equal(sanitized.musicVolume, 1);
  assert.equal(sanitized.graphicsQuality, 'fast');

  savePersistedSettings(sanitized, mockStorage);
  const loaded = loadPersistedSettings(mockStorage);
  assert.deepEqual(loaded, sanitized);
});

test('procedural village spawns wooden huts, cobblestone foundations, and peaceful Villager AI', () => {
  const world = new VoxelWorld('meadow-valley-42');
  const vc = world.getPrimaryVillageCenter();
  world.ensureChunksAround(Math.floor(vc.x / 16), Math.floor(vc.z / 16), 2);

  assert.equal(world.isNearVillage(vc.x, vc.z, 18), true);
  assert.equal(world.isNearVillage(0, 0, 12), false);

  let plankCount = 0;
  let cobbleCount = 0;
  let gravelCount = 0;
  let lanternCount = 0;

  for (let x = vc.x - 16; x <= vc.x + 16; x++) {
    for (let z = vc.z - 16; z <= vc.z + 16; z++) {
      for (let y = 16; y <= 46; y++) {
        const b = world.getBlockInt(x, y, z);
        if (b === BlockId.OakPlanks) plankCount++;
        else if (b === BlockId.Cobblestone) cobbleCount++;
        else if (b === BlockId.Gravel) gravelCount++;
        else if (b === BlockId.Glowstone || b === BlockId.Torch) lanternCount++;
      }
    }
  }

  assert.ok(plankCount > 40, `Expected wooden village huts (planks=${plankCount})`);
  assert.ok(cobbleCount > 30, `Expected village cobblestone foundations/well (cobble=${cobbleCount})`);
  assert.ok(gravelCount > 20, `Expected village gravel paths (gravel=${gravelCount})`);
  assert.ok(lanternCount > 0, 'Expected village lanterns/torches');

  // Villager mob stays non-hostile and never hurts player
  const pool = createMobPool();
  const events = createMobStepEvents();
  const player = createInitialPlayerState(world);
  const vy = world.findSurfaceY(vc.x + 0.5, vc.z + 0.5);
  player.x = vc.x + 1.5;
  player.y = vy + 0.05;
  player.z = vc.z + 0.5;
  const startHp = player.health;

  const villager = spawnMobInPool(pool, 'villager', vc.x + 0.5, vy + 0.05, vc.z + 0.5)!;
  assert.equal(villager.kind, 'villager');
  for (let i = 0; i < 30; i++) {
    stepMobs(pool, world, player, 0.35, 0.03, 'survival', events);
  }
  assert.equal(player.health, startHp, 'Villager must never attack the player');
});

test('multi-tiered Advancements span Bronze, Silver, Gold, and Diamond tiers with required IDs', () => {
  const tiers = new Set(ADVANCEMENTS.map((a) => a.tier));
  assert.deepEqual(
    Array.from(tiers).sort(),
    ['bronze', 'diamond', 'gold', 'silver'],
  );
  for (const id of [
    'taking_inventory',
    'getting_wood',
    'benchmarking',
    'time_to_mine',
    'monster_hunter',
    'diamonds',
    'into_the_deep',
    'redstone_engineer',
    'villager_friend',
  ]) {
    const found = ADVANCEMENTS.find((a) => a.id === id);
    assert.ok(found, `Missing advancement ${id}`);
    assert.ok(ADVANCEMENT_TIER_META[found.tier].label.length > 0);
  }
});

test('realistic sky/torch lighting keeps enclosed roofs dark, propagates torchlight 10-14 blocks, and gates hostile spawns', () => {
  const world = new VoxelWorld('lighting-room-test');
  world.ensureChunksAround(0, 0, 1);

  // Build a completely enclosed 9x5x9 cobblestone room at y=40..44 (floor y=40, interior y=41..43, roof y=44)
  for (let x = 2; x <= 10; x++) {
    for (let z = 2; z <= 10; z++) {
      for (let y = 40; y <= 44; y++) {
        const isShell = x === 2 || x === 10 || z === 2 || z === 10 || y === 40 || y === 44;
        world.setBlock(x, y, z, isShell ? BlockId.Cobblestone : BlockId.Air);
      }
    }
  }

  // Open sky above roof gets full sky light 15
  const skyAbove = sampleLightAt(world, 6, 46, 6);
  assert.equal(skyAbove.sky, 15, 'Open sky above roof should receive full sunlight');

  // Inside the enclosed room, sky light MUST be 0 (no sunlight leaks through solid roof)
  const insideDark = sampleLightAt(world, 6, 41, 6);
  assert.equal(insideDark.sky, 0, 'Solid roof must completely block sunlight inside room');
  assert.equal(insideDark.block, 0, 'Unlit interior must have 0 block light');
  assert.equal(
    isDarkEnoughForHostileMob(world, 6, 41, 6, 1.0),
    true,
    'Dark unlit enclosed room must allow hostile Zombie spawns even during daytime',
  );

  // Place a Torch inside at (4, 41, 6) -> warm light=14 at source, attenuates across room
  world.setBlock(4, 41, 6, BlockId.Torch, true, 'floor');
  const atTorch = sampleLightAt(world, 4, 41, 6);
  const fourAway = sampleLightAt(world, 8, 41, 6);
  assert.equal(atTorch.block, 14, 'Torch should emit level 14 block light');
  assert.equal(fourAway.block, 10, 'Torch light should attenuate by 1 per block (14 - 4 = 10)');
  assert.equal(
    isDarkEnoughForHostileMob(world, 6, 41, 6, 0.13),
    false,
    'Torch-lit interior must prevent hostile Zombie spawns even at night',
  );
});

test('Wooden Door occupies 2 blocks, blocks closed / opens walkable, and breaks both halves together', () => {
  const world = new VoxelWorld('door-test');
  world.ensureChunksAround(0, 0, 1);

  for (let x = 2; x <= 6; x++) {
    for (let z = 2; z <= 6; z++) {
      world.setBlock(x, 38, z, BlockId.Stone);
      world.setBlock(x, 39, z, BlockId.Air);
      world.setBlock(x, 40, z, BlockId.Air);
      world.setBlock(x, 41, z, BlockId.Air);
    }
  }

  const placed = world.placeWoodenDoor(4, 39, 4, 0, true);
  assert.equal(placed, true);
  assert.equal(world.getBlockInt(4, 39, 4), BlockId.WoodenDoor);
  assert.equal(world.getBlockInt(4, 40, 4), BlockId.WoodenDoorTop);
  assert.equal(world.isDoorOpen(4, 39, 4), false);
  assert.equal(world.isSolidInt(4, 39, 4), true, 'Closed door bottom must block movement');
  assert.equal(world.isSolidInt(4, 40, 4), true, 'Closed door top must block movement');

  // Toggle via upper half opens both halves
  const toggled = world.toggleDoor(4, 40, 4);
  assert.equal(toggled?.open, true);
  assert.equal(world.isDoorOpen(4, 39, 4), true);
  assert.equal(world.isSolidInt(4, 39, 4), false, 'Open door bottom must be walkable');
  assert.equal(world.isSolidInt(4, 40, 4), false, 'Open door top must be walkable');

  // Breaking upper half clears both halves
  assert.equal(world.breakWoodenDoor(4, 40, 4, true), true);
  assert.equal(world.getBlockInt(4, 39, 4), BlockId.Air);
  assert.equal(world.getBlockInt(4, 40, 4), BlockId.Air);
});

test('Stairs & Slabs support smooth auto-step-up without jumping, and Fences enforce 1.5-block barrier', () => {
  const world = new VoxelWorld('arch-physics-test');
  world.ensureChunksAround(0, 0, 1);

  for (let z = 0; z <= 10; z++) {
    for (let x = 2; x <= 6; x++) {
      world.setBlock(x, 38, z, BlockId.Stone);
      world.setBlock(x, 39, z, BlockId.Air);
      world.setBlock(x, 40, z, BlockId.Air);
      world.setBlock(x, 41, z, BlockId.Air);
      world.setBlock(x, 42, z, BlockId.Air);
    }
  }

  // Place Oak Slab at (4, 39, 5), Oak Stairs ascending -Z at (4, 39, 4), and upper deck at z=0..3
  world.setBlock(4, 39, 5, BlockId.OakSlab);
  world.setBlockState(4, 39, 4, 0); // ascends toward -Z
  world.setBlock(4, 39, 4, BlockId.OakStairs);
  for (let z = 0; z <= 3; z++) {
    world.setBlock(4, 39, z, BlockId.OakPlanks);
  }

  const player = createInitialPlayerState(world);
  player.x = 4.5;
  player.y = 39.001;
  player.z = 6.5;
  player.yaw = 0; // facing -Z
  player.onGround = true;

  // Walk straight forward WITHOUT pressing jump (35 ticks ~= 3.5 blocks -> lands on upper deck at z~3)
  for (let i = 0; i < 38; i++) {
    stepPlayerPhysics(player, { ...IDLE_INPUT, forward: true }, world, 0.025, 'survival');
  }
  assert.ok(player.y >= 39.95, `Player should auto-step smoothly up slab & stairs without jumping (y=${player.y})`);
  assert.ok(player.z < 4.0, `Player should advance onto upper landing deck (z=${player.z})`);

  // Fence barrier has 1.5 block collision height and blocks jumping over it
  world.setBlock(4, 40, 2, BlockId.OakFence);
  assert.equal(world.getBlockCollisionHeight(4, 40, 2), 1.5);
  player.x = 4.5;
  player.y = 40.001;
  player.z = 3.6;
  player.vx = 0;
  player.vy = 0;
  player.vz = 0;
  player.onGround = true;
  for (let i = 0; i < 40; i++) {
    stepPlayerPhysics(
      player,
      { ...IDLE_INPUT, forward: true, jumpHeld: true, jumpJustPressed: i === 0 },
      world,
      0.025,
      'survival',
    );
  }
  assert.ok(player.z >= 3.25, `1.5-block Fence must block player even when jumping (z=${player.z})`);
});

test('Shears craft from 2 Iron Ingots, shear Sheep for 1-3 Wool with grass regrowth, and cut Leaves fast', () => {
  const iron = { id: BlockId.IronIngot, count: 1 };
  const shearsMatch = matchCraftingRecipe([null, iron, iron, null], 2);
  assert.equal(shearsMatch?.id, 'shears');
  assert.equal(shearsMatch?.output.id, BlockId.Shears);

  assert.equal(getMiningSpeedMultiplier(BlockId.Shears, BlockId.OakLeaves), 15);
  assert.equal(getMiningSpeedMultiplier(BlockId.Shears, BlockId.Wool), 5);

  const world = new VoxelWorld('sheep-shear-test');
  world.ensureChunksAround(0, 0, 1);
  for (let x = 2; x <= 6; x++) {
    for (let z = 2; z <= 6; z++) {
      world.setBlock(x, 38, z, BlockId.Grass);
      world.setBlock(x, 39, z, BlockId.Air);
      world.setBlock(x, 40, z, BlockId.Air);
    }
  }

  const pool = createMobPool();
  const sheep = spawnMobInPool(pool, 'sheep', 4.5, 39.01, 4.5)!;
  assert.equal(sheep.sheared, false);

  const woolYield = shearSheep(sheep, () => 0.5); // 1 + floor(0.5 * 3) = 2
  assert.equal(woolYield, 2);
  assert.equal(sheep.sheared, true);
  assert.equal(shearSheep(sheep), 0, 'Already-sheared sheep yields 0 wool');

  // Stepping on Grass regrows wool over time
  const player = createInitialPlayerState(world);
  player.x = 20;
  player.z = 20;
  sheep.woolRegrowTimer = 0.05;
  stepMobs(pool, world, player, 0.35, 0.1, 'survival', createMobStepEvents());
  assert.equal(sheep.sheared, false, 'Sheared sheep grazing on Grass should regrow wool');
});

test('mobile touch detector, portrait orientation check, and D-pad vector math work deterministically', () => {
  assert.equal(
    detectMobileTouchDevice({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)', maxTouchPoints: 5 }),
    true,
  );
  assert.equal(
    detectMobileTouchDevice({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', maxTouchPoints: 0 }),
    false,
  );
  assert.equal(
    detectMobileTouchDevice({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', search: '?touch=1' }),
    true,
  );
  assert.equal(isPortraitOrientation(390, 844), true);
  assert.equal(isPortraitOrientation(844, 390), false);

  // Pushing D-pad upward (-dy) maps to forward (+z)
  const fwd = computeDpadInput(0, -50, 50);
  assert.ok(fwd.z > 0.95 && Math.abs(fwd.x) < 0.01);
  // Center inside deadzone returns zero movement
  const dead = computeDpadInput(4, -3, 50);
  assert.deepEqual(dead, { x: 0, z: 0 });
});

test('Adaptive Double Doors mirror hinges and swing outward symmetrically with collision toggle', () => {
  const world = new VoxelWorld('double-door-test');
  world.ensureChunksAround(0, 0, 1);
  for (let x = 2; x <= 6; x++) {
    world.setBlock(x, 38, 4, BlockId.OakPlanks);
    world.setBlock(x, 39, 4, BlockId.Air);
    world.setBlock(x, 40, 4, BlockId.Air);
  }

  // Place two doors side by side along X facing +Z (edge 0)
  assert.equal(world.placeWoodenDoor(3, 39, 4, 0), true);
  assert.equal(world.placeWoodenDoor(4, 39, 4, 0), true);

  const leftState = world.getBlockState(3, 39, 4);
  const rightState = world.getBlockState(4, 39, 4);
  assert.equal(getDoorHinge(leftState), 0, 'Left door should hinge on min-X outer jamb');
  assert.equal(getDoorHinge(rightState), 1, 'Right door should automatically mirror hinge to max-X outer jamb');

  // Both closed -> both align to edge 0 (+Z) and block movement
  assert.equal(getDoorEffectiveEdge(leftState), 0);
  assert.equal(getDoorEffectiveEdge(rightState), 0);
  assert.equal(world.isSolidInt(3, 39, 4), true);
  assert.equal(world.isSolidInt(4, 39, 4), true);

  // Open both -> left swings to edge 3 (-X), right swings to edge 2 (+X), both become passable
  assert.equal(world.toggleDoor(3, 39, 4).open, true);
  assert.equal(world.toggleDoor(4, 39, 4).open, true);
  assert.equal(getDoorEffectiveEdge(world.getBlockState(3, 39, 4)), 3);
  assert.equal(getDoorEffectiveEdge(world.getBlockState(4, 39, 4)), 2);
  assert.equal(world.isSolidInt(3, 39, 4), false);
  assert.equal(world.isSolidInt(4, 39, 4), false);
});

test('Orientable Stairs support upside-down placement and automatic Inner & Outer L-corners', () => {
  const world = new VoxelWorld('corner-stairs-test');
  world.ensureChunksAround(0, 0, 1);
  for (let x = 1; x <= 8; x++) {
    for (let z = 1; z <= 8; z++) {
      world.setBlock(x, 38, z, BlockId.Stone);
      world.setBlock(x, 39, z, BlockId.Air);
    }
  }

  // Straight stair facing North (0 = -Z) -> NW + NE quadrants
  world.setBlockState(3, 39, 4, 0);
  world.setBlock(3, 39, 4, BlockId.OakStairs);
  const straight = computeStairShape(world, 3, 39, 4);
  assert.equal(straight.shape, 'straight');
  assert.equal(straight.upsideDown, false);
  assert.deepEqual(straight.quadrants, [true, true, false, false]);

  // Place perpendicular stair in FRONT (z-1 = 3) facing East (3 = +X) -> turns (3,39,4) into Outer Right corner (1 quadrant: NE)
  world.setBlockState(3, 39, 3, 3);
  world.setBlock(3, 39, 3, BlockId.OakStairs);
  const outer = computeStairShape(world, 3, 39, 4);
  assert.equal(outer.shape, 'outer_right');
  assert.deepEqual(outer.quadrants, [false, true, false, false]);

  // Inner L-corner: stair at (6,39,4) facing North (0 = -Z) with perpendicular stair BEHIND at (6,39,5) facing East (3 = +X) -> 3 quadrants
  world.setBlockState(6, 39, 4, 0);
  world.setBlock(6, 39, 4, BlockId.OakStairs);
  world.setBlockState(6, 39, 5, 3);
  world.setBlock(6, 39, 5, BlockId.OakStairs);
  const inner = computeStairShape(world, 6, 39, 4);
  assert.equal(inner.shape, 'inner_right');
  assert.deepEqual(inner.quadrants, [true, true, false, true]);

  // Upside-down stair (bit 2 = 4) at (6, 40, 2)
  world.setBlockState(6, 40, 2, 1 | 4);
  world.setBlock(6, 40, 2, BlockId.StoneStairs);
  const inv = computeStairShape(world, 6, 40, 2);
  assert.equal(inv.upsideDown, true);
  assert.equal(inv.facing, 1);
});

test('2-block Red Bed, night/sunset sleep helper, Bookshelf & Colored Carpet recipes work cleanly', () => {
  const world = new VoxelWorld('bed-home-test');
  world.ensureChunksAround(0, 0, 1);
  for (let x = 2; x <= 6; x++) {
    for (let z = 2; z <= 6; z++) {
      world.setBlock(x, 38, z, BlockId.OakPlanks);
      world.setBlock(x, 39, z, BlockId.Air);
    }
  }

  // Place 2-block Red Bed facing North (0 -> head at z-1)
  assert.equal(world.placeBed(4, 39, 5, 0), true);
  assert.equal(world.getBlockInt(4, 39, 5), BlockId.RedBed);
  assert.equal(world.getBlockInt(4, 39, 4), BlockId.RedBedHead);
  assert.equal(world.getBlockCollisionHeight(4, 39, 5), 0.5625);

  // Breaking the head half removes both halves cleanly
  assert.equal(world.breakBed(4, 39, 4), true);
  assert.equal(world.getBlockInt(4, 39, 5), BlockId.Air);
  assert.equal(world.getBlockInt(4, 39, 4), BlockId.Air);

  // Night & sunset sleep check
  assert.equal(isNightOrSunset(0.25), false, 'Midday should not allow sleeping');
  assert.equal(isNightOrSunset(0.5), true, 'Sunset should allow sleeping');
  assert.equal(isNightOrSunset(0.75), true, 'Midnight should allow sleeping');

  // Crafting recipes for Bed, Bookshelf, Colored Wool, and Colored Carpets
  const planks = { id: BlockId.OakPlanks, count: 1 };
  const stick = { id: BlockId.Stick, count: 1 };
  const redWool = { id: BlockId.RedWool, count: 1 };
  assert.equal(
    matchCraftingRecipe([planks, planks, planks, stick, stick, stick, planks, planks, planks], 3)?.output.id,
    BlockId.Bookshelf,
  );
  assert.equal(
    matchCraftingRecipe([redWool, redWool, redWool, planks, planks, planks, null, null, null], 3)?.output.id,
    BlockId.RedBed,
  );
  assert.equal(matchCraftingRecipe([redWool, redWool, null, null], 2)?.output.id, BlockId.RedCarpet);
  assert.equal(matchCraftingRecipe([redWool, redWool, null, null], 2)?.output.count, 3);
  assert.equal(
    matchCraftingRecipe([{ id: BlockId.Wool, count: 1 }, { id: BlockId.Coal, count: 1 }, null, null], 2)?.output.id,
    BlockId.BlackWool,
  );

  // Carpets have authentic 1/16th block height
  world.setBlock(4, 39, 4, BlockId.RedCarpet);
  assert.equal(world.getBlockCollisionHeight(4, 39, 4), 0.0625);
});

test('Adaptive Double Chest pairs into 54-slot shared storage and unpairs cleanly on break; fast chunk light stays snappy', () => {
  const world = new VoxelWorld('double-chest-test');
  world.ensureChunksAround(0, 0, 1);
  for (let x = 2; x <= 6; x++) {
    world.setBlock(x, 38, 4, BlockId.OakPlanks);
    world.setBlock(x, 39, 4, BlockId.Air);
  }

  // Single chest has 27 slots
  assert.equal(world.placeChest(3, 39, 4, 0), true);
  assert.equal(world.getDoubleChestPartner(3, 39, 4), null);
  assert.equal(world.getCombinedChestInventory(3, 39, 4).slots.length, 27);

  // Placing adjacent chest at (4, 39, 4) automatically pairs into a 54-slot Double Chest
  assert.equal(world.placeChest(4, 39, 4, 0), true);
  assert.deepEqual(world.getDoubleChestPartner(3, 39, 4), [4, 39, 4]);
  assert.deepEqual(world.getDoubleChestPartner(4, 39, 4), [3, 39, 4]);

  const combined = world.getCombinedChestInventory(4, 39, 4);
  assert.equal(combined.isDouble, true);
  assert.equal(combined.slots.length, 54);

  // Storing an item in slot 40 (right chest half) is visible from opening EITHER half
  const updated = combined.slots.slice();
  updated[40] = createItemSlot(BlockId.Diamond, 5);
  world.setCombinedChestInventory(3, 39, 4, updated);
  assert.equal(world.getCombinedChestInventory(4, 39, 4).slots[40]?.id, BlockId.Diamond);
  assert.equal(world.getCombinedChestInventory(4, 39, 4).slots[40]?.count, 5);

  // Breaking left half cleanly reverts right half back to a 27-slot single chest keeping its items!
  assert.equal(world.breakChest(3, 39, 4), true);
  assert.equal(world.getDoubleChestPartner(4, 39, 4), null);
  const remaining = world.getCombinedChestInventory(4, 39, 4);
  assert.equal(remaining.isDouble, false);
  assert.equal(remaining.slots.length, 27);
  assert.equal(remaining.slots[40 - 27]?.id, BlockId.Diamond);

  // Fast chunk light grid with direct Uint8Array access computes cleanly & rapidly
  world.setBlock(5, 39, 4, BlockId.Torch);
  const t0 = performance.now();
  const grid = computeChunkLightGrid(world, 0, 0);
  const elapsedMs = performance.now() - t0;
  assert.ok(grid.blockLight.length > 0 && elapsedMs < 40, `Fast chunk lighting should run rapidly (${elapsedMs.toFixed(2)}ms)`);
});

test('Inventory actions place held items into empty slots on left-click, place 1 on right-click, and drop outside to 3D world', () => {
  const slots = Array.from({ length: 36 }, () => null as ReturnType<typeof createItemSlot> | null);
  slots[0] = createItemSlot(BlockId.OakPlanks, 16);
  slots[1] = createItemSlot(BlockId.Torch, 4);

  // 1. Left-click occupied slot 0 picks up the entire stack into cursor
  const pick = applySlotLeftClick(slots, 0, null);
  assert.equal(pick.changed, true);
  assert.equal(pick.nextSlots[0], null);
  assert.equal(pick.nextCursor?.id, BlockId.OakPlanks);
  assert.equal(pick.nextCursor?.count, 16);

  // 2. Right-click empty slot 9 places exactly 1 item and decrements held count to 15
  const placeOne = applySlotRightClick(pick.nextSlots, 9, pick.nextCursor);
  assert.equal(placeOne.changed, true);
  assert.equal(placeOne.nextSlots[9]?.id, BlockId.OakPlanks);
  assert.equal(placeOne.nextSlots[9]?.count, 1);
  assert.equal(placeOne.nextCursor?.count, 15);

  // 3. Left-click empty slot 10 immediately transfers remaining 15 items and clears cursor
  const placeAll = applySlotLeftClick(placeOne.nextSlots, 10, placeOne.nextCursor);
  assert.equal(placeAll.changed, true);
  assert.equal(placeAll.nextSlots[10]?.id, BlockId.OakPlanks);
  assert.equal(placeAll.nextSlots[10]?.count, 15);
  assert.equal(placeAll.nextCursor, null);

  // 4. Right-click occupied slot 1 splits stack (ceil(4/2)=2), then click outside drops held stack to 3D world
  const split = applySlotRightClick(placeAll.nextSlots, 1, null);
  assert.equal(split.nextSlots[1]?.count, 2);
  assert.equal(split.nextCursor?.count, 2);

  const dropOneOutside = applyOutsideInventoryDrop(split.nextCursor, 2);
  assert.equal(dropOneOutside.dropped?.count, 1);
  assert.equal(dropOneOutside.nextCursor?.count, 1);

  const dropRestOutside = applyOutsideInventoryDrop(dropOneOutside.nextCursor, 0);
  assert.equal(dropRestOutside.dropped?.id, BlockId.Torch);
  assert.equal(dropRestOutside.dropped?.count, 1);
  assert.equal(dropRestOutside.nextCursor, null);
});

test('Closing a door while standing in the doorframe nudges player strictly horizontally and NEVER teleports onto the roof', () => {
  const world = new VoxelWorld('door-anti-ejection-test');
  world.ensureChunksAround(0, 0, 1);

  // Build enclosed house wall + doorframe + solid roof at y=41 over the doorway at (4, 39..40, 4)
  for (let x = 2; x <= 6; x++) {
    for (let z = 1; z <= 7; z++) {
      world.setBlock(x, 38, z, BlockId.OakPlanks); // Solid floor
      world.setBlock(x, 39, z, BlockId.Air);
      world.setBlock(x, 40, z, BlockId.Air);
      world.setBlock(x, 41, z, BlockId.OakPlanks); // Solid roof directly above!
      world.setBlock(x, 42, z, BlockId.Air);
      world.setBlock(x, 43, z, BlockId.Air);
    }
  }
  // Wall flanking the doorway at z = 4
  for (const wx of [2, 3, 5, 6]) {
    world.setBlock(wx, 39, 4, BlockId.Cobblestone);
    world.setBlock(wx, 40, 4, BlockId.Cobblestone);
  }

  // Place door at (4, 39, 4) along +Z edge (edge 0: z in [4.8125, 5.0]) and open it
  assert.equal(world.placeWoodenDoor(4, 39, 4, 0), true);
  assert.equal(world.toggleDoor(4, 39, 4).open, true);

  // Case A: Player stands directly on the door threshold (z = 4.91), facing North (-Z, yaw = 0)
  const player = createInitialPlayerState(world);
  player.x = 4.5;
  player.y = 39.001;
  player.z = 4.91;
  player.vx = 0;
  player.vy = 0;
  player.vz = 0;
  player.yaw = 0;
  player.onGround = true;

  // Slam door closed while player overlaps threshold
  assert.equal(world.toggleDoor(4, 39, 4).open, false);
  const nudged = resolveDoorPlayerOverlap(world, 4, 39, 4, player);
  assert.equal(nudged, true, 'Closing door overlapping player should horizontally nudge player out');
  assert.equal(player.y, 39.001, 'Door depenetration must NEVER alter player Y position');
  assert.equal(collidesWithWorld(world, player.x, player.y, player.z), false, 'Nudged position must be collision-free');

  // Step physics for 40 frames — player must remain cleanly on floor y=39, NEVER launched to roof y=42!
  for (let i = 0; i < 40; i++) {
    stepPlayerPhysics(player, IDLE_INPUT, world, 0.025, 'survival');
  }
  assert.ok(
    Math.abs(player.y - 39.0) < 0.05,
    `Player must stay on ground floor after closing door (got y=${player.y}, expected ~39.0)`,
  );

  // Case B: Even if a door closes directly on the player without calling resolveDoorPlayerOverlap explicitly,
  // stepPlayerPhysics safety net resolves horizontally without ever pushing Y upward onto the roof!
  player.x = 4.5;
  player.y = 39.001;
  player.z = 4.86; // overlapping closed door slab [4.8125..5.0]
  player.vx = 0;
  player.vy = -1.0;
  player.vz = 0;
  for (let i = 0; i < 30; i++) {
    stepPlayerPhysics(player, IDLE_INPUT, world, 0.025, 'survival');
  }
  assert.ok(
    Math.abs(player.y - 39.0) < 0.05,
    `stepPlayerPhysics must NEVER teleport embedded player onto roof (got y=${player.y})`,
  );
  assert.equal(collidesWithWorld(world, player.x, player.y, player.z), false);
});

test('Hold-to-Jump continuously re-triggers jumps and Sprint-Jump boosts horizontal momentum', () => {
  const world = new VoxelWorld('jump-sprint-test');
  world.ensureChunksAround(0, 0, 1);

  for (let x = 0; x <= 20; x++) {
    for (let z = 2; z <= 6; z++) {
      world.setBlock(x, 38, z, BlockId.Stone);
      for (let y = 39; y <= 44; y++) {
        world.setBlock(x, y, z, BlockId.Air);
      }
    }
  }

  // 1. Continuous Hold-to-Jump (only jumpHeld = true, jumpJustPressed = false after first frame)
  const hopper = createInitialPlayerState(world);
  hopper.x = 4.5;
  hopper.y = 39.001;
  hopper.z = 4.5;
  hopper.onGround = true;

  let jumpCount = 0;
  const ev = createPhysicsEvents();
  for (let i = 0; i < 80; i++) {
    stepPlayerPhysics(hopper, { ...IDLE_INPUT, jumpHeld: true, jumpJustPressed: i === 0 }, world, 0.025, 'survival', ev);
    if (ev.jumped) jumpCount++;
  }
  assert.ok(jumpCount >= 2, `Holding Space continuously must trigger multiple consecutive jumps (got ${jumpCount})`);

  // 2. Sprint-Jump advances further than ground sprint over a jump arc
  const groundSprinter = createInitialPlayerState(world);
  groundSprinter.x = 18.5;
  groundSprinter.y = 39.001;
  groundSprinter.z = 4.5;
  groundSprinter.yaw = Math.PI / 2; // facing -X
  groundSprinter.onGround = true;

  const sprintJumper = createInitialPlayerState(world);
  sprintJumper.x = 18.5;
  sprintJumper.y = 39.001;
  sprintJumper.z = 4.5;
  sprintJumper.yaw = Math.PI / 2; // facing -X
  sprintJumper.onGround = true;

  for (let i = 0; i < 24; i++) {
    stepPlayerPhysics(groundSprinter, { ...IDLE_INPUT, forward: true, sprintHeld: true }, world, 0.025, 'survival');
    stepPlayerPhysics(
      sprintJumper,
      { ...IDLE_INPUT, forward: true, sprintHeld: true, jumpHeld: true, jumpJustPressed: i === 0 },
      world,
      0.025,
      'survival',
    );
  }
  assert.ok(
    sprintJumper.x < groundSprinter.x - 0.3,
    `Sprint-jumping should cover noticeably more distance than ground sprinting (jumper=${sprintJumper.x}, ground=${groundSprinter.x})`,
  );
});

test('Ladders attach to walls, support W/S climbing, Shift lock, and 3x3 H-shape crafting', () => {
  const stick = { id: BlockId.Stick, count: 1 };
  const ladderRecipe = matchCraftingRecipe(
    [stick, null, stick, stick, stick, stick, stick, null, stick],
    3,
  );
  assert.equal(ladderRecipe?.id, 'ladder');
  assert.equal(ladderRecipe?.output.id, BlockId.Ladder);
  assert.equal(ladderRecipe?.output.count, 3);

  const world = new VoxelWorld('ladder-physics-test');
  world.ensureChunksAround(0, 0, 1);

  for (let y = 38; y <= 46; y++) {
    for (let x = 2; x <= 6; x++) {
      for (let z = 2; z <= 6; z++) {
        world.setBlock(x, y, z, y === 38 ? BlockId.Stone : BlockId.Air);
      }
    }
  }
  // Vertical stone pillar at z=3, x=4; attach ladders on +Z face (normal = (0,0,1)) inside z=4
  for (let y = 39; y <= 44; y++) {
    world.setBlock(4, y, 3, BlockId.Stone);
    assert.equal(world.placeLadder(4, y, 4, 0, 0, 1), true);
  }
  // Reject floor/ceiling placement for Ladder
  assert.equal(world.placeLadder(5, 39, 4, 0, 1, 0), false);

  const player = createInitialPlayerState(world);
  player.x = 4.5;
  player.y = 39.001;
  player.z = 4.5;
  player.yaw = 0; // looking -Z into the ladder wall
  player.onGround = true;

  // Climb upward with W
  for (let i = 0; i < 30; i++) {
    stepPlayerPhysics(player, { ...IDLE_INPUT, forward: true }, world, 0.025, 'survival');
  }
  assert.equal(player.onLadder, true);
  assert.ok(player.y > 41.0, `Pressing W on ladder should climb upward (y=${player.y})`);

  // Shift holds stationary on ladder
  const yBeforeShift = player.y;
  for (let i = 0; i < 20; i++) {
    stepPlayerPhysics(player, { ...IDLE_INPUT, sneakHeld: true }, world, 0.025, 'survival');
  }
  assert.ok(
    Math.abs(player.y - yBeforeShift) < 0.05,
    `Holding Shift on ladder must lock player stationary (before=${yBeforeShift}, after=${player.y})`,
  );

  // Pressing S climbs down cleanly without fall damage
  const yBeforeDown = player.y;
  for (let i = 0; i < 20; i++) {
    stepPlayerPhysics(player, { ...IDLE_INPUT, backward: true }, world, 0.025, 'survival');
  }
  assert.ok(player.y < yBeforeDown - 0.8, `Pressing S on ladder should climb down (y=${player.y})`);
  assert.equal(player.health, 20);
});

test('Slabs distinguish Lower, Upper (with headroom), and Double-Slab merging', () => {
  const world = new VoxelWorld('slab-test');
  world.ensureChunksAround(0, 0, 1);

  for (let x = 2; x <= 6; x++) {
    for (let z = 2; z <= 6; z++) {
      world.setBlock(x, 38, z, BlockId.Stone);
      for (let y = 39; y <= 43; y++) world.setBlock(x, y, z, BlockId.Air);
    }
  }

  // Place Lower Slab (state=0) at (4, 39, 4) -> height 0.5
  assert.equal(world.placeSlab(4, 39, 4, BlockId.OakSlab, false), true);
  assert.equal(world.getBlockState(4, 39, 4), 0);
  assert.equal(world.getBlockCollisionHeight(4, 39, 4), 0.5);

  // Merge Upper half onto Lower Slab -> Double Slab (state=2, height=1.0)
  assert.equal(world.placeSlab(4, 39, 4, BlockId.OakSlab, true), true);
  assert.equal(world.getBlockState(4, 39, 4), 2);
  assert.equal(world.getBlockCollisionHeight(4, 39, 4), 1.0);

  // Place Upper Slab (state=1) at (5, 41, 4): occupies [41.5..42.0], leaving [39.0..41.5] = 2.5 blocks clear!
  assert.equal(world.placeSlab(5, 41, 4, BlockId.CobblestoneSlab, true), true);
  assert.equal(world.getBlockState(5, 41, 4), 1);
  assert.equal(collidesWithWorld(world, 5.5, 39.001, 4.5), false, 'Player (1.78 tall) should walk cleanly beneath Upper Slab at y=41.5');
});

test('Ice glides with low friction, Soul Sand sinks/slows, Cobweb cancels fall damage, and Flora placement rules hold', () => {
  const world = new VoxelWorld('biome-blocks-test');
  world.ensureChunksAround(0, 0, 1);

  for (let x = 0; x <= 14; x++) {
    for (let z = 0; z <= 12; z++) {
      world.setBlock(x, 38, z, BlockId.Stone);
      for (let y = 39; y <= 50; y++) world.setBlock(x, y, z, BlockId.Air);
    }
  }

  // 1. Ice gliding retains momentum after releasing forward key
  for (let x = 1; x <= 12; x++) world.setBlock(x, 38, 3, BlockId.Ice);
  const iceRunner = createInitialPlayerState(world);
  iceRunner.x = 2.5;
  iceRunner.y = 39.001;
  iceRunner.z = 3.5;
  iceRunner.yaw = -Math.PI / 2; // +X
  iceRunner.onGround = true;
  for (let i = 0; i < 20; i++) {
    stepPlayerPhysics(iceRunner, { ...IDLE_INPUT, forward: true }, world, 0.025, 'survival');
  }
  for (let i = 0; i < 8; i++) {
    stepPlayerPhysics(iceRunner, IDLE_INPUT, world, 0.025, 'survival');
  }
  assert.ok(iceRunner.vx > 0.8, `Player should keep gliding momentum on Ice after releasing input (vx=${iceRunner.vx})`);

  // 2. Soul Sand has 0.875 collision height (player sinks) and slows movement speed
  for (let x = 1; x <= 8; x++) world.setBlock(x, 38, 6, BlockId.SoulSand);
  assert.equal(world.getBlockCollisionHeight(4, 38, 6), 0.875);
  const soulWalker = createInitialPlayerState(world);
  soulWalker.x = 2.5;
  soulWalker.y = 38.88;
  soulWalker.z = 6.5;
  soulWalker.yaw = -Math.PI / 2;
  soulWalker.onGround = true;
  for (let i = 0; i < 20; i++) {
    stepPlayerPhysics(soulWalker, { ...IDLE_INPUT, forward: true }, world, 0.025, 'survival');
  }
  assert.ok(soulWalker.y < 38.9, `Player should sink slightly into Soul Sand (y=${soulWalker.y})`);
  assert.ok(soulWalker.vx < 2.2, `Soul Sand must slow movement speed (vx=${soulWalker.vx})`);

  // 3. Cobweb slows fall speed and cancels fall damage from high drop
  world.setBlock(8, 39, 9, BlockId.Cobweb);
  const webDropper = createInitialPlayerState(world);
  webDropper.x = 8.5;
  webDropper.y = 48.0;
  webDropper.z = 9.5;
  webDropper.onGround = false;
  for (let i = 0; i < 90; i++) {
    stepPlayerPhysics(webDropper, IDLE_INPUT, world, 0.025, 'survival');
  }
  assert.equal(webDropper.health, 20, 'Landing in Cobweb from 9 blocks up must deal 0 fall damage');
  assert.ok(getMiningSpeedMultiplier(BlockId.IronSword, BlockId.Cobweb) >= 8.0);

  // 4. Cactus & Sugar Cane placement validation
  world.setBlock(10, 38, 10, BlockId.Sand);
  assert.equal(world.canPlaceCactus(10, 39, 10), true);
  world.setBlock(11, 39, 10, BlockId.Stone); // adjacent solid block blocks Cactus
  assert.equal(world.canPlaceCactus(10, 39, 10), false);

  world.setBlock(12, 38, 10, BlockId.Sand);
  assert.equal(world.canPlaceSugarCane(12, 39, 10), false); // no adjacent water yet
  world.setBlock(13, 38, 10, BlockId.Water);
  assert.equal(world.canPlaceSugarCane(12, 39, 10), true);
});

test('Bounded cellular Water Flow spreads, falls, drains, and audio helpers exist', () => {
  const world = new VoxelWorld('water-flow-test');
  world.ensureChunksAround(0, 0, 1);

  for (let x = 2; x <= 10; x++) {
    for (let z = 2; z <= 8; z++) {
      world.setBlock(x, 38, z, BlockId.Stone);
      for (let y = 39; y <= 43; y++) world.setBlock(x, y, z, BlockId.Air);
    }
  }
  // Elevated platform at y=40 for x=4..6, z=4..6 with a drop-off at x=7
  for (let x = 4; x <= 6; x++) {
    for (let z = 4; z <= 6; z++) {
      world.setBlock(x, 40, z, BlockId.Stone);
    }
  }

  // Place water source at (5, 41, 5) on platform y=40 -> spreads horizontally + spills down off edge!
  world.setBlock(5, 41, 5, BlockId.Water, true);
  world.enqueueWaterAround(5, 41, 5);
  for (let step = 0; step < 12; step++) {
    world.stepWaterFlow(24);
  }

  assert.equal(world.getBlockInt(6, 41, 5), BlockId.Water, 'Water should spread horizontally across platform');
  assert.equal(world.getBlockState(6, 41, 5) & 7, 1, 'Adjacent flowing water should be level 1');
  assert.equal(world.getBlockInt(7, 41, 5), BlockId.Water, 'Water should reach platform edge');
  assert.equal(world.getBlockInt(7, 39, 5), BlockId.Water, 'Water should cascade down to lower floor');
  assert.ok((world.getBlockState(7, 39, 5) & 8) !== 0, 'Vertical waterfall block should carry falling bit 8');

  // Remove source block and step flow -> flowing water drains cleanly back to Air
  world.setBlock(5, 41, 5, BlockId.Air, true);
  world.enqueueWaterAround(5, 41, 5);
  for (let step = 0; step < 48; step++) {
    world.stepWaterFlow(24);
  }
  assert.equal(world.getBlockInt(6, 41, 5), BlockId.Air, 'Flowing water should drain once source is removed');

  // Verify new audio methods exist cleanly
  const audio = new VoxelAudio();
  assert.equal(typeof audio.playChestClose, 'function');
  assert.equal(typeof audio.playLevelUp, 'function');
});

test('Cows and Chickens spawn, glide-fall, display names, and yield drops cleanly', () => {
  const world = new VoxelWorld('cow-chicken-test');
  world.ensureChunksAround(0, 0, 1);
  for (let x = 0; x <= 10; x++) {
    for (let z = 0; z <= 10; z++) {
      world.setBlock(x, 38, z, BlockId.Grass);
      for (let y = 39; y <= 55; y++) world.setBlock(x, y, z, BlockId.Air);
    }
  }

  const pool = createMobPool();
  const cow = spawnMobInPool(pool, 'cow', 3.5, 39.05, 3.5);
  const chicken = spawnMobInPool(pool, 'chicken', 6.5, 50.0, 6.5);
  const pig = spawnMobInPool(pool, 'pig', 8.5, 50.0, 8.5);
  assert.ok(cow && chicken && pig);
  assert.equal(getMobDisplayName('cow'), 'Cow');
  assert.equal(getMobDisplayName('chicken'), 'Chicken');
  assert.equal(getMobDropItem('cow').id, BlockId.RawBeef);
  assert.equal(getMobDropItem('chicken').id, BlockId.RawChicken);

  const player = createInitialPlayerState(world);
  player.x = 20;
  player.y = 39;
  player.z = 20;

  const mobEvents = createMobStepEvents();
  // Step physics for 0.6s: Chicken glides slower than Pig!
  for (let i = 0; i < 24; i++) {
    stepMobs(pool, world, player, 0.35, 0.025, 'survival', mobEvents);
  }
  assert.ok(
    chicken.vy >= -2.61 && chicken.y > pig.y,
    `Chicken should glide down slowly (chicken.y=${chicken.y}, vy=${chicken.vy}, pig.y=${pig.y})`,
  );
});

test('PE Auto-Jump climbs 1-block walls when walking forward and respects mobile renderDistance caps', () => {
  const world = new VoxelWorld('autojump-test');
  world.ensureChunksAround(0, 0, 1);
  for (let x = 0; x <= 10; x++) {
    for (let z = 0; z <= 6; z++) {
      world.setBlock(x, 38, z, BlockId.Stone);
      for (let y = 39; y <= 46; y++) world.setBlock(x, y, z, BlockId.Air);
    }
  }
  // 1-block step at x=5 across corridor z=3
  world.setBlock(5, 39, 3, BlockId.Cobblestone);

  const p = createInitialPlayerState(world);
  p.x = 3.2;
  p.y = 39.001;
  p.z = 3.5;
  p.yaw = -Math.PI / 2; // facing +X
  p.onGround = true;

  let jumped = false;
  for (let i = 0; i < 35; i++) {
    const ev = stepPlayerPhysics(
      p,
      { ...IDLE_INPUT, forward: true, autoJump: true },
      world,
      0.025,
      'survival',
    );
    if (ev.jumped) jumped = true;
  }
  assert.equal(jumped, true, 'Auto-Jump should trigger automatically against a 1-block obstacle');
  assert.ok(p.x > 4.9 && p.y >= 39.9, `Player should step onto the 1-block ledge (x=${p.x}, y=${p.y})`);

  // Mobile default settings enable autoJump and cap renderDistance <= 6
  const emptyStorage = new Map<string, string>();
  const mockStore: Storage = {
    get length() { return emptyStorage.size; },
    clear: () => emptyStorage.clear(),
    key: (i: number) => Array.from(emptyStorage.keys())[i] ?? null,
    removeItem: (k: string) => void emptyStorage.delete(k),
    getItem: (k: string) => emptyStorage.get(k) ?? null,
    setItem: (k: string, v: string) => void emptyStorage.set(k, v),
  };
  const mobileDefaults = loadPersistedSettings(mockStore, { isTouchDevice: true });
  assert.equal(mobileDefaults.autoJump, true);
  assert.equal(mobileDefaults.renderDistance, 4);
  const clampedMobile = sanitizeSettings({ renderDistance: 12, autoJump: true }, 6);
  assert.equal(clampedMobile.renderDistance, 6);
  assert.equal(clampedMobile.autoJump, true);
});

test('Decorative blocks, Lantern lighting, recipes, fuels, and natural Meadow Flora work cleanly', () => {
  assert.equal(getBlockLightEmission(BlockId.Lantern), 15);
  assert.ok(getFuelBurnTime(BlockId.BirchPlanks) >= SMELT_DURATION_SEC * 1.5);
  assert.ok(getFuelBurnTime(BlockId.SprucePlanks) >= SMELT_DURATION_SEC * 1.5);
  assert.ok(getFuelBurnTime(BlockId.Coal) >= SMELT_DURATION_SEC * 8);

  // Crafting recipes: StoneBricks (2x2 Stone), BirchPlanks (OakLog+Sand), SprucePlanks (OakLog+Dirt), Lantern (8 Iron + Torch)
  const stoneBrickMatch = matchCraftingRecipe(
    [
      createItemSlot(BlockId.Stone, 1), createItemSlot(BlockId.Stone, 1), null,
      createItemSlot(BlockId.Stone, 1), createItemSlot(BlockId.Stone, 1), null,
      null, null, null,
    ],
    3,
  );
  assert.equal(stoneBrickMatch?.output.id, BlockId.StoneBricks);
  assert.equal(stoneBrickMatch?.output.count, 4);

  const birchMatch = matchCraftingRecipe(
    [createItemSlot(BlockId.OakLog, 1), createItemSlot(BlockId.Sand, 1), null, null],
    2,
  );
  assert.equal(birchMatch?.output.id, BlockId.BirchPlanks);

  const spruceMatch = matchCraftingRecipe(
    [createItemSlot(BlockId.OakLog, 1), createItemSlot(BlockId.Dirt, 1), null, null],
    2,
  );
  assert.equal(spruceMatch?.output.id, BlockId.SprucePlanks);

  const lanternMatch = matchCraftingRecipe(
    [
      createItemSlot(BlockId.IronIngot, 1), createItemSlot(BlockId.IronIngot, 1), createItemSlot(BlockId.IronIngot, 1),
      createItemSlot(BlockId.IronIngot, 1), createItemSlot(BlockId.Torch, 1), createItemSlot(BlockId.IronIngot, 1),
      createItemSlot(BlockId.IronIngot, 1), createItemSlot(BlockId.IronIngot, 1), createItemSlot(BlockId.IronIngot, 1),
    ],
    3,
  );
  assert.equal(lanternMatch?.output.id, BlockId.Lantern);
  assert.equal(lanternMatch?.output.count, 1);

  // Ground plant validation and natural flora scatter
  const world = new VoxelWorld('flora-world-42');
  world.ensureChunksAround(0, 0, 2);
  let foundFlora = false;
  for (let x = -30; x <= 30 && !foundFlora; x++) {
    for (let z = -30; z <= 30 && !foundFlora; z++) {
      for (let y = 12; y < 56; y++) {
        const b = world.getBlockInt(x, y, z);
        if (b === BlockId.TallGrass || b === BlockId.Poppy || b === BlockId.Dandelion) {
          foundFlora = true;
          break;
        }
      }
    }
  }
  assert.equal(foundFlora, true, 'Generated terrain should scatter Tall Grass / Poppy / Dandelion on Grass surfaces');

  world.setBlock(4, 38, 4, BlockId.Grass);
  world.setBlock(5, 38, 4, BlockId.Stone);
  assert.equal(world.canPlaceGroundPlant(4, 39, 4), true);
  assert.equal(world.canPlaceGroundPlant(5, 39, 4), false);
});

test('computeGuiScale, sanitizePlayerName, and validateWsUrl enforce clean responsive & multiplayer bounds', () => {
  // Compact mobile landscape (640x360) scales proportionally down cleanly inside [0.56, 1.0]
  assert.equal(computeGuiScale(640, 360, true), 0.75);
  assert.equal(computeGuiScale(400, 220, true), 0.56);
  // Desktop 1280x720 stays at 1.0, smaller desktop window clamps >= 0.72
  assert.equal(computeGuiScale(1280, 720, false), 1);
  assert.equal(computeGuiScale(500, 300, false), 0.72);

  // Player name sanitization defaults to "Steve", strips control chars, trims & caps at 16 chars
  assert.equal(sanitizePlayerName(''), 'Steve');
  assert.equal(sanitizePlayerName('   '), 'Steve');
  assert.equal(sanitizePlayerName('Herobrine\n\t1234567890'), 'Herobrine1234567');
  assert.equal(sanitizePlayerName('  Alex   Builder  '), 'Alex Builder');

  // WebSocket URL validation permits only ws:// and wss://
  assert.equal(validateWsUrl('wss://ironclad6666.duckdns.org/ws'), 'wss://ironclad6666.duckdns.org/ws');
  assert.equal(validateWsUrl('ws://localhost:8080/ws'), 'ws://localhost:8080/ws');
  assert.equal(validateWsUrl('https://ironclad6666.duckdns.org/ws'), null);
  assert.equal(validateWsUrl('not a url'), null);
});

test('Toggle-Sprint cancels on tall horizontal wall halt/sneak/starve, yet preserves sprint across 1-block Auto-Jump', () => {
  const world = new VoxelWorld('toggle-sprint-physics');
  world.ensureChunksAround(0, 0, 1);

  for (let x = 0; x <= 14; x++) {
    for (let z = 2; z <= 6; z++) {
      world.setBlock(x, 38, z, BlockId.Stone);
      for (let y = 39; y <= 45; y++) world.setBlock(x, y, z, BlockId.Air);
    }
  }

  // 1. 1-block ledge at x=5 across z=4 with Auto-Jump enabled: sprint continues cleanly over step
  world.setBlock(5, 39, 4, BlockId.Cobblestone);
  const runner = createInitialPlayerState(world);
  runner.x = 3.5;
  runner.y = 39.001;
  runner.z = 4.5;
  runner.yaw = -Math.PI / 2; // facing +X
  runner.onGround = true;

  let cancelledDuringStep = false;
  for (let i = 0; i < 30; i++) {
    const ev = stepPlayerPhysics(
      runner,
      { ...IDLE_INPUT, forward: true, sprintHeld: true, autoJump: true },
      world,
      0.025,
      'survival',
    );
    if (ev.sprintCancelled) cancelledDuringStep = true;
  }
  assert.equal(cancelledDuringStep, false, 'Auto-Jump over 1-block step must preserve sprint without wall-cancelling');
  assert.equal(runner.sprinting, true);

  // 2. Tall solid wall (2 blocks high) stops horizontal momentum and emits sprintCancelled
  world.setBlock(9, 39, 4, BlockId.Cobblestone);
  world.setBlock(9, 40, 4, BlockId.Cobblestone);
  runner.x = 7.8;
  runner.y = 39.001;
  runner.z = 4.5;
  let wallCancelled = false;
  for (let i = 0; i < 20; i++) {
    const ev = stepPlayerPhysics(
      runner,
      { ...IDLE_INPUT, forward: true, sprintHeld: !wallCancelled, autoJump: true },
      world,
      0.025,
      'survival',
    );
    if (ev.sprintCancelled) {
      wallCancelled = true;
      break;
    }
  }
  assert.equal(wallCancelled, true, 'Hitting a solid vertical wall must emit sprintCancelled');

  // 3. Engaging Sneak while actively sprinting emits sprintCancelled
  runner.x = 2.5;
  stepPlayerPhysics(
    runner,
    { ...IDLE_INPUT, forward: true, sprintHeld: true },
    world,
    0.025,
    'survival',
  );
  assert.equal(runner.sprinting, true);
  const sneakCancel = stepPlayerPhysics(
    runner,
    { ...IDLE_INPUT, forward: true, sprintHeld: true, sneakHeld: true },
    world,
    0.025,
    'survival',
  );
  assert.equal(sneakCancel.sprintCancelled, true);
  assert.equal(runner.sprinting, false);
});

test('MultiplayerRoomHub enforces Admin Secret, 3-room/8-player caps, 30s empty GC, delta sync, 20Hz throttle & admin commands', () => {
  let fakeNow = 1_000_000;
  const hub = new MultiplayerRoomHub({ nowFn: () => fakeNow, persistenceEnabled: false });

  const makePeer = (id: string) => {
    const inbox: Array<Record<string, unknown>> = [];
    const peer = {
      id,
      inbox,
      send: (payload: string) => {
        inbox.push(JSON.parse(payload));
      },
      lastOf: (type: string) => [...inbox].reverse().find((m) => m.type === type),
    };
    hub.registerPeer(peer);
    return peer;
  };

  const adminPeer = makePeer('peer-admin');
  const guestPeer = makePeer('peer-guest');

  // 1. Before admin passkey is configured/claimed, creating a room is blocked
  hub.handleMessage(adminPeer.id, JSON.stringify({ type: 'create_room', name: 'Blocked', adminSecret: 'secret123' }));
  assert.equal(adminPeer.lastOf('error')?.code, 'ADMIN_NOT_CONFIGURED');

  // 2. Claim first-run Admin Passkey -> subsequent claim attempts rejected
  hub.handleMessage(adminPeer.id, JSON.stringify({ type: 'claim_admin', secret: 'topsecret1' }));
  assert.equal(adminPeer.lastOf('admin_claimed')?.ok, true);
  hub.handleMessage(guestPeer.id, JSON.stringify({ type: 'claim_admin', secret: 'hijack999' }));
  assert.equal(guestPeer.lastOf('admin_claimed')?.ok, false);

  // 3. Wrong secret denied; right secret creates rooms up to MAX_ROOMS (3)
  hub.handleMessage(guestPeer.id, JSON.stringify({ type: 'create_room', name: 'Hack', adminSecret: 'wrong' }));
  assert.equal(guestPeer.lastOf('error')?.code, 'UNAUTHORIZED');

  const createdIds: string[] = [];
  for (let i = 0; i < MAX_ROOMS; i++) {
    hub.handleMessage(
      adminPeer.id,
      JSON.stringify({ type: 'create_room', name: `World ${i + 1}`, seed: `seed-${i}`, gameMode: 'survival', adminSecret: 'topsecret1' }),
    );
    const created = adminPeer.lastOf('room_created') as { room: { id: string } };
    createdIds.push(created.room.id);
  }
  assert.equal(hub.rooms.size, MAX_ROOMS);

  // 4th room fails with MAX_ROOMS_REACHED
  hub.handleMessage(
    adminPeer.id,
    JSON.stringify({ type: 'create_room', name: 'TooMany', adminSecret: 'topsecret1' }),
  );
  assert.equal(adminPeer.lastOf('error')?.code, 'MAX_ROOMS_REACHED');

  // 4. Empty room GC after EMPTY_ROOM_GC_MS (30s) frees room slots cleanly
  fakeNow += EMPTY_ROOM_GC_MS + 100;
  assert.equal(hub.cleanupExpiredRooms(), MAX_ROOMS);
  assert.equal(hub.rooms.size, 0);

  // Create fresh room for multiplayer gameplay checks
  hub.handleMessage(
    adminPeer.id,
    JSON.stringify({ type: 'create_room', name: 'Alpha SMP', seed: 'smp-42', gameMode: 'survival', adminSecret: 'topsecret1' }),
  );
  const roomId = ((adminPeer.lastOf('room_created') as { room: { id: string } }).room).id;

  // Join admin (verifies server-side isAdmin) and guest (spoofed isAdmin ignored without valid secret)
  hub.handleMessage(adminPeer.id, JSON.stringify({ type: 'join_room', roomId, playerName: 'HostAdmin', adminSecret: 'topsecret1' }));
  hub.handleMessage(guestPeer.id, JSON.stringify({ type: 'join_room', roomId, playerName: 'GuestOne', isAdmin: true, adminSecret: 'nope' }));
  assert.equal(adminPeer.lastOf('joined')?.isAdmin, true);
  assert.equal(guestPeer.lastOf('joined')?.isAdmin, false);

  // 5. Block delta sync persisted & sent to late joiner
  hub.handleMessage(
    adminPeer.id,
    JSON.stringify({ type: 'block_set', edits: [{ x: 10, y: 40, z: -5, id: BlockId.Cobblestone, state: 0 }] }),
  );
  assert.ok(guestPeer.lastOf('block_set'), 'Live peer receives block_set broadcast');

  // 6. 20Hz move throttle drops sub-45ms spam and relays valid tuples
  fakeNow += MOVE_MIN_INTERVAL_MS + 5;
  hub.handleMessage(adminPeer.id, JSON.stringify({ type: 'move', x: 1, y: 35, z: 2, yaw: 0.5, pitch: -0.1, isSneaking: false, isSprinting: true, heldBlockId: 4 }));
  const countAfterFirst = guestPeer.inbox.filter((m) => m.type === 'move').length;
  assert.equal(countAfterFirst, 1);
  fakeNow += 10; // too soon (<45ms)
  hub.handleMessage(adminPeer.id, JSON.stringify({ type: 'move', x: 2, y: 35, z: 2, yaw: 0.5, pitch: -0.1, isSneaking: false, isSprinting: true, heldBlockId: 4 }));
  assert.equal(guestPeer.inbox.filter((m) => m.type === 'move').length, 1);

  // 7. Late joiner receives sparse deltas; 9th player rejected by MAX_PLAYERS_PER_ROOM = 8
  const extraPeers: ReturnType<typeof makePeer>[] = [];
  for (let i = 2; i < MAX_PLAYERS_PER_ROOM; i++) {
    const p = makePeer(`peer-${i}`);
    extraPeers.push(p);
    hub.handleMessage(p.id, JSON.stringify({ type: 'join_room', roomId, playerName: `Player${i}` }));
  }
  const latePeer = extraPeers[0];
  const joinedPayload = latePeer.lastOf('joined') as { deltas: Array<[string, number, number?]> };
  assert.equal(joinedPayload.deltas.length, 1);
  assert.equal(joinedPayload.deltas[0][0], '10,40,-5');
  assert.equal(joinedPayload.deltas[0][1], BlockId.Cobblestone);

  const ninthPeer = makePeer('peer-overflow');
  hub.handleMessage(ninthPeer.id, JSON.stringify({ type: 'join_room', roomId, playerName: 'Overflow' }));
  assert.equal(ninthPeer.lastOf('error')?.code, 'ROOM_FULL');

  // 8. Admin commands: non-admin denied, admin /tp, /gamemode, /kick, /clear succeed
  hub.handleMessage(guestPeer.id, JSON.stringify({ type: 'chat', text: '/kick HostAdmin' }));
  assert.ok(String(guestPeer.lastOf('chat')?.text).includes('Permission denied'));

  hub.handleMessage(adminPeer.id, JSON.stringify({ type: 'chat', text: '/tp GuestOne' }));
  assert.equal(adminPeer.lastOf('teleported')?.targetName, 'GuestOne');

  hub.handleMessage(adminPeer.id, JSON.stringify({ type: 'chat', text: '/gamemode creative GuestOne' }));
  assert.equal(guestPeer.lastOf('gamemode_changed')?.gameMode, 'creative');

  hub.handleMessage(adminPeer.id, JSON.stringify({ type: 'chat', text: '/kick GuestOne' }));
  assert.ok(guestPeer.lastOf('kicked'));
  assert.equal(hub.rooms.get(roomId)?.players.has(guestPeer.id), false);

  hub.handleMessage(adminPeer.id, JSON.stringify({ type: 'chat', text: '/clear' }));
  assert.equal(hub.rooms.get(roomId)?.blockDeltas.size, 0);
  assert.ok(adminPeer.lastOf('world_cleared'));
});

test('Mobile Touch HUD Customizer clamps coordinates, serializes layout/scales/opacity, and caps Retina DPR at 1.5x', () => {
  // 1. Adaptive Mobile DPR & Render Resolution presets
  assert.equal(computeTargetPixelRatio(3.0, true, false, 'native'), 1.5);
  assert.equal(computeTargetPixelRatio(3.0, true, false, 'balanced'), 1.0);
  assert.equal(computeTargetPixelRatio(3.0, true, false, 'performance'), 0.75);
  assert.equal(computeTargetPixelRatio(3.0, false, false, 'native'), 2.0);
  assert.equal(computeTargetPixelRatio(3.0, true, true, 'native'), 1.0);

  // 2. Zero-allocation D-pad solver mutates caller struct cleanly
  const out = { x: 99, z: 99 };
  const ret = computeDpadInputInto(0, -100, 50, 0.2, out);
  assert.equal(ret, out);
  assert.equal(out.x, 0);
  assert.equal(out.z, 1);

  // 3. Safe-area clamping keeps dragged controls strictly inside viewport bounds
  const insets = { top: 8, right: 20, bottom: 16, left: 20 };
  const clamped = clampTouchHudCenter(-50, 900, 64, 64, 844, 390, insets);
  assert.ok(clamped.cx >= insets.left + 32);
  assert.ok(clamped.cy <= 390 - insets.bottom - 32);

  const resolved = resolveTouchHudElementRect({ x: 0.99, y: 0.99 }, 64, 64, 1.5, 844, 390, insets);
  assert.ok(resolved.cx + resolved.scaledW * 0.5 <= 844 - insets.right + 0.01);
  assert.ok(resolved.cy + resolved.scaledH * 0.5 <= 390 - insets.bottom + 0.01);

  // 4. Touch HUD sizing, opacity, haptic flag, and custom layout round-trip through localStorage
  const bag = new Map<string, string>();
  const mockStore: Storage = {
    get length() { return bag.size; },
    clear: () => bag.clear(),
    key: (i: number) => Array.from(bag.keys())[i] ?? null,
    removeItem: (k: string) => void bag.delete(k),
    getItem: (k: string) => bag.get(k) ?? null,
    setItem: (k: string, v: string) => void bag.set(k, v),
  };

  const customLayout = cloneDefaultTouchHudLayout();
  customLayout.jump = { x: 0.78, y: 0.62 };
  customLayout.dpad = { x: 0.14, y: 0.74 };

  const sanitized = sanitizeSettings(
    {
      renderDistance: 4,
      renderResolution: 'performance',
      dpadSize: 180, // should clamp to 150
      actionButtonSize: 40, // should clamp to 70
      touchHudOpacity: 10, // should clamp to 20
      hapticFeedback: false,
      touchLayout: customLayout,
    },
    6,
  );
  assert.equal(sanitized.dpadSize, 150);
  assert.equal(sanitized.actionButtonSize, 70);
  assert.equal(sanitized.touchHudOpacity, 20);
  assert.equal(sanitized.hapticFeedback, false);
  assert.equal(sanitized.renderResolution, 'performance');

  savePersistedSettings(sanitized, mockStore, 6);
  const reloaded = loadPersistedSettings(mockStore, { isTouchDevice: true });
  assert.equal(reloaded.dpadSize, 150);
  assert.equal(reloaded.actionButtonSize, 70);
  assert.equal(reloaded.touchHudOpacity, 20);
  assert.equal(reloaded.hapticFeedback, false);
  assert.equal(reloaded.renderResolution, 'performance');
  assert.equal(reloaded.touchLayout.jump.x, 0.78);
  assert.equal(reloaded.touchLayout.jump.y, 0.62);
  assert.equal(reloaded.touchLayout.dpad.x, 0.14);
  assert.equal(reloaded.touchLayout.dpad.y, 0.74);
});

test('Axes craft & boost timber mining, vanilla harvest rules gate stone/ores, and resolveItemByName resolves aliases', () => {
  const planks = { id: BlockId.OakPlanks, count: 1 };
  const iron = { id: BlockId.IronIngot, count: 1 };
  const stick = { id: BlockId.Stick, count: 1 };

  const woodAxe = matchCraftingRecipe([planks, planks, null, planks, stick, null, null, stick, null], 3);
  assert.equal(woodAxe?.output.id, BlockId.WoodAxe);

  const ironAxeMirror = matchCraftingRecipe([null, iron, iron, null, stick, iron, null, stick, null], 3);
  assert.equal(ironAxeMirror?.output.id, BlockId.IronAxe);

  assert.ok(getMiningSpeedMultiplier(BlockId.IronAxe, BlockId.OakLog) >= 6);
  assert.ok(getMiningSpeedMultiplier(BlockId.WoodAxe, BlockId.Bookshelf) >= 2);

  // Vanilla tool harvest gating
  assert.equal(canHarvestBlock(null, BlockId.Stone), false, 'Bare hand must not harvest Stone');
  assert.equal(canHarvestBlock(BlockId.WoodPickaxe, BlockId.Stone), true, 'Wood Pickaxe harvests Stone');
  assert.equal(canHarvestBlock(BlockId.WoodPickaxe, BlockId.DiamondOre), false, 'Wood Pickaxe cannot harvest Diamond Ore');
  assert.equal(canHarvestBlock(BlockId.IronPickaxe, BlockId.DiamondOre), true, 'Iron Pickaxe harvests Diamond Ore');
  assert.equal(canHarvestBlock(null, BlockId.Dirt), true, 'Bare hand harvests Dirt');
  assert.equal(canHarvestBlock(BlockId.Shears, BlockId.Cobweb), true, 'Shears harvest Cobweb');

  assert.equal(resolveItemByName('iron_axe'), BlockId.IronAxe);
  assert.equal(resolveItemByName('cobble'), BlockId.Cobblestone);
  assert.equal(resolveItemByName('diamond'), BlockId.Diamond);
});

test('Entity placement AABB guard, horizontal depenetration, head suffocation vignette, and chest top obstruction hold', () => {
  const world = new VoxelWorld('physics-hardening-test');
  world.ensureChunksAround(0, 0, 1);

  for (let x = 2; x <= 8; x++) {
    for (let z = 2; z <= 8; z++) {
      world.setBlock(x, 38, z, BlockId.Stone);
      for (let y = 39; y <= 44; y++) world.setBlock(x, y, z, BlockId.Air);
    }
  }

  assert.equal(AUTO_STEP_HEIGHT, 0.6);

  // 1. No block placement intersecting ANY active entity AABB (local player, remote player, or mob)
  const boxes = [
    { x: 4.5, y: 39.0, z: 4.5, halfWidth: 0.3, height: 1.78 },
    { x: 6.5, y: 39.0, z: 6.5, halfWidth: 0.4, height: 0.9 },
  ];
  assert.equal(blockIntersectsAnyEntity(4, 39, 4, boxes), true);
  assert.equal(blockIntersectsAnyEntity(4, 40, 4, boxes), true);
  assert.equal(blockIntersectsAnyEntity(6, 39, 6, boxes), true);
  assert.equal(blockIntersectsAnyEntity(2, 39, 2, boxes), false);

  // 2. Horizontal depenetration nudges overlapping player out without touching Y
  world.setBlock(4, 39, 4, BlockId.Cobblestone);
  const stuck = createInitialPlayerState(world);
  stuck.x = 4.95;
  stuck.y = 39.001;
  stuck.z = 4.5;
  assert.equal(resolveBlockPlayerOverlap(world, stuck), true);
  assert.equal(stuck.y, 39.001);
  assert.equal(collidesWithWorld(world, stuck.x, stuck.y, stuck.z), false);

  // 3. Entity-entity horizontal push separates overlapping players cleanly
  const pusher = createInitialPlayerState(world);
  pusher.x = 6.55;
  pusher.y = 39.001;
  pusher.z = 6.5;
  resolvePlayerEntityCollisions(pusher, boxes, world, 0.04);
  assert.ok(pusher.x > 6.55, 'Player overlapping another entity should be pushed horizontally apart');

  // 4. Head suffocation in opaque solid block (Stone), NOT in transparent/non-cube Glass
  const p = createInitialPlayerState(world);
  p.x = 4.5;
  p.y = 39.0;
  p.z = 4.5;
  world.setBlock(4, 39, 4, BlockId.Air);
  world.setBlock(4, 40, 4, BlockId.Stone); // covers eye height 40.56
  assert.equal(isPlayerHeadSuffocating(world, p), true);
  world.setBlock(4, 40, 4, BlockId.Glass);
  assert.equal(isPlayerHeadSuffocating(world, p), false, 'Glass must not cause head suffocation');

  // 5. Chest top-block obstruction checks both halves of a Double Chest
  world.setBlock(4, 40, 4, BlockId.Air);
  assert.equal(world.placeChest(3, 39, 4, 0), true);
  assert.equal(world.placeChest(4, 39, 4, 0), true);
  assert.equal(world.isChestObstructed(3, 39, 4), false);
  world.setBlock(4, 40, 4, BlockId.Cobblestone);
  assert.equal(world.isChestObstructed(3, 39, 4), true, 'Opaque block over partner half blocks double chest opening');
  world.setBlock(4, 40, 4, BlockId.OakSlab);
  assert.equal(world.isChestObstructed(3, 39, 4), false, 'Non-cube Slab over chest allows lid opening');
});

test('Inventory helpers support 1-9 hover swaps and Shift+Click quick transfers between ranges and containers', () => {
  const slots = Array.from({ length: 36 }, () => null as ReturnType<typeof createItemSlot> | null);
  slots[12] = createItemSlot(BlockId.Diamond, 5);
  slots[0] = createItemSlot(BlockId.StonePickaxe, 1);

  // Swap backpack slot 12 with hotbar slot 0
  const swapped = swapSlots(slots, 12, 0);
  assert.equal(swapped[0]?.id, BlockId.Diamond);
  assert.equal(swapped[12]?.id, BlockId.StonePickaxe);

  // Quick transfer hotbar 0 -> backpack 9..35
  const quick = quickTransferSlot(swapped, 0, 0, 9, 9, 36);
  assert.equal(quick[0], null);
  assert.equal(quick[9]?.id, BlockId.Diamond);
  assert.equal(quick[9]?.count, 5);

  // Transfer backpack slot 9 into 27-slot chest
  const chest = Array.from({ length: 27 }, () => null as ReturnType<typeof createItemSlot> | null);
  const moved = transferBetweenLists(quick, 9, chest);
  assert.equal(moved.movedCount, 5);
  assert.equal(moved.nextFrom[9], null);
  assert.equal(moved.nextTo[0]?.id, BlockId.Diamond);
});

test('MultiplayerRoomHub synchronizes /time, /weather, /give, /kill, authoritative mobs & PvP combat', () => {
  let fakeNow = 2_000_000;
  const hub = new MultiplayerRoomHub({ adminSecret: 'masterkey1', nowFn: () => fakeNow, persistenceEnabled: false });

  const makePeer = (id: string) => {
    const inbox: Array<Record<string, unknown>> = [];
    const peer = {
      id,
      inbox,
      send: (payload: string) => {
        inbox.push(JSON.parse(payload));
      },
      lastOf: (type: string) => [...inbox].reverse().find((m) => m.type === type),
    };
    hub.registerPeer(peer);
    return peer;
  };

  const admin = makePeer('p1');
  const guest = makePeer('p2');

  hub.handleMessage(admin.id, JSON.stringify({ type: 'create_room', name: 'SyncRoom', seed: 's1', gameMode: 'survival', adminSecret: 'masterkey1' }));
  const roomId = ((admin.lastOf('room_created') as { room: { id: string } }).room).id;

  hub.handleMessage(admin.id, JSON.stringify({ type: 'join_room', roomId, playerName: 'Admin', adminSecret: 'masterkey1' }));
  hub.handleMessage(guest.id, JSON.stringify({ type: 'join_room', roomId, playerName: 'Guest' }));

  const joinedGuest = guest.lastOf('joined') as { worldTime: number; weather: string; mobs: unknown[] };
  assert.equal(typeof joinedGuest.worldTime, 'number');
  assert.equal(joinedGuest.weather, 'clear');
  assert.ok(joinedGuest.mobs.length > 0, 'Joined room should include initial authoritative mobs');

  // Admin /time & /weather sync cleanly across room
  hub.handleMessage(admin.id, JSON.stringify({ type: 'chat', text: '/time set night' }));
  assert.equal(guest.lastOf('world_state')?.worldTime, 13500);
  hub.handleMessage(admin.id, JSON.stringify({ type: 'chat', text: '/time set midnight' }));
  assert.equal(guest.lastOf('world_state')?.worldTime, 18000);

  hub.handleMessage(admin.id, JSON.stringify({ type: 'chat', text: '/weather rain' }));
  assert.equal(guest.lastOf('world_state')?.weather, 'rain');

  // /give & /kill
  hub.handleMessage(admin.id, JSON.stringify({ type: 'chat', text: '/give Guest diamond 8' }));
  assert.equal(guest.lastOf('give_item')?.itemId, BlockId.Diamond);
  assert.equal(guest.lastOf('give_item')?.count, 8);

  hub.handleMessage(admin.id, JSON.stringify({ type: 'chat', text: '/kill Guest' }));
  assert.ok(guest.lastOf('force_kill'));

  // PvP hit within melee reach (both at spawn 0,30,0)
  hub.handleMessage(admin.id, JSON.stringify({ type: 'player_hit', targetId: guest.id, damage: 5, dirX: 0, dirZ: 1 }));
  assert.equal(guest.lastOf('player_hurt')?.targetId, guest.id);
  assert.equal(guest.lastOf('player_hurt')?.damage, 5);

  // Move admin into melee reach of an authoritative sheep, then shear & kill it
  const room = hub.rooms.get(roomId)!;
  const sheep = Array.from(room.mobs.values()).find((m) => m.kind === 'sheep')!;
  hub.handleMessage(
    admin.id,
    JSON.stringify({ type: 'move', x: sheep.x + 1.5, y: sheep.y, z: sheep.z, yaw: 0, pitch: 0 }),
  );

  hub.handleMessage(admin.id, JSON.stringify({ type: 'mob_shear', mobId: sheep.id }));
  assert.equal(guest.lastOf('mob_sheared')?.mobId, sheep.id);

  hub.handleMessage(admin.id, JSON.stringify({ type: 'mob_hit', mobId: sheep.id, damage: 25, dirX: 1, dirZ: 0 }));
  assert.equal(guest.lastOf('mob_killed')?.mobId, sheep.id);

  fakeNow += 1100;
  hub.tickRooms(fakeNow);
  assert.ok(guest.lastOf('mobs_sync'), 'tickRooms must broadcast mobs_sync');
});

test('All 5 World Generators produce distinct authentic terrain and Floating Islands triggers void death below Y=0', () => {
  // 1. Superflat: Y=0 Bedrock, Y=1..2 Dirt, Y=3 Grass, Y>=4 Air
  const flat = new VoxelWorld('flat-seed-1', 'superflat');
  flat.ensureChunksAround(0, 0, 1);
  assert.equal(flat.getBlockInt(0, 0, 0), BlockId.Bedrock);
  assert.equal(flat.getBlockInt(0, 1, 0), BlockId.Dirt);
  assert.equal(flat.getBlockInt(0, 2, 0), BlockId.Dirt);
  assert.equal(flat.getBlockInt(0, 3, 0), BlockId.Grass);
  assert.equal(flat.getBlockInt(0, 4, 0), BlockId.Air);
  assert.equal(flat.findSurfaceY(0, 0), 4);

  // 2. Floating Islands: solid spawn island near (0,0), void below Y=0, and void death in physics
  const sky = new VoxelWorld('sky-seed-2', 'floating_islands');
  sky.ensureChunksAround(0, 0, 1);
  const spawnY = sky.findSurfaceY(0, 0);
  assert.ok(spawnY >= 20, `Floating Islands spawn island should be elevated (spawnY=${spawnY})`);
  assert.equal(sky.getBlockInt(0, -1, 0), BlockId.Air, 'Floating Islands below Y=0 must be open void');
  assert.equal(sky.getBlockInt(0, 0, 0), BlockId.Air, 'Floating Islands Y=0 has no bedrock floor');

  const voidFaller = createInitialPlayerState(sky);
  voidFaller.x = 12.5;
  voidFaller.y = -0.5;
  voidFaller.z = 12.5;
  const ev = createPhysicsEvents();
  stepPlayerPhysics(voidFaller, IDLE_INPUT, sky, 0.025, 'survival', ev);
  assert.equal(voidFaller.dead, true, 'Falling below Y=0 in Floating Islands must trigger void death');
  assert.equal(voidFaller.health, 0);
  assert.equal(ev.died, true);

  // 3. Desert & Badlands: sand dunes, sandstone/stone strata, and desert biome
  const desert = new VoxelWorld('desert-seed-3', 'desert_badlands');
  desert.ensureChunksAround(0, 0, 2);
  let sandCount = 0;
  for (let x = -20; x <= 20; x++) {
    for (let z = -20; z <= 20; z++) {
      const sy = desert.findSurfaceY(x, z);
      const top = desert.getBlockInt(x, sy - 1, z);
      if (top === BlockId.Sand || top === BlockId.Brick || top === BlockId.Dirt || top === BlockId.Stone) {
        sandCount++;
      }
    }
  }
  assert.ok(sandCount > 1200, `Desert & Badlands surface should be dominated by sand/badlands blocks (${sandCount})`);

  // 4. Cave World: solid Bedrock ceiling at top (Y=63) and open vaulted spawn cavern below
  const cave = new VoxelWorld('cave-seed-4', 'cave_world');
  cave.ensureChunksAround(0, 0, 1);
  assert.equal(cave.getBlockInt(0, 63, 0), BlockId.Bedrock, 'Cave World must have a solid Bedrock ceiling at top');
  assert.equal(cave.getBlockInt(0, 0, 0), BlockId.Bedrock, 'Cave World must have a solid Bedrock floor at Y=0');
  const caveSpawn = cave.findSurfaceY(0, 4);
  assert.ok(caveSpawn > 2 && caveSpawn < 60, `Cave World spawn must be inside subterranean cavern (y=${caveSpawn})`);
  assert.equal(cave.getBlockInt(0, caveSpawn, 4), BlockId.Air);
  assert.equal(cave.getBlockInt(0, caveSpawn + 1, 4), BlockId.Air);
});

test('Dual-Layer Server Security separates Join Password from Admin Secret and enforces /ban and /unban', () => {
  let fakeNow = 3_000_000;
  const hub = new MultiplayerRoomHub({ adminSecret: 'super-admin-key', nowFn: () => fakeNow, persistenceEnabled: false });

  const makePeer = (id: string) => {
    const inbox: Array<Record<string, unknown>> = [];
    const peer = {
      id,
      inbox,
      send: (payload: string) => {
        inbox.push(JSON.parse(payload));
      },
      lastOf: (type: string) => [...inbox].reverse().find((m) => m.type === type),
    };
    hub.registerPeer(peer);
    return peer;
  };

  const host = makePeer('host-1');
  const friend = makePeer('friend-1');
  const stranger = makePeer('stranger-1');

  // Create a Private room with a distinct Join Password and World Type
  hub.handleMessage(
    host.id,
    JSON.stringify({
      type: 'create_room',
      name: 'Secret Skyblock',
      seed: 'sky-99',
      worldType: 'floating_islands',
      gameMode: 'survival',
      isPrivate: true,
      joinPassword: 'friend-pass',
      adminSecret: 'super-admin-key',
    }),
  );
  const created = host.lastOf('room_created') as { room: { id: string; isPrivate: boolean; worldType: string } };
  assert.equal(created.room.isPrivate, true);
  assert.equal(created.room.worldType, 'floating_islands');
  const roomId = created.room.id;

  // Stranger without password or with wrong password is rejected
  hub.handleMessage(stranger.id, JSON.stringify({ type: 'join_room', roomId, playerName: 'Stranger' }));
  assert.equal(stranger.lastOf('error')?.code, 'WRONG_PASSWORD');

  // Even supplying Admin Secret alone without Join Password cannot bypass Private room lock
  hub.handleMessage(
    stranger.id,
    JSON.stringify({ type: 'join_room', roomId, playerName: 'Stranger', adminSecret: 'super-admin-key' }),
  );
  assert.equal(stranger.lastOf('error')?.code, 'WRONG_PASSWORD');

  // Friend with Join Password enters as regular player (isAdmin === false)
  hub.handleMessage(
    friend.id,
    JSON.stringify({ type: 'join_room', roomId, playerName: 'Friend', joinPassword: 'friend-pass' }),
  );
  const friendJoined = friend.lastOf('joined') as { isAdmin: boolean; worldType: string; isPrivate: boolean };
  assert.equal(friendJoined.isAdmin, false);
  assert.equal(friendJoined.worldType, 'floating_islands');
  assert.equal(friendJoined.isPrivate, true);

  // Host with BOTH Join Password and Admin Secret enters with OP privileges
  hub.handleMessage(
    host.id,
    JSON.stringify({
      type: 'join_room',
      roomId,
      playerName: 'Host',
      joinPassword: 'friend-pass',
      adminSecret: 'super-admin-key',
    }),
  );
  assert.equal(host.lastOf('joined')?.isAdmin, true);

  // /ban kicks Friend and blocks rejoin until /unban
  hub.handleMessage(host.id, JSON.stringify({ type: 'chat', text: '/ban Friend' }));
  assert.ok(friend.lastOf('kicked'));
  hub.handleMessage(
    friend.id,
    JSON.stringify({ type: 'join_room', roomId, playerName: 'Friend', joinPassword: 'friend-pass' }),
  );
  assert.equal(friend.lastOf('error')?.code, 'BANNED');

  hub.handleMessage(host.id, JSON.stringify({ type: 'chat', text: '/unban Friend' }));
  hub.handleMessage(
    friend.id,
    JSON.stringify({ type: 'join_room', roomId, playerName: 'Friend', joinPassword: 'friend-pass' }),
  );
  assert.equal(friend.lastOf('joined')?.roomId, roomId);
});

test('Dedicated World Manager persists rooms to disk, sleeps/wakes state, strips password hashes on export, and guards path traversal', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whatacraft-worlds-test-'));
  try {
    let fakeNow = 4_000_000;
    const hub = new MultiplayerRoomHub({
      adminSecret: 'disk-admin-42',
      nowFn: () => fakeNow,
      savedWorldsDir: tempDir,
      persistenceEnabled: true,
    });

    const makePeer = (id: string) => {
      const inbox: Array<Record<string, unknown>> = [];
      const peer = {
        id,
        inbox,
        send: (payload: string) => {
          inbox.push(JSON.parse(payload));
        },
        lastOf: (type: string) => [...inbox].reverse().find((m) => m.type === type),
      };
      hub.registerPeer(peer);
      return peer;
    };

    const host = makePeer('disk-host');
    hub.handleMessage(
      host.id,
      JSON.stringify({
        type: 'create_room',
        name: 'Persistent Cavern',
        seed: 'cave-777',
        worldType: 'cave_world',
        gameMode: 'survival',
        isPrivate: true,
        joinPassword: 'cavern-secret',
        adminSecret: 'disk-admin-42',
      }),
    );
    const roomId = ((host.lastOf('room_created') as { room: { id: string } }).room).id;

    // Join, place a block, change time, and sync inventory
    hub.handleMessage(
      host.id,
      JSON.stringify({
        type: 'join_room',
        roomId,
        playerName: 'Miner',
        joinPassword: 'cavern-secret',
        adminSecret: 'disk-admin-42',
      }),
    );
    hub.handleMessage(
      host.id,
      JSON.stringify({ type: 'block_set', edits: [{ x: 2, y: 28, z: 3, id: BlockId.Torch, state: 0, torchAttach: 'floor' }] }),
    );
    hub.handleMessage(host.id, JSON.stringify({ type: 'chat', text: '/time set sunset' }));
    const customInv = Array.from({ length: 36 }, () => null as { id: number; count: number } | null);
    customInv[0] = { id: BlockId.IronPickaxe, count: 1 };
    hub.handleMessage(host.id, JSON.stringify({ type: 'inventory_sync', slots: customInv }));

    // Async auto-save writes JSON file to tempDir without plaintext password
    const savedCount = await hub.autoSaveDirtyRooms();
    assert.equal(savedCount, 1);
    const diskPath = path.join(tempDir, `${roomId}.json`);
    assert.equal(fs.existsSync(diskPath), true);
    const rawDisk = fs.readFileSync(diskPath, 'utf8');
    assert.equal(rawDisk.includes('cavern-secret'), false, 'Plaintext Join Password must never be written to disk');

    // Leave room & let empty room GC put world to sleep (flushing state synchronously)
    hub.handleMessage(host.id, JSON.stringify({ type: 'leave_room' }));
    fakeNow += EMPTY_ROOM_GC_MS + 50;
    assert.equal(hub.cleanupExpiredRooms(), 1);
    assert.equal(hub.rooms.size, 0);

    // listSavedWorlds reports the world as 'asleep'
    const asleepList = hub.listSavedWorlds();
    assert.equal(asleepList.length, 1);
    assert.equal(asleepList[0].id, roomId);
    assert.equal(asleepList[0].status, 'asleep');
    assert.equal(asleepList[0].worldType, 'cave_world');
    assert.equal(asleepList[0].isPrivate, true);

    // Unauthorized export/wake/delete rejected without valid Admin Secret
    assert.equal(hub.exportSavedWorld(roomId, 'wrong-key').ok, false);
    assert.equal(hub.wakeSavedWorld(roomId, 'wrong-key').ok, false);
    assert.equal(hub.deleteSavedWorld(roomId, 'wrong-key').ok, false);

    // Export backup strips password hash & salt
    const exported = hub.exportSavedWorld(roomId, 'disk-admin-42');
    assert.equal(exported.ok, true);
    const exportedJson = JSON.stringify(exported.data);
    assert.equal(exportedJson.includes('joinPasswordHash'), false, 'Exported backup must omit password hash');
    assert.equal(exportedJson.includes('joinPasswordSalt'), false, 'Exported backup must omit password salt');

    // Wake world from disk and verify blockDeltas, worldTime, worldType, password & inventory restore
    const woken = hub.wakeSavedWorld(roomId, 'disk-admin-42');
    assert.equal(woken.ok, true);
    assert.equal(hub.rooms.size, 1);

    const rejoined = makePeer('rejoin-host');
    // Wrong password still rejected after waking from disk
    hub.handleMessage(rejoined.id, JSON.stringify({ type: 'join_room', roomId, playerName: 'Miner', joinPassword: 'bad' }));
    assert.equal(rejoined.lastOf('error')?.code, 'WRONG_PASSWORD');

    hub.handleMessage(
      rejoined.id,
      JSON.stringify({ type: 'join_room', roomId, playerName: 'Miner', joinPassword: 'cavern-secret' }),
    );
    const joinedData = rejoined.lastOf('joined') as {
      worldType: string;
      worldTime: number;
      deltas: Array<[string, number, number?, string?]>;
      inventory?: Array<{ id: number; count: number } | null>;
    };
    assert.equal(joinedData.worldType, 'cave_world');
    assert.equal(joinedData.worldTime, 12000);
    assert.equal(joinedData.deltas.length, 1);
    assert.equal(joinedData.deltas[0][0], '2,28,3');
    assert.equal(joinedData.deltas[0][1], BlockId.Torch);
    assert.equal(joinedData.inventory?.[0]?.id, BlockId.IronPickaxe);

    // Path traversal room IDs are rejected even with valid Admin Secret
    assert.equal(hub.deleteSavedWorld('../etc/passwd', 'disk-admin-42').ok, false);
    assert.equal(hub.exportSavedWorld('../../secret', 'disk-admin-42').ok, false);

    // Valid delete removes room from memory and disk
    const deleted = hub.deleteSavedWorld(roomId, 'disk-admin-42');
    assert.equal(deleted.ok, true);
    assert.equal(fs.existsSync(diskPath), false);
    assert.equal(hub.listSavedWorlds().length, 0);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('floating-origin keeps local GPU coordinates bounded and far-distance raycast hits accurately', () => {
  // Verify hysteresis and snapping at extreme world coordinates
  let origin = 0;
  origin = computeFloatingOrigin(100, origin);
  assert.equal(origin, 0);

  for (const farCoord of [100_000.375, -100_000.625, 10_000_000.25, -10_000_000.75, -0.5]) {
    const snapped = computeFloatingOrigin(farCoord, 0);
    assert.equal(Math.abs(snapped % FLOATING_ORIGIN_STEP), 0);
    assert.equal(Object.is(snapped, -0), false);
    const local = worldToLocalCoord(farCoord, snapped);
    assert.ok(
      Math.abs(local) <= FLOATING_ORIGIN_STEP,
      `Expected |local| <= ${FLOATING_ORIGIN_STEP} for ${farCoord}, got ${local}`,
    );
  }

  // Analytical double-precision look vector matches Three.js YXZ (-Z forward)
  const dir = { x: 0, y: 0, z: 0 };
  computeLookDirection(0, 0, dir);
  assert.ok(Math.abs(dir.x) < 1e-12 && Math.abs(dir.y) < 1e-12 && Math.abs(dir.z + 1) < 1e-12);

  computeLookDirection(-Math.PI / 2, 0, dir);
  assert.ok(Math.abs(dir.x - 1) < 1e-12 && Math.abs(dir.y) < 1e-12 && Math.abs(dir.z) < 1e-12);

  computeLookDirection(0, Math.PI / 4, dir);
  const len = Math.hypot(dir.x, dir.y, dir.z);
  assert.ok(Math.abs(len - 1) < 1e-12);
  assert.ok(Math.abs(dir.y - Math.SQRT1_2) < 1e-12);

  // Far-coordinate voxel raycast hits exact block face at x = 100_000, z = -100_000
  const world = new VoxelWorld('far-raycast-seed', 'superflat');
  const fx = 100_000;
  const fz = -100_000;
  const fy = 45;
  world.ensureChunksAround(fx, fz, 1);
  world.setBlock(fx + 3, fy, fz, BlockId.Stone, false);
  computeLookDirection(-Math.PI / 2, 0, dir); // +X direction
  const hit = raycastVoxel(world, [fx + 0.5, fy + 0.5, fz + 0.5], [dir.x, dir.y, dir.z], 6);
  assert.ok(hit !== null, 'Expected raycast at far coordinates to hit placed Stone block');
  assert.equal(hit.block[0], fx + 3);
  assert.equal(hit.block[1], fy);
  assert.equal(hit.block[2], fz);
  assert.equal(hit.normal[0], -1);
  assert.equal(hit.blockId, BlockId.Stone);
});

test('swept AABB sub-stepping prevents terminal-velocity slab fall-through and high-speed closed-door tunneling at far coordinates', () => {
  const world = new VoxelWorld('far-physics-seed', 'superflat');
  const fx = 100_000;
  const fz = -100_000;
  const slabY = 50;
  world.ensureChunksAround(fx, fz, 1);

  // Build an elevated single-layer 0.5-block OakSlab platform at far coordinates
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      assert.equal(world.placeSlab(fx + dx, slabY, fz + dz, BlockId.OakSlab, false, false), true);
    }
  }

  // Case 1: Terminal fall velocity (-32 m/s over dt=0.05 => -1.6 blocks/frame) lands cleanly on top of the 0.5-thick slab
  const fallingPlayer = createInitialPlayerState(world);
  fallingPlayer.x = fx + 0.5;
  fallingPlayer.y = slabY + 0.9;
  fallingPlayer.z = fz + 0.5;
  fallingPlayer.vy = -32;
  fallingPlayer.onGround = false;
  const events = createPhysicsEvents();
  stepPlayerPhysics(fallingPlayer, IDLE_INPUT, world, 0.05, 'survival', events);

  assert.equal(fallingPlayer.onGround, true, 'Player should land cleanly on thin slab instead of tunneling');
  assert.ok(
    Math.abs(fallingPlayer.y - (slabY + 0.5)) < 1e-3,
    `Expected player Y at slab top (${slabY + 0.5}), got ${fallingPlayer.y}`,
  );
  assert.equal(fallingPlayer.vy, 0);

  // Case 2: High-speed horizontal flight/sprint into a closed WoodenDoor (0.1875 thick) does not tunnel through
  const floorY = 40;
  for (let dx = -2; dx <= 3; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      world.setBlock(fx + dx, floorY - 1, fz + dz, BlockId.Stone, false);
    }
  }
  // Place a closed wooden door at (fx + 1, floorY..floorY+1, fz) with West edge (X = fx + 1..fx + 1.1875, state = 3)
  world.setBlock(fx + 1, floorY, fz, BlockId.WoodenDoor, false);
  world.setBlock(fx + 1, floorY + 1, fz, BlockId.WoodenDoorTop, false);
  world.setBlockState(fx + 1, floorY, fz, 3);
  world.setBlockState(fx + 1, floorY + 1, fz, 3);

  const flyingPlayer = createInitialPlayerState(world);
  flyingPlayer.x = fx + 0.65;
  flyingPlayer.y = floorY;
  flyingPlayer.z = fz + 0.5;
  flyingPlayer.flying = true;
  flyingPlayer.vx = 14;
  flyingPlayer.yaw = -Math.PI / 2; // facing +X
  stepPlayerPhysics(
    flyingPlayer,
    { ...IDLE_INPUT, forward: true, sprintHeld: true },
    world,
    0.05,
    'creative',
    events,
  );

  assert.ok(
    flyingPlayer.x + 0.3 <= fx + 1.001,
    `Expected high-speed player to stop before closed thin door at x=${fx + 1}, got player maxX=${flyingPlayer.x + 0.3}`,
  );
  assert.equal(flyingPlayer.vx, 0);
});

test('inventory left-click deposits full stack, right-click drops single items, and close flush refunds everything safely', () => {
  const slots = Array.from({ length: 9 }, () => null) as Array<{ id: BlockId; count: number } | null>;
  const fullStack = createItemSlot(BlockId.Cobblestone, 64);

  // Left-click on empty slot deposits entire stack of 64 immediately
  const leftDrop = applySlotLeftClick(slots, 0, fullStack);
  assert.equal(leftDrop.nextCursor, null);
  assert.equal(leftDrop.nextSlots[0]?.id, BlockId.Cobblestone);
  assert.equal(leftDrop.nextSlots[0]?.count, 64);

  // Left-click same item merges up to 64 with exact remainder in cursor
  const partialSlots = Array.from({ length: 9 }, () => null) as Array<{ id: BlockId; count: number } | null>;
  partialSlots[0] = createItemSlot(BlockId.Cobblestone, 50);
  const leftMerge = applySlotLeftClick(partialSlots, 0, createItemSlot(BlockId.Cobblestone, 30));
  assert.equal(leftMerge.nextSlots[0]?.count, 64);
  assert.equal(leftMerge.nextCursor?.count, 16);

  // Left-click different item swaps cleanly
  const swapRes = applySlotLeftClick(leftMerge.nextSlots, 0, createItemSlot(BlockId.OakPlanks, 12));
  assert.equal(swapRes.nextSlots[0]?.id, BlockId.OakPlanks);
  assert.equal(swapRes.nextSlots[0]?.count, 12);
  assert.equal(swapRes.nextCursor?.id, BlockId.Cobblestone);
  assert.equal(swapRes.nextCursor?.count, 64);

  // Right-click drops exactly 1 item; dragging across 4 empty slots deposits 1 into each
  let rightSlots = Array.from({ length: 9 }, () => null) as Array<{ id: BlockId; count: number } | null>;
  let cursor: { id: BlockId; count: number } | null = createItemSlot(BlockId.Cobblestone, 64);
  const firstRight = applySlotRightClick(rightSlots, 0, cursor);
  rightSlots = firstRight.nextSlots;
  cursor = firstRight.nextCursor;
  assert.equal(rightSlots[0]?.count, 1);
  assert.equal(cursor?.count, 63);

  for (let i = 1; i <= 4; i++) {
    const step = applySlotRightClick(rightSlots, i, cursor);
    rightSlots = step.nextSlots;
    cursor = step.nextCursor;
  }
  for (let i = 0; i <= 4; i++) {
    assert.equal(rightSlots[i]?.id, BlockId.Cobblestone);
    assert.equal(rightSlots[i]?.count, 1);
  }
  assert.equal(cursor?.count, 59);

  // Close flush refunds cursor + crafting grid items into inventory and reports overflow drops when full
  const openInv = Array.from({ length: 4 }, () => null) as Array<{ id: BlockId; count: number } | null>;
  openInv[0] = createItemSlot(BlockId.Cobblestone, 60);
  const flushed = flushContainerItemsToInventory(
    openInv,
    createItemSlot(BlockId.Cobblestone, 10),
    [createItemSlot(BlockId.OakPlanks, 8), null, createItemSlot(BlockId.Torch, 4)],
  );
  assert.equal(flushed.changed, true);
  assert.equal(flushed.overflowDrops.length, 0);
  assert.equal(flushed.nextInventory[0]?.count, 64);
  assert.equal(flushed.nextInventory[1]?.id, BlockId.Cobblestone);
  assert.equal(flushed.nextInventory[1]?.count, 6);
  assert.equal(flushed.nextInventory[2]?.id, BlockId.OakPlanks);
  assert.equal(flushed.nextInventory[2]?.count, 8);
  assert.equal(flushed.nextInventory[3]?.id, BlockId.Torch);
  assert.equal(flushed.nextInventory[3]?.count, 4);

  // Full inventory sends un-storable items to overflowDrops with zero lost items
  const fullInv = [createItemSlot(BlockId.Dirt, 64), createItemSlot(BlockId.Stone, 64)];
  const overflowRes = flushContainerItemsToInventory(
    fullInv,
    createItemSlot(BlockId.Diamond, 3),
    [createItemSlot(BlockId.Torch, 5)],
  );
  assert.equal(overflowRes.changed, true);
  assert.equal(overflowRes.overflowDrops.length, 2);
  assert.equal(overflowRes.overflowDrops[0]?.id, BlockId.Diamond);
  assert.equal(overflowRes.overflowDrops[0]?.count, 3);
  assert.equal(overflowRes.overflowDrops[1]?.id, BlockId.Torch);
  assert.equal(overflowRes.overflowDrops[1]?.count, 5);
});

test('continuous ground snapping eliminates 60Hz/240Hz vertical jitter across flat plains, stone caves, and lower slabs', () => {
  const world = new VoxelWorld('ground-stability-seed', 'superflat');
  world.ensureChunksAround(0, 0, 2);

  // Build 18-block flat grass/stone strip at y = 30 and an adjacent 12-block lower slab strip at y = 35
  const flatY = 30;
  for (let x = -2; x <= 18; x++) {
    for (let z = -1; z <= 1; z++) {
      world.setBlock(x, flatY - 1, z, x % 2 === 0 ? BlockId.Grass : BlockId.Stone, false);
    }
  }
  const slabY = 35;
  for (let x = -2; x <= 14; x++) {
    for (let z = 3; z <= 5; z++) {
      assert.equal(world.placeSlab(x, slabY, z, BlockId.OakSlab, false, false), true);
    }
  }

  assert.equal(GROUND_SNAP_TOLERANCE, 0.08);
  assert.equal(findGroundBelow(world, 0.5, flatY + 0.06, 0.5), flatY);
  assert.equal(findGroundBelow(world, 0.5, flatY + 0.15, 0.5), null);

  // Test walking & sprinting across block seams at 60Hz, 144Hz, and 240Hz
  for (const dt of [1 / 60, 1 / 144, 1 / 240]) {
    const runner = createInitialPlayerState(world);
    runner.x = 0.5;
    runner.y = flatY;
    runner.z = 0.5;
    runner.yaw = -Math.PI / 2; // facing +X
    runner.onGround = true;
    runner.vy = 0;

    const frames = Math.round(1.5 / dt);
    const ev = createPhysicsEvents();
    for (let i = 0; i < frames; i++) {
      stepPlayerPhysics(
        runner,
        { ...IDLE_INPUT, forward: true, sprintHeld: i > frames / 2 },
        world,
        dt,
        'survival',
        ev,
      );
      assert.equal(
        runner.onGround,
        true,
        `onGround must never flicker false on flat ground (dt=${dt.toFixed(4)}, frame=${i})`,
      );
      assert.equal(
        runner.vy,
        0,
        `vy must remain strictly 0 on flat ground (dt=${dt.toFixed(4)}, frame=${i}, vy=${runner.vy})`,
      );
      assert.equal(
        runner.y,
        flatY,
        `player.y must remain rock-solid at ${flatY} across seams (dt=${dt.toFixed(4)}, frame=${i}, y=${runner.y})`,
      );
    }
    assert.ok(runner.x > 6, `Expected runner to travel across multiple block seams, got x=${runner.x}`);
  }

  // Test sprinting across continuous lower slabs (y = slabY + 0.5) at 240Hz with zero vertical jitter
  const slabRunner = createInitialPlayerState(world);
  slabRunner.x = 0.5;
  slabRunner.y = slabY + 0.5;
  slabRunner.z = 4.5;
  slabRunner.yaw = -Math.PI / 2; // facing +X
  slabRunner.onGround = true;
  slabRunner.vy = 0;
  for (let i = 0; i < 240; i++) {
    stepPlayerPhysics(
      slabRunner,
      { ...IDLE_INPUT, forward: true, sprintHeld: true },
      world,
      1 / 240,
      'survival',
    );
    assert.equal(slabRunner.onGround, true);
    assert.equal(slabRunner.vy, 0);
    assert.equal(slabRunner.y, slabY + 0.5);
  }
  assert.ok(slabRunner.x > 4, 'Expected runner to sprint cleanly across lower slab walkway');

  // Walking off a genuine ledge (> 0.08 drop) must still transition cleanly into freefall
  const ledgeWalker = createInitialPlayerState(world);
  ledgeWalker.x = 18.7;
  ledgeWalker.y = flatY;
  ledgeWalker.z = 0.5;
  ledgeWalker.yaw = -Math.PI / 2; // facing +X off the end of x=18 strip
  ledgeWalker.onGround = true;
  for (let i = 0; i < 35; i++) {
    stepPlayerPhysics(ledgeWalker, { ...IDLE_INPUT, forward: true }, world, 1 / 60, 'survival');
  }
  assert.equal(ledgeWalker.onGround, false, 'Player walking off cliff ledge must enter freefall');
  assert.ok(ledgeWalker.y < flatY - 0.5, 'Player must fall below ledge');
});

test('Four-tier Difficulty enforces Peaceful regen/despawn, Easy 10 HP floor, Normal 1 HP floor, and Hard lethal starvation', () => {
  const world = new VoxelWorld('difficulty-rules-seed', 'superflat');
  world.ensureChunksAround(0, 0, 1);
  const flatY = world.findSurfaceY(2.5, 2.5);

  // Normalize unknown difficulty safely
  assert.equal(normalizeDifficulty('hard'), 'hard');
  assert.equal(normalizeDifficulty('bogus'), 'normal');
  assert.equal(DIFFICULTY_META.peaceful.allowHostiles, false);

  // Peaceful: hunger locked at 20, rapid natural health regen, and instant hostile despawn
  const peacefulPlayer = createInitialPlayerState(world);
  peacefulPlayer.x = 2.5;
  peacefulPlayer.y = flatY;
  peacefulPlayer.z = 2.5;
  peacefulPlayer.onGround = true;
  peacefulPlayer.health = 10;
  peacefulPlayer.hunger = 6;
  for (let i = 0; i < 60; i++) {
    stepPlayerPhysics(peacefulPlayer, IDLE_INPUT, world, 0.05, 'survival', undefined, 'peaceful');
  }
  assert.equal(peacefulPlayer.hunger, 20, 'Peaceful must keep hunger permanently full at 20/20');
  assert.ok(peacefulPlayer.health >= 13, `Peaceful should rapidly regen health (got ${peacefulPlayer.health})`);

  const pool = createMobPool();
  spawnMobInPool(pool, 'pig', 2.5, flatY, 2.5);
  spawnMobInPool(pool, 'zombie', 4.5, flatY, 2.5);
  spawnMobInPool(pool, 'creeper', 5.5, flatY, 2.5);
  spawnMobInPool(pool, 'skeleton', 6.5, flatY, 2.5);
  spawnMobInPool(pool, 'spider', 7.5, flatY, 2.5);
  const removed = despawnHostileMobs(pool);
  assert.equal(removed, 4, 'Peaceful must despawn all 4 hostile mob kinds while sparing passive animals');
  assert.equal(pool.filter((m) => m.active && !isHostileMob(m.kind)).length, 1);

  // Easy: starvation drains health down to 10 HP (5 hearts) and stops
  const easyPlayer = createInitialPlayerState(world);
  easyPlayer.x = 2.5;
  easyPlayer.y = flatY;
  easyPlayer.z = 2.5;
  easyPlayer.onGround = true;
  easyPlayer.health = 13;
  easyPlayer.hunger = 0;
  for (let i = 0; i < 400; i++) {
    stepPlayerPhysics(easyPlayer, IDLE_INPUT, world, 0.05, 'survival', undefined, 'easy');
  }
  assert.equal(easyPlayer.health, 10, 'Easy starvation must halt at 10 HP (5 hearts)');
  assert.equal(easyPlayer.dead, false);

  // Normal: starvation stops at 1 HP (half heart)
  const normalPlayer = createInitialPlayerState(world);
  normalPlayer.x = 2.5;
  normalPlayer.y = flatY;
  normalPlayer.z = 2.5;
  normalPlayer.onGround = true;
  normalPlayer.health = 4;
  normalPlayer.hunger = 0;
  for (let i = 0; i < 400; i++) {
    stepPlayerPhysics(normalPlayer, IDLE_INPUT, world, 0.05, 'survival', undefined, 'normal');
  }
  assert.equal(normalPlayer.health, 1, 'Normal starvation must halt at 1 HP (half heart)');
  assert.equal(normalPlayer.dead, false);

  // Hard: lethal starvation kills the player at 0 HP
  const hardPlayer = createInitialPlayerState(world);
  hardPlayer.x = 2.5;
  hardPlayer.y = flatY;
  hardPlayer.z = 2.5;
  hardPlayer.onGround = true;
  hardPlayer.health = 3;
  hardPlayer.hunger = 0;
  for (let i = 0; i < 400; i++) {
    stepPlayerPhysics(hardPlayer, IDLE_INPUT, world, 0.05, 'survival', undefined, 'hard');
    if (hardPlayer.dead) break;
  }
  assert.equal(hardPlayer.health, 0, 'Hard starvation must drain health all the way to 0');
  assert.equal(hardPlayer.dead, true, 'Hard starvation must be lethal');
});

test('Classic Hostile Mobs: Creeper fuse/defuse/blast, Skeleton archery, Spider day-neutral & wall-climb, Hard Zombie door break, Shield mitigation', () => {
  const world = new VoxelWorld('hostile-mobs-seed', 'superflat');
  world.ensureChunksAround(0, 0, 1);
  const flatY = world.findSurfaceY(0.5, 0.5);
  const player = createInitialPlayerState(world);
  player.x = 0.5;
  player.y = flatY;
  player.z = 0.5;
  player.onGround = true;
  player.health = 20;

  // 1. Creeper fuse trigger (<3 blocks), defuse (>5.5 blocks), and 1.5s detonation
  const creeperPool = createMobPool();
  const creeper = spawnMobInPool(creeperPool, 'creeper', 2.4, flatY, 0.5);
  assert.ok(creeper);
  assert.equal(getMobDisplayName('creeper'), 'Creeper');
  assert.equal(getMobDropItem('creeper').id, BlockId.Gunpowder);

  const events = createMobStepEvents();
  stepMobs(creeperPool, world, player, 0.85, 0.05, 'survival', events, 'normal');
  assert.equal(events.creeperHissed, true, 'Creeper within 3 blocks should trigger hiss sound');
  assert.ok(creeper.fuseTimer > 0, 'Creeper fuse timer should start counting');

  // Move player far away (>5.5 blocks): Creeper defuses
  player.x = 9.0;
  for (let i = 0; i < 6; i++) {
    stepMobs(creeperPool, world, player, 0.85, 0.05, 'survival', events, 'normal');
  }
  assert.equal(creeper.fuseTimer, 0, 'Creeper should defuse when player retreats past 5.5 blocks');

  // Move player back within 2 blocks and advance 1.6s: Creeper explodes
  player.x = 0.5;
  let exploded = false;
  for (let i = 0; i < 40; i++) {
    stepMobs(creeperPool, world, player, 0.85, 0.05, 'survival', events, 'normal');
    if (events.explosionCount > 0) {
      exploded = true;
      break;
    }
  }
  assert.equal(exploded, true, 'Creeper must detonate after 1.5s fuse');
  assert.equal(creeper.active, false, 'Detonated Creeper must deactivate');

  // 2. Skeleton fires arrows at ranged distance (10 blocks) and burns in sunlight
  const skelPool = createMobPool();
  const skel = spawnMobInPool(skelPool, 'skeleton', 10.5, flatY, 0.5);
  assert.ok(skel);
  assert.equal(getMobDisplayName('skeleton'), 'Skeleton');
  assert.equal(getMobDropItem('skeleton').id, BlockId.Bone);
  assert.equal(getMobBonusDropItem('skeleton')?.id, BlockId.Arrow);

  let shotCount = 0;
  for (let i = 0; i < 50; i++) {
    stepMobs(skelPool, world, player, 0.85, 0.05, 'survival', events, 'normal');
    shotCount += events.arrowShotCount;
  }
  assert.ok(shotCount >= 1, 'Skeleton should fire ballistic arrows toward player at mid range');

  const hpBeforeSun = skel.hp;
  for (let i = 0; i < 30; i++) {
    stepMobs(skelPool, world, player, 0.35, 0.05, 'survival', events, 'normal');
  }
  assert.ok(skel.onFire || skel.hp < hpBeforeSun, 'Skeleton must burn in daytime sunlight');

  // 3. Spider is neutral in daytime unless provoked, hostile at night, and climbs vertical walls
  const spiderPool = createMobPool();
  const spider = spawnMobInPool(spiderPool, 'spider', 3.5, flatY, 0.5);
  assert.ok(spider);
  assert.equal(getMobDisplayName('spider'), 'Spider');
  assert.equal(getMobDropItem('spider').id, BlockId.String);

  player.health = 20;
  for (let i = 0; i < 20; i++) {
    stepMobs(spiderPool, world, player, 0.35, 0.05, 'survival', events, 'normal');
  }
  assert.equal(player.health, 20, 'Unprovoked Spider must stay neutral in daytime');

  // Place a 3-block vertical wall between Spider and Player at night: Spider climbs vertically
  for (let y = flatY; y < flatY + 3; y++) {
    for (let z = -2; z <= 2; z++) {
      world.setBlock(2, y, z, BlockId.Stone, false);
    }
  }
  spider.x = 3.75;
  spider.y = flatY;
  spider.z = 0.5;
  for (let i = 0; i < 30; i++) {
    stepMobs(spiderPool, world, player, 0.85, 0.05, 'survival', events, 'normal');
  }
  assert.ok(spider.y > flatY + 0.5, `Spider should climb vertical wall at night (y=${spider.y})`);

  // 4. Hard Zombie breaks closed Wooden Door, and Shield mitigates melee damage
  const zWorld = new VoxelWorld('zombie-door-seed', 'superflat');
  zWorld.ensureChunksAround(0, 0, 1);
  zWorld.setBlock(2, flatY, 0, BlockId.WoodenDoor, false);
  zWorld.setBlock(2, flatY + 1, 0, BlockId.WoodenDoorTop, false);
  zWorld.setBlockState(2, flatY, 0, 0); // closed door
  zWorld.setBlockState(2, flatY + 1, 0, 0);
  const zPool = createMobPool();
  const zombie = spawnMobInPool(zPool, 'zombie', 3.2, flatY, 0.5);
  assert.ok(zombie);
  assert.equal(getMobDropItem('zombie').id, BlockId.RottenFlesh);
  player.x = 0.5;
  player.y = flatY;
  player.z = 0.5;

  let doorBroken = false;
  for (let i = 0; i < 80; i++) {
    stepMobs(zPool, zWorld, player, 0.85, 0.05, 'survival', events, 'hard');
    if (events.doorBrokenCount > 0) {
      doorBroken = true;
      assert.equal(events.doorsBroken[0].x, 2);
      assert.equal(events.doorsBroken[0].y, flatY);
      assert.equal(events.doorsBroken[0].z, 0);
      break;
    }
  }
  assert.equal(doorBroken, true, 'Zombie on Hard difficulty must bash and break closed Wooden Doors');

  // Shield mitigation check
  const shieldPool = createMobPool();
  const closeZombie = spawnMobInPool(shieldPool, 'zombie', 1.2, flatY, 0.5);
  assert.ok(closeZombie);
  closeZombie.attackCooldown = 0;
  player.health = 20;
  stepMobs(shieldPool, zWorld, player, 0.85, 0.05, 'survival', events, 'hard', true);
  assert.equal(events.shieldBlocked, true, 'Raised Shield must intercept Zombie melee attack');
  assert.ok(player.health >= 18, `Shield should mitigate ~75% of Hard Zombie damage (hp=${player.health})`);
});

test('Survival Armory & Food: Bow, Arrows, Shield, Bread, Gunpowder TNT recipes, Furnace beef/chicken cooking, and audio SFX', () => {
  const s = (id: BlockId) => ({ id, count: 1 });

  // Bow (3 Stick + 3 String)
  const bowGrid = [
    null, s(BlockId.Stick), s(BlockId.String),
    s(BlockId.Stick), null, s(BlockId.String),
    null, s(BlockId.Stick), s(BlockId.String),
  ];
  assert.equal(matchCraftingRecipe(bowGrid, 3)?.output.id, BlockId.Bow);

  // Arrows (Feather + Stick + Cobblestone -> 4 Arrows)
  const arrowGrid = [
    s(BlockId.Cobblestone), null, null,
    s(BlockId.Stick), null, null,
    s(BlockId.Feather), null, null,
  ];
  const arrowMatch = matchCraftingRecipe(arrowGrid, 3);
  assert.equal(arrowMatch?.output.id, BlockId.Arrow);
  assert.equal(arrowMatch?.output.count, 4);

  // Shield (6 OakPlanks + 1 IronIngot)
  const shieldGrid = [
    s(BlockId.OakPlanks), s(BlockId.IronIngot), s(BlockId.OakPlanks),
    s(BlockId.OakPlanks), s(BlockId.OakPlanks), s(BlockId.OakPlanks),
    null, s(BlockId.OakPlanks), null,
  ];
  assert.equal(matchCraftingRecipe(shieldGrid, 3)?.output.id, BlockId.Shield);

  // Bread (3 TallGrass)
  const breadGrid = [
    s(BlockId.TallGrass), s(BlockId.TallGrass), s(BlockId.TallGrass),
    null, null, null,
    null, null, null,
  ];
  assert.equal(matchCraftingRecipe(breadGrid, 3)?.output.id, BlockId.Bread);

  // Furnace smelting RawBeef -> CookedBeef and RawChicken -> CookedChicken
  const furnace = createInitialFurnaceState();
  furnace.input = { id: BlockId.RawBeef, count: 1 };
  furnace.fuel = { id: BlockId.Coal, count: 1 };
  stepFurnace(furnace, SMELT_DURATION_SEC + 0.1);
  assert.equal(furnace.output?.id, BlockId.CookedBeef);

  const furnace2 = createInitialFurnaceState();
  furnace2.input = { id: BlockId.RawChicken, count: 1 };
  furnace2.fuel = { id: BlockId.Coal, count: 1 };
  stepFurnace(furnace2, SMELT_DURATION_SEC + 0.1);
  assert.equal(furnace2.output?.id, BlockId.CookedChicken);

  // Aliases for /give
  assert.equal(resolveItemByName('bow'), BlockId.Bow);
  assert.equal(resolveItemByName('arrows'), BlockId.Arrow);
  assert.equal(resolveItemByName('shield'), BlockId.Shield);
  assert.equal(resolveItemByName('steak'), BlockId.CookedBeef);
  assert.equal(resolveItemByName('bread'), BlockId.Bread);
  assert.equal(resolveItemByName('gunpowder'), BlockId.Gunpowder);

  // New audio SFX methods exist cleanly
  const audio = new VoxelAudio();
  assert.equal(typeof audio.playCreeperHiss, 'function');
  assert.equal(typeof audio.playBowShoot, 'function');
  assert.equal(typeof audio.playArrowHit, 'function');
  assert.equal(typeof audio.playShieldBlock, 'function');
  assert.equal(typeof audio.playChew, 'function');
  assert.equal(typeof audio.playBurp, 'function');
});

test('MultiplayerRoomHub persists difficulty to disk, syncs /difficulty OP command, and clears hostiles on Peaceful', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wac-mp-diff-'));
  try {
    let fakeNow = 5_000_000;
    const hub = new MultiplayerRoomHub({
      adminSecret: 'diff-admin-99',
      nowFn: () => fakeNow,
      savedWorldsDir: tempDir,
      persistenceEnabled: true,
    });

    const makePeer = (id: string) => {
      const inbox: Array<Record<string, unknown>> = [];
      const peer = {
        id,
        inbox,
        send: (payload: string) => {
          inbox.push(JSON.parse(payload));
        },
        lastOf: (type: string) => [...inbox].reverse().find((m) => m.type === type),
      };
      hub.registerPeer(peer);
      return peer;
    };

    const host = makePeer('diff-host');
    hub.handleMessage(
      host.id,
      JSON.stringify({
        type: 'create_room',
        name: 'Hardcore Realm',
        seed: 'hard-seed-1',
        worldType: 'default',
        gameMode: 'survival',
        difficulty: 'hard',
        adminSecret: 'diff-admin-99',
      }),
    );
    const created = host.lastOf('room_created') as { room: { id: string; difficulty: string } };
    assert.equal(created.room.difficulty, 'hard');
    const roomId = created.room.id;

    hub.handleMessage(
      host.id,
      JSON.stringify({
        type: 'join_room',
        roomId,
        playerName: 'Admin',
        adminSecret: 'diff-admin-99',
      }),
    );
    const joined = host.lastOf('joined') as { difficulty: string };
    assert.equal(joined.difficulty, 'hard');

    // Add a hostile mob into the room, then switch to Peaceful via /difficulty
    const room = hub.rooms.get(roomId)!;
    room.mobs.set(999, {
      id: 999,
      kind: 'creeper',
      x: 4,
      y: 40,
      z: 4,
      vx: 0,
      vz: 0,
      jumpOffset: 0,
      vy: 0,
      yaw: 0,
      hp: 20,
      maxHp: 20,
      sheared: false,
      hurtUntil: 0,
      aiTimer: 2,
      dirX: 0,
      dirZ: 0,
      attackCooldown: 0,
    });
    hub.handleMessage(host.id, JSON.stringify({ type: 'chat', text: '/difficulty peaceful' }));
    assert.equal(room.difficulty, 'peaceful');
    assert.equal(room.mobs.has(999), false, 'Switching MP room to Peaceful must immediately clear hostiles');
    assert.equal((host.lastOf('difficulty_changed') as { difficulty: string })?.difficulty, 'peaceful');

    // Switch to Easy via direct set_difficulty message, save to disk, sleep, wake, and verify restored difficulty
    hub.handleMessage(host.id, JSON.stringify({ type: 'set_difficulty', difficulty: 'easy' }));
    assert.equal(room.difficulty, 'easy');
    await hub.autoSaveDirtyRooms();

    hub.handleMessage(host.id, JSON.stringify({ type: 'leave_room' }));
    fakeNow += EMPTY_ROOM_GC_MS + 50;
    assert.equal(hub.cleanupExpiredRooms(), 1);

    const savedList = hub.listSavedWorlds();
    assert.equal(savedList[0]?.difficulty, 'easy');

    const woken = hub.wakeSavedWorld(roomId, 'diff-admin-99');
    assert.equal(woken.ok, true);
    assert.equal(woken.room?.difficulty, 'easy');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('Nighttime mob burning bug fix: undead burn strictly in daytime (0..12000), under open sky, dry, and without helmet', () => {
  const world = new VoxelWorld('burn-rules-seed', 'superflat');
  world.ensureChunksAround(0, 0, 1);
  const flatY = world.findSurfaceY(0.5, 0.5);

  assert.equal(getWorldTimeTicks(0.25), 6000);
  assert.equal(getWorldTimeTicks(0.55), 13200);
  assert.equal(isDaytimeWorldTime(0), true);
  assert.equal(isDaytimeWorldTime(6000), true);
  assert.equal(isDaytimeWorldTime(12000), true);
  assert.equal(isDaytimeWorldTime(12001), false);
  assert.equal(isDaytimeWorldTime(18000), false);
  assert.equal(isDaytimeWorldTime(23999), false);

  const player = createInitialPlayerState(world);
  player.x = 20.5;
  player.y = flatY;
  player.z = 20.5;
  player.onGround = true;

  const pool = createMobPool();
  const zombie = spawnMobInPool(pool, 'zombie', 2.5, flatY, 2.5)!;
  const skel = spawnMobInPool(pool, 'skeleton', 4.5, flatY, 2.5)!;
  const armoredZombie = spawnMobInPool(pool, 'zombie', 6.5, flatY, 2.5)!;
  armoredZombie.hasHelmet = true;

  // Rule 1: During night (13200 = 0.55 and 20400 = 0.85), Zombies and Skeletons NEVER burn
  assert.equal(shouldMobBurnInDaylight(zombie, world, 13200, false), false);
  assert.equal(shouldMobBurnInDaylight(skel, world, 20400, false), false);
  const nightEvents = createMobStepEvents();
  const zHpBeforeNight = zombie.hp;
  const sHpBeforeNight = skel.hp;
  for (let i = 0; i < 40; i++) {
    stepMobs(pool, world, player, 0.85, 0.05, 'survival', nightEvents, 'normal');
  }
  assert.equal(zombie.onFire, false, 'Zombie must NEVER burn at night (timeOfDay=0.85)');
  assert.equal(skel.onFire, false, 'Skeleton must NEVER burn at night (timeOfDay=0.85)');
  assert.equal(zombie.hp, zHpBeforeNight);
  assert.equal(skel.hp, sHpBeforeNight);

  // Rule 2: Solid roof overhead blocks sky -> no daytime burning
  zombie.x = 2.5;
  zombie.y = flatY;
  zombie.z = 2.5;
  world.setBlock(2, flatY + 4, 2, BlockId.Stone, false);
  assert.equal(shouldMobBurnInDaylight(zombie, world, 6000, false), false);
  world.setBlock(2, flatY + 4, 2, BlockId.Air, false);

  // Rule 3: Water submerged -> no daytime burning; Rain -> no daytime burning
  assert.equal(shouldMobBurnInDaylight(zombie, world, 6000, true), false);
  world.setBlock(2, flatY, 2, BlockId.Water, false);
  assert.equal(shouldMobBurnInDaylight(zombie, world, 6000, false), false);
  world.setBlock(2, flatY, 2, BlockId.Air, false);

  // Rule 4: Wearing helmet -> protected from daytime burning
  assert.equal(shouldMobBurnInDaylight(armoredZombie, world, 6000, false), false);
  assert.equal(shouldMobBurnInDaylight(zombie, world, 6000, false), true);
  assert.equal(shouldMobBurnInDaylight(skel, world, 6000, false), true);

  // Advance daytime ticks: unarmored zombie & skeleton ignite, armored zombie does not
  const dayEvents = createMobStepEvents();
  for (let i = 0; i < 30; i++) {
    stepMobs(pool, world, player, 0.25, 0.05, 'survival', dayEvents, 'normal');
  }
  assert.equal(zombie.onFire, true, 'Unarmored zombie under open midday sky must burn');
  assert.equal(skel.onFire, true, 'Unarmored skeleton under open midday sky must burn');
  assert.equal(armoredZombie.onFire, false, 'Helmet-wearing zombie must NOT burn in sunlight');
});

test('Full Armor & Offhand Shield system: crafting, equip validation, damage reduction, wear, shield block, and cow leather drop', () => {
  const s = (id: BlockId) => ({ id, count: 1 });

  // Cow bonus loot yields Leather
  assert.equal(getMobBonusDropItem('cow', () => 0.2)?.id, BlockId.Leather);

  // Crafting recipes for Leather, Iron, and Diamond armor
  const helmGrid = [
    s(BlockId.Diamond), s(BlockId.Diamond), s(BlockId.Diamond),
    s(BlockId.Diamond), null, s(BlockId.Diamond),
    null, null, null,
  ];
  assert.equal(matchCraftingRecipe(helmGrid, 3)?.output.id, BlockId.DiamondHelmet);

  const chestGrid = [
    s(BlockId.IronIngot), null, s(BlockId.IronIngot),
    s(BlockId.IronIngot), s(BlockId.IronIngot), s(BlockId.IronIngot),
    s(BlockId.IronIngot), s(BlockId.IronIngot), s(BlockId.IronIngot),
  ];
  assert.equal(matchCraftingRecipe(chestGrid, 3)?.output.id, BlockId.IronChestplate);

  const legsGrid = [
    s(BlockId.Leather), s(BlockId.Leather), s(BlockId.Leather),
    s(BlockId.Leather), null, s(BlockId.Leather),
    s(BlockId.Leather), null, s(BlockId.Leather),
  ];
  assert.equal(matchCraftingRecipe(legsGrid, 3)?.output.id, BlockId.LeatherLeggings);

  const bootsGrid = [
    null, null, null,
    s(BlockId.Diamond), null, s(BlockId.Diamond),
    s(BlockId.Diamond), null, s(BlockId.Diamond),
  ];
  assert.equal(matchCraftingRecipe(bootsGrid, 3)?.output.id, BlockId.DiamondBoots);

  // Armor slot validation & shift-equip + offhand shield equip
  assert.equal(canPlaceInArmorSlot(0, createItemSlot(BlockId.DiamondHelmet, 1)), true);
  assert.equal(canPlaceInArmorSlot(0, createItemSlot(BlockId.DiamondBoots, 1)), false);
  assert.equal(canPlaceInArmorSlot(3, createItemSlot(BlockId.DiamondBoots, 1)), true);

  let armor = createEmptyArmorSlots();
  let offhand: ReturnType<typeof createItemSlot> | null = null;
  const inv = Array.from({ length: 36 }, () => null) as Array<ReturnType<typeof createItemSlot> | null>;
  inv[0] = createItemSlot(BlockId.DiamondHelmet, 1); // +3
  inv[1] = createItemSlot(BlockId.DiamondChestplate, 1); // +8
  inv[2] = createItemSlot(BlockId.Shield, 1);

  const eq1 = tryShiftEquipFromInventory(inv, 0, armor, offhand);
  assert.equal(eq1.equipped, true);
  assert.equal(eq1.nextInventory[0], null);
  const eq2 = tryShiftEquipFromInventory(eq1.nextInventory, 1, eq1.nextArmor, eq1.nextOffhand);
  assert.equal(eq2.equipped, true);
  const eq3 = tryShiftEquipFromInventory(eq2.nextInventory, 2, eq2.nextArmor, eq2.nextOffhand);
  assert.equal(eq3.equipped, true);
  assert.equal(eq3.nextOffhand?.id, BlockId.Shield);
  armor = eq3.nextArmor;
  offhand = eq3.nextOffhand;
  assert.equal(computeTotalArmorPoints(armor), 11, 'Diamond Helmet (3) + Chestplate (8) = 11 armor points');

  // Direct armor & offhand slot click round-trip
  const clickOff = applyOffhandSlotClick(offhand, null, 0);
  assert.equal(clickOff.changed, true);
  assert.equal(clickOff.nextOffhand, null);
  assert.equal(clickOff.nextCursor?.id, BlockId.Shield);
  const armorPick = applyArmorSlotClick(armor, 0, null);
  assert.equal(armorPick.nextCursor?.id, BlockId.DiamondHelmet);

  // Full Diamond Armor (20/20 points) reduces incoming damage by 80%
  const fullDiamond = [
    createItemSlot(BlockId.DiamondHelmet, 1),
    createItemSlot(BlockId.DiamondChestplate, 1),
    createItemSlot(BlockId.DiamondLeggings, 1),
    createItemSlot(BlockId.DiamondBoots, 1),
  ];
  assert.equal(computeTotalArmorPoints(fullDiamond), 20);
  assert.equal(applyArmorReduction(10, 20), 2);
  assert.equal(applyArmorReduction(10, 0), 10);

  // Armor durability wear breaks fragile piece at 0 durability
  const fragileArmor = [
    { id: BlockId.LeatherHelmet, count: 1, durability: 1 },
    createItemSlot(BlockId.IronChestplate, 1),
    null,
    null,
  ];
  const wornRes = damageArmorSlots(fragileArmor, 1);
  assert.equal(wornRes.changed, true);
  assert.equal(wornRes.brokeNames.length, 1);
  assert.equal(wornRes.nextArmor[0], null);
  assert.equal(wornRes.nextArmor[1]?.durability, (createItemSlot(BlockId.IronChestplate, 1).durability ?? 0) - 1);

  // Offhand/mainhand Shield blocks 100% of zombie melee damage (0 damage taken)
  const world = new VoxelWorld('shield-block-seed', 'superflat');
  world.ensureChunksAround(0, 0, 1);
  const flatY = world.findSurfaceY(0.5, 0.5);
  const player = createInitialPlayerState(world);
  player.x = 0.5;
  player.y = flatY;
  player.z = 0.5;
  player.health = 20;
  const zPool = createMobPool();
  const zombie = spawnMobInPool(zPool, 'zombie', 1.1, flatY, 0.5)!;
  zombie.attackCooldown = 0;
  const ev = createMobStepEvents();
  stepMobs(zPool, world, player, 0.85, 0.05, 'survival', ev, 'hard', true, 11);
  assert.equal(ev.shieldBlocked, true);
  assert.equal(player.health, 20, 'Raised Shield must block 100% of melee attack damage');
});

test('Hostile Mob Spawner overhaul: 24-64 annular spawns, 76-block despawn, 35/25/25/15 weights, difficulty caps, and server equipment/night sync', async () => {
  // Difficulty caps
  assert.equal(getHostileCap('peaceful'), 0);
  assert.equal(getHostileCap('easy'), 15);
  assert.equal(getHostileCap('normal'), 25);
  assert.equal(getHostileCap('hard'), 35);
  assert.equal(HOSTILE_DESPAWN_RADIUS, 76);

  // Annular ring stays strictly inside [24, 64]
  for (let i = 0; i < 60; i++) {
    const off = sampleAnnularSpawnOffset(() => (i * 0.6180339887) % 1, 24, 64);
    assert.ok(off.distance >= 23.999 && off.distance <= 64.001, `Expected 24..64 distance, got ${off.distance}`);
  }

  // Weighted hostile roll matches 35% Zombie / 25% Creeper / 25% Skeleton / 15% Spider
  assert.equal(rollHostileMobKind(() => 0.10), 'zombie');
  assert.equal(rollHostileMobKind(() => 0.45), 'creeper');
  assert.equal(rollHostileMobKind(() => 0.72), 'skeleton');
  assert.equal(rollHostileMobKind(() => 0.92), 'spider');

  // Multiplayer server: nighttime zombie NEVER burns, equipment syncs & persists, /give supports 101..113
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wac-mp-gear-'));
  try {
    let fakeNow = 9_000_000;
    const hub = new MultiplayerRoomHub({
      adminSecret: 'gear-admin-77',
      nowFn: () => fakeNow,
      savedWorldsDir: tempDir,
      persistenceEnabled: true,
    });

    const inbox: Array<Record<string, unknown>> = [];
    const host = {
      id: 'gear-host',
      send: (payload: string) => inbox.push(JSON.parse(payload)),
    };
    hub.registerPeer(host);
    hub.handleMessage(
      host.id,
      JSON.stringify({
        type: 'create_room',
        name: 'Armory Realm',
        seed: 'armory-1',
        worldType: 'default',
        gameMode: 'survival',
        difficulty: 'normal',
        adminSecret: 'gear-admin-77',
      }),
    );
    const created = inbox.find((m) => m.type === 'room_created') as { room: { id: string } };
    const roomId = created.room.id;
    hub.handleMessage(
      host.id,
      JSON.stringify({ type: 'join_room', roomId, playerName: 'Knight', adminSecret: 'gear-admin-77' }),
    );

    const room = hub.rooms.get(roomId)!;
    // Set strict night (18000) and verify zombie takes zero sun burn damage over several ticks
    room.worldTime = 18000;
    room.mobs.set(500, {
      id: 500,
      kind: 'zombie',
      x: 30,
      y: 30,
      z: 0,
      vx: 0,
      vz: 0,
      jumpOffset: 0,
      vy: 0,
      yaw: 0,
      hp: 20,
      maxHp: 20,
      sheared: false,
      hasHelmet: false,
      hurtUntil: 0,
      aiTimer: 2,
      dirX: 0,
      dirZ: 0,
      attackCooldown: 1,
    });
    for (let t = 0; t < 10; t++) {
      fakeNow += 200;
      hub.tickRooms(fakeNow);
    }
    assert.equal(room.mobs.get(500)?.hp, 20, 'Server nighttime zombie must NEVER suffer sunlight burn');

    // Sync armor + offhand and verify persistence across sleep/wake
    const invSlots = Array.from({ length: 36 }, () => null) as Array<{ id: number; count: number } | null>;
    invSlots[0] = { id: BlockId.IronSword, count: 1 };
    const armorSlots = [
      { id: BlockId.DiamondHelmet, count: 1, durability: 363 },
      { id: BlockId.IronChestplate, count: 1, durability: 240 },
      null,
      null,
    ];
    const offhandSlot = { id: BlockId.Shield, count: 1, durability: 336 };
    hub.handleMessage(
      host.id,
      JSON.stringify({ type: 'inventory_sync', slots: invSlots, armor: armorSlots, offhand: offhandSlot }),
    );

    // /give diamond_helmet works on server
    hub.handleMessage(host.id, JSON.stringify({ type: 'chat', text: '/give Knight diamond_helmet 1' }));
    const given = [...inbox].reverse().find((m) => m.type === 'give_item') as { itemId: number } | undefined;
    assert.equal(given?.itemId, BlockId.DiamondHelmet);

    await hub.autoSaveDirtyRooms();
    hub.handleMessage(host.id, JSON.stringify({ type: 'leave_room' }));
    fakeNow += EMPTY_ROOM_GC_MS + 50;
    assert.equal(hub.cleanupExpiredRooms(), 1);

    assert.equal(hub.wakeSavedWorld(roomId, 'gear-admin-77').ok, true);
    const rejoinInbox: Array<Record<string, unknown>> = [];
    hub.registerPeer({ id: 'knight-2', send: (p) => rejoinInbox.push(JSON.parse(p)) });
    hub.handleMessage('knight-2', JSON.stringify({ type: 'join_room', roomId, playerName: 'Knight' }));
    const joined = rejoinInbox.find((m) => m.type === 'joined') as {
      armor?: Array<{ id: number } | null>;
      offhand?: { id: number } | null;
    };
    assert.equal(joined.armor?.[0]?.id, BlockId.DiamondHelmet);
    assert.equal(joined.armor?.[1]?.id, BlockId.IronChestplate);
    assert.equal(joined.offhand?.id, BlockId.Shield);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('Nether Portal 4x5 Obsidian frame ignites, builds safe return portal, and Nether generates crimson terrain', () => {
  const world = new VoxelWorld('nether-portal-test', 'superflat', 'overworld');
  world.ensureChunksAround(0, 0, 1);

  // Build 4x5 vertical Obsidian frame along X at z=6, x=2..5, y=4..8
  for (let x = 2; x <= 5; x++) {
    for (let y = 4; y <= 8; y++) {
      const border = x === 2 || x === 5 || y === 4 || y === 8;
      world.setBlock(x, y, 6, border ? BlockId.Obsidian : BlockId.Air);
    }
  }

  const voxelAccess = {
    getBlock: (x: number, y: number, z: number) => world.getBlockInt(x, y, z),
    getBlockState: (x: number, y: number, z: number) => world.getBlockState(x, y, z),
    setBlock: (x: number, y: number, z: number, id: BlockId, state = 0) => {
      if (state !== undefined) world.setBlockState(x, y, z, state);
      return world.setBlock(x, y, z, id);
    },
  };

  const detected = detectObsidianPortalFrame(voxelAccess, 3, 5, 6);
  assert.ok(detected, '4x5 vertical Obsidian frame must be detected');
  assert.equal(detected.width, 2);
  assert.equal(detected.height, 3);
  assert.equal(detected.interiorBlocks.length, 6);

  const ignited = tryIgniteNetherPortal(voxelAccess, 3, 5, 6);
  assert.ok(ignited, 'Igniting interior must fill frame with NetherPortal blocks');
  assert.equal(world.getBlockInt(3, 5, 6), BlockId.NetherPortal);
  assert.equal(world.getBlockInt(4, 7, 6), BlockId.NetherPortal);

  // Nether dimension terrain generation + safe return portal
  const nether = new VoxelWorld('nether-portal-test', 'default', 'nether');
  nether.ensureChunksAround(0, 0, 1);
  let sawNetherrack = false;
  let sawLavaOrSoulSand = false;
  for (let x = -12; x <= 12; x++) {
    for (let z = -12; z <= 12; z++) {
      for (let y = 2; y <= 46; y++) {
        const b = nether.getBlockInt(x, y, z);
        if (b === BlockId.Netherrack) sawNetherrack = true;
        if (b === BlockId.Lava || b === BlockId.SoulSand || b === BlockId.Glowstone) {
          sawLavaOrSoulSand = true;
        }
      }
    }
  }
  assert.equal(sawNetherrack, true, 'Nether dimension must generate Netherrack caverns');
  assert.equal(sawLavaOrSoulSand, true, 'Nether dimension must contain Lava, Soul Sand, or Glowstone');

  const netherAccess = {
    getBlock: (x: number, y: number, z: number) => nether.getBlockInt(x, y, z),
    getBlockState: (x: number, y: number, z: number) => nether.getBlockState(x, y, z),
    setBlock: (x: number, y: number, z: number, id: BlockId, state = 0) => {
      nether.setBlockState(x, y, z, state);
      return nether.setBlock(x, y, z, id);
    },
  };
  const ret = buildSafeReturnNetherPortal(netherAccess, 0, 22, 0, BlockId.Netherrack);
  assert.equal(nether.getBlockInt(0, 22, 0), BlockId.NetherPortal, 'Return portal interior must be active');
  assert.equal(nether.getBlockInt(-1, 22, 0), BlockId.Obsidian, 'Return portal must have Obsidian pillars');
  assert.equal(nether.getBlockInt(Math.floor(ret.spawnX), Math.floor(ret.spawnY), Math.floor(ret.spawnZ)), BlockId.Air);
});

test('The End generates End Stone island & Obsidian pillars, End Portal activates, Endermen react to gaze/water, and Ender Dragon boss loop completes', () => {
  // 1. End Portal Frame activation (12-frame 3x3 ring)
  const overworld = new VoxelWorld('end-portal-test', 'superflat', 'overworld');
  overworld.ensureChunksAround(0, 0, 1);
  const owAccess = {
    getBlock: (x: number, y: number, z: number) => overworld.getBlockInt(x, y, z),
    getBlockState: (x: number, y: number, z: number) => overworld.getBlockState(x, y, z),
    setBlock: (x: number, y: number, z: number, id: BlockId, state = 0) => {
      overworld.setBlockState(x, y, z, state);
      return overworld.setBlock(x, y, z, id);
    },
  };
  const frameCoords: Array<[number, number]> = [];
  for (let d = -1; d <= 1; d++) {
    frameCoords.push([d, -2], [d, 2], [-2, d], [2, d]);
  }
  for (let i = 0; i < frameCoords.length; i++) {
    const [fx, fz] = frameCoords[i];
    overworld.setBlock(fx, 5, fz, BlockId.EndPortalFrame);
    overworld.setBlockState(fx, 5, fz, i < frameCoords.length - 1 ? 1 : 0);
  }
  const [lastX, lastZ] = frameCoords[frameCoords.length - 1];
  const act = tryInsertEyeAndActivateEndPortal(owAccess, lastX, 5, lastZ);
  assert.equal(act.inserted, true);
  assert.equal(act.portalActivated, true, 'Inserting final Eye of Ender must activate 3x3 End Portal');
  assert.equal(act.portalBlocks.length, 9);
  assert.equal(overworld.getBlockInt(0, 5, 0), BlockId.EndPortal);

  // 2. The End terrain: End Stone island + Obsidian pillars
  const endWorld = new VoxelWorld('end-portal-test', 'default', 'end');
  endWorld.ensureChunksAround(0, 0, 2);
  assert.equal(endWorld.getBlockInt(0, END_ISLAND_SURFACE_Y - 1, 0), BlockId.EndStone);
  let obsidianCount = 0;
  for (let x = -28; x <= 28; x++) {
    for (let z = -28; z <= 28; z++) {
      if (endWorld.getBlockInt(x, END_ISLAND_SURFACE_Y + 4, z) === BlockId.Obsidian) {
        obsidianCount++;
      }
    }
  }
  assert.ok(obsidianCount >= 8, `The End must feature tall Obsidian pillars (found ${obsidianCount} pillar blocks)`);

  // 3. Enderman: 40 HP, water damage, blink teleport, Ender Pearl drop
  const pool = createMobPool();
  const em = spawnMobInPool(pool, 'enderman', 5.5, END_ISLAND_SURFACE_Y + 0.05, 5.5)!;
  assert.equal(em.maxHp, 40);
  assert.equal(getMobDropItem('enderman', false)?.id, BlockId.EnderPearl);
  endWorld.setBlock(5, END_ISLAND_SURFACE_Y, 5, BlockId.Water);
  const player = createInitialPlayerState(endWorld);
  player.x = 5.5;
  player.y = END_ISLAND_SURFACE_Y + 0.05;
  player.z = 12.5;
  const ev = createMobStepEvents();
  stepMobs(pool, endWorld, player, 0.5, 0.05, 'survival', ev, 'normal');
  assert.ok(em.hp < 40, 'Enderman submerged in water must take damage');

  // 4. Ender Dragon boss fight -> death explosion -> Exit Bedrock Fountain + Dragon Egg
  const dragon = createEnderDragonState(false);
  assert.equal(dragon.hp, END_DRAGON_MAX_HP);
  const hit1 = damageEnderDragon(dragon, 50);
  assert.equal(hit1.dealt, true);
  assert.equal(hit1.killedNow, false);
  assert.equal(dragon.hp, 150);

  const kill = damageEnderDragon(dragon, 200);
  assert.equal(kill.killedNow, true);
  assert.equal(dragon.phase, 'dying');

  let finishedDying = false;
  for (let i = 0; i < 60; i++) {
    const dev = stepEnderDragon(dragon, 0.08, { x: 0, y: END_ISLAND_SURFACE_Y + 1, z: 10 }, 1.0);
    if (dev.justFinishedDying) finishedDying = true;
  }
  assert.equal(finishedDying, true, 'Ender Dragon must finish dying sequence');
  assert.equal(dragon.defeated, true);

  const endAccess = {
    getBlock: (x: number, y: number, z: number) => endWorld.getBlockInt(x, y, z),
    getBlockState: (x: number, y: number, z: number) => endWorld.getBlockState(x, y, z),
    setBlock: (x: number, y: number, z: number, id: BlockId, state = 0) => {
      endWorld.setBlockState(x, y, z, state);
      return endWorld.setBlock(x, y, z, id);
    },
  };
  const fountain = buildEndExitFountain(endAccess, 0, END_ISLAND_SURFACE_Y, 0);
  assert.equal(endWorld.getBlockInt(fountain.eggPos.x, fountain.eggPos.y, fountain.eggPos.z), BlockId.DragonEgg);
  assert.equal(endWorld.getBlockInt(1, END_ISLAND_SURFACE_Y, 0), BlockId.EndPortal);
});

test('Enchanting Table recipe, 3-tier XP offers, Sharpness/Efficiency/Protection stat buffs, EXP leveling, and 4s natural regen', () => {
  // Enchanting Table 3x3 recipe (Book + 2 Diamond + 4 Obsidian)
  const book = { id: BlockId.Book, count: 1 };
  const dia = { id: BlockId.Diamond, count: 1 };
  const obs = { id: BlockId.Obsidian, count: 1 };
  const match = matchCraftingRecipe([null, book, null, dia, obs, dia, obs, obs, obs], 3);
  assert.equal(match?.output.id, BlockId.EnchantingTable);

  // EXP leveling
  let xp = { xpLevel: 0, xpProgress: 0, xpTotal: 0 };
  const lvlUp = addPlayerXp(xp, xpToNextLevel(0) + xpToNextLevel(1) + xpToNextLevel(2) + 2);
  assert.equal(lvlUp.leveledUp, true);
  assert.equal(lvlUp.next.xpLevel, 3);
  xp = lvlUp.next;

  // Sword Sharpness II transaction consumes 2 levels and boosts melee damage
  const sword = createItemSlot(BlockId.IronSword, 1);
  const swordOffers = getEnchantmentOffers(sword, xp.xpLevel, false);
  assert.equal(swordOffers.length, 3);
  assert.equal(swordOffers[1].enchantment.type, 'sharpness');
  const txSword = performEnchantTransaction(sword, 2, xp, false);
  assert.equal(txSword.ok, true);
  assert.equal(txSword.nextXp.xpLevel, 1);
  assert.equal(getSharpnessBonus(txSword.nextSlot), 5.0);

  // Pickaxe Efficiency III boosts mining speed by 2.6x
  const pick = createItemSlot(BlockId.IronPickaxe, 1);
  const txPick = performEnchantTransaction(pick, 3, { xpLevel: 5, xpProgress: 0, xpTotal: 50 }, false);
  assert.equal(txPick.ok, true);
  assert.equal(getEfficiencyMultiplier(txPick.nextSlot), 2.6);

  // Armor Protection III reduces damage cleanly across equipped armor
  const helm = createItemSlot(BlockId.DiamondHelmet, 1);
  const txHelm = performEnchantTransaction(helm, 3, { xpLevel: 5, xpProgress: 0, xpTotal: 50 }, false);
  assert.equal(txHelm.ok, true);
  const prot = computeArmorProtectionReduction([txHelm.nextSlot, null, null, null]);
  assert.ok(prot >= 0.21 && prot <= 0.23, `Protection III should give 22% reduction (got ${prot})`);

  // Natural regeneration: hunger >= 18 heals +2 HP every 4.0 seconds
  const world = new VoxelWorld('regen-test', 'superflat', 'overworld');
  world.ensureChunksAround(0, 0, 1);
  const player = createInitialPlayerState(world);
  player.health = 14;
  player.hunger = 19;
  player.regenTimer = 0;
  for (let i = 0; i < 85; i++) {
    stepPlayerPhysics(player, IDLE_INPUT, world, 0.05, 'survival', undefined, 'normal');
  }
  assert.ok(player.health >= 16, `Player with hunger >= 18 must naturally regenerate +2 HP after 4.0s (hp=${player.health})`);
});

test('Farming (Hoe -> Farmland -> Water Hydration -> 4-stage Wheat -> Bread) and Fluid reactions (7-block Water + Cobblestone/Obsidian)', () => {
  const world = new VoxelWorld('farm-fluid-test', 'superflat', 'overworld');
  world.ensureChunksAround(0, 0, 1);
  const access = {
    getBlock: (x: number, y: number, z: number) => world.getBlockInt(x, y, z),
    getBlockState: (x: number, y: number, z: number) => world.getBlockState(x, y, z),
    setBlock: (x: number, y: number, z: number, id: BlockId, state = 0) => {
      world.setBlockState(x, y, z, state);
      return world.setBlock(x, y, z, id);
    },
  };

  // Clear surface at y=4 (Grass at y=3)
  world.setBlock(4, 3, 4, BlockId.Grass);
  world.setBlock(4, 4, 4, BlockId.Air);
  world.setBlock(7, 3, 4, BlockId.Water); // 3 blocks away (within 4-block hydration radius)
  assert.equal(isFarmlandHydrated(access, 4, 3, 4), true);

  const till = tillBlockToFarmland(access, 4, 3, 4);
  assert.equal(till.tilled, true);
  assert.equal(till.hydrated, true);
  assert.equal(world.getBlockInt(4, 3, 4), BlockId.Farmland);
  assert.equal(world.getBlockState(4, 3, 4), 1);

  assert.equal(plantWheatSeedsOnFarmland(access, 4, 3, 4), true);
  assert.equal(world.getBlockInt(4, 4, 4), BlockId.WheatCrop);
  assert.equal(world.getBlockState(4, 4, 4), 0);

  // Grow through stages 0 -> 1 -> 2 -> 3
  for (let s = 1; s <= WHEAT_MAX_STAGE; s++) {
    const res = stepWheatCropGrowth(access, 4, 4, 4, () => 0.01);
    assert.equal(res.grew, true);
    assert.equal(res.newStage, s);
  }
  const drops = getWheatHarvestDrops(WHEAT_MAX_STAGE, () => 0.5);
  assert.equal(drops[0].id, BlockId.Wheat);
  assert.equal(drops[1].id, BlockId.WheatSeeds);
  assert.ok(drops[1].count >= 1 && drops[1].count <= 3);

  // 3 Wheat crafts Bread
  const wheat = { id: BlockId.Wheat, count: 1 };
  assert.equal(matchCraftingRecipe([wheat, wheat, wheat, null, null, null, null, null, null], 3)?.output.id, BlockId.Bread);

  // Fluid collision rules: Lava source (0) + Water = Obsidian; flowing Lava (>0) + Water = Cobblestone
  assert.equal(resolveFluidCollisionResult(0), BlockId.Obsidian);
  assert.equal(resolveFluidCollisionResult(2), BlockId.Cobblestone);

  // Live world fluid simulation: Cobblestone generator + Obsidian reaction
  for (let x = -2; x <= 4; x++) {
    for (let z = -2; z <= 4; z++) {
      world.setBlock(x, 5, z, BlockId.Stone);
    }
  }
  world.setBlock(0, 6, 0, BlockId.Water);
  world.setBlockState(0, 6, 0, 0);
  world.setBlock(1, 6, 0, BlockId.Lava);
  world.setBlockState(1, 6, 0, 2); // flowing lava
  world.setBlock(0, 6, 1, BlockId.Lava);
  world.setBlockState(0, 6, 1, 0); // stationary lava source
  world.enqueueWaterAround(0, 6, 0);
  world.stepWaterFlow(24);
  assert.equal(world.getBlockInt(1, 6, 0), BlockId.Cobblestone, 'Water contacting flowing Lava must form Cobblestone');
  assert.equal(world.getBlockInt(0, 6, 1), BlockId.Obsidian, 'Water contacting stationary Lava source must form Obsidian');
  assert.ok(world.pendingFluidReactions.length >= 2, 'Fluid reactions should queue steam/hiss SFX events');
});

test('Multiplayer server syncs enchanted slots, endgame /give IDs 114..135, dimension changes, and shared Ender Dragon HP/defeat', () => {
  const hub = new MultiplayerRoomHub({ adminSecret: 'endgame-op-99', persistenceEnabled: false });
  const inboxA: Array<Record<string, unknown>> = [];
  const inboxB: Array<Record<string, unknown>> = [];
  hub.registerPeer({ id: 'pA', send: (p) => inboxA.push(JSON.parse(p)) });
  hub.registerPeer({ id: 'pB', send: (p) => inboxB.push(JSON.parse(p)) });

  hub.handleMessage(
    'pA',
    JSON.stringify({ type: 'create_room', name: 'Endgame Realm', seed: 'end-1', gameMode: 'survival', adminSecret: 'endgame-op-99' }),
  );
  const roomId = (inboxA.find((m) => m.type === 'room_created') as { room: { id: string } }).room.id;
  hub.handleMessage('pA', JSON.stringify({ type: 'join_room', roomId, playerName: 'Alex', adminSecret: 'endgame-op-99' }));
  hub.handleMessage('pB', JSON.stringify({ type: 'join_room', roomId, playerName: 'Steve' }));

  // /give enchanting_table works
  hub.handleMessage('pA', JSON.stringify({ type: 'chat', text: '/give Alex enchanting_table 1' }));
  const given = [...inboxA].reverse().find((m) => m.type === 'give_item') as { itemId: number } | undefined;
  assert.equal(given?.itemId, BlockId.EnchantingTable);

  // Enchanted sword preserved in inventory_sync
  const slots = Array.from({ length: 36 }, () => null as unknown);
  slots[0] = { id: BlockId.IronSword, count: 1, durability: 250, enchantments: [{ type: 'sharpness', level: 3 }] };
  hub.handleMessage('pA', JSON.stringify({ type: 'inventory_sync', slots }));
  const stored = hub.rooms.get(roomId)?.playerInventories.get('alex')?.[0];
  assert.deepEqual(stored?.enchantments, [{ type: 'sharpness', level: 3 }]);

  // Dimension change to End sends dragon_state; dragon_hit broadcasts shared HP/defeat to room
  hub.handleMessage('pA', JSON.stringify({ type: 'dimension_change', dimension: 'end' }));
  const initialDragon = [...inboxA].reverse().find((m) => m.type === 'dragon_state') as { hp: number; defeated: boolean };
  assert.equal(initialDragon.hp, 200);
  assert.equal(initialDragon.defeated, false);

  hub.handleMessage('pA', JSON.stringify({ type: 'dragon_hit', damage: 25 }));
  const syncedB = [...inboxB].reverse().find((m) => m.type === 'dragon_state') as { hp: number; defeated: boolean };
  assert.equal(syncedB.hp, 175);
  assert.equal(syncedB.defeated, false);
});

test('Ender Pearl 5 HP damage + Feather Falling mitigation and Eye of Ender portal homing vector', () => {
  // Base Ender Pearl teleport damage is 5 HP (2.5 hearts)
  assert.equal(computeEnderPearlDamage([null, null, null, null]), 5);

  const bootsLv1 = {
    ...createItemSlot(BlockId.DiamondBoots, 1),
    enchantments: [{ type: 'feather_falling' as const, level: 1 as const }],
  };
  const bootsLv2 = {
    ...createItemSlot(BlockId.DiamondBoots, 1),
    enchantments: [{ type: 'feather_falling' as const, level: 2 as const }],
  };
  const bootsLv3 = {
    ...createItemSlot(BlockId.DiamondBoots, 1),
    enchantments: [{ type: 'feather_falling' as const, level: 3 as const }],
  };

  assert.equal(getEquippedFeatherFallingLevel([null, null, null, bootsLv2]), 2);
  assert.equal(computeEnderPearlDamage([null, null, null, bootsLv1]), 2);
  assert.equal(computeEnderPearlDamage([null, null, null, bootsLv2]), 1);
  assert.equal(computeEnderPearlDamage([null, null, null, bootsLv3]), 0);

  // Boots enchanting offers Feather Falling
  const offers = getEnchantmentOffers(createItemSlot(BlockId.IronBoots, 1), 10, false);
  assert.equal(offers[0]?.enchantment.type, 'feather_falling');
  assert.equal(offers[2]?.enchantment.level, 3);

  // Physics fall damage is mitigated by Feather Falling
  const world = new VoxelWorld('ff-fall-seed', 'superflat', 'overworld');
  world.ensureChunksAround(0, 0, 1);
  const surfaceY = world.findSurfaceY(2.5, 2.5);

  const pBare = createInitialPlayerState(world);
  pBare.x = 2.5;
  pBare.y = surfaceY + 10;
  pBare.z = 2.5;
  pBare.fallStartY = surfaceY + 10;
  pBare.onGround = false;

  const pBoots = createInitialPlayerState(world);
  pBoots.x = 2.5;
  pBoots.y = surfaceY + 10;
  pBoots.z = 2.5;
  pBoots.fallStartY = surfaceY + 10;
  pBoots.onGround = false;

  for (let i = 0; i < 60; i++) {
    stepPlayerPhysics(pBare, IDLE_INPUT, world, 0.05, 'survival', undefined, 'normal', 0);
    stepPlayerPhysics(pBoots, IDLE_INPUT, world, 0.05, 'survival', undefined, 'normal', 3);
  }
  assert.ok(pBare.health < 20, '10-block fall must hurt bare player');
  assert.ok(
    pBoots.health > pBare.health,
    `Feather Falling III boots must reduce fall damage (bare=${pBare.health}, boots=${pBoots.health})`,
  );

  // Eye of Ender homes smoothly toward an EndPortalFrame placed in world
  world.setBlock(24, surfaceY, -16, BlockId.EndPortalFrame, true);
  const target = world.getEndPortalGuideTarget(0, 0);
  assert.equal(Math.floor(target.x), 24);
  assert.equal(Math.floor(target.z), -16);

  const vel = computeEyeOfEnderVelocity(0, surfaceY + 2, 0, target.x, target.z);
  assert.ok(vel.vx > 0 && vel.vz < 0, 'Eye of Ender velocity must point toward (+X, -Z) End Portal Frame');
  assert.ok(vel.vy > 1.0, 'Eye of Ender must arc gently upward');
});

test('Authentic Flint & Steel dynamic Fire: dry solid placement, light 15, TNT ignition, water/air rejection, spread & burning DoT', () => {
  const world = new VoxelWorld('fire-mechanics-seed', 'superflat', 'overworld');
  world.ensureChunksAround(0, 0, 1);
  const sy = world.findSurfaceY(4.5, 4.5);

  // Fire block emits full light level 15
  assert.equal(getBlockLightEmission(BlockId.Fire), 15);
  assert.equal(resolveItemByName('fire'), BlockId.Fire);

  // Reject floating mid-air fire with no solid/flammable support
  assert.equal(world.placeFire(4, sy + 6, 4), false, 'Fire must NOT float unsupported in mid-air');

  // Reject fire inside or adjacent to Water
  world.setBlock(8, sy, 4, BlockId.Water, false);
  assert.equal(world.placeFire(8, sy, 4), false, 'Fire must NOT ignite inside Water');
  assert.equal(world.placeFire(9, sy, 4), false, 'Fire must NOT ignite directly adjacent to Water');

  // Place Fire cleanly on dry solid surface (Grass/Stone)
  world.setBlock(4, sy - 1, 4, BlockId.Netherrack, false);
  world.setBlock(4, sy, 4, BlockId.Air, false);
  assert.equal(world.placeFire(4, sy, 4), true, 'Flint & Steel must freely place Fire on dry solid surface');
  assert.equal(world.getBlockInt(4, sy, 4), BlockId.Fire);
  assert.equal(world.trackedFireBlocks.has(blockKey(4, sy, 4)), true);

  // Chunk lighting grid picks up Fire's level 15 light
  const lightAtFire = sampleLightAt(world, 4, sy, 4);
  assert.ok(lightAtFire.block >= 14, `Fire must illuminate surrounding voxels (got ${lightAtFire.block})`);

  // Placing Fire adjacent to TNT immediately queues TNT ignition
  world.pendingTntIgnitions.length = 0;
  world.setBlock(5, sy, 4, BlockId.TNT, false);
  assert.equal(world.placeFire(5, sy + 1, 4), true);
  assert.ok(
    world.pendingTntIgnitions.some(([tx, ty, tz]) => tx === 5 && ty === sy && tz === 4),
    'Fire placed next to TNT must immediately ignite TNT',
  );

  // Removing support below non-supported Fire extinguishes it immediately
  world.setBlock(12, sy + 2, 12, BlockId.Stone, false);
  assert.equal(world.placeFire(12, sy + 3, 12), true);
  world.setBlock(12, sy + 2, 12, BlockId.Air, false);
  assert.equal(world.getBlockInt(12, sy + 3, 12), BlockId.Air, 'Fire must extinguish when support block breaks');

  // Fire spreads onto/around adjacent flammable OakPlanks
  world.setBlock(2, sy - 1, 2, BlockId.Netherrack, false);
  world.setBlock(2, sy, 2, BlockId.Air, false);
  world.setBlock(3, sy, 2, BlockId.OakPlanks, false);
  world.setBlock(3, sy + 1, 2, BlockId.Air, false);
  assert.equal(world.placeFire(2, sy, 2), true);
  const fireCountBefore = world.trackedFireBlocks.size;
  let spreadHappened = false;
  for (let i = 0; i < 60; i++) {
    world.stepFire(16);
    if (
      world.trackedFireBlocks.size > fireCountBefore ||
      world.getBlockInt(3, sy, 2) !== BlockId.OakPlanks
    ) {
      spreadHappened = true;
      break;
    }
  }
  assert.equal(spreadHappened, true, 'Fire must spread onto or consume adjacent flammable OakPlanks');

  // Standing inside Fire burns player in Survival (and water extinguishes)
  const victim = createInitialPlayerState(world);
  victim.x = 4.5;
  victim.y = sy;
  victim.z = 4.5;
  victim.onGround = true;
  victim.health = 20;
  for (let i = 0; i < 24; i++) {
    stepPlayerPhysics(victim, IDLE_INPUT, world, 0.05, 'survival', undefined, 'normal', 0);
  }
  assert.ok(victim.fireTimer > 0, 'Player stepping into Fire must catch fire');
  assert.ok(victim.health < 20, `Standing in Fire must deal burn damage (hp=${victim.health})`);

  // Stepping into Fire also ignites mobs
  const mPool = createMobPool();
  const pig = spawnMobInPool(mPool, 'pig', 4.5, sy, 4.5)!;
  const mEv = createMobStepEvents();
  stepMobs(mPool, world, victim, 0.85, 0.05, 'survival', mEv, 'normal');
  assert.equal(pig.onFire, true, 'Mob stepping into Fire must catch fire');
});

test('End Pillars have zero fake Glowstone, 8 genuine End Crystals heal Dragon, 1-hit shatter deals 10 bonus damage, and Dragon loops diving/perching/breath + 12000 XP shower', () => {
  const endWorld = new VoxelWorld('end-crystal-overhaul', 'default', 'end');
  endWorld.ensureChunksAround(0, 0, 2);

  // Verify every pillar cap has Bedrock and ZERO fake Glowstone anywhere above the pillars
  const specs = getEndPillarSpecs();
  assert.equal(specs.length, END_PILLAR_COUNT);
  assert.equal(END_PILLAR_COUNT, 8);
  for (const pil of specs) {
    assert.equal(
      endWorld.getBlockInt(pil.px, pil.topY + 1, pil.pz),
      BlockId.Bedrock,
      `Pillar ${pil.index} must have a Bedrock pedestal at topY+1`,
    );
    assert.notEqual(
      endWorld.getBlockInt(pil.px, pil.topY + 2, pil.pz),
      BlockId.Glowstone,
      `Pillar ${pil.index} must NOT have fake Glowstone lamp`,
    );
    assert.equal(endWorld.getBlockInt(pil.px, pil.topY + 2, pil.pz), BlockId.Air);
  }

  // Spawn 8 End Crystals and verify Dragon healing beam restores HP while circling
  const crystals = createInitialEndCrystals();
  assert.equal(crystals.length, 8);
  const dragon = createEnderDragonState(false);
  dragon.hp = 140;

  let healedTicks = 0;
  let activeHealerIdx = -1;
  for (let i = 0; i < 40; i++) {
    const ev = stepEnderDragon(dragon, 0.05, { x: 8, y: END_ISLAND_SURFACE_Y + 1, z: 8 }, 1.0, crystals);
    if (ev.healedByCrystal) healedTicks++;
    if (dragon.healingCrystalIndex >= 0) activeHealerIdx = dragon.healingCrystalIndex;
  }
  assert.ok(activeHealerIdx >= 0, 'Dragon must lock a healing beam onto nearest alive End Crystal');
  assert.ok(healedTicks > 0 && dragon.hp > 140, `Active End Crystal must heal Dragon HP (hp=${dragon.hp})`);

  // Destroying the actively beaming End Crystal deals 10 bonus damage to the Dragon in 1 hit!
  const hpBeforeBreak = dragon.hp;
  const breakRes = destroyEndCrystal(crystals, activeHealerIdx, dragon);
  assert.equal(breakRes.destroyed, true);
  assert.equal(breakRes.wasHealingDragon, true);
  assert.equal(breakRes.bonusDragonDamage, END_CRYSTAL_BONUS_DRAGON_DAMAGE);
  assert.equal(crystals[activeHealerIdx].alive, false);
  assert.equal(dragon.hp, Math.max(1, hpBeforeBreak - 10));

  // Verify Dragon cycles into BOTH 'diving' and 'perching' phases and emits lingering Dragon Breath clouds
  const loopDragon = createEnderDragonState(false);
  loopDragon.phaseTimer = 0.05;
  let sawDiving = false;
  let sawPerching = false;
  let breathSpawned = false;
  const clouds = [] as ReturnType<typeof createDragonBreathCloud>[];
  for (let i = 0; i < 450; i++) {
    const ev = stepEnderDragon(loopDragon, 0.08, { x: 4, y: END_ISLAND_SURFACE_Y + 1, z: 4 }, 1.0, crystals);
    if (loopDragon.phase === 'diving') sawDiving = true;
    if (loopDragon.phase === 'perching') sawPerching = true;
    if (ev.spawnBreathCloud) {
      breathSpawned = true;
      clouds.push(createDragonBreathCloud(ev.spawnBreathCloud.x, ev.spawnBreathCloud.y, ev.spawnBreathCloud.z));
    }
  }
  assert.equal(sawDiving, true, 'Dragon combat loop must enter diving attack phase');
  assert.equal(sawPerching, true, 'Dragon combat loop must enter central perching phase');
  assert.equal(breathSpawned, true, 'Perching Dragon must unleash lingering purple Dragon Breath clouds');

  // Standing inside Dragon Breath cloud deals lingering magic damage
  const c0 = clouds[0];
  let breathDmgTotal = 0;
  for (let i = 0; i < 20; i++) {
    breathDmgTotal += stepDragonBreathClouds(clouds, 0.1, { x: c0.x, y: c0.y + 0.5, z: c0.z }, 1.0).playerDamage;
  }
  assert.ok(breathDmgTotal > 0, 'Standing in lingering Dragon Breath cloud must inflict damage');

  // Dragon death XP shower (12,000 XP) vaults a Level 0 player past Level 60 (~68 levels)
  assert.equal(DRAGON_DEATH_XP_TOTAL, 12000);
  const xpRes = addPlayerXp({ xpLevel: 0, xpProgress: 0, xpTotal: 0 }, DRAGON_DEATH_XP_TOTAL);
  assert.ok(xpRes.next.xpLevel >= 65, `12,000 XP shower must grant ~68 levels (got ${xpRes.next.xpLevel})`);
});

test('MultiplayerRoomHub syncs crystal_destroy, applies 10 bonus Dragon damage when beaming, persists destroyedCrystals, and allows feather_falling + fire', () => {
  const hub = new MultiplayerRoomHub({ adminSecret: 'crystal-op-42', persistenceEnabled: false });
  const inboxA: Array<Record<string, unknown>> = [];
  const inboxB: Array<Record<string, unknown>> = [];
  hub.registerPeer({ id: 'cA', send: (p) => inboxA.push(JSON.parse(p)) });
  hub.registerPeer({ id: 'cB', send: (p) => inboxB.push(JSON.parse(p)) });

  hub.handleMessage(
    'cA',
    JSON.stringify({ type: 'create_room', name: 'Crystal Boss', seed: 'cry-1', gameMode: 'survival', adminSecret: 'crystal-op-42' }),
  );
  const roomId = (inboxA.find((m) => m.type === 'room_created') as { room: { id: string } }).room.id;
  hub.handleMessage('cA', JSON.stringify({ type: 'join_room', roomId, playerName: 'Archer', adminSecret: 'crystal-op-42' }));
  hub.handleMessage('cB', JSON.stringify({ type: 'join_room', roomId, playerName: 'Knight' }));

  // Destroy healing crystal #3 -> broadcasts crystal_destroyed AND deals 10 bonus HP to Dragon
  hub.handleMessage('cA', JSON.stringify({ type: 'crystal_destroy', crystalIndex: 3, wasHealingDragon: true }));
  const brokenB = [...inboxB].reverse().find((m) => m.type === 'crystal_destroyed') as { crystalIndex: number } | undefined;
  assert.equal(brokenB?.crystalIndex, 3);
  const dragonB = [...inboxB].reverse().find((m) => m.type === 'dragon_state') as {
    hp: number;
    destroyedCrystals: number[];
  };
  assert.equal(dragonB.hp, 190, 'Destroying an actively beaming crystal must deal 10 bonus Dragon HP on server');
  assert.deepEqual(dragonB.destroyedCrystals, [3]);

  // Feather Falling boots & /give fire preserved cleanly
  const slots = Array.from({ length: 36 }, () => null as unknown);
  slots[0] = {
    id: BlockId.DiamondBoots,
    count: 1,
    durability: 429,
    enchantments: [{ type: 'feather_falling', level: 3 }],
  };
  hub.handleMessage('cA', JSON.stringify({ type: 'inventory_sync', slots }));
  const stored = hub.rooms.get(roomId)?.playerInventories.get('archer')?.[0];
  assert.deepEqual(stored?.enchantments, [{ type: 'feather_falling', level: 3 }]);

  hub.handleMessage('cA', JSON.stringify({ type: 'chat', text: '/give Archer fire 1' }));
  const fireGiven = [...inboxA].reverse().find((m) => m.type === 'give_item') as { itemId: number } | undefined;
  assert.equal(fireGiven?.itemId, BlockId.Fire);
});











