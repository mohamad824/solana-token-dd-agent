# Draf posting X build-in-public (belum diposting)

Catatan: tanpa nama/handle pribadi. Tag generik proyek: @coingecko dan
@SuperteamEarn disebut sebagai akun proyek/penyelenggara. Posting hanya
oleh pemilik akun, bila ia mau.

## Versi utama (satu posting)

Everyone claims their rug detector works. Almost nobody publishes the
labels.

We just released dataset-v1.0: 100 Solana tokens with checkable labels
(32 successful, 18 surviving-low-liquidity, 20 rug/collapsed, 30 dead),
per-token justification + source, and the honest score: precision 80.0%,
recall 72.0%, F1 75.8%.

Caveat stated in the release: features were recorded after outcomes were
known, so this is descriptive fit — not proven pre-rug prediction. The
prospective cohort (40 young tokens, verdicts hash-chained before
outcomes) gets scored 14–15 Dec, whatever it shows.

Built with @coingecko onchain data for the @SuperteamEarn Long Tail
hackathon.

Dataset: https://github.com/mohamad824/solana-token-dd-agent/releases/tag/dataset-v1.0
Live demo: https://mohamad824.github.io/solana-token-dd-agent/
Code: https://github.com/mohamad824/solana-token-dd-agent

## Versi pendek (alternatif)

100 labeled Solana tokens, published with sources: precision 80.0%,
recall 72.0%, F1 75.8% — and the leakage caveat in plain sight.
Prospective cohort scoring 14–15 Dec. Dataset v1.0 is out:
https://github.com/mohamad824/solana-token-dd-agent/releases/tag/dataset-v1.0
