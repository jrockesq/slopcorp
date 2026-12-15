/**
 * SLOPCORP Theme, Companies, Pricing Schedule, Satirical Headlines & Pitch Deck
 * Pure ES module (no DOM dependencies) so it can be shared between UI and Cloudflare Durable Objects.
 */

export const GAME_TITLE = 'SLOPCORP // THE AI CONSOLIDATION GAME';

export const COMPANIES = [
  {
    id: 'promptly',
    name: 'Promptly',
    abbr: 'PRM',
    tier: 1,
    tierLabel: 'Seed',
    basePrice: 200,
    color: '#00E5FF',
    bgGlow: 'rgba(0, 229, 255, 0.22)',
    tagline: 'A system prompt in a trench coat.',
  },
  {
    id: 'vibecode',
    name: 'VibeCode.io',
    abbr: 'VBC',
    tier: 1,
    tierLabel: 'Seed',
    basePrice: 200,
    color: '#A3FF12',
    bgGlow: 'rgba(163, 255, 18, 0.22)',
    tagline: 'Zero tests, infinite confidence.',
  },
  {
    id: 'wrapperlabs',
    name: 'WrapperLabs',
    abbr: 'WRP',
    tier: 2,
    tierLabel: 'Series B',
    basePrice: 300,
    color: '#FF7A18',
    bgGlow: 'rgba(255, 122, 24, 0.22)',
    tagline: 'An API call with a nice gradient.',
  },
  {
    id: 'slopgen',
    name: 'SlopGen',
    abbr: 'SLP',
    tier: 2,
    tierLabel: 'Series B',
    basePrice: 300,
    color: '#FF2E93',
    bgGlow: 'rgba(255, 46, 147, 0.22)',
    tagline: 'Flooding the zone at 10,000 tokens/sec.',
  },
  {
    id: 'hallucinate',
    name: 'HallucinateAI',
    abbr: 'HAL',
    tier: 2,
    tierLabel: 'Series B',
    basePrice: 300,
    color: '#A855F7',
    bgGlow: 'rgba(168, 85, 247, 0.22)',
    tagline: 'Confidently wrong since 2024.',
  },
  {
    id: 'closedai',
    name: 'ClosedAI',
    abbr: 'CLS',
    tier: 3,
    tierLabel: 'Blue-Chip',
    basePrice: 400,
    color: '#FF3B3B',
    bgGlow: 'rgba(255, 59, 59, 0.22)',
    tagline: 'Originally a non-profit, trust us.',
  },
  {
    id: 'misanthropic',
    name: 'Misanthropic',
    abbr: 'MIS',
    tier: 3,
    tierLabel: 'Blue-Chip',
    basePrice: 400,
    color: '#10B981',
    accent: '#F59E0B',
    bgGlow: 'rgba(16, 185, 129, 0.22)',
    tagline: 'So terrifyingly powerful that Congress must ban everyone else.',
  },
];

export const COMPANY_MAP = Object.fromEntries(COMPANIES.map((c) => [c.id, c]));

/**
 * Classic hotel acquisition share pricing table.
 * Tier 1 starts at $200 (size 2), Tier 2 at $300, Tier 3 at $400.
 * Each step up in size bracket adds $100.
 */
export function getSharePrice(companyId, size) {
  const company = COMPANY_MAP[companyId];
  if (!company || size < 2) return 0;

  let step = 0;
  if (size === 2) step = 0;
  else if (size === 3) step = 1;
  else if (size === 4) step = 2;
  else if (size === 5) step = 3;
  else if (size <= 10) step = 4;
  else if (size <= 20) step = 5;
  else if (size <= 30) step = 6;
  else if (size <= 40) step = 7;
  else step = 8; // 41+

  return company.basePrice + step * 100;
}

export const REGULATORY_CAPTURE_HEADLINES = [
  'BREAKING: {company} testifies to Senate that open-source weights could "end civilization," requests mandatory compute licensing.',
  'URGENT: {company} forms independent Safety Board; board unanimously approves {company} as sole safe vendor.',
  'REGULATORY CAPTURE: {company} lobbies for 10,000-page compliance audit only {company} can afford to pass.',
  'SENATE WIRE: {company} CEO warns competitors are "dangerously unregulated," unveils exclusive defense contract.',
  'POLICY ALERT: Draft AI Bill accidentally copy-pastes {company} marketing deck into Section 4(b).',
  'CAPITOL BRIEF: {company} pledges "responsible pause" for everyone with fewer than 100,000 H100s.',
  'MONOPOLY WATCH: Antitrust probe into {company} paused after regulators offered Advisory Equity.',
  'SAFETY UPDATE: {company} achieves Regulatory Capture — hostile acquisitions now legally classified as "National Security Risks."',
  'FUD DISPATCH: {company} funds 14 think tanks warning garage hackers might accidentally build Skynet.',
  'SEC FILING: {company} rebrands moat as "Alignment Infrastructure" — permanently immune to mergers.',
  'DC INSIDER: {company} hires former regulator as Chief Ethics Evangelist; competitor APIs mysteriously throttled.',
  'MARKET WIRE: {company} reaches 11+ compute clusters; moat officially enshrined in federal procurement rules.',
];

export const BOT_ARCHETYPES = {
  Bot_Speculator: {
    id: 'Bot_Speculator',
    label: 'Speculator',
    badge: 'SEED',
    description: 'Chases cheap Tier 1 founders and quick liquidity flips.',
  },
  Bot_Shark: {
    id: 'Bot_Shark',
    label: 'Shark',
    badge: 'M&A',
    description: 'Buys into small chains to farm Majority & Minority merger bonuses.',
  },
  Bot_Monopolist: {
    id: 'Bot_Monopolist',
    label: 'Monopolist',
    badge: 'MOAT',
    description: 'Pushes Tier 3 blue-chips to 11+ Regulatory Capture and total dominance.',
  },
};

export const PITCH_DECK_SLIDES = [
  {
    slide: '01 / 06',
    kicker: 'THE THESIS',
    title: 'Welcome to the AI Consolidation Bubble',
    subtitle: 'Everyone starts with $6,000 in dry powder and 6 compute tiles.',
    bullets: [
      'Your goal: finish with the highest Net Worth (Cash + Liquidated Equity) before the bubble pops.',
      'Build startups on the 12x9 compute grid, manipulate valuations, and exit on acquisitions.',
      'Inspired by classic hotel acquisition games — re-skinned for Silicon Valley.',
    ],
  },
  {
    slide: '02 / 06',
    kicker: 'THE BURN LOOP',
    title: 'Place 1 Tile -> Buy up to 3 Shares -> Refill',
    subtitle: 'Hover any tile in your rack to preview its exact market impact.',
    bullets: [
      'SEED: Isolated tile waits on the board as an unmerged startup.',
      'FOUNDS: Connecting to an unmerged tile lets you incorporate a new AI company (+1 free Founder Share!).',
      'GROWS: Adjacent to 1 active company expands its valuation tier.',
      'BUY STOCK: After placing, buy up to 3 shares total across any active companies.',
    ],
  },
  {
    slide: '03 / 06',
    kicker: 'ACQUISITIONS',
    title: 'Mergers Pay Majority & Minority Bonuses',
    subtitle: 'Connecting 2+ active companies triggers an instant Acquisition.',
    bullets: [
      'The larger company absorbs the smaller one(s). If tied in size, the merger triggerer picks the survivor.',
      'Before stock settles, defunct shareholders receive cash bonuses based on pre-merger valuation:',
      '2–4 Players: Majority (10x share price) & Minority (5x share price).',
      '5–6 Players: Adds 3rd-Place Advisory Bonus (2.5x share price, rounded up to $100). Ties split evenly!',
    ],
  },
  {
    slide: '04 / 06',
    kicker: 'EXIT LIQUIDITY',
    title: 'Hold, Sell, or Trade 2:1 into the Survivor',
    subtitle: 'Each defunct shareholder chooses their allocation in turn order.',
    bullets: [
      'SELL: Dump defunct shares to the bank for cash at their pre-merger share price.',
      'TRADE (2:1): Swap 2 defunct shares for 1 share of the surviving giant (up to bank availability).',
      'HOLD: Keep defunct shares hoping someone re-incorporates that zombie brand later.',
    ],
  },
  {
    slide: '05 / 06',
    kicker: 'THE MOAT',
    title: 'Regulatory Capture at 11+ Tiles',
    subtitle: 'Too big to fail. Too connected to acquire.',
    bullets: [
      'Once any company reaches 11+ tiles, it achieves REGULATORY CAPTURE (gold CAPTURED lock).',
      'Captured companies can NEVER be acquired by another company — they can only absorb smaller rivals.',
      'Any tile bridging two Captured companies becomes permanently DEAD (discard & draw a replacement).',
    ],
  },
  {
    slide: '06 / 06',
    kicker: 'THE EXIT',
    title: 'Declaring the IPO (End Game)',
    subtitle: 'Cash out before regulators notice the revenue multiples.',
    bullets: [
      'On your turn, you may declare End Game (IPO) if ANY company reaches 41+ tiles, OR ALL active companies have reached 11+ Regulatory Capture.',
      'At End Game, every active company pays out shareholder bonuses and all shares liquidate at market price.',
      'Highest total cash wins the cap table.',
    ],
  },
];
