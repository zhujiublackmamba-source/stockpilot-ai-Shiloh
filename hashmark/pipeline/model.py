"""HASHMARK engine - the projection model.

Layer 1  Market anchor      Vegas spread/total -> implied points (the best public prior).
Layer 2  Team volume/eff    Small OLS models turn decayed team, QB and opponent-adjusted
                            defence rates + the market into play volume and efficiency.
Layer 3  Opportunity        Player target / carry shares (two decay speeds + snap trend),
                            re-allocated around absences by position group, with the
                            defence's positional funnel applied to volume.
Layer 4  Expected value     Every target/carry is priced by league xTables (air-yards,
                            field position); a player's over/under-performance of that
                            price is an empirical-Bayes skill term.
Layer 5  Matchup tilt       Defence yards-over-expected by receiver position, depth of
                            target and side of field, dotted with the player's own usage
                            profile. Tilts are relative: they move yards between team-mates.
Layer 6  Reconciliation     Player stat lines are scaled so they add up to Layer 2's team
                            totals - bottom-up shape, top-down level.
Layer 7  Simulation         (sim.py) correlated Monte Carlo for floor / ceiling / win odds.
"""
from __future__ import annotations

from dataclasses import dataclass, field, asdict

import warnings

import numpy as np
import pandas as pd

import data as D
import features as F
from features import rate, decayed, asof, DEPTHS, LOCS

POSG = ["WR", "TE", "RB"]
warnings.filterwarnings("ignore", category=pd.errors.PerformanceWarning)


@dataclass
class Params:
    hl_team: float = 9.0        # half-life (games) of team offence / defence form
    hl_qb: float = 10.0
    hl_short: float = 2.5       # fast player usage clock
    hl_long: float = 9.0        # slow player usage clock
    hl_skill: float = 22.0      # efficiency-over-expected is slow to learn
    hl_cell: float = 12.0       # defence matchup cells
    gap: float = 5.0            # games of extra ageing at a season boundary
    k_qb: float = 140.0         # dropbacks of team prior mixed into a QB's own rates
    k_def: float = 4.0          # games of "league average" mixed into defence ratios
    k_cell: float = 3.0
    k_ypt: float = 110.0        # targets of prior on a receiver's yards-over-expected
    k_cr: float = 90.0
    k_tdr: float = 220.0
    k_ypc: float = 170.0
    grp_lambda: float = 0.5     # weight of team's historical position-group target mix
    funnel_mu: float = 0.5      # how much of the defence's positional funnel reaches volume
    scale_lo: float = 0.65
    scale_hi: float = 1.6
    tilt_cap: float = 0.18      # max |log| matchup tilt
    p_q: float = 0.78           # P(plays | Questionable)
    p_d: float = 0.12           # P(plays | Doubtful)
    stale_out: float = 0.45     # P(plays) when last week's report said Out and no new report exists
    qb_full: float = 0.97       # starters do not always finish the game (injury, blow-out, benching)


# ----------------------------------------------------------------------------- small OLS helper
class Lin:
    def __init__(self, feats, ridge=1e-3):
        self.feats, self.ridge = feats, ridge

    def fit(self, df, y, w=None):
        X = df[self.feats].to_numpy(float)
        ok = np.isfinite(X).all(1) & np.isfinite(y)
        if w is not None:
            ok &= np.asarray(w) > 0
        X, yy = X[ok], np.asarray(y, float)[ok]
        ww = np.ones(len(yy)) if w is None else np.asarray(w, float)[ok]
        self.mu, self.sd = X.mean(0), X.std(0) + 1e-9
        Z = np.c_[np.ones(len(X)), (X - self.mu) / self.sd]
        A = Z.T @ (Z * ww[:, None]) + self.ridge * ww.sum() * np.diag([0] + [1] * len(self.feats))
        self.b = np.linalg.solve(A, Z.T @ (yy * ww))
        self.n = int(ok.sum())
        pred = Z @ self.b
        self.r2 = float(1 - np.sum(ww * (yy - pred) ** 2) / np.sum(ww * (yy - np.average(yy, weights=ww)) ** 2))
        return self

    def predict(self, df):
        X = df[self.feats].to_numpy(float)
        X = np.where(np.isfinite(X), X, self.mu)
        return np.c_[np.ones(len(X)), (X - self.mu) / self.sd] @ self.b

    def describe(self):
        return {"n": self.n, "r2": round(self.r2, 3),
                "beta": {f: round(float(b), 4) for f, b in zip(self.feats, self.b[1:])}}


def load_params() -> Params:
    """Tuned hyper-parameters (pipeline/tune.py) if present, otherwise the defaults."""
    import json
    from pathlib import Path
    f = Path(__file__).parent / "params.json"
    if f.exists():
        d = json.loads(f.read_text())["params"]
        return Params(**{k: v for k, v in d.items() if k in Params.__dataclass_fields__})
    return Params()


class Engine:
    def __init__(self, current_season: int, params: Params | None = None, verbose: bool = True):
        self.P = params or load_params()
        self.cs = current_season
        self.log = print if verbose else (lambda *a, **k: None)
        seasons = range(D.FIRST_SEASON, current_season + 1)
        self.games = D.load_games()
        self.players = D.load_players()
        self.pos = self.players.set_index("gsis_id").position.replace({"FB": "RB", "HB": "RB"})
        self.name = self.players.set_index("gsis_id").display_name
        plays = D.load_plays(seasons)
        self.tg0 = D.team_games(self.games, plays)
        p = F.classify(plays, self.pos)
        self.xt = F.fit_xtables(p)
        self.p = F.apply_xtables(p, self.xt)
        self.snaps = D.load_snaps(seasons, self.players)
        self.pg = F.player_games(self.p, self.snaps)
        self.og = F.team_offense_games(self.p)
        self.kg = F.kicker_games(self.p, self.xt)
        self.inj = D.load_injuries(seasons)
        self.rost = D.load_rosters(seasons)
        self.truth = D.load_truth(seasons)
        self._swap_out_qbs(plays)
        self.wx = None          # weather coefficients, injected by weatherlab
        self.models = {}

    def _swap_out_qbs(self, plays: pd.DataFrame) -> None:
        """An announced starter who is ruled out for a game not yet played is replaced by the active
        quarterback on that roster with the most recent dropbacks."""
        tg, inj = self.tg0, self.inj
        out = inj[inj.report_status == "Out"][["season", "week", "player_id"]].drop_duplicates()
        m = tg.pts.isna() & tg.qb_id.notna()
        hit = tg[m].merge(out, left_on=["season", "week", "qb_id"], right_on=["season", "week", "player_id"])
        if hit.empty:
            return
        recent = plays[plays.season >= self.cs - 1]
        db = recent.dropna(subset=["passer_player_id"]).groupby("passer_player_id").size()
        for r in hit.itertuples():
            ro = self.rost[(self.rost.season == r.season) & (self.rost.team == r.team) & (self.rost.position == "QB")]
            ro = ro[(ro.week == ro.week.max()) & (ro.status == "ACT") & (ro.player_id != r.qb_id)]
            if ro.empty:
                continue
            new = ro.assign(n=ro.player_id.map(db).fillna(0)).sort_values("n", ascending=False).iloc[0]
            i = tg.index[(tg.game_id == r.game_id) & (tg.team == r.team)]
            tg.loc[i, "qb_id"], tg.loc[i, "qb_name"] = new.player_id, new.full_name
            print(f"      QB swap {r.team}: {r.qb_name} out -> {new.full_name}", flush=True)

    # ------------------------------------------------------------------ team layer
    def _team_frame(self) -> pd.DataFrame:
        P = self.P
        og = self.og.merge(self.tg0[["game_id", "team", "pts", "implied", "qb_id"]], on=["game_id", "team"], how="left")
        ocols = [c for c in og.columns if c not in ("game_id", "season", "week", "team", "opp", "qb_id")]
        tg = self.tg0.copy()

        # league clock (key is a constant, clock is weeks)
        lgw = og.groupby(["season", "week"], as_index=False)[ocols].sum()
        lgw["k"] = "NFL"
        lg = decayed(lgw, "k", ocols, 40.0, gap=0.0, sfx="_L")
        tg["k"] = "NFL"
        tg = asof(tg, lg, "k").drop(columns=["k"])
        L = lambda n, d: (tg[n + "_L"] + 1e-9) / (tg[d + "_L"] + 1e-9)
        lgr = {
            "db": L("dropbacks", "g"), "des": L("des", "g"), "plays": L("plays", "g"), "td": L("off_td", "g"),
            "pts": L("pts", "g"), "fga": L("fga", "g"), "tpd": L("targets", "dropbacks"),
            "ypt": L("rec_yds", "targets"), "cr": L("cmp", "targets"), "sackr": L("sacks", "dropbacks"),
            "scr": L("scr", "dropbacks"), "intr": L("ints", "att"), "ypc": L("rush_yds", "des"),
            "ptdf": tg.pass_td_L / (tg.pass_td_L + tg.rush_td_L + 1e-9), "pressr": L("press", "dropbacks"),
            "blitzr": L("blitz", "charted"), "yscr": L("scr_yds", "scr"), "fum": L("fum_lost", "g"),
            "par": L("pa", "dropbacks"), "box8r": L("box8", "box_ch"), "boxltr": L("boxlt", "box_ch"),
            "boxavg": L("box", "box_ch"), "motr": L("motion", "plays"), "scrnr": L("screen", "dropbacks"),
            "adot": L("air", "targets"), "deepr": L("tg_dp", "targets"), "stuffr": L("stuff", "des"),
            "explr": L("expl_run", "des"), "explp": L("expl_pass", "targets"), "sg": L("shotgun", "plays"),
            "nh": L("nohuddle", "plays"), "epa_p": L("epa_pass", "dropbacks"), "epa_r": L("epa_rush", "des"),
            "rztd": L("rz_td", "rz_plays"),
        }
        for g_ in POSG:
            lgr[f"tgs_{g_}"] = L(f"tg_{g_}", "targets")
        for k, v in lgr.items():
            tg["lg_" + k] = v

        # offence clock
        oh = decayed(og, "team", ocols, P.hl_team, P.gap, sfx="_o")
        tg = asof(tg, oh, "team", hl=P.hl_team, gap=P.gap)
        O = lambda c: tg[c + "_o"]
        tg["o_db"] = rate(O("dropbacks"), O("g"), tg.lg_db, 3)
        tg["o_des"] = rate(O("des"), O("g"), tg.lg_des, 3)
        tg["o_plays"] = rate(O("plays"), O("g"), tg.lg_plays, 3)
        tg["o_td"] = rate(O("off_td"), O("g"), tg.lg_td, 3)
        tg["o_pts"] = rate(O("pts"), O("g"), tg.lg_pts, 3)
        tg["o_fga"] = rate(O("fga"), O("g"), tg.lg_fga, 5)
        tg["o_fum"] = rate(O("fum_lost"), O("g"), tg.lg_fum, 10)
        tg["o_proe"] = rate(O("proe"), O("proe_n"), 0.0, 150)
        tg["o_tpd"] = rate(O("targets"), O("dropbacks"), tg.lg_tpd, 100)
        tg["o_ypt"] = rate(O("rec_yds"), O("targets"), tg.lg_ypt, 120)
        tg["o_cr"] = rate(O("cmp"), O("targets"), tg.lg_cr, 120)
        tg["o_sackr"] = rate(O("sacks"), O("dropbacks"), tg.lg_sackr, 150)
        tg["o_scr"] = rate(O("scr"), O("dropbacks"), tg.lg_scr, 150)
        tg["o_intr"] = rate(O("ints"), O("att"), tg.lg_intr, 300)
        tg["o_ypc"] = rate(O("rush_yds"), O("des"), tg.lg_ypc, 150)
        tg["o_ptdf"] = rate(O("pass_td"), O("pass_td") + O("rush_td"), tg.lg_ptdf, 12)
        tg["o_pressr"] = rate(O("press"), O("dropbacks"), tg.lg_pressr, 150)
        tg["o_yoe"] = rate(O("rec_yds"), O("x_recyds"), 1.0, 900)
        tg["o_ryoe"] = rate(O("rush_yds"), O("x_rushyds"), 1.0, 600)
        tg["o_adot"] = rate(O("air"), O("targets"), tg.lg_adot, 100)
        tg["o_par"] = rate(O("pa"), O("dropbacks"), tg.lg_par, 100)
        tg["o_motr"] = rate(O("motion"), O("plays"), tg.lg_motr, 150)
        tg["o_scrnr"] = rate(O("screen"), O("dropbacks"), tg.lg_scrnr, 100)
        tg["o_sg"] = rate(O("shotgun"), O("plays"), tg.lg_sg, 100)
        tg["o_nh"] = rate(O("nohuddle"), O("plays"), tg.lg_nh, 100)
        tg["o_epa_p"] = rate(O("epa_pass"), O("dropbacks"), tg.lg_epa_p, 120)
        tg["o_epa_r"] = rate(O("epa_rush"), O("des"), tg.lg_epa_r, 120)
        tg["o_stuffr"] = rate(O("stuff"), O("des"), tg.lg_stuffr, 120)
        tg["o_rztd"] = rate(O("rz_td"), O("rz_plays"), tg.lg_rztd, 40)
        tg["o_desqb"] = rate(O("des_qb"), O("des"), 0.06, 120)
        for g_ in POSG:
            tg[f"o_tgs_{g_}"] = rate(O(f"tg_{g_}"), O("targets"), tg[f"lg_tgs_{g_}"], 120)

        # quarterback clock (the announced starter's own history, shrunk to his team)
        qcols = ["dropbacks", "att", "cmp", "pass_yds", "pass_td", "ints", "sacks", "p_xyds", "p_tgt", "p_air",
                 "db_bl", "epa_bl", "db_nb", "epa_nb", "pressed", "deep_att", "g"]
        qg = self.pg[self.pg.dropbacks >= 5]
        qg = qg.merge(self.pg.groupby(["game_id", "player_id"], as_index=False)[["scrambles", "scr_yds", "scr_td"]].sum(),
                      on=["game_id", "player_id"], suffixes=("", "_y"))
        qcols += ["scrambles", "scr_yds", "scr_td"]
        qh = decayed(qg, "player_id", qcols, P.hl_qb, P.gap, sfx="_q")
        tg = asof(tg, qh, "player_id", tkey="qb_id", hl=P.hl_qb, gap=P.gap)
        Q, K = (lambda c: tg[c + "_q"]), P.k_qb
        tg["q_n"] = Q("dropbacks")
        tg["q_ypt"] = rate(Q("pass_yds"), Q("p_tgt"), tg.o_ypt, K)
        tg["q_cr"] = rate(Q("cmp"), Q("p_tgt"), tg.o_cr, K)
        tg["q_tpd"] = rate(Q("p_tgt"), Q("dropbacks"), tg.o_tpd, K)
        tg["q_sackr"] = rate(Q("sacks"), Q("dropbacks"), tg.o_sackr, K)
        tg["q_scr"] = rate(Q("scrambles"), Q("dropbacks"), tg.o_scr, K * 0.6)
        tg["q_intr"] = rate(Q("ints"), Q("att"), tg.o_intr, K * 2)
        tg["q_yscr"] = rate(Q("scr_yds"), Q("scrambles"), tg.lg_yscr, 25)
        tg["q_adot"] = rate(Q("p_air"), Q("p_tgt"), tg.o_adot, K)
        tg["q_blitz_delta"] = (rate(Q("epa_bl"), Q("db_bl"), 0.0, 120) - rate(Q("epa_nb"), Q("db_nb"), 0.0, 120)) \
            * (Q("db_bl") / (Q("db_bl") + 60))

        # defence clock: what they allowed relative to what that opponent usually does
        exp = tg[tg.played][["game_id", "team", "opp", "season", "week", "q_ypt", "q_cr", "q_sackr", "q_intr",
                             "o_ypc", "o_db", "o_des", "o_td", "o_pts", "o_plays", "o_proe", "o_yoe", "o_ryoe",
                             "o_pressr", "o_fum", "o_ptdf"] + [f"o_tgs_{g_}" for g_ in POSG]]
        dg = og.merge(exp, on=["game_id", "team", "opp", "season", "week"], how="inner")
        dg["e_recyds"], dg["e_cmp"] = dg.q_ypt * dg.targets, dg.q_cr * dg.targets
        dg["e_sacks"], dg["e_ints"] = dg.q_sackr * dg.dropbacks, dg.q_intr * dg.att
        dg["e_rushyds"], dg["e_db"], dg["e_des"] = dg.o_ypc * dg.des, dg.o_db, dg.o_des
        dg["e_td"], dg["e_pts"], dg["e_plays"] = dg.o_td, dg.o_pts, dg.o_plays
        dg["e_proe"], dg["e_press"], dg["e_fum"] = dg.o_proe * dg.proe_n, dg.o_pressr * dg.dropbacks, dg.o_fum
        dg["e_ptd"] = dg.o_ptdf * (dg.pass_td + dg.rush_td)
        dg["e_xall"] = dg.x_recyds * dg.o_yoe
        dg["e_xrush"] = dg.x_rushyds * dg.o_ryoe
        cells = POSG + DEPTHS + LOCS
        for c in cells:
            dg[f"e_{c}"] = dg[f"xy_{c}"] * dg.o_yoe
        for g_ in POSG:
            dg[f"e_tgs_{g_}"] = dg[f"o_tgs_{g_}"] * dg.targets
        dcols = [c for c in dg.columns if c.startswith("e_")] + ocols
        dh = decayed(dg, "opp", dcols, P.hl_team, P.gap, sfx="_d")
        tg = asof(tg, dh, "opp", hl=P.hl_team, gap=P.gap)
        dc = decayed(dg, "opp", [f"yd_{c}" for c in cells] + [f"e_{c}" for c in cells] + ["rec_yds", "e_xall"],
                     P.hl_cell, P.gap, sfx="_c")
        tg = asof(tg, dc, "opp", hl=P.hl_cell, gap=P.gap)
        Dd, k = (lambda c: tg[c + "_d"]), P.k_def

        def ratio(a, e, m):
            return (Dd(a) + k * m) / (Dd(e) + k * m)
        tg["R_ypt"] = ratio("rec_yds", "e_recyds", tg.lg_ypt * 31)
        tg["R_cr"] = ratio("cmp", "e_cmp", tg.lg_cr * 31)
        tg["R_sack"] = ratio("sacks", "e_sacks", tg.lg_sackr * 37)
        tg["R_int"] = ratio("ints", "e_ints", tg.lg_intr * 32 * 2.5)
        tg["R_ypc"] = ratio("rush_yds", "e_rushyds", tg.lg_ypc * 24)
        tg["R_db"] = ratio("dropbacks", "e_db", tg.lg_db)
        tg["R_des"] = ratio("des", "e_des", tg.lg_des)
        tg["R_td"] = ratio("off_td", "e_td", tg.lg_td)
        tg["R_pts"] = ratio("pts", "e_pts", tg.lg_pts)
        tg["R_plays"] = ratio("plays", "e_plays", tg.lg_plays)
        tg["R_press"] = ratio("press", "e_press", tg.lg_pressr * 37)
        tg["R_fum"] = ratio("fum_lost", "e_fum", tg.lg_fum * 3)
        tg["d_proe"] = rate(Dd("proe") - Dd("e_proe"), Dd("proe_n"), 0.0, 200)
        tg["d_ptdf"] = rate(Dd("pass_td") - Dd("e_ptd"), Dd("pass_td") + Dd("rush_td"), 0.0, 14)
        # scouting tendencies (raw, shrunk to league)
        tg["d_blitzr"] = rate(Dd("blitz"), Dd("charted"), tg.lg_blitzr, 80)
        tg["d_pressr"] = rate(Dd("press"), Dd("dropbacks"), tg.lg_pressr, 80)
        tg["d_box8r"] = rate(Dd("box8"), Dd("box_ch"), tg.lg_box8r, 60)
        tg["d_boxltr"] = rate(Dd("boxlt"), Dd("box_ch"), tg.lg_boxltr, 60)
        tg["d_boxavg"] = rate(Dd("box"), Dd("box_ch"), tg.lg_boxavg, 60)
        tg["d_adot"] = rate(Dd("air"), Dd("targets"), tg.lg_adot, 80)
        tg["d_deepr"] = rate(Dd("tg_dp"), Dd("targets"), tg.lg_deepr, 80)
        tg["d_stuffr"] = rate(Dd("stuff"), Dd("des"), tg.lg_stuffr, 80)
        tg["d_explr"] = rate(Dd("expl_run"), Dd("des"), tg.lg_explr, 80)
        tg["d_explp"] = rate(Dd("expl_pass"), Dd("targets"), tg.lg_explp, 80)
        tg["d_epa_p"] = rate(Dd("epa_pass"), Dd("dropbacks"), tg.lg_epa_p, 100)
        tg["d_epa_r"] = rate(Dd("epa_rush"), Dd("des"), tg.lg_epa_r, 100)
        tg["d_epa_bl"] = rate(Dd("epa_bl"), Dd("blitz"), tg.lg_epa_p, 60)
        tg["d_rztd"] = rate(Dd("rz_td"), Dd("rz_plays"), tg.lg_rztd, 40)
        tg["d_sackr"] = rate(Dd("sacks"), Dd("dropbacks"), tg.lg_sackr, 100)
        tg["d_intr"] = rate(Dd("ints"), Dd("att"), tg.lg_intr, 200)
        tg["d_ypt"] = rate(Dd("rec_yds"), Dd("targets"), tg.lg_ypt, 80)
        tg["d_ypc"] = rate(Dd("rush_yds"), Dd("des"), tg.lg_ypc, 80)
        tg["d_pts"] = rate(Dd("pts"), Dd("g"), tg.lg_pts, 3)
        tg["d_ypc_box8"] = rate(Dd("yds_box8"), Dd("box8"), tg.lg_ypc * 0.8, 30)
        tg["d_ypc_boxlt"] = rate(Dd("yds_boxlt"), Dd("boxlt"), tg.lg_ypc * 1.15, 30)
        for g_ in POSG:
            tg[f"F_{g_}"] = (Dd(f"tg_{g_}") + 60 * tg[f"lg_tgs_{g_}"]) / (Dd(f"e_tgs_{g_}") + 60 * tg[f"lg_tgs_{g_}"])
            tg[f"d_tgs_{g_}"] = rate(Dd(f"tg_{g_}"), Dd("targets"), tg[f"lg_tgs_{g_}"], 80)
        # matchup cells: log yards-over-expected relative to the defence's own overall level
        kc = P.k_cell
        r_all = (tg["rec_yds_c"] + kc * 230) / (tg["e_xall_c"] + kc * 230)
        for c in cells:
            m = {"WR": 150, "TE": 45, "RB": 35, "bl": 25, "sh": 105, "md": 65, "dp": 35,
                 "left": 85, "middle": 55, "right": 90}[c]
            r = (tg[f"yd_{c}_c"] + kc * m) / (tg[f"e_{c}_c"] + kc * m)
            tg[f"M_{c}"] = np.log(r / r_all)
            tg[f"A_{c}"] = np.log(r)          # absolute (for display: includes overall pass-D quality)

        # interactions
        tg["blitz_x"] = (tg.d_blitzr - tg.lg_blitzr) * tg.q_blitz_delta
        tg["press_x"] = (tg.o_pressr / tg.lg_pressr - 1) * (tg.R_press - 1)
        # fallback market when a line is not posted yet
        est = (tg.o_pts * tg.R_pts)
        tg["has_line"] = tg.implied.notna()
        opp_est = tg[["game_id", "team"]].assign(oe=est).rename(columns={"team": "opp"})
        tg = tg.merge(opp_est, on=["game_id", "opp"], how="left")
        tg["implied"] = tg.implied.fillna(est)
        tg["spread"] = tg.spread.fillna(est - tg.oe + (2 * tg.home - 1) * 1.0)
        tg["total"] = tg.total.fillna(est + tg.oe)
        # regression features
        tg["f_db_d"] = tg.lg_db * (tg.R_db - 1)
        tg["f_des_d"] = tg.lg_des * (tg.R_des - 1)
        tg["f_ypt_d"] = tg.lg_ypt * (tg.R_ypt - 1)
        tg["f_cr_d"] = tg.lg_cr * (tg.R_cr - 1)
        tg["f_sack_d"] = tg.lg_sackr * (tg.R_sack - 1)
        tg["f_int_d"] = tg.lg_intr * (tg.R_int - 1)
        tg["f_ypc_d"] = tg.lg_ypc * (tg.R_ypc - 1)
        tg["f_td_d"] = tg.lg_td * (tg.R_td - 1)
        tg["abs_spread"] = tg.spread.abs()
        return tg.merge(og.drop(columns=["season", "week", "opp", "pts", "implied", "qb_id"]),
                        on=["game_id", "team"], how="left")

    TEAM_SPECS = {
        # name: (numerator, denominator or None, features)
        "db": ("dropbacks", None, ["o_db", "f_db_d", "o_proe", "d_proe", "implied", "spread", "total"]),
        "des": ("des", None, ["o_des", "f_des_d", "o_proe", "d_proe", "implied", "spread", "total"]),
        "tpd": ("targets", "dropbacks", ["q_tpd", "f_sack_d", "spread"]),
        "ypt": ("rec_yds", "targets", ["q_ypt", "f_ypt_d", "implied", "spread", "blitz_x"]),
        "cr": ("cmp", "targets", ["q_cr", "f_cr_d", "implied", "q_adot"]),
        "sackr": ("sacks", "dropbacks", ["q_sackr", "f_sack_d", "spread", "press_x"]),
        "scr": ("scr", "dropbacks", ["q_scr"]),
        "intr": ("ints", "att", ["q_intr", "f_int_d", "spread"]),
        "ypc": ("rush_yds", "des", ["o_ypc", "f_ypc_d", "implied", "spread"]),
        "td": ("off_td", None, ["o_td", "f_td_d", "implied", "total"]),
        "ptdf": ("pass_td", "_tds", ["o_ptdf", "d_ptdf", "spread", "o_proe"]),
        "fga": ("fga", None, ["o_fga", "implied", "total", "abs_spread"]),
    }

    def _fit_team(self, tg: pd.DataFrame) -> pd.DataFrame:
        tg = tg.copy()
        tg["_tds"] = tg.pass_td + tg.rush_td
        first = tg.season.min()
        ok = tg.played & ~((tg.season == first) & (tg.week <= 4))
        for nm in self.TEAM_SPECS:
            tg["t_" + nm] = np.nan
        for S in sorted(tg.season.unique()):
            tr = tg[ok & (tg.season < S)]
            te = tg.season == S
            if tr.season.nunique() < 1:
                continue
            for nm, (num, den, feats) in self.TEAM_SPECS.items():
                y = tr[num] if den is None else tr[num] / tr[den].replace(0, np.nan)
                m = Lin(feats).fit(tr, y.to_numpy(float), None if den is None else tr[den].to_numpy(float))
                tg.loc[te, "t_" + nm] = m.predict(tg[te])
                self.models[(S, nm)] = m
        return self._clip_team(tg)

    @staticmethod
    def _clip_team(tg: pd.DataFrame) -> pd.DataFrame:
        c = lambda s, lo, hi: tg[s].clip(lo, hi)
        tg["t_db"], tg["t_des"] = c("t_db", 22, 52), c("t_des", 13, 40)
        tg["t_tpd"], tg["t_ypt"], tg["t_cr"] = c("t_tpd", .72, .93), c("t_ypt", 5.2, 9.8), c("t_cr", .52, .76)
        tg["t_sackr"], tg["t_scr"], tg["t_intr"] = c("t_sackr", .025, .13), c("t_scr", .0, .16), c("t_intr", .008, .045)
        tg["t_ypc"], tg["t_td"], tg["t_ptdf"] = c("t_ypc", 3.2, 5.4), c("t_td", .8, 4.6), c("t_ptdf", .35, .85)
        tg["t_fga"] = c("t_fga", 1.0, 3.2)
        return tg

    def _predict_team(self, tg: pd.DataFrame, S: int) -> pd.DataFrame:
        tg = tg.copy()
        for nm in self.TEAM_SPECS:
            tg["t_" + nm] = self.models[(S, nm)].predict(tg)
        return self._clip_team(tg)

    def _weather(self, tg: pd.DataFrame) -> pd.DataFrame:
        """Weather moves the *mix* (air game vs ground game, kicking). The scoring level is
        left to the market, which has already priced the forecast into the total."""
        tg = tg.copy()
        w = self.wx or {}
        wind = (tg.wind.fillna(6) - 8).clip(lower=0) * (1 - tg.indoor)
        cold = (40 - tg.temp.fillna(60)).clip(lower=0) * (1 - tg.indoor)
        pr = tg.precip.fillna(0) * (1 - tg.indoor)
        tg["wx_wind"], tg["wx_cold"], tg["wx_precip"] = wind, cold, pr

        def mult(k):
            c = w.get(k, {})
            return (1 + c.get("wind", 0) * wind + c.get("cold", 0) * cold + c.get("precip", 0) * pr).clip(0.6, 1.2)
        tg["wm_ypt"], tg["wm_cr"], tg["wm_db"], tg["wm_fg"] = mult("ypt"), mult("cr"), mult("db_share"), mult("fg")
        tg["wm_ypc"] = mult("ypc")
        tg["t_ypt"] *= tg.wm_ypt
        tg["t_cr"] *= tg.wm_cr
        tot = tg.t_db + tg.t_des
        tg["t_db"] = tot * (tg.t_db / tot * tg.wm_db)
        tg["t_des"] = tot - tg.t_db
        tg["t_ypc"] *= tg.wm_ypc
        tg["t_ptdf"] = (tg.t_ptdf * tg.wm_ypt ** 1.5).clip(.3, .88)
        return tg

    # ------------------------------------------------------------------ player layer
    def _candidates(self, tg: pd.DataFrame) -> pd.DataFrame:
        P = self.P
        r = self.rost.copy()
        r["pos"] = r.position.replace({"FB": "RB", "HB": "RB"})
        r = r[r.pos.isin(F.SKILL) & r.status.isin(["ACT", "INA"])]
        r = r.drop_duplicates(["season", "week", "player_id"], keep="last")
        # weeks with no roster snapshot yet inherit the latest one
        sched = tg[["season", "week"]].drop_duplicates()
        have = r[["season", "week"]].drop_duplicates().assign(h=1)
        miss = sched.merge(have, how="left").query("h != h")
        extra = []
        for s, w in miss[["season", "week"]].itertuples(index=False):
            prev = r[(r.season == s) & (r.week < w)]
            if len(prev):
                # each team's own latest snapshot (a team on bye has no row that week)
                lastw = prev.groupby("team").week.transform("max")
                extra.append(prev[prev.week == lastw].assign(week=w, stale_roster=1))
        r["stale_roster"] = 0
        if extra:
            r = pd.concat([r] + extra, ignore_index=True)
        c = r.merge(tg[["season", "week", "team", "game_id", "opp", "qb_id"]], on=["season", "week", "team"])
        c = c[["season", "week", "game_id", "team", "opp", "player_id", "pos", "full_name", "qb_id", "stale_roster"]]
        # announced starter must exist even if the roster file lags
        st = tg[tg.qb_id.notna()][["season", "week", "game_id", "team", "opp", "qb_id"]].copy()
        st["player_id"] = st.qb_id
        st = st.merge(c[["game_id", "player_id"]].assign(h=1), how="left").query("h != h").drop(columns="h")
        if len(st):
            st["pos"], st["full_name"], st["stale_roster"] = "QB", st.player_id.map(self.name), 0
            c = pd.concat([c, st], ignore_index=True)
        c["is_qb1"] = (c.player_id == c.qb_id).astype(int)

        # availability from the injury report
        inj = self.inj.drop_duplicates(["season", "week", "player_id"], keep="last")
        c = c.merge(inj[["season", "week", "player_id", "report_status", "practice_status", "report_primary_injury"]],
                    on=["season", "week", "player_id"], how="left")
        c["stale_inj"] = 0
        last = inj.groupby("season").week.max()
        for s, w in sched.itertuples(index=False):
            if s in last.index and w > last[s]:
                prev = inj[(inj.season == s) & (inj.week == last[s])].set_index("player_id")
                m = (c.season == s) & (c.week == w)
                c.loc[m, "report_status"] = c.loc[m, "player_id"].map(prev.report_status)
                c.loc[m, "practice_status"] = c.loc[m, "player_id"].map(prev.practice_status)
                c.loc[m, "report_primary_injury"] = c.loc[m, "player_id"].map(prev.report_primary_injury)
                c.loc[m, "stale_inj"] = 1
        fresh = {"Out": 0.0, "Doubtful": P.p_d, "Questionable": P.p_q}
        stale = {"Out": P.stale_out, "Doubtful": 0.6, "Questionable": 0.93}
        c["p_play"] = np.where(c.stale_inj == 1, c.report_status.map(stale), c.report_status.map(fresh))
        c["p_play"] = c.p_play.fillna(1.0)
        c.loc[c.is_qb1 == 1, "p_play"] = 1.0
        return c

    def _player_frame(self, tg: pd.DataFrame) -> pd.DataFrame:
        P = self.P
        c = self._candidates(tg)
        pg = self.pg.merge(self.og[["game_id", "team", "targets", "des", "dropbacks", "plays"]]
                           .rename(columns={"targets": "T_tg", "des": "T_des", "dropbacks": "T_db", "plays": "T_pl"}),
                           on=["game_id", "team"], how="left")
        pg[["T_tg", "T_des", "T_db", "T_pl"]] = pg[["T_tg", "T_des", "T_db", "T_pl"]].fillna(0)
        use = ["targets", "T_tg", "carries", "T_des", "snaps", "T_pl", "g", "rec", "rec_yds", "rec_td", "air",
               "x_rec", "x_recyds", "x_rectd", "ez_tg", "rz_tg", "rush_yds", "rush_td", "x_rushyds", "x_rushtd",
               "gl_car", "rz_car", "scrambles", "scr_yds", "scr_td", "T_db", "snap_pct",
               "car_box8", "yds_box8", "car_boxlt", "yds_boxlt"] \
            + [f"tg_{d}" for d in DEPTHS] + [f"tg_{l}" for l in LOCS] + [f"yd_{d}" for d in DEPTHS]
        fast = ["targets", "T_tg", "carries", "T_des", "snaps", "T_pl", "g", "snap_pct"]
        c = asof(c, decayed(pg, "player_id", fast, P.hl_short, P.gap, "_s"), "player_id", hl=P.hl_short, gap=P.gap)
        c = asof(c, decayed(pg, "player_id", use, P.hl_long, P.gap, "_l"), "player_id", hl=P.hl_long, gap=P.gap)
        c = asof(c, decayed(pg, "player_id", use, P.hl_skill, P.gap, "_k"), "player_id", hl=P.hl_skill, gap=P.gap)
        # how many of the team's games has he missed since he last suited up
        lastg = pg.sort_values(["season", "week"])[["player_id", "season", "week", "team"]]
        lastg = lastg.assign(_tw=F.tw(lastg.season, lastg.week), last_tw=F.tw(lastg.season, lastg.week),
                             last_team=lastg.team)[["player_id", "_tw", "last_tw", "last_team"]].sort_values("_tw")
        c["_tw"] = F.tw(c.season, c.week)
        c = pd.merge_asof(c.sort_values("_tw"), lastg, on="_tw", by="player_id", allow_exact_matches=False)
        tgw = tg[tg.played][["team", "season", "week"]].assign(_tw=lambda d: F.tw(d.season, d.week))
        cnt = tgw.groupby("team")._tw.apply(lambda s: np.sort(s.to_numpy())).to_dict()

        def missed(team, last, now, season):
            a = cnt.get(team)
            if a is None or not np.isfinite(last):
                return 9
            lo = max(last, season * 100)
            return int(np.searchsorted(a, now, "left") - np.searchsorted(a, lo, "right"))
        c["missed"] = [missed(t, l, n, s) for t, l, n, s in zip(c.team, c.last_tw, c._tw, c.season)]
        c["new_team"] = (c.last_team.notna() & (c.last_team != c.team)).astype(int)
        pri_t = c.pos.map({"WR": .045, "TE": .035, "RB": .03, "QB": 0.0})
        pri_c = c.pos.map({"WR": .004, "TE": .001, "RB": .09, "QB": .04})
        for sfx in ("_s", "_l"):
            c["tsh" + sfx] = rate(c["targets" + sfx], c["T_tg" + sfx], pri_t, 35 * 1.2)
            c["csh" + sfx] = rate(c["carries" + sfx], c["T_des" + sfx], pri_c, 25 * 1.2)
            c["snp" + sfx] = rate(c["snaps" + sfx], c["T_pl" + sfx], 0.2, 62 * 1.0)
        c["tps"] = rate(c.targets_l, c.snaps_l, c.pos.map({"WR": .13, "TE": .10, "RB": .09, "QB": 0}), 60)
        c["cps"] = rate(c.carries_l, c.snaps_l, c.pos.map({"WR": .01, "TE": .0, "RB": .38, "QB": .05}), 60)
        c["snp_tps"], c["snp_cps"] = c.snp_s * c.tps, c.snp_s * c.cps
        c["exp_g"] = c.g_l

        # actuals for training the share models (conditional on having played)
        act = pg[["game_id", "player_id", "targets", "carries", "T_tg", "T_des", "snaps"]].rename(
            columns={"targets": "a_tg", "carries": "a_car", "T_tg": "a_Ttg", "T_des": "a_Tdes", "snaps": "a_snaps"})
        c = c.merge(act, on=["game_id", "player_id"], how="left")
        c["playedg"] = c.a_Ttg.notna()
        c["t_share"], c["c_share"] = np.nan, np.nan
        for S in sorted(c.season.unique()):
            te = c.season == S
            for pos in ["WR", "TE", "RB", "QB"]:
                tr = c[(c.season < S) & c.playedg & (c.pos == pos) & ~((c.season == c.season.min()) & (c.week <= 4))]
                m = te & (c.pos == pos)
                if len(tr) < 300 or not m.any():
                    c.loc[m, "t_share"] = 0.5 * c.tsh_s[m] + 0.5 * c.tsh_l[m]
                    c.loc[m, "c_share"] = 0.5 * c.csh_s[m] + 0.5 * c.csh_l[m]
                    continue
                if pos != "QB":
                    mt = Lin(["tsh_s", "tsh_l", "snp_tps"]).fit(tr, (tr.a_tg / tr.a_Ttg.replace(0, np.nan)).to_numpy(float),
                                                                 tr.a_Ttg.to_numpy(float))
                    c.loc[m, "t_share"] = mt.predict(c[m])
                    self.models[(S, "tshare_" + pos)] = mt
                else:
                    c.loc[m, "t_share"] = 0.0
                if pos in ("RB", "QB"):
                    mc = Lin(["csh_s", "csh_l", "snp_cps"]).fit(tr, (tr.a_car / tr.a_Tdes.replace(0, np.nan)).to_numpy(float),
                                                                 tr.a_Tdes.to_numpy(float))
                    c.loc[m, "c_share"] = mc.predict(c[m])
                    self.models[(S, "cshare_" + pos)] = mc
                else:
                    c.loc[m, "c_share"] = 0.5 * c.csh_s[m] + 0.5 * c.csh_l[m]
        c["t_share"] = c.t_share.clip(0, .42).fillna(0)
        c["c_share"] = c.c_share.clip(0, .85).fillna(0)

        # ---- availability: P(suits up and sees the field), learnt from history
        st = c.report_status.where(c.stale_inj == 0)
        c["f_q"], c["f_d"], c["f_o"] = (st == "Questionable") * 1.0, (st == "Doubtful") * 1.0, (st == "Out") * 1.0
        c["f_miss"] = c.missed.clip(0, 4).astype(float)
        c["f_new"] = (c.exp_g < 0.5) * 1.0
        c["f_dnp"] = ((c.practice_status.where(c.stale_inj == 0) == "Did Not Participate In Practice") * 1.0)
        feats = ["snp_s", "snp_l", "f_miss", "f_q", "f_d", "f_o", "f_new", "f_dnp"]
        c["p_model"] = np.nan
        for S in sorted(c.season.unique()):
            tr = c[(c.season < S) & (c.is_qb1 == 0) & (c.pos != "QB") & c.game_id.isin(tg[tg.played].game_id)]
            te = (c.season == S)
            if len(tr) < 3000:
                continue
            X = np.c_[np.ones(len(tr)), tr[feats].to_numpy(float)]
            y = tr.playedg.to_numpy(float)
            b = np.zeros(X.shape[1])
            for _ in range(30):                                   # IRLS logistic regression
                pz = 1 / (1 + np.exp(-(X @ b)))
                Wd = pz * (1 - pz) + 1e-6
                b = b + np.linalg.solve(X.T @ (X * Wd[:, None]) + 1e-3 * np.eye(len(b)), X.T @ (y - pz))
            Xt = np.c_[np.ones(te.sum()), c.loc[te, feats].to_numpy(float)]
            c.loc[te, "p_model"] = 1 / (1 + np.exp(-(Xt @ b)))
            self.models[(S, "avail")] = dict(zip(["const"] + feats, np.round(b, 3)))
        c["p_play"] = c.p_model.fillna(c.p_play)
        stale_mult = c.report_status.map({"Out": P.stale_out, "Doubtful": 0.6, "Questionable": 0.93}).fillna(1.0)
        c["p_play"] = np.where(c.stale_inj == 1, c.p_play * stale_mult, c.p_play)
        c.loc[c.is_qb1 == 1, "p_play"] = 1.0
        # non-starting QBs do not get designed runs or targets
        bq = (c.pos == "QB") & (c.is_qb1 == 0)
        c.loc[bq, ["t_share", "c_share", "p_play"]] = 0.0
        return c.drop(columns=["_tw"])

    def _allocate(self, c: pd.DataFrame, tg: pd.DataFrame) -> pd.DataFrame:
        P = self.P
        tcols = ["game_id", "team", "home", "gameday", "implied", "spread", "total", "has_line", "indoor",
                 "wx_wind", "wx_cold", "wx_precip", "wm_ypt", "wm_cr", "wm_db", "wm_ypc",
                 "t_db", "t_des", "t_tpd", "t_ypt", "t_cr", "t_sackr", "t_scr", "t_intr", "t_ypc", "t_td", "t_ptdf",
                 "q_yscr", "lg_ypt", "lg_cr", "lg_ypc", "o_desqb", "played"] \
            + [f"o_tgs_{g_}" for g_ in POSG] + [f"F_{g_}" for g_ in POSG] \
            + [f"M_{x}" for x in POSG + DEPTHS + LOCS]
        c = c.merge(tg[tcols], on=["game_id", "team"], how="inner")
        key = [c.game_id, c.team]
        gsum = lambda s: s.groupby(key).transform("sum")

        # ---- target shares: position-group budget, then proportional inside the group
        eff = c.p_play * c.t_share
        grp_ind = eff.groupby([c.game_id, c.team, c.pos]).transform("sum")
        hist = np.select([c.pos == g_ for g_ in POSG], [c[f"o_tgs_{g_}"] * c[f"F_{g_}"] ** P.funnel_mu for g_ in POSG], 0.0)
        tot_ind = gsum(eff).replace(0, np.nan)
        budget = P.grp_lambda * hist + (1 - P.grp_lambda) * grp_ind / tot_ind
        # normalise budgets across the three groups of this team
        b_first = pd.Series(budget).groupby([c.game_id, c.team, c.pos]).transform("first")
        gb = pd.DataFrame({"g": c.game_id, "t": c.team, "p": c.pos, "b": b_first}).drop_duplicates(["g", "t", "p"])
        gb = gb[gb.p.isin(POSG)]
        gb["bn"] = gb.b / gb.groupby(["g", "t"]).b.transform("sum")
        bn = c[["game_id", "team", "pos"]].merge(gb.rename(columns={"g": "game_id", "t": "team", "p": "pos"}),
                                                 on=["game_id", "team", "pos"], how="left").bn.to_numpy()
        scale = (np.nan_to_num(bn) * 0.985 / grp_ind.replace(0, np.nan)).clip(P.scale_lo, P.scale_hi).fillna(1.0)
        c["tshare"] = c.t_share * scale
        tot = gsum(c.p_play * c.tshare).replace(0, np.nan)
        c["tshare"] = (c.tshare * (0.985 / tot).clip(0.75, 1.35)).fillna(0)
        c["vac_t"] = c.tshare / c.t_share.replace(0, np.nan) - 1          # share gained/lost from re-allocation

        # ---- carry shares
        effc = c.p_play * c.c_share
        totc = gsum(effc).replace(0, np.nan)
        c["cshare"] = (c.c_share * (0.985 / totc).clip(P.scale_lo, 1.7)).fillna(0)
        c["vac_c"] = c.cshare / c.c_share.replace(0, np.nan) - 1

        T = c.t_db * c.t_tpd
        c["tgt"] = T * c.tshare
        c["car"] = c.t_des * c.cshare

        # ---- expected value of his opportunities + skill over expected
        posm = lambda d: c.pos.map(d).astype(float)
        x_ypt = rate(c.x_recyds_l, c.targets_l, posm({"WR": 8.0, "TE": 7.2, "RB": 5.6, "QB": 6}), 25)
        x_cr = rate(c.x_rec_l, c.targets_l, posm({"WR": .62, "TE": .68, "RB": .76, "QB": .6}), 25)
        x_tdr = rate(c.x_rectd_l, c.targets_l, posm({"WR": .045, "TE": .05, "RB": .03, "QB": .03}), 45)
        sk_y = (c.rec_yds_k + P.k_ypt * 7.4) / (c.x_recyds_k + P.k_ypt * 7.4)
        sk_c = (c.rec_k + P.k_cr * .65) / (c.x_rec_k + P.k_cr * .65)
        sk_t = (c.rec_td_k + P.k_tdr * .045) / (c.x_rectd_k + P.k_tdr * .045)
        c["x_ypt"], c["x_cr"], c["x_tdr"] = x_ypt, x_cr, x_tdr
        c["sk_ypt"], c["sk_cr"], c["sk_tdr"] = sk_y, sk_c, sk_t
        c["adot"] = rate(c.air_l, c.targets_l, posm({"WR": 10.5, "TE": 7.5, "RB": 0.5, "QB": 5}), 20)

        # ---- matchup tilt: his usage profile x the defence's cell effects
        n = c.targets_l + 12
        prof_d = {d: (c[f"tg_{d}_l"] + 12 * pr) / n for d, pr in zip(
            DEPTHS, [posm({"WR": .10, "TE": .10, "RB": .55, "QB": .3}), posm({"WR": .45, "TE": .58, "RB": .40, "QB": .4}),
                     posm({"WR": .28, "TE": .24, "RB": .04, "QB": .2}), posm({"WR": .17, "TE": .08, "RB": .01, "QB": .1})])}
        nl = c.tg_left_l + c.tg_middle_l + c.tg_right_l + 9
        prof_l = {l: (c[f"tg_{l}_l"] + 9 * pr) / nl for l, pr in zip(LOCS, [.37, .24, .39])}
        for d in DEPTHS:
            c[f"pd_{d}"] = prof_d[d]
        for l in LOCS:
            c[f"pl_{l}"] = prof_l[l]
        c["mt_pos"] = np.select([c.pos == g_ for g_ in POSG], [c[f"M_{g_}"] for g_ in POSG], 0.0)
        c["mt_depth"] = sum(prof_d[d] * c[f"M_{d}"] for d in DEPTHS)
        c["mt_loc"] = sum(prof_l[l] * c[f"M_{l}"] for l in LOCS)
        return c

    def _finish(self, c: pd.DataFrame, betas: dict) -> pd.DataFrame:
        P = self.P
        key = [c.game_id, c.team]
        gsum = lambda s: s.groupby(key).transform("sum")
        tilt = (betas["pos"] * c.mt_pos + betas["depth"] * c.mt_depth + betas["loc"] * c.mt_loc).clip(-P.tilt_cap, P.tilt_cap)
        c["tilt"] = tilt
        T = c.t_db * c.t_tpd
        raw_ypt = c.x_ypt * c.sk_ypt * np.exp(tilt)
        wsum = gsum(c.p_play * c.tgt).replace(0, np.nan)
        k = c.t_ypt / (gsum(c.p_play * c.tgt * raw_ypt) / wsum)
        c["ypt"] = (raw_ypt * k).fillna(0)
        raw_cr = c.x_cr * c.sk_cr * np.exp(0.35 * tilt)
        k = c.t_cr / (gsum(c.p_play * c.tgt * raw_cr) / wsum)
        c["cr"] = (raw_cr * k).fillna(0).clip(0, .93)
        c["rec"] = c.tgt * c.cr
        c["rec_yds"] = c.tgt * c.ypt

        # touchdowns: team budget split by priced red-zone opportunity
        cov_t = (gsum(c.p_play * c.tgt) / T.replace(0, np.nan)).clip(0.3, 1.0).fillna(1.0)
        csum = gsum(c.p_play * c.car).replace(0, np.nan)
        cov_c = (csum / c.t_des.replace(0, np.nan)).clip(0.3, 1.0).fillna(1.0)
        team_ptd = c.t_td * c.t_ptdf
        team_rtd = c.t_td * (1 - c.t_ptdf)
        wt = c.tgt * c.x_tdr * c.sk_tdr * np.exp(0.5 * tilt)
        c["rec_td"] = (team_ptd * cov_t * wt / gsum(c.p_play * wt).replace(0, np.nan)).fillna(0)

        posm = lambda d: c.pos.map(d).astype(float)
        x_ypc = rate(c.x_rushyds_l, c.carries_l, posm({"RB": 4.25, "QB": 4.6, "WR": 5.5, "TE": 3.0}), 30)
        sk_r = (c.rush_yds_k + P.k_ypc * 4.3) / (c.x_rushyds_k + P.k_ypc * 4.3)
        x_rtd = rate(c.x_rushtd_l, c.carries_l, posm({"RB": .032, "QB": .05, "WR": .02, "TE": .05}), 60)
        sk_rt = (c.rush_td_k + 60 * .032) / (c.x_rushtd_k + 60 * .032)
        c["x_ypc"], c["sk_ypc"], c["x_rtdr"] = x_ypc, sk_r, x_rtd
        raw = x_ypc * sk_r
        k = c.t_ypc / (gsum(c.p_play * c.car * raw) / csum)
        c["ypc"] = (raw * k).fillna(0)
        c["rush_yds_des"] = c.car * c.ypc
        # scrambles belong to the starter
        q = c.is_qb1 == 1
        c["scr_n"] = np.where(q, c.t_db * c.t_scr, 0.0)
        c["scr_yds"] = c.scr_n * c.q_yscr.clip(4.5, 9.5)
        scr_tdr = rate(c.scr_td_k, c.scrambles_k, 0.035, 40)
        wr = c.car * x_rtd * sk_rt + c.scr_n * scr_tdr
        c["rush_td"] = (team_rtd * cov_c * wr / gsum(c.p_play * wr).replace(0, np.nan)).fillna(0)
        c["rush_att"] = c.car + c.scr_n
        c["rush_yds"] = c.rush_yds_des + c.scr_yds

        # passing: the starter owns the sum of what his receivers catch
        qf = P.qb_full
        c["scr_n"], c["scr_yds"] = c.scr_n * qf, c.scr_yds * qf
        c["rush_att"] = c.car + c.scr_n
        c["rush_yds"] = c.rush_yds_des + c.scr_yds
        c["pass_att"] = np.where(q, qf * c.t_db * (1 - c.t_sackr - c.t_scr), 0.0)
        c["pass_cmp"] = np.where(q, qf * gsum(c.p_play * c.rec), 0.0)
        c["pass_yds"] = np.where(q, qf * gsum(c.p_play * c.rec_yds), 0.0)
        c["pass_td"] = np.where(q, qf * team_ptd, 0.0)
        c["ints"] = np.where(q, c.pass_att * c.t_intr, 0.0)
        c["sacks"] = np.where(q, qf * c.t_db * c.t_sackr, 0.0)
        c["fum"] = np.where(q, 0.07 * c.sacks + 0.012 * c.rush_att, 0.0045 * (c.rush_att + c.rec))
        c["two_pt"] = 0.035 * (c.rec_td + c.rush_td) + 0.03 * c.pass_td
        c["fp_std"] = (c.pass_yds / 25 + 4 * c.pass_td - 2 * c.ints + (c.rush_yds + c.rec_yds) / 10
                       + 6 * (c.rush_td + c.rec_td) - 2 * c.fum + 2 * c.two_pt)
        c["fp_half"] = c.fp_std + 0.5 * c.rec
        c["fp_ppr"] = c.fp_std + c.rec
        return c

    def _tilt_betas(self, c: pd.DataFrame) -> dict:
        """How much of each matchup-cell signal actually shows up, learnt season by season."""
        act = self.pg[["game_id", "player_id", "targets", "rec_yds"]].rename(columns={"targets": "a_t", "rec_yds": "a_y"})
        d = c.merge(act, on=["game_id", "player_id"], how="inner")
        d = d[(d.a_t >= 2) & d.pos.isin(POSG)]
        out = {}
        for S in sorted(c.season.unique()):
            tr = d[(d.season < S) & d.t_ypt.notna()]
            if len(tr) < 2000:
                out[S] = {"pos": 0.5, "depth": 0.5, "loc": 0.3}
                continue
            base = (tr.x_ypt * tr.sk_ypt * tr.t_ypt / tr.lg_ypt).clip(2, 16)
            y = tr.a_y / (tr.a_t * base) - 1
            X = tr[["mt_pos", "mt_depth", "mt_loc"]].to_numpy(float)
            Xc = X - np.average(X, axis=0, weights=tr.a_t)
            W = tr.a_t.to_numpy(float)
            A = Xc.T @ (Xc * W[:, None]) + np.eye(3) * 1e-6
            b = np.linalg.solve(A, Xc.T @ ((y - np.average(y, weights=W)) * W))
            out[S] = {"pos": float(np.clip(b[0], 0, 1.5)), "depth": float(np.clip(b[1], 0, 1.5)),
                      "loc": float(np.clip(b[2], 0, 1.5)), "raw": [round(float(v), 3) for v in b], "n": int(len(tr))}
        return out

    # ------------------------------------------------------------------ kickers & defences
    def _kickers(self, tg: pd.DataFrame) -> pd.DataFrame:
        kg = self.kg
        kh = decayed(kg, "player_id", ["fga", "made", "x_fg", "k_pts", "x_pts", "xpa", "xpm", "dist", "g"], 30.0, 3.0, "_k")
        last = kg.sort_values(["season", "week"]).assign(_tw=lambda d: F.tw(d.season, d.week))
        t = tg[["season", "week", "game_id", "team", "opp", "t_fga", "t_td", "wm_fg", "implied", "played", "indoor"]].copy()
        t["_tw"] = F.tw(t.season, t.week)
        t = pd.merge_asof(t.sort_values("_tw"), last[["team", "_tw", "player_id"]].sort_values("_tw"),
                          on="_tw", by="team", allow_exact_matches=False)
        # the kicker the team actually used is known by kickoff; use him when the game is played
        act = kg.sort_values("fga").drop_duplicates(["game_id", "team"], keep="last")[["game_id", "team", "player_id"]]
        t = t.merge(act.rename(columns={"player_id": "act_pid"}), on=["game_id", "team"], how="left")
        t["player_id"] = t.act_pid.fillna(t.player_id)
        t = asof(t.drop(columns=["_tw", "act_pid"]), kh, "player_id", hl=30.0, gap=3.0)
        acc = (t.made_k + 25 * 0.85) / (t.x_fg_k + 25 * 0.85)                 # makes over expected
        val = (t.x_pts_k + 20 * 3.15) / (t.fga_k + 20)                         # expected points per attempt
        t["fg_pts"] = t.t_fga * val * acc.clip(.85, 1.12) * t.wm_fg
        t["fgm"] = t.t_fga * ((t.x_fg_k + 20 * .85) / (t.fga_k + 20)) * acc.clip(.85, 1.12) * t.wm_fg
        t["xpm"] = t.t_td * 1.06 * 0.905 * ((t.xpm_k + 30 * .95) / (t.xpa_k + 30))
        t["fp"] = t.fg_pts + t.xpm
        t["avg_dist"] = (t.dist_k + 10 * 38.5) / (t.fga_k + 10)
        t["pos"] = "K"
        return t.dropna(subset=["player_id"])

    def _defenses(self, tg: pd.DataFrame) -> pd.DataFrame:
        """A fantasy defence is the mirror image of the opposing offence's projection."""
        o = tg[["season", "week", "game_id", "team", "opp", "t_db", "t_sackr", "t_scr", "t_intr", "implied",
                "o_fum", "R_fum", "lg_fum", "played", "t_td", "t_fga"]].copy()
        d = pd.DataFrame({"season": o.season, "week": o.week, "game_id": o.game_id, "team": o.opp, "opp": o.team,
                          "played": o.played})
        d["sacks"] = o.t_db * o.t_sackr
        d["ints"] = o.t_db * (1 - o.t_sackr - o.t_scr) * o.t_intr
        d["fr"] = (0.5 * o.o_fum + 0.5 * o.lg_fum) * (0.5 + 0.5 * o.R_fum)
        d["dtd"] = 0.085 * (d.ints + d.fr) + 0.03 + 0.004 * d.sacks
        d["pa"] = o.implied
        d["saf"] = 0.012 * d.sacks
        d["pos"] = "DST"
        return d

    @staticmethod
    def pa_points(pa):
        pa = np.asarray(pa)
        return np.select([pa <= 0, pa <= 6, pa <= 13, pa <= 20, pa <= 27, pa <= 34], [10, 7, 4, 1, 0, -1], -4).astype(float)

    # ------------------------------------------------------------------ orchestration
    STAT_COLS = ["rec", "rec_yds", "rec_td", "rush_yds", "rush_td", "pass_yds", "pass_td", "pass_cmp",
                 "rush_yds_des", "scr_yds"]

    def _points(self, c: pd.DataFrame) -> pd.DataFrame:
        c["fp_std"] = (c.pass_yds / 25 + 4 * c.pass_td - 2 * c.ints + (c.rush_yds + c.rec_yds) / 10
                       + 6 * (c.rush_td + c.rec_td) - 2 * c.fum + 2 * c.two_pt)
        c["fp_half"] = c.fp_std + 0.5 * c.rec
        c["fp_ppr"] = c.fp_std + c.rec
        return c

    def _level_calibration(self, proj: pd.DataFrame) -> pd.DataFrame:
        """Per-position level correction learnt only from earlier seasons (the projection is a
        mean conditional on playing; this removes whatever systematic gap history shows)."""
        t = self.truth[["player_id", "season", "week", "fp_ppr"]].rename(columns={"fp_ppr": "_a"})
        d = proj[["player_id", "season", "week", "pos", "fp_ppr"]].merge(t, on=["player_id", "season", "week"])
        d = d[d.fp_ppr >= 4]
        self.level = {}
        proj["lvl"] = 1.0
        for S in sorted(proj.season.unique()):
            for pos in F.SKILL:
                h = d[(d.season < S) & (d.pos == pos)]
                k = float(np.clip((h._a.sum() + 400) / (h.fp_ppr.sum() + 400), 0.94, 1.10)) if len(h) > 150 else 1.0
                self.level[(int(S), pos)] = round(k, 4)
                proj.loc[(proj.season == S) & (proj.pos == pos), "lvl"] = k
        for col in self.STAT_COLS:
            proj[col] = proj[col] * proj.lvl
        return self._points(proj)

    def project(self, tg: pd.DataFrame, cand: pd.DataFrame, S: int, tilt: bool = True) -> pd.DataFrame:
        """Layers 3-6 for an arbitrary set of team rows (used for the live run and counterfactuals)."""
        c = self._allocate(cand, tg)
        b = self.betas.get(S, {"pos": 0, "depth": 0, "loc": 0})
        if not tilt:
            b = {"pos": 0.0, "depth": 0.0, "loc": 0.0}
        c = self._finish(c, b)
        c["lvl"] = [self.level.get((int(S), p), 1.0) for p in c.pos]
        for col in self.STAT_COLS:
            c[col] = c[col] * c.lvl
        return self._points(c)

    def counterfactuals(self, season: int, week: int) -> pd.DataFrame:
        """How many points each layer is worth to each player this week: re-run the engine with one
        ingredient neutralised at a time and take the difference."""
        m = (self.tgf.season == season) & (self.tgf.week == week)
        base_tg = self.tgf[m]
        cand = self.cand[(self.cand.season == season) & (self.cand.week == week)]
        full = self.proj[(self.proj.season == season) & (self.proj.week == week)].set_index("player_id")
        full = full["raw_ppr"] if "raw_ppr" in full.columns else full["fp_ppr"]      # layers explain the raw model
        out = pd.DataFrame({"fp": full})

        def go(tg, cand=cand, weather=True, tilt=True):
            t = self._predict_team(tg, season)
            if weather:
                t = self._weather(t)
            else:
                keep, self.wx = self.wx, None
                t = self._weather(t)
                self.wx = keep
            return self.project(t, cand, season, tilt).set_index("player_id").fp_ppr.reindex(out.index)
        out["wx"] = out.fp - go(base_tg, weather=False)
        out["tilt"] = out.fp - go(base_tg, tilt=False)
        nd = base_tg.copy()
        for c in ["f_db_d", "f_des_d", "f_ypt_d", "f_cr_d", "f_sack_d", "f_int_d", "f_ypc_d", "f_td_d", "d_proe",
                  "d_ptdf", "blitz_x", "press_x"]:
            nd[c] = 0.0
        for g_ in POSG:
            nd[f"F_{g_}"] = 1.0
        out["defense"] = out.fp - go(nd)
        nm = base_tg.copy()
        nm["implied"] = nm.o_pts
        nm["total"] = nm.o_pts + nm.lg_pts
        nm["spread"] = nm.o_pts - nm.lg_pts
        nm["abs_spread"] = nm.spread.abs()
        out["market"] = out.fp - go(nm)
        ci = cand.copy()
        hurt = ci.report_status.isin(["Out", "Doubtful", "Questionable"]) & (ci.pos != "QB")
        ci.loc[hurt, "p_play"] = np.maximum(ci.loc[hurt, "p_play"], 0.97)
        out["absences"] = out.fp - go(base_tg, cand=ci)
        return out.fillna(0.0)

    def run(self):
        tg = self._team_frame()
        self.tgf = self._fit_team(tg)                  # team predictions before weather
        tg = self._weather(self.tgf)
        self.tg = tg
        self.cand = self._player_frame(tg)
        c = self._allocate(self.cand, tg)
        self.betas = self._tilt_betas(c)
        first = c.season.min()          # the first season only warms the clocks up
        parts = [self._finish(c[c.season == S].copy(), b) for S, b in self.betas.items()
                 if S > first and (c.season == S).any()]
        self.proj = self._level_calibration(pd.concat(parts, ignore_index=True))
        self.kick = self._kickers(tg)
        self.dst = self._defenses(tg)
        return self
