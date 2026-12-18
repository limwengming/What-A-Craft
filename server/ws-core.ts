import crypto from 'node:crypto';

export const MAX_ROOMS = 3;
export const MAX_PLAYERS_PER_ROOM = 8;
export const EMPTY_ROOM_GC_MS = 30_000;
export const MOVE_MIN_INTERVAL_MS = 45; // Allows up to ~20Hz movement updates
export const MAX_MESSAGE_BYTES = 8 * 1024;
export const MAX_DELTA_ENTRIES_PER_ROOM = 150_000;

export type ServerGameMode = 'survival' | 'creative';

/** Compact 20Hz network movement tuple: [playerId, x, y, z, yaw, pitch, isSneaking, isSprinting, heldBlockId] */
export type MoveTuple = [
  playerId: string,
  x: number,
  y: number,
  z: number,
  yaw: number,
  pitch: number,
  isSneaking: 0 | 1,
  isSprinting: 0 | 1,
  heldBlockId: number,
];

export interface ServerBlockDelta {
  id: number;
  state?: number;
  torchAttach?: string;
}

export type SerializedBlockDelta = [key: string, id: number, state?: number, torchAttach?: string];

export interface RoomSummary {
  id: string;
  name: string;
  seed: string;
  gameMode: ServerGameMode;
  playerCount: number;
  maxPlayers: number;
  createdAt: number;
}

export interface PeerTransport {
  id: string;
  send: (payload: string) => void;
  close?: (code?: number, reason?: string) => void;
}

export interface RoomPlayer {
  id: string;
  name: string;
  isAdmin: boolean;
  gameMode: ServerGameMode;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  isSneaking: boolean;
  isSprinting: boolean;
  heldBlockId: number;
  lastMoveSentMs: number;
  transport: PeerTransport;
}

export interface GameRoom {
  id: string;
  name: string;
  seed: string;
  gameMode: ServerGameMode;
  maxPlayers: number;
  createdAt: number;
  emptySince: number | null;
  blockDeltas: Map<string, ServerBlockDelta>;
  players: Map<string, RoomPlayer>;
}

interface ScryptPasskeyHash {
  salt: Buffer;
  digest: Buffer;
}

const VALID_TORCH_ATTACH = new Set(['floor', 'nx', 'px', 'nz', 'pz']);
const VALID_SOUND_KINDS = new Set([
  'break',
  'place',
  'fuse',
  'explosion',
  'door',
  'lever',
  'hurt',
  'shear',
  'villager',
]);

export function sanitizeName(raw: unknown, fallback = 'Steve', maxLen = 16): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f<>`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
  return cleaned || fallback;
}

export function sanitizeChatText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}

function clampCoord(val: unknown, min: number, max: number, fallback = 0): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function clampInt(val: unknown, min: number, max: number, fallback = 0): number {
  const n = typeof val === 'number' ? Math.trunc(val) : Math.trunc(Number(val));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[crypto.randomInt(chars.length)];
  }
  return out;
}

function sha256TimingSafeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hb = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(ha, hb);
}

export class MultiplayerRoomHub {
  readonly rooms = new Map<string, GameRoom>();
  private readonly peerToRoom = new Map<string, string>();
  private readonly peers = new Map<string, PeerTransport>();
  private readonly configuredEnvSecret: string | null;
  private claimedHash: ScryptPasskeyHash | null = null;
  private readonly nowFn: () => number;

  constructor(options?: { adminSecret?: string; nowFn?: () => number }) {
    const envVal = (options?.adminSecret ?? process.env.ADMIN_SECRET ?? '').trim();
    this.configuredEnvSecret = envVal.length > 0 ? envVal : null;
    this.nowFn = options?.nowFn ?? (() => Date.now());
  }

  isAdminConfigured(): boolean {
    return this.configuredEnvSecret !== null || this.claimedHash !== null;
  }

  claimAdminSecret(secret: unknown): { ok: boolean; message: string } {
    if (this.configuredEnvSecret !== null) {
      return {
        ok: false,
        message: 'Admin Secret is already configured by the server environment.',
      };
    }
    if (this.claimedHash !== null) {
      return {
        ok: false,
        message: 'An Admin Passkey has already been claimed for this server session.',
      };
    }
    if (typeof secret !== 'string' || secret.trim().length < 6 || secret.trim().length > 128) {
      return {
        ok: false,
        message: 'Admin Passkey must be between 6 and 128 characters.',
      };
    }
    const salt = crypto.randomBytes(16);
    const digest = crypto.scryptSync(secret.trim(), salt, 32);
    this.claimedHash = { salt, digest };
    return { ok: true, message: 'Admin Passkey claimed successfully.' };
  }

  verifyAdminSecret(secret: unknown): boolean {
    if (typeof secret !== 'string') return false;
    const candidate = secret.trim();
    if (!candidate) return false;

    if (this.configuredEnvSecret !== null) {
      return sha256TimingSafeEqual(candidate, this.configuredEnvSecret);
    }
    if (this.claimedHash !== null) {
      const derived = crypto.scryptSync(candidate, this.claimedHash.salt, 32);
      return crypto.timingSafeEqual(derived, this.claimedHash.digest);
    }
    return false;
  }

  registerPeer(transport: PeerTransport): void {
    this.peers.set(transport.id, transport);
  }

  unregisterPeer(peerId: string): void {
    this.leaveCurrentRoom(peerId);
    this.peers.delete(peerId);
  }

  listRooms(): RoomSummary[] {
    this.cleanupExpiredRooms();
    const list: RoomSummary[] = [];
    for (const room of this.rooms.values()) {
      list.push({
        id: room.id,
        name: room.name,
        seed: room.seed,
        gameMode: room.gameMode,
        playerCount: room.players.size,
        maxPlayers: room.maxPlayers,
        createdAt: room.createdAt,
      });
    }
    return list;
  }

  cleanupExpiredRooms(): number {
    const now = this.nowFn();
    let removed = 0;
    for (const [roomId, room] of this.rooms.entries()) {
      if (room.players.size === 0 && room.emptySince !== null && now - room.emptySince >= EMPTY_ROOM_GC_MS) {
        room.blockDeltas.clear();
        this.rooms.delete(roomId);
        removed++;
      }
    }
    return removed;
  }

  private sendJson(transport: PeerTransport, payload: unknown): void {
    try {
      transport.send(JSON.stringify(payload));
    } catch {
      // Ignore broken pipes during disconnect
    }
  }

  private broadcastRoom(room: GameRoom, payload: unknown, excludePeerId?: string): void {
    const encoded = JSON.stringify(payload);
    for (const p of room.players.values()) {
      if (excludePeerId && p.id === excludePeerId) continue;
      try {
        p.transport.send(encoded);
      } catch {
        // Ignore broken sockets
      }
    }
  }

  private leaveCurrentRoom(peerId: string): void {
    const roomId = this.peerToRoom.get(peerId);
    if (!roomId) return;
    this.peerToRoom.delete(peerId);

    const room = this.rooms.get(roomId);
    if (!room) return;

    const departing = room.players.get(peerId);
    if (!departing) return;
    room.players.delete(peerId);

    if (room.players.size === 0) {
      room.emptySince = this.nowFn();
    } else {
      this.broadcastRoom(room, {
        type: 'player_left',
        playerId: peerId,
        name: departing.name,
      });
      this.broadcastRoom(room, {
        type: 'chat',
        sender: 'Server',
        text: `${departing.name} left the game`,
        system: true,
      });
    }
  }

  private createUniqueNameInRoom(room: GameRoom, desired: string): string {
    const existing = new Set<string>();
    for (const p of room.players.values()) {
      existing.add(p.name.toLowerCase());
    }
    if (!existing.has(desired.toLowerCase())) return desired;
    for (let i = 2; i <= 99; i++) {
      const candidate = `${desired.slice(0, 13)}_${i}`;
      if (!existing.has(candidate.toLowerCase())) return candidate;
    }
    return `${desired.slice(0, 11)}_${crypto.randomInt(100, 999)}`;
  }

  handleMessage(peerId: string, rawText: string): void {
    const transport = this.peers.get(peerId);
    if (!transport) return;

    if (typeof rawText !== 'string' || Buffer.byteLength(rawText, 'utf8') > MAX_MESSAGE_BYTES) {
      this.sendJson(transport, {
        type: 'error',
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Message rejected: payload exceeds size limit.',
      });
      return;
    }

    let msg: Record<string, unknown>;
    try {
      const parsed = JSON.parse(rawText);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
      msg = parsed as Record<string, unknown>;
    } catch {
      return;
    }

    const type = typeof msg.type === 'string' ? msg.type : '';

    if (type === 'ping') {
      this.sendJson(transport, {
        type: 'pong',
        t: typeof msg.t === 'number' ? msg.t : this.nowFn(),
      });
      return;
    }

    if (type === 'list_rooms') {
      this.sendJson(transport, {
        type: 'room_list',
        rooms: this.listRooms(),
        adminConfigured: this.isAdminConfigured(),
      });
      return;
    }

    if (type === 'claim_admin') {
      const res = this.claimAdminSecret(msg.secret);
      this.sendJson(transport, {
        type: 'admin_claimed',
        ok: res.ok,
        message: res.message,
        adminConfigured: this.isAdminConfigured(),
      });
      return;
    }

    if (type === 'create_room') {
      this.cleanupExpiredRooms();

      if (!this.isAdminConfigured()) {
        this.sendJson(transport, {
          type: 'error',
          code: 'ADMIN_NOT_CONFIGURED',
          message: 'Claim an Admin Passkey first (or configure ADMIN_SECRET on the server).',
        });
        return;
      }

      if (!this.verifyAdminSecret(msg.adminSecret)) {
        this.sendJson(transport, {
          type: 'error',
          code: 'UNAUTHORIZED',
          message: 'Invalid Admin Secret. Room creation denied.',
        });
        return;
      }

      if (this.rooms.size >= MAX_ROOMS) {
        this.sendJson(transport, {
          type: 'error',
          code: 'MAX_ROOMS_REACHED',
          message: `Server limit reached: maximum ${MAX_ROOMS} active rooms allowed.`,
        });
        return;
      }

      let id = generateRoomCode();
      while (this.rooms.has(id)) {
        id = generateRoomCode();
      }

      const name = sanitizeName(msg.name, `Room ${this.rooms.size + 1}`, 24);
      const seed = sanitizeName(msg.seed, 'meadow-valley-42', 32);
      const gameMode: ServerGameMode = msg.gameMode === 'creative' ? 'creative' : 'survival';
      const maxPlayers = clampInt(msg.maxPlayers, 2, MAX_PLAYERS_PER_ROOM, MAX_PLAYERS_PER_ROOM);
      const now = this.nowFn();

      const room: GameRoom = {
        id,
        name,
        seed,
        gameMode,
        maxPlayers,
        createdAt: now,
        emptySince: now,
        blockDeltas: new Map(),
        players: new Map(),
      };
      this.rooms.set(id, room);

      this.sendJson(transport, {
        type: 'room_created',
        room: {
          id: room.id,
          name: room.name,
          seed: room.seed,
          gameMode: room.gameMode,
          playerCount: 0,
          maxPlayers: room.maxPlayers,
          createdAt: room.createdAt,
        },
      });
      return;
    }

    if (type === 'join_room') {
      this.cleanupExpiredRooms();
      const targetId = typeof msg.roomId === 'string' ? msg.roomId.trim().toUpperCase() : '';
      const room = this.rooms.get(targetId);
      if (!room) {
        this.sendJson(transport, {
          type: 'error',
          code: 'ROOM_NOT_FOUND',
          message: `Room "${targetId || '?'}" not found or has expired.`,
        });
        return;
      }

      // If already in another room, cleanly depart first
      this.leaveCurrentRoom(peerId);

      if (room.players.size >= room.maxPlayers) {
        this.sendJson(transport, {
          type: 'error',
          code: 'ROOM_FULL',
          message: `Room is full (${room.players.size}/${room.maxPlayers} players).`,
        });
        return;
      }

      const desiredName = sanitizeName(msg.playerName, 'Steve', 16);
      const playerName = this.createUniqueNameInRoom(room, desiredName);
      // Admin privilege strictly verified server-side against secret — NEVER trust client flag
      const isAdmin = this.verifyAdminSecret(msg.adminSecret);

      const player: RoomPlayer = {
        id: peerId,
        name: playerName,
        isAdmin,
        gameMode: room.gameMode,
        x: 0,
        y: 30,
        z: 0,
        yaw: 0,
        pitch: 0,
        isSneaking: false,
        isSprinting: false,
        heldBlockId: 0,
        lastMoveSentMs: 0,
        transport,
      };

      room.players.set(peerId, player);
      room.emptySince = null;
      this.peerToRoom.set(peerId, room.id);

      const serializedDeltas: SerializedBlockDelta[] = [];
      for (const [k, delta] of room.blockDeltas.entries()) {
        if (delta.torchAttach) {
          serializedDeltas.push([k, delta.id, delta.state ?? 0, delta.torchAttach]);
        } else if (delta.state !== undefined) {
          serializedDeltas.push([k, delta.id, delta.state]);
        } else {
          serializedDeltas.push([k, delta.id]);
        }
      }

      const existingPeers: Array<{
        id: string;
        name: string;
        isAdmin: boolean;
        x: number;
        y: number;
        z: number;
        yaw: number;
        pitch: number;
        isSneaking: boolean;
        isSprinting: boolean;
        heldBlockId: number;
      }> = [];
      for (const p of room.players.values()) {
        if (p.id === peerId) continue;
        existingPeers.push({
          id: p.id,
          name: p.name,
          isAdmin: p.isAdmin,
          x: p.x,
          y: p.y,
          z: p.z,
          yaw: p.yaw,
          pitch: p.pitch,
          isSneaking: p.isSneaking,
          isSprinting: p.isSprinting,
          heldBlockId: p.heldBlockId,
        });
      }

      this.sendJson(transport, {
        type: 'joined',
        playerId: player.id,
        playerName: player.name,
        isAdmin: player.isAdmin,
        roomId: room.id,
        roomName: room.name,
        seed: room.seed,
        gameMode: player.gameMode,
        maxPlayers: room.maxPlayers,
        deltas: serializedDeltas,
        players: existingPeers,
      });

      this.broadcastRoom(
        room,
        {
          type: 'player_joined',
          player: {
            id: player.id,
            name: player.name,
            isAdmin: player.isAdmin,
            x: player.x,
            y: player.y,
            z: player.z,
            yaw: player.yaw,
            pitch: player.pitch,
            isSneaking: player.isSneaking,
            isSprinting: player.isSprinting,
            heldBlockId: player.heldBlockId,
          },
        },
        peerId,
      );

      this.broadcastRoom(room, {
        type: 'chat',
        sender: 'Server',
        text: `${player.name} joined the game`,
        system: true,
      });
      return;
    }

    if (type === 'leave_room') {
      this.leaveCurrentRoom(peerId);
      return;
    }

    // All remaining messages require an active room membership
    const roomId = this.peerToRoom.get(peerId);
    if (!roomId) return;
    const room = this.rooms.get(roomId);
    if (!room) return;
    const sender = room.players.get(peerId);
    if (!sender) return;

    if (type === 'move') {
      const now = this.nowFn();
      if (now - sender.lastMoveSentMs < MOVE_MIN_INTERVAL_MS) {
        return; // Enforce 20Hz ceiling cleanly
      }
      sender.lastMoveSentMs = now;

      const x = clampCoord(msg.x, -32768, 32768, sender.x);
      const y = clampCoord(msg.y, -64, 512, sender.y);
      const z = clampCoord(msg.z, -32768, 32768, sender.z);
      const yaw = clampCoord(msg.yaw, -1000, 1000, sender.yaw);
      const pitch = clampCoord(msg.pitch, -1.6, 1.6, sender.pitch);
      const isSneaking = Boolean(msg.isSneaking);
      const isSprinting = Boolean(msg.isSprinting);
      const heldBlockId = clampInt(msg.heldBlockId, 0, 255, 0);

      sender.x = x;
      sender.y = y;
      sender.z = z;
      sender.yaw = yaw;
      sender.pitch = pitch;
      sender.isSneaking = isSneaking;
      sender.isSprinting = isSprinting;
      sender.heldBlockId = heldBlockId;

      const tuple: MoveTuple = [
        sender.id,
        Math.round(x * 1000) / 1000,
        Math.round(y * 1000) / 1000,
        Math.round(z * 1000) / 1000,
        Math.round(yaw * 1000) / 1000,
        Math.round(pitch * 1000) / 1000,
        isSneaking ? 1 : 0,
        isSprinting ? 1 : 0,
        heldBlockId,
      ];

      this.broadcastRoom(room, { type: 'move', p: tuple }, sender.id);
      return;
    }

    if (type === 'block_set') {
      const items = Array.isArray(msg.edits) ? msg.edits.slice(0, 256) : [msg];
      const accepted: Array<{
        x: number;
        y: number;
        z: number;
        id: number;
        state?: number;
        torchAttach?: string;
      }> = [];

      for (const rawEdit of items) {
        if (!rawEdit || typeof rawEdit !== 'object') continue;
        const e = rawEdit as Record<string, unknown>;
        const x = clampInt(e.x, -32768, 32768, NaN);
        const y = clampInt(e.y, 1, 127, NaN);
        const z = clampInt(e.z, -32768, 32768, NaN);
        const id = clampInt(e.id, 0, 255, NaN);
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || !Number.isFinite(id)) {
          continue;
        }
        const state = e.state !== undefined ? clampInt(e.state, 0, 255, 0) : undefined;
        const torchAttach =
          typeof e.torchAttach === 'string' && VALID_TORCH_ATTACH.has(e.torchAttach)
            ? e.torchAttach
            : undefined;

        const key = `${x},${y},${z}`;
        if (room.blockDeltas.has(key) || room.blockDeltas.size < MAX_DELTA_ENTRIES_PER_ROOM) {
          const delta: ServerBlockDelta = { id };
          if (state !== undefined) delta.state = state;
          if (torchAttach) delta.torchAttach = torchAttach;
          room.blockDeltas.set(key, delta);
        }
        accepted.push({ x, y, z, id, state, torchAttach });
      }

      if (accepted.length > 0) {
        this.broadcastRoom(
          room,
          {
            type: 'block_set',
            senderId: sender.id,
            edits: accepted,
          },
          sender.id,
        );
      }
      return;
    }

    if (type === 'sound') {
      const kind = typeof msg.kind === 'string' && VALID_SOUND_KINDS.has(msg.kind) ? msg.kind : '';
      if (!kind) return;
      const x = clampCoord(msg.x, -32768, 32768, sender.x);
      const y = clampCoord(msg.y, -64, 512, sender.y);
      const z = clampCoord(msg.z, -32768, 32768, sender.z);
      const group = typeof msg.group === 'string' ? sanitizeName(msg.group, 'stone', 16) : undefined;
      const open = typeof msg.open === 'boolean' ? msg.open : undefined;
      const turnedOn = typeof msg.turnedOn === 'boolean' ? msg.turnedOn : undefined;

      this.broadcastRoom(
        room,
        {
          type: 'sound',
          senderId: sender.id,
          kind,
          group,
          open,
          turnedOn,
          x,
          y,
          z,
        },
        sender.id,
      );
      return;
    }

    if (type === 'tnt_ignite') {
      const x = clampInt(msg.x, -32768, 32768, NaN);
      const y = clampInt(msg.y, 1, 127, NaN);
      const z = clampInt(msg.z, -32768, 32768, NaN);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
      const fuse = clampCoord(msg.fuse, 0.2, 6.0, 2.6);

      // Update server delta map to Air where TNT block was ignited
      const key = `${x},${y},${z}`;
      if (room.blockDeltas.has(key) || room.blockDeltas.size < MAX_DELTA_ENTRIES_PER_ROOM) {
        room.blockDeltas.set(key, { id: 0 });
      }

      this.broadcastRoom(
        room,
        {
          type: 'tnt_ignite',
          senderId: sender.id,
          x,
          y,
          z,
          fuse,
        },
        sender.id,
      );
      return;
    }

    if (type === 'chat') {
      const text = sanitizeChatText(msg.text);
      if (!text) return;

      if (text.startsWith('/')) {
        this.handleAdminCommand(room, sender, text);
        return;
      }

      this.broadcastRoom(room, {
        type: 'chat',
        senderId: sender.id,
        sender: sender.name,
        isAdmin: sender.isAdmin,
        text,
        system: false,
      });
    }
  }

  private findPlayerByName(room: GameRoom, targetName: string): RoomPlayer | null {
    const lower = targetName.toLowerCase();
    for (const p of room.players.values()) {
      if (p.name.toLowerCase() === lower) return p;
    }
    return null;
  }

  private handleAdminCommand(room: GameRoom, sender: RoomPlayer, rawCommand: string): void {
    const parts = rawCommand.slice(1).trim().split(/\s+/);
    const cmd = (parts[0] ?? '').toLowerCase();

    if (!sender.isAdmin) {
      this.sendJson(sender.transport, {
        type: 'chat',
        sender: 'Server',
        text: 'Permission denied: Admin Secret required to run server commands.',
        system: true,
      });
      return;
    }

    if (cmd === 'kick') {
      const targetArg = parts[1];
      if (!targetArg) {
        this.sendJson(sender.transport, {
          type: 'chat',
          sender: 'Server',
          text: 'Usage: /kick <playerName>',
          system: true,
        });
        return;
      }
      const target = this.findPlayerByName(room, targetArg);
      if (!target) {
        this.sendJson(sender.transport, {
          type: 'chat',
          sender: 'Server',
          text: `Player "${targetArg}" not found in room.`,
          system: true,
        });
        return;
      }
      this.sendJson(target.transport, {
        type: 'kicked',
        reason: `Kicked by admin (${sender.name}).`,
      });
      this.leaveCurrentRoom(target.id);
      this.broadcastRoom(room, {
        type: 'chat',
        sender: 'Server',
        text: `${target.name} was kicked by ${sender.name}.`,
        system: true,
      });
      return;
    }

    if (cmd === 'tp') {
      const arg1 = parts[1];
      const arg2 = parts[2];
      if (!arg1) {
        this.sendJson(sender.transport, {
          type: 'chat',
          sender: 'Server',
          text: 'Usage: /tp <targetPlayer> or /tp <player> <destinationPlayer>',
          system: true,
        });
        return;
      }
      const subject = arg2 ? this.findPlayerByName(room, arg1) : sender;
      const destination = this.findPlayerByName(room, arg2 ?? arg1);
      if (!subject || !destination) {
        this.sendJson(sender.transport, {
          type: 'chat',
          sender: 'Server',
          text: 'Teleport target player not found in room.',
          system: true,
        });
        return;
      }
      subject.x = destination.x;
      subject.y = destination.y;
      subject.z = destination.z;
      this.sendJson(subject.transport, {
        type: 'teleported',
        x: destination.x,
        y: destination.y,
        z: destination.z,
        targetName: destination.name,
      });
      this.sendJson(sender.transport, {
        type: 'chat',
        sender: 'Server',
        text: `Teleported ${subject.name} to ${destination.name}.`,
        system: true,
      });
      return;
    }

    if (cmd === 'gamemode') {
      const rawMode = (parts[1] ?? '').toLowerCase();
      const targetArg = parts[2];
      let nextMode: ServerGameMode | null = null;
      if (rawMode === 'survival' || rawMode === 's' || rawMode === '0') nextMode = 'survival';
      if (rawMode === 'creative' || rawMode === 'c' || rawMode === '1') nextMode = 'creative';

      if (!nextMode) {
        this.sendJson(sender.transport, {
          type: 'chat',
          sender: 'Server',
          text: 'Usage: /gamemode <survival|creative> [playerName]',
          system: true,
        });
        return;
      }

      const target = targetArg ? this.findPlayerByName(room, targetArg) : sender;
      if (!target) {
        this.sendJson(sender.transport, {
          type: 'chat',
          sender: 'Server',
          text: `Player "${targetArg}" not found.`,
          system: true,
        });
        return;
      }

      target.gameMode = nextMode;
      this.sendJson(target.transport, {
        type: 'gamemode_changed',
        gameMode: nextMode,
      });
      this.broadcastRoom(room, {
        type: 'chat',
        sender: 'Server',
        text: `${target.name}'s game mode set to ${nextMode === 'creative' ? 'Creative' : 'Survival'}.`,
        system: true,
      });
      return;
    }

    if (cmd === 'clear') {
      room.blockDeltas.clear();
      this.broadcastRoom(room, {
        type: 'world_cleared',
        by: sender.name,
      });
      this.broadcastRoom(room, {
        type: 'chat',
        sender: 'Server',
        text: `${sender.name} cleared all room block modifications.`,
        system: true,
      });
      return;
    }

    this.sendJson(sender.transport, {
      type: 'chat',
      sender: 'Server',
      text: `Unknown command "/${cmd}". Available: /kick, /tp, /gamemode, /clear`,
      system: true,
    });
  }
}
