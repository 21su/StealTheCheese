/**
 * 치즈를 훔쳐라! — 전략 AI 엔진 (v26)
 * - 난이도: easy(쉬움) / normal(보통) / hard(어려움)
 * - 생쥐 성향(랜덤): rush(신속 돌파형) / detour(우회 교란형)
 * - 고양이 성향(랜덤): bold_search(과감한 탐색형) / careful_search(섬세한 탐색형) / bold_capture(과감한 포획형)
 */

const HOLES = [2, 9, 142, 149];
const QUAD_HOLE = { 0: 2, 1: 9, 2: 142, 3: 149 };

function buildAllPairsNodeDist(NODES, NODE_ADJ) {
  const distMap = {};
  const ids = Object.keys(NODES).map(Number);
  for (const s of ids) {
    const d = { [s]: 0 };
    const q = [s];
    while (q.length) {
      const cur = q.shift();
      for (const { to } of NODE_ADJ[cur] || []) {
        if (d[to] === undefined) {
          d[to] = d[cur] + 1;
          q.push(to);
        }
      }
    }
    distMap[s] = d;
  }
  return distMap;
}

function bfsDistAvoidCats(startNode, targetSet, NODE_ADJ, catEdges, blockedNode) {
  if (targetSet.has(startNode)) return 0;
  const dist = { [startNode]: 0 };
  const q = [startNode];
  while (q.length) {
    const cur = q.shift();
    if (dist[cur] >= 18) continue;
    for (const { to, edgeIds } of NODE_ADJ[cur] || []) {
      if (to === blockedNode) continue;
      if (edgeIds.some(eid => catEdges.has(eid))) continue;
      if (dist[to] === undefined) {
        dist[to] = dist[cur] + 1;
        if (targetSet.has(to)) return dist[to];
        q.push(to);
      }
    }
  }
  return 99;
}

function createAIEngine({ GRAPH, NODES, EDGES, NODE_ADJ, EDGE_ADJ, RED_EDGES, QUAD_START_BLACKS }) {
  const NODE_DIST = buildAllPairsNodeDist(NODES, NODE_ADJ);
  const ALL_NODE_IDS = Object.keys(NODES).map(Number);
  const CENTER_NODES = [65, 66, 75, 76, 85, 86];

  function minDistToCats(engine, nodeId) {
    let best = 99;
    for (const c of engine.state.cats) {
      if (c.edgeId === null) continue;
      const adj = engine.getCatAdjacentNodes(c.edgeId, false);
      for (const an of adj) {
        const d = NODE_DIST[nodeId]?.[an] ?? 99;
        if (d < best) best = d;
      }
    }
    if (engine.state.cloneCat?.active && engine.state.cloneCat.edgeId !== null) {
      const adj = engine.getCatAdjacentNodes(engine.state.cloneCat.edgeId, false);
      for (const an of adj) {
        const d = NODE_DIST[nodeId]?.[an] ?? 99;
        if (d < best) best = d;
      }
    }
    return best;
  }

  function minDistToCenter(nodeId) {
    let best = 99;
    for (const cn of CENTER_NODES) {
      const d = NODE_DIST[nodeId]?.[cn] ?? 99;
      if (d < best) best = d;
    }
    return best;
  }

  // ==================== 1. MOUSE SETUP AI ====================
  function pickCheeseNode(engine) {
    const diff = engine.state.aiDifficulty || 'normal';
    const availQ = engine.state.relocateAllowedQuads
      ? engine.state.relocateAllowedQuads.filter(q => !engine.state.cheeses.some(c => c.quad === q))
      : [0, 1, 2, 3].filter(q => !engine.state.cheeses.some(c => c.quad === q));
    if (!availQ.length) return null;

    // Pick a quadrant (shuffled)
    const targetQ = availQ[Math.floor(Math.random() * availQ.length)];
    const whites = GRAPH.nodes.filter(n => n.q === targetQ && n.type === 'white');
    if (!whites.length) return null;
    if (diff === 'easy') {
      return whites[Math.floor(Math.random() * whites.length)].id;
    }

    // Strategic placement: prefer white nodes with good escape routes (degree >= 3),
    // not right next to center red cat spawns, and reasonable distance to burrow
    const hole = QUAD_HOLE[targetQ];
    let bestScore = -1e9;
    let candidates = [];
    for (const n of whites) {
      const deg = (NODE_ADJ[n.id] || []).length;
      const dCenter = minDistToCenter(n.id);
      const dHole = NODE_DIST[n.id]?.[hole] ?? 8;
      // Sweet spot: far from cats at center (dCenter >= 4), moderate-close to burrow (dHole 2..5), high degree
      let score = deg * 4.5 + Math.min(dCenter, 7) * 3.0 - Math.abs(dHole - 3.5) * 2.2;
      score += Math.random() * (diff === 'hard' ? 1.8 : 4.0);
      candidates.push({ id: n.id, score });
      if (score > bestScore) bestScore = score;
    }
    candidates.sort((a, b) => b.score - a.score);
    return candidates[0].id;
  }

  function pickMouseStart(engine, mouse) {
    const diff = engine.state.aiDifficulty || 'normal';
    const otherPos = engine.state.mice[1 - mouse.id]?.pos;
    const opts = QUAD_START_BLACKS[mouse.allowedStartQuad].filter(nid => nid !== otherPos);
    if (!opts.length) return null;
    if (diff === 'easy') return opts[Math.floor(Math.random() * opts.length)];

    const unStolen = engine.state.cheeses.filter(c => c.stolenBy === null);
    let bestId = opts[0];
    let bestScore = -1e9;
    for (const nid of opts) {
      const deg = (NODE_ADJ[nid] || []).length;
      let minCheeseD = 12;
      for (const c of unStolen) {
        const d = NODE_DIST[nid]?.[c.nodeId] ?? 12;
        if (d < minCheeseD) minCheeseD = d;
      }
      const sepBonus = otherPos ? Math.min(NODE_DIST[nid]?.[otherPos] ?? 2, 4) * 1.5 : 0;
      const score = deg * 3.5 - minCheeseD * 1.8 + sepBonus + Math.random() * (diff === 'hard' ? 0.8 : 2.5);
      if (score > bestScore) {
        bestScore = score;
        bestId = nid;
      }
    }
    return bestId;
  }

  // ==================== 2. MOUSE TURN AI (ANTI-WALL + PERSONAS + CARDS) ====================
  function chooseMouseMove(engine, mouse) {
    const diff = engine.state.aiDifficulty || 'normal';
    const persona = mouse.aiPersona || 'rush'; // 'rush' | 'detour'
    const catEdges = engine.getCatOccupiedEdges();
    const blocked = (engine.state.blockedNode && engine.state.blockedNodeRound === engine.state.round)
      ? engine.state.blockedNode : null;
    const usedHoles = new Set(engine.state.usedHolesThisRound || []);
    const other = engine.state.mice[1 - mouse.id];

    // Determine target set for this mouse (cooperate with partner mouse so they split targets!)
    const targetSet = new Set();
    if (!mouse.hasCheese) {
      const availCheeses = engine.state.cheeses.filter(c => c.stolenBy === null);
      if (availCheeses.length > 1 && other && !other.delivered && !other.hasCheese && other.pos !== null) {
        // Assign distinct closest cheese per mouse in normal/hard
        availCheeses.sort((a, b) => (NODE_DIST[mouse.pos]?.[a.nodeId] ?? 20) - (NODE_DIST[mouse.pos]?.[b.nodeId] ?? 20));
        const otherClosest = availCheeses.reduce((best, c) =>
          (NODE_DIST[other.pos]?.[c.nodeId] ?? 20) < (NODE_DIST[other.pos]?.[best.nodeId] ?? 20) ? c : best, availCheeses[0]);
        if (mouse.id === 1 && availCheeses[0].nodeId === otherClosest.nodeId && availCheeses.length > 1) {
          targetSet.add(availCheeses[1].nodeId);
        } else {
          targetSet.add(availCheeses[0].nodeId);
        }
      } else {
        availCheeses.forEach(c => targetSet.add(c.nodeId));
      }
    } else {
      HOLES.filter(h => !usedHoles.has(h)).forEach(h => targetSet.add(h));
    }

    // Build all candidate actions: normal + special cards
    const actions = [];
    const normalMoves = engine.getMouseLegalMoves(mouse.id, null);
    normalMoves.forEach(nid => actions.push({ nodeId: nid, cardType: null }));

    const curCatDist = minDistToCats(engine, mouse.pos);
    const curAvoidDist = bfsDistAvoidCats(mouse.pos, targetSet, NODE_ADJ, catEdges, blocked);
    const allowCards = diff !== 'easy' || normalMoves.length === 0 || curCatDist <= 1;

    if (allowCards) {
      if (mouse.cards.sprint > 0) {
        engine.getMouseLegalMoves(mouse.id, 'sprint').forEach(nid => actions.push({ nodeId: nid, cardType: 'sprint' }));
      }
      if (mouse.cards.wall > 0) {
        engine.getMouseLegalMoves(mouse.id, 'wall').forEach(nid => actions.push({ nodeId: nid, cardType: 'wall' }));
      }
      if (mouse.cards.hole > 0) {
        engine.getMouseLegalMoves(mouse.id, 'hole').forEach(nid => actions.push({ nodeId: nid, cardType: 'hole' }));
      }
    }

    if (!actions.length) {
      return { nodeId: mouse.pos, cardType: null };
    }

    const recentTrail = new Set(mouse.trail.slice(-5));
    const fullTrail = new Set(mouse.trail);
    const isUrgent = engine.state.turn >= 11;

    let bestAction = actions[0];
    let bestScore = -1e9;

    for (const act of actions) {
      const nid = act.nodeId;
      let score = 0;

      // 1. Instant goal bonus (steal cheese or deliver to burrow!)
      if (!mouse.hasCheese && targetSet.has(nid)) score += 90;
      if (mouse.hasCheese && targetSet.has(nid)) score += 140;

      // 2. Progress toward goal avoiding cat-blocked roads (fixes running into walls!)
      const nextAvoidDist = bfsDistAvoidCats(nid, targetSet, NODE_ADJ, catEdges, blocked);
      const rawDist = Math.min(...Array.from(targetSet).map(t => NODE_DIST[nid]?.[t] ?? 20));
      const effDist = Math.min(nextAvoidDist, rawDist + 4);
      const progressWeight = persona === 'rush' || isUrgent ? 11.5 : 7.5;
      score -= effDist * progressWeight;

      // 3. Cat danger & escape safety
      const catDist = minDistToCats(engine, nid);
      if (catDist === 0) {
        // Standing right next to a cat's current intersection -> huge danger!
        score -= (diff === 'hard' ? 70 : diff === 'normal' ? 48 : 22);
      } else if (catDist === 1) {
        score -= (persona === 'detour' ? 28 : 18);
      } else if (catDist === 2) {
        score -= (persona === 'detour' ? 10 : 4);
      } else {
        score += Math.min(catDist, 5) * (persona === 'detour' ? 3.5 : 1.5);
      }

      // 4. Anti-wall / Anti-dead-end degree & 2-step lookahead (hard)
      const escapeNeighbors = (NODE_ADJ[nid] || []).filter(({ to, edgeIds }) =>
        to !== blocked && !edgeIds.some(eid => catEdges.has(eid))
      );
      if (escapeNeighbors.length <= 1 && !targetSet.has(nid)) {
        score -= 32; // Never trap yourself in a dead end!
      } else {
        score += Math.min(escapeNeighbors.length, 4) * 3.0;
      }

      if (diff === 'hard' && !targetSet.has(nid)) {
        // 2-step lookahead: check best safe continuation from nid
        let bestNext = -50;
        for (const { to: nxt2 } of escapeNeighbors) {
          const d2 = minDistToCats(engine, nxt2);
          const g2 = Math.min(...Array.from(targetSet).map(t => NODE_DIST[nxt2]?.[t] ?? 20));
          const val2 = Math.min(d2, 4) * 5 - g2 * 3;
          if (val2 > bestNext) bestNext = val2;
        }
        score += bestNext * 0.45;
      }

      // 5. Anti-backtracking / trail confusion
      if (recentTrail.has(nid)) score -= 22;
      else if (fullTrail.has(nid)) score -= 8;

      // Detour persona bonus: when cat is within 3 hops, prefer lateral/flanking nodes that break straight lines
      if (persona === 'detour' && curCatDist <= 3 && !recentTrail.has(nid) && catDist > curCatDist) {
        score += 12;
      }

      // 6. Card economy (don't waste special cards when normal move is safe & efficient)
      if (act.cardType) {
        const cardCost = diff === 'hard' ? 13 : 16;
        score -= cardCost;
        // Bonus if card breaks out of danger (curCatDist <= 1) or bypasses a cat-blocked road
        if (curCatDist <= 1 && catDist >= 2) score += 26;
        if (curAvoidDist >= 90 && nextAvoidDist < 20) score += 30;
        if (act.cardType === 'hole' && mouse.hasCheese && catDist >= 2) score += 18;
        if (act.cardType === 'sprint' && persona === 'rush' && effDist <= curAvoidDist - 2) score += 9;
      }

      // Controlled randomness by difficulty
      const noise = diff === 'easy' ? 16 : diff === 'normal' ? 4.5 : 1.2;
      score += Math.random() * noise;

      if (score > bestScore) {
        bestScore = score;
        bestAction = act;
      }
    }

    return bestAction;
  }

  // ==================== 3. CAT BELIEF MAP (FAIR PUBLIC-INFO DEDUCTION) ====================
  function computeCatBelief(engine) {
    const state = engine.state;
    const belief = {};
    for (const nid of ALL_NODE_IDS) belief[nid] = 1.0;

    // 1. Reduce weight on nodes already checked with hit=false in this round
    const curRoundChecks = (state.catCheckedNodes || []).filter(c => (c.round || 1) === state.round);
    for (const chk of curRoundChecks) {
      if (!chk.hit) {
        const age = Math.max(0, state.turn - (chk.turn || state.turn));
        // Freshly checked empty node is very unlikely to have a mouse right now
        belief[chk.nodeId] *= age === 0 ? 0.05 : age === 1 ? 0.18 : 0.45;
      }
    }

    // 2. Card usage expands uncertainty radius slightly (+1 hop on recent turns)
    const recentCardUsed = Boolean(
      (state.specialTrackMarks?.[state.turn]?.length) ||
      (state.specialTrackMarks?.[state.turn - 1]?.length)
    );
    const radiusBoost = recentCardUsed ? 1 : 0;

    // 3. Discovered footprints in current round (strongest clue!)
    const hitChecks = curRoundChecks.filter(c => c.hit);
    const clues = state.cluesCurrent || [];
    if (clues.length > 0) {
      // Prioritize most recently discovered footprint
      const recentHits = hitChecks.slice(-3);
      const clueTargets = recentHits.length
        ? recentHits.map(h => ({ nodeId: h.nodeId, age: Math.max(0, state.turn - (h.turn || state.turn)) }))
        : clues.slice(-3).map(nid => ({ nodeId: nid, age: 1 }));

      for (const { nodeId: clueNode, age } of clueTargets) {
        const expectedDist = Math.min(5, Math.max(1, age + 1 + radiusBoost));
        for (const nid of ALL_NODE_IDS) {
          const d = NODE_DIST[clueNode]?.[nid] ?? 99;
          if (d === expectedDist) belief[nid] += 18;
          else if (Math.abs(d - expectedDist) === 1 && d >= 1) belief[nid] += 11;
          else if (d <= expectedDist + 1 && d >= 1) belief[nid] += 5;
        }
      }
    }

    // 4. Publicly announced stolen cheese quadrants -> mouse is heading from that quadrant to an available burrow!
    const availHoles = HOLES.filter(h => !(state.usedHolesThisRound || []).includes(h));
    const stolenQuads = state.stolenQuadsThisRound || [];
    for (const sq of stolenQuads) {
      const quadHole = QUAD_HOLE[sq.quad];
      const age = Math.max(0, state.turn - (sq.turn || state.turn));
      for (const nid of ALL_NODE_IDS) {
        if (NODES[nid].q === sq.quad) {
          belief[nid] += age <= 2 ? 7 : 3.5;
        }
        // Boost choke points near available burrows (especially the stolen quadrant's burrow)
        for (const h of availHoles) {
          const dh = NODE_DIST[nid]?.[h] ?? 99;
          if (dh <= 3) {
            const mult = h === quadHole ? 1.6 : 1.0;
            belief[nid] += (4 - dh) * 3.8 * mult;
          }
        }
      }
    }

    // 5. Bell alert node (if triggered recently)
    if (state.lastBellAlert && state.lastBellAlert.round === state.round) {
      const age = Math.max(0, state.turn - state.lastBellAlert.turn);
      if (age <= 2) {
        const bn = state.lastBellAlert.nodeId;
        for (const nid of ALL_NODE_IDS) {
          const d = NODE_DIST[bn]?.[nid] ?? 99;
          if (d === age + 1) belief[nid] += 22;
          else if (d <= age + 2) belief[nid] += 10;
        }
      }
    }

    // Exclude already-used burrows
    for (const uh of state.usedHolesThisRound || []) {
      belief[uh] = 0.01;
    }

    return belief;
  }

  // ==================== 4. CAT TURN AI (SPREAD + DEDUCTION + AUGMENTS + PERSONAS) ====================
  function tryUseCatAugment(engine, cat, belief) {
    const diff = engine.state.aiDifficulty || 'normal';
    if (diff === 'easy') return false;

    const state = engine.state;
    const availHoles = HOLES.filter(h => !(state.usedHolesThisRound || []).includes(h));

    // Find hottest belief node overall
    let hotNode = ALL_NODE_IDS[0];
    let hotVal = -1;
    for (const nid of ALL_NODE_IDS) {
      if (belief[nid] > hotVal) { hotVal = belief[nid]; hotNode = nid; }
    }

    // 1) gold_4 (금지된 인술): spawn clone if inactive
    if (engine.catHasCard(cat, 'gold_4') && !state.cloneCat.active) {
      const occ = engine.getCatOccupiedEdges();
      const freeRed = RED_EDGES.find(eid => !occ.has(eid));
      if (freeRed !== undefined) {
        engine.catAction({ catId: cat.id, ability: { cardId: 'gold_4', edgeId: freeRed } });
        return false; // Cat can still act this turn after spawning clone
      }
    }

    // 2) bronze_3 (쥐목에 방울 달기): place bell on high-belief or burrow-choke node
    if (engine.catHasCard(cat, 'bronze_3') && !state.bellNode) {
      let targetBell = hotNode;
      if (hotVal < 8 && availHoles.length) {
        const h = availHoles[Math.floor(Math.random() * availHoles.length)];
        const nbrs = (NODE_ADJ[h] || []).map(x => x.to);
        if (nbrs.length) targetBell = nbrs[0];
      }
      engine.catAction({ catId: cat.id, ability: { cardId: 'bronze_3', nodeId: targetBell } });
      return false; // Cat still moves/searches after placing bell
    }

    // 3) silver_2 (넌 못 지나간다.): block key choke point near burrow once cheese is stolen or hot clue found
    if (engine.catHasCard(cat, 'silver_2') && (!state.blockedNode || state.blockedNodeRound !== state.round)) {
      if ((state.stolenQuadsThisRound || []).length > 0 || hotVal >= 12) {
        let blockTarget = hotNode;
        if (availHoles.length) {
          // Pick a node 1 step from the hottest available burrow
          let bestH = availHoles[0], bestHS = -1;
          for (const h of availHoles) {
            const nbrs = (NODE_ADJ[h] || []).map(x => x.to);
            const s = Math.max(...nbrs.map(n => belief[n] || 0));
            if (s > bestHS) { bestHS = s; bestH = h; }
          }
          const nbrs = (NODE_ADJ[bestH] || []).map(x => x.to);
          if (nbrs.length) {
            nbrs.sort((a, b) => (belief[b] || 0) - (belief[a] || 0));
            blockTarget = nbrs[0];
          }
        }
        engine.catAction({ catId: cat.id, ability: { cardId: 'silver_2', nodeId: blockTarget } });
        return false;
      }
    }

    // 4) bronze_1 (합류는 기본 소양): rally to ally near hot clue if far away (consumes turn)
    if (engine.catHasCard(cat, 'bronze_1') && !cat.usedOnce.bronze_1 && hotVal >= 16) {
      const myAdj = engine.getCatAdjacentNodes(cat.edgeId, false);
      const myDist = Math.min(...myAdj.map(n => NODE_DIST[n]?.[hotNode] ?? 99));
      if (myDist >= 4) {
        const occ = engine.getCatOccupiedEdges();
        let bestAllyEdge = null;
        let bestAllyDist = myDist - 2;
        for (const o of state.cats) {
          if (o.id === cat.id || o.edgeId === null) continue;
          for (const eid of EDGE_ADJ[o.edgeId] || []) {
            if (occ.has(eid)) continue;
            const oAdj = engine.getCatAdjacentNodes(eid, false);
            const d = Math.min(...oAdj.map(n => NODE_DIST[n]?.[hotNode] ?? 99));
            if (d < bestAllyDist) { bestAllyDist = d; bestAllyEdge = eid; }
          }
        }
        if (bestAllyEdge !== null) {
          const r = engine.catAction({ catId: cat.id, ability: { cardId: 'bronze_1', edgeId: bestAllyEdge } });
          if (r.ok) return true; // Turn finished
        }
      }
    }

    // 5) bronze_5 (니가 와): summon distant ally when this cat is right next to a hot clue (consumes turn)
    if (engine.catHasCard(cat, 'bronze_5') && !cat.usedOnce.bronze_5 && hotVal >= 18) {
      const myAdj = engine.getCatAdjacentNodes(cat.edgeId, false);
      const myDist = Math.min(...myAdj.map(n => NODE_DIST[n]?.[hotNode] ?? 99));
      if (myDist <= 2) {
        let farthestAlly = null, maxD = 3;
        for (const o of state.cats) {
          if (o.id === cat.id || o.edgeId === null) continue;
          const oAdj = engine.getCatAdjacentNodes(o.edgeId, false);
          const d = Math.min(...oAdj.map(n => NODE_DIST[n]?.[hotNode] ?? 99));
          if (d > maxD) { maxD = d; farthestAlly = o; }
        }
        if (farthestAlly) {
          const r = engine.catAction({ catId: cat.id, ability: { cardId: 'bronze_5', targetCatId: farthestAlly.id } });
          if (r.ok) return true; // Turn finished
        }
      }
    }

    return false;
  }

  function executeCatTurn(engine, cat) {
    const diff = engine.state.aiDifficulty || 'normal';
    const persona = cat.aiPersona || 'bold_search'; // 'bold_search' | 'careful_search' | 'bold_capture'
    const state = engine.state;
    const belief = computeCatBelief(engine);

    // Try strategic augment first
    if (tryUseCatAugment(engine, cat, belief)) return true;

    const reach = engine.getCatReachableEdges(cat.id, false);
    if (!reach.length) return false;

    const checkedEmptySet = new Set(
      (state.catCheckedNodes || [])
        .filter(c => (c.round || 1) === state.round && !c.hit)
        .map(c => c.nodeId)
    );

    // Find hottest belief node for chasing
    let hotNode = ALL_NODE_IDS[0];
    let hotVal = -1;
    for (const nid of ALL_NODE_IDS) {
      if (belief[nid] > hotVal) { hotVal = belief[nid]; hotNode = nid; }
    }

    // Assign each cat a preferred quadrant to spread out fast in early game (avoid clumping!)
    const preferredQuad = (cat.id + (state.round - 1)) % 4;
    const otherCats = state.cats.filter(o => o.id !== cat.id && o.edgeId !== null);

    let bestEdge = reach[0];
    let bestScore = -1e9;

    for (const eid of reach) {
      const adj = engine.getCatAdjacentNodes(eid, false);
      const q = engine.getEdgeQuadrant(eid);
      let score = 0;

      // 1. Belief score of adjacent nodes (highest value = best capture/search spot)
      let maxAdjBelief = 0;
      let sumAdjBelief = 0;
      let unsearchedCount = 0;
      for (const nid of adj) {
        const b = belief[nid] || 0;
        sumAdjBelief += b;
        if (b > maxAdjBelief) maxAdjBelief = b;
        if (!checkedEmptySet.has(nid)) unsearchedCount++;
      }
      score += sumAdjBelief * (persona === 'careful_search' ? 2.4 : 2.0);
      score += maxAdjBelief * (persona === 'bold_capture' ? 2.5 : 1.0);
      score += unsearchedCount * (persona === 'careful_search' ? 6.5 : 3.5);

      // 2. Chase distance toward hottest belief node (when clues/stolen cheese exist)
      if (hotVal > 2.5) {
        const distToHot = Math.min(...adj.map(n => NODE_DIST[n]?.[hotNode] ?? 20));
        score -= distToHot * (persona === 'bold_search' ? 4.8 : 3.6);
      } else {
        // Early game (no clues yet): spread out rapidly into 4 directions!
        const distFromCenter = Math.max(...adj.map(n => minDistToCenter(n)));
        score += distFromCenter * (persona === 'bold_search' ? 4.5 : 3.0);
        if (q === preferredQuad) score += 9.0;
      }

      // 3. Anti-clumping with teammate cats (unless converging on a very hot clue!)
      const isConverging = hotVal >= 16;
      for (const oc of otherCats) {
        const ocPos = EDGES[oc.edgeId];
        const ePos = EDGES[eid];
        if (ocPos && ePos) {
          const pxDist = Math.hypot(ocPos.x - ePos.x, ocPos.y - ePos.y);
          if (!isConverging && pxDist < 170) {
            score -= (170 - pxDist) * 0.08;
          }
          // Penalty for bronze_4 (고양이는 외롭지 않아) when sharing any quadrant (including boundary edges)
          if (engine.catHasCard(cat, 'bronze_4')) {
            const myQs = new Set(engine.getEdgeQuadrants(eid));
            if (engine.getEdgeQuadrants(oc.edgeId).some(oq => myQs.has(oq))) {
              score -= 6;
            }
          }
        }
      }

      // 4. Slight penalty for staying in place if no hot clue adjacent
      if (eid === cat.edgeId && maxAdjBelief < 10) score -= 5;

      // Difficulty noise
      const noise = diff === 'easy' ? 18 : diff === 'normal' ? 4.0 : 0.8;
      score += Math.random() * noise;

      if (score > bestScore) {
        bestScore = score;
        bestEdge = eid;
      }
    }

    // Check if 3-step extra move (silver_1) was used -> cannot capture this turn
    const usedExtraMove = engine.catHasCard(cat, 'silver_1') &&
      bestEdge !== cat.edgeId &&
      engine.getEdgeDistance(cat.edgeId, bestEdge, 3) > 2;

    // Decide Capture vs Search!
    const adjBest = engine.getCatAdjacentNodes(bestEdge, false);
    adjBest.sort((a, b) => (belief[b] || 0) - (belief[a] || 0));
    const topNode = adjBest[0];
    const topBelief = belief[topNode] || 0;

    // Thresholds tuned by persona & difficulty (remember: 1 capture = instant win!)
    let capThreshold = persona === 'bold_capture' ? 15 : persona === 'bold_search' ? 21 : 26;
    if (diff === 'easy') capThreshold += 10;
    else if (diff === 'hard') capThreshold -= 3;

    // Also boost capture desire when near an available burrow with a stolen cheese
    const nearBurrowHot = HOLES.includes(topNode) &&
      !(state.usedHolesThisRound || []).includes(topNode) &&
      (state.stolenQuadsThisRound || []).length > 0 &&
      topBelief >= 12;

    if (!usedExtraMove && (topBelief >= capThreshold || nearBurrowHot)) {
      const res = engine.catAction({ catId: cat.id, edgeId: bestEdge, actionType: 'capture', targetNodes: [topNode] });
      if (res.ok) return true;
    }

    // Otherwise execute smart search (ordered by highest belief first!)
    const searchTargets = adjBest.slice();
    // If bronze_4 (고양이는 외롭지 않아) applies at target edge, append 1 best extra adjacent node!
    if (engine.catHasLonelyBonus(cat, bestEdge)) {
      const baseSet = new Set(searchTargets);
      const extraPool = [];
      for (const s of searchTargets) {
        for (const { to } of NODE_ADJ[s] || []) {
          if (!baseSet.has(to) && !checkedEmptySet.has(to)) {
            extraPool.push(to);
          }
        }
      }
      if (extraPool.length) {
        extraPool.sort((a, b) => (belief[b] || 0) - (belief[a] || 0));
        searchTargets.push(extraPool[0]);
      }
    }

    engine.catAction({ catId: cat.id, edgeId: bestEdge, actionType: 'search', targetNodes: searchTargets });
    return true;
  }

  // ==================== 5. CAT DRAFT AI ====================
  function pickDraftIndex(engine, cat) {
    const opts = engine.state.draftOptions || [];
    if (!opts.length) return 0;
    const diff = engine.state.aiDifficulty || 'normal';
    if (diff === 'easy') return Math.floor(Math.random() * opts.length);

    const persona = cat.aiPersona || 'bold_search';
    const cardWeights = {
      silver_1: persona === 'bold_search' ? 10 : 8, // 날쌘 걸음
      silver_2: persona === 'bold_capture' ? 10 : 8, // 넌 못 지나간다.
      silver_3: 9,  // 양보단 질
      silver_4: 7,  // 질보단 양
      silver_5: 6,  // 실패는 두렵지않아
      gold_1: 8,    // 라면 먹는 중
      gold_2: 10,   // 제트 팩 장착!
      gold_3: 7,    // 질보단 양 II
      gold_4: 10,   // 금지된 인술
      gold_5: 8,    // 카피닌묘
    };

    let bestIdx = 0, bestS = -1e9;
    opts.forEach((c, idx) => {
      const s = (cardWeights[c.id] || 6) + Math.random() * (diff === 'hard' ? 1.5 : 3.5);
      if (s > bestS) { bestS = s; bestIdx = idx; }
    });
    return bestIdx;
  }

  return {
    pickCheeseNode,
    pickMouseStart,
    chooseMouseMove,
    executeCatTurn,
    pickDraftIndex,
  };
}

module.exports = { createAIEngine };
