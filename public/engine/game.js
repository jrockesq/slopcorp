/**
 * SLOPCORP Pure Acquisition Game Engine
 * 100% pure JavaScript ES module — ZERO DOM, window, or browser dependencies.
 * Designed to run identically in the browser client and inside a Cloudflare Durable Object.
 */

import {
  COMPANIES,
  COMPANY_MAP,
  REGULATORY_CAPTURE_HEADLINES,
  getSharePrice,
} from '../data/theme.js';

export const COLS = 12;
export const ROWS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'];
export const MAX_SHARES = 25;
export const HAND_SIZE = 6;
export const STARTING_CASH = 6000;
export const CAPTURE_SIZE = 11;
export const END_GAME_SIZE = 41;
export const MAX_BUYS_PER_TURN = 3;

export const PHASES = {
  PLACE_TILE: 'PLACE_TILE',
  CHOOSE_FOUNDER: 'CHOOSE_FOUNDER',
  CHOOSE_MERGER_SURVIVOR: 'CHOOSE_MERGER_SURVIVOR',
  CHOOSE_NEXT_DEFUNCT: 'CHOOSE_NEXT_DEFUNCT',
  RESOLVE_MERGER_STOCK: 'RESOLVE_MERGER_STOCK',
  BUY_STOCK: 'BUY_STOCK',
  GAME_OVER: 'GAME_OVER',
};

export function tileId(col, rowIndex) {
  return `${col}${ROWS[rowIndex]}`;
}

export function parseTileId(id) {
  const match = /^(\d{1,2})([A-I])$/.exec(String(id).trim().toUpperCase());
  if (!match) return null;
  const col = Number(match[1]);
  const rowIndex = ROWS.indexOf(match[2]);
  if (col < 1 || col > COLS || rowIndex < 0) return null;
  return { col, rowIndex, row: match[2], id: `${col}${match[2]}` };
}

export function sortTileIds(ids) {
  return [...ids].sort((a, b) => {
    const pa = parseTileId(a);
    const pb = parseTileId(b);
    if (!pa || !pb) return String(a).localeCompare(String(b));
    if (pa.col !== pb.col) return pa.col - pb.col;
    return pa.rowIndex - pb.rowIndex;
  });
}

export function getNeighbors(id) {
  const parsed = parseTileId(id);
  if (!parsed) return [];
  const { col, rowIndex } = parsed;
  const out = [];
  if (col > 1) out.push(tileId(col - 1, rowIndex));
  if (col < COLS) out.push(tileId(col + 1, rowIndex));
  if (rowIndex > 0) out.push(tileId(col, rowIndex - 1));
  if (rowIndex < ROWS.length - 1) out.push(tileId(col, rowIndex + 1));
  return out;
}

export function roundUp100(amount) {
  return Math.ceil(amount / 100) * 100;
}

function createMulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleArray(arr, rng) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function createAllTiles() {
  const all = [];
  for (let col = 1; col <= COLS; col++) {
    for (let r = 0; r < ROWS.length; r++) {
      all.push(tileId(col, r));
    }
  }
  return all;
}

function createEmptyCompaniesState() {
  const companies = {};
  for (const c of COMPANIES) {
    companies[c.id] = {
      id: c.id,
      active: false,
      size: 0,
      captured: false,
      bankShares: MAX_SHARES,
    };
  }
  return companies;
}

function createZeroShares() {
  const shares = {};
  for (const c of COMPANIES) {
    shares[c.id] = 0;
  }
  return shares;
}

function pushLog(state, message, kind = 'info') {
  state.log.unshift({
    id: ++state._seq,
    turn: state.turnNumber,
    kind,
    message,
  });
  if (state.log.length > 80) {
    state.log.length = 80;
  }
}

function emitEvent(state, type, payload = {}) {
  state.lastEvents.push({ id: ++state._seq, type, ...payload });
}

export function clearEvents(state) {
  state.lastEvents = [];
}

/**
 * Create a brand new SLOPCORP game state.
 * @param {object} options
 * @param {Array<{id?: string, name: string, isBot?: boolean, archetype?: string}>} options.players
 * @param {number} [options.seed]
 */
export function createGame({ players, seed } = {}) {
  if (!Array.isArray(players) || players.length < 2 || players.length > 6) {
    throw new Error('SLOPCORP requires between 2 and 6 players.');
  }

  const rng = seed !== undefined ? createMulberry32(seed) : Math.random;
  const drawPile = shuffleArray(createAllTiles(), rng);

  const playerStates = players.map((p, idx) => ({
    id: p.id || `p${idx + 1}`,
    index: idx,
    name: p.name || `Founder ${idx + 1}`,
    isBot: Boolean(p.isBot),
    archetype: p.archetype || null,
    cash: STARTING_CASH,
    shares: createZeroShares(),
    hand: [],
  }));

  const state = {
    _seq: 0,
    board: {}, // tileId -> 'UNMERGED' | companyId
    drawPile,
    discardedDead: [],
    companies: createEmptyCompaniesState(),
    players: playerStates,
    activePlayerIndex: 0,
    turnNumber: 1,
    phase: PHASES.PLACE_TILE,
    sharesBoughtThisTurn: 0,
    pendingFounderTile: null,
    merger: null,
    finalResults: null,
    headlineCursor: Math.floor(rng() * REGULATORY_CAPTURE_HEADLINES.length),
    log: [],
    lastEvents: [],
  };

  // Seed board with 1 initial tile per player (matching classic hotel acquisition seeding).
  for (let i = 0; i < state.players.length; i++) {
    const seedTile = state.drawPile.pop();
    state.board[seedTile] = 'UNMERGED';
    pushLog(state, `${state.players[i].name} seeded initial node ${seedTile}.`, 'seed');
  }

  // Deal 6 tiles to each player.
  for (let i = 0; i < state.players.length; i++) {
    for (let h = 0; h < HAND_SIZE; h++) {
      if (state.drawPile.length > 0) {
        state.players[i].hand.push(state.drawPile.pop());
      }
    }
    state.players[i].hand = sortTileIds(state.players[i].hand);
  }

  pushLog(state, `Round initialized with ${state.players.length} players. $${STARTING_CASH.toLocaleString()} dry powder each.`, 'system');
  return state;
}

/**
 * Compute company sizes directly from board state so board and counts never drift.
 */
export function recomputeCompanyStates(state) {
  const counts = {};
  for (const c of COMPANIES) counts[c.id] = 0;

  for (const val of Object.values(state.board)) {
    if (val && val !== 'UNMERGED' && counts[val] !== undefined) {
      counts[val]++;
    }
  }

  const newlyCaptured = [];
  for (const c of COMPANIES) {
    const comp = state.companies[c.id];
    const prevCaptured = comp.captured;
    comp.size = counts[c.id];
    comp.active = comp.size > 0;
    comp.captured = comp.size >= CAPTURE_SIZE;
    if (!prevCaptured && comp.captured) {
      newlyCaptured.push(c.id);
    }
  }

  for (const cid of newlyCaptured) {
    const compInfo = COMPANY_MAP[cid];
    const template =
      REGULATORY_CAPTURE_HEADLINES[state.headlineCursor % REGULATORY_CAPTURE_HEADLINES.length];
    state.headlineCursor++;
    const headline = template.replaceAll('{company}', compInfo.name);
    pushLog(state, `REGULATORY CAPTURE: ${compInfo.name} (${state.companies[cid].size} tiles) is now SAFE!`, 'capture');
    emitEvent(state, 'REGULATORY_CAPTURE', { companyId: cid, headline });
  }

  return newlyCaptured;
}

/**
 * Flood-fill a starting tile and any orthogonally connected 'UNMERGED' tiles into companyId.
 */
function absorbUnmergedCluster(state, startTileId, companyId) {
  const queue = [startTileId];
  const visited = new Set([startTileId]);
  const absorbed = [];

  while (queue.length > 0) {
    const curr = queue.shift();
    state.board[curr] = companyId;
    absorbed.push(curr);
    for (const n of getNeighbors(curr)) {
      if (!visited.has(n) && state.board[n] === 'UNMERGED') {
        visited.add(n);
        queue.push(n);
      }
    }
  }
  return absorbed;
}

export function getInactiveCompanies(state) {
  return COMPANIES.filter((c) => !state.companies[c.id].active).map((c) => c.id);
}

export function getActiveCompanies(state) {
  return COMPANIES.filter((c) => state.companies[c.id].active).map((c) => c.id);
}

/**
 * Classify what placing a tile at `id` would do right now.
 */
export function classifyTile(state, id) {
  if (state.board[id]) {
    return { type: 'OCCUPIED', playable: false, reason: 'Tile already on board' };
  }

  const neighbors = getNeighbors(id);
  const adjCompanySet = new Set();
  const unmergedNeighbors = [];

  for (const n of neighbors) {
    const val = state.board[n];
    if (!val) continue;
    if (val === 'UNMERGED') {
      unmergedNeighbors.push(n);
    } else if (state.companies[val]?.active) {
      adjCompanySet.add(val);
    }
  }

  const adjCompanies = [...adjCompanySet];

  if (adjCompanies.length >= 2) {
    const capturedCount = adjCompanies.filter(
      (cid) => state.companies[cid].size >= CAPTURE_SIZE
    ).length;

    if (capturedCount >= 2) {
      return {
        type: 'DEAD',
        playable: false,
        companies: adjCompanies,
        reason: 'Would merge two Regulatory Capture (11+) companies',
      };
    }

    return {
      type: 'MERGE',
      playable: true,
      companies: adjCompanies,
      unmergedNeighbors,
    };
  }

  if (adjCompanies.length === 1) {
    return {
      type: 'GROW',
      playable: true,
      companyId: adjCompanies[0],
      unmergedNeighbors,
    };
  }

  if (unmergedNeighbors.length > 0) {
    const availableCompanies = getInactiveCompanies(state);
    if (availableCompanies.length === 0) {
      return {
        type: 'TEMP_UNPLAYABLE',
        playable: false,
        unmergedNeighbors,
        reason: 'All 7 companies are already active',
      };
    }
    return {
      type: 'FOUND',
      playable: true,
      availableCompanies,
      unmergedNeighbors,
    };
  }

  return {
    type: 'SEED',
    playable: true,
  };
}

/**
 * Calculate classic shareholder bonuses for a company.
 * - 2-4 players: Majority (10x), Minority (5x).
 * - 5-6 players: Majority (10x), Minority (5x), 3rd-place Advisory (2.5x rounded up to $100).
 * Ties split combined pools for the occupied ranks rounded up to nearest $100.
 * Sole shareholder receives all applicable pools.
 */
export function calculateMergerBonuses(state, companyId, overrideSize = null) {
  const size = overrideSize !== null ? overrideSize : state.companies[companyId].size;
  const sharePrice = getSharePrice(companyId, size);
  const hasAdvisory = state.players.length >= 5;

  const pools = hasAdvisory
    ? [sharePrice * 10, sharePrice * 5, roundUp100(sharePrice * 2.5)]
    : [sharePrice * 10, sharePrice * 5];

  const holders = state.players
    .map((p, idx) => ({
      playerIndex: idx,
      playerId: p.id,
      name: p.name,
      shares: p.shares[companyId] || 0,
    }))
    .filter((h) => h.shares > 0)
    .sort((a, b) => b.shares - a.shares || a.playerIndex - b.playerIndex);

  const awards = [];
  if (holders.length === 0 || sharePrice === 0) {
    return { companyId, size, sharePrice, pools, awards };
  }

  // Group into tiers by exact share count descending
  const tiers = [];
  for (const h of holders) {
    if (tiers.length === 0 || tiers[tiers.length - 1][0].shares !== h.shares) {
      tiers.push([h]);
    } else {
      tiers[tiers.length - 1].push(h);
    }
  }

  // Sole shareholder takes every pool
  if (holders.length === 1) {
    const total = pools.reduce((acc, v) => acc + v, 0);
    awards.push({
      playerIndex: holders[0].playerIndex,
      playerId: holders[0].playerId,
      name: holders[0].name,
      shares: holders[0].shares,
      rankLabel: hasAdvisory ? 'Majority + Minority + Advisory' : 'Majority + Minority',
      amount: total,
    });
    return { companyId, size, sharePrice, pools, awards };
  }

  const rankNames = ['Majority', 'Minority', 'Advisory'];
  let poolIndex = 0;

  for (const tier of tiers) {
    if (poolIndex >= pools.length) break;

    const ranksConsumed = Math.min(tier.length, pools.length - poolIndex);
    let combinedPool = 0;
    const labels = [];
    for (let r = 0; r < ranksConsumed; r++) {
      combinedPool += pools[poolIndex + r];
      labels.push(rankNames[poolIndex + r]);
    }

    const perPlayer = roundUp100(combinedPool / tier.length);
    const rankLabel =
      tier.length > 1 ? `Tied ${labels.join(' + ')}` : labels.join(' + ');

    for (const member of tier) {
      awards.push({
        playerIndex: member.playerIndex,
        playerId: member.playerId,
        name: member.name,
        shares: member.shares,
        rankLabel,
        amount: perPlayer,
      });
    }

    poolIndex += ranksConsumed;
  }

  return { companyId, size, sharePrice, pools, awards };
}

function assertActivePlayer(state, playerIndex) {
  if (playerIndex !== state.activePlayerIndex) {
    throw new Error(`Not player ${playerIndex}'s turn (active: ${state.activePlayerIndex}).`);
  }
}

/**
 * Discard a permanently Dead tile (bridging two 11+ Regulatory Capture companies) and draw a replacement.
 */
export function discardDeadTile(state, playerIndex, id) {
  assertActivePlayer(state, playerIndex);
  if (state.phase !== PHASES.PLACE_TILE) {
    throw new Error('Dead tiles can only be discarded during PLACE_TILE.');
  }
  const player = state.players[playerIndex];
  const handIdx = player.hand.indexOf(id);
  if (handIdx === -1) {
    throw new Error(`Tile ${id} is not in ${player.name}'s hand.`);
  }
  const cls = classifyTile(state, id);
  if (cls.type !== 'DEAD') {
    throw new Error(`Tile ${id} is not a Dead tile.`);
  }

  player.hand.splice(handIdx, 1);
  state.discardedDead.push(id);
  let replacement = null;
  if (state.drawPile.length > 0) {
    replacement = state.drawPile.pop();
    player.hand.push(replacement);
    player.hand = sortTileIds(player.hand);
  }

  pushLog(state, `${player.name} discarded Dead tile ${id}${replacement ? ` and drew ${replacement}` : ''}.`, 'dead');
  emitEvent(state, 'DEAD_DISCARD', { playerIndex, tileId: id, replacement });
  return { discarded: id, replacement };
}

/**
 * Check if the active player has any playable or dead-discardable tile.
 */
export function hasAnyActionableTile(state, playerIndex) {
  const player = state.players[playerIndex];
  for (const id of player.hand) {
    const cls = classifyTile(state, id);
    if (cls.playable || cls.type === 'DEAD') return true;
  }
  return false;
}

/**
 * Skip tile placement ONLY when every tile in hand is temporarily unplayable (all 7 companies active) and none are dead.
 */
export function skipTilePlacement(state, playerIndex) {
  assertActivePlayer(state, playerIndex);
  if (state.phase !== PHASES.PLACE_TILE) {
    throw new Error('Can only skip tile placement during PLACE_TILE.');
  }
  if (hasAnyActionableTile(state, playerIndex)) {
    throw new Error('You have a playable or discardable tile; cannot skip placement.');
  }
  const player = state.players[playerIndex];
  state.phase = PHASES.BUY_STOCK;
  pushLog(state, `${player.name} has only blocked founder tiles and skips to Stock Purchase.`, 'system');
  emitEvent(state, 'SKIP_TILE', { playerIndex });
  return state;
}

/**
 * Place a tile from the active player's hand onto the board.
 */
export function placeTile(state, playerIndex, id) {
  assertActivePlayer(state, playerIndex);
  if (state.phase !== PHASES.PLACE_TILE) {
    throw new Error(`Cannot place tile in phase ${state.phase}.`);
  }

  const player = state.players[playerIndex];
  const handIdx = player.hand.indexOf(id);
  if (handIdx === -1) {
    throw new Error(`Tile ${id} is not in ${player.name}'s hand.`);
  }

  const cls = classifyTile(state, id);
  if (!cls.playable) {
    throw new Error(`Tile ${id} cannot be placed: ${cls.reason}`);
  }

  player.hand.splice(handIdx, 1);

  if (cls.type === 'SEED') {
    state.board[id] = 'UNMERGED';
    state.phase = PHASES.BUY_STOCK;
    pushLog(state, `${player.name} placed seed node ${id}.`, 'seed');
    emitEvent(state, 'PLACE_SEED', { playerIndex, tileId: id });
    return cls;
  }

  if (cls.type === 'FOUND') {
    state.board[id] = 'UNMERGED';
    state.pendingFounderTile = id;
    state.phase = PHASES.CHOOSE_FOUNDER;
    emitEvent(state, 'PLACE_FOUND_PENDING', { playerIndex, tileId: id });
    return cls;
  }

  if (cls.type === 'GROW') {
    const absorbed = absorbUnmergedCluster(state, id, cls.companyId);
    recomputeCompanyStates(state);
    state.phase = PHASES.BUY_STOCK;
    const compName = COMPANY_MAP[cls.companyId].name;
    pushLog(
      state,
      `${player.name} expanded ${compName} at ${id} (+${absorbed.length} node${absorbed.length > 1 ? 's' : ''}, size ${state.companies[cls.companyId].size}).`,
      'grow'
    );
    emitEvent(state, 'GROW_COMPANY', { playerIndex, tileId: id, companyId: cls.companyId, absorbed });
    return cls;
  }

  if (cls.type === 'MERGE') {
    state.board[id] = 'UNMERGED';
    const involved = [...cls.companies];
    const preMergerSizes = {};
    for (const cid of involved) {
      preMergerSizes[cid] = state.companies[cid].size;
    }

    const maxSize = Math.max(...involved.map((cid) => preMergerSizes[cid]));
    const largestCandidates = involved.filter((cid) => preMergerSizes[cid] === maxSize);

    state.merger = {
      triggerTile: id,
      triggerPlayerIndex: playerIndex,
      involvedCompanies: involved,
      preMergerSizes,
      survivorId: null,
      survivorCandidates: largestCandidates.length > 1 ? largestCandidates : null,
      defunctRemaining: [],
      defunctCandidates: null,
      currentDefunct: null,
      shareholderQueue: [],
      lastBonusReport: null,
      allBonusReports: [],
    };

    emitEvent(state, 'MERGER_TRIGGERED', { playerIndex, tileId: id, involved });

    if (largestCandidates.length > 1) {
      state.phase = PHASES.CHOOSE_MERGER_SURVIVOR;
      pushLog(
        state,
        `${player.name} triggered a tied merger at ${id} (${largestCandidates.map((c) => COMPANY_MAP[c].name).join(' vs ')}). Choosing survivor...`,
        'merger'
      );
    } else {
      beginMergerWithSurvivor(state, largestCandidates[0]);
    }
    return cls;
  }

  throw new Error(`Unhandled tile classification: ${cls.type}`);
}

/**
 * Choose which company to incorporate during CHOOSE_FOUNDER.
 */
export function chooseFounder(state, playerIndex, companyId) {
  assertActivePlayer(state, playerIndex);
  if (state.phase !== PHASES.CHOOSE_FOUNDER) {
    throw new Error('Not currently choosing a founder company.');
  }
  const comp = state.companies[companyId];
  if (!comp || comp.active) {
    throw new Error(`Company ${companyId} is not available to found.`);
  }

  const player = state.players[playerIndex];
  const startTile = state.pendingFounderTile;
  const absorbed = absorbUnmergedCluster(state, startTile, companyId);
  state.pendingFounderTile = null;

  let gotFreeShare = false;
  if (comp.bankShares > 0) {
    comp.bankShares--;
    player.shares[companyId]++;
    gotFreeShare = true;
  }

  recomputeCompanyStates(state);
  state.phase = PHASES.BUY_STOCK;

  const compName = COMPANY_MAP[companyId].name;
  pushLog(
    state,
    `${player.name} incorporated ${compName} at ${startTile} (${absorbed.length} nodes${gotFreeShare ? ', +1 Founder Share' : ''}).`,
    'found'
  );
  emitEvent(state, 'FOUND_COMPANY', {
    playerIndex,
    companyId,
    tileId: startTile,
    gotFreeShare,
  });

  return state;
}

/**
 * Choose surviving company when tied for largest in a merger.
 */
export function chooseMergerSurvivor(state, playerIndex, survivorId) {
  assertActivePlayer(state, playerIndex);
  if (state.phase !== PHASES.CHOOSE_MERGER_SURVIVOR || !state.merger) {
    throw new Error('Not currently choosing a merger survivor.');
  }
  if (!state.merger.survivorCandidates?.includes(survivorId)) {
    throw new Error(`${survivorId} is not a valid survivor candidate.`);
  }
  beginMergerWithSurvivor(state, survivorId);
  return state;
}

/**
 * Choose which tied defunct company to resolve next.
 */
export function chooseNextDefunct(state, playerIndex, defunctId) {
  assertActivePlayer(state, playerIndex);
  if (state.phase !== PHASES.CHOOSE_NEXT_DEFUNCT || !state.merger) {
    throw new Error('Not currently choosing next defunct company.');
  }
  if (!state.merger.defunctCandidates?.includes(defunctId)) {
    throw new Error(`${defunctId} is not a valid defunct candidate.`);
  }
  startDefunctResolution(state, defunctId);
  return state;
}

function beginMergerWithSurvivor(state, survivorId) {
  const m = state.merger;
  m.survivorId = survivorId;
  m.survivorCandidates = null;
  m.defunctRemaining = m.involvedCompanies.filter((id) => id !== survivorId);
  pushLog(
    state,
    `${COMPANY_MAP[survivorId].name} wins acquisition survival over ${m.defunctRemaining.map((id) => COMPANY_MAP[id].name).join(', ')}.`,
    'merger'
  );
  advanceMergerDefunct(state);
}

function advanceMergerDefunct(state) {
  const m = state.merger;
  if (m.defunctRemaining.length === 0) {
    // All defunct chains resolved; absorb trigger tile + any connected unmerged tiles into survivor.
    absorbUnmergedCluster(state, m.triggerTile, m.survivorId);
    recomputeCompanyStates(state);
    const survivorName = COMPANY_MAP[m.survivorId].name;
    pushLog(
      state,
      `Acquisition complete: ${survivorName} now controls ${state.companies[m.survivorId].size} nodes.`,
      'merger'
    );
    emitEvent(state, 'MERGER_COMPLETE', { survivorId: m.survivorId });
    state.merger = null;
    state.phase = PHASES.BUY_STOCK;
    return;
  }

  const maxDefunctSize = Math.max(
    ...m.defunctRemaining.map((id) => m.preMergerSizes[id])
  );
  const tied = m.defunctRemaining.filter(
    (id) => m.preMergerSizes[id] === maxDefunctSize
  );

  if (tied.length > 1) {
    m.defunctCandidates = tied;
    state.phase = PHASES.CHOOSE_NEXT_DEFUNCT;
  } else {
    startDefunctResolution(state, tied[0]);
  }
}

function startDefunctResolution(state, defunctId) {
  const m = state.merger;
  m.defunctRemaining = m.defunctRemaining.filter((id) => id !== defunctId);
  m.defunctCandidates = null;

  const preSize = m.preMergerSizes[defunctId];
  const bonusReport = calculateMergerBonuses(state, defunctId, preSize);

  for (const award of bonusReport.awards) {
    state.players[award.playerIndex].cash += award.amount;
    pushLog(
      state,
      `${award.name} received $${award.amount.toLocaleString()} (${award.rankLabel}) from ${COMPANY_MAP[defunctId].name}.`,
      'cash'
    );
  }

  m.lastBonusReport = bonusReport;
  m.allBonusReports.push(bonusReport);
  emitEvent(state, 'MERGER_BONUSES', { bonusReport });

  // Build shareholder turn queue starting from merger triggerer
  const queue = [];
  const totalPlayers = state.players.length;
  for (let offset = 0; offset < totalPlayers; offset++) {
    const pIdx = (m.triggerPlayerIndex + offset) % totalPlayers;
    if ((state.players[pIdx].shares[defunctId] || 0) > 0) {
      queue.push(pIdx);
    }
  }

  m.currentDefunct = {
    companyId: defunctId,
    preSize,
    sharePrice: bonusReport.sharePrice,
  };
  m.shareholderQueue = queue;

  if (queue.length === 0) {
    finalizeDefunctCompany(state, defunctId);
  } else {
    state.phase = PHASES.RESOLVE_MERGER_STOCK;
  }
}

function finalizeDefunctCompany(state, defunctId) {
  const survivorId = state.merger.survivorId;
  for (const [tid, val] of Object.entries(state.board)) {
    if (val === defunctId) {
      state.board[tid] = survivorId;
    }
  }
  recomputeCompanyStates(state);
  state.merger.currentDefunct = null;
  advanceMergerDefunct(state);
}

/**
 * Resolve a single shareholder's Hold / Sell / Trade (2:1) decision for the current defunct company.
 */
export function resolveMergerStock(state, playerIndex, { hold = 0, sell = 0, trade = 0 } = {}) {
  if (state.phase !== PHASES.RESOLVE_MERGER_STOCK || !state.merger?.currentDefunct) {
    throw new Error('Not currently resolving merger stock.');
  }
  const expectedIdx = state.merger.shareholderQueue[0];
  if (playerIndex !== expectedIdx) {
    throw new Error(`Expected player ${expectedIdx} to resolve stock, got ${playerIndex}.`);
  }

  const { companyId: defunctId, sharePrice } = state.merger.currentDefunct;
  const survivorId = state.merger.survivorId;
  const player = state.players[playerIndex];
  const owned = player.shares[defunctId] || 0;

  if (!Number.isInteger(hold) || !Number.isInteger(sell) || !Number.isInteger(trade)) {
    throw new Error('Hold, sell, and trade counts must be integers.');
  }
  if (hold < 0 || sell < 0 || trade < 0) {
    throw new Error('Hold, sell, and trade counts cannot be negative.');
  }
  if (hold + sell + trade !== owned) {
    throw new Error(`Allocation (${hold + sell + trade}) must equal owned shares (${owned}).`);
  }
  if (trade % 2 !== 0) {
    throw new Error('Trade shares must be an even number (2:1 ratio).');
  }
  const tradedSurvivorShares = trade / 2;
  if (tradedSurvivorShares > state.companies[survivorId].bankShares) {
    throw new Error(
      `Only ${state.companies[survivorId].bankShares} ${COMPANY_MAP[survivorId].name} shares remain in the bank.`
    );
  }

  const cashGained = sell * sharePrice;
  player.cash += cashGained;
  player.shares[defunctId] -= sell + trade;
  state.companies[defunctId].bankShares += sell + trade;
  player.shares[survivorId] += tradedSurvivorShares;
  state.companies[survivorId].bankShares -= tradedSurvivorShares;

  const parts = [];
  if (sell > 0) parts.push(`sold ${sell} (+$${cashGained.toLocaleString()})`);
  if (trade > 0) parts.push(`traded ${trade}→${tradedSurvivorShares} ${COMPANY_MAP[survivorId].abbr}`);
  if (hold > 0) parts.push(`held ${hold}`);
  pushLog(
    state,
    `${player.name} resolved ${COMPANY_MAP[defunctId].name}: ${parts.join(', ')}.`,
    'stock'
  );
  emitEvent(state, 'STOCK_RESOLVED', {
    playerIndex,
    defunctId,
    survivorId,
    hold,
    sell,
    trade,
    cashGained,
  });

  state.merger.shareholderQueue.shift();
  if (state.merger.shareholderQueue.length === 0) {
    finalizeDefunctCompany(state, defunctId);
  }

  return state;
}

/**
 * Buy 1..3 shares of an active company during BUY_STOCK.
 */
export function buyStock(state, playerIndex, companyId, qty = 1) {
  assertActivePlayer(state, playerIndex);
  if (state.phase !== PHASES.BUY_STOCK) {
    throw new Error('Stock purchases are only allowed during BUY_STOCK.');
  }
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_BUYS_PER_TURN) {
    throw new Error('Quantity must be 1, 2, or 3.');
  }
  if (state.sharesBoughtThisTurn + qty > MAX_BUYS_PER_TURN) {
    throw new Error(`Cannot buy more than ${MAX_BUYS_PER_TURN} shares per turn.`);
  }

  const comp = state.companies[companyId];
  if (!comp || !comp.active) {
    throw new Error(`${companyId} is not an active company.`);
  }
  if (comp.bankShares < qty) {
    throw new Error(`Only ${comp.bankShares} shares of ${COMPANY_MAP[companyId].name} left in bank.`);
  }

  const price = getSharePrice(companyId, comp.size);
  const cost = price * qty;
  const player = state.players[playerIndex];
  if (player.cash < cost) {
    throw new Error(`Insufficient cash: need $${cost.toLocaleString()}, have $${player.cash.toLocaleString()}.`);
  }

  player.cash -= cost;
  player.shares[companyId] += qty;
  comp.bankShares -= qty;
  state.sharesBoughtThisTurn += qty;

  pushLog(
    state,
    `${player.name} bought ${qty}x ${COMPANY_MAP[companyId].name} @ $${price} ($${cost.toLocaleString()}).`,
    'stock'
  );
  emitEvent(state, 'BUY_STOCK', { playerIndex, companyId, qty, cost });
  return state;
}

/**
 * Determine whether End Game (IPO / Bubble Pop) can legally be declared right now.
 * Classic end-game rules: at least one active company has 41+ tiles, OR all active companies have 11+ tiles.
 */
export function canDeclareEndGame(state) {
  const active = getActiveCompanies(state);
  if (active.length === 0) return false;
  if (active.some((cid) => state.companies[cid].size >= END_GAME_SIZE)) {
    return true;
  }
  return active.every((cid) => state.companies[cid].size >= CAPTURE_SIZE);
}

export function getPlayerNetWorth(state, playerIndex) {
  const player = state.players[playerIndex];
  let total = player.cash;
  for (const c of COMPANIES) {
    const comp = state.companies[c.id];
    if (comp.active && player.shares[c.id] > 0) {
      total += player.shares[c.id] * getSharePrice(c.id, comp.size);
    }
  }
  return total;
}

/**
 * End the active player's turn, refill hand to 6 tiles, and advance to the next player.
 */
export function endTurn(state, playerIndex) {
  assertActivePlayer(state, playerIndex);
  if (state.phase !== PHASES.BUY_STOCK) {
    throw new Error(`Cannot end turn during phase ${state.phase}.`);
  }

  const player = state.players[playerIndex];
  const drawn = [];
  while (player.hand.length < HAND_SIZE && state.drawPile.length > 0) {
    const t = state.drawPile.pop();
    player.hand.push(t);
    drawn.push(t);
  }
  player.hand = sortTileIds(player.hand);

  state.sharesBoughtThisTurn = 0;
  state.activePlayerIndex = (state.activePlayerIndex + 1) % state.players.length;
  if (state.activePlayerIndex === 0) {
    state.turnNumber++;
  }
  state.phase = PHASES.PLACE_TILE;

  // Guard against rare end-of-deck full-table stalemate where no player has any playable/dead tile or empty hands.
  if (state.drawPile.length === 0) {
    const anyActionable = state.players.some((_, idx) => hasAnyActionableTile(state, idx));
    if (!anyActionable) {
      pushLog(state, 'Compute tile supply exhausted with no legal placements. Forcing IPO!', 'system');
      declareEndGame(state, state.activePlayerIndex, { force: true });
      return state;
    }
  }

  emitEvent(state, 'END_TURN', { previousPlayerIndex: playerIndex, drawn });
  return state;
}

/**
 * Declare End Game (IPO): pay bonuses for all active companies, liquidate all shares, rank winners.
 */
export function declareEndGame(state, playerIndex, { force = false } = {}) {
  if (!force) {
    assertActivePlayer(state, playerIndex);
    if (state.phase !== PHASES.PLACE_TILE && state.phase !== PHASES.BUY_STOCK) {
      throw new Error('Can only declare End Game during PLACE_TILE or BUY_STOCK.');
    }
    if (!canDeclareEndGame(state)) {
      throw new Error('End Game conditions not yet met (need 41+ tile chain or all active chains 11+).');
    }
  }

  const companyPayouts = [];
  const activeIds = getActiveCompanies(state);

  for (const cid of activeIds) {
    const comp = state.companies[cid];
    const report = calculateMergerBonuses(state, cid, comp.size);
    for (const award of report.awards) {
      state.players[award.playerIndex].cash += award.amount;
    }

    const liquidations = [];
    for (let i = 0; i < state.players.length; i++) {
      const p = state.players[i];
      const count = p.shares[cid] || 0;
      if (count > 0) {
        const value = count * report.sharePrice;
        p.cash += value;
        p.shares[cid] = 0;
        liquidations.push({ playerIndex: i, name: p.name, shares: count, value });
      }
    }

    companyPayouts.push({
      companyId: cid,
      name: COMPANY_MAP[cid].name,
      size: comp.size,
      sharePrice: report.sharePrice,
      awards: report.awards,
      liquidations,
    });
  }

  const standings = state.players
    .map((p, idx) => ({
      playerIndex: idx,
      id: p.id,
      name: p.name,
      isBot: p.isBot,
      archetype: p.archetype,
      finalCash: p.cash,
    }))
    .sort((a, b) => b.finalCash - a.finalCash || a.playerIndex - b.playerIndex);

  state.phase = PHASES.GAME_OVER;
  state.finalResults = {
    declaredBy: playerIndex,
    standings,
    companyPayouts,
  };

  const winner = standings[0];
  pushLog(
    state,
    `IPO DECLARED! ${winner.name} wins the cap table with $${winner.finalCash.toLocaleString()}!`,
    'victory'
  );
  emitEvent(state, 'GAME_OVER', { winner });
  return state;
}
