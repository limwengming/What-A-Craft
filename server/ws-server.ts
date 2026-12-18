import crypto from 'node:crypto';
import { MultiplayerRoomHub } from './ws-core';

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
  }) => { port: number };
};

const PORT = Number(process.env.WS_PORT || process.env.PORT || 8080);
const hub = new MultiplayerRoomHub();

// Sweep expired empty rooms every 5 seconds
const gcTimer = setInterval(() => {
  hub.cleanupExpiredRooms();
}, 5000);
if (typeof gcTimer.unref === 'function') {
  gcTimer.unref();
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
        adminConfigured: hub.isAdminConfigured(),
      });
    }

    if (url.pathname === '/api/mp/rooms' && req.method === 'GET') {
      return Response.json({
        rooms: hub.listRooms(),
        adminConfigured: hub.isAdminConfigured(),
      });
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

console.log(`What a Craft Bun WebSocket server listening on 0.0.0.0:${server.port}`);
