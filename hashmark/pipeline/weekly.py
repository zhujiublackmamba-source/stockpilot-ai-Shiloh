"""Weekly scorecard: what we published for each player against what he scored, next to the consensus.

Two sources, never mixed without a label:
  * archived  - the number the site showed before the game.  Every normal build of the live week writes each player whose
                game has not kicked off into proj_archive.json (PPR: ours, consensus, 80% range); once the game starts no
                build touches that row again.  The file only lasts if it is committed, so a row's "at" is the build that
                wrote it, and the commit history shows when it reached the repository.
  * re-run    - for weeks with no archive, the walk-forward back-test: the same pipeline fed only what was known before
                that week.  Close to what the site showed, not identical (later injury news, the consensus as finally
                archived).

Rows: QB/RB/WR/TE who played, with a consensus, projected 5+ by us (the published number) or the consensus, week 2+; re-run rows
also need the blend weight learned.  The model page's benchmark selects on the raw model instead of the published number
(fp >= 5 or c >= 5), so its weekly numbers differ a little: it keeps low-scoring players only the raw model liked, which
lowers both sides' error by about 0.1.  Here both forecasters being compared decide who counts, symmetrically.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

ARCH = Path(__file__).parent / "proj_archive.json"


def _r(x, k=1):
    return None if x is None or (isinstance(x, float) and not np.isfinite(x)) else round(float(x), k)


def load() -> dict:
    try:
        return json.loads(ARCH.read_text())
    except (OSError, ValueError):
        return {}


def save(a: dict) -> None:
    """One player per line, so a day's diff shows exactly which rows a build rewrote."""
    out = []
    for k in sorted(a):
        rows = [f"  {json.dumps(pid)}: {json.dumps(a[k][pid], sort_keys=True, separators=(',', ':'))}" for pid in sorted(a[k])]
        out.append(f" {json.dumps(k)}: {{\n" + ",\n".join(rows) + "\n }")
    tmp = ARCH.with_suffix(".tmp")
    tmp.write_text("{\n" + ",\n".join(out) + "\n}\n")
    tmp.replace(ARCH)


def update(arch: dict, season: int, week: int, players: list, games: list, now: datetime | None = None) -> int:
    """Write every QB/RB/WR/TE whose game has not started; a started game's rows are frozen.  Returns rows written."""
    now = now or datetime.now(timezone.utc)
    stamp = now.strftime("%Y-%m-%dT%H:%MZ")
    ko = {g["id"]: g.get("kickoff") for g in games}
    wk = arch.setdefault(f"{season}-{week:02d}", {})
    n, seen, open_games = 0, set(), set()
    for p in players:
        if p.get("pos") not in ("QB", "RB", "WR", "TE"):
            continue
        k = ko.get(p.get("game"))
        if not k or pd.Timestamp(k) <= pd.Timestamp(now):
            continue
        q = ((p.get("q") or {}).get("ppr") or {})
        wk[p["id"]] = {"g": p["game"], "at": stamp, "p": _r((p.get("proj") or {}).get("ppr"), 2),
                       "c": _r((p.get("cons") or {}).get("ppr"), 2), "lo": _r(q.get("q10")), "hi": _r(q.get("q90"))}
        seen.add(p["id"])
        open_games.add(p["game"])
        n += 1
    for pid in [k for k, v in wk.items() if v.get("g") in open_games and k not in seen]:
        del wk[pid]                                           # no longer on the site before this game: the latest build decides
    return n


def card(j: pd.DataFrame, arch: dict, cs: int, week: int, open_weeks=None) -> dict | None:
    """Per week of the current season: one row per player, archived values where they exist.

    open_weeks: weeks of the season that still have unplayed games (in progress: shown, left out of the season totals).
    Statistics use unrounded numbers; errors are rounded to 1e-6 before comparing so a tie is a tie, not float noise."""
    open_weeks = set(open_weeks or ())
    J = j[(j.season == cs) & (j.week >= 2) & (j.week <= week) & j.pos.isin(["QB", "RB", "WR", "TE"])].copy()
    if not len(J):
        return None
    rows, weeks = [], []
    for w, g in J.groupby("week"):
        A = arch.get(f"{cs}-{int(w):02d}", {})
        ag = {v.get("g") for v in A.values() if isinstance(v, dict)}   # games with an archive: only what the site showed counts
        recs, ats = [], []
        for r in g.itertuples():
            a = A.get(r.player_id)
            if a is not None and a.get("p") is not None and a.get("c") is not None:
                ours, cons, lo, hi, src = a["p"], a["c"], a.get("lo"), a.get("hi"), 1
            elif r.game_id in ag:
                continue
            elif w < week and pd.notna(r.bw) and pd.notna(r.c_ppr):
                ours, cons, lo, hi, src = r.fin_ppr, r.c_ppr, None, None, 0
            else:
                continue                                      # live week: only rows published before their game count
            if pd.isna(r.act) or not (ours >= 5 or cons >= 5):
                continue
            recs.append([int(w), r.full_name, r.pos, r.team, r.opp, float(ours), float(cons), float(r.act), lo, hi, src])
            if src == 1 and a.get("at"):
                ats.append(a["at"])
        if not recs:
            continue
        d = pd.DataFrame(recs, columns=["w", "n", "pos", "t", "o", "p", "c", "a", "lo", "hi", "s"])
        eo, ec = (d.p - d.a).abs().round(6), (d.c - d.a).abs().round(6)
        rng = d.lo.notna() & d.hi.notna()
        weeks.append({"w": int(w), "n": int(len(d)), "ours": _r(eo.mean(), 3), "cons": _r(ec.mean(), 3),
                      "closer": [int((eo < ec).sum()), int((ec < eo).sum()), int((eo == ec).sum())],
                      "in3": [_r((eo <= 3).mean(), 3), _r((ec <= 3).mean(), 3)],
                      "bias": _r((d.a - d.p).mean(), 2), "bias_c": _r((d.a - d.c).mean(), 2),
                      "cover": _r(((d.a >= d.lo.astype(float) - 1e-6) & (d.a <= d.hi.astype(float) + 1e-6))[rng].mean(), 3) if rng.any() else None, "cover_n": int(rng.sum()),
                      "arch": int((d.s == 1).sum()), "live": bool(int(w) in open_weeks),
                      "at": [min(ats), max(ats)] if ats else None})
        rows += [[*x[:5], _r(x[5], 2), _r(x[6], 2), _r(x[7], 2), _r(x[8]), _r(x[9]), x[10]] for x in recs]
    if not weeks:
        return None
    wk = pd.DataFrame(weeks)
    done = wk[~wk.live]
    return {"season": cs, "weeks": weeks, "rows": rows,
            "season_sum": {"weeks": int(len(done)), "won": int((done.ours < done.cons).sum()), "lost": int((done.ours > done.cons).sum()),
                           "ours": _r(np.average(done.ours, weights=done.n), 3) if len(done) else None,
                           "cons": _r(np.average(done.cons, weights=done.n), 3) if len(done) else None}}
