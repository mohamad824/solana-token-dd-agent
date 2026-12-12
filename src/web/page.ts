/** Single-page UI. Vanilla JS + inline SVG charts; no build step, no CDN. */
export const PAGE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Solana Token DD — Early Alpha & Rug Detection Agent</title>
<style>
  :root{
    --bg:#0b0f14; --panel:#121922; --panel2:#0f151e; --line:#1f2b3a;
    --text:#e6edf3; --muted:#8b9bb4; --accent:#14f195; --accent2:#9945ff;
    --red:#ff5c5c; --amber:#ffb454; --green:#3ddc84;
  }
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--text);font:15px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
  header{border-bottom:1px solid var(--line);background:linear-gradient(90deg,#0d1420,#101a2a)}
  .wrap{max-width:1080px;margin:0 auto;padding:0 20px}
  .head{display:flex;justify-content:space-between;align-items:center;padding:18px 0;gap:16px;flex-wrap:wrap}
  .brand{display:flex;align-items:center;gap:12px}
  .logo{width:38px;height:38px;border-radius:10px;background:linear-gradient(135deg,var(--accent2),var(--accent));display:grid;place-items:center;font-weight:800;color:#06130c;font-size:18px}
  h1{font-size:19px;margin:0}
  .sub{color:var(--muted);font-size:13px}
  .attrib{font-size:12px;color:var(--muted)}
  .attrib a{color:var(--accent)}
  main{padding:26px 0 60px}
  .search{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:18px}
  .row{display:flex;gap:10px;flex-wrap:wrap}
  input{flex:1;min-width:240px;background:var(--panel2);border:1px solid var(--line);border-radius:10px;color:var(--text);padding:12px 14px;font-size:14px}
  input:focus{outline:2px solid var(--accent2);border-color:transparent}
  button{background:linear-gradient(90deg,var(--accent2),#7a3cff);color:#fff;border:0;border-radius:10px;padding:12px 20px;font-weight:700;cursor:pointer;font-size:14px}
  button.ghost{background:transparent;border:1px solid var(--line);color:var(--text);font-weight:600}
  button:disabled{opacity:.5;cursor:wait}
  .hint{color:var(--muted);font-size:12.5px;margin-top:10px}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:16px}
  @media(max-width:820px){.grid{grid-template-columns:1fr}}
  .card{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:18px}
  .card h2{font-size:13px;text-transform:uppercase;letter-spacing:.08em;color:var(--muted);margin:0 0 12px}
  .verdict{display:flex;gap:20px;align-items:center;flex-wrap:wrap}
  .score{font-size:52px;font-weight:800;line-height:1}
  .band{font-size:13px;font-weight:800;letter-spacing:.06em;padding:4px 10px;border-radius:999px}
  .band-low{background:#123324;color:var(--green)} .band-moderate{background:#2e2a12;color:#ffd75e}
  .band-elevated{background:#33240f;color:var(--amber)} .band-high{background:#381b14;color:#ff9a5c} .band-extreme{background:#3a1414;color:var(--red)}
  .flags li{margin:6px 0}
  .kv{display:grid;grid-template-columns:1fr auto;gap:8px 14px}
  .kv dt{color:var(--muted)} .kv dd{margin:0;font-weight:600;text-align:right}
  .src{font-size:10.5px;color:var(--accent);border:1px solid #1e4634;border-radius:4px;padding:0 4px;margin-left:6px;vertical-align:2px;white-space:nowrap}
  table{width:100%;border-collapse:collapse;font-size:13.5px}
  th,td{text-align:left;padding:7px 8px;border-bottom:1px solid var(--line)}
  th{color:var(--muted);font-weight:600;font-size:12px;text-transform:uppercase;letter-spacing:.05em}
  .mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;word-break:break-all}
  .ok{color:var(--green)} .bad{color:var(--red)} .warn{color:var(--amber)}
  ul.tight{margin:6px 0;padding-left:18px} ul.tight li{margin:5px 0}
  .sources{font-size:12px;color:var(--muted)}
  .sources li{margin:4px 0}
  .gap{color:var(--amber)}
  .loading{color:var(--muted);padding:22px 0}
  .err{background:#3a1414;border:1px solid #5c2020;border-radius:10px;padding:14px;margin-top:16px}
  footer{border-top:1px solid var(--line);color:var(--muted);font-size:12.5px;padding:18px 0 30px}
  footer a{color:var(--accent)}
  .bar{display:flex;height:26px;border-radius:8px;overflow:hidden;border:1px solid var(--line)}
  .bar div{display:grid;place-items:center;font-size:11px;color:#06130c;font-weight:700;min-width:0;overflow:hidden;white-space:nowrap}
</style>
</head>
<body>
<header><div class="wrap head">
  <div class="brand"><div class="logo">DD</div>
    <div><h1>Solana Token DD — Early Alpha &amp; Rug Detection</h1><div class="sub">Risk score + momentum signals for any Solana token — every figure cited, sellability simulated</div></div>
  </div>
  <div class="attrib">Market data by <a href="https://www.coingecko.com" target="_blank" rel="noopener">CoinGecko</a> · Solana mainnet RPC</div>
</div></header>
<main><div class="wrap">
  <section class="search">
    <div class="row">
      <input id="q" placeholder="Token address or ticker — e.g. DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263 or BONK" autocomplete="off">
      <button id="go">Run due diligence</button>
    </div>
    <div class="row" style="margin-top:10px">
      <input id="wallet" placeholder="Optional: your public wallet address — exposure check (read-only)" autocomplete="off">
      <button class="ghost" data-sample="bonk">Sample: BONK</button>
      <button class="ghost" data-sample="sketchy">Sample: sketchy token</button>
    </div>
    <div class="row" style="margin-top:10px">
      <button id="discover">🔭 Discover tokens</button>
      <button class="ghost" id="discover-sample">Discover (sample)</button>
      <span class="hint" style="margin:0;align-self:center">Scans new + trending pools, runs the full dual-score pipeline on each candidate, ranks by momentum. Takes a few minutes live.</span>
    </div>
    <div class="row" style="margin-top:10px">
      <input id="cmp-a" placeholder="Compare A: token address or ticker" autocomplete="off">
      <input id="cmp-b" placeholder="Compare B: token address or ticker" autocomplete="off">
      <button id="compare">⚖️ Compare</button>
      <button class="ghost" id="compare-sample">Compare (sample)</button>
    </div>
    <div class="hint">Live mode uses the CoinGecko API when COINGECKO_API_KEY is set, otherwise the keyless GeckoTerminal mirror of CoinGecko onchain data. Sample buttons replay recorded responses offline. Nothing is signed; wallet checks are read-only.</div>
  </section>
  <div id="out"></div>
</div></main>
<footer><div class="wrap">Data by <a href="https://www.coingecko.com" target="_blank" rel="noopener">CoinGecko</a>. Research tooling, not financial advice. Built for the CoinGecko × Superteam “Long Tail” hackathon.</div></footer>
<script>
const $=s=>document.querySelector(s);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const usd=n=>n==null?"n/a":Math.abs(n)>=1e6?"$"+(n/1e6).toFixed(2)+"M":Math.abs(n)>=1e3?"$"+(n/1e3).toFixed(1)+"k":"$"+n.toFixed(2);
const prc=n=>n==null?"n/a":n>=1?"$"+n.toFixed(4):n>=0.01?"$"+n.toFixed(6):"$"+n.toFixed(12).replace(/0+$/,"").replace(/\.$/,"");
const pct=(n,d=1)=>n==null?"n/a":n.toFixed(d)+"%";
const num=n=>n==null?"n/a":Number(n).toLocaleString("en-US",{maximumFractionDigits:2});
const src=s=>s?'<span class="src" title="'+esc(s.provider+" — "+s.endpoint+" — "+s.retrievedAt)+'">'+esc(s.id)+"</span>":"";

function sparkline(pts){
  if(!pts||pts.length===0)return "<div class='sub'>No price history available.</div>";
  if(pts.length===1)return "<div class='sub'>Only one daily candle so far — this token is brand new. Close: "+prc(pts[0].close)+"</div>";
  const w=460,h=110,pad=6;
  const closes=pts.map(p=>p.close), min=Math.min(...closes), max=Math.max(...closes), range=(max-min)||1;
  const x=i=>pad+i*(w-2*pad)/(pts.length-1), y=v=>h-pad-((v-min)/range)*(h-2*pad);
  const d=pts.map((p,i)=>(i?"L":"M")+x(i).toFixed(1)+" "+y(p.close).toFixed(1)).join(" ");
  const up=closes[closes.length-1]>=closes[0];
  return '<svg viewBox="0 0 '+w+" "+h+'" width="100%" height="'+h+'" preserveAspectRatio="none"><path d="'+d+'" fill="none" stroke="'+(up?"#3ddc84":"#ff5c5c")+'" stroke-width="2"/></svg>'
    +'<div class="sub">30d high '+prc(max)+" · low "+prc(min)+" · last "+prc(closes[closes.length-1])+"</div>";
}
function holderBar(h){
  if(!h||h.top10Pct==null)return "<div class='sub'>Holder distribution unavailable.</div>";
  const seg=[["Top 10",h.top10Pct,"#ff5c5c"],["11–20",h.pct11to20||0,"#ffb454"],["21–40",h.pct21to40||0,"#ffd75e"],["Rest",h.restPct||0,"#3ddc84"]];
  return '<div class="bar">'+seg.map(s=>'<div style="width:'+s[1]+'%;background:'+s[2]+'">'+(s[1]>=7?s[0]+" "+s[1].toFixed(1)+"%":"")+"</div>").join("")+"</div>"
    +'<div class="sub" style="margin-top:6px">'+seg.map(s=>s[0]+" "+s[1].toFixed(1)+"%").join(" · ")+"</div>";
}
function render(r){
  const t=r.token.value,m=r.market?.value,sec=r.security?.value;
  const bandLabel={low:"LOW RISK",moderate:"MODERATE RISK",elevated:"ELEVATED RISK",high:"HIGH RISK",extreme:"EXTREME RISK"}[r.risk.band];
  let h="";
  const momLabel={dormant:"DORMANT",mild:"MILD",building:"BUILDING",strong:"STRONG",explosive:"EXPLOSIVE"}[r.momentum.band];
  h+='<section class="card" style="margin-top:16px"><div class="verdict">'
    +'<div><div class="sub">RUG RISK</div><div class="score">'+r.risk.score+'<span style="font-size:18px;color:var(--muted)">/100</span></div></div>'
    +'<div><div class="sub">MOMENTUM</div><div class="score" style="color:var(--accent)">'+r.momentum.score+'<span style="font-size:18px;color:var(--muted)">/100</span></div></div>'
    +'<div><span class="band band-'+r.risk.band+'">'+bandLabel+'</span> <span class="band" style="background:#123324;color:var(--green)">MOMENTUM '+momLabel+'</span>'
    +'<div style="margin-top:8px"><strong>'+esc(t.name||"Unknown")+" ("+esc(t.symbol||"?")+')</strong> · confidence '+esc(r.risk.confidence)+"</div>"
    +'<div class="mono">'+esc(t.address)+"</div>"
    +'<div class="sub">Generated '+esc(r.generatedAt)+" · mode: "+esc(r.providerMode)+"</div></div></div>"
    +'<p style="margin:10px 0 0"><strong>Combined read:</strong> '+esc(r.momentum.combinedRead)+"</p>";
  if(r.risk.redFlags.length)h+='<ul class="tight flags">'+r.risk.redFlags.map(f=>"<li>🚩 "+esc(f)+"</li>").join("")+"</ul>";
  else h+='<p class="ok">No red flags triggered by the scoring rules. That is not a safety guarantee.</p>';
  h+='<details><summary style="cursor:pointer;color:var(--muted)">Risk score breakdown</summary><ul class="tight">'
    +r.risk.items.map(i=>"<li><strong>"+(i.points>=0?"+":"")+i.points+"</strong> "+esc(i.label)+" — "+esc(i.evidence)+"</li>").join("")+"</ul></details></section>";

  h+='<div class="grid">';
  h+='<section class="card"><h2>Key figures</h2><dl class="kv">';
  if(m){const s=src(r.market.source);
    h+="<dt>Price</dt><dd>"+prc(m.priceUsd)+s+"</dd><dt>Market cap</dt><dd>"+usd(m.marketCapUsd)+s+"</dd><dt>FDV</dt><dd>"+usd(m.fdvUsd)+s
      +"</dd><dt>Total liquidity</dt><dd>"+usd(m.totalReserveUsd)+s+"</dd><dt>24h volume</dt><dd>"+usd(m.volume24hUsd)+s+"</dd><dt>Total supply</dt><dd>"+num(m.totalSupply)+s+"</dd>";}
  if(r.holders)h+="<dt>Holders</dt><dd>"+num(r.holders.value.count)+src(r.holders.source)+"</dd>";
  if(r.concentration?.value?.labelingAvailable)h+="<dt>Top-10 investor share</dt><dd>"+pct(r.concentration.value.top10InvestorPct)+src(r.concentration.source)+"</dd>";
  if(r.sellability)h+="<dt>Sellability</dt><dd>"+esc(r.sellability.value.status)+src(r.sellability.source)+"</dd>";
  if(sec&&sec.gtScore!=null)h+="<dt>GT trust score</dt><dd>"+sec.gtScore.toFixed(1)+"/100"+src((r.holders||r.security).source)+"</dd>";
  h+="</dl></section>";

  h+='<section class="card"><h2>Price history (30d)'+(r.ohlcv?src(r.ohlcv.source):"")+"</h2>"+sparkline(r.ohlcv?.value)+"</section>";

  h+='<section class="card"><h2>Holder concentration'+(r.holders?src(r.holders.source):"")+"</h2>"+holderBar(r.holders?.value);
  if(r.concentration?.value?.labeledAccounts?.length){
    const c=r.concentration.value;
    h+='<div class="sub" style="margin-top:8px">Top-10 all accounts '+pct(c.top10AllPct)+" · top-10 investor wallets "+pct(c.top10InvestorPct)+" · vaults "+pct(c.vaultSharePct)+" (pool-vault-aware, Solana RPC)"+src(r.concentration.source)+"</div>"
      +'<table style="margin-top:6px"><tr><th>Largest account</th><th>Kind</th><th>% supply</th></tr>'
      +c.labeledAccounts.slice(0,6).map(a=>'<tr><td class="mono">'+esc(a.address.slice(0,10))+"…"+esc(a.address.slice(-6))+"</td><td>"+esc(a.kind)+"</td><td>"+pct(a.pctOfSupply,2)+"</td></tr>").join("")+"</table>";
  } else if(r.largestAccounts?.value?.length){
    h+='<table style="margin-top:10px"><tr><th>Largest account</th><th>% supply</th></tr>'
      +r.largestAccounts.value.slice(0,5).map(a=>'<tr><td class="mono">'+esc(a.address.slice(0,10))+"…"+esc(a.address.slice(-6))+"</td><td>"+pct(a.pctOfSupply,2)+"</td></tr>").join("")+"</table>"
      +'<div class="sub">Cross-check via Solana RPC'+src(r.largestAccounts.source)+"</div>";
  }
  h+="</section>";

  h+='<section class="card"><h2>Security &amp; authorities'+(r.security?src(r.security.source):"")+"</h2>";
  if(sec){
    const auth=v=>v==null?'<span class="warn">unknown</span>':v==="no"?'<span class="ok">renounced / none</span>':'<span class="bad">ACTIVE</span>';
    h+='<dl class="kv"><dt>Mint authority</dt><dd>'+auth(sec.mintAuthority)+"</dd><dt>Freeze authority</dt><dd>"+auth(sec.freezeAuthority)
      +"</dd><dt>Token program</dt><dd>"+esc(sec.tokenProgram||"unknown")+"</dd><dt>Honeypot flag</dt><dd>"+esc(sec.isHoneypot||"unknown")+"</dd>";
    if(sec.transferFeePct!=null)h+="<dt>Transfer fee</dt><dd>"+sec.transferFeePct+"%</dd>";
    if(sec.permanentDelegate)h+='<dt>Permanent delegate</dt><dd class="bad">SET</dd>';
    if(sec.developerHoldingPct!=null)h+="<dt>Developer holds</dt><dd>"+pct(sec.developerHoldingPct,2)+"</dd>";
    h+="</dl>";
  } else h+='<div class="sub">Unavailable — see data gaps.</div>';
  h+="</section>";

  h+='<section class="card"><h2>Sellability — simulated sale'+(r.sellability?src(r.sellability.source):"")+"</h2>";
  if(r.sellability){
    const sell=r.sellability.value;
    const st={sellable:'<span class="ok">✅ SELLABLE — simulation succeeded</span>',"no-route":'<span class="bad">🚩 NO JUPITER SELL ROUTE</span>',"simulation-failed":'<span class="bad">🚩 SIMULATION REVERTED</span>',unknown:'<span class="warn">⚠️ INCONCLUSIVE</span>'}[sell.status];
    h+='<dl class="kv"><dt>Status</dt><dd>'+st+"</dd>";
    if(sell.quote)h+="<dt>Route</dt><dd>"+esc(sell.quote.routeLabels.join(" → "))+"</dd><dt>Quote out</dt><dd>"+sell.quote.outAmountSol.toFixed(6)+" SOL</dd>";
    if(sell.priceImpactPct!=null)h+="<dt>Price impact</dt><dd>"+pct(sell.priceImpactPct,3)+"</dd>";
    if(sell.effectiveTaxPct!=null)h+="<dt>Effective sell tax (est.)</dt><dd>"+pct(sell.effectiveTaxPct)+"</dd>";
    if(sell.simulation)h+="<dt>Simulation</dt><dd>"+(sell.simulation.ok?"succeeded":"failed")+"</dd>";
    h+='</dl><div class="sub" style="margin-top:8px">'+esc(sell.note)+" Nothing was signed or sent.</div>";
  } else h+='<div class="sub">Unavailable — see data gaps.</div>';
  h+="</section>";

  h+='<section class="card"><h2>LP structure — who can pull the liquidity?'+(r.lp?src(r.lp.source):"")+"</h2>";
  if(r.lp?.value?.pools?.length){
    for(const lp of r.lp.value.pools){
      h+='<div class="mono" style="margin-bottom:4px">'+esc(lp.poolAddress.slice(0,10))+"…"+esc(lp.poolAddress.slice(-6))+" · "+esc(lp.dexId||"")+(r.lp.value.main?.poolAddress===lp.poolAddress?" · main pool":"")+"</div>";
      if(lp.lpMint){
        h+='<dl class="kv"><dt>LP burned</dt><dd>'+pct(lp.burnedPct)+"</dd><dt>LP locked (locker programs)</dt><dd>"+pct(lp.lockedPct)
          +'</dd><dt>Creator LP share</dt><dd class="'+(lp.creatorLpPct>=20?"bad":lp.creatorLpPct>=5?"warn":"ok")+'">'+pct(lp.creatorLpPct)
          +"</dd><dt>Largest LP holder</dt><dd>"+pct(lp.topLpHolderPct)+"</dd><dt>LP supply</dt><dd>"+num(lp.lpSupplyUi)+"</dd></dl>";
      } else if(lp.kind==="pump-fun-curve"){
        h+='<dl class="kv"><dt>Bonding-curve progress</dt><dd>'+pct(lp.curveProgressPct)+"</dd><dt>Graduated</dt><dd>"+(lp.curveComplete?"yes":"no")+"</dd></dl>";
      }
      h+='<div class="sub" style="margin:6px 0 10px">'+esc(lp.note)+"</div>";
    }
  } else h+='<div class="sub">Unavailable — see data gaps.</div>';
  h+="</section>";

  h+='<section class="card"><h2>Buy/sell pressure &amp; insider signals'+(r.pressure?src(r.pressure.source):"")+"</h2>";
  if(r.pressure){
    const p=r.pressure.value;
    h+='<dl class="kv"><dt>Buy share of volume</dt><dd>'+pct(p.buySharePct)+"</dd><dt>Buys / sells</dt><dd>"+p.buyCount+" / "+p.sellCount
      +"</dd><dt>Unique buyers / sellers</dt><dd>"+p.uniqueBuyers+" / "+p.uniqueSellers+"</dd>";
    if(p.largestSellSharePct!=null)h+="<dt>Largest single sell</dt><dd>"+pct(p.largestSellSharePct)+" of sell volume</dd>";
    h+="</dl>";
  }
  if(r.sniper){
    const sn=r.sniper.value;
    if(sn.earlyBuyerVolumeSharePct!=null)h+='<div class="sub" style="margin-top:8px">First-hour buyers: '+pct(sn.earlyBuyerVolumeSharePct)+" of analyzed buy volume ("+(sn.earlyBuyerCount??"n/a")+" wallets)</div>";
    else if(sn.earlyBuyerGap)h+='<div class="sub" style="margin-top:8px">Early-buyer share unavailable: '+esc(sn.earlyBuyerGap)+"</div>";
    if(sn.fundingClusters.length)h+='<ul class="tight">'+sn.fundingClusters.map(c=>'<li>🚩 '+c.wallets.length+' top wallet(s) share funder <span class="mono">'+esc(c.funder.slice(0,10))+"…</span>"+(c.funderIsDeveloper?" (developer wallet)":"")+"</li>").join("")+"</ul>";
    else h+='<div class="sub" style="margin-top:8px">No shared-funder cluster among '+sn.walletsChecked+" checked top wallets.</div>";
    if(sn.earlyBuyerTrackRecord?.length)h+='<div class="sub" style="margin-top:8px">Early-buyer track record (weak proxy, low confidence): '
      +sn.earlyBuyerTrackRecord.map(t=>'<span class="mono">'+esc(t.wallet.slice(0,8))+"…</span> "+(t.holdsEstablished.length?"holds "+esc(t.holdsEstablished.join(", ")):"holds no BONK/WIF/JUP")).join(" · ")+"</div>";
  }
  h+="</section>";

  h+='<section class="card"><h2>Momentum signals — early alpha</h2><div class="sub" style="margin-bottom:8px">Signals, not predictions — momentum does not imply future price.</div><table><tr><th>Signal</th><th>Points</th><th>Evidence</th></tr>'
    +r.momentum.signals.map(s=>"<tr><td>"+esc(s.label)+"</td><td>"+s.points+"/"+s.maxPoints+"</td><td>"+esc(s.evidence)+"</td></tr>").join("")+"</table></section></div>";

  h+='<section class="card" style="margin-top:16px"><h2>Liquidity &amp; pools'+(r.pools?src(r.pools.source):"")+"</h2>";
  if(r.pools?.value?.length){
    h+="<table><tr><th>Pool</th><th>DEX</th><th>Reserve</th><th>24h vol</th><th>24h Δ</th><th>Buys/Sells</th><th>Created</th></tr>"
      +r.pools.value.slice(0,8).map(p=>"<tr><td>"+esc(p.name)+"</td><td>"+esc(p.dexId||"n/a")+"</td><td>"+usd(p.reserveUsd)+"</td><td>"+usd(p.volume24hUsd)+"</td><td>"+pct(p.priceChange24hPct)+"</td><td>"+(p.txns24h.buys??"n/a")+"/"+(p.txns24h.sells??"n/a")+"</td><td>"+esc((p.createdAt||"").slice(0,10))+"</td></tr>").join("")+"</table>";
  } else h+='<div class="sub">No indexed pools found.</div>';
  h+="</section>";

  if(r.walletExposure){
    const w=r.walletExposure.value;
    h+='<section class="card" style="margin-top:16px"><h2>Wallet exposure'+src(r.walletExposure.source)+'</h2><p>'
      +(w.holdsToken?"Wallet <span class='mono'>"+esc(w.wallet)+"</span> holds <strong>"+num(w.uiBalance)+"</strong> tokens = <strong>"+pct(w.pctOfSupply,4)+"</strong> of supply ("+usd(w.valueUsd)+")."
                     :"Wallet <span class='mono'>"+esc(w.wallet)+"</span> holds <strong>none</strong> of this token.")
      +" Read-only check; nothing was signed.</p></section>";
  }

  h+='<div class="grid"><section class="card"><h2>Proven facts</h2><ul class="tight">'
    +r.provenFacts.map(f=>"<li>"+esc(f)+"</li>").join("")+'</ul></section>'
    +'<section class="card"><h2>Unproven claims</h2><ul class="tight">'
    +r.unprovenClaims.map(f=>"<li>"+esc(f)+"</li>").join("")+"</ul></section></div>";

  if(r.comparables?.value?.length){
    h+='<section class="card" style="margin-top:16px"><h2>Category comparables'+src(r.comparables.source)+"</h2><table><tr><th>Coin</th><th>Market cap</th><th>Price</th><th>24h Δ</th></tr>"
      +r.comparables.value.map(c=>"<tr><td>"+esc(c.name)+" ("+esc(c.symbol.toUpperCase())+")</td><td>"+usd(c.marketCapUsd)+"</td><td>"+prc(c.priceUsd)+"</td><td>"+pct(c.priceChange24hPct)+"</td></tr>").join("")+"</table></section>";
  }

  if(r.dataGaps.length){
    h+='<section class="card" style="margin-top:16px"><h2>Data gaps</h2><ul class="tight">'
      +r.dataGaps.map(g=>'<li><strong class="gap">'+esc(g.section)+":</strong> "+esc(g.reason)+"</li>").join("")+"</ul></section>";
  }

  h+='<section class="card" style="margin-top:16px"><h2>Sources</h2><ul class="sources">'
    +r.sources.map(s=>"<li><strong>["+esc(s.id)+"]</strong> "+esc(s.provider)+" — <span class='mono'>"+esc(s.endpoint)+"</span> — "+esc(s.retrievedAt)+(s.sample?" (sample)":"")+"</li>").join("")
    +"</ul></section>";
  return h;
}

async function run(url){
  const out=$("#out"); out.innerHTML='<div class="loading">Gathering onchain data and building the memo…</div>';
  $("#go").disabled=true;
  try{
    const res=await fetch(url); const body=await res.json();
    if(!res.ok)throw new Error(body.error||("HTTP "+res.status));
    out.innerHTML=render(body);
  }catch(e){ out.innerHTML='<div class="err">'+esc(e.message)+"</div>"; }
  $("#go").disabled=false;
}
function discRow(e,i,flagged){
  const age=e.ageHours==null?"n/a":e.ageHours<1?Math.max(1,Math.round(e.ageHours*60))+"m":e.ageHours<48?e.ageHours.toFixed(1)+"h":(e.ageHours/24).toFixed(1)+"d";
  return "<tr><td>"+(i+1)+"</td><td><strong>"+esc(e.tokenName||e.candidate.tokenName)+" ("+esc(e.tokenSymbol||"?")+")</strong>"
    +'<div class="mono">'+esc(e.candidate.tokenAddress)+"</div></td><td>"+age+"</td><td>"+usd(e.liquidityUsd)+"</td>"
    +'<td><span class="band band-'+e.riskBand+'">'+e.riskScore+" "+esc(e.riskBand.toUpperCase())+"</span></td>"
    +"<td>"+e.momentumScore+" ("+esc(e.momentumBand)+")</td><td>"+esc(e.sellability)+"</td><td>"+esc(e.reason)+"</td>"
    +'<td><button class="ghost" data-analyze="'+esc(e.candidate.tokenAddress)+'">Analyze</button></td></tr>';
}
function renderDiscovery(d){
  let h='<section class="card" style="margin-top:16px"><h2>Token discovery — ranked shortlist</h2>'
    +'<div class="sub" style="margin-bottom:10px">Generated '+esc(d.generatedAt)+" · mode: "+esc(d.providerMode)+" · "+d.candidatesConsidered+" candidates analyzed. Momentum = accumulation signals, not predictions.</div>";
  if(d.shortlist.length){
    h+="<table><tr><th>#</th><th>Token</th><th>Age</th><th>Liquidity</th><th>Risk</th><th>Momentum</th><th>Sellable</th><th>Why it ranks here</th><th></th></tr>"
      +d.shortlist.map((e,i)=>discRow(e,i,false)).join("")+"</table>";
  } else h+='<div class="sub">No candidate passed the sellable + risk filters this run — see flagged below.</div>';
  h+="</section>";
  if(d.flagged.length){
    h+='<section class="card" style="margin-top:16px"><h2>Flagged — analyzed but excluded (nothing hidden)</h2>'
      +"<table><tr><th>#</th><th>Token</th><th>Age</th><th>Liquidity</th><th>Risk</th><th>Momentum</th><th>Sellable</th><th>Why excluded</th><th></th></tr>"
      +d.flagged.map((e,i)=>discRow(e,i,true)).join("")+"</table></section>";
  }
  if(d.failures?.length)h+='<section class="card" style="margin-top:16px"><h2>Analysis failures</h2><ul class="tight">'+d.failures.map(f=>'<li><span class="mono">'+esc(f.tokenAddress)+"</span>: "+esc(f.reason)+"</li>").join("")+"</ul></section>";
  if(d.sources?.length)h+='<section class="card" style="margin-top:16px"><h2>Discovery sources</h2><ul class="sources">'+d.sources.map(s=>"<li><strong>["+esc(s.id)+"]</strong> "+esc(s.provider)+" — <span class='mono'>"+esc(s.endpoint)+"</span> — "+esc(s.retrievedAt)+"</li>").join("")+"</ul></section>";
  return h;
}
async function runDiscover(sample){
  const out=$("#out"); out.innerHTML='<div class="loading">Scanning new + trending pools and running the full dual-score pipeline on each candidate… (live runs take a few minutes)</div>';
  $("#discover").disabled=true; $("#discover-sample").disabled=true;
  try{
    const res=await fetch("/api/discover?limit=8"+(sample?"&sample=1":"")); const body=await res.json();
    if(!res.ok)throw new Error(body.error||("HTTP "+res.status));
    out.innerHTML=renderDiscovery(body);
    out.querySelectorAll("[data-analyze]").forEach(b=>b.addEventListener("click",()=>{
      $("#q").value=b.dataset.analyze;
      run("/api/dd?address="+encodeURIComponent(b.dataset.analyze));
      window.scrollTo({top:0,behavior:"smooth"});
    }));
  }catch(e){ out.innerHTML='<div class="err">'+esc(e.message)+"</div>"; }
  $("#discover").disabled=false; $("#discover-sample").disabled=false;
}

function renderCompare(c){
  const row=(m,va,vb)=>"<tr><td>"+esc(m)+"</td><td>"+esc(va)+"</td><td>"+esc(vb)+"</td></tr>";
  return '<section class="card" style="margin-top:16px"><h2>Compare — '+esc(c.a.label)+" vs "+esc(c.b.label)+"</h2>"
    +"<table><tr><th>Metric</th><th>"+esc(c.a.label)+"</th><th>"+esc(c.b.label)+"</th></tr>"
    +row("Risk score",c.a.riskScore+"/100 ("+c.a.riskBand+")",c.b.riskScore+"/100 ("+c.b.riskBand+")")
    +row("Momentum score",c.a.momentumScore+"/100 ("+c.a.momentumBand+")",c.b.momentumScore+"/100 ("+c.b.momentumBand+")")
    +row("Sellability (simulated)",c.a.sellability,c.b.sellability)
    +row("Liquidity",usd(c.a.liquidityUsd),usd(c.b.liquidityUsd))
    +row("FDV",usd(c.a.fdvUsd),usd(c.b.fdvUsd))
    +row("Holders",num(c.a.holderCount),num(c.b.holderCount))
    +row("Top-10 investor share",pct(c.a.top10InvestorPct),pct(c.b.top10InvestorPct))
    +row("LP (main pool)",c.a.lp,c.b.lp)
    +row("Red flags",c.a.redFlags,c.b.redFlags)
    +row("Data quality",c.a.dataQuality,c.b.dataQuality)
    +"</table>"
    +'<p><strong>Relative read:</strong> '+esc(c.verdict)+"</p>"
    +'<div class="sub">'+esc(c.disclaimer)+"</div></section>";
}
async function runCompare(sample){
  const out=$("#out"); out.innerHTML='<div class="loading">Running due diligence on both tokens…</div>';
  $("#compare").disabled=true; $("#compare-sample").disabled=true;
  try{
    const url=sample?"/api/compare?sample=1":"/api/compare?a="+encodeURIComponent($("#cmp-a").value.trim())+"&b="+encodeURIComponent($("#cmp-b").value.trim());
    const res=await fetch(url); const body=await res.json();
    if(!res.ok)throw new Error(body.error||("HTTP "+res.status));
    out.innerHTML=renderCompare(body);
  }catch(e){ out.innerHTML='<div class="err">'+esc(e.message)+"</div>"; }
  $("#compare").disabled=false; $("#compare-sample").disabled=false;
}
$("#compare").addEventListener("click",()=>{if($("#cmp-a").value.trim()&&$("#cmp-b").value.trim())runCompare(false)});
$("#compare-sample").addEventListener("click",()=>runCompare(true));
$("#discover").addEventListener("click",()=>runDiscover(false));
$("#discover-sample").addEventListener("click",()=>runDiscover(true));
$("#go").addEventListener("click",()=>{
  const q=$("#q").value.trim(); if(!q)return;
  const w=$("#wallet").value.trim();
  run("/api/dd?address="+encodeURIComponent(q)+(w?"&wallet="+encodeURIComponent(w):""));
});
$("#q").addEventListener("keydown",e=>{if(e.key==="Enter")$("#go").click()});
document.querySelectorAll("[data-sample]").forEach(b=>b.addEventListener("click",()=>{
  const w=$("#wallet").value.trim();
  run("/api/dd?sample="+b.dataset.sample+(w?"&wallet="+encodeURIComponent(w):""));
}));
// Deep links: ?address=... / ?sample=bonk|sketchy / ?wallet=... auto-run (used for demo + screenshots).
(function(){
  const p=new URLSearchParams(location.search);
  const w=p.get("wallet")||"";
  if(w)$("#wallet").value=w;
  if(p.get("compare"))runCompare(p.get("compare")==="sample");
  else if(p.get("discover"))runDiscover(p.get("discover")==="sample");
  else if(p.get("sample"))run("/api/dd?sample="+encodeURIComponent(p.get("sample"))+(w?"&wallet="+encodeURIComponent(w):""));
  else if(p.get("address")){$("#q").value=p.get("address");run("/api/dd?address="+encodeURIComponent(p.get("address"))+(w?"&wallet="+encodeURIComponent(w):""));}
})();
</script>
</body>
</html>
`;
