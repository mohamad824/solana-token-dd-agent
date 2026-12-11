# Demo video script (≤3 minutes)

**Story arc:** problem → run the agent on a real sketchy token → dual-score verdict (rug risk + momentum) → sellability proof → BONK contrast → MCP call from another agent.

## 0:00–0:25 — The problem

> "Every day, thousands of new Solana tokens launch. Most are dead within hours, and the ones that rug share the same fingerprints: two dollars of liquidity, ten wallets holding everything, a mint authority that can print supply — and sometimes a sell button that simply doesn't work. Checking all of that by hand takes twenty minutes across five websites. This agent does it in seconds, cites every number, and proves the token can actually be sold — without spending a cent."

Show: a fresh pump.fun token page (any token launched minutes ago).

## 0:25–1:35 — Run it live: the lottery ticket

1. Open the web UI (`npm run web`). Paste the fresh token's address. Click **Run due diligence**.
2. The dual-score verdict lands: **RUG RISK** and **MOMENTUM** side by side. Narrate:
   - "Momentum is spiking — buyers are pouring in. But look at the risk score next to it. The combined read calls this what it is: a lottery ticket."
   - Liquidity (reserve across pools, with the pool-sum vs token-level note if they disagree).
   - Holder concentration: point at the labeled table — "these top accounts are pool vaults, that's normal; *these* are investor wallets, and they hold the supply. The score uses the investor figure."
   - Authorities: **Security & authorities** — "mint and freeze authority, read from the mint account itself, not from a website's claim."
3. **Sellability card**: "And the question every honeypot hides: can you actually sell? The agent asked Jupiter for a sell quote, built the swap for a real holder, and simulated it on Solana RPC. Nothing was signed or sent — but now we *know*." (If the fresh token has no route or a reverting simulation, lean into it — that's the demo's best moment.)
4. Scroll: momentum signals table ("buyer growth ×3, buy share 70% — signals, not predictions"), **Proven facts vs Unproven claims**, and the Sources list: provider, endpoint, retrieval timestamp for every figure.

## 1:35–2:05 — The contrast

Run **Sample: BONK** (or live BONK): LOW RISK, 1M+ holders, authorities renounced, deep pools, sellability ✅ simulation-proven, momentum quiet-building. "Same agent, opposite profile — established, boring, sellable. The scores follow the data, not the ticker."

Optional 10s: CLI watch mode — `dd <token> --watch 1` printing status lines. "And it keeps watching: band change or a 20% liquidity drop raises an alert."

Optional 10s: add a wallet address → exposure card: "it also answers 'do I already hold this?' read-only — nothing is ever signed."

## 2:05–2:45 — Agents calling agents (MCP)

Show a terminal / agent client with the MCP server connected. Ask the other agent: *"Is this token safe to buy?"* — it calls `token_due_diligence` and answers from the memo: both scores, red flags, sellability, proven facts. "Any agent can now ground its token advice in cited onchain data instead of vibes."

## 2:45–3:00 — Close

> "CoinGecko onchain data decides the verdict; Solana RPC proves the authorities; a simulated sale proves the exit. Every figure cited, every gap admitted. That's the Solana Token DD — Early Alpha & Rug Detection Agent."

End card: repo URL + "Data by CoinGecko".

## Recording checklist

- [ ] Fresh sketchy token picked the same day (new_pools, reserve < $5k) — stale examples weaken the story
- [ ] `COINGECKO_API_KEY` set (Analyst key) so the demo runs on the CoinGecko API surface; Sources list shows `CoinGecko API`
- [ ] `SOLANA_RPC_URL` set to a non-throttled endpoint so the largest-accounts labeling appears live
- [ ] BONK contrast ready in a second tab
- [ ] MCP client pre-configured (`solana-dd` server) and tested once before recording
- [ ] Video ≤ 3:00, public link (YouTube/Loom/X)
