# data/

Datasets for the QR Shield model. Most of them are **not** published with this project; this note explains
what is here and why.

| Folder | Contents | Published on GitHub | In the course submission |
|---|---|---|---|
| `raw/self_gathered/` | Our hand-collected harmless links from public posters, event booths, and product packaging (`links.txt` round 1, `links_round2.txt` round 2) | Yes | Yes |
| `raw/<other sources>/` | The downloaded training sources: PhiUSIIL, the Kaggle URL list, LegitPhish, URL-Phish, PhreshPhish, PhishTank, OpenPhish | No | No |
| `processed/combined.parquet` | The cleaned, split table built from all sources by `src/build_dataset.py` | No | No |
| `processed/features.parquet`, `removal_log.csv`, `split_counts.csv` | The 31 extracted features for every link, the cleaning log, and the split sizes | No | Yes |

**Why the hand-collected links are included:** the app's automated checks read them. `npm test` runs
`app/scripts/regress_hand.ts`, which checks that every link in rounds 1 and 2 still gets the expected verdict from
the full app; without these files that check fails. `app/scripts/bench_speed.ts` also uses them to time the app.

**Why the rest is left out:** the downloaded sources are large, several have their own licenses, and the PhishTank
and OpenPhish feeds (and `combined.parquet`, built from them) contain live phishing links. Section 2 of the report
lists every source. `scripts/fetch_phreshphish.py` downloads PhreshPhish. Put each source in `raw/<source>/` and run
`shasum -a 256 -c data_checksums.sha256` from the project folder to confirm the files match ours, then follow the
pipeline in the main README to rebuild everything else.
