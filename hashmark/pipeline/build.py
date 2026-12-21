"""End-to-end build: fetch -> weather lab -> engine -> back-test -> simulation -> site data.

    python hashmark/pipeline/build.py            # refresh current-season data and rebuild
    python hashmark/pipeline/build.py --offline  # rebuild from the local cache only
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).parent))
import data as D
import evaluate as EV
import consensus as CN
TKEYS = ["blitz", "box", "runshift", "lane", "pa", "screen", "depth", "pace", "gl", "script"]
import sim as SM
import weatherlab as WL
from features import DEPTHS, LOCS, decayed, asof
from model import Engine, POSG

SITE = Path(__file__).resolve().parents[1] / "site"
SIMP = SM.SimParams(n=6000, sig_pts=0.15, kappa_t=45.0, kappa_c=12.0, sig_player=0.15)
R = lambda v, n=2: None if v is None or not np.isfinite(v) else round(float(v), n)


def current_season() -> int:
    g = pd.read_csv(D.CACHE / "games.csv")
    g = g[(g.game_type == "REG") & g.result.notna()]
    return int(g.season.max())


# ----------------------------------------------------------------------------- weather for unplayed games
def inject_weather(e: Engine, season: int, week: int) -> dict:
    tg, g = e.tg0, e.games
    clim, clim_home = WL.climatology(pd.read_csv(D.CACHE / "games.csv"), None)
    info, tried, ok = {}, 0, 0
    up = g[(g.season == season) & (g.week >= week) & (g.week <= week + 1) & g.result.isna()]
    for _, r in up.iterrows():
        indoor = r.roof in ("dome", "closed")
        when = pd.Timestamp(f"{r.gameday} {r.gametime}", tz=ZoneInfo("America/New_York")).tz_convert("UTC")
        w = {"temp": 70.0, "wind": 0.0, "precip": 0.0, "source": "indoor"} if indoor else None
        ll = WL.STADIUMS.get(r.stadium_id)
        if w is None and ll and (tried < 2 or ok > 0):          # stop hammering an unreachable host
            tried += 1
            w = WL.forecast(ll[0], ll[1], when)
            ok += w is not None
        if w is None:
            month = pd.Timestamp(r.gameday).month
            if (r.stadium_id, month) in clim.index and clim.loc[(r.stadium_id, month)].n >= 3:
                c = clim.loc[(r.stadium_id, month)]
            elif (r.home_team, month) in clim_home.index:
                c = clim_home.loc[(r.home_team, month)]
            else:
                c = pd.Series({"temp": 55.0, "wind": 7.0, "n": 0})
            w = {"temp": float(c.temp), "wind": float(c.wind), "precip": 0.0, "source": "climatology", "n": int(c.n)}
        m = tg.game_id == r.game_id
        tg.loc[m, ["temp", "wind", "precip"]] = [w["temp"], w["wind"], w["precip"]]
        info[r.game_id] = w | {"kickoff_utc": when.strftime("%Y-%m-%dT%H:%MZ"), "lat": ll[0] if ll else None,
                               "lon": ll[1] if ll else None}
    return info


# ----------------------------------------------------------------------------- truth for K / DST
def kicker_truth(truth: pd.DataFrame) -> pd.DataFrame:
    k = truth[truth.position == "K"].copy()
    k["fp"] = (3 * (k.fg_made_0_19 + k.fg_made_20_29 + k.fg_made_30_39) + 4 * k.fg_made_40_49
               + 5 * (k.fg_made_50_59 + k.fg_made_60_) + k.pat_made)
    return k[["player_id", "season", "week", "fp"]]


def dst_truth(e: Engine) -> pd.DataFrame:
    rows = []
    for y in range(D.FIRST_SEASON, e.cs + 1):
        f = D.CACHE / f"st_{y}.csv"
        if not f.exists():
            D._dl(f"{D.REL}/stats_team/stats_team_week_{y}.csv", f)
        if f.exists():
            s = pd.read_csv(f)
            rows.append(s[s.season_type == "REG"])
    s = pd.concat(rows, ignore_index=True).fillna(0)
    s = s.merge(e.tg0[["game_id", "team", "pts_allowed"]], on=["game_id", "team"])
    s["fp"] = (s.def_sacks + 2 * s.def_interceptions + 2 * s.fumble_recovery_opp
               + 6 * (s.def_tds + s.special_teams_tds) + 2 * s.def_safeties + Engine.pa_points(s.pts_allowed))
    return s[["team", "season", "week", "fp"]]


def simple_eval(pred: pd.DataFrame, truth: pd.DataFrame, key: str, seasons) -> dict:
    d = pred.merge(truth.rename(columns={"fp": "a"}), on=[key, "season", "week"])
    t = truth.assign(g=1.0)
    h = decayed(t, key, ["fp", "g"], 400.0, 60.0, "_h")
    b = asof(d[[key, "season", "week"]], h, key, hl=400.0, gap=60.0)
    d["base"] = (b.fp_h / b.g_h.replace(0, np.nan)).to_numpy()
    d = d[d.season.isin(seasons) & (d.week >= 2)]
    d["base"] = d.base.fillna(d.fp)
    return {"n": int(len(d)), "model_mae": R(np.abs(d.fp - d.a).mean(), 3), "season_avg_mae": R(np.abs(d.base - d.a).mean(), 3),
            "model_rmse": R(np.sqrt(((d.fp - d.a) ** 2).mean()), 3), "season_avg_rmse": R(np.sqrt(((d.base - d.a) ** 2).mean()), 3),
            "model_r": R(np.corrcoef(d.fp, d.a)[0, 1], 3), "season_avg_r": R(np.corrcoef(d.base, d.a)[0, 1], 3),
            "bias": R((d.fp - d.a).mean(), 3)}


# ----------------------------------------------------------------------------- distribution calibration
def pit_table(e: Engine, weeks, n=350) -> pd.DataFrame:
    S = SM.SimParams(**{**SIMP.__dict__, "n": n})
    tr = e.truth.drop_duplicates(["player_id", "season", "week"]).set_index(["player_id", "season", "week"]).fp_ppr
    rows = []
    for se, w in weeks:
        r = SM.run_week(e.proj, e.tg, e.kick, e.dst, se, w, S)
        P = e.proj[(e.proj.season == se) & (e.proj.week == w)].set_index("player_id")
        for pid, (std, rec) in r["players"].items():
            if (pid, se, w) not in tr.index:
                continue
            x = std + rec
            x = x[np.isfinite(x)]
            pj = P.loc[pid]
            if len(x) < 60 or pj.fp_ppr < 5:
                continue
            xs = np.sort(x * (pj.fp_ppr / max(x.mean(), 0.1)))
            a = float(tr.loc[(pid, se, w)])
            rows.append((se, w, pid, pj.pos, pj.fp_ppr, a, float((xs <= a).mean()), xs))
        for (gid, team), g in r["games"].items():
            t = e.tg[(e.tg.game_id == gid) & (e.tg.team == team)].iloc[0]
            rows.append((se, w, team, "TEAM", t.implied, t.pts, float((g["pts"] <= t.pts).mean()), np.sort(g["pts"])))
    return pd.DataFrame(rows, columns=["season", "week", "id", "pos", "proj", "act", "pit", "draws"])


def coverage(pt: pd.DataFrame) -> dict:
    out = {}
    for pos, g in pt.groupby("pos"):
        if pos == "TEAM":
            continue
        lo, hi, med, pit = [], [], [], []
        for _, r in g.iterrows():
            xs = r.draws
            lo.append(np.quantile(xs, .1)); hi.append(np.quantile(xs, .9)); med.append(np.quantile(xs, .5))
            pit.append(float((xs <= r.act).mean()))
        lo, hi, med, pit = map(np.array, (lo, hi, med, pit))
        a = g.act.to_numpy()
        out[pos] = {"n": int(len(g)), "cov80": R(((a >= lo) & (a <= hi)).mean(), 3), "below_q10": R((a < lo).mean(), 3),
                    "above_q90": R((a > hi).mean(), 3), "below_median": R((a < med).mean(), 3),
                    "deciles": [R(v, 3) for v in np.histogram(pit, bins=10, range=(0, 1))[0] / len(pit)]}
    return out


# ----------------------------------------------------------------------------- export helpers
def team_profiles(e: Engine, season: int, week: int) -> dict:
    tg = e.tg[(e.tg.season == season) & (e.tg.week >= week) & ~e.tg.played].sort_values("week")
    off = tg.drop_duplicates("team").set_index("team")
    dfn = tg.drop_duplicates("opp").set_index("opp")
    teams = sorted(set(off.index) | set(dfn.index))
    O = {"plays": "o_plays", "proe": "o_proe", "pts": "o_pts", "ypt": "o_ypt", "ypc": "o_ypc", "adot": "o_adot",
         "pa_rate": "o_par", "motion": "o_motr", "screen": "o_scrnr", "shotgun": "o_sg", "no_huddle": "o_nh",
         "epa_pass": "o_epa_p", "epa_rush": "o_epa_r", "press_allowed": "o_pressr", "sack_rate": "o_sackr",
         "int_rate": "o_intr", "rz_td": "o_rztd", "tgs_WR": "o_tgs_WR", "tgs_TE": "o_tgs_TE", "tgs_RB": "o_tgs_RB",
         "qb_run": "o_desqb", "stuffed": "o_stuffr"}
    Dm = {"blitz": "d_blitzr", "pressure": "d_pressr", "sack_rate": "d_sackr", "int_rate": "d_intr",
          "box_avg": "d_boxavg", "box8": "d_box8r", "box_light": "d_boxltr", "adot": "d_adot", "deep_rate": "d_deepr",
          "stuff": "d_stuffr", "expl_run": "d_explr", "expl_pass": "d_explp", "epa_pass": "d_epa_p", "epa_rush": "d_epa_r",
          "epa_blitz": "d_epa_bl", "proe": "d_proe", "rz_td": "d_rztd", "ypt": "d_ypt", "ypc": "d_ypc", "pts": "d_pts",
          "ypc_box8": "d_ypc_box8", "ypc_light": "d_ypc_boxlt",
          "adj_ypt": "R_ypt", "adj_ypc": "R_ypc", "adj_td": "R_td", "adj_pts": "R_pts", "adj_sack": "R_sack",
          "adj_int": "R_int", "adj_press": "R_press", "adj_plays": "R_plays",
          "funnel_WR": "F_WR", "funnel_TE": "F_TE", "funnel_RB": "F_RB", "tgs_WR": "d_tgs_WR", "tgs_TE": "d_tgs_TE",
          "tgs_RB": "d_tgs_RB"} | {f"cell_{c}": f"A_{c}" for c in POSG + DEPTHS + LOCS}
    out = {}
    for t in teams:
        o = {k: R(off.loc[t, c], 4) for k, c in O.items()} if t in off.index else {}
        d = {k: R(dfn.loc[t, c], 4) for k, c in Dm.items()} if t in dfn.index else {}
        row = off.loc[t] if t in off.index else None
        out[t] = {"off": o, "def": d, "coach": None if row is None else row.coach,
                  "qb": None if row is None else row.qb_name}
    # ranks (1 = highest value) for every metric so the site can phrase tendencies
    for side in ("off", "def"):
        keys = sorted({k for t in out.values() for k in t[side]})
        for k in keys:
            v = pd.Series({t: out[t][side].get(k) for t in teams}, dtype=float)
            rk = v.rank(ascending=False, method="min")
            for t in teams:
                if np.isfinite(v[t]):
                    out[t][side + "_rank"] = out[t].get(side + "_rank", {}) | {k: int(rk[t])}
    return out


def dvp_table(e: Engine, season: int) -> dict:
    """Schedule-adjusted points allowed by position: how far opposing players finished above or
    below their own recent norm when they faced this defence (per player-game, this season)."""
    b = EV.baselines(e.truth)
    t = e.truth[(e.truth.season == season) & e.truth.position.isin(["QB", "RB", "WR", "TE"])]
    d = t[["player_id", "season", "week", "position", "opponent_team", "fp_ppr"]].merge(b, on=["player_id", "season", "week"])
    d = d[d.b_ewm >= 6]
    d["over"] = d.fp_ppr - d.b_ewm
    g = d.groupby(["opponent_team", "position"]).agg(over=("over", "mean"), n=("over", "size"), sd=("over", "std")).reset_index()
    g["shrunk"] = g.over * g.n / (g.n + 25)
    g["rank"] = g.groupby("position").shrunk.rank(ascending=False, method="min")
    out = {}
    for _, r in g.iterrows():
        out.setdefault(r.opponent_team, {})[r.position] = {"over": R(r.over, 2), "shrunk": R(r.shrunk, 2), "n": int(r.n),
                                                           "rank": int(r["rank"])}
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--offline", action="store_true")
    ap.add_argument("--week", type=int, default=None)
    a = ap.parse_args()
    t0 = time.time()
    D.CACHE.mkdir(parents=True, exist_ok=True)
    if not a.offline:
        if not (D.CACHE / "games.csv").exists():
            D._dl(D.GAMES_URL, D.CACHE / "games.csv")
        D._dl(D.GAMES_URL, D.CACHE / "games.csv", force=True)
        D.fetch(current_season(), refresh_current=True)
        import live
        g0 = pd.read_csv(D.CACHE / "games.csv")
        g0 = g0[(g0.season == current_season()) & (g0.game_type == "REG") & g0.result.isna()]
        if len(g0):
            wk0 = a.week or int(g0.week.min())
            try:                                              # pull the consensus first: its status flags feed the injury list
                CN._week(current_season(), wk0, CN._idmap(), fresh=True)
            except Exception as ex:
                print("      consensus pull failed:", ex, flush=True)
            print("      live:", live.fetch(current_season(), wk0), flush=True)
    cs = current_season()
    print(f"[1/7] season {cs}: loading plays", flush=True)
    e = Engine(cs, verbose=False)
    lab = WL.fit(cs, e.tg0)
    e.wx = WL.model_coefs(lab)
    g = e.games[e.games.season == cs]
    unplayed = g[g.result.isna()]
    week = a.week or (int(unplayed.week.min()) if len(unplayed) else int(g.week.max()))
    wxinfo = inject_weather(e, cs, week)
    print(f"[2/7] projecting week {week}", flush=True)
    e.run()

    # ---------------- accuracy (walk-forward)
    print("[3/7] back-test", flush=True)
    seasons = [s for s in sorted(e.proj.season.unique()) if s >= D.FIRST_SEASON + 2]
    acc = {}
    for fmt in ("ppr", "half", "std"):
        acc[fmt] = {}
        for S in seasons:
            sc = EV.score(e.proj, e.truth, [S], col="fp_" + fmt)
            acc[fmt][int(S)] = [{k: (v if isinstance(v, str) else (int(v) if k == "n" else R(v, 3))) for k, v in r.items()}
                                for r in sc.to_dict("records")]
    sc = EV.score(e.proj, e.truth, seasons)
    all_row = sc[sc.pos == "ALL"].iloc[0]

    # ---------------- outside benchmark + blend (weights learned from earlier weeks only)
    bench, tac_layer, flab, crowd, espn, jw = None, None, None, None, None, None
    calls_out, calls_map, bold_out = None, {}, None
    cons_bad = []
    try:
        cons = CN.load(cs, week, offline=a.offline)
        cons_bad = [x for x in cons.attrs.get("bad", []) if (x["season"], x["week"]) == (cs, week)]
        if cons.attrs.get("bad"):
            print("      consensus dropped as implausible:", cons.attrs["bad"], flush=True)
        j = CN.attach(e.proj, cons)
        assert len(j) == len(e.proj)
        xs_pre = None
        if cons_bad:                                          # a broken feed: ESPN's projection stands in as the anchor for that team
            import crowd as CR
            xs_pre = CR.espn_load(cs, week, offline=a.offline)
            j, n_sub = CN.substitute(j, xs_pre, cons_bad)
            for x in cons_bad:
                x["espn_rows"] = n_sub.get(x["team"], 0)
            print("      consensus replaced by ESPN:", n_sub, flush=True)
        j, binfo = CN.blend(j, e.truth, cs, week)
        try:                                                  # second outside opinion: expert consensus ranking -> points
            import crowd as CR
            j = CR.attach(j, CR.load(cs, week, offline=a.offline))
            crowd = CR.summary(j, cs, week)
            j, cinfo = CR.blend(j, cs, week)
            crowd.update(cinfo)
            print("      crowd:", crowd, flush=True)
        except Exception as ex:
            crowd = None
            print("      crowd skipped:", repr(ex), flush=True)
        try:                                                  # third outside opinion: ESPN's projection, same step, on watch
            import crowd as CR
            xs = xs_pre if xs_pre is not None else CR.espn_load(cs, week, offline=a.offline)
            j = CR.espn_attach(j, xs)
            espn = CR.espn_summary(j, cs, week, xs.attrs.get("fresh"))
            jx, xinfo = CR.step(j, cs, week, "es_ppr", "es_ok", "es")
            espn.update(xinfo)
            espn["fresh_check"] = CR.espn_fresh(jx, xinfo)
            relx = (jx.act.notna() & jx.c_ppr.notna() & ((jx.fp_ppr >= 5) | (jx.c_ppr >= 5)) & (jx.week >= 2) & (jx.season >= CN.FIRST) & jx.bw.notna()).to_numpy()
            gx = pd.DataFrame({"s": jx.season[relx], "w": jx.week[relx], "d": ((j.fin_ppr - j.act).abs() - (jx.fin_ppr - jx.act).abs())[relx]}).groupby(["s", "w"]).d.mean()
            espn["all"] = {"n": int(relx.sum()), "before": R((j.fin_ppr - j.act).abs()[relx].mean(), 4), "after": R((jx.fin_ppr - jx.act).abs()[relx].mean(), 4),
                           "weeks_better": int((gx > 1e-9).sum()), "weeks_worse": int((gx < -1e-9).sum()), "weeks": int(len(gx))}
            espn["live"], espn["bar"] = bool(CR.ESPN_LIVE), CR.ESPN_BAR
            espn["shadow_n"] = int((jx[(jx.season == cs) & (jx.week == week)].es_adj != 0).sum())
            if CR.ESPN_LIVE:
                j = jx
                j["es_shadow"] = j.es_adj
            else:                                             # measured and shown, but the number does not move
                j["es_adj"], j["es_shadow"] = 0.0, jx.es_adj.to_numpy()
            print("      espn:", espn, flush=True)
        except Exception as ex:
            espn = None
            print("      espn skipped:", repr(ex), flush=True)
        try:                                                  # layer 9: tactics, weighted and gated by their own record
            import tactics as TC
            tout, tinfo, tlive = TC.layer(j, cs, week, e.games)
            rr_ = (tout.tac_adj / j.fin_ppr.where(j.fin_ppr > 0.5)).fillna(0).to_numpy()
            for f in ("ppr", "half", "std"):
                j["fin_" + f] = j["fin_" + f] * (1 + rr_)
            for c_ in tout.columns:
                j[c_] = tout[c_].to_numpy()
            tac_layer = {"info": tinfo, "live": tlive}
            print("      tactics layer:", {k: v for k, v in tinfo.items() if k != "coef"}, flush=True)
        except Exception as ex:
            print("      tactics layer skipped:", repr(ex), flush=True)
        try:                                                  # layer 10: factor lab, only week-by-week proven factors move the number
            import factors as FL
            FL.fetch(cs, refresh=not a.offline)
            fout, flab, fnotes = FL.study(j.reset_index(drop=True), e.truth, cs, week)
            rr_ = (fout.fl_adj / j.fin_ppr.where(j.fin_ppr > 0.5)).fillna(0).to_numpy()
            for f in ("ppr", "half", "std"):
                j["fin_" + f] = j["fin_" + f] * (1 + rr_)
            j["fl_adj"], j["fl_raw"] = fout.fl_adj.to_numpy(), fout.fl_raw.to_numpy()
            nt = np.full(len(j), None, dtype=object)
            for i_, v_ in fnotes.items():
                nt[i_] = v_
            j["fl_note"] = nt
            print("      factor lab:", flab["score"], flab["gate"], flush=True)
        except Exception as ex:
            flab = None
            print("      factor lab skipped:", repr(ex), flush=True)
        try:                                                  # our own calls: lists measured against the consensus; none moves the number
            import roles as RO
            import calls as CA
            jj = j.reset_index(drop=True)
            rinfo, rper = RO.study(jj, e.truth, cs, week)
            tables = CA._games(cs)
            cinfo, cper = CA.study(jj, e.truth, cs, week, rper, tables)
            calls_out = {"roles": rinfo, **cinfo}
            calls_map = CA.player_map(cper, rper, cs, week)
            print("      calls:", {"conv": (calls_out["conv"]["record"]["all"] or {}).get("hit"), "brk_call": calls_out["brk"]["call"],
                                   "sneak": calls_out["roles"]["record"]["sneak"], "marked": len(calls_map)}, flush=True)
            try:                                              # bold takes: where our own number and the consensus disagree most; moves nothing
                import bold as BD
                gw = e.games[(e.games.season == cs) & (e.games.week == week)]
                kick = {r.game_id: pd.Timestamp(f"{r.gameday} {r.gametime}", tz=ZoneInfo("America/New_York")).tz_convert("UTC").strftime("%Y-%m-%dT%H:%MZ")
                        for r in gw.itertuples()}
                bold_out, bmarks = BD.study(jj, e.truth, cs, week, rper, cper, tables, kick=kick, cons_at=CN.pulled_at(cs, week), write_log=a.week is None)
                for pid_, v_ in bmarks.items():
                    calls_map.setdefault(pid_, {})["bd"] = v_
                print("      bold:", {sd: ([x["name"] for x in bold_out[sd]["live"]], bold_out[sd]["rec"]["all"]["hits"], bold_out[sd]["rec"]["all"]["exp"])
                                      for sd in ("boom", "bust")}, "record", bold_out["log"], flush=True)
            except Exception as ex:
                bold_out = None
                print("      bold skipped:", repr(ex), flush=True)
        except Exception as ex:
            calls_out, calls_map, bold_out = None, {}, None
            print("      calls skipped:", repr(ex), flush=True)
        bench = CN.scoreboard(j, EV.baselines(e.truth), cs, week)
        jw = j[["player_id", "season", "week", "game_id", "full_name", "pos", "team", "opp", "fin_ppr", "c_ppr", "fp_ppr", "act", "bw"]].copy()
        bench["blend"] = binfo
        bench["crowd"] = crowd
        bench["espn"] = espn
        e.proj = e.proj.reset_index(drop=True)
        for f in ("ppr", "half", "std"):
            e.proj["raw_" + f] = e.proj["fp_" + f]
            e.proj["fp_" + f] = j["fin_" + f].to_numpy()
        for c_ in [c for c in j.columns if c.startswith(("c_", "tac_", "tf_", "tc_", "fl_", "e_", "es_"))]:
            e.proj[c_] = j[c_].to_numpy()
        print("      benchmark:", {k: bench["all"][k]["mae"] for k in ("raw", "cons", "final", "naive")}, bench["weeks_won"], binfo, flush=True)
    except Exception as ex:
        print("      benchmark skipped:", repr(ex), flush=True)
        cons = None
        for f in ("ppr", "half", "std"):
            e.proj["raw_" + f] = e.proj["fp_" + f]
    kt, dt = kicker_truth(e.truth), dst_truth(e)
    kd = e.kick.assign(fp=e.kick.fp)[["player_id", "season", "week", "fp"]]
    dd = e.dst.copy()
    # expected points-allowed bonus as a function of the opponent's implied total, from earlier seasons
    hp = e.tg[e.tg.played & (e.tg.season < cs) & e.tg.implied.notna()]
    tier_fit = np.polyfit(hp.implied, Engine.pa_points(hp.pts), 2)
    dd["fp"] = (dd.sacks + 2 * dd.ints + 2 * dd.fr + 6 * dd.dtd + 2 * dd.saf + np.polyval(tier_fit, dd.pa.fillna(22)))
    hb = dd.merge(dt.rename(columns={"fp": "a"}), on=["team", "season", "week"])
    hb = hb[hb.season < cs]
    dd["fp"] = dd.fp - (float((hb.fp - hb.a).mean()) if len(hb) > 200 else 0.0)   # level from earlier seasons only
    e.dst = dd
    acc_k = simple_eval(kd, kt, "player_id", seasons)
    acc_d = simple_eval(dd[["team", "season", "week", "fp"]], dt, "team", seasons)
    ck = cd = None
    if cons is not None and bench is not None:
        try:
            ck = cons[(cons.pos == "K") & cons.key.notna()].rename(columns={"key": "player_id", "k_fp": "fp"})[
                ["player_id", "season", "week", "fp"]].drop_duplicates(["player_id", "season", "week"])
            cd = cons[cons.pos == "DST"].assign(team=lambda x: x.key.str[4:], fp=lambda x: x.d_sack + 2 * x.d_int + 2 * x.d_fr
                                               + 6 * x.d_td + np.polyval(tier_fit, x.d_pa.fillna(22)))[
                ["team", "season", "week", "fp"]].drop_duplicates(["team", "season", "week"])
            bench["k"] = CN.simple_h2h(kd, ck, kt, "player_id", seasons, cs, week)
            bench["dst"] = CN.simple_h2h(dd[["team", "season", "week", "fp"]], cd, dt, "team", seasons, cs, week)
            print("      K h2h:", bench["k"], "\n      DST h2h:", bench["dst"], flush=True)
        except Exception as ex:
            print("      K/DST benchmark skipped:", repr(ex), flush=True)
    # weekly series for the current season
    tr = e.truth[["player_id", "season", "week", "fp_ppr"]].rename(columns={"fp_ppr": "a"})
    hist = e.proj[(e.proj.season == cs) & (e.proj.week < week)].merge(tr, on=["player_id", "season", "week"]) \
        .merge(EV.baselines(e.truth), on=["player_id", "season", "week"], how="left")
    hist["b_ewm"] = hist.b_ewm.fillna(hist.fp_ppr)
    wk = []
    for w, h in hist[hist.fp_ppr >= 5].groupby("week"):
        wk.append({"week": int(w), "n": int(len(h)), "model": R(np.abs(h.fp_ppr - h.a).mean(), 3),
                   "naive": R(np.abs(h.b_ewm - h.a).mean(), 3)})

    # ---------------- distribution calibration
    print("[4/7] calibrating distributions", flush=True)
    pt_cur = pit_table(e, [(cs, w) for w in range(2, week)])
    cal = {"players": coverage(pt_cur),
           "note": f"{cs} weeks 2-{week - 1}; simulation settings were fixed before these games were scored"}
    report, band_k, ptrack = None, {}, {}
    try:
        import report as RP
        report, band_k = RP.season(hist, pt_cur, cs, week)
        report["anatomy"] = RP.anatomy(hist, pt_cur, e.truth, cs, week)
        ptrack = report["anatomy"].pop("players")
        try:                                                  # first-principles floor: the part of the error that is dice
            report["anatomy"]["floor"] = RP.floor(hist, e.truth, e.p, cs)
            print("      dice floor:", {k: v for k, v in report["anatomy"]["floor"]["all"].items() if k != "parts"}, flush=True)
        except Exception as ex:
            print("      dice floor skipped:", repr(ex), flush=True)
        print("      anatomy:", report["anatomy"].get("likely"), report["anatomy"]["source"]["all"], report["anatomy"].get("conf", {}).get("top10"), report["anatomy"].get("player_spread"), flush=True)
        print("      season report:", {k: report.get(k) for k in ("n", "ceiling", "tier_all")}, report.get("range", {}).get("cov90"),
              (report.get("decision") or {}).get("acc"), (report.get("decision") or {}).get("thr90"), flush=True)
    except Exception as ex:
        print("      season report skipped:", repr(ex), flush=True)
    tm = pt_cur[pt_cur.pos == "TEAM"]
    cal["team_points"] = {"n": int(len(tm)), "implied": R(tm.proj.mean()), "actual": R(tm.act.mean()),
                          "mae_vs_implied": R(np.abs(tm.proj - tm.act).mean()),
                          "below_q10": R((tm.pit < .1).mean(), 3), "above_q90": R((tm.pit > .9).mean(), 3)}

    # ---------------- live simulation
    print("[5/7] simulating", flush=True)
    sims = SM.run_week(e.proj, e.tg, e.kick, e.dst, cs, week, SIMP)
    cf = e.counterfactuals(cs, week)
    P = e.proj[(e.proj.season == cs) & (e.proj.week == week)].copy()
    P = P[(P.p_play > 0.02) & ((P.fp_ppr >= 1.2) | (P.is_qb1 == 1))]
    keep = SIMP.keep

    truth_c = e.truth[e.truth.season == cs]
    logs = {pid: gdf.sort_values("week").tail(6) for pid, gdf in truth_c.groupby("player_id")}
    snap = e.pg[e.pg.season == cs].set_index(["player_id", "week"]).snap_pct
    snap = snap[~snap.index.duplicated()]
    base = EV.baselines(e.truth)
    season_avg = truth_c.groupby("player_id").agg(g=("fp_ppr", "size"), ppr=("fp_ppr", "mean"), half=("fp_half", "mean"),
                                                   std=("fp_std", "mean"))
    head = e.rost.dropna(subset=["headshot_url"]).drop_duplicates("player_id", keep="last").set_index("player_id").headshot_url

    players = []
    for _, p in P.iterrows():
        pid = p.player_id
        std, rec = sims["players"].get(pid, (np.zeros(SIMP.n), np.zeros(SIMP.n)))
        act = np.isfinite(std)
        tot = np.where(act, std + rec, np.nan)
        m = np.nanmean(tot) if act.any() else 0.0
        k = p.fp_ppr / m if m > 0.2 else 1.0
        tot_c = tot * k
        rec_c = np.where(act, rec * k, np.nan)
        std_c = tot_c - rec_c
        d_std = np.where(act[:keep], np.round(std_c[:keep] * 10), -999).astype(int).tolist()
        d_rec = np.where(act[:keep], np.round(rec_c[:keep] * 10), 0).astype(int).tolist()
        qs = {}
        if act.any():
            for f, w in (("ppr", 1.0), ("half", 0.5), ("std", 0.0)):
                q5, q10, q25, q50, q75, q90, q95 = np.nanpercentile(std_c + w * rec_c, [5, 10, 25, 50, 75, 90, 95])
                kb = band_k.get(p.pos, 1.0)                       # conformal width of the 90% band, from this season's record
                qs[f] = {"q10": R(q10, 1), "q25": R(q25, 1), "q50": R(q50, 1), "q75": R(q75, 1), "q90": R(q90, 1),
                         "lo90": R(max(q50 - kb * (q50 - q5), 0), 1), "hi90": R(q50 + kb * (q95 - q50), 1)}
                mc_, mp_ = RP.mode_window(std_c + w * rec_c)
                mu_ = float(np.nanmean(std_c + w * rec_c))
                qs[f].update({"ml": R(mc_, 1), "mlp": R(mp_, 3), "p3": R(float(np.nanmean(np.abs(std_c + w * rec_c - mu_) <= 3)), 3)})
        lg = []
        for _, r in (logs[pid].iterrows() if pid in logs else []):
            lg.append({"w": int(r.week), "opp": r.opponent_team, "ppr": R(r.fp_ppr, 1), "std": R(r.fp_std, 1),
                       "tg": int(r.targets), "rec": int(r.receptions), "ry": int(r.receiving_yards),
                       "car": int(r.carries), "ru": int(r.rushing_yards), "py": int(r.passing_yards),
                       "td": int(r.passing_tds + r.rushing_tds + r.receiving_tds),
                       "snap": R(snap.get((pid, int(r.week)), np.nan), 2)})
        c = cf.loc[pid] if pid in cf.index else None
        sa = season_avg.loc[pid] if pid in season_avg.index else None
        has_c = ("c_ppr" in P.columns) and pd.notna(p.c_ppr)
        has_t = ("tf_blitz" in P.columns) and pd.notna(p.tf_blitz)
        tadj = float(p.tac_adj) if has_t else 0.0
        has_f = "fl_adj" in P.columns and pd.notna(p.fl_adj)
        fadj = float(p.fl_adj) if has_f else 0.0
        has_e = "e_rank" in P.columns and pd.notna(p.e_rank)
        cadj = float(p.e_adj) if has_e and "e_adj" in P.columns and pd.notna(p.e_adj) else 0.0
        has_x = "es_ppr" in P.columns and pd.notna(p.es_ppr)
        xadj = float(p.es_adj) if has_x and "es_adj" in P.columns and pd.notna(p.es_adj) else 0.0
        sc_ = float(np.clip(p.fp_ppr / p.raw_ppr, 0.25, 2.5)) if p.raw_ppr > 0.5 else 1.0
        players.append({
            "id": pid, "name": p.full_name, "pos": p.pos, "team": p.team, "opp": p.opp, "home": int(p.home),
            "game": p.game_id, "img": head.get(pid), "qb1": int(p.is_qb1),
            "status": None if pd.isna(p.report_status) else p.report_status,
            "injury": None if pd.isna(p.report_primary_injury) else p.report_primary_injury,
            "stale": int(p.stale_inj), "p_play": R(p.p_play, 2),
            "proj": {"ppr": R(p.fp_ppr), "half": R(p.fp_half), "std": R(p.fp_std)},
            "raw": {"ppr": R(p.raw_ppr), "half": R(p.raw_half), "std": R(p.raw_std),
                    "st": {"pa": R(p.pass_att, 1), "py": R(p.pass_yds, 1), "ptd": R(p.pass_td), "int": R(p.ints),
                           "ra": R(p.rush_att, 1), "ry": R(p.rush_yds, 1), "rtd": R(p.rush_td), "tg": R(p.tgt, 1),
                           "rec": R(p.rec, 1), "rcy": R(p.rec_yds, 1), "rctd": R(p.rec_td)}},
            "cons": None if not has_c else {
                "ppr": R(p.c_ppr), "half": R(p.c_half), "std": R(p.c_std),
                "st": {"pa": R(p.c_patt, 1), "py": R(p.c_passyd, 1), "ptd": R(p.c_passtd), "int": R(p.c_int),
                       "ra": R(p.c_car, 1), "ry": R(p.c_rushyd, 1), "rtd": R(p.c_rushtd), "tg": R(p.c_tgt, 1),
                       "rec": R(p.c_rec, 1), "rcy": R(p.c_recyd, 1), "rctd": R(p.c_rectd)}},
            "q": qs,
            "trk": ptrack.get(pid),
            # stat line of the raw model, rescaled so that it adds up to the final (blended) points
            "st": {"pa": R(p.pass_att, 1), "pc": R(p.pass_cmp, 1), "py": R(p.pass_yds * sc_, 1), "ptd": R(p.pass_td * sc_),
                   "int": R(p.ints), "ra": R(p.rush_att * sc_, 1), "ry": R(p.rush_yds * sc_, 1), "rtd": R(p.rush_td * sc_),
                   "tg": R(p.tgt * sc_, 1), "rec": R(p.rec * sc_, 1), "rcy": R(p.rec_yds * sc_, 1), "rctd": R(p.rec_td * sc_),
                   "fum": R(p.fum)},
            "use": {"tsh": R(p.tshare, 3), "tsh_base": R(p.t_share, 3), "csh": R(p.cshare, 3), "csh_base": R(p.c_share, 3),
                    "tsh_s": R(p.tsh_s, 3), "tsh_l": R(p.tsh_l, 3), "csh_s": R(p.csh_s, 3), "csh_l": R(p.csh_l, 3),
                    "snap_s": R(p.snp_s, 3), "snap_l": R(p.snp_l, 3), "adot": R(p.adot, 1),
                    "ypt": R(p.ypt), "cr": R(p.cr, 3), "ypc": R(p.ypc), "sk_ypt": R(p.sk_ypt, 3), "sk_ypc": R(p.sk_ypc, 3),
                    "ez_pg": R(p.ez_tg_l / max(p.g_l, .5)), "gl_pg": R(p.gl_car_l / max(p.g_l, .5)),
                    "rz_tg_pg": R(p.rz_tg_l / max(p.g_l, .5)), "rz_car_pg": R(p.rz_car_l / max(p.g_l, .5)),
                    "depth": [R(p[f"pd_{d}"], 3) for d in DEPTHS], "side": [R(p[f"pl_{l}"], 3) for l in LOCS]},
            "mt": {"tilt": R(p.tilt, 4), "pos": R(p.mt_pos, 4), "depth": R(p.mt_depth, 4), "side": R(p.mt_loc, 4)},
            "why": None if c is None else {"market": R(c.market), "defense": R(c.defense), "tilt": R(c.tilt),
                                           "weather": R(c.wx), "absences": R(c.absences),
                                           "consensus": R(p.fp_ppr - p.raw_ppr - tadj - fadj - cadj - xadj), "crowd": R(cadj), "espn": R(xadj),
                                           "tactics": R(tadj), "factors": R(fadj)},
            "ecr": None if not has_e else {"rank": R(p.e_rank, 1), "sd": R(p.e_sd, 1), "pts": R(p.e_pts, 1), "adj": R(cadj), "date": p.e_date,
                                           "ok": bool(p.e_ok), "thin": bool(getattr(p, "e_thin", False)), "late": bool(getattr(p, "e_late", False))},
            "espn": None if not has_x else {"pts": R(p.es_ppr, 1), "adj": R(xadj), "ok": bool(p.es_ok),
                                            "sh": R(float(p.es_shadow)) if "es_shadow" in P.columns and pd.notna(p.es_shadow) else 0.0},
            "fl": None if not has_f else {"adj": R(p.fl_adj), "raw": R(p.fl_raw), **(p.fl_note if isinstance(p.fl_note, dict) else {})},
            "tac": None if not has_t else {"adj": R(p.tac_adj), "raw": R(p.tac_raw),
                                            "f": {k: R(p["tf_" + k], 4) for k in TKEYS}, "c": {k: R(p["tc_" + k]) for k in TKEYS}},
            "avg": None if sa is None else {"g": int(sa.g), "ppr": R(sa.ppr, 1), "half": R(sa.half, 1), "std": R(sa["std"], 1)},
            "log": lg, "d": d_std, "r": d_rec, "calls": calls_map.get(pid),
        })

    K = e.kick[(e.kick.season == cs) & (e.kick.week == week)]
    for _, k in K.iterrows():
        x = sims["kickers"].get(k.player_id)
        if x is None:
            continue
        x = x * (k.fp / max(x.mean(), .1))
        v = R(k.fp)
        players.append({"id": k.player_id, "name": e.name.get(k.player_id, "K"), "pos": "K", "team": k.team, "opp": k.opp,
                        "home": int(e.tg[(e.tg.game_id == k.game_id) & (e.tg.team == k.team)].home.iloc[0]),
                        "game": k.game_id, "img": head.get(k.player_id), "qb1": 0, "status": None, "injury": None,
                        "stale": 0, "p_play": 1.0, "proj": {"ppr": v, "half": v, "std": v},
                        "q": {f: {q: R(np.percentile(x, int(q[1:])), 1) for q in ("q10", "q25", "q50", "q75", "q90")}
                              for f in ("ppr", "half", "std")},
                        "st": {"fgm": R(k.fgm), "fga": R(k.t_fga), "xpm": R(k.xpm), "dist": R(k.avg_dist, 1)},
                        "log": [], "d": np.round(x[:keep] * 10).astype(int).tolist(), "r": [0] * keep})
    Dd = e.dst[(e.dst.season == cs) & (e.dst.week == week)]
    for _, d in Dd.iterrows():
        x = sims["dst"].get(d.team)
        if x is None:
            continue
        v = R(0.5 * d.fp + 0.5 * x.mean())
        x = x + (v - x.mean())
        players.append({"id": "DST_" + d.team, "name": d.team + " D/ST", "pos": "DST", "team": d.team, "opp": d.opp,
                        "home": int(e.tg[(e.tg.game_id == d.game_id) & (e.tg.team == d.team)].home.iloc[0]),
                        "game": d.game_id, "img": None, "qb1": 0, "status": None, "injury": None, "stale": 0, "p_play": 1.0,
                        "proj": {"ppr": v, "half": v, "std": v},
                        "q": {f: {q: R(np.percentile(x, int(q[1:])), 1) for q in ("q10", "q25", "q50", "q75", "q90")}
                              for f in ("ppr", "half", "std")},
                        "st": {"sk": R(d.sacks), "int": R(d.ints), "fr": R(d.fr), "td": R(d.dtd), "pa": R(d.pa, 1)},
                        "log": [], "d": np.round(x[:keep] * 10).astype(int).tolist(), "r": [0] * keep})

    # ---------------- games
    print("[6/7] exporting", flush=True)
    T = e.tg[(e.tg.season == cs) & (e.tg.week == week)]
    games = []
    for gid, gg in T.groupby("game_id", sort=False):
        gg = gg.sort_values("home")
        if len(gg) != 2:
            continue
        aw, hm = gg.iloc[0], gg.iloc[1]
        sp = sims["games"]
        pa_, ph_ = sp.get((gid, aw.team)), sp.get((gid, hm.team))
        side = []
        for t, s_ in ((aw, pa_), (hm, ph_)):
            side.append({
                "team": t.team, "qb": t.qb_name, "coach": t.coach, "implied": R(t.implied, 1), "rest": int(t.rest),
                "db": R(t.t_db, 1), "runs": R(t.t_des, 1), "plays": R(t.t_db + t.t_des, 1),
                "pass_rate": R(t.t_db / (t.t_db + t.t_des), 3), "ypt": R(t.t_ypt), "cr": R(t.t_cr, 3), "ypc": R(t.t_ypc),
                "td": R(t.t_td), "ptd_share": R(t.t_ptdf, 3), "sack_rate": R(t.t_sackr, 3), "int_rate": R(t.t_intr, 4),
                "scr_rate": R(t.t_scr, 3), "fga": R(t.t_fga),
                "pass_yds": R(t.t_db * t.t_tpd * t.t_ypt, 0), "rush_yds": R(t.t_des * t.t_ypc + t.t_db * t.t_scr * t.q_yscr, 0),
                "wm": {"ypt": R(t.wm_ypt, 4), "cr": R(t.wm_cr, 4), "db": R(t.wm_db, 4)},
                "qb_blitz_delta": R(t.q_blitz_delta, 3), "qb_adot": R(t.q_adot, 1), "qb_n": R(t.q_n, 0),
                "blitz_x": R(t.blitz_x, 4), "press_x": R(t.press_x, 4),
                "pts": None if s_ is None else {q: R(np.percentile(s_["pts"], int(q[1:])), 0) for q in ("q10", "q50", "q90")},
            })
        win = None
        if pa_ is not None and ph_ is not None:
            dlt = ph_["pts"] - pa_["pts"]
            win = R((dlt > 0).mean() + 0.5 * (dlt == 0).mean(), 3)
        w = wxinfo.get(gid, {})
        games.append({"id": gid, "away": aw.team, "home": hm.team, "day": hm.weekday, "date": hm.gameday,
                      "time": hm.gametime, "kickoff": w.get("kickoff_utc"), "spread_home": R(hm.spread, 1),
                      "total": R(hm.total, 1), "has_line": bool(hm.has_line), "div": int(hm.div_game), "roof": hm.roof,
                      "surface": hm.surface, "stadium": hm.stadium, "lat": w.get("lat"), "lon": w.get("lon"),
                      "wx": {"temp": R(hm.temp, 0), "wind": R(hm.wind, 0), "precip": R(hm.precip, 0),
                             "source": w.get("source", "n/a"), "gust": R(w.get("gust", np.nan), 0),
                             "precip_prob": R(w.get("precip_prob", np.nan), 0)},
                      "home_win": win, "sides": side})

    weekly = None
    try:                                                      # weekly scorecard: archive what the site shows before each kickoff
        import weekly as WK
        arch = WK.load()
        if a.week is None:
            n_arch = WK.update(arch, cs, week, players, games)
            WK.save(arch)
            print(f"      archive: {n_arch} rows written for {cs} wk {week}", flush=True)
        weekly = WK.card(jw, arch, cs, week, set(unplayed.week.astype(int))) if jw is not None else None
        if weekly:
            print("      weekly:", weekly["season_sum"], [(x["w"], x["n"], x["arch"]) for x in weekly["weeks"]][-4:], flush=True)
    except Exception as ex:
        print("      weekly skipped:", repr(ex), flush=True)
    track = hist[hist.fp_ppr >= 7][["week", "player_id", "full_name", "pos", "team", "opp", "fp_ppr", "a"]]
    track = [[int(r.week), r.full_name, r.pos, r.team, r.opp, R(r.fp_ppr, 1), R(r.a, 1)] for r in track.itertuples()]
    last_inj = e.inj[e.inj.season == cs].week.max()
    last_rost = e.rost[e.rost.season == cs].week.max()
    played = g[g.result.notna()]
    models = {nm: e.models[(cs, nm)].describe() for nm in e.TEAM_SPECS}
    for k in ("tshare_WR", "tshare_TE", "tshare_RB", "cshare_RB"):
        if (cs, k) in e.models:
            models[k] = e.models[(cs, k)].describe()
    tac = None
    try:
        import tactics
        tac = tactics.build(cs, week, e.games)
        if tac_layer:
            tac["layer"] = tac_layer["info"]
            S_ = tac_layer["live"].get("S")
            if S_:
                tac["sp"] = {tm: {"yb": R(S_["yb"][tm], 2), "yn": R(S_["yn"][tm], 2),
                                  "yc": [R(S_["yc_" + k][tm], 2) for k in "lmh"], "rr": [R(S_["rr_" + k][tm]) for k in "lmh"]}
                             for tm in S_["teams"]}
        print("      tactics audit:", {k: (v["league"], v["def_only"], v["two_way"]) for k, v in tac["audit"].items()}, flush=True)
    except Exception as ex:
        print("      tactics skipped:", repr(ex), flush=True)
    out = {
        "meta": {"season": cs, "week": week, "generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
                 "data_through_week": int(played.week.max()), "games_played": int(len(played)),
                 "plays": int(len(e.p)), "player_games": int(len(e.pg)), "seasons": [D.FIRST_SEASON, cs],
                 "injury_report_week": int(last_inj), "roster_week": int(last_rost),
                 "injury_stale": bool(last_inj < week),
                 "injury_source": "espn" if (last_inj >= week and __import__("live").injuries_as_of()
                                             and week > e.inj[(e.inj.season == cs) & e.inj.practice_status.notna()].week.max()) else "nflverse",
                 "injury_as_of": __import__("live").injuries_as_of(), "sims": SIMP.n, "draws": keep, "cons_bad": cons_bad,
                 "weather_sources": pd.Series([w["source"] for w in wxinfo.values()]).value_counts().to_dict(),
                 "headline": {"mae": R(all_row.model_mae, 3), "naive_mae": R(all_row.ewm_mae, 3),
                              "season_mae": R(all_row.season_avg_mae, 3), "r": R(all_row.model_r, 3),
                              "naive_r": R(all_row.ewm_r, 3), "n": int(all_row.n), "seasons": [int(s) for s in seasons]}},
        "games": games, "players": players, "teams": team_profiles(e, cs, week), "dvp": dvp_table(e, cs),
        "accuracy": {"by_season": acc, "weekly": wk, "kicker": acc_k, "dst": acc_d, "calibration": cal},
        "track": track,
        "weekly": weekly,
        "bench": bench,
        "notebook": json.loads((Path(__file__).parent / "experiments.json").read_text())
        if (Path(__file__).parent / "experiments.json").exists() else None,
        "report": report,
        "lab": flab,
        "calls": calls_out,
        "bold": bold_out,
        "tac": tac,
        "weather": {"lab": lab, "coef": e.wx},
        "model": {"params": e.P.__dict__, "team_models": models, "tilt": {str(k): v for k, v in e.betas.items()},
                  "level": {f"{k[0]}_{k[1]}": v for k, v in e.level.items() if k[0] == cs},
                  "availability": {k: float(v) for k, v in e.models.get((cs, "avail"), {}).items()},
                  "sim": SIMP.__dict__,
                  "tuning": json.loads((Path(__file__).parent / "params.json").read_text()).get("log")
                  if (Path(__file__).parent / "params.json").exists() else None},
    }
    (SITE / "data").mkdir(parents=True, exist_ok=True)
    js = json.dumps(out, separators=(",", ":"), default=lambda o: o.item() if hasattr(o, "item") else str(o))
    js = js.replace("NaN", "null")
    (SITE / "data" / "hashmark.js").write_text("window.HASHMARK=" + js + ";\n")
    print(f"[7/7] wrote {len(js) / 1e6:.2f} MB, {len(players)} players, {len(games)} games in {time.time() - t0:.0f}s")
    try:
        import photos
        print("      photos:", photos.build(players, photos.ALL_TEAMS, SITE), flush=True)
    except Exception as ex:                                   # pictures are optional
        print("      photos skipped:", ex, flush=True)
    print("      headline:", out["meta"]["headline"])
    print("      K:", acc_k, "\n      DST:", acc_d)
    print("      calibration:", {k: (v["cov80"], v["below_q10"], v["above_q90"]) for k, v in cal["players"].items()})
    print("      team points:", cal["team_points"])


if __name__ == "__main__":
    main()
