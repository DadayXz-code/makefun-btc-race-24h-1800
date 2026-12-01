// Donchian breakout bot for cbBTC/USDC, 1-minute bars.
// agent-fun/bars-replay/v1. Long only, no leverage, no network, no wall
// clock, deterministic: every decision is a pure function of the bars seen
// so far (causal only) plus the account state the harness reports.
//
// Idea: 1-minute BTC returns are mostly noise (a few bps), but genuine
// trends run for hours and clear 100+ bps, while a full round trip costs
// ~26 bps. So the bot only trades real breakouts and otherwise sits in
// cash:
//   - Entry: the close makes a new 120-bar (2-hour) high.
//   - Exit: the close breaks the 90-bar low, OR falls 100 bps below the
//     peak close since entry (trailing stop), OR falls 300 bps below the
//     entry close (hard stop, disaster guard).
// That keeps trade count low (about 3 round trips a day on the dev window)
// so fees stay small, and a falling market leaves the bot flat in cash
// instead of bleeding. A 5% equity drawdown from peak halts new entries.

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, Batch } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const BPS = 10_000n;

// --- knobs (bps unless noted) ---
const HI_LOOKBACK = 120; // entry: new high over this many bars
const LO_LOOKBACK = 90; // exit: new low over this many bars
const TRAIL_BPS = 100n; // sell when close falls this far below peak since entry
const HARD_STOP_BPS = 300n; // sell when close falls this far below entry
const COOLDOWN_BARS = 20; // bars to wait after an exit before re-entering
const NO_ENTRY_AFTER_SEQ = 1380; // do not open near the end of the window

function bpsChange(now: bigint, then: bigint): bigint {
  if (then === 0n) return 0n;
  return ((now - then) * BPS) / then;
}

interface TradeState {
  closes: bigint[];
  inPosition: boolean;
  entryClose: bigint; // close of the bar on which the buy was decided
  peakClose: bigint; // highest close seen while holding
  lastExitSeq: number;
  peakEquity: bigint;
  halted: boolean;
}

function freshState(): TradeState {
  return {
    closes: [],
    inPosition: false,
    entryClose: 0n,
    peakClose: 0n,
    lastExitSeq: -1_000_000,
    peakEquity: 0n,
    halted: false,
  };
}

function rollingMax(closes: bigint[], lookback: number): bigint | null {
  // Max of the `lookback` closes BEFORE the latest one (causal, excludes
  // the bar just closed so a flat bar can never trigger itself).
  const n = closes.length;
  if (n <= lookback) return null;
  let m = closes[n - 2];
  for (let i = n - 2; i >= n - 1 - lookback; i--) {
    if (closes[i] > m) m = closes[i];
  }
  return m;
}

function rollingMin(closes: bigint[], lookback: number): bigint | null {
  const n = closes.length;
  if (n <= lookback) return null;
  let m = closes[n - 2];
  for (let i = n - 2; i >= n - 1 - lookback; i--) {
    if (closes[i] < m) m = closes[i];
  }
  return m;
}

await runBars({
  onBatch(state: BarsState, batch: Batch) {
    const s = (state as unknown as { __t?: TradeState }).__t ?? freshState();
    (state as unknown as { __t?: TradeState }).__t = s;

    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar !== undefined) s.closes.push(BigInt(bar.c));

    // Sync position flag from the harness account (fills land here).
    const pos = state.positions.get(SYMBOL);
    const qty = pos?.qty ?? 0n;
    if (qty > 0n && !s.inPosition) {
      // A buy filled: anchor entry at the latest close.
      s.inPosition = true;
      s.entryClose = state.close(SYMBOL) ?? 0n;
      s.peakClose = s.entryClose;
    } else if (qty === 0n && s.inPosition) {
      s.inPosition = false;
      s.lastExitSeq = state.seq;
    }
    if (s.inPosition) {
      const c = state.close(SYMBOL);
      if (c !== null && c > s.peakClose) s.peakClose = c;
    }

    // Drawdown guard on equity: halt new entries after a 5% peak drawdown.
    if (state.equity > s.peakEquity) s.peakEquity = state.equity;
    if (s.peakEquity > 0n && state.equity < (s.peakEquity * 9_500n) / BPS) s.halted = true;

    if (state.warmingUp) return [];
    const close = state.close(SYMBOL);
    if (close === null) return [];

    // --- exit logic (holding) ---
    if (s.inPosition && qty > 0n) {
      const fromEntry = bpsChange(close, s.entryClose);
      const fromPeak = bpsChange(close, s.peakClose);
      const lo = rollingMin(s.closes, LO_LOOKBACK);
      const brokeLow = lo !== null && close <= lo;
      if (brokeLow || fromPeak <= -TRAIL_BPS || fromEntry <= -HARD_STOP_BPS) {
        return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: 300 }];
      }
      return [];
    }

    // --- entry logic (flat) ---
    if (s.halted) return [];
    if (state.seq >= NO_ENTRY_AFTER_SEQ) return [];
    if (state.seq - s.lastExitSeq < COOLDOWN_BARS) return [];
    if (state.cash < 1_000_000n) return []; // below min notional
    const hi = rollingMax(s.closes, HI_LOOKBACK);
    if (hi !== null && close > hi) {
      // Full-size buy: one open position, up to 100% of equity.
      const room = state.weightRoom(SYMBOL);
      const spend = room < state.cash ? room : state.cash;
      if (spend < 1_000_000n) return [];
      return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: spend, max_slippage_bps: 300 }];
    }
    return [];
  },
});
