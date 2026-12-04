const socket = io();
let GRAPH = null;
let ASSETS = null;
let CARD_META = null;
const IMGS = {};
let NODES = {};
let EDGES = {};
let RED_EDGES = [];
let NODE_ADJ = {};
let EDGE_ADJ = {};
let WALL_ADJ = {};

const HOLES = [2, 9, 142, 149];
const OPPOSITE_HOLE = { 2: 142, 142: 2, 9: 149, 149: 9 };
const QUAD_NAMES = ['A 구역', 'B 구역', 'C 구역', 'D 구역'];
const QUAD_START_BLACKS = {
  0: [1, 2, 3, 11, 12, 13],
  1: [8, 9, 10, 18, 19, 20],
  2: [131, 132, 133, 141, 142, 143],
  3: [138, 139, 140, 148, 149, 150]
};

let roomState = null; // { lobby, me, game }
let localUI = {
  selectedMouseId: 0,
  selectedMouseCard: null,
  selectedCatId: null,
  catMoveEdge: null,
  catMode: 'move', // 'move' | 'search' | 'capture' | 'ability'
  activeAbility: null, // { catId, cardId }
  controllingClone: false,
  draftCardIdx: null,
  sideDrawerOpen: false,
  catChecksFilter: 'all',
  replayActive: false,
  replayIdx: 0,
  replayPlaying: false,
  replaySpeed: 1
};
let replayTimer = null;

function getStoredToken() {
  try {
    let t = localStorage.getItem('stc_token');
    if (!t) {
      t = Math.random().toString(36).slice(2) + Date.now().toString(36);
      localStorage.setItem('stc_token', t);
    }
    return t;
  } catch { return 'tok_' + Math.random().toString(36).slice(2); }
}

let lastSeenPopupId = null;
let noticeFadeTimer = null;
function playSfxForNotice(text, tone) {
  if (!window.GameAudio || !text) return;
  if (text.includes('검거') || text.includes('포획')) return window.GameAudio.play('capture');
  if (text.includes('라운드 종료')) return window.GameAudio.play('round_end');
  if (text.includes('치즈') && (text.includes('빼앗') || text.includes('뺏') || text.includes('도둑') || tone === 'fail')) {
    return window.GameAudio.play('cheese_stolen');
  }
  if (text.includes('치즈') && text.includes('배치')) return window.GameAudio.play('place_cheese');
  if (text.includes('치즈') || tone === 'cheese') return window.GameAudio.play('cheese');
  if (text.includes('탈출') || tone === 'escape') return window.GameAudio.play('escape');
  if (text.includes('질주') || text.includes('담 넘기') || text.includes('쥐구멍') || text.includes('특수')) {
    return window.GameAudio.play('skill');
  }
  if (text.includes('증강')) return window.GameAudio.play('augment');
  if (tone === 'found') return window.GameAudio.play('found');
  if (tone === 'miss') return window.GameAudio.play('miss');
  if (tone === 'fail') return window.GameAudio.play('capture');
}

function showActionNotice(text, tone = 'info', suppressSfx = false) {
  if (!suppressSfx) playSfxForNotice(text, tone);
  const el = document.getElementById('actionNotice');
  if (!el || !text) return;
  const toneStyles = {
    found: 'bg-emerald-950/95 border-emerald-400 text-emerald-200',
    escape: 'bg-teal-950/95 border-teal-400 text-teal-200',
    cheese: 'bg-amber-950/95 border-amber-400 text-amber-200',
    mouse: 'bg-sky-950/95 border-sky-400 text-sky-200',
    cat: 'bg-orange-950/95 border-orange-400 text-orange-200',
    fail: 'bg-red-950/95 border-red-400 text-red-200',
    miss: 'bg-stone-900/95 border-stone-500 text-stone-200',
    info: 'bg-stone-900/95 border-amber-400/80 text-amber-200'
  };
  const cls = toneStyles[tone] || toneStyles.info;
  const spriteMap = {
    cheese: 'token_cheese',
    escape: 'mouse_1',
    mouse: 'mouse_2',
    cat: 'cat_1',
    found: 'token_clue'
  };
  const spriteKey = spriteMap[tone];
  const imgSrc = (spriteKey && ASSETS?.[spriteKey]) ? ASSETS[spriteKey] : null;
  el.className = `pointer-events-none fixed top-20 left-1/2 -translate-x-1/2 z-50 px-5 py-3 rounded-2xl border text-sm sm:text-base font-extrabold shadow-2xl transition-opacity duration-500 flex items-center gap-3 max-w-[92vw] ${cls}`;
  el.innerHTML = `${imgSrc ? `<img src="${imgSrc}" alt="" class="w-8 h-8 object-contain shrink-0 drop-shadow" />` : ''}<span class="leading-snug"></span>`;
  el.querySelector('span').textContent = text;
  requestAnimationFrame(() => { el.style.opacity = '1'; });
  clearTimeout(noticeFadeTimer);
  noticeFadeTimer = setTimeout(() => { el.style.opacity = '0'; }, 2400);
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.add('hidden'), 2600);
}

async function bootAssets() {
  const [gRes, aRes] = await Promise.all([
    fetch('/data/board_graph.json'),
    fetch('/data/assets_bundle.json')
  ]);
  GRAPH = await gRes.json();
  ASSETS = await aRes.json();
  WALL_ADJ = GRAPH.wallAdj || {};

  GRAPH.nodes.forEach(n => { NODES[n.id] = n; NODE_ADJ[n.id] = []; });
  const nodeEdges = {};
  GRAPH.nodes.forEach(n => { nodeEdges[n.id] = []; });
  const roadMap = new Map();
  GRAPH.edges.forEach(e => {
    EDGES[e.id] = e;
    if (e.red) RED_EDGES.push(e.id);
    const touchNodes = e.adjNodes || [e.u, e.v];
    touchNodes.forEach(nid => nodeEdges[nid].push(e.id));
    const a = Math.min(e.u, e.v), b = Math.max(e.u, e.v);
    const key = `${a}-${b}`;
    if (!roadMap.has(key)) roadMap.set(key, { u: e.u, v: e.v, edgeIds: [] });
    roadMap.get(key).edgeIds.push(e.id);
  });
  roadMap.forEach(({ u, v, edgeIds }) => {
    NODE_ADJ[u].push({ to: v, edgeIds });
    NODE_ADJ[v].push({ to: u, edgeIds });
  });
  GRAPH.edges.forEach(e => {
    const s = new Set();
    const touchNodes = e.adjNodes || [e.u, e.v];
    touchNodes.forEach(nid => nodeEdges[nid].forEach(id => { if (id !== e.id) s.add(id); }));
    if (e.partnerEdgeId !== undefined) s.add(e.partnerEdgeId);
    EDGE_ADJ[e.id] = Array.from(s);
  });

  Object.entries(ASSETS).forEach(([k, uri]) => {
    const im = new Image();
    im.onload = () => renderBoard();
    im.src = uri;
    IMGS[k] = im;
  });

  if (CARD_META) renderAugmentGuide();

  initNicknameAndInvite();
}

// === CLIENT-SIDE LEGAL MOVE GUIDELINE CALCULATORS ===
function catHasCard(cat, cardId) {
  return (cat.cards || []).some(c => c.id === cardId || c.copiedId === cardId);
}

function getCatOccupiedEdges(game, excludeCatId = -1) {
  const s = new Set();
  game.cats.forEach(c => { if (c.id !== excludeCatId && c.edgeId !== null) s.add(c.edgeId); });
  if (game.cloneCat?.active && game.cloneCat.edgeId !== null) s.add(game.cloneCat.edgeId);
  return s;
}

function getCatDisplayName(cat) {
  if (!cat) return '고양이';
  const base = `고양이 ${cat.id + 1}`;
  return (cat.name && cat.name !== base) ? `${base} (${cat.name})` : base;
}

function getMouseDisplayName(m) {
  if (!m) return '생쥐';
  const base = m.id === 0 ? '생쥐 A' : '생쥐 B';
  return (m.name && m.name !== base) ? `${base} (${m.name})` : base;
}

function getClientSprintMidNode(fromNode, toNode, blocked = null) {
  for (const { to: mid } of NODE_ADJ[fromNode] || []) {
    if (mid === blocked) continue;
    if ((NODE_ADJ[mid] || []).some(x => x.to === toNode)) return mid;
  }
  return null;
}

function getClientEdgePath(startEdgeId, targetEdgeId, maxSteps = 4) {
  if (startEdgeId === null || targetEdgeId === null) return [];
  if (startEdgeId === targetEdgeId) return [startEdgeId];
  const parent = { [startEdgeId]: null };
  const dist = { [startEdgeId]: 0 };
  const q = [startEdgeId];
  while (q.length) {
    const cur = q.shift();
    if (dist[cur] >= maxSteps) continue;
    for (const nxt of EDGE_ADJ[cur] || []) {
      if (dist[nxt] === undefined) {
        dist[nxt] = dist[cur] + 1;
        parent[nxt] = cur;
        if (nxt === targetEdgeId) {
          const path = [];
          let p = nxt;
          while (p !== null) { path.push(p); p = parent[p]; }
          return path.reverse();
        }
        q.push(nxt);
      }
    }
  }
  return [startEdgeId, targetEdgeId];
}

function getClientEdgeQuadrants(edgeId) {
  const e = EDGES[edgeId];
  if (!e) return [0];
  const nids = e.adjNodes || [e.u, e.v];
  return Array.from(new Set(nids.map(nid => NODES[nid].q)));
}

function getClientEdgeQuadrant(edgeId) {
  return getClientEdgeQuadrants(edgeId)[0];
}

function catHasLonelyBonus(game, cat, overrideEdgeId = null) {
  const eid = overrideEdgeId !== null ? overrideEdgeId : cat?.edgeId;
  if (!catHasCard(cat, 'bronze_4') || eid === null || eid === undefined) return false;
  const myQs = new Set(getClientEdgeQuadrants(eid));
  return !game.cats.some(o =>
    o.id !== cat.id && o.edgeId !== null && getClientEdgeQuadrants(o.edgeId).some(q => myQs.has(q))
  );
}

function getClientLonelyExtraNodes(game, cat, overrideEdgeId = null) {
  if (!cat || !catHasLonelyBonus(game, cat, overrideEdgeId) || cat.lonelyBonusUsedThisTurn || !cat.searchedNodes?.length) return [];
  const searchedSet = new Set(cat.searchedNodes);
  const out = new Set();
  cat.searchedNodes.forEach(s => {
    (NODE_ADJ[s] || []).forEach(({ to: adjN }) => {
      if (!searchedSet.has(adjN)) out.add(adjN);
    });
  });
  return Array.from(out);
}

function getCatAdjacentNodes(edgeId, extraRange = false) {
  const e = EDGES[edgeId];
  if (!e) return [];
  const base = new Set(e.adjNodes || [e.u, e.v]);
  if (extraRange) {
    Array.from(base).forEach(nid => (NODE_ADJ[nid] || []).forEach(({ to }) => base.add(to)));
  }
  return Array.from(base);
}

function getClientEdgeDistance(startEdgeId, targetEdgeId, maxSteps = 3) {
  if (startEdgeId === targetEdgeId) return 0;
  const dist = { [startEdgeId]: 0 };
  const q = [startEdgeId];
  while (q.length) {
    const cur = q.shift();
    if (dist[cur] >= maxSteps) continue;
    for (const nxt of EDGE_ADJ[cur] || []) {
      if (dist[nxt] === undefined) {
        dist[nxt] = dist[cur] + 1;
        if (nxt === targetEdgeId) return dist[nxt];
        q.push(nxt);
      }
    }
  }
  return Infinity;
}

function isCatUsingExtraMove(game, catId, targetEdgeId) {
  if (localUI.controllingClone || catId === null || targetEdgeId === null) return false;
  const cat = game?.cats?.[catId];
  if (!cat || !catHasCard(cat, 'silver_1')) return false;
  return Boolean(cat.usedExtraMoveThisTurn) || getClientEdgeDistance(cat.edgeId, targetEdgeId, 3) > 2;
}

function getCatReachableEdges(game, catId) {
  const cat = game.cats[catId];
  if (!cat || cat.edgeId === null) return [];
  if (catHasCard(cat, 'gold_1')) return [cat.edgeId];
  const occ = getCatOccupiedEdges(game, catId);
  if (catHasCard(cat, 'silver_5') && (cat.failedSearches || 0) >= 5) {
    return GRAPH.edges.map(e => e.id).filter(eid => eid === cat.edgeId || !occ.has(eid));
  }
  const maxSteps = catHasCard(cat, 'silver_1') ? 3 : 2;
  const dist = { [cat.edgeId]: 0 };
  const q = [cat.edgeId];
  while (q.length) {
    const cur = q.shift();
    if (dist[cur] >= maxSteps) continue;
    for (const nxt of (EDGE_ADJ[cur] || [])) {
      if (dist[nxt] === undefined) {
        dist[nxt] = dist[cur] + 1;
        q.push(nxt);
      }
    }
  }
  const res = new Set(Object.keys(dist).map(Number).filter(eid => eid === cat.edgeId || !occ.has(eid)));
  if (catHasCard(cat, 'gold_2')) {
    game.cats.forEach(o => {
      if (o.id !== catId && o.edgeId !== null) (EDGE_ADJ[o.edgeId] || []).forEach(eid => { if (!occ.has(eid)) res.add(eid); });
    });
  }
  return Array.from(res);
}

function getCloneReachableEdges(game) {
  if (!game.cloneCat?.active || game.cloneCat.edgeId === null) return [];
  const occ = getCatOccupiedEdges(game, -1);
  occ.delete(game.cloneCat.edgeId);
  const dist = { [game.cloneCat.edgeId]: 0 };
  const q = [game.cloneCat.edgeId];
  while (q.length) {
    const cur = q.shift();
    if (dist[cur] >= 2) continue;
    for (const nxt of (EDGE_ADJ[cur] || [])) {
      if (dist[nxt] === undefined) { dist[nxt] = dist[cur] + 1; q.push(nxt); }
    }
  }
  return Object.keys(dist).map(Number).filter(eid => eid === game.cloneCat.edgeId || !occ.has(eid));
}

function getMouseLegalMoves(game, mouseId, cardType = null) {
  const m = game.mice[mouseId];
  if (!m || m.delivered || m.pos == null) return [];
  const other = game.mice[1 - mouseId];
  const otherPos = other.delivered ? null : (other.pendingPos ?? other.pos);
  const catEdges = getCatOccupiedEdges(game);
  const blocked = (game.blockedNode && game.blockedNodeRound === game.round) ? game.blockedNode : null;
  const usedHoles = new Set(game.usedHolesThisRound || []);
  const out = new Set();

  if (!cardType) {
    (NODE_ADJ[m.pos] || []).forEach(({ to, edgeIds }) => {
      if (edgeIds.some(eid => catEdges.has(eid)) || to === otherPos || to === blocked) return;
      if (HOLES.includes(to) && usedHoles.has(to) && m.hasCheese) return;
      out.add(to);
    });
  } else if (cardType === 'sprint' && m.cards?.sprint) {
    const cheeseNodes = new Set((game.cheeses || []).filter(c => c.stolenBy === null).map(c => c.nodeId));
    (NODE_ADJ[m.pos] || []).forEach(({ to: mid }) => {
      if (mid === blocked) return;
      (NODE_ADJ[mid] || []).forEach(({ to }) => {
        if (to === m.pos || to === otherPos || to === blocked || cheeseNodes.has(to)) return;
        if (HOLES.includes(to) && usedHoles.has(to) && m.hasCheese) return;
        out.add(to);
      });
    });
  } else if (cardType === 'wall' && m.cards?.wall) {
    const cheeseNodes = new Set((game.cheeses || []).filter(c => c.stolenBy === null).map(c => c.nodeId));
    (WALL_ADJ[String(m.pos)] || []).forEach(to => {
      if (to === otherPos || to === blocked || cheeseNodes.has(to)) return;
      if (HOLES.includes(to) && usedHoles.has(to) && m.hasCheese) return;
      out.add(to);
    });
  } else if (cardType === 'hole' && m.cards?.hole && HOLES.includes(m.pos)) {
    const opp = OPPOSITE_HOLE[m.pos];
    if (opp && opp !== otherPos && opp !== blocked && !(usedHoles.has(opp) && m.hasCheese)) {
      out.add(opp);
    }
  }
  return Array.from(out);
}

// === SOCKET EVENTS ===
socket.on('meta:cards', meta => {
  CARD_META = meta;
  if (ASSETS) renderAugmentGuide();
});

socket.on('connect', () => {
  const rm = document.getElementById('roomMeta'); if (rm) { rm.textContent = ''; rm.classList.add('hidden'); }
  try {
    const qRoom = new URLSearchParams(location.search).get('room');
    const savedRoom = localStorage.getItem('stc_room');
    const savedName = localStorage.getItem('stc_name');
    if (!qRoom && savedRoom && savedName) {
      socket.emit('room:join', { code: savedRoom, playerName: savedName, token: getStoredToken() });
    }
  } catch {}
});

socket.on('room:error', msg => showToast('⚠️ ' + msg));

socket.on('room:update', data => {
  roomState = data;
  const myIndices = data.me?.seatIndices || [];
  if (data.me?.team === 'mouse' && myIndices.length) {
    const curM = data.game?.mice?.[localUI.selectedMouseId];
    if (!myIndices.includes(localUI.selectedMouseId) || curM?.delivered || curM?.movedThisTurn) {
      const nextUnmoved = myIndices.find(idx => {
        const m = data.game?.mice?.[idx];
        return m && !m.delivered && !m.movedThisTurn;
      });
      localUI.selectedMouseId = nextUnmoved !== undefined ? nextUnmoved : myIndices[0];
    }
  }
  if (data.me?.team === 'cat' && myIndices.length && data.game?.phase === 'CAT_TURN') {
    // Prefer any cat currently mid-search, else keep current if still unacted, else pick first unacted owned cat
    const midSearch = myIndices.find(idx => data.game.cats[idx]?.searchingThisTurn);
    if (midSearch !== undefined) {
      localUI.selectedCatId = midSearch;
      localUI.catMoveEdge = data.game.cats[midSearch].edgeId;
      localUI.catMode = 'search';
    } else {
      const curCat = localUI.selectedCatId !== null ? data.game.cats[localUI.selectedCatId] : null;
      if (curCat && curCat.sprintMode && localUI.catMode !== 'move') {
        localUI.catMode = 'move';
      }
      if (!curCat || !myIndices.includes(localUI.selectedCatId) || curCat.actedThisTurn) {
        const nextCatIdx = myIndices.find(idx => !data.game.cats[idx]?.actedThisTurn);
        if (nextCatIdx !== undefined) {
          localUI.selectedCatId = nextCatIdx;
          localUI.catMoveEdge = data.game.cats[nextCatIdx].edgeId;
          localUI.catMode = 'move';
          localUI.controllingClone = false;
        } else {
          localUI.selectedCatId = null;
          localUI.catMoveEdge = null;
          localUI.catMode = 'move';
          localUI.controllingClone = false;
        }
      }
    }
  }
  try { localStorage.setItem('stc_room', data.lobby.code); } catch {}
  renderAll();
});

function resetToLobbyUI(toastMsg) {
  roomState = null;
  localUI = { selectedMouseId: 0, selectedMouseCard: null, selectedCatId: null, catMoveEdge: null, catMode: 'move', activeAbility: null, controllingClone: false, draftCardIdx: null };
  try { localStorage.removeItem('stc_room'); } catch {}
  const rm = document.getElementById('roomMeta'); if (rm) { rm.textContent = ''; rm.classList.add('hidden'); }
  document.getElementById('roundBadge').classList.add('hidden');
  document.getElementById('phaseBadge').classList.add('hidden');
  document.getElementById('turnTrack').innerHTML = '';
  document.getElementById('btnCopyRoom').classList.add('hidden');
  document.getElementById('btnLeaveRoom').classList.add('hidden');
  document.getElementById('btnSideTab').classList.add('hidden');
  toggleSideDrawer(false);
  document.getElementById('gameView').classList.add('hidden');
  document.getElementById('lobbyView').classList.remove('hidden');
  document.getElementById('entryForms').classList.remove('hidden');
  document.getElementById('waitingRoom').classList.add('hidden');
  document.getElementById('waitSideColumn')?.classList.add('hidden');
  document.getElementById('chatBox').innerHTML = '';
  const waitChat = document.getElementById('waitChatBox');
  if (waitChat) waitChat.innerHTML = '';
  lastGameOverJingleKey = null;
  window.GameAudio?.setBgm('lobby');
  if (toastMsg) showToast(toastMsg);
}

socket.on('room:left', () => resetToLobbyUI('방에서 나왔습니다.'));
socket.on('room:kicked', msg => resetToLobbyUI(msg || '방에서 내보내졌습니다.'));

socket.on('chat:msg', msg => {
  const tag = msg.channel === 'public' ? '[전체]' : (msg.channel === 'mouse' ? '[🐭비밀]' : '[🐱팀]');
  const col = msg.channel === 'mouse' ? 'text-sky-300' : msg.channel === 'cat' ? 'text-orange-300' : 'text-stone-300';
  [document.getElementById('chatBox'), document.getElementById('waitChatBox')].forEach(box => {
    if (!box) return;
    const div = document.createElement('div');
    div.className = 'p-1.5 rounded bg-stone-900/70';
    div.innerHTML = `<span class="font-bold ${col}">${tag} ${msg.sender}:</span> <span class="text-stone-100"></span>`;
    div.querySelector('span:last-child').textContent = msg.text;
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
  });
});


let pendingInviteRoomCode = null;
let nicknameModalMode = 'setup'; // 'setup' | 'change'

function makeDefaultNickname() {
  const adjs = ['날쌘', '용감한', '은밀한', '똑똑한', '치즈찾는', '수상한'];
  const nouns = ['생쥐', '도둑', '탐정', '고양이', '치즈왕'];
  return `${adjs[Math.floor(Math.random() * adjs.length)]}${nouns[Math.floor(Math.random() * nouns.length)]}${Math.floor(10 + Math.random() * 90)}`;
}

function getCurrentNickname(fallback = '플레이어') {
  try {
    const saved = (localStorage.getItem('stc_name') || '').trim();
    if (saved) return saved;
  } catch {}
  const txt = (document.getElementById('displayLobbyName')?.textContent || '').trim();
  return (txt && txt !== '-') ? txt : fallback;
}

function setLobbyNicknameDisplay(name) {
  const el = document.getElementById('displayLobbyName');
  if (el) el.textContent = name || '-';
}

function openNicknameModal({ isChange = false, inviteCode = null } = {}) {
  nicknameModalMode = isChange ? 'change' : 'setup';
  pendingInviteRoomCode = inviteCode || null;
  const titleEl = document.getElementById('nicknameModalTitle');
  const descEl = document.getElementById('nicknameModalDesc');
  const cancelBtn = document.getElementById('btnCancelNickname');
  const modalInp = document.getElementById('inpModalNickname');

  if (titleEl) titleEl.textContent = isChange ? '닉네임 변경' : '닉네임 설정';
  if (descEl) {
    descEl.textContent = inviteCode
      ? `[${inviteCode}] 방에 입장하기 전 사용할 닉네임을 설정하세요.`
      : isChange
        ? '변경할 닉네임을 입력하세요.'
        : '게임에서 사용할 닉네임을 입력하세요. (브라우저에 자동 저장됩니다)';
  }
  if (cancelBtn) cancelBtn.classList.toggle('hidden', !isChange);
  if (modalInp) modalInp.value = isChange ? getCurrentNickname('') : makeDefaultNickname();
  document.getElementById('nicknameModal')?.classList.remove('hidden');
  setTimeout(() => { modalInp?.focus(); modalInp?.select(); }, 50);
}

function initNicknameAndInvite() {
  window.GameAudio?.setBgm('lobby');
  const params = new URLSearchParams(location.search);
  const qRoom = (params.get('room') || '').trim().toUpperCase();
  if (qRoom) document.getElementById('inpCode').value = qRoom;

  let savedName = '';
  try { savedName = (localStorage.getItem('stc_name') || '').trim(); } catch {}

  if (savedName) {
    setLobbyNicknameDisplay(savedName);
    if (qRoom) {
      try { history.replaceState(null, '', location.pathname); } catch {}
      socket.emit('room:join', { code: qRoom, playerName: savedName, token: getStoredToken() });
    }
  } else {
    openNicknameModal({ isChange: false, inviteCode: qRoom || null });
  }
}

function submitModalNickname() {
  const modalInp = document.getElementById('inpModalNickname');
  const name = (modalInp?.value || '').trim().slice(0, 14);
  if (!name) {
    showToast('닉네임을 입력하세요.');
    modalInp?.focus();
    return;
  }
  try { localStorage.setItem('stc_name', name); } catch {}
  setLobbyNicknameDisplay(name);
  document.getElementById('nicknameModal')?.classList.add('hidden');

  if (pendingInviteRoomCode) {
    const code = pendingInviteRoomCode;
    pendingInviteRoomCode = null;
    try { history.replaceState(null, '', location.pathname); } catch {}
    socket.emit('room:join', { code, playerName: name, token: getStoredToken() });
  } else {
    showToast(nicknameModalMode === 'change' ? `닉네임이 '${name}'(으)로 변경되었습니다.` : `닉네임이 '${name}'(으)로 설정되었습니다.`);
  }
}

document.getElementById('btnOpenNameModal')?.addEventListener('click', () => openNicknameModal({ isChange: true }));
document.getElementById('btnCancelNickname')?.addEventListener('click', () => {
  if (nicknameModalMode === 'change') document.getElementById('nicknameModal')?.classList.add('hidden');
});
document.getElementById('btnConfirmNickname')?.addEventListener('click', submitModalNickname);
document.getElementById('inpModalNickname')?.addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); submitModalNickname(); }
});

// === LOBBY & HEADER ACTIONS ===
function leaveCurrentRoom() {
  try { localStorage.removeItem('stc_room'); } catch {}
  socket.emit('room:leave');
}

function openLeaveConfirm() {
  if (!roomState?.lobby) return;
  document.getElementById('leaveConfirmModal')?.classList.remove('hidden');
}
document.getElementById('btnLeaveRoom').addEventListener('click', openLeaveConfirm);
document.getElementById('btnTopHome')?.addEventListener('click', openLeaveConfirm);
document.getElementById('btnCancelLeave')?.addEventListener('click', () => {
  document.getElementById('leaveConfirmModal')?.classList.add('hidden');
});
document.getElementById('btnConfirmLeave')?.addEventListener('click', () => {
  document.getElementById('leaveConfirmModal')?.classList.add('hidden');
  leaveCurrentRoom();
});
function renderCatChecksPanel(game) {
  const list = document.getElementById('catChecksList');
  const filterBar = document.getElementById('catChecksFilterBar');
  const cnt = document.getElementById('catChecksCount');
  if (!list || !cnt) return;

  const rawItems = game.catCheckedNodes || [];
  const newestFirst = [...rawItems].reverse();
  const getCheckKey = it => {
    if (it.catId === -1) return 'clone';
    if (it.catId !== undefined && it.catId !== null) return `cat_${it.catId}`;
    return `name_${it.by || '고양이'}`;
  };
  const getCheckLabel = key => {
    if (key === 'clone') return '분신 고양이';
    if (key.startsWith('cat_')) {
      const cid = Number(key.slice(4));
      return getCatDisplayName(game.cats?.[cid]) || `고양이 ${cid + 1}`;
    }
    return key.replace(/^name_/, '');
  };
  const catTabs = (game.cats || []).map(c => ({ key: `cat_${c.id}`, label: getCatDisplayName(c) }));
  if (game.cloneCat?.active || newestFirst.some(it => it.catId === -1)) {
    catTabs.push({ key: 'clone', label: '분신 고양이' });
  }
  list.classList.remove('hidden');
  if (filterBar) {
    filterBar.classList.remove('hidden');
    const tabs = [{ key: 'all', label: '전체' }, ...catTabs];
    if (localUI.catChecksFilter !== 'all' && !tabs.some(t => t.key === localUI.catChecksFilter)) {
      localUI.catChecksFilter = 'all';
    }
    filterBar.innerHTML = tabs.map(t => {
      const active = localUI.catChecksFilter === t.key;
      const cls = active
        ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200 font-extrabold'
        : 'bg-stone-900 border-stone-700 text-stone-400 hover:text-stone-200 font-bold';
      return `<button type="button" onclick="setCatChecksFilter('${escAttr(t.key)}')" class="px-2 py-0.5 rounded-md border text-[10px] transition ${cls}">${t.label}</button>`;
    }).join('');
  }

  const filtered = localUI.catChecksFilter === 'all'
    ? newestFirst
    : newestFirst.filter(it => getCheckKey(it) === localUI.catChecksFilter);

  const filterLabel = localUI.catChecksFilter === 'all' ? '전체' : getCheckLabel(localUI.catChecksFilter);
  cnt.textContent = `${filterLabel} ${filtered.length}건`;
  if (!filtered.length) {
    list.innerHTML = '<div class="text-stone-500 py-1">아직 탐지한 칸이 없습니다.</div>';
    return;
  }

  const renderBadge = it => {
    const r = it.round || 1;
    const isCur = r === game.round;
    const actorLbl = getCheckLabel(getCheckKey(it));
    const cls = it.hit
      ? (isCur ? 'bg-emerald-500/20 border-emerald-400/70 text-emerald-200' : 'bg-emerald-950/50 border-emerald-700/60 text-emerald-300/80')
      : (isCur ? 'bg-stone-800/90 border-stone-500 text-stone-200' : 'bg-stone-900/80 border-stone-700 text-stone-400');
    return `<span title="${r}라운드 ${it.turn}턴 · ${actorLbl} — ${it.hit ? '발자국 발견' : '흔적 없음'}" class="px-1.5 py-0.5 rounded font-bold border ${cls}"><span class="opacity-70 mr-0.5">${r}R·${it.turn}T</span>#${it.nodeId}${it.hit ? ' 🐾' : ''}</span>`;
  };

  if (localUI.catChecksFilter === 'all') {
    const groups = new Map();
    filtered.forEach(it => {
      const k = getCheckKey(it);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(it);
    });
    list.innerHTML = Array.from(groups.entries()).map(([k, arr]) => `
      <div class="p-2 rounded-lg bg-stone-950/65 border border-stone-800 space-y-1">
        <div class="flex items-center justify-between text-[10px]">
          <span class="font-extrabold text-orange-300">🐱 ${getCheckLabel(k)}</span>
          <span class="text-stone-400">${arr.length}건 (최신순)</span>
        </div>
        <div class="flex flex-wrap gap-1">${arr.map(renderBadge).join('')}</div>
      </div>`).join('');
  } else {
    list.innerHTML = `<div class="flex flex-wrap gap-1">${filtered.map(renderBadge).join('')}</div>`;
  }
}
window.setCatChecksFilter = key => {
  localUI.catChecksFilter = key;
  if (roomState?.game) renderCatChecksPanel(roomState.game);
};

// === FULL-GAME REPLAY PLAYER (Speed Control + Turn-Based Count + Fast Mid-Turn Sub-Actions) ===
function getReplayTurnMap(frames) {
  const turnStarts = [];
  let prevKey = null;
  frames.forEach((f, idx) => {
    const key = `${f.round}-${f.turn}`;
    if (key !== prevKey) {
      turnStarts.push({ idx, key, round: f.round, turn: f.turn });
      prevKey = key;
    }
  });
  return turnStarts;
}

function isReplayFrameChase(frames, idx) {
  const cur = frames[idx];
  if (!cur) return false;
  for (let i = idx; i >= 0; i--) {
    const f = frames[i];
    if (f.round !== cur.round) break;
    if (f.caption && (f.caption.includes('도둑맞') || f.caption.includes('훔') || f.caption.includes('탈취'))) return true;
  }
  return false;
}

function syncReplayBgm() {
  if (!localUI.replayActive || !localUI.replayPlaying) {
    if (roomState?.game?.phase === 'GAME_OVER') window.GameAudio?.setBgm('lobby');
    return;
  }
  const frames = roomState?.game?.replayFrames || [];
  window.GameAudio?.setBgm(isReplayFrameChase(frames, localUI.replayIdx) ? 'game_chase' : 'game');
}

function playReplayFrameAudioAndPopup(f) {
  if (!f || !f.caption) return;
  const txt = f.caption;
  let tone = 'info';
  if (txt.includes('검거') || txt.includes('포획')) tone = 'fail';
  else if (txt.includes('탈출')) tone = 'escape';
  else if (txt.includes('치즈')) tone = 'cheese';
  else if (txt.includes('발견')) tone = 'found';
  else if (txt.includes('수색')) tone = 'miss';

  if (txt.includes('검거') || txt.includes('포획')) window.GameAudio?.play('capture');
  else if (txt.includes('라운드 종료')) window.GameAudio?.play('round_end');
  else if (txt.includes('치즈') && (txt.includes('도둑') || txt.includes('빼앗') || txt.includes('뺏'))) window.GameAudio?.play('cheese_stolen');
  else if (txt.includes('치즈') && txt.includes('배치')) window.GameAudio?.play('place_cheese');
  else if (txt.includes('치즈')) window.GameAudio?.play('cheese');
  else if (txt.includes('탈출')) window.GameAudio?.play('escape');
  else if (txt.includes('증강') || txt.includes('드래프트')) window.GameAudio?.play('augment');
  else if (txt.includes('질주') || txt.includes('담 넘기') || txt.includes('쥐구멍')) window.GameAudio?.play('skill');
  else if (txt.includes('발견')) window.GameAudio?.play('found');
  else if (txt.includes('수색')) window.GameAudio?.play('miss');
  else if (txt.includes('이동')) window.GameAudio?.play('mouse_move');

  const isMajor = ['검거', '포획', '탈출', '치즈', '라운드 종료', '증강', '발견'].some(k => txt.includes(k));
  if (isMajor) showActionNotice(`[${f.round}R ${f.turn}턴] ${txt}`, tone, true);
}

let replayExporter = null;
function updateExportButtonUI() {
  const btn = document.getElementById('btnExportReplay');
  if (!btn) return;
  if (replayExporter) {
    btn.textContent = `⏹ 녹화 중 (${replayExporter.cur}/${replayExporter.total})`;
    btn.className = 'px-2 py-1 rounded-lg bg-red-500/30 hover:bg-red-500/45 border border-red-400 text-[10px] font-extrabold text-red-200 animate-pulse';
  } else {
    btn.textContent = '🎥 MP4 저장';
    btn.className = 'px-2 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/50 text-[10px] font-extrabold text-sky-200';
  }
}

function finishReplayExport(saveFile = true) {
  const exp = replayExporter;
  if (!exp) return;
  replayExporter = null;
  if (exp.rafId) cancelAnimationFrame(exp.rafId);
  if (exp.recorder) exp.recorder._saveOnStop = saveFile;
  if (exp.recorder && exp.recorder.state !== 'inactive') {
    try { exp.recorder.stop(); } catch {}
  } else {
    exp.stream?.getTracks().forEach(t => t.stop());
  }
  updateExportButtonUI();
}

function stopReplayTimer() {
  if (replayTimer) { clearTimeout(replayTimer); replayTimer = null; }
  localUI.replayPlaying = false;
  const btn = document.getElementById('btnRepPlay');
  if (btn) btn.textContent = '▶ 재생';
  syncReplayBgm();
}

function updateReplaySpeedButtons() {
  document.querySelectorAll('.rep-speed-btn').forEach(btn => {
    const spd = Number(btn.dataset.speed);
    const active = spd === localUI.replaySpeed;
    btn.className = active
      ? 'rep-speed-btn px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-amber-500 text-stone-950'
      : 'rep-speed-btn px-1.5 py-0.5 rounded text-[10px] font-bold text-stone-400 hover:text-white';
  });
}

function scheduleNextReplayTick() {
  if (!localUI.replayPlaying) return;
  const frames = roomState?.game?.replayFrames || [];
  if (localUI.replayIdx >= frames.length - 1) {
    if (replayExporter) {
      setTimeout(() => finishReplayExport(true), 550);
    }
    stopReplayTimer();
    return;
  }
  const cur = frames[localUI.replayIdx];
  const nxt = frames[localUI.replayIdx + 1];
  const sameTurn = cur && nxt && cur.round === nxt.round && cur.turn === nxt.turn;
  const baseMs = sameTurn ? 260 : 950;
  const delay = Math.max(70, Math.round(baseMs / (localUI.replaySpeed || 1)));
  replayTimer = setTimeout(() => {
    if (!localUI.replayPlaying) return;
    if (localUI.replayIdx < frames.length - 1) {
      localUI.replayIdx++;
      updateReplayUI(true);
      scheduleNextReplayTick();
    } else {
      if (replayExporter) setTimeout(() => finishReplayExport(true), 550);
      stopReplayTimer();
    }
  }, delay);
}

window.startReplay = () => {
  const frames = roomState?.game?.replayFrames;
  if (!frames || !frames.length) return showToast('재생할 다시보기 기록이 없습니다.');
  finishReplayExport(false);
  stopReplayTimer();
  localUI.replayActive = true;
  localUI.replayIdx = 0;
  document.getElementById('replayBar').classList.remove('hidden');
  updateReplaySpeedButtons();
  updateReplayUI(false);
};

function exitReplay() {
  finishReplayExport(false);
  stopReplayTimer();
  localUI.replayActive = false;
  document.getElementById('replayBar').classList.add('hidden');
  renderBoard();
}

function updateReplayUI(triggerSfx = false) {
  const frames = roomState?.game?.replayFrames || [];
  if (!frames.length) return;
  localUI.replayIdx = Math.max(0, Math.min(frames.length - 1, localUI.replayIdx));
  const f = frames[localUI.replayIdx];
  const turnStarts = getReplayTurnMap(frames);
  let curTurnPos = 0;
  for (let i = 0; i < turnStarts.length; i++) {
    if (turnStarts[i].idx <= localUI.replayIdx) curTurnPos = i;
    else break;
  }
  document.getElementById('replayCaption').textContent = `[${f.round}R ${f.turn}턴] ${f.caption}`;
  document.getElementById('replayStepText').textContent = `${f.round}R ${f.turn}턴 (${curTurnPos + 1}/${turnStarts.length}턴)`;
  const slider = document.getElementById('replaySlider');
  slider.max = frames.length - 1;
  slider.value = localUI.replayIdx;
  if (replayExporter) {
    replayExporter.cur = localUI.replayIdx + 1;
    updateExportButtonUI();
  }
  renderBoard();
  if (triggerSfx && localUI.replayPlaying) {
    syncReplayBgm();
    playReplayFrameAudioAndPopup(f);
  }
}

function startReplayExportMp4() {
  if (replayExporter) {
    finishReplayExport(false);
    stopReplayTimer();
    showToast('영상 내보내기를 취소했습니다.');
    return;
  }
  const frames = roomState?.game?.replayFrames || [];
  if (!frames.length) return showToast('내보낼 다시보기 기록이 없습니다.');
  if (typeof MediaRecorder === 'undefined' || !canvas.captureStream) {
    return showToast('현재 브라우저는 영상 녹화를 지원하지 않습니다.');
  }

  const mimeCandidates = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm'
  ];
  const mimeType = mimeCandidates.find(m => MediaRecorder.isTypeSupported(m)) || '';
  const isMp4 = mimeType.includes('mp4');

  const expCanvas = document.createElement('canvas');
  expCanvas.width = 1000;
  expCanvas.height = 992;
  const ectx = expCanvas.getContext('2d');

  const videoStream = expCanvas.captureStream(30);
  const combinedStream = new MediaStream(videoStream.getVideoTracks());
  const audioStream = window.GameAudio?.getAudioStream?.();
  if (audioStream) {
    audioStream.getAudioTracks().forEach(t => combinedStream.addTrack(t));
  }

  const chunks = [];
  let recorder;
  try {
    recorder = new MediaRecorder(combinedStream, mimeType ? { mimeType, videoBitsPerSecond: 3500000 } : undefined);
  } catch {
    recorder = new MediaRecorder(videoStream);
  }

  replayExporter = {
    recorder,
    stream: combinedStream,
    cur: 1,
    total: frames.length,
    saveOnStop: true,
    rafId: null
  };

  recorder.ondataavailable = ev => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };
  recorder.onstop = () => {
    combinedStream.getTracks().forEach(t => t.stop());
    const shouldSave = chunks.length > 0 && Boolean(recorder._saveOnStop);
    if (shouldSave) {
      const blob = new Blob(chunks, { type: mimeType || 'video/mp4' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const now = new Date();
      const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
      a.href = url;
      a.download = `steal_the_cheese_replay_${stamp}.${isMp4 ? 'mp4' : 'webm'}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      showToast(isMp4 ? '🎬 다시보기 MP4 영상이 저장되었습니다!' : '🎬 다시보기 영상이 저장되었습니다!');
    }
  };

  function drawExportFrame() {
    if (!replayExporter) return;
    const ew = expCanvas.width;
    const eh = expCanvas.height;
    ectx.clearRect(0, 0, ew, eh);
    ectx.drawImage(canvas, 0, 0, ew, eh);

    const curFrame = frames[localUI.replayIdx];
    if (curFrame) {
      // Top-center compact popup banner (board + popup only)
      const badge = `${curFrame.round}R ${curFrame.turn}턴`;
      const cap = curFrame.caption || '';
      const bannerText = `${badge} · ${cap}`;
      ectx.save();
      ectx.font = '800 18px sans-serif';
      const maxTextW = ew - 120;
      let displayTxt = bannerText;
      while (ectx.measureText(displayTxt).width > maxTextW && displayTxt.length > 12) {
        displayTxt = displayTxt.slice(0, -2) + '…';
      }
      const tw = ectx.measureText(displayTxt).width;
      const bw = Math.min(ew - 40, tw + 44);
      const bh = 42;
      const bx = (ew - bw) / 2;
      const by = 14;

      ectx.fillStyle = 'rgba(20, 14, 10, 0.88)';
      ectx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
      ectx.lineWidth = 2;
      ectx.beginPath();
      ectx.roundRect(bx, by, bw, bh, 999);
      ectx.fill();
      ectx.stroke();

      ectx.fillStyle = '#FEF3C7';
      ectx.textAlign = 'center';
      ectx.textBaseline = 'middle';
      ectx.fillText(displayTxt, ew / 2, by + bh / 2 + 1);
      ectx.restore();
    }
    replayExporter.rafId = requestAnimationFrame(drawExportFrame);
  }

  localUI.replayActive = true;
  localUI.replayIdx = 0;
  localUI.replayPlaying = true;
  document.getElementById('btnRepPlay').textContent = '⏸ 일시정지';
  updateReplayUI(true);
  drawExportFrame();
  recorder.start(250);
  updateExportButtonUI();
  scheduleNextReplayTick();
  showToast('🎥 보드판+팝업 영상 녹화를 시작합니다...');
}

document.getElementById('btnExportReplay')?.addEventListener('click', startReplayExportMp4);
document.getElementById('btnExitReplay').addEventListener('click', exitReplay);
document.getElementById('btnRepFirst').addEventListener('click', () => { stopReplayTimer(); localUI.replayIdx = 0; updateReplayUI(false); });
document.getElementById('btnRepPrev').addEventListener('click', () => {
  stopReplayTimer();
  const frames = roomState?.game?.replayFrames || [];
  const turnStarts = getReplayTurnMap(frames);
  let target = 0;
  for (let i = turnStarts.length - 1; i >= 0; i--) {
    if (turnStarts[i].idx < localUI.replayIdx) { target = turnStarts[i].idx; break; }
  }
  localUI.replayIdx = target;
  updateReplayUI(false);
});
document.getElementById('btnRepNext').addEventListener('click', () => {
  stopReplayTimer();
  const frames = roomState?.game?.replayFrames || [];
  const turnStarts = getReplayTurnMap(frames);
  let target = frames.length - 1;
  for (let i = 0; i < turnStarts.length; i++) {
    if (turnStarts[i].idx > localUI.replayIdx) { target = turnStarts[i].idx; break; }
  }
  localUI.replayIdx = target;
  updateReplayUI(false);
});
document.getElementById('btnRepLast').addEventListener('click', () => { stopReplayTimer(); localUI.replayIdx = (roomState?.game?.replayFrames?.length || 1) - 1; updateReplayUI(false); });
document.getElementById('replaySlider').addEventListener('input', e => { stopReplayTimer(); localUI.replayIdx = Number(e.target.value); updateReplayUI(false); });
document.querySelectorAll('.rep-speed-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    localUI.replaySpeed = Number(btn.dataset.speed) || 1;
    updateReplaySpeedButtons();
    if (localUI.replayPlaying) {
      if (replayTimer) { clearTimeout(replayTimer); replayTimer = null; }
      scheduleNextReplayTick();
    }
  });
});
document.getElementById('btnRepPlay').addEventListener('click', () => {
  if (localUI.replayPlaying) { stopReplayTimer(); return; }
  const frames = roomState?.game?.replayFrames || [];
  if (localUI.replayIdx >= frames.length - 1) localUI.replayIdx = 0;
  localUI.replayPlaying = true;
  document.getElementById('btnRepPlay').textContent = '⏸ 일시정지';
  updateReplayUI(true);
  scheduleNextReplayTick();
});

function toggleSideDrawer(forceState) {
  localUI.sideDrawerOpen = (typeof forceState === 'boolean') ? forceState : !localUI.sideDrawerOpen;
  const drawer = document.getElementById('sideDrawer');
  const tab = document.getElementById('btnSideTab');
  if (localUI.sideDrawerOpen) {
    drawer.classList.remove('translate-x-full');
    tab.classList.add('opacity-0', 'pointer-events-none');
  } else {
    drawer.classList.add('translate-x-full');
    if (roomState?.game) tab.classList.remove('opacity-0', 'pointer-events-none');
  }
}

document.getElementById('btnSideTab').addEventListener('click', () => toggleSideDrawer());
document.getElementById('btnCloseSideDrawer').addEventListener('click', () => toggleSideDrawer(false));

function renderSideDrawer(game, me) {
  const body = document.getElementById('sideDrawerBody');
  if (!body || !game) return;
  const showMouseCardTypes = (me.team === 'mouse' || game.phase === 'GAME_OVER');
  const mCardsMeta = CARD_META?.MOUSE_CARDS || [
    { id: 'sprint', imgKey: 'mouse_card_sprint', name: '질주', desc: '2칸 연속 이동 (고양이 무시)' },
    { id: 'wall', imgKey: 'mouse_card_wall', name: '담 넘기', desc: '같은 건물 블록 건너편 이동' },
    { id: 'hole', imgKey: 'mouse_card_hole', name: '쥐구멍 이동', desc: '맞은편 쥐구멍으로 이동' }
  ];

  const mouseSection = `
    <div class="space-y-2">
      <div class="text-xs font-extrabold text-sky-300 flex items-center justify-between">
        <span>🐭 생쥐 특수 카드 사용 현황</span>
        <span class="text-[10px] text-stone-400">${showMouseCardTypes ? '종류 공개(아군)' : '종류 비공개'}</span>
      </div>
      ${game.mice.map(m => {
        const totalCnt = m.totalCardCount || 4;
        const usedCnt = m.cards ? (totalCnt - ((m.cards.sprint || 0) + (m.cards.wall || 0) + (m.cards.hole || 0))) : (m.usedCardCount || 0);
        return `
          <div class="p-2.5 rounded-xl bg-stone-900/80 border border-stone-700 space-y-1.5">
            <div class="flex items-center justify-between">
              <span class="text-xs font-bold text-white">${getMouseDisplayName(m)}</span>
              <span class="text-[11px] font-bold ${usedCnt > 0 ? 'text-amber-300' : 'text-stone-400'}">${usedCnt} / ${totalCnt}장 사용 (${totalCnt - usedCnt}장 남음)</span>
            </div>
            ${showMouseCardTypes && m.cards ? `
              <div class="flex flex-wrap gap-1">
                ${mCardsMeta.map(mc => {
                  const avail = m.cards[mc.id];
                  return `<button type="button" onclick="zoomCard('${mc.imgKey}','생쥐 능력 카드','${escAttr(mc.name)}','${escAttr(mc.desc)}')" class="px-2 py-0.5 rounded text-[10px] font-bold border ${avail ? 'bg-sky-500/15 border-sky-400/60 text-sky-200' : 'bg-stone-800 border-stone-700 text-stone-500 line-through'}">${mc.name} ${avail ? (avail > 1 ? `×${avail}` : '보유') : '사용됨'}</button>`;
                }).join('')}
              </div>
            ` : `
              <div class="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-stone-950/70 border border-stone-800 text-[11px]">
                <span class="text-amber-300 font-bold">🃏 비공개 사용: ${usedCnt}장</span>
                <span class="text-stone-400 font-semibold">미사용 잔여: ${totalCnt - usedCnt}장</span>
              </div>
            `}
          </div>`;
      }).join('')}
    </div>`;

  const catSection = `
    <div class="space-y-2">
      <div class="text-xs font-extrabold text-orange-300 flex items-center justify-between">
        <span>🐱 고양이 팀 장착 증강</span>
        <span class="text-[10px] text-stone-400">클릭 시 카드 확대</span>
      </div>
      ${game.cats.map(c => `
        <div class="p-2.5 rounded-xl bg-stone-900/80 border border-stone-700 space-y-1.5">
          <div class="flex items-center justify-between">
            <span class="text-xs font-bold text-white">${getCatDisplayName(c)}</span>
            <span class="text-[10px] text-stone-400">총 ${(c.cards || []).length}장 장착</span>
          </div>
          <div class="space-y-1">
            ${(c.cards || []).map(card => {
              const effId = card.copiedId || card.id;
              const used = Boolean(c.usedOnce?.[effId]);
              const tierLabel = card.tier === 'gold' ? '3단계 · 골드' : card.tier === 'silver' ? '2단계 · 실버' : '1단계 · 브론즈';
              const tierCol = card.tier === 'gold' ? 'border-amber-400/60 text-amber-300' : card.tier === 'silver' ? 'border-slate-400/60 text-slate-200' : 'border-orange-700/70 text-orange-200';
              return `
                <button type="button" onclick="zoomCard('${card.id}','${tierLabel}','${escAttr(card.name)}','${escAttr(card.desc)}')" class="w-full p-1.5 rounded-lg bg-stone-950/70 border ${tierCol} hover:bg-stone-800 text-left transition">
                  <div class="flex items-center justify-between">
                    <span class="text-[11px] font-bold">${card.name}</span>
                    <span class="text-[9px] px-1.5 py-0.5 rounded bg-stone-800 text-stone-300">${used ? '사용됨' : tierLabel.split(' · ')[1]}</span>
                  </div>
                  <div class="text-[10px] text-stone-400 mt-0.5 leading-snug">${card.desc}</div>
                </button>`;
            }).join('')}
          </div>
        </div>
      `).join('')}
    </div>`;

  body.innerHTML = mouseSection + catSection;
}


let latestRoomList = [];
function renderPublicRoomList(list) {
  if (Array.isArray(list)) latestRoomList = list;
  const box = document.getElementById('publicRoomList');
  const cnt = document.getElementById('publicRoomCount');
  if (!box) return;
  const q = (document.getElementById('inpRoomSearch')?.value || '').trim().toLowerCase();
  const filtered = q
    ? latestRoomList.filter(r =>
        String(r.title || '').toLowerCase().includes(q) ||
        String(r.hostName || '').toLowerCase().includes(q) ||
        String(r.code || '').toLowerCase().includes(q)
      )
    : latestRoomList;
  if (cnt) cnt.textContent = q ? `${filtered.length} / ${latestRoomList.length}개` : `${latestRoomList.length}개`;
  if (!filtered.length) {
    box.innerHTML = `<div class="h-full flex items-center justify-center text-stone-500">${q ? '검색 조건에 맞는 방이 없습니다.' : '현재 열려 있는 공개 방이 없습니다.'}</div>`;
    return;
  }
  box.innerHTML = filtered.map(r => `
    <div class="p-2.5 rounded-xl bg-stone-950/55 backdrop-blur-[2px] border border-amber-500/25 hover:border-amber-400/60 transition flex items-center justify-between gap-2.5">
      <div class="min-w-0">
        <div class="flex items-center gap-2">
          <span class="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-amber-300 font-extrabold text-[11px] tracking-wider shrink-0">${r.code}</span>
          ${r.isLocked ? '<span class="px-1.5 py-0.5 rounded bg-red-500/20 border border-red-400/50 text-red-300 font-bold text-[10px] shrink-0">🔒 잠금</span>' : ''}
          <span class="text-sm font-bold text-white truncate">${escAttr(r.title)}</span>
        </div>
        <div class="text-[11px] text-stone-400 mt-1">방장: ${escAttr(r.hostName)} · 인원 ${r.playerCount}/5 · <span class="${r.started ? 'text-amber-300' : 'text-emerald-300'} font-bold">${r.started ? '게임 중(관전)' : '대기 중'}</span></div>
      </div>
      <button type="button" onclick="joinPublicRoom('${r.code}')" class="px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-stone-950 font-extrabold text-xs shrink-0">${r.started ? '관전' : '입장'}</button>
    </div>`).join('');
}

window.kickPlayer = targetToken => {
  if (!targetToken) return;
  socket.emit('room:kick', { targetToken });
};

window.joinPublicRoom = code => {
  const name = getCurrentNickname('참가자');
  try { localStorage.setItem('stc_name', name); } catch {}
  socket.emit('room:join', { code, playerName: name, token: getStoredToken() });
};

socket.on('room:list', list => renderPublicRoomList(list));
document.getElementById('btnRefreshRooms')?.addEventListener('click', () => socket.emit('room:list'));
document.getElementById('inpRoomSearch')?.addEventListener('input', () => renderPublicRoomList());

document.getElementById('btnOpenCreateModal')?.addEventListener('click', () => {
  document.getElementById('createRoomModal')?.classList.remove('hidden');
});
['btnCloseCreateModal', 'btnCancelCreateModal'].forEach(id => {
  document.getElementById(id)?.addEventListener('click', () => {
    document.getElementById('createRoomModal')?.classList.add('hidden');
  });
});

let pendingPwRoomCode = null;
socket.on('room:needPassword', ({ code, title } = {}) => {
  pendingPwRoomCode = code;
  const infoEl = document.getElementById('pwModalRoomInfo');
  if (infoEl) infoEl.textContent = `[${code}] ${title || '잠금방'}에 입장하려면 비밀번호를 입력하세요.`;
  const inp = document.getElementById('inpJoinPassword');
  if (inp) inp.value = '';
  document.getElementById('passwordJoinModal')?.classList.remove('hidden');
  setTimeout(() => inp?.focus(), 50);
});

['btnClosePwModal', 'btnCancelPwModal'].forEach(id => {
  document.getElementById(id)?.addEventListener('click', () => {
    pendingPwRoomCode = null;
    document.getElementById('passwordJoinModal')?.classList.add('hidden');
  });
});

function submitPasswordJoin() {
  if (!pendingPwRoomCode) return;
  const pw = (document.getElementById('inpJoinPassword')?.value || '').trim();
  if (!pw) return showToast('비밀번호를 입력하세요.');
  const name = getCurrentNickname('참가자');
  try { localStorage.setItem('stc_name', name); } catch {}
  document.getElementById('passwordJoinModal')?.classList.add('hidden');
  socket.emit('room:join', { code: pendingPwRoomCode, playerName: name, token: getStoredToken(), password: pw });
}
document.getElementById('btnConfirmPwJoin')?.addEventListener('click', submitPasswordJoin);
document.getElementById('inpJoinPassword')?.addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); submitPasswordJoin(); }
});

document.getElementById('chkCreateLocked')?.addEventListener('change', e => {
  document.getElementById('wrapCreatePassword')?.classList.toggle('hidden', !e.target.checked);
  if (e.target.checked) setTimeout(() => document.getElementById('inpCreatePassword')?.focus(), 50);
});

document.getElementById('btnCreateRoom').addEventListener('click', () => {
  const name = getCurrentNickname('방장');
  const roomTitle = document.getElementById('inpRoomTitle')?.value.trim() || '';
  const isLocked = Boolean(document.getElementById('chkCreateLocked')?.checked);
  const password = (document.getElementById('inpCreatePassword')?.value || '').trim();
  if (isLocked && !password) {
    showToast('잠금방 비밀번호를 입력하세요.');
    document.getElementById('inpCreatePassword')?.focus();
    return;
  }
  const showCatChecks = document.getElementById('chkCreateShowChecks')?.checked !== false;
  try { localStorage.setItem('stc_name', name); } catch {}
  document.getElementById('createRoomModal')?.classList.add('hidden');
  socket.emit('room:create', { playerName: name, token: getStoredToken(), isLocked, password, roomTitle, showCatChecks });
});

document.getElementById('btnJoinRoom').addEventListener('click', () => {
  const name = getCurrentNickname('참가자');
  const code = document.getElementById('inpCode').value.trim().toUpperCase();
  if (code.length !== 4) return showToast('4자리 방 코드를 입력하세요.');
  try { localStorage.setItem('stc_name', name); } catch {}
  socket.emit('room:join', { code, playerName: name, token: getStoredToken() });
});

document.getElementById('btnStartOnline').addEventListener('click', () => socket.emit('room:start'));
document.getElementById('btnToggleReady')?.addEventListener('click', () => socket.emit('room:toggleReady'));
document.getElementById('btnClaimAllMouse').addEventListener('click', () => socket.emit('room:claimTeamAll', { team: 'mouse' }));
document.getElementById('btnClaimAllCat').addEventListener('click', () => socket.emit('room:claimTeamAll', { team: 'cat' }));
document.getElementById('btnReleaseExtra').addEventListener('click', () => socket.emit('room:releaseExtraSeats'));
document.getElementById('chkRoomLocked')?.addEventListener('change', e => {
  if (!roomState?.me?.isHost) {
    e.target.checked = Boolean(roomState?.lobby?.isLocked);
    return;
  }
  if (!e.target.checked) {
    document.getElementById('wrapWaitPassword')?.classList.add('hidden');
    socket.emit('room:setMode', { isLocked: false });
  } else {
    document.getElementById('wrapWaitPassword')?.classList.remove('hidden');
    setTimeout(() => document.getElementById('inpWaitPassword')?.focus(), 50);
  }
});
document.getElementById('btnApplyWaitPassword')?.addEventListener('click', () => {
  if (!roomState?.me?.isHost) return;
  const pw = (document.getElementById('inpWaitPassword')?.value || '').trim();
  if (!pw) return showToast('비밀번호를 입력하세요.');
  socket.emit('room:setMode', { isLocked: true, password: pw });
  showToast('잠금방 비밀번호가 설정되었습니다.');
});
document.getElementById('chkShowCatChecks').addEventListener('change', e => {
  if (roomState?.me?.isHost) socket.emit('room:setMode', { showCatChecks: e.target.checked });
  else e.target.checked = Boolean(roomState?.lobby?.showCatChecks);
});


function copyRoomInviteUrl() {
  if (!roomState) return;
  const url = `${location.origin}/?room=${roomState.lobby.code}`;
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(url)
      .then(() => showToast(`방 초대 링크가 복사되었습니다! (${roomState.lobby.code})`))
      .catch(() => showToast(`초대 URL: ${url}`));
  } else {
    const ta = document.createElement('textarea');
    ta.value = url;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); showToast(`방 초대 링크가 복사되었습니다! (${roomState.lobby.code})`); }
    catch { showToast(`초대 URL: ${url}`); }
    document.body.removeChild(ta);
  }
}
document.getElementById('btnCopyRoom').addEventListener('click', copyRoomInviteUrl);
document.getElementById('btnInviteUrl')?.addEventListener('click', copyRoomInviteUrl);

document.getElementById('chatForm').addEventListener('submit', e => {
  e.preventDefault();
  const inp = document.getElementById('chatInput');
  if (!inp.value.trim()) return;
  socket.emit('chat:send', { channel: document.getElementById('chatChannel').value, text: inp.value });
  inp.value = '';
});

document.getElementById('waitChatForm')?.addEventListener('submit', e => {
  e.preventDefault();
  const inp = document.getElementById('waitChatInput');
  if (!inp || !inp.value.trim()) return;
  socket.emit('chat:send', { channel: 'public', text: inp.value });
  inp.value = '';
});

// === GUIDE & CARD ZOOM MODALS ===
window.zoomCard = (imgKey, tierLabel, name, desc) => {
  document.getElementById('zoomImg').src = ASSETS?.[imgKey] || '';
  document.getElementById('zoomTier').textContent = tierLabel || '';
  document.getElementById('zoomTitle').textContent = name || '';
  document.getElementById('zoomDesc').textContent = desc || '';
  document.getElementById('cardZoomModal').classList.remove('hidden');
};
document.getElementById('btnCloseZoom').addEventListener('click', () => document.getElementById('cardZoomModal').classList.add('hidden'));

document.getElementById('btnGuide').addEventListener('click', () => {
  renderAugmentGuide();
  document.getElementById('guideModal').classList.remove('hidden');
});
document.getElementById('btnCloseGuide').addEventListener('click', () => document.getElementById('guideModal').classList.add('hidden'));
document.getElementById('tabAugmentsBtn').addEventListener('click', () => {
  document.getElementById('augmentsTabContent').classList.remove('hidden');
  document.getElementById('rulesTabContent').classList.add('hidden');
  document.getElementById('tabAugmentsBtn').className = 'px-3 py-1.5 text-xs font-bold border-b-2 border-amber-400 text-amber-300';
  document.getElementById('tabRulesBtn').className = 'px-3 py-1.5 text-xs font-bold border-b-2 border-transparent text-stone-400 hover:text-stone-200';
});
document.getElementById('tabRulesBtn').addEventListener('click', () => {
  document.getElementById('augmentsTabContent').classList.add('hidden');
  document.getElementById('rulesTabContent').classList.remove('hidden');
  document.getElementById('tabRulesBtn').className = 'px-3 py-1.5 text-xs font-bold border-b-2 border-amber-400 text-amber-300';
  document.getElementById('tabAugmentsBtn').className = 'px-3 py-1.5 text-xs font-bold border-b-2 border-transparent text-stone-400 hover:text-stone-200';
});

function escAttr(str) {
  return String(str || '').replace(/'/g, "\\'").replace(/"/g, '&quot;');
}

function renderAugmentGuide() {
  if (!CARD_META || !ASSETS) return;
  const sections = [
    { title: '🥉 1단계 · 브론즈 증강 (고양이 초기 장착)', color: 'text-orange-300', cards: CARD_META.CAT_CARDS.bronze.map(c => ({ ...c, imgKey: c.id, tierLabel: '1단계 · 브론즈' })) },
    { title: '🥈 2단계 · 실버 증강 (1라운드 종료 드래프트)', color: 'text-slate-200', cards: CARD_META.CAT_CARDS.silver.map(c => ({ ...c, imgKey: c.id, tierLabel: '2단계 · 실버' })) },
    { title: '🥇 3단계 · 골드 증강 (2라운드 종료 드래프트)', color: 'text-amber-300', cards: CARD_META.CAT_CARDS.gold.map(c => ({ ...c, imgKey: c.id, tierLabel: '3단계 · 골드' })) },
    { title: '🐭 생쥐 전용 특수 이동 카드 (게임 중 각 1회)', color: 'text-sky-300', cards: CARD_META.MOUSE_CARDS.map(c => ({ ...c, tierLabel: '생쥐 능력 카드' })) }
  ];
  document.getElementById('augmentsTabContent').innerHTML = sections.map(sec => `
    <div class="space-y-2">
      <h3 class="text-sm font-extrabold ${sec.color}">${sec.title}</h3>
      <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
        ${sec.cards.map(c => `
          <button onclick="zoomCard('${c.imgKey}','${escAttr(c.tierLabel)}','${escAttr(c.name)}','${escAttr(c.desc)}')" class="p-2 rounded-xl bg-stone-900/80 border border-stone-700 hover:border-amber-400 transition text-left flex flex-col">
            <img src="${ASSETS[c.imgKey] || ''}" class="w-full rounded-lg mb-1.5" />
            <div class="text-xs font-bold text-white leading-tight">${c.name}</div>
            <div class="text-[10px] text-stone-400 mt-1 line-clamp-3 leading-snug">${c.desc}</div>
          </button>`).join('')}
      </div>
    </div>
  `).join('');
}

// === RENDERING ===
function renderAll() {
  if (!roomState) return;
  const { lobby, me, game } = roomState;
  const rmEl = document.getElementById('roomMeta'); if (rmEl) { rmEl.textContent = `방 코드: ${lobby.code}`; rmEl.classList.remove('hidden'); }
  document.getElementById('btnCopyRoom').classList.remove('hidden');
  document.getElementById('btnLeaveRoom').classList.remove('hidden');

  if (!game) {
    lastGameOverJingleKey = null;
    window.GameAudio?.setBgm('lobby');
    document.getElementById('lobbyView').classList.remove('hidden');
    document.getElementById('gameView').classList.add('hidden');
  document.getElementById('btnSideTab').classList.add('hidden');
  toggleSideDrawer(false);
    document.getElementById('entryForms').classList.add('hidden');
    document.getElementById('waitingRoom').classList.remove('hidden');
    document.getElementById('waitSideColumn')?.classList.remove('hidden');
    document.getElementById('displayRoomCode').textContent = lobby.code;
    document.getElementById('myTeamBadge').textContent = me.team === 'mouse' ? `🐭 생쥐 팀 (${(me.seatKeys||[]).length}마리 조종)` : me.team === 'cat' ? `🐱 고양이 팀 (${(me.seatKeys||[]).length}마리 조종)` : '👀 관전자';

    const mySeatKeys = me.seatKeys || [];
    const diffs = [['easy', '쉬움'], ['normal', '보통'], ['hard', '어려움']];
    document.getElementById('seatList').innerHTML = lobby.seats.map(s => {
      const isMine = mySeatKeys.includes(s.seatKey);
      const isOccupiedByOther = Boolean(s.playerName) && !isMine;
      const isAI = !isMine && !isOccupiedByOther;
      const curDiff = s.aiDifficulty || 'normal';
      return `
      <div ${isOccupiedByOther ? '' : `onclick="claimSeat('${s.seatKey}')"`} class="p-2.5 min-h-[68px] flex items-center rounded-xl border text-left transition ${isMine ? 'bg-amber-500/20 border-amber-400 cursor-pointer' : isOccupiedByOther ? 'bg-stone-900/50 border-stone-800 opacity-65 cursor-not-allowed' : 'bg-stone-900/70 border-stone-700 hover:border-amber-400/60 cursor-pointer'}">
        <div class="w-full flex items-center justify-between gap-2">
          <div class="min-w-0">
            <div class="text-xs font-bold ${s.team === 'mouse' ? 'text-sky-300' : 'text-orange-300'}">${s.label}</div>
            <div class="text-[11px] text-stone-300 mt-0.5">${isMine ? `${s.playerName} (클릭 시 AI로 전환)` : isOccupiedByOther ? `${s.playerName} ${s.connected ? '🟢' : '🔴'}` : '클릭해 내가 직접 조종'}</div>
          </div>
          <div class="flex flex-col items-end gap-1 shrink-0">
            <span class="text-[10px] px-1.5 py-0.5 rounded ${isMine ? 'bg-amber-400 text-stone-950 font-extrabold' : isOccupiedByOther ? 'bg-stone-800 text-stone-400' : 'bg-purple-500/25 text-purple-200 font-bold'}">${isMine ? '내가 조종' : isOccupiedByOther ? '다른 유저' : '🤖 AI'}</span>
            ${isAI ? `
              <div class="flex items-center gap-0.5" onclick="event.stopPropagation()">
                ${diffs.map(([dKey, dLbl]) => {
                  const active = curDiff === dKey;
                  return `<button type="button" ${me.isHost ? '' : 'disabled'} onclick="event.stopPropagation(); setSeatDiff('${s.seatKey}','${dKey}')" class="px-1.5 py-0.5 rounded text-[9px] border transition ${active ? 'bg-sky-500/30 border-sky-400 text-sky-200 font-extrabold' : 'bg-stone-900 border-stone-700 text-stone-400 hover:text-stone-200'} ${me.isHost ? 'cursor-pointer' : 'cursor-default opacity-80'}">${dLbl}</button>`;
                }).join('')}
              </div>
            ` : ''}
          </div>
        </div>
      </div>`;
    }).join('');
    const players = lobby.players || [];
    const playerCntEl = document.getElementById('roomPlayerCount');
    const playerListEl = document.getElementById('roomPlayerList');
    if (playerCntEl) playerCntEl.textContent = `${players.length}명`;
    if (playerListEl) {
      playerListEl.innerHTML = players.map(p => {
        const seatText = (p.seats && p.seats.length) ? p.seats.join(', ') : '관전';
        const safeName = String(p.name || '플레이어').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        return `
          <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-stone-950/75 border ${p.isHost ? 'border-amber-500/50' : 'border-stone-700/80'} text-xs">
            <div class="min-w-0 flex items-center gap-1.5">
              <span class="shrink-0">${p.connected ? '🟢' : '🔴'}</span>
              <span class="font-bold text-stone-100 truncate">${safeName}</span>
              ${p.isHost ? '<span class="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold shrink-0">👑 방장</span>' : ''}
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <span class="text-[10px] text-stone-400">${seatText}</span>
              ${!p.isHost ? (p.ready
                ? '<span class="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 text-[10px] font-bold">✅ 준비</span>'
                : '<span class="px-1.5 py-0.5 rounded bg-stone-800 border border-stone-600 text-stone-400 text-[10px] font-bold">⏳ 대기</span>') : ''}
              ${me.isHost && !p.isHost ? `<button type="button" onclick="kickPlayer('${escAttr(p.token)}')" class="px-2 py-0.5 rounded bg-red-500/20 hover:bg-red-500/40 border border-red-400/50 text-red-200 text-[10px] font-bold transition">강퇴</button>` : ''}
            </div>
          </div>`;
      }).join('');
    }
    const chkLocked = document.getElementById('chkRoomLocked');
    const wrapWaitPw = document.getElementById('wrapWaitPassword');
    if (chkLocked) {
      chkLocked.checked = Boolean(lobby.isLocked);
      chkLocked.disabled = !me.isHost;
    }
    if (wrapWaitPw) {
      wrapWaitPw.classList.toggle('hidden', !lobby.isLocked || !me.isHost);
    }
    const chkChecks = document.getElementById('chkShowCatChecks');
    chkChecks.checked = Boolean(lobby.showCatChecks);
    chkChecks.disabled = !me.isHost;

    const startBtn = document.getElementById('btnStartOnline');
    const readyBtn = document.getElementById('btnToggleReady');
    const waitHint = document.getElementById('waitHostHint');
    const myPlayer = players.find(p => p.token === me.token);
    const isReady = Boolean(myPlayer?.ready);

    if (me.isHost) {
      const seatedGuests = players.filter(p => !p.isHost && p.seats && p.seats.length > 0);
      const readyGuests = seatedGuests.filter(p => p.ready);
      const allReady = seatedGuests.length === 0 || readyGuests.length === seatedGuests.length;
      startBtn.classList.remove('hidden');
      readyBtn?.classList.add('hidden');
      startBtn.disabled = !allReady;
      startBtn.classList.toggle('opacity-50', !allReady);
      startBtn.classList.toggle('cursor-not-allowed', !allReady);
      startBtn.textContent = allReady ? '게임 시작하기 →' : `참가자 준비 대기 중 (${readyGuests.length}/${seatedGuests.length})`;
      waitHint.classList.add('hidden');
    } else {
      startBtn.classList.add('hidden');
      if (readyBtn) {
        readyBtn.classList.remove('hidden');
        readyBtn.textContent = isReady ? '⏳ 준비 취소' : '✅ 준비하기';
        readyBtn.className = isReady
          ? 'px-6 py-2.5 rounded-xl bg-stone-700 hover:bg-stone-600 border border-stone-500 text-stone-100 font-extrabold text-sm transition'
          : 'px-6 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-stone-950 font-extrabold text-sm transition';
      }
      waitHint.textContent = isReady
        ? '준비 완료! 방장이 게임을 시작할 때까지 기다리는 중...'
        : '준비하기 버튼을 눌러 게임 시작을 준비하세요.';
      waitHint.classList.remove('hidden');
    }
    return;
  }

  // Active Game
  if (game.phase === 'GAME_OVER') {
    if (!(localUI.replayActive && localUI.replayPlaying)) {
      window.GameAudio?.setBgm('lobby');
    }
    const jKey = `${game.round}_${game.winner}`;
    if (lastGameOverJingleKey !== jKey) {
      lastGameOverJingleKey = jKey;
      const won = me.team === game.winner;
      window.GameAudio?.play(won ? 'victory' : 'defeat');
    }
  } else {
    const isCheeseStolen = Boolean(
      (game.stolenQuadsThisRound && game.stolenQuadsThisRound.length > 0) ||
      (game.stolenTokens && game.stolenTokens.length > 0) ||
      (game.cheeses && game.cheeses.some(c => c.stolenBy !== null))
    );
    window.GameAudio?.setBgm(isCheeseStolen ? 'game_chase' : 'game');
  }
  document.getElementById('lobbyView').classList.add('hidden');
  document.getElementById('gameView').classList.remove('hidden');
  if (!localUI.sideDrawerOpen) document.getElementById('btnSideTab').classList.remove('hidden', 'opacity-0', 'pointer-events-none');
  document.getElementById('roundBadge').classList.remove('hidden');
  document.getElementById('phaseBadge').classList.remove('hidden');
  document.getElementById('roundBadge').textContent = `${game.round} / 3 라운드`;

  const pLabels = {
    SETUP_CHEESE: '치즈 배치', SETUP_MICE: '생쥐 시작 위치', SETUP_CATS: '고양이 초기 배치',
    MOUSE_TURN: '생쥐 팀 턴', CAT_TURN: '고양이 팀 턴', DRAFT: '증강 드래프트', GAME_OVER: '게임 종료'
  };
  document.getElementById('phaseBadge').textContent = pLabels[game.phase] || game.phase;

  const roleChip = document.getElementById('myRoleChip');
  roleChip.textContent = me.team === 'mouse' ? '🐭 생쥐 팀 시점' : me.team === 'cat' ? '🐱 고양이 팀 시점' : '👀 관전';
  roleChip.className = `px-2.5 py-0.5 rounded-full text-xs font-bold shrink-0 whitespace-nowrap ${me.team === 'mouse' ? 'bg-sky-500/20 text-sky-300' : 'bg-orange-500/20 text-orange-300'}`;

  // Dynamic Turn Track (15 -> 18 -> 21, last pip in red)
  const maxTurns = game.maxTurns || 15;
  const track = document.getElementById('turnTrack');
  track.innerHTML = '';
  for (let t = 1; t <= maxTurns; t++) {
    const d = document.createElement('div');
    const isCurrent = t === game.turn;
    const isLast = t === maxTurns;
    let pipCls = 'bg-stone-900 text-stone-400 border-stone-700';
    if (isCurrent && isLast) {
      pipCls = 'bg-red-500 text-white border-red-200 scale-110 ring-2 ring-amber-400';
    } else if (isCurrent) {
      pipCls = 'bg-amber-500 text-stone-950 border-amber-300 scale-110';
    } else if (isLast) {
      pipCls = 'bg-red-600/85 text-white border-red-400 font-extrabold';
    }
    d.className = `turn-pip border !w-5 !h-5 !text-[10px] ${pipCls}`;
    d.textContent = t;
    const marks = game.specialTrackMarks?.[t];
    if (marks?.length) {
      const dot = document.createElement('span');
      dot.className = 'absolute -top-1.5 -right-1 px-1 rounded bg-sky-500 text-[9px] text-white font-bold';
      dot.textContent = marks.join('');
      d.appendChild(dot);
    }
    track.appendChild(d);
  }

  if (game.lastActionPopup?.id && game.lastActionPopup.id !== lastSeenPopupId) {
    lastSeenPopupId = game.lastActionPopup.id;
    showActionNotice(game.lastActionPopup.text, game.lastActionPopup.tone);
  }
  renderSideDrawer(game, me);
  renderCatChecksPanel(game);
  renderControls(game, me);
  const logToneCls = {
    cheese: 'bg-amber-500/15 border border-amber-500/40 text-amber-200',
    mouse: 'bg-sky-500/15 border border-sky-500/40 text-sky-200',
    escape: 'bg-teal-500/15 border border-teal-400/50 text-teal-200',
    cat: 'bg-orange-500/15 border border-orange-500/40 text-orange-200',
    found: 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-200',
    fail: 'bg-red-500/15 border border-red-500/40 text-red-200',
    miss: 'bg-stone-900/70 border border-stone-800 text-stone-400',
    system: 'bg-stone-800/70 border border-stone-700 text-stone-200',
    default: 'bg-stone-900/70 border border-stone-800/80 text-stone-200'
  };
  document.getElementById('publicLog').innerHTML = game.publicLog.map(item => {
    const cls = logToneCls[item.tone] || logToneCls.default;
    return `<div class="p-1.5 rounded ${cls}"><span class="font-bold mr-1 opacity-85">[${item.turn}]</span>${item.msg}</div>`;
  }).join('');
  resizeCanvas();
}

window.claimSeat = seatKey => socket.emit('room:claimSeat', { seatKey });
window.setSeatDiff = (seatKey, aiDifficulty) => socket.emit('room:setSeatDifficulty', { seatKey, aiDifficulty });

function renderCatCardBadges(cat, canUseNow = false) {
  return (cat.cards || []).map(card => {
    const effId = card.copiedId || card.id;
    const tierCol = card.tier === 'gold'
      ? 'border-amber-400/70 text-amber-300 bg-amber-500/15'
      : card.tier === 'silver'
      ? 'border-slate-400/70 text-slate-200 bg-slate-500/15'
      : 'border-orange-700/80 text-orange-200 bg-orange-950/50';
    const tierLabel = card.tier === 'gold' ? '3단계 · 골드' : card.tier === 'silver' ? '2단계 · 실버' : '1단계 · 브론즈';
    const isActivatable = ['bronze_1','bronze_3','bronze_5','silver_2','gold_1','gold_4','gold_5'].includes(effId);
    const alreadyUsedOnce = Boolean(cat.usedOnce?.[effId]);
    const isTargeting = (localUI.catMode === 'ability' && localUI.activeAbility?.cardId === effId);
    const showBtn = canUseNow && isActivatable && !alreadyUsedOnce;
    const btnText = effId === 'silver_1' ? (cat.sprintMode ? '질주 ON' : '질주 OFF') : (isTargeting ? '취소' : '발동');
    return `
      <div class="inline-flex items-center rounded-md border ${tierCol} overflow-hidden text-[11px]">
        <button type="button" onclick="event.stopPropagation(); zoomCard('${card.id}','${tierLabel}','${escAttr(card.name)}','${escAttr(card.desc)}')" title="${escAttr(card.desc)}" class="px-2 py-0.5 font-bold hover:bg-white/10 transition">${card.name} ⓘ</button>
        ${showBtn ? `<button type="button" onclick="event.stopPropagation(); useCatAbility(${cat.id},'${effId}')" class="px-2 py-0.5 font-extrabold ${isTargeting || (effId === 'silver_1' && cat.sprintMode) ? 'bg-emerald-400 text-stone-950' : 'bg-amber-500 hover:bg-amber-400 text-stone-950'}">${btnText}</button>` : ''}
        ${canUseNow && alreadyUsedOnce ? `<span class="px-1.5 py-0.5 text-[10px] bg-stone-800 text-stone-500">사용됨</span>` : ''}
      </div>`;
  }).join('');
}

function renderControls(game, me) {
  const inst = document.getElementById('instructionText');
  const el = document.getElementById('controlPanel');

  if (game.phase === 'GAME_OVER') {
    inst.textContent = `🏆 ${game.winReason}`;
    el.innerHTML = `
      <div class="text-center py-4 space-y-3">
        <div class="text-2xl font-extrabold text-amber-300">${game.winner === 'mouse' ? '🐭 생쥐 팀 승리!' : '🐱 고양이 팀 승리!'}</div>
        <div class="text-xs text-stone-300">${game.winReason}</div>
        <div class="flex flex-wrap justify-center gap-2 pt-1">
          ${game.replayFrames?.length ? `<button onclick="startReplay()" class="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-stone-950 font-extrabold text-xs">🎬 전체 게임 다시보기 (${game.replayFrames.length}장면)</button>` : ''}
          <button onclick="leaveCurrentRoom()" class="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 font-extrabold text-xs">로비로 나가기</button>
        </div>
      </div>`;
    return;
  }

  if (game.phase === 'SETUP_CHEESE') {
    const need = (game.cheeseMode === 'three' || game.round === 1 ? 3 : 2) - game.cheeses.length;
    inst.textContent = me.team === 'mouse' ? `노란색 하이라이트 하얀 칸을 클릭해 치즈를 ${need}개 더 배치하세요 (구역당 1개).` : '생쥐 팀이 치즈를 비밀리에 배치하는 중입니다...';
    el.innerHTML = `<div class="text-xs text-stone-300">배치된 치즈: ${me.team === 'mouse' ? (game.cheeses.map(c => '#' + c.nodeId).join(', ') || '없음') : '비공개'}</div>`;
  } else if (game.phase === 'SETUP_MICE') {
    inst.textContent = me.team === 'mouse' ? `생쥐 ${game.setupMouseIdx === 0 ? 'A' : 'B'}의 시작 위치(파란색 하이라이트 검은 칸)를 클릭하세요.` : '생쥐 팀이 시작 위치를 고르는 중입니다...';
    el.innerHTML = `<div class="text-xs text-stone-300">생쥐 팀 시작 위치 선택 중...</div>`;
  } else if (game.phase === 'SETUP_CATS') {
    inst.textContent = me.team === 'cat' ? `고양이 ${game.setupCatIdx + 1}을 중앙의 빨간색 하이라이트 교차로에 배치하세요.` : '고양이 팀이 붉은 교차로에 말을 배치하는 중입니다...';
    el.innerHTML = `
      <div class="space-y-2">
        <div class="text-xs font-bold text-orange-300">고양이 초기 브론즈 증강 (클릭하면 카드 설명 확인)</div>
        ${game.cats.map(c => `
          <div class="p-2 rounded-xl bg-stone-900/70 border border-stone-700 flex items-center justify-between gap-2">
            <span class="text-xs font-bold text-white">${getCatDisplayName(c)}</span>
            <div class="flex flex-wrap gap-1">${renderCatCardBadges(c)}</div>
          </div>`).join('')}
      </div>`;
  } else if (game.phase === 'MOUSE_TURN') {
    inst.textContent = me.team === 'mouse' ? '파란색 하이라이트 칸으로 이동 후 각자 [준비 완료]를 누르세요 (둘 다 준비되면 자동 진행).' : '생쥐 팀이 비밀리에 이동 경로를 기록 중입니다...';
    if (me.team !== 'mouse') {
      el.innerHTML = `<div class="text-xs text-stone-400 py-4 text-center">생쥐 팀의 이동을 기다리는 중...</div>`;
      return;
    }
    const activeM = game.mice[localUI.selectedMouseId];
    const readyCount = game.mice.filter(m => m.delivered || (m.movedThisTurn && m.readyThisTurn)).length;
    const mCards = CARD_META?.MOUSE_CARDS || [
      { id: 'sprint', imgKey: 'mouse_card_sprint', name: '질주', desc: '2칸 연속 이동 (고양이 무시)' },
      { id: 'wall', imgKey: 'mouse_card_wall', name: '담 넘기', desc: '같은 건물 블록 건너편 이동' },
      { id: 'hole', imgKey: 'mouse_card_hole', name: '쥐구멍 이동', desc: '맞은편 쥐구멍으로 이동' }
    ];
    el.innerHTML = `
      <div class="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-stone-900/90 border border-sky-500/40 text-xs">
        <span class="font-bold text-sky-200">🐭 생쥐 준비 현황 (${readyCount} / 2 완료)</span>
        <span class="text-[10px] text-stone-400">모두 준비 시 자동 진행</span>
      </div>
      <div class="grid grid-cols-2 gap-2">
        ${game.mice.map(m => {
          const isMine = (me.seatIndices || []).includes(m.id);
          const isSel = (localUI.selectedMouseId === m.id);
          const isReady = Boolean(m.readyThisTurn);
          return `
          <div class="p-2 rounded-xl border transition space-y-1.5 ${isMine ? (isSel ? 'bg-sky-500/20 border-sky-400 ring-1 ring-sky-300' : 'bg-stone-900 border-stone-600') : 'bg-stone-900/60 border-stone-800 opacity-80'}">
            <button type="button" ${!isMine || m.delivered ? 'disabled' : ''} onclick="pickMouse(${m.id})" class="w-full text-left">
              <div class="text-xs font-bold text-white flex items-center justify-between gap-1">
                <span class="truncate">${getMouseDisplayName(m)}</span>
                <span class="text-[10px] px-1.5 py-0.5 rounded shrink-0 whitespace-nowrap ${isMine ? 'bg-sky-500 text-stone-950 font-extrabold' : 'bg-stone-800 text-stone-400'}">${isMine ? (isSel ? '조종 중' : '내 말') : (m.isAI ? '🤖 AI' : '팀원 말')}</span>
              </div>
              <div class="text-[11px] mt-0.5 ${isReady ? 'text-emerald-300 font-bold' : 'text-amber-300'}">${m.delivered ? '🕳️ 배달 완료' : m.movedThisTurn ? (isReady ? `✓ #${m.pendingPos} 준비완료` : `• #${m.pendingPos} 선택됨`) : `현재 #${m.pos} (이동 전)`}</div>
            </button>
            ${isMine && !m.delivered ? `
              <div class="flex gap-1">
                <button type="button" ${!m.movedThisTurn ? 'disabled' : ''} onclick="toggleMouseReady(${m.id}, ${!isReady})" class="flex-1 py-1 rounded-lg text-[10px] font-extrabold transition ${!m.movedThisTurn ? 'bg-stone-800 text-stone-500 cursor-not-allowed' : (isReady ? 'bg-emerald-500 text-stone-950 hover:bg-emerald-400' : 'bg-sky-500 text-stone-950 hover:bg-sky-400')}">${isReady ? '✓ 준비됨' : '준비 완료'}</button>
                <button type="button" onclick="toggleMouseAutoReady(${m.id}, ${!m.autoReady})" title="이동 칸 선택 즉시 자동 준비" class="px-1.5 py-1 rounded-lg border text-[10px] font-bold transition ${m.autoReady ? 'bg-amber-500/25 border-amber-400 text-amber-200' : 'bg-stone-900 border-stone-700 text-stone-400 hover:text-stone-200'}">⚡자동${m.autoReady ? 'ON' : 'OFF'}</button>
              </div>
            ` : ''}
          </div>`;
        }).join('')}
      </div>
      <div class="grid grid-cols-3 gap-1.5">
        ${mCards.map(mc => {
          const avail = activeM?.cards?.[mc.id];
          const isSel = localUI.selectedMouseCard === mc.id;
          return `
            <div class="flex flex-col gap-0.5">
              <button ${avail ? '' : 'disabled'} onclick="toggleMCard('${mc.id}')" class="p-1.5 rounded-xl border text-center ${isSel ? 'bg-amber-500/25 border-amber-400' : 'bg-stone-900 border-stone-700'} ${avail ? 'hover:border-sky-400/60' : 'opacity-35'}">
                ${ASSETS?.[mc.imgKey] ? `<img src="${ASSETS[mc.imgKey]}" class="h-20 w-auto mx-auto rounded-md mb-1 object-contain" />` : ''}
                <div class="text-[11px] font-bold text-white leading-tight">${mc.name}${avail > 1 ? ` <span class="text-amber-300">×${avail}</span>` : (!avail ? " (0)" : "")}</div>
              </button>
              <button onclick="zoomCard('${mc.imgKey}','생쥐 능력 카드','${escAttr(mc.name)}','${escAttr(mc.desc)}')" class="text-[10px] text-stone-400 hover:text-amber-300">설명 보기</button>
            </div>`;
        }).join('')}
      </div>
      ${(() => {
        const selCard = mCards.find(c => c.id === localUI.selectedMouseCard);
        return selCard
          ? `<div class="p-2 rounded-xl bg-amber-500/15 border border-amber-400/50 text-[11px] text-amber-100 leading-snug"><b class="text-amber-300">[${selCard.name}]</b> ${selCard.desc}</div>`
          : `<div class="p-2 rounded-xl bg-stone-900/70 border border-stone-800 text-[11px] text-stone-400 leading-snug">특수 카드를 클릭하면 여기에 상세 효과가 표시되며, 보드에서 바로 이동할 수 있습니다.</div>`;
      })()}
    `;
  } else if (game.phase === 'CAT_TURN') {
    inst.textContent = me.team === 'cat'
      ? (localUI.selectedCatId === null
        ? '본인 고양이를 선택하면 이동 가능한 교차로가 주황색으로 표시됩니다.'
        : localUI.catMode === 'search'
        ? '🔍 단서 수색 중: 초록색으로 표시된 인접 칸을 한 칸씩 클릭해 차례대로 탐색하세요 (발견 시 즉시 종료!).'
        : localUI.catMode === 'capture'
        ? '🎯 포획 시도: 빨간색으로 표시된 인접 칸 1곳을 클릭하세요!'
        : isCatUsingExtraMove(game, localUI.selectedCatId, localUI.catMoveEdge) ? '💨 [날쌘 걸음] 3칸 추가 이동 선택됨! 이번 턴은 포획 불가 — [단서 수색]만 가능합니다.' : (catHasCard(game.cats[localUI.selectedCatId], 'silver_1') ? '💨 [날쌘 걸음] 주황색 교차로를 클릭해 0~3칸 이동하세요 (3칸 추가 이동 시 포획 불가).' : '주황색 교차로를 클릭해 이동(0~2칸)한 뒤, 아래 [단서 수색] 또는 [포획 시도] 버튼을 누르세요.'))
      : '고양이 팀이 추격 중입니다...';
    if (me.team !== 'cat') {
      el.innerHTML = `
        <div class="space-y-2">
          <div class="text-xs text-stone-400 text-center py-2">고양이 팀의 추격을 지켜보는 중...</div>
          <div class="text-[11px] font-bold text-orange-300">고양이 장착 증강 (클릭해 효과 확인)</div>
          ${game.cats.map(c => `<div class="p-2 rounded-lg bg-stone-900/70 flex items-center justify-between gap-2"><span class="text-xs font-bold">${c.name}</span><div class="flex flex-wrap gap-1">${renderCatCardBadges(c)}</div></div>`).join('')}
        </div>`;
      return;
    }
    el.innerHTML = `
      <div class="space-y-1.5">
        ${game.cats.map(c => {
          const isMine = (me.seatIndices || []).includes(c.id);
          return `
          <div onclick="${(!isMine || c.actedThisTurn) ? '' : `pickCat(${c.id})`}" class="p-2 rounded-xl border transition ${c.actedThisTurn ? 'bg-stone-900/40 border-stone-800 opacity-45' : isMine ? (localUI.selectedCatId === c.id ? 'bg-orange-500/25 border-orange-400 ring-1 ring-orange-300 cursor-pointer' : 'bg-orange-500/15 border-orange-500/60 cursor-pointer') : 'bg-stone-900/60 border-stone-800 opacity-75'}">
            <div class="flex items-center justify-between">
              <span class="text-xs font-bold text-white">${getCatDisplayName(c)} <span class="ml-1 text-[10px] px-1.5 py-0.5 rounded whitespace-nowrap ${isMine ? 'bg-orange-500 text-stone-950 font-extrabold' : 'bg-stone-800 text-stone-400'}">${isMine ? '내 말' : (c.isAI ? 'AI 팀원' : '팀원 말')}</span></span>
              <span class="text-[11px] text-amber-300">${c.actedThisTurn ? '✓ 완료' : isMine ? '● 이동·행동 가능' : '조작 불가'}</span>
            </div>
            <div class="mt-1 flex flex-wrap gap-1">${renderCatCardBadges(c, isMine && !c.actedThisTurn)}</div>
          </div>`;
        }).join('')}
      </div>
      ${localUI.selectedCatId !== null && localUI.catMoveEdge !== null ? `
        ${game.cats[localUI.selectedCatId]?.searchingThisTurn ? `
          <div class="p-2 rounded-xl bg-emerald-500/15 border border-emerald-400/60 space-y-1">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-bold text-emerald-300">🔍 단서 수색 진행 중</span>
              <button onclick="endCatSearchEarly()" class="px-3 py-1 rounded-lg bg-stone-800 hover:bg-stone-700 border border-stone-600 text-stone-100 font-extrabold text-xs">수색 그만하기 (턴 종료)</button>
            </div>
            <div class="text-[11px] text-stone-300">${!localUI.controllingClone && getClientLonelyExtraNodes(game, game.cats[localUI.selectedCatId], localUI.catMoveEdge).length ? '초록/하늘색 칸을 클릭해 계속 탐색(외롭지 않아 추가 1칸 가능)하거나 종료하세요.' : '초록색 칸을 클릭해 계속 탐색하거나 수색을 마칠 수 있습니다.'}</div>
          </div>
        ` : `
          ${isCatUsingExtraMove(game, localUI.selectedCatId, localUI.catMoveEdge) ? `
            <div class="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/50 text-[11px] font-bold text-amber-200">
              💨 [날쌘 걸음] 3칸 추가 이동 선택 — 단서 수색만 가능 (포획 불가)
            </div>` : ''}
          <div class="grid grid-cols-2 gap-2">
            <button onclick="setCatSearchMode()" class="py-2 rounded-lg ${localUI.catMode === 'search' ? 'bg-emerald-500 text-stone-950' : 'bg-stone-800 hover:bg-stone-700 text-emerald-300 border border-emerald-500/40'} font-extrabold text-xs">🔍 ${localUI.controllingClone ? '분신 ' : ''}단서 수색 (한 칸씩)</button>
            <button onclick="setCatCaptureMode()" ${isCatUsingExtraMove(game, localUI.selectedCatId, localUI.catMoveEdge) ? 'disabled title="날쌘 걸음 3칸 추가 이동 시 포획 불가"' : ''} class="py-2 rounded-lg ${isCatUsingExtraMove(game, localUI.selectedCatId, localUI.catMoveEdge) ? 'bg-stone-900 text-stone-500 border border-stone-700 cursor-not-allowed opacity-50' : (localUI.catMode === 'capture' ? 'bg-red-500 text-white' : 'bg-stone-800 hover:bg-stone-700 text-red-300 border border-red-500/40')} font-extrabold text-xs">🎯 ${localUI.controllingClone ? '분신 ' : ''}포획 시도</button>
          </div>
        `}` : `<div class="text-[11px] text-stone-400">행동할 고양이를 선택하면 이동 범위와 카드 [발동] 버튼이 활성화됩니다.</div>`}
      ${localUI.catMode === 'ability' && localUI.activeAbility ? `
        <div class="p-2 rounded-xl bg-amber-500/15 border border-amber-400/60 text-xs text-amber-200 flex items-center justify-between gap-2">
          <span>✨ 카드 능력 대상 칸/교차로를 보드에서 클릭하세요!</span>
          <button onclick="cancelCatAbility()" class="px-2 py-1 rounded bg-stone-800 text-stone-200 font-bold text-[11px]">취소</button>
        </div>` : ''}
      ${localUI.controllingClone ? `
        <div class="p-2 rounded-xl bg-purple-500/20 border border-purple-400/60 text-xs text-purple-200 font-bold">
          🥷 분신 고양이 조종 중! 보라색 교차로 이동 후 수색/포획을 실행하세요.
        </div>` : ''}
    `;
  } else if (game.phase === 'DRAFT') {
    const picked = new Set(game.draftPickedCats || []);
    const myUnpickedCats = game.cats.filter(c => (me.seatIndices || []).includes(c.id) && !picked.has(c.id));
    inst.textContent = me.team === 'cat'
      ? `라운드 종료! 공개된 3장의 증강 카드 중 각 고양이가 1장씩 선택합니다 (${picked.size}/3 완료).`
      : `고양이 팀이 각자 증강 카드를 선택하는 중입니다 (${picked.size}/3 완료)...`;
    if (me.team !== 'cat') { el.innerHTML = `<div class="text-xs text-stone-400 text-center py-4">고양이 3마리가 각자 증강 카드를 고르고 있습니다...</div>`; return; }
    el.innerHTML = `
      <div class="space-y-2.5">
        <div class="flex flex-wrap gap-1.5 text-[11px]">
          ${game.cats.map(c => `<span class="px-2 py-0.5 rounded-full border font-bold ${picked.has(c.id) ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300' : 'bg-stone-900 border-stone-700 text-stone-300'}">${getCatDisplayName(c)} ${picked.has(c.id) ? '✓ 완료' : '대기'}</span>`).join('')}
        </div>
        ${myUnpickedCats.length ? `
          <div class="grid grid-cols-3 gap-2">
            ${game.draftOptions.map((c, idx) => `
              <button onclick="pickDraft(${idx})" class="p-2 rounded-xl border text-center transition ${localUI.draftCardIdx === idx ? 'bg-amber-500/20 border-amber-400 ring-1 ring-amber-300' : 'bg-stone-900 border-stone-700 hover:border-amber-400/60'}">
                ${ASSETS?.[c.id] ? `<img src="${ASSETS[c.id]}" class="w-full rounded-lg mb-1" />` : ''}
                <div class="text-[11px] font-bold text-amber-300 leading-tight">${c.name}</div>
                <div class="text-[10px] text-stone-300 mt-1 leading-snug">${c.desc}</div>
              </button>`).join('')}
          </div>
          ${localUI.draftCardIdx !== null ? `<div class="flex flex-wrap gap-1.5 pt-1">${myUnpickedCats.map(c => `<button onclick="equipDraft(${c.id})" class="flex-1 py-2 rounded-lg bg-orange-500 hover:bg-orange-400 text-stone-950 font-extrabold text-xs">${c.name}에 장착</button>`).join('')}</div>` : '<div class="text-[11px] text-amber-200 text-center">위에서 장착할 카드를 먼저 클릭하세요.</div>'}
        ` : `<div class="text-xs text-emerald-300 text-center py-3 font-bold">✓ 내 고양이 증강 선택 완료! 다른 고양이의 선택을 기다리는 중...</div>`}
      </div>`;
  }
}

window.pickMouse = id => { if (!(roomState?.me?.seatIndices || []).includes(id)) { showToast('본인이 조종하는 생쥐 말만 움직일 수 있습니다!'); return; } localUI.selectedMouseId = id; localUI.selectedMouseCard = null; renderAll(); };
window.toggleMCard = cid => { localUI.selectedMouseCard = localUI.selectedMouseCard === cid ? null : cid; renderAll(); };
window.toggleMouseReady = (mouseId, ready) => socket.emit('game:action', { type: 'setMouseReady', mouseId, ready });
window.toggleMouseAutoReady = (mouseId, autoReady) => socket.emit('game:action', { type: 'setMouseAutoReady', mouseId, autoReady });
window.pickCat = id => { if (!(roomState?.me?.seatIndices || []).includes(id)) { showToast('본인이 조종하는 고양이 말만 움직일 수 있습니다!'); return; } localUI.selectedCatId = id; localUI.catMoveEdge = roomState.game.cats[id].edgeId; localUI.catMode = roomState.game.cats[id].searchingThisTurn ? 'search' : 'move'; renderAll(); };
window.setCatCaptureMode = () => { if (roomState?.game && isCatUsingExtraMove(roomState.game, localUI.selectedCatId, localUI.catMoveEdge)) { showToast('💨 날쌘 걸음으로 3칸 추가 이동한 턴에는 포획할 수 없습니다. 단서 수색만 가능합니다.'); return; } localUI.catMode = 'capture'; showToast('빨간색으로 표시된 인접 원형 칸 중 1곳을 클릭하세요!'); renderAll(); };
window.cancelCatAbility = () => {
  localUI.catMode = 'move';
  localUI.activeAbility = null;
  renderAll();
};

window.useCatAbility = (catId, cardId) => {
  if (!(roomState?.me?.seatIndices || []).includes(catId)) return showToast('본인이 조종하는 고양이 카드만 발동할 수 있습니다!');
  if (localUI.catMode === 'ability' && localUI.activeAbility?.cardId === cardId) {
    cancelCatAbility();
    return;
  }
  // Instant server abilities (no board target click needed)
  if (cardId === 'silver_1') {
    const c = roomState?.game?.cats?.[catId];
    localUI.selectedCatId = catId;
    localUI.catMoveEdge = c ? c.edgeId : localUI.catMoveEdge;
    localUI.catMode = 'move';
    localUI.activeAbility = null;
    localUI.controllingClone = false;
    socket.emit('game:action', { type: 'catAction', catId, ability: { cardId: 'silver_1' } });
    showToast(c?.sprintMode ? '날쌘 걸음 해제 (기본 2칸 이동)' : '💨 [날쌘 걸음] ON! 3칸 범위 교차로를 클릭한 뒤 아래 [3칸 이동 확정]을 누르세요.');
    return;
  }
  if (['gold_1', 'gold_5'].includes(cardId)) {
    localUI.selectedCatId = catId;
    socket.emit('game:action', { type: 'catAction', catId, ability: { cardId } });
    return;
  }
  if (cardId === 'gold_4') {
    socket.emit('game:action', { type: 'catAction', catId, ability: { cardId: 'gold_4' } });
    localUI.controllingClone = true;
    localUI.catMode = 'move';
    localUI.catMoveEdge = roomState.game.cloneCat?.edgeId ?? roomState.game.cats[catId].edgeId;
    showToast('🥷 분신 고양이 소환! 보라색 교차로로 이동 후 수색/포획하세요.');
    renderAll();
    return;
  }
  // Target-click abilities: bronze_1 (edge), bronze_5 (ally edge), bronze_3 (node), silver_2 (node)
  localUI.catMode = 'ability';
  localUI.activeAbility = { catId, cardId };
  const msgs = {
    bronze_1: '⚡ 다른 고양이와 인접한 하늘색 빈 교차로를 클릭하세요!',
    bronze_5: '📢 부를 다른 고양이(하늘색 표시)를 클릭하세요!',
    bronze_3: '🔔 방울을 설치할 원형 칸 1곳을 클릭하세요!',
    silver_2: '🚧 이번 라운드 봉쇄할 원형 칸 1곳을 클릭하세요!'
  };
  showToast(msgs[cardId] || '대상을 보드에서 클릭하세요!');
  renderAll();
};

window.execCatSprintOnly = () => {
  socket.emit('game:action', { type: 'catAction', catId: localUI.selectedCatId, edgeId: localUI.catMoveEdge, actionType: 'search', targetNodes: [] });
  localUI.selectedCatId = null; localUI.catMoveEdge = null; localUI.catMode = 'search'; localUI.controllingClone = false;
};

window.setCatSearchMode = () => {
  localUI.catMode = 'search';
  showToast('🔍 초록색으로 표시된 주변 칸을 한 칸씩 클릭해 탐색하세요!');
  renderAll();
};
window.endCatSearchEarly = () => {
  socket.emit('game:action', { type: 'catAction', catId: localUI.selectedCatId, edgeId: localUI.catMoveEdge, actionType: 'searchEnd', isClone: localUI.controllingClone });
  localUI.selectedCatId = null; localUI.catMoveEdge = null; localUI.catMode = 'move'; localUI.controllingClone = false;
};
window.pickDraft = idx => { localUI.draftCardIdx = idx; renderAll(); };
window.equipDraft = catId => {
  socket.emit('game:action', { type: 'selectDraftCard', cardIdx: localUI.draftCardIdx, catId });
  localUI.draftCardIdx = null;
};

// === CANVAS RENDERING WITH FULL PER-UNIT MOVE GUIDELINES ===
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

function resizeCanvas() {
  const wrap = document.getElementById('boardWrap');
  if (!wrap) return;
  const r = wrap.getBoundingClientRect();
  if (!r.width) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(r.width * dpr);
  canvas.height = Math.round(r.height * dpr);
  renderBoard();
}

function drawSprite(key, bx, by, size) {
  const im = IMGS[key];
  if (!im || !im.complete || !GRAPH) return;
  const sc = canvas.width / GRAPH.width;
  const s = size * sc;
  ctx.drawImage(im, bx * sc - s / 2, by * sc - s / 2, s, s);
}

function drawRing(bx, by, rad, stroke, fill = null, lineWidth = 4) {
  const sc = canvas.width / GRAPH.width;
  ctx.beginPath();
  ctx.arc(bx * sc, by * sc, rad * sc, 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth * sc;
  ctx.stroke();
}

function renderBoard() {
  if (!GRAPH || !canvas.width) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (IMGS.board?.complete) ctx.drawImage(IMGS.board, 0, 0, canvas.width, canvas.height);
  if (!roomState?.game) return;

  // Draw Clear Quadrant Dividing Lines & A/B/C/D Zone Badges
  const qSc = canvas.width / GRAPH.width;
  ctx.save();
  const midX = canvas.width / 2;
  const midY = canvas.height / 2;
  ctx.strokeStyle = 'rgba(180, 83, 9, 0.62)';
  ctx.lineWidth = Math.max(2, 3.5 * qSc);
  ctx.setLineDash([12 * qSc, 8 * qSc]);
  ctx.beginPath();
  ctx.moveTo(midX, 34 * qSc); ctx.lineTo(midX, canvas.height - 34 * qSc);
  ctx.moveTo(34 * qSc, midY); ctx.lineTo(canvas.width - 34 * qSc, midY);
  ctx.stroke();
  ctx.setLineDash([]);

  // Subtle center-quadrant watermark + crisp outer zone badges
  const qBadges = [
    { label: 'A', full: 'A 구역', wx: 310, wy: 310, bx: 108, by: 42 },
    { label: 'B', full: 'B 구역', wx: 940, wy: 310, bx: GRAPH.width - 108, by: 42 },
    { label: 'C', full: 'C 구역', wx: 310, wy: 930, bx: 108, by: GRAPH.height - 42 },
    { label: 'D', full: 'D 구역', wx: 940, wy: 930, bx: GRAPH.width - 108, by: GRAPH.height - 42 }
  ];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  qBadges.forEach(q => {
    ctx.font = `900 ${Math.round(58 * qSc)}px Inter, sans-serif`;
    ctx.fillStyle = 'rgba(120, 75, 30, 0.18)';
    ctx.fillText(q.label, q.wx * qSc, q.wy * qSc);

    const bw = 82 * qSc, bh = 28 * qSc;
    const x = q.bx * qSc, y = q.by * qSc;
    ctx.fillStyle = 'rgba(28, 25, 23, 0.82)';
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.9)';
    ctx.lineWidth = Math.max(1.2, 2 * qSc);
    ctx.beginPath();
    ctx.roundRect(x - bw / 2, y - bh / 2, bw, bh, 8 * qSc);
    ctx.fill();
    ctx.stroke();
    ctx.font = `800 ${Math.round(17 * qSc)}px sans-serif`;
    ctx.fillStyle = '#FEF3C7';
    ctx.fillText(q.full, x, y + 0.5 * qSc);
  });

  // Bottom border legend between C & D holes (bright dots + crisp white text)
  const legItems = [
    { color: '#38BDF8', label: '생쥐 이동' },
    { color: '#FB923C', label: '고양이 교차로' },
    { color: '#34D399', label: '수색 대상' },
    { color: '#F87171', label: '포획 대상' }
  ];
  const legFontPx = Math.max(11, Math.round(15.5 * qSc));
  ctx.font = `800 ${legFontPx}px sans-serif`;
  const dotR = 5.5 * qSc;
  const dotGap = 7 * qSc;
  const itemGap = 22 * qSc;
  const widths = legItems.map(it => dotR * 2 + dotGap + ctx.measureText(it.label).width);
  const totalW = widths.reduce((a, b) => a + b, 0) + itemGap * (legItems.length - 1);
  const legY = (GRAPH.height - 15) * qSc;
  const pillW = totalW + 30 * qSc;
  const pillH = 24 * qSc;

  ctx.fillStyle = 'rgba(18, 12, 9, 0.72)';
  ctx.beginPath();
  ctx.roundRect(midX - pillW / 2, legY - pillH / 2, pillW, pillH, 999);
  ctx.fill();

  let curX = midX - totalW / 2;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  legItems.forEach((it, i) => {
    ctx.fillStyle = it.color;
    ctx.beginPath();
    ctx.arc(curX + dotR, legY, dotR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = Math.max(1, 1.2 * qSc);
    ctx.stroke();

    ctx.shadowColor = 'rgba(0, 0, 0, 0.95)';
    ctx.shadowBlur = 3 * qSc;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(it.label, curX + dotR * 2 + dotGap, legY + 0.5 * qSc);
    ctx.shadowBlur = 0;

    curX += widths[i] + itemGap;
  });
  ctx.restore();

  const { game, me } = roomState;
  const sc = canvas.width / GRAPH.width;

  // === REPLAY MODE OVERRIDE RENDERING ===
  if (localUI.replayActive && game.replayFrames?.length) {
    const f = game.replayFrames[localUI.replayIdx];
    if (f) {
      f.cluesPast.forEach(nid => { ctx.save(); ctx.globalAlpha = 0.45; drawSprite('token_clue', NODES[nid].x, NODES[nid].y, 44); ctx.restore(); });
      f.cluesCurrent.forEach(nid => drawSprite('token_clue', NODES[nid].x, NODES[nid].y, 48));
      if (f.bellNode && NODES[f.bellNode]) drawSprite('token_aug1', NODES[f.bellNode].x, NODES[f.bellNode].y, 50);
      if (f.blockedNode && NODES[f.blockedNode]) drawSprite('token_aug2', NODES[f.blockedNode].x, NODES[f.blockedNode].y, 50);

      f.mice.forEach(m => {
        if (m.trail && m.trail.length > 1) {
          ctx.save();
          ctx.beginPath();
          ctx.strokeStyle = m.id === 0 ? 'rgba(56,189,248,0.75)' : 'rgba(168,85,247,0.75)';
          ctx.lineWidth = 5 * sc;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          m.trail.forEach((nid, i) => {
            const n = NODES[nid];
            if (!n) return;
            if (i === 0) ctx.moveTo(n.x * sc, n.y * sc);
            else ctx.lineTo(n.x * sc, n.y * sc);
          });
          ctx.stroke();
          ctx.restore();
        }
      });

      f.cheeses.forEach(c => {
        if (c.stolenBy !== null || !NODES[c.nodeId]) return;
        const n = NODES[c.nodeId];
        drawRing(n.x, n.y, 24, '#f59e0b', 'rgba(245,158,11,0.35)', 4);
        ctx.font = `bold ${Math.round(22 * sc)}px sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('🧀', n.x * sc, n.y * sc);
      });

      f.mice.forEach(m => {
        if (!m.pos || !NODES[m.pos]) return;
        const n = NODES[m.pos];
        drawRing(n.x, n.y, 24, m.id === 0 ? '#38bdf8' : '#a855f7', 'rgba(15,23,42,0.55)', 4);
        drawSprite(m.img, n.x, n.y, 38);
      });

      f.cats.forEach(c => {
        if (c.edgeId === null || !EDGES[c.edgeId]) return;
        drawSprite(c.img, EDGES[c.edgeId].x, EDGES[c.edgeId].y, 38);
      });
      if (f.cloneCat?.active && f.cloneCat.edgeId !== null && EDGES[f.cloneCat.edgeId]) {
        drawSprite('cat_4', EDGES[f.cloneCat.edgeId].x, EDGES[f.cloneCat.edgeId].y, 36);
      }
      return;
    }
  }

  // 1. Clues & Stolen Cheese Tokens
  game.cluesPast.forEach(nid => { ctx.save(); ctx.globalAlpha = 0.45; drawSprite('token_clue', NODES[nid].x, NODES[nid].y, 44); ctx.restore(); });
  game.cluesCurrent.forEach(nid => drawSprite('token_clue', NODES[nid].x, NODES[nid].y, 48));
  game.stolenTokens.forEach(t => drawSprite('token_cheese', NODES[t.nodeId].x, NODES[t.nodeId].y, 50));

  // 2. Per-Unit Move Guidelines & Phase Highlights!
  if (game.phase === 'SETUP_CHEESE' && me.team === 'mouse') {
    const usedQ = new Set(game.cheeses.map(c => c.quad));
    GRAPH.nodes.forEach(n => {
      if (n.type === 'white' && !usedQ.has(n.q) && (!game.relocateAllowedQuads || game.relocateAllowedQuads.includes(n.q))) {
        drawRing(n.x, n.y, 20, 'rgba(245,158,11,0.85)', 'rgba(245,158,11,0.18)', 3);
      }
    });
  } else if (game.phase === 'SETUP_MICE' && me.team === 'mouse') {
    const m = game.mice[game.setupMouseIdx];
    const allowedQ = m?.allowedStartQuad;
    if (allowedQ !== null && allowedQ !== undefined) {
      QUAD_START_BLACKS[allowedQ].forEach(nid => {
        if (nid === game.mice[1 - m.id].pos) return;
        drawRing(NODES[nid].x, NODES[nid].y, 23, '#38bdf8', 'rgba(56,189,248,0.28)', 4);
      });
    }
  } else if (game.phase === 'SETUP_CATS' && me.team === 'cat') {
    RED_EDGES.forEach(eid => {
      if (!game.cats.some(c => c.edgeId === eid)) drawRing(EDGES[eid].x, EDGES[eid].y, 18, '#ef4444', 'rgba(239,68,68,0.38)', 4);
    });
  } else if (game.phase === 'MOUSE_TURN' && me.team === 'mouse') {
    const legal = getMouseLegalMoves(game, localUI.selectedMouseId, localUI.selectedMouseCard);
    const col = localUI.selectedMouseCard ? '#facc15' : '#38bdf8';
    const fill = localUI.selectedMouseCard ? 'rgba(250,204,21,0.28)' : 'rgba(56,189,248,0.28)';
    legal.forEach(nid => drawRing(NODES[nid].x, NODES[nid].y, 23, col, fill, 4));
  } else if (game.phase === 'CAT_TURN' && me.team === 'cat' && localUI.selectedCatId !== null) {
    if (localUI.catMode === 'ability' && localUI.activeAbility) {
      const { catId, cardId } = localUI.activeAbility;
      if (cardId === 'bronze_1') {
        const occ = getCatOccupiedEdges(game);
        game.cats.forEach(o => {
          if (o.id !== catId && o.edgeId !== null) (EDGE_ADJ[o.edgeId] || []).forEach(eid => {
            if (!occ.has(eid)) drawRing(EDGES[eid].x, EDGES[eid].y, 16, '#38bdf8', 'rgba(56,189,248,0.38)', 4);
          });
        });
      } else if (cardId === 'bronze_5') {
        game.cats.forEach(o => {
          if (o.id !== catId && o.edgeId !== null) drawRing(EDGES[o.edgeId].x, EDGES[o.edgeId].y, 24, '#38bdf8', 'rgba(56,189,248,0.30)', 4);
        });
      } else {
        GRAPH.nodes.forEach(n => drawRing(n.x, n.y, 18, 'rgba(250,204,21,0.65)', 'rgba(250,204,21,0.12)', 2.5));
      }
    } else {
      const isClone = localUI.controllingClone;
      const cat = game.cats[localUI.selectedCatId];
      if (!cat?.searchingThisTurn) {
        const reachable = isClone ? getCloneReachableEdges(game) : getCatReachableEdges(game, localUI.selectedCatId);
        reachable.forEach(eid => {
          const isChosen = (eid === localUI.catMoveEdge);
          const col = isChosen ? '#facc15' : (isClone ? '#c084fc' : '#fb923c');
          const fill = isChosen ? 'rgba(250,204,21,0.38)' : (isClone ? 'rgba(192,132,252,0.32)' : 'rgba(251,146,60,0.32)');
          drawRing(EDGES[eid].x, EDGES[eid].y, isChosen ? 21 : 14, col, fill, isChosen ? 4 : 3);
        });
      }
      if (localUI.catMoveEdge !== null && (localUI.catMode === 'search' || localUI.catMode === 'capture')) {
        const isCap = (localUI.catMode === 'capture');
        const baseAdj = getCatAdjacentNodes(localUI.catMoveEdge, false);
        const lonelyExtra = (!isClone && !isCap) ? getClientLonelyExtraNodes(game, cat, localUI.catMoveEdge) : [];
        const adjNodes = Array.from(new Set([...baseAdj, ...lonelyExtra]));
        const searched = new Set(cat?.searchedNodes || []);
        adjNodes.forEach(nid => {
          if (!isCap && searched.has(nid)) {
            drawRing(NODES[nid].x, NODES[nid].y, 22, '#78716c', 'rgba(120,113,108,0.35)', 3);
          } else {
            const isLonelyBonusNode = !isCap && !baseAdj.includes(nid);
            drawRing(NODES[nid].x, NODES[nid].y, 24, isCap ? '#ef4444' : (isLonelyBonusNode ? '#38bdf8' : '#4ade80'), isCap ? 'rgba(239,68,68,0.32)' : (isLonelyBonusNode ? 'rgba(56,189,248,0.32)' : 'rgba(74,222,128,0.32)'), 4);
          }
        });
      }
    }
  }

  // Semi-transparent circles on checked nodes when room setting showCatChecks is ON
  if (game.showCatChecks && game.catCheckedNodes?.length) {
    const seen = new Set();
    game.catCheckedNodes.forEach(it => {
      if (seen.has(it.nodeId) || !NODES[it.nodeId]) return;
      seen.add(it.nodeId);
      const n = NODES[it.nodeId];
      drawRing(n.x, n.y, 21, it.hit ? 'rgba(52,211,153,0.55)' : 'rgba(148,163,184,0.55)', it.hit ? 'rgba(52,211,153,0.18)' : 'rgba(148,163,184,0.24)', 2.5);
    });
  }

  // Augment Tokens (증강 토큰1 = 쥐목에 방울 달기, 증강 토큰2 = 넌 못 지나간다.)
  if (game.bellNode && NODES[game.bellNode]) {
    drawSprite('token_aug1', NODES[game.bellNode].x, NODES[game.bellNode].y, 50);
  }
  if (game.blockedNode && game.blockedNodeRound === game.round && NODES[game.blockedNode]) {
    drawSprite('token_aug2', NODES[game.blockedNode].x, NODES[game.blockedNode].y, 50);
  }

  // 3. Secret Cheeses & Mice (only present in Mouse View or Game Over)
  game.cheeses.forEach(c => {
    if (c.stolenBy !== null) return;
    const n = NODES[c.nodeId];
    drawRing(n.x, n.y, 24, '#f59e0b', 'rgba(245,158,11,0.35)', 4);
    ctx.font = `bold ${Math.round(22 * sc)}px sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('🧀', n.x * sc, n.y * sc);
  });
  game.mice.forEach(m => {
    // Draw pending move preview path (2-segment path when sprint jumps 2 spaces!)
    if (game.phase === 'MOUSE_TURN' && me.team === 'mouse' && m.pendingPos !== null && m.pos !== null && m.pendingPos !== m.pos) {
      const blocked = (game.blockedNode && game.blockedNodeRound === game.round) ? game.blockedNode : null;
      const pts = [m.pos];
      if (m.pendingCard === 'sprint') {
        const mid = getClientSprintMidNode(m.pos, m.pendingPos, blocked);
        if (mid !== null) pts.push(mid);
      }
      pts.push(m.pendingPos);
      ctx.save();
      ctx.strokeStyle = m.id === 0 ? 'rgba(56,189,248,0.85)' : 'rgba(168,85,247,0.85)';
      ctx.lineWidth = 4 * sc;
      ctx.setLineDash([7 * sc, 5 * sc]);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      pts.forEach((nid, idx) => {
        const pt = NODES[nid];
        if (!pt) return;
        if (idx === 0) ctx.moveTo(pt.x * sc, pt.y * sc);
        else ctx.lineTo(pt.x * sc, pt.y * sc);
      });
      ctx.stroke();
      // Draw intermediate waypoint dot when moving 2 spaces
      if (pts.length === 3 && NODES[pts[1]]) {
        const mp = NODES[pts[1]];
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(mp.x * sc, mp.y * sc, 7 * sc, 0, Math.PI * 2);
        ctx.fillStyle = '#facc15';
        ctx.fill();
        ctx.lineWidth = 2 * sc;
        ctx.strokeStyle = '#1c1917';
        ctx.stroke();
      }
      ctx.restore();
    }
    const p = m.pendingPos ?? m.pos;
    if (!p) return;
    const n = NODES[p];
    const isSel = (game.phase === 'MOUSE_TURN' && me.team === 'mouse' && localUI.selectedMouseId === m.id);
    drawRing(n.x, n.y, isSel ? 26 : 23, isSel ? '#facc15' : (m.id === 0 ? '#38bdf8' : '#a855f7'), 'rgba(15,23,42,0.55)', 4);
    drawSprite(m.img, n.x, n.y, 38);
  });

  // 4. Cat Movement Path Preview + Cats
  if (game.phase === 'CAT_TURN' && me.team === 'cat' && localUI.selectedCatId !== null && localUI.catMoveEdge !== null) {
    const startEid = localUI.controllingClone ? game.cloneCat?.edgeId : game.cats[localUI.selectedCatId]?.edgeId;
    if (startEid !== null && startEid !== undefined && localUI.catMoveEdge !== startEid) {
      const path = getClientEdgePath(startEid, localUI.catMoveEdge, 4);
      if (path.length >= 2) {
        ctx.save();
        ctx.strokeStyle = localUI.controllingClone ? 'rgba(192,132,252,0.92)' : 'rgba(250,204,21,0.92)';
        ctx.lineWidth = 4.5 * sc;
        ctx.setLineDash([7 * sc, 5 * sc]);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        path.forEach((eid, idx) => {
          const ep = EDGES[eid];
          if (!ep) return;
          if (idx === 0) ctx.moveTo(ep.x * sc, ep.y * sc);
          else ctx.lineTo(ep.x * sc, ep.y * sc);
        });
        ctx.stroke();
        ctx.setLineDash([]);
        // Draw step dots along the path
        path.slice(0, -1).forEach((eid, idx) => {
          const ep = EDGES[eid];
          if (!ep) return;
          ctx.beginPath();
          ctx.arc(ep.x * sc, ep.y * sc, (idx === 0 ? 5 : 6) * sc, 0, Math.PI * 2);
          ctx.fillStyle = idx === 0 ? 'rgba(255,255,255,0.8)' : (localUI.controllingClone ? '#c084fc' : '#fb923c');
          ctx.fill();
          ctx.lineWidth = 2 * sc;
          ctx.strokeStyle = '#1c1917';
          ctx.stroke();
        });
        ctx.restore();
      }
    }
  }
  game.cats.forEach(c => {
    if (c.edgeId === null) return;
    const drawEdge = (game.phase === 'CAT_TURN' && me.team === 'cat' && localUI.selectedCatId === c.id && localUI.catMoveEdge !== null)
      ? localUI.catMoveEdge : c.edgeId;
    const e = EDGES[drawEdge];
    if (game.phase === 'CAT_TURN' && !c.actedThisTurn) {
      drawRing(e.x, e.y, 22, localUI.selectedCatId === c.id ? '#facc15' : '#fb923c', null, 3);
    }
    drawSprite(c.img, e.x, e.y, 38);
  });
  if (game.cloneCat?.active && game.cloneCat.edgeId !== null) {
    const ce = EDGES[localUI.controllingClone && localUI.catMoveEdge !== null ? localUI.catMoveEdge : game.cloneCat.edgeId];
    if (ce) {
      drawRing(ce.x, ce.y, 22, '#c084fc', 'rgba(192,132,252,0.25)', 3);
      drawSprite('cat_4', ce.x, ce.y, 36);
    }
  }
}

function findHit(bx, by) {
  const g = roomState?.game;
  const preferEdge = (g && (g.phase === 'SETUP_CATS' || (g.phase === 'CAT_TURN' && localUI.catMode === 'move') || (g.phase === 'CAT_TURN' && localUI.catMode === 'ability' && ['bronze_1','bronze_5'].includes(localUI.activeAbility?.cardId))));
  let hitNode = null, nd = 28;
  GRAPH.nodes.forEach(n => { const d = Math.hypot(n.x - bx, n.y - by); if (d < nd) { nd = d; hitNode = n.id; } });
  let hitEdge = null, ed = 24;
  GRAPH.edges.forEach(e => { const d = Math.hypot(e.x - bx, e.y - by); if (d < ed) { ed = d; hitEdge = e.id; } });
  if (preferEdge && hitEdge !== null) return { kind: 'edge', id: hitEdge };
  if (hitNode !== null) return { kind: 'node', id: hitNode };
  if (hitEdge !== null) return { kind: 'edge', id: hitEdge };
  return null;
}

canvas.addEventListener('mousemove', ev => {
  if (!GRAPH || !roomState?.game) return;
  const rect = canvas.getBoundingClientRect();
  const bx = ((ev.clientX - rect.left) / rect.width) * GRAPH.width;
  const by = ((ev.clientY - rect.top) / rect.height) * GRAPH.height;
  const hit = findHit(bx, by);
  const tip = document.getElementById('boardTooltip');
  if (!hit) { tip.classList.add('hidden'); return; }
  tip.style.left = `${Math.min(rect.width - 160, Math.max(8, ev.clientX - rect.left + 12))}px`;
  tip.style.top = `${Math.max(8, ev.clientY - rect.top - 32)}px`;
  if (hit.kind === 'node') {
    const n = NODES[hit.id];
    const tLabel = n.type === 'hole' ? '쥐구멍' : (n.type === 'black' ? '검은 칸' : '하얀 칸');
    tip.textContent = `#${n.id} (${tLabel} · ${QUAD_NAMES[n.q]})`;
  } else {
    const e = EDGES[hit.id];
    const qs = getClientEdgeQuadrants(hit.id);
    const qStr = qs.length > 1 ? `${qs.map(q => ['A','B','C','D'][q]).join('/')} 경계` : QUAD_NAMES[qs[0]];
    tip.textContent = `교차로 #${e.u}-#${e.v} (${qStr})${e.red ? ' [붉은 시작점]' : ''}`;
  }
  tip.classList.remove('hidden');
});
canvas.addEventListener('mouseleave', () => document.getElementById('boardTooltip').classList.add('hidden'));

canvas.addEventListener('click', ev => {
  if (!roomState?.game || !GRAPH) return;
  const { game, me } = roomState;
  const rect = canvas.getBoundingClientRect();
  const bx = ((ev.clientX - rect.left) / rect.width) * GRAPH.width;
  const by = ((ev.clientY - rect.top) / rect.height) * GRAPH.height;
  const hit = findHit(bx, by);
  if (!hit) return;

  if (game.phase === 'SETUP_CHEESE' && me.team === 'mouse' && hit.kind === 'node') {
    window.GameAudio?.play('place_cheese');
    socket.emit('game:action', { type: 'placeCheese', nodeId: hit.id });
  } else if (game.phase === 'SETUP_MICE' && me.team === 'mouse' && hit.kind === 'node') {
    window.GameAudio?.play('mouse_move');
    socket.emit('game:action', { type: 'placeMouseStart', nodeId: hit.id });
  } else if (game.phase === 'SETUP_CATS' && me.team === 'cat' && hit.kind === 'edge') {
    window.GameAudio?.play('click');
    socket.emit('game:action', { type: 'placeCatStart', edgeId: hit.id });
  } else if (game.phase === 'MOUSE_TURN' && me.team === 'mouse' && hit.kind === 'node') {
    window.GameAudio?.play(localUI.selectedMouseCard ? 'skill' : 'mouse_move');
    socket.emit('game:action', { type: 'stageMouseMove', mouseId: localUI.selectedMouseId, nodeId: hit.id, cardType: localUI.selectedMouseCard });
    localUI.selectedMouseCard = null;
  } else if (game.phase === 'CAT_TURN' && me.team === 'cat') {
    if (localUI.catMode === 'ability' && localUI.activeAbility) {
      const { catId, cardId } = localUI.activeAbility;
      if (['bronze_3', 'silver_2'].includes(cardId) && hit.kind === 'node') {
        socket.emit('game:action', { type: 'catAction', catId, ability: { cardId, nodeId: hit.id } });
        localUI.catMode = 'search'; localUI.activeAbility = null;
        return;
      }
      if (['bronze_1', 'bronze_5'].includes(cardId) && hit.kind === 'edge') {
        socket.emit('game:action', { type: 'catAction', catId, ability: { cardId, edgeId: hit.id } });
        localUI.catMode = 'search'; localUI.activeAbility = null;
        return;
      }
      showToast('하이라이트된 올바른 대상을 클릭하세요.');
      return;
    }
    if (localUI.catMode === 'search' && localUI.selectedCatId !== null && localUI.catMoveEdge !== null && hit.kind === 'node') {
      socket.emit('game:action', { type: 'catAction', catId: localUI.selectedCatId, edgeId: localUI.catMoveEdge, actionType: 'searchStep', targetNodes: [hit.id], isClone: localUI.controllingClone });
      return;
    }
    if (localUI.catMode === 'capture' && localUI.selectedCatId !== null && localUI.catMoveEdge !== null && hit.kind === 'node') {
      socket.emit('game:action', { type: 'catAction', catId: localUI.selectedCatId, edgeId: localUI.catMoveEdge, actionType: 'capture', targetNodes: [hit.id], isClone: localUI.controllingClone });
      localUI.selectedCatId = null; localUI.catMoveEdge = null; localUI.catMode = 'move'; localUI.controllingClone = false;
    } else if (hit.kind === 'edge') {
      if (game.cats[localUI.selectedCatId]?.searchingThisTurn) {
        showToast('이미 수색을 시작했습니다. 초록색 칸을 클릭해 수색을 이어가세요.');
        return;
      }
      if (localUI.selectedCatId === null) {
        const c = game.cats.find(x => (me.seatIndices || []).includes(x.id) && x.edgeId === hit.id && !x.actedThisTurn);
        if (c) { pickCat(c.id); return; }
        showToast('본인의 고양이 말만 조작할 수 있습니다!');
        return;
      }
      if (localUI.selectedCatId !== null) {
        const reachable = localUI.controllingClone ? getCloneReachableEdges(game) : getCatReachableEdges(game, localUI.selectedCatId);
        if (!reachable.includes(hit.id)) {
          showToast('하이라이트된 이동 범위 내의 교차로를 선택하세요.');
          return;
        }
        localUI.catMoveEdge = hit.id;
        renderAll();
      }
    }
  }
});

let lastGameOverJingleKey = null;
document.addEventListener('click', e => {
  const btn = e.target?.closest?.('button');
  if (btn && btn.id !== 'btnToggleAudio') {
    window.GameAudio?.play('click');
  }
}, true);

window.addEventListener('resize', resizeCanvas);
bootAssets();
