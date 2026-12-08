const express = require('express');
const http = require('http');
const path = require('path');
const os = require('os');
const { WebSocketServer } = require('ws');

const app = express();
// three.js is served straight from node_modules so the game has no CDN dependency
app.use('/three', express.static(path.join(__dirname, 'node_modules/three')));
app.use('/qr', express.static(path.join(__dirname, 'node_modules/qrcode-generator/dist')));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public/game.html'))); // the site's front door is the game
app.use(express.static(path.join(__dirname, 'public')));

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// rooms: { code: { host, slots: [ws|null, ws|null], gone } }  (slot 0 = Player 1, slot 1 = Player 2)
const rooms = {};
const CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/;
// a host that drops (page reload) keeps its room this long, so it can take the same code back and phones stay joined
const HOST_GRACE_MS = 30000;

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  } while (rooms[code]);
  return code;
}

function localIp() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) return net.address;
    }
  }
  return 'localhost';
}

const send = (ws, obj) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); };

wss.on('connection', (ws) => {
  ws.role = null;
  ws.room = null;
  ws.slot = 0;

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.type === 'host-create') {
      // reuse the code the page asked for (its saved one) unless another live host has it
      const want = typeof msg.room === 'string' ? msg.room.toUpperCase() : '';
      const old = CODE_RE.test(want) ? rooms[want] : null;
      let code;
      if (old && old.host && old.host.readyState === 1 && old.host !== ws) code = makeCode();
      else if (old) {
        code = want;
        clearTimeout(old.gone);
        old.gone = null;
        old.host = ws;
      } else {
        code = CODE_RE.test(want) ? want : makeCode();
        rooms[code] = { host: ws, slots: [null, null], gone: null };
      }
      ws.role = 'host';
      ws.room = code;
      send(ws, { type: 'room-created', room: code, ip: localIp(), port: PORT });
      // phones still in a reclaimed room carry straight on
      rooms[code].slots.forEach((s, i) => { if (s) send(ws, { type: 'player-joined', player: i + 1 }); });
      return;
    }

    if (msg.type === 'join') {
      const room = rooms[msg.room];
      if (!room) return send(ws, { type: 'join-error', message: 'Room not found' });
      const idx = room.slots.findIndex((s) => !s);
      if (idx < 0) return send(ws, { type: 'join-error', message: 'Room full' });
      room.slots[idx] = ws;
      ws.role = 'controller';
      ws.room = msg.room;
      ws.slot = idx + 1;
      send(ws, { type: 'joined', room: msg.room, player: ws.slot });
      send(room.host, { type: 'player-joined', player: ws.slot });
      return;
    }

    if (msg.type === 'input' && ws.role === 'controller') {
      const room = rooms[ws.room];
      if (room) {
        send(room.host, {
          type: 'input',
          player: ws.slot,
          joystick: msg.joystick,
          action: msg.action,
          state: msg.state,
        });
      }
      return;
    }

    // host -> a specific phone (rumble, meter-ready glow, ...)
    if (msg.type === 'to-player' && ws.role === 'host') {
      const room = rooms[ws.room];
      if (room) send(room.slots[msg.player - 1], msg.payload);
      return;
    }
  });

  ws.on('close', () => {
    const room = rooms[ws.room];
    if (!room) return;
    if (ws.role === 'host') {
      if (room.host !== ws) return;   // an older connection of a host that has already come back
      room.host = null;
      room.gone = setTimeout(() => {
        room.slots.forEach((s) => send(s, { type: 'host-left' }));
        delete rooms[ws.room];
      }, HOST_GRACE_MS);
    } else if (ws.role === 'controller') {
      room.slots[ws.slot - 1] = null;
      send(room.host, { type: 'player-left', player: ws.slot });
    }
  });
});

const PORT = process.env.PORT || 3005;
server.listen(PORT, () => {
  console.log('Hop In server running:');
  console.log(`  Laptop (game):      http://localhost:${PORT}/game.html`);
  console.log(`  Phone (controller): http://${localIp()}:${PORT}/controller.html`);
});
