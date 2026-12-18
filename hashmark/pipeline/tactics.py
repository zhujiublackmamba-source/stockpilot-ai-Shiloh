"""Play calling, tactics and expected defensive deployment.

Three outputs:
  teams  -- what each offense calls by situation / direction / concept, and how each defense lines up
  games  -- for every game this week, the deployment each defense is *expected* to show this particular
            offense: league + defense habit + what this offense draws from its opponents (two-way ridge)
  audit  -- walk-forward check of that expectation against what defenses then actually did
"""
from __future__ import annotations
import math
from pathlib import Path
import numpy as np, pandas as pd
import data as D

PBP = ["game_id", "play_id", "season", "week", "season_type", "posteam", "defteam", "down", "ydstogo", "yardline_100",
       "half_seconds_remaining", "game_seconds_remaining", "score_differential", "wp", "xpass", "pass_oe", "pass", "rush",
       "qb_dropback", "qb_scramble", "sack", "shotgun", "no_huddle", "pass_length", "pass_location", "air_yards",
       "run_location", "run_gap", "yards_gained", "epa", "success", "two_point_attempt", "qb_kneel", "qb_spike",
       "play_type", "fixed_drive", "qtr"]
FTN = ["nflverse_game_id", "nflverse_play_id", "qb_location", "n_offense_backfield", "n_defense_box", "is_no_huddle",
       "is_motion", "is_play_action", "is_screen_pass", "is_rpo", "is_qb_out_of_pocket", "read_thrown", "n_blitzers",
       "n_pass_rushers"]
GAPS = ["LE", "LT", "LG", "MD", "RG", "RT", "RE"]
DEPTH = ["bl", "sh", "md", "dp"]
SIDE = ["left", "middle", "right"]
DEPLOY = ["blitz", "rush5", "box8", "light", "box_avg"]


def R(v, n=3):
    return None if v is None or not np.isfinite(v) else round(float(v), n)


def load(seasons) -> pd.DataFrame:
    import pyarrow.parquet as pq
    out = []
    for y in seasons:
        f = D.CACHE / f"pbp_{y}.parquet"
        if not f.exists():
            continue
        have = set(pq.ParquetFile(f).schema.names)
        p = pd.read_parquet(f, columns=[c for c in PBP if c in have])
        p = p[(p.season_type == "REG") & p.posteam.notna()]
        ff = D.CACHE / f"ftn_{y}.csv"
        if ff.exists():
            ft = pd.read_csv(ff, usecols=FTN, low_memory=False).rename(
                columns={"nflverse_game_id": "game_id", "nflverse_play_id": "play_id"}).drop_duplicates(["game_id", "play_id"])
            p = p.merge(ft, on=["game_id", "play_id"], how="left")
        out.append(p)
    p = pd.concat(out, ignore_index=True)
    for c in p.columns:
        if p[c].dtype == bool:
            p[c] = p[c].astype(float)
    p = p[((p["pass"] == 1) | (p.rush == 1)) & (p.qb_kneel.fillna(0) == 0) & (p.qb_spike.fillna(0) == 0)
          & (p.two_point_attempt.fillna(0) == 0) & p.down.notna()].copy()
    p["season"], p["week"] = p.season.astype(int), p.week.astype(int)
    p["db"] = (p["pass"] == 1).astype(float)                      # dropbacks, scrambles and sacks included
    p["run"] = ((p.rush == 1) & (p.qb_scramble.fillna(0) == 0)).astype(float)
    p["neutral"] = p.wp.between(0.2, 0.8) & (p.half_seconds_remaining > 120)
    loc, gap = p.run_location.fillna(""), p.run_gap.fillna("")
    p["gap"] = np.select([loc == "middle", (loc == "left") & (gap == "end"), (loc == "left") & (gap == "tackle"),
                          (loc == "left") & (gap == "guard"), (loc == "right") & (gap == "guard"),
                          (loc == "right") & (gap == "tackle"), (loc == "right") & (gap == "end")],
                         ["MD", "LE", "LT", "LG", "RG", "RT", "RE"], default="")
    ay = p.air_yards
    p["depth"] = np.select([ay < 0, ay < 10, ay < 20, ay >= 20], DEPTH, default="")
    p.loc[p.pass_location.isna(), "depth"] = ""
    p["side"] = p.pass_location.fillna("")
    for c in ("n_defense_box", "n_blitzers", "n_pass_rushers", "is_motion", "is_play_action", "is_screen_pass", "is_rpo",
              "is_no_huddle", "is_qb_out_of_pocket", "n_offense_backfield"):
        if c not in p:
            p[c] = np.nan
        p[c] = pd.to_numeric(p[c], errors="coerce")
    p["charted"] = p.n_defense_box.fillna(0) > 0
    p["box"] = p.n_defense_box.where(p.charted & (p.n_defense_box <= 11))
    rushers = p.n_pass_rushers.where((p.n_pass_rushers >= 2) & (p.n_pass_rushers <= 8))
    p["rushers"] = rushers.where(p.db == 1)
    p["blitz"] = (p.n_blitzers.where(p.n_blitzers <= 8) > 0).astype(float).where(p.rushers.notna())
    p["rush5"] = (p.rushers >= 5).astype(float).where(p.rushers.notna())
    p["rush3"] = (p.rushers <= 3).astype(float).where(p.rushers.notna())
    p["box8"] = (p.box >= 8).astype(float).where(p.box.notna())
    p["light"] = (p.box <= 6).astype(float).where(p.box.notna())
    p["box_avg"] = p.box
    ql = p.get("qb_location", pd.Series(index=p.index, dtype=object)).astype(str)
    p["under"] = (ql == "U").astype(float).where(ql.isin(["U", "S", "P"]))
    p["gun"] = ql.isin(["S", "P"]).astype(float).where(ql.isin(["U", "S", "P"]))
    p["emptybf"] = (p.n_offense_backfield == 0).astype(float).where(p.charted & (p.db == 1))
    rt = p.get("read_thrown", pd.Series(index=p.index, dtype=object)).astype(str)
    p["first_read"] = (rt == "1").astype(float).where(rt.isin(["1", "2", "CHK", "SD", "DES"]))
    for c in ("is_motion", "is_play_action", "is_screen_pass", "is_rpo", "is_no_huddle", "is_qb_out_of_pocket"):
        p[c] = p[c].where(p.charted)
    return p


SITS = [  # key, mask builder
    ("d1", lambda p: p.neutral & (p.down == 1) & (p.ydstogo >= 8)),
    ("d2l", lambda p: p.neutral & (p.down == 2) & (p.ydstogo >= 7)),
    ("d2s", lambda p: p.neutral & (p.down == 2) & (p.ydstogo <= 3)),
    ("d3s", lambda p: (p.down == 3) & (p.ydstogo <= 2)),
    ("d3m", lambda p: (p.down == 3) & p.ydstogo.between(3, 6)),
    ("d3l", lambda p: (p.down == 3) & (p.ydstogo >= 7)),
    ("rz", lambda p: p.neutral & (p.yardline_100 <= 20) & (p.yardline_100 > 5) & (p.down <= 2)),
    ("gl", lambda p: (p.yardline_100 <= 5) & (p.down <= 3)),
    ("lead", lambda p: (p.score_differential >= 7) & (p.qtr >= 3) & (p.down <= 2)),
    ("trail", lambda p: (p.score_differential <= -7) & (p.qtr >= 3) & (p.down <= 2)),
]


def _rank(d: dict) -> dict:
    """1 = highest value."""
    s = pd.Series({k: v for k, v in d.items() if v is not None and np.isfinite(v)})
    return s.rank(ascending=False, method="min").astype(int).to_dict()


def _m(x):
    x = pd.to_numeric(x, errors="coerce").dropna()
    return float(x.mean()) if len(x) else np.nan


def _side(p: pd.DataFrame, key: str) -> dict:
    """Everything one unit does (key='posteam') or allows (key='defteam')."""
    out = {}
    for tm, g in p.groupby(key):
        o = {"n": int(len(g))}
        o["sit"] = {k: [R(_m(g.db[f(g)])), int(f(g).sum())] for k, f in SITS}
        runs, dbs = g[g.run == 1], g[g.db == 1]
        tot = max(len(runs[runs.gap != ""]), 1)
        o["gaps"] = {k: [R(len(runs[runs.gap == k]) / tot), R(_m(runs.yards_gained[runs.gap == k]), 2),
                         R(_m(runs.epa[runs.gap == k])), int((runs.gap == k).sum())] for k in GAPS}
        thr = dbs[dbs.depth != ""]
        o["depth"] = {k: [R(len(thr[thr.depth == k]) / max(len(thr), 1)), R(_m(thr.epa[thr.depth == k])),
                          R(_m(thr.yards_gained[thr.depth == k]), 2)] for k in DEPTH}
        o["side"] = {k: [R(len(thr[thr.side == k]) / max(len(thr), 1)), R(_m(thr.epa[thr.side == k])),
                         R(_m(thr.yards_gained[thr.side == k]), 2)] for k in SIDE}
        pa, mo = dbs.is_play_action, g.is_motion
        o["c"] = {
            "pa": [R(_m(pa)), R(_m(dbs.epa[pa == 1])), R(_m(dbs.epa[pa == 0]))],
            "motion": [R(_m(mo)), R(_m(g.epa[mo == 1])), R(_m(g.epa[mo == 0]))],
            "screen": [R(_m(dbs.is_screen_pass)), R(_m(dbs.epa[dbs.is_screen_pass == 1])), None],
            "rpo": [R(_m(g.is_rpo)), R(_m(g.epa[g.is_rpo == 1])), None],
            "gun": [R(_m(g.gun)), R(_m(g.db[g.gun == 1])), R(_m(g.db[g.under == 1]))],     # rate, pass rate from gun / under centre
            "nohuddle": [R(_m(g.is_no_huddle)), R(_m(g.epa[g.is_no_huddle == 1])), None],
            "empty": [R(_m(g.emptybf)), R(_m(dbs.epa[dbs.emptybf == 1])), None],
            "first_read": [R(_m(dbs.first_read)), None, None],
            "oop": [R(_m(dbs.is_qb_out_of_pocket)), R(_m(dbs.epa[dbs.is_qb_out_of_pocket == 1])), None],
        }
        o["dep"] = {
            "blitz": R(_m(dbs.blitz)), "rush5": R(_m(dbs.rush5)), "rush3": R(_m(dbs.rush3)),
            "blitz_d12": R(_m(dbs.blitz[dbs.down <= 2])), "blitz_d3s": R(_m(dbs.blitz[(dbs.down == 3) & (dbs.ydstogo <= 4)])),
            "blitz_d3l": R(_m(dbs.blitz[(dbs.down >= 3) & (dbs.ydstogo >= 7)])), "blitz_rz": R(_m(dbs.blitz[dbs.yardline_100 <= 20])),
            "box8": R(_m(g.box8)), "light": R(_m(g.light)), "box_avg": R(_m(g.box), 2),
            "box8_uc": R(_m(g.box8[g.under == 1])), "box8_gun": R(_m(g.box8[g.gun == 1])),
            "box8_d1": R(_m(g.box8[g.down == 1])),
        }
        o["vs"] = {
            "epa_blitz": [R(_m(dbs.epa[dbs.blitz == 1])), int((dbs.blitz == 1).sum())],
            "epa_noblitz": [R(_m(dbs.epa[dbs.blitz == 0])), int((dbs.blitz == 0).sum())],
            "ypc_box8": [R(_m(runs.yards_gained[runs.box8 == 1]), 2), int((runs.box8 == 1).sum())],
            "ypc_box7": [R(_m(runs.yards_gained[runs.box == 7]), 2), int((runs.box == 7).sum())],
            "ypc_light": [R(_m(runs.yards_gained[runs.light == 1]), 2), int((runs.light == 1).sum())],
            "run_rate_box8": R(_m(g.run[g.box8 == 1])), "run_rate_light": R(_m(g.run[g.light == 1])),
        }
        neu = g[g.neutral & (g.down <= 2)]
        o["early_pass"] = R(_m(neu.db))
        o["proe"] = R(_m(g.pass_oe) / 100 if "pass_oe" in g else np.nan)
        out[tm] = o
    return out


def _pace(p: pd.DataFrame) -> dict:
    """Seconds between snaps inside a drive, neutral situations only."""
    q = p[p.neutral].sort_values(["game_id", "fixed_drive", "game_seconds_remaining"], ascending=[True, True, False])
    dt = q.groupby(["game_id", "fixed_drive"]).game_seconds_remaining.diff(-1)
    q = q.assign(dt=dt)[(dt > 5) & (dt < 50)]
    return q.groupby("posteam").dt.mean().round(1).to_dict()


def _go4(p4: pd.DataFrame) -> dict:
    return {tm: [R(g.go.mean()), int(len(g))] for tm, g in p4.groupby("posteam")}


def _coverage(cs: int) -> dict:
    """Coverage shells are only published after a season ends, so this is last season's picture."""
    f = D.CACHE / f"part_{cs - 1}.csv"
    if not f.exists():
        D._dl(f"{D.REL}/pbp_participation/pbp_participation_{cs - 1}.csv", f)
    if not f.exists():
        return {}
    pt = pd.read_csv(f, usecols=["nflverse_game_id", "play_id", "defense_man_zone_type", "defense_coverage_type"], low_memory=False)
    pt = pt.rename(columns={"nflverse_game_id": "game_id"}).dropna(subset=["defense_man_zone_type"])
    import pyarrow.parquet as pq
    pb = pd.read_parquet(D.CACHE / f"pbp_{cs - 1}.parquet", columns=["game_id", "play_id", "season_type", "posteam", "defteam", "epa", "pass"])
    j = pt.merge(pb[(pb.season_type == "REG") & (pb["pass"] == 1)], on=["game_id", "play_id"])
    j["man"] = (j.defense_man_zone_type == "MAN_COVERAGE").astype(float)
    out = {"def": {}, "off": {}, "season": cs - 1}
    for tm, g in j.groupby("defteam"):
        sh = g.defense_coverage_type.value_counts(normalize=True)
        out["def"][tm] = {"man": R(g.man.mean()), "epa_man": R(g.epa[g.man == 1].mean()), "epa_zone": R(g.epa[g.man == 0].mean()),
                          "shells": [[k, R(v)] for k, v in sh.head(3).items()], "n": int(len(g)),
                          "two_high": R(g.defense_coverage_type.isin(["COVER_2", "COVER_4", "COVER_6", "2_MAN"]).mean())}
    for tm, g in j.groupby("posteam"):
        out["off"][tm] = {"man_faced": R(g.man.mean()), "epa_man": R(g.epa[g.man == 1].mean()), "epa_zone": R(g.epa[g.man == 0].mean())}
    out["lg"] = {"man": R(j.man.mean()), "two_high": R(j.defense_coverage_type.isin(["COVER_2", "COVER_4", "COVER_6", "2_MAN"]).mean()),
                 "epa_man": R(j.epa[j.man == 1].mean()), "epa_zone": R(j.epa[j.man == 0].mean())}
    r1, r2 = _rank({k: v["man"] for k, v in out["def"].items()}), _rank({k: v["two_high"] for k, v in out["def"].items()})
    for k, v in out["def"].items():
        v["man_rk"], v["two_high_rk"] = r1.get(k), r2.get(k)
    return out


# ----------------------------------------------------------------------------- expected deployment (two-way ridge)
def _game_table(p: pd.DataFrame) -> pd.DataFrame:
    rows = []
    for m in DEPLOY:
        q = p[p[m].notna()]
        g = q.groupby(["season", "week", "game_id", "posteam", "defteam"])[m].agg(["mean", "size"]).reset_index()
        g["metric"] = m
        rows.append(g.rename(columns={"mean": "y", "size": "n"}))
    return pd.concat(rows, ignore_index=True)


def _fit(tr: pd.DataFrame, lam: float, two_way: bool = True) -> tuple[float, dict, dict]:
    """y = mu + a[def] + b[off], weighted by plays, ridge on the effects (lam in games-equivalents)."""
    if len(tr) < 20:
        return (float(np.average(tr.y, weights=tr.w)) if len(tr) else np.nan), {}, {}
    w = tr.w.to_numpy()
    mu = float(np.average(tr.y, weights=w))
    dt, ot = sorted(tr.defteam.unique()), sorted(tr.posteam.unique())
    di, oi = {t: i for i, t in enumerate(dt)}, {t: i + len(dt) for i, t in enumerate(ot)}
    k = len(dt) + (len(ot) if two_way else 0)
    X = np.zeros((len(tr), k))
    X[np.arange(len(tr)), tr.defteam.map(di).to_numpy()] = 1
    if two_way:
        X[np.arange(len(tr)), tr.posteam.map(oi).to_numpy()] = 1
    A = X.T @ (X * w[:, None]) + lam * np.mean(w) * np.eye(k)
    beta = np.linalg.solve(A, X.T @ (w * (tr.y.to_numpy() - mu)))
    return mu, {t: float(beta[i]) for t, i in di.items()}, ({t: float(beta[i]) for t, i in oi.items()} if two_way else {})


def _train(G: pd.DataFrame, m: str, s: int, w: int) -> pd.DataFrame:
    tr = G[(G.metric == m) & (((G.season == s) & (G.week < w)) | (G.season == s - 1))].copy()
    tr["w"] = tr.n * np.where(tr.season == s, 1.0, 0.3)
    return tr


def deployment(p: pd.DataFrame, cs: int, week: int, sched: pd.DataFrame, lam: float = 3.0) -> tuple[dict, dict]:
    G = _game_table(p)
    games, lg = {}, {}
    for m in DEPLOY:
        mu, a, b = _fit(_train(G, m, cs, week), lam)
        lg[m] = R(mu)
        for r in sched.itertuples():
            for i, (off, de) in enumerate(((r.away_team, r.home_team), (r.home_team, r.away_team))):
                games.setdefault(r.game_id, [{}, {}])[i][m] = {
                    "pred": R(mu + a.get(de, 0) + b.get(off, 0)), "def": R(mu + a.get(de, 0)), "off": R(mu + b.get(off, 0))}
    # walk-forward audit
    audit = {}
    for m in DEPLOY:
        e0, e1, e2, nn = [], [], [], 0
        for s in sorted(G.season.unique())[1:]:
            for w in sorted(G[(G.season == s) & (G.week >= 5)].week.unique()):
                if (s, w) >= (cs, week):
                    continue
                te = G[(G.metric == m) & (G.season == s) & (G.week == w) & (G.n >= 12)]
                tr = _train(G, m, s, w)
                if te.empty or len(tr) < 60:
                    continue
                mu, a, b = _fit(tr, lam)
                mu1, a1, _ = _fit(tr, lam, two_way=False)
                y = te.y.to_numpy()
                e0.append(np.abs(mu - y)); e1.append(np.abs(mu1 + te.defteam.map(a1).fillna(0).to_numpy() - y))
                e2.append(np.abs(mu + te.defteam.map(a).fillna(0).to_numpy() + te.posteam.map(b).fillna(0).to_numpy() - y))
                nn += len(te)
        if nn:
            audit[m] = {"n": nn, "league": R(np.concatenate(e0).mean(), 4), "def_only": R(np.concatenate(e1).mean(), 4),
                        "two_way": R(np.concatenate(e2).mean(), 4)}
    return {"games": games, "lg": lg}, audit


def build(cs: int, week: int, games: pd.DataFrame) -> dict:
    p = load([cs - 2, cs - 1, cs])
    cur = p[(p.season == cs) & (p.week < week)]
    off, de = _side(cur, "posteam"), _side(cur, "defteam")
    pace = _pace(cur)
    # fourth-and-short decisions need the plays the filter above dropped (punts / kicks)
    import pyarrow.parquet as pq
    raw = pd.read_parquet(D.CACHE / f"pbp_{cs}.parquet", columns=["season_type", "week", "posteam", "down", "ydstogo", "yardline_100", "play_type", "wp"])
    p4 = raw[(raw.season_type == "REG") & (raw.week < week) & (raw.down == 4) & (raw.ydstogo <= 2) & (raw.yardline_100 <= 60)
             & raw.wp.between(0.1, 0.9) & raw.play_type.isin(["pass", "run", "punt", "field_goal"])]
    go4 = _go4(p4.assign(go=p4.play_type.isin(["pass", "run"]).astype(float)))
    last4 = cur[cur.week >= week - 4]
    tr_o, tr_d = _side(last4, "posteam"), _side(last4, "defteam")
    lgs = _side(cur.assign(_all="LG"), "_all")["LG"]
    lgs["pace"] = R(float(np.mean(list(pace.values()))), 1) if pace else None
    lgs["go4"] = R(float(p4.play_type.isin(["pass", "run"]).mean())) if len(p4) else None
    teams = {}
    for tm in sorted(set(off) | set(de)):
        o, d = off.get(tm), de.get(tm)
        if o is None or d is None:
            continue
        o["pace"], o["go4"] = pace.get(tm), go4.get(tm)
        o["trend"] = {"early_pass": (tr_o.get(tm) or {}).get("early_pass"), "pa": ((tr_o.get(tm) or {}).get("c") or {}).get("pa", [None])[0],
                      "motion": ((tr_o.get(tm) or {}).get("c") or {}).get("motion", [None])[0]}
        d["trend"] = {k: ((tr_d.get(tm) or {}).get("dep") or {}).get(k) for k in ("blitz", "box8", "light", "rush5")}
        teams[tm] = {"off": o, "def": d}
    # ranks (1 = highest) for the numbers the site quotes
    def put(side, path, name):
        vals = {}
        for tm, t in teams.items():
            x = t[side]
            for k in path:
                x = x.get(k) if isinstance(x, dict) else (x[k] if x is not None and k < len(x) else None)
                if x is None:
                    break
            vals[tm] = x
        for tm, r in _rank(vals).items():
            teams[tm][side].setdefault("rk", {})[name] = r
    for k, _ in SITS:
        put("off", ["sit", k, 0], "sit_" + k)
    for k in ("pa", "motion", "screen", "rpo", "gun", "nohuddle", "empty", "first_read", "oop"):
        put("off", ["c", k, 0], k)
    for k in ("early_pass", "proe", "pace"):
        put("off", [k], k)
    for k in ("blitz", "rush5", "rush3", "blitz_d12", "blitz_d3s", "blitz_d3l", "blitz_rz", "box8", "light", "box_avg", "box8_d1"):
        put("def", ["dep", k], k)
        put("off", ["dep", k], "faced_" + k)
    for k in GAPS:
        put("def", ["gaps", k, 1], "gap_" + k)
        put("off", ["gaps", k, 1], "gap_" + k)
    for k in DEPTH:
        put("def", ["depth", k, 1], "depth_" + k)
    for k in ("pa", "motion", "screen"):
        put("def", ["c", k, 1], "epa_" + k)
    sched = games[(games.season == cs) & (games.week == week)][["game_id", "home_team", "away_team"]]
    dep, audit = deployment(p, cs, week, sched)
    coach = {}
    for y in (cs - 1, cs):
        g = games[(games.season == y) & games.result.notna()].sort_values("week")
        for r in g.itertuples():
            coach.setdefault(r.home_team, {})[y] = r.home_coach
            coach.setdefault(r.away_team, {})[y] = r.away_coach
    cov = {}
    try:
        cov = _coverage(cs)
        for tm, v in cov.get("def", {}).items():
            v["same_coach"] = bool(coach.get(tm, {}).get(cs - 1) == coach.get(tm, {}).get(cs))
    except Exception as ex:                                       # optional
        print("      coverage skipped:", repr(ex), flush=True)
    return {"teams": teams, "lg": lgs, "deploy": dep, "audit": audit, "cov": cov, "through_week": int(week - 1)}


# ============================================================================= layer 9: tactics inside the number
# Every factor is a *structural* statement ("if this defense shows the boxes we expect, this offense's yards per
# carry moves by x%") computed from splits available before the game. How much of each statement reaches the
# projection is decided by history: a sign-constrained ridge on the residual of the blended projection.
CAP_RATIO, CAP_EPA = 1.5, 3.0
K_DB, K_RUN = 120.0, 60.0                       # shrinkage, in plays
FEATS = {"QB": ["blitz", "pa", "depth", "pace", "script"],
         "WR": ["blitz", "pa", "depth", "pace", "script", "gl"],
         "TE": ["blitz", "pa", "depth", "pace", "script", "gl"],
         "RB": ["box", "lane", "runshift", "screen", "pace", "script", "gl"]}


def _gm(df, key, col, mask=None):
    d = df if mask is None else df[mask]
    g = d.groupby(key)[col].agg(["mean", "count"])
    return g["mean"], g["count"]


def _shr(mean, n, prior, k):
    """Team split shrunk toward the league value by sample size."""
    n = n.reindex(mean.index).fillna(0)
    return (mean.fillna(prior) * n + prior * k) / (n + k)


def splits(cur: pd.DataFrame) -> dict:
    """As-of team splits used by the structural factors (and by the what-if on the site)."""
    dbs, runs = cur[cur.db == 1], cur[cur.run == 1]
    teams = sorted(set(cur.posteam) | set(cur.defteam))
    ix = pd.Index(teams)
    S = {"teams": teams}
    lg = {}
    # offense: yards per dropback blitzed / not
    for nm, m in (("yb", dbs.blitz == 1), ("yn", dbs.blitz == 0)):
        lg[nm] = float(dbs.yards_gained[m].mean())
        a, n = _gm(dbs, "posteam", "yards_gained", m)
        S[nm] = _shr(a.reindex(ix), n, lg[nm], K_DB)
    # offense: yards per carry and run rate by box state
    box = cur.box
    states = {"l": box <= 6, "m": box == 7, "h": box >= 8}
    for s_, m in states.items():
        lg["yc_" + s_] = float(runs.yards_gained[m.reindex(runs.index)].mean())
        a, n = _gm(runs, "posteam", "yards_gained", m.reindex(runs.index))
        S["yc_" + s_] = _shr(a.reindex(ix), n, lg["yc_" + s_], K_RUN)
        lg["rr_" + s_] = float(cur.run[m].mean())
        a, n = _gm(cur, "posteam", "run", m)
        S["rr_" + s_] = _shr(a.reindex(ix), n, lg["rr_" + s_], K_DB)
    # run lanes: offense share by gap, defense yards per carry allowed by gap
    rg = runs[runs.gap != ""]
    sh = (rg.groupby(["posteam", "gap"]).size() / rg.groupby("posteam").size()).unstack(fill_value=0).reindex(ix).fillna(1 / 7)
    lgy = rg.groupby("gap").yards_gained.mean()
    dy, dn = rg.groupby(["defteam", "gap"]).yards_gained.mean().unstack(), rg.groupby(["defteam", "gap"]).size().unstack()
    lane_def = pd.DataFrame({k: _shr(dy[k].reindex(ix), dn[k], float(lgy[k]), 25.0) / float(lgy[k]) - 1 for k in GAPS if k in dy})
    S["gap_sh"], S["gap_def"] = sh, lane_def
    # concepts: offense usage, defense EPA allowed relative to league
    for nm, col, base in (("pa", "is_play_action", dbs), ("screen", "is_screen_pass", dbs)):
        use, _ = _gm(base, "posteam", col)
        S[nm + "_use"] = use.reindex(ix).fillna(float(base[col].mean()))
        lg[nm + "_epa"] = float(base.epa[base[col] == 1].mean())
        a, n = _gm(base, "defteam", "epa", base[col] == 1)
        S[nm + "_def"] = _shr(a.reindex(ix), n, lg[nm + "_epa"], 60.0) - lg[nm + "_epa"]
    thr = dbs[dbs.depth != ""]
    dsh = (thr.groupby(["posteam", "depth"]).size() / thr.groupby("posteam").size()).unstack(fill_value=0).reindex(ix).fillna(0.25)
    lge = thr.groupby("depth").epa.mean()
    de_, dn_ = thr.groupby(["defteam", "depth"]).epa.mean().unstack(), thr.groupby(["defteam", "depth"]).size().unstack()
    S["depth_sh"] = dsh
    S["depth_def"] = pd.DataFrame({k: _shr(de_[k].reindex(ix), dn_[k], float(lge[k]), 60.0) - float(lge[k]) for k in DEPTH if k in de_})
    # pace (seconds per snap, neutral), offense and what defenses see
    q = cur[cur.neutral].sort_values(["game_id", "fixed_drive", "game_seconds_remaining"], ascending=[True, True, False])
    q = q.assign(dt=q.groupby(["game_id", "fixed_drive"]).game_seconds_remaining.diff(-1))
    q = q[(q.dt > 5) & (q.dt < 50)]
    lg["pace"] = float(q.dt.mean())
    for nm, key in (("pace_o", "posteam"), ("pace_d", "defteam")):
        a, n = _gm(q, key, "dt")
        S[nm] = _shr(a.reindex(ix), n, lg["pace"], 150.0)
    # situational pass rates
    for nm, f in (("gl", SITS[7][1]), ("lead", SITS[8][1]), ("trail", SITS[9][1])):
        m = f(cur)
        lg[nm] = float(cur.db[m].mean())
        a, n = _gm(cur, "posteam", "db", m)
        S[nm] = _shr(a.reindex(ix), n, lg[nm], 40.0)
    neu = cur.neutral & (cur.down <= 2)
    lg["early"] = float(cur.db[neu].mean())
    a, n = _gm(cur, "posteam", "db", neu)
    S["early"] = _shr(a.reindex(ix), n, lg["early"], 100.0)
    S["lg"] = lg
    return S


def factors(S: dict, off: str, de: str, dep: dict) -> dict:
    """Structural deltas for one offense against one defense. dep[m] = {'pred','def','off'} from the two-way fit."""
    lg = S["lg"]
    if off not in S["yb"].index or de not in S["yb"].index:
        return {}
    b, b0 = dep["blitz"]["pred"], dep["blitz"]["off"]
    yb, yn = S["yb"][off], S["yn"][off]
    f = {"blitz": (b * yb + (1 - b) * yn) / max(b0 * yb + (1 - b0) * yn, 1.0) - 1}
    mix = lambda l, h: (min(max(l, 0.05), 0.9), max(1 - min(max(l, 0.05), 0.9) - min(max(h, 0.0), 0.5), 0.02), min(max(h, 0.0), 0.5))
    m1, m0 = mix(dep["light"]["pred"], dep["box8"]["pred"]), mix(dep["light"]["off"], dep["box8"]["off"])
    yc = [S["yc_l"][off], S["yc_m"][off], S["yc_h"][off]]
    rr = [S["rr_l"][off], S["rr_m"][off], S["rr_h"][off]]
    f["box"] = sum(a * y for a, y in zip(m1, yc)) / max(sum(a * y for a, y in zip(m0, yc)), 1.0) - 1
    f["runshift"] = sum(a * r for a, r in zip(m1, rr)) / max(sum(a * r for a, r in zip(m0, rr)), 0.1) - 1
    f["lane"] = float((S["gap_sh"].loc[off] * S["gap_def"].loc[de].reindex(S["gap_sh"].columns).fillna(0)).sum())
    f["pa"] = float(S["pa_use"][off] * S["pa_def"][de])
    f["screen"] = float(S["screen_use"][off] * S["screen_def"][de])
    f["depth"] = float((S["depth_sh"].loc[off] * S["depth_def"].loc[de].reindex(S["depth_sh"].columns).fillna(0)).sum())
    f["pace"] = -((S["pace_o"][off] + S["pace_d"][de]) / 2 - lg["pace"]) / lg["pace"]
    f["gl"] = float(S["gl"][off] - lg["gl"])
    f["leadgap"], f["trailgap"] = float(S["lead"][off] - lg["lead"]), float(S["trail"][off] - lg["trail"])
    return {k: float(v) for k, v in f.items()}


def _row_feats(d: pd.DataFrame) -> dict:
    """Factor x the part of the player's projection it acts on, in fantasy points."""
    passp = d.pass_yds / 25 + 4 * d.pass_td
    recp = d.rec + d.rec_yds / 10 + 6 * d.rec_td
    rushp = d.rush_yds / 10 + 6 * d.rush_td
    X = {}
    for pos in FEATS:
        m = (d.pos == pos).to_numpy()
        base = {"QB": passp, "WR": recp, "TE": recp, "RB": rushp}[pos]
        for k in FEATS[pos]:
            src = base
            sign = 1.0
            if pos == "RB" and k == "screen":
                src = recp
            if k == "pace":
                src = passp + recp + rushp
            if pos == "RB" and k in ("gl", "script"):
                sign = -1.0                                   # more passing at the goal line / in the script hurts the back
            X[(pos, k)] = np.where(m, sign * d["tf_" + k].fillna(0) * src, 0.0)
    return X


def layer(j: pd.DataFrame, cs: int, week: int, games: pd.DataFrame, p: pd.DataFrame | None = None, lam: float = 40.0):
    """j: model rows with fin_ppr, act, stat projections. Returns (adjustment in PPR points, info)."""
    if p is None:
        p = load([cs - 3, cs - 2, cs - 1, cs])
    G = _game_table(p)
    gm = games[games.game_type == "REG"][["game_id", "season", "week", "home_team", "away_team"]]
    rows, live = [], {}
    for s in sorted(j.season.unique()):
        for w in sorted(j[(j.season == s) & (j.week >= 5)].week.unique()):
            if (s, w) > (cs, week) or s < cs - 2:
                continue
            cur = p[(p.season == s) & (p.week < w)]
            if cur.game_id.nunique() < 40:
                continue
            S = splits(cur)
            fit = {m: _fit(_train(G, m, s, w), 3.0) for m in ("blitz", "box8", "light")}
            for r in gm[(gm.season == s) & (gm.week == w)].itertuples():
                for off, de in ((r.away_team, r.home_team), (r.home_team, r.away_team)):
                    dep = {m: {"pred": mu + a.get(de, 0) + b.get(off, 0), "off": mu + b.get(off, 0)} for m, (mu, a, b) in fit.items()}
                    f = factors(S, off, de, dep)
                    if f:
                        rows.append({"season": s, "week": w, "team": off, **{"tf_" + k: v for k, v in f.items()}})
            if (s, w) == (cs, week):
                live = {"S": S, "fit": fit}
    F = pd.DataFrame(rows)
    d = j.merge(F, on=["season", "week", "team"], how="left")
    assert len(d) == len(j)
    sp = (d.spread.fillna(0).clip(-10, 10) / 10).to_numpy()      # positive = this team is favoured
    d["tf_script"] = np.where(sp > 0, sp * d.tf_leadgap, -sp * d.tf_trailgap)
    X = _row_feats(d)
    cols = list(X)
    M = np.column_stack([X[c] for c in cols])
    has = d.tf_blitz.notna().to_numpy()
    y = (d.act - d.fin_ppr).to_numpy()
    ok = has & np.isfinite(y) & ((d.fin_ppr >= 5).to_numpy())
    tt = ((d.season - d.season.min()) * 18 + d.week).to_numpy()
    adj = np.zeros(len(d))
    coef_live = np.zeros(len(cols))
    sd = M[ok].std(0) + 1e-9
    cap = np.array([CAP_EPA if c[1] in ("pa", "depth", "screen") else CAP_RATIO for c in cols])
    for t in np.unique(tt[has]):
        tr = ok & (tt < t)
        if tr.sum() < 1500:
            continue
        A, b = M[tr] / sd, y[tr]
        act = np.ones(len(cols), bool)
        for _ in range(3):                                      # ridge, then drop factors whose sign contradicts the logic
            beta = np.zeros(len(cols))
            Aa = A[:, act]
            beta[act] = np.linalg.solve(Aa.T @ Aa + lam * np.eye(act.sum()), Aa.T @ b)
            if (beta >= 0).all():
                break
            act &= beta > 0
            if not act.any():
                beta[:] = 0
                break
        beta = np.minimum(np.maximum(beta, 0) / sd, cap)     # never more than the structural statement itself implies
        te = has & (tt == t)
        adj[te] = M[te] @ beta
        if t == (cs - d.season.min()) * 18 + week:
            coef_live = beta
    lim = np.minimum(2.5, 0.15 * d.fin_ppr.clip(lower=0).to_numpy())
    adj = np.clip(adj, -lim, lim)
    # self-gating: a position only receives the adjustment while its own out-of-sample record says it helps
    raw_adj, posv, fin, actv = adj.copy(), d.pos.to_numpy(), d.fin_ppr.to_numpy(), d.act.to_numpy()
    gate_live, t_live = {}, (cs - d.season.min()) * 18 + week
    for pos in FEATS:
        pm = posv == pos
        for t in np.unique(tt[has & pm]):
            pr = ok & pm & (tt < t) & (raw_adj != 0)
            gain = np.abs(fin[pr] - actv[pr]) - np.abs(fin[pr] + raw_adj[pr] - actv[pr])      # paired, per player-week
            tstat = gain.mean() / (gain.std() / np.sqrt(len(gain)) + 1e-12) if pr.sum() > 1 else 0.0
            # confidence dial, not a switch: weight = 2*Phi(t)-1, the excess probability that the edge is real (0 when t <= 0)
            wgt = max(0.0, math.erf(tstat / math.sqrt(2))) if pr.sum() >= 600 else 0.0
            good = wgt > 0
            adj[pm & (tt == t)] *= wgt
            if t == t_live:
                gate_live[pos] = {"open": bool(good), "n": int(pr.sum()), "t": R(tstat, 2), "w": R(wgt, 3),
                                  "before": R(np.abs(fin[pr] - actv[pr]).mean(), 4) if pr.sum() else None,
                                  "after": R(np.abs(fin[pr] + raw_adj[pr] - actv[pr]).mean(), 4) if pr.sum() else None}
    T = ok & (adj != 0) & ~((d.season == cs) & (d.week >= week)).to_numpy()
    info = {"coef": {f"{c[0]}_{c[1]}": R(v, 3) for c, v in zip(cols, coef_live)}, "n": int(T.sum()), "cap": [CAP_RATIO, CAP_EPA], "gate": gate_live}
    for pos in FEATS:
        m = T & (d.pos == pos).to_numpy()
        if m.sum():
            a_, f_ = d.act.to_numpy()[m], d.fin_ppr.to_numpy()[m]
            info.setdefault("pos", {})[pos] = {"n": int(m.sum()), "before": R(np.abs(f_ - a_).mean(), 4), "after": R(np.abs(f_ + adj[m] - a_).mean(), 4)}
    if T.sum():
        a, f0, f1_ = d.act.to_numpy()[T], d.fin_ppr.to_numpy()[T], d.fin_ppr.to_numpy()[T] + adj[T]
        info.update({"mae_before": R(np.abs(f0 - a).mean(), 4), "mae_after": R(np.abs(f1_ - a).mean(), 4),
                     "rmse_before": R(np.sqrt(((f0 - a) ** 2).mean()), 4), "rmse_after": R(np.sqrt(((f1_ - a) ** 2).mean()), 4),
                     "mean_abs_adj": R(np.abs(adj[T]).mean(), 3)})
    # per-row contributions for the live week (which factor moved the number)
    parts = {}
    for i, c in enumerate(cols):
        parts.setdefault(c[1], np.zeros(len(d)))
        parts[c[1]] += M[:, i] * coef_live[i]
    out = pd.DataFrame({"tac_adj": adj, "tac_raw": raw_adj}, index=j.index)
    for k, v in parts.items():
        out["tc_" + k] = v
    for k in ("blitz", "box", "runshift", "lane", "pa", "screen", "depth", "pace", "gl", "script"):
        out["tf_" + k] = d["tf_" + k].to_numpy()
    return out, info, live
