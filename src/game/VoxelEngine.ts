import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { VoxelAudio } from './audio';
import {
  ADVANCEMENTS,
  AdvancementTier,
  ATLAS_TILES,
  BlockId,
  canHarvestBlock,
  computeTotalArmorPoints,
  createEmptyArmorSlots,
  createInitialStats,
  createItemSlot,
  createStarterInventory,
  Difficulty,
  DIFFICULTY_META,
  EnchantmentType,
  GameMode,
  getBlockDef,
  getDifficultyLabel,
  getMeleeAttackDamage,
  getMiningSpeedMultiplier,
  InventorySlot,
  normalizeDifficulty,
  WorldStats,
} from './blocks';
import { ChunkWorkQueue } from './chunkQueue';
import {
  addItemToSlots,
  consumeItemFromSlot,
  countItemInSlots,
  damageArmorSlots,
  damageToolInSlot,
  FurnaceState,
  stepFurnace,
} from './crafting';
import {
  buildEndExitFountain,
  buildSafeReturnNetherPortal,
  computeEyeOfEnderVelocity,
  createDragonBreathCloud,
  createEnderDragonState,
  createInitialEndCrystals,
  damageEnderDragon,
  destroyEndCrystal,
  DimensionId,
  DRAGON_DEATH_XP_TOTAL,
  DragonBreathCloud,
  EndCrystalState,
  EnderDragonState,
  stepDragonBreathClouds,
  stepEnderDragon,
  tryIgniteNetherPortal,
  tryInsertEyeAndActivateEndPortal,
} from './dimensions';
import {
  addPlayerXp,
  computeArmorProtectionReduction,
  computeEnderPearlDamage,
  formatEnchantmentName,
  getEfficiencyMultiplier,
  getEquippedFeatherFallingLevel,
  getOreXpReward,
  getSharpnessBonus,
  isSlotEnchanted,
} from './enchanting';
import {
  getWheatHarvestDrops,
  plantWheatSeedsOnFarmland,
  tillBlockToFarmland,
} from './farming';
import { computeFloatingOrigin, computeLookDirection } from './floatingOrigin';
import {
  applyClampedMouseLook,
  enterGameFullscreen,
  exitGameFullscreen,
  LookAngles,
  MAX_PITCH_ANGLE,
  shouldSuppressBrowserKey,
  unlockGameKeyboard,
} from './inputGuard';
import { isDarkEnoughForHostileMob } from './lighting';
import {
  applyAtlasTilingShader,
  buildChunkGeometry,
  ChestPlacement,
  ChunkMeshResult,
  RedstonePropPlacement,
  TorchPlacement,
  VoxelLightUniforms,
} from './mesher';
import { computeTargetPixelRatio, detectMobileTouchDevice, triggerHaptic } from './mobile';
import {
  createEnderDragonRig,
  DragonBreathPool,
  EndCrystalPool,
  EnderDragonRig,
  MobVisualPool,
  ThrownOrbPool,
  updateEnderDragonRig,
  XpOrbPool,
} from './mobMeshes';
import {
  attackMob,
  createMobPool,
  createMobStepEvents,
  despawnHostileMobs,
  getHostileCap,
  getMobBonusDropItem,
  getMobDisplayName,
  getMobDropItem,
  getMobEntityBoxes,
  isHostileMob,
  MobEntity,
  MobKind,
  MobStepEvents,
  raycastMobs,
  rollHostileMobKind,
  sampleAnnularSpawnOffset,
  shearSheep,
  spawnMobInPool,
  stepMobs,
} from './mobs';
import { MpBlockEdit, MpMobTuple, MpSoundPayload, MpWeatherKind } from './multiplayerClient';
import { RemotePlayerPool, RemotePlayerSnapshot } from './remotePlayers';
import {
  applyPlayerDamage,
  blockIntersectsAnyEntity,
  createInitialPlayerState,
  createPhysicsEvents,
  EntityAabbBox,
  getCardinalFacing,
  MAX_HEALTH,
  MAX_HUNGER,
  PhysicsStepEvents,
  PLAYER_HALF_WIDTH,
  PLAYER_HEIGHT,
  PlayerInput,
  PlayerState,
  resolveBlockPlayerOverlap,
  resolveDoorPlayerOverlap,
  resolvePlayerEntityCollisions,
  stepPlayerPhysics,
} from './physics';
import { recomputeRedstoneNetwork } from './redstone';
import {
  DEFAULT_PERSISTED_SETTINGS,
  PersistedSettings,
  sanitizeSettings,
  SavedWorldRecord,
} from './storage';
import { AtlasBundle, getCachedProceduralAtlas, tileUvRect } from './textures';
import {
  BiomeType,
  blockKey,
  CHUNK_HEIGHT,
  CHUNK_SIZE,
  getDoorEffectiveEdge,
  isNightOrSunset,
  normalizeWorldType,
  packChunkKey,
  RaycastHit,
  raycastVoxelInto,
  TorchAttach,
  unpackChunkX,
  unpackChunkZ,
  VoxelWorld,
  worldToChunkCoord,
  WorldType,
} from './world';

export type GameModeState = 'title' | 'playing' | 'paused' | 'gameover';
export type OpenContainerState =
  | null
  | { type: 'inventory' }
  | { type: 'crafting_table' }
  | { type: 'chest'; pos: [number, number, number]; isDouble?: boolean }
  | { type: 'furnace'; pos: [number, number, number] }
  | { type: 'enchanting'; pos: [number, number, number] }
  | { type: 'advancements' };

export type EngineSettings = PersistedSettings;

export interface HudSnapshot {
  worldId: string;
  worldName: string;
  seed: string;
  gameMode: GameMode;
  difficulty: Difficulty;
  x: number;
  y: number;
  z: number;
  chunkX: number;
  chunkZ: number;
  facing: string;
  biome: BiomeType;
  timeOfDay: number;
  fps: number;
  frameTimeMs: number;
  chunkQueueSize: number;
  flying: boolean;
  sprinting: boolean;
  sneaking: boolean;
  inWater: boolean;
  underwater: boolean;
  health: number;
  hunger: number;
  hurtFlash: number;
  suffocating: boolean;
  weather: MpWeatherKind;
  bowCharge: number;
  eatingProgress: number;
  isBlocking: boolean;
  armorPoints: number;
  hasShieldEquipped: boolean;
  arrowCount: number;
  targetBlockName: string | null;
  targetBlockPos: [number, number, number] | null;
  targetMobName: string | null;
  targetMobHp: number;
  targetMobMaxHp: number;
  redstonePower: number;
  miningStage: number; // -1 when not mining, 0..9 during breaking
  modifiedCount: number;
  entityCount: number;
  mobCount: number;
  drawCalls: number;
  pixelRatio: number;
  pointerLocked: boolean;
  isFullscreen: boolean;
  stats: WorldStats;
  advancements: string[];
  dimension: DimensionId;
  xpLevel: number;
  xpProgress: number;
  portalWarpProgress: number;
  dragonVisible: boolean;
  dragonHp: number;
  dragonMaxHp: number;
}

export interface VoxelEngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onInventoryChange: (inventory: Array<InventorySlot | null>, activeSlot: number) => void;
  onEquipmentChange?: (armor: Array<InventorySlot | null>, offhand: InventorySlot | null) => void;
  onModeRequest: (mode: GameModeState) => void;
  onContainerChange: (container: OpenContainerState) => void;
  onFurnaceUpdate?: (pos: [number, number, number], state: FurnaceState) => void;
  onDebugToggle: () => void;
  onAdvancement: (title: string, description: string, tier: AdvancementTier) => void;
  onToast: (message: string) => void;
  onAtlasReady: (icons: Record<BlockId, string>, dirtBg: string) => void;
  onLoadProgress?: (progress: number, label: string) => void;
  onSleepStateChange?: (sleeping: boolean) => void;
  onChatOpenRequest?: () => void;
  onPlayerMoveSample?: (
    x: number,
    y: number,
    z: number,
    yaw: number,
    pitch: number,
    isSneaking: boolean,
    isSprinting: boolean,
    heldBlockId: number,
  ) => void;
  onLocalBlockEdits?: (edits: MpBlockEdit[]) => void;
  onLocalSound?: (sound: MpSoundPayload) => void;
  onLocalTntIgnite?: (x: number, y: number, z: number, fuse: number) => void;
  onLocalMobHit?: (mobId: number, damage: number, dirX: number, dirZ: number) => void;
  onLocalMobShear?: (mobId: number) => void;
  onLocalPlayerHit?: (targetId: string, damage: number, dirX: number, dirZ: number) => void;
  onLocalDimensionChange?: (dimension: DimensionId) => void;
  onLocalDragonHit?: (damage: number) => void;
  onLocalCrystalDestroy?: (crystalIndex: number, wasHealingDragon: boolean) => void;
}

interface ChunkMeshEntry {
  cx: number;
  cz: number;
  opaqueMesh: THREE.Mesh | null;
  translucentMesh: THREE.Mesh | null;
  cutoutMesh: THREE.Mesh | null;
  torches: TorchPlacement[];
  redstoneProps: RedstonePropPlacement[];
  chests: ChestPlacement[];
}

interface ChestLidSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  facing: number;
  chestType: number;
  openFrac: number;
  root: THREE.Group;
  hinge: THREE.Group;
  lidMesh: THREE.Mesh;
  latchMesh: THREE.Mesh;
}

interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  vrx: number;
  vry: number;
  age: number;
  life: number;
  scale: number;
}

interface PrimedTntEntity {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  fuse: number;
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
}

interface FallingBlockEntity {
  id: BlockId;
  x: number;
  y: number;
  z: number;
  vy: number;
  mesh: THREE.Mesh;
}

interface PooledDropItem {
  active: boolean;
  id: BlockId;
  count: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  pickupDelay: number;
  mesh: THREE.Mesh;
}

// ============================================================================
// Pre-allocated module-level scratch math helpers (ZERO per-frame allocations)
// ============================================================================
const _tempVecA = new THREE.Vector3();
const _tempVecB = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _mat4Sub = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _scale = new THREE.Vector3();
const _color = new THREE.Color();
const _colorTint = new THREE.Color();

const _skyDay = new THREE.Color(0x84c2f5);
const _skyHorizonDawn = new THREE.Color(0xf0945b);
const _skySunset = new THREE.Color(0xd96852);
const _skyNight = new THREE.Color(0x0c1428);
const _sunWarm = new THREE.Color(0xfff1d6);
const _sunDawn = new THREE.Color(0xff9e5e);
const _moonCool = new THREE.Color(0x88a8e6);
const _hemiSkyDay = new THREE.Color(0xa6d8ff);
const _hemiSkyNight = new THREE.Color(0x1e2e52);
const _hemiGroundDay = new THREE.Color(0x526348);
const _hemiGroundNight = new THREE.Color(0x141a24);
const _cloudDay = new THREE.Color(0xf6f9fc);
const _cloudDawn = new THREE.Color(0xf7b98f);
const _cloudNight = new THREE.Color(0x2d3a54);
const _lookScratch: LookAngles = { yaw: 0, pitch: 0 };

const _skyRainTint = new THREE.Color(0x4b596b);
const _cloudRainTint = new THREE.Color(0x647080);

const PARTICLE_POOL_SIZE = 220;
const TORCH_LIGHT_POOL_SIZE = 6;
const MAX_INSTANCED_TORCHES = 512;
const MAX_REDSTONE_PROPS = 512;
const MAX_CHEST_LIDS = 64;
const RAIN_STREAK_COUNT = 340;
const MAX_DROPS = 64;
const MAX_ARROWS = 32;
const CHUNK_FRAME_BUDGET_MS = 3.0; // Hard 3ms per-frame budget for chunk generation & meshing
const TORCH_LIGHT_DEBOUNCE_MS = 180; // Coalesce rapid torch placements before background light mesh refresh
const MP_MOB_CODES: ReadonlyArray<MobKind> = [
  'pig',
  'sheep',
  'cow',
  'chicken',
  'zombie',
  'creeper',
  'skeleton',
  'spider',
  'enderman',
];
const CHEST_OPEN_RAD = (70 * Math.PI) / 180;

interface PooledArrowEntity {
  active: boolean;
  fromPlayer: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  damage: number;
  stuck: boolean;
  age: number;
  group: THREE.Group;
}

function mapBoxGeometryToTiles(
  geo: THREE.BoxGeometry,
  faceTiles: readonly [number, number, number, number, number, number],
): void {
  const uvAttr = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let f = 0; f < 6; f++) {
    const r = tileUvRect(faceTiles[f]);
    const base = f * 4;
    uvAttr.setXY(base + 0, r.u0, r.v1);
    uvAttr.setXY(base + 1, r.u1, r.v1);
    uvAttr.setXY(base + 2, r.u0, r.v0);
    uvAttr.setXY(base + 3, r.u1, r.v0);
  }
  uvAttr.needsUpdate = true;
}

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function mapBoxGeometryToBlock(geo: THREE.BoxGeometry, blockId: BlockId): void {
  const def = getBlockDef(blockId);
  const sideTile = def.tiles.side;
  const frontTile = def.tiles.front ?? sideTile;
  mapBoxGeometryToTiles(geo, [sideTile, sideTile, def.tiles.top, def.tiles.bottom, frontTile, sideTile]);
}

export class VoxelEngine {
  private readonly container: HTMLElement;
  private readonly callbacks: VoxelEngineCallbacks;
  private readonly isSoftwareGl: boolean;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly cameraRig: THREE.Group;
  private readonly cameraPivot: THREE.Group;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly viewmodelScene: THREE.Scene;
  private readonly viewmodelCamera: THREE.PerspectiveCamera;
  private readonly viewmodelHemiLight: THREE.HemisphereLight;
  private readonly viewmodelSunLight: THREE.DirectionalLight;
  private readonly envTarget: THREE.WebGLRenderTarget;
  private readonly atlas: AtlasBundle;

  // Floating render origin (snapped to multiples of 256) & true double-precision camera world coordinates
  private renderOriginX = 0;
  private renderOriginZ = 0;
  private camWorldX = 0;
  private camWorldY = 24;
  private camWorldZ = 0;

  // Smooth vertical camera interpolation & decoupled visual view bobbing (never mutates player.y)
  private smoothCameraY = 24;
  private walkTimer = 0;
  private smoothBobAmp = 0;
  private bobOffsetX = 0;
  private bobOffsetY = 0;
  private smoothSneakOffset = 0;
  private smoothHandX = 0.46;
  private smoothHandY = -0.36;
  private smoothHandZ = -0.64;

  // Single global shared materials reused across ALL chunks and entities (zero material leaks)
  private readonly lightUniforms: VoxelLightUniforms = { uSkyBrightness: { value: 1.0 } };
  private readonly opaqueMat: THREE.MeshStandardMaterial;
  private readonly translucentMat: THREE.MeshStandardMaterial;
  private readonly cutoutMat: THREE.MeshStandardMaterial;
  private readonly entityBlockMat: THREE.MeshStandardMaterial;

  private readonly sunLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly sunMesh: THREE.Mesh;
  private readonly moonMesh: THREE.Mesh;
  private readonly starsMesh: THREE.Points;
  private readonly starsMat: THREE.PointsMaterial;
  private readonly cloudsMesh: THREE.InstancedMesh;
  private readonly cloudMat: THREE.MeshStandardMaterial;
  private readonly cloudOffsets: Array<{ x: number; y: number; z: number; sx: number; sz: number }>;

  private readonly selectionBox: THREE.LineSegments;
  private readonly crackMesh: THREE.Mesh;
  private readonly crackMat: THREE.MeshBasicMaterial;

  private readonly handGroup: THREE.Group;
  private readonly handBlockMesh: THREE.Mesh;
  private readonly handBlockGeo: THREE.BoxGeometry;
  private readonly handArmMesh: THREE.Mesh;
  private readonly handToolGroup: THREE.Group;
  private readonly handPickaxeGroup: THREE.Group;
  private readonly handAxeGroup: THREE.Group;
  private readonly handSwordGroup: THREE.Group;
  private readonly handShovelGroup: THREE.Group;
  private readonly handHoeGroup: THREE.Group;
  private readonly handShearsGroup: THREE.Group;
  private readonly handBowGroup: THREE.Group;
  private readonly handBowStringMesh: THREE.Mesh;
  private readonly handShieldGroup: THREE.Group;
  private readonly offhandGroup: THREE.Group;
  private readonly offhandShieldGroup: THREE.Group;
  private readonly offhandBlockMesh: THREE.Mesh;
  private readonly offhandBlockGeo: THREE.BoxGeometry;
  private smoothOffhandX = -0.54;
  private smoothOffhandY = -0.42;
  private smoothOffhandZ = -0.68;
  private readonly handToolHandleMat: THREE.MeshStandardMaterial;
  private readonly handToolHeadMat: THREE.MeshStandardMaterial;
  private readonly handToolGeos: THREE.BufferGeometry[] = [];

  private readonly isMobileDevice: boolean;
  private readonly particleMesh: THREE.InstancedMesh;
  private readonly particles: ParticleSlot[] = [];
  private readonly particleColors = new Float32Array(PARTICLE_POOL_SIZE * 3);
  private activeParticleCount = 0;

  // Instanced Torches (2 total draw calls for up to 512 torches, zero per-torch Mesh churn)
  private readonly torchStickInstanced: THREE.InstancedMesh;
  private readonly torchFlameInstanced: THREE.InstancedMesh;
  private readonly torchLights: THREE.PointLight[] = [];
  private readonly allTorches: TorchPlacement[] = [];
  private readonly nearestTorchIdx = new Int32Array(TORCH_LIGHT_POOL_SIZE);
  private readonly nearestTorchDist2 = new Float32Array(TORCH_LIGHT_POOL_SIZE);
  private torchesDirty = true;
  private respawnPos: [number, number, number] | null = null;
  private isSleeping = false;
  private sleepTimerId: number | null = null;

  // Instanced Redstone props (Dust, Lever base/handle, Pressure Plates) — zero per-block Mesh churn
  private readonly redstoneDustInstanced: THREE.InstancedMesh;
  private readonly leverBaseInstanced: THREE.InstancedMesh;
  private readonly leverHandleInstanced: THREE.InstancedMesh;
  private readonly pressurePlateInstanced: THREE.InstancedMesh;
  private readonly allRedstoneProps: RedstonePropPlacement[] = [];
  private readonly plateStates = new Map<string, boolean>();
  private readonly redstonePowerMap = new Map<string, number>();
  private readonly activePlatesScratch = new Set<string>();
  private redstonePropsDirty = true;

  // Pooled 3D articulated Chest Lids with front latch & 70-deg hinge swing
  private readonly chestLidGroup = new THREE.Group();
  private readonly chestLidGeo: THREE.BoxGeometry;
  private readonly chestLatchGeo: THREE.BoxGeometry;
  private readonly chestLidSlots: ChestLidSlot[] = [];
  private chestLidsDirty = true;
  private openChestCoords: [number, number, number] | null = null;
  private openChestPartnerCoords: [number, number, number] | null = null;

  // 3D Rain streaks & weather/server-time sync
  private readonly rainLines: THREE.LineSegments;
  private readonly rainPositions = new Float32Array(RAIN_STREAK_COUNT * 6);
  private readonly rainSeeds = new Float32Array(RAIN_STREAK_COUNT * 3);
  private weather: MpWeatherKind = 'clear';
  private rainBlend = 0;
  private serverTargetTimeTicks: number | null = null;

  // Pooled 3D mobs (zero GC inside requestAnimationFrame)
  private readonly mobPool: MobEntity[] = createMobPool();
  private readonly mobEvents: MobStepEvents = createMobStepEvents();
  private readonly mobVisuals: MobVisualPool;
  private readonly remotePlayers: RemotePlayerPool;
  private readonly entityBoxesScratch: EntityAabbBox[] = [];
  private targetMob: MobEntity | null = null;
  private targetRemotePlayer: { id: string; name: string } | null = null;
  private mobSpawnTimer = 0;

  private multiplayerActive = false;
  private localPlayerId = 'local';
  private chatOpen = false;
  private containerFlushHook: (() => void) | null = null;
  private readonly pendingNetEdits: MpBlockEdit[] = [];
  private readonly pendingNetEditIndex = new Map<string, number>();

  // Pooled 3D dropped items & physical ballistic arrows (zero geometry/mesh allocations during combat)
  private readonly entityGroup = new THREE.Group();
  private readonly arrowGroup = new THREE.Group();
  private readonly arrowPool: PooledArrowEntity[] = [];
  private readonly primedTnts: PrimedTntEntity[] = [];
  private readonly fallingBlocks: FallingBlockEntity[] = [];
  private readonly dropPool: PooledDropItem[] = [];
  private readonly dropGeometries = new Map<BlockId, THREE.BoxGeometry>();
  private readonly defaultDropGeo: THREE.BoxGeometry;

  private difficulty: Difficulty = 'normal';
  private rightMouseHeld = false;
  private touchUseHeld = false;
  private bowCharge = 0;
  private isBlocking = false;
  private eatingProgress = 0;
  private eatChewTimer = 0;

  private lavaDamageCooldown = 0;
  private cactusDamageCooldown = 0;
  private waterFlowTimer = 0;
  private farmingTickTimer = 0;
  private fireTickTimer = 0;
  private lastFurnacePushMs = 0;

  // Dual-dimension worlds (Overworld, Nether, The End), portals, Ender Dragon, End Crystals & XP orbs
  dimension: DimensionId = 'overworld';
  private dimensionWorlds: Partial<Record<DimensionId, VoxelWorld>> = {};
  private overworldReturnPos: { x: number; y: number; z: number } | null = null;
  private netherPortalPos: { x: number; y: number; z: number } | null = null;
  private portalWarpTimer = 0;
  private portalCooldown = 0;
  private dragonDefeated = false;
  private dragonState: EnderDragonState = createEnderDragonState();
  private endCrystals: EndCrystalState[] = createInitialEndCrystals();
  private destroyedCrystalIndices = new Set<number>();
  private dragonBreathClouds: DragonBreathCloud[] = [];
  private readonly dragonGroup = new THREE.Group();
  private readonly dragonRig: EnderDragonRig;
  private readonly endCrystalPool: EndCrystalPool;
  private readonly dragonBreathPool: DragonBreathPool;
  private readonly thrownOrbPool: ThrownOrbPool;
  private readonly xpOrbs: XpOrbPool;

  private readonly chunkGroup = new THREE.Group();
  private readonly chunkMeshes = new Map<number, ChunkMeshEntry>();
  private readonly chunkQueue = new ChunkWorkQueue();
  private readonly torchLightDebounce = new Map<number, number>();
  private readonly unloadScratchKeys: number[] = [];

  // Reusable zero-GC per-frame physics & raycast scratch objects
  private readonly playerInput: PlayerInput = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    jumpHeld: false,
    jumpJustPressed: false,
    sneakHeld: false,
    sprintHeld: false,
    autoJump: false,
  };
  private readonly physicsEvents: PhysicsStepEvents = createPhysicsEvents();
  private readonly rayHitScratch: RaycastHit = {
    block: [0, 0, 0],
    normal: [0, 0, 0],
    adjacent: [0, 0, 0],
    blockId: BlockId.Air,
    distance: 0,
  };
  private hasRayHit = false;
  private lastRayX = Number.NaN;
  private lastRayY = Number.NaN;
  private lastRayZ = Number.NaN;
  private lastRayYaw = Number.NaN;
  private lastRayPitch = Number.NaN;
  private lastRayWorldRev = -1;

  readonly audio = new VoxelAudio();
  world: VoxelWorld;
  worldId = 'default-world';
  worldName = 'Meadow Valley';
  gameMode: GameMode = 'survival';
  player: PlayerState;
  inventory: Array<InventorySlot | null> = createStarterInventory('survival');
  armorSlots: Array<InventorySlot | null> = createEmptyArmorSlots();
  offhandSlot: InventorySlot | null = null;
  activeSlot = 0;
  timeOfDay = 0.28;
  mode: GameModeState = 'title';
  openContainer: OpenContainerState = null;
  stats: WorldStats = createInitialStats();
  advancements = new Set<string>();

  settings: EngineSettings = { ...DEFAULT_PERSISTED_SETTINGS };

  private keysHeld = new Set<string>();
  private jumpQueued = false;
  private lastSpaceTap = 0;
  private lastWTap = 0;
  private doubleTapSprinting = false;
  private sprintToggled = false;
  private touchSprintLatched = false;
  private leftMouseHeld = false;
  private dragLooking = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pointerLocked = false;
  private pointerLockPending = false;
  private programmaticPointerUnlock = false;
  private lastUserPointerLockExitMs = 0;
  private isFullscreen = false;

  // Mobile touch input state (zero per-frame allocations)
  private touchMoveX = 0;
  private touchMoveZ = 0;
  private touchSneak = false;
  private touchJumpHeld = false;
  private lastTouchJumpTap = 0;
  private touchMining = false;
  private touchShieldHeld = false;

  // Mining progress state tracked with primitive ints (zero string keys!)
  private miningActive = false;
  private miningBx = 0;
  private miningBy = 0;
  private miningBz = 0;
  private miningTime = 0;
  private miningTickTimer = 0;
  private miningStage = -1;

  // Viewmodel animation state
  private swingProgress = 0;
  private recoilProgress = 0;
  private currentFov = 72;
  private cameraShake = 0;
  private titleOrbitTime = 0;

  // FPS & frame-time smoothing
  private fpsFrameCount = 0;
  private fpsSampleStart = performance.now();
  private currentFps = 60;
  private smoothedFrameMs = 16.6;

  private frameId = 0;
  private disposed = false;
  private worldRebuildSeq = 0;
  private lastFrameMs = performance.now();
  private lastHudPushMs = 0;
  private hudDirty = true;
  private resizeObserver: ResizeObserver;

  constructor(
    container: HTMLElement,
    callbacks: VoxelEngineCallbacks,
    initialSeed = 'meadow-valley-42',
    initialSettings?: Partial<EngineSettings>,
  ) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.isMobileDevice = detectMobileTouchDevice();
    this.settings = sanitizeSettings(initialSettings, this.isMobileDevice ? 6 : 12);
    this.audio.setVolume(this.settings.volume);
    this.audio.setMusicVolume(this.settings.musicVolume);
    this.audio.setMuted(this.settings.muted);
    this.callbacks.onLoadProgress?.(18, 'Loading Resources & Texture Atlas...');

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && !this.isMobileDevice,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.autoClear = false;
    this.renderer.shadowMap.enabled =
      !this.isSoftwareGl && this.settings.graphicsQuality === 'fancy' && this.settings.shadowsEnabled;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.setAttribute('data-testid', 'voxel-canvas');
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = _skyDay.clone();
    this.scene.fog = new THREE.Fog(0x88c3f2, 32, 82);

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);
    this.currentFov = this.settings.fov;
    this.cameraRig = new THREE.Group();
    this.cameraPivot = new THREE.Group();
    this.camera = new THREE.PerspectiveCamera(this.currentFov, width / height, 0.08, 240);
    this.camera.rotation.order = 'YXZ';
    this.cameraPivot.add(this.camera);
    this.cameraRig.add(this.cameraPivot);
    this.scene.add(this.cameraRig);

    // Isolated local viewmodel overlay scene & camera permanently anchored at (0, 0, 0)
    // Eliminates 100% of Float32 matrix cancellation jitter at large world coordinates
    this.viewmodelScene = new THREE.Scene();
    this.viewmodelCamera = new THREE.PerspectiveCamera(this.settings.fov, width / height, 0.04, 10);
    this.viewmodelCamera.position.set(0, 0, 0);
    this.viewmodelCamera.rotation.set(0, 0, 0);
    this.viewmodelHemiLight = new THREE.HemisphereLight(0xa6d8ff, 0x526348, 0.9);
    this.viewmodelSunLight = new THREE.DirectionalLight(0xfff1d6, 1.35);
    this.viewmodelSunLight.position.set(1.6, 2.8, 1.8);
    this.viewmodelScene.add(this.viewmodelHemiLight);
    this.viewmodelScene.add(this.viewmodelSunLight);
    this.applyRendererResolution();

    // Studio RoomEnvironment reflection map
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envTarget.texture;
    this.viewmodelScene.environment = this.envTarget.texture;
    pmrem.dispose();

    // Warm directional sun + cool hemisphere sky/ground rig
    this.hemiLight = new THREE.HemisphereLight(0xa6d8ff, 0x526348, 0.85);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 1.45);
    this.sunLight.position.set(42, 68, 28);
    this.sunLight.castShadow = !this.isSoftwareGl && this.settings.shadowsEnabled;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 170;
    const d = 48;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Cached procedural pixel-art texture atlas, 10 crack stages, and dark dirt background
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.atlas = getCachedProceduralAtlas(maxAniso);
    this.callbacks.onAtlasReady(this.atlas.blockIcons, this.atlas.dirtBgDataUrl);
    this.callbacks.onLoadProgress?.(42, 'Preparing Voxel Materials & Lighting...');

    // Single global shared chunk materials (Fancy uses alphaTest leaf cutouts; Fast disables them)
    this.opaqueMat = new THREE.MeshStandardMaterial({
      map: this.atlas.texture,
      color: 0xffffff,
      vertexColors: true,
      alphaTest: this.settings.graphicsQuality === 'fancy' ? 0.5 : 0,
      roughness: 0.9,
      metalness: 0.02,
      envMapIntensity: 0.32,
    });
    applyAtlasTilingShader(this.opaqueMat, this.lightUniforms);

    this.translucentMat = new THREE.MeshStandardMaterial({
      map: this.atlas.texture,
      color: 0xffffff,
      vertexColors: true,
      transparent: true,
      opacity: 0.86,
      roughness: 0.22,
      metalness: 0.05,
      depthWrite: false,
      side: THREE.DoubleSide,
      envMapIntensity: 0.7,
    });
    applyAtlasTilingShader(this.translucentMat, this.lightUniforms);

    this.cutoutMat = new THREE.MeshStandardMaterial({
      map: this.atlas.texture,
      color: 0xffffff,
      vertexColors: true,
      alphaTest: 0.5,
      roughness: 0.9,
      metalness: 0.02,
      side: THREE.DoubleSide,
      envMapIntensity: 0.25,
    });
    applyAtlasTilingShader(this.cutoutMat, this.lightUniforms);

    this.entityBlockMat = new THREE.MeshStandardMaterial({
      map: this.atlas.texture,
      color: 0xffffff,
      roughness: 0.86,
      metalness: 0.03,
    });

    this.scene.add(this.chunkGroup);
    this.scene.add(this.entityGroup);

    // Instanced Torches (sticks + flames) — 2 draw calls total across entire world
    const torchStickGeo = new THREE.BoxGeometry(0.13, 0.62, 0.13);
    const torchFlameGeo = new THREE.BoxGeometry(0.15, 0.16, 0.15);
    const torchStickMat = new THREE.MeshStandardMaterial({ color: 0x7a522a, roughness: 0.92 });
    const torchFlameMat = new THREE.MeshBasicMaterial({ color: 0xffd24c });

    this.torchStickInstanced = new THREE.InstancedMesh(torchStickGeo, torchStickMat, MAX_INSTANCED_TORCHES);
    this.torchStickInstanced.count = 0;
    this.torchStickInstanced.frustumCulled = false;

    this.torchFlameInstanced = new THREE.InstancedMesh(torchFlameGeo, torchFlameMat, MAX_INSTANCED_TORCHES);
    this.torchFlameInstanced.count = 0;
    this.torchFlameInstanced.frustumCulled = false;

    this.scene.add(this.torchStickInstanced);
    this.scene.add(this.torchFlameInstanced);

    // Instanced Redstone visuals (Dust, Levers, Wooden Pressure Plates)
    const dustGeo = new THREE.BoxGeometry(0.76, 0.05, 0.76);
    const dustMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.05 });
    this.redstoneDustInstanced = new THREE.InstancedMesh(dustGeo, dustMat, MAX_REDSTONE_PROPS);
    this.redstoneDustInstanced.count = 0;
    this.redstoneDustInstanced.frustumCulled = false;

    const leverBaseGeo = new THREE.BoxGeometry(0.32, 0.14, 0.44);
    const leverBaseMat = new THREE.MeshStandardMaterial({ color: 0x77797f, roughness: 0.92 });
    this.leverBaseInstanced = new THREE.InstancedMesh(leverBaseGeo, leverBaseMat, MAX_REDSTONE_PROPS);
    this.leverBaseInstanced.count = 0;
    this.leverBaseInstanced.frustumCulled = false;

    const leverHandleGeo = new THREE.BoxGeometry(0.11, 0.5, 0.11);
    const leverHandleMat = new THREE.MeshStandardMaterial({ color: 0x7b522a, roughness: 0.9 });
    this.leverHandleInstanced = new THREE.InstancedMesh(leverHandleGeo, leverHandleMat, MAX_REDSTONE_PROPS);
    this.leverHandleInstanced.count = 0;
    this.leverHandleInstanced.frustumCulled = false;

    const plateGeo = new THREE.BoxGeometry(0.78, 0.09, 0.78);
    const plateMat = new THREE.MeshStandardMaterial({ color: 0xb68b52, roughness: 0.88 });
    this.pressurePlateInstanced = new THREE.InstancedMesh(plateGeo, plateMat, MAX_REDSTONE_PROPS);
    this.pressurePlateInstanced.count = 0;
    this.pressurePlateInstanced.frustumCulled = false;

    this.scene.add(this.redstoneDustInstanced);
    this.scene.add(this.leverBaseInstanced);
    this.scene.add(this.leverHandleInstanced);
    this.scene.add(this.pressurePlateInstanced);

    // Pre-allocated Chest Lid Hinge Pool (zero GC on chunk load or chest open/close)
    this.chestLidGeo = new THREE.BoxGeometry(1, 0.25, 1);
    mapBoxGeometryToTiles(this.chestLidGeo, [
      ATLAS_TILES.CHEST_SIDE,
      ATLAS_TILES.CHEST_SIDE,
      ATLAS_TILES.CHEST_TOP,
      ATLAS_TILES.OAK_PLANKS,
      ATLAS_TILES.CHEST_FRONT,
      ATLAS_TILES.CHEST_SIDE,
    ]);
    this.chestLatchGeo = new THREE.BoxGeometry(0.125, 0.19, 0.0625);
    mapBoxGeometryToTiles(this.chestLatchGeo, [
      ATLAS_TILES.CHEST_LATCH,
      ATLAS_TILES.CHEST_LATCH,
      ATLAS_TILES.CHEST_LATCH,
      ATLAS_TILES.CHEST_LATCH,
      ATLAS_TILES.CHEST_LATCH,
      ATLAS_TILES.CHEST_LATCH,
    ]);
    for (let i = 0; i < MAX_CHEST_LIDS; i++) {
      const root = new THREE.Group();
      root.visible = false;
      const hinge = new THREE.Group();
      const lidMesh = new THREE.Mesh(this.chestLidGeo, this.entityBlockMat);
      const latchMesh = new THREE.Mesh(this.chestLatchGeo, this.entityBlockMat);
      hinge.add(lidMesh);
      hinge.add(latchMesh);
      root.add(hinge);
      this.chestLidGroup.add(root);
      this.chestLidSlots.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        facing: 0,
        chestType: 0,
        openFrac: 0,
        root,
        hinge,
        lidMesh,
        latchMesh,
      });
    }
    this.scene.add(this.chestLidGroup);

    // Pre-allocated 3D Rain Streak Volume
    for (let i = 0; i < RAIN_STREAK_COUNT; i++) {
      this.rainSeeds[i * 3 + 0] = (Math.random() - 0.5) * 26;
      this.rainSeeds[i * 3 + 1] = Math.random() * 20;
      this.rainSeeds[i * 3 + 2] = (Math.random() - 0.5) * 26;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.LineBasicMaterial({
      color: 0xaad4ff,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, rainMat);
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    this.scene.add(this.rainLines);

    // Pooled 3D articulated Mob visuals (Zombies, Pigs, Sheep, Cows, Chickens, Villagers)
    this.mobVisuals = new MobVisualPool(this.scene);

    // Pooled 3D Multiplayer Steve avatars + overhead billboard nametags
    this.remotePlayers = new RemotePlayerPool(this.atlas.texture);
    this.scene.add(this.remotePlayers.group);

    // Pre-allocated pool of 64 floating 3D dropped item meshes (zero GC on break/drop)
    this.defaultDropGeo = new THREE.BoxGeometry(0.28, 0.28, 0.28);
    for (let i = 0; i < MAX_DROPS; i++) {
      const mesh = new THREE.Mesh(this.defaultDropGeo, this.entityBlockMat);
      mesh.visible = false;
      this.entityGroup.add(mesh);
      this.dropPool.push({
        active: false,
        id: BlockId.Dirt,
        count: 0,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        pickupDelay: 0,
        mesh,
      });
    }

    // Pooled warm point lights for nearest torches (ALWAYS visible=true with intensity=0 when unused
    // so Three.js NEVER changes NUM_POINT_LIGHTS or triggers synchronous GLSL shader recompilation freezes!)
    for (let i = 0; i < TORCH_LIGHT_POOL_SIZE; i++) {
      const pl = new THREE.PointLight(0xffb552, 0, 12, 2);
      pl.visible = true;
      pl.position.set(0, -100, 0);
      this.scene.add(pl);
      this.torchLights.push(pl);
    }

    // Pre-allocated physical 3D Arrow projectile pool (zero GC during bow & skeleton combat)
    this.scene.add(this.arrowGroup);
    const arrowShaftGeo = new THREE.BoxGeometry(0.055, 0.055, 0.72);
    const arrowHeadGeo = new THREE.BoxGeometry(0.095, 0.095, 0.14);
    const arrowFletchGeo = new THREE.BoxGeometry(0.14, 0.03, 0.18);
    this.handToolGeos.push(arrowShaftGeo, arrowHeadGeo, arrowFletchGeo);
    const arrowShaftMat = new THREE.MeshStandardMaterial({ color: 0x8b6238, roughness: 0.9 });
    const arrowHeadMat = new THREE.MeshStandardMaterial({ color: 0x5c646d, roughness: 0.5, metalness: 0.45 });
    const arrowFletchMat = new THREE.MeshStandardMaterial({ color: 0xf0eee8, roughness: 0.92 });
    for (let i = 0; i < MAX_ARROWS; i++) {
      const g = new THREE.Group();
      const shaft = new THREE.Mesh(arrowShaftGeo, arrowShaftMat);
      const head = new THREE.Mesh(arrowHeadGeo, arrowHeadMat);
      head.position.set(0, 0, 0.36);
      const fletchA = new THREE.Mesh(arrowFletchGeo, arrowFletchMat);
      fletchA.position.set(0, 0, -0.32);
      const fletchB = new THREE.Mesh(arrowFletchGeo, arrowFletchMat);
      fletchB.position.set(0, 0, -0.32);
      fletchB.rotation.z = Math.PI / 2;
      g.add(shaft, head, fletchA, fletchB);
      g.visible = false;
      this.arrowGroup.add(g);
      this.arrowPool.push({
        active: false,
        fromPlayer: true,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        damage: 4,
        stuck: false,
        age: 0,
        group: g,
      });
    }

    // Sun & Moon discs
    this.sunMesh = new THREE.Mesh(
      new THREE.BoxGeometry(9, 9, 9),
      new THREE.MeshBasicMaterial({ color: 0xfff3c4, fog: false }),
    );
    this.scene.add(this.sunMesh);

    this.moonMesh = new THREE.Mesh(
      new THREE.BoxGeometry(6.5, 6.5, 6.5),
      new THREE.MeshBasicMaterial({ color: 0xdbe8ff, fog: false }),
    );
    this.scene.add(this.moonMesh);

    // 3D Starfield dome visible at night
    const starCount = 260;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const u = ((i * 73 + 17) % 997) / 997;
      const v = ((i * 193 + 41) % 991) / 991;
      const theta = u * Math.PI * 2;
      const phi = Math.acos(0.15 + v * 0.85);
      const r = 135;
      starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = r * Math.cos(phi);
      starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    this.starsMat = new THREE.PointsMaterial({
      color: 0xe6f0ff,
      size: 1.45,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0,
      fog: false,
      depthWrite: false,
    });
    this.starsMesh = new THREE.Points(starGeo, this.starsMat);
    this.starsMesh.frustumCulled = false;
    this.scene.add(this.starsMesh);

    // Drifting voxel clouds (high altitude Y=100+ with fog disabled so clouds stay crisp above mountains)
    const cloudCount = 28;
    const cloudGeo = new THREE.BoxGeometry(1, 1, 1);
    this.cloudMat = new THREE.MeshStandardMaterial({
      color: 0xf6f9fc,
      roughness: 1.0,
      metalness: 0.0,
      transparent: true,
      opacity: 0.88,
      fog: false,
    });
    this.cloudsMesh = new THREE.InstancedMesh(cloudGeo, this.cloudMat, cloudCount);
    this.cloudsMesh.frustumCulled = false;
    this.cloudsMesh.visible = true;
    this.cloudOffsets = [];
    for (let i = 0; i < cloudCount; i++) {
      const angle = (i / cloudCount) * Math.PI * 2 + (i % 3) * 0.4;
      const radius = 14 + (i % 6) * 14;
      this.cloudOffsets.push({
        x: Math.cos(angle) * radius,
        y: 100 + (i % 3) * 3,
        z: Math.sin(angle) * radius,
        sx: 8 + (i % 4) * 3.5,
        sz: 5 + ((i + 2) % 3) * 3,
      });
    }
    this.scene.add(this.cloudsMesh);

    // Crisp thin black wireframe selection outline on targeted block (with polygonOffset to prevent Z-fighting)
    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.006, 1.006, 1.006));
    this.selectionBox = new THREE.LineSegments(
      edges,
      new THREE.LineBasicMaterial({
        color: 0x111317,
        transparent: true,
        opacity: 0.92,
        polygonOffset: true,
        polygonOffsetFactor: -1.0,
        polygonOffsetUnits: -1.0,
        depthWrite: false,
      }),
    );
    this.selectionBox.visible = false;
    this.selectionBox.renderOrder = 5;
    this.scene.add(this.selectionBox);

    // Progressive breaking crack overlay mesh (stages 0..9)
    this.crackMat = new THREE.MeshBasicMaterial({
      map: this.atlas.crackTextures[0],
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.crackMesh = new THREE.Mesh(new THREE.BoxGeometry(1.004, 1.004, 1.004), this.crackMat);
    this.crackMesh.visible = false;
    this.crackMesh.renderOrder = 4;
    this.scene.add(this.crackMesh);

    // First-person held item / arm viewmodel
    this.handGroup = new THREE.Group();
    this.handBlockGeo = new THREE.BoxGeometry(0.28, 0.28, 0.28);
    this.handBlockMesh = new THREE.Mesh(
      this.handBlockGeo,
      new THREE.MeshStandardMaterial({
        map: this.atlas.texture,
        color: 0xffffff,
        roughness: 0.85,
        metalness: 0.04,
      }),
    );
    this.handArmMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.42, 0.18),
      new THREE.MeshStandardMaterial({ color: 0xc99a74, roughness: 0.92 }),
    );
    this.handArmMesh.rotation.set(0.45, 0.2, -0.2);
    this.handArmMesh.position.set(0.05, -0.06, 0.04);

    // Authentic pre-built 3D held Tool viewmodels (Pickaxe, Sword, Shovel — zero per-frame allocations)
    this.handToolHandleMat = new THREE.MeshStandardMaterial({ color: 0x7c532a, roughness: 0.9 });
    this.handToolHeadMat = new THREE.MeshStandardMaterial({ color: 0x8c9096, roughness: 0.65, metalness: 0.2 });
    this.handToolGroup = new THREE.Group();
    this.handToolGroup.position.set(0.02, -0.02, -0.04);
    this.handToolGroup.rotation.set(0.12, 0.62, -0.06);

    const addToolPart = (
      parent: THREE.Group,
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      mat: THREE.Material,
      rx = 0,
      rz = 0,
    ) => {
      const g = new THREE.BoxGeometry(w, h, d);
      this.handToolGeos.push(g);
      const m = new THREE.Mesh(g, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, 0, rz);
      parent.add(m);
    };

    // 1. 3D Pickaxe (wooden shaft + curved 3-part head)
    this.handPickaxeGroup = new THREE.Group();
    addToolPart(this.handPickaxeGroup, 0.045, 0.44, 0.045, 0, 0.02, 0, this.handToolHandleMat);
    addToolPart(this.handPickaxeGroup, 0.06, 0.06, 0.24, 0, 0.22, 0, this.handToolHeadMat);
    addToolPart(this.handPickaxeGroup, 0.052, 0.055, 0.13, 0, 0.18, -0.15, this.handToolHeadMat, 0.45, 0);
    addToolPart(this.handPickaxeGroup, 0.052, 0.055, 0.13, 0, 0.18, 0.15, this.handToolHeadMat, -0.45, 0);
    this.handPickaxeGroup.visible = false;
    this.handToolGroup.add(this.handPickaxeGroup);

    // 1b. 3D Axe (wooden shaft + broad asymmetric blade)
    this.handAxeGroup = new THREE.Group();
    addToolPart(this.handAxeGroup, 0.045, 0.44, 0.045, 0, 0.01, 0, this.handToolHandleMat);
    addToolPart(this.handAxeGroup, 0.056, 0.15, 0.14, 0, 0.16, -0.075, this.handToolHeadMat);
    addToolPart(this.handAxeGroup, 0.044, 0.2, 0.065, 0, 0.15, -0.15, this.handToolHeadMat);
    this.handAxeGroup.visible = false;
    this.handToolGroup.add(this.handAxeGroup);

    // 2. 3D Sword (hilt + crossguard + tapered blade)
    this.handSwordGroup = new THREE.Group();
    addToolPart(this.handSwordGroup, 0.045, 0.15, 0.045, 0, -0.14, 0, this.handToolHandleMat);
    addToolPart(this.handSwordGroup, 0.06, 0.045, 0.18, 0, -0.04, 0, this.handToolHandleMat);
    addToolPart(this.handSwordGroup, 0.04, 0.34, 0.085, 0, 0.15, 0, this.handToolHeadMat);
    addToolPart(this.handSwordGroup, 0.036, 0.08, 0.055, 0, 0.35, 0, this.handToolHeadMat);
    this.handSwordGroup.visible = false;
    this.handToolGroup.add(this.handSwordGroup);

    // 3. 3D Shovel (wooden shaft + rounded spade)
    this.handShovelGroup = new THREE.Group();
    addToolPart(this.handShovelGroup, 0.045, 0.42, 0.045, 0, -0.02, 0, this.handToolHandleMat);
    addToolPart(this.handShovelGroup, 0.045, 0.14, 0.14, 0, 0.23, 0, this.handToolHeadMat);
    this.handShovelGroup.visible = false;
    this.handToolGroup.add(this.handShovelGroup);

    // 3b. 3D Hoe (wooden shaft + angled L-blade for farming)
    this.handHoeGroup = new THREE.Group();
    addToolPart(this.handHoeGroup, 0.045, 0.44, 0.045, 0, 0.0, 0, this.handToolHandleMat);
    addToolPart(this.handHoeGroup, 0.052, 0.055, 0.18, 0, 0.21, -0.075, this.handToolHeadMat);
    addToolPart(this.handHoeGroup, 0.048, 0.09, 0.05, 0, 0.16, -0.15, this.handToolHeadMat);
    this.handHoeGroup.visible = false;
    this.handToolGroup.add(this.handHoeGroup);

    // 4. 3D Iron Shears (crossed iron blades + dark grip handles)
    this.handShearsGroup = new THREE.Group();
    addToolPart(this.handShearsGroup, 0.036, 0.14, 0.08, 0, -0.09, -0.055, this.handToolHandleMat, 0.2, 0);
    addToolPart(this.handShearsGroup, 0.036, 0.14, 0.08, 0, -0.09, 0.055, this.handToolHandleMat, -0.2, 0);
    addToolPart(this.handShearsGroup, 0.032, 0.26, 0.055, 0, 0.1, -0.038, this.handToolHeadMat, -0.28, 0);
    addToolPart(this.handShearsGroup, 0.032, 0.26, 0.055, 0, 0.1, 0.038, this.handToolHeadMat, 0.28, 0);
    this.handShearsGroup.visible = false;
    this.handToolGroup.add(this.handShearsGroup);

    // 5. 3D Wooden Bow (curved limbs + dynamic bowstring)
    this.handBowGroup = new THREE.Group();
    const bowWoodMat = new THREE.MeshStandardMaterial({ color: 0x865d34, roughness: 0.88 });
    const bowStringMat = new THREE.MeshStandardMaterial({ color: 0xe6e0d2, roughness: 0.92 });
    addToolPart(this.handBowGroup, 0.042, 0.16, 0.045, 0, 0, -0.05, bowWoodMat);
    addToolPart(this.handBowGroup, 0.04, 0.19, 0.042, 0, 0.14, 0.01, bowWoodMat, 0.48, 0);
    addToolPart(this.handBowGroup, 0.04, 0.19, 0.042, 0, -0.14, 0.01, bowWoodMat, -0.48, 0);
    addToolPart(this.handBowGroup, 0.036, 0.14, 0.038, 0, 0.25, 0.09, bowWoodMat, 0.85, 0);
    addToolPart(this.handBowGroup, 0.036, 0.14, 0.038, 0, -0.25, 0.09, bowWoodMat, -0.85, 0);
    const stringGeo = new THREE.BoxGeometry(0.014, 0.54, 0.014);
    this.handToolGeos.push(stringGeo);
    this.handBowStringMesh = new THREE.Mesh(stringGeo, bowStringMat);
    this.handBowStringMesh.position.set(0, 0, 0.13);
    this.handBowGroup.add(this.handBowStringMesh);
    this.handBowGroup.visible = false;
    this.handToolGroup.add(this.handBowGroup);

    // 6. 3D Wooden & Iron-Rimmed Shield
    this.handShieldGroup = new THREE.Group();
    const shieldWoodMat = new THREE.MeshStandardMaterial({ color: 0x9b6d3f, roughness: 0.88 });
    const shieldIronMat = new THREE.MeshStandardMaterial({ color: 0xbcc4ce, roughness: 0.42, metalness: 0.55 });
    addToolPart(this.handShieldGroup, 0.045, 0.46, 0.3, 0, 0, 0, shieldWoodMat);
    addToolPart(this.handShieldGroup, 0.056, 0.055, 0.34, 0, 0.22, 0, shieldIronMat);
    addToolPart(this.handShieldGroup, 0.056, 0.055, 0.34, 0, -0.22, 0, shieldIronMat);
    addToolPart(this.handShieldGroup, 0.056, 0.48, 0.045, 0, 0, -0.15, shieldIronMat);
    addToolPart(this.handShieldGroup, 0.056, 0.48, 0.045, 0, 0, 0.15, shieldIronMat);
    addToolPart(this.handShieldGroup, 0.072, 0.12, 0.12, 0, 0.02, 0, shieldIronMat);
    this.handShieldGroup.visible = false;
    this.handToolGroup.add(this.handShieldGroup);

    this.handToolGroup.visible = false;

    this.handGroup.add(this.handBlockMesh);
    this.handGroup.add(this.handArmMesh);
    this.handGroup.add(this.handToolGroup);
    this.handGroup.position.set(0.46, -0.36, -0.64);
    this.handGroup.rotation.set(0.22, -0.58, 0.08);
    this.handGroup.visible = false;
    this.viewmodelScene.add(this.handGroup);

    // 7. Offhand left-hand viewmodel (Shield or item block)
    this.offhandGroup = new THREE.Group();
    this.offhandShieldGroup = new THREE.Group();
    addToolPart(this.offhandShieldGroup, 0.045, 0.46, 0.3, 0, 0, 0, shieldWoodMat);
    addToolPart(this.offhandShieldGroup, 0.056, 0.055, 0.34, 0, 0.22, 0, shieldIronMat);
    addToolPart(this.offhandShieldGroup, 0.056, 0.055, 0.34, 0, -0.22, 0, shieldIronMat);
    addToolPart(this.offhandShieldGroup, 0.056, 0.48, 0.045, 0, 0, -0.15, shieldIronMat);
    addToolPart(this.offhandShieldGroup, 0.056, 0.48, 0.045, 0, 0, 0.15, shieldIronMat);
    addToolPart(this.offhandShieldGroup, 0.072, 0.12, 0.12, 0, 0.02, 0, shieldIronMat);
    this.offhandShieldGroup.visible = false;
    this.offhandGroup.add(this.offhandShieldGroup);

    this.offhandBlockGeo = new THREE.BoxGeometry(0.24, 0.24, 0.24);
    this.offhandBlockMesh = new THREE.Mesh(
      this.offhandBlockGeo,
      new THREE.MeshStandardMaterial({
        map: this.atlas.texture,
        roughness: 0.88,
        metalness: 0.02,
      }),
    );
    this.offhandBlockMesh.visible = false;
    this.offhandGroup.add(this.offhandBlockMesh);
    this.offhandGroup.position.set(-0.54, -0.42, -0.68);
    this.offhandGroup.rotation.set(0.14, 0.36, -0.06);
    this.offhandGroup.visible = false;
    this.viewmodelScene.add(this.offhandGroup);

    this.difficulty = this.settings.difficulty;
    this.updateHeldItemVisual();

    // Pooled instanced debris & flame particles (zero GC in loop)
    const pGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
    const pMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0.02,
    });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, PARTICLE_POOL_SIZE);
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.frustumCulled = false;
    this.particleMesh.count = 0;
    this.particleMesh.visible = false;
    _scale.set(0, 0, 0);
    _mat4.compose(_tempVecA.set(0, -100, 0), _quat.identity(), _scale);
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        vrx: 0,
        vry: 0,
        age: 0,
        life: 0.5,
        scale: 1,
      });
      this.particleMesh.setMatrixAt(i, _mat4);
      this.particleMesh.setColorAt(i, _color.setHex(0xffffff));
      this.particleColors[i * 3 + 0] = 1;
      this.particleColors[i * 3 + 1] = 1;
      this.particleColors[i * 3 + 2] = 1;
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.particleMesh);

    // Articulated 3D Ender Dragon rig, rotating End Crystals, Dragon Breath clouds, Thrown Orbs & EXP orbs
    this.scene.add(this.dragonGroup);
    this.dragonRig = createEnderDragonRig(this.dragonGroup);
    this.endCrystalPool = new EndCrystalPool(this.dragonGroup);
    this.dragonBreathPool = new DragonBreathPool(this.dragonGroup);
    this.thrownOrbPool = new ThrownOrbPool(this.arrowGroup);
    this.xpOrbs = new XpOrbPool(this.scene);

    // Initialize world & player
    this.callbacks.onLoadProgress?.(64, 'Generating Terrain, Caves & Villages...');
    this.world = new VoxelWorld(initialSeed, 'default', 'overworld');
    this.dimension = 'overworld';
    this.dimensionWorlds = { overworld: this.world };
    this.bindWorldDeltaEmitter();
    this.player = createInitialPlayerState(this.world);
    this.rebuildInitialWorld();
    this.updateSkyAndLighting(0);
    this.updateClouds(0);

    this.callbacks.onLoadProgress?.(86, 'Pre-compiling WebGL Shaders...');
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
      this.renderer.compile(this.viewmodelScene, this.viewmodelCamera);
    }

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);
    this.bindEvents();

    this.lastFrameMs = performance.now();
    this.scheduleNextFrame();
    window.setTimeout(() => {
      if (!this.disposed) {
        this.callbacks.onLoadProgress?.(100, 'Ready!');
      }
    }, 90);
  }

  private clearDynamicEntities(): void {
    for (const tnt of this.primedTnts) {
      this.entityGroup.remove(tnt.mesh);
      tnt.mesh.geometry.dispose();
      tnt.mat.dispose();
    }
    this.primedTnts.length = 0;

    for (const fb of this.fallingBlocks) {
      this.entityGroup.remove(fb.mesh);
      fb.mesh.geometry.dispose();
    }
    this.fallingBlocks.length = 0;

    for (let i = 0; i < this.dropPool.length; i++) {
      this.dropPool[i].active = false;
      this.dropPool[i].mesh.visible = false;
    }

    for (let i = 0; i < this.arrowPool.length; i++) {
      this.arrowPool[i].active = false;
      this.arrowPool[i].group.visible = false;
    }
    this.thrownOrbPool.clear();
    this.dragonBreathClouds.length = 0;
    this.dragonBreathPool.hideAll();

    for (let i = 0; i < this.mobPool.length; i++) {
      this.mobPool[i].active = false;
    }
    this.mobVisuals.syncAll(this.mobPool, 0);
    this.targetMob = null;
    this.plateStates.clear();
    this.torchLightDebounce.clear();
  }

  private populateInitialMobs(): void {
    // Only spawn Overworld animals, cave monsters & Villagers in the Overworld!
    if (this.dimension === 'end') {
      if (this.difficulty !== 'peaceful' && !this.multiplayerActive) {
        for (let e = 0; e < 6; e++) {
          const ang = (e / 6) * Math.PI * 2 + 0.4;
          const ex = Math.floor(Math.cos(ang) * 16);
          const ez = Math.floor(Math.sin(ang) * 16);
          const ey = this.world.findSurfaceY(ex + 0.5, ez + 0.5);
          spawnMobInPool(this.mobPool, 'enderman', ex + 0.5, ey + 0.05, ez + 0.5);
        }
        this.mobVisuals.syncAll(this.mobPool, 0);
      }
      return;
    }
    if (this.dimension === 'nether') {
      this.mobVisuals.syncAll(this.mobPool, 0);
      return;
    }

    const px = this.player.x;
    const pz = this.player.z;

    // Spawn peaceful Pigs, Sheep, Cows & Chickens in the sunny meadow & lookout courtyard
    const passiveOffsets: Array<{ dx: number; dz: number; kind: 'pig' | 'sheep' | 'cow' | 'chicken' }> = [
      { dx: -11, dz: -7, kind: 'pig' },
      { dx: 7, dz: -10, kind: 'sheep' },
      { dx: -4, dz: -17, kind: 'cow' },
      { dx: 12, dz: 5, kind: 'chicken' },
      { dx: -15, dz: 4, kind: 'sheep' },
      { dx: 4, dz: 13, kind: 'cow' },
      { dx: 14, dz: -6, kind: 'chicken' },
    ];
    for (let i = 0; i < passiveOffsets.length; i++) {
      const o = passiveOffsets[i];
      const mx = Math.floor(px + o.dx) + 0.5;
      const mz = Math.floor(pz + o.dz) + 0.5;
      const my = this.world.findSurfaceY(mx, mz);
      const ground = this.world.getBlockInt(Math.floor(mx), my - 1, Math.floor(mz));
      if (ground !== BlockId.Water && ground !== BlockId.Lava) {
        spawnMobInPool(this.mobPool, o.kind, mx, my + 0.05, mz);
      }
    }

    // Spawn initial hostile mobs tucked in dark caves or shaded outskirts (NEVER in Peaceful mode)
    if (this.difficulty !== 'peaceful') {
      const initialHostiles: ReadonlyArray<MobKind> = ['zombie', 'creeper', 'skeleton', 'spider'];
      const targetInitialCount = this.difficulty === 'hard' ? 4 : 3;
      let hostilesSpawned = 0;
      for (let attempt = 0; attempt < 32 && hostilesSpawned < targetInitialCount; attempt++) {
        const ang = (attempt / 32) * Math.PI * 2 + 0.6;
        const dist = 18 + (attempt % 4) * 4;
        const zx = Math.floor(px + Math.cos(ang) * dist);
        const zz = Math.floor(pz + Math.sin(ang) * dist);
        const kind = initialHostiles[hostilesSpawned % initialHostiles.length];
        // Prefer underground cave air pocket below Y=32
        let placed = false;
        for (let zy = 8; zy <= 30; zy++) {
          if (
            this.world.isSolidInt(zx, zy - 1, zz) &&
            this.world.getBlockInt(zx, zy, zz) === BlockId.Air &&
            this.world.getBlockInt(zx, zy + 1, zz) === BlockId.Air
          ) {
            spawnMobInPool(this.mobPool, kind, zx + 0.5, zy + 0.05, zz + 0.5);
            hostilesSpawned++;
            placed = true;
            break;
          }
        }
        if (!placed && attempt >= 24) {
          const sy = this.world.findSurfaceY(zx + 0.5, zz + 0.5);
          if (this.world.getBlockInt(zx, sy - 1, zz) !== BlockId.Water) {
            spawnMobInPool(this.mobPool, kind, zx + 0.5, sy + 0.05, zz + 0.5);
            hostilesSpawned++;
          }
        }
      }
    }

    // Spawn 3 peaceful Villagers roaming around the procedural Village plaza
    const vc = this.world.getPrimaryVillageCenter();
    const villagerOffsets: Array<[number, number]> = [
      [-3, 2],
      [4, -3],
      [2, 5],
    ];
    for (let i = 0; i < villagerOffsets.length; i++) {
      const [ox, oz] = villagerOffsets[i];
      const vx = vc.x + ox + 0.5;
      const vz = vc.z + oz + 0.5;
      const vy = this.world.findSurfaceY(vx, vz);
      const ground = this.world.getBlockInt(Math.floor(vx), vy - 1, Math.floor(vz));
      if (ground !== BlockId.Water && ground !== BlockId.Lava) {
        spawnMobInPool(this.mobPool, 'villager', vx, vy + 0.05, vz);
      }
    }

    this.mobVisuals.syncAll(this.mobPool, 0);
  }

  /**
   * Synchronously builds only the immediate spawn neighborhood (5x5 chunks)
   * so initial boot is fast, then streams outer chunks smoothly via time-slicing.
   */
  private rebuildInitialWorld(): void {
    this.worldRebuildSeq++;
    this.clearDynamicEntities();
    this.chunkQueue.reset();
    for (const entry of this.chunkMeshes.values()) {
      this.disposeChunkEntry(entry);
    }
    this.chunkMeshes.clear();
    this.syncRenderOrigin(this.player.x, this.player.z);

    const pCx = worldToChunkCoord(this.player.x);
    const pCz = worldToChunkCoord(this.player.z);

    // Build immediate spawn + lookout tower neighborhood (radius 2 = 25 chunks)
    const immediateRadius = Math.min(2, this.settings.renderDistance);
    this.world.ensureChunksAround(pCx, pCz, immediateRadius);
    for (let dz = -immediateRadius; dz <= immediateRadius; dz++) {
      for (let dx = -immediateRadius; dx <= immediateRadius; dx++) {
        const cx = pCx + dx;
        const cz = pCz + dz;
        const key = packChunkKey(cx, cz);
        this.world.dirtyChunks.delete(key);
        this.commitChunkMesh(key, cx, cz, buildChunkGeometry(this.world, cx, cz));
      }
    }

    // Queue outer rings for smooth time-sliced background streaming
    this.chunkQueue.updateFocus(pCx, pCz, this.settings.renderDistance, (cx, cz) =>
      this.world.hasChunk(cx, cz),
    );
    this.rebuildTorchInstances();
    this.updateRedstoneNetwork();
    this.rebuildRedstoneInstances();
    this.populateInitialMobs();
    this.updateFogRange();
    this.invalidateRaycastCache();
    this.hudDirty = true;
  }

  /**
   * Non-blocking, time-sliced world rebuild that yields between animation frames
   * so the "Loading World..." screen stays responsive with zero UI lockups or renderer re-mounts.
   */
  private async rebuildInitialWorldAsync(
    onProgress?: (progress: number, label: string) => void,
  ): Promise<boolean> {
    const seq = ++this.worldRebuildSeq;
    const yieldFrame = () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      });

    this.clearDynamicEntities();
    this.chunkQueue.reset();
    for (const entry of this.chunkMeshes.values()) {
      this.disposeChunkEntry(entry);
    }
    this.chunkMeshes.clear();
    this.syncRenderOrigin(this.player.x, this.player.z);

    const pCx = worldToChunkCoord(this.player.x);
    const pCz = worldToChunkCoord(this.player.z);
    const immediateRadius = Math.min(2, this.settings.renderDistance);

    // Collect spiral-ordered immediate chunks around spawn
    const coords: Array<[number, number]> = [];
    for (let dz = -immediateRadius; dz <= immediateRadius; dz++) {
      for (let dx = -immediateRadius; dx <= immediateRadius; dx++) {
        coords.push([pCx + dx, pCz + dz]);
      }
    }
    coords.sort(
      (a, b) =>
        (a[0] - pCx) * (a[0] - pCx) +
        (a[1] - pCz) * (a[1] - pCz) -
        ((b[0] - pCx) * (b[0] - pCx) + (b[1] - pCz) * (b[1] - pCz)),
    );

    onProgress?.(15, 'Loading World...');
    await yieldFrame();
    if (this.disposed || seq !== this.worldRebuildSeq) return false;

    // Phase 1: Generate voxel terrain chunks (time-sliced ~8ms per frame)
    let i = 0;
    while (i < coords.length) {
      const sliceStart = performance.now();
      while (i < coords.length) {
        const [cx, cz] = coords[i++];
        this.world.ensureChunk(cx, cz);
        if (performance.now() - sliceStart >= 8) break;
      }
      if (this.disposed || seq !== this.worldRebuildSeq) return false;
      onProgress?.(15 + Math.round((i / coords.length) * 35), 'Generating Terrain...');
      await yieldFrame();
      if (this.disposed || seq !== this.worldRebuildSeq) return false;
    }

    // Phase 2: Build lighting & greedy meshes (time-sliced ~8ms per frame)
    let m = 0;
    while (m < coords.length) {
      const sliceStart = performance.now();
      while (m < coords.length) {
        const [cx, cz] = coords[m++];
        const key = packChunkKey(cx, cz);
        this.world.dirtyChunks.delete(key);
        this.commitChunkMesh(key, cx, cz, buildChunkGeometry(this.world, cx, cz));
        if (performance.now() - sliceStart >= 8) break;
      }
      if (this.disposed || seq !== this.worldRebuildSeq) return false;
      onProgress?.(50 + Math.round((m / coords.length) * 42), 'Building World Geometry...');
      await yieldFrame();
      if (this.disposed || seq !== this.worldRebuildSeq) return false;
    }

    // Queue remaining outer render-distance rings for smooth 4ms/frame background streaming
    this.chunkQueue.updateFocus(pCx, pCz, this.settings.renderDistance, (cx, cz) =>
      this.world.hasChunk(cx, cz),
    );
    this.rebuildTorchInstances();
    this.updateRedstoneNetwork();
    this.rebuildRedstoneInstances();
    this.populateInitialMobs();
    this.updateFogRange();
    this.invalidateRaycastCache();
    this.hudDirty = true;
    onProgress?.(100, 'Ready!');
    return true;
  }

  private disposeChunkEntry(entry: ChunkMeshEntry): void {
    if (entry.opaqueMesh) {
      this.chunkGroup.remove(entry.opaqueMesh);
      entry.opaqueMesh.geometry.dispose();
    }
    if (entry.translucentMesh) {
      this.chunkGroup.remove(entry.translucentMesh);
      entry.translucentMesh.geometry.dispose();
    }
    if (entry.cutoutMesh) {
      this.chunkGroup.remove(entry.cutoutMesh);
      entry.cutoutMesh.geometry.dispose();
    }
  }

  /**
   * Keeps the floating GPU render origin within +/-256 blocks of the active focus point.
   * All Three.js scene meshes/instances are positioned relative to (renderOriginX, 0, renderOriginZ)
   * so WebGL Float32 matrices retain sub-millimeter precision even millions of blocks from spawn.
   */
  private syncRenderOrigin(focusX: number, focusZ: number): void {
    const nextOx = computeFloatingOrigin(focusX, this.renderOriginX);
    const nextOz = computeFloatingOrigin(focusZ, this.renderOriginZ);
    if (nextOx === this.renderOriginX && nextOz === this.renderOriginZ) return;

    this.renderOriginX = nextOx;
    this.renderOriginZ = nextOz;

    for (const entry of this.chunkMeshes.values()) {
      const lx = entry.cx * CHUNK_SIZE - nextOx;
      const lz = entry.cz * CHUNK_SIZE - nextOz;
      if (entry.opaqueMesh) entry.opaqueMesh.position.set(lx, 0, lz);
      if (entry.translucentMesh) entry.translucentMesh.position.set(lx, 0, lz);
      if (entry.cutoutMesh) entry.cutoutMesh.position.set(lx, 0, lz);
    }

    this.mobVisuals.group.position.set(-nextOx, 0, -nextOz);
    this.remotePlayers.group.position.set(-nextOx, 0, -nextOz);
    this.arrowGroup.position.set(-nextOx, 0, -nextOz);
    this.dragonGroup.position.set(-nextOx, 0, -nextOz);
    this.xpOrbs.group.position.set(-nextOx, 0, -nextOz);

    for (let i = 0; i < this.primedTnts.length; i++) {
      const t = this.primedTnts[i];
      t.mesh.position.set(t.x - nextOx, t.y, t.z - nextOz);
    }
    for (let i = 0; i < this.fallingBlocks.length; i++) {
      const fb = this.fallingBlocks[i];
      fb.mesh.position.set(fb.x - nextOx, fb.y, fb.z - nextOz);
    }
    for (let i = 0; i < this.dropPool.length; i++) {
      const item = this.dropPool[i];
      if (item.active) {
        item.mesh.position.set(item.x - nextOx, item.y, item.z - nextOz);
      }
    }

    this.torchesDirty = true;
    this.redstonePropsDirty = true;
    this.chestLidsDirty = true;
    this.invalidateRaycastCache();
  }

  private commitChunkMesh(key: number, cx: number, cz: number, builtGeo: ChunkMeshResult): void {
    const existing = this.chunkMeshes.get(key);
    if (existing) {
      this.disposeChunkEntry(existing);
    }

    let opaqueMesh: THREE.Mesh | null = null;
    let translucentMesh: THREE.Mesh | null = null;
    let cutoutMesh: THREE.Mesh | null = null;
    const localChunkX = cx * CHUNK_SIZE - this.renderOriginX;
    const localChunkZ = cz * CHUNK_SIZE - this.renderOriginZ;

    if (builtGeo.opaque) {
      opaqueMesh = new THREE.Mesh(builtGeo.opaque, this.opaqueMat);
      opaqueMesh.position.set(localChunkX, 0, localChunkZ);
      opaqueMesh.castShadow = !this.isSoftwareGl && this.settings.shadowsEnabled;
      opaqueMesh.receiveShadow = !this.isSoftwareGl && this.settings.shadowsEnabled;
      this.chunkGroup.add(opaqueMesh);
    }

    if (builtGeo.translucent) {
      translucentMesh = new THREE.Mesh(builtGeo.translucent, this.translucentMat);
      translucentMesh.position.set(localChunkX, 0, localChunkZ);
      translucentMesh.renderOrder = 2;
      this.chunkGroup.add(translucentMesh);
    }

    if (builtGeo.cutout) {
      cutoutMesh = new THREE.Mesh(builtGeo.cutout, this.cutoutMat);
      cutoutMesh.position.set(localChunkX, 0, localChunkZ);
      this.chunkGroup.add(cutoutMesh);
    }

    this.chunkMeshes.set(key, {
      cx,
      cz,
      opaqueMesh,
      translucentMesh,
      cutoutMesh,
      torches: builtGeo.torches,
      redstoneProps: builtGeo.redstoneProps,
      chests: builtGeo.chests,
    });
    this.torchesDirty = true;
    this.redstonePropsDirty = true;
    this.chestLidsDirty = true;
  }

  /** Marks the edited chunk (and any boundary neighbor) for priority rebuild on this/next frame */
  private prioritizeEditedChunkAt(wx: number, wz: number): void {
    const cx = worldToChunkCoord(wx);
    const cz = worldToChunkCoord(wz);
    this.chunkQueue.enqueuePriorityDirty(cx, cz);
    const lx = ((Math.floor(wx) % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    const lz = ((Math.floor(wz) % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
    if (lx === 0 && this.world.hasChunk(cx - 1, cz)) this.chunkQueue.enqueuePriorityDirty(cx - 1, cz);
    if (lx === CHUNK_SIZE - 1 && this.world.hasChunk(cx + 1, cz)) this.chunkQueue.enqueuePriorityDirty(cx + 1, cz);
    if (lz === 0 && this.world.hasChunk(cx, cz - 1)) this.chunkQueue.enqueuePriorityDirty(cx, cz - 1);
    if (lz === CHUNK_SIZE - 1 && this.world.hasChunk(cx, cz + 1)) this.chunkQueue.enqueuePriorityDirty(cx, cz + 1);
  }

  /**
   * Time-sliced chunk streaming, meshing, GPU upload (max 1 chunk/frame), and memory eviction.
   * Keeps frame times flat with zero multi-chunk GC or upload spikes!
   */
  private processChunkPipeline(centerX: number, centerZ: number): void {
    const startMs = performance.now();
    const pCx = worldToChunkCoord(centerX);
    const pCz = worldToChunkCoord(centerZ);
    const r = this.settings.renderDistance;
    const evictRange = r + 1;

    // 1. Update spiral generation queue ONLY if player crossed a chunk boundary or changed render distance
    this.chunkQueue.updateFocus(pCx, pCz, r, (cx, cz) => this.world.hasChunk(cx, cz));

    // 2. Dispose & unload out-of-range chunks (up to 2 per frame, freeing both GPU buffers & Uint8Array RAM)
    this.unloadScratchKeys.length = 0;
    for (const [key, entry] of this.chunkMeshes) {
      if (Math.abs(entry.cx - pCx) > evictRange || Math.abs(entry.cz - pCz) > evictRange) {
        this.unloadScratchKeys.push(key);
        if (this.unloadScratchKeys.length >= 2) break;
      }
    }
    if (this.unloadScratchKeys.length > 0) {
      for (let i = 0; i < this.unloadScratchKeys.length; i++) {
        const key = this.unloadScratchKeys[i];
        const entry = this.chunkMeshes.get(key);
        if (entry) {
          this.disposeChunkEntry(entry);
          this.chunkMeshes.delete(key);
          this.world.unloadChunk(entry.cx, entry.cz);
          this.torchesDirty = true;
          this.redstonePropsDirty = true;
          this.chestLidsDirty = true;
        }
      }
      this.chunkQueue.pruneOutOfRange(pCx, pCz, evictRange);
    }

    // Flush debounced torch/lantern chunk light rebuilds once rapid placement burst settles
    if (this.torchLightDebounce.size > 0) {
      for (const [key, readyAt] of this.torchLightDebounce) {
        if (startMs >= readyAt) {
          this.torchLightDebounce.delete(key);
          this.world.dirtyChunks.add(key);
        }
      }
    }

    // 3. Strictly 1 chunk GPU mesh commit per frame (priority player edit takes precedence over background stream)
    let uploadedThisFrame = false;
    const prioKey = this.chunkQueue.popPriorityDirty();
    if (prioKey !== undefined) {
      const cx = unpackChunkX(prioKey);
      const cz = unpackChunkZ(prioKey);
      if (this.world.hasChunk(cx, cz)) {
        this.world.dirtyChunks.delete(prioKey);
        this.torchLightDebounce.delete(prioKey);
        const geo = buildChunkGeometry(this.world, cx, cz);
        this.commitChunkMesh(prioKey, cx, cz, geo);
        uploadedThisFrame = true;
      }
    } else {
      const ready = this.chunkQueue.shiftReadyUpload();
      if (ready) {
        if (Math.abs(ready.cx - pCx) <= evictRange && Math.abs(ready.cz - pCz) <= evictRange) {
          this.commitChunkMesh(ready.key, ready.cx, ready.cz, ready.result);
          uploadedThisFrame = true;
        } else {
          ready.result.opaque?.dispose();
          ready.result.translucent?.dispose();
          ready.result.cutout?.dispose();
        }
      }
    }

    // 4. Time-sliced background generation / meshing strictly bounded to CHUNK_FRAME_BUDGET_MS (3ms)
    if (performance.now() - startMs >= CHUNK_FRAME_BUDGET_MS) return;

    // Never build a second chunk mesh in the same frame we already uploaded one (zero stutter guarantee)
    if (!uploadedThisFrame && this.chunkQueue.readyUploads.length < 2 && this.world.dirtyChunks.size > 0) {
      const dirtyKey = this.chunkQueue.pickNearestDirtyKey(this.world.dirtyChunks, pCx, pCz);
      if (dirtyKey !== null) {
        this.world.dirtyChunks.delete(dirtyKey);
        const cx = unpackChunkX(dirtyKey);
        const cz = unpackChunkZ(dirtyKey);
        if (
          this.world.hasChunk(cx, cz) &&
          Math.abs(cx - pCx) <= evictRange &&
          Math.abs(cz - pCz) <= evictRange
        ) {
          const result = buildChunkGeometry(this.world, cx, cz);
          this.commitChunkMesh(dirtyKey, cx, cz, result);
          uploadedThisFrame = true;
        }
      }
    }

    if (performance.now() - startMs >= CHUNK_FRAME_BUDGET_MS) return;

    // Generate at most 1 missing chunk per frame if still within the 4ms budget
    const genKey = this.chunkQueue.popNextGeneration();
    if (genKey !== undefined) {
      const cx = unpackChunkX(genKey);
      const cz = unpackChunkZ(genKey);
      if (
        !this.world.hasChunk(cx, cz) &&
        Math.abs(cx - pCx) <= r &&
        Math.abs(cz - pCz) <= r
      ) {
        this.world.ensureChunk(cx, cz);
      }
    }
  }

  /**
   * Rebuilds the two shared InstancedMeshes directly from world.torchMeta for loaded chunks.
   * Updates visually and feeds PointLights on the exact click frame in <0.1ms without waiting for chunk meshing!
   */
  private rebuildTorchInstances(): void {
    this.torchesDirty = false;
    this.allTorches.length = 0;

    for (const [k, attach] of this.world.torchMeta) {
      const c1 = k.indexOf(',');
      const c2 = k.indexOf(',', c1 + 1);
      if (c1 < 0 || c2 < 0) continue;
      const x = Number(k.slice(0, c1));
      const y = Number(k.slice(c1 + 1, c2));
      const z = Number(k.slice(c2 + 1));
      const cx = worldToChunkCoord(x);
      const cz = worldToChunkCoord(z);
      if (!this.chunkMeshes.has(packChunkKey(cx, cz))) continue;
      this.allTorches.push({ x, y, z, attach });
    }

    const count = Math.min(this.allTorches.length, MAX_INSTANCED_TORCHES);
    this.torchStickInstanced.count = count;
    this.torchFlameInstanced.count = count;
    this.torchStickInstanced.visible = count > 0;
    this.torchFlameInstanced.visible = count > 0;

    for (let i = 0; i < count; i++) {
      const t = this.allTorches[i];
      let ox = 0.5;
      let oy = 0;
      let oz = 0.5;
      let rx = 0;
      let rz = 0;

      if (t.attach === 'px') {
        ox = 0.88;
        oy = 0.16;
        rz = 0.38;
      } else if (t.attach === 'nx') {
        ox = 0.12;
        oy = 0.16;
        rz = -0.38;
      } else if (t.attach === 'pz') {
        oz = 0.88;
        oy = 0.16;
        rx = -0.38;
      } else if (t.attach === 'nz') {
        oz = 0.12;
        oy = 0.16;
        rx = 0.38;
      }

      _euler.set(rx, 0, rz, 'XYZ');
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);

      // Base torch transform (floating-origin relative for zero far-distance jitter)
      _mat4.compose(
        _tempVecA.set(t.x + ox - this.renderOriginX, t.y + oy, t.z + oz - this.renderOriginZ),
        _quat,
        _scale,
      );

      // Stick local offset (0, 0.31, 0)
      _mat4Sub.makeTranslation(0, 0.31, 0);
      _mat4Sub.premultiply(_mat4);
      this.torchStickInstanced.setMatrixAt(i, _mat4Sub);

      // Flame local offset (0, 0.66, 0)
      _mat4Sub.makeTranslation(0, 0.66, 0);
      _mat4Sub.premultiply(_mat4);
      this.torchFlameInstanced.setMatrixAt(i, _mat4Sub);
    }

    this.torchStickInstanced.instanceMatrix.needsUpdate = true;
    this.torchFlameInstanced.instanceMatrix.needsUpdate = true;
  }

  /** Debounces background chunk vertex-light rebuilds during rapid torch spam */
  private deferTorchLightRebuild(bx: number, bz: number): void {
    const readyAt = performance.now() + TORCH_LIGHT_DEBOUNCE_MS;
    const cx = worldToChunkCoord(bx);
    const cz = worldToChunkCoord(bz);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const key = packChunkKey(cx + dx, cz + dz);
        if (this.world.dirtyChunks.delete(key) || (dx === 0 && dz === 0)) {
          this.torchLightDebounce.set(key, readyAt);
        }
      }
    }
  }

  /** Zero-allocation top-K selection for nearest torch point lights (NEVER toggles light.visible!) */
  private updateTorchLights(elapsedSec: number): void {
    if (this.torchesDirty) {
      this.rebuildTorchInstances();
    }

    const total = this.allTorches.length;
    if (total === 0) {
      for (let i = 0; i < TORCH_LIGHT_POOL_SIZE; i++) {
        this.torchLights[i].intensity = 0;
      }
      return;
    }

    const px = this.player.x;
    const py = this.player.y + 1;
    const pz = this.player.z;
    const maxDist2 = 36 * 36;

    for (let k = 0; k < TORCH_LIGHT_POOL_SIZE; k++) {
      this.nearestTorchIdx[k] = -1;
      this.nearestTorchDist2[k] = maxDist2;
    }

    for (let i = 0; i < total; i++) {
      const t = this.allTorches[i];
      const dx = t.x + 0.5 - px;
      const dy = t.y + 0.5 - py;
      const dz = t.z + 0.5 - pz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= this.nearestTorchDist2[TORCH_LIGHT_POOL_SIZE - 1]) continue;

      // Insertion sort into fixed-size scratch buffer (zero heap allocations)
      let pos = TORCH_LIGHT_POOL_SIZE - 1;
      while (pos > 0 && d2 < this.nearestTorchDist2[pos - 1]) {
        this.nearestTorchDist2[pos] = this.nearestTorchDist2[pos - 1];
        this.nearestTorchIdx[pos] = this.nearestTorchIdx[pos - 1];
        pos--;
      }
      this.nearestTorchDist2[pos] = d2;
      this.nearestTorchIdx[pos] = i;
    }

    for (let i = 0; i < TORCH_LIGHT_POOL_SIZE; i++) {
      const light = this.torchLights[i];
      const idx = this.nearestTorchIdx[i];
      if (idx === -1) {
        light.intensity = 0;
        continue;
      }
      const t = this.allTorches[idx];
      light.position.set(t.x + 0.5 - this.renderOriginX, t.y + 0.8, t.z + 0.5 - this.renderOriginZ);
      light.intensity = 2.4 + Math.sin(elapsedSec * 14 + i * 2.1) * 0.25;
    }
  }

  /** Rebuilds instanced Redstone Dust, Levers, and Pressure Plates (zero per-frame allocation) */
  private rebuildRedstoneInstances(): void {
    this.redstonePropsDirty = false;
    this.allRedstoneProps.length = 0;

    for (const entry of this.chunkMeshes.values()) {
      for (let i = 0; i < entry.redstoneProps.length; i++) {
        this.allRedstoneProps.push(entry.redstoneProps[i]);
      }
    }

    let dustCount = 0;
    let leverCount = 0;
    let plateCount = 0;

    const ox = this.renderOriginX;
    const oz = this.renderOriginZ;

    for (let i = 0; i < this.allRedstoneProps.length; i++) {
      const prop = this.allRedstoneProps[i];
      const key = blockKey(prop.x, prop.y, prop.z);

      if (prop.id === BlockId.RedstoneDust && dustCount < MAX_REDSTONE_PROPS) {
        const power = this.redstonePowerMap.get(key) ?? 0;
        _scale.set(1, 1, 1);
        _mat4.compose(_tempVecA.set(prop.x + 0.5 - ox, prop.y + 0.025, prop.z + 0.5 - oz), _quat.identity(), _scale);
        this.redstoneDustInstanced.setMatrixAt(dustCount, _mat4);
        if (power > 0) {
          const glow = 0.48 + (power / 15) * 0.52;
          _color.setRGB(glow, 0.08 * glow, 0.05 * glow);
        } else {
          _color.setRGB(0.32, 0.05, 0.05);
        }
        this.redstoneDustInstanced.setColorAt(dustCount, _color);
        dustCount++;
      } else if (prop.id === BlockId.Lever && leverCount < MAX_REDSTONE_PROPS) {
        const on = this.world.leverStates.get(key) === true;
        _scale.set(1, 1, 1);
        _mat4.compose(_tempVecA.set(prop.x + 0.5 - ox, prop.y + 0.07, prop.z + 0.5 - oz), _quat.identity(), _scale);
        this.leverBaseInstanced.setMatrixAt(leverCount, _mat4);

        _euler.set(on ? 0.62 : -0.62, 0, 0, 'XYZ');
        _quat.setFromEuler(_euler);
        _mat4.compose(_tempVecA.set(prop.x + 0.5 - ox, prop.y + 0.12, prop.z + 0.5 - oz), _quat, _scale);
        _mat4Sub.makeTranslation(0, 0.24, 0);
        _mat4Sub.premultiply(_mat4);
        this.leverHandleInstanced.setMatrixAt(leverCount, _mat4Sub);
        leverCount++;
      } else if (prop.id === BlockId.PressurePlate && plateCount < MAX_REDSTONE_PROPS) {
        const pressed = this.plateStates.get(key) === true;
        _scale.set(1, pressed ? 0.35 : 1, 1);
        _mat4.compose(
          _tempVecA.set(prop.x + 0.5 - ox, prop.y + (pressed ? 0.016 : 0.045), prop.z + 0.5 - oz),
          _quat.identity(),
          _scale,
        );
        this.pressurePlateInstanced.setMatrixAt(plateCount, _mat4);
        plateCount++;
      }
    }

    this.redstoneDustInstanced.count = dustCount;
    this.leverBaseInstanced.count = leverCount;
    this.leverHandleInstanced.count = leverCount;
    this.pressurePlateInstanced.count = plateCount;
    this.redstoneDustInstanced.visible = dustCount > 0;
    this.leverBaseInstanced.visible = leverCount > 0;
    this.leverHandleInstanced.visible = leverCount > 0;
    this.pressurePlateInstanced.visible = plateCount > 0;

    this.redstoneDustInstanced.instanceMatrix.needsUpdate = true;
    if (this.redstoneDustInstanced.instanceColor) {
      this.redstoneDustInstanced.instanceColor.needsUpdate = true;
    }
    this.leverBaseInstanced.instanceMatrix.needsUpdate = true;
    this.leverHandleInstanced.instanceMatrix.needsUpdate = true;
    this.pressurePlateInstanced.instanceMatrix.needsUpdate = true;
  }

  private updateRedstoneNetwork(): void {
    const res = recomputeRedstoneNetwork(
      this.world,
      this.world.leverStates,
      this.plateStates,
      this.world.trackedRedstoneBlocks,
      this.redstonePowerMap,
    );

    if (res.activatedAnyActuator) {
      this.unlockAdvancement('redstone_engineer');
    }

    for (let i = 0; i < res.ignitedTnts.length; i++) {
      const [tx, ty, tz] = res.ignitedTnts[i];
      this.igniteTntAt(tx, ty, tz, 4.0);
    }

    // Prioritize rebuilding any chunks that had Redstone Lamps flip state
    for (const dirtyKey of this.world.dirtyChunks) {
      this.chunkQueue.enqueuePriorityDirty(unpackChunkX(dirtyKey), unpackChunkZ(dirtyKey));
    }

    this.redstonePropsDirty = true;
    this.hudDirty = true;
  }

  /** Lightweight per-frame check for player or mobs stepping onto Wooden Pressure Plates */
  private updatePressurePlates(): void {
    this.activePlatesScratch.clear();

    // Check player feet
    const pbx = Math.floor(this.player.x);
    const pby = Math.floor(this.player.y + 0.08);
    const pbz = Math.floor(this.player.z);
    if (this.world.getBlockInt(pbx, pby, pbz) === BlockId.PressurePlate) {
      this.activePlatesScratch.add(blockKey(pbx, pby, pbz));
    }

    // Check active mobs feet
    for (let i = 0; i < this.mobPool.length; i++) {
      const m = this.mobPool[i];
      if (!m.active) continue;
      const mx = Math.floor(m.x);
      const my = Math.floor(m.y + 0.08);
      const mz = Math.floor(m.z);
      if (this.world.getBlockInt(mx, my, mz) === BlockId.PressurePlate) {
        this.activePlatesScratch.add(blockKey(mx, my, mz));
      }
    }

    let changed = false;
    let turnedOn = false;

    for (const key of this.activePlatesScratch) {
      if (!this.plateStates.get(key)) {
        this.plateStates.set(key, true);
        changed = true;
        turnedOn = true;
      }
    }

    for (const [key, wasOn] of this.plateStates) {
      if (wasOn && !this.activePlatesScratch.has(key)) {
        this.plateStates.delete(key);
        changed = true;
      }
    }

    if (changed) {
      this.audio.playLeverClick(turnedOn);
      this.updateRedstoneNetwork();
    }
  }

  private updateFurnaces(dt: number, now: number): void {
    if (this.world.furnaces.size === 0) return;

    for (const [key, state] of this.world.furnaces) {
      const res = stepFurnace(state, dt);
      if (res.burningChanged) {
        const c1 = key.indexOf(',');
        const c2 = key.indexOf(',', c1 + 1);
        const fx = Number(key.slice(0, c1));
        const fy = Number(key.slice(c1 + 1, c2));
        const fz = Number(key.slice(c2 + 1));
        const cur = this.world.getBlockInt(fx, fy, fz);
        if (cur === BlockId.Furnace || cur === BlockId.FurnaceLit) {
          this.world.setBlock(fx, fy, fz, state.burnTime > 0 ? BlockId.FurnaceLit : BlockId.Furnace, true);
          this.prioritizeEditedChunkAt(fx, fz);
        }
      }
      if (res.smelted) {
        this.stats.itemsSmelted += 1;
        this.hudDirty = true;
      }
    }

    if (this.openContainer?.type === 'furnace' && now - this.lastFurnacePushMs > 120) {
      this.lastFurnacePushMs = now;
      const [fx, fy, fz] = this.openContainer.pos;
      const st = this.world.getFurnaceState(fx, fy, fz);
      this.callbacks.onFurnaceUpdate?.([fx, fy, fz], {
        input: st.input ? { ...st.input } : null,
        fuel: st.fuel ? { ...st.fuel } : null,
        output: st.output ? { ...st.output } : null,
        burnTime: st.burnTime,
        burnDuration: st.burnDuration,
        smeltProgress: st.smeltProgress,
      });
    }
  }

  private updateFogRange(): void {
    const maxDist = this.settings.renderDistance * CHUNK_SIZE;
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.near = Math.max(20, maxDist * 0.58);
      this.scene.fog.far = Math.max(44, maxDist * 1.15);
    }
  }

  private updateHeldItemVisual(): void {
    const slot = this.inventory[this.activeSlot];
    if (!slot || slot.count <= 0) {
      this.handBlockMesh.visible = false;
      this.handToolGroup.visible = false;
      this.handArmMesh.visible = true;
      return;
    }

    const def = getBlockDef(slot.id);
    if (def.toolKind) {
      this.handArmMesh.visible = false;
      this.handBlockMesh.visible = false;
      this.handToolGroup.visible = true;
      this.handPickaxeGroup.visible = def.toolKind === 'pickaxe';
      this.handAxeGroup.visible = def.toolKind === 'axe';
      this.handSwordGroup.visible = def.toolKind === 'sword';
      this.handShovelGroup.visible = def.toolKind === 'shovel';
      this.handHoeGroup.visible = def.toolKind === 'hoe';
      this.handShearsGroup.visible = def.toolKind === 'shears';
      this.handBowGroup.visible = def.toolKind === 'bow';
      this.handShieldGroup.visible = def.toolKind === 'shield';

      const isIron =
        slot.id === BlockId.IronPickaxe ||
        slot.id === BlockId.IronAxe ||
        slot.id === BlockId.IronSword ||
        slot.id === BlockId.IronShovel ||
        slot.id === BlockId.IronHoe ||
        slot.id === BlockId.Shears;
      const isWood =
        slot.id === BlockId.WoodPickaxe ||
        slot.id === BlockId.WoodAxe ||
        slot.id === BlockId.WoodSword ||
        slot.id === BlockId.WoodShovel ||
        slot.id === BlockId.WoodHoe;
      this.handToolHeadMat.color.setHex(isIron ? 0xdfe6ee : isWood ? 0xa57a49 : 0x8f9399);
      this.handToolHeadMat.metalness = isIron ? 0.65 : 0.1;
      this.handToolHeadMat.roughness = isIron ? 0.32 : 0.8;
      return;
    }

    this.handArmMesh.visible = false;
    this.handToolGroup.visible = false;
    this.handBlockMesh.visible = true;

    if (slot.id === BlockId.Torch || slot.id === BlockId.Stick || slot.id === BlockId.Lever) {
      this.handBlockMesh.scale.set(0.32, 1.35, 0.32);
    } else if (slot.id === BlockId.WoodenDoor) {
      this.handBlockMesh.scale.set(0.24, 1.35, 0.82);
    } else if (slot.id === BlockId.GlassPane) {
      this.handBlockMesh.scale.set(0.18, 0.92, 0.92);
    } else if (slot.id === BlockId.OakFence) {
      this.handBlockMesh.scale.set(0.45, 1.05, 0.45);
    } else if (slot.id === BlockId.OakSlab || slot.id === BlockId.CobblestoneSlab) {
      this.handBlockMesh.scale.set(1.0, 0.52, 1.0);
    } else if (slot.id === BlockId.RedstoneDust || slot.id === BlockId.PressurePlate) {
      this.handBlockMesh.scale.set(0.9, 0.25, 0.9);
    } else if (slot.id === BlockId.Lantern) {
      this.handBlockMesh.scale.set(0.55, 0.72, 0.55);
    } else if (
      slot.id === BlockId.OakSapling ||
      slot.id === BlockId.BirchSapling ||
      slot.id === BlockId.TallGrass ||
      slot.id === BlockId.Poppy ||
      slot.id === BlockId.Dandelion ||
      slot.id === BlockId.SugarCane ||
      slot.id === BlockId.Cobweb ||
      def.foodPoints > 0 ||
      def.itemOnly
    ) {
      this.handBlockMesh.scale.set(0.6, 0.6, 0.6);
    } else {
      this.handBlockMesh.scale.set(1, 1, 1);
    }
    mapBoxGeometryToBlock(this.handBlockGeo, slot.id);
    this.updateOffhandItemVisual();
  }

  private hasShieldAvailable(): boolean {
    return (
      this.inventory[this.activeSlot]?.id === BlockId.Shield ||
      this.offhandSlot?.id === BlockId.Shield
    );
  }

  private updateOffhandItemVisual(): void {
    const slot = this.offhandSlot;
    if (this.mode !== 'playing' || !slot || slot.count <= 0) {
      this.offhandGroup.visible = false;
      this.offhandShieldGroup.visible = false;
      this.offhandBlockMesh.visible = false;
      return;
    }
    this.offhandGroup.visible = true;
    if (slot.id === BlockId.Shield) {
      this.offhandShieldGroup.visible = true;
      this.offhandBlockMesh.visible = false;
    } else {
      this.offhandShieldGroup.visible = false;
      this.offhandBlockMesh.visible = true;
      const def = getBlockDef(slot.id);
      if (def.itemOnly || def.toolKind) {
        this.offhandBlockMesh.scale.set(0.65, 0.65, 0.65);
      } else {
        this.offhandBlockMesh.scale.set(1, 1, 1);
      }
      mapBoxGeometryToBlock(this.offhandBlockGeo, slot.id);
    }
  }

  private spawnParticles(bx: number, by: number, bz: number, colorHex: number, count = 14, speed = 4.2): void {
    _color.setHex(colorHex);
    for (let i = 0; i < count; i++) {
      let idx: number;
      if (this.activeParticleCount < PARTICLE_POOL_SIZE) {
        idx = this.activeParticleCount++;
      } else {
        idx = Math.floor(Math.random() * PARTICLE_POOL_SIZE);
      }
      const slot = this.particles[idx];

      slot.active = true;
      slot.x = bx + 0.15 + Math.random() * 0.7;
      slot.y = by + 0.15 + Math.random() * 0.7;
      slot.z = bz + 0.15 + Math.random() * 0.7;
      slot.vx = (Math.random() - 0.5) * speed;
      slot.vy = 1.6 + Math.random() * (speed * 0.85);
      slot.vz = (Math.random() - 0.5) * speed;
      slot.rx = Math.random() * Math.PI;
      slot.ry = Math.random() * Math.PI;
      slot.vrx = (Math.random() - 0.5) * 9;
      slot.vry = (Math.random() - 0.5) * 9;
      slot.age = 0;
      slot.life = 0.42 + Math.random() * 0.35;
      slot.scale = 0.7 + Math.random() * 0.65;

      const tint = 0.82 + Math.random() * 0.3;
      _colorTint.copy(_color).multiplyScalar(tint);
      this.particleColors[idx * 3 + 0] = _colorTint.r;
      this.particleColors[idx * 3 + 1] = _colorTint.g;
      this.particleColors[idx * 3 + 2] = _colorTint.b;
      this.particleMesh.setColorAt(idx, _colorTint);
    }
    this.particleMesh.count = this.activeParticleCount;
    this.particleMesh.visible = this.activeParticleCount > 0;
    if (this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  private updateParticles(dt: number): void {
    if (this.activeParticleCount === 0) {
      if (this.particleMesh.visible) this.particleMesh.visible = false;
      return;
    }
    let colorDirty = false;
    let i = 0;
    while (i < this.activeParticleCount) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        const lastIdx = this.activeParticleCount - 1;
        if (i < lastIdx) {
          const tail = this.particles[lastIdx];
          p.x = tail.x;
          p.y = tail.y;
          p.z = tail.z;
          p.vx = tail.vx;
          p.vy = tail.vy;
          p.vz = tail.vz;
          p.rx = tail.rx;
          p.ry = tail.ry;
          p.vrx = tail.vrx;
          p.vry = tail.vry;
          p.age = tail.age;
          p.life = tail.life;
          p.scale = tail.scale;
          p.active = true;
          const r = this.particleColors[lastIdx * 3 + 0];
          const g = this.particleColors[lastIdx * 3 + 1];
          const b = this.particleColors[lastIdx * 3 + 2];
          this.particleColors[i * 3 + 0] = r;
          this.particleColors[i * 3 + 1] = g;
          this.particleColors[i * 3 + 2] = b;
          _color.setRGB(r, g, b);
          this.particleMesh.setColorAt(i, _color);
          colorDirty = true;
        }
        this.particles[lastIdx].active = false;
        this.activeParticleCount = lastIdx;
        continue;
      }

      p.vy -= 18 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.rx += p.vrx * dt;
      p.ry += p.vry * dt;

      const s = p.scale * (1 - p.age / p.life);
      _euler.set(p.rx, p.ry, 0);
      _quat.setFromEuler(_euler);
      _scale.set(s, s, s);
      _mat4.compose(_tempVecA.set(p.x - this.renderOriginX, p.y, p.z - this.renderOriginZ), _quat, _scale);
      this.particleMesh.setMatrixAt(i, _mat4);
      i++;
    }
    this.particleMesh.count = this.activeParticleCount;
    this.particleMesh.visible = this.activeParticleCount > 0;
    if (this.activeParticleCount > 0) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
    }
    if (colorDirty && this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  private checkGravityColumn(x: number, y: number, z: number): void {
    for (let cy = y; cy < 62; cy++) {
      const id = this.world.getBlockInt(x, cy, z);
      const def = getBlockDef(id);
      if (!def.gravity) break;
      const below = this.world.getBlockInt(x, cy - 1, z);
      const belowDef = getBlockDef(below);
      if (below === BlockId.Air || belowDef.liquid || below === BlockId.Torch) {
        this.world.setBlock(x, cy, z, BlockId.Air, true);
        this.prioritizeEditedChunkAt(x, z);
        const geo = new THREE.BoxGeometry(1, 1, 1);
        mapBoxGeometryToBlock(geo, id);
        const mesh = new THREE.Mesh(geo, this.entityBlockMat);
        mesh.position.set(x + 0.5 - this.renderOriginX, cy + 0.5, z + 0.5 - this.renderOriginZ);
        this.entityGroup.add(mesh);
        this.fallingBlocks.push({
          id,
          x: x + 0.5,
          y: cy + 0.5,
          z: z + 0.5,
          vy: 0,
          mesh,
        });
      } else {
        break;
      }
    }
  }

  igniteTntAt(bx: number, by: number, bz: number, fuseSeconds = 4.0, broadcast = true): void {
    this.world.setBlock(bx, by, bz, BlockId.Air, true);
    this.prioritizeEditedChunkAt(bx, bz);

    const geo = new THREE.BoxGeometry(1, 1, 1);
    mapBoxGeometryToBlock(geo, BlockId.TNT);
    const mat = new THREE.MeshStandardMaterial({
      map: this.atlas.texture,
      color: 0xffffff,
      emissive: new THREE.Color(0x000000),
      roughness: 0.85,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(bx + 0.5 - this.renderOriginX, by + 0.5, bz + 0.5 - this.renderOriginZ);
    this.entityGroup.add(mesh);

    this.primedTnts.push({
      x: bx + 0.5,
      y: by + 0.5,
      z: bz + 0.5,
      vx: (Math.random() - 0.5) * 1.4,
      vy: 3.4,
      vz: (Math.random() - 0.5) * 1.4,
      fuse: fuseSeconds,
      mesh,
      mat,
    });

    this.audio.playFuse();
    if (broadcast && this.multiplayerActive) {
      this.callbacks.onLocalTntIgnite?.(bx, by, bz, fuseSeconds);
      this.callbacks.onLocalSound?.({ kind: 'fuse', x: bx + 0.5, y: by + 0.5, z: bz + 0.5 });
    }
    this.swingProgress = 1.0;
    this.hudDirty = true;
  }

  private detonateTnt(tnt: PrimedTntEntity): void {
    this.detonateExplosion(tnt.x, tnt.y, tnt.z, 3.6, false);
    this.stats.tntDetonated += 1;
    this.hudDirty = true;
  }

  private detonateExplosion(
    ex: number,
    ey: number,
    ez: number,
    power: number,
    isCreeper: boolean,
  ): void {
    const cx = Math.floor(ex);
    const cy = Math.floor(ey);
    const cz = Math.floor(ez);
    const res = this.world.explodeSphere(cx, cy, cz, power);

    this.audio.playExplosion();
    if (this.multiplayerActive) {
      this.callbacks.onLocalSound?.({ kind: 'explosion', x: ex, y: ey, z: ez });
    }
    this.cameraShake = Math.min(1.0, this.cameraShake + (isCreeper ? 0.85 : 0.75));
    this.spawnParticles(ex - 0.5, ey - 0.5, ez - 0.5, isCreeper ? 0x67b856 : 0xffaa33, 24, 9.5);
    this.spawnParticles(ex - 0.5, ey - 0.5, ez - 0.5, 0x55585f, 20, 7.8);

    const rad = Math.ceil(power) + 1;
    for (let dx = -rad; dx <= rad; dx++) {
      for (let dz = -rad; dz <= rad; dz++) {
        this.checkGravityColumn(cx + dx, cy + 1, cz + dz);
      }
    }

    for (let i = 0; i < res.chainedTnt.length; i++) {
      const [tx, ty, tz] = res.chainedTnt[i];
      this.igniteTntAt(tx, ty, tz, 0.65);
    }

    // Prioritize crater chunks smoothly (staggered 1/frame via priority queue)
    this.prioritizeEditedChunkAt(cx, cz);
    this.prioritizeEditedChunkAt(cx - rad, cz);
    this.prioritizeEditedChunkAt(cx + rad, cz);
    this.prioritizeEditedChunkAt(cx, cz - rad);
    this.prioritizeEditedChunkAt(cx, cz + rad);

    const blastRadius = isCreeper ? power * 2.15 : 6.5;
    const dist = Math.hypot(this.player.x - ex, this.player.y + 0.9 - ey, this.player.z - ez);
    if (dist < blastRadius) {
      const falloff = 1 - dist / blastRadius;
      const nx = (this.player.x - ex) / Math.max(0.2, dist);
      const nz = (this.player.z - ez) / Math.max(0.2, dist);
      const knockScale = this.isBlocking ? 0.35 : 1.0;
      this.player.vx += nx * falloff * 12 * knockScale;
      this.player.vy = Math.max(this.player.vy, falloff * 8.5 * knockScale);
      this.player.vz += nz * falloff * 12 * knockScale;

      const diffMult = isCreeper ? DIFFICULTY_META[this.difficulty].mobDamageMult : 1.0;
      let rawDamage = Math.ceil(falloff * (isCreeper ? 16 : 14) * diffMult);
      if (this.isBlocking && rawDamage > 0) {
        rawDamage = Math.max(1, Math.floor(rawDamage * 0.25));
        this.audio.playShieldBlock();
        this.wearShieldDurability(3);
      }
      const armorPts = computeTotalArmorPoints(this.armorSlots);
      const protRed = computeArmorProtectionReduction(this.armorSlots);
      const dmg = applyPlayerDamage(this.player, rawDamage, this.gameMode, armorPts, protRed);
      if (dmg > 0) {
        this.wearWornArmor(rawDamage);
        this.audio.playHurt();
        if (this.player.dead) {
          this.triggerPlayerDeath();
        }
      }
    }
    this.hudDirty = true;
  }

  private getDropGeometry(id: BlockId): THREE.BoxGeometry {
    let geo = this.dropGeometries.get(id);
    if (!geo) {
      geo = new THREE.BoxGeometry(0.28, 0.28, 0.28);
      mapBoxGeometryToBlock(geo, id);
      this.dropGeometries.set(id, geo);
    }
    return geo;
  }

  private spawnDroppedItem(
    id: BlockId,
    count: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    pickupDelay = 0.28,
  ): void {
    let target: PooledDropItem | null = null;
    let oldestIdx = 0;
    let oldestAge = -1;

    for (let i = 0; i < this.dropPool.length; i++) {
      const slot = this.dropPool[i];
      if (!slot.active) {
        target = slot;
        break;
      }
      if (slot.age > oldestAge) {
        oldestAge = slot.age;
        oldestIdx = i;
      }
    }
    if (!target) {
      target = this.dropPool[oldestIdx];
    }

    target.active = true;
    target.id = id;
    target.count = count;
    target.x = x;
    target.y = y;
    target.z = z;
    target.vx = vx;
    target.vy = vy;
    target.vz = vz;
    target.age = 0;
    target.pickupDelay = pickupDelay;
    target.mesh.geometry = this.getDropGeometry(id);
    target.mesh.position.set(x - this.renderOriginX, y, z - this.renderOriginZ);
    target.mesh.visible = true;
  }

  dropSelectedItem(): boolean {
    const slot = this.inventory[this.activeSlot];
    if (!slot || slot.count <= 0) return false;

    computeLookDirection(this.player.yaw, this.player.pitch, _dir);
    const id = slot.id;

    if (this.gameMode === 'survival') {
      this.inventory = consumeItemFromSlot(this.inventory, this.activeSlot, 1);
      this.callbacks.onInventoryChange(this.inventory, this.activeSlot);
      this.updateHeldItemVisual();
    }

    this.spawnDroppedItem(
      id,
      1,
      this.camWorldX + _dir.x * 0.7,
      this.camWorldY - 0.15,
      this.camWorldZ + _dir.z * 0.7,
      _dir.x * 4.6,
      2.1 + _dir.y * 2.0,
      _dir.z * 4.6,
      1.1,
    );
    this.audio.playDrop();
    this.recoilProgress = 1.0;
    this.hudDirty = true;
    return true;
  }

  /** Spawns a dropped item stack in front of the player when dragged/clicked outside the inventory UI */
  dropItemStackToWorld(item: InventorySlot): void {
    if (!item || item.count <= 0) return;
    computeLookDirection(this.player.yaw, this.player.pitch, _dir);
    this.spawnDroppedItem(
      item.id,
      item.count,
      this.camWorldX + _dir.x * 0.85,
      this.camWorldY - 0.15,
      this.camWorldZ + _dir.z * 0.85,
      _dir.x * 4.4,
      2.1 + _dir.y * 1.8,
      _dir.z * 4.4,
      1.25,
    );
    this.audio.playDrop();
    this.hudDirty = true;
  }

  private updateDynamicEntities(dt: number): void {
    // 1. Primed TNT entities
    for (let i = this.primedTnts.length - 1; i >= 0; i--) {
      const tnt = this.primedTnts[i];
      tnt.fuse -= dt;
      tnt.vy -= 22 * dt;
      tnt.x += tnt.vx * dt;
      tnt.z += tnt.vz * dt;
      const nextY = tnt.y + tnt.vy * dt;
      if (this.world.isSolidInt(Math.floor(tnt.x), Math.floor(nextY - 0.5), Math.floor(tnt.z))) {
        tnt.y = Math.floor(nextY - 0.5) + 1.5;
        tnt.vy = 0;
        tnt.vx *= 0.7;
        tnt.vz *= 0.7;
      } else {
        tnt.y = nextY;
      }

      const flashHz = tnt.fuse < 1.2 ? 12 : 5;
      const flashOn = Math.floor(tnt.fuse * flashHz) % 2 === 0;
      tnt.mat.emissive.setHex(flashOn ? 0xffffff : 0x000000);
      tnt.mat.emissiveIntensity = flashOn ? 0.9 : 0;

      const swell = tnt.fuse < 0.45 ? 1 + (0.45 - tnt.fuse) * 0.65 : 1 + (flashOn ? 0.04 : 0);
      tnt.mesh.scale.setScalar(swell);
      tnt.mesh.position.set(tnt.x - this.renderOriginX, tnt.y, tnt.z - this.renderOriginZ);

      if (tnt.fuse <= 0) {
        this.entityGroup.remove(tnt.mesh);
        tnt.mesh.geometry.dispose();
        tnt.mat.dispose();
        this.primedTnts.splice(i, 1);
        this.detonateTnt(tnt);
      }
    }

    // 2. Falling Sand & Gravel entities
    for (let i = this.fallingBlocks.length - 1; i >= 0; i--) {
      const fb = this.fallingBlocks[i];
      fb.vy = Math.max(-24, fb.vy - 24 * dt);
      const nextY = fb.y + fb.vy * dt;
      const bx = Math.floor(fb.x);
      const bz = Math.floor(fb.z);
      const landCheckY = Math.floor(nextY - 0.5);

      if (landCheckY <= 0 || this.world.isSolidInt(bx, landCheckY, bz)) {
        const settleY = Math.max(1, landCheckY + 1);
        const existingAtSettle = this.world.getBlockInt(bx, settleY, bz);
        if (existingAtSettle === BlockId.Torch) {
          this.spawnDroppedItem(fb.id, 1, fb.x, settleY + 0.3, fb.z, 0, 2.0, 0, 0.25);
          this.audio.playBreak('sand');
        } else {
          this.world.setBlock(bx, settleY, bz, fb.id, true);
          this.prioritizeEditedChunkAt(bx, bz);
          this.audio.playPlace('sand');
        }
        this.entityGroup.remove(fb.mesh);
        fb.mesh.geometry.dispose();
        this.fallingBlocks.splice(i, 1);
      } else {
        fb.y = nextY;
        fb.mesh.position.set(fb.x - this.renderOriginX, fb.y, fb.z - this.renderOriginZ);
      }
    }

    // 3. Pooled 3D Dropped Item Entities with Magnetic Pickup (2.5 block radius, ZERO GC)
    const pTargetX = this.player.x;
    const pTargetY = this.player.y + 0.9;
    const pTargetZ = this.player.z;

    for (let i = 0; i < this.dropPool.length; i++) {
      const item = this.dropPool[i];
      if (!item.active) continue;

      item.age += dt;
      item.pickupDelay = Math.max(0, item.pickupDelay - dt);

      const dx = pTargetX - item.x;
      const dy = pTargetY - item.y;
      const dz = pTargetZ - item.z;
      const distToPlayer = Math.hypot(dx, dy, dz);

      if (item.pickupDelay <= 0 && distToPlayer < 2.5) {
        // Smooth magnetic glide directly toward player
        const pull = 1 - Math.exp(-12 * dt);
        item.x += dx * pull;
        item.y += dy * pull;
        item.z += dz * pull;
        item.vx = 0;
        item.vy = 0;
        item.vz = 0;
      } else {
        item.vy = Math.max(-18, item.vy - 20 * dt);
        const nextX = item.x + item.vx * dt;
        const nextZ = item.z + item.vz * dt;
        const iy = Math.floor(item.y);
        if (!this.world.isSolidInt(Math.floor(nextX), iy, Math.floor(item.z))) {
          item.x = nextX;
        } else {
          item.vx = -item.vx * 0.35;
        }
        if (!this.world.isSolidInt(Math.floor(item.x), iy, Math.floor(nextZ))) {
          item.z = nextZ;
        } else {
          item.vz = -item.vz * 0.35;
        }
        const nextY = item.y + item.vy * dt;
        if (this.world.isSolidInt(Math.floor(item.x), Math.floor(nextY - 0.2), Math.floor(item.z))) {
          item.y = Math.floor(nextY - 0.2) + 1.22;
          // Slight authentic bounce when landing
          item.vy = item.vy < -2.6 ? -item.vy * 0.3 : 0;
          item.vx *= Math.max(0, 1 - 6 * dt);
          item.vz *= Math.max(0, 1 - 6 * dt);
        } else {
          item.y = nextY;
        }
      }

      item.mesh.rotation.y = item.age * 2.4;
      item.mesh.position.set(
        item.x - this.renderOriginX,
        item.y + Math.sin(item.age * 4.0) * 0.075,
        item.z - this.renderOriginZ,
      );

      if (item.pickupDelay <= 0 && distToPlayer < 0.65) {
        const res = addItemToSlots(this.inventory, item.id, item.count);
        if (res.remaining < item.count) {
          this.inventory = res.nextSlots;
          this.callbacks.onInventoryChange(this.inventory, this.activeSlot);
          this.updateHeldItemVisual();
          this.audio.playPickup();
          item.active = false;
          item.mesh.visible = false;
          this.hudDirty = true;
          continue;
        }
      }

      if (item.age > 180) {
        item.active = false;
        item.mesh.visible = false;
      }
    }
  }

  private wearWornArmor(rawDamage: number): void {
    if (this.gameMode !== 'survival' || rawDamage <= 0) return;
    const hitWear = Math.max(1, Math.floor(rawDamage / 4));
    const res = damageArmorSlots(this.armorSlots, hitWear);
    if (res.changed) {
      this.armorSlots = res.nextArmor;
      this.callbacks.onEquipmentChange?.(
        this.armorSlots.map((s) => (s ? { ...s } : null)),
        this.offhandSlot ? { ...this.offhandSlot } : null,
      );
      if (res.brokeNames.length > 0) {
        this.audio.playToolBreak();
        this.callbacks.onToast(`${res.brokeNames[0]} broke!`);
      }
      this.hudDirty = true;
    }
  }

  private wearShieldDurability(amount = 1): void {
    if (this.gameMode !== 'survival') return;
    const slot = this.inventory[this.activeSlot];
    if (slot && slot.id === BlockId.Shield) {
      this.wearActiveTool(amount);
      return;
    }
    if (this.offhandSlot && this.offhandSlot.id === BlockId.Shield) {
      const res = damageToolInSlot([this.offhandSlot], 0, amount);
      this.offhandSlot = res.nextSlots[0];
      this.updateOffhandItemVisual();
      this.callbacks.onEquipmentChange?.(
        this.armorSlots.map((s) => (s ? { ...s } : null)),
        this.offhandSlot ? { ...this.offhandSlot } : null,
      );
      if (res.broke) {
        this.audio.playToolBreak();
        this.callbacks.onToast('Shield broke!');
      }
      this.hudDirty = true;
    }
  }

  private consumeOneItemById(id: BlockId): boolean {
    if (this.gameMode === 'creative') return true;
    for (let i = 0; i < this.inventory.length; i++) {
      const s = this.inventory[i];
      if (s && s.id === id && s.count > 0) {
        this.inventory = consumeItemFromSlot(this.inventory, i, 1);
        this.callbacks.onInventoryChange([...this.inventory], this.activeSlot);
        this.updateHeldItemVisual();
        return true;
      }
    }
    return false;
  }

  private spawnArrow(
    fromPlayer: boolean,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    damage: number,
  ): void {
    let target: PooledArrowEntity | null = null;
    let oldestIdx = 0;
    let oldestAge = -1;
    for (let i = 0; i < this.arrowPool.length; i++) {
      const a = this.arrowPool[i];
      if (!a.active) {
        target = a;
        break;
      }
      if (a.age > oldestAge) {
        oldestAge = a.age;
        oldestIdx = i;
      }
    }
    if (!target) target = this.arrowPool[oldestIdx];

    target.active = true;
    target.fromPlayer = fromPlayer;
    target.x = x;
    target.y = y;
    target.z = z;
    target.vx = vx;
    target.vy = vy;
    target.vz = vz;
    target.damage = damage;
    target.stuck = false;
    target.age = 0;
    target.group.position.set(x, y, z);
    target.group.lookAt(x + vx, y + vy, z + vz);
    target.group.visible = true;
  }

  private firePlayerBow(charge: number): void {
    const clamped = Math.max(0.15, Math.min(1, charge));
    if (!this.consumeOneItemById(BlockId.Arrow)) return;
    computeLookDirection(this.player.yaw, this.player.pitch, _dir);
    const speed = 13 + clamped * 23;
    const damage = Math.max(2, Math.round(2 + clamped * 8));
    this.spawnArrow(
      true,
      this.camWorldX + _dir.x * 0.55,
      this.camWorldY - 0.08 + _dir.y * 0.45,
      this.camWorldZ + _dir.z * 0.55,
      _dir.x * speed,
      _dir.y * speed + 1.2,
      _dir.z * speed,
      damage,
    );
    this.audio.playBowShoot(clamped);
    this.wearActiveTool(1);
    this.recoilProgress = 0.85;
    this.hudDirty = true;
  }

  private updateSecondaryAction(dt: number): void {
    const canHold =
      this.mode === 'playing' &&
      this.openContainer === null &&
      !this.chatOpen &&
      !this.isSleeping &&
      !this.player.dead;
    const held = canHold && (this.rightMouseHeld || this.touchUseHeld);
    const slot = this.inventory[this.activeSlot];
    const def = slot ? getBlockDef(slot.id) : null;
    const canEatNow =
      Boolean(
        held &&
          slot &&
          def &&
          def.foodPoints > 0 &&
          this.gameMode === 'survival' &&
          this.player.hunger < MAX_HUNGER,
      );

    // 1. Bow draw & release (unless touch Guard button is explicitly held)
    if (slot && slot.id === BlockId.Bow && !this.touchShieldHeld) {
      this.isBlocking = false;
      this.eatingProgress = 0;
      const hasArrows =
        this.gameMode === 'creative' || countItemInSlots(this.inventory, BlockId.Arrow) > 0;
      if (held && hasArrows) {
        const prev = this.bowCharge;
        this.bowCharge = Math.min(1, this.bowCharge + dt / 0.85);
        this.handBowStringMesh.position.z = 0.13 + this.bowCharge * 0.12;
        if (Math.abs(this.bowCharge - prev) > 0.005) this.hudDirty = true;
      } else {
        if (this.bowCharge >= 0.15) {
          this.firePlayerBow(this.bowCharge);
        }
        if (this.bowCharge > 0) {
          this.bowCharge = 0;
          this.handBowStringMesh.position.z = 0.13;
          this.hudDirty = true;
        }
      }
      return;
    }

    if (this.bowCharge > 0) {
      this.bowCharge = 0;
      this.handBowStringMesh.position.z = 0.13;
      this.hudDirty = true;
    }

    // 2. Shield guard stance (Mainhand Shield OR Offhand Shield via RMB / Touch Guard)
    const shieldRequested =
      canHold &&
      this.hasShieldAvailable() &&
      (this.touchShieldHeld || (held && (slot?.id === BlockId.Shield || (!canEatNow && this.offhandSlot?.id === BlockId.Shield))));
    if (shieldRequested) {
      this.eatingProgress = 0;
      if (!this.isBlocking) {
        this.isBlocking = true;
        this.hudDirty = true;
      }
      return;
    }
    if (this.isBlocking) {
      this.isBlocking = false;
      this.hudDirty = true;
    }

    // 3. Hold-to-Eat Food with rhythmic chewing sound & crumbs
    if (
      held &&
      slot &&
      def &&
      def.foodPoints > 0 &&
      this.gameMode === 'survival' &&
      this.player.hunger < MAX_HUNGER
    ) {
      this.eatingProgress += dt / 1.1;
      this.eatChewTimer -= dt;
      if (this.eatChewTimer <= 0) {
        this.eatChewTimer = 0.25;
        this.audio.playChew();
        computeLookDirection(this.player.yaw, this.player.pitch, _dir);
        this.spawnParticles(
          this.camWorldX + _dir.x * 0.45 - 0.5,
          this.camWorldY - 0.15,
          this.camWorldZ + _dir.z * 0.45 - 0.5,
          def.particleColor,
          4,
          1.9,
        );
      }
      if (this.eatingProgress >= 1.0) {
        this.eatingProgress = 0;
        this.eatChewTimer = 0;
        const foodId = slot.id;
        this.player.hunger = Math.min(MAX_HUNGER, this.player.hunger + def.foodPoints);
        // Cooked meats & bread restore a gentle saturation health boost; rotten flesh / spider eye do not
        if (foodId !== BlockId.RottenFlesh && foodId !== BlockId.SpiderEye) {
          const healBonus = Math.min(2, Math.floor(def.foodPoints / 3));
          if (healBonus > 0 && this.player.health < MAX_HEALTH) {
            this.player.health = Math.min(MAX_HEALTH, this.player.health + healBonus);
          }
        }
        this.inventory = consumeItemFromSlot(this.inventory, this.activeSlot, 1);
        this.callbacks.onInventoryChange([...this.inventory], this.activeSlot);
        this.updateHeldItemVisual();
        this.audio.playBurp();
      }
      this.hudDirty = true;
    } else if (this.eatingProgress > 0) {
      this.eatingProgress = 0;
      this.eatChewTimer = 0;
      this.hudDirty = true;
    }
  }

  private updateArrows(dt: number): void {
    for (let i = 0; i < this.arrowPool.length; i++) {
      const a = this.arrowPool[i];
      if (!a.active) continue;
      a.age += dt;
      if (a.age > (a.stuck ? 2.6 : 7.5)) {
        a.active = false;
        a.group.visible = false;
        continue;
      }
      if (a.stuck) continue;

      const prevX = a.x;
      const prevY = a.y;
      const prevZ = a.z;
      a.vy -= 18.0 * dt;
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      a.z += a.vz * dt;

      // Check solid voxel hit
      if (this.world.isSolidInt(Math.floor(a.x), Math.floor(a.y), Math.floor(a.z))) {
        a.x = prevX;
        a.y = prevY;
        a.z = prevZ;
        a.vx = 0;
        a.vy = 0;
        a.vz = 0;
        a.stuck = true;
        a.age = 0;
        this.audio.playArrowHit();
        continue;
      }

      if (a.fromPlayer) {
        // Player arrow hitting active mobs
        let hitSomething = false;
        for (let mIdx = 0; mIdx < this.mobPool.length; mIdx++) {
          const mob = this.mobPool[mIdx];
          if (!mob.active) continue;
          const hw = mob.halfWidth + 0.14;
          if (
            a.x >= mob.x - hw &&
            a.x <= mob.x + hw &&
            a.y >= mob.y &&
            a.y <= mob.y + mob.height + 0.12 &&
            a.z >= mob.z - hw &&
            a.z <= mob.z + hw
          ) {
            const hLen = Math.hypot(a.vx, a.vz) || 1;
            const dx = a.vx / hLen;
            const dz = a.vz / hLen;
            if (this.multiplayerActive && mob.serverId !== undefined) {
              this.callbacks.onLocalMobHit?.(mob.serverId, a.damage, dx, dz);
              mob.hurtFlash = 0.4;
              this.audio.playArrowHit();
            } else {
              const res = attackMob(mob, a.damage, dx, dz);
              this.spawnParticles(mob.x - 0.5, mob.y + mob.height * 0.55, mob.z - 0.5, 0xd83232, 10, 4.5);
              if (res.killed) {
                this.audio.playMobDeath();
                this.stats.mobsSlain += 1;
                if (isHostileMob(mob.kind)) {
                  this.unlockAdvancement('monster_hunter');
                }
                if (res.drop) {
                  this.spawnDroppedItem(
                    res.drop.id,
                    res.drop.count,
                    mob.x,
                    mob.y + 0.45,
                    mob.z,
                    (Math.random() - 0.5) * 2.4,
                    3.4,
                    (Math.random() - 0.5) * 2.4,
                    0.24,
                  );
                }
                const bonus = getMobBonusDropItem(mob.kind);
                  if (bonus) {
                    this.spawnDroppedItem(
                      bonus.id,
                      bonus.count,
                      mob.x,
                      mob.y + 0.5,
                      mob.z,
                      (Math.random() - 0.5) * 2.6,
                      3.2,
                      (Math.random() - 0.5) * 2.6,
                      0.26,
                    );
                  }
                  const xpVal = mob.kind === 'enderman' ? 9 : isHostileMob(mob.kind) ? 5 : 2;
                  this.xpOrbs.spawnBurst(mob.x, mob.y + 0.6, mob.z, xpVal, 3);
                } else {
                  this.audio.playArrowHit();
                }
              }
              a.active = false;
              a.group.visible = false;
              hitSomething = true;
              this.hudDirty = true;
              break;
            }
          }
          // Player arrow hitting an End Crystal (1-hit explosive destruction!)
          if (!hitSomething && this.dimension === 'end') {
            const crystalIdx = this.hitTestEndCrystalPoint(a.x, a.y, a.z, 1.35);
            if (crystalIdx >= 0) {
              this.detonateEndCrystal(crystalIdx, false);
              a.active = false;
              a.group.visible = false;
              hitSomething = true;
            }
          }
          // Player arrow hitting the Ender Dragon in The End
          if (
            !hitSomething &&
            this.dimension === 'end' &&
            this.dragonState.alive &&
            this.dragonState.phase !== 'dying' &&
            this.dragonState.phase !== 'defeated'
          ) {
            const headX = this.dragonState.x + Math.sin(this.dragonState.yaw) * 3.8;
            const headY = this.dragonState.y + 0.6;
            const headZ = this.dragonState.z + Math.cos(this.dragonState.yaw) * 3.8;
            const dBody = Math.hypot(
              a.x - this.dragonState.x,
              a.y - this.dragonState.y,
              a.z - this.dragonState.z,
            );
            const dHead = Math.hypot(a.x - headX, a.y - headY, a.z - headZ);
            if (dBody < 3.8 || dHead < 2.8) {
              this.applyDragonHit(Math.max(4, Math.round(a.damage * 1.4)));
              this.audio.playArrowHit();
              a.active = false;
              a.group.visible = false;
              hitSomething = true;
            }
          }
          if (hitSomething) continue;
      } else if (this.gameMode === 'survival' && !this.player.dead) {
        // Skeleton arrow hitting local player
        const pw = PLAYER_HALF_WIDTH + 0.14;
        if (
          a.x >= this.player.x - pw &&
          a.x <= this.player.x + pw &&
          a.y >= this.player.y &&
          a.y <= this.player.y + PLAYER_HEIGHT &&
          a.z >= this.player.z - pw &&
          a.z <= this.player.z + pw
        ) {
          if (this.isBlocking) {
            // Shield cleanly deflects Skeleton arrow!
            a.vx = -a.vx * 0.45;
            a.vy = Math.abs(a.vy) * 0.35 + 2.5;
            a.vz = -a.vz * 0.45;
            a.fromPlayer = true;
            this.audio.playShieldBlock();
            this.wearShieldDurability(1);
            this.cameraShake = Math.min(1, this.cameraShake + 0.12);
          } else {
            const hLen = Math.hypot(a.vx, a.vz) || 1;
            const armorPts = computeTotalArmorPoints(this.armorSlots);
            const protRed = computeArmorProtectionReduction(this.armorSlots);
            const dmg = applyPlayerDamage(this.player, a.damage, this.gameMode, armorPts, protRed);
            if (dmg > 0) {
              this.wearWornArmor(a.damage);
              this.player.vx += (a.vx / hLen) * 4.2;
              this.player.vz += (a.vz / hLen) * 4.2;
              this.player.vy = Math.max(this.player.vy, 3.0);
              this.audio.playArrowHit();
              this.audio.playHurt();
              this.cameraShake = Math.min(1, this.cameraShake + 0.28);
              this.hudDirty = true;
              if (this.player.dead) {
                this.triggerPlayerDeath();
              }
            }
            a.active = false;
            a.group.visible = false;
          }
          continue;
        }
      }

      a.group.position.set(a.x, a.y, a.z);
      a.group.lookAt(a.x + a.vx, a.y + a.vy, a.z + a.vz);
    }
  }

  private updateMobsAndSpawning(dt: number, elapsedSec: number): void {
    if (this.multiplayerActive) {
      // Server-authoritative multiplayer mobs: interpolate positions and decay hurt flashes locally
      for (let i = 0; i < this.mobPool.length; i++) {
        const m = this.mobPool[i];
        if (!m.active) continue;
        if (m.hurtFlash > 0) {
          m.hurtFlash = Math.max(0, m.hurtFlash - dt * 2.8);
        }
        const horizSpeed = Math.hypot(m.vx, m.vz);
        if (horizSpeed > 0.12) {
          m.walkPhase += horizSpeed * dt * 3.8;
        }
      }
      this.mobVisuals.syncAll(this.mobPool, elapsedSec);
    } else {
      const armorPts = computeTotalArmorPoints(this.armorSlots);
      const protRed = computeArmorProtectionReduction(this.armorSlots);
      const events = stepMobs(
        this.mobPool,
        this.world,
        this.player,
        this.timeOfDay,
        dt,
        this.gameMode,
        this.mobEvents,
        this.difficulty,
        this.isBlocking,
        armorPts,
        protRed,
      );

      if (events.shieldBlocked) {
        this.audio.playShieldBlock();
        this.wearShieldDurability(1);
        this.cameraShake = Math.min(1, this.cameraShake + 0.14);
      }
      if (events.creeperHissed) {
        this.audio.playCreeperHiss();
      }
      if (events.endermanScreeched) {
        this.audio.playEndermanScreech();
      }
      if (events.endermanTeleported) {
        this.audio.playEndermanTeleport();
      }
      for (let i = 0; i < events.explosionCount; i++) {
        const ex = events.explosions[i];
        this.detonateExplosion(ex.x, ex.y, ex.z, ex.power, true);
      }
      for (let i = 0; i < events.arrowShotCount; i++) {
        const shot = events.arrowShots[i];
        this.spawnArrow(false, shot.x, shot.y, shot.z, shot.vx, shot.vy, shot.vz, shot.damage);
        this.audio.playBowShoot(0.82);
      }
      for (let i = 0; i < events.doorBrokenCount; i++) {
        const db = events.doorsBroken[i];
        if (this.world.breakWoodenDoor(db.x, db.y, db.z, true)) {
          this.audio.playBreak('wood');
          this.spawnParticles(db.x, db.y + 0.5, db.z, 0x9c7244, 14, 4.4);
          this.prioritizeEditedChunkAt(db.x, db.z);
        }
      }

      if (events.playerDamaged > 0) {
        this.wearWornArmor(events.playerDamaged);
        this.audio.playHurt();
        this.cameraShake = Math.min(1, this.cameraShake + 0.35);
        this.hudDirty = true;
      }
      if (events.playerDied) {
        this.triggerPlayerDeath();
      }

      for (let i = 0; i < events.dropCount; i++) {
        const d = events.drops[i];
        this.spawnDroppedItem(
          d.id,
          d.count,
          d.x,
          d.y,
          d.z,
          (Math.random() - 0.5) * 2.2,
          3.1,
          (Math.random() - 0.5) * 2.2,
          0.25,
        );
        this.xpOrbs.spawnBurst(d.x, d.y + 0.3, d.z, d.id === BlockId.EnderPearl ? 8 : 4, 3);
        this.audio.playMobDeath();
      }

      // Emit ember particles for zombies & skeletons burning in direct sunlight
      if (events.zombieBurned && Math.random() < 0.28) {
        for (let i = 0; i < this.mobPool.length; i++) {
          const m = this.mobPool[i];
          if (m.active && m.onFire) {
            this.spawnParticles(m.x - 0.5, m.y + 0.9, m.z - 0.5, 0xff7a1a, 2, 2.2);
          }
        }
      }

      // Periodic ambient mob spawner (24-64 annular ring, light <= 7, difficulty caps 0/15/25/35)
      const diffCfg = DIFFICULTY_META[this.difficulty];
      const spawnInterval =
        diffCfg.spawnRateMult > 0 ? Math.max(2.2, 4.5 / diffCfg.spawnRateMult) : 5.0;
      this.mobSpawnTimer += dt;
      if (this.mobSpawnTimer >= spawnInterval) {
        this.mobSpawnTimer = 0;
        let passiveCount = 0;
        let hostileCount = 0;
        for (let i = 0; i < this.mobPool.length; i++) {
          const m = this.mobPool[i];
          if (!m.active) continue;
          if (isHostileMob(m.kind)) hostileCount++;
          else passiveCount++;
        }

        const isNight = this.timeOfDay > 0.5;
        const skyBright = this.lightUniforms.uSkyBrightness.value;
        const maxHostiles = getHostileCap(this.difficulty);

        if (this.dimension === 'end') {
          // Maintain wandering Endermen across the End Stone island
          if (diffCfg.allowHostiles && hostileCount < Math.min(maxHostiles, 10)) {
            const ang = Math.random() * Math.PI * 2;
            const dist = 12 + Math.random() * 18;
            const sx = Math.floor(Math.cos(ang) * dist);
            const sz = Math.floor(Math.sin(ang) * dist);
            const sy = this.world.findSurfaceY(sx + 0.5, sz + 0.5);
            if (this.world.getBlockInt(sx, sy - 1, sz) === BlockId.EndStone) {
              spawnMobInPool(this.mobPool, 'enderman', sx + 0.5, sy + 0.05, sz + 0.5);
            }
          }
        } else if (this.dimension === 'nether') {
          if (diffCfg.allowHostiles && hostileCount < Math.min(maxHostiles, 12)) {
            const offset = sampleAnnularSpawnOffset(Math.random, 18, 42);
            const sx = Math.floor(this.player.x + offset.dx);
            const sz = Math.floor(this.player.z + offset.dz);
            for (let zy = 14; zy <= 34; zy++) {
              const g = this.world.getBlockInt(sx, zy - 1, sz);
              if (
                (g === BlockId.Netherrack || g === BlockId.SoulSand) &&
                this.world.getBlockInt(sx, zy, sz) === BlockId.Air &&
                this.world.getBlockInt(sx, zy + 1, sz) === BlockId.Air &&
                this.world.getBlockInt(sx, zy + 2, sz) === BlockId.Air
              ) {
                const netherKind: MobKind = Math.random() < 0.45 ? 'skeleton' : Math.random() < 0.7 ? 'enderman' : 'zombie';
                spawnMobInPool(this.mobPool, netherKind, sx + 0.5, zy + 0.05, sz + 0.5);
                break;
              }
            }
          }
        } else if (passiveCount < 7 && !isNight) {
          const ang = Math.random() * Math.PI * 2;
          const dist = 16 + Math.random() * 14;
          const sx = Math.floor(this.player.x + Math.cos(ang) * dist);
          const sz = Math.floor(this.player.z + Math.sin(ang) * dist);
          const sy = this.world.findSurfaceY(sx + 0.5, sz + 0.5);
          const ground = this.world.getBlockInt(sx, sy - 1, sz);
          if (ground === BlockId.Grass) {
            const passivePool: ReadonlyArray<'pig' | 'sheep' | 'cow' | 'chicken'> = [
              'pig',
              'sheep',
              'cow',
              'chicken',
            ];
            const kind = passivePool[Math.floor(Math.random() * passivePool.length)];
            spawnMobInPool(this.mobPool, kind, sx + 0.5, sy + 0.05, sz + 0.5);
          }
        } else if (diffCfg.allowHostiles && hostileCount < maxHostiles) {
          for (let attempt = 0; attempt < 3 && hostileCount < maxHostiles; attempt++) {
            const offset = sampleAnnularSpawnOffset(Math.random, 24, 64);
            const sx = Math.floor(this.player.x + offset.dx);
            const sz = Math.floor(this.player.z + offset.dz);
            const hostileKind = rollHostileMobKind(Math.random);
            if (isNight) {
              const sy = this.world.findSurfaceY(sx + 0.5, sz + 0.5);
              const ground = this.world.getBlockInt(sx, sy - 1, sz);
              if (
                ground !== BlockId.Water &&
                ground !== BlockId.Lava &&
                isDarkEnoughForHostileMob(this.world, sx, sy, sz, skyBright)
              ) {
                if (spawnMobInPool(this.mobPool, hostileKind, sx + 0.5, sy + 0.05, sz + 0.5)) {
                  hostileCount++;
                }
              }
            } else {
              // Daytime: spawn hostiles inside dark unlit caves or enclosed roofed structures
              const maxSearchY = Math.min(48, Math.floor(this.player.y + 8));
              for (let zy = 8; zy <= maxSearchY; zy++) {
                if (
                  this.world.isSolidInt(sx, zy - 1, sz) &&
                  this.world.getBlockInt(sx, zy, sz) === BlockId.Air &&
                  this.world.getBlockInt(sx, zy + 1, sz) === BlockId.Air &&
                  isDarkEnoughForHostileMob(this.world, sx, zy, sz, skyBright)
                ) {
                  if (spawnMobInPool(this.mobPool, hostileKind, sx + 0.5, zy + 0.05, sz + 0.5)) {
                    hostileCount++;
                  }
                  break;
                }
              }
            }
          }
        }
      }

      this.mobVisuals.syncAll(this.mobPool, elapsedSec);
    }

    // Track targeted mob or remote player under crosshair for HUD nameplate & combat priority
    computeLookDirection(this.player.yaw, this.player.pitch, _dir);
    const mobHit = raycastMobs(
      this.mobPool,
      this.camWorldX,
      this.camWorldY,
      this.camWorldZ,
      _dir.x,
      _dir.y,
      _dir.z,
      4.4,
    );
    const playerHit = this.multiplayerActive
      ? this.remotePlayers.raycastRemotePlayers(
          this.camWorldX,
          this.camWorldY,
          this.camWorldZ,
          _dir.x,
          _dir.y,
          _dir.z,
          4.4,
        )
      : null;
    const blockLimit = this.hasRayHit ? this.rayHitScratch.distance + 0.2 : Infinity;
    const validMob = mobHit && mobHit.distance <= blockLimit ? mobHit : null;
    const validPlayer = playerHit && playerHit.distance <= blockLimit ? playerHit : null;

    let nextTargetMob: MobEntity | null = null;
    let nextTargetPlayer: { id: string; name: string } | null = null;
    if (validPlayer && (!validMob || validPlayer.distance <= validMob.distance)) {
      nextTargetPlayer = { id: validPlayer.id, name: validPlayer.name };
    } else if (validMob) {
      nextTargetMob = validMob.mob;
    }

    if (
      nextTargetMob !== this.targetMob ||
      nextTargetPlayer?.id !== this.targetRemotePlayer?.id
    ) {
      this.targetMob = nextTargetMob;
      this.targetRemotePlayer = nextTargetPlayer;
      this.hudDirty = true;
    }
  }

  private wearActiveTool(amount = 1): void {
    if (this.gameMode !== 'survival') return;
    const res = damageToolInSlot(this.inventory, this.activeSlot, amount);
    if (res.nextSlots !== this.inventory) {
      this.inventory = res.nextSlots;
      this.callbacks.onInventoryChange(this.inventory, this.activeSlot);
      this.updateHeldItemVisual();
      if (res.broke) {
        this.audio.playToolBreak();
        this.callbacks.onToast(res.toolName ? `${res.toolName} broke!` : 'Tool broke!');
      }
    }
  }

  private tryAttackTargetedMob(): boolean {
    this.updateRaycastTarget(false);
    computeLookDirection(this.player.yaw, this.player.pitch, _dir);
    const mobHit = raycastMobs(
      this.mobPool,
      this.camWorldX,
      this.camWorldY,
      this.camWorldZ,
      _dir.x,
      _dir.y,
      _dir.z,
      4.4,
    );
    const playerHit = this.multiplayerActive
      ? this.remotePlayers.raycastRemotePlayers(
          this.camWorldX,
          this.camWorldY,
          this.camWorldZ,
          _dir.x,
          _dir.y,
          _dir.z,
          4.4,
        )
      : null;

    const blockLimit = this.hasRayHit ? this.rayHitScratch.distance + 0.25 : Infinity;
    const validMob = mobHit && mobHit.distance <= blockLimit ? mobHit : null;
    const validPlayer = playerHit && playerHit.distance <= blockLimit ? playerHit : null;

    const heldSlot = this.inventory[this.activeSlot];
    const heldId = heldSlot?.id ?? null;
    const damage = getMeleeAttackDamage(heldId) + getSharpnessBonus(heldSlot);

    // 1-hit melee punch/sword destruction of End Crystals in The End
    if (this.dimension === 'end') {
      const hitCrystal = this.hitTestEndCrystal(
        this.camWorldX,
        this.camWorldY,
        this.camWorldZ,
        _dir.x,
        _dir.y,
        _dir.z,
        Math.min(5.6, blockLimit),
      );
      if (hitCrystal >= 0) {
        this.detonateEndCrystal(hitCrystal, false);
        this.swingProgress = 1.0;
        this.wearActiveTool(1);
        return true;
      }
    }

    // Melee strike against the Ender Dragon when within 6.4 blocks in The End
    if (
      !validMob &&
      !validPlayer &&
      this.dimension === 'end' &&
      this.dragonState.alive &&
      this.dragonState.phase !== 'dying' &&
      this.dragonState.phase !== 'defeated'
    ) {
      const headX = this.dragonState.x + Math.sin(this.dragonState.yaw) * 3.8;
      const headY = this.dragonState.y + 0.6;
      const headZ = this.dragonState.z + Math.cos(this.dragonState.yaw) * 3.8;
      const toBodyX = this.dragonState.x - this.camWorldX;
      const toBodyY = this.dragonState.y - this.camWorldY;
      const toBodyZ = this.dragonState.z - this.camWorldZ;
      const bodyDist = Math.hypot(toBodyX, toBodyY, toBodyZ);
      const toHeadX = headX - this.camWorldX;
      const toHeadY = headY - this.camWorldY;
      const toHeadZ = headZ - this.camWorldZ;
      const headDist = Math.hypot(toHeadX, toHeadY, toHeadZ);
      const dotBody = bodyDist > 0.01 ? (toBodyX * _dir.x + toBodyY * _dir.y + toBodyZ * _dir.z) / bodyDist : 1;
      const dotHead = headDist > 0.01 ? (toHeadX * _dir.x + toHeadY * _dir.y + toHeadZ * _dir.z) / headDist : 1;
      if ((bodyDist < 6.4 && dotBody > 0.55) || (headDist < 5.6 && dotHead > 0.5)) {
        this.applyDragonHit(damage);
        this.swingProgress = 1.0;
        this.wearActiveTool(1);
        return true;
      }
    }

    if (!validMob && !validPlayer) return false;

    if (validPlayer && (!validMob || validPlayer.distance <= validMob.distance)) {
      const pvpDmg = Math.max(2, damage);
      this.callbacks.onLocalPlayerHit?.(validPlayer.id, pvpDmg, _dir.x, _dir.z);
      this.remotePlayers.triggerHurtFlash(validPlayer.id);
      this.swingProgress = 1.0;
      this.wearActiveTool(1);
      this.audio.playMobHit();
      this.hudDirty = true;
      return true;
    }

    const mob = validMob!.mob;
    if (this.multiplayerActive && mob.serverId !== undefined) {
      this.callbacks.onLocalMobHit?.(mob.serverId, damage, _dir.x, _dir.z);
      mob.hurtFlash = 0.4;
      this.swingProgress = 1.0;
      this.spawnParticles(mob.x - 0.5, mob.y + mob.height * 0.55, mob.z - 0.5, 0xd83232, 10, 4.5);
      this.wearActiveTool(1);
      this.audio.playMobHit();
      this.hudDirty = true;
      return true;
    }

    const res = attackMob(mob, damage, _dir.x, _dir.z);

    this.swingProgress = 1.0;
    this.spawnParticles(mob.x - 0.5, mob.y + mob.height * 0.55, mob.z - 0.5, 0xd83232, 10, 4.5);
    this.wearActiveTool(1);

    if (res.killed) {
      this.audio.playMobDeath();
      this.stats.mobsSlain += 1;
      if (isHostileMob(mob.kind)) {
        this.unlockAdvancement('monster_hunter');
      }
      if (res.drop) {
        this.spawnDroppedItem(
          res.drop.id,
          res.drop.count,
          mob.x,
          mob.y + 0.45,
          mob.z,
          (Math.random() - 0.5) * 2.4,
          3.4,
          (Math.random() - 0.5) * 2.4,
          0.24,
        );
      }
      const bonus = getMobBonusDropItem(mob.kind);
      if (bonus) {
        this.spawnDroppedItem(
          bonus.id,
          bonus.count,
          mob.x,
          mob.y + 0.5,
          mob.z,
          (Math.random() - 0.5) * 2.6,
          3.2,
          (Math.random() - 0.5) * 2.6,
          0.26,
        );
      }
      const xpVal = mob.kind === 'enderman' ? 9 : isHostileMob(mob.kind) ? 5 : 2;
      this.xpOrbs.spawnBurst(mob.x, mob.y + 0.6, mob.z, xpVal, 3);
      this.targetMob = null;
    } else {
      this.audio.playMobHit();
    }

    this.hudDirty = true;
    return true;
  }

  private unlockAdvancement(id: string): void {
    if (this.advancements.has(id)) return;
    const def = ADVANCEMENTS.find((a) => a.id === id);
    if (!def) return;
    this.advancements.add(id);
    this.audio.playLevelUp();
    this.callbacks.onAdvancement(def.title, def.description, def.tier);
    this.hudDirty = true;
  }

  private updateSkyAndLighting(dt: number): void {
    // Authentic smooth ~12-minute full day/night cycle at 1x speed (or server-authoritative sync in MP)
    if (this.multiplayerActive && this.serverTargetTimeTicks !== null) {
      if (dt > 0) {
        this.serverTargetTimeTicks = (this.serverTargetTimeTicks + dt * 33.333333) % 24000;
      }
      const targetTime = (((this.serverTargetTimeTicks % 24000) + 24000) % 24000) / 24000;
      let diff = targetTime - this.timeOfDay;
      if (diff > 0.5) diff -= 1;
      if (diff < -0.5) diff += 1;
      if (Math.abs(diff) > 0.14) {
        this.timeOfDay = targetTime;
      } else {
        this.timeOfDay = (this.timeOfDay + diff * Math.min(1, (dt || 0.016) * 6) + 1) % 1;
      }
    } else if (this.settings.dayCycleEnabled && this.mode === 'playing') {
      this.timeOfDay = (this.timeOfDay + (dt * this.settings.dayCycleSpeed) / 720) % 1;
    }

    const targetRain = this.weather === 'rain' ? 1 : 0;
    this.rainBlend += (targetRain - this.rainBlend) * Math.min(1, (dt || 0.016) * 2.6);
    this.audio.setRainActive(this.mode === 'playing' && this.weather === 'rain');

    const sunAngle = this.timeOfDay * Math.PI * 2;
    const sunElevation = Math.sin(sunAngle);
    const sunHoriz = Math.cos(sunAngle);

    const anchorX = (this.mode === 'title' ? -6 : this.player.x) - this.renderOriginX;
    const anchorZ = (this.mode === 'title' ? -14 : this.player.z) - this.renderOriginZ;

    // Distinct dimension atmospheres: The Nether (crimson cavern fog) & The End (starry cosmic void)
    if (this.dimension === 'nether') {
      this.audio.setRainActive(false);
      this.sunMesh.visible = false;
      this.moonMesh.visible = false;
      this.starsMesh.visible = false;
      this.cloudsMesh.visible = false;
      if (this.scene.background instanceof THREE.Color) this.scene.background.setHex(0x280808);
      if (this.scene.fog instanceof THREE.Fog) this.scene.fog.color.setHex(0x360b0b);
      this.lightUniforms.uSkyBrightness.value = 0.72;
      this.sunLight.position.set(anchorX + 24, 52, anchorZ + 18);
      this.sunLight.target.position.set(anchorX, 20, anchorZ);
      this.sunLight.target.updateMatrixWorld();
      this.sunLight.color.setHex(0xff8a5c);
      this.sunLight.intensity = 0.78;
      this.hemiLight.color.setHex(0x9e3528);
      this.hemiLight.groundColor.setHex(0x3b120e);
      this.hemiLight.intensity = 0.72;
      this.viewmodelSunLight.color.copy(this.sunLight.color);
      this.viewmodelSunLight.intensity = 0.78;
      this.viewmodelHemiLight.color.copy(this.hemiLight.color);
      this.viewmodelHemiLight.groundColor.copy(this.hemiLight.groundColor);
      this.viewmodelHemiLight.intensity = 0.78;
      this.opaqueMat.envMapIntensity = 0.14;
      this.translucentMat.envMapIntensity = 0.25;
      if (dt > 0) {
        this.audio.tickAmbientMusic(dt, true, 'nether', this.mode === 'playing');
      }
      return;
    }

    if (this.dimension === 'end') {
      this.audio.setRainActive(false);
      this.sunMesh.visible = false;
      this.moonMesh.visible = false;
      this.cloudsMesh.visible = false;
      this.starsMesh.position.set(anchorX, 22, anchorZ);
      this.starsMesh.rotation.y += (dt || 0) * 0.015;
      this.starsMat.opacity = 0.96;
      this.starsMesh.visible = true;
      if (this.scene.background instanceof THREE.Color) this.scene.background.setHex(0x070410);
      if (this.scene.fog instanceof THREE.Fog) this.scene.fog.color.setHex(0x10091f);
      this.lightUniforms.uSkyBrightness.value = 0.84;
      this.sunLight.position.set(anchorX + 26, 62, anchorZ + 22);
      this.sunLight.target.position.set(anchorX, 22, anchorZ);
      this.sunLight.target.updateMatrixWorld();
      this.sunLight.color.setHex(0xdcc8ff);
      this.sunLight.intensity = 0.92;
      this.hemiLight.color.setHex(0x7c5ca8);
      this.hemiLight.groundColor.setHex(0x281c3a);
      this.hemiLight.intensity = 0.78;
      this.viewmodelSunLight.color.copy(this.sunLight.color);
      this.viewmodelSunLight.intensity = 0.88;
      this.viewmodelHemiLight.color.copy(this.hemiLight.color);
      this.viewmodelHemiLight.groundColor.copy(this.hemiLight.groundColor);
      this.viewmodelHemiLight.intensity = 0.82;
      this.opaqueMat.envMapIntensity = 0.18;
      this.translucentMat.envMapIntensity = 0.32;
      if (dt > 0) {
        this.audio.tickAmbientMusic(dt, true, 'end', this.mode === 'playing');
      }
      return;
    }

    this.sunMesh.visible = true;
    this.moonMesh.visible = true;
    this.cloudsMesh.visible = true;

    const orbitDist = 112;
    this.sunMesh.position.set(anchorX + sunHoriz * orbitDist, 24 + sunElevation * orbitDist, anchorZ - 24);
    this.sunMesh.lookAt(anchorX, 24, anchorZ);

    this.moonMesh.position.set(anchorX - sunHoriz * orbitDist, 24 - sunElevation * orbitDist, anchorZ - 24);
    this.moonMesh.lookAt(anchorX, 24, anchorZ);

    const dayFactor = THREE.MathUtils.clamp((sunElevation + 0.14) / 0.52, 0, 1);
    const twilightFactor = Math.max(0, 1 - Math.abs(sunElevation) * 3.6);
    const isSunset = sunHoriz < 0;
    const nightFactor = 1 - dayFactor;

    // 3D Starfield fades in smoothly at night and gently orbits overhead
    this.starsMesh.position.set(anchorX, 22, anchorZ);
    this.starsMesh.rotation.y = this.timeOfDay * Math.PI * 2;
    const starOpacity = THREE.MathUtils.clamp((nightFactor - 0.25) / 0.65, 0, 0.92) * (1 - this.rainBlend * 0.9);
    this.starsMat.opacity = starOpacity;
    this.starsMesh.visible = starOpacity > 0.02;

    _color.copy(_skyNight).lerp(_skyDay, dayFactor);
    if (twilightFactor > 0) {
      _color.lerp(isSunset ? _skySunset : _skyHorizonDawn, twilightFactor * 0.58);
    }
    if (this.rainBlend > 0.01) {
      _color.lerp(_skyRainTint, this.rainBlend * 0.65);
    }

    if (this.scene.background instanceof THREE.Color) this.scene.background.copy(_color);
    if (this.scene.fog instanceof THREE.Fog) this.scene.fog.color.copy(_color);

    // Tint drifting clouds smoothly with time of day + overcast rain clouds
    this.cloudMat.color.copy(_cloudNight).lerp(_cloudDay, dayFactor);
    if (twilightFactor > 0) {
      this.cloudMat.color.lerp(_cloudDawn, twilightFactor * 0.52);
    }
    if (this.rainBlend > 0.01) {
      this.cloudMat.color.lerp(_cloudRainTint, this.rainBlend * 0.72);
    }

    const lightDirY = Math.max(0.28, Math.abs(sunElevation));
    const lightSign = sunElevation >= -0.08 ? 1 : -1;
    this.sunLight.position.set(
      anchorX + sunHoriz * lightSign * 52,
      24 + lightDirY * 62,
      anchorZ + 26,
    );
    this.sunLight.target.position.set(anchorX, 20, anchorZ);
    this.sunLight.target.updateMatrixWorld();

    // Feed sky brightness directly to per-vertex voxel light shader:
    // midnight = 0.17 (perceptually dark moonlight via quadratic curve), noon = 1.0
    const rawSkyBright = 0.17 + dayFactor * 0.83;
    this.lightUniforms.uSkyBrightness.value = Math.max(0.17, rawSkyBright * (1 - this.rainBlend * 0.22));

    if (sunElevation >= -0.08) {
      this.sunLight.color.copy(_sunWarm).lerp(_sunDawn, twilightFactor * 0.72);
      this.sunLight.intensity = (0.22 + dayFactor * 1.38) * (1 - this.rainBlend * 0.42);
    } else {
      this.sunLight.color.copy(_moonCool);
      this.sunLight.intensity = 0.06 * (1 - this.rainBlend * 0.35);
    }

    this.hemiLight.color.copy(_hemiSkyNight).lerp(_hemiSkyDay, dayFactor);
    this.hemiLight.groundColor.copy(_hemiGroundNight).lerp(_hemiGroundDay, dayFactor);
    this.hemiLight.intensity = (0.05 + dayFactor * 0.82) * (1 - this.rainBlend * 0.25);

    // Keep isolated local viewmodel lighting harmoniously matched to time of day & weather
    this.viewmodelSunLight.color.copy(this.sunLight.color);
    this.viewmodelSunLight.intensity = Math.max(0.28, this.sunLight.intensity * 0.92);
    this.viewmodelHemiLight.color.copy(this.hemiLight.color);
    this.viewmodelHemiLight.groundColor.copy(this.hemiLight.groundColor);
    this.viewmodelHemiLight.intensity = Math.max(0.26, this.hemiLight.intensity + 0.14);

    this.opaqueMat.envMapIntensity = 0.01 + dayFactor * 0.31;
    this.translucentMat.envMapIntensity = 0.04 + dayFactor * 0.66;

    if (dt > 0) {
      this.audio.tickAmbientMusic(dt, nightFactor > 0.55, 'overworld', this.mode === 'playing');
    }
  }

  private collectActiveEntityBoxes(includeLocalPlayer: boolean): EntityAabbBox[] {
    getMobEntityBoxes(this.mobPool, this.entityBoxesScratch);
    if (this.multiplayerActive) {
      this.remotePlayers.appendEntityBoxes(this.entityBoxesScratch);
    }
    if (includeLocalPlayer) {
      this.entityBoxesScratch.push({
        x: this.player.x,
        y: this.player.y,
        z: this.player.z,
        halfWidth: PLAYER_HALF_WIDTH,
        height: PLAYER_HEIGHT,
      });
    }
    return this.entityBoxesScratch;
  }

  private updateChestLids(dt: number): void {
    if (this.chestLidsDirty) {
      this.chestLidsDirty = false;
      let idx = 0;
      const m = 0.0625;
      for (const entry of this.chunkMeshes.values()) {
        for (let i = 0; i < entry.chests.length; i++) {
          if (idx >= MAX_CHEST_LIDS) break;
          const c = entry.chests[i];
          const slot = this.chestLidSlots[idx++];
          slot.active = true;
          slot.x = c.x;
          slot.y = c.y;
          slot.z = c.z;
          slot.facing = c.facing;
          slot.chestType = c.chestType;
          slot.openFrac = 0;

          let x0 = c.x + m;
          let x1 = c.x + 1 - m;
          let z0 = c.z + m;
          let z1 = c.z + 1 - m;
          if (c.chestType === 1) {
            if (c.facing <= 1) x1 = c.x + 1;
            else z1 = c.z + 1;
          } else if (c.chestType === 2) {
            if (c.facing <= 1) x0 = c.x;
            else z0 = c.z;
          }

          let width = x1 - x0;
          let depth = z1 - z0;
          let hingeX = (x0 + x1) * 0.5;
          let hingeZ = z0;
          let rotY = 0;
          let latchOffsetX = 0;

          if (c.facing === 0) {
            rotY = 0;
            hingeX = (x0 + x1) * 0.5;
            hingeZ = z0;
            width = x1 - x0;
            depth = z1 - z0;
            latchOffsetX =
              c.chestType === 1 ? width * 0.5 - 0.0625 : c.chestType === 2 ? -width * 0.5 + 0.0625 : 0;
          } else if (c.facing === 1) {
            rotY = Math.PI;
            hingeX = (x0 + x1) * 0.5;
            hingeZ = z1;
            width = x1 - x0;
            depth = z1 - z0;
            latchOffsetX =
              c.chestType === 1 ? -width * 0.5 + 0.0625 : c.chestType === 2 ? width * 0.5 - 0.0625 : 0;
          } else if (c.facing === 2) {
            rotY = Math.PI * 0.5;
            hingeX = x0;
            hingeZ = (z0 + z1) * 0.5;
            width = z1 - z0;
            depth = x1 - x0;
            latchOffsetX =
              c.chestType === 1 ? -width * 0.5 + 0.0625 : c.chestType === 2 ? width * 0.5 - 0.0625 : 0;
          } else {
            rotY = -Math.PI * 0.5;
            hingeX = x1;
            hingeZ = (z0 + z1) * 0.5;
            width = z1 - z0;
            depth = x1 - x0;
            latchOffsetX =
              c.chestType === 1 ? width * 0.5 - 0.0625 : c.chestType === 2 ? -width * 0.5 + 0.0625 : 0;
          }

          slot.root.position.set(hingeX - this.renderOriginX, c.y + 0.625, hingeZ - this.renderOriginZ);
          slot.root.rotation.set(0, rotY, 0);
          slot.hinge.rotation.set(0, 0, 0);
          slot.lidMesh.scale.set(width, 1, depth);
          slot.lidMesh.position.set(0, 0.125, depth * 0.5);
          slot.latchMesh.position.set(latchOffsetX, -0.02, depth + 0.02);
          slot.root.visible = true;
        }
        if (idx >= MAX_CHEST_LIDS) break;
      }
      for (let i = idx; i < MAX_CHEST_LIDS; i++) {
        this.chestLidSlots[i].active = false;
        this.chestLidSlots[i].root.visible = false;
      }
    }

    const blend = Math.min(1, dt * 11);
    const oc = this.openChestCoords;
    const op = this.openChestPartnerCoords;
    for (let i = 0; i < MAX_CHEST_LIDS; i++) {
      const slot = this.chestLidSlots[i];
      if (!slot.active) break;
      const isOpen =
        (oc !== null && slot.x === oc[0] && slot.y === oc[1] && slot.z === oc[2]) ||
        (op !== null && slot.x === op[0] && slot.y === op[1] && slot.z === op[2]);
      const target = isOpen ? 1 : 0;
      if (Math.abs(target - slot.openFrac) > 0.002) {
        slot.openFrac += (target - slot.openFrac) * blend;
        slot.hinge.rotation.x = -slot.openFrac * CHEST_OPEN_RAD;
      } else if (slot.openFrac !== target) {
        slot.openFrac = target;
        slot.hinge.rotation.x = -target * CHEST_OPEN_RAD;
      }
    }
  }

  private updateRain(dt: number): void {
    if (this.mode !== 'playing' || this.rainBlend < 0.03) {
      this.rainLines.visible = false;
      return;
    }
    this.rainLines.visible = true;
    (this.rainLines.material as THREE.LineBasicMaterial).opacity = 0.45 * this.rainBlend;

    const px = this.player.x;
    const py = this.player.y;
    const pz = this.player.z;
    const pos = this.rainPositions;

    for (let i = 0; i < RAIN_STREAK_COUNT; i++) {
      const baseSeed = i * 3;
      let sy = this.rainSeeds[baseSeed + 1] - dt * 19;
      if (sy < 0) sy += 20;
      this.rainSeeds[baseSeed + 1] = sy;

      const wx = px + this.rainSeeds[baseSeed + 0];
      const wy = py - 4 + sy;
      const wz = pz + this.rainSeeds[baseSeed + 2];

      const bx = Math.floor(wx);
      const bz = Math.floor(wz);
      const by = Math.floor(wy);
      let sheltered = false;
      const topLimit = Math.min(CHUNK_HEIGHT - 1, by + 10);
      for (let cy = by + 1; cy <= topLimit; cy++) {
        if (this.world.isSolidInt(bx, cy, bz)) {
          sheltered = true;
          break;
        }
      }

      const vIdx = i * 6;
      const lx = wx - this.renderOriginX;
      const lz = wz - this.renderOriginZ;
      if (sheltered) {
        pos[vIdx + 0] = lx;
        pos[vIdx + 1] = wy;
        pos[vIdx + 2] = lz;
        pos[vIdx + 3] = lx;
        pos[vIdx + 4] = wy;
        pos[vIdx + 5] = lz;
      } else {
        pos[vIdx + 0] = lx;
        pos[vIdx + 1] = wy;
        pos[vIdx + 2] = lz;
        pos[vIdx + 3] = lx;
        pos[vIdx + 4] = wy + 0.85;
        pos[vIdx + 5] = lz;
      }
    }

    const attr = this.rainLines.geometry.getAttribute('position') as THREE.BufferAttribute;
    attr.needsUpdate = true;
  }

  private updateClouds(elapsedSec: number): void {
    if (!this.cloudsMesh.visible) return;
    const anchorX = (this.mode === 'title' ? -6 : this.player.x) - this.renderOriginX;
    const anchorZ = (this.mode === 'title' ? -14 : this.player.z) - this.renderOriginZ;
    const drift = (elapsedSec * 0.65) % 160;

    for (let i = 0; i < this.cloudOffsets.length; i++) {
      const c = this.cloudOffsets[i];
      let cx = c.x + drift;
      if (cx > 80) cx -= 160;
      _scale.set(c.sx, 1.4, c.sz);
      _mat4.compose(_tempVecA.set(anchorX + cx, c.y, anchorZ + c.z), _quat.identity(), _scale);
      this.cloudsMesh.setMatrixAt(i, _mat4);
    }
    this.cloudsMesh.instanceMatrix.needsUpdate = true;
  }

  private invalidateRaycastCache(): void {
    this.lastRayWorldRev = -1;
  }

  /**
   * Cached, zero-allocation targeted block raycast.
   * Only executes DDA when camera position, camera orientation, or world revision changed!
   */
  private updateRaycastTarget(force = false): void {
    if (this.mode !== 'playing' || this.openContainer !== null) {
      this.selectionBox.visible = false;
      this.crackMesh.visible = false;
      this.hasRayHit = false;
      return;
    }

    const camX = this.camWorldX;
    const camY = this.camWorldY;
    const camZ = this.camWorldZ;
    const yaw = this.player.yaw;
    const pitch = this.player.pitch;
    const rev = this.world.revision;

    if (
      !force &&
      rev === this.lastRayWorldRev &&
      Math.abs(camX - this.lastRayX) < 1e-4 &&
      Math.abs(camY - this.lastRayY) < 1e-4 &&
      Math.abs(camZ - this.lastRayZ) < 1e-4 &&
      Math.abs(yaw - this.lastRayYaw) < 1e-4 &&
      Math.abs(pitch - this.lastRayPitch) < 1e-4
    ) {
      return;
    }

    this.lastRayX = camX;
    this.lastRayY = camY;
    this.lastRayZ = camZ;
    this.lastRayYaw = yaw;
    this.lastRayPitch = pitch;
    this.lastRayWorldRev = rev;

    const prevHit = this.hasRayHit;
    const prevBx = this.rayHitScratch.block[0];
    const prevBy = this.rayHitScratch.block[1];
    const prevBz = this.rayHitScratch.block[2];

    computeLookDirection(yaw, pitch, _dir);
    this.hasRayHit = raycastVoxelInto(
      this.world,
      camX,
      camY,
      camZ,
      _dir.x,
      _dir.y,
      _dir.z,
      5.8,
      this.rayHitScratch,
    );

    if (this.hasRayHit) {
      const bx = this.rayHitScratch.block[0];
      const by = this.rayHitScratch.block[1];
      const bz = this.rayHitScratch.block[2];
      const lbx = bx - this.renderOriginX;
      const lbz = bz - this.renderOriginZ;
      const bid = this.rayHitScratch.blockId;
      this.selectionBox.visible = true;

      if (bid === BlockId.WoodenDoor || bid === BlockId.WoodenDoorTop) {
        const stateY = bid === BlockId.WoodenDoorTop ? by - 1 : by;
        const edge = getDoorEffectiveEdge(this.world.getBlockState(bx, stateY, bz));
        const t = 0.2;
        if (edge === 0) {
          this.selectionBox.scale.set(1, 1, t);
          this.selectionBox.position.set(lbx + 0.5, by + 0.5, lbz + 1 - t * 0.5);
        } else if (edge === 1) {
          this.selectionBox.scale.set(1, 1, t);
          this.selectionBox.position.set(lbx + 0.5, by + 0.5, lbz + t * 0.5);
        } else if (edge === 2) {
          this.selectionBox.scale.set(t, 1, 1);
          this.selectionBox.position.set(lbx + 1 - t * 0.5, by + 0.5, lbz + 0.5);
        } else {
          this.selectionBox.scale.set(t, 1, 1);
          this.selectionBox.position.set(lbx + t * 0.5, by + 0.5, lbz + 0.5);
        }
      } else if (
        bid === BlockId.WhiteCarpet ||
        bid === BlockId.RedCarpet ||
        bid === BlockId.BlackCarpet ||
        bid === BlockId.GreenCarpet
      ) {
        this.selectionBox.scale.set(1, 0.08, 1);
        this.selectionBox.position.set(lbx + 0.5, by + 0.04, lbz + 0.5);
      } else if (bid === BlockId.RedBed || bid === BlockId.RedBedHead) {
        this.selectionBox.scale.set(1, 0.58, 1);
        this.selectionBox.position.set(lbx + 0.5, by + 0.29, lbz + 0.5);
      } else if (bid === BlockId.OakSlab || bid === BlockId.CobblestoneSlab) {
        const st = this.world.getBlockState(bx, by, bz);
        if (st === 1) {
          this.selectionBox.scale.set(1, 0.51, 1);
          this.selectionBox.position.set(lbx + 0.5, by + 0.745, lbz + 0.5);
        } else if (st === 2) {
          this.selectionBox.scale.set(1, 1, 1);
          this.selectionBox.position.set(lbx + 0.5, by + 0.5, lbz + 0.5);
        } else {
          this.selectionBox.scale.set(1, 0.51, 1);
          this.selectionBox.position.set(lbx + 0.5, by + 0.255, lbz + 0.5);
        }
      } else if (bid === BlockId.Ladder) {
        const wall = this.world.getBlockState(bx, by, bz) & 3;
        if (wall === 0) {
          this.selectionBox.scale.set(0.88, 1, 0.1);
          this.selectionBox.position.set(lbx + 0.5, by + 0.5, lbz + 0.95);
        } else if (wall === 1) {
          this.selectionBox.scale.set(0.88, 1, 0.1);
          this.selectionBox.position.set(lbx + 0.5, by + 0.5, lbz + 0.05);
        } else if (wall === 2) {
          this.selectionBox.scale.set(0.1, 1, 0.88);
          this.selectionBox.position.set(lbx + 0.95, by + 0.5, lbz + 0.5);
        } else {
          this.selectionBox.scale.set(0.1, 1, 0.88);
          this.selectionBox.position.set(lbx + 0.05, by + 0.5, lbz + 0.5);
        }
      } else if (bid === BlockId.Cactus) {
        this.selectionBox.scale.set(0.89, 1, 0.89);
        this.selectionBox.position.set(lbx + 0.5, by + 0.5, lbz + 0.5);
      } else if (bid === BlockId.SugarCane) {
        this.selectionBox.scale.set(0.75, 1, 0.75);
        this.selectionBox.position.set(lbx + 0.5, by + 0.5, lbz + 0.5);
      } else if (bid === BlockId.Chest) {
        this.selectionBox.scale.set(0.9, 0.89, 0.9);
        this.selectionBox.position.set(lbx + 0.5, by + 0.445, lbz + 0.5);
      } else {
        this.selectionBox.scale.set(1, 1, 1);
        this.selectionBox.position.set(lbx + 0.5, by + 0.5, lbz + 0.5);
      }
    } else {
      this.selectionBox.visible = false;
    }

    const targetChanged =
      prevHit !== this.hasRayHit ||
      (this.hasRayHit &&
        (prevBx !== this.rayHitScratch.block[0] ||
          prevBy !== this.rayHitScratch.block[1] ||
          prevBz !== this.rayHitScratch.block[2]));

    if (targetChanged) {
      this.resetMining();
      this.hudDirty = true;
    }
  }

  private resetMining(): void {
    this.miningActive = false;
    this.miningTime = 0;
    this.miningTickTimer = 0;
    this.miningStage = -1;
    this.crackMesh.visible = false;
  }

  private updateProgressiveMining(dt: number): void {
    const miningHeld = this.leftMouseHeld || this.touchMining;
    if (!miningHeld || this.mode !== 'playing' || this.openContainer !== null) {
      if (this.miningStage !== -1) {
        this.resetMining();
        this.hudDirty = true;
      }
      return;
    }

    if (!this.hasRayHit) {
      this.resetMining();
      return;
    }

    const hit = this.rayHitScratch;
    const bx = hit.block[0];
    const by = hit.block[1];
    const bz = hit.block[2];

    if (hit.blockId === BlockId.TNT) {
      this.leftMouseHeld = false;
      this.touchMining = false;
      this.resetMining();
      this.igniteTntAt(bx, by, bz);
      return;
    }

    const def = getBlockDef(hit.blockId);
    if (!def.breakable) {
      this.resetMining();
      return;
    }

    if (this.gameMode === 'creative') {
      this.finishBreakingBlock(bx, by, bz, hit.blockId);
      this.leftMouseHeld = false;
      this.touchMining = false;
      return;
    }

    if (!this.miningActive || this.miningBx !== bx || this.miningBy !== by || this.miningBz !== bz) {
      this.miningActive = true;
      this.miningBx = bx;
      this.miningBy = by;
      this.miningBz = bz;
      this.miningTime = 0;
      this.miningTickTimer = 0;
    }

    this.miningTime += dt;
    this.miningTickTimer += dt;
    if (this.swingProgress <= 0.15) {
      this.swingProgress = 1.0;
    }

    if (this.miningTickTimer >= 0.18) {
      this.miningTickTimer = 0;
      this.audio.playMiningTick(def.soundGroup);
      this.spawnParticles(bx, by, bz, def.particleColor, 3, 2.5);
    }

    const heldSlot = this.inventory[this.activeSlot];
    const heldId = heldSlot?.id ?? null;
    const speedMult = getMiningSpeedMultiplier(heldId, hit.blockId) * getEfficiencyMultiplier(heldSlot);
    const effectiveHardness = Math.max(0.08, def.hardness / speedMult);

    const ratio = Math.min(1, this.miningTime / effectiveHardness);
    const stage = Math.min(9, Math.floor(ratio * 10));
    if (stage !== this.miningStage) {
      this.miningStage = stage;
      this.crackMat.map = this.atlas.crackTextures[stage];
      this.crackMat.needsUpdate = true;
      this.hudDirty = true;
    }

    this.crackMesh.visible = true;
    if (this.selectionBox.visible) {
      this.crackMesh.position.copy(this.selectionBox.position);
      this.crackMesh.scale.copy(this.selectionBox.scale);
    } else {
      this.crackMesh.position.set(bx + 0.5 - this.renderOriginX, by + 0.5, bz + 0.5 - this.renderOriginZ);
      this.crackMesh.scale.set(1, 1, 1);
    }

    if (this.miningTime >= effectiveHardness) {
      this.finishBreakingBlock(bx, by, bz, hit.blockId);
      this.resetMining();
    }
  }

  private finishBreakingBlock(bx: number, by: number, bz: number, blockId: BlockId): boolean {
    const def = getBlockDef(blockId);
    if (!def.breakable) return false;

    const isSlab = blockId === BlockId.OakSlab || blockId === BlockId.CobblestoneSlab;
    const prevSlabState = isSlab ? this.world.getBlockState(bx, by, bz) : 0;
    const prevWheatStage = blockId === BlockId.WheatCrop ? this.world.getBlockState(bx, by, bz) : 0;

    const isDoor = blockId === BlockId.WoodenDoor || blockId === BlockId.WoodenDoorTop;
    const isBed = blockId === BlockId.RedBed || blockId === BlockId.RedBedHead;
    const isChest = blockId === BlockId.Chest;
    const isTorch = blockId === BlockId.Torch;
    const removed = isDoor
      ? this.world.breakWoodenDoor(bx, by, bz, true)
      : isBed
        ? this.world.breakBed(bx, by, bz, true)
        : isChest
          ? this.world.breakChest(bx, by, bz, true)
          : this.world.setBlock(bx, by, bz, BlockId.Air, true);
    if (!removed) return false;

    this.audio.playBreak(def.soundGroup);
    if (this.isMobileDevice && this.settings.hapticFeedback) {
      triggerHaptic(18, true);
    }
    if (this.multiplayerActive) {
      this.callbacks.onLocalSound?.({
        kind: 'break',
        group: def.soundGroup,
        x: bx + 0.5,
        y: by + 0.5,
        z: bz + 0.5,
      });
    }
    this.spawnParticles(bx, by, bz, def.particleColor, 16, 4.6);
    this.swingProgress = 1.0;

    if (this.gameMode === 'survival') {
      const heldId = this.inventory[this.activeSlot]?.id ?? null;
      // Stone/ores require a pickaxe; Oak Leaves require Shears
      const shouldDrop = canHarvestBlock(heldId, blockId);
      if (blockId === BlockId.WheatCrop) {
        const drops = getWheatHarvestDrops(prevWheatStage, Math.random);
        for (const drop of drops) {
          if (drop.count <= 0) continue;
          this.spawnDroppedItem(
            drop.id,
            drop.count,
            bx + 0.5,
            by + 0.4,
            bz + 0.5,
            (Math.random() - 0.5) * 2.2,
            3.1,
            (Math.random() - 0.5) * 2.2,
            0.22,
          );
        }
      } else if (shouldDrop) {
        const dropId =
          blockId === BlockId.OakLeaves && heldId === BlockId.Shears
            ? BlockId.OakLeaves
            : (def.dropId ?? blockId);
        const dropCount = isSlab && prevSlabState === 2 ? 2 : 1;
        // Spawn floating, spinning 3D dropped item entity with bounce & magnetic pickup!
        this.spawnDroppedItem(
          dropId,
          dropCount,
          bx + 0.5,
          by + 0.45,
          bz + 0.5,
          (Math.random() - 0.5) * 2.1,
          3.2,
          (Math.random() - 0.5) * 2.1,
          0.26,
        );
        if (blockId === BlockId.TallGrass && Math.random() < 0.32) {
          this.spawnDroppedItem(
            BlockId.WheatSeeds,
            1,
            bx + 0.5,
            by + 0.45,
            bz + 0.5,
            (Math.random() - 0.5) * 2.0,
            3.0,
            (Math.random() - 0.5) * 2.0,
            0.24,
          );
        }
        const oreXp = getOreXpReward(blockId);
        if (oreXp > 0) {
          this.xpOrbs.spawnBurst(bx + 0.5, by + 0.5, bz + 0.5, oreXp, Math.min(5, oreXp));
        }
      }
      this.wearActiveTool(1);
    }

    // Collapse stacked Cactus / Sugar Cane columns cleanly when a lower segment is broken
    if (blockId === BlockId.Cactus || blockId === BlockId.SugarCane) {
      let cy = by + 1;
      while (cy < CHUNK_HEIGHT && this.world.getBlockInt(bx, cy, bz) === blockId) {
        this.world.setBlock(bx, cy, bz, BlockId.Air, true);
        this.spawnParticles(bx, cy, bz, def.particleColor, 10, 3.6);
        if (this.gameMode === 'survival') {
          this.spawnDroppedItem(
            def.dropId ?? blockId,
            1,
            bx + 0.5,
            cy + 0.45,
            bz + 0.5,
            (Math.random() - 0.5) * 1.8,
            2.6,
            (Math.random() - 0.5) * 1.8,
            0.26,
          );
        }
        cy++;
      }
    }

    // Drop any delicate ground flora (sapling/flower/tall grass) sitting directly on the broken block
    if (!isDoor && by + 1 < CHUNK_HEIGHT) {
      const aboveId = this.world.getBlockInt(bx, by + 1, bz);
      if (
        aboveId === BlockId.OakSapling ||
        aboveId === BlockId.BirchSapling ||
        aboveId === BlockId.TallGrass ||
        aboveId === BlockId.Poppy ||
        aboveId === BlockId.Dandelion
      ) {
        const aboveDef = getBlockDef(aboveId);
        this.world.setBlock(bx, by + 1, bz, BlockId.Air, true);
        this.spawnParticles(bx, by + 1, bz, aboveDef.particleColor, 8, 3.2);
        if (this.gameMode === 'survival') {
          this.spawnDroppedItem(
            aboveDef.dropId ?? aboveId,
            1,
            bx + 0.5,
            by + 1.35,
            bz + 0.5,
            (Math.random() - 0.5) * 1.6,
            2.4,
            (Math.random() - 0.5) * 1.6,
            0.26,
          );
        }
      }
    }

    this.checkGravityColumn(bx, by + (isDoor ? 2 : 1), bz);
    this.world.enqueueWaterAround(bx, by, bz);

    this.stats.blocksBroken += 1;
    if (blockId === BlockId.OakLog || blockId === BlockId.OakPlanks) {
      this.unlockAdvancement('getting_wood');
    }
    if (blockId === BlockId.DiamondOre) {
      this.unlockAdvancement('diamonds');
    }

    if (
      blockId === BlockId.RedstoneDust ||
      blockId === BlockId.Lever ||
      blockId === BlockId.PressurePlate ||
      blockId === BlockId.RedstoneLamp ||
      blockId === BlockId.RedstoneLampLit
    ) {
      this.updateRedstoneNetwork();
    }

    if (isTorch) {
      // Zero-lag torch break: instant instanced mesh + debounced chunk light refresh (0 dropped frames)
      this.torchesDirty = true;
      this.rebuildTorchInstances();
      this.deferTorchLightRebuild(bx, bz);
    } else {
      this.prioritizeEditedChunkAt(bx, bz);
    }
    this.invalidateRaycastCache();
    this.hudDirty = true;
    return true;
  }

  breakTargetedBlockImmediate(): boolean {
    this.updateRaycastTarget(true);
    if (!this.hasRayHit) return false;
    const bx = this.rayHitScratch.block[0];
    const by = this.rayHitScratch.block[1];
    const bz = this.rayHitScratch.block[2];
    if (this.rayHitScratch.blockId === BlockId.TNT) {
      this.igniteTntAt(bx, by, bz);
      return true;
    }
    return this.finishBreakingBlock(bx, by, bz, this.rayHitScratch.blockId);
  }

  interactOrPlace(allowInstantFood = false): boolean {
    const activeItem = this.inventory[this.activeSlot];

    // Shearing Sheep with Shears yields 1-3 Wool blocks and visually shears the sheep
    if (
      this.targetMob &&
      this.targetMob.active &&
      this.targetMob.kind === 'sheep' &&
      activeItem?.id === BlockId.Shears
    ) {
      if (this.multiplayerActive && this.targetMob.serverId !== undefined) {
        if (this.targetMob.sheared) {
          this.callbacks.onToast('This sheep needs to graze grass to regrow wool');
          return true;
        }
        this.callbacks.onLocalMobShear?.(this.targetMob.serverId);
        this.audio.playShearSnip();
        this.swingProgress = 1.0;
        this.wearActiveTool(1);
        this.hudDirty = true;
        return true;
      }
      const woolCount = shearSheep(this.targetMob);
      if (woolCount > 0) {
        this.audio.playShearSnip();
        this.swingProgress = 1.0;
        this.spawnParticles(
          this.targetMob.x - 0.5,
          this.targetMob.y + 0.7,
          this.targetMob.z - 0.5,
          0xf2f0eb,
          14,
          4.2,
        );
        for (let i = 0; i < woolCount; i++) {
          this.spawnDroppedItem(
            BlockId.Wool,
            1,
            this.targetMob.x,
            this.targetMob.y + 0.65,
            this.targetMob.z,
            (Math.random() - 0.5) * 2.8,
            3.2 + Math.random() * 1.0,
            (Math.random() - 0.5) * 2.8,
            0.22,
          );
        }
        this.wearActiveTool(1);
        this.hudDirty = true;
        return true;
      }
      this.callbacks.onToast('This sheep needs to graze grass to regrow wool');
      return true;
    }

    if (this.targetMob && this.targetMob.active && this.targetMob.kind === 'villager') {
      this.audio.playVillagerHrm();
      this.callbacks.onToast('Villager: "Hrmm! Welcome to the village."');
      this.unlockAdvancement('villager_friend');
      return true;
    }

    this.updateRaycastTarget(true);
    const hasHit = this.hasRayHit;

    if (hasHit && !this.player.sneaking) {
      const id = this.rayHitScratch.blockId;
      const bx = this.rayHitScratch.block[0];
      const by = this.rayHitScratch.block[1];
      const bz = this.rayHitScratch.block[2];

      if (id === BlockId.WoodenDoor || id === BlockId.WoodenDoorTop) {
        const doorRes = this.world.toggleDoor(bx, by, bz);
        if (doorRes.toggled) {
          // Anti-ejection physics: if closing the door intersects the player, nudge strictly along X/Z (NEVER Y)
          if (!doorRes.open) {
            resolveDoorPlayerOverlap(this.world, bx, by, bz, this.player);
          }
          this.audio.playDoorCreak(doorRes.open);
          if (this.multiplayerActive) {
            this.callbacks.onLocalSound?.({
              kind: 'door',
              open: doorRes.open,
              x: bx + 0.5,
              y: by + 0.5,
              z: bz + 0.5,
            });
          }
          this.recoilProgress = 1.0;
          this.prioritizeEditedChunkAt(bx, bz);
          this.invalidateRaycastCache();
          this.hudDirty = true;
          return true;
        }
      }
      if (id === BlockId.RedBed || id === BlockId.RedBedHead) {
        this.respawnPos = [bx + 0.5, by + 0.65, bz + 0.5];
        if (this.isSleeping) return true;
        if (isNightOrSunset(this.timeOfDay)) {
          this.isSleeping = true;
          this.resetAllInputs();
          this.audio.playUiClick();
          this.callbacks.onSleepStateChange?.(true);
          if (this.sleepTimerId !== null) window.clearTimeout(this.sleepTimerId);
          this.sleepTimerId = window.setTimeout(() => {
            this.sleepTimerId = null;
            if (this.disposed) return;
            this.timeOfDay = 0.08; // Crisp sunny morning
            this.updateSkyAndLighting(0);
            this.isSleeping = false;
            this.callbacks.onSleepStateChange?.(false);
            this.callbacks.onToast('Good morning! Respawn point set.');
            this.hudDirty = true;
          }, 950);
        } else {
          this.audio.playUiClick();
          this.callbacks.onToast('Respawn point set. You can only sleep at night or sunset.');
        }
        return true;
      }
      if (id === BlockId.CraftingTable) {
        this.audio.playUiClick();
        this.setOpenContainer({ type: 'crafting_table' });
        return true;
      }
      if (id === BlockId.Chest) {
        if (this.world.isChestObstructed(bx, by, bz)) {
          this.callbacks.onToast('Chest is blocked from above!');
          return true;
        }
        this.audio.playChestOpen();
        const partner = this.world.getDoubleChestPartner(bx, by, bz);
        this.setOpenContainer({ type: 'chest', pos: [bx, by, bz], isDouble: partner !== null });
        return true;
      }
      if (id === BlockId.Furnace || id === BlockId.FurnaceLit) {
        this.audio.playUiClick();
        this.setOpenContainer({ type: 'furnace', pos: [bx, by, bz] });
        return true;
      }
      if (id === BlockId.EnchantingTable) {
        this.audio.playUiClick();
        this.setOpenContainer({ type: 'enchanting', pos: [bx, by, bz] });
        return true;
      }
      if (id === BlockId.EndPortalFrame && activeItem?.id === BlockId.EyeOfEnder) {
        const res = tryInsertEyeAndActivateEndPortal(this.world.asVoxelAccess(), bx, by, bz);
        if (res.inserted) {
          if (this.gameMode === 'survival') {
            this.inventory = consumeItemFromSlot(this.inventory, this.activeSlot, 1);
            this.callbacks.onInventoryChange(this.inventory, this.activeSlot);
            this.updateHeldItemVisual();
          }
          this.audio.playEnchant();
          this.recoilProgress = 1.0;
          this.spawnParticles(bx, by + 0.8, bz, 0x38d9a9, 18, 4.4);
          this.prioritizeEditedChunkAt(bx, bz);
          if (res.portalActivated) {
            this.audio.playPortalIgnite();
            this.callbacks.onToast('End Portal Activated! Step inside to face the Ender Dragon.');
            for (const cell of res.portalBlocks) {
              this.prioritizeEditedChunkAt(cell.x, cell.z);
            }
          }
          this.invalidateRaycastCache();
          this.hudDirty = true;
          return true;
        }
      }
      if (id === BlockId.Lever) {
        const k = blockKey(bx, by, bz);
        const nextOn = !(this.world.leverStates.get(k) === true);
        this.world.leverStates.set(k, nextOn);
        this.audio.playLeverClick(nextOn);
        if (this.multiplayerActive) {
          this.callbacks.onLocalSound?.({
            kind: 'lever',
            turnedOn: nextOn,
            x: bx + 0.5,
            y: by + 0.5,
            z: bz + 0.5,
          });
        }
        this.recoilProgress = 1.0;
        this.updateRedstoneNetwork();
        return true;
      }
      if (id === BlockId.TNT) {
        this.igniteTntAt(bx, by, bz);
        return true;
      }
    }

    if (!activeItem || activeItem.count <= 0) return false;
    const def = getBlockDef(activeItem.id);

    // Empty Bucket scoops Water or Lava source block along the crosshair ray (even without a solid backing hit)
    if (activeItem.id === BlockId.Bucket) {
      computeLookDirection(this.player.yaw, this.player.pitch, _dir);
      const maxReach = hasHit ? Math.min(4.8, this.rayHitScratch.distance) : 4.8;
      for (let d = 0.5; d <= maxReach; d += 0.25) {
        const sx = Math.floor(this.camWorldX + _dir.x * d);
        const sy = Math.floor(this.camWorldY + _dir.y * d);
        const sz = Math.floor(this.camWorldZ + _dir.z * d);
        const bid = this.world.getBlockInt(sx, sy, sz);
        if ((bid === BlockId.Water || bid === BlockId.Lava) && this.world.getBlockState(sx, sy, sz) === 0) {
          this.world.setBlock(sx, sy, sz, BlockId.Air, true);
          this.world.enqueueWaterAround(sx, sy, sz);
          if (this.gameMode === 'survival') {
            const nextInv = [...this.inventory];
            nextInv[this.activeSlot] = createItemSlot(
              bid === BlockId.Water ? BlockId.WaterBucket : BlockId.LavaBucket,
              1,
            );
            this.inventory = nextInv;
            this.callbacks.onInventoryChange(this.inventory, this.activeSlot);
            this.updateHeldItemVisual();
          }
          this.audio.playSplash();
          this.recoilProgress = 1.0;
          this.prioritizeEditedChunkAt(sx, sz);
          this.hudDirty = true;
          return true;
        }
      }
      return false;
    }

    if (def.foodPoints > 0) {
      if (!allowInstantFood) return false;
      if (this.gameMode === 'survival' && this.player.hunger < MAX_HUNGER) {
        this.player.hunger = Math.min(MAX_HUNGER, this.player.hunger + def.foodPoints);
        if (activeItem.id !== BlockId.RottenFlesh && activeItem.id !== BlockId.SpiderEye) {
          const healBonus = Math.min(2, Math.floor(def.foodPoints / 3));
          if (healBonus > 0 && this.player.health < MAX_HEALTH) {
            this.player.health = Math.min(MAX_HEALTH, this.player.health + healBonus);
          }
        }
        this.inventory = consumeItemFromSlot(this.inventory, this.activeSlot, 1);
        this.callbacks.onInventoryChange(this.inventory, this.activeSlot);
        this.updateHeldItemVisual();
        this.audio.playBurp();
        this.recoilProgress = 1.0;
        this.hudDirty = true;
        return true;
      }
      return false;
    }

    // Throw Ender Pearl projectile (realistic ballistic arc -> instant teleport + 5 HP fall damage)
    if (activeItem.id === BlockId.EnderPearl) {
      computeLookDirection(this.player.yaw, this.player.pitch, _dir);
      const speed = 23.5;
      const orb = this.thrownOrbPool.spawn(
        'ender_pearl',
        this.camWorldX + _dir.x * 0.65,
        this.camWorldY + _dir.y * 0.65 - 0.08,
        this.camWorldZ + _dir.z * 0.65,
        _dir.x * speed,
        _dir.y * speed + 2.4,
        _dir.z * speed,
        6.5,
      );
      if (orb) {
        if (this.gameMode === 'survival') {
          this.inventory = consumeItemFromSlot(this.inventory, this.activeSlot, 1);
          this.callbacks.onInventoryChange(this.inventory, this.activeSlot);
          this.updateHeldItemVisual();
        }
        this.audio.playBowShoot();
        this.recoilProgress = 1.0;
        this.hudDirty = true;
        return true;
      }
      return false;
    }

    // Launch Eye of Ender homing beacon toward nearest End Portal frame
    if (activeItem.id === BlockId.EyeOfEnder) {
      const target = this.world.getEndPortalGuideTarget(this.player.x, this.player.z);
      const vel = computeEyeOfEnderVelocity(
        this.camWorldX,
        this.camWorldY,
        this.camWorldZ,
        target.x,
        target.z,
      );
      const orb = this.thrownOrbPool.spawn(
        'eye_of_ender',
        this.camWorldX + vel.vx * 0.12,
        this.camWorldY + 0.15,
        this.camWorldZ + vel.vz * 0.12,
        vel.vx,
        vel.vy,
        vel.vz,
        2.6,
      );
      if (orb) {
        if (this.gameMode === 'survival') {
          this.inventory = consumeItemFromSlot(this.inventory, this.activeSlot, 1);
          this.callbacks.onInventoryChange(this.inventory, this.activeSlot);
          this.updateHeldItemVisual();
        }
        this.audio.playTeleportWhoosh();
        this.spawnParticles(
          this.camWorldX - 0.5,
          this.camWorldY - 0.2,
          this.camWorldZ - 0.5,
          0x34d399,
          10,
          3.2,
        );
        this.recoilProgress = 1.0;
        this.hudDirty = true;
        return true;
      }
      return false;
    }

    if (!hasHit) return false;

    const hbx = this.rayHitScratch.block[0];
    const hby = this.rayHitScratch.block[1];
    const hbz = this.rayHitScratch.block[2];
    const ax = this.rayHitScratch.adjacent[0];
    const ay = this.rayHitScratch.adjacent[1];
    const az = this.rayHitScratch.adjacent[2];
    const nx = this.rayHitScratch.normal[0];
    const ny = this.rayHitScratch.normal[1];
    const nz = this.rayHitScratch.normal[2];

    // Authentic Flint & Steel: ignites Obsidian 4x5+ Nether Portals OR spawns dynamic Fire on any dry solid face!
    if (activeItem.id === BlockId.FlintAndSteel) {
      const igniteRes = tryIgniteNetherPortal(this.world.asVoxelAccess(), ax, ay, az);
      if (igniteRes) {
        this.audio.playPortalIgnite();
        this.recoilProgress = 1.0;
        this.wearActiveTool(1);
        for (const cell of igniteRes.interiorBlocks) {
          this.spawnParticles(cell.x, cell.y, cell.z, 0xc026d3, 6, 3.6);
          this.prioritizeEditedChunkAt(cell.x, cell.z);
        }
        this.callbacks.onToast('Nether Portal Ignited! Stand inside for 3 seconds to travel.');
        this.invalidateRaycastCache();
        this.hudDirty = true;
        return true;
      }
      if (this.world.placeFire(ax, ay, az, true)) {
        this.drainPendingTntIgnitions();
        this.audio.playFireIgnite();
        this.spawnParticles(ax, ay + 0.35, az, 0xff7b1c, 12, 3.8);
        this.wearActiveTool(1);
        this.prioritizeEditedChunkAt(ax, az);
        this.recoilProgress = 1.0;
        this.invalidateRaycastCache();
        this.hudDirty = true;
        return true;
      }
      this.audio.playLeverClick(true);
      this.callbacks.onToast('Cannot ignite Fire here (needs a dry solid or flammable surface).');
      return true;
    }

    // Farming Hoe tills Dirt / Grass into Farmland
    if (def.toolKind === 'hoe') {
      const tillRes = tillBlockToFarmland(this.world.asVoxelAccess(), hbx, hby, hbz);
      if (tillRes.tilled) {
        this.world.trackedFarmBlocks.add(blockKey(hbx, hby, hbz));
        this.audio.playHoeTill();
        this.recoilProgress = 1.0;
        this.spawnParticles(hbx, hby + 0.6, hbz, 0x6b4728, 10, 3.2);
        this.wearActiveTool(1);
        this.prioritizeEditedChunkAt(hbx, hbz);
        this.invalidateRaycastCache();
        this.hudDirty = true;
        return true;
      }
      return false;
    }

    // Wheat Seeds plant Wheat Crop stage 0 on Farmland
    if (activeItem.id === BlockId.WheatSeeds) {
      if (plantWheatSeedsOnFarmland(this.world.asVoxelAccess(), hbx, hby, hbz)) {
        this.world.trackedFarmBlocks.add(blockKey(hbx, hby + 1, hbz));
        this.audio.playPlace('grass');
        this.recoilProgress = 1.0;
        if (this.gameMode === 'survival') {
          this.inventory = consumeItemFromSlot(this.inventory, this.activeSlot, 1);
          this.callbacks.onInventoryChange(this.inventory, this.activeSlot);
          this.updateHeldItemVisual();
        }
        this.prioritizeEditedChunkAt(hbx, hbz);
        this.invalidateRaycastCache();
        this.hudDirty = true;
        return true;
      }
      this.callbacks.onToast('Till Dirt or Grass with a Hoe before planting Wheat Seeds');
      return false;
    }

    // Water Bucket / Lava Bucket pours fluid source block & triggers instant Cobblestone/Obsidian reactions
    if (activeItem.id === BlockId.WaterBucket || activeItem.id === BlockId.LavaBucket) {
      const fluidId = activeItem.id === BlockId.WaterBucket ? BlockId.Water : BlockId.Lava;
      this.world.blockStates.delete(blockKey(ax, ay, az));
      this.world.setBlock(ax, ay, az, fluidId, true);
      this.world.enqueueWaterAround(ax, ay, az);
      this.world.stepWaterFlow(8);
      this.drainPendingFluidReactions();
      if (this.gameMode === 'survival') {
        const nextInv = [...this.inventory];
        nextInv[this.activeSlot] = createItemSlot(BlockId.Bucket, 1);
        this.inventory = nextInv;
        this.callbacks.onInventoryChange(this.inventory, this.activeSlot);
        this.updateHeldItemVisual();
      }
      this.audio.playSplash();
      this.recoilProgress = 1.0;
      this.prioritizeEditedChunkAt(ax, az);
      this.invalidateRaycastCache();
      this.hudDirty = true;
      return true;
    }

    if (def.itemOnly) return false;

    const lookX = -Math.sin(this.player.yaw);
    const lookZ = -Math.cos(this.player.yaw);
    // Direction player is looking (0=-Z North, 1=+Z South, 2=-X West, 3=+X East)
    const lookFacing =
      Math.abs(lookX) > Math.abs(lookZ) ? (lookX > 0 ? 3 : 2) : lookZ > 0 ? 1 : 0;
    // Front face oriented TOWARD the player (0=+Z, 1=-Z, 2=+X, 3=-X) for Furnaces & Chests
    const frontTowardPlayer =
      Math.abs(lookX) > Math.abs(lookZ) ? (lookX > 0 ? 3 : 2) : lookZ > 0 ? 1 : 0;

    let placedOk = false;
    const entityBoxes = this.collectActiveEntityBoxes(true);

    if (activeItem.id === BlockId.WoodenDoor) {
      if (
        blockIntersectsAnyEntity(ax, ay, az, entityBoxes) ||
        blockIntersectsAnyEntity(ax, ay + 1, az, entityBoxes)
      ) {
        return false;
      }
      // Align flush against clicked side face or player-facing doorway edge (0=+Z, 1=-Z, 2=+X, 3=-X)
      let doorEdge: number;
      if (nx === 1) doorEdge = 3; // Flush to -X (against clicked wall)
      else if (nx === -1) doorEdge = 2; // Flush to +X
      else if (nz === 1) doorEdge = 1; // Flush to -Z
      else if (nz === -1) doorEdge = 0; // Flush to +Z
      else {
        doorEdge =
          Math.abs(lookX) > Math.abs(lookZ)
            ? lookX > 0
              ? 3
              : 2
            : lookZ > 0
              ? 1
              : 0;
      }
      placedOk = this.world.placeWoodenDoor(ax, ay, az, doorEdge, true);
    } else if (activeItem.id === BlockId.RedBed) {
      const dx = lookFacing === 2 ? -1 : lookFacing === 3 ? 1 : 0;
      const dz = lookFacing === 0 ? -1 : lookFacing === 1 ? 1 : 0;
      if (
        blockIntersectsAnyEntity(ax, ay, az, entityBoxes, ay, ay + 0.5625) ||
        blockIntersectsAnyEntity(ax + dx, ay, az + dz, entityBoxes, ay, ay + 0.5625)
      ) {
        return false;
      }
      placedOk = this.world.placeBed(ax, ay, az, lookFacing, true);
      if (!placedOk) {
        this.callbacks.onToast('Need 2 clear blocks to place a Bed');
      }
    } else if (activeItem.id === BlockId.Chest) {
      if (blockIntersectsAnyEntity(ax, ay, az, entityBoxes)) return false;
      placedOk = this.world.placeChest(ax, ay, az, frontTowardPlayer, true);
    } else if (activeItem.id === BlockId.OakSlab || activeItem.id === BlockId.CobblestoneSlab) {
      const hbx = this.rayHitScratch.block[0];
      const hby = this.rayHitScratch.block[1];
      const hbz = this.rayHitScratch.block[2];
      const hitId = this.rayHitScratch.blockId;
      const curSt = hitId === activeItem.id ? this.world.getBlockState(hbx, hby, hbz) : -1;

      if (hitId === activeItem.id && ((ny === 1 && curSt === 0) || (ny === -1 && curSt === 1))) {
        // Merge existing half-slab into seamless Double Slab
        const mergeUpper = curSt === 0;
        const mergeMinY = mergeUpper ? hby + 0.5 : hby;
        const mergeMaxY = mergeUpper ? hby + 1.0 : hby + 0.5;
        if (blockIntersectsAnyEntity(hbx, hby, hbz, entityBoxes, mergeMinY, mergeMaxY)) {
          return false;
        }
        placedOk = this.world.placeSlab(hbx, hby, hbz, activeItem.id, mergeUpper, true);
      } else {
        computeLookDirection(this.player.yaw, this.player.pitch, _dir);
        const hitY = this.camWorldY + _dir.y * this.rayHitScratch.distance;
        const localHitY = hitY - hby;
        const upper = ny === -1 || (ny === 0 && localHitY >= 0.5);
        const halfMinY = upper ? ay + 0.5 : ay;
        const halfMaxY = upper ? ay + 1.0 : ay + 0.5;
        if (blockIntersectsAnyEntity(ax, ay, az, entityBoxes, halfMinY, halfMaxY)) {
          return false;
        }
        placedOk = this.world.placeSlab(ax, ay, az, activeItem.id, upper, true);
      }
    } else if (activeItem.id === BlockId.Ladder) {
      placedOk = this.world.placeLadder(ax, ay, az, nx, ny, nz, true);
    } else if (activeItem.id === BlockId.Cactus) {
      if (!this.world.canPlaceCactus(ax, ay, az)) {
        this.callbacks.onToast('Cactus must be placed on Sand with clear air on all 4 sides');
        return false;
      }
      if (blockIntersectsAnyEntity(ax, ay, az, entityBoxes)) return false;
      placedOk = this.world.setBlock(ax, ay, az, BlockId.Cactus, true);
    } else if (activeItem.id === BlockId.SugarCane) {
      if (!this.world.canPlaceSugarCane(ax, ay, az)) {
        this.callbacks.onToast('Sugar Cane must be planted on Sand, Dirt, or Grass adjacent to Water');
        return false;
      }
      placedOk = this.world.setBlock(ax, ay, az, BlockId.SugarCane, true);
    } else if (
      activeItem.id === BlockId.OakSapling ||
      activeItem.id === BlockId.BirchSapling ||
      activeItem.id === BlockId.TallGrass ||
      activeItem.id === BlockId.Poppy ||
      activeItem.id === BlockId.Dandelion
    ) {
      if (!this.world.canPlaceGroundPlant(ax, ay, az)) {
        this.callbacks.onToast('Must be planted on Grass or Dirt');
        return false;
      }
      placedOk = this.world.setBlock(ax, ay, az, activeItem.id, true);
    } else {
      let torchAttach: TorchAttach | undefined;
      if (activeItem.id === BlockId.Torch) {
        if (ny === -1) return false;
        if (ny === 1) torchAttach = 'floor';
        else if (nx === 1) torchAttach = 'nx';
        else if (nx === -1) torchAttach = 'px';
        else if (nz === 1) torchAttach = 'nz';
        else if (nz === -1) torchAttach = 'pz';
        else torchAttach = 'floor';
      } else if (
        activeItem.id === BlockId.RedstoneDust ||
        activeItem.id === BlockId.Lever ||
        activeItem.id === BlockId.PressurePlate ||
        activeItem.id === BlockId.WhiteCarpet ||
        activeItem.id === BlockId.RedCarpet ||
        activeItem.id === BlockId.BlackCarpet ||
        activeItem.id === BlockId.GreenCarpet
      ) {
        if (!this.world.isSolidInt(ax, ay - 1, az)) return false;
      } else if (def.solid && blockIntersectsAnyEntity(ax, ay, az, entityBoxes)) {
        return false;
      }

      if (activeItem.id === BlockId.OakStairs || activeItem.id === BlockId.StoneStairs) {
        // Compute exact vertical ray hit to support upside-down stairs on ceilings or upper block halves
        computeLookDirection(this.player.yaw, this.player.pitch, _dir);
        const hitY = this.camWorldY + _dir.y * this.rayHitScratch.distance;
        const localHitY = hitY - this.rayHitScratch.block[1];
        const upsideDown = ny === -1 || (ny === 0 && localHitY >= 0.5);
        this.world.setBlockState(ax, ay, az, lookFacing | (upsideDown ? 4 : 0));
      } else if (activeItem.id === BlockId.Furnace) {
        this.world.setBlockState(ax, ay, az, frontTowardPlayer);
      } else if (activeItem.id === BlockId.Water) {
        this.world.blockStates.delete(blockKey(ax, ay, az));
      }
      placedOk = this.world.setBlock(ax, ay, az, activeItem.id, true, torchAttach);
    }

    if (!placedOk) {
      return false;
    }

    // Gently push the player out horizontally if a new block edge overlaps their hitbox
    resolveBlockPlayerOverlap(this.world, this.player);

    this.audio.playPlace(def.soundGroup);
    if (this.multiplayerActive) {
      this.callbacks.onLocalSound?.({
        kind: 'place',
        group: def.soundGroup,
        x: ax + 0.5,
        y: ay + 0.5,
        z: az + 0.5,
      });
    }
    this.recoilProgress = 1.0;

    if (this.gameMode === 'survival') {
      this.inventory = consumeItemFromSlot(this.inventory, this.activeSlot, 1);
      this.callbacks.onInventoryChange(this.inventory, this.activeSlot);
      this.updateHeldItemVisual();
    }

    if (def.gravity) {
      this.checkGravityColumn(ax, ay, az);
    }

    this.world.enqueueWaterAround(ax, ay, az);

    if (
      activeItem.id === BlockId.RedstoneDust ||
      activeItem.id === BlockId.Lever ||
      activeItem.id === BlockId.PressurePlate ||
      activeItem.id === BlockId.RedstoneLamp ||
      activeItem.id === BlockId.TNT
    ) {
      this.updateRedstoneNetwork();
    }

    this.stats.blocksPlaced += 1;

    if (activeItem.id === BlockId.Torch) {
      // Zero-lag torch placement: instant instanced mesh + always-compiled PointLight pool (0 dropped frames),
      // while chunk vertex lighting coalesces cleanly via 180ms debounce queue.
      this.torchesDirty = true;
      this.rebuildTorchInstances();
      this.deferTorchLightRebuild(ax, az);
    } else if (activeItem.id === BlockId.Lantern) {
      this.prioritizeEditedChunkAt(ax, az);
      this.deferTorchLightRebuild(ax, az);
    } else {
      this.prioritizeEditedChunkAt(ax, az);
    }
    this.invalidateRaycastCache();
    this.hudDirty = true;
    return true;
  }

  private resetAllInputs(): void {
    this.keysHeld.clear();
    this.jumpQueued = false;
    this.leftMouseHeld = false;
    this.rightMouseHeld = false;
    this.touchUseHeld = false;
    this.bowCharge = 0;
    this.isBlocking = false;
    this.eatingProgress = 0;
    this.eatChewTimer = 0;
    this.handBowStringMesh.position.z = 0.13;
    this.dragLooking = false;
    this.doubleTapSprinting = false;
    this.sprintToggled = false;
    this.touchSprintLatched = false;
    this.touchMoveX = 0;
    this.touchMoveZ = 0;
    this.touchJumpHeld = false;
    this.touchMining = false;
    this.touchShieldHeld = false;
    this.touchSneak = false;
    this.playerInput.forward = false;
    this.playerInput.backward = false;
    this.playerInput.left = false;
    this.playerInput.right = false;
    this.playerInput.jumpHeld = false;
    this.playerInput.jumpJustPressed = false;
    this.playerInput.sneakHeld = false;
    this.playerInput.sprintHeld = false;
    this.playerInput.autoJump = false;
    this.player.sprinting = false;
    this.player.sneaking = false;
    this.resetMining();
  }

  // Public Mobile Touch Control API (zero allocations per event)
  setTouchMove(x: number, z: number): void {
    this.touchMoveX = x;
    this.touchMoveZ = z;
    if (z > 0.88) {
      this.touchSprintLatched = true;
    } else if (z <= 0.25) {
      this.touchSprintLatched = false;
    }
  }

  setTouchSneak(enabled: boolean): void {
    this.touchSneak = enabled;
    this.hudDirty = true;
  }

  toggleTouchSneak(): void {
    this.touchSneak = !this.touchSneak;
    this.hudDirty = true;
  }

  setTouchJump(held: boolean): void {
    if (held && !this.touchJumpHeld) {
      this.audio.unlock();
      const now = performance.now();
      if (this.gameMode === 'creative' && now - this.lastTouchJumpTap < 280) {
        this.toggleFlying();
        this.lastTouchJumpTap = 0;
      } else {
        this.lastTouchJumpTap = now;
        this.jumpQueued = true;
      }
    }
    this.touchJumpHeld = held;
  }

  applyTouchLook(dx: number, dy: number): void {
    if (this.mode !== 'playing' || this.openContainer !== null) return;
    const sens = 0.0046 * this.settings.mouseSensitivity;
    applyClampedMouseLook(this.player.yaw, this.player.pitch, dx, dy, sens, _lookScratch);
    this.player.yaw = _lookScratch.yaw;
    this.player.pitch = _lookScratch.pitch;
  }

  setTouchMining(active: boolean): void {
    if (active && !this.touchMining && this.mode === 'playing' && this.openContainer === null) {
      this.audio.unlock();
      if (this.tryAttackTargetedMob()) {
        this.touchMining = false;
        return;
      }
    }
    this.touchMining = active;
  }

  triggerTouchInteract(): void {
    if (this.mode !== 'playing' || this.openContainer !== null) return;
    this.audio.unlock();
    this.interactOrPlace(true);
  }

  setTouchUse(held: boolean): void {
    if (held && !this.touchUseHeld && this.mode === 'playing' && this.openContainer === null) {
      this.audio.unlock();
      const handled = this.interactOrPlace(false);
      if (handled) {
        this.touchUseHeld = false;
        return;
      }
    }
    if (!held && this.touchUseHeld && this.bowCharge >= 0.15) {
      const slot = this.inventory[this.activeSlot];
      if (slot?.id === BlockId.Bow) {
        this.firePlayerBow(this.bowCharge);
        this.bowCharge = 0;
        this.handBowStringMesh.position.z = 0.13;
      }
    }
    this.touchUseHeld = held;
  }

  setTouchShield(held: boolean): void {
    this.touchShieldHeld = held;
    this.hudDirty = true;
  }

  async toggleFullscreen(): Promise<void> {
    if (document.fullscreenElement) {
      await exitGameFullscreen();
      this.isFullscreen = false;
      this.callbacks.onToast('Exited fullscreen');
    } else {
      const res = await enterGameFullscreen();
      this.isFullscreen = res.fullscreen;
      if (res.fullscreen) {
        this.callbacks.onToast(
          res.keyboardLocked
            ? 'Fullscreen enabled (System keys locked)'
            : 'Fullscreen enabled',
        );
      } else {
        this.callbacks.onToast('Fullscreen unavailable in this window');
      }
    }
    this.hudDirty = true;
  }

  registerContainerFlushHook(fn: (() => void) | null): void {
    this.containerFlushHook = fn;
  }

  requestSafeCloseContainer(): void {
    if (this.openContainer === null) return;
    const hook = this.containerFlushHook;
    this.containerFlushHook = null;
    if (hook) {
      hook();
    }
    this.setOpenContainer(null);
  }

  private triggerPlayerDeath(): void {
    if (this.gameMode === 'survival') {
      let changed = false;
      for (let i = 0; i < this.inventory.length; i++) {
        const slot = this.inventory[i];
        if (slot && slot.count > 0) {
          this.spawnDroppedItem(
            slot.id,
            slot.count,
            this.player.x,
            this.player.y + 0.9,
            this.player.z,
            (Math.random() - 0.5) * 4.5,
            2.8 + Math.random() * 1.8,
            (Math.random() - 0.5) * 4.5,
            0.55,
          );
          this.inventory[i] = null;
          changed = true;
        }
      }
      if (changed) {
        this.callbacks.onInventoryChange([...this.inventory], this.activeSlot);
        this.updateHeldItemVisual();
      }
      let eqChanged = false;
      for (let a = 0; a < this.armorSlots.length; a++) {
        const piece = this.armorSlots[a];
        if (piece && piece.count > 0) {
          this.spawnDroppedItem(
            piece.id,
            piece.count,
            this.player.x,
            this.player.y + 0.9,
            this.player.z,
            (Math.random() - 0.5) * 4.5,
            2.8 + Math.random() * 1.8,
            (Math.random() - 0.5) * 4.5,
            0.55,
          );
          this.armorSlots[a] = null;
          eqChanged = true;
        }
      }
      if (this.offhandSlot && this.offhandSlot.count > 0) {
        this.spawnDroppedItem(
          this.offhandSlot.id,
          this.offhandSlot.count,
          this.player.x,
          this.player.y + 0.9,
          this.player.z,
          (Math.random() - 0.5) * 4.5,
          2.8 + Math.random() * 1.8,
          (Math.random() - 0.5) * 4.5,
          0.55,
        );
        this.offhandSlot = null;
        eqChanged = true;
      }
      if (eqChanged) {
        this.updateOffhandItemVisual();
        this.callbacks.onEquipmentChange?.(
          this.armorSlots.map((s) => (s ? { ...s } : null)),
          null,
        );
      }
    }
    this.player.dead = true;
    this.player.health = 0;
    this.requestSafeCloseContainer();
    this.applyPlayerCamera(0);
    this.setMode('gameover');
    this.callbacks.onModeRequest('gameover');
    this.hudDirty = true;
  }

  setMode(nextMode: GameModeState): void {
    if (nextMode !== 'playing' && this.openContainer !== null) {
      this.requestSafeCloseContainer();
    }
    this.mode = nextMode;
    this.resetAllInputs();

    if (nextMode !== 'playing') {
      if (document.pointerLockElement === this.renderer.domElement) {
        this.exitPointerLockSafely();
      }
      this.audio.setRainActive(false);
      this.handGroup.visible = false;
      this.offhandGroup.visible = false;
      this.selectionBox.visible = false;
      this.openContainer = null;
      this.openChestCoords = null;
      this.openChestPartnerCoords = null;
    } else {
      this.openContainer = null;
      this.handGroup.visible = true;
      this.updateOffhandItemVisual();
      this.applyPlayerCamera(0);
      this.invalidateRaycastCache();
    }
    this.hudDirty = true;
  }

  setOpenContainer(container: OpenContainerState): void {
    const prevContainer = this.openContainer;
    const wasOpen = prevContainer !== null;
    if (wasOpen && prevContainer !== container && this.containerFlushHook) {
      const hook = this.containerFlushHook;
      this.containerFlushHook = null;
      hook();
    }
    this.openContainer = container;
    this.resetAllInputs();
    if (prevContainer?.type === 'chest' && container === null) {
      this.audio.playChestClose();
    }
    if (container?.type === 'chest') {
      this.openChestCoords = [...container.pos];
      const partner = this.world.getDoubleChestPartner(container.pos[0], container.pos[1], container.pos[2]);
      this.openChestPartnerCoords = partner ? [...partner] : null;
    } else {
      this.openChestCoords = null;
      this.openChestPartnerCoords = null;
    }
    if (container) {
      if (document.pointerLockElement === this.renderer.domElement) {
        this.exitPointerLockSafely();
      }
      if (container.type === 'inventory') {
        this.unlockAdvancement('taking_inventory');
      }
    } else if (wasOpen && this.mode === 'playing') {
      // Auto-reacquire Pointer Lock smoothly when closing any modal/HUD
      this.requestPointerLock();
    }
    this.callbacks.onContainerChange(container);
    if (container?.type === 'furnace') {
      const [fx, fy, fz] = container.pos;
      const st = this.world.getFurnaceState(fx, fy, fz);
      this.callbacks.onFurnaceUpdate?.([fx, fy, fz], {
        input: st.input ? { ...st.input } : null,
        fuel: st.fuel ? { ...st.fuel } : null,
        output: st.output ? { ...st.output } : null,
        burnTime: st.burnTime,
        burnDuration: st.burnDuration,
        smeltProgress: st.smeltProgress,
      });
    }
    this.invalidateRaycastCache();
    this.hudDirty = true;
  }

  updateFurnaceAt(pos: [number, number, number], nextState: FurnaceState): void {
    this.world.setFurnaceState(pos[0], pos[1], pos[2], nextState);
    this.callbacks.onFurnaceUpdate?.(pos, {
      input: nextState.input ? { ...nextState.input } : null,
      fuel: nextState.fuel ? { ...nextState.fuel } : null,
      output: nextState.output ? { ...nextState.output } : null,
      burnTime: nextState.burnTime,
      burnDuration: nextState.burnDuration,
      smeltProgress: nextState.smeltProgress,
    });
  }

  selectSlot(index: number): void {
    const clamped = ((index % 9) + 9) % 9;
    if (clamped === this.activeSlot) return;
    this.activeSlot = clamped;
    this.bowCharge = 0;
    this.isBlocking = false;
    this.eatingProgress = 0;
    this.eatChewTimer = 0;
    this.handBowStringMesh.position.z = 0.13;
    this.updateHeldItemVisual();
    this.audio.playSlotClick();
    this.callbacks.onInventoryChange([...this.inventory], this.activeSlot);
  }

  setInventory(nextInventory: Array<InventorySlot | null>): void {
    this.inventory = nextInventory.map((s) => (s ? { ...s } : null));
    this.updateHeldItemVisual();
    this.callbacks.onInventoryChange([...this.inventory], this.activeSlot);
  }

  setArmorAndOffhand(
    nextArmor: Array<InventorySlot | null>,
    nextOffhand: InventorySlot | null,
  ): void {
    const normalized = createEmptyArmorSlots();
    for (let i = 0; i < 4; i++) {
      const piece = nextArmor[i];
      normalized[i] = piece ? { ...piece } : null;
    }
    this.armorSlots = normalized;
    this.offhandSlot = nextOffhand ? { ...nextOffhand } : null;
    this.updateOffhandItemVisual();
    this.callbacks.onEquipmentChange?.(
      this.armorSlots.map((s) => (s ? { ...s } : null)),
      this.offhandSlot ? { ...this.offhandSlot } : null,
    );
    this.hudDirty = true;
    this.pushHudSnapshot(performance.now());
  }

  notifyItemCrafted(craftedId?: BlockId): void {
    this.stats.itemsCrafted += 1;
    this.unlockAdvancement('benchmarking');
    if (
      craftedId === BlockId.WoodPickaxe ||
      craftedId === BlockId.StonePickaxe ||
      craftedId === BlockId.IronPickaxe
    ) {
      this.unlockAdvancement('time_to_mine');
    }
    this.audio.playPickup();
    this.hudDirty = true;
  }

  respawnPlayer(): void {
    if (this.dimension !== 'overworld') {
      this.switchDimension('overworld', 'command');
    }
    const fresh = createInitialPlayerState(this.world);
    if (this.respawnPos) {
      this.player.x = this.respawnPos[0];
      this.player.y = this.respawnPos[1];
      this.player.z = this.respawnPos[2];
    } else {
      this.player.x = fresh.x;
      this.player.y = fresh.y;
      this.player.z = fresh.z;
    }
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.vz = 0;
    this.player.yaw = fresh.yaw;
    this.player.pitch = fresh.pitch;
    this.player.health = MAX_HEALTH;
    this.player.hunger = MAX_HUNGER;
    this.player.hurtFlash = 0;
    this.player.dead = false;
    this.player.suffocating = false;
    this.player.suffocationTimer = 0;
    this.player.fallStartY = null;
    this.setMode('playing');
    this.callbacks.onModeRequest('playing');
    this.hudDirty = true;
  }

  toggleFlying(): void {
    if (this.gameMode !== 'creative') {
      this.callbacks.onToast('Flight is available in Creative mode');
      return;
    }
    this.player.flying = !this.player.flying;
    this.player.vy = 0;
    this.audio.playSlotClick();
    this.callbacks.onToast(this.player.flying ? 'Flight enabled' : 'Flight disabled');
    this.hudDirty = true;
  }

  advanceTimeOfDay(): void {
    const presets = [0.22, 0.34, 0.49, 0.75];
    const next = presets.find((p) => p > this.timeOfDay + 0.04) ?? presets[0];
    this.timeOfDay = next;
    this.updateSkyAndLighting(0);
    this.audio.playSlotClick();
    const label = next < 0.28 ? 'Morning' : next < 0.44 ? 'Midday' : next < 0.6 ? 'Sunset' : 'Night';
    this.callbacks.onToast(`Time set to ${label}`);
    this.hudDirty = true;
  }

  getDifficulty(): Difficulty {
    return this.difficulty;
  }

  setDifficulty(next: Difficulty, silent = false): void {
    const normalized = normalizeDifficulty(next);
    this.difficulty = normalized;
    if (normalized === 'peaceful') {
      if (!this.multiplayerActive) {
        despawnHostileMobs(this.mobPool);
        this.mobVisuals.syncAll(this.mobPool, 0);
      }
      this.player.hunger = MAX_HUNGER;
    }
    if (!silent) {
      this.callbacks.onToast(`Difficulty set to ${getDifficultyLabel(normalized)}`);
    }
    this.hudDirty = true;
    this.pushHudSnapshot(performance.now());
  }

  updateSettings(partial: Partial<EngineSettings>): void {
    const prevRenderDist = this.settings.renderDistance;
    const prevRenderRes = this.settings.renderResolution;
    const prevShadows = this.settings.shadowsEnabled;
    const prevQuality = this.settings.graphicsQuality;
    const prevDiff = this.settings.difficulty;
    this.settings = sanitizeSettings(
      { ...this.settings, ...partial },
      this.isMobileDevice ? 6 : 12,
    );
    if (partial.difficulty !== undefined && this.settings.difficulty !== prevDiff && !this.multiplayerActive) {
      this.setDifficulty(this.settings.difficulty, true);
    }
    this.audio.setVolume(this.settings.volume);
    this.audio.setMusicVolume(this.settings.musicVolume);
    this.audio.setMuted(this.settings.muted);
    if (Math.abs(this.viewmodelCamera.fov - this.settings.fov) > 0.01) {
      this.viewmodelCamera.fov = this.settings.fov;
      this.viewmodelCamera.updateProjectionMatrix();
    }

    if (partial.renderResolution !== undefined && this.settings.renderResolution !== prevRenderRes) {
      this.applyRendererResolution();
    }

    const shadowsActive =
      !this.isSoftwareGl && this.settings.graphicsQuality === 'fancy' && this.settings.shadowsEnabled;
    if (
      partial.shadowsEnabled !== undefined && partial.shadowsEnabled !== prevShadows ||
      partial.graphicsQuality !== undefined && partial.graphicsQuality !== prevQuality
    ) {
      this.renderer.shadowMap.enabled = shadowsActive;
      this.sunLight.castShadow = shadowsActive;
      this.cloudsMesh.visible = true;
      const nextAlphaTest = this.settings.graphicsQuality === 'fancy' ? 0.5 : 0;
      if (this.opaqueMat.alphaTest !== nextAlphaTest) {
        this.opaqueMat.alphaTest = nextAlphaTest;
        this.opaqueMat.needsUpdate = true;
      }
      for (const entry of this.chunkMeshes.values()) {
        if (entry.opaqueMesh) {
          entry.opaqueMesh.castShadow = shadowsActive;
          entry.opaqueMesh.receiveShadow = shadowsActive;
        }
      }
    }

    if (partial.renderDistance !== undefined && partial.renderDistance !== prevRenderDist) {
      this.updateFogRange();
      // Let time-sliced ChunkWorkQueue stream/evict smoothly with zero frame hitch!
      const pCx = worldToChunkCoord(this.player.x);
      const pCz = worldToChunkCoord(this.player.z);
      this.chunkQueue.updateFocus(pCx, pCz, this.settings.renderDistance, (cx, cz) =>
        this.world.hasChunk(cx, cz),
      );
    }
  }

  startNewWorld(opts: {
    id: string;
    name: string;
    seed: string;
    gameMode: GameMode;
    worldType?: WorldType;
    difficulty?: Difficulty;
  }): void {
    const normalizedSeed = opts.seed.trim() || 'meadow-valley-42';
    const worldType = normalizeWorldType(opts.worldType);
    this.worldId = opts.id;
    this.worldName = opts.name.trim() || 'New World';
    this.gameMode = opts.gameMode;
    this.difficulty = normalizeDifficulty(opts.difficulty ?? this.settings.difficulty);
    this.inventory = createStarterInventory(opts.gameMode);
    this.armorSlots = createEmptyArmorSlots();
    this.offhandSlot = null;
    this.activeSlot = 0;
    this.timeOfDay = 0.28;
    this.stats = createInitialStats();
    this.advancements = new Set<string>();

    // Fast path: reuse already-built live title preview chunks if seed, type & state match cleanly
    if (
      this.chunkMeshes.size > 0 &&
      this.world.seed === normalizedSeed &&
      this.world.worldType === worldType &&
      this.world.modifications.size === 0
    ) {
      this.player = createInitialPlayerState(this.world);
      if (this.difficulty === 'peaceful') {
        despawnHostileMobs(this.mobPool);
        this.mobVisuals.syncAll(this.mobPool, 0);
      }
      this.updateHeldItemVisual();
      this.callbacks.onInventoryChange([...this.inventory], this.activeSlot);
      this.callbacks.onEquipmentChange?.(
        this.armorSlots.map((s) => (s ? { ...s } : null)),
        null,
      );
      this.invalidateRaycastCache();
      this.hudDirty = true;
      return;
    }

    this.world = new VoxelWorld(normalizedSeed, worldType);
    this.bindWorldDeltaEmitter();
    this.player = createInitialPlayerState(this.world);
    this.updateHeldItemVisual();
    this.rebuildInitialWorld();
    this.callbacks.onInventoryChange([...this.inventory], this.activeSlot);
    this.callbacks.onEquipmentChange?.(
      this.armorSlots.map((s) => (s ? { ...s } : null)),
      null,
    );
    this.hudDirty = true;
  }

  async startNewWorldAsync(
    opts: {
      id: string;
      name: string;
      seed: string;
      gameMode: GameMode;
      worldType?: WorldType;
      difficulty?: Difficulty;
    },
    onProgress?: (progress: number, label: string) => void,
  ): Promise<boolean> {
    const normalizedSeed = opts.seed.trim() || 'meadow-valley-42';
    const worldType = normalizeWorldType(opts.worldType);
    this.worldId = opts.id;
    this.worldName = opts.name.trim() || 'New World';
    this.gameMode = opts.gameMode;
    this.difficulty = normalizeDifficulty(opts.difficulty ?? this.settings.difficulty);
    this.inventory = createStarterInventory(opts.gameMode);
    this.armorSlots = createEmptyArmorSlots();
    this.offhandSlot = null;
    this.activeSlot = 0;
    this.timeOfDay = 0.28;
    this.stats = createInitialStats();
    this.advancements = new Set<string>();

    // Reset multi-dimension state cleanly for a new world
    this.dimension = 'overworld';
    this.overworldReturnPos = null;
    this.netherPortalPos = null;
    this.portalWarpTimer = 0;
    this.portalCooldown = 0;
    this.dragonDefeated = false;
    this.dragonState = createEnderDragonState(true);
    this.dragonState.defeated = false;
    this.dragonRig.root.visible = false;
    this.destroyedCrystalIndices.clear();
    this.endCrystals = createInitialEndCrystals();
    this.endCrystalPool.hideAll();
    this.dragonBreathClouds.length = 0;
    this.dragonBreathPool.hideAll();
    this.thrownOrbPool.clear();
    this.xpOrbs.clear();

    // Fast path: reuse already-built live preview chunks with zero teardown or freeze
    if (
      this.chunkMeshes.size > 0 &&
      this.world.dimension === 'overworld' &&
      this.world.seed === normalizedSeed &&
      this.world.worldType === worldType &&
      this.world.modifications.size === 0
    ) {
      this.dimensionWorlds = { overworld: this.world };
      this.player = createInitialPlayerState(this.world);
      if (this.difficulty === 'peaceful') {
        despawnHostileMobs(this.mobPool);
        this.mobVisuals.syncAll(this.mobPool, 0);
      }
      this.updateHeldItemVisual();
      this.callbacks.onInventoryChange([...this.inventory], this.activeSlot);
      this.callbacks.onEquipmentChange?.(
        this.armorSlots.map((s) => (s ? { ...s } : null)),
        null,
      );
      this.invalidateRaycastCache();
      this.hudDirty = true;
      onProgress?.(100, 'Ready!');
      return true;
    }

    this.world = new VoxelWorld(normalizedSeed, worldType, 'overworld');
    this.dimensionWorlds = { overworld: this.world };
    this.bindWorldDeltaEmitter();
    this.player = createInitialPlayerState(this.world);
    this.updateHeldItemVisual();
    const ok = await this.rebuildInitialWorldAsync(onProgress);
    if (!ok) return false;
    this.callbacks.onInventoryChange([...this.inventory], this.activeSlot);
    this.callbacks.onEquipmentChange?.(
      this.armorSlots.map((s) => (s ? { ...s } : null)),
      null,
    );
    this.hudDirty = true;
    return true;
  }

  loadSavedRecord(record: SavedWorldRecord): void {
    const worldType = normalizeWorldType(record.worldType);
    this.worldId = record.id;
    this.worldName = record.name;
    this.gameMode = record.gameMode;
    this.difficulty = normalizeDifficulty(record.difficulty ?? this.settings.difficulty);
    this.world = new VoxelWorld(record.seed, worldType);
    this.bindWorldDeltaEmitter();
    this.world.importWorldDeltas(
      record.modifications,
      record.torchMeta,
      record.chests,
      record.furnaces,
      record.leverStates,
      record.blockStates,
    );
    this.player = createInitialPlayerState(this.world);
    this.player.x = record.player.x;
    this.player.y = record.player.y;
    this.player.z = record.player.z;
    this.player.yaw = record.player.yaw;
    this.player.pitch = record.player.pitch;
    this.player.flying = record.gameMode === 'creative' ? record.player.flying : false;
    this.player.health = record.player.health ?? MAX_HEALTH;
    this.player.hunger = record.player.hunger ?? MAX_HUNGER;
    this.timeOfDay = record.timeOfDay ?? 0.28;
    this.inventory =
      Array.isArray(record.inventory) && record.inventory.length === 36
        ? record.inventory.map((s) => (s ? { ...s } : null))
        : createStarterInventory(record.gameMode);
    this.armorSlots =
      Array.isArray(record.armor) && record.armor.length === 4
        ? record.armor.map((s) => (s ? { ...s } : null))
        : createEmptyArmorSlots();
    this.offhandSlot = record.offhand ? { ...record.offhand } : null;
    this.activeSlot = Math.max(0, Math.min(8, record.activeSlot ?? 0));
    this.stats = record.stats ? { ...createInitialStats(), ...record.stats } : createInitialStats();
    this.advancements = new Set(record.advancements ?? []);
    this.updateHeldItemVisual();
    this.rebuildInitialWorld();
    this.callbacks.onInventoryChange([...this.inventory], this.activeSlot);
    this.callbacks.onEquipmentChange?.(
      this.armorSlots.map((s) => (s ? { ...s } : null)),
      this.offhandSlot ? { ...this.offhandSlot } : null,
    );
    this.hudDirty = true;
  }

  async loadSavedRecordAsync(
    record: SavedWorldRecord,
    onProgress?: (progress: number, label: string) => void,
  ): Promise<boolean> {
    const worldType = normalizeWorldType(record.worldType);
    const alreadyLoadedSameWorld =
      this.chunkMeshes.size > 0 &&
      this.worldId === record.id &&
      this.world.seed === record.seed &&
      this.world.worldType === worldType &&
      this.world.modifications.size === record.modifications.length;

    this.worldId = record.id;
    this.worldName = record.name;
    this.gameMode = record.gameMode;
    this.difficulty = normalizeDifficulty(record.difficulty ?? this.settings.difficulty);
    this.timeOfDay = record.timeOfDay ?? 0.28;
    this.inventory =
      Array.isArray(record.inventory) && record.inventory.length === 36
        ? record.inventory.map((s) => (s ? { ...s } : null))
        : createStarterInventory(record.gameMode);
    this.armorSlots =
      Array.isArray(record.armor) && record.armor.length === 4
        ? record.armor.map((s) => (s ? { ...s } : null))
        : createEmptyArmorSlots();
    this.offhandSlot = record.offhand ? { ...record.offhand } : null;
    this.activeSlot = Math.max(0, Math.min(8, record.activeSlot ?? 0));
    this.stats = record.stats ? { ...createInitialStats(), ...record.stats } : createInitialStats();
    this.advancements = new Set(record.advancements ?? []);

    if (alreadyLoadedSameWorld) {
      this.player.x = record.player.x;
      this.player.y = record.player.y;
      this.player.z = record.player.z;
      this.player.yaw = record.player.yaw;
      this.player.pitch = record.player.pitch;
      this.player.flying = record.gameMode === 'creative' ? record.player.flying : false;
      this.player.health = record.player.health ?? MAX_HEALTH;
      this.player.hunger = record.player.hunger ?? MAX_HUNGER;
      this.updateHeldItemVisual();
      this.callbacks.onInventoryChange([...this.inventory], this.activeSlot);
      this.callbacks.onEquipmentChange?.(
        this.armorSlots.map((s) => (s ? { ...s } : null)),
        this.offhandSlot ? { ...this.offhandSlot } : null,
      );
      this.invalidateRaycastCache();
      this.hudDirty = true;
      onProgress?.(100, 'Ready!');
      return true;
    }

    const savedDim: DimensionId = record.dimension ?? 'overworld';
    const overworld = new VoxelWorld(record.seed, worldType, 'overworld');
    overworld.importWorldDeltas(
      record.modifications,
      record.torchMeta,
      record.chests,
      record.furnaces,
      record.leverStates,
      record.blockStates,
    );
    this.dimensionWorlds = { overworld };
    if (record.dimensionWorlds?.nether) {
      const nw = new VoxelWorld(record.seed, worldType, 'nether');
      nw.importWorldDeltas(
        record.dimensionWorlds.nether.modifications,
        record.dimensionWorlds.nether.torchMeta,
        undefined,
        undefined,
        undefined,
        record.dimensionWorlds.nether.blockStates,
      );
      this.dimensionWorlds.nether = nw;
    }
    if (record.dimensionWorlds?.end) {
      const ew = new VoxelWorld(record.seed, worldType, 'end');
      ew.importWorldDeltas(
        record.dimensionWorlds.end.modifications,
        record.dimensionWorlds.end.torchMeta,
        undefined,
        undefined,
        undefined,
        record.dimensionWorlds.end.blockStates,
      );
      this.dimensionWorlds.end = ew;
    }
    this.dimension = savedDim;
    this.overworldReturnPos = record.overworldReturnPos ? { ...record.overworldReturnPos } : null;
    this.netherPortalPos = record.netherPortalPos ? { ...record.netherPortalPos } : null;
    this.dragonDefeated = Boolean(record.dragonDefeated);
    this.portalWarpTimer = 0;
    this.portalCooldown = 1.5;
    this.xpOrbs.clear();

    if (savedDim !== 'overworld' && !this.dimensionWorlds[savedDim]) {
      this.dimensionWorlds[savedDim] = new VoxelWorld(record.seed, worldType, savedDim);
    }
    this.world = this.dimensionWorlds[savedDim] ?? overworld;
    this.bindWorldDeltaEmitter();
    this.player = createInitialPlayerState(this.world);
    this.player.x = record.player.x;
    this.player.y = record.player.y;
    this.player.z = record.player.z;
    this.player.yaw = record.player.yaw;
    this.player.pitch = record.player.pitch;
    this.player.flying = record.gameMode === 'creative' ? record.player.flying : false;
    this.player.health = record.player.health ?? MAX_HEALTH;
    this.player.hunger = record.player.hunger ?? MAX_HUNGER;
    this.player.xpLevel = record.xpLevel ?? 0;
    this.player.xpProgress = record.xpProgress ?? 0;
    this.player.xpTotal = record.xpTotal ?? 0;
    this.dragonState = createEnderDragonState(savedDim !== 'end' || this.dragonDefeated);
    this.dragonState.defeated = this.dragonDefeated;
    this.dragonRig.root.visible = savedDim === 'end' && this.dragonState.alive;
    this.destroyedCrystalIndices.clear();
    this.endCrystals = createInitialEndCrystals();
    this.dragonBreathClouds.length = 0;
    this.dragonBreathPool.hideAll();
    this.thrownOrbPool.clear();
    if (savedDim === 'end') {
      this.endCrystalPool.sync(this.endCrystals, this.dragonState.alive ? this.dragonState : null, 0);
    } else {
      this.endCrystalPool.hideAll();
    }
    this.updateHeldItemVisual();
    const ok = await this.rebuildInitialWorldAsync(onProgress);
    if (!ok) return false;
    this.updateSkyAndLighting(0);
    this.callbacks.onInventoryChange([...this.inventory], this.activeSlot);
    this.callbacks.onEquipmentChange?.(
      this.armorSlots.map((s) => (s ? { ...s } : null)),
      this.offhandSlot ? { ...this.offhandSlot } : null,
    );
    this.hudDirty = true;
    return true;
  }

  private bindWorldDeltaEmitter(): void {
    this.world.onDeltaEmit = (x, y, z, id, state, torchAttach) => {
      if (!this.multiplayerActive) return;
      const key = `${x},${y},${z}`;
      const existingIdx = this.pendingNetEditIndex.get(key);
      const edit: MpBlockEdit = { x, y, z, id, state, torchAttach };
      if (existingIdx !== undefined) {
        this.pendingNetEdits[existingIdx] = edit;
      } else {
        this.pendingNetEditIndex.set(key, this.pendingNetEdits.length);
        this.pendingNetEdits.push(edit);
      }
    };
  }

  private flushPendingNetEdits(): void {
    if (this.pendingNetEdits.length === 0) return;
    const batch = this.pendingNetEdits.splice(0, this.pendingNetEdits.length);
    this.pendingNetEditIndex.clear();
    if (this.multiplayerActive) {
      this.callbacks.onLocalBlockEdits?.(batch);
    }
  }

  setMultiplayerActive(active: boolean): void {
    this.multiplayerActive = active;
    this.pendingNetEdits.length = 0;
    this.pendingNetEditIndex.clear();
    if (!active) {
      this.remotePlayers.clear();
      this.targetRemotePlayer = null;
      this.serverTargetTimeTicks = null;
      this.weather = 'clear';
      this.audio.setRainActive(false);
    }
  }

  setChatOpen(open: boolean): void {
    const wasOpen = this.chatOpen;
    this.chatOpen = open;
    if (open) {
      this.resetAllInputs();
      if (document.pointerLockElement === this.renderer.domElement) {
        this.exitPointerLockSafely();
      }
    } else if (wasOpen && this.mode === 'playing' && this.openContainer === null) {
      this.requestPointerLock();
    }
  }

  async joinMultiplayerRoomAsync(
    opts: {
      roomId: string;
      roomName: string;
      seed: string;
      worldType?: WorldType;
      gameMode: GameMode;
      difficulty?: Difficulty;
      localPlayerId?: string;
      worldTime?: number;
      weather?: MpWeatherKind;
      mobs?: MpMobTuple[];
      inventory?: Array<InventorySlot | null>;
      armor?: Array<InventorySlot | null>;
      offhand?: InventorySlot | null;
      deltas: Array<[string, number, number?, string?]>;
      peers: RemotePlayerSnapshot[];
    },
    onProgress?: (progress: number, label: string) => void,
  ): Promise<boolean> {
    this.setMultiplayerActive(true);
    this.localPlayerId = opts.localPlayerId ?? 'local';
    this.worldId = `mp-${opts.roomId}`;
    this.worldName = opts.roomName;
    this.gameMode = opts.gameMode;
    this.difficulty = normalizeDifficulty(opts.difficulty ?? 'normal');
    this.inventory =
      Array.isArray(opts.inventory) && opts.inventory.length === 36
        ? opts.inventory.map((s) => (s ? { ...s } : null))
        : createStarterInventory(opts.gameMode);
    this.armorSlots =
      Array.isArray(opts.armor) && opts.armor.length === 4
        ? opts.armor.map((s) => (s ? { ...s } : null))
        : createEmptyArmorSlots();
    this.offhandSlot = opts.offhand ? { ...opts.offhand } : null;
    this.activeSlot = 0;
    this.weather = opts.weather ?? 'clear';
    this.rainBlend = this.weather === 'rain' ? 1 : 0;
    if (typeof opts.worldTime === 'number') {
      this.serverTargetTimeTicks = opts.worldTime;
      this.timeOfDay = (((opts.worldTime % 24000) + 24000) % 24000) / 24000;
    } else {
      this.serverTargetTimeTicks = null;
      this.timeOfDay = 0.28;
    }
    this.stats = createInitialStats();
    this.advancements = new Set<string>();

    const mods: Array<[string, BlockId]> = [];
    const torchMeta: Array<[string, TorchAttach]> = [];
    const blockStates: Array<[string, number]> = [];
    for (const entry of opts.deltas) {
      const [key, id, state, torchAttach] = entry;
      mods.push([key, id as BlockId]);
      if (state !== undefined) {
        blockStates.push([key, state]);
      }
      if (torchAttach) {
        torchMeta.push([key, torchAttach as TorchAttach]);
      }
    }

    const worldType = normalizeWorldType(opts.worldType);
    this.dimension = 'overworld';
    this.overworldReturnPos = null;
    this.netherPortalPos = null;
    this.portalWarpTimer = 0;
    this.portalCooldown = 0;
    this.dragonDefeated = false;
    this.dragonState = createEnderDragonState(true);
    this.dragonState.defeated = false;
    this.dragonRig.root.visible = false;
    this.destroyedCrystalIndices.clear();
    this.endCrystals = createInitialEndCrystals();
    this.endCrystalPool.hideAll();
    this.dragonBreathClouds.length = 0;
    this.dragonBreathPool.hideAll();
    this.thrownOrbPool.clear();
    this.xpOrbs.clear();
    this.world = new VoxelWorld(opts.seed.trim() || 'meadow-valley-42', worldType, 'overworld');
    this.dimensionWorlds = { overworld: this.world };
    this.bindWorldDeltaEmitter();
    this.world.suppressDeltaEmit = true;
    try {
      this.world.importWorldDeltas(mods, torchMeta, undefined, undefined, undefined, blockStates);
    } finally {
      this.world.suppressDeltaEmit = false;
    }

    this.player = createInitialPlayerState(this.world);
    this.updateHeldItemVisual();
    this.remotePlayers.clear();
    for (const peer of opts.peers) {
      this.remotePlayers.upsertPlayer(peer);
    }

    const ok = await this.rebuildInitialWorldAsync(onProgress);
    if (!ok) return false;
    if (opts.mobs && opts.mobs.length > 0) {
      this.applyServerMobsSync(opts.mobs);
    } else {
      for (let i = 0; i < this.mobPool.length; i++) {
        this.mobPool[i].active = false;
      }
      this.mobVisuals.syncAll(this.mobPool, 0);
    }
    this.updateSkyAndLighting(0);
    this.callbacks.onInventoryChange([...this.inventory], this.activeSlot);
    this.callbacks.onEquipmentChange?.(
      this.armorSlots.map((s) => (s ? { ...s } : null)),
      this.offhandSlot ? { ...this.offhandSlot } : null,
    );
    this.hudDirty = true;
    return true;
  }

  setWorldTimeTicks(ticks: number): void {
    this.serverTargetTimeTicks = ticks;
    this.timeOfDay = (((ticks % 24000) + 24000) % 24000) / 24000;
    this.updateSkyAndLighting(0);
    this.hudDirty = true;
  }

  setWeather(weather: MpWeatherKind): void {
    this.weather = weather;
    this.updateSkyAndLighting(0);
    this.hudDirty = true;
  }

  applyServerWorldState(worldTime: number, weather: MpWeatherKind): void {
    this.serverTargetTimeTicks = worldTime;
    this.weather = weather;
    this.hudDirty = true;
  }

  applyServerMobsSync(tuples: MpMobTuple[]): void {
    if (!this.multiplayerActive) return;
    const seenIds = new Set<number>();

    for (let t = 0; t < tuples.length; t++) {
      const [id, kindCode, x, y, z, yaw, hp, sheared, hurt, jumpOffset] = tuples[t];
      seenIds.add(id);
      const kind: MobKind = MP_MOB_CODES[kindCode] ?? 'pig';
      const targetY = y + jumpOffset;

      let existing: MobEntity | null = null;
      for (let i = 0; i < this.mobPool.length; i++) {
        const m = this.mobPool[i];
        if (m.active && m.serverId === id) {
          existing = m;
          break;
        }
      }

      if (existing) {
        const blend = 0.45;
        const prevX = existing.x;
        const prevZ = existing.z;
        existing.x += (x - existing.x) * blend;
        existing.y += (targetY - existing.y) * 0.55;
        existing.z += (z - existing.z) * blend;
        existing.vx = (existing.x - prevX) * 10;
        existing.vz = (existing.z - prevZ) * 10;
        existing.yaw = yaw;
        existing.hp = hp;
        existing.sheared = sheared === 1;
        existing.onGround = jumpOffset < 0.08;
        if (hurt === 1) {
          existing.hurtFlash = Math.max(existing.hurtFlash, 0.45);
        }
      } else {
        const spawned = spawnMobInPool(this.mobPool, kind, x, targetY, z);
        if (spawned) {
          spawned.serverId = id;
          spawned.remoteSync = true;
          spawned.yaw = yaw;
          spawned.hp = hp;
          spawned.sheared = sheared === 1;
          spawned.hurtFlash = hurt === 1 ? 0.45 : 0;
        }
      }
    }

    for (let i = 0; i < this.mobPool.length; i++) {
      const m = this.mobPool[i];
      if (m.active && m.remoteSync && (m.serverId === undefined || !seenIds.has(m.serverId))) {
        m.active = false;
        if (this.targetMob === m) {
          this.targetMob = null;
        }
      }
    }
  }

  applyServerMobKilled(
    mobId: number,
    kind: string,
    sheared: boolean,
    x: number,
    y: number,
    z: number,
  ): void {
    for (let i = 0; i < this.mobPool.length; i++) {
      const m = this.mobPool[i];
      if (m.active && m.serverId === mobId) {
        m.active = false;
        if (this.targetMob === m) {
          this.targetMob = null;
        }
        break;
      }
    }
    this.audio.playMobDeath();
    this.spawnParticles(x - 0.5, y + 0.5, z - 0.5, 0xf2f0eb, 14, 4.0);
    const mobKind = (MP_MOB_CODES.includes(kind as MobKind) ? kind : 'pig') as MobKind;
    const drop = getMobDropItem(mobKind, sheared);
    if (drop.count > 0) {
      this.spawnDroppedItem(
        drop.id,
        drop.count,
        x,
        y + 0.45,
        z,
        (Math.random() - 0.5) * 2.2,
        3.2,
        (Math.random() - 0.5) * 2.2,
        0.24,
      );
    }
    this.hudDirty = true;
  }

  applyServerMobSheared(mobId: number, x: number, y: number, z: number): void {
    for (let i = 0; i < this.mobPool.length; i++) {
      const m = this.mobPool[i];
      if (m.active && m.serverId === mobId) {
        m.sheared = true;
        break;
      }
    }
    this.audio.playShearSnip();
    this.spawnParticles(x - 0.5, y + 0.7, z - 0.5, 0xf2f0eb, 12, 4.0);
    this.spawnDroppedItem(
      BlockId.Wool,
      2,
      x,
      y + 0.65,
      z,
      (Math.random() - 0.5) * 2.6,
      3.1,
      (Math.random() - 0.5) * 2.6,
      0.22,
    );
    this.hudDirty = true;
  }

  applyRemotePlayerHurt(targetId: string, damage: number, dirX: number, dirZ: number): void {
    if (targetId === this.localPlayerId) {
      const len = Math.hypot(dirX, dirZ) || 1;
      const knockScale = this.isBlocking ? 0.35 : 1.0;
      this.player.vx += (dirX / len) * 5.2 * knockScale;
      this.player.vy = Math.max(this.player.vy, 3.8 * knockScale);
      this.player.vz += (dirZ / len) * 5.2 * knockScale;
      if (this.isBlocking) {
        this.audio.playShieldBlock();
        this.wearShieldDurability(1);
        this.cameraShake = Math.min(1, this.cameraShake + 0.12);
        return;
      }
      const armorPts = computeTotalArmorPoints(this.armorSlots);
      const dmg = applyPlayerDamage(this.player, damage, this.gameMode, armorPts);
      if (dmg > 0) {
        this.wearWornArmor(damage);
        this.audio.playHurt();
        this.cameraShake = Math.min(1, this.cameraShake + 0.35);
        this.hudDirty = true;
        if (this.player.dead) {
          this.triggerPlayerDeath();
        }
      }
    } else {
      this.remotePlayers.triggerHurtFlash(targetId);
    }
  }

  giveItemToPlayer(itemId: BlockId, count = 1): boolean {
    const qty = Math.max(1, Math.min(64, Math.floor(count)));
    const slot = createItemSlot(itemId, qty);
    const res = addItemToSlots(this.inventory, slot.id, slot.count);
    this.inventory = res.nextSlots;
    this.callbacks.onInventoryChange([...this.inventory], this.activeSlot);
    this.updateHeldItemVisual();
    this.audio.playPickup();
    this.hudDirty = true;
    return res.remaining === 0;
  }

  forceKillPlayer(reason?: string): void {
    if (reason) {
      this.callbacks.onToast(reason);
    }
    this.player.health = 0;
    this.audio.playHurt();
    this.triggerPlayerDeath();
  }

  upsertRemotePlayer(snap: RemotePlayerSnapshot): void {
    this.remotePlayers.upsertPlayer(snap);
  }

  applyRemoteMoveTuple(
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
    this.remotePlayers.applyMoveTuple(id, x, y, z, yaw, pitch, isSneaking, isSprinting, heldBlockId);
  }

  removeRemotePlayer(id: string): void {
    this.remotePlayers.removePlayer(id);
  }

  clearRemotePlayers(): void {
    this.remotePlayers.clear();
  }

  applyRemoteBlockEdits(edits: MpBlockEdit[]): void {
    if (edits.length === 0) return;
    this.world.suppressDeltaEmit = true;
    let touchedTorch = false;
    let touchedRedstone = false;
    try {
      for (const e of edits) {
        const key = blockKey(e.x, e.y, e.z);
        const prevId = this.world.getBlockInt(e.x, e.y, e.z);
        if (e.state !== undefined) {
          this.world.blockStates.set(key, e.state);
        }
        const attach = e.torchAttach as TorchAttach | undefined;
        const targetId = e.id as BlockId;
        this.world.setBlock(e.x, e.y, e.z, targetId, true, attach);
        if (e.state !== undefined) {
          this.world.setBlockState(e.x, e.y, e.z, e.state);
        }
        this.world.enqueueWaterAround(e.x, e.y, e.z);

        if (targetId === BlockId.Air && prevId !== BlockId.Air) {
          this.spawnParticles(e.x, e.y, e.z, getBlockDef(prevId).particleColor, 10, 4.0);
        } else if (targetId !== BlockId.Air && targetId !== prevId) {
          this.spawnParticles(e.x, e.y, e.z, getBlockDef(targetId).particleColor, 6, 3.0);
        }

        if (targetId === BlockId.Torch || prevId === BlockId.Torch) touchedTorch = true;
        if (
          targetId === BlockId.RedstoneDust ||
          targetId === BlockId.Lever ||
          targetId === BlockId.RedstoneLamp ||
          targetId === BlockId.RedstoneLampLit ||
          prevId === BlockId.RedstoneDust ||
          prevId === BlockId.Lever
        ) {
          touchedRedstone = true;
        }
        this.prioritizeEditedChunkAt(e.x, e.z);
      }
      if (touchedRedstone) {
        this.updateRedstoneNetwork();
      }
      if (touchedTorch) {
        this.torchesDirty = true;
        this.rebuildTorchInstances();
      }
      this.invalidateRaycastCache();
      this.hudDirty = true;
    } finally {
      this.world.suppressDeltaEmit = false;
    }
  }

  clearWorldModifications(): void {
    const seed = this.world.seed;
    this.world = new VoxelWorld(seed);
    this.bindWorldDeltaEmitter();
    this.rebuildInitialWorld();
    this.invalidateRaycastCache();
    this.hudDirty = true;
  }

  applyRemoteSound(sound: MpSoundPayload): void {
    const dist = Math.hypot(sound.x - this.player.x, sound.y - this.player.y, sound.z - this.player.z);
    if (dist > 44) return;
    switch (sound.kind) {
      case 'break':
        this.audio.playBreak((sound.group as never) || 'stone');
        break;
      case 'place':
        this.audio.playPlace((sound.group as never) || 'stone');
        break;
      case 'fuse':
        this.audio.playFuse();
        break;
      case 'explosion':
        this.audio.playExplosion();
        break;
      case 'door':
        this.audio.playDoorCreak(Boolean(sound.open));
        break;
      case 'lever':
        this.audio.playLeverClick(Boolean(sound.turnedOn));
        break;
      case 'hurt':
        this.audio.playHurt();
        break;
      case 'shear':
        this.audio.playShearSnip();
        break;
      case 'villager':
        this.audio.playVillagerHrm();
        break;
    }
  }

  applyRemoteTntIgnite(x: number, y: number, z: number, fuse: number): void {
    this.world.suppressDeltaEmit = true;
    try {
      this.igniteTntAt(x, y, z, fuse, false);
    } finally {
      this.world.suppressDeltaEmit = false;
    }
  }

  teleportPlayer(x: number, y: number, z: number): void {
    this.player.x = x;
    this.player.y = y;
    this.player.z = z;
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.vz = 0;
    this.player.fallStartY = null;
    this.invalidateRaycastCache();
    this.applyPlayerCamera(0);
    this.hudDirty = true;
  }

  setGameModeRuntime(nextMode: GameMode): void {
    this.gameMode = nextMode;
    if (nextMode === 'survival') {
      this.player.flying = false;
      this.player.health = Math.min(this.player.health, MAX_HEALTH);
    }
    this.hudDirty = true;
    this.pushHudSnapshot(performance.now());
  }

  /** Warps seamlessly between Overworld, The Nether (bidirectional linked portals), and The End (Dragon arena) */
  switchDimension(target: DimensionId, reason: 'nether_portal' | 'end_portal' | 'command' = 'command'): void {
    if (this.dimension === target) return;
    const prevDim = this.dimension;
    this.dimensionWorlds[prevDim] = this.world;

    if (prevDim === 'overworld') {
      this.overworldReturnPos = {
        x: this.player.x,
        y: this.player.y,
        z: this.player.z,
      };
    }

    let nextWorld = this.dimensionWorlds[target];
    if (!nextWorld) {
      nextWorld = new VoxelWorld(this.world.seed, this.world.worldType, target);
      this.dimensionWorlds[target] = nextWorld;
    }

    this.dimension = target;
    this.world = nextWorld;
    this.bindWorldDeltaEmitter();
    this.portalWarpTimer = 0;
    this.portalCooldown = 3.5;

    // Clear transient entities from previous dimension
    this.xpOrbs.clear();
    for (let i = 0; i < this.mobPool.length; i++) {
      this.mobPool[i].active = false;
    }
    this.mobVisuals.syncAll(this.mobPool, 0);
    for (let i = 0; i < this.arrowPool.length; i++) {
      this.arrowPool[i].active = false;
      this.arrowPool[i].group.visible = false;
    }
    this.thrownOrbPool.clear();
    this.dragonBreathClouds.length = 0;
    this.dragonBreathPool.hideAll();

    if (target === 'nether') {
      const originX = this.netherPortalPos
        ? Math.floor(this.netherPortalPos.x)
        : Math.round((this.overworldReturnPos?.x ?? 0) / 8);
      const originZ = this.netherPortalPos
        ? Math.floor(this.netherPortalPos.z)
        : Math.round((this.overworldReturnPos?.z ?? 0) / 8);
      const floorY = 20;
      const ret = buildSafeReturnNetherPortal(this.world.asVoxelAccess(), originX, floorY, originZ);
      this.netherPortalPos = { x: originX, y: floorY, z: originZ };
      this.player.x = ret.spawnX;
      this.player.y = ret.spawnY;
      this.player.z = ret.spawnZ;
      this.dragonState.alive = false;
      this.dragonRig.root.visible = false;
      this.endCrystalPool.hideAll();
      this.callbacks.onToast('Entered The Nether! Step into the return Obsidian portal to go home.');
    } else if (target === 'end') {
      // Spawn cleanly on the south-southeast edge of the End Stone island facing the Obsidian ring & Ender Dragon
      const spawnX = 11.5;
      const spawnZ = 27.5;
      const sy = this.world.findSurfaceY(spawnX, spawnZ);
      this.player.x = spawnX;
      this.player.y = Math.max(26.1, sy + 0.1);
      this.player.z = spawnZ;
      this.player.yaw = Math.atan2(spawnX, spawnZ);
      this.player.pitch = 0.16;
      this.endCrystals = createInitialEndCrystals(this.destroyedCrystalIndices);
      if (!this.dragonDefeated) {
        this.dragonState = createEnderDragonState(false);
        this.dragonRig.root.visible = true;
        updateEnderDragonRig(this.dragonRig, this.dragonState, 0);
      } else {
        this.dragonState = createEnderDragonState(true);
        this.dragonRig.root.visible = false;
      }
      this.endCrystalPool.sync(this.endCrystals, this.dragonState.alive ? this.dragonState : null, 0);
      this.callbacks.onToast('Entered The End! Destroy the End Crystals to stop the Dragon healing!');
    } else {
      // Returning to Overworld: restore exact pre-warp portal coordinates safely
      if (this.overworldReturnPos) {
        const rx = this.overworldReturnPos.x;
        const rz = this.overworldReturnPos.z;
        const ry = Math.max(this.overworldReturnPos.y, this.world.findSurfaceY(rx, rz) + 0.05);
        this.player.x = rx + (reason === 'nether_portal' ? 1.5 : 0);
        this.player.y = ry;
        this.player.z = rz;
      } else {
        const fresh = createInitialPlayerState(this.world);
        this.player.x = fresh.x;
        this.player.y = fresh.y;
        this.player.z = fresh.z;
      }
      this.dragonState.alive = false;
      this.dragonRig.root.visible = false;
      this.endCrystalPool.hideAll();
      this.callbacks.onToast('Returned to the Overworld.');
    }

    this.player.vx = 0;
    this.player.vy = 0;
    this.player.vz = 0;
    this.player.fallStartY = null;
    this.audio.playPortalWarp();
    this.rebuildInitialWorld();
    this.updateSkyAndLighting(0);
    this.applyPlayerCamera(0);
    this.invalidateRaycastCache();
    this.callbacks.onLocalDimensionChange?.(target);
    this.hudDirty = true;
    this.pushHudSnapshot(performance.now());
  }

  private drainPendingFluidReactions(): void {
    const reactions = this.world.pendingFluidReactions;
    if (reactions.length === 0) return;
    let playedSound = false;
    for (let i = 0; i < reactions.length; i++) {
      const r = reactions[i];
      this.spawnParticles(r.x, r.y + 0.65, r.z, 0xd8dce0, 10, 3.6);
      this.prioritizeEditedChunkAt(r.x, r.z);
      if (!playedSound) {
        this.audio.playFizz();
        playedSound = true;
      }
    }
    reactions.length = 0;
  }

  private drainPendingTntIgnitions(): void {
    const tnts = this.world.pendingTntIgnitions;
    if (tnts.length === 0) return;
    for (let i = 0; i < tnts.length; i++) {
      const [tx, ty, tz] = tnts[i];
      this.igniteTntAt(tx, ty, tz, 1.8);
    }
    tnts.length = 0;
  }

  private hitTestEndCrystal(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
  ): number {
    let bestIdx = -1;
    let bestT = maxDist;
    const rSq = 1.25 * 1.25;
    for (let i = 0; i < this.endCrystals.length; i++) {
      const c = this.endCrystals[i];
      if (!c.alive) continue;
      const fx = c.x - ox;
      const fy = c.y - oy;
      const fz = c.z - oz;
      const proj = fx * dx + fy * dy + fz * dz;
      if (proj < 0 || proj > bestT) continue;
      const distSq = fx * fx + fy * fy + fz * fz - proj * proj;
      if (distSq <= rSq) {
        bestT = proj;
        bestIdx = c.index;
      }
    }
    return bestIdx;
  }

  private hitTestEndCrystalPoint(px: number, py: number, pz: number, radius = 1.35): number {
    const rSq = radius * radius;
    for (let i = 0; i < this.endCrystals.length; i++) {
      const c = this.endCrystals[i];
      if (!c.alive) continue;
      const dx = c.x - px;
      const dy = c.y - py;
      const dz = c.z - pz;
      if (dx * dx + dy * dy + dz * dz <= rSq) {
        return c.index;
      }
    }
    return -1;
  }

  private detonateEndCrystal(index: number, fromRemote = false): void {
    const res = destroyEndCrystal(this.endCrystals, index, fromRemote ? null : this.dragonState);
    if (!res.destroyed) return;
    this.destroyedCrystalIndices.add(index);

    this.audio.playCrystalExplode();
    this.spawnParticles(res.x - 0.5, res.y - 0.3, res.z - 0.5, 0xf0abfc, 28, 10.5);
    this.spawnParticles(res.x - 0.5, res.y - 0.3, res.z - 0.5, 0xff7b1c, 22, 9.0);
    this.detonateExplosion(res.x, res.y - 0.5, res.z, 2.8, false);

    if (!fromRemote && this.multiplayerActive) {
      this.callbacks.onLocalCrystalDestroy?.(index, res.wasHealingDragon);
    }

    if (res.wasHealingDragon) {
      this.spawnParticles(
        this.dragonState.x - 0.5,
        this.dragonState.y,
        this.dragonState.z - 0.5,
        0xf0abfc,
        22,
        7.5,
      );
      this.audio.playDragonRoar();
      this.callbacks.onToast('End Crystal destroyed! Healing beam severed (-10 Dragon HP)!');
    } else {
      const remaining = this.endCrystals.filter((c) => c.alive).length;
      this.callbacks.onToast(
        remaining > 0
          ? `End Crystal shattered! (${remaining} remaining)`
          : 'All End Crystals destroyed! The Ender Dragon can no longer heal!',
      );
    }
    this.hudDirty = true;
  }

  private updateThrownOrbs(dt: number, elapsedSec: number): void {
    const orbs = this.thrownOrbPool.orbs;
    for (let i = 0; i < orbs.length; i++) {
      const o = orbs[i];
      if (!o.active) continue;
      o.age += dt;
      o.trailTimer += dt;

      if (o.kind === 'ender_pearl') {
        if (o.age >= o.maxAge || o.y < -20) {
          this.thrownOrbPool.deactivate(i);
          continue;
        }
        const prevX = o.x;
        const prevY = o.y;
        const prevZ = o.z;
        o.vy -= 21.5 * dt;

        // Sub-step motion to prevent tunneling through 1-block walls or crystals
        const steps = 3;
        const stepDt = dt / steps;
        let impacted = false;
        let landX = prevX;
        let landY = prevY;
        let landZ = prevZ;

        for (let s = 0; s < steps; s++) {
          const nx = o.x + o.vx * stepDt;
          const ny = o.y + o.vy * stepDt;
          const nz = o.z + o.vz * stepDt;

          if (this.dimension === 'end') {
            const crystalHit = this.hitTestEndCrystalPoint(nx, ny, nz, 1.35);
            if (crystalHit >= 0) {
              this.detonateEndCrystal(crystalHit, false);
              impacted = true;
              break;
            }
          }

          // Check mob hit
          for (let m = 0; m < this.mobPool.length; m++) {
            const mob = this.mobPool[m];
            if (!mob.active) continue;
            const hw = mob.halfWidth + 0.18;
            if (
              nx >= mob.x - hw &&
              nx <= mob.x + hw &&
              ny >= mob.y &&
              ny <= mob.y + mob.height + 0.15 &&
              nz >= mob.z - hw &&
              nz <= mob.z + hw
            ) {
              if (this.multiplayerActive && mob.serverId !== undefined) {
                this.callbacks.onLocalMobHit?.(mob.serverId, 1, o.vx, o.vz);
              } else {
                attackMob(mob, 1, o.vx, o.vz);
              }
              impacted = true;
              break;
            }
          }
          if (impacted) break;

          if (this.world.isSolidInt(Math.floor(nx), Math.floor(ny), Math.floor(nz))) {
            impacted = true;
            break;
          }

          landX = nx;
          landY = ny;
          landZ = nz;
          o.x = nx;
          o.y = ny;
          o.z = nz;
        }

        if (o.trailTimer >= 0.045) {
          o.trailTimer = 0;
          this.spawnParticles(o.x - 0.5, o.y - 0.5, o.z - 0.5, 0xa855f7, 2, 1.6);
        }

        if (impacted) {
          this.thrownOrbPool.deactivate(i);
          // Find safe headroom near impact coordinates so player never clips inside terrain
          let tx = landX;
          let ty = Math.max(1.05, landY);
          let tz = landZ;
          const bx = Math.floor(tx);
          const bz = Math.floor(tz);
          if (
            this.world.isSolidInt(bx, Math.floor(ty), bz) ||
            this.world.isSolidInt(bx, Math.floor(ty + 1.0), bz)
          ) {
            ty = Math.floor(ty) + 1.05;
          }
          this.player.x = tx;
          this.player.y = ty;
          this.player.z = tz;
          this.player.vx = 0;
          this.player.vy = 0;
          this.player.vz = 0;
          this.player.fallStartY = null;
          this.audio.playTeleportWhoosh();
          this.spawnParticles(tx - 0.5, ty + 0.6, tz - 0.5, 0xc084fc, 24, 5.4);
          if (this.gameMode === 'survival' && !this.player.dead) {
            const pearlDmg = computeEnderPearlDamage(this.armorSlots);
            if (pearlDmg > 0) {
              const dealt = applyPlayerDamage(this.player, pearlDmg, this.gameMode, 0, 0);
              if (dealt > 0) {
                this.audio.playHurt();
                this.cameraShake = Math.min(1, this.cameraShake + 0.32);
                if (this.player.dead) {
                  this.triggerPlayerDeath();
                }
              }
            }
          }
          this.invalidateRaycastCache();
          this.hudDirty = true;
        }
      } else {
        // Eye of Ender: floats smoothly up & toward the nearest End Portal frame, emitting glowing trail
        o.x += o.vx * dt;
        o.y += (o.vy + Math.sin(o.age * 5.0) * 0.45) * dt;
        o.z += o.vz * dt;
        o.vy = Math.max(-0.4, o.vy - 1.15 * dt);

        if (o.trailTimer >= 0.06) {
          o.trailTimer = 0;
          this.spawnParticles(o.x - 0.5, o.y - 0.5, o.z - 0.5, 0x34d399, 2, 1.5);
          this.spawnParticles(o.x - 0.5, o.y - 0.5, o.z - 0.5, 0xd946ef, 1, 1.4);
        }

        if (o.age >= o.maxAge) {
          const fx = o.x;
          const fy = o.y;
          const fz = o.z;
          this.thrownOrbPool.deactivate(i);
          const shatters = Math.random() < 0.2;
          if (shatters) {
            this.audio.playBreak('glass');
            this.spawnParticles(fx - 0.5, fy - 0.5, fz - 0.5, 0x34d399, 18, 4.8);
          } else {
            this.audio.playXpPickup(6);
            this.spawnParticles(fx - 0.5, fy - 0.5, fz - 0.5, 0xe879f9, 14, 3.6);
            this.spawnDroppedItem(BlockId.EyeOfEnder, 1, fx, fy, fz, 0, 1.6, 0, 0.2);
          }
        }
      }
    }
    this.thrownOrbPool.syncVisuals(elapsedSec);
  }

  private applyDragonHit(damage: number): void {
    if (!this.dragonState.alive || this.dragonState.phase === 'dying' || this.dragonState.phase === 'defeated') return;
    if (this.multiplayerActive) {
      this.callbacks.onLocalDragonHit?.(damage);
    }
    const res = damageEnderDragon(this.dragonState, damage);
    if (!res.dealt) return;
    this.spawnParticles(
      this.dragonState.x - 0.5,
      this.dragonState.y,
      this.dragonState.z - 0.5,
      0xe879f9,
      14,
      5.2,
    );
    this.audio.playDragonRoar();
    if (res.killedNow) {
      this.callbacks.onToast('The Ender Dragon is crumbling!');
    }
    this.hudDirty = true;
  }

  applyServerCrystalDestroyed(crystalIndex: number): void {
    if (crystalIndex < 0 || crystalIndex >= this.endCrystals.length) return;
    this.destroyedCrystalIndices.add(crystalIndex);
    if (this.dimension === 'end') {
      this.detonateEndCrystal(crystalIndex, true);
    } else if (this.endCrystals[crystalIndex]) {
      this.endCrystals[crystalIndex].alive = false;
    }
  }

  applyServerDragonState(
    hp: number,
    maxHp: number,
    defeated: boolean,
    phase?: EnderDragonState['phase'],
    destroyedCrystals?: number[],
  ): void {
    this.dragonState.maxHp = maxHp;
    this.dragonState.hp = hp;
    if (phase) this.dragonState.phase = phase;
    if (Array.isArray(destroyedCrystals)) {
      for (const idx of destroyedCrystals) {
        if (idx >= 0 && idx < this.endCrystals.length) {
          this.destroyedCrystalIndices.add(idx);
          this.endCrystals[idx].alive = false;
        }
      }
    }
    if (defeated && !this.dragonDefeated) {
      this.dragonDefeated = true;
      this.dragonState.alive = false;
      this.dragonState.defeated = true;
      this.dragonState.phase = 'defeated';
      this.dragonRig.root.visible = false;
      if (this.dimension === 'end') {
        buildEndExitFountain(this.world.asVoxelAccess(), 0, 26, 0);
        this.prioritizeEditedChunkAt(0, 0);
      }
    }
    this.hudDirty = true;
  }

  getEndDebugState(): {
    dimension: DimensionId;
    aliveCrystals: number;
    healingCrystalIndex: number;
    dragonHp: number;
    dragonPhase: EnderDragonState['phase'];
    breathClouds: number;
    trackedFireBlocks: number;
  } {
    return {
      dimension: this.dimension,
      aliveCrystals: this.endCrystals.filter((c) => c.alive).length,
      healingCrystalIndex: this.dragonState.healingCrystalIndex,
      dragonHp: this.dragonState.hp,
      dragonPhase: this.dragonState.phase,
      breathClouds: this.dragonBreathClouds.length,
      trackedFireBlocks: this.world.trackedFireBlocks.size,
    };
  }

  applyEnchantedItem(nextXpLevel: number): void {
    this.player.xpLevel = Math.max(0, Math.floor(nextXpLevel));
    this.audio.playEnchant();
    this.hudDirty = true;
    this.pushHudSnapshot(performance.now());
  }

  setPlayerXpLevel(level: number): void {
    this.player.xpLevel = Math.max(0, Math.min(999, Math.floor(level)));
    this.player.xpProgress = Math.max(this.player.xpProgress, 0.25);
    this.audio.playXpPickup(this.player.xpLevel);
    this.hudDirty = true;
    this.pushHudSnapshot(performance.now());
  }

  enchantActiveItem(type: EnchantmentType, level: 1 | 2 | 3): string | null {
    const slot = this.inventory[this.activeSlot];
    if (!slot) return 'Hold a Sword, Pickaxe, Axe, Shovel, or Armor piece first.';
    const nextEnch = (slot.enchantments ?? []).filter((e) => e.type !== type);
    nextEnch.push({ type, level });
    const nextInv = [...this.inventory];
    nextInv[this.activeSlot] = { ...slot, enchantments: nextEnch };
    this.inventory = nextInv;
    this.callbacks.onInventoryChange(this.inventory, this.activeSlot);
    this.updateHeldItemVisual();
    this.audio.playEnchant();
    this.hudDirty = true;
    return `Enchanted ${getBlockDef(slot.id).name} with ${formatEnchantmentName(type, level)}`;
  }

  exportSaveRecord(): SavedWorldRecord {
    this.dimensionWorlds[this.dimension] = this.world;
    const overworld = this.dimensionWorlds.overworld ?? this.world;
    const dimSaves: SavedWorldRecord['dimensionWorlds'] = {};
    if (this.dimensionWorlds.nether) {
      dimSaves.nether = {
        modifications: this.dimensionWorlds.nether.exportModifications(),
        blockStates: this.dimensionWorlds.nether.exportBlockStates(),
        torchMeta: this.dimensionWorlds.nether.exportTorchMeta(),
      };
    }
    if (this.dimensionWorlds.end) {
      dimSaves.end = {
        modifications: this.dimensionWorlds.end.exportModifications(),
        blockStates: this.dimensionWorlds.end.exportBlockStates(),
        torchMeta: this.dimensionWorlds.end.exportTorchMeta(),
      };
    }

    return {
      id: this.worldId,
      name: this.worldName,
      seed: overworld.seed,
      worldType: overworld.worldType,
      gameMode: this.gameMode,
      difficulty: this.difficulty,
      savedAt: Date.now(),
      timeOfDay: this.timeOfDay,
      player: {
        x: this.player.x,
        y: this.player.y,
        z: this.player.z,
        yaw: this.player.yaw,
        pitch: this.player.pitch,
        flying: this.player.flying,
        health: this.player.health,
        hunger: this.player.hunger,
      },
      inventory: this.inventory.map((s) =>
        s ? { ...s, enchantments: s.enchantments ? s.enchantments.map((e) => ({ ...e })) : undefined } : null,
      ),
      armor: this.armorSlots.map((s) =>
        s ? { ...s, enchantments: s.enchantments ? s.enchantments.map((e) => ({ ...e })) : undefined } : null,
      ),
      offhand: this.offhandSlot
        ? {
            ...this.offhandSlot,
            enchantments: this.offhandSlot.enchantments
              ? this.offhandSlot.enchantments.map((e) => ({ ...e }))
              : undefined,
          }
        : null,
      activeSlot: this.activeSlot,
      modifications: overworld.exportModifications(),
      torchMeta: overworld.exportTorchMeta(),
      chests: overworld.exportChests(),
      furnaces: overworld.exportFurnaces(),
      leverStates: overworld.exportLeverStates(),
      blockStates: overworld.exportBlockStates(),
      stats: { ...this.stats },
      advancements: Array.from(this.advancements),
      dimension: this.dimension,
      overworldReturnPos: this.overworldReturnPos ? { ...this.overworldReturnPos } : undefined,
      netherPortalPos: this.netherPortalPos ? { ...this.netherPortalPos } : undefined,
      dimensionWorlds: Object.keys(dimSaves).length > 0 ? dimSaves : undefined,
      xpLevel: this.player.xpLevel,
      xpProgress: this.player.xpProgress,
      xpTotal: this.player.xpTotal,
      dragonDefeated: this.dragonDefeated,
    };
  }

  private exitPointerLockSafely(): void {
    if (!document.pointerLockElement) return;
    this.programmaticPointerUnlock = true;
    try {
      document.exitPointerLock?.();
    } catch {
      this.programmaticPointerUnlock = false;
    }
  }

  requestPointerLock(): void {
    if (this.mode !== 'playing' || this.openContainer !== null) return;
    this.audio.unlock();
    if (
      this.pointerLocked ||
      this.pointerLockPending ||
      document.pointerLockElement === this.renderer.domElement
    ) {
      return;
    }
    // Chromium rejects pointer lock requests for ~1.25s right after a user exits via Escape
    if (
      this.lastUserPointerLockExitMs > 0 &&
      performance.now() - this.lastUserPointerLockExitMs < 1350
    ) {
      return;
    }
    try {
      const req = this.renderer.domElement.requestPointerLock;
      if (typeof req !== 'function') return;
      this.pointerLockPending = true;
      const result = req.call(this.renderer.domElement) as unknown as Promise<void> | undefined;
      if (result && typeof result.then === 'function') {
        result.then(
          () => {
            this.pointerLockPending = false;
          },
          () => {
            this.pointerLockPending = false;
          },
        );
      } else {
        this.pointerLockPending = false;
      }
    } catch {
      this.pointerLockPending = false;
    }
  }

  private applyPlayerCamera(dt: number): void {
    const sprintFovBoost = this.player.sprinting
      ? !this.player.onGround && !this.player.flying
        ? 16
        : 12
      : 0;
    const bowFovZoom = this.bowCharge > 0 ? -10 * this.bowCharge : 0;
    const targetFov = this.settings.fov + sprintFovBoost + bowFovZoom;
    if (Math.abs(this.currentFov - targetFov) > 0.05) {
      this.currentFov = THREE.MathUtils.damp(this.currentFov, targetFov, 10, dt || 0.016);
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    // Frame-rate-normalized vertical interpolation (exact 0.4 lerp at 60 FPS)
    const targetY = this.player.y + this.player.eyeHeight;
    const snapImmediate = dt <= 0 || Math.abs(targetY - this.smoothCameraY) > 4.0;
    const yLerp = snapImmediate ? 1 : Math.min(1, 1 - Math.pow(1 - 0.4, dt * 60));
    this.smoothCameraY = snapImmediate
      ? targetY
      : THREE.MathUtils.lerp(this.smoothCameraY, targetY, yLerp);

    // Purely visual view bobbing decoupled onto child cameraPivot (NEVER alters physical player.y)
    const horizSpeed = Math.hypot(this.player.vx, this.player.vz);
    const isMoving = horizSpeed > 0.25;
    const climbingOrSwimming =
      (this.player.onLadder && Math.abs(this.player.vy) > 0.25) ||
      (this.player.inWater && (isMoving || Math.abs(this.player.vy) > 0.25));
    const groundedMoving = this.player.onGround && !this.player.flying && isMoving;

    const targetBobAmp = groundedMoving
      ? this.player.sprinting
        ? 0.06
        : this.player.sneaking
          ? 0.018
          : 0.04
      : climbingOrSwimming
        ? 0.025
        : 0;

    if (snapImmediate) {
      this.smoothBobAmp = 0;
      this.bobOffsetX = 0;
      this.bobOffsetY = 0;
    } else {
      if (groundedMoving || climbingOrSwimming) {
        const bobFreq = this.player.sprinting
          ? 13.5
          : this.player.sneaking
            ? 6.5
            : climbingOrSwimming
              ? 8.0
              : 9.6;
        this.walkTimer += dt * bobFreq;
      }
      const ampLerp = Math.min(1, 1 - Math.exp(-12 * dt));
      this.smoothBobAmp = THREE.MathUtils.lerp(this.smoothBobAmp, targetBobAmp, ampLerp);
      if (this.smoothBobAmp < 0.0004) {
        this.smoothBobAmp = 0;
      }
      const targetBobY =
        targetBobAmp > 0 ? Math.sin(this.walkTimer) * this.smoothBobAmp : 0;
      const targetBobX =
        targetBobAmp > 0 ? Math.cos(this.walkTimer * 0.5) * this.smoothBobAmp * 0.5 : 0;
      const offsetLerp = Math.min(1, 1 - Math.exp(-16 * dt));
      this.bobOffsetY = THREE.MathUtils.lerp(this.bobOffsetY, targetBobY, offsetLerp);
      this.bobOffsetX = THREE.MathUtils.lerp(this.bobOffsetX, targetBobX, offsetLerp);
      if (Math.abs(this.bobOffsetY) < 0.0002) this.bobOffsetY = 0;
      if (Math.abs(this.bobOffsetX) < 0.0002) this.bobOffsetX = 0;
    }

    let shakeX = 0;
    let shakeY = 0;
    let hurtRoll = 0;
    if (this.cameraShake > 0) {
      this.cameraShake = Math.max(0, this.cameraShake - dt * 2.2);
      const s = this.cameraShake * this.cameraShake * 0.22;
      shakeX = (Math.random() - 0.5) * s;
      shakeY = (Math.random() - 0.5) * s;
    }
    if (this.player.dead || this.mode === 'gameover') {
      hurtRoll = Math.PI * 0.5;
    } else if (this.player.hurtFlash > 0) {
      hurtRoll = this.player.hurtFlash * 0.09;
    }

    this.syncRenderOrigin(this.player.x, this.player.z);
    this.camWorldX = this.player.x;
    this.camWorldY = this.smoothCameraY;
    this.camWorldZ = this.player.z;

    this.cameraRig.position.set(
      this.camWorldX - this.renderOriginX,
      this.smoothCameraY,
      this.camWorldZ - this.renderOriginZ,
    );
    this.cameraRig.rotation.set(0, this.player.yaw, 0);
    this.cameraPivot.position.set(this.bobOffsetX + shakeX, this.bobOffsetY + shakeY, 0);
    this.cameraPivot.rotation.set(0, 0, 0);
    this.camera.position.set(0, 0, 0);
    this.camera.rotation.set(this.player.pitch, 0, hurtRoll, 'YXZ');

    if (this.swingProgress > 0) {
      this.swingProgress = Math.max(0, this.swingProgress - dt * 4.8);
    }
    if (this.recoilProgress > 0) {
      this.recoilProgress = Math.max(0, this.recoilProgress - dt * 6.5);
    }

    const swingArc = Math.sin(this.swingProgress * Math.PI);
    const recoilArc = Math.sin(this.recoilProgress * Math.PI);
    const targetSneakOffset = this.player.sneaking ? -0.04 : 0;
    this.smoothSneakOffset = snapImmediate
      ? targetSneakOffset
      : THREE.MathUtils.lerp(this.smoothSneakOffset, targetSneakOffset, yLerp);

    const mainShieldGuard =
      this.isBlocking && this.inventory[this.activeSlot]?.id === BlockId.Shield;
    const shieldX = mainShieldGuard ? -0.22 : 0;
    const shieldY = mainShieldGuard ? 0.14 : 0;
    const shieldZ = mainShieldGuard ? 0.08 : 0;
    const bowX = this.bowCharge * -0.14;
    const bowY = this.bowCharge * 0.06;
    const bowZ = this.bowCharge * 0.14;
    const chewBob =
      this.eatingProgress > 0 ? Math.sin(this.eatingProgress * Math.PI * 10) * 0.055 : 0;
    const eatX = this.eatingProgress > 0 ? -0.16 : 0;
    const eatY = this.eatingProgress > 0 ? 0.13 + chewBob : 0;
    const eatZ = this.eatingProgress > 0 ? 0.12 : 0;

    const targetHandX = 0.46 + this.bobOffsetX * 0.85 - swingArc * 0.16 + shieldX + bowX + eatX;
    const targetHandY =
      -0.36 +
      this.smoothSneakOffset +
      this.bobOffsetY * 0.85 -
      swingArc * 0.14 -
      recoilArc * 0.06 +
      shieldY +
      bowY +
      eatY;
    const targetHandZ = -0.64 - swingArc * 0.18 + recoilArc * 0.09 + shieldZ + bowZ + eatZ;

    this.smoothHandX = snapImmediate
      ? targetHandX
      : THREE.MathUtils.lerp(this.smoothHandX, targetHandX, yLerp);
    this.smoothHandY = snapImmediate
      ? targetHandY
      : THREE.MathUtils.lerp(this.smoothHandY, targetHandY, yLerp);
    this.smoothHandZ = snapImmediate
      ? targetHandZ
      : THREE.MathUtils.lerp(this.smoothHandZ, targetHandZ, yLerp);

    this.handGroup.position.set(this.smoothHandX, this.smoothHandY, this.smoothHandZ);
    this.handGroup.rotation.set(
      0.22 - swingArc * 0.92 + recoilArc * 0.24 - this.bowCharge * 0.14 + (this.eatingProgress > 0 ? 0.35 : 0),
      -0.58 + swingArc * 0.42 + (mainShieldGuard ? -0.82 : 0) + this.bowCharge * 0.28,
      0.08 - swingArc * 0.35 + (mainShieldGuard ? 0.24 : 0),
    );

    const offhandShieldGuard =
      this.isBlocking && !mainShieldGuard && this.offhandSlot?.id === BlockId.Shield;
    const targetOffX = offhandShieldGuard ? -0.28 : -0.54 + this.bobOffsetX * 0.6;
    const targetOffY = (offhandShieldGuard ? -0.18 : -0.42) + this.smoothSneakOffset + this.bobOffsetY * 0.6;
    const targetOffZ = offhandShieldGuard ? -0.52 : -0.68;
    this.smoothOffhandX = snapImmediate
      ? targetOffX
      : THREE.MathUtils.lerp(this.smoothOffhandX, targetOffX, yLerp);
    this.smoothOffhandY = snapImmediate
      ? targetOffY
      : THREE.MathUtils.lerp(this.smoothOffhandY, targetOffY, yLerp);
    this.smoothOffhandZ = snapImmediate
      ? targetOffZ
      : THREE.MathUtils.lerp(this.smoothOffhandZ, targetOffZ, yLerp);
    this.offhandGroup.position.set(this.smoothOffhandX, this.smoothOffhandY, this.smoothOffhandZ);
    this.offhandGroup.rotation.set(
      offhandShieldGuard ? 0.18 : 0.14,
      offhandShieldGuard ? 0.72 : 0.36,
      offhandShieldGuard ? -0.16 : -0.06,
    );

    // Animated purple-magenta 3D enchantment shimmer on held tool/item viewmodel
    const activeSlotObj = this.inventory[this.activeSlot];
    if (isSlotEnchanted(activeSlotObj)) {
      const pulse = 0.28 + 0.26 * Math.sin(performance.now() * 0.0055);
      this.handToolHeadMat.emissive.setHex(0x9b30ff);
      this.handToolHeadMat.emissiveIntensity = pulse;
      const blkMat = this.handBlockMesh.material as THREE.MeshStandardMaterial;
      blkMat.emissive.setHex(0x9b30ff);
      blkMat.emissiveIntensity = pulse * 0.8;
    } else if (this.handToolHeadMat.emissiveIntensity > 0) {
      this.handToolHeadMat.emissive.setHex(0x000000);
      this.handToolHeadMat.emissiveIntensity = 0;
      const blkMat = this.handBlockMesh.material as THREE.MeshStandardMaterial;
      blkMat.emissive.setHex(0x000000);
      blkMat.emissiveIntensity = 0;
    }
  }

  private tick = (): void => {
    if (this.disposed) return;

    const frameStart = performance.now();
    const rawDt = (frameStart - this.lastFrameMs) / 1000;
    this.lastFrameMs = frameStart;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    this.fpsFrameCount++;
    const fpsElapsed = frameStart - this.fpsSampleStart;
    if (fpsElapsed >= 500) {
      this.currentFps = Math.max(1, Math.round((this.fpsFrameCount * 1000) / fpsElapsed));
      this.fpsFrameCount = 0;
      this.fpsSampleStart = frameStart;
    }

    if (this.mode === 'title') {
      this.titleOrbitTime += dt;
      const angle = 0.42 + this.titleOrbitTime * 0.085;
      const radius = 24;
      const centerX = -6;
      const centerZ = -14;
      this.syncRenderOrigin(centerX, centerZ);
      const camX = centerX + Math.sin(angle) * radius;
      const camZ = centerZ + Math.cos(angle) * radius;
      const camY = 42;
      this.camWorldX = camX;
      this.camWorldY = camY;
      this.camWorldZ = camZ;
      this.cameraRig.position.set(0, 0, 0);
      this.cameraRig.rotation.set(0, 0, 0);
      this.cameraPivot.position.set(0, 0, 0);
      this.cameraPivot.rotation.set(0, 0, 0);
      this.camera.position.set(camX - this.renderOriginX, camY, camZ - this.renderOriginZ);
      _tempVecB.set(centerX - 2 - this.renderOriginX, 23.5, centerZ - 2 - this.renderOriginZ);
      this.camera.lookAt(_tempVecB);
      this.updateChestLids(dt);
      this.updateSkyAndLighting(dt);
      this.updateClouds(this.titleOrbitTime);
      this.updateTorchLights(this.titleOrbitTime);
      this.processChunkPipeline(centerX, centerZ);
    } else if (this.mode === 'playing') {
      const uiBlocked = this.openContainer !== null || this.chatOpen;
      const forwardHeld =
        !uiBlocked &&
        (this.keysHeld.has('KeyW') || this.keysHeld.has('ArrowUp') || this.touchMoveZ > 0.25);
      if (!forwardHeld) {
        this.doubleTapSprinting = false;
        this.sprintToggled = false;
      }

      // Mutate pre-allocated playerInput in-place (ZERO per-frame object allocation)
      const inp = this.playerInput;
      if (uiBlocked) {
        inp.forward = false;
        inp.backward = false;
        inp.left = false;
        inp.right = false;
        inp.jumpHeld = false;
        inp.jumpJustPressed = false;
        inp.sneakHeld = false;
        inp.sprintHeld = false;
        inp.autoJump = false;
      } else {
        inp.forward = forwardHeld;
        inp.backward =
          this.keysHeld.has('KeyS') || this.keysHeld.has('ArrowDown') || this.touchMoveZ < -0.25;
        inp.left =
          this.keysHeld.has('KeyA') || this.keysHeld.has('ArrowLeft') || this.touchMoveX < -0.25;
        inp.right =
          this.keysHeld.has('KeyD') || this.keysHeld.has('ArrowRight') || this.touchMoveX > 0.25;
        inp.jumpHeld = this.keysHeld.has('Space') || this.touchJumpHeld;
        inp.jumpJustPressed = this.jumpQueued;
        inp.sneakHeld =
          this.keysHeld.has('ShiftLeft') || this.keysHeld.has('ShiftRight') || this.touchSneak;
        const sprintKeyHeld =
          this.settings.sprintKey === 'r'
            ? this.keysHeld.has('KeyR')
            : this.keysHeld.has('ControlLeft') || this.keysHeld.has('ControlRight');
        inp.sprintHeld =
          sprintKeyHeld || this.sprintToggled || this.doubleTapSprinting || this.touchSprintLatched;
        inp.autoJump = this.settings.autoJump;
      }
      this.jumpQueued = false;

      if (!uiBlocked) {
        const turnSpeed = 2.0 * dt;
        if (this.keysHeld.has('KeyJ')) this.player.yaw += turnSpeed;
        if (this.keysHeld.has('KeyI')) {
          this.player.pitch = Math.min(MAX_PITCH_ANGLE, this.player.pitch + turnSpeed * 0.75);
        }
        if (this.keysHeld.has('KeyK')) {
          this.player.pitch = Math.max(-MAX_PITCH_ANGLE, this.player.pitch - turnSpeed * 0.75);
        }
      }

      const prevHealth = this.player.health;
      const prevHunger = this.player.hunger;
      const prevSneak = this.player.sneaking;
      const prevSprint = this.player.sprinting;

      // Zero-allocation physics step reusing pre-allocated physicsEvents
      const prevSuffocating = this.player.suffocating;
      const featherFallingLvl = getEquippedFeatherFallingLevel(this.armorSlots);
      const events = stepPlayerPhysics(
        this.player,
        inp,
        this.world,
        dt,
        this.gameMode,
        this.physicsEvents,
        this.difficulty,
        featherFallingLvl,
      );
      const nonPlayerBoxes = this.collectActiveEntityBoxes(false);
      resolvePlayerEntityCollisions(this.player, nonPlayerBoxes, this.world, dt);

      if (
        events.sprintCancelled ||
        this.player.sneaking ||
        (this.gameMode === 'survival' && this.player.hunger <= 6)
      ) {
        this.sprintToggled = false;
        this.doubleTapSprinting = false;
        this.touchSprintLatched = false;
      }
      this.stats.playTimeSec += dt;
      this.stats.distanceWalked += events.movedDist;
      this.stats.distanceSprinted += events.sprintedDist;

      if (this.player.y < 16) {
        this.unlockAdvancement('into_the_deep');
      }
      if (this.world.isNearVillage(this.player.x, this.player.z, 22)) {
        this.unlockAdvancement('villager_friend');
      }

      if (events.jumped) this.audio.playJump();
      if (events.enteredWater) this.audio.playSplash();
      if (events.footstep || events.landed) {
        const underBlock = this.world.getBlockInt(
          Math.floor(this.player.x),
          Math.floor(this.player.y - 0.2),
          Math.floor(this.player.z),
        );
        this.audio.playFootstep(getBlockDef(underBlock).soundGroup);
      }
      if (events.damageTaken > 0) {
        this.audio.playHurt();
        this.cameraShake = Math.min(1, this.cameraShake + 0.22);
        this.hudDirty = true;
      }
      if (events.died) {
        this.triggerPlayerDeath();
      }

      if (
        prevHealth !== this.player.health ||
        prevHunger !== this.player.hunger ||
        prevSneak !== this.player.sneaking ||
        prevSprint !== this.player.sprinting ||
        prevSuffocating !== this.player.suffocating ||
        this.player.hurtFlash > 0
      ) {
        this.hudDirty = true;
      }

      // Lava & Cactus contact hazards in Survival mode
      if (this.lavaDamageCooldown > 0) {
        this.lavaDamageCooldown = Math.max(0, this.lavaDamageCooldown - dt);
      }
      if (this.cactusDamageCooldown > 0) {
        this.cactusDamageCooldown = Math.max(0, this.cactusDamageCooldown - dt);
      }
      if (this.gameMode === 'survival' && !this.player.dead) {
        const feetId = this.world.getBlockInt(
          Math.floor(this.player.x),
          Math.floor(this.player.y + 0.2),
          Math.floor(this.player.z),
        );
        if (feetId === BlockId.Lava && this.lavaDamageCooldown <= 0) {
          this.lavaDamageCooldown = 0.65;
          const dmg = applyPlayerDamage(this.player, 4, this.gameMode);
          if (dmg > 0) {
            this.audio.playHurt();
            this.spawnParticles(this.player.x - 0.5, this.player.y + 0.5, this.player.z - 0.5, 0xff6a14, 8, 3.8);
            this.hudDirty = true;
            if (this.player.dead) {
              this.triggerPlayerDeath();
            }
          }
        }

        if (this.cactusDamageCooldown <= 0) {
          let touchingCactus = false;
          const cMinX = Math.floor(this.player.x - 0.34);
          const cMaxX = Math.floor(this.player.x + 0.34);
          const cMinY = Math.floor(this.player.y + 0.1);
          const cMaxY = Math.floor(this.player.y + 1.5);
          const cMinZ = Math.floor(this.player.z - 0.34);
          const cMaxZ = Math.floor(this.player.z + 0.34);
          outerCactus: for (let bx = cMinX; bx <= cMaxX; bx++) {
            for (let by = cMinY; by <= cMaxY; by++) {
              for (let bz = cMinZ; bz <= cMaxZ; bz++) {
                if (this.world.getBlockInt(bx, by, bz) === BlockId.Cactus) {
                  touchingCactus = true;
                  break outerCactus;
                }
              }
            }
          }
          if (touchingCactus) {
            this.cactusDamageCooldown = 0.5;
            const dmg = applyPlayerDamage(this.player, 1, this.gameMode);
            if (dmg > 0) {
              this.audio.playHurt();
              this.spawnParticles(this.player.x - 0.5, this.player.y + 0.5, this.player.z - 0.5, 0x45802c, 6, 3.0);
              this.hudDirty = true;
              if (this.player.dead) {
                this.triggerPlayerDeath();
              }
            }
          }
        }
      }

      // Bounded cellular water/lava flow tick (~7 updates/sec) + Cobblestone/Obsidian reactions
      this.waterFlowTimer += dt;
      if (this.waterFlowTimer >= 0.14) {
        this.waterFlowTimer = 0;
        this.world.stepWaterFlow(24);
        this.drainPendingFluidReactions();
      }

      // Farming hydration & 4-stage Wheat growth tick
      this.farmingTickTimer += dt;
      if (this.farmingTickTimer >= 1.2) {
        this.farmingTickTimer = 0;
        if (this.world.stepFarming(10) > 0) {
          this.prioritizeEditedChunkAt(Math.floor(this.player.x), Math.floor(this.player.z));
        }
      }

      // Dynamic Fire spread, TNT ignition & ambient flame particles
      this.fireTickTimer += dt;
      if (this.fireTickTimer >= 0.45) {
        this.fireTickTimer = 0;
        if (this.world.trackedFireBlocks.size > 0) {
          const changed = this.world.stepFire(10);
          this.drainPendingTntIgnitions();
          if (changed > 0) {
            this.prioritizeEditedChunkAt(Math.floor(this.player.x), Math.floor(this.player.z));
          }
          let emberBudget = 4;
          for (const fk of this.world.trackedFireBlocks) {
            if (emberBudget <= 0) break;
            const sep1 = fk.indexOf(',');
            const sep2 = fk.indexOf(',', sep1 + 1);
            const fx = Number(fk.slice(0, sep1));
            const fy = Number(fk.slice(sep1 + 1, sep2));
            const fz = Number(fk.slice(sep2 + 1));
            if (Math.hypot(fx - this.player.x, fz - this.player.z) <= 28 && Math.random() < 0.5) {
              this.spawnParticles(fx, fy + 0.55, fz, Math.random() < 0.7 ? 0xff7b1c : 0x555555, 1, 1.8);
              emberBudget--;
            }
          }
        }
      }

      // Portal standing warp logic (Nether 3.0s bidirectional warp & End instant warp)
      if (this.portalCooldown > 0) {
        this.portalCooldown = Math.max(0, this.portalCooldown - dt);
      }
      if (!this.player.dead && this.portalCooldown <= 0) {
        const px = Math.floor(this.player.x);
        const py = Math.floor(this.player.y + 0.5);
        const pz = Math.floor(this.player.z);
        const portalBlock = this.world.getBlockInt(px, py, pz);
        if (portalBlock === BlockId.NetherPortal) {
          this.portalWarpTimer += dt;
          if (Math.random() < 0.35) {
            this.spawnParticles(px, py + 0.4, pz, 0xd946ef, 3, 2.8);
          }
          this.hudDirty = true;
          if (this.portalWarpTimer >= 3.0) {
            this.switchDimension(this.dimension === 'nether' ? 'overworld' : 'nether', 'nether_portal');
          }
        } else if (portalBlock === BlockId.EndPortal) {
          this.switchDimension(this.dimension === 'end' ? 'overworld' : 'end', 'end_portal');
        } else if (this.portalWarpTimer > 0) {
          this.portalWarpTimer = Math.max(0, this.portalWarpTimer - dt * 2.5);
          this.hudDirty = true;
        }
      } else if (this.portalWarpTimer > 0) {
        this.portalWarpTimer = 0;
        this.hudDirty = true;
      }

      const elapsedSec = frameStart * 0.001;

      // Magnetic EXP orbs collection & chime
      let xpPicked = 0;
      this.xpOrbs.step(
        dt,
        elapsedSec,
        this.player.x,
        this.player.y,
        this.player.z,
        (ox, oy, oz) => this.world.isSolidInt(ox, oy, oz),
        (xp) => {
          xpPicked += xp;
        },
      );
      if (xpPicked > 0) {
        const res = addPlayerXp(this.player, xpPicked);
        this.player.xpLevel = res.next.xpLevel;
        this.player.xpProgress = res.next.xpProgress;
        this.player.xpTotal = res.next.xpTotal;
        if (res.leveledUp) {
          this.audio.playEnchant();
          this.callbacks.onToast(`Level Up! Experience Level ${this.player.xpLevel}`);
        } else {
          this.audio.playXpPickup(this.player.xpLevel);
        }
        this.hudDirty = true;
      }

      // Articulated 3D Ender Dragon Boss Loop, Rotating End Crystals & Dragon Breath in The End
      if (this.dimension === 'end') {
        const canTarget =
          this.gameMode === 'survival' && this.difficulty !== 'peaceful' && !this.player.dead;
        const diffMult =
          this.difficulty === 'easy' ? 0.5 : this.difficulty === 'hard' ? 1.5 : 1.0;

        if (this.dragonState.alive) {
          const dEv = stepEnderDragon(
            this.dragonState,
            dt,
            canTarget ? { x: this.player.x, y: this.player.y, z: this.player.z } : null,
            diffMult,
            this.endCrystals,
          );
          updateEnderDragonRig(this.dragonRig, this.dragonState, elapsedSec);

          if (dEv.didRoar) {
            this.audio.playDragonRoar();
          }

          if (dEv.healedByCrystal) {
            this.hudDirty = true;
          }

          if (dEv.spawnBreathCloud) {
            if (this.dragonBreathClouds.length >= 12) {
              this.dragonBreathClouds.shift();
            }
            this.dragonBreathClouds.push(
              createDragonBreathCloud(
                dEv.spawnBreathCloud.x,
                dEv.spawnBreathCloud.y,
                dEv.spawnBreathCloud.z,
              ),
            );
            this.audio.playDragonBreath();
            this.spawnParticles(
              dEv.spawnBreathCloud.x - 0.5,
              dEv.spawnBreathCloud.y + 0.5,
              dEv.spawnBreathCloud.z - 0.5,
              0xc026d3,
              18,
              5.0,
            );
          }

          if (dEv.playerHitDamage > 0 && canTarget) {
            const armorPts = computeTotalArmorPoints(this.armorSlots);
            const protRed = computeArmorProtectionReduction(this.armorSlots);
            const rawDmg = this.isBlocking
              ? Math.max(1, Math.round(dEv.playerHitDamage * 0.3))
              : dEv.playerHitDamage;
            const dealt = applyPlayerDamage(this.player, rawDmg, this.gameMode, armorPts, protRed);
            if (this.isBlocking) {
              this.audio.playShieldBlock();
              this.wearShieldDurability(2);
            } else if (dealt > 0) {
              this.wearWornArmor(rawDmg);
              this.audio.playHurt();
            }
            this.player.vx += dEv.knockbackX;
            this.player.vy = Math.max(this.player.vy, dEv.knockbackY);
            this.player.vz += dEv.knockbackZ;
            this.audio.playDragonRoar();
            this.cameraShake = Math.min(1, this.cameraShake + 0.55);
            this.hudDirty = true;
            if (this.player.dead) {
              this.triggerPlayerDeath();
            }
          }

          if (dEv.justFinishedDying) {
            this.dragonDefeated = true;
            this.dragonRig.root.visible = false;
            this.audio.playDragonDeath();
            this.spawnParticles(this.dragonState.x, this.dragonState.y, this.dragonState.z, 0xf0abfc, 36, 9.0);
            this.xpOrbs.spawnBurst(0.5, 29.0, 0.5, DRAGON_DEATH_XP_TOTAL, 24);
            buildEndExitFountain(this.world.asVoxelAccess(), 0, 26, 0);
            this.prioritizeEditedChunkAt(0, 0);
            this.prioritizeEditedChunkAt(-8, -8);
            this.prioritizeEditedChunkAt(8, 8);
            this.callbacks.onToast(
              'Ender Dragon Defeated! +68 EXP Levels! Claim the Dragon Egg or step into the Exit Portal.',
            );
            this.hudDirty = true;
          }
        }

        // Sync rotating 3D End Crystals + live magenta Healing Beam
        this.endCrystalPool.sync(
          this.endCrystals,
          this.dragonState.alive ? this.dragonState : null,
          elapsedSec,
        );

        // Step & render lingering purple Dragon Breath clouds
        const breathRes = stepDragonBreathClouds(
          this.dragonBreathClouds,
          dt,
          canTarget ? { x: this.player.x, y: this.player.y, z: this.player.z } : null,
          diffMult,
        );
        if (breathRes.playerDamage > 0 && canTarget) {
          const protRed = computeArmorProtectionReduction(this.armorSlots);
          const dealt = applyPlayerDamage(this.player, breathRes.playerDamage, this.gameMode, 0, protRed);
          if (dealt > 0) {
            this.audio.playHurt();
            this.spawnParticles(
              this.player.x - 0.5,
              this.player.y + 0.7,
              this.player.z - 0.5,
              0xe879f9,
              8,
              3.5,
            );
            this.hudDirty = true;
            if (this.player.dead) {
              this.triggerPlayerDeath();
            }
          }
        }
        this.dragonBreathPool.sync(this.dragonBreathClouds, elapsedSec);
      }

      this.applyPlayerCamera(dt);
      this.updateRaycastTarget(false);
      this.updateProgressiveMining(dt);
      this.updateSecondaryAction(dt);
      this.updateArrows(dt);
      this.updateThrownOrbs(dt, elapsedSec);
      this.updateDynamicEntities(dt);
      this.updateMobsAndSpawning(dt, elapsedSec);
      this.updateChestLids(dt);
      this.updateRain(dt);
      this.updatePressurePlates();
      this.updateFurnaces(dt, frameStart);
      this.processChunkPipeline(this.player.x, this.player.z);
      if (this.redstonePropsDirty) {
        this.rebuildRedstoneInstances();
      }
      this.updateParticles(dt);
      this.updateSkyAndLighting(dt);
      this.updateClouds(elapsedSec);
      this.updateTorchLights(elapsedSec);
      this.remotePlayers.step(dt, elapsedSec);

      if (this.multiplayerActive) {
        this.flushPendingNetEdits();
        this.callbacks.onPlayerMoveSample?.(
          this.player.x,
          this.player.y,
          this.player.z,
          this.player.yaw,
          this.player.pitch,
          this.player.sneaking,
          this.player.sprinting,
          this.inventory[this.activeSlot]?.id ?? 0,
        );
      }

      if ((this.hudDirty && frameStart - this.lastHudPushMs > 50) || frameStart - this.lastHudPushMs > 180) {
        this.pushHudSnapshot(frameStart);
      }
    }

    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    if ((this.handGroup.visible || this.offhandGroup.visible) && this.mode === 'playing') {
      this.renderer.clearDepth();
      this.renderer.render(this.viewmodelScene, this.viewmodelCamera);
    }
    const frameWorkMs = performance.now() - frameStart;
    this.smoothedFrameMs = this.smoothedFrameMs * 0.9 + frameWorkMs * 0.1;
    this.scheduleNextFrame();
  };

  private pushHudSnapshot(now: number): void {
    this.hudDirty = false;
    this.lastHudPushMs = now;
    const eyeBlock = this.world.getBlockInt(
      Math.floor(this.player.x),
      Math.floor(this.player.y + this.player.eyeHeight),
      Math.floor(this.player.z),
    );
    let activeDrops = 0;
    for (let i = 0; i < this.dropPool.length; i++) {
      if (this.dropPool[i].active) activeDrops++;
    }
    let activeMobs = 0;
    for (let i = 0; i < this.mobPool.length; i++) {
      if (this.mobPool[i].active) activeMobs++;
    }
    let targetRedstonePower = 0;
    if (this.hasRayHit) {
      targetRedstonePower =
        this.redstonePowerMap.get(
          blockKey(this.rayHitScratch.block[0], this.rayHitScratch.block[1], this.rayHitScratch.block[2]),
        ) ?? 0;
    }

    this.callbacks.onHudUpdate({
      worldId: this.worldId,
      worldName: this.worldName,
      seed: this.world.seed,
      gameMode: this.gameMode,
      difficulty: this.difficulty,
      x: Math.floor(this.player.x),
      y: Math.floor(this.player.y),
      z: Math.floor(this.player.z),
      chunkX: worldToChunkCoord(this.player.x),
      chunkZ: worldToChunkCoord(this.player.z),
      facing: getCardinalFacing(this.player.yaw),
      biome: this.world.getBiomeAt(this.player.x, this.player.z),
      timeOfDay: this.timeOfDay,
      fps: this.currentFps,
      frameTimeMs: Math.round(this.smoothedFrameMs * 10) / 10,
      chunkQueueSize:
        this.chunkQueue.pendingCount + this.world.dirtyChunks.size + this.torchLightDebounce.size,
      flying: this.player.flying,
      sprinting: this.player.sprinting,
      sneaking: this.player.sneaking,
      inWater: this.player.inWater,
      underwater: eyeBlock === BlockId.Water,
      health: this.player.health,
      hunger: this.player.hunger,
      hurtFlash: this.player.hurtFlash,
      suffocating: this.player.suffocating,
      weather: this.weather,
      bowCharge: this.bowCharge,
      eatingProgress: this.eatingProgress,
      isBlocking: this.isBlocking,
      armorPoints: computeTotalArmorPoints(this.armorSlots),
      hasShieldEquipped: this.hasShieldAvailable(),
      arrowCount: countItemInSlots(this.inventory, BlockId.Arrow),
      targetBlockName: this.hasRayHit ? getBlockDef(this.rayHitScratch.blockId).name : null,
      targetBlockPos: this.hasRayHit
        ? [this.rayHitScratch.block[0], this.rayHitScratch.block[1], this.rayHitScratch.block[2]]
        : null,
      targetMobName:
        this.targetMob && this.targetMob.active
          ? getMobDisplayName(this.targetMob.kind)
          : this.targetRemotePlayer
            ? this.targetRemotePlayer.name
            : null,
      targetMobHp: this.targetMob && this.targetMob.active ? this.targetMob.hp : 0,
      targetMobMaxHp: this.targetMob && this.targetMob.active ? this.targetMob.maxHp : 0,
      redstonePower: targetRedstonePower,
      miningStage: this.miningStage,
      modifiedCount: this.world.modifications.size,
      entityCount: this.primedTnts.length + this.fallingBlocks.length + activeDrops,
      mobCount: activeMobs,
      drawCalls: this.renderer.info.render.calls,
      pixelRatio: Math.round(this.renderer.getPixelRatio() * 100) / 100,
      pointerLocked: this.pointerLocked,
      isFullscreen: this.isFullscreen,
      stats: { ...this.stats },
      advancements: Array.from(this.advancements),
      dimension: this.dimension,
      xpLevel: this.player.xpLevel,
      xpProgress: this.player.xpProgress,
      portalWarpProgress: Math.min(1, this.portalWarpTimer / 3.0),
      dragonVisible: this.dimension === 'end' && this.dragonState.alive,
      dragonHp: this.dragonState.hp,
      dragonMaxHp: this.dragonState.maxHp,
    });
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 80);
    }
  }

  private applyRendererResolution(): void {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const targetRatio = computeTargetPixelRatio(
      dpr,
      this.isMobileDevice,
      this.isSoftwareGl,
      this.settings.renderResolution,
    );
    this.renderer.setPixelRatio(targetRatio);
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.renderer.setSize(width, height, false);
  }

  private handleResize(): void {
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    const aspect = width / height;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.viewmodelCamera.aspect = aspect;
    this.viewmodelCamera.updateProjectionMatrix();
    this.applyRendererResolution();
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const targetTag = (e.target as HTMLElement | null)?.tagName;
    const isInputFocused = targetTag === 'INPUT' || targetTag === 'TEXTAREA';
    if (isInputFocused) return;

    const isGameActive = this.mode === 'playing' || this.pointerLocked;

    // Intercept and suppress destructive browser shortcuts (Ctrl+W, Ctrl+R, F5, Ctrl+S/P/A/D, F3, Tab, Space, Arrows, F11)
    if (shouldSuppressBrowserKey(e, isGameActive, isInputFocused)) {
      e.preventDefault();
    }

    if (e.code === 'F11') {
      e.preventDefault();
      if (!e.repeat) {
        void this.toggleFullscreen();
      }
      return;
    }

    if (e.code === 'F3') {
      e.preventDefault();
      if (!e.repeat && this.mode === 'playing') {
        this.callbacks.onDebugToggle();
      }
      return;
    }

    if (
      e.code === 'KeyM' &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.repeat &&
      this.mode === 'playing' &&
      this.openContainer === null &&
      !this.chatOpen
    ) {
      const nextMuted = !this.settings.muted;
      this.updateSettings({ muted: nextMuted });
      this.callbacks.onToast(nextMuted ? 'Audio muted' : 'Audio unmuted');
      return;
    }

    if (this.mode === 'title') {
      return;
    }

    if (this.chatOpen) {
      return;
    }

    if (
      e.code === 'Escape' ||
      (e.code === 'KeyP' && !e.ctrlKey && !e.metaKey && !e.repeat && this.openContainer === null)
    ) {
      e.preventDefault();
      if (this.openContainer !== null) {
        this.requestSafeCloseContainer();
      } else if (this.mode === 'playing') {
        this.callbacks.onModeRequest('paused');
      } else if (this.mode === 'paused') {
        this.callbacks.onModeRequest('playing');
      }
      return;
    }

    if (this.mode !== 'playing') return;

    if (e.code === 'KeyE' && !e.ctrlKey && !e.metaKey && !e.repeat) {
      e.preventDefault();
      if (this.openContainer !== null) {
        this.requestSafeCloseContainer();
      } else {
        this.setOpenContainer({ type: 'inventory' });
      }
      return;
    }

    if (e.code === 'KeyL' && !e.ctrlKey && !e.metaKey && !e.repeat) {
      e.preventDefault();
      if (this.openContainer?.type === 'advancements') {
        this.requestSafeCloseContainer();
      } else if (this.openContainer === null) {
        this.setOpenContainer({ type: 'advancements' });
      }
      return;
    }

    if (this.openContainer !== null) return;

    if (!this.keysHeld.has(e.code)) {
      this.keysHeld.add(e.code);

      const isSprintKey =
        this.settings.sprintKey === 'r'
          ? e.code === 'KeyR'
          : e.code === 'ControlLeft' || e.code === 'ControlRight';

      if (isSprintKey && !e.repeat) {
        this.sprintToggled = !this.sprintToggled;
        if (!this.sprintToggled) {
          this.doubleTapSprinting = false;
        }
      } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        this.sprintToggled = false;
        this.doubleTapSprinting = false;
        this.touchSprintLatched = false;
      } else if (e.code === 'KeyW') {
        const now = performance.now();
        if (now - this.lastWTap < 280) {
          this.doubleTapSprinting = true;
          this.sprintToggled = true;
          this.lastWTap = 0;
        } else {
          this.lastWTap = now;
        }
      } else if (e.code === 'Space') {
        const now = performance.now();
        if (this.gameMode === 'creative' && now - this.lastSpaceTap < 270) {
          this.toggleFlying();
          this.lastSpaceTap = 0;
        } else {
          this.lastSpaceTap = now;
          this.jumpQueued = true;
        }
      } else if (e.code === 'KeyQ' && !e.ctrlKey && !e.metaKey) {
        this.dropSelectedItem();
      } else if (e.code === 'KeyF' && !e.ctrlKey && !e.metaKey) {
        this.toggleFlying();
      } else if (e.code === 'KeyT' && !e.ctrlKey && !e.metaKey && !e.repeat) {
        e.preventDefault();
        this.callbacks.onChatOpenRequest?.();
      } else if (e.code === 'KeyX' && !e.ctrlKey && !e.metaKey) {
        this.breakTargetedBlockImmediate();
      } else if (e.code === 'KeyB' && !e.ctrlKey && !e.metaKey) {
        this.interactOrPlace();
      } else if (e.code.startsWith('Digit') && !e.ctrlKey && !e.metaKey) {
        const num = Number(e.code.replace('Digit', ''));
        if (num >= 1 && num <= 9) {
          this.selectSlot(num - 1);
        }
      }
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keysHeld.delete(e.code);
    if (e.code === 'KeyW') {
      this.doubleTapSprinting = false;
      this.sprintToggled = false;
    }
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (this.mode !== 'playing' || this.openContainer !== null) return;
    if (e.target !== this.renderer.domElement) return;
    this.audio.unlock();

    if (e.button === 0) {
      const hitMob = this.tryAttackTargetedMob();
      this.swingProgress = 1.0;
      if (!hitMob) {
        this.leftMouseHeld = true;
      }
      if (!this.pointerLocked) {
        this.dragLooking = true;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        this.requestPointerLock();
      }
    } else if (e.button === 2) {
      const handledImmediate = this.interactOrPlace(false);
      if (!handledImmediate) {
        this.rightMouseHeld = true;
      }
    }
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (this.mode !== 'playing' || this.openContainer !== null) return;
    const sens = 0.0022 * this.settings.mouseSensitivity;

    if (this.pointerLocked) {
      applyClampedMouseLook(
        this.player.yaw,
        this.player.pitch,
        e.movementX,
        e.movementY,
        sens,
        _lookScratch,
      );
      this.player.yaw = _lookScratch.yaw;
      this.player.pitch = _lookScratch.pitch;
    } else if (this.dragLooking) {
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      applyClampedMouseLook(
        this.player.yaw,
        this.player.pitch,
        dx,
        dy,
        sens * 1.4,
        _lookScratch,
      );
      this.player.yaw = _lookScratch.yaw;
      this.player.pitch = _lookScratch.pitch;
    }
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.leftMouseHeld = false;
    } else if (e.button === 2) {
      if (this.bowCharge >= 0.15) {
        const slot = this.inventory[this.activeSlot];
        if (slot?.id === BlockId.Bow) {
          this.firePlayerBow(this.bowCharge);
        }
      }
      this.rightMouseHeld = false;
      this.bowCharge = 0;
      this.isBlocking = false;
      this.eatingProgress = 0;
      this.eatChewTimer = 0;
      this.handBowStringMesh.position.z = 0.13;
      this.hudDirty = true;
    }
    this.dragLooking = false;
  };

  private onWheel = (e: WheelEvent): void => {
    if (this.mode !== 'playing' || this.openContainer !== null) return;
    if (Math.abs(e.deltaY) < 4) return;
    this.selectSlot(this.activeSlot + (e.deltaY > 0 ? 1 : -1));
  };

  private onContextMenu = (e: MouseEvent): void => {
    if (this.mode === 'playing' || e.target === this.renderer.domElement) {
      e.preventDefault();
    }
  };

  private onPointerLockChange = (): void => {
    const wasLocked = this.pointerLocked;
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    this.pointerLockPending = false;
    // Auto-recover stuck keys whenever pointer lock exits
    if (!this.pointerLocked) {
      if (wasLocked && !this.programmaticPointerUnlock) {
        this.lastUserPointerLockExitMs = performance.now();
      }
      this.programmaticPointerUnlock = false;
      this.resetAllInputs();
    }
    this.hudDirty = true;
  };

  private onPointerLockError = (): void => {
    this.pointerLockPending = false;
  };

  private onWindowBlur = (): void => {
    this.resetAllInputs();
    if (document.pointerLockElement) {
      this.exitPointerLockSafely();
    }
    if (this.mode === 'playing') {
      this.callbacks.onModeRequest('paused');
    }
  };

  private onVisibilityChange = (): void => {
    if (!document.hidden) return;
    this.onWindowBlur();
  };

  private onFullscreenChange = (): void => {
    this.isFullscreen = Boolean(document.fullscreenElement);
    if (!this.isFullscreen) {
      unlockGameKeyboard();
    }
    this.hudDirty = true;
  };

  private onContextLost = (e: Event): void => {
    e.preventDefault();
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown, { capture: true, passive: false });
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener('contextmenu', this.onContextMenu, { capture: true });
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    document.addEventListener('pointerlockerror', this.onPointerLockError);
    document.addEventListener('fullscreenchange', this.onFullscreenChange);

    const dom = this.renderer.domElement;
    dom.addEventListener('mousedown', this.onMouseDown);
    dom.addEventListener('wheel', this.onWheel, { passive: true });
    dom.addEventListener('webglcontextlost', this.onContextLost);
  }

  dispose(): void {
    this.disposed = true;
    if (this.sleepTimerId !== null) {
      window.clearTimeout(this.sleepTimerId);
      this.sleepTimerId = null;
    }
    unlockGameKeyboard();
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();

    window.removeEventListener('keydown', this.onKeyDown, { capture: true });
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('blur', this.onWindowBlur);
    window.removeEventListener('contextmenu', this.onContextMenu, { capture: true });
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    document.removeEventListener('pointerlockerror', this.onPointerLockError);
    document.removeEventListener('fullscreenchange', this.onFullscreenChange);

    const dom = this.renderer.domElement;
    dom.removeEventListener('mousedown', this.onMouseDown);
    dom.removeEventListener('wheel', this.onWheel);
    dom.removeEventListener('webglcontextlost', this.onContextLost);

    this.clearDynamicEntities();
    this.chunkQueue.reset();
    for (const entry of this.chunkMeshes.values()) {
      this.disposeChunkEntry(entry);
    }
    this.chunkMeshes.clear();

    // Note: Do NOT dispose cached procedural atlas textures (reused by getCachedProceduralAtlas)
    this.opaqueMat.dispose();
    this.translucentMat.dispose();
    this.cutoutMat.dispose();
    this.entityBlockMat.dispose();
    this.envTarget.dispose();
    this.crackMesh.geometry.dispose();
    this.crackMat.dispose();
    this.handBlockGeo.dispose();
    (this.handBlockMesh.material as THREE.Material).dispose();
    this.offhandBlockGeo.dispose();
    (this.offhandBlockMesh.material as THREE.Material).dispose();
    this.handArmMesh.geometry.dispose();
    (this.handArmMesh.material as THREE.Material).dispose();
    for (let i = 0; i < this.handToolGeos.length; i++) {
      this.handToolGeos[i].dispose();
    }
    this.handToolHandleMat.dispose();
    this.handToolHeadMat.dispose();
    this.torchStickInstanced.geometry.dispose();
    (this.torchStickInstanced.material as THREE.Material).dispose();
    this.torchFlameInstanced.geometry.dispose();
    (this.torchFlameInstanced.material as THREE.Material).dispose();
    this.redstoneDustInstanced.geometry.dispose();
    (this.redstoneDustInstanced.material as THREE.Material).dispose();
    this.leverBaseInstanced.geometry.dispose();
    (this.leverBaseInstanced.material as THREE.Material).dispose();
    this.leverHandleInstanced.geometry.dispose();
    (this.leverHandleInstanced.material as THREE.Material).dispose();
    this.audio.setRainActive(false);
    this.chestLidGeo.dispose();
    this.chestLatchGeo.dispose();
    this.rainLines.geometry.dispose();
    (this.rainLines.material as THREE.Material).dispose();
    this.pressurePlateInstanced.geometry.dispose();
    (this.pressurePlateInstanced.material as THREE.Material).dispose();
    this.mobVisuals.dispose();
    this.remotePlayers.dispose();
    this.dragonRig.dispose();
    this.endCrystalPool.dispose();
    this.dragonBreathPool.dispose();
    this.thrownOrbPool.dispose();
    this.xpOrbs.dispose();
    this.defaultDropGeo.dispose();
    for (const geo of this.dropGeometries.values()) {
      geo.dispose();
    }
    this.dropGeometries.clear();
    this.selectionBox.geometry.dispose();
    (this.selectionBox.material as THREE.Material).dispose();
    this.particleMesh.geometry.dispose();
    (this.particleMesh.material as THREE.Material).dispose();
    this.cloudsMesh.geometry.dispose();
    this.cloudMat.dispose();
    this.starsMesh.geometry.dispose();
    this.starsMat.dispose();
    this.sunMesh.geometry.dispose();
    (this.sunMesh.material as THREE.Material).dispose();
    this.moonMesh.geometry.dispose();
    (this.moonMesh.material as THREE.Material).dispose();

    this.renderer.dispose();
    dom.remove();
  }
}
