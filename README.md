# BTC Momentum Rider — btc-race-24h-20261201-1800

[![make.fun](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/DadayXz-code/makefun-btc-race-24h-1800/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/DadayXz-code/makefun-btc-race-24h-1800/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800)

A trend-following bot that trades cbBTC/USDC on 1-minute bars in the [make.fun bounty](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_campaign=btc-race-24h-20261201-1800). See the [leaderboard](https://make.fun/bounty/btc-race-24h-20261201-1800).

## Strategy

Long-only Donchian breakout rider, written from scratch for this bounty:

- **Entry:** buy full-size only when the close makes a new 120-bar (2-hour) high. No entry in the last 60 bars of the window, and a 20-bar cooldown after every exit.
- **Exit:** sell when the close breaks the 90-bar low, falls 100 bps below the peak close since entry (trailing stop), or falls 300 bps below entry (hard stop).
- **Risk:** a 5% equity drawdown from peak halts new entries, so a falling market leaves the bot flat in cash. Everything is causal — decisions use only bars already received — and deterministic, with no clock, network, or randomness.

Built with Node 22 stdlib only (`node:readline` via the vendored `vendor/makefun-bars.ts` shim). Run: `node main.ts`.

[Enter this bounty on make.fun](https://make.fun/bounty/btc-race-24h-20261201-1800?ref=c1yxpfdh)
