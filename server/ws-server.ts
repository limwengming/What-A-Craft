import crypto from 'node:crypto';
import { AUTO_SAVE_INTERVAL_MS, MultiplayerRoomHub } from './ws-core';

interface MinimalBunSocket {
  data: { peerId: string };
  send: (msg: string) => void;
  close: (code?: number, reason?: string) => void;
}

declare const Bun: {
  serve: (opts: {
    port: number;
    hostname?: string;
    fetch: (
      req: Request,
      server: { upgrade: (req: Request, opts?: { data: { peerId: string } }) => boolean },
    ) => Response | undefined | Promise<Response | undefined>;
    websocket: {
      open: (ws: MinimalBunSocket) => void;
      message: (ws: MinimalBunSocket, message: string | Uint8Array) => void;
      close: (ws: MinimalBunSocket) => void;
    };
  }) => { port: number; stop?: (closeActive?: boolean) => void };
};

async function extractBunAdminSecret(req: Request): Promise<unknown> {
  const auth = req.headers.get('authorization');
  if (auth && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  try {
    const body = (await req.json()) as { adminSecret?: unknown };
    return body?.adminSecret;
  } catch {
    return undefined;
  }
}

const PORT = Number(process.env.WS_PORT || process.env.PORT || 8080);
const hub = new MultiplayerRoomHub();

// Sweep expired empty rooms every 5 seconds (persists to saved_worlds/ before sleep)
const gcTimer = setInterval(() => {
  hub.cleanupExpiredRooms();
}, 5000);
if (typeof gcTimer.unref === 'function') {
  gcTimer.unref();
}
const worldTickTimer = setInterval(() => {
  hub.tickRooms(Date.now());
}, 100);
if (typeof worldTickTimer.unref === 'function') {
  worldTickTimer.unref();
}
// Async non-blocking auto-save every 30 seconds
const autoSaveTimer = setInterval(() => {
  void hub.autoSaveDirtyRooms();
}, AUTO_SAVE_INTERVAL_MS);
if (typeof autoSaveTimer.unref === 'function') {
  autoSaveTimer.unref();
}

const server = Bun.serve({
  port: PORT,
  hostname: '0.0.0.0',
  async fetch(req, bunServer) {
    const url = new URL(req.url);

    if (url.pathname === '/ws' || url.pathname === '/') {
      const upgraded = bunServer.upgrade(req, {
        data: { peerId: crypto.randomUUID() },
      });
      if (upgraded) return undefined;
      if (url.pathname === '/ws') {
        return new Response('WebSocket upgrade expected', { status: 426 });
      }
    }

    if (url.pathname === '/health') {
      return Response.json({
        ok: true,
        rooms: hub.rooms.size,
        savedWorlds: hub.listSavedWorlds().length,
        adminConfigured: hub.isAdminConfigured(),
      });
    }

    if (url.pathname === '/api/mp/rooms' && req.method === 'GET') {
      return Response.json({
        rooms: hub.listRooms(),
        savedWorlds: hub.listSavedWorlds(),
        adminConfigured: hub.isAdminConfigured(),
      });
    }

    if (url.pathname === '/api/mp/worlds' && req.method === 'GET') {
      return Response.json({
        worlds: hub.listSavedWorlds(),
        adminConfigured: hub.isAdminConfigured(),
      });
    }

    const worldWakeMatch = url.pathname.match(/^\/api\/mp\/worlds\/([A-Za-z0-9_-]{3,24})\/wake$/);
    if (worldWakeMatch && req.method === 'POST') {
      const secret = await extractBunAdminSecret(req);
      const res = hub.wakeSavedWorld(worldWakeMatch[1], secret);
      return Response.json(
        { ok: res.ok, room: res.room, message: res.message, worlds: hub.listSavedWorlds() },
        { status: res.ok ? 200 : 403 },
      );
    }

    const worldExportMatch = url.pathname.match(/^\/api\/mp\/worlds\/([A-Za-z0-9_-]{3,24})\/export$/);
    if (worldExportMatch && req.method === 'POST') {
      const secret = await extractBunAdminSecret(req);
      const res = hub.exportSavedWorld(worldExportMatch[1], secret);
      if (!res.ok || !res.data) {
        return Response.json({ ok: false, message: res.message }, { status: 403 });
      }
      return Response.json({ ok: true, filename: res.filename, data: res.data });
    }

    const worldDeleteMatch = url.pathname.match(/^\/api\/mp\/worlds\/([A-Za-z0-9_-]{3,24})$/);
    if (worldDeleteMatch && req.method === 'DELETE') {
      const secret = await extractBunAdminSecret(req);
      const res = hub.deleteSavedWorld(worldDeleteMatch[1], secret);
      return Response.json(
        { ok: res.ok, message: res.message, worlds: hub.listSavedWorlds() },
        { status: res.ok ? 200 : 403 },
      );
    }

    if (url.pathname === '/api/mp/claim-admin' && req.method === 'POST') {
      try {
        const body = (await req.json()) as { secret?: unknown };
        const res = hub.claimAdminSecret(body?.secret);
        return Response.json(
          { ok: res.ok, message: res.message, adminConfigured: hub.isAdminConfigured() },
          { status: res.ok ? 200 : 400 },
        );
      } catch {
        return Response.json({ ok: false, message: 'Invalid JSON request body.' }, { status: 400 });
      }
    }

    return new Response('What a Craft Multiplayer WebSocket Server', { status: 200 });
  },
  websocket: {
    open(ws) {
      hub.registerPeer({
        id: ws.data.peerId,
        send: (payload) => ws.send(payload),
        close: (code, reason) => ws.close(code, reason),
      });
    },
    message(ws, raw) {
      const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw);
      hub.handleMessage(ws.data.peerId, text);
    },
    close(ws) {
      hub.unregisterPeer(ws.data.peerId);
    },
  },
});

let shuttingDown = false;
const gracefulShutdown = (signal: string) => {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(gcTimer);
  clearInterval(worldTickTimer);
  clearInterval(autoSaveTimer);
  const flushed = hub.flushAllRoomsSync();
  console.log(`Received ${signal}: flushed ${flushed} active room(s) to saved_worlds/ before exit.`);
  server.stop?.(true);
  process.exit(0);
};

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

console.log(`What a Craft Bun WebSocket server listening on 0.0.0.0:${server.port}`);
