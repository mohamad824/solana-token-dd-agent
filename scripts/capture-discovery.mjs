/**
 * Records the offline discovery sample: raw new/trending pool feeds plus a
 * candidates manifest pointing at per-token fixture dirs (captured by
 * capture-fixtures.mjs). Run after the token fixtures exist.
 *
 *   node scripts/capture-discovery.mjs
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const GT = "https://api.geckoterminal.com/api/v2";
const outDir = "fixtures/discovery";
mkdirSync(outDir, { recursive: true });

async function getJson(url) {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(url, { headers: { accept: "application/json" } });
    if (r.ok) return r.json();
    await new Promise((s) => setTimeout(s, 5000));
  }
  return null;
}

const newPools = await getJson(`${GT}/networks/solana/new_pools?page=1`);
writeFileSync(join(outDir, "new-pools.json"), JSON.stringify(newPools, null, 2));
console.log("saved new-pools.json", newPools?.data?.length);
const trending = await getJson(`${GT}/networks/solana/trending_pools?page=1`);
writeFileSync(join(outDir, "trending-pools.json"), JSON.stringify(trending, null, 2));
console.log("saved trending-pools.json", trending?.data?.length);

// Candidates: a recorded mix (established + rug/dead) so the offline
// shortlist/flagged split is meaningful. Reserve/age come from each token's
// recorded pools.json top pool.
const picks = [
  { dir: "bonk", source: "trending" },
  { dir: "validation/wif", source: "trending" },
  { dir: "validation/popcat", source: "trending" },
  { dir: "sketchy", source: "new" },
  { dir: "validation/enron", source: "new" },
  { dir: "validation/melania", source: "trending" },
];
const candidates = [];
for (const pick of picks) {
  const token = JSON.parse(readFileSync(join("fixtures", pick.dir, "token.json"), "utf8"));
  const pools = JSON.parse(readFileSync(join("fixtures", pick.dir, "pools.json"), "utf8"));
  const top = [...(pools.data ?? [])].sort((a, b) => Number(b.attributes.reserve_in_usd ?? 0) - Number(a.attributes.reserve_in_usd ?? 0))[0];
  candidates.push({
    address: token.data.attributes.address,
    dir: pick.dir,
    tokenName: top?.attributes?.name ?? token.data.attributes.name,
    poolAddress: top?.attributes?.address ?? "",
    dexId: top?.relationships?.dex?.data?.id ?? null,
    reserveUsd: top ? Number(top.attributes.reserve_in_usd) : null,
    poolCreatedAt: top?.attributes?.pool_created_at ?? null,
    source: pick.source,
  });
}
writeFileSync(
  join(outDir, "candidates.json"),
  JSON.stringify(
    {
      note: "Recorded discovery sample (2026-12-11). Candidates point at per-token fixture dirs captured by capture-fixtures.mjs; new-pools.json / trending-pools.json are the raw feeds recorded at the same time.",
      candidates,
    },
    null,
    2,
  ),
);
console.log("saved candidates.json", candidates.length);
