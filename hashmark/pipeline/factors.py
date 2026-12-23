"""Factor lab: which inputs actually predict fantasy points, and which still add something on top.

Every candidate factor is known before kickoff.  Three questions are answered with earlier weeks only:

  1. raw power      -- weekly rank-free information coefficient (IC) of the factor with actual points
  2. unused power   -- IC of the factor with the error of the published projection (what is still on the table)
  3. what to do     -- a walk-forward ridge "stack" on consensus + model + all factors; factor groups are
                       ablated one at a time; the stack only replaces the blend while its own record beats it

New data pulled for this: NFL Next Gen Stats (tracking: separation, cushion, YAC / rush yards over expected,
time to throw, CPOE) and PFR advanced charting (pressure, yards before / after contact, missed tackles, drops).
"""
from __future__ import annotations

import math

import numpy as np
import pandas as pd

from data import CACHE, REL, _dl

FIRST = 2022
R = lambda v, d=3: None if v is None or not np.isfinite(v) else round(float(v), d)


# ----------------------------------------------------------------------------- data
def fetch(cs: int, refresh: bool = True) -> None:
    jobs = [(f"{REL}/nextgen_stats/ngs_{k}.csv.gz", f"ngs_{k}.csv.gz", refresh) for k in ("receiving", "rushing", "passing")]
    for y in range(FIRST, cs + 1):
        for k in ("rec", "rush", "pass", "def"):
            jobs.append((f"{REL}/pfr_advstats/advstats_week_{k}_{y}.csv", f"pfr_{k}_{y}.csv", refresh and y == cs))
    for url, name, force in jobs:
        if not _dl(url, CACHE / name, force) and not (CACHE / name).exists():
            print(f"  [warn] could not fetch {name}")


def _t(season, week):
    return (season - FIRST) * 25 + week


def _state(df: pd.DataFrame, key: str, cols: list[str], hl: float, wcol: str | None = None) -> pd.DataFrame:
    """Decayed mean of each column after every game (weights optional), one row per (key, t)."""
    df = df.sort_values([key, "t"]).copy()
    a = 0.5 ** (1.0 / hl)
    out = {c: np.full(len(df), np.nan) for c in cols}
    keys, w = df[key].to_numpy(), (df[wcol].fillna(0).to_numpy(float) if wcol else np.ones(len(df)))
    V = {c: df[c].to_numpy(float) for c in cols}
    num, den, prev = {c: 0.0 for c in cols}, {c: 0.0 for c in cols}, None
    for i in range(len(df)):
        if keys[i] != prev:
            num, den, prev = {c: 0.0 for c in cols}, {c: 0.0 for c in cols}, keys[i]
        for c in cols:
            v = V[c][i]
            num[c] *= a
            den[c] *= a
            if np.isfinite(v) and w[i] > 0:
                num[c] += v * w[i]
                den[c] += w[i]
            out[c][i] = num[c] / den[c] if den[c] > 0 else np.nan
    res = df[[key, "t"]].copy()
    for c in cols:
        res[c] = out[c]
    return res


def _asof(target: pd.DataFrame, st: pd.DataFrame, key: str, tkey: str | None = None) -> pd.DataFrame:
    """Latest state strictly before the target's t (and no older than ~1.5 seasons)."""
    tkey = tkey or key
    a = target[[tkey, "t"]].reset_index().rename(columns={tkey: key}).dropna(subset=[key]).sort_values("t")
    b = st.dropna(subset=[key]).sort_values("t")
    m = pd.merge_asof(a, b, on="t", by=key, allow_exact_matches=False, tolerance=36)
    return m.set_index("index").reindex(target.index).drop(columns=[key, "t"])


def _read(name):
    p = CACHE / name
    return pd.read_csv(p, low_memory=False) if p.exists() else pd.DataFrame()


def external(j: pd.DataFrame, truth: pd.DataFrame, cs: int) -> pd.DataFrame:
    """As-of features from NGS, PFR and the box scores, aligned to j's index."""
    X = pd.DataFrame(index=j.index)
    tgt = j[["player_id", "team", "opp", "qb_id"]].copy()
    tgt["t"] = _t(j.season, j.week)
    # --- box-score recency (form) ---
    b = truth[(truth.season >= FIRST) & (truth.season_type == "REG")][["player_id", "season", "week", "fp_ppr", "wopr", "air_yards_share", "target_share"]].copy()
    b["t"] = _t(b.season, b.week)
    b = b.sort_values(["player_id", "t"])
    g = b.groupby("player_id").fp_ppr
    b["last1"], b["last3"] = b.fp_ppr, g.transform(lambda s: s.rolling(3, min_periods=2).mean())
    b["sd5"], b["max5"] = g.transform(lambda s: s.rolling(5, min_periods=3).std()), g.transform(lambda s: s.rolling(5, min_periods=3).max())
    st = _state(b, "player_id", ["wopr", "air_yards_share"], 4.0)
    X = X.join(_asof(tgt, b[["player_id", "t", "last1", "last3", "sd5", "max5"]], "player_id"))
    X = X.join(_asof(tgt, st, "player_id"))
    # --- NGS tracking ---
    for k, cols, wc in (("receiving", ["avg_separation", "avg_cushion", "avg_yac_above_expectation", "avg_intended_air_yards"], "targets"),
                        ("rushing", ["rush_yards_over_expected_per_att", "efficiency", "percent_attempts_gte_eight_defenders", "avg_time_to_los"], "rush_attempts"),
                        ("passing", ["avg_time_to_throw", "completion_percentage_above_expectation", "aggressiveness", "avg_air_yards_to_sticks"], "attempts")):
        d = _read(f"ngs_{k}.csv.gz")
        if d.empty:
            continue
        d = d[(d.week > 0) & (d.season >= FIRST) & (d.season_type == "REG")].rename(columns={"player_gsis_id": "player_id"})
        d["t"] = _t(d.season, d.week)
        st = _state(d, "player_id", cols, 5.0, wc)
        X = X.join(_asof(tgt, st, "player_id").add_prefix("ngs_"))
        if k == "passing":                                           # the passer's tracking profile, seen from his receivers
            X = X.join(_asof(tgt, st, "player_id", "qb_id")[["avg_time_to_throw", "completion_percentage_above_expectation", "aggressiveness"]].add_prefix("qb_"))
    # --- PFR charting ---
    ids = _read("db_playerids.csv")
    pmap = dict(zip(ids.pfr_id, ids.gsis_id)) if len(ids) else {}
    def pfr(k):
        d = pd.concat([_read(f"pfr_{k}_{y}.csv") for y in range(FIRST, cs + 1)], ignore_index=True)
        if d.empty:
            return d
        d = d[d.game_type == "REG"].copy()
        d["t"], d["player_id"] = _t(d.season, d.week), d.pfr_player_id.map(pmap)
        return d
    ru, pa, de, rc = pfr("rush"), pfr("pass"), pfr("def"), pfr("rec")
    if len(ru):
        ru["ybc"], ru["yac"], ru["bt"] = ru.rushing_yards_before_contact, ru.rushing_yards_after_contact, ru.rushing_broken_tackles
        st = ru.assign(ybc_a=ru.ybc / ru.carries.clip(lower=1), yac_a=ru.yac / ru.carries.clip(lower=1), bt_a=ru.bt / ru.carries.clip(lower=1))
        X = X.join(_asof(tgt, _state(st, "player_id", ["ybc_a", "yac_a", "bt_a"], 5.0, "carries"), "player_id").add_prefix("pfr_"))
        for side, key in (("team", "ol_ybc"), ("opponent", "def_ybc")):
            tgm = ru.groupby([side, "t"], as_index=False).agg(ybc=("ybc", "sum"), yac=("yac", "sum"), car=("carries", "sum"))
            tgm["v"], tgm["v2"] = tgm.ybc / tgm.car.clip(lower=1), tgm.yac / tgm.car.clip(lower=1)
            s2 = _state(tgm.rename(columns={side: "team"}), "team", ["v", "v2"], 5.0, "car")
            a = _asof(tgt, s2, "team", "team" if side == "team" else "opp")
            X[key] = a.v
            if side == "opponent":
                X["def_yac"] = a.v2
    if len(pa):
        pa = pa[pa.times_pressured_pct.notna()].copy()
        pa["db"] = np.where(pa.times_pressured_pct > 0, pa.times_pressured / pa.times_pressured_pct.replace(0, np.nan), np.nan)
        pa = pa[pa.db.notna() & (pa.db >= 8)]
        for side, key in (("team", "ol_press"), ("opponent", "def_press")):
            tgm = pa.groupby([side, "t"], as_index=False).agg(pr=("times_pressured", "sum"), db=("db", "sum"), bl=("times_blitzed", "sum"))
            tgm["v"] = tgm.pr / tgm.db
            X[key] = _asof(tgt, _state(tgm.rename(columns={side: "team"}), "team", ["v"], 5.0, "db"), "team", "team" if side == "team" else "opp").v
        pa["bad"] = pa.passing_bad_throw_pct
        X["qb_bad"] = _asof(tgt, _state(pa, "player_id", ["bad"], 5.0, "db"), "player_id", "qb_id").bad
    if len(de):
        tgm = de.groupby(["team", "t"], as_index=False).agg(mt=("def_missed_tackles", "sum"), tk=("def_tackles_combined", "sum"), ypt_n=("def_yards_allowed", "sum"), ypt_d=("def_targets", "sum"))
        tgm["mtk"], tgm["cov"] = tgm.mt / (tgm.mt + tgm.tk).clip(lower=1), tgm.ypt_n / tgm.ypt_d.clip(lower=1)
        a = _asof(tgt, _state(tgm, "team", ["mtk", "cov"], 5.0), "team", "opp")
        X["def_mtk"], X["def_cov"] = a["mtk"], a["cov"]
    if len(rc):
        rc["drop"] = rc.receiving_drop_pct
        X["drop"] = _asof(tgt, _state(rc, "player_id", ["drop"], 6.0), "player_id")["drop"]
    return X


# ----------------------------------------------------------------------------- factor table
GROUPS = {
    "gap": "g_vol g_eff g_td".split(),
    "crowd": ["g_ecr"],
    "role": "snp_trend tsh_trend csh_trend rz_role deep_role snap_lvl vac_t vac_c".split(),
    "form": "last1 last3 sd5 max5 td_luck yd_luck".split(),
    "market": "implied spread total home".split(),
    "weather": "indoor wx_wind wx_cold".split(),
    "matchup": "F_pos M_pos tilt def_cov def_mtk".split(),
    "health": "p_play f_q missed new_team".split(),
    "tracking": "ngs_avg_separation ngs_avg_cushion ngs_avg_yac_above_expectation ngs_avg_intended_air_yards ngs_rush_yards_over_expected_per_att ngs_efficiency ngs_percent_attempts_gte_eight_defenders ngs_avg_time_to_throw ngs_completion_percentage_above_expectation ngs_aggressiveness qb_completion_percentage_above_expectation qb_avg_time_to_throw qb_aggressiveness".split(),
    "trench": "ol_ybc def_ybc def_yac ol_press def_press pfr_ybc_a pfr_yac_a pfr_bt_a qb_bad drop".split(),
    "tactics": ["tf_" + k for k in "blitz box runshift lane pa screen depth pace gl script".split()],
}
POS_OK = {   # where a factor has a football meaning
    "QB": lambda f: not f.startswith(("ngs_avg_sep", "ngs_avg_cush", "ngs_avg_yac", "ngs_avg_int", "qb_", "pfr_", "drop", "csh", "tsh", "deep", "rz_", "vac", "tf_box", "tf_lane", "tf_runshift", "tf_screen", "ngs_rush", "ngs_eff", "ngs_perc", "ol_ybc", "def_ybc", "def_yac", "snp", "snap")),
    "RB": lambda f: not f.startswith(("ngs_avg_sep", "ngs_avg_cush", "ngs_avg_int", "ngs_avg_time", "ngs_comp", "ngs_agg", "deep", "tf_blitz", "tf_pa", "tf_depth", "qb_avg", "qb_agg", "drop")),
    "WR": lambda f: not f.startswith(("ngs_rush", "ngs_eff", "ngs_perc", "ngs_avg_time", "ngs_comp", "ngs_agg", "pfr_", "ol_ybc", "def_ybc", "csh", "vac_c", "tf_box", "tf_lane", "tf_runshift", "tf_screen")),
    "TE": lambda f: not f.startswith(("ngs_rush", "ngs_eff", "ngs_perc", "ngs_avg_time", "ngs_comp", "ngs_agg", "pfr_", "ol_ybc", "def_ybc", "csh", "vac_c", "tf_box", "tf_lane", "tf_runshift", "tf_screen")),
}


def table(j: pd.DataFrame, truth: pd.DataFrame, cs: int) -> pd.DataFrame:
    X = external(j, truth, cs)
    g = j.g_l.clip(lower=1)
    X["snp_trend"], X["tsh_trend"], X["csh_trend"] = j.snap_pct_s - j.snap_pct_l, j.tsh_s - j.tsh_l, j.csh_s - j.csh_l
    X["snap_lvl"] = j.snap_pct_l
    X["rz_role"] = (j.rz_tg_l + j.ez_tg_l + j.rz_car_l + 2 * j.gl_car_l) / g
    X["deep_role"] = X.pop("air_yards_share") - j.tsh_l
    X.drop(columns=["wopr"], inplace=True, errors="ignore")
    X["td_luck"] = (j.rec_td_l + j.rush_td_l - j.x_rectd_l - j.x_rushtd_l) / g
    X["yd_luck"] = (j.rec_yds_l + j.rush_yds_l - j.x_recyds_l - j.x_rushyds_l) / g
    for c in "vac_t vac_c implied spread total home indoor wx_wind wx_cold tilt p_play f_q missed new_team".split():
        X[c] = j[c].astype(float)
    pos = j.pos.to_numpy()
    X["F_pos"] = np.select([pos == "WR", pos == "TE", pos == "RB"], [j.F_WR, j.F_TE, j.F_RB], np.nan)
    X["M_pos"] = np.select([pos == "WR", pos == "TE", pos == "RB"], [j.M_WR, j.M_TE, j.M_RB], np.nan)
    for c in ("last1", "last3", "max5"):                               # form relative to what is already projected
        X[c] = X[c] - j.fin_ppr
    # disagreement with the consensus, split by where it comes from (fantasy points)
    if "c_tgt" in j:
        cz = lambda a: j[a].fillna(0)
        c_ypt = (cz("c_rec") + cz("c_recyd") / 10) / cz("c_tgt").clip(lower=0.5)
        c_ypc = (cz("c_rushyd") / 10) / cz("c_car").clip(lower=0.5)
        c_ypa = (cz("c_passyd") / 25) / cz("c_patt").clip(lower=1)
        vol = (j.tgt.fillna(0) - cz("c_tgt")) * c_ypt.clip(0, 3) + (j.rush_att.fillna(0) - cz("c_car")) * c_ypc.clip(0, 1.2) + (j.pass_att.fillna(0) - cz("c_patt")) * c_ypa.clip(0, 0.6)
        td = 6 * (j.rec_td.fillna(0) + j.rush_td.fillna(0) - cz("c_rectd") - cz("c_rushtd")) + 4 * (j.pass_td.fillna(0) - cz("c_passtd"))
        d = (j.fp_ppr - j.c_ppr)
        X["g_vol"], X["g_td"] = vol.where(j.c_ppr.notna()), td.where(j.c_ppr.notna())
        X["g_eff"] = d - X.g_vol - X.g_td
    for k in GROUPS["tactics"]:
        X[k] = j[k] if k in j else np.nan
    # second outside opinion: what the expert ranking implies, minus what is already published
    X["g_ecr"] = (j.e_pts - j.fin_ppr).where(j.e_ok.astype(bool)) if "e_pts" in j else np.nan
    return X


# ----------------------------------------------------------------------------- study
def _ic(x, y, wk):
    """Mean of weekly correlations and its t-stat (Fama-MacBeth style)."""
    ics = []
    for w in np.unique(wk):
        m = (wk == w) & np.isfinite(x) & np.isfinite(y)
        if m.sum() >= 12 and x[m].std() > 1e-9 and y[m].std() > 1e-9:
            ics.append(np.corrcoef(x[m], y[m])[0, 1])
    if len(ics) < 8:
        return None, None, len(ics)
    a = np.array(ics)
    return float(a.mean()), float(a.mean() / (a.std(ddof=1) / math.sqrt(len(a)) + 1e-12)), len(a)


def _ridge(A, b, lam):
    return np.linalg.solve(A.T @ A + lam * np.eye(A.shape[1]), A.T @ b)


LAMS = (50.0, 150.0, 400.0, 1000.0, 3000.0)
MIN_TRAIN = 500


def _walk(Z, y, base, tt, ok, live_t, cols_keep=None):
    """Expanding-window ridge on standardised factors; lambda for week t is the one with the best earlier record.
    Returns prediction of y (NaN where not available) and live coefficients (in points per 1 sd)."""
    idx = np.arange(Z.shape[1]) if cols_keep is None else cols_keep
    preds = {l: np.full(len(y), np.nan) for l in LAMS}
    coefs = {}
    for t in np.unique(tt):
        tr = ok & (tt < t)
        if tr.sum() < MIN_TRAIN:
            continue
        mu, sd = np.nanmean(Z[tr][:, idx], 0), np.nanstd(Z[tr][:, idx], 0) + 1e-9
        A = np.nan_to_num((Z[tr][:, idx] - mu) / sd)
        A = np.clip(A, -4, 4)
        te = tt == t
        B = np.clip(np.nan_to_num((Z[te][:, idx] - mu) / sd), -4, 4)
        r = y[tr] - base[tr]
        for l in LAMS:
            beta = _ridge(A, r - r.mean(), l)
            preds[l][te] = base[te] + r.mean() + B @ beta
            if t == live_t:
                coefs[l] = (beta, mu, sd, r.mean())
    out, pick = np.full(len(y), np.nan), {}
    err = {l: np.abs(preds[l] - y) for l in LAMS}
    for t in np.unique(tt):
        te, pr = tt == t, ok & (tt < t)
        sc = {l: np.nanmean(np.where(pr, err[l], np.nan)) if np.isfinite(np.where(pr, err[l], np.nan)).sum() > 300 else np.inf for l in LAMS}
        best = min(sc, key=sc.get) if np.isfinite(min(sc.values())) else 400.0
        out[te] = preds[best][te]
        pick[t] = best
    lb = pick.get(live_t, 400.0)
    return out, coefs.get(lb), lb


THR, KMAX, LAM_S, MINW = 2.5, 3, 500.0, 10          # proven-factor layer: fixed before looking at its own result grid


def _weekly_ic(Z, res, tt, ok):
    weeks = np.unique(tt[ok])
    IC = np.full((len(weeks), Z.shape[1]), np.nan)
    for a, w in enumerate(weeks):
        m = ok & (tt == w)
        if m.sum() < 12:
            continue
        r = res[m]
        for b in range(Z.shape[1]):
            x = Z[m, b]
            g = np.isfinite(x)
            if g.sum() >= 12 and x[g].std() > 1e-9 and r[g].std() > 1e-9:
                IC[a, b] = np.corrcoef(x[g], r[g])[0, 1]
    return weeks, IC


def _tstat(I):
    n = np.isfinite(I).sum(0)
    with np.errstate(all="ignore"):
        mu = np.where(n > 0, np.nansum(I, 0) / np.maximum(n, 1), 0.0)
        sd = np.sqrt(np.where(n > 1, np.nansum((I - mu) ** 2, 0) / np.maximum(n - 1, 1), np.nan))
    return np.where(n >= MINW, mu / (sd / np.sqrt(np.maximum(n, 1)) + 1e-12), 0.0), n


def study(j: pd.DataFrame, truth: pd.DataFrame, cs: int, week: int, deep: bool = True):
    """j: blended rows (fin_ppr, c_ppr, fp_ppr, act, tf_*).  Returns (per-row frame, info dict)."""
    X = table(j, truth, cs)
    y = j.act.to_numpy(float)
    fin, cons, raw = j.fin_ppr.to_numpy(float), j.c_ppr.to_numpy(float), j.fp_ppr.to_numpy(float)
    tt = ((j.season - 2024) * 18 + j.week).to_numpy()
    live_t = (cs - 2024) * 18 + week
    okb = np.isfinite(y) & np.isfinite(cons) & ((raw >= 5) | (cons >= 5)) & (j.week >= 2).to_numpy() & (j.season >= 2024).to_numpy()
    posv = j.pos.to_numpy()
    POS = ("QB", "RB", "WR", "TE")
    info = {"factors": [], "groups": {}, "pos": {}, "sel": {}, "gate": {}, "params": {"thr": THR, "k": KMAX, "lam": LAM_S}}
    all_feats = [f for fs in GROUPS.values() for f in fs]
    grp_of = {f: g for g, fs in GROUPS.items() for f in fs}
    stack = np.full(len(j), np.nan)
    abl = {g: np.full(len(j), np.nan) for g in GROUPS}
    adj_raw = np.zeros(len(j))
    live = {}
    res = y - fin
    for pos in POS:
        pm = posv == pos
        ok = okb & pm
        feats = [f for f in all_feats if POS_OK[pos](f) and f in X and X.loc[ok, f].notna().mean() > 0.3]
        Z = X[feats].to_numpy(float)
        wk = tt[ok]
        for f in feats:                                              # descriptive table (whole history)
            x = X[f].to_numpy(float)[ok]
            ic_a, t_a, n = _ic(x, y[ok], wk)
            ic_r, t_r, _ = _ic(x, res[ok], wk)
            ic_c, t_c, _ = _ic(x, (y - cons)[ok], wk)
            info["factors"].append({"pos": pos, "f": f, "g": grp_of[f], "ic": R(ic_a), "t": R(t_a, 2), "ic_r": R(ic_r), "t_r": R(t_r, 2), "ic_c": R(ic_c), "t_c": R(t_c, 2),
                                    "wk": n, "cov": R(float(np.isfinite(x).mean()), 2)})
        # ---- proven-factor layer: factors are admitted week by week on their record so far ----
        weeks, IC = _weekly_ic(Z, res, tt, ok)
        for t in np.unique(tt[pm]):
            past = weeks < t
            if past.sum() < MINW:
                continue
            ts, _ = _tstat(IC[past])
            order = np.argsort(-np.abs(ts))
            sel = [b for b in order[:KMAX] if abs(ts[b]) >= THR]
            if t == live_t:
                info["sel"][pos] = [{"f": feats[b], "t": R(ts[b], 2)} for b in order[:6] if abs(ts[b]) >= 1.5]
            if not sel:
                continue
            tr, te = ok & (tt < t), pm & (tt == t)
            mu, sd = np.nanmean(Z[tr][:, sel], 0), np.nanstd(Z[tr][:, sel], 0) + 1e-9
            A = np.clip(np.nan_to_num((Z[tr][:, sel] - mu) / sd), -3, 3)
            B = np.clip(np.nan_to_num((Z[te][:, sel] - mu) / sd), -3, 3)
            beta = _ridge(A, res[tr], LAM_S)
            beta = np.where(np.sign(beta) == np.sign(ts[sel]), beta, 0.0)
            lim = np.minimum(2.5, 0.2 * np.clip(fin[te], 0, None))      # never more than a fifth of the projection
            adj_raw[te] = np.clip(B @ beta, -lim, lim)
            if t == live_t:
                raw_ = B @ beta
                sc_ = np.where(np.abs(raw_) > 1e-9, adj_raw[te] / np.where(np.abs(raw_) > 1e-9, raw_, 1), 0.0)
                live[pos] = {"feats": [feats[b] for b in sel], "beta": [R(v, 3) for v in beta], "idx": np.where(te)[0], "parts": (B * beta) * sc_[:, None]}
        # z-scores of the watch-list factors for the live rows (for the player sheet)
        lm = pm & (tt == live_t)
        if lm.any() and info["sel"].get(pos):
            trn = ok & (tt < live_t)
            zz = {}
            for it in info["sel"][pos]:
                b = feats.index(it["f"])
                m_, s_ = np.nanmean(Z[trn, b]), np.nanstd(Z[trn, b]) + 1e-9
                zz[it["f"]] = (Z[lm, b] - m_) / s_
            live.setdefault(pos, {})["z"] = (np.where(lm)[0], zz)
        if deep:                                                     # everything-at-once stack and group ablation
            Zp, yp, bp, ttp, okp = Z[pm], y[pm], cons[pm], tt[pm], ok[pm]
            pr, _, _ = _walk(Zp, yp, bp, ttp, okp, live_t)
            stack[pm] = pr
            for g in GROUPS:
                keep = np.array([i for i, f in enumerate(feats) if grp_of[f] != g])
                if len(keep) == len(feats) or not len(keep):
                    continue
                abl[g][pm], _, _ = _walk(Zp, yp, bp, ttp, okp, live_t, keep)
    # ---- confidence dial per position, from the layer's own earlier record ----
    mae = lambda p, m: float(np.abs(p[m] - y[m]).mean())
    wv = np.zeros(len(j))
    for pos in POS:
        pm = posv == pos
        for t in np.unique(tt[pm]):
            pr = okb & pm & (tt < t) & (adj_raw != 0)
            ts, w = 0.0, 0.0
            if pr.sum() >= 400:
                gain = np.abs(res[pr]) - np.abs(res[pr] - adj_raw[pr])
                ts = gain.mean() / (gain.std() / math.sqrt(len(gain)) + 1e-12)
                w = max(0.0, math.erf(ts / math.sqrt(2)))
            wv[pm & (tt == t)] = w
            if t == live_t:
                info["gate"][pos] = {"n": int(pr.sum()), "t": R(ts, 2), "w": R(w, 3), "before": R(mae(fin, pr), 4) if pr.sum() else None,
                                     "after": R(mae(fin + adj_raw, pr), 4) if pr.sum() else None}
    adj = adj_raw * wv
    fin2 = fin + adj
    T = okb & (j.bw.notna().to_numpy() if "bw" in j else True)
    Ta = T & (adj != 0)
    info["score"] = {"n": int(T.sum()), "cons": R(mae(cons, T), 4), "raw": R(mae(raw, T), 4), "blend": R(mae(fin, T), 4), "final": R(mae(fin2, T), 4),
                     "applied_n": int(Ta.sum()), "applied_before": R(mae(fin, Ta), 4) if Ta.sum() else None, "applied_after": R(mae(fin2, Ta), 4) if Ta.sum() else None,
                     "ungated": R(mae(fin + adj_raw, T), 4)}
    if deep:
        Ts = T & np.isfinite(stack)
        info["score"].update({"stack_n": int(Ts.sum()), "stack": R(mae(stack, Ts), 4), "stack_blend": R(mae(fin, Ts), 4), "stack_cons": R(mae(cons, Ts), 4)})
        for pos in POS:
            m = Ts & (posv == pos)
            if m.sum():
                info["pos"][pos] = {"n": int(m.sum()), "cons": R(mae(cons, m), 4), "blend": R(mae(fin, m), 4), "stack": R(mae(stack, m), 4)}
        for g in GROUPS:
            m = Ts & np.isfinite(abl[g])
            if m.sum() > 500:
                gain = np.abs(abl[g][m] - y[m]) - np.abs(stack[m] - y[m])
                row = {"all": R(gain.mean(), 4), "n": int(m.sum()), "t": R(gain.mean() / (gain.std() / math.sqrt(len(gain)) + 1e-12), 2)}
                for pos in POS:
                    mm = m & (posv == pos)
                    if mm.sum() > 200:
                        row[pos] = R(mae(abl[g], mm) - mae(stack, mm), 4)
                info["groups"][g] = row
    # ---- which kind of disagreement with the consensus deserves trust (three weights instead of one) ----
    if "g_vol" in X:
        G = np.clip(np.nan_to_num(X[["g_vol", "g_eff", "g_td"]].to_numpy(float)), -3, 3)
        pm = np.isin(posv, POS)
        comp = np.full(len(j), np.nan)
        wl = None
        for t in np.unique(tt[pm]):
            tr = okb & pm & (tt < t)
            if tr.sum() < 1500:
                continue
            A, b = G[tr], (y - cons)[tr]
            w = np.clip(np.linalg.solve(A.T @ A + 2000.0 * np.eye(3), A.T @ b + 2000.0 * 0.5), 0, 1)
            te = pm & (tt == t)
            comp[te] = cons[te] + G[te] @ w
            if t == live_t:
                wl = w
        Tc = T & np.isfinite(comp)
        rm = lambda p, m: float(np.sqrt(((p[m] - y[m]) ** 2).mean()))
        info["gapw"] = {"w": None if wl is None else {"vol": R(wl[0], 2), "eff": R(wl[1], 2), "td": R(wl[2], 2)}, "n": int(Tc.sum()),
                        "mae_blend": R(mae(fin, Tc), 4), "mae_comp": R(mae(comp, Tc), 4), "rmse_blend": R(rm(fin, Tc), 4), "rmse_comp": R(rm(comp, Tc), 4)}
    out = pd.DataFrame({"fl_adj": adj, "fl_raw": adj_raw}, index=j.index)
    notes = {}
    for pos, L in live.items():
        if "z" in L:
            idx, zz = L["z"]
            for a, i_ in enumerate(idx):
                notes.setdefault(int(i_), {})["z"] = {f: R(v[a], 2) for f, v in zz.items() if np.isfinite(v[a])}
        if "parts" in L:
            for a, i_ in enumerate(L["idx"]):
                notes.setdefault(int(i_), {})["c"] = {f: R(L["parts"][a, b], 2) for b, f in enumerate(L["feats"])}
            info.setdefault("live", {})[pos] = {"feats": L["feats"], "beta": L["beta"]}
    return out, info, notes
