"""Our own calls: where this model disagrees with the outside consensus, and what that has been worth.

Three lists, each scored walk-forward (every number attached to a week is fitted on earlier weeks only):

  conviction   the 10 players we rate furthest above and the 10 furthest below the consensus, after weighting
               the disagreement by how reliable that kind of disagreement has been and dividing by the noise
               of that kind of player.  expected edge m = b1*clip(gap_vol) + b2*clip(gap_eff) + b3*clip(gap)*QB
               + b4*clip(gap)*NEW + b5*Q;  conviction = m / sigma(pos, consensus).
  breakout     low-projected players (consensus <= 8) and their chance of a 15-point game, set against what the
               consensus number alone implies.  The one rule that has beaten the consensus-implied rate: our
               model at least 3 points above a consensus of 4 to 8.
  star risk    high-share receivers (trailing target share >= 22%, consensus >= 13) and their chance of
               finishing at half the consensus or less.  The honest finding is that almost all of it is dice;
               the score is shown with its (small) measured skill, and every bust is decomposed afterwards into
               team volume, target share and efficiency.

Nothing in this module moves the published projection. It reads the joined frame and reports.
"""
from __future__ import annotations

import itertools
import math
import warnings

import numpy as np
import pandas as pd

import data as D

# ------------------------------------------------------------------ constants (set once, not searched)
N_CALLS, MIN_ROWS, LAM_ROWS, CLIP, P_MIN, SIG_FLOOR = 10, 1500, 300.0, 3.0, 0.80, 2.0
CBINS = [-1e9, 6, 9, 12, 15, 18, 1e9]                 # consensus bins for the matched null
BUCKETS = [(-99, -6, "<=-6"), (-6, -4, "-6..-4"), (-4, -2, "-4..-2"), (-2, 2, "-2..2"), (2, 4, "2..4"), (4, 6, "4..6"), (6, 99, ">=6")]
BRK_CONS, BRK_PTS, BRK_LAM, BRK_FIRST = 8.0, 15.0, 10.0, 202410
BRK_FEATS = ["c_ppr", "c2", "fp_ppr", "tsh_s", "implied", "p_play", "is_wr", "is_te"]
BRK_CONLY = ["c_ppr", "c2", "is_wr", "is_te"]
BRK_PONLY = ["fin_ppr", "f2", "is_wr", "is_te"]
CALL_FROZEN = 202614                               # CALL thresholds frozen after the 2026 wk 13 review: forward record starts here
BRK_BINS = [0, .01, .03, .06, .10, 1]
CALL_GAP, CALL_LO = 3.0, 4.0
STAR_W, STAR_SHARE, STAR_MIN_G, STAR_CONS, STAR_WIDE, STAR_RIDGE = 8, 0.22, 4, 13.0, 10.0, 10.0
STAR_FEATS = ["adot", "mt_pos", "indoor", "logE", "e_sd_f", "e_sd_miss"]
DEEP_Q, DEEP_SHADE = 0.80, 0.90
R = lambda v, n=3: None if v is None or (isinstance(v, float) and not math.isfinite(v)) else round(float(v), n)   # noqa: E731


def _boot(num, den, n=4000, seed=11):
    rng = np.random.default_rng(seed)
    a, b = np.asarray(num, float), np.asarray(den, float)
    i = rng.integers(0, len(a), (n, len(a)))
    r = a[i].sum(1) / np.maximum(b[i].sum(1), 1e-9)
    return float(np.percentile(r, 2.5)), float(np.percentile(r, 97.5))


def _wk_t(x, wk):
    m = pd.Series(np.asarray(x, float)).groupby(np.asarray(wk)).mean()
    s = m.std(ddof=1) / math.sqrt(len(m)) if len(m) > 2 else 0.0
    return float(m.mean()), (float(m.mean() / s) if s > 0 else None)


def _fit_logit(X, y, lam):
    n, k = X.shape
    A = np.c_[np.ones(n), X]
    Rg = np.eye(k + 1) * lam
    Rg[0, 0] = 0
    b = np.zeros(k + 1)
    m = min(max(y.mean(), 1e-3), 1 - 1e-3)
    b[0] = math.log(m / (1 - m))
    for _ in range(30):
        p = 1 / (1 + np.exp(-np.clip(A @ b, -30, 30)))
        step = np.linalg.solve((A * (p * (1 - p) + 1e-9)[:, None]).T @ A + Rg, A.T @ (y - p) - Rg @ b)
        b += step
        if np.abs(step).max() < 1e-7:
            break
    return b


def _auc(y, s):
    y = np.asarray(y)
    r = pd.Series(np.asarray(s)).rank().to_numpy()
    n1 = y.sum()
    n0 = len(y) - n1
    return float((r[y == 1].sum() - n1 * (n1 + 1) / 2) / (n1 * n0)) if n1 > 0 and n0 > 0 else None


# ====================================================================================== conviction
def _conv_table(frame, truth, cs, week):
    f = frame[frame.c_ppr.notna()].copy()
    f["wk"] = f.season * 100 + f.week
    tr = truth[["player_id", "season", "week"]].drop_duplicates()
    tr = tr.assign(wk=tr.season * 100 + tr.week).sort_values(["player_id", "wk"])
    tr["career_g"] = tr.groupby("player_id").cumcount() + 1
    a = f[["player_id", "wk"]].drop_duplicates().sort_values("wk")
    m = pd.merge_asof(a, tr[["player_id", "wk", "career_g"]].sort_values("wk"), on="wk", by="player_id", allow_exact_matches=False)
    f = f.merge(m, on=["player_id", "wk"], how="left")
    f["career_g"] = f.career_g.fillna(0)
    pl = pd.read_csv(D.CACHE / "players.csv", usecols=["gsis_id", "rookie_season"], low_memory=False)
    pl = pl.dropna(subset=["gsis_id"]).drop_duplicates("gsis_id").rename(columns={"gsis_id": "player_id"})
    f = f.merge(pl, on="player_id", how="left")
    f["few_g"] = ((f.career_g < 8) & ~(f.rookie_season < D.FIRST_SEASON)).astype(float)
    f["ret"] = (f.missed >= 1).astype(float)
    f["NEW"] = ((f.few_g == 1) | (f.ret == 1)).astype(float)
    f["Q"] = (f.report_status.where(f.stale_inj == 0) == "Questionable").astype(float)
    f["QB"] = (f.pos == "QB").astype(float)
    f["gap"] = f.fp_ppr - f.c_ppr
    f["y"] = f.act - f.c_ppr
    ppt = ((f.c_rec + 0.1 * f.c_recyd + 6 * f.c_rectd) / f.c_tgt.where(f.c_tgt > 0.5)).clip(0.8, 2.6)
    ppc = ((0.1 * f.c_rushyd + 6 * f.c_rushtd) / f.c_car.where(f.c_car > 0.5)).clip(0.3, 1.2)
    f["ppt"] = ppt.fillna(f.pos.map({"WR": 1.75, "TE": 1.7, "RB": 1.45, "QB": 1.5}))
    f["ppc"] = ppc.fillna(f.pos.map({"WR": 0.75, "TE": 0.6, "RB": 0.62, "QB": 0.85}))
    f["v_tgt"] = (f.tgt - f.c_tgt.fillna(0)) * f.ppt
    f["v_car"] = (f.rush_att - f.c_car.fillna(0)) * f.ppc
    f["v_pat"] = np.where(f.pos == "QB", (f.pass_att - f.c_patt.fillna(0)) * 0.42, 0.0)
    f["gap_vol"] = f.v_tgt + f.v_car + f.v_pat
    nostat = f.c_tgt.isna() & f.c_car.isna() & f.c_patt.isna()
    f.loc[nostat, "gap_vol"] = f.gap[nostat]
    f["gap_eff"] = f.gap - f.gap_vol
    f["g3"], f["gv3"], f["ge3"] = f.gap.clip(-CLIP, CLIP), f.gap_vol.clip(-CLIP, CLIP), f.gap_eff.clip(-CLIP, CLIP)
    f["bucket"] = ""
    for lo, hi, lab in BUCKETS:
        f.loc[(f.gap > lo) & (f.gap <= hi), "bucket"] = lab
    live = (f.season == cs) & (f.week >= week)
    f["rel"] = ((f.fp_ppr >= 5) | (f.c_ppr >= 5)) & (f.week >= 2)
    f["U"] = f.rel & f.act.notna() & ~live
    f["B"] = f.U & f.bw.notna()
    wide = (f.rel & (f.p_play >= P_MIN) & ~f.report_status.isin(["Out", "Doubtful"]) & (f.c_ppr >= 2) & (f.fp_ppr >= 2)
            & ((f.pos != "QB") | ((f.is_qb1 == 1) & (f.c_ppr >= 8))))
    f["elig"] = wide & ((f.c_ppr >= 6) | (f.fp_ppr >= 8))            # startable players only
    f["base"] = f.c_ppr + f.bw * f.gap.clip(-3, 3)                   # layer-8 core
    f["layers"] = f.fin_ppr - f.base
    return f.sort_values(["wk", "player_id"]).reset_index(drop=True)


def _ridge(Z, y, pen, scale):
    P = np.zeros((Z.shape[1], Z.shape[1]))
    for i in pen:
        P[i, i] = LAM_ROWS * (1.0 if set(np.unique(Z[:, i])) <= {0.0, 1.0} else scale)
    return np.linalg.solve(Z.T @ Z + P, Z.T @ y)


def _conv_walk(f):
    Zm, pm = np.c_[f.gv3, f.ge3, f.g3 * f.QB, f.g3 * f.NEW, f.Q], [2, 3, 4]
    Zb, pb = np.c_[f.g3, f.g3 * f.QB, f.g3 * f.NEW, f.Q], [1, 2, 3]
    U, wk, y = f.U.to_numpy(), f.wk.to_numpy(), f.y.to_numpy()
    posc = pd.Categorical(f.pos, categories=["QB", "RB", "WR", "TE"]).codes
    c, gap, bucket = f.c_ppr.to_numpy(), f.gap.to_numpy(), f.bucket.to_numpy()
    out = {k: np.full(len(f), np.nan) for k in ("m", "k", "sig", "hb_up", "hb_dn", "base_up", "base_dn")}
    coefs = {}
    for t in np.unique(wk):
        tr, te = U & (wk < t), wk == t
        if tr.sum() < MIN_ROWS:
            continue
        sc = float((f.g3.to_numpy()[tr] ** 2).mean())
        bm, bb = _ridge(Zm[tr], y[tr], pm, sc), _ridge(Zb[tr], y[tr], pb, sc)
        out["m"][te], out["k"][te] = Zm[te] @ bm, Zb[te] @ bb
        sg = {}
        for p in range(4):
            mp = tr & (posc == p)
            src = mp if mp.sum() >= 200 else tr
            sg[p] = np.linalg.lstsq(np.c_[np.ones(src.sum()), c[src]], np.abs(y[src]), rcond=None)[0]
            mm = te & (posc == p)
            out["sig"][mm] = np.maximum(SIG_FLOOR, sg[p][0] + sg[p][1] * c[mm])
        up_base, dn_base = float((y[tr] > 0).mean()), float((y[tr] < 0).mean())
        for _, _, lab in BUCKETS:
            for sgn in (1, -1):
                ms = tr & (bucket == lab) & (np.sign(gap) == sgn)
                sel = te & (bucket == lab) & (np.sign(gap) == sgn)
                out["hb_up"][sel] = ((y[ms] > 0).sum() + 20 * up_base) / (ms.sum() + 20)
                out["hb_dn"][sel] = ((y[ms] < 0).sum() + 20 * dn_base) / (ms.sum() + 20)
        out["base_up"][te], out["base_dn"][te] = up_base, dn_base
        coefs[int(t)] = {"mean": bm, "blend": bb, "sigma": sg, "n": int(tr.sum())}
    for k_, v in out.items():
        f[k_] = v
    f["conv"] = f.m / f.sig
    f["hit_bucket"] = np.where(f.m > 0, f.hb_up, f.hb_dn)
    f["side_base"] = np.where(f.m > 0, f.base_up, f.base_dn)
    f["conv_ppr"] = f.c_ppr + f.m
    f["ctx_core"] = f.c_ppr + f.k
    return f, coefs


def _pick(f, col, n=N_CALLS, elig="elig"):
    e = f[f[elig] & f[col].notna()]
    up = e[e[col] > 0].sort_values(col, ascending=False).groupby("wk").head(n).assign(side=1)
    dn = e[e[col] < 0].sort_values(col, ascending=True).groupby("wk").head(n).assign(side=-1)
    return pd.concat([up, dn])


def _score_calls(calls, num="conv_ppr"):
    c = calls[calls.act.notna()].copy()
    c["hit"] = ((c.act - c.c_ppr) * c.side > 0).astype(float)
    c["signed"] = (c.act - c.c_ppr) * c.side
    c["gain"] = (c.act - c.c_ppr).abs() - (c.act - c[num]).abs()
    c["one"] = 1.0
    return c


def _score_fwd(calls):
    """Forward record: a called player who did not play counts as a miss (history voids him), so the live record is not flattered."""
    c = calls.copy()
    out = c.act.isna()
    c["hit"] = np.where(out, 0.0, ((c.act - c.c_ppr) * c.side > 0).astype(float))
    c["signed"] = np.where(out, 0.0, (c.act - c.c_ppr) * c.side)
    c["gain"] = np.where(out, 0.0, (c.act - c.c_ppr).abs() - (c.act - c.conv_ppr).abs())
    c["one"] = 1.0
    return c


def _rec(c):
    if not len(c):
        return None
    w = c.groupby("wk")[["hit", "signed", "gain", "one"]].sum()
    lo, hi = _boot(w.hit, w.one)
    slo, shi = _boot(w.signed, w.one)
    return {"n": int(len(c)), "hit": R(c.hit.mean()), "lo": R(lo), "hi": R(hi), "signed": R(c.signed.mean(), 2), "slo": R(slo, 2), "shi": R(shi, 2),
            "gain": R(c.gain.mean(), 2)}


def _matched(d, Ea):
    """Hit rate against a matched null: eligible rows of the same position, consensus bin and season, on the same side.
    The excess is bootstrapped over weeks (each week's calls resampled together)."""
    if not len(d):
        return None
    key = lambda x: x.pos.astype(str) + "|" + pd.cut(x.c_ppr, CBINS, labels=False).astype(str) + "|" + x.season.astype(str)   # noqa: E731
    ea = Ea.assign(_k=key(Ea), _u=(Ea.y > 0).astype(float), _d=(Ea.y < 0).astype(float))
    up, dn = ea.groupby("_k")._u.mean(), ea.groupby("_k")._d.mean()
    k = key(d)
    x = d.assign(exp=np.where(d.side > 0, k.map(up), k.map(dn))).dropna(subset=["exp"])
    x = x.assign(ex=x.hit - x.exp, one=1.0)
    w = x.groupby("wk")[["ex", "one"]].sum()
    lo, hi = _boot(w.ex, w.one) if len(w) > 3 else (None, None)
    return {"n": int(len(x)), "hit": R(x.hit.mean()), "null": R(x.exp.mean()), "ex": R(x.ex.mean()), "lo": R(lo), "hi": R(hi),
            "signed": R(x.signed.mean(), 2)}


def _why(r, wkrows):
    """Structured reasons: what drives the disagreement (largest stat-line differences) plus pre-game context."""
    s = 1 if r.m > 0 else -1
    nz = lambda v: 0.0 if pd.isna(v) else float(v)   # noqa: E731
    comp = {
        "tgt": (r.v_tgt, nz(r.tgt), nz(r.c_tgt)), "car": (r.v_car, nz(r.rush_att), nz(r.c_car)),
        "rectd": (6 * (nz(r.rec_td) - nz(r.c_rectd)), nz(r.rec_td), nz(r.c_rectd)),
        "rushtd": (6 * (nz(r.rush_td) - nz(r.c_rushtd)), nz(r.rush_td), nz(r.c_rushtd)),
        "ypt": ((nz(r.rec) + nz(r.rec_yds) / 10) - (nz(r.c_rec) + nz(r.c_recyd) / 10) - (nz(r.tgt) - nz(r.c_tgt)) * (r.ppt - 6 * nz(r.c_rectd) / max(nz(r.c_tgt), 1)),
                nz(r.rec_yds) / max(nz(r.tgt), .1), nz(r.c_recyd) / max(nz(r.c_tgt), .1)),
        "ypc": (nz(r.rush_yds) / 10 - nz(r.c_rushyd) / 10 - (nz(r.rush_att) - nz(r.c_car)) * nz(r.c_rushyd) / 10 / max(nz(r.c_car), 1),
                nz(r.rush_yds) / max(nz(r.rush_att), .1), nz(r.c_rushyd) / max(nz(r.c_car), .1)),
    }
    if r.pos == "QB":
        comp["passyd"] = ((nz(r.pass_yds) - nz(r.c_passyd)) / 25, nz(r.pass_yds), nz(r.c_passyd))
        comp["passtd"] = (4 * (nz(r.pass_td) - nz(r.c_passtd)), nz(r.pass_td), nz(r.c_passtd))
    parts = [[k_, R(v[1], 2), R(v[2], 2), R(v[0], 1)] for k_, v in sorted(comp.items(), key=lambda kv: -kv[1][0] * s)[:2] if v[0] * s >= 0.4]
    ratio = lambda a, b: a / b if b > 0 else np.nan   # noqa: E731
    ts, tl = ratio(r.targets_s, r.T_tg_s), ratio(r.targets_l, r.T_tg_l)
    ss, sl = ratio(r.snaps_s, r.T_pl_s), ratio(r.snaps_l, r.T_pl_l)
    cs_, cl_ = ratio(r.carries_s, r.T_des_s), ratio(r.carries_l, r.T_des_l)
    if r.pos != "QB" and abs(nz(ts - tl)) >= 0.04:
        parts.append(["tsh", R(ts), R(tl)])
    if r.pos != "QB" and abs(nz(ss - sl)) >= 0.10:
        parts.append(["snap", R(ss), R(sl)])
    if r.pos == "RB" and abs(nz(cs_ - cl_)) >= 0.08:
        parts.append(["csh", R(cs_), R(cl_)])
    team = wkrows[(wkrows.team == r.team) & (wkrows.player_id != r.player_id)]
    if nz(r.vac_t) >= 0.15 and r.pos != "QB":
        parts.append(["vac", R(r.vac_t), team[(team.p_play < 0.3) & (team.t_share >= 0.07)].sort_values("t_share", ascending=False).full_name.head(2).tolist()])
    elif nz(r.vac_t) <= -0.10 and r.pos != "QB":
        parts.append(["squeeze", R(r.vac_t)])
    if nz(r.vac_c) >= 0.15 and r.pos == "RB":
        parts.append(["vacc", R(r.vac_c), team[(team.p_play < 0.3) & (team.c_share >= 0.12)].sort_values("c_share", ascending=False).full_name.head(2).tolist()])
    if abs(nz(r.tilt)) >= 0.05 and r.pos != "QB":
        parts.append(["tilt", R(math.exp(r.tilt) - 1)])
    if r.pos in ("RB", "QB", "TE") and nz(r.gl_car_l) >= 3 and s > 0:
        parts.append(["gl", R(r.gl_car_l, 1)])
    if r.pos in ("WR", "TE") and nz(r.ez_tg_l) >= 4 and s > 0:
        parts.append(["ez", R(r.ez_tg_l, 1)])
    if r.Q == 1:
        parts.append(["q"])
    if r.NEW == 1:
        parts.append(["new"])
    return parts


def _call_row(r, wkrows, tier_hit):
    tier = 0 if r.rk <= 3 else (1 if r.rk <= 6 else 2)
    return {"id": r.player_id, "name": r.full_name, "pos": r.pos, "team": r.team, "opp": r.opp, "side": int(r.side), "rank": int(r.rk),
            "ours": R(r.conv_ppr, 1), "cons": R(r.c_ppr, 1), "raw": R(r.fp_ppr, 1), "pub": R(r.fin_ppr, 1), "m": R(r.m, 2), "sig": R(r.sig, 2),
            "conv": R(r.conv), "gap": R(r.gap, 2), "gv": R(r.gap_vol, 2), "ge": R(r.gap_eff, 2), "bucket": r.bucket, "hb": R(r.hit_bucket),
            "base": R(r.side_base), "tier": R(tier_hit.get((int(r.side), tier))), "implied": R(r.implied, 1), "spread": R(r.spread, 1),
            "act": R(r.act, 1) if pd.notna(r.act) else None, "why": _why(r, wkrows)}


def conviction(frame, truth, cs, week):
    f, coefs = _conv_walk(_conv_table(frame, truth, cs, week))
    live_m = (f.season == cs) & (f.week >= week)
    hist = f[~live_m & f.m.notna() & f.bw.notna()].copy()
    E = hist[hist.elig]
    Ea = E[E.act.notna()]
    calls = _pick(hist, "conv")
    d = _score_calls(calls)
    d["rk"] = d.groupby(["wk", "side"]).conv.transform(lambda s: s.abs().rank(ascending=False, method="first"))
    d["tier"] = np.where(d.rk <= 3, 0, np.where(d.rk <= 6, 1, 2))
    tier_hit = {(int(s), int(t)): float(g.hit.mean()) for (s, t), g in d.groupby(["side", "tier"])}
    g0 = _score_calls(_pick(hist, "gap"), "fp_ppr")
    rnd = _score_calls(Ea.assign(side=np.sign(Ea.gap)).query("side != 0"), "fp_ppr")
    def paired(a, b):
        wa, wb = a.groupby("wk")[["hit", "signed"]].mean(), b.groupby("wk")[["hit", "signed"]].mean()
        df = (wa - wb).dropna()
        return {k_: {"d": R(df[k_].mean()), "t": R(df[k_].mean() / (df[k_].std(ddof=1) / math.sqrt(len(df))), 2)} for k_ in ("hit", "signed")}
    def brk(key):
        rows = []
        for (k_, side), g in d.groupby([key, "side"]):
            w = g.groupby("wk")[["hit", "one"]].sum()
            lo, hi = _boot(w.hit, w.one) if len(w) > 3 else (None, None)
            rows.append({key: (int(k_) if key != "pos" else k_), "side": int(side), "n": int(len(g)), "hit": R(g.hit.mean()), "lo": R(lo), "hi": R(hi),
                         "base": R(((Ea[Ea[key] == k_].y * side) > 0).mean()), "signed": R(g.signed.mean(), 2)})
        return rows
    wins = d.groupby("wk").signed.mean()
    up_c, dn_c = d[d.side > 0], d[d.side < 0]
    rec = {"all": _rec(d), "above": _rec(up_c), "below": _rec(dn_c), "void": int(calls.act.isna().sum()),
           "base": {"above": R((Ea.y > 0).mean()), "below": R((Ea.y < 0).mean()), "median": R(float(Ea.y.median()), 2)},
           "weeks": int(len(wins)), "weeks_pos": int((wins > 0).sum()), "window": [int(d.wk.min()), int(d.wk.max())], "elig_pw": R(E.groupby("wk").size().mean(), 0),
           "gap_rule": _rec(g0), "random": {"hit": R(rnd.hit.mean()), "signed": R(rnd.signed.mean(), 2)},
           "vs_random": paired(d, rnd), "vs_gap": paired(d, g0),
           "by_pos": brk("pos"), "by_season": brk("season"),
           # matched null (position x consensus bin x season); clean season = the first one outside the tuning window
           "matched": {"all": _matched(d, Ea), "above": _matched(up_c, Ea), "below": _matched(dn_c, Ea)},
           "clean": {"season": int(cs), "all": _matched(d[d.season == cs], Ea), "above": _matched(up_c[up_c.season == cs], Ea),
                     "below": _matched(dn_c[dn_c.season == cs], Ea), "gap": _rec(g0[g0.season == cs]),
                     "qb_above": _rec(up_c[(up_c.season == cs) & (up_c.pos == "QB")]), "nonqb_above": _rec(up_c[(up_c.season == cs) & (up_c.pos != "QB")])},
           "frozen": CALL_FROZEN, "fwd": _rec(_score_fwd(calls[calls.wk >= CALL_FROZEN])),
           "by_tier": [{"side": int(s), "tier": int(t), "n": int(len(g)), "hit": R(g.hit.mean()), "signed": R(g.signed.mean(), 2)} for (s, t), g in d.groupby(["side", "tier"])],
           "boom": {"above_over8": R(((up_c.act - up_c.c_ppr) >= 8).mean()), "above_under8": R(((up_c.act - up_c.c_ppr) <= -8).mean()),
                    "below_under8": R(((dn_c.act - dn_c.c_ppr) <= -8).mean()), "below_over8": R(((dn_c.act - dn_c.c_ppr) >= 8).mean()),
                    "all_over8": R((Ea.y >= 8).mean()), "all_under8": R((Ea.y <= -8).mean())}}
    # the same response model as a point projection (candidate for the blend, reported, not applied)
    B = f[f.B & f.k.notna()]
    def sc(p):
        e = (B.act - p).abs()
        dd = pd.DataFrame({"wk": B.wk, "g": (B.act - B.fin_ppr).abs() - e, "one": 1.0})
        w = dd.groupby("wk")[["g", "one"]].sum()
        wm = dd.groupby("wk").g.mean()
        lo, hi = _boot(w.g, w.one)
        return {"mae": R(e.mean(), 4), "rmse": R(math.sqrt(((B.act - p) ** 2).mean()), 4), "gain": R(dd.g.mean(), 4), "lo": R(lo, 4), "hi": R(hi, 4),
                "t": R(wm.mean() / (wm.std(ddof=1) / math.sqrt(len(wm))), 2) if wm.std() > 0 else None, "weeks_better": int((wm > 1e-9).sum()), "weeks": int(len(wm))}
    ctx = B.ctx_core + B.layers
    blend = {"n": int(len(B)), "pub": R((B.act - B.fin_ppr).abs().mean(), 4), "cons": R((B.act - B.c_ppr).abs().mean(), 4), "ctx": sc(ctx), "num": sc(B.conv_ppr + B.layers),
             "by_season": {int(y): {"pub": R((g.act - g.fin_ppr).abs().mean(), 4), "ctx": R((g.act - (g.ctx_core + g.layers)).abs().mean(), 4)} for y, g in B.groupby("season")}}
    last = coefs[max(coefs)] if coefs else None
    coef = None if last is None else {"mean": [R(v) for v in last["mean"]], "blend": [R(v) for v in last["blend"]], "n": last["n"],
                                      "sigma": {p: [R(v[0]), R(v[1])] for p, v in zip(["QB", "RB", "WR", "TE"], last["sigma"].values())}}
    def rows_for(s_, w_):
        lv = f[(f.season == s_) & (f.week == w_)]
        cc = _pick(lv, "conv")
        if not len(cc):
            return []
        cc = cc.assign(rk=cc.groupby("side").conv.transform(lambda s: s.abs().rank(ascending=False, method="first")))
        wkrows = frame[(frame.season == s_) & (frame.week == w_)]
        return [_call_row(r, wkrows, tier_hit) for r in cc.sort_values(["side", "rk"], ascending=[False, True]).itertuples()]
    lw = int(hist.wk.max())
    per = f[["season", "week", "player_id", "m", "sig", "conv", "conv_ppr", "gap", "gap_vol", "gap_eff", "bucket", "hit_bucket", "elig", "NEW", "Q", "few_g", "career_g"]].copy()
    return {"record": rec, "blend": blend, "coef": coef, "live": rows_for(cs, week), "last": rows_for(lw // 100, lw % 100), "last_week": lw,
            "elig": int(f[(f.season == cs) & (f.week == week)].elig.sum())}, per


# ====================================================================================== breakout
def _games(cs):
    """Per-game player table (targets, carries, snaps) and team table (targets, plays, main passer) from the raw play-by-play."""
    cols = ["game_id", "season", "week", "season_type", "posteam", "play_type", "qb_scramble", "sack", "pass_attempt",
            "receiver_player_id", "rusher_player_id", "passer_player_id", "two_point_attempt", "pass_oe"]
    pl = pd.read_csv(D.CACHE / "players.csv", low_memory=False)
    pfr2g = pl.dropna(subset=["pfr_id", "gsis_id"]).drop_duplicates("pfr_id").set_index("pfr_id").gsis_id
    PG, TG = [], []
    for y in range(D.FIRST_SEASON, cs + 1):
        p = pd.read_parquet(D.CACHE / f"pbp_{y}.parquet", columns=cols)
        p = p[(p.season_type == "REG") & p.posteam.notna() & (p.two_point_attempt.fillna(0) == 0)].copy()
        z = lambda c: p[c].fillna(0)   # noqa: E731
        live = p.play_type.isin(["pass", "run"])
        scr = live & (z("qb_scramble") == 1)
        p["att"] = (live & (z("pass_attempt") == 1) & (z("sack") == 0) & ~scr).astype(float)
        p["tgt"] = ((p.att == 1) & p.receiver_player_id.notna()).astype(float)
        p["des"] = ((p.play_type == "run") & ~scr & p.rusher_player_id.notna()).astype(float)
        p["play"] = live.astype(float)
        rec = p[p.tgt == 1].groupby(["game_id", "season", "week", "posteam", "receiver_player_id"], as_index=False).tgt.sum() \
            .rename(columns={"receiver_player_id": "player_id", "posteam": "team", "tgt": "targets"})
        rush = p[p.des == 1].groupby(["game_id", "season", "week", "posteam", "rusher_player_id"], as_index=False).des.sum() \
            .rename(columns={"rusher_player_id": "player_id", "posteam": "team", "des": "carries"})
        pg = rec.merge(rush, on=["game_id", "season", "week", "team", "player_id"], how="outer")
        sn = pd.read_csv(D.CACHE / f"snaps_{y}.csv")
        sn = sn[sn.game_type == "REG"].copy()
        sn["player_id"] = sn.pfr_player_id.map(pfr2g)
        sn = sn.dropna(subset=["player_id"]).groupby(["game_id", "player_id"], as_index=False).agg(
            season=("season", "first"), week=("week", "first"), team=("team", "first"), snaps=("offense_snaps", "sum"),
            snap_pct=("offense_pct", "max"), st_snaps=("st_snaps", "sum"))
        pg = pg.merge(sn, on=["game_id", "season", "week", "player_id"], how="outer", suffixes=("", "_s"))
        pg["team"] = pg.team.fillna(pg.team_s)
        pg = pg.drop(columns="team_s")
        num = [c for c in pg.columns if c not in ("game_id", "season", "week", "team", "player_id")]
        pg[num] = pg[num].fillna(0.0)
        PG.append(pg)
        tg = p.groupby(["game_id", "season", "week", "posteam"], as_index=False).agg(T_tg=("tgt", "sum"), T_pl=("play", "sum"), proe=("pass_oe", "mean")).rename(columns={"posteam": "team"})
        qb = p[p.att == 1].groupby(["game_id", "posteam", "passer_player_id"], as_index=False).att.sum().sort_values("att").drop_duplicates(["game_id", "posteam"], keep="last")
        TG.append(tg.merge(qb.rename(columns={"posteam": "team", "passer_player_id": "qb_main"})[["game_id", "team", "qb_main"]], on=["game_id", "team"], how="left"))
    pg, tg = pd.concat(PG, ignore_index=True), pd.concat(TG, ignore_index=True)
    pg = pg.merge(tg[["game_id", "team", "T_tg", "T_pl"]], on=["game_id", "team"], how="left")
    pg["pos"] = pg.player_id.map(pl.drop_duplicates("gsis_id").set_index("gsis_id").position).replace({"FB": "RB", "HB": "RB"})
    for c in ("player_id", "team", "pos"):
        pg[c] = pg[c].astype(object)
    for c in ("team", "qb_main"):
        tg[c] = tg[c].astype(object)
    return pg, tg


def _brk_features(frame, pg, tgm, cs, week):
    keep = ["season", "week", "team", "opp", "player_id", "pos", "full_name", "qb_id", "p_play", "report_status", "act", "fp_ppr", "c_ppr", "fin_ppr",
            "vac_t", "vac_c", "tsh_s", "snp_s", "implied", "spread"]
    d = frame.loc[frame.pos.isin(["WR", "TE", "RB"]) & (frame.season >= 2024), keep].copy()
    for c in ("player_id", "team", "qb_id", "pos"):
        d[c] = d[c].astype(object)
    h = pg[pg.pos.isin(["WR", "TE", "RB"]) & (pg.season >= 2023)].copy()
    h = h[(h.snaps + h.st_snaps + h.targets + h.carries) > 0].sort_values(["player_id", "season", "week"]).reset_index(drop=True)
    sd = lambda a, b: a / b.replace(0, np.nan)   # noqa: E731
    h["snp"] = h.snap_pct.where(h.snap_pct > 0, sd(h.snaps, h.T_pl)).fillna(0).clip(0, 1)
    h["tsh"] = sd(h.targets, h.T_tg).fillna(0)
    g = h.groupby(["player_id", "season"], sort=False)
    def pmean(c, lo, hi):
        s = sum(g[c].shift(k).fillna(0) for k in range(lo, hi + 1))
        n = sum(g[c].shift(k).notna().astype(float) for k in range(lo, hi + 1))
        return s / n.replace(0, np.nan)
    H = h[["player_id"]].copy()
    H["h_season"] = h.season
    H["_tw"] = (h.season * 100 + h.week).astype("int64")
    H["snp1"], H["tsh1"], H["tg1"], H["snp_p4"] = h.snp, h.tsh, h.targets, pmean("snp", 1, 4)
    H["h_tw"] = H._tw
    d["_tw"] = (d.season * 100 + d.week).astype("int64")
    d["_o"] = np.arange(len(d))
    d = pd.merge_asof(d.sort_values("_tw"), H.sort_values("_tw"), on="_tw", by="player_id", allow_exact_matches=False).sort_values("_o")
    same = d.h_season == d.season
    d.loc[~same, ["snp1", "tsh1", "tg1", "snp_p4"]] = np.nan
    d["played_before"] = same.astype(int)
    # "last game" means the team's last game: a player who sat it out shows 0 there, not his own previous game
    t = tgm[["season", "week", "team"]].copy()
    t["_tw"] = (t.season * 100 + t.week).astype("int64")
    t = t.assign(t_last=t._tw).sort_values("_tw")[["_tw", "team", "t_last"]].drop_duplicates(["_tw", "team"])
    d = pd.merge_asof(d.sort_values("_tw"), t, on="_tw", by="team", allow_exact_matches=False).sort_values("_o")
    d["missed"] = (same & (d.t_last // 100 == d.season) & (d.h_tw < d.t_last)).astype(int)
    d.loc[d.missed == 1, ["snp1", "tsh1", "tg1"]] = 0.0
    d["role_jump"] = d.snp1 - d.snp_p4.fillna(d.snp1)
    d["gap"] = d.fp_ppr - d.c_ppr
    d["live"] = ((d.season == cs) & (d.week >= week)).astype(int)
    d["act0"] = d.act.fillna(0.0)
    d["y15"] = (d.act0 >= BRK_PTS).astype(float)
    d["is_wr"], d["is_te"], d["c2"], d["f2"] = (d.pos == "WR").astype(float), (d.pos == "TE").astype(float), d.c_ppr ** 2, d.fin_ppr ** 2
    d["tw"] = d.season * 100 + d.week
    return d.drop(columns=["_o"])


def _brk_walk(E, feats, keep_last=False):
    p, last = pd.Series(np.nan, index=E.index), None
    for tw in sorted(E.tw.unique()):
        if tw < BRK_FIRST:
            continue
        tr, te = E[(E.tw < tw) & (E.live == 0)], E[E.tw == tw]
        if len(tr) < 500 or tr.y15.sum() < 10:
            continue
        mu, sd = tr[feats].median(), tr[feats].std().replace(0, 1)
        Xa = ((tr[feats].fillna(mu) - mu) / sd).to_numpy(float)
        Xb = ((te[feats].fillna(mu) - mu) / sd).clip(-6, 6)
        b = _fit_logit(Xa, tr.y15.to_numpy(float), BRK_LAM)
        p[te.index] = 1 / (1 + np.exp(-(b[0] + Xb.to_numpy(float) @ b[1:])))
        last = {"beta": b, "n": len(tr), "k": int(tr.y15.sum())}
    return (p, last) if keep_last else p


def _wilson(k, n, z=1.96):
    if not n:
        return None, None
    p, d = k / n, 1 + z * z / n
    c, h = (p + z * z / (2 * n)) / d, z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return c - h, c + h


def _brk_rule(g, rng):
    if not len(g):
        return None
    k = int(g.y15.sum())
    m, t = _wk_t(g.y15 - g.p_cons, g.tw)
    lo, hi = _wilson(k, len(g))
    def boot(col):                                  # one-sided, resampling whole weeks (rows in a week are not independent)
        if g[col].isna().all():
            return None
        w = g.groupby("tw").agg(y=("y15", "sum"), e=(col, "sum"))
        if len(w) < 3:
            return None
        i = rng.integers(0, len(w), (4000, len(w)))
        ex = w.y.to_numpy()[i].sum(1) - w.e.to_numpy()[i].sum(1)
        return float(f"{((ex <= 0) if k > w.e.sum() else (ex >= 0)).mean():.2g}")
    return {"n": int(len(g)), "hits": k, "exp": R(g.p_cons.sum(), 1), "exp_pub": R(g.p_pub.sum(), 1), "rate": R(g.y15.mean()), "lo": R(lo), "hi": R(hi),
            "implied": R(g.p_cons.mean()), "implied_pub": R(g.p_pub.mean()), "t": R(t, 2), "p": boot("p_cons"), "p_pub": boot("p_pub"),
            "weeks": int(g.tw.nunique()), "edge": R((g.act0 - g.c_ppr).mean(), 2),
            "by_season": {int(y): {"n": int(len(x)), "hits": int(x.y15.sum()), "exp": R(x.p_cons.sum(), 1), "exp_pub": R(x.p_pub.sum(), 1)} for y, x in g.groupby("season")}}


def breakout(frame, cs, week, tables=None):
    pg, tgm = tables or _games(cs)
    d = _brk_features(frame, pg, tgm, cs, week)
    E = d[d.c_ppr.notna() & (d.c_ppr <= BRK_CONS) & (d.played_before == 1) & (d.week >= 2) & ~d.report_status.isin(["Out", "Doubtful"])].copy()
    E["p15"], last = _brk_walk(E, BRK_FEATS, keep_last=True)
    E["p_cons"] = _brk_walk(E, BRK_CONLY)
    E["p_pub"] = _brk_walk(E, BRK_PONLY)                  # what the published number alone implies: the fair baseline for a list shown next to it
    E["lift"] = E.p15 / E.p_cons
    E["call"] = ((E.gap >= CALL_GAP) & (E.c_ppr >= CALL_LO)).astype(int)
    O = E[E.p15.notna() & (E.live == 0)].copy()
    P = E[E.live == 0]
    rng = np.random.default_rng(7)
    def topk(score, k=10):
        t = O.sort_values(score, ascending=False).groupby("tw").head(k)
        return {"prec": R(t.y15.mean()), "edge": R((t.act0 - t.c_ppr).mean(), 2)}
    bands = []
    for lo, hi in ((-1, 0), (0, 2), (2, 4), (4, 6), (6, 7), (7, 8)):
        g = P[(P.c_ppr > lo) & (P.c_ppr <= hi)]
        bands.append({"lo": max(lo, 0), "hi": hi, "n": int(len(g)), "rate": R(g.y15.mean(), 4)})
    cal = O.groupby(pd.cut(O.p15, BRK_BINS), observed=True).agg(n=("y15", "size"), pred=("p15", "mean"), obs=("y15", "mean"))
    obs = cal.obs
    pk = O[O.p15 >= .03].sort_values("lift", ascending=False).groupby("tw").head(10)
    m, t = _wk_t(pk.y15 - pk.p_cons, pk.tw)
    info = {
        "base": {"n": int(len(P)), "hits": int(P.y15.sum()), "rate": R(P.y15.mean(), 4), "per_week": R(P.groupby("tw").y15.sum().mean(), 1), "elig_pw": R(P.groupby("tw").size().mean(), 0),
                 "by_pos": {p_: {"n": int(len(g)), "rate": R(g.y15.mean(), 4)} for p_, g in P.groupby("pos")}},
        "bands": bands,
        "oos": {"n": int(len(O)), "hits": int(O.y15.sum()), "weeks": int(O.tw.nunique()), "rate": R(O.y15.mean(), 4), "window": [int(O.tw.min()), int(O.tw.max())],
                "auc": {"cons": R(_auc(O.y15.to_numpy(), O.c_ppr.to_numpy())), "model": R(_auc(O.y15.to_numpy(), O.fp_ppr.to_numpy())),
                        "pub": R(_auc(O.y15.to_numpy(), O.fin_ppr.to_numpy())), "ours": R(_auc(O.y15.to_numpy(), O.p15.to_numpy()))},
                "top10": {"ours": topk("p15"), "cons": topk("c_ppr"), "pub": topk("fin_ppr"), "gap": topk("gap")}},
        "call": _brk_rule(O[O.call == 1], rng),
        "call_fwd": _brk_rule(O[(O.call == 1) & (O.tw >= CALL_FROZEN)], rng),
        "frozen": CALL_FROZEN,
        "gap_low": _brk_rule(O[(O.gap >= CALL_GAP) & (O.c_ppr < CALL_LO)], rng),
        "fade_implied": _brk_rule(O[(O.implied < 18) & (O.c_ppr >= CALL_LO)], rng),
        "role_jump": _brk_rule(O[(O.role_jump >= .25) & (O.c_ppr >= 3)], rng),
        "lift": {"n": int(len(pk)), "rate": R(pk.y15.mean()), "implied": R(pk.p_cons.mean()), "t": R(t, 2), "edge": R((pk.act0 - pk.c_ppr).mean(), 2)},
        "cal": [{"lo": R(i.left), "hi": R(i.right), "n": int(r.n), "pred": R(r.pred), "obs": R(r.obs)} for i, r in cal.iterrows()],
        "coef": None if last is None else {"names": ["intercept"] + BRK_FEATS, "beta": [R(v) for v in last["beta"]], "n": last["n"], "k": last["k"]},
        "rule": {"gap": CALL_GAP, "lo": CALL_LO, "hi": BRK_CONS, "pts": BRK_PTS},
    }
    def rows_for(s_, w_, top=15):
        L = E[(E.season == s_) & (E.week == w_) & E.p15.notna()].copy()
        if not len(L):
            return []
        L["p15_cal"] = pd.cut(L.p15, BRK_BINS).map(obs).astype(float)
        L["rk"] = L.p15.rank(ascending=False, method="first")
        L["rk_lift"] = L.lift.where(L.p15 >= .03).rank(ascending=False, method="first")
        show = L[(L.rk <= top) | (L.call == 1) | (L.rk_lift <= 5)].sort_values(["call", "p15"], ascending=[False, False])
        return [{"id": r.player_id, "name": r.full_name, "pos": r.pos, "team": r.team, "opp": r.opp, "rank": int(r.rk), "n": int(len(L)),
                 "p15": R(r.p15), "p15c": R(r.p15_cal), "pc": R(r.p_cons), "lift": R(r.lift, 2), "call": int(r.call), "cons": R(r.c_ppr, 1), "raw": R(r.fp_ppr, 1),
                 "pub": R(r.fin_ppr, 1), "tsh": R(r.tsh_s), "snp1": R(r.snp1, 2), "snp4": R(r.snp_p4, 2), "tg1": R(r.tg1, 0), "implied": R(r.implied, 1),
                 "miss": int(r.missed), "low": int(r.implied < 18), "status": None if pd.isna(r.report_status) else r.report_status, "vac": R(r.vac_c if r.pos == "RB" else r.vac_t, 2), "pplay": R(r.p_play, 2),
                 "act": R(r.act, 1) if pd.notna(r.act) else (0.0 if r.live == 0 else None)} for r in show.itertuples()]
    lw = int(O.tw.max())
    per = E[["season", "week", "player_id", "p15", "p_cons", "lift", "call"]].copy()
    per["p15_cal"] = pd.cut(per.p15, BRK_BINS).map(obs).astype(float)
    return {**info, "live": rows_for(cs, week), "last": rows_for(lw // 100, lw % 100), "last_week": lw,
            "elig": int(((E.season == cs) & (E.week == week)).sum())}, per


# ====================================================================================== star risk
def _shap3(a, b):
    """Shapley split of prod(b) - prod(a) over three multiplicative factors."""
    out = np.zeros((len(a[0]), 3))
    for perm in itertools.permutations(range(3)):
        cur = [a[0].copy(), a[1].copy(), a[2].copy()]
        for i in perm:
            before = cur[0] * cur[1] * cur[2]
            cur[i] = b[i].copy()
            out[:, i] += (cur[0] * cur[1] * cur[2] - before) / 6
    return out


def _star_features(frame, pg, tgm, truth):
    f = frame.copy()
    f["tw"] = (f.season * 100 + f.week).astype("int64")
    og = tgm.copy()
    og["tw"] = (og.season * 100 + og.week).astype("int64")
    og = og.sort_values(["team", "tw"]).reset_index(drop=True)
    og["O_proe"] = og.groupby("team", sort=False).proe.rolling(STAR_W, min_periods=1).mean().reset_index(level=0, drop=True)
    tgt = pg[pg.targets > 0][["game_id", "team", "player_id", "targets"]].rename(columns={"targets": "tg"})
    h = f[f.playedg.astype(bool) & f.pos.isin(["WR", "TE"])][["game_id", "team", "player_id", "tw", "a_Ttg"]]
    h = h.merge(tgt, on=["game_id", "team", "player_id"], how="left").fillna({"tg": 0.0})
    old = tgt.merge(og[og.season < f.season.min()][["game_id", "team", "tw", "T_tg"]], on=["game_id", "team"]).rename(columns={"T_tg": "a_Ttg"})
    h = pd.concat([old[["game_id", "team", "player_id", "tw", "a_Ttg", "tg"]], h], ignore_index=True).sort_values(["player_id", "tw"]).reset_index(drop=True)
    g = h.groupby("player_id", sort=False)
    h["tg8"] = g.tg.rolling(STAR_W, min_periods=1).sum().reset_index(level=0, drop=True)
    h["Ttg8"] = g.a_Ttg.rolling(STAR_W, min_periods=1).sum().reset_index(level=0, drop=True)
    h["n8"] = g.tg.rolling(STAR_W, min_periods=1).count().reset_index(level=0, drop=True)
    h["tsh8"] = h.tg8 / h.Ttg8
    h["my_last"] = h.tw
    x = f[f.pos.isin(["WR", "TE"])].copy()
    x["_o"] = np.arange(len(x))
    for c in ("player_id", "team"):
        x[c] = x[c].astype(object)
        h[c] = h[c].astype(object)
    og["team"] = og["team"].astype(object)
    x = pd.merge_asof(x.sort_values("tw"), h[["player_id", "tw", "tsh8", "n8", "my_last"]].sort_values("tw"), on="tw", by="player_id", allow_exact_matches=False)
    x = pd.merge_asof(x.sort_values("tw"), og[["team", "tw", "O_proe"]].assign(t_last=og.tw).sort_values("tw"), on="tw", by="team", allow_exact_matches=False)
    x = x.sort_values("_o").drop(columns="_o").reset_index(drop=True)
    gp = x.played.astype(bool)
    x["act2"] = np.where(x.act.isna() & x.playedg.astype(bool) & gp, 0.0, x.act)
    x["logE"] = np.log(x.c_ppr.clip(lower=3))
    pre = pd.to_datetime(x.e_date, errors="coerce") < pd.to_datetime(x.gameday, errors="coerce")
    x["e_sd_f"] = x.e_sd.where(pre & (x.e_sd > 0))
    x["e_sd_miss"] = x.e_sd_f.isna().astype(float)
    x["share_ok"] = (x.tsh8 >= STAR_SHARE) & (x.n8 >= STAR_MIN_G) & (x.tw - x.my_last <= 118)
    x["bust"] = (x.act2 <= 0.5 * x.c_ppr).astype(float)
    x["bust_tg"] = (x.a_tg <= 0.5 * x.c_tgt).astype(float)
    ok = gp & x.playedg.astype(bool) & x.c_ppr.notna()
    x["star"] = ok & x.share_ok & (x.c_ppr >= STAR_CONS)
    x["wide"] = ok & (x.c_ppr >= STAR_WIDE)
    t = truth[["player_id", "season", "week", "receptions", "receiving_yards", "receiving_tds"]].drop_duplicates(["player_id", "season", "week"])
    t = t.assign(rpts=t.receptions + t.receiving_yards / 10 + 6 * t.receiving_tds)[["player_id", "season", "week", "rpts"]]
    x = x.merge(t, on=["player_id", "season", "week"], how="left")
    x["rpts"] = x.rpts.fillna(0.0)
    # why a line fell short: receiving points = team targets x target share x points per target (Shapley over the three)
    Te = (x.t_db * x.t_tpd).to_numpy(float)
    Erec = (x.c_rec + x.c_recyd / 10 + 6 * x.c_rectd).to_numpy(float)
    s_e, e_e = x.c_tgt.to_numpy(float) / Te, Erec / x.c_tgt.to_numpy(float)
    s_a = (x.a_tg / x.a_Ttg.replace(0, np.nan)).to_numpy(float)
    e_a = np.where(x.a_tg > 0, x.rpts / x.a_tg.replace(0, np.nan), e_e)
    c = _shap3((Te, s_e, e_e), (x.a_Ttg.to_numpy(float), s_a, e_a))
    x["d_vol"], x["d_share"], x["d_eff"] = c[:, 0], c[:, 1], c[:, 2]
    x["short"] = x.act2 - x.c_ppr
    x["d_other"] = x.short - (x.rpts - Erec)
    x["T_e"] = Te
    return x


def _star_train(tr, feats, ycol):
    mu, sd = tr[feats].mean(), tr[feats].std().replace(0, 1)
    X = ((tr[feats] - mu) / sd).fillna(0).to_numpy(float)
    b = _fit_logit(X, tr[ycol].to_numpy(float), STAR_RIDGE)
    off, s = 0.0, tr.star.to_numpy(bool)
    if s.sum() >= 50:
        z, target = np.c_[np.ones(s.sum()), X[s]] @ b, tr.loc[tr.star, ycol].mean()
        for _ in range(40):
            m = (1 / (1 + np.exp(-(z + off)))).mean()
            off += math.log(target / (1 - target)) - math.log(m / (1 - m))
    return {"feats": list(feats), "mu": mu, "sd": sd, "b": b, "off": off}


def _star_predict(m, d):
    Z = ((d[m["feats"]] - m["mu"]) / m["sd"]).fillna(0).to_numpy(float)
    return 1 / (1 + np.exp(-(m["b"][0] + m["off"] + Z @ m["b"][1:])))


def star_risk(frame, truth, cs, week, tables=None):
    pg, tgm = tables or _games(cs)
    x = _star_features(frame, pg, tgm, truth)
    live_tw = cs * 100 + week
    ev = x[x.star & (x.tw >= BRK_FIRST) & (x.tw < live_tw)]
    p, base = pd.Series(np.nan, index=ev.index), pd.Series(np.nan, index=ev.index)
    for t in sorted(ev.tw.unique()):
        tr, te = x[x.wide & (x.tw < t)], ev[ev.tw == t]
        base.loc[te.index] = x[x.star & (x.tw < t)].bust.mean()
        p.loc[te.index] = _star_predict(_star_train(tr, STAR_FEATS, "bust"), te) if len(tr) >= 150 else base.loc[te.index]
    ev = ev.assign(p=p, base=base)
    # deep-threat flag: aDOT at or above the 80th percentile of earlier star rows
    x["deep"], x["deep_thr"] = False, np.nan
    st = x[x.star].sort_values("tw")
    for t in sorted(set(st.tw[st.tw >= BRK_FIRST]) | {live_tw}):
        prev = st[st.tw < t].adot
        if len(prev) >= 100:
            thr = prev.quantile(DEEP_Q)
            m = (x.tw == t) & x.share_ok & (x.c_ppr >= STAR_CONS)
            x.loc[m, "deep_thr"] = thr
            x.loc[m, "deep"] = x.loc[m, "adot"] >= thr
    ev = ev.assign(deep=x.loc[ev.index, "deep"])
    S = x[x.star & (x.tw < live_tw)]
    y, pp, bb = ev.bust.to_numpy(float), ev.p.to_numpy(float), ev.base.to_numpy(float)
    rng = np.random.default_rng(0)
    A, Dd = [], []
    for _ in range(1000):
        i = rng.integers(0, len(y), len(y))
        A.append(_auc(y[i], pp[i]) or .5)
        Dd.append(((bb[i] - y[i]) ** 2).mean() - ((pp[i] - y[i]) ** 2).mean())
    b0, b1 = ((bb - y) ** 2).mean(), ((pp - y) ** 2).mean()
    busts = S[S.bust == 1]
    parts = busts[["d_vol", "d_share", "d_eff", "d_other", "short"]].mean()
    fin, act = ev.fin_ppr.to_numpy(float), ev.act2.to_numpy(float)
    shaded = np.where(ev.deep, fin * DEEP_SHADE, fin)
    dg = np.abs(act - fin) - np.abs(act - shaded)
    dch = dg[ev.deep.to_numpy(bool)]
    info = {
        "rule": {"share": STAR_SHARE, "cons": STAR_CONS, "window": STAR_W, "deep_q": DEEP_Q},
        "base": {"n": int(len(S)), "bust": R(S.bust.mean()), "bust_tg": R(S.bust_tg.mean()),
                 "by_season": {int(k): {"n": int(len(g)), "bust": R(g.bust.mean()), "bust_tg": R(g.bust_tg.mean())} for k, g in S.groupby("season")},
                 "by_pos": {k: {"n": int(len(g)), "bust": R(g.bust.mean())} for k, g in S.groupby("pos")},
                 "vol_half": {"n": int((S.a_Ttg <= 0.5 * S.T_e).sum()), "rate": R((S.a_Ttg <= 0.5 * S.T_e).mean(), 4)}},
        "parts": {"n": int(len(busts)), "short": R(parts.short, 2), "vol": R(parts.d_vol / parts.short), "share": R(parts.d_share / parts.short),
                  "eff": R(parts.d_eff / parts.short), "other": R(parts.d_other / parts.short)},
        "score": {"n": int(len(ev)), "busts": int(y.sum()), "base": R(y.mean()), "skill": R(100 * (1 - b1 / b0), 1),
                  "skill_ci": [R(100 * np.quantile(Dd, .025) / b0, 1), R(100 * np.quantile(Dd, .975) / b0, 1)],
                  "auc": R(_auc(y, pp)), "auc_ci": [R(np.quantile(A, .025)), R(np.quantile(A, .975))],
                  "top10": R(y[pp >= np.quantile(pp, .9)].mean()), "top20": R(y[pp >= np.quantile(pp, .8)].mean()), "bottom20": R(y[pp <= np.quantile(pp, .2)].mean()),
                  "by_season": {int(k): {"top": R(g[g.p >= ev.p.quantile(.8)].bust.mean()), "rest": R(g[g.p < ev.p.quantile(.8)].bust.mean())} for k, g in ev.groupby("season")}},
        "deep": {"n": int(S.deep.sum()) if "deep" in S else 0,
                 "bust_deep": R(ev[ev.deep].bust.mean()), "bust_rest": R(ev[~ev.deep].bust.mean()), "n_deep": int(ev.deep.sum()), "n_rest": int((~ev.deep).sum()),
                 "shade": {"x": DEEP_SHADE, "mae_before": R(np.abs(act - fin).mean(), 3), "mae_after": R(np.abs(act - shaded).mean(), 3),
                           "t": R(dch.mean() / (dch.std(ddof=1) / math.sqrt(len(dch))), 2) if len(dch) > 5 and dch.std() > 0 else None,
                           "bias": R((act - fin)[ev.deep.to_numpy(bool)].mean(), 2)}},
    }
    def rows_for(tw_, hist_rows=None):
        if hist_rows is None:                                           # live week: fit on everything finished
            tr = x[x.wide & (x.tw < tw_)]
            L = x[(x.tw == tw_) & x.c_ppr.notna() & x.share_ok & (x.c_ppr >= STAR_CONS)].copy()
            if not len(L) or len(tr) < 150:
                return []
            L["p"] = _star_predict(_star_train(tr, STAR_FEATS, "bust"), L)
        else:
            L = hist_rows.copy()
        L["pct"] = [float((ev.p < v).mean()) for v in L.p]
        out = []
        for r in L.sort_values("p", ascending=False).itertuples():
            done = pd.notna(r.act2) and hist_rows is not None
            out.append({"id": r.player_id, "name": r.full_name, "pos": r.pos, "team": r.team, "opp": r.opp, "cons": R(r.c_ppr, 1), "raw": R(r.fp_ppr, 1),
                        "pub": R(r.fin_ppr, 1), "p": R(r.p), "pct": R(r.pct, 2), "deep": bool(r.deep), "adot": R(r.adot, 1), "tsh8": R(r.tsh8),
                        "esd": R(r.e_sd_f, 1), "proe": R(r.O_proe, 1), "pplay": R(r.p_play, 2), "status": None if pd.isna(r.report_status) else r.report_status,
                        "away": bool(pd.notna(r.my_last) and pd.notna(r.t_last) and r.my_last < r.t_last), "lastw": int(r.my_last % 100) if pd.notna(r.my_last) else None,
                        "act": R(r.act2, 1) if done else None, "bust": int(r.bust) if done else None,
                        "tg": [R(r.a_tg, 0), R(r.c_tgt, 1)] if done else None, "T": [R(r.a_Ttg, 0), R(r.T_e, 1)] if done else None,
                        "parts": [R(r.d_vol, 1), R(r.d_share, 1), R(r.d_eff, 1), R(r.d_other, 1)] if done else None})
        return out
    lw = int(ev.tw.max())
    info["live"] = rows_for(live_tw)
    info["last"] = rows_for(lw, ev[ev.tw == lw].assign(deep=lambda q: q.deep))
    info["last_week"] = lw
    info["deep_thr"] = R(x.loc[x.tw == live_tw, "deep_thr"].max(), 2)
    per = x[["season", "week", "player_id", "tsh8", "share_ok", "star", "deep", "bust", "d_vol", "d_share", "d_eff", "d_other", "short", "a_Ttg", "T_e"]].copy()
    pe = ev[["season", "week", "player_id", "p"]]
    lp = pd.DataFrame([{"season": cs, "week": week, "player_id": r["id"], "p": r["p"]} for r in info["live"]])
    if len(lp):                                                         # live rows are not in ev (no result yet): add their risk
        pe = pd.concat([pe, lp], ignore_index=True)
    per = per.merge(pe, on=["season", "week", "player_id"], how="left")
    return info, per


# ====================================================================================== last week's surprises
def review(frame, cs, week, conv_per, brk_per, star_per, role_per=None, n=6):
    """The biggest misses of the consensus in the last finished week, and what our lists said before kickoff."""
    f = frame[(frame.season == cs) & (frame.week < week) & frame.act.notna() & frame.c_ppr.notna()]
    if not len(f):
        return None
    lw = int(f.week.max())
    f = f[f.week == lw].copy()
    key = ["season", "week", "player_id"]
    f = f.merge(conv_per[key + ["m", "conv", "conv_ppr", "elig"]], on=key, how="left")
    f = f.merge(brk_per[key + ["p15_cal", "p_cons", "call"]], on=key, how="left")
    f = f.merge(star_per[key + ["star", "p", "d_vol", "d_share", "d_eff", "d_other", "T_e"]], on=key, how="left")
    if role_per is not None:
        f = f.merge(role_per[key + ["role_sneak", "o_rtd", "g_n_SN", "g_a_sntd", "sneak_sh"]], on=key, how="left")
    f["surp"] = f.act - f.c_ppr
    e = f[f.elig == True]                                           # noqa: E712
    rk_up = e[e.conv > 0].conv.rank(ascending=False, method="first")
    rk_dn = (-e[e.conv < 0].conv).rank(ascending=False, method="first")
    f["crk"] = pd.concat([rk_up, -rk_dn]).reindex(f.index)
    pool = f[(f.c_ppr >= 4) | (f.act >= 12)]
    out = []
    for r in pd.concat([pool.nlargest(n, "surp"), pool.nsmallest(n, "surp")]).itertuples():
        d = {"id": r.player_id, "name": r.full_name, "pos": r.pos, "team": r.team, "opp": r.opp, "cons": R(r.c_ppr, 1), "raw": R(r.fp_ppr, 1),
             "pub": R(r.fin_ppr, 1), "act": R(r.act, 1), "surp": R(r.surp, 1), "side": int(np.sign(r.fp_ppr - r.c_ppr)),
             "crk": None if pd.isna(r.crk) else int(r.crk), "call": int(r.call) if pd.notna(r.call) else 0,
             "p15": R(r.p15_cal), "pc": R(r.p_cons), "star": bool(r.star) if pd.notna(r.star) else False, "pb": R(r.p),
             "parts": [R(r.d_vol, 1), R(r.d_share, 1), R(r.d_eff, 1), R(r.d_other, 1)] if (pd.notna(r.star) and r.star and pd.notna(r.d_vol)) else None,
             "T": [R(r.a_Ttg, 0), R(r.T_e, 1)] if pd.notna(r.T_e) else None, "tg": [R(r.a_tg, 0), R(r.c_tgt, 1)] if pd.notna(r.c_tgt) else None}
        if role_per is not None and pd.notna(r.role_sneak) and bool(r.role_sneak):
            lam = float(r.o_rtd)
            d["sneak"] = {"x": R(lam), "p1": R(1 - math.exp(-lam)), "p2": R(1 - math.exp(-lam) * (1 + lam), 4), "n": int(r.g_n_SN), "td": int(r.g_a_sntd), "share": R(r.sneak_sh, 2)}
        out.append(d)
    hit = pool[np.sign(pool.fp_ppr - pool.c_ppr) != 0]
    return {"week": lw, "rows": out, "n": int(len(pool)),
            "side": {"n": int(len(hit)), "right": R((np.sign(hit.fp_ppr - hit.c_ppr) == np.sign(hit.surp)).mean())}}


CASES = [(2026, 13, "00-0039793", "sneak"), (2026, 13, "00-0038543", "smother"), (2026, 13, "00-0041368", "breakout")]


def cases(frame, tables, conv_per, brk_per, star_per, role_per=None):
    """Fixed case files: what every list said before kickoff about the players behind the question, and what happened."""
    pg = tables[0]
    out = []
    key = ["season", "week", "player_id"]
    for s_, w_, pid, kind in CASES:
        r = frame[(frame.season == s_) & (frame.week == w_) & (frame.player_id == pid)]
        if not len(r) or r.act.isna().all():
            continue
        r = r.iloc[0]
        cv = conv_per[(conv_per.season == s_) & (conv_per.week == w_)]
        e = cv[cv.elig == True]                                         # noqa: E712
        me = cv[cv.player_id == pid]
        crk, cside, cn = None, 0, 0
        if len(me) and bool(me.elig.iloc[0]) and pd.notna(me.conv.iloc[0]):
            v = float(me.conv.iloc[0])
            cside = 1 if v > 0 else -1
            same = e[np.sign(e.conv) == cside]
            crk, cn = int(((same.conv * cside) > v * cside).sum()) + 1, int(len(same))
        bk = brk_per[(brk_per.season == s_) & (brk_per.week == w_) & brk_per.p15.notna()]
        mb = bk[bk.player_id == pid]
        st = star_per[(star_per.season == s_) & (star_per.week == w_)]
        ms = st[st.player_id == pid]
        stars = st[st.star == True]                                     # noqa: E712
        h = pg[(pg.player_id == pid) & (pg.season == s_) & (pg.week <= w_)].sort_values("week").tail(6)
        d = {"season": s_, "week": w_, "id": pid, "kind": kind, "name": r.full_name, "pos": r.pos, "team": r.team, "opp": r.opp,
             "cons": R(r.c_ppr, 1), "raw": R(r.fp_ppr, 1), "pub": R(r.fin_ppr, 1), "act": R(r.act, 1),
             "td": {"model": R(r.rush_td), "cons": R(r.c_rushtd)}, "tgt": {"model": R(r.tgt, 1), "cons": R(r.c_tgt, 1), "act": R(r.a_tg, 0)},
             "team_tgt": {"exp": R(r.t_db * r.t_tpd, 1), "act": R(r.a_Ttg, 0)},
             "conv": {"rank": crk, "side": cside, "n": cn, "score": R(me.conv.iloc[0]) if len(me) else None, "elig": bool(me.elig.iloc[0]) if len(me) else False,
                      "few": bool(me.few_g.iloc[0]) if len(me) else False, "games": int(me.career_g.iloc[0]) if len(me) else None},
             "brk": None if not len(mb) else {"p15": R(mb.p15_cal.iloc[0]), "raw": R(mb.p15.iloc[0]), "pc": R(mb.p_cons.iloc[0]), "call": int(mb.call.iloc[0]),
                                              "rank": int((bk.p15 > mb.p15.iloc[0]).sum()) + 1, "n": int(len(bk)), "calls": int(bk.call.sum())},
             "star": None if not len(ms) or not bool(ms.star.iloc[0]) else {"p": R(ms.p.iloc[0]), "rank": int((stars.p > ms.p.iloc[0]).sum()) + 1, "n": int(len(stars)),
                                                                           "base": R(stars.p.mean()),
                                                                           "parts": [R(ms.d_vol.iloc[0], 1), R(ms.d_share.iloc[0], 1), R(ms.d_eff.iloc[0], 1), R(ms.d_other.iloc[0], 1)]},
             "hist": [[int(x.week), R(x.targets, 0), R(x.T_tg, 0), R(x.snap_pct, 2)] for x in h.itertuples()]}
        if role_per is not None:
            ro = role_per[(role_per.season == s_) & (role_per.week == w_) & (role_per.player_id == pid)]
            if len(ro):
                lam = float(ro.o_rtd.iloc[0])
                d["role"] = {"sneaker": bool(ro.role_sneak.iloc[0]), "x": R(lam), "p1": R(1 - math.exp(-lam)), "p2": R(1 - math.exp(-lam) * (1 + lam), 4),
                             "share": R(ro.sneak_sh.iloc[0], 2), "ev": R(ro.sneak_ev.iloc[0], 1), "sh1": R(ro.sh_Y1.iloc[0], 3),
                             "n": int(ro.g_n_SN.iloc[0]), "td": int(ro.g_a_sntd.iloc[0])}
        out.append(d)
    return out


def player_map(per, role_per, cs, week):
    """Compact per-player marks for the week being projected (player cards, board, matchups)."""
    out = {}
    put = lambda pid, k, v: out.setdefault(pid, {}).__setitem__(k, v)   # noqa: E731
    cv = per["conv"]
    cv = cv[(cv.season == cs) & (cv.week == week) & (cv.elig == True) & cv.conv.notna()]   # noqa: E712
    for sgn in (1, -1):
        s = cv[np.sign(cv.conv) == sgn].sort_values("conv", ascending=sgn < 0)
        for i, r in enumerate(s.itertuples(), 1):
            put(r.player_id, "cv", {"s": R(r.conv), "side": sgn, "r": i, "n": int(len(s)), "p": R(r.conv_ppr, 1)})
    bk = per["brk"]
    bk = bk[(bk.season == cs) & (bk.week == week) & bk.p15.notna()].sort_values("p15", ascending=False)
    for i, r in enumerate(bk.itertuples(), 1):
        put(r.player_id, "bk", {"p": R(r.p15_cal), "c": R(r.p_cons), "call": int(r.call), "r": i, "n": int(len(bk))})
    st = per["star"]
    st = st[(st.season == cs) & (st.week == week) & st.p.notna()].sort_values("p", ascending=False)   # p is set only for star rows
    for i, r in enumerate(st.itertuples(), 1):
        put(r.player_id, "rk", {"p": R(r.p), "r": i, "n": int(len(st))})
    if role_per is not None:
        ro = role_per[(role_per.season == cs) & (role_per.week == week)]
        ro = ro[ro.role_sneak | ro.role_bqb | ro.role_qb | ro.role_gl]
        for r in ro.itertuples():
            lam = float(r.o_rtd)
            t = "sneak" if r.role_sneak else ("bqb" if r.role_bqb else ("qb" if r.role_qb else "gl"))
            put(r.player_id, "ro", {"t": t, "x": R(lam), "p1": R(1 - math.exp(-lam)), "p2": R(1 - math.exp(-lam) * (1 + lam), 4)})
    return out


def study(frame, truth, cs, week, role_per=None, tables=None):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        tables = tables if tables is not None else _games(cs)
        conv, conv_per = conviction(frame, truth, cs, week)
        brk, brk_per = breakout(frame, cs, week, tables)
        star, star_per = star_risk(frame, truth, cs, week, tables)
        rev = review(frame, cs, week, conv_per, brk_per, star_per, role_per)
        cf = cases(frame, tables, conv_per, brk_per, star_per, role_per)
    return {"conv": conv, "brk": brk, "star": star, "review": rev, "cases": cf}, {"conv": conv_per, "brk": brk_per, "star": star_per}
