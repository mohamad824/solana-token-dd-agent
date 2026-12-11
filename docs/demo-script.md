# Demo video script (≤3 minutes)

**Story arc:** problem → run the agent on a real sketchy token → verdict → MCP call from another agent.

## 0:00–0:25 — The problem

> "Every day, thousands of new Solana tokens launch. Most are dead within hours, and the ones that rug share the same fingerprints: two dollars of liquidity, ten wallets holding everything, a mint authority that can print supply. Checking all of that by hand takes twenty minutes across five websites. This agent does it in seconds — and cites every number."

Show: a fresh pump.fun token page (any token launched minutes ago).

## 0:25–1:40 — Run it live

1. Open the web UI (`npm run web`). Paste the fresh token's address. Click **Run due diligence**.
2. Verdict card lands: score, band, red flags. Narrate the top three:
   - liquidity (reserve across pools, with the pool-sum vs token-level note if they disagree),
   - top-10 holder share from the concentration bar,
   - authorities: point at **Security & authorities** — "mint and freeze authority, read from the mint account itself, not from a website's claim."
3. Scroll: price sparkline ("one candle — it launched four minutes ago"), pools table, **Proven facts vs Unproven claims** — "everything on the left is backed by a cited source; everything on the right is marketing until proven otherwise."
4. Click a source badge / show the Sources list: provider, endpoint, retrieval timestamp for every figure.

## 1:40–2:10 — The contrast

Run **Sample: BONK** (or live BONK): LOW RISK, 1M+ holders, authorities renounced, deep pools. "Same agent, opposite verdict — the score follows the data, not the ticker."

Optional 15s: add a wallet address → exposure card: "and it answers 'do I already hold this?' read-only — nothing is ever signed."

## 2:10–2:50 — Agents calling agents (MCP)

Show a terminal / agent client with the MCP server connected. Ask the other agent: *"Is this token safe to buy?"* — it calls `token_due_diligence` and answers from the memo: score, red flags, proven facts. "Any agent can now ground its token advice in cited onchain data instead of vibes."

## 2:50–3:00 — Close

> "CoinGecko onchain data decides the verdict; Solana RPC proves the authorities. Every figure cited, every gap admitted. That's the Solana Token DD Agent."

End card: repo URL + "Data by CoinGecko".

## Recording checklist

- [ ] Fresh sketchy token picked the same day (new_pools, reserve < $5k) — stale examples weaken the story
- [ ] `COINGECKO_API_KEY` set (Analyst key) so the demo runs on the CoinGecko API surface; Sources list shows `CoinGecko API`
- [ ] `SOLANA_RPC_URL` set to a non-throttled endpoint so the largest-accounts cross-check appears
- [ ] BONK contrast ready in a second tab
- [ ] MCP client pre-configured (`solana-dd` server) and tested once before recording
- [ ] Video ≤ 3:00, public link (YouTube/Loom/X)
