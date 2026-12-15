/**
 * SLOPCORP Browser UI Controller
 * Supports both Solo vs. Bots (local pure engine) and Real-Time Multiplayer (Cloudflare Durable Objects).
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

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SOLO_BOT_QUIPS = [
  'Our burn rate is a feature, not a bug.',
  'Wait until you see our Series C deck.',
  'Calling Congress now to demand compute licensing.',
  '100% gross margin if you ignore inference costs.',
  'We pivoted to agents 4 minutes ago.',
  'Buyout or bust.',
];

let mode = 'solo'; // 'solo' | 'mp'
let gameState = null;
let hoveredTile = null;
let mobileSelectedTile = null;
let lastPlacedTile = null;
let botTimer = null;
let bannerTimer = null;
let fastMode = false;
let pitchSlideIdx = 0;

// Wire / Chat state
let activeWireTab = 'feed'; // 'feed' | 'chat'
let chatMessages = [];
let unreadChatCount = 0;

// Merger stepper state
let mergerAlloc = { sell: 0, trade: 0, hold: 0 };

// Multiplayer client state
const mp = {
  ws: null,
  roomCode: null,
  playerId: null,
  hostId: null,
  status: 'DISCONNECTED', // 'DISCONNECTED' | 'CONNECTING' | 'LOBBY' | 'PLAYING'
  seats: [],
  reconnectTimer: null,
  reconnectAttempts: 0,
  intentionalClose: false,
};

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
  tabFeed: document.getElementById('tab-feed'),
  tabChat: document.getElementById('tab-chat'),
  chatUnreadBadge: document.getElementById('chat-unread-badge'),
  chatView: document.getElementById('chat-view'),
  chatMessages: document.getElementById('chat-messages'),
  chatForm: document.getElementById('chat-form'),
  chatInput: document.getElementById('chat-input'),
  btnRoomPill: document.getElementById('btn-room-pill'),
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
  modeTabSolo: document.getElementById('mode-tab-solo'),
  modeTabMp: document.getElementById('mode-tab-mp'),
  paneSolo: document.getElementById('pane-solo'),
  paneMp: document.getElementById('pane-mp'),
  ngPlayerName: document.getElementById('ng-player-name'),
  ngPlayerCount: document.getElementById('ng-player-count'),
  ngBotsList: document.getElementById('ng-bots-list'),
  btnStartRound: document.getElementById('btn-start-round'),
  mpStatus: document.getElementById('mp-status'),
  mpEntry: document.getElementById('mp-entry'),
  mpPlayerName: document.getElementById('mp-player-name'),
  btnMpCreate: document.getElementById('btn-mp-create'),
  mpJoinCode: document.getElementById('mp-join-code'),
  btnMpJoin: document.getElementById('btn-mp-join'),
  mpLobby: document.getElementById('mp-lobby'),
  mpLobbyCode: document.getElementById('mp-lobby-code'),
  btnMpCopyLink: document.getElementById('btn-mp-copy-link'),
  mpSeatsList: document.getElementById('mp-seats-list'),
  mpHostControls: document.getElementById('mp-host-controls'),
  mpBotArchetype: document.getElementById('mp-bot-archetype'),
  btnMpAddBot: document.getElementById('btn-mp-add-bot'),
  btnMpLeave: document.getElementById('btn-mp-leave'),
  btnMpStart: document.getElementById('btn-mp-start'),
  modalGameOver: document.getElementById('modal-gameover'),
  gameoverTitle: document.getElementById('gameover-title'),
  gameoverStandings: document.getElementById('gameover-standings'),
  gameoverPayouts: document.getElementById('gameover-payouts'),
  btnGameOverRematch: document.getElementById('btn-gameover-rematch'),
  btnGameOverNew: document.getElementById('btn-gameover-new'),
};

function isCoarsePointer() {
  return window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
}

function formatMoney(n) {
  return `$${Number(n).toLocaleString()}`;
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function getMyPlayerIndex() {
  if (!gameState) return 0;
  if (mode === 'solo') return 0;
  const idx = gameState.players.findIndex((p) => p.id === mp.playerId);
  return idx >= 0 ? idx : 0;
}

function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code;
}

function getWsUrl(code) {
  if (window.location.hostname.endsWith('.pages.dev')) {
    return `wss://slopcorp.jonreed.workers.dev/api/room/${code}`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/api/room/${code}`;
}

function getInviteUrl(code) {
  if (window.location.hostname.endsWith('.pages.dev')) {
    return `https://slopcorp.pages.dev/?room=${code}`;
  }
  return `${window.location.origin}/?room=${code}`;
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
    return { label: `MERGES ${names}`, kind: 'merge', desc: `${tid}: Acquisition Merger (${names})` };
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

function processEvents(events) {
  for (const ev of events || []) {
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
}

function isHumanTurnWaiting() {
  if (!gameState || gameState.phase === PHASES.GAME_OVER) return false;
  const myIdx = getMyPlayerIndex();
  if (gameState.phase === PHASES.RESOLVE_MERGER_STOCK) {
    return gameState.merger?.shareholderQueue[0] === myIdx;
  }
  return gameState.activePlayerIndex === myIdx;
}

/* ---------------- Solo Mode Engine Loop ---------------- */

function scheduleBotIfNeeded() {
  if (mode !== 'solo') return;
  if (botTimer) {
    clearTimeout(botTimer);
    botTimer = null;
  }
  if (!gameState || gameState.phase === PHASES.GAME_OVER) return;
  if (isHumanTurnWaiting()) return;

  const delay = fastMode ? 210 : 650;
  botTimer = setTimeout(() => {
    botTimer = null;
    if (mode !== 'solo' || !gameState || gameState.phase === PHASES.GAME_OVER) return;
    executeBotStep(gameState);
    const events = [...(gameState.lastEvents || [])];
    clearEvents(gameState);
    processEvents(events);
    render();
    scheduleBotIfNeeded();
  }, delay);
}

function startSoloGame(playersConfig) {
  disconnectMultiplayer();
  mode = 'solo';
  if (botTimer) {
    clearTimeout(botTimer);
    botTimer = null;
  }
  hoveredTile = null;
  mobileSelectedTile = null;
  lastPlacedTile = null;
  chatMessages = [
    {
      id: 'sys-solo',
      senderName: 'DEAL ROOM',
      senderColor: '#38BDF8',
      text: 'Solo terminal live. Bots are listening on the wire.',
      timestamp: Date.now(),
    },
  ];
  unreadChatCount = 0;
  el.captureBanner.classList.add('hidden');
  gameState = createGame({ players: playersConfig });
  clearEvents(gameState);
  render();
  scheduleBotIfNeeded();
}

/* ---------------- Multiplayer WebSocket Client ---------------- */

function setMpStatus(text, isError = false) {
  if (!text) {
    el.mpStatus.classList.add('hidden');
    el.mpStatus.textContent = '';
    return;
  }
  el.mpStatus.textContent = text;
  el.mpStatus.classList.remove('hidden');
  el.mpStatus.classList.toggle('error', isError);
}

function disconnectMultiplayer() {
  mp.intentionalClose = true;
  if (mp.reconnectTimer) {
    clearTimeout(mp.reconnectTimer);
    mp.reconnectTimer = null;
  }
  if (mp.ws) {
    try {
      mp.ws.close(1000, 'Left room');
    } catch {
      // ignore
    }
    mp.ws = null;
  }
  mp.roomCode = null;
  mp.playerId = null;
  mp.hostId = null;
  mp.status = 'DISCONNECTED';
  mp.seats = [];
  setMpStatus('');
  updateUrlRoomParam(null);
}

function updateUrlRoomParam(code) {
  try {
    const url = new URL(window.location.href);
    if (code) url.searchParams.set('room', code);
    else url.searchParams.delete('room');
    window.history.replaceState({}, '', url.toString());
  } catch {
    // ignore
  }
}

function connectToRoom(code, displayName) {
  const cleanCode = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  if (cleanCode.length !== 4) {
    setMpStatus('Enter a valid 4-character room code.', true);
    return;
  }

  const cleanName = (displayName || '').trim().slice(0, 16) || 'Founder';
  try {
    localStorage.setItem('slopcorp_name', cleanName);
  } catch {
    // ignore
  }

  if (mp.ws) {
    mp.intentionalClose = true;
    try {
      mp.ws.close();
    } catch {
      // ignore
    }
    mp.ws = null;
  }

  mp.intentionalClose = false;
  mp.roomCode = cleanCode;
  mp.status = 'CONNECTING';
  try {
    mp.playerId = localStorage.getItem(`slopcorp_pid_${cleanCode}`) || null;
  } catch {
    mp.playerId = null;
  }

  setMpStatus(`Connecting to room ${cleanCode}...`);
  const ws = new WebSocket(getWsUrl(cleanCode));
  mp.ws = ws;

  ws.addEventListener('open', () => {
    mp.reconnectAttempts = 0;
    setMpStatus('');
    ws.send(
      JSON.stringify({
        type: 'JOIN',
        playerId: mp.playerId,
        name: cleanName,
      })
    );
  });

  ws.addEventListener('message', (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }

    if (msg.type === 'WELCOME') {
      mode = 'mp';
      if (botTimer) {
        clearTimeout(botTimer);
        botTimer = null;
      }
      mp.playerId = msg.playerId;
      mp.roomCode = msg.roomCode;
      try {
        localStorage.setItem(`slopcorp_pid_${msg.roomCode}`, msg.playerId);
      } catch {
        // ignore
      }
      updateUrlRoomParam(msg.roomCode);
      return;
    }

    if (msg.type === 'STATE') {
      mode = 'mp';
      mp.roomCode = msg.roomCode;
      mp.hostId = msg.hostId;
      mp.status = msg.status;
      mp.seats = msg.seats || [];
      fastMode = msg.speed === 'fast';

      if (msg.status === 'PLAYING' && msg.gameState) {
        gameState = msg.gameState;
        processEvents(msg.events || []);
        if (!el.modalNewGame.classList.contains('hidden')) {
          el.modalNewGame.classList.add('hidden');
        }
      } else if (msg.status === 'LOBBY') {
        el.modalGameOver.classList.add('hidden');
        if (el.modalNewGame.classList.contains('hidden')) {
          openNewGameModal('mp');
        }
      }

      render();
      return;
    }

    if (msg.type === 'CHAT_HISTORY') {
      chatMessages = msg.messages || [];
      renderChat();
      return;
    }

    if (msg.type === 'CHAT') {
      if (msg.message) {
        chatMessages.push(msg.message);
        if (chatMessages.length > 50) chatMessages = chatMessages.slice(-50);
        if (activeWireTab !== 'chat') {
          unreadChatCount++;
        }
        if (msg.message.senderId !== mp.playerId) {
          sound.chat();
        }
        renderChat();
      }
      return;
    }

    if (msg.type === 'SESSION_MOVED') {
      mp.intentionalClose = true;
      sound.error();
      setMpStatus(msg.message || 'Your seat was opened on another device.', true);
      openNewGameModal('mp');
      return;
    }

    if (msg.type === 'ERROR') {
      sound.error();
      setMpStatus(msg.message || 'Server error', true);
    }
  });

  ws.addEventListener('close', () => {
    if (mp.ws !== ws) return;
    mp.ws = null;
    if (mp.intentionalClose) return;

    mp.status = 'CONNECTING';
    const delay = Math.min(8000, 800 * Math.pow(1.6, mp.reconnectAttempts));
    mp.reconnectAttempts++;
    setMpStatus(`Connection lost. Reconnecting to ${cleanCode}...`, true);
    mp.reconnectTimer = setTimeout(() => {
      connectToRoom(cleanCode, cleanName);
    }, delay);
  });
}

function sendMp(payload) {
  if (mp.ws && mp.ws.readyState === WebSocket.OPEN) {
    mp.ws.send(JSON.stringify(payload));
  } else {
    sound.error();
    setMpStatus('Not connected to room server.', true);
  }
}

/* ---------------- Unified Action Dispatcher ---------------- */

function dispatchAction(action, payload = {}) {
  if (mode === 'mp') {
    sendMp({ type: 'ACTION', action, ...payload });
    return;
  }

  const myIdx = getMyPlayerIndex();
  try {
    switch (action) {
      case 'PLACE_TILE':
        placeTile(gameState, myIdx, payload.tileId);
        break;
      case 'DISCARD_DEAD':
        discardDeadTile(gameState, myIdx, payload.tileId);
        sound.click();
        break;
      case 'SKIP_TILE':
        skipTilePlacement(gameState, myIdx);
        sound.click();
        break;
      case 'CHOOSE_FOUNDER':
        chooseFounder(gameState, myIdx, payload.companyId);
        break;
      case 'CHOOSE_MERGER_SURVIVOR':
        chooseMergerSurvivor(gameState, myIdx, payload.companyId);
        break;
      case 'CHOOSE_NEXT_DEFUNCT':
        chooseNextDefunct(gameState, myIdx, payload.companyId);
        break;
      case 'RESOLVE_MERGER_STOCK':
        resolveMergerStock(gameState, myIdx, payload.allocation);
        break;
      case 'BUY_STOCK':
        buyStock(gameState, myIdx, payload.companyId, payload.qty ?? 1);
        break;
      case 'END_TURN':
        endTurn(gameState, myIdx);
        sound.click();
        break;
      case 'DECLARE_END_GAME':
        declareEndGame(gameState, myIdx);
        break;
    }

    const events = [...(gameState.lastEvents || [])];
    clearEvents(gameState);
    processEvents(events);
    render();
    scheduleBotIfNeeded();
  } catch (err) {
    sound.error();
    console.warn(err.message);
  }
}

/* ---------------- Render Functions ---------------- */

function renderTopbar() {
  el.btnMute.textContent = sound.isMuted() ? 'SFX: OFF' : 'SFX: ON';
  el.btnSpeed.textContent = fastMode ? 'Speed: Fast' : 'Speed: Normal';

  if (mode === 'mp' && mp.roomCode) {
    el.btnRoomPill.textContent = `ROOM: ${mp.roomCode}`;
    el.btnRoomPill.classList.remove('hidden');
  } else {
    el.btnRoomPill.classList.add('hidden');
  }

  el.playerStrip.innerHTML = gameState.players
    .map((p, idx) => {
      const active =
        gameState.phase === PHASES.RESOLVE_MERGER_STOCK
          ? gameState.merger?.shareholderQueue[0] === idx
          : gameState.activePlayerIndex === idx;
      const nw = getPlayerNetWorth(gameState, idx);
      const seat = mode === 'mp' ? mp.seats.find((s) => s.id === p.id) : null;
      const dotColor = seat?.color || null;
      const isOffline = seat && !seat.connected;
      return `
        <div class="player-chip ${active ? 'active' : ''} ${isOffline ? 'offline' : ''}">
          ${dotColor ? `<span class="seat-dot" style="background:${dotColor}"></span>` : ''}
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
  const deckCount = gameState.drawPileCount ?? gameState.drawPile.length;
  el.deckCounter.textContent = `DECK: ${deckCount}`;

  const myIdx = getMyPlayerIndex();
  const activePlayer = gameState.players[gameState.activePlayerIndex];
  let prompt = '';

  if (gameState.phase === PHASES.GAME_OVER) {
    prompt = 'IPO complete — bubble popped.';
  } else if (gameState.phase === PHASES.RESOLVE_MERGER_STOCK) {
    const qIdx = gameState.merger.shareholderQueue[0];
    const qPlayer = gameState.players[qIdx];
    const defName = COMPANY_MAP[gameState.merger.currentDefunct.companyId].name;
    prompt =
      qIdx === myIdx
        ? `Resolve your ${defName} shares in the merger drawer.`
        : `${qPlayer.name} is resolving ${defName} shares...`;
  } else if (activePlayer.isBot) {
    prompt = `${activePlayer.name} (${BOT_ARCHETYPES[activePlayer.archetype]?.label || 'AI'}) is operating...`;
  } else if (gameState.activePlayerIndex !== myIdx) {
    prompt = `Waiting for ${activePlayer.name}...`;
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
  const myIdx = getMyPlayerIndex();
  const myHandSet = new Set(gameState.players[myIdx]?.hand || []);
  const activePreview = hoveredTile || mobileSelectedTile;
  const previewInfo =
    activePreview && !gameState.board[activePreview] ? getPreviewBadgeInfo(activePreview) : null;

  const cells = [];
  for (let r = 0; r < ROWS.length; r++) {
    for (let c = 1; c <= COLS; c++) {
      const id = tileId(c, r);
      const occupant = gameState.board[id];
      const isPreview = activePreview === id;
      const inHand = myHandSet.has(id);

      const classes = ['board-cell'];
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

      if (id === lastPlacedTile) classes.push('last-placed');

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
  const myIdx = getMyPlayerIndex();
  const me = gameState.players[myIdx];
  const canAct =
    gameState.activePlayerIndex === myIdx && gameState.phase === PHASES.PLACE_TILE;
  const activePreview = hoveredTile || mobileSelectedTile;

  if (activePreview && me.hand.includes(activePreview)) {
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

  el.handRack.innerHTML = me.hand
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

  const mustSkip = canAct && !hasAnyActionableTile(gameState, myIdx);
  el.btnSkipTile.classList.toggle('hidden', !mustSkip);
}

function renderMarketMatrix() {
  const myIdx = getMyPlayerIndex();
  const canBuyPhase =
    gameState.activePlayerIndex === myIdx && gameState.phase === PHASES.BUY_STOCK;
  const remainingBuys = MAX_BUYS_PER_TURN - gameState.sharesBoughtThisTurn;
  const myCash = gameState.players[myIdx].cash;

  el.buyCounter.textContent = `BUY: ${gameState.sharesBoughtThisTurn} / ${MAX_BUYS_PER_TURN}`;

  const playerHeaders = gameState.players
    .map((p, idx) => {
      if (idx === myIdx) {
        return `<th class="col-you" title="${escapeHtml(p.name)}"><span class="you-col-pill">YOU</span></th>`;
      }
      const label = p.name.slice(0, 3).toUpperCase();
      return `<th title="${escapeHtml(p.name)}">${escapeHtml(label)}</th>`;
    })
    .join('');

  const rowsHtml = COMPANIES.map((comp) => {
    const cs = gameState.companies[comp.id];
    const price = cs.active ? getSharePrice(comp.id, cs.size) : 0;
    const maxHolding = Math.max(0, ...gameState.players.map((p) => p.shares[comp.id] || 0));

    const playerCells = gameState.players
      .map((p, idx) => {
        const count = p.shares[comp.id] || 0;
        const isLeader = count > 0 && count === maxHolding;
        if (idx === myIdx) {
          const cls = ['mono', 'col-you', count > 0 ? 'you-holding' : 'muted'];
          return `<td class="${cls.join(' ')}">${count}</td>`;
        }
        return `<td class="mono ${isLeader ? 'share-leader' : 'muted'}">${count}</td>`;
      })
      .join('');

    const canBuyThis =
      canBuyPhase &&
      cs.active &&
      remainingBuys > 0 &&
      cs.bankShares > 0 &&
      myCash >= price;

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
  } else if (gameState.activePlayerIndex === myIdx) {
    el.actionHint.textContent = 'Complete tile action to unlock stock buying.';
  } else {
    el.actionHint.textContent = `${gameState.players[gameState.activePlayerIndex].name} is acting...`;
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

function renderChat() {
  el.tabFeed.classList.toggle('active', activeWireTab === 'feed');
  el.tabChat.classList.toggle('active', activeWireTab === 'chat');
  el.tickerLog.classList.toggle('hidden', activeWireTab !== 'feed');
  el.chatView.classList.toggle('hidden', activeWireTab !== 'chat');

  if (unreadChatCount > 0 && activeWireTab !== 'chat') {
    el.chatUnreadBadge.textContent = unreadChatCount > 9 ? '9+' : String(unreadChatCount);
    el.chatUnreadBadge.classList.remove('hidden');
  } else {
    el.chatUnreadBadge.classList.add('hidden');
  }

  el.chatMessages.innerHTML = chatMessages
    .map((m) => {
      const time = new Date(m.timestamp || Date.now()).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      });
      return `
        <div class="chat-msg">
          <span class="chat-time">${time}</span>
          <span class="chat-sender" style="color:${m.senderColor || '#38BDF8'}">${escapeHtml(m.senderName)}:</span>
          <span class="chat-text">${escapeHtml(m.text)}</span>
        </div>
      `;
    })
    .join('');

  el.chatMessages.scrollTop = el.chatMessages.scrollHeight;
}

function renderLobby() {
  if (mode !== 'mp' || !mp.roomCode) {
    el.mpEntry.classList.remove('hidden');
    el.mpLobby.classList.add('hidden');
    return;
  }

  el.mpEntry.classList.add('hidden');
  el.mpLobby.classList.remove('hidden');
  el.mpLobbyCode.textContent = mp.roomCode;

  const isHost = mp.playerId === mp.hostId;
  el.mpSeatsList.innerHTML = mp.seats
    .map((s) => {
      const isMe = s.id === mp.playerId;
      const isRowHost = s.id === mp.hostId;
      return `
        <div class="mp-seat-row">
          <div class="mp-seat-left">
            <span class="online-dot ${s.connected ? 'online' : ''}"></span>
            <span class="seat-dot" style="background:${s.color}"></span>
            <span class="mp-seat-name">${escapeHtml(s.name)}</span>
            ${isMe ? '<span class="pill-mini">YOU</span>' : ''}
            ${isRowHost ? '<span class="pill-mini gold">HOST</span>' : ''}
            ${s.isBot ? `<span class="pill-mini">${BOT_ARCHETYPES[s.archetype]?.label || 'BOT'}</span>` : ''}
          </div>
          ${
            isHost && s.isBot && mp.status === 'LOBBY'
              ? `<button class="btn btn-xs btn-ghost" data-remove-bot="${s.id}">&times;</button>`
              : ''
          }
        </div>
      `;
    })
    .join('');

  const canAddBot = isHost && mp.status === 'LOBBY' && mp.seats.length < 6;
  el.mpHostControls.classList.toggle('hidden', !canAddBot);

  const canStart = isHost && mp.status === 'LOBBY' && mp.seats.length >= 2;
  el.btnMpStart.classList.toggle('hidden', !(isHost && mp.status === 'LOBBY'));
  el.btnMpStart.disabled = !canStart;
}

function renderModals() {
  const myIdx = getMyPlayerIndex();
  const myTurn = gameState.activePlayerIndex === myIdx;

  // 1. Company Picker Modal
  if (
    myTurn &&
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
        'Multiple companies are tied for largest cluster. Pick which company survives the acquisition.';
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
    gameState.merger?.shareholderQueue[0] === myIdx
  ) {
    const m = gameState.merger;
    const defunctComp = COMPANY_MAP[m.currentDefunct.companyId];
    const survivorComp = COMPANY_MAP[m.survivorId];
    const owned = gameState.players[myIdx].shares[defunctComp.id] || 0;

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
          <div class="bonus-row ${a.playerIndex === myIdx ? 'is-you' : ''}">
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
    el.mergerPlayerPrompt.classList.toggle('has-position', owned > 0);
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

    const isMpHost = mode === 'mp' && mp.playerId === mp.hostId;
    el.btnGameOverRematch.classList.toggle('hidden', !isMpHost);
    el.btnGameOverNew.textContent = mode === 'mp' ? 'Room Menu' : 'Play Another Round';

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
  const myIdx = getMyPlayerIndex();
  const owned = gameState.players[myIdx].shares[m.currentDefunct.companyId] || 0;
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

function switchNewGameTab(tab) {
  const isMp = tab === 'mp';
  el.modeTabSolo.classList.toggle('active', !isMp);
  el.modeTabMp.classList.toggle('active', isMp);
  el.paneSolo.classList.toggle('hidden', isMp);
  el.paneMp.classList.toggle('hidden', !isMp);
  if (isMp) renderLobby();
}

function openNewGameModal(tab = null) {
  renderBotsConfigRows();
  try {
    const savedName = localStorage.getItem('slopcorp_name');
    if (savedName && !el.mpPlayerName.value) el.mpPlayerName.value = savedName;
  } catch {
    // ignore
  }
  switchNewGameTab(tab || (mode === 'mp' ? 'mp' : 'solo'));
  el.modalNewGame.classList.remove('hidden');
}

function render() {
  if (!gameState) return;
  renderTopbar();
  renderStatusBar();
  renderBoard();
  renderHandRack();
  renderMarketMatrix();
  renderLog();
  renderChat();
  renderLobby();
  renderModals();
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
  dispatchAction(cls.type === 'DEAD' ? 'DISCARD_DEAD' : 'PLACE_TILE', { tileId: tid });
});

el.btnSkipTile.addEventListener('click', () => dispatchAction('SKIP_TILE'));

el.marketMatrix.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-buy-company]');
  if (!btn || btn.disabled) return;
  dispatchAction('BUY_STOCK', { companyId: btn.dataset.buyCompany, qty: 1 });
});

el.btnEndTurn.addEventListener('click', () => dispatchAction('END_TURN'));
el.btnIpo.addEventListener('click', () => dispatchAction('DECLARE_END_GAME'));

el.pickerOptions.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-pick-company]');
  if (!btn) return;
  const cid = btn.dataset.pickCompany;
  if (gameState.phase === PHASES.CHOOSE_FOUNDER) {
    dispatchAction('CHOOSE_FOUNDER', { companyId: cid });
  } else if (gameState.phase === PHASES.CHOOSE_MERGER_SURVIVOR) {
    dispatchAction('CHOOSE_MERGER_SURVIVOR', { companyId: cid });
  } else if (gameState.phase === PHASES.CHOOSE_NEXT_DEFUNCT) {
    dispatchAction('CHOOSE_NEXT_DEFUNCT', { companyId: cid });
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
  const owned = gameState.players[getMyPlayerIndex()].shares[gameState.merger.currentDefunct.companyId] || 0;
  mergerAlloc = { sell: owned, trade: 0, hold: 0 };
  sound.click();
  updateMergerStepperDisplay();
});

el.presetMaxTrade.addEventListener('click', () => {
  const m = gameState.merger;
  const owned = gameState.players[getMyPlayerIndex()].shares[m.currentDefunct.companyId] || 0;
  const bank = gameState.companies[m.survivorId].bankShares;
  const trade = Math.min(owned - (owned % 2), bank * 2);
  mergerAlloc = { trade, sell: owned - trade, hold: 0 };
  sound.click();
  updateMergerStepperDisplay();
});

el.presetHoldAll.addEventListener('click', () => {
  const owned = gameState.players[getMyPlayerIndex()].shares[gameState.merger.currentDefunct.companyId] || 0;
  mergerAlloc = { sell: 0, trade: 0, hold: owned };
  sound.click();
  updateMergerStepperDisplay();
});

el.btnConfirmMerger.addEventListener('click', () => {
  const alloc = { ...mergerAlloc };
  mergerAlloc = { sell: 0, trade: 0, hold: 0 };
  dispatchAction('RESOLVE_MERGER_STOCK', { allocation: alloc });
});

// Wire Tabs & Deal Chat
el.tabFeed.addEventListener('click', () => {
  activeWireTab = 'feed';
  sound.click();
  renderChat();
});

el.tabChat.addEventListener('click', () => {
  activeWireTab = 'chat';
  unreadChatCount = 0;
  sound.click();
  renderChat();
  el.chatInput.focus();
});

el.chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = el.chatInput.value.trim().slice(0, 240);
  if (!text) return;
  el.chatInput.value = '';

  if (mode === 'mp') {
    sendMp({ type: 'CHAT', text });
    return;
  }

  // Solo mode local chat echo + occasional satirical bot quip
  const myName = gameState.players[0]?.name || 'You';
  chatMessages.push({
    id: `local-${Date.now()}`,
    senderName: myName,
    senderColor: '#38BDF8',
    text,
    timestamp: Date.now(),
  });
  sound.click();
  renderChat();

  const bots = gameState.players.filter((p) => p.isBot);
  if (bots.length > 0 && Math.random() < 0.75) {
    const bot = bots[Math.floor(Math.random() * bots.length)];
    const quip = SOLO_BOT_QUIPS[Math.floor(Math.random() * SOLO_BOT_QUIPS.length)];
    setTimeout(() => {
      if (mode !== 'solo') return;
      chatMessages.push({
        id: `bot-${Date.now()}`,
        senderName: bot.name,
        senderColor: '#F472B6',
        text: quip,
        timestamp: Date.now(),
      });
      if (activeWireTab !== 'chat') unreadChatCount++;
      sound.chat();
      renderChat();
    }, 850);
  }
});

// Topbar controls
el.btnSpeed.addEventListener('click', () => {
  fastMode = !fastMode;
  sound.click();
  if (mode === 'mp' && mp.playerId === mp.hostId) {
    sendMp({ type: 'SET_SPEED', speed: fastMode ? 'fast' : 'normal' });
  }
  renderTopbar();
});

el.btnMute.addEventListener('click', () => {
  sound.toggleMute();
  if (!sound.isMuted()) sound.click();
  renderTopbar();
});

el.btnRoomPill.addEventListener('click', () => {
  sound.click();
  openNewGameModal('mp');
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

// New Game & Multiplayer Lobby Modal
el.btnNewGame.addEventListener('click', () => {
  sound.click();
  openNewGameModal();
});

el.btnCloseNewGame.addEventListener('click', () => {
  el.modalNewGame.classList.add('hidden');
});

el.modeTabSolo.addEventListener('click', () => {
  sound.click();
  switchNewGameTab('solo');
});

el.modeTabMp.addEventListener('click', () => {
  sound.click();
  switchNewGameTab('mp');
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
  startSoloGame(players);
});

el.btnMpCreate.addEventListener('click', () => {
  sound.click();
  const code = generateRoomCode();
  connectToRoom(code, el.mpPlayerName.value);
});

el.btnMpJoin.addEventListener('click', () => {
  sound.click();
  connectToRoom(el.mpJoinCode.value, el.mpPlayerName.value);
});

el.mpJoinCode.addEventListener('input', () => {
  el.mpJoinCode.value = el.mpJoinCode.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
});

el.btnMpCopyLink.addEventListener('click', async () => {
  if (!mp.roomCode) return;
  const link = getInviteUrl(mp.roomCode);
  try {
    await navigator.clipboard.writeText(link);
    el.btnMpCopyLink.textContent = 'Copied!';
    setTimeout(() => {
      el.btnMpCopyLink.textContent = 'Copy Invite Link';
    }, 1800);
  } catch {
    setMpStatus(`Share link: ${link}`);
  }
  sound.click();
});

el.btnMpAddBot.addEventListener('click', () => {
  sound.click();
  sendMp({ type: 'ADD_BOT', archetype: el.mpBotArchetype.value });
});

el.mpSeatsList.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-remove-bot]');
  if (!btn) return;
  sound.click();
  sendMp({ type: 'REMOVE_BOT', botId: btn.dataset.removeBot });
});

el.btnMpLeave.addEventListener('click', () => {
  sound.click();
  disconnectMultiplayer();
  renderLobby();
  renderTopbar();
});

el.btnMpStart.addEventListener('click', () => {
  sound.found();
  sendMp({ type: 'START_GAME' });
});

el.btnGameOverRematch.addEventListener('click', () => {
  sound.click();
  sendMp({ type: 'REMATCH' });
});

el.btnGameOverNew.addEventListener('click', () => {
  el.modalGameOver.classList.add('hidden');
  openNewGameModal();
});

/* ---------------- Boot ---------------- */

startSoloGame([
  { id: 'p1', name: 'You (VC)', isBot: false },
  { id: 'p2', name: 'Speculator_AI', isBot: true, archetype: 'Bot_Speculator' },
  { id: 'p3', name: 'Shark_AI', isBot: true, archetype: 'Bot_Shark' },
  { id: 'p4', name: 'Monopolist_AI', isBot: true, archetype: 'Bot_Monopolist' },
]);

// Auto-detect ?room=XXXX in URL
(function checkUrlRoom() {
  const params = new URLSearchParams(window.location.search);
  const urlRoom = (params.get('room') || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (urlRoom.length === 4) {
    let savedPid = null;
    let savedName = '';
    try {
      savedPid = localStorage.getItem(`slopcorp_pid_${urlRoom}`);
      savedName = localStorage.getItem('slopcorp_name') || '';
    } catch {
      // ignore
    }
    if (savedName) el.mpPlayerName.value = savedName;
    el.mpJoinCode.value = urlRoom;

    if (savedPid) {
      connectToRoom(urlRoom, savedName || 'Founder');
    } else {
      openNewGameModal('mp');
    }
  }
})();
