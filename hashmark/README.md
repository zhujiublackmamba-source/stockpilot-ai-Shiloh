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
| Hashmark final (all layers) | **5.32** | **6.90** | **0.558** |
| Consensus | 5.37 | 6.97 | 0.548 |
| Independent model alone | 5.46 | 7.09 | 0.524 |
| Naive recent average | 5.61 | 7.30 | 0.495 |

The final number was closer than the consensus in 30 of 38 weeks. The independent model alone is slightly *worse* than
the consensus; its value is that its disagreements carry information: when it is 2–4 points above consensus the
actual score lands 1.4 above consensus on average (n = 918), and 1.0 below when it is 2–4 under (n = 826).
Kickers (3.65 vs 3.75) and defenses (3.89 vs 3.92) beat the consensus outright and are not blended.

Caveat: the archived consensus is its last pre-kickoff update and already knew the inactive list; the model's
historical projections only saw the Friday report.

The same feed is used as a second injury source: a player is ruled out only when the status flag and a zero
projection agree; when ESPN lists a player out but the consensus still projects a full game he is treated as
questionable.

## Second outside opinion: the expert consensus ranking

`pipeline/crowd.py` adds a source that is independent of the first one: the FantasyPros expert consensus ranking
(ECR), archived every Friday by DynastyProcess (`pipeline/ecr_hist.csv.gz`, 2024 wk 4 – 2026 wk 13, 42 weeks).

* **Rank transplant, nothing fitted.** A ranking is not a projection. Within a week and position, the player the
  experts rank k-th receives the k-th highest consensus projection of that group.
* **On its own it is not better.** Transplanted expert points: MAE 5.410, consensus 5.373 on the same 7,635 rows.
* **Its disagreements carry information for two positions.** The number moves by
  `dial × w × clip(expert points − current number, ±3)`; `w` is a shrunk least-squares weight and the dial is
  `max(0, 2Φ(t) − 1)` of the step's own out-of-sample gain, both from earlier weeks only.
  WR: w 0.41, dial 94% (t = 1.88); TE: w 0.22, dial 71% (t = 1.05); RB and QB: dial 0, the number does not move.
  On the 2,564 rows it moved, MAE 5.2375 → 5.2180 (t = 1.76); all rows 5.324 → 5.318. By season the sign is the
  same but never strong (t = 0.87, 1.64, 0.56), so this is a small edge, not a proven one.
* **Leak guard.** A page scraped on or after the day of a player's game is not used for him: the archive is a
  Friday scrape, and Thursday players showed a suspicious weekly IC of 0.133 against 0.026 for everyone else
  (781 rows dropped). The live page is also accepted when the copy was downloaded before the player's kickoff.
* **Maturity guard.** Early in the week few experts have filed. The file has no head count, so the effective
  number is inferred from `(worst − best) / sd` over the 24 best-ranked players (the expected range of n normal
  draws is d2(n)·sd). Archived Friday pages: never below 20–27, median about 40. A Wednesday page: about 10.
  The live page is used only once it reaches the archive's own minimum for that position; until then the step
  moves nothing and the site says so. A simulation (random subsets of n experts) shows that thinness as such
  costs almost nothing (gain 0.0195 mature, 0.0187 at n = 10); the gate is there because early filers need not
  be a random subset, which no archived page can test.
* **Rejected uses.** As one factor inside the factor lab it was diluted (5.3243 → 5.3242). Expert disagreement
  does not predict the size of the miss (t < 1).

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

## Third outside opinion, on watch: ESPN projections

`pipeline/crowd.py` also reads ESPN Fantasy's weekly projection for every QB/RB/WR/TE
(`pipeline/espn_hist.csv.gz`, 46 finished weeks, 2024 wk 1 – 2026 wk 13; the current season is re-read from
`lm-api-reads.fantasy.espn.com` on every online build). Past weeks are frozen at kickoff: a re-fetch hours later is
identical row by row. It is **measured and shown, but it does not move any number** (`ESPN_LIVE = False`).

* **Alone it is worse than the consensus.** MAE 5.420 against 5.388 on 9,235 rows, correlation 0.945. RB is the
  weak spot (0.56 points too high on average; worse than the consensus in 3 seasons of 3, paired t = −3.47), TE the
  strong one (better in 3 of 3, t = 1.83).
* **As a step after the expert ranking it adds nothing provable.** Same rule (`step()`), no new parameter: all rows
  5.3199 → 5.3189; the 3,083 rows it moved 5.206 → 5.204 (t = 0.36); 20 weeks better, 16 worse; with it in, weeks
  closer than the consensus would fall from 30 to 28 of 38 (four weeks flip on a ±0.02 knife edge).
* **One cell looks good.** TE: 611 rows, 4.945 → 4.930 (t = 2.35). Its gain is not concentrated in team-weeks with
  a game-status doubt (+0.016 per row against +0.014), so it is not a kickoff-time news effect.
* **Why it is not used.** Not significant as a whole; the TE cell is one of 2 sources × 4 positions × 3 wirings,
  where one t ≈ 2 is nothing rare; the kickoff-actives idea was turned down at t = 1.0 and the expert ranking
  admitted at 1.76. The step stays in shadow (table on the model page, ESPN's number on every player page) and is
  reviewed again once its whole record reaches t ≥ 1.645 (`ESPN_BAR`).
* **Other wirings, all rejected.** De-biased per position (5.3173, t = 0.62; the "working" position becomes WR);
  rank transplant as for the expert ranking (5.3161, t = 0.76; the gain sits only in doubtful team-weeks, +0.018
  against −0.019 in clean ones, i.e. where numbers frozen at kickoff have an edge a mid-week reading lacks); ESPN
  inside the layer-8 anchor (5.327 half and half, 5.336 learned, against 5.325 as a separate step, on the 7,666
  rows with an ESPN value); a three-way convex blend of model, consensus and ESPN (5.341 against 5.331); a second,
  source-level dial (5.3208, worse than leaving ESPN out). Other dial shapes were compared on the same chain
  (none 5.336, hard t > 0 5.329, hard t > 1.645 5.326, Bonferroni 5.326, 1 − 1/t² 5.325, present erf 5.322).
* **NFL.com.** Every v1/v2 endpoint of `api.fantasy.nfl.com` answers 301 to a news page: the feed is retired.

## Our calls: lists that differ from the consensus on purpose

`pipeline/calls.py` and `pipeline/roles.py` build the "Our calls" page (`#calls`). They answer "will this player land
far from the consensus?", not "what is his mean?", and **none of them moves the published number**: every attempt to
push a list into the number made MAE worse (lab notebook). Each list carries its own walk-forward record, and the
page quotes the independent re-checks, not the first-pass numbers. Thresholds are frozen from 2026 week 14
(`CALL_FROZEN`); from then on a called player who does not play counts as a miss.

* **Conviction list** (10 a side): expected miss of the consensus ÷ the usual error at the position, startable players
  only. 750 calls hit 59.9% against 51.0% for a matched baseline (same position × consensus band × season), +8.9
  points (+5.2 to +12.3). But 2024–2025 were also used for tuning; in 2026 alone the edge is +3.7 (−3.6 to +10.4):
  above 47.0% vs 46.5%, below 62.2% vs 55.4%, and simply taking the largest raw gaps hit 56.4% against 54.7%.
* **Breakout radar.** The CALL rule (model ≥ consensus + 3, consensus 4–8) hit 13 of 81 = 16% (Wilson 9.6–25.5%)
  against 5.7 implied by the consensus and 7.3 by the published number; it was picked from about 100 comparisons, so
  after correction it is not significant (about 0.13–0.19 and 0.46). The probability shortlist is labelled
  consensus-level: its top 10 hits 10.8% against 10.3% for the consensus sort and 11.6% for the published number.
* **Specialist scoring roles.** Designated non-QB push sneakers (sneaked this season, ≥ 40% of recent team sneaks):
  7 rushing TDs in 75 games against 1.21 priced by the consensus (5 in 74 against 1.15 without the game that
  prompted the study). Backup-QB sneakers (Winston, NYG 2026) are listed separately because no projection gives
  them anything. Sneak detection matches FTN charting at precision 0.977 / recall 0.955 (non-QB alone 0.80 / 0.82).
* **Star receiver dud risk.** 19.5% of star games end under half the consensus; 55% of the shortfall is efficiency,
  34% target share, 10% team volume. Walk-forward AUC 0.574, but the nested re-check (selection inside each fold)
  gives 0.553 (0.505–0.609): pre-game information explains about 2% of bust risk. The deep-threat × 0.9 shade was
  rejected (p 0.40 after selection).
* **Case files and review.** Barner (2 sneak TDs: P(2+) was 0.6%), Smith-Njigba (13 team targets against 28.3
  expected) and Wallace (on the CALL list, but 33rd of 221 by probability) are written up with what each list said
  before kickoff; the biggest surprises of the last week are listed with the side the model took.

The research behind the page (four tracks, four adversarial re-checks, one critic) found one mispricing that holds
up: the consensus prices tight-end and fullback sneak touchdowns at about zero. It is real but small (about one
touchdown in 13 games) and does not improve MAE, which is why it is a list and not a number.

## Bold calls: breakouts and flops

`pipeline/bold.py` builds the "Bold takes" page (`#bold`): each week, three plain calls that a player **breaks out**
(finishes top 12 WR / RB or top 6 TE in PPR although the consensus has them outside the start tier) and three that a
player **flops** (finishes outside the top 36 WR / RB or top 18 TE although the consensus has them inside it; a
no-show counts as a flop). Each card leads with the call, the points that finish usually takes, the number the call
reads, both chances, and one or two drivers. It moves nothing in the published number.

* **Why v4.** The published projection keeps only part of the model's disagreement with the consensus: this week
  0.55 × the gap clipped at ±3, so the model part can move it about 1.65 points at most (both settings are refit each
  week on earlier weeks; the factor and tactics layers add on top). v3, which read it, could only say about "+1.5 to
  +1.65" on breakouts and picked deep long shots (median consensus rank 52; our chance a median 7 %, middle half
  5–11 %). v4's breakout side reads the structural model before that shrinkage.
* **The rule (v4, frozen from 2026 week 14).** Start tier = consensus rank within 24 WR / 24 RB / 12 TE. Chances come
  from one recipe, a per-position L2 logistic (λ 10) on the standardised projection and its square, fitted
  walk-forward on earlier weeks, reading the consensus, the unshrunk model or the published number.
  *Breakout*: outside the tier, consensus at least 3 points, not Out / Doubtful; the model's chance at least 12 % and
  above the consensus chance; the top 3 by the difference (ties: model chance, consensus, player id).
  *Flop* (v3's rule, unchanged): inside the tier; "our number" (published projection minus the expert-ranking layer)
  at least 1 point below the consensus and our chance above the consensus chance; the top 3 by the gap.
  The sides read different numbers because in the backtest the unshrunk model's flop picks scored exactly like other
  players with the same consensus (actual minus consensus 0.00 against +0.12 for matched players), while the published
  number's flop picks fell short (−2.23 against −0.29).
* **Backtest (chosen after the fact; the ranking and the 12 % floor were picked among about 30 breakout variants, and about 30 flop variants were re-tested before keeping v3's flop rule; more than 210 comparisons in all).** Breakout 29 hits in 137
  against 17.2 consensus-expected (95 % week-bootstrap range of the excess +3.8 to +20.7); the model's own chances
  expected 29.4, so on these players they were calibrated overall, but low in 2024–25 (22.2 vs 26) and high in 2026,
  where the side has **no edge**: 3 in 38 against 3.9 consensus-expected and 7.2 model-expected. Against the simple
  rule (the biggest model gaps) the excess is +3.4 hits, not significant (p 0.24). Flop 35 in 132 against 23.8
  (+1.4 to +21.2; 2024–25 alone not significant, no WR edge: 12 in 46 vs 12.0). Across every candidate our chances
  rank no better than the consensus (AUC 0.694 vs 0.705 breakout, 0.703 vs 0.702 flop): any edge is in the players
  picked, not in overall accuracy. v1 (pre-registered) failed; v2–v4 were set after looking, so the backtest is
  badged and the forward record decides.
* **Forward record.** At the first build of each week the calls (with consensus, the number read, both chances, the
  consensus download time, the next in line and the simple rule's picks) are written to `pipeline/bold_log_v4.json`;
  players in games that have already kicked off are left out, and the calls in an entry are never rewritten. A week
  counts as on record only once its entry is committed (week 14: written 20:54 UTC on 2026-12-10, committed 20:55,
  before the first kickoff at 01:15 UTC on 12-11). Nothing is written for a `--week` rebuild, an incomplete consensus
  pull, an unreadable log (left untouched) or a week whose games have started; the page says which. After the games
  each logged call is scored from the box score against the consensus-expected count, the card chances and the simple
  rule, with and without no-shows. A week stays pending until every scheduled team's box score is loaded, never scored
  as zeros or against part of the field; once later box scores are in, a call whose team did not play is void. A side
  whose calls were all in started games is "late" and not counted; a week without an entry is re-run on the final
  data and reported apart. A side counts as proven only after at least 30 recorded weeks with p < .05 and not below
  the simple rule; if its excess is still negative after 30 weeks it is retired.
* **v3 archive.** v3's own week-14 list (written 16:14 UTC, committed 16:19) stays in `pipeline/bold_log.json`,
  read-only, and is scored on the page apart from the v4 record. Its flop list is the same as v4's.
* **What failed** (each designed on 2024–25 and run once by an independent verifier on held-out 2026 weeks: 1–13,
  or 2–13 for the role and pricing tracks): role-change
  booms (5 in 36 vs 5.0), fat-tailed booms (5 in 39 vs 5.4), fragile-volume busts (12 in 39 vs 8.0, all excess on
  players already listed elsewhere), expected shootouts (28 in 316 vs 26.7). Pricing-error busts (12 in 36 vs 9.8)
  stay on watch: our published number already expected 11.9. All are in the lab notebook.

## Known limits

- Single-week fantasy scoring is mostly noise; the edge over naive averages is 3–6 % of MAE.
- Defence-vs-position has no residual signal beyond the model (r ≈ 0), so it is shown, not weighted.
- History comes from nflverse (play-by-play, snaps, injuries, rosters, FTN charting). For the week
  being projected, `pipeline/live.py` adds the ESPN injury list and current ESPN lines, a starter
  ruled out is replaced by the roster's next quarterback, and weather is the Open-Meteo forecast for
  the kickoff window. Each of the three falls back gracefully when its host is unreachable
  (last nflverse report flagged as stale, nflverse lines, stadium same-month climatology).
- The build needs outbound access to `api.open-meteo.com`, `site.api.espn.com`, `api.sleeper.app` (consensus),
  `raw.githubusercontent.com` (player-id table and the expert ranking) and `lm-api-reads.fantasy.espn.com` (ESPN
  projections, about 30 MB per run); each source is skipped when unreachable.
- ESPN statuses are midweek designations; the backtest was trained on official Friday reports.
- Historical starting QBs are the actual starters (nflverse fills them in after the game); the live week uses the
  expected starter. Removing the 7.6% of team-weeks with a surprise change lowers the blend's edge over the
  consensus from 0.048 to 0.043, so the leak flatters the back-test a little without creating the edge. Not yet fixed.
- The live "Our calls" lists use a midweek consensus and midweek injury tags; their records use pre-kickoff values,
  in which a late inactive's consensus has already dropped to about 0. Forward hit rates will run below the records
  unless the lists are refreshed after the Friday report.
- No coverage-scheme (man/zone) data for the current season.
- Bold calls: the log in `pipeline/bold_log_v4.json` is only a clean forward test if it is committed after the first
  build of each week; the daily refresh rebuilds in a fresh clone and does not commit, so an uncommitted week is
  re-logged by every refresh and later scored as "re-run". The live list uses a midweek consensus while the backtest
  used the last pre-kickoff one (the skew is unmeasured), and the QB look-ahead above also touches the backtest
  (without QB-change weeks: breakout 25 in 114 vs 13.8, flop 28 in 108 vs 20.2).

## Pictures

`pipeline/photos.py` downloads player headshots (static.www.nfl.com) and team logos (a.espncdn.com)
and packs them into `site/data/faces.jpg`, `site/data/logos.png` and `site/data/photos.js`. They are
third-party images, included for personal use; without them the site falls back to drawn avatars and
badges. Remove those three files before publishing the site for anyone else.

## Tactics in the number (layer 9) and the deployment what-if

`pipeline/tactics.py::layer` puts the tactical read into the projection itself, under three rules:

1. **Structure first.** Ten factors (blitz response, box count, run lanes, run/pass tilt, play action, screens,
   pass depth, pace, goal-line tendency, game script) are each turned into a face-value effect on the part of a
   player's projection they act on, using the offense's own shrunk splits and the expected deployment.
2. **History sets the weight.** A walk-forward ridge on the residual of the blended projection learns one weight
   per position x factor. A weight whose sign contradicts the football logic is dropped; none may exceed 1.5x
   (3x for EPA-scaled factors) the face value. The total is clipped to min(2.5 pts, 15% of the projection).
3. **Confidence dial per position.** The adjustment is multiplied by `max(0, 2*Phi(t)-1)`, where `t` is the paired
   t-statistic of the layer's own out-of-sample improvement for that position in earlier weeks (>= 600 rows).
   Unproven positions get zero; weak evidence moves the number a little.

Current honest reading (2026 wk 14): RB t = +0.71 -> 52% dial (MAE 5.479 -> 5.470 on 1,413 rows); QB, WR and TE
did not improve in the back-test and sit at 0%. On the rows where the gated layer was actually applied (n = 738)
MAE went 5.321 -> 5.327, i.e. no demonstrated edge yet; the dials are recomputed on every refresh.

The matchup page also has a **deployment what-if** per offense: drag the opponent's blitz rate, light-box and
stacked-box share, or flip the game script, and every projection on that team is recomputed from the offense's
own splits (yards per dropback vs blitz / no blitz, yards per carry and run rate by box count, situational
pass rate). This is a face-value scenario tool and is deliberately not weight-adjusted.

## Factor lab (layer 10): what actually matters

`pipeline/factors.py` adds two data sources (NFL Next Gen Stats tracking; PFR advanced charting) and tests
66 pre-game factors in ten groups, per position, with earlier weeks only.

* **Information coefficient.** For every factor: the mean weekly correlation with actual points (raw power) and
  with the published projection's error (unused power), plus the t-stat of that weekly series.
* **Everything-at-once is worse.** A ridge stack on all factors scores MAE 5.354 against 5.311 for the simple
  blend on the same rows: the public information is already priced in.
* **Which disagreement to trust.** Splitting model-minus-consensus into volume / efficiency / touchdown parts,
  history assigns trust 0.23 / 0.56 / 0.85. (Used as a factor, not as a replacement blend: RMSE improves
  6.908 -> 6.895 but MAE is 5.330 vs 5.327.)
* **Proven-factor layer.** A factor moves the number in week t only if its weekly-IC t-stat against the error
  over earlier weeks is >= 2.5 (max 3 per position, sign must match), capped at 20% of the projection and
  scaled by the same confidence dial as layer 9. Walk-forward: 5.320 -> 5.318 overall; 5.006 -> 4.994 on the
  1,437 rows it touched. Live dials: RB 65%, TE 87%, QB and WR 0%.

Admitted this week: RB volume gap (negative), game total, implied team total; TE opponent yards per target in
coverage and pass-depth fit; WR volume gap and QB new-team are selected but their position dial is 0.

## Season report card

`pipeline/report.py` scores every published number of the current season against results (2026 wk 1–13,
2,423 player-weeks projected ≥ 5) under four definitions of accuracy:

| Definition | Result | 90%? |
|---|---|---|
| Result inside the stated 90% range (conformal width from earlier weeks only) | 91.4% | yes |
| Higher projection outscored the lower, gap ≥ 14 pts (470 pairs; all pairs 65.1%, gap ≥ 6: 80.1%) | 88.7% | no |
| Projected starters who did not finish outside 2x the starting slots | 85.3% | no |
| Projection within ±5 pts (noise ceiling from the calibrated simulation: 54.6%) | 54.4% | impossible |

MAE 5.46 vs 5.51 for the consensus on the same rows; 90% of projections land within ±10.9 points.
Point accuracy sits at the noise ceiling, so the remaining error is game randomness rather than model error.

## Error anatomy (no averages)

`pipeline/report.py::anatomy` breaks every miss of the season down instead of averaging it:

* **Best single number for "within 3".** The centre of the densest 6-point window of the simulation (the
  most-likely score) is within ±3 of the result 39.8% of the time, against 32.9% for the expected value
  (ceilings 41.6% and 33.7%). It sits about 3 points below the mean, so it is shown next to the projection,
  not instead of it. The board draws that window on every ruler and can be sorted by its probability.
* **Sources.** Share of error variance: touchdowns 42%, volume 34% (team volume 9%, own share 25%),
  efficiency 23%. With touchdown counts known in advance MAE would be 3.66 and the ±3 rate 49.4%.
* **By projection level.** ±3 rate is 40% for players projected 5–8 and 25–26% for players projected 14+.
* **Confidence is honest overall, not for quarterbacks.** The 10% of rows the model called tightest: said 62.5%,
  got 63.2%. By position: QB said 35.9%, got 28.5%; RB 43.0 / 41.1; WR 41.8 / 40.3; TE 44.0 / 46.5. Three
  repairs (per-position spread, ratio, isotonic) did not improve the Brier score and were not applied.
* **Per player.** Of 207 players with ≥ 6 games, 2.9% have a season mean error ≤ 3; the median is 5.35.
  Each player sheet shows his own week-by-week errors.

### The dice floor

`pipeline/report.py::floor` asks what an oracle could not call either. The oracle knows every player's share,
per-play efficiency and touchdown rate for the game, and even the team's actual number of passes and runs. What
is left is dice: which player a given ball goes to (binomial), what each play produced (real per-play outcomes
resampled around the same player's same-game mean), and whether a touchdown came (binomial, rates calibrated to
actual totals by position); 400 simulations per player-week.

| 2026 wk 1–13, n = 2,423 | Hashmark | Oracle |
|---|---|---|
| MAE | 5.46 | 4.33 |
| Within ±3 | 32.8% (39.8% quoting the densest window) | 43.3% (46.1% quoting the densest window) |
| Within ±5 | 54.4% | 65.8% |
| RMSE | 6.97 | 5.57 |

Dice are 64% of the error variance. Part by part (RMS points, ours / dice floor): own share 3.31 / 2.80 (72% dice),
per-play efficiency 3.14 / 2.93 (87%), touchdowns 3.75 / 3.82 (all dice). An earlier version of this page called
"own share" the main improvable part; that is withdrawn: most of the share error is the luck of the draw.
"Every player within 3 points" does not exist: the oracle reaches 46%, and 56% even for players projected 5–8.
The floor is a lower bound (shocks shared within a game are not counted), and the oracle was handed the team's
play counts for free, so the real room for improvement is below the 1.13-point gap.

### Lab notebook

`pipeline/experiments.json` is a dated, hand-kept record of every experiment of the last round, shown on the
model page with its before/after metric (34 entries: 1 adopted, 2 guards, 25 rejected, 4 on watch, 1 known issue,
1 blocked). The round before the extreme-case study: 1 adopted (expert ranking), 2 guards (leak, thin page), 17 rejected
(kickoff-time actives, a player's own running residual, a "volatile player" label, linear recalibration, other
centres for the most-likely score, per-position spread, confidence recalibration, the everything-at-once stack,
three weights by disagreement source, the expert ranking as a lab factor, expert disagreement as a volatility
signal, ESPN as a third outside opinion, two other readings of ESPN, ESPN inside the anchor, a three-way convex
blend, other dial shapes, a source-level dial) and 1 blocked (the NFL.com projection feed has been retired). The extreme-case
study added: rejected — the sneaker rushing-TD lift, a wider or asymmetric clip, the breakout ranker as our pick,
lifting breakout candidates, shading stars by risk, the deep-threat shade, a median shift, adjustments for players
back from injury or new starting QBs; on watch — the backup-QB sneaker flag, the context-weighted blend (best of 17
variants, p ≈ 0.18 corrected), a Questionable level shift, the CALL rule; known issue — the starting-QB look-ahead.
