import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADVANCEMENTS,
  ADVANCEMENT_TIER_META,
  BlockId,
  createItemSlot,
  getMeleeAttackDamage,
  getMiningSpeedMultiplier,
} from './blocks';
import { VoxelAudio } from './audio';
import {
  addItemToSlots,
  CRAFTING_RECIPES,
  createInitialFurnaceState,
  damageToolInSlot,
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
  applyOutsideInventoryDrop,
  applySlotLeftClick,
  applySlotRightClick,
} from './inventoryActions';
import { computeChunkLightGrid, isDarkEnoughForHostileMob, sampleLightAt } from './lighting';
import {
  computeDpadInput,
  detectMobileTouchDevice,
  isPortraitOrientation,
} from './mobile';
import {
  attackMob,
  createMobPool,
  createMobStepEvents,
  raycastMobs,
  shearSheep,
  spawnMobInPool,
  stepMobs,
} from './mobs';
import { SeededNoise } from './noise';
import { MAX_REDSTONE_POWER, recomputeRedstoneNetwork } from './redstone';
import {
  loadPersistedSettings,
  sanitizeSettings,
  savePersistedSettings,
} from './storage';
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
  applyPlayerDamage,
  blockIntersectsPlayer,
  collidesWithWorld,
  createInitialPlayerState,
  createPhysicsEvents,
  getCardinalFacing,
  PLAYER_EYE_SNEAKING,
  PlayerInput,
  resolveDoorPlayerOverlap,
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
    result: { opaque: fakeGeo, translucent: null, torches: [], redstoneProps: [] },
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
  for (let i = 0; i < 40; i++) {
    const r = stepFurnace(f, 0.2);
    if (r.smelted) smeltedCount++;
  }

  assert.equal(smeltedCount, 2, `Expected 2 iron smelts over 8s (duration ${SMELT_DURATION_SEC}s)`);
  assert.equal(f.input, null);
  assert.equal(f.output?.id, BlockId.IronIngot);
  assert.equal(f.output?.count, 2);
  assert.ok(f.burnTime > 0, 'Coal should still have remaining burn time');

  // Switch input to Cobblestone -> Smooth Stone
  f.output = null;
  f.input = { id: BlockId.Cobblestone, count: 1 };
  for (let i = 0; i < 20; i++) stepFurnace(f, 0.2);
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

