"""Specialist scoring roles: who gets the ball at the 1.

A generic touchdown model splits a team's rushing-touchdown budget by carries, so a tight end who takes the
direct snap on every quarterback-sneak call looks like a man with two carries a month. This module prices the
situation instead of the carry:

    expected TD = sum over situations z of  E[team plays in z]  x  share_z(player)  x  conversion_z(position)

  situations   rushes from the 1, the 2, the 3-5, the 6-10, anywhere else; targets into the end zone, other
               targets snapped inside the 10, the rest
  E[plays]     walk-forward Poisson regression on the pre-game implied team total and the team's / opponent's
               own decayed rates
  share        the player's decayed count of the team's plays in that situation while he was on the field,
               pooled with the neighbouring situations (3rd/4th-and-1 anywhere feeds the 1-yard line) and
               shrunk to a usage-based prior
  conversion   league touchdown rate of that situation for his position class, expanding window

Sneak-type plays are tagged from the play-by-play itself ("Direct snap to 88-A.Barner", or an under-centre
quarterback run up the middle with two or fewer to go); the FTN charting flag adds recall where it exists.
A player is a *designated sneaker* when his decayed sneak count is at least 1.5 and he took at least 40% of
his team's sneaks in the games he played.

Everything attached to (season, week) uses games strictly before that week plus the pre-game line. The
hyper-parameters were frozen on 2023 wk3 - 2024 wk9; the record below is scored after that.
"""
from __future__ import annotations

import math
import warnings

import numpy as np
import pandas as pd

import data as D

HP = dict(H=8.0, PHI=0.6, K=8.0, LAM=0.5, KT=16.0, HT=10.0, KAPPA=6.0, KC=30.0, FAR=0.0)
CAL_MIN = 0.01
RZ = ["Y1", "Y2", "Y35", "Y610", "Y11"]
TZ = ["EZ", "IN10", "F"]
EV = RZ + TZ + ["SY", "SN"]
OPP_COUNTS = ["R_Y1", "R_Y2", "R_Y35", "R_Y610", "R_Y11", "T_EZ", "T_IN10", "T_F", "P_Y1", "P_Y2", "P_SY"]
SNEAK_EV, SNEAK_SH = 1.5, 0.40            # designated non-QB sneaker
QB_EV, QB_SH = 3.0, 0.60                  # quarterback sneak role (starter only)
GL_SH = 0.30                              # goal-line role: shrunk share of the team's rushes from the 1
FIRST_EVAL = 202410                       # same window as the project benchmark
EXCLUDE = {(2026, 13, "00-0039793")}         # the game that prompted the study (Barner, two sneak TDs), reported both ways
ROLE_LIVE = False                         # lift a designated sneaker's rushing-TD line to the situational number
PCOLS = ["game_id", "play_id", "season", "week", "season_type", "posteam", "defteam", "desc", "down", "ydstogo",
         "yardline_100", "play_type", "rusher_player_id", "receiver_player_id", "passer_player_id", "rusher_player_name",
         "qb_dropback", "qb_scramble", "qb_kneel", "qb_spike", "sack", "touchdown", "rush_touchdown", "pass_touchdown",
         "td_team", "first_down", "yards_gained", "two_point_attempt", "shotgun", "run_location", "run_gap", "air_yards"]


def pool_weights(lam, far=1.0):
    l2 = lam * lam * far
    return {"Y1": {"Y1": 1, "Y2": lam, "SY": lam, "Y35": l2}, "Y2": {"Y2": 1, "Y1": lam, "Y35": lam, "SY": l2},
            "Y35": {"Y35": 1, "Y2": lam, "Y610": lam}, "Y610": {"Y610": 1, "Y35": lam, "Y11": l2}, "Y11": {"Y11": 1},
            "EZ": {"EZ": 1, "IN10": lam}, "IN10": {"IN10": 1, "EZ": lam}, "F": {"F": 1}}


# ----------------------------------------------------------------------------- plays
def load_plays(seasons) -> pd.DataFrame:
    out = []
    for y in seasons:
        p = pd.read_parquet(D.CACHE / f"pbp_{y}.parquet", columns=PCOLS)
        p = p[p.season_type == "REG"]
        try:
            ft = pd.read_csv(D.CACHE / f"ftn_{y}.csv", usecols=["nflverse_game_id", "nflverse_play_id", "is_qb_sneak"], low_memory=False)
            ft = ft.rename(columns={"nflverse_game_id": "game_id", "nflverse_play_id": "play_id"}).drop_duplicates(["game_id", "play_id"])
            p = p.merge(ft.assign(charted=1), on=["game_id", "play_id"], how="left")
        except Exception:
            p["is_qb_sneak"], p["charted"] = np.nan, np.nan
        out.append(p)
    p = pd.concat(out, ignore_index=True)
    p = p[p.posteam.notna() & p.play_type.isin(["run", "pass"]) & (p.two_point_attempt != 1) & (p.qb_kneel != 1) & (p.qb_spike != 1)].copy()
    p["season"], p["week"] = p.season.astype(int), p.week.astype(int)
    p["tk"] = p.season * 100 + p.week
    return p


def tag(p: pd.DataFrame, pos: pd.Series) -> pd.DataFrame:
    """Sneak-type plays and situation zones. The play-by-play rule is what the live week relies on."""
    p["rpos"] = p.rusher_player_id.map(pos)
    d = p.desc.fillna("")
    ds_name = d.str.extract(r"[Dd]irect snap to \d+-([A-Za-z\.'\- ]+?)\.\s")[0]
    rn = p.rusher_player_name.fillna("~")
    p["ds_self"] = [isinstance(a, str) and b.startswith(a) for a, b in zip(ds_name, rn)]
    kickform = d.str.contains("Punt formation|Field Goal formation", case=False)
    run = (p.play_type == "run") & p.rusher_player_id.notna()
    ftn = p.is_qb_sneak == True                                    # noqa: E712
    short, isqb, uc = p.ydstogo <= 2, p.rpos == "QB", p.shotgun == 0
    mid = (p.run_location == "middle") | (p.run_gap == "guard")
    p["rule_qb"] = run & isqb & (p.qb_scramble != 1) & short & uc & mid
    p["rule_nq"] = run & ~isqb & short & ~kickform & p.ds_self & uc
    p["sneak_qb"] = run & isqb & (p.qb_scramble != 1) & short & (ftn | (uc & mid))
    p["sneak_nq"] = run & ~isqb & short & ~kickform & (ftn | (p.ds_self & uc))
    p["sneak"] = p.sneak_qb | p.sneak_nq
    p["td"] = ((p.touchdown == 1) & (p.td_team == p.posteam)).astype(int)
    yl = p.yardline_100
    p["zone"] = np.select([yl == 1, yl == 2, yl <= 5, yl <= 10], ["Y1", "Y2", "Y35", "Y610"], "Y11")
    p["sy"] = p.down.isin([3, 4]) & (p.ydstogo == 1)
    p["is_rush"] = run
    p["is_tgt"] = (p.play_type == "pass") & p.receiver_player_id.notna() & (p.sack != 1)
    ez = p.air_yards.notna() & (p.air_yards >= yl)
    p["tclass"] = np.where(ez, "EZ", np.where(yl <= 10, "IN10", "F"))
    return p


# ----------------------------------------------------------------------------- helpers
def decay_state(df, gcols, xcols, H, PHI, shift):
    """Exponentially decayed running sums within a group (rows sorted by time inside the group):
    S_i = d_i * S_{i-1} + x_i, d_i = 0.5**(1/H) * PHI**(season gap). shift=True returns the state before the row."""
    gid = df.groupby(gcols, sort=False).ngroup().to_numpy()
    first = np.r_[True, gid[1:] != gid[:-1]]
    sgap = np.r_[0, np.diff(df.season.to_numpy())]
    logd = np.where(first, 0.0, np.log(0.5) / H + np.log(PHI) * np.clip(sgap, 0, None))
    L = pd.Series(logd).groupby(gid).cumsum().to_numpy()
    X = df[xcols].to_numpy(float) * np.exp(-L)[:, None]
    S = pd.DataFrame(X).groupby(gid).cumsum().to_numpy() * np.exp(L)[:, None]
    if shift:
        Sp = np.zeros_like(S)
        Sp[1:] = S[:-1] * np.exp(logd[1:])[:, None]
        Sp[first] = 0.0
        S = Sp
    return pd.DataFrame(S, columns=xcols, index=df.index)


def pois_fit(X, y, iters=30):
    b = np.zeros(X.shape[1])
    b[0] = np.log(max(y.mean(), 1e-6))
    for _ in range(iters):
        eta = np.clip(X @ b, -10, 6)
        mu = np.exp(eta)
        z = eta + (y - mu) / mu
        nb = np.linalg.solve(X.T @ (X * mu[:, None]) + 1e-6 * np.eye(X.shape[1]), X.T @ (mu * z))
        done = np.max(np.abs(nb - b)) < 1e-8
        b = nb
        if done:
            break
    return b


def pois_sf(k: int, lam: float) -> float:
    """P(X >= k) for X ~ Poisson(lam)."""
    if k <= 0:
        return 1.0
    if lam <= 0:
        return 0.0
    ll = math.log(lam)
    return float(min(1.0, max(0.0, 1.0 - sum(math.exp(-lam + i * ll - math.lgamma(i + 1)) for i in range(int(k))))))


# ----------------------------------------------------------------------------- team opportunity
def team_table(p, games, seasons, live_implied=None):
    r, t = p[p.is_rush], p[p.is_tgt]
    parts = [r.groupby(["game_id", "posteam", "zone"]).size().unstack(fill_value=0).add_prefix("R_"),
             t.groupby(["game_id", "posteam", "tclass"]).size().unstack(fill_value=0).add_prefix("T_"),
             p[p.yardline_100 == 1].groupby(["game_id", "posteam"]).size().rename("P_Y1"),
             p[p.yardline_100 == 2].groupby(["game_id", "posteam"]).size().rename("P_Y2"),
             p[p.sy].groupby(["game_id", "posteam"]).size().rename("P_SY")]
    cnt = pd.concat(parts, axis=1).fillna(0).reset_index().rename(columns={"posteam": "team"})
    g = games[(games.season >= seasons[0]) & (games.game_type == "REG")]
    rows = []
    for side, opp, sgn in (("home", "away", 1), ("away", "home", -1)):
        rows.append(pd.DataFrame({"game_id": g.game_id, "season": g.season, "week": g.week, "team": g[f"{side}_team"], "opp": g[f"{opp}_team"],
                                  "implied": g.total_line / 2 + sgn * g.spread_line / 2, "done": g.home_score.notna()}))
    tg = pd.concat(rows, ignore_index=True)
    tg["tk"] = tg.season * 100 + tg.week
    tg = tg.merge(cnt, on=["game_id", "team"], how="left")
    for c in OPP_COUNTS:
        if c not in tg:
            tg[c] = np.nan
    tg.loc[tg.done, OPP_COUNTS] = tg.loc[tg.done, OPP_COUNTS].fillna(0)
    if live_implied is not None:
        tg = tg.merge(live_implied.rename("imp2"), left_on=["season", "week", "team"], right_index=True, how="left")
        tg["implied"] = np.where(tg.done, tg.implied, tg.imp2.fillna(tg.implied))
        tg = tg.drop(columns="imp2")
    tg["implied"] = tg.implied.fillna(22.0)
    return tg.sort_values(["tk", "game_id", "team"]).reset_index(drop=True)


def opportunity(tg, hp):
    """Walk-forward Poisson GLM per count: log E[N] = b0 + b1 log(implied/22) + b2 log(own rate ratio) + b3 log(opp-allowed ratio)."""
    tg = tg.copy()
    tg["g"] = tg.done.astype(float)
    X0 = tg[OPP_COUNTS].fillna(0.0) * tg.g.to_numpy()[:, None]
    tg[[c + "_x" for c in OPP_COUNTS]] = X0.to_numpy()
    xc = [c + "_x" for c in OPP_COUNTS] + ["g"]
    a = tg.sort_values(["team", "tk"])
    so = decay_state(a, ["team"], xc, hp["HT"], 0.7, True)
    so.columns = ["o_" + c for c in xc]
    b = tg.sort_values(["opp", "tk"])
    sd = decay_state(b, ["opp"], xc, hp["HT"], 0.7, True)
    sd.columns = ["d_" + c for c in xc]
    tg = tg.join(so).join(sd)
    wk = tg[tg.done].groupby("tk")[OPP_COUNTS].agg(["sum", "count"])
    tks = np.sort(tg.tk.unique())
    coefs = {}
    for c in OPP_COUNTS:
        s = wk[(c, "sum")].reindex(tks).fillna(0).cumsum().shift(1).fillna(0)
        n = wk[(c, "count")].reindex(tks).fillna(0).cumsum().shift(1).fillna(0)
        mu = ((s + 1e-9) / n.replace(0, np.nan)).bfill()
        m = tg.tk.map(mu).to_numpy()
        tg["mu_" + c] = m
        tg["xo_" + c] = np.log(((tg["o_" + c + "_x"] + hp["KAPPA"] * m) / (tg.o_g + hp["KAPPA"])) / m)
        tg["xd_" + c] = np.log(((tg["d_" + c + "_x"] + hp["KAPPA"] * m) / (tg.d_g + hp["KAPPA"])) / m)
    tg["xi"] = np.log(tg.implied.clip(8, 40) / 22.0)
    for c in OPP_COUNTS:
        tg["E_" + c] = tg["mu_" + c] * np.exp(1.0 * tg.xi)
    done, tkv = tg.done.to_numpy(), tg.tk.to_numpy()
    first_fit = (int(tks.min()) // 100 + 1) * 100 + 1
    for tk in tks:
        if tk < first_fit:
            continue
        tr = done & (tkv < tk) & (tkv >= (int(tks.min()) // 100) * 100 + 3)
        te = tkv == tk
        if tr.sum() < 300 or te.sum() == 0:
            continue
        for c in OPP_COUNTS:
            X = np.c_[np.ones(len(tg)), tg.xi, tg["xo_" + c], tg["xd_" + c]]
            bcf = pois_fit(X[tr], tg.loc[tr, c].to_numpy(float))
            tg.loc[te, "E_" + c] = np.exp(X[te] @ bcf)
            coefs[(int(tk), c)] = bcf
    return tg, coefs


# ----------------------------------------------------------------------------- player evidence
def player_games(p, pos, seasons):
    r, t = p[p.is_rush], p[p.is_tgt]
    kr = ["game_id", "season", "week", "tk", "posteam", "rusher_player_id"]
    a = r.groupby(kr + ["zone"]).size().unstack(fill_value=0).add_prefix("n_")
    a["n_SY"] = r[r.sy & (r.yardline_100 > 2)].groupby(kr).size()
    a["n_SN"] = r[r.sneak].groupby(kr).size()
    a["a_rtd"] = r[r.rush_touchdown == 1].groupby(kr).size()
    a["a_sntd"] = r[r.sneak & (r.td == 1)].groupby(kr).size()
    a["a_snyd"] = r[r.sneak].groupby(kr).yards_gained.sum()
    a = a.fillna(0).reset_index().rename(columns={"rusher_player_id": "player_id", "posteam": "team"})
    kt = ["game_id", "season", "week", "tk", "posteam", "receiver_player_id"]
    b = t.groupby(kt + ["tclass"]).size().unstack(fill_value=0).add_prefix("n_")
    b["a_ctd"] = t[t.pass_touchdown == 1].groupby(kt).size()
    b = b.fillna(0).reset_index().rename(columns={"receiver_player_id": "player_id", "posteam": "team"})
    pl = pd.read_csv(D.CACHE / "players.csv", usecols=["gsis_id", "pfr_id"], low_memory=False).dropna().drop_duplicates("pfr_id").set_index("pfr_id").gsis_id
    sn = pd.concat([pd.read_csv(D.CACHE / f"snaps_{y}.csv") for y in seasons], ignore_index=True)
    sn = sn[(sn.game_type == "REG") & (sn.offense_snaps > 0)]
    sn["player_id"] = sn.pfr_player_id.map(pl)
    sn = sn.dropna(subset=["player_id"])[["game_id", "season", "week", "team", "player_id"]]
    sn["tk"] = sn.season * 100 + sn.week
    key = ["game_id", "season", "week", "tk", "team", "player_id"]
    pg = pd.concat([a[key], b[key], sn[key]]).drop_duplicates(["game_id", "team", "player_id"])
    pg = pg.merge(a, on=key, how="left").merge(b, on=key, how="left").fillna(0)
    T = pd.concat([r.groupby(["game_id", "posteam", "zone"]).size().unstack(fill_value=0).add_prefix("N_"),
                   r[r.sy & (r.yardline_100 > 2)].groupby(["game_id", "posteam"]).size().rename("N_SY"),
                   r[r.sneak].groupby(["game_id", "posteam"]).size().rename("N_SN"),
                   t.groupby(["game_id", "posteam", "tclass"]).size().unstack(fill_value=0).add_prefix("N_")], axis=1).fillna(0).reset_index().rename(columns={"posteam": "team"})
    pg = pg.merge(T, on=["game_id", "team"], how="left").fillna(0)
    for c in ["n_" + z for z in EV] + ["N_" + z for z in EV]:
        if c not in pg:
            pg[c] = 0.0
    pg["pos"] = pg.player_id.map(pos)
    return pg.sort_values(["player_id", "team", "tk"]).reset_index(drop=True)


def attach_state(f, pg, hp):
    """Decayed evidence available before each frame row (player, team, season, week)."""
    xc = ["n_" + z for z in EV] + ["N_" + z for z in EV] + ["gp"]
    pg = pg.assign(gp=1.0)
    st = decay_state(pg, ["player_id", "team"], xc, hp["H"], hp["PHI"], False)
    st.columns = ["s" + c for c in xc]
    st = pd.concat([pg[["player_id", "team", "tk", "season"]].rename(columns={"season": "s_season"}), st], axis=1).sort_values("tk")
    f = f.sort_values("tk")
    m = pd.merge_asof(f[["season", "week", "tk", "player_id", "team"]], st, on="tk", by=["player_id", "team"], allow_exact_matches=False)
    gap = (m.season - m.s_season).clip(0).fillna(0)
    sc = ["s" + c for c in xc]
    m[sc] = m[sc].fillna(0).to_numpy() * (hp["PHI"] ** gap).to_numpy()[:, None]
    return f.merge(m[["season", "week", "player_id"] + sc], on=["season", "week", "player_id"], how="left")


def season_sneaks(rows, pg):
    """Sneaks the player took earlier in the same season (strictly before each row's week)."""
    a = pg.groupby(["player_id", "season", "tk"], as_index=False).n_SN.sum().sort_values("tk")
    a["cum"] = a.groupby(["player_id", "season"]).n_SN.cumsum()
    a = a.rename(columns={"season": "a_season"})[["player_id", "tk", "a_season", "cum"]]
    r = rows[["player_id", "season", "tk"]].copy()
    r["_o"] = np.arange(len(r))
    r["player_id"], a["player_id"] = r.player_id.astype(object), a.player_id.astype(object)
    m = pd.merge_asof(r.sort_values("tk"), a, on="tk", by="player_id", allow_exact_matches=False).sort_values("_o")
    return np.where(m.a_season.to_numpy() == m.season.to_numpy(), m.cum.fillna(0).to_numpy(), 0.0)


def expanding_by(df, tkcol, gcols, num, den, k0, prior):
    a = df.groupby(gcols + [tkcol])[[num, den]].sum().reset_index().sort_values(tkcol)
    a["cn"] = a.groupby(gcols)[num].cumsum() - a[num]
    a["cd"] = a.groupby(gcols)[den].cumsum() - a[den]
    a["ratio"] = (a.cn + k0 * prior) / (a.cd + k0)
    a["ratio_inc"] = (a.cn + a[num] + k0 * prior) / (a.cd + a[den] + k0)
    return a[gcols + [tkcol, "ratio", "ratio_inc"]]


def conv_table(p, pos, hp, tks):
    """Expanding league TD rate per rush zone x position class and per target class x position (strictly earlier weeks)."""
    r = p[p.is_rush].copy()
    r["cls"] = np.where(r.rpos == "QB", "QB", np.where(r.rpos.isin(["RB", "FB"]), "RB", "OT"))
    r["y"] = (r.rush_touchdown == 1).astype(float)
    t = p[p.is_tgt].copy()
    tp = t.receiver_player_id.map(pos)
    t["cls"] = np.where(tp.isin(["RB", "FB"]), "RB", np.where(tp == "TE", "TE", "WR"))
    t["y"] = (t.pass_touchdown == 1).astype(float)
    out = {}
    for d, zc, kind in ((r, "zone", "R"), (t, "tclass", "T")):
        zt = d.groupby([zc, "tk"]).y.agg(["sum", "count"]).reset_index()
        ct = d.groupby([zc, "cls", "tk"]).y.agg(["sum", "count"]).reset_index()
        for z in d[zc].unique():
            a = zt[zt[zc] == z].set_index("tk").reindex(tks).fillna(0)
            zs, zn = a["sum"].cumsum().shift(1).fillna(0), a["count"].cumsum().shift(1).fillna(0)
            zr = (zs + 1e-9) / zn.replace(0, np.nan)
            for c in d.cls.unique():
                b = ct[(ct[zc] == z) & (ct.cls == c)].set_index("tk").reindex(tks).fillna(0)
                cs_, cn = b["sum"].cumsum().shift(1).fillna(0), b["count"].cumsum().shift(1).fillna(0)
                out[(kind, z, c)] = (cs_ + hp["KC"] * zr) / (cn + hp["KC"])
    return out


# ----------------------------------------------------------------------------- the model
def build(frame: pd.DataFrame, cs: int, hp=HP) -> dict:
    """frame: the joined projection frame (one row per player-week, model + consensus + actual). Not modified."""
    seasons = list(range(D.FIRST_SEASON, cs + 1))
    players = pd.read_csv(D.CACHE / "players.csv", usecols=["gsis_id", "display_name", "position"], low_memory=False).drop_duplicates("gsis_id")
    pos, nm = players.set_index("gsis_id").position, players.set_index("gsis_id").display_name
    p = tag(load_plays(seasons), pos)
    keep = ["season", "week", "game_id", "team", "opp", "player_id", "pos", "full_name", "p_play", "is_qb1", "implied", "cshare", "tshare",
            "rush_td", "rec_td", "c_rushtd", "c_rectd", "c_ppr", "fp_ppr", "fin_ppr", "bw", "act", "report_status"]
    f = frame[[c for c in keep if c in frame.columns]].copy()
    f["tk"] = f.season * 100 + f.week
    games = pd.read_csv(D.CACHE / "games.csv")
    tg, coefs = opportunity(team_table(p, games, seasons, f.groupby(["season", "week", "team"]).implied.first()), hp)
    pg = player_games(p, pos, seasons)
    f = attach_state(f, pg, hp)
    act_cols = ["n_" + z for z in EV] + ["N_" + z for z in EV] + ["a_rtd", "a_ctd", "a_sntd", "a_snyd"]
    f = f.merge(pg[["game_id", "player_id"] + act_cols].rename(columns={c: "g_" + c for c in act_cols}), on=["game_id", "player_id"], how="left")
    f["onfield"] = f["g_n_Y1"].notna()
    f[["g_" + c for c in act_cols]] = f[["g_" + c for c in act_cols]].fillna(0)
    f = f.merge(tg[["season", "week", "team"] + ["E_" + c for c in OPP_COUNTS]], on=["season", "week", "team"], how="left")
    tks = np.sort(np.unique(np.r_[p.tk.unique(), f.tk.unique()]))
    cv = conv_table(p, pos, hp, tks)
    W = pool_weights(hp["LAM"], hp.get("FAR", 1.0))
    pcls_r = np.where(f.pos == "QB", "QB", np.where(f.pos == "RB", "RB", "OT"))
    pcls_t = np.where(f.pos == "RB", "RB", np.where(f.pos == "TE", "TE", "WR"))
    f["o_rtd"], f["o_ctd"] = 0.0, 0.0
    hist = f[f.onfield & f.act.notna()]
    for kind, zones, base, K in (("R", RZ, "cshare", hp["K"]), ("T", TZ, "tshare", hp["KT"])):
        for z in zones:
            h = hist.assign(num=hist["g_n_" + z], den=hist[base] * hist["g_N_" + z])
            rho = expanding_by(h, "tk", ["pos"], "num", "den", 5.0, 1.0).rename(columns={"ratio": "rho"})
            allt = pd.MultiIndex.from_product([f.pos.unique(), tks], names=["pos", "tk"]).to_frame(index=False)
            rho = allt.merge(rho, on=["pos", "tk"], how="left").sort_values("tk")
            rho["rho"] = rho.rho.fillna(rho.groupby("pos").ratio_inc.ffill()).fillna(1.0)
            f = f.merge(rho[["pos", "tk", "rho"]], on=["pos", "tk"], how="left")
            pri = (f.rho * f[base]).clip(0, 0.95)
            num = sum(w * f["sn_" + e] for e, w in W[z].items())
            den = sum(w * f["sN_" + e] for e, w in W[z].items())
            sh = (num + K * pri) / (den + K)
            tot = (f.p_play * sh).groupby([f.season, f.week, f.team]).transform("sum")
            sh = sh * (1.0 / tot.replace(0, np.nan)).clip(0.6, 1.6).fillna(1.0) * 0.98
            cls = pcls_r if kind == "R" else pcls_t
            rate = np.full(len(f), np.nan)
            for c in np.unique(cls):
                mm = cls == c
                rate[mm] = f.tk[mm].map(cv[(kind, z, c)]).to_numpy()
            f[f"sh_{z}"], f[f"cv_{z}"] = sh, rate
            f[f"x_{z}"] = f[f"E_{kind}_{z}"] * sh * rate
            f["o_rtd" if kind == "R" else "o_ctd"] += f[f"x_{z}"].fillna(0)
            f = f.drop(columns="rho")
    # walk-forward power calibration xTD = exp(a) * raw**b: undoes the compression shrinkage puts on the heaviest roles
    h = f[f.onfield & f.act.notna()]
    ht = h.tk.to_numpy()
    cal = {}
    for raw, a, zs in (("o_rtd", "g_a_rtd", RZ), ("o_ctd", "g_a_ctd", TZ)):
        x = np.log(h[raw].clip(lower=CAL_MIN).to_numpy())
        y = h[a].to_numpy(float)
        big = h[raw].to_numpy() >= CAL_MIN
        ca, cb, ftk = np.zeros(len(f)), np.ones(len(f)), f.tk.to_numpy()
        for t in tks:
            m = ftk == t
            if not m.any():
                continue
            tr = (ht < t) & big
            if tr.sum() < 3000:
                continue
            b = pois_fit(np.c_[np.ones(tr.sum()), x[tr]], y[tr])
            ca[m], cb[m] = b[0], b[1]
            cal[raw] = (float(b[0]), float(b[1]))
        r0 = f[raw].to_numpy()
        new = np.exp(ca) * np.maximum(r0, CAL_MIN) ** cb * np.minimum(r0 / CAL_MIN, 1.0)
        k = np.where(r0 > 0, new / np.where(r0 > 0, r0, 1), 1.0)
        f[raw] = r0 * k
        for z in zs:
            f["x_" + z] = f["x_" + z] * k
    f["o_gl"] = f.x_Y1 + f.x_Y2
    f["sneak_ev"] = f.sn_SN
    f["sneak_sh"] = (f.sn_SN / f.sN_SN.replace(0, np.nan)).fillna(0)
    f["ss_sn"] = season_sneaks(f, pg)
    f["role_sneak"] = (f.pos != "QB") & (f.sneak_ev >= SNEAK_EV) & (f.sneak_sh >= SNEAK_SH) & (f.ss_sn >= 1)
    f["role_qb"] = (f.pos == "QB") & (f.is_qb1 == 1) & (f.sneak_ev >= QB_EV) & (f.sneak_sh >= QB_SH)
    # a QB who is NOT the projected starter but is the team's sneaker (Winston, NYG 2026): the projections give him nothing
    # only sneaks taken while NOT the starter count, so a starter who sits a week (injury, rest) is not mistaken for one
    isb = ((f.pos == "QB") & (f.is_qb1 == 0)).astype(float)
    o = f.sort_values("tk", kind="stable").index
    key = [f.player_id.loc[o], f.season.loc[o]]
    for c, src in (("bk_sn", f.g_n_SN), ("bk_N", f.g_N_SN)):     # this season, strictly before this game, games as a non-starter only
        v = isb * src
        f[c] = v.loc[o].groupby(key).cumsum().reindex(f.index) - v
    f["role_bqb"] = (f.pos == "QB") & (f.is_qb1 == 0) & (f.bk_sn >= 2) & (f.bk_sn >= SNEAK_SH * f.bk_N)
    f["role_gl"] = f.sh_Y1 >= GL_SH
    # rushing-TD content of the published number (approximate) and the lift for a designated sneaker
    bw = f.bw.fillna(0.55) if "bw" in f else 0.55
    f["ref_rtd"] = np.where(f.c_rushtd.notna(), f.c_rushtd.fillna(0) + bw * (f.rush_td - f.c_rushtd.fillna(0)), f.rush_td)
    f["role_adj"] = np.where(f.role_sneak, 6.0 * (f.o_rtd - f.ref_rtd).clip(lower=0), 0.0)
    return dict(f=f, p=p, tg=tg, pg=pg, coefs=coefs, pos=pos, nm=nm, cal=cal, hp=hp)


# ----------------------------------------------------------------------------- record
def _persist(s: pd.DataFrame, pos: pd.Series, n: int = 5) -> dict:
    """P(a player takes the team's next sneak | he took k of its last n), over every team's sneak sequence."""
    s = s.sort_values(["season", "week", "game_id", "play_id"])
    rows = []
    for _, d in s.groupby("posteam", sort=False):
        w = d.rusher_player_id.tolist()
        for i in range(n, len(d)):
            last = w[i - n:i]
            for x in set(last):
                rows.append((x, last.count(x), int(w[i] == x)))
    r = pd.DataFrame(rows, columns=["pid", "k", "took"])
    r["qb"] = r.pid.map(pos) == "QB"
    out = {}
    for lab, d in (("nonqb", r[~r.qb]), ("qb", r[r.qb])):
        g = d.groupby("k").took.agg(["size", "mean"])
        out[lab] = [{"k": int(k), "n": int(v["size"]), "p": round(float(v["mean"]), 3)} for k, v in g.iterrows()]
    return out


def census(B: dict) -> dict:
    p, pos = B["p"], B["pos"]
    s = p[p.sneak]
    by = s.groupby(["season", "sneak_qb"]).size().unstack(fill_value=0)
    seasons = [{"season": int(y), "qb": int(r.get(True, 0)), "other": int(r.get(False, 0)),
                "weeks": int(p[p.season == y].week.max())} for y, r in by.iterrows()]
    y1 = p[p.is_rush & (p.yardline_100 == 1) & (p.qb_scramble != 1)]
    def rate(d):
        return {"n": int(len(d)), "td": round(float(d.td.mean()), 3) if len(d) else None}
    ch = p[(p.charted == 1) & (p.ydstogo <= 2) & p.is_rush & (p.qb_scramble != 1)]
    full = ch.groupby(["season", "week"]).is_qb_sneak.transform(lambda v: (v == True).any())   # noqa: E712  weeks the charters finished
    ch = ch[full]
    ftn, rule = ch.is_qb_sneak == True, ch.rule_qb | ch.rule_nq                                 # noqa: E712
    nq = (ch.rusher_player_id.map(pos) != "QB").to_numpy()
    return {"n": int(len(s)), "qb": int(s.sneak_qb.sum()), "other": int(s.sneak_nq.sum()), "seasons": seasons,
            "from1": {"qb_sneak": rate(y1[y1.sneak_qb]), "other_sneak": rate(y1[y1.sneak_nq]), "run": rate(y1[~y1.sneak])},
            "rule": {"n": int(rule.sum()), "precision": round(float((ftn & rule).sum() / max(rule.sum(), 1)), 3),
                     "recall": round(float((ftn & rule).sum() / max(ftn.sum(), 1)), 3)},
            "rule_nq": {"n": int((rule & nq).sum()), "ftn": int((ftn & nq).sum()), "both": int((ftn & rule & nq).sum()),
                        "precision": round(float((ftn & rule & nq).sum() / max((rule & nq).sum(), 1)), 3),
                        "recall": round(float((ftn & rule & nq).sum() / max((ftn & nq).sum(), 1)), 3)},
            "persist": _persist(s, pos)}


def record(B: dict, truth: pd.DataFrame) -> dict:
    """What the roles were worth, on rows with a stat line, each row priced from earlier games only."""
    f = B["f"]
    t = truth[["player_id", "season", "week", "rushing_tds", "receiving_tds"]].drop_duplicates(["player_id", "season", "week"])
    ev = f[f.act.notna() & (f.tk >= FIRST_EVAL)].merge(t, on=["player_id", "season", "week"], how="left")
    ev["a_rtd"] = ev.rushing_tds.fillna(ev.g_a_rtd)
    # backup-QB sneakers are not projected, so a game without a stat line is still a game: count every finished game he
    # was not ruled out of, with no stat line = 0 TD (conservative: a game he was inactive for also counts as a miss)
    done = int(f[f.act.notna()].tk.max())
    bq = f[f.role_bqb & (f.tk >= FIRST_EVAL) & (f.tk <= done) & ~f.report_status.isin(["Out", "Doubtful"])].merge(t, on=["player_id", "season", "week"], how="left")
    bq["a_rtd"] = bq.rushing_tds.fillna(bq.g_a_rtd).fillna(0)
    bq["c_rushtd"], bq["rush_td"] = bq.c_rushtd.fillna(0), bq.rush_td.fillna(0)
    bq["g_n_SN"], bq["g_a_sntd"], bq["g_a_snyd"] = bq.g_n_SN.fillna(0), bq.g_a_sntd.fillna(0), bq.g_a_snyd.fillna(0)
    out = {}
    for key, m in (("sneak", ev.role_sneak), ("qb", ev.role_qb), ("gl_rb", ev.role_gl & (ev.pos == "RB")), ("bqb", None)):
        d = bq if key == "bqb" else ev[m & ev.c_rushtd.notna()]
        if not len(d):
            out[key] = None
            continue
        k = int(d.a_rtd.sum())
        exp = {"ours": float(d.o_rtd.sum()), "model": float(d.rush_td.sum()), "cons": float(d.c_rushtd.sum())}
        pts = 6 * d.g_a_sntd + 0.1 * d.g_a_snyd
        row = {"n": int(len(d)), "players": int(d.player_id.nunique()), "td": k,
               "exp": {s: round(v, 2) for s, v in exp.items()},
               "p": {s: float(f"{pois_sf(k, v) if k >= v else 1 - pois_sf(k + 1, v):.2g}") for s, v in exp.items()},
               "per_game": round(k / len(d), 3), "p0": round(float((d.a_rtd == 0).mean()), 3), "p1": round(float((d.a_rtd == 1).mean()), 3),
               "p2": round(float((d.a_rtd >= 2).mean()), 3), "any": round(float((d.a_rtd >= 1).mean()), 3), "td_games": int((d.a_rtd >= 1).sum()),
               "sneaks_pg": round(float(d.g_n_SN.mean()), 2),
               "pts_pg": round(float(pts.mean()), 2), "by_season": {}}
        for y, g in d.groupby("season"):
            row["by_season"][int(y)] = {"n": int(len(g)), "td": int(g.a_rtd.sum()), "ours": round(float(g.o_rtd.sum()), 2),
                                        "model": round(float(g.rush_td.sum()), 2), "cons": round(float(g.c_rushtd.sum()), 2)}
        x = d[~d.set_index(["season", "week", "player_id"]).index.isin(EXCLUDE)]
        if len(x) < len(d):                                         # without the game that prompted the study
            kx = int(x.a_rtd.sum())
            ex_ = {"ours": float(x.o_rtd.sum()), "model": float(x.rush_td.sum()), "cons": float(x.c_rushtd.sum())}
            row["ex"] = {"n": int(len(x)), "td": kx, "td_games": int((x.a_rtd >= 1).sum()), "exp": {s_: round(v, 2) for s_, v in ex_.items()},
                         "p": {s_: float(f"{pois_sf(kx, v) if kx >= v else 1 - pois_sf(kx + 1, v):.2g}") for s_, v in ex_.items()}}
        if key == "bqb":
            row["names"] = [{"season": int(y), "name": n_, "team": tm, "g": int(len(g)), "sneaks": int(g.g_n_SN.sum()), "td": int(g.a_rtd.sum())}
                            for (y, n_, tm), g in d.groupby(["season", "full_name", "team"])]
        if key == "sneak":                                         # does the lift make the published number better for these rows?
            b = d[d.fin_ppr.notna()]
            new = b.fin_ppr + b.role_adj
            row["lift"] = {"n": int(len(b)), "moved": int((b.role_adj > 0.005).sum()), "avg": round(float(b.role_adj.mean()), 3),
                           "bias_before": round(float((b.act - b.fin_ppr).mean()), 3), "bias_after": round(float((b.act - new).mean()), 3),
                           "mae_before": round(float((b.act - b.fin_ppr).abs().mean()), 3), "mae_after": round(float((b.act - new).abs().mean()), 3)}
            row["names"] = [{"season": int(y), "name": n_, "team": tm, "g": int(len(g)), "sneaks": int(g.g_n_SN.sum()),
                             "td": int(g.a_rtd.sum()), "ours": round(float(g.o_rtd.sum()), 2), "cons": round(float(g.c_rushtd.sum()), 2)}
                            for (y, n_, tm), g in d.groupby(["season", "full_name", "team"])]
        out[key] = row
    return out


def live(B: dict, cs: int, week: int) -> list:
    """Everyone with a situational role this week, ranked by how far the situational number sits above the existing ones."""
    f, pg, hp = B["f"], B["pg"], B["hp"]
    L = f[(f.season == cs) & (f.week == week)].copy()
    if not len(L):
        return []
    L["in_frame"] = True
    lastg = pg[pg.season == cs].sort_values("tk").drop_duplicates("player_id", keep="last")
    ex = lastg[~lastg.player_id.isin(L.player_id) & lastg.team.isin(L.team.unique()) & ~lastg.pos.isin(["QB", "RB", "WR", "TE"])][["player_id", "team"]]
    ex = ex.assign(season=cs, week=week, tk=cs * 100 + week)
    if len(ex):                                                    # specialists outside the projection universe (fullbacks, linemen)
        ex = attach_state(ex, pg, hp)
        ex["sneak_ev"] = ex.sn_SN
        ex["sneak_sh"] = (ex.sn_SN / ex.sN_SN.replace(0, np.nan)).fillna(0)
        ex = ex[(ex.sneak_ev >= 1.0) | (ex.sn_Y1 >= 1.0)].copy()
    if len(ex):
        W = pool_weights(hp["LAM"], hp["FAR"])
        ex = ex.join(L.groupby("team")[["opp", "implied", "E_R_Y1", "E_R_Y2"]].first(), on="team")
        for z in ("Y1", "Y2"):
            ex["sh_" + z] = sum(w * ex["sn_" + e] for e, w in W[z].items()) / (sum(w * ex["sN_" + e] for e, w in W[z].items()) + hp["K"])
        cvr = L[L.pos == "RB"].iloc[0]
        ex["o_rtd"] = ex.E_R_Y1 * ex.sh_Y1 * cvr.cv_Y1 + ex.E_R_Y2 * ex.sh_Y2 * cvr.cv_Y2
        ex["full_name"], ex["pos"] = ex.player_id.map(B["nm"]), ex.player_id.map(B["pos"])
        ex["role_sneak"] = (ex.sneak_ev >= SNEAK_EV) & (ex.sneak_sh >= SNEAK_SH) & (season_sneaks(ex, pg) >= 1)
        ex["role_qb"], ex["role_bqb"], ex["role_gl"], ex["in_frame"], ex["p_play"] = False, False, ex.sh_Y1 >= GL_SH, False, np.nan
        L = pd.concat([L, ex], ignore_index=True)
    keep = L[((L.p_play.fillna(1) > 0.5) & (L.role_sneak | L.role_qb | L.role_gl | ((L.sneak_sh >= 0.25) & (L.sneak_ev >= 1.0))))
             | (L.role_bqb & ~L.report_status.isin(["Out", "Doubtful"]))].copy()
    keep["role"] = np.where(keep.role_sneak, "sneak", np.where(keep.role_bqb, "bqb", np.where(keep.role_qb, "qb", np.where(keep.role_gl, "gl", "part"))))
    keep["gap"] = keep.o_rtd - keep[["c_rushtd", "rush_td"]].max(axis=1).fillna(0)
    out = []
    order = {"sneak": 0, "bqb": 1, "qb": 2, "gl": 3, "part": 4}
    keep["o"] = keep.role.map(order)
    for r in keep.sort_values(["o", "gap"], ascending=[True, False]).itertuples():
        lam = float(r.o_rtd)
        nz = lambda v: None if pd.isna(v) else round(float(v), 3)   # noqa: E731
        out.append({"id": r.player_id, "name": r.full_name, "pos": r.pos, "team": r.team, "opp": r.opp, "role": r.role,
                    "in": bool(r.in_frame), "ours": round(lam, 3), "model": nz(getattr(r, "rush_td", np.nan)), "cons": nz(getattr(r, "c_rushtd", np.nan)),
                    "p1": round(1 - math.exp(-lam), 3), "p2": round(1 - math.exp(-lam) * (1 + lam), 4),
                    "sn": round(float(r.sneak_ev), 1), "sn_sh": round(float(r.sneak_sh), 3), "sh1": round(float(r.sh_Y1), 3), "sh2": round(float(r.sh_Y2), 3),
                    "e1": nz(r.E_R_Y1), "implied": nz(r.implied), "pp": None if r.role == "bqb" else nz(r.p_play), "status": None if pd.isna(getattr(r, "report_status", np.nan)) else r.report_status, "adj": round(float(getattr(r, "role_adj", 0) or 0), 2) if r.in_frame else 0.0})
    return out


def study(frame: pd.DataFrame, truth: pd.DataFrame, cs: int, week: int) -> tuple[dict, pd.DataFrame]:
    """-> (JSON block for the site, per-row frame keyed by season/week/player_id with role columns)."""
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        B = build(frame, cs)
        info = {"census": census(B), "record": record(B, truth), "live": live(B, cs, week), "applied": bool(ROLE_LIVE),
                "rule": {"ev": SNEAK_EV, "share": SNEAK_SH, "qb_ev": QB_EV, "qb_share": QB_SH, "gl_share": GL_SH},
                "cal": {k: [round(v[0], 3), round(v[1], 3)] for k, v in B["cal"].items()}, "window": [FIRST_EVAL, int(B["f"][B["f"].act.notna()].tk.max())]}
    cols = ["season", "week", "player_id", "o_rtd", "o_ctd", "o_gl", "sneak_ev", "sneak_sh", "sh_Y1", "sh_Y2", "role_sneak", "role_qb", "role_bqb", "role_gl", "ref_rtd", "role_adj", "g_n_SN", "g_a_sntd"]
    return info, B["f"][cols].copy()
