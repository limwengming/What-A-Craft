import { GameMode } from './blocks';
import { RemotePlayerSnapshot } from './remotePlayers';

export interface MpRoomInfo {
  id: string;
  name: string;
  seed: string;
  gameMode: GameMode;
  playerCount: number;
  maxPlayers: number;
  createdAt: number;
  pingMs?: number;
}

export interface MpBlockEdit {
  x: number;
  y: number;
  z: number;
  id: number;
  state?: number;
  torchAttach?: string;
}

export interface MpChatMessage {
  id: string;
  sender: string;
  text: string;
  system: boolean;
  isAdmin?: boolean;
  timestamp: number;
}

export interface MpJoinedPayload {
  playerId: string;
  playerName: string;
  isAdmin: boolean;
  roomId: string;
  roomName: string;
  seed: string;
  gameMode: GameMode;
  maxPlayers: number;
  deltas: Array<[string, number, number?, string?]>;
  players: RemotePlayerSnapshot[];
}

export interface MpSoundPayload {
  kind: 'break' | 'place' | 'fuse' | 'explosion' | 'door' | 'lever' | 'hurt' | 'shear' | 'villager';
  group?: string;
  open?: boolean;
  turnedOn?: boolean;
  x: number;
  y: number;
  z: number;
}

export interface MultiplayerClientHandlers {
  onStatusChange?: (connected: boolean, pingMs: number | null) => void;
  onRoomList?: (rooms: MpRoomInfo[], adminConfigured: boolean, pingMs: number | null) => void;
  onJoined?: (payload: MpJoinedPayload) => void;
  onPlayerJoined?: (player: RemotePlayerSnapshot) => void;
  onPlayerLeft?: (playerId: string, name: string) => void;
  onPeerMove?: (
    playerId: string,
    x: number,
    y: number,
    z: number,
    yaw: number,
    pitch: number,
    isSneaking: boolean,
    isSprinting: boolean,
    heldBlockId: number,
  ) => void;
  onRemoteBlockEdits?: (edits: MpBlockEdit[]) => void;
  onWorldCleared?: (by: string) => void;
  onRemoteSound?: (sound: MpSoundPayload) => void;
  onRemoteTntIgnite?: (x: number, y: number, z: number, fuse: number) => void;
  onChat?: (msg: MpChatMessage) => void;
  onTeleport?: (x: number, y: number, z: number, targetName: string) => void;
  onGameModeChanged?: (gameMode: GameMode) => void;
  onKicked?: (reason: string) => void;
  onError?: (message: string) => void;
}

export function resolveDefaultWsUrl(): string {
  if (typeof window === 'undefined') return 'ws://127.0.0.1:3000/ws';
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export function validateWsUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private url: string;
  private handlers: MultiplayerClientHandlers;
  private connectPromise: Promise<void> | null = null;
  private pingTimer: number | null = null;
  private lastPingSentMs = 0;
  private pingMs: number | null = null;
  private lastMoveTxMs = 0;
  private pendingCreateResolve: ((room: MpRoomInfo) => void) | null = null;
  private pendingCreateReject: ((err: Error) => void) | null = null;
  private pendingClaimResolve: ((res: { ok: boolean; message: string; adminConfigured: boolean }) => void) | null = null;

  constructor(handlers: MultiplayerClientHandlers = {}, initialUrl?: string) {
    this.handlers = handlers;
    this.url = initialUrl ?? resolveDefaultWsUrl();
  }

  setHandlers(handlers: MultiplayerClientHandlers): void {
    this.handlers = handlers;
  }

  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  getUrl(): string {
    return this.url;
  }

  getPingMs(): number | null {
    return this.pingMs;
  }

  async connect(customUrl?: string): Promise<void> {
    const targetUrl = customUrl ? validateWsUrl(customUrl) : this.url;
    if (!targetUrl) {
      throw new Error('Invalid WebSocket URL. Must begin with ws:// or wss://');
    }

    if (this.ws && targetUrl === this.url && this.ws.readyState === WebSocket.OPEN) {
      return;
    }

    if (this.ws && targetUrl !== this.url) {
      this.disconnect();
    }

    if (this.connectPromise) {
      return this.connectPromise;
    }

    this.url = targetUrl;
    this.connectPromise = new Promise<void>((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(targetUrl);
      this.ws = ws;

      const timeout = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          this.connectPromise = null;
          try {
            ws.close();
          } catch {
            // ignore
          }
          reject(new Error('Connection timed out.'));
        }
      }, 6500);

      ws.onopen = () => {
        window.clearTimeout(timeout);
        if (!settled) {
          settled = true;
          this.connectPromise = null;
          this.sendRaw({ type: 'ping', t: performance.now() });
          this.lastPingSentMs = performance.now();
          this.startHeartbeat();
          this.handlers.onStatusChange?.(true, this.pingMs);
          resolve();
        }
      };

      ws.onerror = () => {
        window.clearTimeout(timeout);
        if (!settled) {
          settled = true;
          this.connectPromise = null;
          this.handlers.onStatusChange?.(false, null);
          reject(new Error('Failed to connect to multiplayer server.'));
        }
      };

      ws.onclose = () => {
        window.clearTimeout(timeout);
        this.stopHeartbeat();
        if (this.ws === ws) {
          this.ws = null;
        }
        if (this.pendingCreateReject) {
          this.pendingCreateReject(new Error('Disconnected from server.'));
          this.pendingCreateResolve = null;
          this.pendingCreateReject = null;
        }
        this.handlers.onStatusChange?.(false, null);
        if (!settled) {
          settled = true;
          this.connectPromise = null;
          reject(new Error('WebSocket connection closed.'));
        }
      };

      ws.onmessage = (evt) => {
        if (typeof evt.data !== 'string') return;
        this.handleServerMessage(evt.data);
      };
    });

    return this.connectPromise;
  }

  disconnect(): void {
    this.stopHeartbeat();
    this.connectPromise = null;
    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.pingMs = null;
    this.handlers.onStatusChange?.(false, null);
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.pingTimer = window.setInterval(() => {
      if (this.isConnected()) {
        this.lastPingSentMs = performance.now();
        this.sendRaw({ type: 'ping', t: this.lastPingSentMs });
      }
    }, 5000);
  }

  private stopHeartbeat(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private sendRaw(payload: unknown): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify(payload));
    } catch {
      // ignore
    }
  }

  listRooms(): void {
    if (!this.isConnected()) return;
    this.lastPingSentMs = performance.now();
    this.sendRaw({ type: 'ping', t: this.lastPingSentMs });
    this.sendRaw({ type: 'list_rooms' });
  }

  async claimAdmin(secret: string): Promise<{ ok: boolean; message: string; adminConfigured: boolean }> {
    await this.connect();
    return new Promise((resolve, reject) => {
      this.pendingClaimResolve = resolve;
      this.sendRaw({ type: 'claim_admin', secret });
      window.setTimeout(() => {
        if (this.pendingClaimResolve === resolve) {
          this.pendingClaimResolve = null;
          reject(new Error('Admin claim timed out.'));
        }
      }, 5000);
    });
  }

  async createRoom(opts: {
    name: string;
    seed: string;
    gameMode: GameMode;
    maxPlayers: number;
    adminSecret: string;
  }): Promise<MpRoomInfo> {
    await this.connect();
    return new Promise<MpRoomInfo>((resolve, reject) => {
      this.pendingCreateResolve = resolve;
      this.pendingCreateReject = reject;
      this.sendRaw({
        type: 'create_room',
        name: opts.name,
        seed: opts.seed,
        gameMode: opts.gameMode,
        maxPlayers: opts.maxPlayers,
        adminSecret: opts.adminSecret,
      });
      window.setTimeout(() => {
        if (this.pendingCreateReject === reject) {
          this.pendingCreateResolve = null;
          this.pendingCreateReject = null;
          reject(new Error('Create room timed out.'));
        }
      }, 6000);
    });
  }

  async joinRoom(opts: {
    roomId: string;
    playerName: string;
    adminSecret?: string;
    wsUrl?: string;
  }): Promise<void> {
    await this.connect(opts.wsUrl);
    this.sendRaw({
      type: 'join_room',
      roomId: opts.roomId.trim().toUpperCase(),
      playerName: opts.playerName,
      adminSecret: opts.adminSecret?.trim() || undefined,
    });
  }

  leaveRoom(): void {
    this.sendRaw({ type: 'leave_room' });
  }

  /** Throttled cleanly at 20Hz (50ms) */
  sendMove(
    x: number,
    y: number,
    z: number,
    yaw: number,
    pitch: number,
    isSneaking: boolean,
    isSprinting: boolean,
    heldBlockId: number,
    force = false,
  ): void {
    if (!this.isConnected()) return;
    const now = performance.now();
    if (!force && now - this.lastMoveTxMs < 50) return;
    this.lastMoveTxMs = now;
    this.sendRaw({
      type: 'move',
      x,
      y,
      z,
      yaw,
      pitch,
      isSneaking,
      isSprinting,
      heldBlockId,
    });
  }

  sendBlocksSet(edits: MpBlockEdit[]): void {
    if (!this.isConnected() || edits.length === 0) return;
    this.sendRaw({ type: 'block_set', edits });
  }

  sendSound(sound: MpSoundPayload): void {
    if (!this.isConnected()) return;
    this.sendRaw({ type: 'sound', ...sound });
  }

  sendTntIgnite(x: number, y: number, z: number, fuse: number): void {
    if (!this.isConnected()) return;
    this.sendRaw({ type: 'tnt_ignite', x, y, z, fuse });
  }

  sendChat(text: string): void {
    if (!this.isConnected()) return;
    const trimmed = text.trim();
    if (!trimmed) return;
    this.sendRaw({ type: 'chat', text: trimmed });
  }

  private handleServerMessage(raw: string): void {
    let msg: Record<string, unknown>;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return;
      msg = parsed as Record<string, unknown>;
    } catch {
      return;
    }

    const type = typeof msg.type === 'string' ? msg.type : '';
    switch (type) {
      case 'pong': {
        const sent = typeof msg.t === 'number' ? msg.t : this.lastPingSentMs;
        this.pingMs = Math.max(1, Math.round(performance.now() - sent));
        this.handlers.onStatusChange?.(true, this.pingMs);
        break;
      }
      case 'room_list': {
        const rooms = Array.isArray(msg.rooms) ? (msg.rooms as MpRoomInfo[]) : [];
        const adminConfigured = Boolean(msg.adminConfigured);
        this.handlers.onRoomList?.(rooms, adminConfigured, this.pingMs);
        break;
      }
      case 'admin_claimed': {
        if (this.pendingClaimResolve) {
          const resolve = this.pendingClaimResolve;
          this.pendingClaimResolve = null;
          resolve({
            ok: Boolean(msg.ok),
            message: typeof msg.message === 'string' ? msg.message : 'Updated',
            adminConfigured: Boolean(msg.adminConfigured),
          });
        }
        break;
      }
      case 'room_created': {
        if (this.pendingCreateResolve && msg.room) {
          const resolve = this.pendingCreateResolve;
          this.pendingCreateResolve = null;
          this.pendingCreateReject = null;
          resolve(msg.room as MpRoomInfo);
        }
        break;
      }
      case 'joined': {
        this.handlers.onJoined?.(msg as unknown as MpJoinedPayload);
        break;
      }
      case 'player_joined': {
        if (msg.player) {
          this.handlers.onPlayerJoined?.(msg.player as RemotePlayerSnapshot);
        }
        break;
      }
      case 'player_left': {
        if (typeof msg.playerId === 'string') {
          this.handlers.onPlayerLeft?.(
            msg.playerId,
            typeof msg.name === 'string' ? msg.name : 'Player',
          );
        }
        break;
      }
      case 'move': {
        const p = msg.p;
        if (Array.isArray(p) && p.length >= 9 && typeof p[0] === 'string') {
          this.handlers.onPeerMove?.(
            p[0],
            Number(p[1]) || 0,
            Number(p[2]) || 0,
            Number(p[3]) || 0,
            Number(p[4]) || 0,
            Number(p[5]) || 0,
            Boolean(p[6]),
            Boolean(p[7]),
            Number(p[8]) || 0,
          );
        }
        break;
      }
      case 'block_set': {
        if (Array.isArray(msg.edits)) {
          this.handlers.onRemoteBlockEdits?.(msg.edits as MpBlockEdit[]);
        }
        break;
      }
      case 'world_cleared': {
        this.handlers.onWorldCleared?.(typeof msg.by === 'string' ? msg.by : 'Admin');
        break;
      }
      case 'sound': {
        this.handlers.onRemoteSound?.(msg as unknown as MpSoundPayload);
        break;
      }
      case 'tnt_ignite': {
        this.handlers.onRemoteTntIgnite?.(
          Number(msg.x) || 0,
          Number(msg.y) || 0,
          Number(msg.z) || 0,
          Number(msg.fuse) || 2.6,
        );
        break;
      }
      case 'chat': {
        this.handlers.onChat?.({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          sender: typeof msg.sender === 'string' ? msg.sender : 'Player',
          text: typeof msg.text === 'string' ? msg.text : '',
          system: Boolean(msg.system),
          isAdmin: Boolean(msg.isAdmin),
          timestamp: Date.now(),
        });
        break;
      }
      case 'teleported': {
        this.handlers.onTeleport?.(
          Number(msg.x) || 0,
          Number(msg.y) || 30,
          Number(msg.z) || 0,
          typeof msg.targetName === 'string' ? msg.targetName : 'Target',
        );
        break;
      }
      case 'gamemode_changed': {
        const gm: GameMode = msg.gameMode === 'creative' ? 'creative' : 'survival';
        this.handlers.onGameModeChanged?.(gm);
        break;
      }
      case 'kicked': {
        this.handlers.onKicked?.(
          typeof msg.reason === 'string' ? msg.reason : 'Kicked by server administrator.',
        );
        break;
      }
      case 'error': {
        const message =
          typeof msg.message === 'string' ? msg.message : 'Multiplayer server error.';
        if (this.pendingCreateReject) {
          const reject = this.pendingCreateReject;
          this.pendingCreateResolve = null;
          this.pendingCreateReject = null;
          reject(new Error(message));
        }
        this.handlers.onError?.(message);
        break;
      }
    }
  }
}
