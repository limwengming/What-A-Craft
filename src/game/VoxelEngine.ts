import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { VoxelAudio } from './audio';
import {
  ADVANCEMENTS,
  AdvancementTier,
  BlockId,
  createInitialStats,
  createStarterInventory,
  GameMode,
  getBlockDef,
  getMeleeAttackDamage,
  getMiningSpeedMultiplier,
  InventorySlot,
  WorldStats,
} from './blocks';
import { ChunkWorkQueue } from './chunkQueue';
import {
  addItemToSlots,
  consumeItemFromSlot,
  damageToolInSlot,
  FurnaceState,
  stepFurnace,
} from './crafting';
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
  ChunkMeshResult,
  RedstonePropPlacement,
  TorchPlacement,
  VoxelLightUniforms,
} from './mesher';
import { detectMobileTouchDevice, triggerHaptic } from './mobile';
import { MobVisualPool } from './mobMeshes';
import {
  attackMob,
  createMobPool,
  createMobStepEvents,
  getMobDisplayName,
  MobEntity,
  MobStepEvents,
  raycastMobs,
  shearSheep,
  spawnMobInPool,
  stepMobs,
} from './mobs';
import { MpBlockEdit, MpSoundPayload } from './multiplayerClient';
import { RemotePlayerPool, RemotePlayerSnapshot } from './remotePlayers';
import {
  applyPlayerDamage,
  blockIntersectsPlayer,
  createInitialPlayerState,
  createPhysicsEvents,
  getCardinalFacing,
  MAX_HEALTH,
  MAX_HUNGER,
  PhysicsStepEvents,
  PlayerInput,
  PlayerState,
  resolveDoorPlayerOverlap,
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
  packChunkKey,
  RaycastHit,
  raycastVoxelInto,
  TorchAttach,
  unpackChunkX,
  unpackChunkZ,
  VoxelWorld,
  worldToChunkCoord,
} from './world';

export type GameModeState = 'title' | 'playing' | 'paused' | 'gameover';
export type OpenContainerState =
  | null
  | { type: 'inventory' }
  | { type: 'crafting_table' }
  | { type: 'chest'; pos: [number, number, number]; isDouble?: boolean }
  | { type: 'furnace'; pos: [number, number, number] }
  | { type: 'advancements' };

export type EngineSettings = PersistedSettings;

export interface HudSnapshot {
  worldId: string;
  worldName: string;
  seed: string;
  gameMode: GameMode;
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
  pointerLocked: boolean;
  isFullscreen: boolean;
  stats: WorldStats;
  advancements: string[];
}

export interface VoxelEngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onInventoryChange: (inventory: Array<InventorySlot | null>, activeSlot: number) => void;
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
}

interface ChunkMeshEntry {
  cx: number;
  cz: number;
  opaqueMesh: THREE.Mesh | null;
  translucentMesh: THREE.Mesh | null;
  cutoutMesh: THREE.Mesh | null;
  torches: TorchPlacement[];
  redstoneProps: RedstonePropPlacement[];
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

const PARTICLE_POOL_SIZE = 220;
const TORCH_LIGHT_POOL_SIZE = 8;
const MAX_INSTANCED_TORCHES = 512;
const MAX_REDSTONE_PROPS = 512;
const MAX_DROPS = 64;
const CHUNK_FRAME_BUDGET_MS = 3.0; // Hard 3ms per-frame budget for chunk generation & meshing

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
  const uvAttr = geo.getAttribute('uv') as THREE.BufferAttribute;
  const sideTile = def.tiles.side;
  const frontTile = def.tiles.front ?? sideTile;
  const faceTiles = [sideTile, sideTile, def.tiles.top, def.tiles.bottom, frontTile, sideTile];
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

export class VoxelEngine {
  private readonly container: HTMLElement;
  private readonly callbacks: VoxelEngineCallbacks;
  private readonly isSoftwareGl: boolean;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly envTarget: THREE.WebGLRenderTarget;
  private readonly atlas: AtlasBundle;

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
  private readonly handSwordGroup: THREE.Group;
  private readonly handShovelGroup: THREE.Group;
  private readonly handShearsGroup: THREE.Group;
  private readonly handToolHandleMat: THREE.MeshStandardMaterial;
  private readonly handToolHeadMat: THREE.MeshStandardMaterial;
  private readonly handToolGeos: THREE.BufferGeometry[] = [];

  private readonly particleMesh: THREE.InstancedMesh;
  private readonly particles: ParticleSlot[] = [];
  private particleCursor = 0;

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

  // Pooled 3D mobs (zero GC inside requestAnimationFrame)
  private readonly mobPool: MobEntity[] = createMobPool();
  private readonly mobEvents: MobStepEvents = createMobStepEvents();
  private readonly mobVisuals: MobVisualPool;
  private readonly remotePlayers: RemotePlayerPool;
  private targetMob: MobEntity | null = null;
  private mobSpawnTimer = 0;

  private multiplayerActive = false;
  private chatOpen = false;
  private readonly pendingNetEdits: MpBlockEdit[] = [];
  private readonly pendingNetEditIndex = new Map<string, number>();

  // Pooled 3D dropped items (zero geometry/mesh allocations during mining & combat)
  private readonly entityGroup = new THREE.Group();
  private readonly primedTnts: PrimedTntEntity[] = [];
  private readonly fallingBlocks: FallingBlockEntity[] = [];
  private readonly dropPool: PooledDropItem[] = [];
  private readonly dropGeometries = new Map<BlockId, THREE.BoxGeometry>();
  private readonly defaultDropGeo: THREE.BoxGeometry;

  private lavaDamageCooldown = 0;
  private cactusDamageCooldown = 0;
  private waterFlowTimer = 0;
  private climbSwimBobDist = 0;
  private lastFurnacePushMs = 0;

  private readonly chunkGroup = new THREE.Group();
  private readonly chunkMeshes = new Map<number, ChunkMeshEntry>();
  private readonly chunkQueue = new ChunkWorkQueue();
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
    this.settings = sanitizeSettings(initialSettings, detectMobileTouchDevice() ? 6 : 12);
    this.audio.setVolume(this.settings.volume);
    this.audio.setMusicVolume(this.settings.musicVolume);
    this.audio.setMuted(this.settings.muted);
    this.callbacks.onLoadProgress?.(18, 'Loading Resources & Texture Atlas...');

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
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
    this.camera = new THREE.PerspectiveCamera(this.currentFov, width / height, 0.08, 240);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    this.renderer.setSize(width, height, false);

    // Studio RoomEnvironment reflection map
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envTarget.texture;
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

    // Pooled warm point lights for nearest torches (capped to 5 for 60 FPS)
    for (let i = 0; i < TORCH_LIGHT_POOL_SIZE; i++) {
      const pl = new THREE.PointLight(0xffb552, 0, 12, 2);
      pl.visible = false;
      this.scene.add(pl);
      this.torchLights.push(pl);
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

    // Crisp thin black wireframe selection outline on targeted block
    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.006, 1.006, 1.006));
    this.selectionBox = new THREE.LineSegments(
      edges,
      new THREE.LineBasicMaterial({ color: 0x111317, transparent: true, opacity: 0.92 }),
    );
    this.selectionBox.visible = false;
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

    // 4. 3D Iron Shears (crossed iron blades + dark grip handles)
    this.handShearsGroup = new THREE.Group();
    addToolPart(this.handShearsGroup, 0.036, 0.14, 0.08, 0, -0.09, -0.055, this.handToolHandleMat, 0.2, 0);
    addToolPart(this.handShearsGroup, 0.036, 0.14, 0.08, 0, -0.09, 0.055, this.handToolHandleMat, -0.2, 0);
    addToolPart(this.handShearsGroup, 0.032, 0.26, 0.055, 0, 0.1, -0.038, this.handToolHeadMat, -0.28, 0);
    addToolPart(this.handShearsGroup, 0.032, 0.26, 0.055, 0, 0.1, 0.038, this.handToolHeadMat, 0.28, 0);
    this.handShearsGroup.visible = false;
    this.handToolGroup.add(this.handShearsGroup);

    this.handToolGroup.visible = false;

    this.handGroup.add(this.handBlockMesh);
    this.handGroup.add(this.handArmMesh);
    this.handGroup.add(this.handToolGroup);
    this.handGroup.position.set(0.46, -0.36, -0.64);
    this.handGroup.rotation.set(0.22, -0.58, 0.08);
    this.handGroup.visible = false;
    this.camera.add(this.handGroup);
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
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.particleMesh);

    // Initialize world & player
    this.callbacks.onLoadProgress?.(64, 'Generating Terrain, Caves & Villages...');
    this.world = new VoxelWorld(initialSeed);
    this.bindWorldDeltaEmitter();
    this.player = createInitialPlayerState(this.world);
    this.rebuildInitialWorld();
    this.updateSkyAndLighting(0);
    this.updateClouds(0);

    this.callbacks.onLoadProgress?.(86, 'Pre-compiling WebGL Shaders...');
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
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

    for (let i = 0; i < this.mobPool.length; i++) {
      this.mobPool[i].active = false;
    }
    this.mobVisuals.syncAll(this.mobPool, 0);
    this.targetMob = null;
    this.plateStates.clear();
  }

  private populateInitialMobs(): void {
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

    // Spawn 2 Zombies tucked in dark caves or shaded outskirts (not right on top of spawn)
    let zombiesSpawned = 0;
    for (let attempt = 0; attempt < 28 && zombiesSpawned < 2; attempt++) {
      const ang = (attempt / 28) * Math.PI * 2 + 0.6;
      const dist = 16 + (attempt % 4) * 4;
      const zx = Math.floor(px + Math.cos(ang) * dist);
      const zz = Math.floor(pz + Math.sin(ang) * dist);
      // Prefer underground cave air pocket below Y=32
      let placed = false;
      for (let zy = 8; zy <= 30; zy++) {
        if (
          this.world.isSolidInt(zx, zy - 1, zz) &&
          this.world.getBlockInt(zx, zy, zz) === BlockId.Air &&
          this.world.getBlockInt(zx, zy + 1, zz) === BlockId.Air
        ) {
          spawnMobInPool(this.mobPool, 'zombie', zx + 0.5, zy + 0.05, zz + 0.5);
          zombiesSpawned++;
          placed = true;
          break;
        }
      }
      if (!placed && attempt >= 20) {
        const sy = this.world.findSurfaceY(zx + 0.5, zz + 0.5);
        if (this.world.getBlockInt(zx, sy - 1, zz) !== BlockId.Water) {
          spawnMobInPool(this.mobPool, 'zombie', zx + 0.5, sy + 0.05, zz + 0.5);
          zombiesSpawned++;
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

  private commitChunkMesh(key: number, cx: number, cz: number, builtGeo: ChunkMeshResult): void {
    const existing = this.chunkMeshes.get(key);
    if (existing) {
      this.disposeChunkEntry(existing);
    }

    let opaqueMesh: THREE.Mesh | null = null;
    let translucentMesh: THREE.Mesh | null = null;
    let cutoutMesh: THREE.Mesh | null = null;

    if (builtGeo.opaque) {
      opaqueMesh = new THREE.Mesh(builtGeo.opaque, this.opaqueMat);
      opaqueMesh.position.set(cx * CHUNK_SIZE, 0, cz * CHUNK_SIZE);
      opaqueMesh.castShadow = !this.isSoftwareGl && this.settings.shadowsEnabled;
      opaqueMesh.receiveShadow = !this.isSoftwareGl && this.settings.shadowsEnabled;
      this.chunkGroup.add(opaqueMesh);
    }

    if (builtGeo.translucent) {
      translucentMesh = new THREE.Mesh(builtGeo.translucent, this.translucentMat);
      translucentMesh.position.set(cx * CHUNK_SIZE, 0, cz * CHUNK_SIZE);
      translucentMesh.renderOrder = 2;
      this.chunkGroup.add(translucentMesh);
    }

    if (builtGeo.cutout) {
      cutoutMesh = new THREE.Mesh(builtGeo.cutout, this.cutoutMat);
      cutoutMesh.position.set(cx * CHUNK_SIZE, 0, cz * CHUNK_SIZE);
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
    });
    this.torchesDirty = true;
    this.redstonePropsDirty = true;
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
        }
      }
      this.chunkQueue.pruneOutOfRange(pCx, pCz, evictRange);
    }

    // 3. Strictly 1 chunk GPU mesh commit per frame (priority player edit takes precedence over background stream)
    let uploadedThisFrame = false;
    const prioKey = this.chunkQueue.popPriorityDirty();
    if (prioKey !== undefined) {
      const cx = unpackChunkX(prioKey);
      const cz = unpackChunkZ(prioKey);
      if (this.world.hasChunk(cx, cz)) {
        this.world.dirtyChunks.delete(prioKey);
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

    // 4. Time-sliced background generation / meshing strictly bounded to CHUNK_FRAME_BUDGET_MS (4ms)
    if (performance.now() - startMs >= CHUNK_FRAME_BUDGET_MS) return;

    // Build at most 1 dirty background chunk into readyUploads if upload buffer has room
    if (this.chunkQueue.readyUploads.length < 3 && this.world.dirtyChunks.size > 0) {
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
          if (!uploadedThisFrame) {
            this.commitChunkMesh(dirtyKey, cx, cz, result);
            uploadedThisFrame = true;
          } else {
            this.chunkQueue.pushReadyUpload({ key: dirtyKey, cx, cz, result });
          }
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

      // Base torch transform
      _mat4.compose(_tempVecA.set(t.x + ox, t.y + oy, t.z + oz), _quat, _scale);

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

  /** Zero-allocation top-K selection for nearest torch point lights */
  private updateTorchLights(elapsedSec: number): void {
    if (this.torchesDirty) {
      this.rebuildTorchInstances();
    }

    const total = this.allTorches.length;
    if (total === 0) {
      for (let i = 0; i < TORCH_LIGHT_POOL_SIZE; i++) {
        this.torchLights[i].visible = false;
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

      // Insertion sort into fixed 5-slot scratch buffer (zero heap allocations)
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
        light.visible = false;
        continue;
      }
      const t = this.allTorches[idx];
      light.visible = true;
      light.position.set(t.x + 0.5, t.y + 0.8, t.z + 0.5);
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

    for (let i = 0; i < this.allRedstoneProps.length; i++) {
      const prop = this.allRedstoneProps[i];
      const key = blockKey(prop.x, prop.y, prop.z);

      if (prop.id === BlockId.RedstoneDust && dustCount < MAX_REDSTONE_PROPS) {
        const power = this.redstonePowerMap.get(key) ?? 0;
        _scale.set(1, 1, 1);
        _mat4.compose(_tempVecA.set(prop.x + 0.5, prop.y + 0.025, prop.z + 0.5), _quat.identity(), _scale);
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
        _mat4.compose(_tempVecA.set(prop.x + 0.5, prop.y + 0.07, prop.z + 0.5), _quat.identity(), _scale);
        this.leverBaseInstanced.setMatrixAt(leverCount, _mat4);

        _euler.set(on ? 0.62 : -0.62, 0, 0, 'XYZ');
        _quat.setFromEuler(_euler);
        _mat4.compose(_tempVecA.set(prop.x + 0.5, prop.y + 0.12, prop.z + 0.5), _quat, _scale);
        _mat4Sub.makeTranslation(0, 0.24, 0);
        _mat4Sub.premultiply(_mat4);
        this.leverHandleInstanced.setMatrixAt(leverCount, _mat4Sub);
        leverCount++;
      } else if (prop.id === BlockId.PressurePlate && plateCount < MAX_REDSTONE_PROPS) {
        const pressed = this.plateStates.get(key) === true;
        _scale.set(1, pressed ? 0.35 : 1, 1);
        _mat4.compose(
          _tempVecA.set(prop.x + 0.5, prop.y + (pressed ? 0.016 : 0.045), prop.z + 0.5),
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
      this.handSwordGroup.visible = def.toolKind === 'sword';
      this.handShovelGroup.visible = def.toolKind === 'shovel';
      this.handShearsGroup.visible = def.toolKind === 'shears';

      const isIron =
        slot.id === BlockId.IronPickaxe ||
        slot.id === BlockId.IronSword ||
        slot.id === BlockId.IronShovel ||
        slot.id === BlockId.Shears;
      const isWood =
        slot.id === BlockId.WoodPickaxe ||
        slot.id === BlockId.WoodSword ||
        slot.id === BlockId.WoodShovel;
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
  }

  private spawnParticles(bx: number, by: number, bz: number, colorHex: number, count = 14, speed = 4.2): void {
    _color.setHex(colorHex);
    for (let i = 0; i < count; i++) {
      const idx = this.particleCursor;
      const slot = this.particles[idx];
      this.particleCursor = (this.particleCursor + 1) % PARTICLE_POOL_SIZE;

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
      this.particleMesh.setColorAt(idx, _colorTint);
    }
    if (this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  private updateParticles(dt: number): void {
    let anyChanged = false;
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyChanged = true;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        _scale.set(0, 0, 0);
        _mat4.compose(_tempVecA.set(0, -100, 0), _quat.identity(), _scale);
        this.particleMesh.setMatrixAt(i, _mat4);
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
      _mat4.compose(_tempVecA.set(p.x, p.y, p.z), _quat, _scale);
      this.particleMesh.setMatrixAt(i, _mat4);
    }
    if (anyChanged) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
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
        mesh.position.set(x + 0.5, cy + 0.5, z + 0.5);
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
    mesh.position.set(bx + 0.5, by + 0.5, bz + 0.5);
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
    const cx = Math.floor(tnt.x);
    const cy = Math.floor(tnt.y);
    const cz = Math.floor(tnt.z);
    const res = this.world.explodeSphere(cx, cy, cz, 3.6);

    this.audio.playExplosion();
    if (this.multiplayerActive) {
      this.callbacks.onLocalSound?.({ kind: 'explosion', x: tnt.x, y: tnt.y, z: tnt.z });
    }
    this.cameraShake = Math.min(1.0, this.cameraShake + 0.75);
    this.spawnParticles(tnt.x - 0.5, tnt.y - 0.5, tnt.z - 0.5, 0xffaa33, 24, 9.5);
    this.spawnParticles(tnt.x - 0.5, tnt.y - 0.5, tnt.z - 0.5, 0x55585f, 18, 7.5);

    for (let dx = -4; dx <= 4; dx++) {
      for (let dz = -4; dz <= 4; dz++) {
        this.checkGravityColumn(cx + dx, cy + 1, cz + dz);
      }
    }

    for (let i = 0; i < res.chainedTnt.length; i++) {
      const [tx, ty, tz] = res.chainedTnt[i];
      this.igniteTntAt(tx, ty, tz, 0.65);
    }

    // Prioritize crater chunks smoothly (staggered 1/frame via priority queue)
    this.prioritizeEditedChunkAt(cx, cz);
    this.prioritizeEditedChunkAt(cx - 4, cz);
    this.prioritizeEditedChunkAt(cx + 4, cz);
    this.prioritizeEditedChunkAt(cx, cz - 4);
    this.prioritizeEditedChunkAt(cx, cz + 4);

    const dist = Math.hypot(this.player.x - tnt.x, this.player.y + 0.9 - tnt.y, this.player.z - tnt.z);
    if (dist < 6.5) {
      const falloff = 1 - dist / 6.5;
      const nx = (this.player.x - tnt.x) / Math.max(0.2, dist);
      const nz = (this.player.z - tnt.z) / Math.max(0.2, dist);
      this.player.vx += nx * falloff * 12;
      this.player.vy = Math.max(this.player.vy, falloff * 8.5);
      this.player.vz += nz * falloff * 12;

      const dmg = applyPlayerDamage(this.player, Math.ceil(falloff * 14), this.gameMode);
      if (dmg > 0) {
        this.audio.playHurt();
        if (this.player.dead) {
          this.callbacks.onModeRequest('gameover');
        }
      }
    }

    this.stats.tntDetonated += 1;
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
    target.mesh.position.set(x, y, z);
    target.mesh.visible = true;
  }

  dropSelectedItem(): boolean {
    const slot = this.inventory[this.activeSlot];
    if (!slot || slot.count <= 0) return false;

    this.camera.getWorldDirection(_dir);
    const id = slot.id;

    if (this.gameMode === 'survival') {
      this.inventory = consumeItemFromSlot(this.inventory, this.activeSlot, 1);
      this.callbacks.onInventoryChange(this.inventory, this.activeSlot);
      this.updateHeldItemVisual();
    }

    this.spawnDroppedItem(
      id,
      1,
      this.camera.position.x + _dir.x * 0.7,
      this.camera.position.y - 0.15,
      this.camera.position.z + _dir.z * 0.7,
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
    this.camera.getWorldDirection(_dir);
    this.spawnDroppedItem(
      item.id,
      item.count,
      this.camera.position.x + _dir.x * 0.85,
      this.camera.position.y - 0.15,
      this.camera.position.z + _dir.z * 0.85,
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
      tnt.mesh.position.set(tnt.x, tnt.y, tnt.z);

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
        fb.mesh.position.set(fb.x, fb.y, fb.z);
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
      item.mesh.position.set(item.x, item.y + Math.sin(item.age * 4.0) * 0.075, item.z);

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

  private updateMobsAndSpawning(dt: number, elapsedSec: number): void {
    const events = stepMobs(
      this.mobPool,
      this.world,
      this.player,
      this.timeOfDay,
      dt,
      this.gameMode,
      this.mobEvents,
    );

    if (events.playerDamaged > 0) {
      this.audio.playHurt();
      this.cameraShake = Math.min(1, this.cameraShake + 0.35);
      this.hudDirty = true;
    }
    if (events.playerDied) {
      this.callbacks.onModeRequest('gameover');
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
      this.audio.playMobDeath();
    }

    // Emit ember particles for zombies burning in direct sunlight
    if (events.zombieBurned && Math.random() < 0.28) {
      for (let i = 0; i < this.mobPool.length; i++) {
        const m = this.mobPool[i];
        if (m.active && m.onFire) {
          this.spawnParticles(m.x - 0.5, m.y + 0.9, m.z - 0.5, 0xff7a1a, 2, 2.2);
        }
      }
    }

    // Periodic ambient mob spawner (keeps meadow & caves lively while honoring pool caps)
    this.mobSpawnTimer += dt;
    if (this.mobSpawnTimer >= 6.5) {
      this.mobSpawnTimer = 0;
      let passiveCount = 0;
      let zombieCount = 0;
      for (let i = 0; i < this.mobPool.length; i++) {
        const m = this.mobPool[i];
        if (!m.active) continue;
        if (m.kind === 'zombie') zombieCount++;
        else passiveCount++;
      }

      const isNight = this.timeOfDay < 0.2 || this.timeOfDay > 0.74;
      const skyBright = this.lightUniforms.uSkyBrightness.value;
      const ang = Math.random() * Math.PI * 2;
      const dist = 16 + Math.random() * 12;
      const sx = Math.floor(this.player.x + Math.cos(ang) * dist);
      const sz = Math.floor(this.player.z + Math.sin(ang) * dist);

      if (passiveCount < 7 && !isNight) {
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
      } else if (zombieCount < 5) {
        if (isNight) {
          const sy = this.world.findSurfaceY(sx + 0.5, sz + 0.5);
          const ground = this.world.getBlockInt(sx, sy - 1, sz);
          if (
            ground !== BlockId.Water &&
            ground !== BlockId.Lava &&
            isDarkEnoughForHostileMob(this.world, sx, sy, sz, skyBright)
          ) {
            spawnMobInPool(this.mobPool, 'zombie', sx + 0.5, sy + 0.05, sz + 0.5);
          }
        } else {
          // Daytime: spawn zombies inside dark unlit caves or enclosed roofed structures
          const maxSearchY = Math.min(48, Math.floor(this.player.y + 8));
          for (let zy = 8; zy <= maxSearchY; zy++) {
            if (
              this.world.isSolidInt(sx, zy - 1, sz) &&
              this.world.getBlockInt(sx, zy, sz) === BlockId.Air &&
              this.world.getBlockInt(sx, zy + 1, sz) === BlockId.Air &&
              isDarkEnoughForHostileMob(this.world, sx, zy, sz, skyBright)
            ) {
              spawnMobInPool(this.mobPool, 'zombie', sx + 0.5, zy + 0.05, sz + 0.5);
              break;
            }
          }
        }
      }
    }

    this.mobVisuals.syncAll(this.mobPool, elapsedSec);

    // Track targeted mob under crosshair for HUD nameplate + HP bar
    this.camera.getWorldDirection(_dir);
    const mobHit = raycastMobs(
      this.mobPool,
      this.camera.position.x,
      this.camera.position.y,
      this.camera.position.z,
      _dir.x,
      _dir.y,
      _dir.z,
      4.4,
    );
    const nextTarget =
      mobHit && (!this.hasRayHit || mobHit.distance <= this.rayHitScratch.distance + 0.2)
        ? mobHit.mob
        : null;
    if (nextTarget !== this.targetMob) {
      this.targetMob = nextTarget;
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
    this.camera.getWorldDirection(_dir);
    const mobHit = raycastMobs(
      this.mobPool,
      this.camera.position.x,
      this.camera.position.y,
      this.camera.position.z,
      _dir.x,
      _dir.y,
      _dir.z,
      4.4,
    );
    if (!mobHit) return false;
    if (this.hasRayHit && mobHit.distance > this.rayHitScratch.distance + 0.25) return false;

    const heldId = this.inventory[this.activeSlot]?.id ?? null;
    const damage = getMeleeAttackDamage(heldId);
    const mob = mobHit.mob;
    const res = attackMob(mob, damage, _dir.x, _dir.z);

    this.swingProgress = 1.0;
    this.spawnParticles(mob.x - 0.5, mob.y + mob.height * 0.55, mob.z - 0.5, 0xd83232, 10, 4.5);
    this.wearActiveTool(1);

    if (res.killed) {
      this.audio.playMobDeath();
      this.stats.mobsSlain += 1;
      if (mob.kind === 'zombie') {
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
    // Authentic smooth ~12-minute full day/night cycle at 1x speed
    if (this.settings.dayCycleEnabled && this.mode === 'playing') {
      this.timeOfDay = (this.timeOfDay + (dt * this.settings.dayCycleSpeed) / 720) % 1;
    }

    const sunAngle = this.timeOfDay * Math.PI * 2;
    const sunElevation = Math.sin(sunAngle);
    const sunHoriz = Math.cos(sunAngle);

    const anchorX = this.mode === 'title' ? -6 : this.player.x;
    const anchorZ = this.mode === 'title' ? -14 : this.player.z;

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
    const starOpacity = THREE.MathUtils.clamp((nightFactor - 0.25) / 0.65, 0, 0.92);
    this.starsMat.opacity = starOpacity;
    this.starsMesh.visible = starOpacity > 0.02;

    _color.copy(_skyNight).lerp(_skyDay, dayFactor);
    if (twilightFactor > 0) {
      _color.lerp(isSunset ? _skySunset : _skyHorizonDawn, twilightFactor * 0.58);
    }

    if (this.scene.background instanceof THREE.Color) this.scene.background.copy(_color);
    if (this.scene.fog instanceof THREE.Fog) this.scene.fog.color.copy(_color);

    // Tint drifting clouds smoothly with time of day
    this.cloudMat.color.copy(_cloudNight).lerp(_cloudDay, dayFactor);
    if (twilightFactor > 0) {
      this.cloudMat.color.lerp(_cloudDawn, twilightFactor * 0.52);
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
    this.lightUniforms.uSkyBrightness.value = 0.17 + dayFactor * 0.83;

    if (sunElevation >= -0.08) {
      this.sunLight.color.copy(_sunWarm).lerp(_sunDawn, twilightFactor * 0.72);
      this.sunLight.intensity = 0.22 + dayFactor * 1.38;
    } else {
      this.sunLight.color.copy(_moonCool);
      this.sunLight.intensity = 0.06;
    }

    this.hemiLight.color.copy(_hemiSkyNight).lerp(_hemiSkyDay, dayFactor);
    this.hemiLight.groundColor.copy(_hemiGroundNight).lerp(_hemiGroundDay, dayFactor);
    this.hemiLight.intensity = 0.05 + dayFactor * 0.82;

    this.opaqueMat.envMapIntensity = 0.01 + dayFactor * 0.31;
    this.translucentMat.envMapIntensity = 0.04 + dayFactor * 0.66;

    if (this.mode === 'playing' && dt > 0) {
      this.audio.tickAmbientMusic(dt, nightFactor > 0.55);
    }
  }

  private updateClouds(elapsedSec: number): void {
    if (!this.cloudsMesh.visible) return;
    const anchorX = this.mode === 'title' ? -6 : this.player.x;
    const anchorZ = this.mode === 'title' ? -14 : this.player.z;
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

    const camX = this.camera.position.x;
    const camY = this.camera.position.y;
    const camZ = this.camera.position.z;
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

    this.camera.getWorldDirection(_dir);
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
      const bid = this.rayHitScratch.blockId;
      this.selectionBox.visible = true;

      if (bid === BlockId.WoodenDoor || bid === BlockId.WoodenDoorTop) {
        const stateY = bid === BlockId.WoodenDoorTop ? by - 1 : by;
        const edge = getDoorEffectiveEdge(this.world.getBlockState(bx, stateY, bz));
        const t = 0.2;
        if (edge === 0) {
          this.selectionBox.scale.set(1, 1, t);
          this.selectionBox.position.set(bx + 0.5, by + 0.5, bz + 1 - t * 0.5);
        } else if (edge === 1) {
          this.selectionBox.scale.set(1, 1, t);
          this.selectionBox.position.set(bx + 0.5, by + 0.5, bz + t * 0.5);
        } else if (edge === 2) {
          this.selectionBox.scale.set(t, 1, 1);
          this.selectionBox.position.set(bx + 1 - t * 0.5, by + 0.5, bz + 0.5);
        } else {
          this.selectionBox.scale.set(t, 1, 1);
          this.selectionBox.position.set(bx + t * 0.5, by + 0.5, bz + 0.5);
        }
      } else if (
        bid === BlockId.WhiteCarpet ||
        bid === BlockId.RedCarpet ||
        bid === BlockId.BlackCarpet ||
        bid === BlockId.GreenCarpet
      ) {
        this.selectionBox.scale.set(1, 0.08, 1);
        this.selectionBox.position.set(bx + 0.5, by + 0.04, bz + 0.5);
      } else if (bid === BlockId.RedBed || bid === BlockId.RedBedHead) {
        this.selectionBox.scale.set(1, 0.58, 1);
        this.selectionBox.position.set(bx + 0.5, by + 0.29, bz + 0.5);
      } else if (bid === BlockId.OakSlab || bid === BlockId.CobblestoneSlab) {
        const st = this.world.getBlockState(bx, by, bz);
        if (st === 1) {
          this.selectionBox.scale.set(1, 0.51, 1);
          this.selectionBox.position.set(bx + 0.5, by + 0.745, bz + 0.5);
        } else if (st === 2) {
          this.selectionBox.scale.set(1, 1, 1);
          this.selectionBox.position.set(bx + 0.5, by + 0.5, bz + 0.5);
        } else {
          this.selectionBox.scale.set(1, 0.51, 1);
          this.selectionBox.position.set(bx + 0.5, by + 0.255, bz + 0.5);
        }
      } else if (bid === BlockId.Ladder) {
        const wall = this.world.getBlockState(bx, by, bz) & 3;
        if (wall === 0) {
          this.selectionBox.scale.set(0.88, 1, 0.1);
          this.selectionBox.position.set(bx + 0.5, by + 0.5, bz + 0.95);
        } else if (wall === 1) {
          this.selectionBox.scale.set(0.88, 1, 0.1);
          this.selectionBox.position.set(bx + 0.5, by + 0.5, bz + 0.05);
        } else if (wall === 2) {
          this.selectionBox.scale.set(0.1, 1, 0.88);
          this.selectionBox.position.set(bx + 0.95, by + 0.5, bz + 0.5);
        } else {
          this.selectionBox.scale.set(0.1, 1, 0.88);
          this.selectionBox.position.set(bx + 0.05, by + 0.5, bz + 0.5);
        }
      } else if (bid === BlockId.Cactus) {
        this.selectionBox.scale.set(0.89, 1, 0.89);
        this.selectionBox.position.set(bx + 0.5, by + 0.5, bz + 0.5);
      } else if (bid === BlockId.SugarCane) {
        this.selectionBox.scale.set(0.75, 1, 0.75);
        this.selectionBox.position.set(bx + 0.5, by + 0.5, bz + 0.5);
      } else if (bid === BlockId.Chest) {
        this.selectionBox.scale.set(0.9, 0.89, 0.9);
        this.selectionBox.position.set(bx + 0.5, by + 0.445, bz + 0.5);
      } else {
        this.selectionBox.scale.set(1, 1, 1);
        this.selectionBox.position.set(bx + 0.5, by + 0.5, bz + 0.5);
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

    const heldId = this.inventory[this.activeSlot]?.id ?? null;
    const speedMult = getMiningSpeedMultiplier(heldId, hit.blockId);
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
      this.crackMesh.position.set(bx + 0.5, by + 0.5, bz + 0.5);
      this.crackMesh.scale.set(1, 1, 1);
    }

    if (this.miningTime >= effectiveHardness) {
      this.finishBreakingBlock(bx, by, bz, hit.blockId);
      if (this.touchMining) {
        triggerHaptic(18);
      }
      this.resetMining();
    }
  }

  private finishBreakingBlock(bx: number, by: number, bz: number, blockId: BlockId): boolean {
    const def = getBlockDef(blockId);
    if (!def.breakable) return false;

    const isSlab = blockId === BlockId.OakSlab || blockId === BlockId.CobblestoneSlab;
    const prevSlabState = isSlab ? this.world.getBlockState(bx, by, bz) : 0;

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
      // Oak Leaves cleanly drop a leaf block when harvested with Shears!
      const shouldDrop =
        blockId !== BlockId.OakLeaves || heldId === BlockId.Shears;
      if (shouldDrop) {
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
      // Zero-lag torch break: immediately update instanced mesh & point lights; vertex lighting updates asynchronously
      this.torchesDirty = true;
      this.rebuildTorchInstances();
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

  interactOrPlace(): boolean {
    const activeItem = this.inventory[this.activeSlot];

    // Shearing Sheep with Shears yields 1-3 Wool blocks and visually shears the sheep
    if (
      this.targetMob &&
      this.targetMob.active &&
      this.targetMob.kind === 'sheep' &&
      activeItem?.id === BlockId.Shears
    ) {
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

    if (def.foodPoints > 0) {
      if (this.gameMode === 'survival' && this.player.hunger < MAX_HUNGER) {
        this.player.hunger = Math.min(MAX_HUNGER, this.player.hunger + def.foodPoints);
        this.inventory = consumeItemFromSlot(this.inventory, this.activeSlot, 1);
        this.callbacks.onInventoryChange(this.inventory, this.activeSlot);
        this.updateHeldItemVisual();
        this.audio.playEat();
        this.recoilProgress = 1.0;
        this.hudDirty = true;
        return true;
      }
      return false;
    }

    if (def.itemOnly || !hasHit) return false;

    const ax = this.rayHitScratch.adjacent[0];
    const ay = this.rayHitScratch.adjacent[1];
    const az = this.rayHitScratch.adjacent[2];
    const nx = this.rayHitScratch.normal[0];
    const ny = this.rayHitScratch.normal[1];
    const nz = this.rayHitScratch.normal[2];

    const lookX = -Math.sin(this.player.yaw);
    const lookZ = -Math.cos(this.player.yaw);
    // Direction player is looking (0=-Z North, 1=+Z South, 2=-X West, 3=+X East)
    const lookFacing =
      Math.abs(lookX) > Math.abs(lookZ) ? (lookX > 0 ? 3 : 2) : lookZ > 0 ? 1 : 0;
    // Front face oriented TOWARD the player (0=+Z, 1=-Z, 2=+X, 3=-X) for Furnaces & Chests
    const frontTowardPlayer =
      Math.abs(lookX) > Math.abs(lookZ) ? (lookX > 0 ? 3 : 2) : lookZ > 0 ? 1 : 0;

    let placedOk = false;

    if (activeItem.id === BlockId.WoodenDoor) {
      if (
        blockIntersectsPlayer(ax, ay, az, this.player) ||
        blockIntersectsPlayer(ax, ay + 1, az, this.player)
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
        blockIntersectsPlayer(ax, ay, az, this.player) ||
        blockIntersectsPlayer(ax + dx, ay, az + dz, this.player)
      ) {
        return false;
      }
      placedOk = this.world.placeBed(ax, ay, az, lookFacing, true);
      if (!placedOk) {
        this.callbacks.onToast('Need 2 clear blocks to place a Bed');
      }
    } else if (activeItem.id === BlockId.Chest) {
      if (blockIntersectsPlayer(ax, ay, az, this.player)) return false;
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
        if (
          blockIntersectsPlayer(hbx, hby, hbz, this.player) &&
          this.player.y < mergeMaxY &&
          this.player.y + 1.78 > mergeMinY
        ) {
          return false;
        }
        placedOk = this.world.placeSlab(hbx, hby, hbz, activeItem.id, mergeUpper, true);
      } else {
        this.camera.getWorldDirection(_dir);
        const hitY = this.camera.position.y + _dir.y * this.rayHitScratch.distance;
        const localHitY = hitY - hby;
        const upper = ny === -1 || (ny === 0 && localHitY >= 0.5);
        const halfMinY = upper ? ay + 0.5 : ay;
        const halfMaxY = upper ? ay + 1.0 : ay + 0.5;
        if (
          blockIntersectsPlayer(ax, ay, az, this.player) &&
          this.player.y < halfMaxY &&
          this.player.y + 1.78 > halfMinY
        ) {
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
      if (blockIntersectsPlayer(ax, ay, az, this.player)) return false;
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
      } else if (def.solid && blockIntersectsPlayer(ax, ay, az, this.player)) {
        return false;
      }

      if (activeItem.id === BlockId.OakStairs || activeItem.id === BlockId.StoneStairs) {
        // Compute exact vertical ray hit to support upside-down stairs on ceilings or upper block halves
        this.camera.getWorldDirection(_dir);
        const hitY = this.camera.position.y + _dir.y * this.rayHitScratch.distance;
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
      // Zero-lag torch placement: instant instanced mesh + dynamic PointLight pool (0 dropped frames),
      // while vertex lighting smoothly refreshes in the background 4ms chunk queue.
      this.torchesDirty = true;
      this.rebuildTorchInstances();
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
    this.dragLooking = false;
    this.doubleTapSprinting = false;
    this.sprintToggled = false;
    this.touchSprintLatched = false;
    this.touchMoveX = 0;
    this.touchMoveZ = 0;
    this.touchJumpHeld = false;
    this.touchMining = false;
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
    this.interactOrPlace();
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

  setMode(nextMode: GameModeState): void {
    this.mode = nextMode;
    this.resetAllInputs();

    if (nextMode !== 'playing') {
      if (document.pointerLockElement === this.renderer.domElement) {
        this.exitPointerLockSafely();
      }
      this.handGroup.visible = false;
      this.selectionBox.visible = false;
      this.openContainer = null;
    } else {
      this.openContainer = null;
      this.handGroup.visible = true;
      this.applyPlayerCamera(0);
      this.invalidateRaycastCache();
    }
    this.hudDirty = true;
  }

  setOpenContainer(container: OpenContainerState): void {
    const prevContainer = this.openContainer;
    const wasOpen = prevContainer !== null;
    this.openContainer = container;
    this.resetAllInputs();
    if (prevContainer?.type === 'chest' && container === null) {
      this.audio.playChestClose();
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
    this.updateHeldItemVisual();
    this.audio.playSlotClick();
    this.callbacks.onInventoryChange([...this.inventory], this.activeSlot);
  }

  setInventory(nextInventory: Array<InventorySlot | null>): void {
    this.inventory = nextInventory.map((s) => (s ? { ...s } : null));
    this.updateHeldItemVisual();
    this.callbacks.onInventoryChange([...this.inventory], this.activeSlot);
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

  updateSettings(partial: Partial<EngineSettings>): void {
    const prevRenderDist = this.settings.renderDistance;
    const prevShadows = this.settings.shadowsEnabled;
    const prevQuality = this.settings.graphicsQuality;
    this.settings = sanitizeSettings(
      { ...this.settings, ...partial },
      detectMobileTouchDevice() ? 6 : 12,
    );
    this.audio.setVolume(this.settings.volume);
    this.audio.setMusicVolume(this.settings.musicVolume);
    this.audio.setMuted(this.settings.muted);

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

  startNewWorld(opts: { id: string; name: string; seed: string; gameMode: GameMode }): void {
    const normalizedSeed = opts.seed.trim() || 'meadow-valley-42';
    this.worldId = opts.id;
    this.worldName = opts.name.trim() || 'New World';
    this.gameMode = opts.gameMode;
    this.inventory = createStarterInventory(opts.gameMode);
    this.activeSlot = 0;
    this.timeOfDay = 0.28;
    this.stats = createInitialStats();
    this.advancements = new Set<string>();

    // Fast path: reuse already-built live title preview chunks if seed & state match cleanly
    if (
      this.chunkMeshes.size > 0 &&
      this.world.seed === normalizedSeed &&
      this.world.modifications.size === 0
    ) {
      this.player = createInitialPlayerState(this.world);
      this.updateHeldItemVisual();
      this.callbacks.onInventoryChange([...this.inventory], this.activeSlot);
      this.invalidateRaycastCache();
      this.hudDirty = true;
      return;
    }

    this.world = new VoxelWorld(normalizedSeed);
    this.bindWorldDeltaEmitter();
    this.player = createInitialPlayerState(this.world);
    this.updateHeldItemVisual();
    this.rebuildInitialWorld();
    this.callbacks.onInventoryChange([...this.inventory], this.activeSlot);
    this.hudDirty = true;
  }

  async startNewWorldAsync(
    opts: { id: string; name: string; seed: string; gameMode: GameMode },
    onProgress?: (progress: number, label: string) => void,
  ): Promise<boolean> {
    const normalizedSeed = opts.seed.trim() || 'meadow-valley-42';
    this.worldId = opts.id;
    this.worldName = opts.name.trim() || 'New World';
    this.gameMode = opts.gameMode;
    this.inventory = createStarterInventory(opts.gameMode);
    this.activeSlot = 0;
    this.timeOfDay = 0.28;
    this.stats = createInitialStats();
    this.advancements = new Set<string>();

    // Fast path: reuse already-built live preview chunks with zero teardown or freeze
    if (
      this.chunkMeshes.size > 0 &&
      this.world.seed === normalizedSeed &&
      this.world.modifications.size === 0
    ) {
      this.player = createInitialPlayerState(this.world);
      this.updateHeldItemVisual();
      this.callbacks.onInventoryChange([...this.inventory], this.activeSlot);
      this.invalidateRaycastCache();
      this.hudDirty = true;
      onProgress?.(100, 'Ready!');
      return true;
    }

    this.world = new VoxelWorld(normalizedSeed);
    this.bindWorldDeltaEmitter();
    this.player = createInitialPlayerState(this.world);
    this.updateHeldItemVisual();
    const ok = await this.rebuildInitialWorldAsync(onProgress);
    if (!ok) return false;
    this.callbacks.onInventoryChange([...this.inventory], this.activeSlot);
    this.hudDirty = true;
    return true;
  }

  loadSavedRecord(record: SavedWorldRecord): void {
    this.worldId = record.id;
    this.worldName = record.name;
    this.gameMode = record.gameMode;
    this.world = new VoxelWorld(record.seed);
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
    this.activeSlot = Math.max(0, Math.min(8, record.activeSlot ?? 0));
    this.stats = record.stats ? { ...createInitialStats(), ...record.stats } : createInitialStats();
    this.advancements = new Set(record.advancements ?? []);
    this.updateHeldItemVisual();
    this.rebuildInitialWorld();
    this.callbacks.onInventoryChange([...this.inventory], this.activeSlot);
    this.hudDirty = true;
  }

  async loadSavedRecordAsync(
    record: SavedWorldRecord,
    onProgress?: (progress: number, label: string) => void,
  ): Promise<boolean> {
    const alreadyLoadedSameWorld =
      this.chunkMeshes.size > 0 &&
      this.worldId === record.id &&
      this.world.seed === record.seed &&
      this.world.modifications.size === record.modifications.length;

    this.worldId = record.id;
    this.worldName = record.name;
    this.gameMode = record.gameMode;
    this.timeOfDay = record.timeOfDay ?? 0.28;
    this.inventory =
      Array.isArray(record.inventory) && record.inventory.length === 36
        ? record.inventory.map((s) => (s ? { ...s } : null))
        : createStarterInventory(record.gameMode);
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
      this.invalidateRaycastCache();
      this.hudDirty = true;
      onProgress?.(100, 'Ready!');
      return true;
    }

    this.world = new VoxelWorld(record.seed);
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
    this.updateHeldItemVisual();
    const ok = await this.rebuildInitialWorldAsync(onProgress);
    if (!ok) return false;
    this.callbacks.onInventoryChange([...this.inventory], this.activeSlot);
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
      gameMode: GameMode;
      deltas: Array<[string, number, number?, string?]>;
      peers: RemotePlayerSnapshot[];
    },
    onProgress?: (progress: number, label: string) => void,
  ): Promise<boolean> {
    this.setMultiplayerActive(true);
    this.worldId = `mp-${opts.roomId}`;
    this.worldName = opts.roomName;
    this.gameMode = opts.gameMode;
    this.inventory = createStarterInventory(opts.gameMode);
    this.activeSlot = 0;
    this.timeOfDay = 0.28;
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

    this.world = new VoxelWorld(opts.seed.trim() || 'meadow-valley-42');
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
    this.callbacks.onInventoryChange([...this.inventory], this.activeSlot);
    this.hudDirty = true;
    return true;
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
  }

  exportSaveRecord(): SavedWorldRecord {
    return {
      id: this.worldId,
      name: this.worldName,
      seed: this.world.seed,
      gameMode: this.gameMode,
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
      inventory: this.inventory.map((s) => (s ? { ...s } : null)),
      activeSlot: this.activeSlot,
      modifications: this.world.exportModifications(),
      torchMeta: this.world.exportTorchMeta(),
      chests: this.world.exportChests(),
      furnaces: this.world.exportFurnaces(),
      leverStates: this.world.exportLeverStates(),
      blockStates: this.world.exportBlockStates(),
      stats: { ...this.stats },
      advancements: Array.from(this.advancements),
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
    const targetFov = this.settings.fov + sprintFovBoost;
    if (Math.abs(this.currentFov - targetFov) > 0.05) {
      this.currentFov = THREE.MathUtils.damp(this.currentFov, targetFov, 10, dt || 0.016);
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    const horizSpeed = Math.hypot(this.player.vx, this.player.vz);
    const isMoving = horizSpeed > 0.25;
    const climbingOrSwimming =
      (this.player.onLadder && Math.abs(this.player.vy) > 0.25) ||
      (this.player.inWater && (isMoving || Math.abs(this.player.vy) > 0.25));
    if (climbingOrSwimming) {
      this.climbSwimBobDist += (Math.hypot(horizSpeed, this.player.vy) * (dt || 0.016));
    }

    const bobAmp =
      this.player.onGround && !this.player.flying && isMoving
        ? this.player.sprinting
          ? 0.068
          : this.player.sneaking
            ? 0.02
            : 0.042
        : climbingOrSwimming
          ? 0.028
          : 0;
    const bobPhase = climbingOrSwimming ? this.climbSwimBobDist * 3.4 : this.player.walkDistance * 2.9;
    const bobY = Math.sin(bobPhase) * bobAmp;
    const bobX = Math.cos(bobPhase * 0.5) * bobAmp * 0.55;

    let shakeX = 0;
    let shakeY = 0;
    let hurtRoll = 0;
    if (this.cameraShake > 0) {
      this.cameraShake = Math.max(0, this.cameraShake - dt * 2.2);
      const s = this.cameraShake * this.cameraShake * 0.22;
      shakeX = (Math.random() - 0.5) * s;
      shakeY = (Math.random() - 0.5) * s;
    }
    if (this.player.hurtFlash > 0) {
      hurtRoll = this.player.hurtFlash * 0.09;
    }

    this.camera.position.set(
      this.player.x + shakeX,
      this.player.y + this.player.eyeHeight + bobY + shakeY,
      this.player.z,
    );
    this.camera.rotation.set(this.player.pitch, this.player.yaw, hurtRoll, 'YXZ');

    if (this.swingProgress > 0) {
      this.swingProgress = Math.max(0, this.swingProgress - dt * 4.8);
    }
    if (this.recoilProgress > 0) {
      this.recoilProgress = Math.max(0, this.recoilProgress - dt * 6.5);
    }

    const swingArc = Math.sin(this.swingProgress * Math.PI);
    const recoilArc = Math.sin(this.recoilProgress * Math.PI);
    const sneakOffset = this.player.sneaking ? -0.04 : 0;

    this.handGroup.position.set(
      0.46 + bobX * 0.85 - swingArc * 0.16,
      -0.36 + sneakOffset + bobY * 0.9 - swingArc * 0.14 - recoilArc * 0.06,
      -0.64 - swingArc * 0.18 + recoilArc * 0.09,
    );
    this.handGroup.rotation.set(
      0.22 - swingArc * 0.92 + recoilArc * 0.24,
      -0.58 + swingArc * 0.42,
      0.08 - swingArc * 0.35,
    );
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
      const camX = centerX + Math.sin(angle) * radius;
      const camZ = centerZ + Math.cos(angle) * radius;
      const groundUnderCam = this.world.getTerrainHeight(Math.round(camX), Math.round(camZ));
      const camY = Math.max(44, groundUnderCam + 13) + Math.sin(this.titleOrbitTime * 0.3) * 1.2;
      this.camera.position.set(camX, camY, camZ);
      _tempVecB.set(centerX - 2, 23.5, centerZ - 2);
      this.camera.lookAt(_tempVecB);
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
      const events = stepPlayerPhysics(
        this.player,
        inp,
        this.world,
        dt,
        this.gameMode,
        this.physicsEvents,
      );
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
        this.hudDirty = true;
      }
      if (events.died) {
        this.callbacks.onModeRequest('gameover');
      }

      if (
        prevHealth !== this.player.health ||
        prevHunger !== this.player.hunger ||
        prevSneak !== this.player.sneaking ||
        prevSprint !== this.player.sprinting ||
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
              this.callbacks.onModeRequest('gameover');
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
                this.callbacks.onModeRequest('gameover');
              }
            }
          }
        }
      }

      // Bounded cellular water flow tick (~7 updates/sec for smooth zero-stutter spreading & draining)
      this.waterFlowTimer += dt;
      if (this.waterFlowTimer >= 0.14) {
        this.waterFlowTimer = 0;
        this.world.stepWaterFlow(24);
      }

      const elapsedSec = frameStart * 0.001;
      this.applyPlayerCamera(dt);
      this.updateRaycastTarget(false);
      this.updateProgressiveMining(dt);
      this.updateDynamicEntities(dt);
      this.updateMobsAndSpawning(dt, elapsedSec);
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

    this.renderer.render(this.scene, this.camera);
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
      chunkQueueSize: this.chunkQueue.pendingCount + this.world.dirtyChunks.size,
      flying: this.player.flying,
      sprinting: this.player.sprinting,
      sneaking: this.player.sneaking,
      inWater: this.player.inWater,
      underwater: eyeBlock === BlockId.Water,
      health: this.player.health,
      hunger: this.player.hunger,
      hurtFlash: this.player.hurtFlash,
      targetBlockName: this.hasRayHit ? getBlockDef(this.rayHitScratch.blockId).name : null,
      targetBlockPos: this.hasRayHit
        ? [this.rayHitScratch.block[0], this.rayHitScratch.block[1], this.rayHitScratch.block[2]]
        : null,
      targetMobName: this.targetMob && this.targetMob.active ? getMobDisplayName(this.targetMob.kind) : null,
      targetMobHp: this.targetMob && this.targetMob.active ? this.targetMob.hp : 0,
      targetMobMaxHp: this.targetMob && this.targetMob.active ? this.targetMob.maxHp : 0,
      redstonePower: targetRedstonePower,
      miningStage: this.miningStage,
      modifiedCount: this.world.modifications.size,
      entityCount: this.primedTnts.length + this.fallingBlocks.length + activeDrops,
      mobCount: activeMobs,
      pointerLocked: this.pointerLocked,
      isFullscreen: this.isFullscreen,
      stats: { ...this.stats },
      advancements: Array.from(this.advancements),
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

  private handleResize(): void {
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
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
        this.setOpenContainer(null);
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
        this.setOpenContainer(null);
      } else {
        this.setOpenContainer({ type: 'inventory' });
      }
      return;
    }

    if (e.code === 'KeyL' && !e.ctrlKey && !e.metaKey && !e.repeat) {
      e.preventDefault();
      if (this.openContainer?.type === 'advancements') {
        this.setOpenContainer(null);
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
      this.interactOrPlace();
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
    this.pressurePlateInstanced.geometry.dispose();
    (this.pressurePlateInstanced.material as THREE.Material).dispose();
    this.mobVisuals.dispose();
    this.remotePlayers.dispose();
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
