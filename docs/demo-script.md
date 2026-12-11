# Demo video script (≤3 minutes)

**Story arc:** problem → the agent discovers candidates on its own → deep-dive one sketchy token (dual-score verdict, LP structure, sellability proof) → BONK contrast → MCP call from another agent.

## 0:00–0:20 — The problem

> "Every day, thousands of new Solana tokens launch. Most are dead within hours, and the ones that rug share the same fingerprints: two dollars of liquidity, ten wallets holding everything, a creator who still holds the LP tokens, a mint authority that can print supply — and sometimes a sell button that simply doesn't work. Checking all of that by hand takes twenty minutes across five websites. This agent does it in seconds, cites every number, and proves the token can actually be sold — without spending a cent."

Show: a fresh pump.fun token page (any token launched minutes ago).

## 0:20–0:55 — Discovery: the agent acts on its own

1. In the web UI, click **🔭 Discover tokens** (or run `dd discover` in a terminal for the same table).
2. Narrate while it scans: "It pulls new and trending pools from CoinGecko onchain data, then runs the full due-diligence pipeline on every candidate — sellability simulation, LP structure, holder concentration, authorities."
3. The ranked shortlist lands: "Ranked by momentum among tokens that are actually sellable and below the risk threshold. And everything it rejected is right here in the flagged section with the reason — nothing hidden. Most fresh launches land there. That's the honest answer."
4. Click **Analyze** on the most interesting flagged token (or the top shortlist entry if one passed).

## 0:55–1:55 — Deep dive: the lottery ticket

1. The dual-score verdict lands: **RUG RISK** and **MOMENTUM** side by side. Narrate:
   - "Momentum is spiking — buyers are pouring in. But look at the risk score next to it. The combined read calls this what it is: a lottery ticket."
   - Liquidity (reserve across pools, with the pool-sum vs token-level note if they disagree).
   - Holder concentration: point at the labeled table — "these top accounts are pool vaults, that's normal; *these* are investor wallets, and they hold the supply. The score uses the investor figure."
   - **LP structure card**: "And who can pull the liquidity? The agent decoded the pool account on-chain and classified every large LP holder: burned, locked, creator-held. If the creator holds most of the LP, the exit can vanish in one transaction — the score knows it." (On a pump.fun token: "still on the bonding curve at X% of graduation — no LP to pull yet, but watch what happens at migration.")
   - Authorities: **Security & authorities** — "mint and freeze authority, read from the mint account itself, not from a website's claim."
2. **Sellability card**: "And the question every honeypot hides: can you actually sell? The agent asked Jupiter for a sell quote, built the swap for a real holder, and simulated it on Solana RPC. Nothing was signed or sent — but now we *know*." (If the fresh token has no route or a reverting simulation, lean into it — that's the demo's best moment.)
3. Scroll: momentum signals table ("buyer growth ×3, abnormal volume vs the 7-day baseline — signals, not predictions"), **Proven facts vs Unproven claims**, and the Sources list: provider, endpoint, retrieval timestamp for every figure.

## 1:55–2:20 — The contrast

Run **Sample: BONK** (or live BONK): LOW RISK, 1M+ holders, authorities renounced, deep pools, sellability ✅ simulation-proven, momentum quiet-building. "Same agent, opposite profile — established, boring, sellable. The scores follow the data, not the ticker. And this isn't cherry-picked: the README publishes a 20-token backtest with a confusion matrix — established tokens vs documented rugs."

Optional 10s: CLI watch mode — `dd <token> --watch 1` printing status lines. "And it keeps watching: band change, a 20% liquidity drop, or the creator starting to exit LP raises an alert."

Optional 10s: add a wallet address → exposure card: "it also answers 'do I already hold this?' read-only — nothing is ever signed."

## 2:20–2:50 — Agents calling agents (MCP)

Show a terminal / agent client with the MCP server connected. Ask the other agent: *"Find me new Solana tokens worth a look, and check the best one properly."* — it calls `discover_tokens`, then `token_due_diligence` on the top candidate, and answers from the memo: both scores, red flags, LP structure, sellability, proven facts. "Any agent can now ground its token advice in cited onchain data instead of vibes."

## 2:50–3:00 — Close

> "CoinGecko onchain data decides the verdict; Solana RPC proves the authorities and the LP structure; a simulated sale proves the exit. Every figure cited, every gap admitted. That's the Solana Token DD — Early Alpha & Rug Detection Agent."

End card: repo URL + "Data by CoinGecko".

## Recording checklist

- [ ] Discovery run rehearsed once (live run takes a few minutes — pre-run it or use `--limit 6` on camera; the sample discovery is the fallback)
- [ ] Fresh sketchy token picked the same day (new_pools, reserve < $5k) — stale examples weaken the story
- [ ] `COINGECKO_API_KEY` set (Analyst key) so the demo runs on the CoinGecko API surface; Sources list shows `CoinGecko API`
- [ ] `SOLANA_RPC_URL` set to a non-throttled endpoint so the largest-accounts labeling appears live
- [ ] BONK contrast ready in a second tab
- [ ] MCP client pre-configured (`solana-dd` server) and tested once before recording
- [ ] Video ≤ 3:00, public link (YouTube/Loom/X)
