/**
 * SLOPCORP AI Bot Archetypes (Pure ES Module — zero DOM dependencies)
 * - Bot_Speculator: Chases cheap Tier 1 founders and quick flips.
 * - Bot_Shark: Buys into small chains to farm merger bonuses.
 * - Bot_Monopolist: Pushes Tier 3 blue-chips to 11+ Regulatory Capture.
 */

import { COMPANY_MAP, getSharePrice } from '../data/theme.js';
import {
  CAPTURE_SIZE,
  MAX_BUYS_PER_TURN,
  PHASES,
  buyStock,
  canDeclareEndGame,
  chooseFounder,
  chooseMergerSurvivor,
  chooseNextDefunct,
  classifyTile,
  declareEndGame,
  discardDeadTile,
  endTurn,
  getActiveCompanies,
  getPlayerNetWorth,
  placeTile,
  resolveMergerStock,
  skipTilePlacement,
} from './game.js';

function getShareRank(state, playerIndex, companyId) {
  const myShares = state.players[playerIndex].shares[companyId] || 0;
  if (myShares === 0) return 99;
  let higher = 0;
  for (let i = 0; i < state.players.length; i++) {
    if (i !== playerIndex && (state.players[i].shares[companyId] || 0) > myShares) {
      higher++;
    }
  }
  return higher + 1;
}

function isBotLeadingNetWorth(state, playerIndex) {
  const myWorth = getPlayerNetWorth(state, playerIndex);
  for (let i = 0; i < state.players.length; i++) {
    if (i !== playerIndex && getPlayerNetWorth(state, i) > myWorth) {
      return false;
    }
  }
  return true;
}

/**
 * Pick the best tile action for the active bot during PLACE_TILE.
 * Returns { kind: 'DEAD', tileId } | { kind: 'PLACE', tileId } | { kind: 'SKIP' }.
 */
export function chooseBotTileAction(state, playerIndex) {
  const player = state.players[playerIndex];
  const archetype = player.archetype || 'Bot_Speculator';

  const deadTiles = [];
  const playable = [];

  for (const tid of player.hand) {
    const cls = classifyTile(state, tid);
    if (cls.type === 'DEAD') deadTiles.push(tid);
    else if (cls.playable) playable.push({ tid, cls });
  }

  // Always clear a dead tile if we have one and draw pile has replacements (or no playable moves)
  if (deadTiles.length > 0 && (state.drawPile.length > 0 || playable.length === 0)) {
    return { kind: 'DEAD', tileId: deadTiles[0] };
  }

  if (playable.length === 0) {
    return { kind: 'SKIP' };
  }

  let best = playable[0];
  let bestScore = -Infinity;

  for (const option of playable) {
    const { cls } = option;
    let score = 0;

    if (cls.type === 'FOUND') {
      score += archetype === 'Bot_Speculator' ? 95 : archetype === 'Bot_Shark' ? 75 : 65;
      // Bonus if high-tier or cheap-tier available matches preference
      if (archetype === 'Bot_Monopolist' && cls.availableCompanies.some((c) => COMPANY_MAP[c].tier === 3)) {
        score += 15;
      }
    } else if (cls.type === 'GROW') {
      const cid = cls.companyId;
      const myShares = player.shares[cid] || 0;
      const tier = COMPANY_MAP[cid].tier;
      const currentSize = state.companies[cid].size;

      score += 30 + myShares * 10;
      if (archetype === 'Bot_Monopolist') {
        score += tier * 14;
        if (currentSize < CAPTURE_SIZE && currentSize + 1 + cls.unmergedNeighbors.length >= CAPTURE_SIZE) {
          score += 55; // Loves locking in Regulatory Capture!
        }
      } else if (archetype === 'Bot_Shark') {
        if (currentSize >= 6 && myShares === 0) score -= 15; // Doesn't want to bloat rivals
      } else {
        // Speculator prefers growing Tier 1 / cheap chains it owns
        if (tier === 1) score += 15;
      }
    } else if (cls.type === 'MERGE') {
      // Evaluate merger value based on holdings in smaller chains
      const sorted = [...cls.companies].sort(
        (a, b) => state.companies[b].size - state.companies[a].size
      );
      const survivorSize = state.companies[sorted[0]].size;
      const defuncts = sorted.slice(1);
      let mergerValue = 0;
      for (const d of defuncts) {
        const myDefunctShares = player.shares[d] || 0;
        if (myDefunctShares > 0) {
          const rank = getShareRank(state, playerIndex, d);
          mergerValue += rank === 1 ? 85 : rank === 2 ? 50 : 25;
        } else {
          mergerValue -= 10;
        }
      }

      if (archetype === 'Bot_Shark') {
        score += 45 + mergerValue * 1.4;
      } else if (archetype === 'Bot_Monopolist') {
        score += (player.shares[sorted[0]] || 0) * 12 + (survivorSize >= 8 ? 35 : 0) + mergerValue * 0.6;
      } else {
        score += 35 + mergerValue;
      }
    } else if (cls.type === 'SEED') {
      score += 20;
    }

    if (score > bestScore) {
      bestScore = score;
      best = option;
    }
  }

  return { kind: 'PLACE', tileId: best.tid };
}

/**
 * Choose which company to incorporate when founding.
 */
export function chooseBotFounder(state, playerIndex, availableCompanies) {
  const archetype = state.players[playerIndex].archetype || 'Bot_Speculator';

  const scored = availableCompanies.map((cid) => {
    const info = COMPANY_MAP[cid];
    let score = 0;
    if (archetype === 'Bot_Speculator') {
      score = (4 - info.tier) * 30; // Prefers Tier 1
    } else if (archetype === 'Bot_Monopolist') {
      score = info.tier * 35; // Prefers Tier 3
    } else {
      // Shark likes Tier 2 mid-caps (easy to farm bonuses) then Tier 1
      score = info.tier === 2 ? 40 : info.tier === 1 ? 28 : 15;
    }
    return { cid, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0].cid;
}

/**
 * Break a tie for surviving company in a merger.
 */
export function chooseBotMergerSurvivor(state, playerIndex, candidates) {
  const player = state.players[playerIndex];
  const archetype = player.archetype || 'Bot_Speculator';

  const scored = candidates.map((cid) => {
    const myShares = player.shares[cid] || 0;
    const tier = COMPANY_MAP[cid].tier;
    let score = myShares * 15;
    if (archetype === 'Bot_Monopolist') {
      score += tier * 20;
    } else if (archetype === 'Bot_Shark') {
      // Shark might want the chain where it has fewer shares to be defunct if it can still get a bonus,
      // or keep the one where it has majority. Keeping majority is usually safest.
      score += myShares * 5;
    }
    return { cid, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0].cid;
}

/**
 * Break a tie for which defunct company resolves first.
 */
export function chooseBotNextDefunct(state, playerIndex, candidates) {
  const player = state.players[playerIndex];
  return [...candidates].sort(
    (a, b) => (player.shares[b] || 0) - (player.shares[a] || 0)
  )[0];
}

/**
 * Choose Hold / Sell / Trade (2:1) allocation for a defunct company during RESOLVE_MERGER_STOCK.
 */
export function chooseBotMergerDisposition(state, playerIndex) {
  const player = state.players[playerIndex];
  const archetype = player.archetype || 'Bot_Speculator';
  const defunctId = state.merger.currentDefunct.companyId;
  const survivorId = state.merger.survivorId;
  const owned = player.shares[defunctId] || 0;
  const bankSurvivor = state.companies[survivorId].bankShares;
  const survivorPrice = getSharePrice(survivorId, state.companies[survivorId].size);
  const defunctPrice = state.merger.currentDefunct.sharePrice;

  let trade = 0;
  let sell = 0;
  let hold = 0;

  const maxEvenTrade = Math.min(owned - (owned % 2), bankSurvivor * 2);

  if (archetype === 'Bot_Monopolist') {
    // Trade aggressively into the survivor, sell odd remainder if low cash else hold
    trade = maxEvenTrade;
    const rem = owned - trade;
    if (player.cash < 1200) sell = rem;
    else hold = rem;
  } else if (archetype === 'Bot_Shark') {
    // Trade 2:1 if survivor share price >= 1.6x defunct price, else take cash to hunt next small chain
    if (survivorPrice >= defunctPrice * 1.6 && maxEvenTrade >= 2) {
      trade = maxEvenTrade;
      sell = owned - trade;
    } else if (player.cash < 2500) {
      sell = owned;
    } else {
      trade = Math.min(2, maxEvenTrade);
      sell = owned - trade;
    }
  } else {
    // Bot_Speculator: loves cashing out on flips
    if (player.cash < 3000 || defunctPrice >= survivorPrice * 0.55) {
      sell = owned;
    } else {
      trade = Math.min(4, maxEvenTrade);
      sell = owned - trade;
    }
  }

  return { hold, sell, trade };
}

/**
 * Choose up to 3 stock purchases for BUY_STOCK.
 * Returns an array of companyIds (length 0..3).
 */
export function chooseBotStockBuys(state, playerIndex) {
  const player = state.players[playerIndex];
  const archetype = player.archetype || 'Bot_Speculator';
  const remainingBuys = MAX_BUYS_PER_TURN - state.sharesBoughtThisTurn;
  if (remainingBuys <= 0) return [];

  const active = getActiveCompanies(state);
  if (active.length === 0) return [];

  let virtualCash = player.cash;
  const virtualShares = { ...player.shares };
  const virtualBank = {};
  for (const cid of active) {
    virtualBank[cid] = state.companies[cid].bankShares;
  }

  const buys = [];
  for (let i = 0; i < remainingBuys; i++) {
    let bestCid = null;
    let bestScore = -Infinity;

    for (const cid of active) {
      const comp = state.companies[cid];
      const price = getSharePrice(cid, comp.size);
      if (virtualBank[cid] <= 0 || price <= 0 || virtualCash < price) continue;

      const myCount = virtualShares[cid] || 0;
      const tier = COMPANY_MAP[cid].tier;
      let maxRival = 0;
      for (let p = 0; p < state.players.length; p++) {
        if (p !== playerIndex) {
          maxRival = Math.max(maxRival, state.players[p].shares[cid] || 0);
        }
      }

      let score = 0;
      if (archetype === 'Bot_Speculator') {
        score = (1000 - price) / 40 + (4 - tier) * 18;
        if (myCount === 0) score += 12;
        if (comp.size <= 5) score += 15;
      } else if (archetype === 'Bot_Shark') {
        // Loves small/mid chains (size 2..8) where 1-3 shares win Majority/Minority
        score = comp.size <= 8 ? 45 : 10;
        if (myCount + 1 > maxRival) score += 35; // Takes Majority!
        else if (myCount < 3) score += 18;
        score += (800 - price) / 60;
      } else {
        // Bot_Monopolist
        score = tier * 24 + comp.size * 2.5;
        if (myCount + 1 >= maxRival) score += 28;
        if (comp.captured) score += 18;
      }

      if (score > bestScore) {
        bestScore = score;
        bestCid = cid;
      }
    }

    if (!bestCid || bestScore < 0) break;
    const price = getSharePrice(bestCid, state.companies[bestCid].size);
    virtualCash -= price;
    virtualShares[bestCid] = (virtualShares[bestCid] || 0) + 1;
    virtualBank[bestCid]--;
    buys.push(bestCid);
  }

  return buys;
}

/**
 * Execute ONE atomic bot step for whichever bot currently needs to act.
 * Designed for both animated UI playback (~650ms per step) and synchronous simulation tests.
 */
export function executeBotStep(state) {
  if (state.phase === PHASES.GAME_OVER) {
    return { done: true, action: 'GAME_OVER' };
  }

  if (state.phase === PHASES.RESOLVE_MERGER_STOCK) {
    const pIdx = state.merger.shareholderQueue[0];
    const player = state.players[pIdx];
    if (!player.isBot) return { waitingForHuman: true, playerIndex: pIdx };
    const disposition = chooseBotMergerDisposition(state, pIdx);
    resolveMergerStock(state, pIdx, disposition);
    return { action: 'RESOLVE_MERGER_STOCK', playerIndex: pIdx, disposition };
  }

  const pIdx = state.activePlayerIndex;
  const player = state.players[pIdx];
  if (!player.isBot) return { waitingForHuman: true, playerIndex: pIdx };

  if (state.phase === PHASES.PLACE_TILE) {
    // Declare End Game immediately if eligible and leading (or late game)
    if (canDeclareEndGame(state)) {
      const shouldEnd =
        isBotLeadingNetWorth(state, pIdx) ||
        state.turnNumber >= 50 ||
        state.drawPile.length <= 6;
      if (shouldEnd) {
        declareEndGame(state, pIdx);
        return { action: 'DECLARE_END_GAME', playerIndex: pIdx };
      }
    }

    const decision = chooseBotTileAction(state, pIdx);
    if (decision.kind === 'DEAD') {
      discardDeadTile(state, pIdx, decision.tileId);
      return { action: 'DISCARD_DEAD', playerIndex: pIdx, tileId: decision.tileId };
    }
    if (decision.kind === 'SKIP') {
      skipTilePlacement(state, pIdx);
      return { action: 'SKIP_TILE', playerIndex: pIdx };
    }
    placeTile(state, pIdx, decision.tileId);
    return { action: 'PLACE_TILE', playerIndex: pIdx, tileId: decision.tileId };
  }

  if (state.phase === PHASES.CHOOSE_FOUNDER) {
    const inactive = Object.values(state.companies)
      .filter((c) => !c.active)
      .map((c) => c.id);
    const chosen = chooseBotFounder(state, pIdx, inactive);
    chooseFounder(state, pIdx, chosen);
    return { action: 'CHOOSE_FOUNDER', playerIndex: pIdx, companyId: chosen };
  }

  if (state.phase === PHASES.CHOOSE_MERGER_SURVIVOR) {
    const chosen = chooseBotMergerSurvivor(state, pIdx, state.merger.survivorCandidates);
    chooseMergerSurvivor(state, pIdx, chosen);
    return { action: 'CHOOSE_MERGER_SURVIVOR', playerIndex: pIdx, survivorId: chosen };
  }

  if (state.phase === PHASES.CHOOSE_NEXT_DEFUNCT) {
    const chosen = chooseBotNextDefunct(state, pIdx, state.merger.defunctCandidates);
    chooseNextDefunct(state, pIdx, chosen);
    return { action: 'CHOOSE_NEXT_DEFUNCT', playerIndex: pIdx, defunctId: chosen };
  }

  if (state.phase === PHASES.BUY_STOCK) {
    const buys = chooseBotStockBuys(state, pIdx);
    for (const cid of buys) {
      buyStock(state, pIdx, cid, 1);
    }

    if (canDeclareEndGame(state)) {
      const shouldEnd =
        isBotLeadingNetWorth(state, pIdx) ||
        state.turnNumber >= 50 ||
        state.drawPile.length <= 6;
      if (shouldEnd) {
        declareEndGame(state, pIdx);
        return { action: 'DECLARE_END_GAME', playerIndex: pIdx, buys };
      }
    }

    endTurn(state, pIdx);
    return { action: 'BUY_AND_END_TURN', playerIndex: pIdx, buys };
  }

  throw new Error(`Unexpected phase in executeBotStep: ${state.phase}`);
}
