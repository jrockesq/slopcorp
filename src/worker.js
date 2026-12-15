/**
 * SLOPCORP Cloudflare Worker & GameRoom Durable Object
 * Reuses public/engine/game.js and public/engine/bots.js with zero duplicated rules logic.
 */

import {
  PHASES,
  buyStock,
  chooseFounder,
  chooseMergerSurvivor,
  chooseNextDefunct,
  clearEvents,
  createGame,
  declareEndGame,
  discardDeadTile,
  endTurn,
  placeTile,
  resolveMergerStock,
  skipTilePlacement,
} from '../public/engine/game.js';
import { executeBotStep } from '../public/engine/bots.js';

const SEAT_COLORS = [
  '#38BDF8', // Sky
  '#34D399', // Emerald
  '#F472B6', // Pink
  '#FBBF24', // Amber
  '#A78BFA', // Violet
  '#FB923C', // Orange
];

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...CORS_HEADERS,
    },
  });
}

function sanitizeName(name) {
  const cleaned = String(name || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 16);
  return cleaned || 'Founder';
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const roomMatch = /^\/api\/room\/([A-Za-z0-9]{4})\/?$/.exec(url.pathname);

    if (roomMatch) {
      const code = roomMatch[1].toUpperCase();
      const id = env.GAME_ROOMS.idFromName(code);
      const stub = env.GAME_ROOMS.get(id);
      const forwardUrl = new URL(request.url);
      forwardUrl.searchParams.set('code', code);
      return stub.fetch(new Request(forwardUrl.toString(), request));
    }

    if (url.pathname.startsWith('/api/')) {
      return jsonResponse({ error: 'Unknown API route' }, 404);
    }

    return env.ASSETS.fetch(request);
  },
};

export class GameRoom {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.room = null;
    this.sessions = new Map(); // WebSocket -> { playerId, lastChatAt }
    this.botLoopActive = false;
  }

  async _ensureLoaded(roomCodeHint = null) {
    if (!this.room) {
      this.room = (await this.state.storage.get('room')) || {
        roomCode: roomCodeHint || 'SLOP',
        hostId: null,
        status: 'LOBBY', // 'LOBBY' | 'PLAYING'
        speed: 'normal', // 'normal' | 'fast'
        seats: [], // [{ id, name, isBot, archetype, color, connected }]
        gameState: null,
        chatHistory: [],
      };
    }
    if (roomCodeHint && this.room.roomCode !== roomCodeHint) {
      this.room.roomCode = roomCodeHint;
    }
    this._syncConnectedFlags();
    return this.room;
  }

  _syncConnectedFlags() {
    if (!this.room) return;
    const onlineIds = new Set();
    for (const meta of this.sessions.values()) {
      if (meta.playerId) onlineIds.add(meta.playerId);
    }
    for (const seat of this.room.seats) {
      seat.connected = seat.isBot ? true : onlineIds.has(seat.id);
    }
  }

  async _save() {
    if (!this.room) return;
    await this.state.storage.put('room', this.room);
  }

  _send(ws, payload) {
    try {
      if (ws.readyState === 1) {
        ws.send(JSON.stringify(payload));
      }
    } catch {
      // Ignore closed socket errors
    }
  }

  _broadcastRaw(payload) {
    const raw = JSON.stringify(payload);
    for (const ws of this.sessions.keys()) {
      try {
        if (ws.readyState === 1) ws.send(raw);
      } catch {
        // Ignore closed socket errors
      }
    }
  }

  _buildPersonalizedState(viewerPlayerId, events = []) {
    this._syncConnectedFlags();
    const { roomCode, hostId, status, speed, seats, gameState } = this.room;

    let sanitizedGame = null;
    if (gameState) {
      const players = gameState.players.map((p) => {
        const isViewer = p.id === viewerPlayerId;
        return {
          ...p,
          hand: isViewer ? [...p.hand] : [],
          handCount: p.hand.length,
        };
      });

      sanitizedGame = {
        ...gameState,
        drawPile: [],
        drawPileCount: gameState.drawPile.length,
        players,
      };
    }

    return {
      type: 'STATE',
      roomCode,
      hostId,
      status,
      speed,
      seats: seats.map((s) => ({
        id: s.id,
        name: s.name,
        isBot: s.isBot,
        archetype: s.archetype,
        color: s.color,
        connected: s.connected,
      })),
      gameState: sanitizedGame,
      events,
    };
  }

  _broadcastState(events = []) {
    for (const [ws, meta] of this.sessions.entries()) {
      if (!meta.playerId) continue;
      this._send(ws, this._buildPersonalizedState(meta.playerId, events));
    }
  }

  async fetch(request) {
    const url = new URL(request.url);
    const code = (url.searchParams.get('code') || 'SLOP').toUpperCase();
    await this._ensureLoaded(code);

    if (request.headers.get('Upgrade') !== 'websocket') {
      return jsonResponse({
        roomCode: this.room.roomCode,
        status: this.room.status,
        seats: this.room.seats.length,
      });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();

    this.sessions.set(server, { playerId: null, lastChatAt: 0 });

    server.addEventListener('message', (event) => {
      this._onMessage(server, event.data).catch((err) => {
        this._send(server, { type: 'ERROR', message: err.message || 'Server error' });
      });
    });

    const handleClose = () => {
      const meta = this.sessions.get(server);
      this.sessions.delete(server);
      if (meta?.playerId && this.room) {
        this._syncConnectedFlags();
        this._broadcastState();
      }
    };

    server.addEventListener('close', handleClose);
    server.addEventListener('error', handleClose);

    return new Response(null, { status: 101, webSocket: client });
  }

  async _onMessage(ws, rawData) {
    let msg;
    try {
      msg = JSON.parse(typeof rawData === 'string' ? rawData : new TextDecoder().decode(rawData));
    } catch {
      this._send(ws, { type: 'ERROR', message: 'Invalid JSON payload' });
      return;
    }

    const meta = this.sessions.get(ws);
    if (!meta) return;

    if (msg.type === 'PING') {
      this._send(ws, { type: 'PONG' });
      return;
    }

    if (msg.type === 'JOIN') {
      await this._handleJoin(ws, meta, msg);
      return;
    }

    if (!meta.playerId) {
      this._send(ws, { type: 'ERROR', message: 'Must JOIN room before sending actions.' });
      return;
    }

    switch (msg.type) {
      case 'ADD_BOT':
        await this._handleAddBot(ws, meta, msg);
        break;
      case 'REMOVE_BOT':
        await this._handleRemoveBot(ws, meta, msg);
        break;
      case 'SET_SPEED':
        await this._handleSetSpeed(ws, meta, msg);
        break;
      case 'START_GAME':
        await this._handleStartGame(ws, meta);
        break;
      case 'REMATCH':
        await this._handleRematch(ws, meta);
        break;
      case 'ACTION':
        await this._handleGameAction(ws, meta, msg);
        break;
      case 'CHAT':
        await this._handleChat(ws, meta, msg);
        break;
      default:
        this._send(ws, { type: 'ERROR', message: `Unknown message type: ${msg.type}` });
    }
  }

  async _handleJoin(ws, meta, msg) {
    const requestedId = msg.playerId ? String(msg.playerId) : null;
    const rawName = String(msg.name || '').trim();
    const requestedName = sanitizeName(rawName);

    // Primary fast path: match existing human seat by persisted playerId
    let seat = requestedId
      ? this.room.seats.find((s) => s.id === requestedId && !s.isBot)
      : null;

    // Cross-device fallback: reclaim existing human seat matching display name (case-insensitive)
    if (!seat && rawName) {
      const targetLower = requestedName.toLowerCase();
      seat = this.room.seats.find(
        (s) => !s.isBot && s.name.trim().toLowerCase() === targetLower
      );
    }

    if (seat) {
      // Reclaim seat: notify & close any stale/other WebSocket attached to this seat
      for (const [otherWs, otherMeta] of this.sessions.entries()) {
        if (otherWs !== ws && otherMeta.playerId === seat.id) {
          otherMeta.playerId = null;
          this._send(otherWs, {
            type: 'SESSION_MOVED',
            message: 'Your seat was opened on another device.',
          });
          try {
            otherWs.close(4001, 'Session moved to another device');
          } catch {
            // ignore
          }
        }
      }
      if (rawName && this.room.status === 'LOBBY') {
        seat.name = requestedName;
      }
    } else {
      if (this.room.status !== 'LOBBY') {
        this._send(ws, {
          type: 'ERROR',
          message: 'Round already in progress. Enter your exact seat name to reclaim your seat, or ask the host for a rematch.',
        });
        return;
      }
      if (this.room.seats.length >= 6) {
        this._send(ws, { type: 'ERROR', message: 'Room is full (max 6 players).' });
        return;
      }

      const newId = crypto.randomUUID();
      const color = SEAT_COLORS[this.room.seats.length % SEAT_COLORS.length];
      seat = {
        id: newId,
        name: requestedName,
        isBot: false,
        archetype: null,
        color,
        connected: true,
      };
      this.room.seats.push(seat);
      if (!this.room.hostId) {
        this.room.hostId = newId;
      }
    }

    meta.playerId = seat.id;
    this._syncConnectedFlags();
    await this._save();

    this._send(ws, {
      type: 'WELCOME',
      roomCode: this.room.roomCode,
      playerId: seat.id,
      seatColor: seat.color,
    });
    this._send(ws, {
      type: 'CHAT_HISTORY',
      messages: this.room.chatHistory,
    });

    this._broadcastState();

    // If reconnecting mid-bot-turn, make sure bot loop is running
    if (this.room.status === 'PLAYING') {
      this._kickBotLoopIfNeeded();
    }
  }

  _requireHost(ws, meta) {
    if (meta.playerId !== this.room.hostId) {
      this._send(ws, { type: 'ERROR', message: 'Only the room host can perform this action.' });
      return false;
    }
    return true;
  }

  async _handleAddBot(ws, meta, msg) {
    if (!this._requireHost(ws, meta)) return;
    if (this.room.status !== 'LOBBY') {
      this._send(ws, { type: 'ERROR', message: 'Cannot add bots after round starts.' });
      return;
    }
    if (this.room.seats.length >= 6) {
      this._send(ws, { type: 'ERROR', message: 'Maximum 6 seats reached.' });
      return;
    }

    const validArchetypes = ['Bot_Speculator', 'Bot_Shark', 'Bot_Monopolist'];
    const archetype = validArchetypes.includes(msg.archetype)
      ? msg.archetype
      : 'Bot_Shark';
    const shortLabel = archetype.replace('Bot_', '');
    const botIndex = this.room.seats.filter((s) => s.isBot).length + 1;
    const color = SEAT_COLORS[this.room.seats.length % SEAT_COLORS.length];

    this.room.seats.push({
      id: `bot_${crypto.randomUUID().slice(0, 8)}`,
      name: `${shortLabel}_${botIndex}`,
      isBot: true,
      archetype,
      color,
      connected: true,
    });

    await this._save();
    this._broadcastState();
  }

  async _handleRemoveBot(ws, meta, msg) {
    if (!this._requireHost(ws, meta)) return;
    if (this.room.status !== 'LOBBY') return;

    const targetId = String(msg.botId || '');
    const idx = this.room.seats.findIndex((s) => s.id === targetId && s.isBot);
    if (idx === -1) return;

    this.room.seats.splice(idx, 1);
    // Reassign seat colors cleanly
    this.room.seats.forEach((s, i) => {
      s.color = SEAT_COLORS[i % SEAT_COLORS.length];
    });

    await this._save();
    this._broadcastState();
  }

  async _handleSetSpeed(ws, meta, msg) {
    if (!this._requireHost(ws, meta)) return;
    this.room.speed = msg.speed === 'fast' ? 'fast' : 'normal';
    await this._save();
    this._broadcastState();
  }

  async _handleStartGame(ws, meta) {
    if (!this._requireHost(ws, meta)) return;
    if (this.room.seats.length < 2) {
      this._send(ws, { type: 'ERROR', message: 'Need at least 2 players (or bots) to launch.' });
      return;
    }

    this.room.gameState = createGame({
      players: this.room.seats.map((s) => ({
        id: s.id,
        name: s.name,
        isBot: s.isBot,
        archetype: s.archetype,
      })),
    });
    const events = [...(this.room.gameState.lastEvents || [])];
    clearEvents(this.room.gameState);
    this.room.status = 'PLAYING';

    await this._save();
    this._broadcastState(events);
    this._kickBotLoopIfNeeded();
  }

  async _handleRematch(ws, meta) {
    if (!this._requireHost(ws, meta)) return;
    this.room.status = 'LOBBY';
    this.room.gameState = null;
    await this._save();
    this._broadcastState();
  }

  async _handleGameAction(ws, meta, msg) {
    if (this.room.status !== 'PLAYING' || !this.room.gameState) {
      this._send(ws, { type: 'ERROR', message: 'No active game in progress.' });
      return;
    }

    const gs = this.room.gameState;
    const playerIndex = gs.players.findIndex((p) => p.id === meta.playerId);
    if (playerIndex === -1) {
      this._send(ws, { type: 'ERROR', message: 'You are not seated in this round.' });
      return;
    }

    const action = msg.action;
    try {
      switch (action) {
        case 'PLACE_TILE':
          placeTile(gs, playerIndex, msg.tileId);
          break;
        case 'DISCARD_DEAD':
          discardDeadTile(gs, playerIndex, msg.tileId);
          break;
        case 'SKIP_TILE':
          skipTilePlacement(gs, playerIndex);
          break;
        case 'CHOOSE_FOUNDER':
          chooseFounder(gs, playerIndex, msg.companyId);
          break;
        case 'CHOOSE_MERGER_SURVIVOR':
          chooseMergerSurvivor(gs, playerIndex, msg.companyId);
          break;
        case 'CHOOSE_NEXT_DEFUNCT':
          chooseNextDefunct(gs, playerIndex, msg.companyId);
          break;
        case 'RESOLVE_MERGER_STOCK':
          resolveMergerStock(gs, playerIndex, msg.allocation || {});
          break;
        case 'BUY_STOCK':
          buyStock(gs, playerIndex, msg.companyId, msg.qty ?? 1);
          break;
        case 'END_TURN':
          endTurn(gs, playerIndex);
          break;
        case 'DECLARE_END_GAME':
          declareEndGame(gs, playerIndex);
          break;
        default:
          throw new Error(`Unknown game action: ${action}`);
      }
    } catch (err) {
      this._send(ws, { type: 'ERROR', message: err.message });
      return;
    }

    const events = [...(gs.lastEvents || [])];
    clearEvents(gs);
    await this._save();
    this._broadcastState(events);
    this._kickBotLoopIfNeeded();
  }

  _isBotTurnNow() {
    const gs = this.room?.gameState;
    if (!gs || this.room.status !== 'PLAYING' || gs.phase === PHASES.GAME_OVER) {
      return false;
    }
    if (gs.phase === PHASES.RESOLVE_MERGER_STOCK) {
      const qIdx = gs.merger?.shareholderQueue?.[0];
      return qIdx !== undefined && Boolean(gs.players[qIdx]?.isBot);
    }
    return Boolean(gs.players[gs.activePlayerIndex]?.isBot);
  }

  _kickBotLoopIfNeeded() {
    if (this.botLoopActive || !this._isBotTurnNow()) return;
    this.botLoopActive = true;

    (async () => {
      try {
        while (this._isBotTurnNow()) {
          const delay = this.room.speed === 'fast' ? 200 : 600;
          await new Promise((resolve) => setTimeout(resolve, delay));
          if (!this._isBotTurnNow()) break;

          executeBotStep(this.room.gameState);
          const events = [...(this.room.gameState.lastEvents || [])];
          clearEvents(this.room.gameState);
          await this._save();
          this._broadcastState(events);
        }
      } catch (err) {
        console.error('Bot loop error:', err);
      } finally {
        this.botLoopActive = false;
      }
    })();
  }

  async _handleChat(ws, meta, msg) {
    const now = Date.now();
    if (now - meta.lastChatAt < 500) {
      this._send(ws, { type: 'ERROR', message: 'Slow down — message rate limit.' });
      return;
    }

    const text = String(msg.text || '').trim().slice(0, 240);
    if (!text) return;

    const seat = this.room.seats.find((s) => s.id === meta.playerId);
    if (!seat) return;

    meta.lastChatAt = now;
    const chatMsg = {
      id: crypto.randomUUID(),
      senderId: seat.id,
      senderName: seat.name,
      senderColor: seat.color,
      text,
      timestamp: now,
    };

    this.room.chatHistory.push(chatMsg);
    if (this.room.chatHistory.length > 50) {
      this.room.chatHistory = this.room.chatHistory.slice(-50);
    }

    await this._save();
    this._broadcastRaw({ type: 'CHAT', message: chatMsg });
  }
}
