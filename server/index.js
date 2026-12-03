const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');
const { GameEngine, CAT_CARDS, MOUSE_CARDS } = require('./gameEngine');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingInterval: 20000,
  pingTimeout: 45000
});

app.use(express.static(path.join(__dirname, '../public')));
app.get('/health', (_req, res) => res.json({ ok: true, rooms: rooms.size }));

const rooms = new Map();

function makeRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return rooms.has(code) ? makeRoomCode() : code;
}

function getRoomPublicLobby(room) {
  return {
    code: room.code,
    title: room.roomTitle || `${room.code} 방`,
    isLocked: Boolean(room.isLocked),
    hostToken: room.hostToken,
    cheeseMode: 'three',
    showCatChecks: Boolean(room.showCatChecks),
    aiDifficulty: room.aiDifficulty || 'normal',
    started: Boolean(room.engine),
    players: Array.from(room.players.entries()).map(([token, p]) => ({
      token,
      name: p.name,
      connected: Boolean(p.socketId),
      isHost: token === room.hostToken,
      ready: Boolean(p.ready),
      seats: room.seats.filter(s => s.token === token).map(s => s.label)
    })),
    seats: room.seats.map(s => ({
      seatKey: s.seatKey,
      team: s.team,
      index: s.index,
      label: s.label,
      playerName: s.playerName,
      connected: Boolean(s.socketId),
      isAI: s.isAI,
      aiDifficulty: s.aiDifficulty || 'normal'
    }))
  };
}

function scheduleRoomAI(room) {
  if (room.aiTimer) { clearTimeout(room.aiTimer); room.aiTimer = null; }
  if (!room.engine || !room.engine.hasPendingAI()) return;
  room.aiTimer = setTimeout(() => {
    room.aiTimer = null;
    if (!rooms.has(room.code) || !room.engine) return;
    const acted = room.engine.stepSingleAI();
    if (acted) {
      broadcastRoom(room);
      scheduleRoomAI(room);
    }
  }, 850);
}

function getPublicRoomList() {
  const list = [];
  rooms.forEach(room => {
    const host = room.players.get(room.hostToken);
    list.push({
      code: room.code,
      title: room.roomTitle || `${host?.name || '방장'}의 방`,
      hostName: host?.name || '방장',
      isLocked: Boolean(room.isLocked),
      playerCount: room.players.size,
      humanSeats: room.seats.filter(s => Boolean(s.token)).length,
      started: Boolean(room.engine),
    });
  });
  return list.sort((a, b) => Number(a.started) - Number(b.started));
}

function broadcastRoomList() {
  io.emit('room:list', getPublicRoomList());
}

function broadcastRoom(room) {
  const lobby = getRoomPublicLobby(room);
  room.players.forEach(p => {
    if (!p.socketId) return;
    const sock = io.sockets.sockets.get(p.socketId);
    if (!sock) return;
    const mySeats = room.seats.filter(s => s.token === p.token);
    const team = mySeats.length ? mySeats[0].team : 'spectator';
    sock.emit('room:update', {
      lobby,
      me: {
        token: p.token,
        name: p.name,
        team,
        seatKey: mySeats[0]?.seatKey || null,
        seatIndex: mySeats.length ? mySeats[0].index : null,
        seatKeys: mySeats.map(s => s.seatKey),
        seatIndices: mySeats.map(s => s.index),
        isHost: p.token === room.hostToken
      },
      game: room.engine ? room.engine.getFilteredState(team) : null
    });
  });
}

function removePlayerFromRoom(socket) {
  const code = socket.data?.roomCode;
  const token = socket.data?.token;
  if (!code || !token) return;
  const room = rooms.get(code);
  if (!room) return;

  socket.leave(code);
  room.players.delete(token);
  room.seats.forEach(s => {
    if (s.token === token) {
      s.token = null;
      s.playerName = null;
      s.socketId = null;
      s.isAI = true;
    }
  });
  socket.data = {};

  if (room.players.size === 0) {
    if (room.aiTimer) clearTimeout(room.aiTimer);
    rooms.delete(code);
    broadcastRoomList();
    return;
  }
  if (room.hostToken === token) {
    const nextPlayer = room.players.values().next().value;
    if (nextPlayer) {
      room.hostToken = nextPlayer.token;
      nextPlayer.ready = false;
    }
  }
  broadcastRoom(room);
  broadcastRoomList();
}

io.on('connection', socket => {
  socket.emit('meta:cards', { CAT_CARDS, MOUSE_CARDS });
  socket.emit('room:list', getPublicRoomList());
  socket.on('room:list', () => socket.emit('room:list', getPublicRoomList()));

  socket.on('room:create', ({ playerName, token, isLocked = false, password = '', roomTitle = '', showCatChecks = true } = {}) => {
    const locked = Boolean(isLocked);
    const cleanPw = String(password || '').trim().slice(0, 20);
    if (locked && !cleanPw) {
      return socket.emit('room:error', '잠금방 비밀번호를 입력하세요.');
    }
    removePlayerFromRoom(socket);
    const code = makeRoomCode();
    const pToken = token || crypto.randomBytes(8).toString('hex');
    const cleanName = String(playerName || '').trim().slice(0, 14) || '방장';
    const cleanTitle = String(roomTitle || '').trim().slice(0, 20) || `${cleanName}의 방`;
    const room = {
      code,
      roomTitle: cleanTitle,
      isLocked: locked,
      password: locked ? cleanPw : '',
      hostToken: pToken,
      cheeseMode: 'three',
      showCatChecks: showCatChecks !== false,
      aiDifficulty: 'normal',
      engine: null,
      players: new Map(),
      seats: [
        { seatKey: 'mouse_0', team: 'mouse', index: 0, label: '생쥐 A', token: pToken, playerName: playerName || '생쥐 A', socketId: socket.id, isAI: false, aiDifficulty: 'normal' },
        { seatKey: 'mouse_1', team: 'mouse', index: 1, label: '생쥐 B', token: null, playerName: null, socketId: null, isAI: true, aiDifficulty: 'normal' },
        { seatKey: 'cat_0', team: 'cat', index: 0, label: '고양이 1', token: null, playerName: null, socketId: null, isAI: true, aiDifficulty: 'normal' },
        { seatKey: 'cat_1', team: 'cat', index: 1, label: '고양이 2', token: null, playerName: null, socketId: null, isAI: true, aiDifficulty: 'normal' },
        { seatKey: 'cat_2', team: 'cat', index: 2, label: '고양이 3', token: null, playerName: null, socketId: null, isAI: true, aiDifficulty: 'normal' }
      ],
      chat: []
    };
    room.players.set(pToken, { token: pToken, name: playerName || '플레이어', socketId: socket.id, ready: false });
    rooms.set(code, room);
    socket.join(code);
    socket.data = { roomCode: code, token: pToken };
    broadcastRoom(room);
    broadcastRoomList();
  });

  socket.on('room:join', ({ code, playerName, token, password = '' } = {}) => {
    const clean = String(code || '').trim().toUpperCase();
    const room = rooms.get(clean);
    if (!room) return socket.emit('room:error', '존재하지 않는 방 코드입니다.');
    const pToken = token || crypto.randomBytes(8).toString('hex');

    if (!room.players.has(pToken) && room.isLocked) {
      const cleanPw = String(password || '').trim();
      if (!cleanPw) {
        return socket.emit('room:needPassword', { code: room.code, title: room.roomTitle });
      }
      if (cleanPw !== room.password) {
        return socket.emit('room:error', '비밀번호가 일치하지 않습니다.');
      }
    }

    if (room.players.has(pToken)) {
      const existing = room.players.get(pToken);
      existing.socketId = socket.id;
      if (playerName) existing.name = playerName;
      room.seats.forEach(seat => {
        if (seat.token === pToken) { seat.socketId = socket.id; seat.playerName = existing.name; }
      });
    } else {
      const name = playerName || `플레이어${room.players.size + 1}`;
      room.players.set(pToken, { token: pToken, name, socketId: socket.id, ready: false });
      if (!room.engine) {
        const emptySeat = room.seats.find(s => !s.token);
        if (emptySeat) {
          emptySeat.token = pToken;
          emptySeat.playerName = name;
          emptySeat.socketId = socket.id;
          emptySeat.isAI = false;
        }
      }
    }
    socket.join(clean);
    socket.data = { roomCode: clean, token: pToken };
    broadcastRoom(room);
    broadcastRoomList();
  });

  socket.on('room:leave', () => {
    removePlayerFromRoom(socket);
    socket.emit('room:left');
  });

  socket.on('room:kick', ({ targetToken } = {}) => {
    const room = rooms.get(socket.data?.roomCode);
    if (!room || room.hostToken !== socket.data?.token) return;
    if (!targetToken || targetToken === room.hostToken) return;
    const targetPlayer = room.players.get(targetToken);
    if (!targetPlayer) return;

    room.players.delete(targetToken);
    room.seats.forEach(s => {
      if (s.token === targetToken) {
        s.token = null;
        s.playerName = null;
        s.socketId = null;
        s.isAI = true;
      }
    });

    if (targetPlayer.socketId) {
      const targetSock = io.sockets.sockets.get(targetPlayer.socketId);
      if (targetSock) {
        targetSock.leave(room.code);
        targetSock.data = {};
        targetSock.emit('room:kicked', '방장에 의해 방에서 내보내졌습니다.');
      }
    }
    broadcastRoom(room);
    broadcastRoomList();
  });

  socket.on('room:claimSeat', ({ seatKey }) => {
    const room = rooms.get(socket.data?.roomCode);
    if (!room || room.engine) return;
    const token = socket.data.token;
    const player = room.players.get(token);
    const target = room.seats.find(s => s.seatKey === seatKey);
    if (!target || (target.token && target.token !== token)) return;

    // If clicking a seat I already control -> release it back to AI!
    if (target.token === token) {
      target.token = null;
      target.playerName = null;
      target.socketId = null;
      target.isAI = true;
      broadcastRoom(room);
      return;
    }

    // If switching to the opposite team -> release previous team's seats first (no peeking both teams)
    room.seats.forEach(s => {
      if (s.token === token && s.team !== target.team) {
        s.token = null; s.playerName = null; s.socketId = null; s.isAI = true;
      }
    });

    // Claim this seat (allows owning multiple seats on the same team!)
    target.token = token;
    target.playerName = player.name;
    target.socketId = socket.id;
    target.isAI = false;
    broadcastRoom(room);
  });

  socket.on('room:claimTeamAll', ({ team }) => {
    const room = rooms.get(socket.data?.roomCode);
    if (!room || room.engine) return;
    const token = socket.data.token;
    const player = room.players.get(token);
    if (!['mouse', 'cat'].includes(team)) return;

    // Release opposite team seats
    room.seats.forEach(s => {
      if (s.token === token && s.team !== team) {
        s.token = null; s.playerName = null; s.socketId = null; s.isAI = true;
      }
    });
    // Claim all empty seats on requested team
    room.seats.forEach(s => {
      if (s.team === team && !s.token) {
        s.token = token;
        s.playerName = player.name;
        s.socketId = socket.id;
        s.isAI = false;
      }
    });
    broadcastRoom(room);
  });

  socket.on('room:releaseExtraSeats', () => {
    const room = rooms.get(socket.data?.roomCode);
    if (!room || room.engine) return;
    const token = socket.data.token;
    let kept = false;
    room.seats.forEach(s => {
      if (s.token === token) {
        if (!kept) { kept = true; }
        else { s.token = null; s.playerName = null; s.socketId = null; s.isAI = true; }
      }
    });
    broadcastRoom(room);
  });

  socket.on('room:setSeatDifficulty', ({ seatKey, aiDifficulty } = {}) => {
    const room = rooms.get(socket.data?.roomCode);
    if (!room || room.engine || room.hostToken !== socket.data.token) return;
    if (!['easy', 'normal', 'hard'].includes(aiDifficulty)) return;
    const seat = room.seats.find(s => s.seatKey === seatKey);
    if (!seat) return;
    seat.aiDifficulty = aiDifficulty;
    broadcastRoom(room);
  });

  socket.on('room:setMode', ({ isLocked, password, roomTitle, showCatChecks, aiDifficulty } = {}) => {
    const room = rooms.get(socket.data?.roomCode);
    if (!room || room.engine || room.hostToken !== socket.data.token) return;
    if (isLocked !== undefined) {
      const nextLocked = Boolean(isLocked);
      if (nextLocked) {
        const cleanPw = String(password || room.password || '').trim().slice(0, 20);
        if (!cleanPw) return socket.emit('room:error', '잠금방 비밀번호를 입력하세요.');
        room.isLocked = true;
        room.password = cleanPw;
      } else {
        room.isLocked = false;
        room.password = '';
      }
    }
    if (typeof roomTitle === 'string' && roomTitle.trim()) room.roomTitle = roomTitle.trim().slice(0, 20);
    if (showCatChecks !== undefined) room.showCatChecks = Boolean(showCatChecks);
    if (['easy', 'normal', 'hard'].includes(aiDifficulty)) room.aiDifficulty = aiDifficulty;
    broadcastRoom(room);
    broadcastRoomList();
  });

  socket.on('room:toggleReady', () => {
    const room = rooms.get(socket.data?.roomCode);
    if (!room || room.engine) return;
    const p = room.players.get(socket.data?.token);
    if (!p || room.hostToken === p.token) return;
    p.ready = !p.ready;
    broadcastRoom(room);
  });

  socket.on('room:start', () => {
    const room = rooms.get(socket.data?.roomCode);
    if (!room || room.hostToken !== socket.data.token) return;
    const unready = Array.from(room.players.values()).filter(
      p => p.token !== room.hostToken && room.seats.some(s => s.token === p.token) && !p.ready
    );
    if (unready.length) {
      return socket.emit('room:error', `아직 준비하지 않은 참가자가 있습니다 (${unready.map(p => p.name).join(', ')})`);
    }
    room.players.forEach(p => { p.ready = false; });
    const seatCfg = {
      mice: room.seats.filter(s => s.team === 'mouse').map(s => ({ name: s.playerName || s.label, isAI: !s.token, aiDifficulty: s.aiDifficulty || 'normal' })),
      cats: room.seats.filter(s => s.team === 'cat').map(s => ({ name: s.playerName || s.label, isAI: !s.token, aiDifficulty: s.aiDifficulty || 'normal' }))
    };
    room.engine = new GameEngine(seatCfg, { cheeseMode: room.cheeseMode, showCatChecks: room.showCatChecks, aiDifficulty: room.aiDifficulty });
    broadcastRoom(room);
    broadcastRoomList();
    scheduleRoomAI(room);
  });

  socket.on('game:action', payload => {
    const room = rooms.get(socket.data?.roomCode);
    if (!room || !room.engine) return;
    const mySeats = room.seats.filter(s => s.token === socket.data.token);
    if (!mySeats.length) return socket.emit('room:error', '관전자는 행동할 수 없습니다.');
    const myTeam = mySeats[0].team;
    const myIndices = mySeats.map(s => s.index);

    let res = { error: '알 수 없는 명령' };
    const { type } = payload;

    if (myTeam === 'mouse') {
      if (type === 'placeCheese') {
        res = room.engine.placeCheese(payload.nodeId);
      } else if (type === 'placeMouseStart') {
        if (!myIndices.includes(room.engine.state.setupMouseIdx)) {
          res = { error: '본인이 조종하는 생쥐의 시작 위치만 선택할 수 있습니다!' };
        } else {
          res = room.engine.placeMouseStart(payload.nodeId);
        }
      } else if (type === 'stageMouseMove') {
        if (!myIndices.includes(payload.mouseId)) {
          res = { error: '다른 플레이어(또는 AI)의 생쥐 말은 움직일 수 없습니다!' };
        } else {
          res = room.engine.stageMouseMove(payload.mouseId, payload.nodeId, payload.cardType || null);
        }
      } else if (type === 'setMouseReady') {
        if (!myIndices.includes(payload.mouseId)) {
          res = { error: '본인이 조종하는 생쥐의 준비 상태만 변경할 수 있습니다!' };
        } else {
          res = room.engine.setMouseReady(payload.mouseId, payload.ready);
        }
      } else if (type === 'setMouseAutoReady') {
        if (!myIndices.includes(payload.mouseId)) {
          res = { error: '본인이 조종하는 생쥐의 자동 준비만 변경할 수 있습니다!' };
        } else {
          res = room.engine.setMouseAutoReady(payload.mouseId, payload.autoReady);
        }
      } else if (type === 'confirmMouseTurn') {
        res = room.engine.confirmMouseTurn();
      }
    } else if (myTeam === 'cat') {
      if (type === 'placeCatStart') {
        if (!myIndices.includes(room.engine.state.setupCatIdx)) {
          res = { error: '본인이 조종하는 고양이 차례에만 배치할 수 있습니다!' };
        } else {
          res = room.engine.placeCatStart(payload.edgeId);
        }
      } else if (type === 'catAction') {
        if (!myIndices.includes(payload.catId)) {
          res = { error: '다른 플레이어(또는 AI)의 고양이 말은 움직일 수 없습니다!' };
        } else {
          res = room.engine.catAction({ ...payload, catId: payload.catId });
        }
      } else if (type === 'selectDraftCard') {
        if (!myIndices.includes(payload.catId)) {
          res = { error: '본인이 조종하는 고양이의 증강만 선택할 수 있습니다!' };
        } else {
          res = room.engine.selectDraftCard(payload.cardIdx, payload.catId);
        }
      }
    }

    if (res.error) socket.emit('room:error', res.error);
    else { broadcastRoom(room); scheduleRoomAI(room); }
  });

  socket.on('chat:send', ({ channel, text }) => {
    const room = rooms.get(socket.data?.roomCode);
    if (!room || !text || !String(text).trim()) return;
    const token = socket.data.token;
    const player = room.players.get(token);
    const seat = room.seats.find(s => s.token === token);
    const msg = {
      id: Date.now(),
      sender: player?.name || '익명',
      team: seat?.team || 'spectator',
      channel: channel === 'team' ? (seat?.team || 'public') : 'public',
      text: String(text).trim().slice(0, 200)
    };
    room.players.forEach(p => {
      if (!p.socketId) return;
      const pSeat = room.seats.find(s => s.token === p.token);
      if (msg.channel === 'public' || msg.channel === pSeat?.team) {
        io.to(p.socketId).emit('chat:msg', msg);
      }
    });
  });

  socket.on('disconnect', () => {
    const room = rooms.get(socket.data?.roomCode);
    if (!room) return;
    const token = socket.data.token;
    const p = room.players.get(token);
    if (p && p.socketId === socket.id) p.socketId = null;
    room.seats.forEach(seat => {
      if (seat.token === token && seat.socketId === socket.id) seat.socketId = null;
    });
    broadcastRoom(room);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`🧀 치즈를 훔쳐라! 멀티 서버 실행 중: http://localhost:${PORT}`);
});
