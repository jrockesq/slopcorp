import assert from 'node:assert/strict';
import { getSharePrice } from '../public/data/theme.js';
import {
  PHASES,
  ROWS,
  calculateMergerBonuses,
  canDeclareEndGame,
  classifyTile,
  clearEvents,
  createGame,
  declareEndGame,
  discardDeadTile,
  placeTile,
  recomputeCompanyStates,
  resolveMergerStock,
} from '../public/engine/game.js';
import { executeBotStep } from '../public/engine/bots.js';

function makePlayers(count) {
  const archetypes = ['Bot_Speculator', 'Bot_Shark', 'Bot_Monopolist'];
  return Array.from({ length: count }, (_, idx) => ({
    id: `p${idx + 1}`,
    name: `Bot_${idx + 1}`,
    isBot: true,
    archetype: archetypes[idx % archetypes.length],
  }));
}

function testFourPlayerBonusMath() {
  // Using Tier 2 SlopGen at size 5 -> Share Price = $600 (300 + 3*100)
  // Majority = $6,000, Minority = $3,000, NO 3rd-place Advisory bonus at 4 players.
  const state = createGame({ players: makePlayers(4), seed: 42 });
  assert.equal(getSharePrice('slopgen', 5), 600);

  // Case 1: 3 shareholders, no ties -> 3rd place MUST get nothing
  state.players[0].shares.slopgen = 6;
  state.players[1].shares.slopgen = 4;
  state.players[2].shares.slopgen = 2;
  let report = calculateMergerBonuses(state, 'slopgen', 5);
  assert.equal(report.pools.length, 2, '4-player game must only have 2 bonus pools');
  assert.equal(report.awards.length, 2, '3rd shareholder must receive no bonus in 4-player game');
  assert.equal(report.awards[0].amount, 6000);
  assert.equal(report.awards[1].amount, 3000);

  // Case 2: 2-way tie for 1st, plus a 3rd player -> tied 1st split $9,000 -> $4,500 each
  state.players[0].shares.slopgen = 5;
  state.players[1].shares.slopgen = 5;
  state.players[2].shares.slopgen = 2;
  report = calculateMergerBonuses(state, 'slopgen', 5);
  assert.equal(report.awards.length, 2);
  assert.equal(report.awards[0].amount, 4500);
  assert.equal(report.awards[1].amount, 4500);

  // Case 3: 1st single, 2-way tie for 2nd -> 2nd tie splits $3,000 -> $1,500 each
  state.players[0].shares.slopgen = 7;
  state.players[1].shares.slopgen = 3;
  state.players[2].shares.slopgen = 3;
  report = calculateMergerBonuses(state, 'slopgen', 5);
  assert.equal(report.awards.length, 3);
  assert.equal(report.awards[0].amount, 6000);
  assert.equal(report.awards[1].amount, 1500);
  assert.equal(report.awards[2].amount, 1500);

  // Case 4: Sole shareholder -> gets Majority + Minority = $9,000
  state.players[0].shares.slopgen = 4;
  state.players[1].shares.slopgen = 0;
  state.players[2].shares.slopgen = 0;
  report = calculateMergerBonuses(state, 'slopgen', 5);
  assert.equal(report.awards.length, 1);
  assert.equal(report.awards[0].amount, 9000);

  // Case 5: Rounding up to nearest $100 on odd split (Promptly size 2 -> $200/sh, pools $2000 & $1000)
  // 3-way tie for 1st -> $3000 / 3 = $1000; 2-way tie for 2nd at $300/sh -> pool $1500 / 2 = $750 -> $800
  state.players[0].shares.promptly = 5;
  state.players[1].shares.promptly = 2;
  state.players[2].shares.promptly = 2;
  report = calculateMergerBonuses(state, 'promptly', 3); // price = $300, pools = [3000, 1500]
  assert.equal(report.awards[0].amount, 3000);
  assert.equal(report.awards[1].amount, 800, '750 must round up to 800');
  assert.equal(report.awards[2].amount, 800);
}

function testSixPlayerBonusMath() {
  // Using Tier 1 Promptly at size 3 -> Share Price = $300
  // Pools: Majority = $3,000, Minority = $1,500, Advisory (2.5x) = $750 -> rounded up to $800.
  const state = createGame({ players: makePlayers(6), seed: 99 });
  assert.equal(getSharePrice('promptly', 3), 300);

  // Case 1: Clean 1st / 2nd / 3rd / 4th
  state.players[0].shares.promptly = 6;
  state.players[1].shares.promptly = 4;
  state.players[2].shares.promptly = 2;
  state.players[3].shares.promptly = 1;
  let report = calculateMergerBonuses(state, 'promptly', 3);
  assert.deepEqual(report.pools, [3000, 1500, 800]);
  assert.equal(report.awards.length, 3);
  assert.equal(report.awards[0].amount, 3000);
  assert.equal(report.awards[1].amount, 1500);
  assert.equal(report.awards[2].amount, 800);

  // Case 2: 2-way tie for 1st, single in 3rd -> 1st tier splits $4,500 -> $2,300 each; 3rd gets $800
  state.players[0].shares.promptly = 5;
  state.players[1].shares.promptly = 5;
  state.players[2].shares.promptly = 2;
  state.players[3].shares.promptly = 0;
  report = calculateMergerBonuses(state, 'promptly', 3);
  assert.equal(report.awards.length, 3);
  assert.equal(report.awards[0].amount, 2300);
  assert.equal(report.awards[1].amount, 2300);
  assert.equal(report.awards[2].amount, 800);

  // Case 3: 3-way tie for 1st -> splits $3000 + $1500 + $800 = $5300 / 3 = $1766.67 -> $1800 each
  state.players[0].shares.promptly = 4;
  state.players[1].shares.promptly = 4;
  state.players[2].shares.promptly = 4;
  report = calculateMergerBonuses(state, 'promptly', 3);
  assert.equal(report.awards.length, 3);
  assert.equal(report.awards[0].amount, 1800);
  assert.equal(report.awards[1].amount, 1800);
  assert.equal(report.awards[2].amount, 1800);

  // Case 4: 1st single, 2-way tie for 2nd -> 1st gets $3000, 2nd tie splits $1500 + $800 = $2300 / 2 = $1150 -> $1200 each
  state.players[0].shares.promptly = 7;
  state.players[1].shares.promptly = 3;
  state.players[2].shares.promptly = 3;
  report = calculateMergerBonuses(state, 'promptly', 3);
  assert.equal(report.awards.length, 3);
  assert.equal(report.awards[0].amount, 3000);
  assert.equal(report.awards[1].amount, 1200);
  assert.equal(report.awards[2].amount, 1200);

  // Case 5: Sole shareholder at 6 players -> gets all 3 pools = $5300
  state.players[0].shares.promptly = 5;
  state.players[1].shares.promptly = 0;
  state.players[2].shares.promptly = 0;
  report = calculateMergerBonuses(state, 'promptly', 3);
  assert.equal(report.awards.length, 1);
  assert.equal(report.awards[0].amount, 5300);
}

function testRegulatoryCaptureAndDeadTiles() {
  const state = createGame({ players: makePlayers(4), seed: 7 });
  state.board = {};
  clearEvents(state);

  // Build ClosedAI with 10 tiles (1A..10A) and Misanthropic with 11 tiles (1C..11C)
  for (let c = 1; c <= 10; c++) state.board[`${c}A`] = 'closedai';
  for (let c = 1; c <= 11; c++) state.board[`${c}C`] = 'misanthropic';
  recomputeCompanyStates(state);

  assert.equal(state.companies.closedai.size, 10);
  assert.equal(state.companies.closedai.captured, false);
  assert.equal(state.companies.misanthropic.size, 11);
  assert.equal(state.companies.misanthropic.captured, true);

  // Put 11A in player 0's hand and grow ClosedAI to 11 (triggering Regulatory Capture)
  clearEvents(state);
  state.players[0].hand = ['11A', '2B', '12I', '12H', '12G', '12F'];
  state.activePlayerIndex = 0;
  state.phase = PHASES.PLACE_TILE;

  placeTile(state, 0, '11A');
  assert.equal(state.companies.closedai.size, 11);
  assert.equal(state.companies.closedai.captured, true);
  assert.ok(
    state.lastEvents.some((e) => e.type === 'REGULATORY_CAPTURE' && e.companyId === 'closedai'),
    'Must emit REGULATORY_CAPTURE event at 11 tiles'
  );

  // Reset phase to PLACE_TILE and test tile 2B which bridges ClosedAI (2A) and Misanthropic (2C)
  state.phase = PHASES.PLACE_TILE;
  const cls = classifyTile(state, '2B');
  assert.equal(cls.type, 'DEAD', 'Tile bridging two 11+ chains must be DEAD');
  assert.equal(cls.playable, false);
  assert.throws(() => placeTile(state, 0, '2B'), /cannot be placed/i);

  // Discard Dead tile and verify replacement
  const deckBefore = state.drawPile.length;
  const { discarded, replacement } = discardDeadTile(state, 0, '2B');
  assert.equal(discarded, '2B');
  assert.ok(replacement);
  assert.equal(state.drawPile.length, deckBefore - 1);
  assert.equal(state.players[0].hand.includes('2B'), false);
  assert.equal(state.players[0].hand.includes(replacement), true);
}

function testMergerStockDisposition() {
  const state = createGame({ players: makePlayers(4), seed: 11 });
  state.board = {};
  for (let c = 1; c <= 6; c++) state.board[`${c}A`] = 'closedai';
  for (let c = 1; c <= 3; c++) state.board[`${c}C`] = 'vibecode';
  recomputeCompanyStates(state);

  state.players[0].cash = 1000;
  state.players[1].cash = 0;
  state.players[0].shares.vibecode = 5;
  state.players[1].shares.vibecode = 2;
  state.companies.vibecode.bankShares = 18;
  state.companies.closedai.bankShares = 25;

  state.players[0].hand = ['1B', '12I', '11I', '10I', '9I', '8I'];
  state.activePlayerIndex = 0;
  state.phase = PHASES.PLACE_TILE;

  placeTile(state, 0, '1B'); // Merges VibeCode (size 3, price $300) into ClosedAI (size 6)
  assert.equal(state.phase, PHASES.RESOLVE_MERGER_STOCK);
  assert.equal(state.merger.survivorId, 'closedai');
  assert.equal(state.merger.currentDefunct.companyId, 'vibecode');

  // Bonuses for VibeCode size 3 ($300/sh): Majority $3000 to p0, Minority $1500 to p1
  assert.equal(state.players[0].cash, 4000);
  assert.equal(state.players[1].cash, 1500);

  // Player 0 trades 2 -> 1 ClosedAI, sells 2 (+$600), holds 1
  resolveMergerStock(state, 0, { trade: 2, sell: 2, hold: 1 });
  assert.equal(state.players[0].cash, 4600);
  assert.equal(state.players[0].shares.vibecode, 1);
  assert.equal(state.players[0].shares.closedai, 1);
  assert.equal(state.companies.closedai.bankShares, 24);

  // Player 1 sells 2 (+$600)
  resolveMergerStock(state, 1, { trade: 0, sell: 2, hold: 0 });
  assert.equal(state.players[1].cash, 2100);
  assert.equal(state.phase, PHASES.BUY_STOCK);
  assert.equal(state.companies.vibecode.active, false);
  assert.equal(state.companies.closedai.size, 10); // 6 + 3 + trigger tile 1B
}

function testFullBotSimulations() {
  const configs = [
    ...Array.from({ length: 10 }, (_, i) => ({ count: 4, seed: 100 + i })),
    ...Array.from({ length: 5 }, (_, i) => ({ count: 6, seed: 200 + i })),
  ];

  for (const { count, seed } of configs) {
    const state = createGame({ players: makePlayers(count), seed });
    let steps = 0;
    const maxSteps = 2500;

    while (state.phase !== PHASES.GAME_OVER && steps < maxSteps) {
      executeBotStep(state);
      clearEvents(state);
      steps++;
    }

    assert.equal(
      state.phase,
      PHASES.GAME_OVER,
      `Bot game (players=${count}, seed=${seed}) did not reach GAME_OVER within ${maxSteps} steps (phase=${state.phase}, turn=${state.turnNumber})`
    );
    assert.ok(state.finalResults?.standings?.length === count);

    for (const p of state.players) {
      assert.ok(Number.isInteger(p.cash) && p.cash >= 0, `Invalid cash ${p.cash} for ${p.name}`);
      assert.equal(p.cash % 100, 0, `Cash ${p.cash} must be divisible by $100`);
    }
  }
}

function fillTiles(board, companyId, count) {
  let placed = 0;
  for (let r = 0; r < ROWS.length && placed < count; r++) {
    for (let c = 1; c <= 12 && placed < count; c++) {
      const id = `${c}${ROWS[r]}`;
      if (!board[id]) {
        board[id] = companyId;
        placed++;
      }
    }
  }
}

function testEndGameTriggers() {
  const state = createGame({ players: makePlayers(4), seed: 301 });

  // 0 active companies -> cannot declare end game
  state.board = {};
  recomputeCompanyStates(state);
  assert.equal(canDeclareEndGame(state), false);
  assert.throws(() => declareEndGame(state, 0), /not yet met/i);

  // Trigger A: 40 tiles + an unsafe 3-tile chain -> still false
  fillTiles(state.board, 'closedai', 40);
  fillTiles(state.board, 'promptly', 3);
  recomputeCompanyStates(state);
  assert.equal(state.companies.closedai.size, 40);
  assert.equal(state.companies.promptly.size, 3);
  assert.equal(canDeclareEndGame(state), false);
  assert.throws(() => declareEndGame(state, 0), /not yet met/i);

  // Add 41st tile to closedai -> true even though promptly is < 11
  fillTiles(state.board, 'closedai', 1);
  recomputeCompanyStates(state);
  assert.equal(state.companies.closedai.size, 41);
  assert.equal(canDeclareEndGame(state), true);

  // Trigger B: All active chains 11+ (Regulatory Capture)
  state.board = {};
  fillTiles(state.board, 'closedai', 11);
  fillTiles(state.board, 'misanthropic', 10);
  recomputeCompanyStates(state);
  assert.equal(canDeclareEndGame(state), false, '10-tile chain prevents end game');

  fillTiles(state.board, 'misanthropic', 1);
  recomputeCompanyStates(state);
  assert.equal(state.companies.misanthropic.size, 11);
  assert.equal(canDeclareEndGame(state), true, 'All active chains >= 11 allows end game');

  // Founding a small unsafe 3rd chain disables end game again
  fillTiles(state.board, 'promptly', 2);
  recomputeCompanyStates(state);
  assert.equal(canDeclareEndGame(state), false, 'Unsafe 2-tile chain disables end game');
}

function testEndGameScoringAndVictory() {
  // 4-player final scoring & liquidation
  const state4 = createGame({ players: makePlayers(4), seed: 401 });
  state4.board = {};
  fillTiles(state4.board, 'closedai', 11); // $900/sh (Maj $9000, Min $4500, NO 3rd bonus)
  fillTiles(state4.board, 'promptly', 12); // $700/sh (Maj $7000, Min $3500, NO 3rd bonus)
  recomputeCompanyStates(state4);
  assert.equal(getSharePrice('closedai', 11), 900);
  assert.equal(getSharePrice('promptly', 12), 700);
  assert.equal(canDeclareEndGame(state4), true);

  for (const p of state4.players) p.cash = 1000;
  state4.players[0].shares.closedai = 5;
  state4.players[1].shares.closedai = 3;
  state4.players[2].shares.closedai = 1; // 3rd place at 4P -> $0 bonus

  state4.players[0].shares.promptly = 1;
  state4.players[1].shares.promptly = 4;
  state4.players[2].shares.promptly = 2;

  // Inactive company shares must liquidate for $0
  state4.players[3].shares.vibecode = 5;

  clearEvents(state4);
  declareEndGame(state4, 0);

  assert.equal(state4.phase, PHASES.GAME_OVER);
  assert.ok(state4.lastEvents.some((e) => e.type === 'GAME_OVER'));

  assert.equal(state4.players[0].cash, 1000 + 9000 + 4500 + 700); // 15,200
  assert.equal(state4.players[1].cash, 1000 + 4500 + 2700 + 7000 + 2800); // 18,000
  assert.equal(state4.players[2].cash, 1000 + 900 + 3500 + 1400); // 6,800
  assert.equal(state4.players[3].cash, 1000); // inactive vibecode = $0

  for (const p of state4.players) {
    assert.equal(p.shares.closedai, 0);
    assert.equal(p.shares.promptly, 0);
  }
  assert.equal(state4.players[3].shares.vibecode, 5); // untouched inactive shares

  assert.deepEqual(
    state4.finalResults.standings.map((s) => [s.playerIndex, s.finalCash]),
    [
      [1, 18000],
      [0, 15200],
      [2, 6800],
      [3, 1000],
    ]
  );

  // 6-player final scoring with 3rd-place Advisory Bonus
  const state6 = createGame({ players: makePlayers(6), seed: 601 });
  state6.board = {};
  fillTiles(state6.board, 'wrapperlabs', 11); // $800/sh (Maj $8000, Min $4000, Adv $2000)
  recomputeCompanyStates(state6);
  assert.equal(getSharePrice('wrapperlabs', 11), 800);

  for (const p of state6.players) p.cash = 1000;
  state6.players[0].shares.wrapperlabs = 6;
  state6.players[1].shares.wrapperlabs = 4;
  state6.players[2].shares.wrapperlabs = 2;
  state6.players[3].shares.slopgen = 4; // inactive -> $0

  declareEndGame(state6, 0);
  assert.equal(state6.phase, PHASES.GAME_OVER);
  assert.equal(state6.players[0].cash, 1000 + 8000 + 4800); // 13,800
  assert.equal(state6.players[1].cash, 1000 + 4000 + 3200); // 8,200
  assert.equal(state6.players[2].cash, 1000 + 2000 + 1600); // 4,600 (includes $2,000 Advisory)
  assert.equal(state6.players[3].cash, 1000);
  assert.equal(state6.finalResults.standings[0].playerIndex, 0);
  assert.equal(state6.finalResults.standings[0].finalCash, 13800);
}

testFourPlayerBonusMath();
console.log('PASS: 4-player merger payout math & ties');

testSixPlayerBonusMath();
console.log('PASS: 6-player merger payout math & 3rd-place Advisory Bonus');

testRegulatoryCaptureAndDeadTiles();
console.log('PASS: Regulatory Capture (11+ tiles) & Dead tile discard/replace');

testMergerStockDisposition();
console.log('PASS: Merger 2:1 trade, sell, hold & cluster absorption');

testEndGameTriggers();
console.log('PASS: Endgame triggers (41+ tiles & all active chains 11+)');

testEndGameScoringAndVictory();
console.log('PASS: Endgame final scoring, liquidation & 4P/6P victory standings');

testFullBotSimulations();
console.log('PASS: 15 full bot-vs-bot games (10x 4P + 5x 6P) completed cleanly');
