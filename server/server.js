'use strict';

const express = require('express');
const http = require('http');
const cors = require('cors');
const { Server } = require('socket.io');

const PORT = process.env.PORT || 3001;
const MATCH_DURATION_SEC = 180;
const RESPAWN_MS = 3000;
const MAX_HP = 100;
const MAX_SHIELD = 100;

const app = express();
app.use(cors());
app.use(express.json());

app.get('/health', (req, res) => {
  res.json({
    ok: true,
    rooms: rooms.size,
    uptime: Math.floor(process.uptime())
  });
});

app.get('/', (req, res) => {
  res.send('Light Wars AR Multiplayer Server is running.');
});

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

/**
 * Room state map: code -> Room
 * Room: {
 *   code, hostId, mode ('ffa' | 'teams'), evenFooting (bool),
 *   state ('lobby' | 'playing' | 'ended'),
 *   timeLeft, timer, players: Map<socketId, Player>
 * }
 */
const rooms = new Map();
const socketToRoom = new Map();

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code = '';
  do {
    code = '';
    for (let i = 0; i < 4; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
  } while (rooms.has(code));
  return code;
}

function getMaxPlayers(mode) {
  return mode === 'teams' ? 6 : 4;
}

function sanitizeColor(color) {
  const allowed = ['red', 'blue', 'green', 'yellow'];
  return allowed.includes(color) ? color : 'red';
}

function sanitizeName(name) {
  if (typeof name !== 'string') return 'Operative';
  const clean = name.trim().slice(0, 18).replace(/[<>]/g, '');
  return clean || 'Operative';
}

function serializeRoom(room) {
  const players = Array.from(room.players.values()).map((p) => ({
    id: p.id,
    name: p.name,
    team: p.team,
    color: p.color,
    hp: p.hp,
    shield: p.shield,
    kills: p.kills,
    deaths: p.deaths,
    alive: p.alive,
    ready: p.ready,
    weapon: p.weapon,
    flashedUntil: p.flashedUntil
  }));

  const teamScores = { alpha: 0, bravo: 0 };
  if (room.mode === 'teams') {
    for (const p of players) {
      if (p.team === 'alpha') teamScores.alpha += p.kills;
      else if (p.team === 'bravo') teamScores.bravo += p.kills;
    }
  }

  return {
    code: room.code,
    hostId: room.hostId,
    mode: room.mode,
    maxPlayers: getMaxPlayers(room.mode),
    evenFooting: room.evenFooting,
    state: room.state,
    timeLeft: room.timeLeft,
    players,
    teamScores
  };
}

function broadcastRoom(room) {
  io.to(room.code).emit('room_update', serializeRoom(room));
}

function stopRoomTimer(room) {
  if (room.timer) {
    clearInterval(room.timer);
    room.timer = null;
  }
}

function startMatch(room) {
  room.state = 'playing';
  room.timeLeft = MATCH_DURATION_SEC;

  for (const p of room.players.values()) {
    p.hp = MAX_HP;
    p.shield = MAX_SHIELD;
    p.kills = 0;
    p.deaths = 0;
    p.alive = true;
    p.flashedUntil = 0;
  }

  stopRoomTimer(room);
  room.timer = setInterval(() => {
    if (!rooms.has(room.code)) {
      stopRoomTimer(room);
      return;
    }
    room.timeLeft -= 1;

    // Gentle passive shield regeneration
    const now = Date.now();
    for (const p of room.players.values()) {
      if (p.alive && p.shield < MAX_SHIELD && now - p.lastHitAt > 4000) {
        p.shield = Math.min(MAX_SHIELD, p.shield + 8);
      }
    }

    if (room.timeLeft <= 0) {
      room.timeLeft = 0;
      room.state = 'ended';
      stopRoomTimer(room);
      io.to(room.code).emit('match_ended', serializeRoom(room));
    } else {
      io.to(room.code).emit('timer_tick', {
        timeLeft: room.timeLeft,
        room: serializeRoom(room)
      });
    }
  }, 1000);

  io.to(room.code).emit('match_started', serializeRoom(room));
}

function assignTeam(room, preferredTeam) {
  if (room.mode !== 'teams') return 'ffa';
  if (preferredTeam === 'alpha' || preferredTeam === 'bravo') return preferredTeam;
  let alpha = 0;
  let bravo = 0;
  for (const p of room.players.values()) {
    if (p.team === 'alpha') alpha++;
    else if (p.team === 'bravo') bravo++;
  }
  return alpha <= bravo ? 'alpha' : 'bravo';
}

function applyDamage(room, attacker, victim, rawDamage, sourceLabel) {
  if (!victim || !victim.alive) return;
  if (room.mode === 'teams' && attacker && attacker.id !== victim.id && attacker.team === victim.team) {
    return; // Friendly fire off
  }

  const now = Date.now();
  let dmg = Math.max(1, Math.min(120, Math.round(Number(rawDamage) || 18)));

  if (room.evenFooting) {
    dmg = Math.min(dmg, 24);
  }

  victim.lastHitAt = now;

  if (victim.shield > 0) {
    const absorbed = Math.min(victim.shield, dmg);
    victim.shield -= absorbed;
    dmg -= absorbed;
  }

  if (dmg > 0) {
    victim.hp = Math.max(0, victim.hp - dmg);
  }

  const killed = victim.hp <= 0;
  if (killed) {
    victim.alive = false;
    victim.deaths += 1;
    if (attacker && attacker.id !== victim.id) {
      attacker.kills += 1;
    }

    io.to(room.code).emit('player_eliminated', {
      attackerId: attacker ? attacker.id : null,
      attackerName: attacker ? attacker.name : 'Arena',
      victimId: victim.id,
      victimName: victim.name,
      weapon: sourceLabel || 'Blaster'
    });

    setTimeout(() => {
      const r = rooms.get(room.code);
      if (!r || r.state !== 'playing') return;
      const pv = r.players.get(victim.id);
      if (!pv) return;
      pv.alive = true;
      pv.hp = MAX_HP;
      pv.shield = MAX_SHIELD;
      broadcastRoom(r);
    }, RESPAWN_MS);
  } else {
    io.to(victim.id).emit('you_were_hit', {
      attackerName: attacker ? attacker.name : 'Unknown',
      hp: victim.hp,
      shield: victim.shield
    });
  }

  broadcastRoom(room);
}

function leaveCurrentRoom(socket) {
  const code = socketToRoom.get(socket.id);
  if (!code) return;
  socketToRoom.delete(socket.id);

  const room = rooms.get(code);
  if (!room) return;

  room.players.delete(socket.id);
  socket.leave(code);

  if (room.players.size === 0) {
    stopRoomTimer(room);
    rooms.delete(code);
    return;
  }

  if (room.hostId === socket.id) {
    room.hostId = room.players.keys().next().value;
  }

  broadcastRoom(room);
}

io.on('connection', (socket) => {
  socket.on('create_room', (payload = {}, cb) => {
    leaveCurrentRoom(socket);

    const code = generateRoomCode();
    const mode = payload.mode === 'teams' ? 'teams' : 'ffa';
    const room = {
      code,
      hostId: socket.id,
      mode,
      evenFooting: Boolean(payload.evenFooting),
      state: 'lobby',
      timeLeft: MATCH_DURATION_SEC,
      timer: null,
      players: new Map()
    };

    const player = {
      id: socket.id,
      name: sanitizeName(payload.name),
      team: mode === 'teams' ? 'alpha' : 'ffa',
      color: sanitizeColor(payload.color),
      hp: MAX_HP,
      shield: MAX_SHIELD,
      kills: 0,
      deaths: 0,
      alive: true,
      ready: true,
      weapon: payload.weapon || 'Viper',
      flashedUntil: 0,
      lastHitAt: 0
    };

    room.players.set(socket.id, player);
    rooms.set(code, room);
    socketToRoom.set(socket.id, code);
    socket.join(code);

    const data = serializeRoom(room);
    if (typeof cb === 'function') cb({ ok: true, room: data });
    broadcastRoom(room);
  });

  socket.on('join_room', (payload = {}, cb) => {
    const code = String(payload.code || '').trim().toUpperCase();
    const room = rooms.get(code);

    if (!room) {
      if (typeof cb === 'function') cb({ ok: false, error: 'Room not found.' });
      return;
    }

    if (room.players.size >= getMaxPlayers(room.mode)) {
      if (typeof cb === 'function') cb({ ok: false, error: 'Room is full.' });
      return;
    }

    leaveCurrentRoom(socket);

    const player = {
      id: socket.id,
      name: sanitizeName(payload.name),
      team: assignTeam(room, payload.team),
      color: sanitizeColor(payload.color),
      hp: MAX_HP,
      shield: MAX_SHIELD,
      kills: 0,
      deaths: 0,
      alive: true,
      ready: true,
      weapon: payload.weapon || 'Viper',
      flashedUntil: 0,
      lastHitAt: 0
    };

    room.players.set(socket.id, player);
    socketToRoom.set(socket.id, code);
    socket.join(code);

    const data = serializeRoom(room);
    if (typeof cb === 'function') cb({ ok: true, room: data });
    broadcastRoom(room);
  });

  socket.on('update_player', (payload = {}) => {
    const code = socketToRoom.get(socket.id);
    const room = rooms.get(code);
    if (!room) return;
    const p = room.players.get(socket.id);
    if (!p) return;

    if (payload.name) p.name = sanitizeName(payload.name);
    if (payload.color) p.color = sanitizeColor(payload.color);
    if (payload.weapon) p.weapon = String(payload.weapon).slice(0, 20);
    if (room.mode === 'teams' && (payload.team === 'alpha' || payload.team === 'bravo')) {
      p.team = payload.team;
    }
    if (typeof payload.evenFooting === 'boolean' && room.hostId === socket.id) {
      room.evenFooting = payload.evenFooting;
    }

    broadcastRoom(room);
  });

  socket.on('start_match', (payload, cb) => {
    const code = socketToRoom.get(socket.id);
    const room = rooms.get(code);
    if (!room) {
      if (typeof cb === 'function') cb({ ok: false, error: 'Not in a room.' });
      return;
    }
    if (room.hostId !== socket.id) {
      if (typeof cb === 'function') cb({ ok: false, error: 'Only host can start.' });
      return;
    }
    startMatch(room);
    if (typeof cb === 'function') cb({ ok: true });
  });

  socket.on('fire_hit', (payload = {}) => {
    const code = socketToRoom.get(socket.id);
    const room = rooms.get(code);
    if (!room || room.state !== 'playing') return;

    const attacker = room.players.get(socket.id);
    if (!attacker || !attacker.alive) return;

    // Resolve target either by explicit targetId or matched targetColor
    let victim = null;
    if (payload.targetId && room.players.has(payload.targetId)) {
      victim = room.players.get(payload.targetId);
    } else if (payload.targetColor) {
      const color = sanitizeColor(payload.targetColor);
      const candidates = Array.from(room.players.values()).filter(
        (p) => p.id !== attacker.id && p.alive && p.color === color &&
          (room.mode !== 'teams' || p.team !== attacker.team)
      );
      if (candidates.length > 0) {
        victim = candidates[0];
      }
    }

    if (victim) {
      const distanceFalloff = payload.distance && payload.distance > 20 ? 0.75 : 1.0;
      applyDamage(
        room,
        attacker,
        victim,
        (Number(payload.damage) || 20) * distanceFalloff,
        payload.weapon || attacker.weapon
      );
    }
  });

  socket.on('self_hit', (payload = {}) => {
    const code = socketToRoom.get(socket.id);
    const room = rooms.get(code);
    if (!room || room.state !== 'playing') return;
    const victim = room.players.get(socket.id);
    if (!victim || !victim.alive) return;
    applyDamage(room, null, victim, Number(payload.damage) || 25, 'Manual Tag');
  });

  socket.on('flashbang', () => {
    const code = socketToRoom.get(socket.id);
    const room = rooms.get(code);
    if (!room || room.state !== 'playing') return;
    const sender = room.players.get(socket.id);
    if (!sender) return;

    const until = Date.now() + 2600;
    for (const p of room.players.values()) {
      if (p.id === sender.id) continue;
      if (room.mode === 'teams' && p.team === sender.team) continue;
      p.flashedUntil = until;
      io.to(p.id).emit('flashed', { durationMs: 2600, by: sender.name });
    }
    broadcastRoom(room);
  });

  socket.on('leave_room', () => {
    leaveCurrentRoom(socket);
  });

  socket.on('disconnect', () => {
    leaveCurrentRoom(socket);
  });
});

server.listen(PORT, () => {
  console.log(`Light Wars AR server listening on http://localhost:${PORT}`);
});
