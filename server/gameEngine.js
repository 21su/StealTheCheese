const fs = require('fs');
const path = require('path');
const { createAIEngine } = require('./aiEngine');

const GRAPH = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../public/data/board_graph.json'), 'utf8')
);

const CAT_CARDS = {
  bronze: [
    { id: 'bronze_1', tier: 'bronze', name: '합류는 기본 소양', tag: '이동', desc: '이번 게임에서 한 번만 다른 고양이와 인접한 칸으로 이동할 수 있다. 그 턴 행동할 수 없다.', once: true, active: true },
    { id: 'bronze_2', tier: 'bronze', name: '증강된 힘', tag: '보조', desc: '다음 라운드에 실버 카드 대신 골드 카드를 뽑습니다.', passive: true },
    { id: 'bronze_3', tier: 'bronze', name: '쥐목에 방울 달기', tag: '정보', desc: '칸 1곳을 고른다. 다음 턴에 쥐가 그 칸을 지나면 즉시 알려야 한다.', active: true },
    { id: 'bronze_4', tier: 'bronze', name: '고양이는 외롭지 않아', tag: '수색', desc: '같은 구역에 다른 고양이가 없다면 수색 후 수색한 칸과 인접한 칸 하나를 추가로 수색할 수 있다.', passive: true },
    { id: 'bronze_5', tier: 'bronze', name: '니가 와', tag: '팀', desc: '이번 게임에서 한 번만 다른 고양이 한 마리를 자신과 인접한 칸으로 이동시킨다. 이 턴 행동할 수 없다.', once: true, active: true }
  ],
  silver: [
    { id: 'silver_1', tier: 'silver', name: '날쌘 걸음', tag: '이동', desc: '매 턴 한 칸 더 이동 가능하다. 추가 이동한 턴 포획할 수 없다.', passive: true },
    { id: 'silver_2', tier: 'silver', name: '넌 못 지나간다.', tag: '방해', desc: '칸 1곳을 고른다. 다음 라운드 동안 쥐는 그 칸을 지나갈 수 없다.', active: true },
    { id: 'silver_3', tier: 'silver', name: '양보단 질', tag: '보조', desc: '브론즈 카드를 1장 없애고, 골드 카드를 1장 뽑는다.', instant: true },
    { id: 'silver_4', tier: 'silver', name: '질보단 양', tag: '보조', desc: '남은 브론즈 카드 두 장을 획득한다.', instant: true },
    { id: 'silver_5', tier: 'silver', name: '실패는 두렵지않아', tag: '이동', desc: '단서 수색을 5번 실패했다면, 원하는 위치로 이동할 수 있다. 그 턴 행동할 수 없다.', passive: true }
  ],
  gold: [
    { id: 'gold_1', tier: 'gold', name: '라면 먹는 중', tag: '팀', desc: '이번 게임 동안 이동할 수 없는 대신 다른 고양이의 행동을 한 번씩 더 수행할 수 있다. 뽑은 능력도 사용 가능하다.', active: true },
    { id: 'gold_2', tier: 'gold', name: '제트 팩 장착!', tag: '팀', desc: '다른 고양이와 인접한 칸으로 이동할 수 있다. 인접한 아군을 함께 이동시킬 수 있다.', passive: true },
    { id: 'gold_3', tier: 'gold', name: '질보단 양 II', tag: '보조', desc: '남은 실버 카드 두 장을 획득한다.', instant: true },
    { id: 'gold_4', tier: 'gold', name: '금지된 인술', tag: '보조', desc: '분신을 하나 조종할 수 있다. 분신을 움직인 턴 수색과 포획은 한 고양이로만 가능하다.', active: true },
    { id: 'gold_5', tier: 'gold', name: '카피닌묘', tag: '보조', desc: '다른 고양이의 카드를 하나 고른다. 그 카드와 같은 효과로 취급한다.', active: true }
  ]
};

const MOUSE_CARDS = [
  { id: 'sprint', imgKey: 'mouse_card_sprint', name: '질주', desc: '이동 1회를 대신해 칸을 2번 연속 이동한다. 고양이가 선 교차점도 지나갈 수 있다. 치즈 칸에는 쓸 수 없다.' },
  { id: 'wall', imgKey: 'mouse_card_wall', name: '담 넘기', desc: '이동 1회를 대신해 같은 블록(점선으로 둘러싸인 구역) 안의 아무 칸으로 이동한다. 치즈 칸에는 쓸 수 없다.' },
  { id: 'hole', imgKey: 'mouse_card_hole', name: '쥐구멍 이동', desc: '쥐구멍 칸에서 이동 1회를 대신해, 맞은편 쥐구멍 칸으로 이동한다.' }
];

// Graph index
const NODES = {};
GRAPH.nodes.forEach(n => { NODES[n.id] = n; });
const EDGES = {};
const NODE_EDGES = {};
const NODE_ADJ = {};
Object.keys(NODES).forEach(id => { NODE_EDGES[id] = []; NODE_ADJ[id] = []; });
const roadMap = new Map();
GRAPH.edges.forEach(e => {
  EDGES[e.id] = e;
  const touchNodes = e.adjNodes || [e.u, e.v];
  touchNodes.forEach(nid => NODE_EDGES[nid].push(e.id));
  const a = Math.min(e.u, e.v), b = Math.max(e.u, e.v);
  const key = `${a}-${b}`;
  if (!roadMap.has(key)) roadMap.set(key, { u: e.u, v: e.v, edgeIds: [] });
  roadMap.get(key).edgeIds.push(e.id);
});
roadMap.forEach(({ u, v, edgeIds }) => {
  NODE_ADJ[u].push({ to: v, edgeIds });
  NODE_ADJ[v].push({ to: u, edgeIds });
});
const EDGE_ADJ = {};
GRAPH.edges.forEach(e => {
  const s = new Set();
  const touchNodes = e.adjNodes || [e.u, e.v];
  touchNodes.forEach(nid => {
    NODE_EDGES[nid].forEach(eid => { if (eid !== e.id) s.add(eid); });
  });
  if (e.partnerEdgeId !== undefined) s.add(e.partnerEdgeId);
  EDGE_ADJ[e.id] = Array.from(s);
});

const RED_EDGES = GRAPH.edges.filter(e => e.red).map(e => e.id);
const HOLES = [2, 9, 142, 149];
const QUAD_LETTERS = ['A', 'B', 'C', 'D'];
const OPPOSITE_HOLE = { 2: 142, 142: 2, 9: 149, 149: 9 };
const QUAD_START_BLACKS = {
  0: [1, 2, 3, 11, 12, 13],
  1: [8, 9, 10, 18, 19, 20],
  2: [131, 132, 133, 141, 142, 143],
  3: [138, 139, 140, 148, 149, 150]
};
const AI = createAIEngine({ GRAPH, NODES, EDGES, NODE_ADJ, EDGE_ADJ, RED_EDGES, QUAD_START_BLACKS });
const MOUSE_PERSONAS = ['rush', 'detour'];
const CAT_PERSONAS = ['bold_search', 'careful_search', 'bold_capture'];
const WALL_ADJ = GRAPH.wallAdj;

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

class GameEngine {
  constructor(seats, options = {}) {
    const bronzeDeck = shuffle(CAT_CARDS.bronze.map(c => ({ ...c })));
    const silverDeck = shuffle(CAT_CARDS.silver.map(c => ({ ...c })));
    const goldDeck = shuffle(CAT_CARDS.gold.map(c => ({ ...c })));

    this.state = {
      cheeseMode: 'three',
      showCatChecks: Boolean(options.showCatChecks),
      aiDifficulty: ['easy', 'normal', 'hard'].includes(options.aiDifficulty) ? options.aiDifficulty : 'normal',
      stolenQuadsThisRound: [],
      lastBellAlert: null,
      round: 1,
      turn: 1,
      roundStep: 1,
      phase: 'SETUP_CHEESE', // SETUP_CHEESE, SETUP_MICE, SETUP_CATS, MOUSE_TURN, CAT_TURN, DRAFT, GAME_OVER
      winner: null,
      winReason: '',
      decks: { bronze: bronzeDeck, silver: silverDeck, gold: goldDeck },
      cheeses: [],
      stolenTokens: [],
      cluesCurrent: [],
      cluesPast: [],
      catCheckedNodes: [],
      specialTrackMarks: {},
      bellNode: null,
      blockedNode: null,
      blockedNodeRound: 0,
      usedHolesThisRound: [],
      mice: [0, 1].map(i => ({
        id: i,
        name: seats.mice[i]?.name || (i === 0 ? '생쥐 A' : '생쥐 B'),
        isAI: Boolean(seats.mice[i]?.isAI),
        aiDifficulty: ['easy', 'normal', 'hard'].includes(seats.mice[i]?.aiDifficulty) ? seats.mice[i].aiDifficulty : 'normal',
        aiPersona: MOUSE_PERSONAS[Math.floor(Math.random() * MOUSE_PERSONAS.length)],
        img: `mouse_${i + 1}`,
        pos: null,
        hasCheese: false,
        delivered: false,
        stolenQuad: null,
        allowedStartQuad: null,
        movedThisTurn: false,
        readyThisTurn: false,
        autoReady: false,
        pendingPos: null,
        pendingCard: null,
        cards: { sprint: 2, wall: 1, hole: 1 },
        trail: [],
        log: []
      })),
      cats: [0, 1, 2].map(i => ({
        id: i,
        name: seats.cats[i]?.name || `고양이 ${i + 1}`,
        isAI: Boolean(seats.cats[i]?.isAI),
        aiDifficulty: ['easy', 'normal', 'hard'].includes(seats.cats[i]?.aiDifficulty) ? seats.cats[i].aiDifficulty : 'normal',
        aiPersona: CAT_PERSONAS[Math.floor(Math.random() * CAT_PERSONAS.length)],
        img: `cat_${i + 1}`,
        edgeId: null,
        cards: [bronzeDeck.pop()],
        usedOnce: {},
        actedThisTurn: false,
        extraTurns: 0,
        failedSearches: 0,
        sprintMode: false,
        usedExtraMoveThisTurn: false,
        searchingThisTurn: false,
        searchedNodes: [],
        lonelyBonusUsedThisTurn: false
      })),
      cloneCat: { active: false, ownerId: null, edgeId: null },
      setupMouseIdx: 0,
      setupCatIdx: 0,
      relocateAllowedQuads: null,
      draftOptions: [],
      draftPickedCats: [],
      draftTier: 'silver',
      lastActionPopup: null,
      publicLog: []
    };
    this.replayFrames = [];
    this.addLog('🎲 1라운드 시작! 생쥐 팀이 치즈 3개를 비밀리에 배치합니다.', 'system');
  }

  getMaxTurns() {
    const stolenCount = this.state.stolenQuadsThisRound ? this.state.stolenQuadsThisRound.length : 0;
    return Math.min(21, 15 + stolenCount * 3);
  }

  setActionPopup(text, tone = 'info') {
    this.state.lastActionPopup = { id: Date.now() + Math.random(), text, tone };
  }

  recordFrame(caption) {
    this.replayFrames.push({
      round: this.state.round,
      turn: this.state.turn,
      maxTurns: this.getMaxTurns(),
      phase: this.state.phase,
      caption,
      mice: this.state.mice.map(m => ({ id: m.id, name: m.name, img: m.img, pos: m.pos, hasCheese: m.hasCheese, delivered: m.delivered, trail: m.trail.slice() })),
      cats: this.state.cats.map(c => ({ id: c.id, name: c.name, img: c.img, edgeId: c.edgeId })),
      cloneCat: { active: this.state.cloneCat.active, edgeId: this.state.cloneCat.edgeId },
      cheeses: this.state.cheeses.map(c => ({ nodeId: c.nodeId, stolenBy: c.stolenBy })),
      cluesCurrent: this.state.cluesCurrent.slice(),
      cluesPast: this.state.cluesPast.slice(),
      bellNode: this.state.bellNode,
      blockedNode: (this.state.blockedNode && this.state.blockedNodeRound === this.state.round) ? this.state.blockedNode : null
    });
  }

  addLog(msg, tone = 'default') {
    this.state.publicLog.unshift({ turn: `${this.state.round}R-${this.state.turn}T`, msg, tone });
    if (this.state.publicLog.length > 60) this.state.publicLog.pop();
  }

  requiredCheeseCount() {
    return (this.state.cheeseMode === 'three' || this.state.round === 1) ? 3 : 2;
  }

  catHasCard(cat, cardId) {
    return cat.cards.some(c => c.id === cardId || c.copiedId === cardId);
  }

  getCatOccupiedEdges(excludeCatId = -1, excludeClone = false) {
    const s = new Set();
    this.state.cats.forEach(c => { if (c.id !== excludeCatId && c.edgeId !== null) s.add(c.edgeId); });
    if (!excludeClone && this.state.cloneCat.active && this.state.cloneCat.edgeId !== null) {
      s.add(this.state.cloneCat.edgeId);
    }
    return s;
  }

  getCatDisplayName(cat) {
    if (!cat) return '고양이';
    const base = `고양이 ${cat.id + 1}`;
    return (cat.name && cat.name !== base) ? `${base} (${cat.name})` : base;
  }

  getMouseDisplayName(m) {
    if (!m) return '생쥐';
    const base = m.id === 0 ? '생쥐 A' : '생쥐 B';
    return (m.name && m.name !== base) ? `${base} (${m.name})` : base;
  }

  getSprintMidNode(fromNode, toNode, blocked = null) {
    for (const { to: mid } of NODE_ADJ[fromNode] || []) {
      if (mid === blocked) continue;
      if ((NODE_ADJ[mid] || []).some(x => x.to === toNode)) return mid;
    }
    return null;
  }

  getEdgeQuadrants(edgeId) {
    const e = EDGES[edgeId];
    if (!e) return [0];
    const nids = e.adjNodes || [e.u, e.v];
    return Array.from(new Set(nids.map(nid => NODES[nid].q)));
  }

  getEdgeQuadrant(edgeId) {
    return this.getEdgeQuadrants(edgeId)[0];
  }

  catHasLonelyBonus(cat, overrideEdgeId = null) {
    const eid = overrideEdgeId !== null ? overrideEdgeId : cat?.edgeId;
    if (!this.catHasCard(cat, 'bronze_4') || eid === null || eid === undefined) return false;
    const myQs = new Set(this.getEdgeQuadrants(eid));
    return !this.state.cats.some(o =>
      o.id !== cat.id && o.edgeId !== null && this.getEdgeQuadrants(o.edgeId).some(q => myQs.has(q))
    );
  }

  getCatLonelyExtraNodes(cat, overrideEdgeId = null) {
    if (!cat || !this.catHasLonelyBonus(cat, overrideEdgeId) || cat.lonelyBonusUsedThisTurn || !cat.searchedNodes?.length) return [];
    const searchedSet = new Set(cat.searchedNodes);
    const out = new Set();
    for (const s of cat.searchedNodes) {
      for (const { to: adjN } of NODE_ADJ[s] || []) {
        if (!searchedSet.has(adjN)) out.add(adjN);
      }
    }
    return Array.from(out);
  }

  getCatAdjacentNodes(edgeId, extraRange = false) {
    const e = EDGES[edgeId];
    const base = new Set(e.adjNodes || [e.u, e.v]);
    if (extraRange) {
      Array.from(base).forEach(nid => NODE_ADJ[nid].forEach(({ to }) => base.add(to)));
    }
    return Array.from(base);
  }

  getMouseLegalMoves(mouseId, cardType = null) {
    const m = this.state.mice[mouseId];
    if (!m || m.delivered || m.pos === null) return [];
    const other = this.state.mice[1 - mouseId];
    const otherPos = other.delivered ? null : (other.pendingPos !== null ? other.pendingPos : other.pos);
    const catEdges = this.getCatOccupiedEdges();
    const blocked = (this.state.blockedNode && this.state.blockedNodeRound === this.state.round) ? this.state.blockedNode : null;
    const usedHoles = new Set(this.state.usedHolesThisRound);
    const out = new Set();

    if (!cardType) {
      NODE_ADJ[m.pos].forEach(({ to, edgeIds }) => {
        if (edgeIds.some(eid => catEdges.has(eid)) || to === otherPos || to === blocked) return;
        if (HOLES.includes(to) && usedHoles.has(to) && m.hasCheese) return;
        out.add(to);
      });
    } else if (cardType === 'sprint' && m.cards.sprint) {
      const cheeseNodes = new Set(this.state.cheeses.filter(c => c.stolenBy === null).map(c => c.nodeId));
      NODE_ADJ[m.pos].forEach(({ to: mid }) => {
        if (mid === blocked) return;
        NODE_ADJ[mid].forEach(({ to }) => {
          if (to === m.pos || to === otherPos || to === blocked || cheeseNodes.has(to)) return;
          if (HOLES.includes(to) && usedHoles.has(to) && m.hasCheese) return;
          out.add(to);
        });
      });
    } else if (cardType === 'wall' && m.cards.wall) {
      const cheeseNodes = new Set(this.state.cheeses.filter(c => c.stolenBy === null).map(c => c.nodeId));
      (WALL_ADJ[String(m.pos)] || []).forEach(to => {
        if (to === otherPos || to === blocked || cheeseNodes.has(to)) return;
        if (HOLES.includes(to) && usedHoles.has(to) && m.hasCheese) return;
        out.add(to);
      });
    } else if (cardType === 'hole' && m.cards.hole && HOLES.includes(m.pos)) {
      const opp = OPPOSITE_HOLE[m.pos];
      if (opp && opp !== otherPos && opp !== blocked && !(usedHoles.has(opp) && m.hasCheese)) {
        out.add(opp);
      }
    }
    return Array.from(out);
  }

  getEdgeDistance(startEdgeId, targetEdgeId, maxSteps = 3) {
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

  getCatBaseReachableEdges(catId, isClone = false) {
    const cat = isClone ? this.state.cloneCat : this.state.cats[catId];
    if (!cat || cat.edgeId === null) return [];
    if (!isClone && this.catHasCard(cat, 'gold_1')) return [cat.edgeId];
    const occupied = this.getCatOccupiedEdges(isClone ? -1 : catId, isClone);
    const maxSteps = (!isClone && this.catHasCard(cat, 'silver_1')) ? 3 : 2;
    const dist = { [cat.edgeId]: 0 };
    const q = [cat.edgeId];
    while (q.length) {
      const cur = q.shift();
      if (dist[cur] >= maxSteps) continue;
      for (const nxt of EDGE_ADJ[cur]) {
        if (dist[nxt] === undefined) {
          dist[nxt] = dist[cur] + 1;
          q.push(nxt);
        }
      }
    }
    const res = new Set(Object.keys(dist).map(Number).filter(eid => eid === cat.edgeId || !occupied.has(eid)));
    // 제트 팩 장착! (nerfed gold_2): 다른 고양이와 인접한 빈 교차로로도 이동 가능
    if (!isClone && this.catHasCard(cat, 'gold_2')) {
      this.state.cats.forEach(o => {
        if (o.id !== catId && o.edgeId !== null) {
          EDGE_ADJ[o.edgeId].forEach(eid => { if (!occupied.has(eid)) res.add(eid); });
        }
      });
    }
    return Array.from(res);
  }

  getCatReachableEdges(catId, isClone = false) {
    const cat = isClone ? this.state.cloneCat : this.state.cats[catId];
    if (!cat || cat.edgeId === null) return [];
    if (!isClone && this.catHasCard(cat, 'gold_1')) return [cat.edgeId];
    const occupied = this.getCatOccupiedEdges(isClone ? -1 : catId, isClone);
    if (!isClone && this.catHasCard(cat, 'silver_5') && cat.failedSearches >= 5) {
      return GRAPH.edges.map(e => e.id).filter(eid => eid === cat.edgeId || !occupied.has(eid));
    }
    return this.getCatBaseReachableEdges(catId, isClone);
  }

  // === ACTIONS ===
  placeCheese(nodeId) {
    if (this.state.phase !== 'SETUP_CHEESE') return { error: '치즈 배치 단계가 아닙니다.' };
    const n = NODES[nodeId];
    if (!n || n.type !== 'white') return { error: '치즈는 하얀 원형 칸에만 배치할 수 있습니다.' };
    const existing = this.state.cheeses.find(c => c.nodeId === nodeId);
    if (existing) {
      if (!existing.carriedOver) {
        this.state.cheeses = this.state.cheeses.filter(c => c.nodeId !== nodeId);
      }
      return { ok: true };
    }
    if (this.state.cheeses.some(c => c.quad === n.q)) return { error: '한 구역에는 치즈를 1개만 배치할 수 있습니다.' };
    if (this.state.relocateAllowedQuads && !this.state.relocateAllowedQuads.includes(n.q)) {
      return { error: '생쥐가 없고 기존 치즈도 없는 빈 구역에 배치하세요.' };
    }
    this.state.cheeses.push({ nodeId, quad: n.q, stolenBy: null, carriedOver: false });

    if (this.state.cheeses.length >= this.requiredCheeseCount()) {
      if (this.state.round === 1 || this.state.cheeseMode === 'three') {
        this.state.phase = 'SETUP_MICE';
        this.state.setupMouseIdx = 0;
        const usedQ = new Set(this.state.cheeses.map(c => c.quad));
        const startQ = [0, 1, 2, 3].find(q => !usedQ.has(q));
        this.state.mice.forEach(m => { m.allowedStartQuad = startQ; m.pos = null; });
      } else {
        this.startMouseTurn();
      }
    }
    return { ok: true };
  }

  placeMouseStart(nodeId) {
    if (this.state.phase !== 'SETUP_MICE') return { error: '생쥐 시작 위치 선택 단계가 아닙니다.' };
    const m = this.state.mice[this.state.setupMouseIdx];
    if (!QUAD_START_BLACKS[m.allowedStartQuad].includes(nodeId)) {
      return { error: '지정된 구역의 쥐구멍 앞 검은 칸 6곳 중 하나를 선택하세요.' };
    }
    if (this.state.mice[1 - m.id].pos === nodeId) {
      return { error: '두 생쥐는 같은 칸에서 시작할 수 없습니다.' };
    }
    m.pos = nodeId;
    m.trail = [nodeId];
    m.log.push(`0턴 시작: #${nodeId}`);

    if (this.state.setupMouseIdx === 0) {
      this.state.setupMouseIdx = 1;
    } else if (this.state.round === 1) {
      this.state.phase = 'SETUP_CATS';
      this.state.setupCatIdx = 0;
      this.addLog('🐭 생쥐 팀이 치즈 3개와 시작 위치를 비밀리에 확정했습니다.');
    } else if (this.state.cheeseMode === 'three') {
      this.addLog(`🐭 ${this.state.round}라운드(치즈 3개 모드): 생쥐 팀이 빈 구역 쥐구멍 앞에서 출발합니다!`);
      this.startMouseTurn();
    } else {
      this.state.stolenTokens = [];
      const occQ = new Set([this.state.mice[0].allowedStartQuad, this.state.mice[1].allowedStartQuad, ...this.state.cheeses.map(c => c.quad)]);
      this.state.relocateAllowedQuads = [0, 1, 2, 3].filter(q => !occQ.has(q));
      this.state.phase = 'SETUP_CHEESE';
      this.addLog(`🐭 ${this.state.round}라운드: 생쥐 팀이 새 시작 위치를 정하고 치즈를 배치합니다.`);
    }
    return { ok: true };
  }

  placeCatStart(edgeId) {
    if (this.state.phase !== 'SETUP_CATS') return { error: '고양이 초기 배치 단계가 아닙니다.' };
    if (!RED_EDGES.includes(edgeId)) return { error: '중앙의 붉은 교차로 4곳 중 하나를 선택하세요.' };
    if (this.state.cats.some(c => c.edgeId === edgeId)) return { error: '이미 다른 고양이가 배치된 교차로입니다.' };
    const cat = this.state.cats[this.state.setupCatIdx];
    cat.edgeId = edgeId;
    this.addLog(`🐱 ${cat.name} 배치 완료 (브론즈 증강: [${cat.cards[0].name}])`);
    if (this.state.setupCatIdx < 2) {
      this.state.setupCatIdx++;
    } else {
      this.startMouseTurn();
      this.recordFrame('🎲 1라운드 시작! 생쥐·고양이 초기 배치 완료');
    }
    return { ok: true };
  }

  startMouseTurn() {
    this.state.phase = 'MOUSE_TURN';
    this.state.mice.forEach(m => {
      m.movedThisTurn = m.delivered;
      m.readyThisTurn = m.delivered;
      m.pendingPos = null;
      m.pendingCard = null;
    });
  }

  tryAutoAdvanceMouseTurn() {
    if (this.state.phase !== 'MOUSE_TURN') return false;
    if (this.state.mice.every(m => m.delivered || (m.movedThisTurn && m.readyThisTurn))) {
      this.confirmMouseTurn();
      return true;
    }
    return false;
  }

  stageMouseMove(mouseId, nodeId, cardType = null) {
    if (this.state.phase !== 'MOUSE_TURN') return { error: '생쥐 팀 턴이 아닙니다.' };
    const m = this.state.mice[mouseId];
    if (!m || m.delivered) return { error: '이미 배달 완료한 생쥐입니다.' };
    const legal = this.getMouseLegalMoves(mouseId, cardType);
    if (!legal.includes(nodeId)) return { error: '이동할 수 없는 칸입니다.' };
    m.pendingPos = nodeId;
    m.pendingCard = cardType;
    m.movedThisTurn = true;
    m.readyThisTurn = Boolean(m.autoReady);
    this.tryAutoAdvanceMouseTurn();
    return { ok: true };
  }

  setMouseReady(mouseId, ready = true) {
    if (this.state.phase !== 'MOUSE_TURN') return { error: '생쥐 팀 턴이 아닙니다.' };
    const m = this.state.mice[mouseId];
    if (!m || m.delivered) return { error: '이미 배달 완료한 생쥐입니다.' };
    if (ready && !m.movedThisTurn) return { error: '먼저 이동할 칸을 선택하세요.' };
    m.readyThisTurn = Boolean(ready);
    this.tryAutoAdvanceMouseTurn();
    return { ok: true };
  }

  setMouseAutoReady(mouseId, autoReady = true) {
    const m = this.state.mice[mouseId];
    if (!m) return { error: '유효하지 않은 생쥐입니다.' };
    m.autoReady = Boolean(autoReady);
    if (this.state.phase === 'MOUSE_TURN' && !m.delivered && m.autoReady && m.movedThisTurn && !m.readyThisTurn) {
      m.readyThisTurn = true;
      this.tryAutoAdvanceMouseTurn();
    }
    return { ok: true };
  }

  confirmMouseTurn() {
    if (this.state.phase !== 'MOUSE_TURN') return { error: '생쥐 팀 턴이 아닙니다.' };
    if (this.state.mice.some(m => !m.delivered && (!m.movedThisTurn || !m.readyThisTurn))) {
      return { error: '모든 생쥐가 이동 선택 및 준비 완료를 해야 다음 단계로 넘어갑니다.' };
    }
    this.state.mice.forEach(m => {
      if (m.delivered || m.pendingPos === null) return;
      const prev = m.pos;
      m.pos = m.pendingPos;
      if (m.pendingCard === 'sprint') {
        const blocked = (this.state.blockedNode && this.state.blockedNodeRound === this.state.round) ? this.state.blockedNode : null;
        const mid = this.getSprintMidNode(prev, m.pos, blocked);
        if (mid !== null) m.trail.push(mid);
      }
      m.trail.push(m.pos);
      let cardNote = '';
      if (m.pendingCard) {
        m.cards[m.pendingCard] = Math.max(0, (m.cards[m.pendingCard] || 0) - 1);
        const cname = MOUSE_CARDS.find(c => c.id === m.pendingCard).name;
        cardNote = ` [${cname}]`;
        if (!this.state.specialTrackMarks[this.state.turn]) this.state.specialTrackMarks[this.state.turn] = [];
        this.state.specialTrackMarks[this.state.turn].push(m.id === 0 ? 'A' : 'B');
        const cmsg = `🎴 ${m.name}가 특수 카드를 사용했습니다! (카드 비공개)`;
        this.addLog(cmsg, 'mouse');
        this.setActionPopup(cmsg, 'mouse');
      }
      m.log.push(`${this.state.turn}턴: #${prev} → #${m.pos}${cardNote}`);

      if (this.state.bellNode && m.pos === this.state.bellNode) {
        this.state.lastBellAlert = { nodeId: m.pos, round: this.state.round, turn: this.state.turn, step: this.state.roundStep };
        const bmsg = `🔔 [쥐목에 방울 달기] 발동! 생쥐가 #${this.state.bellNode}번 칸을 지났습니다!`;
        this.addLog(bmsg, 'cat');
        this.setActionPopup(bmsg, 'cat');
      }

      const ch = this.state.cheeses.find(c => c.nodeId === m.pos && c.stolenBy === null);
      if (ch && !m.hasCheese) {
        ch.stolenBy = m.id;
        m.hasCheese = true;
        m.stolenQuad = ch.quad;
        this.state.stolenQuadsThisRound.push({ quad: ch.quad, turn: this.state.turn, step: this.state.roundStep });
        const newMax = this.getMaxTurns();
        const qLabel = QUAD_LETTERS[ch.quad] || '?';
        const msg = `🧀 ${qLabel} 구역 치즈가 도둑맞았습니다! (최대 ${newMax}턴으로 연장)`;
        this.addLog(msg, 'cheese');
        this.setActionPopup(msg, 'cheese');
      }

      if (m.hasCheese && HOLES.includes(m.pos) && !this.state.usedHolesThisRound.includes(m.pos)) {
        m.delivered = true;
        this.state.usedHolesThisRound.push(m.pos);
        const escMsg = `🕳️ ${m.name}가 #${m.pos}번 쥐구멍으로 탈출(배달 완료)!`;
        this.addLog(`${escMsg} (포획 면역)`, 'escape');
        this.setActionPopup(escMsg, 'escape');
      }
      m.pendingPos = null;
      m.pendingCard = null;
    });

    this.state.bellNode = null;
    this.recordFrame(`🐭 ${this.state.round}R ${this.state.turn}T 생쥐 팀 이동 완료 (${this.state.mice.map(m => `${m.name}:#${m.pos}`).join(', ')})`);
    if (this.state.mice.every(m => m.delivered)) {
      this.handleRoundClear();
    } else {
      this.startCatTurn();
    }
    return { ok: true };
  }

  startCatTurn() {
    this.state.phase = 'CAT_TURN';
    this.state.cats.forEach(c => {
      c.actedThisTurn = false;
      c.extraTurns = 0;
      c.sprintMode = false;
      c.usedExtraMoveThisTurn = false;
      c.searchingThisTurn = false;
      c.searchedNodes = [];
      c.lonelyBonusUsedThisTurn = false;
    });
  }

  catAction({ catId, edgeId, actionType, targetNodes = [], ability = null, isClone = false }) {
    if (this.state.phase !== 'CAT_TURN') return { error: '고양이 팀 턴이 아닙니다.' };
    const cat = this.state.cats[catId];
    if (!cat || cat.actedThisTurn) return { error: '이미 행동한 고양이입니다.' };

    // Active card abilities
    if (ability) {
      if (ability.cardId === 'bronze_3' && ability.nodeId) {
        this.state.bellNode = ability.nodeId;
        const m = `🔔 ${cat.name}가 [쥐목에 방울 달기] 카드를 사용했습니다!`;
        this.addLog(m, 'cat');
        this.setActionPopup(m, 'cat');
        return { ok: true };
      }
      if (ability.cardId === 'silver_2' && ability.nodeId) {
        this.state.blockedNode = ability.nodeId;
        this.state.blockedNodeRound = this.state.round;
        const m = `🚧 ${cat.name}가 [넌 못 지나간다.]로 #${ability.nodeId}번 칸을 봉쇄했습니다!`;
        this.addLog(m, 'cat');
        this.setActionPopup(m, 'cat');
        return { ok: true };
      }
      if (ability.cardId === 'bronze_1' && !cat.usedOnce.bronze_1) {
        const occ = this.getCatOccupiedEdges();
        const valid = this.state.cats.some(o => o.id !== catId && EDGE_ADJ[o.edgeId].includes(ability.edgeId)) && !occ.has(ability.edgeId);
        if (!valid) return { error: '다른 고양이 인접 빈 교차로를 선택하세요.' };
        cat.edgeId = ability.edgeId;
        cat.usedOnce.bronze_1 = true;
        const m = `⚡ ${cat.name}가 [합류는 기본 소양]으로 합류했습니다! (행동 불가)`;
        this.addLog(m, 'cat');
        this.setActionPopup(m, 'cat');
        this.finishCat(catId);
            return { ok: true };
      }
      if (ability.cardId === 'bronze_5' && !cat.usedOnce.bronze_5) {
        const target = this.state.cats.find(o => o.id !== catId && o.edgeId === ability.edgeId);
        if (!target) return { error: '소환할 다른 고양이를 선택하세요.' };
        const free = EDGE_ADJ[cat.edgeId].find(eid => !this.getCatOccupiedEdges().has(eid));
        if (free === undefined) return { error: '인접 빈 교차로가 없습니다.' };
        target.edgeId = free;
        cat.usedOnce.bronze_5 = true;
        const m = `📢 ${cat.name}가 [니가 와]로 ${target.name}을(를) 소환했습니다! (행동 불가)`;
        this.addLog(m, 'cat');
        this.setActionPopup(m, 'cat');
        this.finishCat(catId);
            return { ok: true };
      }
      if (ability.cardId === 'silver_1') {
        if (cat.searchingThisTurn) return { error: '이미 수색을 시작해 날쌘 걸음을 사용할 수 없습니다.' };
        cat.sprintMode = !cat.sprintMode;
        if (cat.sprintMode) {
          const m = `💨 ${cat.name}가 [날쌘 걸음] 카드를 활성화했습니다!`;
          this.addLog(m, 'cat');
          this.setActionPopup(m, 'cat');
        }
        return { ok: true };
      }
      if (ability.cardId === 'gold_4') {
        if (!this.state.cloneCat.active) {
          const free = EDGE_ADJ[cat.edgeId].find(eid => !this.getCatOccupiedEdges().has(eid)) ?? cat.edgeId;
          this.state.cloneCat = { active: true, ownerId: catId, edgeId: free };
          const m = `🥷 ${cat.name}가 [금지된 인술]로 분신 고양이를 소환했습니다!`;
          this.addLog(m, 'cat');
          this.setActionPopup(m, 'cat');
        }
        return { ok: true };
      }
      if (ability.cardId === 'gold_1') {
        const other = this.state.cats.find(o => o.id !== catId && o.actedThisTurn);
        if (!other) return { error: '행동을 마친 다른 고양이가 없습니다.' };
        other.actedThisTurn = false;
        const m = `🍜 ${cat.name}가 [라면 먹는 중]으로 ${other.name}에게 추가 행동을 부여했습니다!`;
        this.addLog(m, 'cat');
        this.setActionPopup(m, 'cat');
        this.finishCat(catId);
            return { ok: true };
      }
      if (ability.cardId === 'gold_5') {
        const otherCards = [];
        this.state.cats.forEach(o => { if (o.id !== catId) o.cards.forEach(c => otherCards.push(c)); });
        if (otherCards.length) {
          const copy = otherCards[0];
          const myCard = cat.cards.find(c => c.id === 'gold_5');
          if (myCard) {
            myCard.copiedId = copy.id;
            myCard.desc = `[복사됨: ${copy.name}] ${copy.desc}`;
            const m = `🎭 ${cat.name}가 [카피닌묘]로 [${copy.name}] 능력을 복사했습니다!`;
            this.addLog(m, 'cat');
            this.setActionPopup(m, 'cat');
          }
        }
        return { ok: true };
      }
    }

    // Move validation (if already mid-search, stay locked on current edge!)
    const actor = isClone ? this.state.cloneCat : cat;
    const prevEdge = actor.edgeId;
    let isSilver5Teleport = false;
    if (!cat.searchingThisTurn) {
      const legalEdges = this.getCatReachableEdges(catId, isClone);
      if (!legalEdges.includes(edgeId)) return { error: '이동할 수 없는 교차로입니다.' };
      if (!isClone && this.catHasCard(cat, 'silver_5') && cat.failedSearches >= 5) {
        const baseReach = this.getCatBaseReachableEdges(catId, false);
        if (!baseReach.includes(edgeId)) isSilver5Teleport = true;
      }
      actor.edgeId = edgeId;
    } else {
      edgeId = actor.edgeId;
    }

    if (!isClone && this.catHasCard(cat, 'gold_2') && prevEdge !== edgeId) {
      const adjAlly = this.state.cats.find(o => o.id !== catId && EDGE_ADJ[prevEdge].includes(o.edgeId));
      if (adjAlly) {
        const free = EDGE_ADJ[edgeId].find(eid => !this.getCatOccupiedEdges().has(eid));
        if (free !== undefined) {
          adjAlly.edgeId = free;
          this.addLog(`🚀 [제트 팩 장착!] ${cat.name}가 ${adjAlly.name}을(를) 함께 이동시켰습니다!`);
        }
      }
    }

    if (isSilver5Teleport) {
      const msg = `✨ ${cat.name}가 [실패는 두렵지않아]로 원하는 위치로 이동했습니다 (그 턴 행동 불가).`;
      this.addLog(msg, 'cat');
      this.setActionPopup(msg, 'cat');
      this.recordFrame(msg);
      this.finishCat(catId);
      return { ok: true };
    }

    const usedExtraMove = !isClone && this.catHasCard(cat, 'silver_1') && prevEdge !== edgeId && this.getEdgeDistance(prevEdge, edgeId, 3) > 2;
    if (usedExtraMove) {
      cat.usedExtraMoveThisTurn = true;
    }
    if (actionType === 'capture' && (usedExtraMove || cat.usedExtraMoveThisTurn)) {
      actor.edgeId = prevEdge;
      return { error: '날쌘 걸음으로 추가 이동(3칸)한 턴에는 포획할 수 없습니다. 단서 수색만 가능합니다.' };
    }

    const baseAdj = this.getCatAdjacentNodes(edgeId, false);
    const lonelyExtra = !isClone ? this.getCatLonelyExtraNodes(cat) : [];
    const allowedSearch = Array.from(new Set([...baseAdj, ...lonelyExtra]));
    const actorName = isClone ? '분신 고양이' : this.getCatDisplayName(cat);

    if (actionType === 'searchStep') {
      const nid = targetNodes[0];
      if (!allowedSearch.includes(nid)) return { error: '현재 고양이의 수색 범위 내 칸을 클릭하세요.' };
      if (cat.searchedNodes.includes(nid)) return { error: '이번 턴에 이미 수색한 칸입니다.' };
      const usedLonelyExtraNow = !baseAdj.includes(nid);
      if (usedLonelyExtraNow) {
        cat.lonelyBonusUsedThisTurn = true;
      }
      cat.searchingThisTurn = true;
      cat.searchedNodes.push(nid);

      const activeTrails = new Set();
      this.state.mice.forEach(m => { if (!m.delivered) m.trail.forEach(t => activeTrails.add(t)); });
      this.state.catCheckedNodes.push({ nodeId: nid, hit: activeTrails.has(nid), by: actorName, catId: isClone ? -1 : catId, round: this.state.round, turn: this.state.turn, step: this.state.roundStep });
      if (activeTrails.has(nid)) {
        if (!this.state.cluesCurrent.includes(nid) && this.state.cluesCurrent.length + this.state.cluesPast.length < 25) {
          this.state.cluesCurrent.push(nid);
        }
        const msg = `🐾 ${actorName} #${nid}번 칸 ${usedLonelyExtraNow ? '추가 ' : ''}수색 → 발자국 발견! (수색 즉시 종료)`;
        this.addLog(msg, 'found');
        this.setActionPopup(`🐾 #${nid}번 칸에서 흔적을 발견했습니다!`, 'found');
        this.recordFrame(msg);
        this.finishCat(catId);
      } else {
        const remainingBase = baseAdj.filter(x => !cat.searchedNodes.includes(x));
        const nextLonelyExtra = !isClone ? this.getCatLonelyExtraNodes(cat) : [];
        const hasMore = remainingBase.length > 0 || nextLonelyExtra.length > 0;
        this.addLog(`🔍 ${actorName} #${nid}번 칸 ${usedLonelyExtraNow ? '추가 ' : ''}수색 → 흔적 없음${remainingBase.length ? ` (남은 기본 ${remainingBase.length}곳)` : (nextLonelyExtra.length ? ' (외롭지 않아: 인접 1칸 추가 수색 가능)' : '')}`, 'miss');
        this.setActionPopup(`🔍 #${nid}번 칸에 흔적이 없습니다.`, 'miss');
        this.recordFrame(`🔍 ${actorName} #${nid}번 칸 수색 → 흔적 없음`);
        if (!hasMore) {
          if (!isClone) cat.failedSearches++;
          this.finishCat(catId);
        }
      }
    } else if (actionType === 'searchEnd') {
      if (!cat.searchingThisTurn) return { error: '진행 중인 수색이 없습니다.' };
      if (!isClone) cat.failedSearches++;
      this.addLog(`🔍 ${actorName} 수색 종료`);
      this.finishCat(catId);
    } else if (actionType === 'search') {
      // Used by AI: search adjacent nodes one by one, stopping immediately on first clue hit!
      const batchAllowed = new Set(baseAdj);
      if (!isClone && this.catHasLonelyBonus(cat, edgeId)) {
        baseAdj.forEach(s => (NODE_ADJ[s] || []).forEach(({ to }) => batchAllowed.add(to)));
      }
      const validTargets = targetNodes.filter(nid => batchAllowed.has(nid));
      if (!validTargets.length) return { error: '수색할 인접 칸을 1곳 이상 선택하세요.' };
      const activeTrails = new Set();
      this.state.mice.forEach(m => { if (!m.delivered) m.trail.forEach(t => activeTrails.add(t)); });
      let hitNode = null;
      const checked = [];
      for (const nid of validTargets) {
        checked.push(nid);
        this.state.catCheckedNodes.push({ nodeId: nid, hit: activeTrails.has(nid), by: actorName, catId: isClone ? -1 : catId, round: this.state.round, turn: this.state.turn, step: this.state.roundStep });
        if (activeTrails.has(nid)) {
          hitNode = nid;
          if (!this.state.cluesCurrent.includes(nid) && this.state.cluesCurrent.length + this.state.cluesPast.length < 25) {
            this.state.cluesCurrent.push(nid);
          }
          break;
        }
      }
      if (hitNode !== null) {
        this.addLog(`🐾 ${actorName} 수색(${checked.map(n=>'#'+n).join('→')}) → #${hitNode}번 칸 발자국 발견! (수색 종료)`, 'found');
        this.setActionPopup(`🐾 ${actorName}: #${hitNode}번 칸에서 흔적을 발견했습니다!`, 'found');
        this.recordFrame(`🐾 ${actorName} 수색 → #${hitNode}번 칸 발자국 발견!`);
      } else {
        if (!isClone) cat.failedSearches++;
        this.addLog(`🔍 ${actorName} 수색(${checked.map(n=>'#'+n).join(', ')}) → 흔적 없음`, 'miss');
        this.setActionPopup(`🔍 ${actorName}: 주변 구역에 흔적이 없습니다.`, 'miss');
        this.recordFrame(`🔍 ${actorName} 수색(${checked.map(n=>'#'+n).join(', ')}) → 흔적 없음`);
      }
      this.finishCat(catId);
    } else if (actionType === 'capture') {
      if (cat.searchingThisTurn) return { error: '이미 수색을 시작해 포획할 수 없습니다.' };
      
      const target = targetNodes[0];
      if (!baseAdj.includes(target)) return { error: '인접한 원형 칸 1곳을 선택하세요.' };
      const caught = this.state.mice.find(m => !m.delivered && m.pos === target);
      if (caught) {
        this.addLog(`💥 ${actorName}가 #${target}번 칸 포획 성공!! ${caught.name} 검거!`, 'found');
        this.setActionPopup(`💥 #${target}번 칸 포획 성공! ${caught.name} 검거!`, 'found');
        this.state.phase = 'GAME_OVER';
        this.state.winner = 'cat';
        this.state.winReason = `${actorName}가 #${target}번 칸에서 ${caught.name}를 포획했습니다!`;
        this.recordFrame(`💥 ${this.state.winReason}`);
        return { ok: true };
      }
      this.addLog(`❌ ${actorName}가 #${target}번 칸 포획 시도 → 실패!`, 'fail');
      this.setActionPopup(`❌ #${target}번 칸 포획 실패! 흔적이 없습니다.`, 'fail');
      this.recordFrame(`❌ ${actorName} #${target}번 칸 포획 실패`);
      this.finishCat(catId);
    } else {
      return { error: '올바른 행동을 선택하세요.' };
    }
    return { ok: true };
  }

  finishCat(catId) {
    const cat = this.state.cats[catId];
    if (cat.extraTurns > 0) {
      cat.extraTurns--;
      return;
    }
    cat.actedThisTurn = true;
    cat.sprintMode = false;
    cat.usedExtraMoveThisTurn = false;
    cat.searchingThisTurn = false;
    cat.searchedNodes = [];
    cat.lonelyBonusUsedThisTurn = false;
    if (this.state.cats.every(c => c.actedThisTurn)) {
      const maxTurns = this.getMaxTurns();
      if (this.state.turn >= maxTurns) {
        this.addLog(`⏰ ${maxTurns}턴 제한 시간 초과! 고양이 팀이 승리했습니다.`, 'fail');
        this.setActionPopup(`⏰ ${this.state.round}라운드 종료! ${maxTurns}턴 초과로 고양이 팀 승리!`, 'fail');
        this.state.phase = 'GAME_OVER';
        this.state.winner = 'cat';
        this.state.winReason = `${this.state.round}라운드 제한 시간(${maxTurns}턴) 초과로 고양이 팀이 승리했습니다!`;
        this.recordFrame(`⏰ ${this.state.winReason}`);
      } else {
        this.state.turn++;
        this.state.roundStep++;
        this.startMouseTurn();
      }
    }
  }

  handleRoundClear() {
    this.addLog(`🎉 ${this.state.round}라운드 클리어!! 생쥐 팀이 치즈 2개를 모두 배달했습니다!`, 'escape');
    this.setActionPopup(`🎉 ${this.state.round}라운드 종료! 생쥐 팀이 치즈 2개를 모두 배달했습니다!`, 'escape');
    if (this.state.round >= 3) {
      this.setActionPopup(`🏆 3라운드 종료! 생쥐 팀 최종 승리!`, 'escape');
      this.state.phase = 'GAME_OVER';
      this.state.winner = 'mouse';
      this.state.winReason = '생쥐 팀이 총 3라운드를 모두 완수하여 최종 승리했습니다!';
      this.recordFrame(`🏆 ${this.state.winReason}`);
      return;
    }
    this.state.phase = 'DRAFT';
    const hasBoost = this.state.cats.some(c => this.catHasCard(c, 'bronze_2'));
    this.state.draftTier = (this.state.round === 1 && !hasBoost) ? 'silver' : 'gold';
    const deck = this.state.decks[this.state.draftTier];
    this.state.draftOptions = [];
    this.state.draftPickedCats = [];
    for (let i = 0; i < 3 && deck.length; i++) this.state.draftOptions.push(deck.pop());
  }

  grantCatCard(cat, card) {
    if (card.id === 'silver_3') {
      // 양보단 질: 브론즈 카드 1장 제거 + 골드 카드 1장 획득 (즉시 소모)
      const bIdx = cat.cards.findIndex(c => c.tier === 'bronze');
      const removed = bIdx >= 0 ? cat.cards.splice(bIdx, 1)[0] : null;
      const gCard = this.state.decks.gold.length ? this.state.decks.gold.pop() : null;
      if (gCard) {
        const msg = `🌟 ${cat.name} [양보단 질] 발동! ${removed ? `브론즈 [${removed.name}] 제거 → ` : ''}골드 [${gCard.name}] 획득!`;
        this.addLog(msg, 'cat');
        this.setActionPopup(msg, 'cat');
        this.grantCatCard(cat, gCard);
      } else {
        const msg = `🌟 ${cat.name} [양보단 질] 발동! (남은 골드 카드가 없습니다)`;
        this.addLog(msg);
        this.setActionPopup(msg, 'info');
      }
      return;
    }
    if (card.id === 'silver_4') {
      // 질보단 양: 남은 브론즈 카드 최대 2장 획득 (즉시 소모)
      const gained = [];
      for (let i = 0; i < 2 && this.state.decks.bronze.length; i++) {
        const bc = this.state.decks.bronze.pop();
        gained.push(bc);
        cat.cards.push(bc);
      }
      const msg = gained.length
        ? `📦 ${cat.name} [질보단 양] 발동! 브론즈 [${gained.map(c => c.name).join(', ')}] 획득!`
        : `📦 ${cat.name} [질보단 양] 발동! (남은 브론즈 카드 없음)`;
      this.addLog(msg, 'cat');
      this.setActionPopup(msg, 'cat');
      return;
    }
    if (card.id === 'gold_3') {
      // 질보단 양 II: 남은 실버 카드 최대 2장 획득 (획득한 카드에 즉시 발동 카드가 있으면 연쇄 발동!)
      const gained = [];
      for (let i = 0; i < 2 && this.state.decks.silver.length; i++) {
        gained.push(this.state.decks.silver.pop());
      }
      const msg = gained.length
        ? `📦 ${cat.name} [질보단 양 II] 발동! 실버 [${gained.map(c => c.name).join(', ')}] 획득!`
        : `📦 ${cat.name} [질보단 양 II] 발동! (남은 실버 카드 없음)`;
      this.addLog(msg);
      this.setBanner(msg, 'cat');
      this.setActionPopup(msg, 'found');
      gained.forEach(sc => this.grantCatCard(cat, sc));
      return;
    }
    cat.cards.push(card);
  }

  selectDraftCard(cardIdx, catId) {
    if (this.state.phase !== 'DRAFT') return { error: '증강 선택 단계가 아닙니다.' };
    const card = this.state.draftOptions[cardIdx];
    const cat = this.state.cats[catId];
    if (!card || !cat) return { error: '유효하지 않은 선택입니다.' };
    if (this.state.draftPickedCats.includes(catId)) return { error: '이미 이번 라운드 증강을 선택한 고양이입니다.' };

    this.state.draftOptions.splice(cardIdx, 1);
    this.state.draftPickedCats.push(catId);
    const dmsg = `✨ ${cat.name}가 [${card.name}] 증강을 선택했습니다!`;
    this.addLog(`${dmsg} (${this.state.draftPickedCats.length}/3)`, 'cat');
    this.setActionPopup(dmsg, 'cat');
    this.grantCatCard(cat, card);

    // Wait until all 3 cats have picked 1 card each (or no cards remain)
    if (this.state.draftPickedCats.length < 3 && this.state.draftOptions.length > 0) {
      return { ok: true };
    }

    // Advance to next round
    this.state.round++;
    this.state.turn = 1;
    this.state.roundStep = 1;
    this.state.cluesPast = Array.from(new Set([...this.state.cluesPast, ...this.state.cluesCurrent]));
    this.state.cluesCurrent = [];
    // Keep catCheckedNodes across all rounds so full-game detection history is preserved
    this.state.specialTrackMarks = {};
    this.state.usedHolesThisRound = [];
    this.state.stolenQuadsThisRound = [];
    this.state.bellNode = null;
    // Reset all cats back to central red starting intersections each round
    const resetReds = shuffle(RED_EDGES);
    this.state.cats.forEach((c, idx) => {
      c.edgeId = resetReds[idx];
      c.searchingThisTurn = false;
      c.searchedNodes = [];
      c.lonelyBonusUsedThisTurn = false;
      c.sprintMode = false;
      c.usedExtraMoveThisTurn = false;
    });
    if (this.state.cloneCat.active) {
      this.state.cloneCat.edgeId = resetReds[3] ?? resetReds[0];
    }

    this.state.cheeses = this.state.cheeses.filter(c => c.stolenBy === null).map(c => ({ ...c, carriedOver: true }));
    this.state.mice.forEach(m => {
      m.allowedStartQuad = m.stolenQuad !== null ? m.stolenQuad : 0;
      m.pos = null;
      m.hasCheese = false;
      m.delivered = false;
      m.stolenQuad = null;
      m.trail = [];
      m.log.push(`--- ${this.state.round}라운드 시작 ---`);
    });
    if (this.state.cheeseMode === 'three') {
      this.state.stolenTokens = [];
      this.state.relocateAllowedQuads = null;
      this.state.phase = 'SETUP_CHEESE';
      this.addLog(`🔄 ${this.state.round}라운드(치즈 3개 모드) 시작! 남은 치즈 1개 유지 + 새 치즈 2개를 배치합니다.`);
    } else {
      this.state.phase = 'SETUP_MICE';
      this.state.setupMouseIdx = 0;
      this.addLog(`🔄 ${this.state.round}라운드 시작! 고양이들은 중앙 붉은 교차로로 복귀하며 이전 발자국은 유지됩니다.`);
    }
    return { ok: true };
  }

  // === STEP-BY-STEP AI (1 ATOMIC ACTION PER TICK) ===
  hasPendingAI() {
    if (this.state.phase === 'GAME_OVER') return false;
    const miceAllAI = this.state.mice.every(m => m.isAI);
    const catsAllAI = this.state.cats.every(c => c.isAI);
    if (this.state.phase === 'SETUP_CHEESE') return miceAllAI;
    if (this.state.phase === 'SETUP_MICE') return Boolean(this.state.mice[this.state.setupMouseIdx]?.isAI);
    if (this.state.phase === 'SETUP_CATS') return Boolean(this.state.cats[this.state.setupCatIdx]?.isAI);
    if (this.state.phase === 'MOUSE_TURN') {
      const anyAIUnmoved = this.state.mice.some(m => m.isAI && !m.delivered && (!m.movedThisTurn || !m.readyThisTurn));
      const allReady = this.state.mice.every(m => m.delivered || (m.movedThisTurn && m.readyThisTurn));
      return anyAIUnmoved || allReady;
    }
    if (this.state.phase === 'CAT_TURN') {
      const humansRemaining = this.state.cats.some(c => !c.isAI && !c.actedThisTurn);
      if (humansRemaining) return false;
      return this.state.cats.some(c => c.isAI && !c.actedThisTurn);
    }
    if (this.state.phase === 'DRAFT') {
      const humanWaiting = this.state.cats.some(c => !c.isAI && !this.state.draftPickedCats.includes(c.id));
      if (humanWaiting) return false;
      return this.state.cats.some(c => c.isAI && !this.state.draftPickedCats.includes(c.id)) && this.state.draftOptions.length > 0;
    }
    return false;
  }

  stepSingleAI() {
    if (!this.hasPendingAI()) return false;
    if (this.state.phase === 'SETUP_CHEESE') {
      const nid = AI.pickCheeseNode(this);
      if (nid === null) return false;
      this.placeCheese(nid);
      return true;
    }
    if (this.state.phase === 'SETUP_MICE') {
      const m = this.state.mice[this.state.setupMouseIdx];
      const nid = AI.pickMouseStart(this, m);
      if (nid === null) return false;
      this.placeMouseStart(nid);
      return true;
    }
    if (this.state.phase === 'SETUP_CATS') {
      const freeRed = RED_EDGES.filter(eid => !this.state.cats.some(c => c.edgeId === eid));
      this.placeCatStart(freeRed[Math.floor(Math.random() * freeRed.length)]);
      return true;
    }
    if (this.state.phase === 'MOUSE_TURN') {
      const aiMouse = this.state.mice.find(m => m.isAI && !m.delivered && (!m.movedThisTurn || !m.readyThisTurn));
      if (aiMouse) {
        const chosen = AI.chooseMouseMove(this, aiMouse);
        aiMouse.pendingPos = chosen.nodeId;
        aiMouse.pendingCard = chosen.cardType || null;
        aiMouse.movedThisTurn = true;
        aiMouse.readyThisTurn = true;
        this.tryAutoAdvanceMouseTurn();
        return true;
      }
      if (this.tryAutoAdvanceMouseTurn()) {
        return true;
      }
      return false;
    }
    if (this.state.phase === 'CAT_TURN') {
      const c = this.state.cats.find(x => x.isAI && !x.actedThisTurn);
      if (!c) return false;
      return AI.executeCatTurn(this, c);
    }
    if (this.state.phase === 'DRAFT') {
      const aiCat = this.state.cats.find(c => c.isAI && !this.state.draftPickedCats.includes(c.id));
      if (!aiCat || !this.state.draftOptions.length) return false;
      const pickIdx = AI.pickDraftIndex(this, aiCat);
      this.selectDraftCard(pickIdx, aiCat.id);
      return true;
    }
    return false;
  }

  // === SERVER-AUTHORITATIVE STATE FILTERING (CRITICAL FOR ANTI-CHEAT!) ===
  getFilteredState(viewerTeam) {
    const showSecrets = (viewerTeam === 'mouse' || this.state.phase === 'GAME_OVER');
    return {
      cheeseMode: this.state.cheeseMode,
      showCatChecks: this.state.showCatChecks,
      aiDifficulty: this.state.aiDifficulty,
      round: this.state.round,
      turn: this.state.turn,
      maxTurns: this.getMaxTurns(),
      phase: this.state.phase,
      winner: this.state.winner,
      winReason: this.state.winReason,
      stolenTokens: this.state.stolenTokens,
      cluesCurrent: this.state.cluesCurrent,
      cluesPast: this.state.cluesPast,
      catCheckedNodes: this.state.catCheckedNodes,
      replayFrames: this.state.phase === 'GAME_OVER' ? this.replayFrames : null,
      specialTrackMarks: this.state.specialTrackMarks,
      bellNode: this.state.bellNode,
      blockedNode: this.state.blockedNode,
      blockedNodeRound: this.state.blockedNodeRound,
      usedHolesThisRound: this.state.usedHolesThisRound,
      setupMouseIdx: this.state.setupMouseIdx,
      setupCatIdx: this.state.setupCatIdx,
      relocateAllowedQuads: showSecrets ? this.state.relocateAllowedQuads : null,
      draftOptions: (viewerTeam === 'cat' || this.state.phase === 'GAME_OVER') ? this.state.draftOptions : [],
      draftPickedCats: this.state.draftPickedCats,
      draftTier: this.state.draftTier,
      lastActionPopup: this.state.lastActionPopup,
      publicLog: this.state.publicLog,
      cats: this.state.cats,
      cloneCat: this.state.cloneCat,
      // STRICTLY FILTERED SECRET DATA:
      cheeses: showSecrets ? this.state.cheeses : [],
      mice: this.state.mice.map(m => showSecrets ? m : ({
        id: m.id,
        name: m.name,
        isAI: m.isAI,
        img: m.img,
        hasCheese: m.hasCheese,
        delivered: m.delivered,
        movedThisTurn: m.movedThisTurn,
        readyThisTurn: m.readyThisTurn,
        autoReady: showSecrets ? Boolean(m.autoReady) : false,
        usedCardCount: 4 - ((m.cards.sprint || 0) + (m.cards.wall || 0) + (m.cards.hole || 0)),
        totalCardCount: 4
        // pos, trail, log, pendingPos, cards (types) are COMPLETELY OMITTED for Cats!
      }))
    };
  }
}

module.exports = { GameEngine, CAT_CARDS, MOUSE_CARDS, GRAPH, NODES, EDGES, RED_EDGES, HOLES, QUAD_START_BLACKS };
