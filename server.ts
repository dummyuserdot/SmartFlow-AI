import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { initDatabase } from './server/db';
import { createApiRouter, type BroadcastHub } from './server/routes';

async function startServer() {
  initDatabase();

  const app = express();
  app.use(express.json({ limit: '15mb' }));
  app.use(express.urlencoded({ extended: true }));

  const uploadsDir = path.resolve(process.cwd(), 'uploads');
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }

  const server = http.createServer(app);
  const wssTraffic = new WebSocketServer({ noServer: true });
  const wssAlerts = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const pathname = request.url?.split('?')[0];
    if (pathname === '/ws/traffic') {
      wssTraffic.handleUpgrade(request, socket, head, (ws) => {
        wssTraffic.emit('connection', ws, request);
      });
    } else if (pathname === '/ws/alerts') {
      wssAlerts.handleUpgrade(request, socket, head, (ws) => {
        wssAlerts.emit('connection', ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  const hub: BroadcastHub = {
    broadcastTraffic(payload: unknown) {
      const msg = JSON.stringify(payload);
      wssTraffic.clients.forEach((client) => {
        if (client.readyState === WebSocket.OPEN) {
          client.send(msg);
        }
      });
    },
    broadcastAlert(payload: unknown) {
      const msg = JSON.stringify(payload);
      wssAlerts.clients.forEach((client) => {
        if (client.readyState === WebSocket.OPEN) {
          client.send(msg);
        }
      });
    },
    getClientCount() {
      return wssTraffic.clients.size + wssAlerts.clients.size;
    },
  };

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'smartflow-ai' });
  });

  app.use('/api', createApiRouter(hub));

  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve(process.cwd(), 'dist'));
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () => {
    console.log(`SmartFlow AI server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SmartFlow AI server:', err);
  process.exit(1);
});
