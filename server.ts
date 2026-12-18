import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { WebSocketServer } from 'ws';
import { AUTO_SAVE_INTERVAL_MS, MultiplayerRoomHub } from './server/ws-core';

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

function extractAdminSecret(req: express.Request): unknown {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  return req.body?.adminSecret;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '16kb' }));

  const hub = new MultiplayerRoomHub();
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
  const autoSaveTimer = setInterval(() => {
    void hub.autoSaveDirtyRooms();
  }, AUTO_SAVE_INTERVAL_MS);
  if (typeof autoSaveTimer.unref === 'function') {
    autoSaveTimer.unref();
  }

  app.get('/health', (_req, res) => {
    res.json({
      ok: true,
      rooms: hub.rooms.size,
      savedWorlds: hub.listSavedWorlds().length,
      adminConfigured: hub.isAdminConfigured(),
    });
  });

  app.get('/api/mp/rooms', (_req, res) => {
    res.json({
      rooms: hub.listRooms(),
      savedWorlds: hub.listSavedWorlds(),
      adminConfigured: hub.isAdminConfigured(),
    });
  });

  app.get('/api/mp/worlds', (_req, res) => {
    res.json({
      worlds: hub.listSavedWorlds(),
      adminConfigured: hub.isAdminConfigured(),
    });
  });

  app.post('/api/mp/worlds/:id/wake', (req, res) => {
    const result = hub.wakeSavedWorld(String(req.params.id ?? ''), extractAdminSecret(req));
    res.status(result.ok ? 200 : 403).json({
      ok: result.ok,
      room: result.room,
      message: result.message,
      worlds: hub.listSavedWorlds(),
    });
  });

  app.post('/api/mp/worlds/:id/export', (req, res) => {
    const result = hub.exportSavedWorld(String(req.params.id ?? ''), extractAdminSecret(req));
    if (!result.ok || !result.data) {
      res.status(403).json({ ok: false, message: result.message });
      return;
    }
    res.json({
      ok: true,
      filename: result.filename,
      data: result.data,
    });
  });

  app.delete('/api/mp/worlds/:id', (req, res) => {
    const result = hub.deleteSavedWorld(String(req.params.id ?? ''), extractAdminSecret(req));
    res.status(result.ok ? 200 : 403).json({
      ok: result.ok,
      message: result.message,
      worlds: hub.listSavedWorlds(),
    });
  });

  app.post('/api/mp/claim-admin', (req, res) => {
    const result = hub.claimAdminSecret(req.body?.secret);
    res.status(result.ok ? 200 : 400).json({
      ok: result.ok,
      message: result.message,
      adminConfigured: hub.isAdminConfigured(),
    });
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 });

  httpServer.on('upgrade', (req, socket, head) => {
    const reqUrl = new URL(req.url || '/', 'http://localhost');
    if (reqUrl.pathname !== '/ws') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws) => {
    const peerId = crypto.randomUUID();
    hub.registerPeer({
      id: peerId,
      send: (payload) => {
        if (ws.readyState === ws.OPEN) {
          ws.send(payload);
        }
      },
      close: (code, reason) => ws.close(code, reason),
    });

    ws.on('message', (data) => {
      const text = typeof data === 'string' ? data : data.toString('utf8');
      hub.handleMessage(peerId, text);
    });

    ws.on('close', () => {
      hub.unregisterPeer(peerId);
    });

    ws.on('error', () => {
      hub.unregisterPeer(peerId);
    });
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
    httpServer.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 2000).unref();
  };

  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`What a Craft server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
