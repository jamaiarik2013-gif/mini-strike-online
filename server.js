const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer, WebSocket } = require('ws');

const PORT = process.env.PORT || 3000;
const ROOT = path.join(__dirname, 'public');
const rooms = new Map();

const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, `http://${req.headers.host}`).pathname;
  if (pathname === '/health') {
    res.writeHead(200, {'content-type':'application/json'});
    return res.end(JSON.stringify({ok:true, rooms:rooms.size}));
  }
  let file = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const full = path.join(ROOT, file);
  if (!full.startsWith(ROOT) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404); return res.end('Not found');
  }
  const ext = path.extname(full);
  const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css'};
  res.writeHead(200, {'content-type':types[ext] || 'application/octet-stream'});
  fs.createReadStream(full).pipe(res);
});

const wss = new WebSocketServer({server, path:'/ws'});
function send(ws, obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}
function removeClient(ws) {
  const room = ws.room && rooms.get(ws.room);
  if (!room) return;
  room.players = room.players.filter(p => p !== ws);
  for (const p of room.players) send(p, {type:'server-error', message:'Друг відключився від кімнати.'});
  if (room.players.length === 0) rooms.delete(ws.room);
}
wss.on('connection', ws => {
  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (msg.action === 'create') {
      const roomId = String(msg.room || '').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,10);
      if (!roomId) return send(ws, {type:'server-error',message:'Невірний код кімнати.'});
      if (rooms.has(roomId)) return send(ws, {type:'server-error',message:'Цей код уже зайнятий. Створи іншу кімнату.'});
      rooms.set(roomId, {players:[ws]});
      ws.room = roomId; ws.role = 'host';
      return send(ws, {type:'room-created',room:roomId});
    }
    if (msg.action === 'join') {
      const roomId = String(msg.room || '').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,10);
      const room = rooms.get(roomId);
      if (!room) return send(ws, {type:'server-error',message:'Кімнату не знайдено. Перевір код.'});
      if (room.players.length >= 2) return send(ws, {type:'server-error',message:'Кімната вже повна.'});
      ws.room = roomId; ws.role = 'guest'; room.players.push(ws);
      for (const p of room.players) send(p, {type:'open'});
      return;
    }
    if (msg.action === 'data') {
      const room = ws.room && rooms.get(ws.room);
      if (!room) return;
      for (const p of room.players) if (p !== ws) send(p, {type:'data',payload:msg.payload});
    }
  });
  ws.on('close', () => removeClient(ws));
  ws.on('error', () => removeClient(ws));
});

server.listen(PORT, () => console.log(`MINI STRIKE cloud server listening on ${PORT}`));
