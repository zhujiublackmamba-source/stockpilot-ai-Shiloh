"""Outside benchmark: the public consensus projection (Rotowire, as served by Sleeper).

Three jobs:
  1. keep an archive of what the consensus said before every past week (the stored value is the last
     one published before kickoff, so it already knows the inactive list -- an advantage it keeps here);
  2. score Hashmark against it on identical player-weeks;
  3. blend the two with a weight learned only from earlier weeks, and audit what happens when they disagree.
"""
from __future__ import annotations
import json, re, subprocess, time, unicodedata
from pathlib import Path
import numpy as np, pandas as pd
import data as D

HIST = Path(__file__).parent / "consensus_hist.csv.gz"
IDS_URL = "https://raw.githubusercontent.com/dynastyprocess/data/master/files/db_playerids.csv"
URL = ("https://api.sleeper.app/projections/nfl/{y}/{w}?season_type=regular&position%5B%5D=QB&position%5B%5D=RB"
       "&position%5B%5D=WR&position%5B%5D=TE&position%5B%5D=K&position%5B%5D=DEF&order_by=pts_ppr")
TEAM = {"LAR": "LA", "WSH": "WAS", "JAC": "JAX", "LVR": "LV"}
COLS = ["key", "sid", "pos", "name", "team", "season", "week", "c_ppr", "c_half", "c_std", "c_tgt", "c_rec", "c_recyd",
        "c_rectd", "c_car", "c_rushyd", "c_rushtd", "c_patt", "c_passyd", "c_passtd", "c_int",
        "k_fp", "d_sack", "d_int", "d_fr", "d_td", "d_pa"]
FIRST = 2024


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[^a-z ]", "", s)
    return re.sub(r"\s+(jr|sr|ii|iii|iv|v)$", "", s).strip()


def _get(url: str, dest: Path, tries: int = 4) -> bool:
    for i in range(tries):
        r = subprocess.run(["curl", "-sL", "--fail", "-m", "90", "-o", str(dest) + ".part", url], capture_output=True)
        if r.returncode == 0 and Path(str(dest) + ".part").stat().st_size > 200:
            Path(str(dest) + ".part").replace(dest)
            return True
        time.sleep(2 * (i + 1))
    return False


def _idmap() -> dict:
    f = D.CACHE / "db_playerids.csv"
    if not f.exists() or time.time() - f.stat().st_mtime > 6 * 86400:
        _get(IDS_URL, f)
    if not f.exists():
        return {}
    ids = pd.read_csv(f, usecols=["gsis_id", "sleeper_id"], dtype=str).dropna()
    return dict(zip(ids.sleeper_id.str.replace(r"\.0$", "", regex=True), ids.gsis_id))


def _parse(raw: list, season: int, week: int, idmap: dict) -> pd.DataFrame:
    rows = []
    for x in raw:
        s, p = x.get("stats") or {}, x.get("player") or {}
        g = lambda k: float(s.get(k) or 0.0)
        pos, sid = p.get("position"), str(x.get("player_id"))
        team = TEAM.get(x.get("team") or "", x.get("team") or "")
        name = f"{p.get('first_name', '')} {p.get('last_name', '')}".strip()
        if pos == "DEF":
            rows.append(["DST_" + TEAM.get(sid, sid), sid, "DST", name, team, season, week] + [0.0] * 14 + [0.0, g("sack"), g("int"),
                        g("fum_rec"), g("def_td"), g("pts_allow") if "pts_allow" in s else np.nan])
        elif pos == "K":
            k = 3 * (g("fgm_0_19") + g("fgm_20_29") + g("fgm_30_39")) + 4 * g("fgm_40_49") + 5 * g("fgm_50p") + g("xpm")
            rows.append([idmap.get(sid), sid, "K", name, team, season, week] + [0.0] * 14 + [k, 0, 0, 0, 0, np.nan])
        elif pos in ("QB", "RB", "WR", "TE"):
            std = (g("pass_yd") / 25 + 4 * g("pass_td") - 2 * g("pass_int") + (g("rush_yd") + g("rec_yd")) / 10
                   + 6 * (g("rush_td") + g("rec_td")) - 2 * g("fum_lost") + 2 * (g("pass_2pt") + g("rush_2pt") + g("rec_2pt")))
            rows.append([idmap.get(sid), sid, pos, name, team, season, week, std + g("rec"), std + .5 * g("rec"), std,
                         g("rec_tgt"), g("rec"), g("rec_yd"), g("rec_td"), g("rush_att"), g("rush_yd"), g("rush_td"),
                         g("pass_att"), g("pass_yd"), g("pass_td"), g("pass_int"), 0.0, 0, 0, 0, 0, np.nan])
    d = pd.DataFrame(rows, columns=COLS)
    num = [c for c in COLS if c[:2] in ("c_", "k_", "d_")]
    d[num] = d[num].astype(float).round(2)
    return d


def _week(season: int, week: int, idmap: dict, fresh: bool) -> pd.DataFrame | None:
    f = D.CACHE / "slp" / f"raw_{season}_{week}.json"
    f.parent.mkdir(parents=True, exist_ok=True)
    if fresh or not f.exists():
        _get(URL.format(y=season, w=week), f)
    if not f.exists():
        return None
    try:
        return _parse(json.loads(f.read_text()), season, week, idmap)
    except Exception:
        return None


def _relevant(d: pd.DataFrame) -> pd.DataFrame:
    """Keep a player's whole season (zeros included: a zero means 'not expected to play') once he was ever projected."""
    top = d.assign(v=d.c_ppr + d.k_fp + (d.pos == "DST")).groupby(["sid", "season"]).v.transform("max")
    return d[top > 0.5]


def load(cs: int, week: int, offline: bool = False) -> pd.DataFrame:
    """Archive for every finished week plus a fresh pull of the live week."""
    hist = pd.read_csv(HIST, dtype={"key": str, "sid": str}) if HIST.exists() else pd.DataFrame(columns=COLS)
    have = set(zip(hist.season, hist.week))
    idmap = _idmap()
    want = [(y, w) for y in range(FIRST, cs + 1) for w in range(1, 19) if (y, w) < (cs, week)]
    new = []
    for y, w in want:
        if (y, w) not in have:
            d = _week(y, w, idmap, fresh=False)
            if d is not None and len(d):
                new.append(d)
    if new:
        hist = _relevant(pd.concat([hist] + new, ignore_index=True))
        hist.to_csv(HIST, index=False)
    hist = hist[[(y, w) < (cs, week) for y, w in zip(hist.season, hist.week)]]
    cur = _week(cs, week, idmap, fresh=not offline)
    out = pd.concat([hist] + ([cur] if cur is not None else []), ignore_index=True)
    out["season"], out["week"] = out.season.astype(int), out.week.astype(int)
    out, bad = screen(out)
    out.attrs["bad"] = bad
    return out


# A team-week whose skill players' consensus line is physically implausible is a broken feed, not an opinion.  Over every
# archived team-week (2024 wk 1 - 2026 wk 14) the team's yards per projected catch never passed 14.5 and yards per projected
# carry never passed 6.0; week 15 of 2026 had one team at 29.5 and 8.3 (and no quarterback line).  Far past both, the
# team's QB/RB/WR/TE consensus is dropped, so those players fall back to the model as players without a consensus do.
BAD_YPR, BAD_YPC = 18.0, 7.5


def screen(d: pd.DataFrame) -> tuple[pd.DataFrame, list]:
    sk = d[d.pos.isin(["RB", "WR", "TE"])].groupby(["season", "week", "team"])[["c_rec", "c_recyd", "c_car", "c_rushyd"]].sum()
    ypr = sk.c_recyd / sk.c_rec.where(sk.c_rec > 3)
    ypc = sk.c_rushyd / sk.c_car.where(sk.c_car > 3)
    flag = (ypr > BAD_YPR) | (ypc > BAD_YPC)
    bad = [{"season": int(y), "week": int(w), "team": str(t), "ypr": round(float(ypr[(y, w, t)]), 1) if pd.notna(ypr[(y, w, t)]) else None,
            "ypc": round(float(ypc[(y, w, t)]), 1) if pd.notna(ypc[(y, w, t)]) else None} for y, w, t in sk.index[flag.to_numpy()]]
    if bad:
        key = set((b["season"], b["week"], b["team"]) for b in bad)
        m = [(y, w, t) in key for y, w, t in zip(d.season, d.week, d.team)] & d.pos.isin(["QB", "RB", "WR", "TE"]).to_numpy()
        cc = [c for c in d.columns if c.startswith("c_")]
        d = d.copy()
        d.loc[m, cc] = np.nan
    return d, bad


def pulled_at(season: int, week: int) -> str | None:
    """When the consensus for this week was last downloaded (UTC), from the cached file's time."""
    f = D.CACHE / "slp" / f"raw_{season}_{week}.json"
    return time.strftime("%Y-%m-%dT%H:%MZ", time.gmtime(f.stat().st_mtime)) if f.exists() else None


def attach(proj: pd.DataFrame, cons: pd.DataFrame) -> pd.DataFrame:
    """Left-join consensus onto model rows: by id, then by (name, position) for players the id table lacks."""
    c = cons[cons.pos.isin(["QB", "RB", "WR", "TE"])]
    cc = ["c_ppr", "c_half", "c_std", "c_tgt", "c_rec", "c_recyd", "c_rectd", "c_car", "c_rushyd", "c_rushtd",
          "c_patt", "c_passyd", "c_passtd", "c_int"]
    a = c.dropna(subset=["key"]).drop_duplicates(["key", "season", "week"]).rename(columns={"key": "player_id"})
    out = proj.merge(a[["player_id", "season", "week"] + cc], on=["player_id", "season", "week"], how="left")
    miss = out.c_ppr.isna()
    if miss.any():
        b = c[c.key.isna()].assign(nk=lambda x: x.name.map(norm)).drop_duplicates(["nk", "pos", "season", "week"])
        m = out.loc[miss, ["full_name", "pos", "season", "week"]].assign(nk=lambda x: x.full_name.map(norm))
        m = m.merge(b[["nk", "pos", "season", "week"] + cc], on=["nk", "pos", "season", "week"], how="left")
        out.loc[miss, cc] = m[cc].to_numpy()
    out[cc] = out[cc].astype(float)
    return out


GRID_W = np.round(np.arange(0.0, 0.85, 0.05), 2)
GRID_C = (3.0, 4.0, 6.0, 99.0)
MIN_PRIOR = 1500


def blend(j: pd.DataFrame, truth: pd.DataFrame, cs: int, week: int) -> tuple[pd.DataFrame, dict]:
    """final = consensus + w * clip(model - consensus, +-c).  (w, c) for week t come from weeks before t only."""
    t = truth[["player_id", "season", "week", "fp_ppr"]].drop_duplicates(["player_id", "season", "week"]).rename(columns={"fp_ppr": "act"})
    j = j.merge(t, on=["player_id", "season", "week"], how="left")
    j["tt"] = (j.season - FIRST) * 18 + j.week
    j["d"] = j.fp_ppr - j.c_ppr
    ok = j.act.notna() & j.c_ppr.notna() & ((j.fp_ppr >= 5) | (j.c_ppr >= 5)) & (j.week >= 2) & (j.season >= FIRST)
    A = j[ok]
    wts = {}
    for tt in sorted(j.tt[(j.season >= FIRST)].unique()):
        tr = A[A.tt < tt]
        if len(tr) < MIN_PRIOR:
            wts[tt] = (None, None)
            continue
        e0, dd = (tr.act - tr.c_ppr).to_numpy(), tr.d.to_numpy()
        best = min(((float(np.mean((e0 - w * np.clip(dd, -c, c)) ** 2)), w, c) for w in GRID_W for c in GRID_C))
        wts[tt] = (float(best[1]), float(best[2]))
    j["bw"] = j.tt.map(lambda x: wts.get(x, (None, None))[0])
    j["bc"] = j.tt.map(lambda x: wts.get(x, (None, None))[1])
    has = j.c_ppr.notna() & j.bw.notna()
    for f in ("ppr", "half", "std"):
        dlt = (j["fp_" + f] - j["c_" + f]).clip(-j.bc, j.bc)
        j["fin_" + f] = np.where(has, j["c_" + f] + j.bw * dlt, j["fp_" + f])
    cur = wts.get((cs - FIRST) * 18 + week, (None, None))
    return j, {"w": cur[0], "clip": cur[1], "first_learned": min((k for k, v in wts.items() if v[0] is not None), default=None)}


def _m(x, a):
    return {"mae": round(float(np.abs(x - a).mean()), 3), "rmse": round(float(np.sqrt(((x - a) ** 2).mean())), 3),
            "r": round(float(np.corrcoef(x, a)[0, 1]), 3), "bias": round(float((x - a).mean()), 3)}


def scoreboard(j: pd.DataFrame, base: pd.DataFrame, cs: int, week: int) -> dict:
    """Same rows for every forecaster: played, either side projected 5+, blend weight already learned."""
    j = j.merge(base[["player_id", "season", "week", "b_ewm"]], on=["player_id", "season", "week"], how="left")
    T = j[j.act.notna() & j.c_ppr.notna() & j.bw.notna() & ((j.fp_ppr >= 5) | (j.c_ppr >= 5)) & (j.week >= 2)
          & ~((j.season == cs) & (j.week >= week))].copy()
    T["b_ewm"] = T.b_ewm.fillna(T.c_ppr)

    def row(g):
        return {"n": int(len(g)), "raw": _m(g.fp_ppr, g.act), "cons": _m(g.c_ppr, g.act), "final": _m(g.fin_ppr, g.act),
                "naive": _m(g.b_ewm, g.act)}
    out = {"all": row(T), "pos": {p: row(g) for p, g in T.groupby("pos")},
           "season": {int(s): row(g) for s, g in T.groupby("season")},
           "weekly": [{"season": int(s), "week": int(w), "n": int(len(g)),
                       "raw": round(float(np.abs(g.fp_ppr - g.act).mean()), 3),
                       "cons": round(float(np.abs(g.c_ppr - g.act).mean()), 3),
                       "final": round(float(np.abs(g.fin_ppr - g.act).mean()), 3)}
                      for (s, w), g in T.groupby(["season", "week"])]}
    wk = pd.DataFrame(out["weekly"])
    out["weeks_won"] = {"n": int(len(wk)), "final_beats_cons": int((wk.final < wk.cons).sum()),
                        "raw_beats_cons": int((wk.raw < wk.cons).sum())}
    # what happens when the raw model disagrees with the consensus
    bins = [(-99, -4), (-4, -2), (-2, -1), (-1, 1), (1, 2), (2, 4), (4, 99)]
    edge = []
    for lo, hi in bins:
        g = T[(T.d >= lo) & (T.d < hi)]
        if len(g) < 20:
            continue
        over = g.act > g.c_ppr
        edge.append({"lo": lo, "hi": hi, "n": int(len(g)), "gap": round(float(g.d.mean()), 2),
                     "act_minus_cons": round(float((g.act - g.c_ppr).mean()), 2),
                     "beat_cons": round(float(over.mean()), 3),
                     "raw_closer": round(float((np.abs(g.fp_ppr - g.act) < np.abs(g.c_ppr - g.act)).mean()), 3),
                     "final_mae": round(float(np.abs(g.fin_ppr - g.act).mean()), 3),
                     "cons_mae": round(float(np.abs(g.c_ppr - g.act).mean()), 3)})
    out["edge"] = edge
    out["edge_pos"] = {}
    for p, gp in T.groupby("pos"):
        hi_, lo_ = gp[gp.d >= 2], gp[gp.d <= -2]
        out["edge_pos"][p] = {"up_n": int(len(hi_)), "up": round(float((hi_.act - hi_.c_ppr).mean()), 2) if len(hi_) else None,
                              "dn_n": int(len(lo_)), "dn": round(float((lo_.act - lo_.c_ppr).mean()), 2) if len(lo_) else None}
    sl = np.polyfit(T.d.clip(-6, 6), T.act - T.c_ppr, 1)
    out["slope"] = round(float(sl[0]), 3)
    out["window"] = [int(T.season.min()), int(T[T.season == T.season.min()].week.min()), int(cs), int(week - 1)]
    # recent calls for the receipts table: biggest disagreements of the current season
    R_ = T[(T.season == cs) & (T.d.abs() >= 3)].sort_values(["week", "d"], ascending=[False, False])
    out["calls"] = [[int(r.week), r.full_name, r.pos, r.team, round(r.fp_ppr, 1), round(r.c_ppr, 1), round(r.fin_ppr, 1),
                     round(r.act, 1)] for r in R_.itertuples()][:400]
    return out


def simple_h2h(mine: pd.DataFrame, cons: pd.DataFrame, truth: pd.DataFrame, key: str, seasons, cs: int, week: int) -> dict | None:
    """Kickers / defences: columns key, season, week, fp in each frame."""
    d = mine.merge(cons.rename(columns={"fp": "c"}), on=[key, "season", "week"]).merge(
        truth.rename(columns={"fp": "a"}), on=[key, "season", "week"])
    d = d[d.season.isin(seasons) & (d.week >= 2) & ~((d.season == cs) & (d.week >= week))].dropna(subset=["fp", "c", "a"])
    if len(d) < 100:
        return None
    d["tt"] = d.season * 18 + d.week
    # consensus level is removed with earlier weeks only (scoring conventions differ between sources)
    d = d.sort_values("tt")
    off = (d.c - d.a).expanding().mean().shift(1)
    first = d.tt.iloc[min(150, len(d) - 1)]
    T = d[d.tt > first].copy()
    T["c"] = T.c - off[T.index]
    best_w, rows = 0.5, []
    for tt, g in T.groupby("tt"):
        tr = T[T.tt < tt]
        if len(tr) >= 200:
            e0, dd = (tr.a - tr.c).to_numpy(), (tr.fp - tr.c).to_numpy()
            best_w = float(GRID_W[np.argmin([np.mean((e0 - w * dd) ** 2) for w in GRID_W])])
        rows.append(g.assign(fin=g.c + best_w * (g.fp - g.c)))
    T = pd.concat(rows)
    return {"n": int(len(T)), "raw": _m(T.fp, T.a), "cons": _m(T.c, T.a), "final": _m(T.fin, T.a), "w": best_w,
            "offset": round(float(off.iloc[-1]), 3)}


def substitute(j: pd.DataFrame, x: pd.DataFrame, bad: list) -> tuple[pd.DataFrame, dict]:
    """For a team-week whose consensus was dropped, ESPN's PPR projection becomes c_ppr; half-PPR and standard take off
    half or all of our model's projected catches (ESPN serves only PPR points).  The stat-line columns stay empty."""
    j = j.copy()
    pts = x.drop_duplicates(["season", "week", "player_id"]).set_index(["season", "week", "player_id"]).pts
    n = {}
    for b in bad:
        m = (j.season == b["season"]) & (j.week == b["week"]) & (j.team == b["team"]) & j.pos.isin(["QB", "RB", "WR", "TE"]) & j.c_ppr.isna()
        idx = [(b["season"], b["week"], pid) for pid in j.player_id[m]]
        v = pd.Series([pts.get(k, np.nan) for k in idx], index=j.index[m], dtype=float)
        rec = j.loc[m, "rec"].fillna(0.0).clip(lower=0.0)
        j.loc[m, "c_ppr"] = v.round(2)
        j.loc[m, "c_half"] = (v - 0.5 * rec).clip(lower=0.0).round(2)
        j.loc[m, "c_std"] = (v - rec).clip(lower=0.0).round(2)
        n[b["team"]] = int(v.notna().sum())
    return j, n
