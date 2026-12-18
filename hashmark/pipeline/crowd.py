"""Second outside opinion: the FantasyPros expert consensus ranking (ECR), archived weekly by DynastyProcess.

A ranking is not a projection, so it is turned into points without fitting anything ("rank transplant"): within a week
and position, the players the consensus projects are sorted by their projected points, and the player the experts rank
k-th receives the k-th value of that curve.  The gap between that value and Hashmark's number then moves the number,
per position, by a weight and a confidence dial that are both learned on earlier weeks only (see blend).

Two guards decide whether a page may be used for a player:

leak      a page scraped on or after the day of a player's game is ignored for that player (the archive is a Friday
          snapshot, so Thursday players are dropped; they showed a suspiciously high hit rate when left in).  The live
          page is also accepted when it was downloaded before the player's kickoff: such a file cannot know the result.
maturity  early in the week only a handful of experts have filed.  The weight was learned on Friday pages, so the live
          page is used only once it looks like one of those: its effective number of experts (see experts) must reach
          the smallest value among the archived pages of that position.

Third outside opinion, on watch: ESPN's own weekly projection (espn_*).  It already speaks in points, so it goes through
the same step (see step) with no transplant.  ESPN freezes a week's projection at kickoff and never revises it, so the
archive needs no leak guard; the only rule is that ESPN must actually project the player (more than half a point).
Its record as a whole is not significant (see ESPN_LIVE), so it is measured and shown but moves no number.
"""
from __future__ import annotations

import math
from pathlib import Path

import numpy as np
import pandas as pd

import data as D
from consensus import _get, norm

HIST = Path(__file__).parent / "ecr_hist.csv.gz"
XHIST = Path(__file__).parent / "espn_hist.csv.gz"
XURL = "https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/{season}/segments/0/leaguedefaults/3?view=kona_player_info"
XPOS = {1: "QB", 2: "RB", 3: "WR", 4: "TE"}
XCOLS = ["season", "week", "player_id", "pos", "pts"]
# Review of 2026-12-09: on top of the number that already holds the expert ranking, the ESPN step moved 3,083 rows from
# MAE 5.206 to 5.204 (t = 0.36; all rows 5.3199 -> 5.3189; 20 weeks better, 16 worse).  One position looked good (TE,
# t = 2.35), which is nothing rare among 2 sources x 4 positions x 3 wirings, and the "good" position changes with the
# wiring.  The kickoff-actives idea was turned down at t = 1.0; the expert ranking was admitted at 1.76.  Same bar here:
# the step stays in shadow (computed, exported, shown) until its whole record reaches ESPN_BAR.
ESPN_LIVE = False
ESPN_BAR = 1.645
BASE = "https://raw.githubusercontent.com/dynastyprocess/data/master/files/"
PAGES = {"weekly-qb": "QB", "weekly-rb": "RB", "weekly-wr": "WR", "weekly-te": "TE"}
LIVE_PAGES = {"qb": "QB", "ppr-rb": "RB", "ppr-wr": "WR", "ppr-te": "TE"}
COLS = ["season", "week", "player_id", "fp_id", "name", "pos", "ecr", "sd", "best", "worst", "date"]
FIRST = 2024
MIN_GROUP = 8

# d2(n): the expected range of n independent standard normal draws, in units of their standard deviation
_X = np.linspace(-8.0, 8.0, 8001)
_PHI = 0.5 * (1.0 + np.array([math.erf(v / math.sqrt(2.0)) for v in _X]))
_NS = np.arange(2, 401)
_D2 = np.array([float(np.sum((1.0 - _PHI ** n - (1.0 - _PHI) ** n)[:-1] * np.diff(_X))) for n in _NS])


def experts(page: pd.DataFrame, k: int = 24) -> float:
    """Effective number of experts behind one page.

    The file gives each player's mean rank, the standard deviation across experts and the best and worst rank, but not
    how many experts filed.  For n draws, E[worst - best] / sd = d2(n); the median of that ratio over the k best-ranked
    players is inverted.  Ranks are discrete and bounded, so this is a yardstick for comparing pages with each other,
    not a head count.
    """
    g = page[(page.sd > 0) & page.best.notna() & page.worst.notna()].nsmallest(k, "ecr")
    if len(g) < 8:
        return float("nan")
    return float(np.interp(float(((g.worst - g.best) / g.sd).median()), _D2, _NS))


def _weeks() -> pd.DataFrame:
    g = pd.read_csv(D.CACHE / "games.csv")
    g = g[g.game_type == "REG"].assign(gd=lambda x: pd.to_datetime(x.gameday))
    return g.groupby(["season", "week"]).agg(first=("gd", "min"), last=("gd", "max"), sun=("gd", lambda s: s.mode().iloc[0])).reset_index().sort_values("last")


def _fpmap() -> pd.Series:
    f = D.CACHE / "db_playerids.csv"
    if not f.exists():
        return pd.Series(dtype=str)
    ids = pd.read_csv(f, usecols=["fantasypros_id", "gsis_id"], dtype=str).dropna()
    return ids.assign(fantasypros_id=ids.fantasypros_id.str.replace(r"\.0$", "", regex=True)).drop_duplicates("fantasypros_id").set_index("fantasypros_id").gsis_id


def rebuild() -> pd.DataFrame | None:
    """Re-derive the archive from the full scrape history (40 MB): the last page of each week scraped before its Sunday."""
    f = D.CACHE / "db_fpecr.parquet"
    if not _get(BASE + "db_fpecr.parquet", f):
        return None
    d = pd.read_parquet(f, columns=["page_type", "player", "id", "ecr", "sd", "best", "worst", "scrape_date"])
    d = d[d.page_type.isin(list(PAGES))].copy()
    d["dt"] = pd.to_datetime(d.scrape_date)
    m = pd.merge_asof(pd.DataFrame({"dt": sorted(d.dt.unique())}), _weeks(), left_on="dt", right_on="last", direction="forward")
    m = m[(m.sun - m.dt).dt.days >= 1]
    d = d.merge(m[["dt", "season", "week"]], on="dt")
    d = d[d.dt == d.groupby(["season", "week"]).dt.transform("max")]
    d["fp_id"] = d.id.astype(str).str.replace(r"\.0$", "", regex=True)
    d["player_id"], d["pos"], d["date"] = d.fp_id.map(_fpmap()), d.page_type.map(PAGES), d.dt.dt.strftime("%Y-%m-%d")
    d = d[d.season >= FIRST].rename(columns={"player": "name"}).drop_duplicates(["season", "week", "fp_id", "pos"])[COLS]
    d.sort_values(["season", "week", "pos", "ecr"]).to_csv(HIST, index=False)
    return d


def _live(cs: int, week: int, offline: bool) -> pd.DataFrame | None:
    """This week's page (scraped daily); used only when its date falls inside the live week."""
    f = D.CACHE / "fp_latest_weekly.csv"
    if not offline:
        _get(BASE + "fp_latest_weekly.csv", f, tries=2)
    if not f.exists():
        return None
    w = pd.read_csv(f)
    w = w[w.page.isin(list(LIVE_PAGES))]
    if w.empty:
        return None
    wk = _weeks()
    cur, prev = wk[(wk.season == cs) & (wk.week == week)], wk[(wk.season == cs) & (wk.week == week - 1)]
    when = pd.to_datetime(w.scrape_date).max()
    if cur.empty or when > cur["last"].iloc[0] or (len(prev) and when <= prev["last"].iloc[0]):
        return None                                           # the file belongs to another week
    w["fp_id"] = w.fantasypros_id.astype(str).str.replace(r"\.0$", "", regex=True)
    out = pd.DataFrame({"season": cs, "week": week, "player_id": w.fp_id.map(_fpmap()), "fp_id": w.fp_id, "name": w.player_name,
                        "pos": w.page.map(LIVE_PAGES), "ecr": w.ecr, "sd": w.sd, "best": w.best, "worst": w.worst, "date": w.scrape_date})
    out["fetched"] = pd.Timestamp(f.stat().st_mtime, unit="s", tz="UTC").strftime("%Y-%m-%dT%H:%M:%SZ")   # when this copy was downloaded
    return out.drop_duplicates(["fp_id", "pos"])


def load(cs: int, week: int, offline: bool = False) -> pd.DataFrame:
    hist = pd.read_csv(HIST, dtype={"player_id": str, "fp_id": str}) if HIST.exists() else pd.DataFrame(columns=COLS)
    have = set(zip(hist.season, hist.week))
    if not offline and week > 1 and (cs, week - 1) not in have:   # a finished week is missing: refresh from the full history
        try:
            new = rebuild()
            if new is not None and len(new):
                hist = new
        except Exception as ex:
            print("      crowd: archive refresh failed:", repr(ex), flush=True)
    hist = hist[[(y, w) < (cs, week) for y, w in zip(hist.season, hist.week)]]
    cur = None
    try:
        cur = _live(cs, week, offline)
    except Exception as ex:
        print("      crowd: live page failed:", repr(ex), flush=True)
    out = pd.concat([hist] + ([cur] if cur is not None else []), ignore_index=True)
    out["season"], out["week"] = out.season.astype(int), out.week.astype(int)
    if "fetched" not in out:
        out["fetched"] = None
    # maturity: every page's effective number of experts; the live page is thin below the archive's own minimum
    key = list(zip(out.season, out.week, out.pos))
    n = {k: experts(g) for k, g in out.groupby(["season", "week", "pos"])}
    out["n_exp"] = [n.get(k, np.nan) for k in key]
    live = ((out.season == cs) & (out.week == week)).to_numpy()
    floor = out[~live & (out.season >= FIRST)].drop_duplicates(["season", "week", "pos"]).groupby("pos").n_exp.min()
    out["thin"] = live & ~(out.n_exp >= out.pos.map(floor)).to_numpy()
    return out


def attach(j: pd.DataFrame, ecr: pd.DataFrame) -> pd.DataFrame:
    """Adds to j, row order kept: e_rank (expert average rank), e_sd, e_date, e_n (the page's effective number of experts),
    e_thin (live page not mature yet), e_pts (rank-transplanted points, PPR) and e_ok (the row may move the number)."""
    j = j.copy()
    ecr = ecr.copy()
    for c, v in (("n_exp", np.nan), ("thin", False), ("fetched", None)):
        if c not in ecr:
            ecr[c] = v
    take = ["ecr", "sd", "date", "n_exp", "thin", "fetched"]
    e = ecr[ecr.pos.isin(["QB", "RB", "WR", "TE"])]
    a = e.dropna(subset=["player_id"]).drop_duplicates(["player_id", "season", "week"])
    m = j[["player_id", "season", "week"]].merge(a[["player_id", "season", "week"] + take], on=["player_id", "season", "week"], how="left")
    m.index = j.index
    miss = m.ecr.isna()
    if miss.any():                                            # players the id table does not know yet: (name, position)
        b = e[e.player_id.isna()].assign(nk=lambda x: x.name.map(norm)).drop_duplicates(["nk", "pos", "season", "week"])
        q = j.loc[miss, ["full_name", "pos", "season", "week"]].assign(nk=lambda x: x.full_name.map(norm))
        q = q.merge(b[["nk", "pos", "season", "week"] + take], on=["nk", "pos", "season", "week"], how="left")
        for c in take:
            m.loc[miss, c] = q[c].to_numpy()
    j["e_rank"], j["e_sd"], j["e_date"], j["e_n"] = m.ecr.to_numpy(float), m.sd.to_numpy(float), m.date.to_numpy(), m.n_exp.to_numpy(float)
    j["e_thin"] = m.thin.eq(True).to_numpy()
    day = pd.to_datetime(j.gameday)
    pre = (pd.to_datetime(j.e_date) < day).to_numpy()         # scraped before the day of the game
    got = pd.to_datetime(m.fetched, utc=True, errors="coerce")
    live = got.notna().to_numpy()                             # rows that come from the live page
    field = pre.copy()                                        # who takes part in the transplant: archive = usable rows only,
    if live.any():                                            # live = the whole page, so a kickoff does not reshuffle the others
        gt = j.game_id.map(pd.read_csv(D.CACHE / "games.csv", usecols=["game_id", "gametime"]).drop_duplicates("game_id").set_index("game_id").gametime)
        kick = pd.to_datetime(day.dt.strftime("%Y-%m-%d") + " " + gt.fillna("13:00"), errors="coerce").dt.tz_localize("America/New_York", ambiguous="NaT", nonexistent="NaT").dt.tz_convert("UTC")
        pre = pre | (live & (kick > got).to_numpy())          # a copy downloaded before kickoff cannot know the result
        field = field | live
    seen = j.e_rank.notna() & field & (j.c_ppr > 0.5)
    j["e_pts"] = np.nan
    for _, g in j[seen].groupby(["season", "week", "pos"]):
        if len(g) < MIN_GROUP:
            continue
        curve = np.sort(g.c_ppr.to_numpy())[::-1]
        order = g.sort_values(["e_rank", "c_ppr"], ascending=[True, False]).index
        j.loc[order, "e_pts"] = curve
    j["e_late"] = j.e_rank.notna() & ~pre                     # the page cannot be shown to be older than the game
    j["e_ok"] = j.e_pts.notna() & pre & ~j.e_thin
    return j


CLIP, LAM, MIN_ROWS = 3.0, 300.0, 400          # clip = the value layer 8 learned for the first outside opinion; not tuned here


def step(j: pd.DataFrame, cs: int, week: int, src: str, ok: str, pre: str) -> tuple[pd.DataFrame, dict]:
    """One outside opinion that speaks in points:  fin += dial * w * clip(j[src] - fin, +-CLIP), per position.

    w    : shrunk least-squares weight of the gap on the remaining error, earlier weeks only, kept in [0, 1]
    dial : 2*Phi(t) - 1 of the step's own out-of-sample |error| gain on earlier weeks (0 when it has not helped)
    Rows where j[ok] is false are left alone.  Adds <pre>_adj (points actually added, PPR) and <pre>_raw (before the dial).
    """
    tt = ((j.season - FIRST) * 18 + j.week).to_numpy()
    live_t = (cs - FIRST) * 18 + week
    y, fin = j.act.to_numpy(float), j.fin_ppr.to_numpy(float)
    ok_e = j[ok].to_numpy(bool)
    d = np.where(ok_e, np.clip(j[src].to_numpy(float) - fin, -CLIP, CLIP), 0.0)
    okb = (np.isfinite(y) & j.c_ppr.notna().to_numpy() & ((j.fp_ppr >= 5) | (j.c_ppr >= 5)).to_numpy() & (j.week >= 2).to_numpy()
           & (j.season >= FIRST).to_numpy() & ok_e)
    r = y - fin
    posv = j.pos.to_numpy()
    raw, wv, dial = np.zeros(len(j)), np.zeros(len(j)), np.zeros(len(j))
    info = {"pos": {}, "clip": CLIP}
    for pos in ("QB", "RB", "WR", "TE"):
        pm = posv == pos
        row = {"w": 0.0, "dial": 0.0, "t": 0.0, "n": 0}
        for t in np.unique(tt[pm]):
            te, tr = pm & (tt == t), okb & pm & (tt < t)
            if tr.sum() >= MIN_ROWS:
                w = float(np.clip((d[tr] @ r[tr]) / (d[tr] @ d[tr] + LAM), 0.0, 1.0))
                wv[te], raw[te] = w, w * d[te]
            pr = okb & pm & (tt < t) & (raw != 0)
            ts = 0.0
            if pr.sum() >= MIN_ROWS:
                gain = np.abs(r[pr]) - np.abs(r[pr] - raw[pr])
                ts = float(gain.mean() / (gain.std() / math.sqrt(len(gain)) + 1e-12))
                dial[te] = max(0.0, math.erf(ts / math.sqrt(2)))
            if t == live_t:
                row = {"w": round(float(wv[te].max()) if te.any() else 0.0, 3), "dial": round(float(dial[te].max()) if te.any() else 0.0, 3),
                       "t": round(ts, 2), "n": int(pr.sum()),
                       "before": round(float(np.abs(r[pr]).mean()), 4) if pr.sum() else None,
                       "after": round(float(np.abs(r[pr] - raw[pr]).mean()), 4) if pr.sum() else None}
        info["pos"][pos] = row
    adj = raw * dial
    j = j.copy()
    ratio = np.where(fin > 0.5, adj / np.where(fin > 0.5, fin, 1.0), 0.0)
    for f in ("ppr", "half", "std"):
        j["fin_" + f] = j["fin_" + f] * (1 + ratio)
    j[pre + "_adj"], j[pre + "_raw"] = np.where(fin > 0.5, adj, 0.0), raw
    T = okb & (j.bw.notna().to_numpy() if "bw" in j else True)
    Ta = T & (j[pre + "_adj"].to_numpy() != 0)
    mae = lambda p, m: round(float(np.abs(p[m] - y[m]).mean()), 4) if m.any() else None
    g = np.abs(r[Ta]) - np.abs(r[Ta] - adj[Ta])
    info["score"] = {"n": int(T.sum()), "before": mae(fin, T), "after": mae(fin + adj, T), "ungated": mae(fin + raw, T),
                     "applied_n": int(Ta.sum()), "applied_before": mae(fin, Ta), "applied_after": mae(fin + adj, Ta),
                     "t": round(float(g.mean() / (g.std() / math.sqrt(len(g)) + 1e-12)), 2) if Ta.sum() > 30 else None}
    info["by_pos"] = {}
    for p in ("QB", "RB", "WR", "TE"):
        k = Ta & (posv == p)
        gp = np.abs(r[k]) - np.abs(r[k] - adj[k])
        info["by_pos"][p] = {"n": int(k.sum()), "before": mae(fin, k), "after": mae(fin + adj, k),
                             "t": round(float(gp.mean() / (gp.std() / math.sqrt(len(gp)) + 1e-12)), 2) if k.sum() > 30 else None}
    info["by_season"] = {}
    for sn in sorted(set(j.season[Ta])):
        k = Ta & (j.season == sn).to_numpy()
        gs = np.abs(r[k]) - np.abs(r[k] - adj[k])
        info["by_season"][int(sn)] = {"n": int(k.sum()), "gain": round(float(gs.mean()), 4),
                                      "t": round(float(gs.mean() / (gs.std() / math.sqrt(len(gs)) + 1e-12)), 2) if k.sum() > 30 else None}
    return j, info


def blend(j: pd.DataFrame, cs: int, week: int) -> tuple[pd.DataFrame, dict]:
    """The expert-ranking step: transplanted points through step()."""
    return step(j, cs, week, "e_pts", "e_ok", "e")


def summary(j: pd.DataFrame, cs: int, week: int) -> dict:
    """Coverage and head-to-head accuracy of the transplanted expert points (finished weeks, relevant rows)."""
    rel = j.act.notna() & j.c_ppr.notna() & ((j.fp_ppr >= 5) | (j.c_ppr >= 5)) & (j.week >= 2) & (j.season >= FIRST)
    T = j[rel & j.e_ok]
    live = j[(j.season == cs) & (j.week == week)]
    mae = lambda a, b: round(float(np.abs(a - b).mean()), 4)
    seen = live.e_rank.notna()
    out = {"n": int(len(T)), "weeks": int(T[["season", "week"]].drop_duplicates().shape[0]), "cover": round(float(j[rel].e_ok.mean()), 3) if rel.any() else None,
           "live_n": int(live.e_ok.sum()), "live_seen": int(seen.sum()), "live_date": None if not seen.any() else str(live.e_date[seen].max()),
           "thursday_dropped": int((rel & j.e_rank.notna() & ~j.e_ok).sum())}
    pages = j[j.e_n.notna()].drop_duplicates(["season", "week", "pos"])
    old = pages[~((pages.season == cs) & (pages.week == week)) & (pages.season >= FIRST)]
    out["experts"] = {}
    for p in ("QB", "RB", "WR", "TE"):
        a, b = old[old.pos == p].e_n, live[(live.pos == p) & seen]
        out["experts"][p] = {"live": round(float(b.e_n.iloc[0]), 1) if len(b) and pd.notna(b.e_n.iloc[0]) else None,
                             "min": round(float(a.min()), 1) if len(a) else None, "med": round(float(a.median()), 1) if len(a) else None,
                             "pages": int(len(a)), "thin": bool(b.e_thin.any()) if len(b) else None}
    if len(T) > 200:
        out.update({"mae_ecr": mae(T.e_pts, T.act), "mae_cons": mae(T.c_ppr, T.act),
                    "h2h": {p: {"n": int(len(g)), "ecr": mae(g.e_pts, g.act), "cons": mae(g.c_ppr, g.act)} for p, g in T.groupby("pos")}})
    return out


# ------------------------------------------------------------------ third outside opinion: ESPN projections
def _espn_fetch(season: int, pages: int = 6) -> pd.DataFrame | None:
    """Every weekly projection ESPN holds for a season's QB/RB/WR/TE (most-owned first), PPR points as ESPN scores them."""
    import json
    import subprocess
    idmap = _xmap()
    rows = []
    for off in range(0, 250 * pages, 250):
        flt = json.dumps({"players": {"limit": 250, "offset": off, "sortPercOwned": {"sortPriority": 1, "sortAsc": False},
                                      "filterSlotIds": {"value": [0, 2, 4, 6]}, "filterStatsForSourceIds": {"value": [1]},
                                      "filterStatsForSplitTypeIds": {"value": [1]}}})
        f = D.CACHE / f"espn_raw_{season}_{off}.json"
        r = subprocess.run(["curl", "-sL", "--fail", "-m", "120", "-o", str(f), XURL.format(season=season), "-H", "x-fantasy-filter: " + flt], capture_output=True)
        if r.returncode != 0 or not f.exists():
            break
        try:
            players = json.loads(f.read_text()).get("players", [])
        finally:
            f.unlink(missing_ok=True)
        for p in players:
            pl = p.get("player", {})
            pid, pos = idmap.get(str(pl.get("id"))), XPOS.get(pl.get("defaultPositionId"))
            if pid is None or pos is None:
                continue
            for st in pl.get("stats", []):
                if (st.get("seasonId") == season and st.get("statSourceId") == 1 and st.get("statSplitTypeId") == 1
                        and st.get("appliedTotal") is not None and int(st.get("scoringPeriodId", 0)) >= 1):
                    rows.append((season, int(st["scoringPeriodId"]), pid, pos, round(float(st["appliedTotal"]), 2)))
        if len(players) < 250:
            break
    if not rows:
        return None
    return pd.DataFrame(rows, columns=XCOLS).drop_duplicates(["season", "week", "player_id"])


def _xmap() -> dict:
    f = D.CACHE / "db_playerids.csv"
    if not f.exists():
        return {}
    ids = pd.read_csv(f, usecols=["espn_id", "gsis_id"], dtype=str).dropna()
    return dict(zip(ids.espn_id.str.replace(r"\.0$", "", regex=True), ids.gsis_id))


def espn_rebuild(seasons, cs: int, week: int) -> pd.DataFrame | None:
    """Re-derive the archive of finished weeks (one call set per season).  Run by hand when a season has to be added."""
    parts = [x for x in (_espn_fetch(int(s)) for s in seasons) if x is not None]
    if not parts:
        return None
    return _espn_keep(pd.concat(parts, ignore_index=True), cs, week)


def _espn_keep(d: pd.DataFrame, cs: int, week: int) -> pd.DataFrame:
    """Finished weeks only (later ones are still being revised), players ESPN gives any points to; written to the archive."""
    d = d[((d.season < cs) | (d.week < week)) & (d.pts > 0.05)]
    d = d[XCOLS].sort_values(["season", "week", "pos", "pts", "player_id"], ascending=[True, True, True, False, True]).reset_index(drop=True)
    d.to_csv(XHIST, index=False)
    return d


def espn_load(cs: int, week: int, offline: bool = False) -> pd.DataFrame:
    """Archive plus, when reachable, the current season as ESPN serves it now (finished weeks frozen, the live week current)."""
    hist = pd.read_csv(XHIST, dtype={"player_id": str}) if XHIST.exists() else pd.DataFrame(columns=XCOLS)
    f = D.CACHE / f"espn_{cs}.csv"
    cur = None
    if not offline:
        try:
            cur = _espn_fetch(cs)
            if cur is not None:
                cur.to_csv(f, index=False)
        except Exception as ex:
            print("      espn: fetch failed:", repr(ex), flush=True)
    if cur is None and f.exists():
        cur = pd.read_csv(f, dtype={"player_id": str})
    out = hist if cur is None else pd.concat([hist[hist.season != cs], cur], ignore_index=True)
    out = out.drop_duplicates(["season", "week", "player_id"])
    out["season"], out["week"] = out.season.astype(int), out.week.astype(int)
    out.attrs["fresh"] = None if cur is None else pd.Timestamp(f.stat().st_mtime, unit="s", tz="UTC").strftime("%Y-%m-%dT%H:%MZ")
    return out


def espn_attach(j: pd.DataFrame, x: pd.DataFrame) -> pd.DataFrame:
    """Adds es_ppr (ESPN's projection, PPR) and es_ok (ESPN actually projects him: more than half a point) to j, row order kept."""
    j = j.copy()
    m = j[["player_id", "season", "week"]].merge(x[["player_id", "season", "week", "pts"]], on=["player_id", "season", "week"], how="left")
    j["es_ppr"] = m.pts.to_numpy(float)
    j["es_ok"] = (j.es_ppr > 0.5).to_numpy()
    return j


def espn_summary(j: pd.DataFrame, cs: int, week: int, fresh: str | None = None) -> dict:
    """Coverage, head-to-head accuracy and level of ESPN's projection (finished weeks, relevant rows)."""
    rel = j.act.notna() & j.c_ppr.notna() & ((j.fp_ppr >= 5) | (j.c_ppr >= 5)) & (j.week >= 2) & (j.season >= FIRST)
    T = j[rel & j.es_ok]
    live = j[(j.season == cs) & (j.week == week)]
    mae = lambda a, b: round(float(np.abs(a - b).mean()), 4)
    out = {"n": int(len(T)), "weeks": int(T[["season", "week"]].drop_duplicates().shape[0]), "cover": round(float(j[rel].es_ok.mean()), 3) if rel.any() else None,
           "live_n": int(live.es_ok.sum()), "fresh": fresh}
    if len(T) > 200:
        avg = (T.es_ppr + T.c_ppr) / 2
        out.update({"mae_x": mae(T.es_ppr, T.act), "mae_cons": mae(T.c_ppr, T.act), "mae_avg": mae(avg, T.act),
                    "corr": round(float(np.corrcoef(T.es_ppr, T.c_ppr)[0, 1]), 3),
                    "h2h": {p: {"n": int(len(g)), "x": mae(g.es_ppr, g.act), "cons": mae(g.c_ppr, g.act), "t": _t((g.c_ppr - g.act).abs() - (g.es_ppr - g.act).abs()),
                                "bias": round(float((g.es_ppr - g.act).mean()), 2), "cbias": round(float((g.c_ppr - g.act).mean()), 2),
                                "seasons_won": int(sum(mae(q.es_ppr, q.act) < mae(q.c_ppr, q.act) for _, q in g.groupby("season"))),
                                "seasons": int(g.season.nunique())} for p, g in T.groupby("pos")}})
    return out


def _t(g) -> float | None:
    g = np.asarray(g, float)
    return round(float(g.mean() / (g.std() / math.sqrt(len(g)) + 1e-12)), 2) if len(g) > 30 else None


def espn_fresh(j: pd.DataFrame, info: dict) -> dict | None:
    """Is the step's gain a freshness gain?  The archive holds the numbers ESPN froze at kickoff; the live page is read days
    earlier.  If the edge came from late news it would sit in team-weeks that carried a game-status doubt among their skill
    players.  Splits the moved rows of the positions the step currently moves into clean and doubtful team-weeks."""
    on = [p for p, v in info["pos"].items() if v["dial"] > 0]
    if not on or "report_status" not in j:
        return None
    rel = j.act.notna() & j.c_ppr.notna() & ((j.fp_ppr >= 5) | (j.c_ppr >= 5)) & (j.week >= 2) & (j.season >= FIRST)
    doubt = j.report_status.isin(["Questionable", "Doubtful", "Out"])
    others = j.assign(_d=doubt).groupby(["season", "week", "team"])._d.transform("sum") - doubt.astype(int)
    m = rel & j.pos.isin(on) & (j.es_adj != 0)
    g = (j.act - (j.fin_ppr - j.es_adj)).abs() - (j.act - j.fin_ppr).abs()
    part = lambda k: {"n": int(k.sum()), "gain": round(float(g[k].mean()), 4) if k.any() else None, "t": _t(g[k])}
    return {"pos": on, "clean": part(m & (others == 0) & ~doubt), "doubt": part(m & ((others > 0) | doubt))}

