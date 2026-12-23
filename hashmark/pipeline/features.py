"""Feature layer.

Turns raw plays into (a) league-wide *expected value* tables for every kind of
opportunity, (b) per-game aggregates for players / offences / defences / QBs,
and (c) exponentially-decayed "as of kickoff" summaries of all of them.

The single rule that makes the back-test honest: every number attached to a game
is built only from games that kicked off in an earlier week (merge_asof, strict).
"""
from __future__ import annotations

import numpy as np
import pandas as pd

SKILL = ["QB", "RB", "WR", "TE"]
DEPTHS = ["bl", "sh", "md", "dp"]            # behind LOS / 1-9 / 10-19 / 20+
LOCS = ["left", "middle", "right"]
AY_BINS = [-99, -0.5, 4.5, 9.5, 14.5, 19.5, 29.5, 99]
YL_TGT = [0, 5, 10, 20, 40, 100]
YL_RUSH = [0, 1, 2, 3, 5, 10, 20, 100]
FG_BINS = [0, 29, 39, 49, 54, 80]
XFIT_SEASONS = 2                              # expected-value tables use the first N seasons only


def tw(season, week):
    return (np.asarray(season).astype(np.int64) * 100 + np.asarray(week).astype(np.int64))


# ----------------------------------------------------------------------------- decay machinery
def decayed(df: pd.DataFrame, key: str, cols: list[str], hl: float, gap: float = 5.0, sfx: str = "") -> pd.DataFrame:
    """Inclusive exponentially-decayed sums of `cols` per `key`, clocked in games played.

    Crossing a season boundary ages everything by an extra `gap` games, which is what
    regresses last year's evidence toward the prior once the prior is mixed in.
    Returns key, season, week, _tw and one `<col><sfx>` per input column.
    """
    d = df.sort_values([key, "season", "week"]).reset_index(drop=True)
    newk = d[key] != d[key].shift()
    step = np.where(newk, 0.0, 1.0 + gap * (d.season != d.season.shift()).to_numpy())
    age = pd.Series(step).groupby(d[key].to_numpy()).cumsum().to_numpy()
    lam = 0.5 ** (1.0 / hl)
    up, down = lam ** (-age), lam ** age
    out = d[[key, "season", "week"]].copy()
    out["_tw"] = tw(d.season, d.week)
    g = d[key].to_numpy()
    for c in cols:
        x = d[c].fillna(0.0).to_numpy(dtype=float)
        out[c + sfx] = pd.Series(x * up).groupby(g).cumsum().to_numpy() * down
    return out


def asof(target: pd.DataFrame, hist: pd.DataFrame, key: str, tkey: str | None = None,
         hl: float | None = None, gap: float = 5.0) -> pd.DataFrame:
    """Attach to every target row the latest `hist` row of the same key from a strictly
    earlier week. If the history row is from an earlier season the sums are aged by `gap`."""
    tkey = tkey or key
    t = target.copy()
    t["_tw"] = tw(t.season, t.week)
    t["_ord"] = np.arange(len(t))
    h = hist.rename(columns={key: tkey, "season": "_hs", "week": "_hw"}).sort_values("_tw")
    ok = t[tkey].notna()
    m = pd.merge_asof(t[ok].sort_values("_tw"), h, on="_tw", by=tkey, allow_exact_matches=False)
    m = pd.concat([m, t[~ok]], ignore_index=True).sort_values("_ord")
    vals = [c for c in hist.columns if c not in (key, "season", "week", "_tw")]
    if hl is not None:
        f = np.where(m["_hs"].notna() & (m["_hs"] < m["season"]), (0.5 ** (1.0 / hl)) ** gap, 1.0)
        m[vals] = m[vals].to_numpy(dtype=float) * f[:, None]
    m[vals] = m[vals].fillna(0.0)
    return m.drop(columns=["_tw", "_ord", "_hs", "_hw"]).reset_index(drop=True)


def rate(num, den, prior, k):
    """Empirical-Bayes rate: decayed numerator/denominator shrunk to `prior` with strength k."""
    return (num + k * prior) / (den + k)


# ----------------------------------------------------------------------------- play classification
def classify(plays: pd.DataFrame, pos: pd.Series) -> pd.DataFrame:
    p = plays
    z = lambda c: p[c].fillna(0) if c in p else 0.0
    live = p.play_type.isin(["pass", "run"])
    p["dropback"] = (live & (z("qb_dropback") == 1)).astype(float)
    p["scr"] = (live & (z("qb_scramble") == 1)).astype(float)
    p["sk"] = (live & (z("sack") == 1)).astype(float)
    p["att"] = (live & (z("pass_attempt") == 1) & (z("sack") == 0) & (p.scr == 0)).astype(float)
    p["tgt"] = ((p.att == 1) & p.receiver_player_id.notna()).astype(float)
    p["cmp"] = ((p.tgt == 1) & (z("complete_pass") == 1)).astype(float)
    p["des"] = ((p.play_type == "run") & (p.scr == 0) & p.rusher_player_id.notna()).astype(float)
    p["play"] = (live | p.play_type.isin(["qb_kneel", "qb_spike"])).astype(float)
    p["yds"] = p.yards_gained.fillna(0.0)
    p["td_off"] = ((z("touchdown") == 1) & (p.td_team == p.posteam)).astype(float)
    p["ptd"] = ((p.cmp == 1) & (p.td_off == 1)).astype(float)
    p["rtd"] = (((p.des == 1) | (p.scr == 1)) & (p.td_off == 1)).astype(float)
    p["intc"] = ((p.att == 1) & (z("interception") == 1)).astype(float)
    p["press"] = ((p.dropback == 1) & ((z("qb_hit") == 1) | (p.sk == 1))).astype(float)
    p["rpos"] = p.receiver_player_id.map(pos).where(lambda s: s.isin(["WR", "TE", "RB"]), "WR")
    p["rpos"] = p.rpos.where(p.tgt == 1)
    ay = p.air_yards.where(p.tgt == 1)
    p["depth"] = pd.cut(ay, [-99, 0.5, 9.5, 19.5, 99], labels=DEPTHS).astype(object)
    p["aybin"] = pd.cut(ay.fillna(7), AY_BINS, labels=False)
    p["loc"] = p.pass_location.where(p.tgt == 1)
    yl = p.yardline_100.fillna(50)
    p["ez"] = ((p.tgt == 1) & (ay >= yl)).astype(float)
    p["yl_t"] = pd.cut(yl, YL_TGT, labels=False)
    p["yl_r"] = pd.cut(yl, YL_RUSH, labels=False)
    p["rqb"] = (p.rusher_player_id.map(pos) == "QB").astype(int)
    if "n_blitzers" in p:
        p["charted"] = ((p.dropback == 1) & p.n_blitzers.notna()).astype(float)
        p["blitz"] = ((p.charted == 1) & (p.n_blitzers > 0)).astype(float)
        p["pa"] = ((p.dropback == 1) & (z("is_play_action") == 1)).astype(float)
        p["screen"] = ((p.dropback == 1) & (z("is_screen_pass") == 1)).astype(float)
        p["motion"] = ((p.play == 1) & (z("is_motion") == 1)).astype(float)
        p["box_ch"] = ((p.des == 1) & p.n_defense_box.between(3, 11)).astype(float)
        p["box"] = p.n_defense_box.where(p.box_ch == 1).fillna(0.0)
        p["box8"] = ((p.box_ch == 1) & (p.n_defense_box >= 8)).astype(float)
        p["boxlt"] = ((p.box_ch == 1) & (p.n_defense_box <= 6)).astype(float)
    else:
        for c in ["charted", "blitz", "pa", "screen", "motion", "box_ch", "box", "box8", "boxlt"]:
            p[c] = 0.0
    p["epa0"] = p.epa.fillna(0.0)
    p["succ"] = p.success.fillna(0.0)
    return p


def fit_xtables(p: pd.DataFrame) -> dict:
    """League expectation of every opportunity, estimated once on the earliest seasons."""
    seasons = sorted(p.season.unique())[:XFIT_SEASONS]
    q = p[p.season.isin(seasons)]
    t = q[q.tgt == 1]
    x = {
        "rec": t.groupby(["rpos", "aybin"]).agg(x_cmp=("cmp", "mean"), x_yds=("yds", "mean")),
        "rec_td": t.groupby(["ez", "yl_t"]).ptd.mean().rename("x_td"),
        "rush": q[q.des == 1].groupby(["rqb", "yl_r"]).agg(x_ryds=("yds", "mean"), x_rtd=("rtd", "mean")),
    }
    k = q[(q.play_type == "field_goal") & q.kick_distance.notna()].copy()
    k["fgbin"] = pd.cut(k.kick_distance, FG_BINS, labels=False)
    k["made"] = (k.field_goal_result == "made").astype(float)
    x["fg"] = k.groupby("fgbin").made.mean().rename("x_fg")
    return x


def apply_xtables(p: pd.DataFrame, x: dict) -> pd.DataFrame:
    p = p.merge(x["rec"], left_on=["rpos", "aybin"], right_index=True, how="left")
    p = p.merge(x["rec_td"], left_on=["ez", "yl_t"], right_index=True, how="left")
    p = p.merge(x["rush"], left_on=["rqb", "yl_r"], right_index=True, how="left")
    for c in ["x_cmp", "x_yds", "x_td"]:
        p[c] = p[c].where(p.tgt == 1, 0.0).fillna(0.0)
    for c in ["x_ryds", "x_rtd"]:
        p[c] = p[c].where(p.des == 1, 0.0).fillna(0.0)
    return p


# ----------------------------------------------------------------------------- per-game aggregates
def _sum(df, by, spec):
    """spec: {out: (col, mask or None)}"""
    tmp = pd.DataFrame({k: (df[c] if m is None else df[c] * m) for k, (c, m) in spec.items()})
    for b in by:
        tmp[b] = df[b].to_numpy()
    return tmp.groupby(by, as_index=False).sum()


G = ["game_id", "season", "week"]


def player_games(p: pd.DataFrame, snaps: pd.DataFrame) -> pd.DataFrame:
    t = p[p.tgt == 1]
    spec = {"targets": ("tgt", None), "rec": ("cmp", None), "rec_yds": ("yds", t.cmp), "rec_td": ("ptd", None),
            "air": ("air_yards", None), "x_rec": ("x_cmp", None), "x_recyds": ("x_yds", None),
            "x_rectd": ("x_td", None), "ez_tg": ("ez", None)}
    for d in DEPTHS:
        spec[f"tg_{d}"] = ("tgt", (t.depth == d).astype(float))
        spec[f"yd_{d}"] = ("yds", ((t.depth == d) & (t.cmp == 1)).astype(float))
    for l in LOCS:
        spec[f"tg_{l}"] = ("tgt", (t["loc"] == l).astype(float))
    spec["rz_tg"] = ("tgt", (t.yardline_100 <= 20).astype(float))
    rec = _sum(t.assign(air_yards=t.air_yards.fillna(0)), G + ["posteam", "receiver_player_id"], spec)
    rec = rec.rename(columns={"receiver_player_id": "player_id", "posteam": "team"})

    r = p[p.des == 1]
    rush = _sum(r, G + ["posteam", "rusher_player_id"], {
        "carries": ("des", None), "rush_yds": ("yds", None), "rush_td": ("rtd", None),
        "x_rushyds": ("x_ryds", None), "x_rushtd": ("x_rtd", None),
        "gl_car": ("des", (r.yardline_100 <= 5).astype(float)),
        "rz_car": ("des", (r.yardline_100 <= 20).astype(float)),
        "car_box8": ("box8", None), "yds_box8": ("yds", r.box8), "car_boxlt": ("boxlt", None),
        "yds_boxlt": ("yds", r.boxlt),
    }).rename(columns={"rusher_player_id": "player_id", "posteam": "team"})

    s = p[(p.scr == 1) & p.rusher_player_id.notna()]
    scr = _sum(s, G + ["posteam", "rusher_player_id"], {
        "scrambles": ("scr", None), "scr_yds": ("yds", None), "scr_td": ("rtd", None),
    }).rename(columns={"rusher_player_id": "player_id", "posteam": "team"})

    d = p[(p.dropback == 1) & p.passer_player_id.notna()]
    qb = _sum(d, G + ["posteam", "passer_player_id"], {
        "dropbacks": ("dropback", None), "att": ("att", None), "cmp": ("cmp", None),
        "pass_yds": ("yds", d.cmp), "pass_td": ("ptd", None), "ints": ("intc", None), "sacks": ("sk", None),
        "p_xyds": ("x_yds", None), "p_xcmp": ("x_cmp", None), "p_tgt": ("tgt", None), "p_air": ("air_yards", d.tgt),
        "db_bl": ("blitz", None), "epa_bl": ("epa0", d.blitz), "db_nb": ("charted", 1 - d.blitz),
        "epa_nb": ("epa0", d.charted * (1 - d.blitz)), "pressed": ("press", None),
        "deep_att": ("tgt", (d.depth == "dp").astype(float)),
    }).rename(columns={"passer_player_id": "player_id", "posteam": "team"})
    # a passer's scrambles belong to the scrambler row; qb rows keyed by passer

    pg = rec.merge(rush, on=G + ["team", "player_id"], how="outer") \
            .merge(scr, on=G + ["team", "player_id"], how="outer") \
            .merge(qb, on=G + ["team", "player_id"], how="outer")
    sn = snaps.groupby(["game_id", "player_id"], as_index=False).agg(
        season=("season", "first"), week=("week", "first"), team=("team", "first"),
        snaps=("offense_snaps", "sum"), snap_pct=("offense_pct", "max"))
    sn = sn[sn.snaps > 0]
    pg = pg.merge(sn, on=G + ["player_id"], how="outer", suffixes=("", "_s"))
    pg["team"] = pg.team.fillna(pg.team_s)
    pg = pg.drop(columns=["team_s"])
    num = [c for c in pg.columns if c not in G + ["team", "player_id"]]
    pg[num] = pg[num].fillna(0.0)
    pg["g"] = 1.0
    return pg


def team_offense_games(p: pd.DataFrame) -> pd.DataFrame:
    spec = {"plays": ("play", None), "dropbacks": ("dropback", None), "des": ("des", None), "scr": ("scr", None),
            "sacks": ("sk", None), "att": ("att", None), "targets": ("tgt", None), "cmp": ("cmp", None),
            "rec_yds": ("yds", p.cmp), "x_recyds": ("x_yds", None), "x_rec": ("x_cmp", None),
            "rush_yds": ("yds", p.des), "x_rushyds": ("x_ryds", None), "scr_yds": ("yds", p.scr),
            "ints": ("intc", None), "off_td": ("td_off", p.play), "pass_td": ("ptd", None), "rush_td": ("rtd", None),
            "x_rectd": ("x_td", None), "x_rushtd": ("x_rtd", None),
            "proe": ("pass_oe", None), "proe_n": ("play", p.pass_oe.notna().astype(float)),
            "press": ("press", None), "charted": ("charted", None), "blitz": ("blitz", None),
            "pa": ("pa", None), "screen": ("screen", None), "motion": ("motion", None),
            "box_ch": ("box_ch", None), "box": ("box", None), "box8": ("box8", None), "boxlt": ("boxlt", None),
            "air": ("air_yards", p.tgt), "shotgun": ("shotgun", p.play), "nohuddle": ("no_huddle", p.play),
            "epa_pass": ("epa0", p.dropback), "epa_rush": ("epa0", p.des), "succ_pass": ("succ", p.dropback),
            "succ_rush": ("succ", p.des), "fum_lost": ("fumble_lost", p.play),
            "epa_bl": ("epa0", p.blitz), "epa_nb": ("epa0", p.charted * (1 - p.blitz)),
            "yds_box8": ("yds", p.box8), "yds_boxlt": ("yds", p.boxlt),
            "epa_pa": ("epa0", p.pa), "stuff": ("des", (p.yds <= 0).astype(float)),
            "expl_run": ("des", (p.yds >= 10).astype(float)),
            "expl_pass": ("cmp", (p.yds >= 20).astype(float)),
            "rz_plays": ("play", (p.yardline_100 <= 20).astype(float)),
            "rz_td": ("td_off", p.play * (p.yardline_100 <= 20))}
    for g_ in ["WR", "TE", "RB"]:
        m = (p.rpos == g_).astype(float)
        spec[f"tg_{g_}"] = ("tgt", m)
        spec[f"yd_{g_}"] = ("yds", m * p.cmp)
        spec[f"xy_{g_}"] = ("x_yds", m)
        spec[f"td_{g_}"] = ("ptd", m)
    for d in DEPTHS:
        m = (p.depth == d).astype(float)
        spec[f"tg_{d}"] = ("tgt", m)
        spec[f"yd_{d}"] = ("yds", m * p.cmp)
        spec[f"xy_{d}"] = ("x_yds", m)
    for l in LOCS:
        m = (p["loc"] == l).astype(float)
        spec[f"tg_{l}"] = ("tgt", m)
        spec[f"yd_{l}"] = ("yds", m * p.cmp)
        spec[f"xy_{l}"] = ("x_yds", m)
    q = p.assign(air_yards=p.air_yards.fillna(0), pass_oe=p.pass_oe.fillna(0) / 100.0,
                 shotgun=p.shotgun.fillna(0), no_huddle=p.no_huddle.fillna(0), fumble_lost=p.fumble_lost.fillna(0))
    o = _sum(q, G + ["posteam", "defteam"], spec).rename(columns={"posteam": "team", "defteam": "opp"})
    # carries by rusher position (QB designed vs backs) for share denominators
    des = p[p.des == 1]
    o = o.merge(_sum(des, ["game_id", "posteam"], {"des_qb": ("des", des.rqb.astype(float))})
                .rename(columns={"posteam": "team"}), on=["game_id", "team"], how="left").fillna({"des_qb": 0.0})
    fg = p[p.play_type == "field_goal"]
    k = fg.assign(fga=1.0, fgm=(fg.field_goal_result == "made").astype(float)) \
          .groupby(["game_id", "posteam"], as_index=False)[["fga", "fgm"]].sum().rename(columns={"posteam": "team"})
    o = o.merge(k, on=["game_id", "team"], how="left").fillna({"fga": 0.0, "fgm": 0.0})
    o["g"] = 1.0
    return o


def kicker_games(p: pd.DataFrame, x: dict) -> pd.DataFrame:
    fg = p[(p.play_type == "field_goal") & p.kicker_player_id.notna() & p.kick_distance.notna()].copy()
    fg["fgbin"] = pd.cut(fg.kick_distance, FG_BINS, labels=False)
    fg["x_fg"] = fg.fgbin.map(x["fg"]).fillna(0.8)
    fg["made"] = (fg.field_goal_result == "made").astype(float)
    val = np.select([fg.kick_distance >= 50, fg.kick_distance >= 40], [5.0, 4.0], 3.0)
    fg["k_pts"], fg["fga"], fg["x_pts"] = fg.made * val, 1.0, fg.x_fg * val
    fg["dist"] = fg.kick_distance
    a = fg.groupby(G + ["posteam", "kicker_player_id"], as_index=False)[["fga", "made", "x_fg", "k_pts", "x_pts", "dist"]].sum()
    xp = p[(p.play_type == "extra_point") & p.kicker_player_id.notna()]
    b = xp.assign(xpa=1.0, xpm=(xp.extra_point_result == "good").astype(float)) \
          .groupby(G + ["posteam", "kicker_player_id"], as_index=False)[["xpa", "xpm"]].sum()
    k = a.merge(b, on=G + ["posteam", "kicker_player_id"], how="outer").fillna(0.0)
    k["g"] = 1.0
    return k.rename(columns={"posteam": "team", "kicker_player_id": "player_id"})
