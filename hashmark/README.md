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

## Benchmark against the consensus (layer 8)

`pipeline/consensus.py` archives the public consensus projection (Rotowire, as served by Sleeper's projections
endpoint) for every week since 2024 in `pipeline/consensus_hist.csv.gz`, scores the independent model against it
on identical player-weeks, and blends the two:

    final = consensus + w × clip(model − consensus, ±c)

`w` and `c` for a week are fitted on earlier weeks only (currently w = 0.55, c = 3).

| 2024 wk 10 – 2026 wk 13, n = 7,677 | MAE | RMSE | r |
|---|---|---|---|
| Hashmark final (blend) | **5.33** | **6.91** | **0.557** |
| Consensus | 5.37 | 6.97 | 0.548 |
| Independent model alone | 5.46 | 7.09 | 0.524 |
| Naive recent average | 5.61 | 7.30 | 0.495 |

The blend was closer than the consensus in 28 of 38 weeks. The independent model alone is slightly *worse* than
the consensus; its value is that its disagreements carry information: when it is 2–4 points above consensus the
actual score lands 1.4 above consensus on average (n = 918), and 1.0 below when it is 2–4 under (n = 826).
Kickers (3.65 vs 3.75) and defenses (3.89 vs 3.92) beat the consensus outright and are not blended.

Caveat: the archived consensus is its last pre-kickoff update and already knew the inactive list; the model's
historical projections only saw the Friday report.

The same feed is used as a second injury source: a player is ruled out only when the status flag and a zero
projection agree; when ESPN lists a player out but the consensus still projects a full game he is treated as
questionable.

## Play calling, tactics and expected deployment

`pipeline/tactics.py` reads play-by-play plus FTN charting for the current season and exports, per team:
pass rate in ten situations (down and distance, red zone, goal line, leading, trailing), run direction by gap
with yards per carry, pass depth and side, concept usage and EPA (play action, motion, screens, RPO, shotgun,
no huddle, empty, first read), pace, and fourth-and-short aggression; and for each defense blitz rate by
situation, rushers, box counts by formation, and what it allows by gap, depth and concept.

For every game it also forecasts the deployment the defense will show *this* offense:
`rate = league + defense habit + what this offense draws`, a two-way ridge fitted on earlier games. Walk-forward
error per game (2025–2026, n ≈ 670): blitz rate 9.6 pp with the league average, 8.5 pp with the defense habit,
8.6 pp two-way; light-box rate 12.5 → 12.3 → 12.0 pp. So blitzing is the defense's own habit and box counts
depend partly on the offense. Single-game rates are noisy; these are tendencies. Coverage shells (man/zone,
Cover 1–6) are only published after a season ends, so the site shows last season's and says so.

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
