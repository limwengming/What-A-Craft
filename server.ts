import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { WebSocketServer } from 'ws';
import { MultiplayerRoomHub } from './server/ws-core';

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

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

  app.get('/health', (_req, res) => {
    res.json({
      ok: true,
      rooms: hub.rooms.size,
      adminConfigured: hub.isAdminConfigured(),
    });
  });

  app.get('/api/mp/rooms', (_req, res) => {
    res.json({
      rooms: hub.listRooms(),
      adminConfigured: hub.isAdminConfigured(),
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
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });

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

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`What a Craft server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
