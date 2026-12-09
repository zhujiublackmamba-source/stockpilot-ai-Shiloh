# Hashmark — NFL fantasy projections

A static site (`site/`) driven by a Python pipeline (`pipeline/`) that projects every fantasy-relevant
NFL player for the coming week, with floor/ceiling distributions, matchup breakdowns, weather
what-ifs, a lineup optimiser and a walk-forward backtest.

## Run

```bash
pip install pandas numpy pyarrow pillow
python hashmark/pipeline/build.py            # download fresh nflverse data, rebuild site/data/hashmark.js
python hashmark/pipeline/build.py --offline  # reuse the local cache in hashmark/.cache
python hashmark/pipeline/build.py --week 15  # force a target week
python hashmark/pipeline/tune.py             # re-tune hyper-parameters (writes pipeline/params.json)
```

Open `hashmark/site/index.html` directly, or serve the `site/` folder from any static host.
Re-run the build after each injury report (Wed–Fri) and after lines move.

## The model (seven layers)

1. **Market anchor** – spread and total → implied points per team.
2. **Team volume & efficiency** – small OLS models (trained only on earlier seasons) on decayed team
   form, the starting QB's own history, schedule-adjusted opposing defence and the market.
3. **Opportunity share** – target/carry shares from a fast and a slow clock plus snap trend; a learned
   logistic availability model; re-allocation inside position groups; the defence's positional funnel.
4. **Opportunity pricing** – expected yards / TD per target and carry by air yards and field position,
   plus an empirical-Bayes skill term.
5. **Matchup tilt** – defence yards-over-expected by position / depth / side × the player's usage
   profile, weights learned per season (they come out close to zero).
6. **Reconciliation** – player lines scaled to team totals, per-position level calibration.
7. **Correlated Monte Carlo** – 6,000 games each; QB lines are the sum of their receivers'.

## Backtest (walk-forward, PPR, players projected ≥ 5, 2024–2026, n = 8,855)

| | MAE | r |
|---|---|---|
| Hashmark | 5.50 | 0.52 |
| Recent weighted average | 5.69 | 0.48 |
| Season average | 5.84 | – |

Kickers 3.68 vs 3.77, defences 3.88 vs 4.20. Hyper-parameters were tuned on 2024–2025 only.
80 % simulation intervals cover 77–84 % of actual outcomes on 2026.

## Known limits

- Single-week fantasy scoring is mostly noise; the edge over naive averages is 3–6 % of MAE.
- Defence-vs-position has no residual signal beyond the model (r ≈ 0), so it is shown, not weighted.
- History comes from nflverse (play-by-play, snaps, injuries, rosters, FTN charting). For the week
  being projected, `pipeline/live.py` adds the ESPN injury list and current ESPN lines, a starter
  ruled out is replaced by the roster's next quarterback, and weather is the Open-Meteo forecast for
  the kickoff window. Each of the three falls back gracefully when its host is unreachable
  (last nflverse report flagged as stale, nflverse lines, stadium same-month climatology).
- The build needs outbound access to `api.open-meteo.com` and `site.api.espn.com`.
- ESPN statuses are midweek designations; the backtest was trained on official Friday reports.
- No coverage-scheme (man/zone) data for the current season.

## Pictures

`pipeline/photos.py` downloads player headshots (static.www.nfl.com) and team logos (a.espncdn.com)
and packs them into `site/data/faces.jpg`, `site/data/logos.png` and `site/data/photos.js`. They are
third-party images, included for personal use; without them the site falls back to drawn avatars and
badges. Remove those three files before publishing the site for anyone else.
