/**
 * SLOPCORP Browser UI Controller
 * Renders the 12x9 compute grid, Market & Cap Table matrix, hover-to-preview rack,
 * one-screen merger drawer, Pitch Deck modal, and animated bot turn loop.
 */

import {
  BOT_ARCHETYPES,
  COMPANIES,
  COMPANY_MAP,
  PITCH_DECK_SLIDES,
  getSharePrice,
} from '../data/theme.js';
import {
  COLS,
  MAX_BUYS_PER_TURN,
  PHASES,
  ROWS,
  buyStock,
  canDeclareEndGame,
  chooseFounder,
  chooseMergerSurvivor,
  chooseNextDefunct,
  classifyTile,
  clearEvents,
  createGame,
  declareEndGame,
  discardDeadTile,
  endTurn,
  getPlayerNetWorth,
  hasAnyActionableTile,
  placeTile,
  resolveMergerStock,
  skipTilePlacement,
  tileId,
} from '../engine/game.js';
import { executeBotStep } from '../engine/bots.js';
import { sound } from './audio.js';

const HUMAN_INDEX = 0;

let gameState = null;
let hoveredTile = null;
let mobileSelectedTile = null;
let lastPlacedTile = null;
let botTimer = null;
let bannerTimer = null;
let fastMode = false;
let pitchSlideIdx = 0;

// Merger stepper state
let mergerAlloc = { sell: 0, trade: 0, hold: 0 };

// DOM references
const el = {
  playerStrip: document.getElementById('player-strip'),
  turnBadge: document.getElementById('turn-badge'),
  phasePrompt: document.getElementById('phase-prompt'),
  deckCounter: document.getElementById('deck-counter'),
  boardGrid: document.getElementById('board-grid'),
  handRack: document.getElementById('hand-rack'),
  previewReadout: document.getElementById('preview-readout'),
  btnSkipTile: document.getElementById('btn-skip-tile'),
  marketMatrix: document.getElementById('market-matrix'),
  buyCounter: document.getElementById('buy-counter'),
  actionHint: document.getElementById('action-hint'),
  btnEndTurn: document.getElementById('btn-end-turn'),
  tickerLog: document.getElementById('ticker-log'),
  btnIpo: document.getElementById('btn-ipo'),
  btnSpeed: document.getElementById('btn-speed'),
  btnMute: document.getElementById('btn-mute'),
  btnPitch: document.getElementById('btn-pitch'),
  btnNewGame: document.getElementById('btn-new-game'),
  captureBanner: document.getElementById('capture-banner'),
  captureHeadline: document.getElementById('capture-headline'),
  btnCloseBanner: document.getElementById('btn-close-banner'),
  // Modals
  modalPicker: document.getElementById('modal-picker'),
  pickerKicker: document.getElementById('picker-kicker'),
  pickerTitle: document.getElementById('picker-title'),
  pickerSubtitle: document.getElementById('picker-subtitle'),
  pickerOptions: document.getElementById('picker-options'),
  modalMerger: document.getElementById('modal-merger'),
  mergerTitle: document.getElementById('merger-title'),
  mergerPricePill: document.getElementById('merger-price-pill'),
  mergerBonuses: document.getElementById('merger-bonuses'),
  mergerPlayerPrompt: document.getElementById('merger-player-prompt'),
  sellUnitPrice: document.getElementById('sell-unit-price'),
  tradeSurvivorLbl: document.getElementById('trade-survivor-lbl'),
  valSell: document.getElementById('val-sell'),
  valTrade: document.getElementById('val-trade'),
  valHold: document.getElementById('val-hold'),
  mergerCashPreview: document.getElementById('merger-cash-preview'),
  mergerSharePreview: document.getElementById('merger-share-preview'),
  btnConfirmMerger: document.getElementById('btn-confirm-merger'),
  presetSellAll: document.getElementById('preset-sell-all'),
  presetMaxTrade: document.getElementById('preset-max-trade'),
  presetHoldAll: document.getElementById('preset-hold-all'),
  modalPitch: document.getElementById('modal-pitch'),
  pitchKicker: document.getElementById('pitch-kicker'),
  pitchTitle: document.getElementById('pitch-title'),
  pitchSlideNum: document.getElementById('pitch-slide-num'),
  pitchSubtitle: document.getElementById('pitch-subtitle'),
  pitchBullets: document.getElementById('pitch-bullets'),
  pitchDots: document.getElementById('pitch-dots'),
  btnPitchSkip: document.getElementById('btn-pitch-skip'),
  btnPitchPrev: document.getElementById('btn-pitch-prev'),
  btnPitchNext: document.getElementById('btn-pitch-next'),
  modalNewGame: document.getElementById('modal-new-game'),
  btnCloseNewGame: document.getElementById('btn-close-new-game'),
  ngPlayerName: document.getElementById('ng-player-name'),
  ngPlayerCount: document.getElementById('ng-player-count'),
  ngBotsList: document.getElementById('ng-bots-list'),
  btnStartRound: document.getElementById('btn-start-round'),
  modalGameOver: document.getElementById('modal-gameover'),
  gameoverTitle: document.getElementById('gameover-title'),
  gameoverStandings: document.getElementById('gameover-standings'),
  gameoverPayouts: document.getElementById('gameover-payouts'),
  btnGameOverNew: document.getElementById('btn-gameover-new'),
};

function isCoarsePointer() {
  return window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
}

function formatMoney(n) {
  return `$${Number(n).toLocaleString()}`;
}

function getPreviewBadgeInfo(tid) {
  const cls = classifyTile(gameState, tid);
  if (cls.type === 'SEED') return { label: 'SEED', kind: 'seed', desc: `${tid}: Isolated Seed Startup` };
  if (cls.type === 'FOUND') return { label: 'FOUNDS', kind: 'found', desc: `${tid}: Incorporates New Company (+1 Share)` };
  if (cls.type === 'GROW') {
    const c = COMPANY_MAP[cls.companyId];
    return { label: `GROWS ${c.abbr}`, kind: 'grow', desc: `${tid}: Expands ${c.name}` };
  }
  if (cls.type === 'MERGE') {
    const names = cls.companies.map((id) => COMPANY_MAP[id].abbr).join('+');
    return { label: `MERGES ${names}`, kind: 'merge', desc: `${tid}: Acqui-Hire Merger (${names})` };
  }
  if (cls.type === 'DEAD') return { label: 'DEAD (11+)', kind: 'dead', desc: `${tid}: Dead Tile — Click to Discard & Replace` };
  return { label: 'BLOCKED', kind: 'blocked', desc: `${tid}: All 7 Companies Active (Temporarily Unplayable)` };
}

function showCaptureBanner(headline) {
  el.captureHeadline.textContent = headline;
  el.captureBanner.classList.remove('hidden');
  if (bannerTimer) clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => {
    el.captureBanner.classList.add('hidden');
  }, 9000);
}

function processEngineEvents() {
  const events = gameState.lastEvents || [];
  for (const ev of events) {
    if (ev.type === 'PLACE_SEED' || ev.type === 'GROW_COMPANY') {
      lastPlacedTile = ev.tileId;
      sound.place();
    } else if (ev.type === 'FOUND_COMPANY') {
      lastPlacedTile = ev.tileId;
      sound.found();
    } else if (ev.type === 'MERGER_TRIGGERED') {
      lastPlacedTile = ev.tileId;
      sound.merger();
    } else if (ev.type === 'MERGER_BONUSES') {
      sound.cash();
    } else if (ev.type === 'BUY_STOCK' || ev.type === 'STOCK_RESOLVED') {
      sound.click();
    } else if (ev.type === 'REGULATORY_CAPTURE') {
      sound.gavel();
      showCaptureBanner(ev.headline);
    } else if (ev.type === 'GAME_OVER') {
      sound.victory();
    }
  }
  clearEvents(gameState);
}

function isHumanTurnWaiting() {
  if (!gameState || gameState.phase === PHASES.GAME_OVER) return false;
  if (gameState.phase === PHASES.RESOLVE_MERGER_STOCK) {
    return gameState.merger?.shareholderQueue[0] === HUMAN_INDEX;
  }
  return gameState.activePlayerIndex === HUMAN_INDEX;
}

function scheduleBotIfNeeded() {
  if (botTimer) {
    clearTimeout(botTimer);
    botTimer = null;
  }
  if (!gameState || gameState.phase === PHASES.GAME_OVER) return;
  if (isHumanTurnWaiting()) return;

  const delay = fastMode ? 210 : 650;
  botTimer = setTimeout(() => {
    botTimer = null;
    if (!gameState || gameState.phase === PHASES.GAME_OVER) return;
    executeBotStep(gameState);
    processEngineEvents();
    render();
    scheduleBotIfNeeded();
  }, delay);
}

function startNewGame(playersConfig) {
  if (botTimer) {
    clearTimeout(botTimer);
    botTimer = null;
  }
  hoveredTile = null;
  mobileSelectedTile = null;
  lastPlacedTile = null;
  el.captureBanner.classList.add('hidden');
  gameState = createGame({ players: playersConfig });
  clearEvents(gameState);
  render();
  scheduleBotIfNeeded();
}

/* ---------------- Render Functions ---------------- */

function renderTopbar() {
  el.btnMute.textContent = sound.isMuted() ? 'SFX: OFF' : 'SFX: ON';
  el.btnSpeed.textContent = fastMode ? 'Speed: Fast' : 'Speed: Normal';

  // Player strip
  el.playerStrip.innerHTML = gameState.players
    .map((p, idx) => {
      const active =
        gameState.phase === PHASES.RESOLVE_MERGER_STOCK
          ? gameState.merger?.shareholderQueue[0] === idx
          : gameState.activePlayerIndex === idx;
      const nw = getPlayerNetWorth(gameState, idx);
      return `
        <div class="player-chip ${active ? 'active' : ''}">
          <span class="player-chip-name">${escapeHtml(p.name)}</span>
          <span class="player-chip-cash">${formatMoney(p.cash)}</span>
          <span class="player-chip-nw">NW ${formatMoney(nw)}</span>
        </div>
      `;
    })
    .join('');

  const showIpo =
    isHumanTurnWaiting() &&
    (gameState.phase === PHASES.PLACE_TILE || gameState.phase === PHASES.BUY_STOCK) &&
    canDeclareEndGame(gameState);
  el.btnIpo.classList.toggle('hidden', !showIpo);
}

function renderStatusBar() {
  el.turnBadge.textContent = `TURN ${gameState.turnNumber}`;
  el.deckCounter.textContent = `DECK: ${gameState.drawPile.length}`;

  const activePlayer = gameState.players[gameState.activePlayerIndex];
  let prompt = '';
  if (gameState.phase === PHASES.GAME_OVER) {
    prompt = 'IPO complete — bubble popped.';
  } else if (gameState.phase === PHASES.RESOLVE_MERGER_STOCK) {
    const qIdx = gameState.merger.shareholderQueue[0];
    const qPlayer = gameState.players[qIdx];
    const defName = COMPANY_MAP[gameState.merger.currentDefunct.companyId].name;
    prompt =
      qIdx === HUMAN_INDEX
        ? `Resolve your ${defName} shares in the merger drawer.`
        : `${qPlayer.name} is resolving ${defName} shares...`;
  } else if (activePlayer.isBot) {
    prompt = `${activePlayer.name} (${BOT_ARCHETYPES[activePlayer.archetype]?.label || 'AI'}) is operating...`;
  } else if (gameState.phase === PHASES.PLACE_TILE) {
    prompt = 'Your turn: Place 1 compute node tile onto the grid.';
  } else if (gameState.phase === PHASES.CHOOSE_FOUNDER) {
    prompt = 'Choose which AI startup to incorporate.';
  } else if (gameState.phase === PHASES.CHOOSE_MERGER_SURVIVOR) {
    prompt = 'Tie in cluster size — select the surviving company.';
  } else if (gameState.phase === PHASES.CHOOSE_NEXT_DEFUNCT) {
    prompt = 'Select which defunct company to settle next.';
  } else if (gameState.phase === PHASES.BUY_STOCK) {
    const left = MAX_BUYS_PER_TURN - gameState.sharesBoughtThisTurn;
    prompt = `Buy up to ${left} more share${left === 1 ? '' : 's'} or End Turn.`;
  }

  el.phasePrompt.textContent = prompt;
}

function renderBoard() {
  const humanHandSet = new Set(gameState.players[HUMAN_INDEX]?.hand || []);
  const activePreview = hoveredTile || mobileSelectedTile;
  const previewInfo =
    activePreview && !gameState.board[activePreview] ? getPreviewBadgeInfo(activePreview) : null;

  const cells = [];
  for (let r = 0; r < ROWS.length; r++) {
    for (let c = 1; c <= COLS; c++) {
      const id = tileId(c, r);
      const occupant = gameState.board[id];
      const isPreview = activePreview === id;
      const inHand = humanHandSet.has(id);

      let classes = ['board-cell'];
      let style = '';
      let inner = `<span>${id}</span>`;

      if (occupant === 'UNMERGED') {
        classes.push('unmerged');
      } else if (occupant && COMPANY_MAP[occupant]) {
        const comp = COMPANY_MAP[occupant];
        const compState = gameState.companies[occupant];
        classes.push('company-cell');
        if (compState.captured) classes.push('captured-cell');
        style = `background: ${comp.bgGlow}; border-color: ${compState.captured ? '#F59E0B' : comp.color}; --cell-glow: ${comp.bgGlow};`;
        inner = `
          ${compState.captured ? '<span class="cell-lock" title="Regulatory Capture (11+)">&#9733;</span>' : ''}
          <span>${id}</span>
          <span class="cell-abbr" style="color:${comp.color}">${comp.abbr}</span>
        `;
      } else if (inHand) {
        classes.push('in-hand-marker');
      }

      if (id === lastPlacedTile) {
        classes.push('last-placed');
      }

      if (isPreview && previewInfo) {
        classes.push('preview-target');
        if (previewInfo.kind === 'dead') classes.push('preview-dead');
        if (previewInfo.kind === 'merge') classes.push('preview-merge');
        const badgeCls =
          previewInfo.kind === 'dead' ? 'dead' : previewInfo.kind === 'merge' ? 'merge' : '';
        inner += `<span class="preview-float-badge ${badgeCls}">${escapeHtml(previewInfo.label)}</span>`;
      }

      cells.push(`<div class="${classes.join(' ')}" style="${style}" data-tile="${id}">${inner}</div>`);
    }
  }

  el.boardGrid.innerHTML = cells.join('');
}

function renderHandRack() {
  const human = gameState.players[HUMAN_INDEX];
  const canAct =
    gameState.activePlayerIndex === HUMAN_INDEX && gameState.phase === PHASES.PLACE_TILE;
  const activePreview = hoveredTile || mobileSelectedTile;

  if (activePreview && human.hand.includes(activePreview)) {
    const info = getPreviewBadgeInfo(activePreview);
    el.previewReadout.textContent =
      mobileSelectedTile === activePreview && isCoarsePointer()
        ? `Tap again: ${info.desc}`
        : info.desc;
  } else {
    el.previewReadout.textContent = canAct
      ? 'Hover a tile to preview market impact'
      : 'Waiting for current phase to finish...';
  }

  el.handRack.innerHTML = human.hand
    .map((tid) => {
      const info = getPreviewBadgeInfo(tid);
      const isSelected = mobileSelectedTile === tid;
      const clsList = ['tile-btn', `is-${info.kind}`];
      if (isSelected) clsList.push('mobile-selected');

      const disabled = !canAct || info.kind === 'blocked';
      return `
        <button
          class="${clsList.join(' ')}"
          data-hand-tile="${tid}"
          ${disabled ? 'disabled' : ''}
          title="${escapeHtml(info.desc)}"
        >
          <span class="tile-coord">${tid}</span>
          <span class="tile-tag">${escapeHtml(info.label)}</span>
        </button>
      `;
    })
    .join('');

  const mustSkip = canAct && !hasAnyActionableTile(gameState, HUMAN_INDEX);
  el.btnSkipTile.classList.toggle('hidden', !mustSkip);
}

function renderMarketMatrix() {
  const canBuyPhase =
    gameState.activePlayerIndex === HUMAN_INDEX && gameState.phase === PHASES.BUY_STOCK;
  const remainingBuys = MAX_BUYS_PER_TURN - gameState.sharesBoughtThisTurn;
  const humanCash = gameState.players[HUMAN_INDEX].cash;

  el.buyCounter.textContent = `BUY: ${gameState.sharesBoughtThisTurn} / ${MAX_BUYS_PER_TURN}`;

  const playerHeaders = gameState.players
    .map((p, idx) => `<th title="${escapeHtml(p.name)}">${idx === 0 ? 'YOU' : `B${idx}`}</th>`)
    .join('');

  const rowsHtml = COMPANIES.map((comp) => {
    const cs = gameState.companies[comp.id];
    const price = cs.active ? getSharePrice(comp.id, cs.size) : 0;
    const maxHolding = Math.max(0, ...gameState.players.map((p) => p.shares[comp.id] || 0));

    const playerCells = gameState.players
      .map((p) => {
        const count = p.shares[comp.id] || 0;
        const isLeader = count > 0 && count === maxHolding;
        return `<td class="mono ${isLeader ? 'share-leader' : 'muted'}">${count}</td>`;
      })
      .join('');

    const canBuyThis =
      canBuyPhase &&
      cs.active &&
      remainingBuys > 0 &&
      cs.bankShares > 0 &&
      humanCash >= price;

    return `
      <tr class="${cs.active ? '' : 'row-inactive'}">
        <td class="col-company">
          <div class="co-cell-wrap">
            <span class="co-dot" style="background:${comp.color}; box-shadow:0 0 6px ${comp.color}"></span>
            <span class="co-name">${comp.name}</span>
            <span class="co-tier">T${comp.tier}</span>
            ${cs.captured ? '<span class="safe-badge">SAFE</span>' : ''}
          </div>
        </td>
        <td class="mono">${cs.active ? cs.size : '—'}</td>
        <td class="mono">${cs.active ? formatMoney(price) : '—'}</td>
        <td class="mono muted">${cs.bankShares}</td>
        ${playerCells}
        <td>
          <button
            class="btn-buy-inline"
            data-buy-company="${comp.id}"
            ${canBuyThis ? '' : 'disabled'}
            title="${cs.active ? `Buy 1 share of ${comp.name} for ${formatMoney(price)}` : 'Inactive'}"
          >+Buy</button>
        </td>
      </tr>
    `;
  }).join('');

  el.marketMatrix.innerHTML = `
    <table class="matrix-table">
      <thead>
        <tr>
          <th class="col-company">STARTUP</th>
          <th>SZ</th>
          <th>PRICE</th>
          <th>BANK</th>
          ${playerHeaders}
          <th>BUY</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  `;

  el.btnEndTurn.disabled = !canBuyPhase;
  if (canBuyPhase) {
    el.actionHint.textContent =
      remainingBuys > 0
        ? `Click +Buy (${remainingBuys} left) or End Turn.`
        : 'Max 3 shares bought — End Turn to draw.';
  } else if (gameState.activePlayerIndex === HUMAN_INDEX) {
    el.actionHint.textContent = 'Complete tile action to unlock stock buying.';
  } else {
    el.actionHint.textContent = 'Bots are taking their turn...';
  }
}

function renderLog() {
  el.tickerLog.innerHTML = gameState.log
    .map(
      (entry) => `
      <div class="log-entry kind-${entry.kind}">
        <span class="log-turn">[T${entry.turn}]</span>
        <span class="log-msg">${escapeHtml(entry.message)}</span>
      </div>
    `
    )
    .join('');
}

function renderModals() {
  const humanTurn = gameState.activePlayerIndex === HUMAN_INDEX;

  // 1. Company Picker Modal (Founding / Survivor Tie / Next Defunct Tie)
  if (
    humanTurn &&
    (gameState.phase === PHASES.CHOOSE_FOUNDER ||
      gameState.phase === PHASES.CHOOSE_MERGER_SURVIVOR ||
      gameState.phase === PHASES.CHOOSE_NEXT_DEFUNCT)
  ) {
    let candidates = [];
    if (gameState.phase === PHASES.CHOOSE_FOUNDER) {
      el.pickerKicker.textContent = 'INCORPORATION';
      el.pickerTitle.textContent = 'Found an AI Startup';
      el.pickerSubtitle.textContent =
        'Choose an available startup to incorporate. You receive 1 free Founder Share if available.';
      candidates = COMPANIES.filter((c) => !gameState.companies[c.id].active).map((c) => c.id);
    } else if (gameState.phase === PHASES.CHOOSE_MERGER_SURVIVOR) {
      el.pickerKicker.textContent = 'MERGER TIE-BREAKER';
      el.pickerTitle.textContent = 'Select Surviving Giant';
      el.pickerSubtitle.textContent =
        'Multiple companies are tied for largest cluster. Pick which company survives the acqui-hire.';
      candidates = gameState.merger.survivorCandidates;
    } else {
      el.pickerKicker.textContent = 'DEFUNCT ORDER';
      el.pickerTitle.textContent = 'Select Next Company to Settle';
      el.pickerSubtitle.textContent =
        'Multiple defunct companies are tied in size. Pick which to pay out and resolve first.';
      candidates = gameState.merger.defunctCandidates;
    }

    el.pickerOptions.innerHTML = candidates
      .map((cid) => {
        const comp = COMPANY_MAP[cid];
        const cs = gameState.companies[cid];
        const priceLabel = cs.active
          ? `${cs.size} tiles • ${formatMoney(getSharePrice(cid, cs.size))}`
          : `Base ${formatMoney(comp.basePrice)} • ${cs.bankShares} sh left`;
        return `
          <button class="picker-option" data-pick-company="${cid}" style="--opt-color:${comp.color}">
            <div class="picker-opt-top">
              <span style="color:${comp.color}">${comp.name}</span>
              <span class="mono muted">T${comp.tier}</span>
            </div>
            <div class="mono" style="font-size:11px; color:#cbd5e1">${priceLabel}</div>
            <div class="picker-opt-tag">"${escapeHtml(comp.tagline)}"</div>
          </button>
        `;
      })
      .join('');

    el.modalPicker.classList.remove('hidden');
  } else {
    el.modalPicker.classList.add('hidden');
  }

  // 2. One-Screen Merger Drawer
  if (
    gameState.phase === PHASES.RESOLVE_MERGER_STOCK &&
    gameState.merger?.shareholderQueue[0] === HUMAN_INDEX
  ) {
    const m = gameState.merger;
    const defunctComp = COMPANY_MAP[m.currentDefunct.companyId];
    const survivorComp = COMPANY_MAP[m.survivorId];
    const owned = gameState.players[HUMAN_INDEX].shares[defunctComp.id] || 0;

    // Reset default allocation if out of sync with current owned count
    if (mergerAlloc.sell + mergerAlloc.trade + mergerAlloc.hold !== owned) {
      mergerAlloc = { sell: owned, trade: 0, hold: 0 };
    }

    el.mergerTitle.innerHTML = `<span style="color:${survivorComp.color}">${survivorComp.name}</span> acquires <span style="color:${defunctComp.color}">${defunctComp.name}</span>`;
    el.mergerPricePill.textContent = `${m.currentDefunct.preSize} tiles • ${formatMoney(m.currentDefunct.sharePrice)}/sh`;

    const awards = m.lastBonusReport?.awards || [];
    el.mergerBonuses.innerHTML = `
      <div class="mono muted" style="font-size:10px; margin-bottom:4px;">SHAREHOLDER BONUS PAYOUTS (${defunctComp.name})</div>
      ${
        awards.length
          ? awards
              .map(
                (a) => `
          <div class="bonus-row">
            <span><strong>${escapeHtml(a.name)}</strong> (${a.shares} sh — ${escapeHtml(a.rankLabel)})</span>
            <span class="bonus-amt">+${formatMoney(a.amount)}</span>
          </div>
        `
              )
              .join('')
          : '<div class="muted">No shareholders received bonuses.</div>'
      }
    `;

    el.mergerPlayerPrompt.textContent = `Your ${defunctComp.name} Position: ${owned} share${owned === 1 ? '' : 's'}`;
    el.sellUnitPrice.textContent = `@ ${formatMoney(m.currentDefunct.sharePrice)}`;
    el.tradeSurvivorLbl.textContent = `-> ${survivorComp.abbr} (${gameState.companies[survivorComp.id].bankShares} bank)`;
    updateMergerStepperDisplay();
    el.modalMerger.classList.remove('hidden');
  } else {
    el.modalMerger.classList.add('hidden');
  }

  // 3. Game Over Modal
  if (gameState.phase === PHASES.GAME_OVER && gameState.finalResults) {
    const res = gameState.finalResults;
    const winner = res.standings[0];
    el.gameoverTitle.textContent = `${winner.name} Wins with ${formatMoney(winner.finalCash)}!`;

    el.gameoverStandings.innerHTML = res.standings
      .map(
        (s, idx) => `
      <div class="standing-row ${idx === 0 ? 'rank-1' : ''}">
        <span><strong>#${idx + 1}</strong> ${escapeHtml(s.name)}</span>
        <span class="mono" style="font-weight:700; color:${idx === 0 ? '#fbbf24' : '#34d399'}">${formatMoney(s.finalCash)}</span>
      </div>
    `
      )
      .join('');

    el.gameoverPayouts.innerHTML = res.companyPayouts
      .map(
        (cp) => `
      <div style="margin-bottom:6px;">
        <strong>${escapeHtml(cp.name)}</strong> (${cp.size} tiles @ ${formatMoney(cp.sharePrice)}):
        ${cp.awards.map((a) => `${escapeHtml(a.name)} +${formatMoney(a.amount)}`).join(', ') || 'No bonuses'}
      </div>
    `
      )
      .join('');

    el.modalGameOver.classList.remove('hidden');
  } else {
    el.modalGameOver.classList.add('hidden');
  }
}

function updateMergerStepperDisplay() {
  if (!gameState.merger?.currentDefunct) return;
  const price = gameState.merger.currentDefunct.sharePrice;
  const survivorAbbr = COMPANY_MAP[gameState.merger.survivorId].abbr;
  el.valSell.textContent = mergerAlloc.sell;
  el.valTrade.textContent = mergerAlloc.trade;
  el.valHold.textContent = mergerAlloc.hold;
  el.mergerCashPreview.textContent = `Cash: +${formatMoney(mergerAlloc.sell * price)}`;
  el.mergerSharePreview.textContent = `${survivorAbbr}: +${mergerAlloc.trade / 2} sh`;
}

function adjustMergerAlloc(action, delta) {
  const m = gameState.merger;
  if (!m?.currentDefunct) return;
  const owned = gameState.players[HUMAN_INDEX].shares[m.currentDefunct.companyId] || 0;
  const bankSurvivor = gameState.companies[m.survivorId].bankShares;

  let { sell, trade } = mergerAlloc;
  if (action === 'sell') {
    sell = Math.max(0, Math.min(owned - trade, sell + delta));
  } else if (action === 'trade') {
    const maxTrade = Math.min(owned - (owned % 2), bankSurvivor * 2);
    trade = Math.max(0, Math.min(maxTrade, trade + delta));
    if (trade + sell > owned) {
      sell = owned - trade;
    }
  }
  const hold = owned - sell - trade;
  mergerAlloc = { sell, trade, hold };
  sound.click();
  updateMergerStepperDisplay();
}

function renderPitchSlide() {
  const slide = PITCH_DECK_SLIDES[pitchSlideIdx];
  el.pitchKicker.textContent = `SEED ROUND PITCH DECK // ${slide.kicker}`;
  el.pitchTitle.textContent = slide.title;
  el.pitchSlideNum.textContent = slide.slide;
  el.pitchSubtitle.textContent = slide.subtitle;
  el.pitchBullets.innerHTML = slide.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('');
  el.pitchDots.innerHTML = PITCH_DECK_SLIDES.map(
    (_, idx) => `<span class="pitch-dot ${idx === pitchSlideIdx ? 'active' : ''}"></span>`
  ).join('');
  el.btnPitchPrev.disabled = pitchSlideIdx === 0;
  el.btnPitchNext.textContent =
    pitchSlideIdx === PITCH_DECK_SLIDES.length - 1 ? 'Start Playing' : 'Next \u2192';
}

function renderBotsConfigRows() {
  const count = Number(el.ngPlayerCount.value);
  const defaults = ['Bot_Speculator', 'Bot_Shark', 'Bot_Monopolist', 'Bot_Shark', 'Bot_Monopolist'];
  const rows = [];
  for (let i = 1; i < count; i++) {
    const def = defaults[(i - 1) % defaults.length];
    const options = Object.values(BOT_ARCHETYPES)
      .map(
        (a) =>
          `<option value="${a.id}" ${a.id === def ? 'selected' : ''}>${a.id} — ${a.description}</option>`
      )
      .join('');
    rows.push(`
      <div class="bot-config-row">
        <span class="mono" style="font-size:12px;">Seat ${i + 1}</span>
        <select data-bot-seat="${i}">${options}</select>
      </div>
    `);
  }
  el.ngBotsList.innerHTML = rows.join('');
}

function render() {
  renderTopbar();
  renderStatusBar();
  renderBoard();
  renderHandRack();
  renderMarketMatrix();
  renderLog();
  renderModals();
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/* ---------------- Event Listeners ---------------- */

el.handRack.addEventListener('mouseover', (e) => {
  const btn = e.target.closest('[data-hand-tile]');
  if (!btn) return;
  const tid = btn.dataset.handTile;
  if (hoveredTile !== tid) {
    hoveredTile = tid;
    renderBoard();
    renderHandRack();
  }
});

el.handRack.addEventListener('mouseleave', () => {
  if (hoveredTile) {
    hoveredTile = null;
    renderBoard();
    renderHandRack();
  }
});

el.handRack.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-hand-tile]');
  if (!btn || btn.disabled) return;
  const tid = btn.dataset.handTile;

  // Touch tap-once-to-preview, tap-twice-to-place
  if (isCoarsePointer() && mobileSelectedTile !== tid) {
    mobileSelectedTile = tid;
    hoveredTile = tid;
    sound.click();
    renderBoard();
    renderHandRack();
    return;
  }

  mobileSelectedTile = null;
  hoveredTile = null;
  const cls = classifyTile(gameState, tid);
  try {
    if (cls.type === 'DEAD') {
      discardDeadTile(gameState, HUMAN_INDEX, tid);
      sound.click();
    } else {
      placeTile(gameState, HUMAN_INDEX, tid);
    }
    processEngineEvents();
    render();
    scheduleBotIfNeeded();
  } catch (err) {
    sound.error();
    console.warn(err.message);
  }
});

el.btnSkipTile.addEventListener('click', () => {
  try {
    skipTilePlacement(gameState, HUMAN_INDEX);
    sound.click();
    processEngineEvents();
    render();
  } catch (err) {
    sound.error();
    console.warn(err.message);
  }
});

el.marketMatrix.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-buy-company]');
  if (!btn || btn.disabled) return;
  const cid = btn.dataset.buyCompany;
  try {
    buyStock(gameState, HUMAN_INDEX, cid, 1);
    processEngineEvents();
    render();
  } catch (err) {
    sound.error();
    console.warn(err.message);
  }
});

el.btnEndTurn.addEventListener('click', () => {
  try {
    endTurn(gameState, HUMAN_INDEX);
    sound.click();
    processEngineEvents();
    render();
    scheduleBotIfNeeded();
  } catch (err) {
    sound.error();
    console.warn(err.message);
  }
});

el.btnIpo.addEventListener('click', () => {
  try {
    declareEndGame(gameState, HUMAN_INDEX);
    processEngineEvents();
    render();
  } catch (err) {
    sound.error();
    console.warn(err.message);
  }
});

el.pickerOptions.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-pick-company]');
  if (!btn) return;
  const cid = btn.dataset.pickCompany;
  try {
    if (gameState.phase === PHASES.CHOOSE_FOUNDER) {
      chooseFounder(gameState, HUMAN_INDEX, cid);
    } else if (gameState.phase === PHASES.CHOOSE_MERGER_SURVIVOR) {
      chooseMergerSurvivor(gameState, HUMAN_INDEX, cid);
    } else if (gameState.phase === PHASES.CHOOSE_NEXT_DEFUNCT) {
      chooseNextDefunct(gameState, HUMAN_INDEX, cid);
    }
    processEngineEvents();
    render();
    scheduleBotIfNeeded();
  } catch (err) {
    sound.error();
    console.warn(err.message);
  }
});

// Merger drawer controls
el.modalMerger.addEventListener('click', (e) => {
  const stepBtn = e.target.closest('.btn-step');
  if (stepBtn) {
    adjustMergerAlloc(stepBtn.dataset.action, Number(stepBtn.dataset.delta));
  }
});

el.presetSellAll.addEventListener('click', () => {
  const owned = gameState.players[HUMAN_INDEX].shares[gameState.merger.currentDefunct.companyId] || 0;
  mergerAlloc = { sell: owned, trade: 0, hold: 0 };
  sound.click();
  updateMergerStepperDisplay();
});

el.presetMaxTrade.addEventListener('click', () => {
  const m = gameState.merger;
  const owned = gameState.players[HUMAN_INDEX].shares[m.currentDefunct.companyId] || 0;
  const bank = gameState.companies[m.survivorId].bankShares;
  const trade = Math.min(owned - (owned % 2), bank * 2);
  mergerAlloc = { trade, sell: owned - trade, hold: 0 };
  sound.click();
  updateMergerStepperDisplay();
});

el.presetHoldAll.addEventListener('click', () => {
  const owned = gameState.players[HUMAN_INDEX].shares[gameState.merger.currentDefunct.companyId] || 0;
  mergerAlloc = { sell: 0, trade: 0, hold: owned };
  sound.click();
  updateMergerStepperDisplay();
});

el.btnConfirmMerger.addEventListener('click', () => {
  try {
    resolveMergerStock(gameState, HUMAN_INDEX, mergerAlloc);
    mergerAlloc = { sell: 0, trade: 0, hold: 0 };
    processEngineEvents();
    render();
    scheduleBotIfNeeded();
  } catch (err) {
    sound.error();
    console.warn(err.message);
  }
});

// Topbar controls
el.btnSpeed.addEventListener('click', () => {
  fastMode = !fastMode;
  sound.click();
  renderTopbar();
});

el.btnMute.addEventListener('click', () => {
  sound.toggleMute();
  if (!sound.isMuted()) sound.click();
  renderTopbar();
});

el.btnCloseBanner.addEventListener('click', () => {
  el.captureBanner.classList.add('hidden');
});

// Pitch Deck Modal
el.btnPitch.addEventListener('click', () => {
  pitchSlideIdx = 0;
  sound.click();
  renderPitchSlide();
  el.modalPitch.classList.remove('hidden');
});

el.btnPitchSkip.addEventListener('click', () => {
  sound.click();
  el.modalPitch.classList.add('hidden');
});

el.btnPitchPrev.addEventListener('click', () => {
  if (pitchSlideIdx > 0) {
    pitchSlideIdx--;
    sound.click();
    renderPitchSlide();
  }
});

el.btnPitchNext.addEventListener('click', () => {
  sound.click();
  if (pitchSlideIdx < PITCH_DECK_SLIDES.length - 1) {
    pitchSlideIdx++;
    renderPitchSlide();
  } else {
    el.modalPitch.classList.add('hidden');
  }
});

window.addEventListener('keydown', (e) => {
  if (el.modalPitch.classList.contains('hidden')) return;
  if (e.key === 'ArrowRight') el.btnPitchNext.click();
  else if (e.key === 'ArrowLeft') el.btnPitchPrev.click();
  else if (e.key === 'Escape') el.btnPitchSkip.click();
});

// New Game Modal
el.btnNewGame.addEventListener('click', () => {
  sound.click();
  renderBotsConfigRows();
  el.modalNewGame.classList.remove('hidden');
});

el.btnCloseNewGame.addEventListener('click', () => {
  el.modalNewGame.classList.add('hidden');
});

el.ngPlayerCount.addEventListener('change', renderBotsConfigRows);

el.btnStartRound.addEventListener('click', () => {
  const humanName = el.ngPlayerName.value.trim() || 'You (VC)';
  const players = [{ id: 'p1', name: humanName, isBot: false }];
  const selects = el.ngBotsList.querySelectorAll('select[data-bot-seat]');
  selects.forEach((sel, idx) => {
    const arch = sel.value;
    players.push({
      id: `p${idx + 2}`,
      name: `${arch}_${idx + 1}`,
      isBot: true,
      archetype: arch,
    });
  });
  sound.found();
  el.modalNewGame.classList.add('hidden');
  startNewGame(players);
});

el.btnGameOverNew.addEventListener('click', () => {
  el.modalGameOver.classList.add('hidden');
  renderBotsConfigRows();
  el.modalNewGame.classList.remove('hidden');
});

// Initialize default 4-player game (1 Human + 3 Distinct Bot Archetypes)
startNewGame([
  { id: 'p1', name: 'You (VC)', isBot: false },
  { id: 'p2', name: 'Speculator_AI', isBot: true, archetype: 'Bot_Speculator' },
  { id: 'p3', name: 'Shark_AI', isBot: true, archetype: 'Bot_Shark' },
  { id: 'p4', name: 'Monopolist_AI', isBot: true, archetype: 'Bot_Monopolist' },
]);
