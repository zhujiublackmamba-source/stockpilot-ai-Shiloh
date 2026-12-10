"""Bold takes: each week, the players where our own number disagrees most with the expert consensus.

Two lists, three names each at most, picked by one frozen rule (ROOM v3).  Nothing here moves the published projection.

  start tier   consensus positional rank <= 24 WR / 24 RB / 12 TE (rank among the rows that have a consensus that week)
  BOOM         pool: WR / RB / TE outside the start tier, consensus >= 3 points, not Out / Doubtful.
               event: finishes top 12 WR / RB or top 6 TE in PPR that week.
  BUST         pool: WR / RB / TE inside the start tier, not Out / Doubtful.
               event: finishes outside the top 36 WR / RB or top 18 TE.  A player with no stat line scores 0: a bust.
  own number   fin_own = published number minus the expert-ranking layer (e_adj), i.e. our model plus our own layers.
  p_cons       consensus-implied chance of the event: per position, an L2 logistic (lambda 10) on [z, z^2] with
  p_ours       z = standardised consensus (p_cons) or own number (p_ours); fitted on that side's pool rows of earlier
               weeks only.  Same recipe, so the two chances differ only in which projection they read.
  take         signed own gap (boom fin_own - c, bust c - fin_own) >= 1.0 point AND p_ours > p_cons;
               top 3 per side and week by signed gap (0.01), tie-break raw-model gap, consensus, player id.

How it was chosen, honestly: four research tracks (role changes, fat tails, fragile volume, pricing errors) and a
game-total lead were each designed on 2024-25 and run once on 2026 weeks 1-13 by an independent verifier; none
passed.  The pre-registered room rule (v1, ranked by p_ours - p_cons) failed too.  v2 and this v3 were chosen after
seeing those results, so the back-test overstates what to expect.  The only clean test is the forward record,
which starts at FROZEN: takes are logged in bold_log.json at their first build of the week (never rewritten), and
scored from the log after the games.
"""
from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

import calls as CA

POS = ("WR", "RB", "TE")
TIER = {"WR": 24, "RB": 24, "TE": 12}
BOOM_TOP = {"WR": 12, "RB": 12, "TE": 6}
BUST_OUT = {"WR": 36, "RB": 36, "TE": 18}
C_FLOOR, LAM, MIN_N, MIN_EV, K, G_MIN = 3.0, 10.0, 150, 15, 3, 1.0
NBOOT, SEED = 4000, 20261210
FROZEN = 202614                                   # forward record starts here; the rule does not change during 2026
WINDOWS = {"dev": (202401, 202518), "pre": (202601, FROZEN - 1), "all": (202401, FROZEN - 1)}
EXCL = ("Out", "Doubtful")
LOG = Path(__file__).parent / "bold_log.json"
R = CA.R


def _sig(x):
    return 1.0 / (1.0 + np.exp(-np.clip(x, -30, 30)))


def _num(v, d=0.0):
    try:
        v = float(v)
    except (TypeError, ValueError):
        return d
    return v if math.isfinite(v) else d


# ------------------------------------------------------------------ outcomes
def _finish_arrays(truth):
    t = truth[["season", "week", "position", "fp_ppr"]].copy()
    t["position"] = t.position.replace({"FB": "RB", "HB": "RB"})
    return {k: np.sort(g.fp_ppr.to_numpy(float)) for k, g in t.groupby(["season", "week", "position"])}, set(zip(t.season, t.week))


def _finish(season, week, pos, pts, arrs):
    """1 + number of players at the position that week with strictly more PPR points."""
    a = arrs.get((season, week, pos), np.array([]))
    return int(1 + len(a) - np.searchsorted(a, pts, side="right"))


# ------------------------------------------------------------------ pools
def _build(frame, truth, role_per, live_tw):
    f = frame[frame.c_ppr.notna() & frame.pos.isin(POS)].copy()
    f["tw"] = (f.season * 100 + f.week).astype("int64")
    for c in ("player_id", "team", "pos"):
        f[c] = f[c].astype(object)
    if role_per is not None:
        rp = role_per[["season", "week", "player_id", "o_gl", "role_sneak", "role_gl"]].copy()
        rp["player_id"] = rp.player_id.astype(object)
        f = f.merge(rp, on=["season", "week", "player_id"], how="left")
    else:
        f["o_gl"], f["role_sneak"], f["role_gl"] = np.nan, False, False
    f = f.sort_values(["tw", "pos", "c_ppr", "player_id"], ascending=[True, True, False, True])
    f["crank"] = f.groupby(["tw", "pos"]).cumcount() + 1
    f = f.sort_index()
    arrs, done = _finish_arrays(truth)
    a0 = f.act.fillna(0.0).to_numpy(float)
    fin = np.full(len(f), np.nan)
    for i, (s, w, p, tw) in enumerate(zip(f.season.to_numpy(), f.week.to_numpy(), f.pos.to_numpy(), f.tw.to_numpy())):
        if (s, w) in done and tw < live_tw:
            fin[i] = _finish(s, w, p, a0[i], arrs)
    f["finish"] = fin
    f["done"] = f.finish.notna()
    f["noshow"] = f.done & f.act.isna()
    f["e0"] = f.e_adj.fillna(0.0) if "e_adj" in f else 0.0
    f["fin_own"] = f.fin_ppr - f.e0
    f["gap"] = f.fin_ppr - f.c_ppr
    f["gap_own"] = f.fin_own - f.c_ppr
    ok = ~f.report_status.isin(EXCL)
    tier = f.pos.map(TIER)
    b = f[ok & (f.crank > tier) & (f.c_ppr >= C_FLOOR)].copy()
    b["y"] = np.where(b.done, (b.finish <= b.pos.map(BOOM_TOP)).astype(float), np.nan)
    u = f[ok & (f.crank <= tier)].copy()
    u["y"] = np.where(u.done, (u.finish > u.pos.map(BUST_OUT)).astype(float), np.nan)
    return {"boom": b, "bust": u}, arrs


# ------------------------------------------------------------------ walk-forward chances
def _fit_apply(a, b, xcol, extra=()):
    cols = [xcol, "_x2"] + list(extra)
    A, B = a.assign(_x2=a[xcol] ** 2), b.assign(_x2=b[xcol] ** 2)
    mu, sd = A[cols].median(), A[cols].std().replace(0, 1).fillna(1)
    Xa = ((A[cols] - mu) / sd).to_numpy(float)
    Xb = ((B[cols] - mu) / sd).clip(-6, 6).to_numpy(float)
    beta = CA._fit_logit(Xa, A.y.to_numpy(float), LAM)
    return _sig(beta[0] + Xb @ beta[1:])


def _prob_week(tr, te, xcol):
    out = pd.Series(np.nan, index=te.index)
    pooled = len(tr) >= 2 * MIN_N and tr.y.sum() >= 2 * MIN_EV
    for p in POS:
        a, b = tr[tr.pos == p], te[te.pos == p]
        if not len(b):
            continue
        if len(a) >= MIN_N and MIN_EV <= a.y.sum() <= len(a) - MIN_EV:
            out[b.index] = _fit_apply(a, b, xcol)
        elif pooled:
            d = lambda x: x.assign(is_wr=(x.pos == "WR").astype(float), is_te=(x.pos == "TE").astype(float))   # noqa: E731
            out[b.index] = _fit_apply(d(tr), d(b), xcol, extra=("is_wr", "is_te"))
    return out


def _walk(E, live_tw):
    """Every chance attached to week t is fitted on rows of weeks < t with a known outcome; the live week never trains."""
    E = E.copy()
    E["p_cons"], E["p_ours"] = np.nan, np.nan
    for t in sorted(E.tw.unique()):
        tr = E[(E.tw < t) & E.y.notna() & (E.tw < live_tw)]
        if len(tr) < MIN_N:
            continue
        te = E[E.tw == t]
        E.loc[te.index, "p_cons"] = _prob_week(tr, te, "c_ppr")
        E.loc[te.index, "p_ours"] = _prob_week(tr, te, "fin_own")
    full = E.groupby("tw")[["p_cons", "p_ours"]].apply(lambda d: bool(d.notna().all().all()))
    E["scored"] = E.tw.map(full).fillna(False).astype(bool)
    return E


# ------------------------------------------------------------------ the rule
def _signed(E, side):
    s = 1.0 if side == "boom" else -1.0
    return E.assign(sg=(s * E.gap_own).round(2), sraw=s * (E.fp_ppr - E.c_ppr))


def _takes(E, side, k=K):
    x = _signed(E[E.scored], side)
    x = x[(x.sg >= G_MIN) & (x.p_ours > x.p_cons)]
    x = x.sort_values(["tw", "sg", "sraw", "c_ppr", "player_id"], ascending=[True, False, False, False, True])
    return x.groupby("tw", sort=False).head(k).copy()


def _gap_baseline(E, side, kw):
    """Simple rule (c): same pool, same number of picks per week, ranked by the PUBLISHED gap; ties at the cut share the slots."""
    rows = []
    for w, k in kw.items():
        g = E[E.tw == w]
        g = g[g.gap > 0] if side == "boom" else g[g.gap < 0]
        if k <= 0 or not len(g):
            continue
        key = (-g.gap if side == "boom" else g.gap).round(6)
        m = min(int(k), len(g))
        cut = np.sort(key.to_numpy())[m - 1]
        strict, tie = g[key < cut], g[key == cut]
        for part, wt in ((strict, 1.0), (tie, (m - len(strict)) / len(tie))):
            rows += [{"tw": w, "season": r.season, "wt": wt, "y": r.y, "p_cons": r.p_cons, "p_ours": r.p_ours, "noshow": r.noshow} for r in part.itertuples()]
    return pd.DataFrame(rows, columns=["tw", "season", "wt", "y", "p_cons", "p_ours", "noshow"])


# ------------------------------------------------------------------ records
def _boot(W, a, b):
    A, B = W[a].to_numpy(float), W[b].to_numpy(float)
    if len(A) < 3:
        return {"ex": R(A.sum() - B.sum(), 2), "lo": None, "hi": None, "p": None}
    i = np.random.default_rng(SEED).integers(0, len(A), (NBOOT, len(A)))
    ex = A[i].sum(1) - B[i].sum(1)
    return {"ex": R(A.sum() - B.sum(), 2), "lo": R(np.percentile(ex, 2.5), 2), "hi": R(np.percentile(ex, 97.5), 2), "p": R((ex <= 0).mean(), 4)}


def _rec(T, G, weeks):
    """T: takes with y known.  G: simple-gap picks (weighted).  weeks: every scored week of the window (zero-take weeks count)."""
    if not len(weeks):
        return None
    W = pd.DataFrame(index=pd.Index(sorted(weeks), name="tw"))
    W["n"], W["h"] = T.groupby("tw").size(), T.groupby("tw").y.sum()
    W["ec"], W["eo"] = T.groupby("tw").p_cons.sum(), T.groupby("tw").p_ours.sum()
    if G is not None and len(G):
        W["gh"] = G.assign(v=G.wt * G.y).groupby("tw").v.sum()
        W["gc"] = G.assign(v=G.wt * G.p_cons).groupby("tw").v.sum()
    W = W.fillna(0.0)
    n, k = int(len(T)), int(T.y.sum()) if len(T) else 0
    lo, hi = CA._wilson(k, n) if n else (None, None)
    T2 = T[~T.noshow.astype(bool)] if len(T) else T
    out = {"weeks": int(len(W)), "wk_takes": int((W.n > 0).sum()), "n": n, "hits": k, "rate": R(k / n) if n else None, "lo": R(lo), "hi": R(hi),
           "exp": R(W.ec.sum(), 2), "exp_ours": R(W.eo.sum(), 2), "vs": _boot(W, "h", "ec"), "vs_ours": _boot(W, "h", "eo"),
           "rate_cons": R(W.ec.sum() / n) if n else None, "noshow": int(T.noshow.sum()) if len(T) else 0,
           "clean": {"n": int(len(T2)), "hits": int(T2.y.sum()) if len(T2) else 0, "exp": R(T2.p_cons.sum(), 2) if len(T2) else 0.0},
           "by_season": {int(s): [int(len(g)), int(g.y.sum()), R(g.p_cons.sum(), 2)] for s, g in T.groupby("season")} if len(T) else {},
           "by_pos": {p: [int(len(g)), int(g.y.sum()), R(g.p_cons.sum(), 2)] for p, g in T.groupby("pos")} if len(T) else {}}
    if "gh" in W:
        out["gap"] = {"hits": R(W.gh.sum(), 2), "exp": R(W.gc.sum(), 2)}
        out["vs_gap"] = _boot(W, "h", "gh")
    if len(T):
        ex = (W.h - W.ec).sort_values(ascending=False)
        out["wo_best3"] = R(ex.iloc[3:].sum(), 2)
        out["wk_pos"] = int((ex > 0).sum())
        pl = T.groupby("full_name").agg(n=("y", "size"), h=("y", "sum"), e=("p_cons", "sum"))
        pl = pl.assign(x=pl.h - pl.e).sort_values(["n", "h"], ascending=False)
        out["most"] = [[nm, int(r.n), int(r.h), R(r.e, 2)] for nm, r in pl.head(3).iterrows()]
        out["wo_top3_players"] = R((T.y.sum() - T.p_cons.sum()) - pl.x.sort_values(ascending=False).head(3).sum(), 2)
    return out


def _pool(S):
    """Across the whole pool: are our chances better than the consensus-implied ones?  (Answer so far: no.)"""
    if not len(S):
        return None
    y, pc, po = S.y.to_numpy(float), S.p_cons.to_numpy(float), S.p_ours.to_numpy(float)
    l = lambda p: y * np.log(np.clip(p, 1e-6, 1)) + (1 - y) * np.log(np.clip(1 - p, 1e-6, 1))   # noqa: E731
    wk = pd.DataFrame({"tw": S.tw.to_numpy(), "d": l(po) - l(pc)}).groupby("tw").d.sum()
    i = np.random.default_rng(SEED).integers(0, len(wk), (NBOOT, len(wk)))
    g = wk.to_numpy()[i].sum(1)
    return {"rows": int(len(S)), "events": int(y.sum()), "rate": R(y.mean()), "auc_cons": R(CA._auc(y, pc)), "auc_ours": R(CA._auc(y, po)),
            "ll": R(wk.sum(), 2), "ll_lo": R(np.percentile(g, 2.5), 2), "ll_hi": R(np.percentile(g, 97.5), 2)}


# ------------------------------------------------------------------ overlap with the other lists, QB-change diagnostic
def _flags(T, per, role_per):
    key = ["season", "week", "player_id"]
    out = T[key].copy()
    out["player_id"] = out.player_id.astype(object)
    cp = per["conv"][key + ["conv", "elig"]].copy()
    cp = cp[(cp.elig == True) & cp.conv.notna()]                                   # noqa: E712
    cp["cv_dn"] = cp[cp.conv < 0].groupby(["season", "week"]).conv.rank(ascending=True, method="first") <= 10
    cp["cv_up"] = cp[cp.conv > 0].groupby(["season", "week"]).conv.rank(ascending=False, method="first") <= 10
    st = per["star"][key + ["star", "p"]].copy()
    st = st[(st.star == True) & st.p.notna()]                                       # noqa: E712
    st["rk3"] = st.groupby(["season", "week"]).p.rank(ascending=False, method="first") <= 3
    br = per["brk"][key + ["call"]].assign(call=lambda d: d.call == 1)
    parts = [(cp, ["cv_dn", "cv_up"]), (st, ["rk3"]), (br, ["call"])]
    if role_per is not None:
        ro = role_per[key + ["role_sneak", "role_qb", "role_bqb", "role_gl"]].copy()
        ro["ro"] = ro[["role_sneak", "role_qb", "role_bqb", "role_gl"]].fillna(0).astype(float).sum(axis=1) > 0
        parts.append((ro, ["ro"]))
    for d, cols in parts:
        d = d.assign(player_id=d.player_id.astype(object)).drop_duplicates(key)
        out = out.merge(d[key + cols], on=key, how="left")
    out.index = T.index
    cols = [c for c in ("cv_dn", "cv_up", "rk3", "call", "ro") if c in out]
    for c in cols:
        out[c] = out[c].astype("boolean").fillna(False).astype(bool)
    return out[cols]


def _overlap(T, side):
    if not len(T):
        return None
    same = (T.cv_up | T.call) if side == "boom" else (T.cv_dn | T.rk3)
    a, b = T[same], T[~same]
    return {"on": [int(len(a)), int(a.y.sum()), R(a.p_cons.sum(), 2)], "off": [int(len(b)), int(b.y.sum()), R(b.p_cons.sum(), 2)]}


def _qb_change(T, tgm):
    """DIAGNOSTIC ONLY: history's projections know the actual starting QB (qb_id).  Takes on team-weeks whose starter
    differs from the previous game's main passer are where that look-ahead could flatter the record."""
    q = tgm[["season", "week", "team", "qb_main"]].copy()
    q["tw"] = (q.season * 100 + q.week).astype("int64")
    q = q.sort_values(["team", "tw"])
    q["prev"], q["ps"] = q.groupby("team").qb_main.shift(1), q.groupby("team").season.shift(1)
    q = q[q.ps == q.season][["tw", "team", "prev"]]
    x = T[["tw", "team", "qb_id"]].merge(q, on=["tw", "team"], how="left")
    return (x.prev.notna() & x.qb_id.notna() & (x.qb_id.astype(str) != x.prev.astype(str))).to_numpy()


def _prev_qb(E, frame, tgm):
    """Last game's main passer (a game already played) and his status on THIS week's report (fresh report rows only)."""
    q = tgm[["season", "week", "team", "qb_main"]].copy()
    q["qtw"] = (q.season * 100 + q.week).astype("int64")
    q = q.sort_values("qtw").assign(tw=lambda d: d.qtw)
    a = E[["tw", "team"]].drop_duplicates().sort_values("tw")
    m = pd.merge_asof(a, q[["tw", "qtw", "team", "qb_main"]], on="tw", by="team", allow_exact_matches=False)
    m = m[(m.qtw // 100) == (m.tw // 100)].copy()
    st = frame[(frame.pos == "QB") & (frame.stale_inj == 0)][["season", "week", "team", "player_id", "full_name", "report_status"]].copy()
    st["tw"] = (st.season * 100 + st.week).astype("int64")
    st["player_id"] = st.player_id.astype(str)
    m["qb_main"] = m.qb_main.astype(str)
    m = m.merge(st[["tw", "team", "player_id", "full_name", "report_status"]].rename(
        columns={"player_id": "qb_main", "full_name": "qb_name", "report_status": "qb_st"}), on=["tw", "team", "qb_main"], how="left")
    return m[["tw", "team", "qb_name", "qb_st"]].drop_duplicates(["tw", "team"])


# ------------------------------------------------------------------ why, in tokens the site translates
def _why(r, side):
    """1-2 drivers.  The own gap splits exactly into our structural model (bw * clip(fp_ppr - c_ppr, +-bc)) plus the
    factor-lab layer (fl_adj) and the tactics layer (tac_adj).  Driver 1 is the part pushing hardest in the take's
    direction (the model part is named by its biggest piece against the consensus' own stat line: targets, carries,
    touchdowns or efficiency).  Driver 2 is the next part if it carries >= 25% of the gap, else one pre-game fact.
    Explanations of where our number comes from, not proven causes."""
    sg = 1.0 if side == "boom" else -1.0
    raw = _num(r.fp_ppr) - _num(r.c_ppr)
    core = _num(r.bw, 1.0) * float(np.clip(raw, -_num(r.bc, 99), _num(r.bc, 99)))
    ct, cc, crt, crs = _num(r.c_tgt), _num(r.c_car), _num(r.c_rectd), _num(r.c_rushtd)
    ppt = float(np.clip((_num(r.c_rec) + 0.1 * _num(r.c_recyd) + 6 * crt) / ct, 0.8, 2.6)) if ct > 0.5 else {"WR": 1.75, "TE": 1.7, "RB": 1.45}[r.pos]
    ppc = float(np.clip((0.1 * _num(r.c_rushyd) + 6 * crs) / cc, 0.3, 1.2)) if cc > 0.5 else {"WR": .75, "TE": .6, "RB": .62}[r.pos]
    tg, ca = _num(r.tgt), _num(r.rush_att)                     # our model's projected targets / carries (model.py), not outcomes
    pcs = {"tg": (tg - ct) * ppt, "car": (ca - cc) * ppc}
    pcs["eff"] = raw - pcs["tg"] - pcs["car"]
    td_o, td_c = _num(r.rec_td) + _num(r.rush_td), crt + crs

    def core_tok():
        nm = sorted(pcs, key=lambda k: -sg * pcs[k])[0]
        if sg * pcs[nm] <= 0:
            return ["model", R(r.fp_ppr, 1), R(r.c_ppr, 1)]
        if nm == "tg":
            return ["tg", R(tg, 1), R(ct, 1)]
        if nm == "car":
            return ["car", R(ca, 1), R(cc, 1)]
        if sg * (td_o - td_c) > 0 and abs(6 * (td_o - td_c)) >= 0.5 * abs(pcs["eff"]):
            return ["td", R(td_o, 2), R(td_c, 2)]
        ours = (_num(r.rec_yds) + _num(r.rush_yds)) / max(tg + ca, 0.1)
        theirs = (_num(r.c_recyd) + _num(r.c_rushyd)) / max(ct + cc, 0.1)
        return ["eff", R(ours, 1), R(theirs, 1)]

    def fl_top():
        c = (r.fl_note or {}).get("c") if isinstance(r.fl_note, dict) else None
        return sorted(c.items(), key=lambda z: -sg * z[1])[0][0] if c else None

    comps = [("core", core), ("fl", _num(r.fl_adj)), ("tac", _num(r.tac_adj))]
    comps = [c for c in sorted(comps, key=lambda z: -sg * z[1]) if sg * c[1] > 0.05]
    gap = _num(r.gap_own)
    out = []
    for nm, v in comps[:2]:
        if out and sg * v < 0.25 * abs(gap):
            break
        out.append(core_tok() if nm == "core" else (["fl", fl_top(), R(v, 1)] if nm == "fl" else ["tac", R(v, 1)]))
    if not out:
        out.append(["num", R(r.fin_own, 1), R(r.c_ppr, 1)])
    if len(out) < 2:
        sr = _num(r.snaps_s) / _num(r.T_pl_s) if _num(r.T_pl_s) > 0 else None      # raw decayed ratios; snp_s / snp_l are shrunk
        lr = _num(r.snaps_l) / _num(r.T_pl_l) if _num(r.T_pl_l) > 0 else None
        sd = (sr - lr) if sr is not None and lr is not None else 0.0
        vac = _num(r.vac_c if r.pos == "RB" else r.vac_t)
        d2 = None
        if side == "boom":
            if bool(r.role_sneak == True) or (bool(r.role_gl == True) and _num(r.o_gl) >= 0.10):   # noqa: E712
                d2 = ["gl", R(r.o_gl, 2)]
            elif vac >= 0.15:
                d2 = ["vac", R(vac, 2)]
            elif sd >= 0.10:
                d2 = ["snap", R(sr, 2), R(lr, 2)]
            elif _num(r.implied) >= 25:
                d2 = ["imp", R(r.implied, 1)]
        else:
            if isinstance(r.qb_st, str) and r.qb_st in EXCL:
                d2 = ["qbout", r.qb_name, r.qb_st]
            elif _num(r.stale_inj, 1) == 0 and r.report_status == "Questionable":
                d2 = ["q"]
            elif vac <= -0.10:
                d2 = ["ret", R(-vac, 2)]
            elif sd <= -0.10:
                d2 = ["snapdn", R(sr, 2), R(lr, 2)]
            elif 0 < _num(r.implied) <= 19:
                d2 = ["implo", R(r.implied, 1)]
        if d2:
            out.append(d2)
    return out


def _row(r, side, flags=None):
    return {"id": r.player_id, "name": r.full_name, "pos": r.pos, "team": r.team, "opp": r.opp, "game": r.game_id,
            "cons": R(r.c_ppr, 1), "ours": R(r.fin_own, 1), "pub": R(r.fin_ppr, 1), "raw": R(r.fp_ppr, 1), "gap": R(r.gap_own, 2),
            "crank": int(r.crank), "p": R(r.p_ours), "pc": R(r.p_cons), "status": None if pd.isna(r.report_status) else r.report_status,
            "pplay": R(r.p_play, 2), "flags": [c for c in (flags or []) if bool(getattr(r, c, False))], "why": _why(r, side)}


# ------------------------------------------------------------------ the forward log
def _log_load():
    try:
        return json.loads(LOG.read_text())
    except (OSError, ValueError):
        return {}


def _log_save(d):
    LOG.write_text(json.dumps(d, indent=1, ensure_ascii=False, sort_keys=True) + "\n")


def _score_logged(rows, side, season, week, truth_pts, arrs):
    """A logged take is scored from the box score even if it later dropped out of the pool (an inactive player scores 0)."""
    out = []
    for t in rows:
        pts = truth_pts.get((season, week, t["id"]))
        act = 0.0 if pts is None else float(pts)
        fin = _finish(season, week, t["pos"], act, arrs)
        hit = fin <= BOOM_TOP[t["pos"]] if side == "boom" else fin > BUST_OUT[t["pos"]]
        out.append(t | {"act": R(act, 1), "finish": fin, "hit": int(hit), "noshow": int(pts is None)})
    return out


# ------------------------------------------------------------------ main
def study(frame, truth, cs, week, role_per, per, tables, kick=None, now=None, cons_at=None, write_log=True):
    """Returns (info for the site, per-player marks for the live week).

    kick: {game_id: kickoff "%Y-%m-%dT%H:%MZ"} for the live week.  When given, a game missing from it counts as already
    started, and takes in started games are left out of a new log entry (a take must be on record before kickoff)."""
    now = now or datetime.now(timezone.utc)
    nows = now.strftime("%Y-%m-%dT%H:%MZ")
    live_tw = cs * 100 + week
    pg, tgm = tables
    tgm = tgm[(tgm.season * 100 + tgm.week) < live_tw]
    E0, arrs = _build(frame, truth, role_per, live_tw)
    tp = truth[["season", "week", "player_id", "fp_ppr"]].drop_duplicates(["season", "week", "player_id"])
    truth_pts = {(int(s), int(w), p): float(v) for s, w, p, v in zip(tp.season, tp.week, tp.player_id, tp.fp_ppr)}
    log = _log_load()
    key = str(live_tw)
    info = {"rule": {"tier": TIER, "boom_top": BOOM_TOP, "bust_out": BUST_OUT, "c_floor": C_FLOOR, "k": K, "gap": G_MIN, "lam": LAM},
            "frozen": FROZEN, "week": int(week), "season": int(cs), "now": nows, "cons_at": cons_at}
    marks, new_entry, new_next = {}, {}, {}
    for side in ("boom", "bust"):
        E = _walk(E0[side], live_tw)
        E = E.merge(_prev_qb(E, frame, tgm), on=["tw", "team"], how="left").set_axis(E.index)
        done = E[E.scored & E.y.notna() & (E.tw < live_tw)]
        T = _takes(done, side)
        T = pd.concat([T, _flags(T, per, role_per)], axis=1)
        G = _gap_baseline(done, side, T.groupby("tw").size())
        recs, pools = {}, {}
        for wn, (lo, hi) in WINDOWS.items():
            wk = sorted(int(w) for w in done.tw.unique() if lo <= w <= hi)
            Tw, Gw = T[(T.tw >= lo) & (T.tw <= hi)], G[(G.tw >= lo) & (G.tw <= hi)]
            recs[wn] = _rec(Tw, Gw, wk)
            pools[wn] = _pool(done[(done.tw >= lo) & (done.tw <= hi)])
        Ta = T[(T.tw >= WINDOWS["all"][0]) & (T.tw <= WINDOWS["all"][1])]
        qf = _qb_change(Ta, tgm) if len(Ta) else np.array([], bool)
        Tq = Ta[~qf]
        wka = sorted(int(w) for w in done.tw.unique() if WINDOWS["all"][0] <= w <= WINDOWS["all"][1])
        Wq = pd.DataFrame({"h": Tq.groupby("tw").y.sum(), "e": Tq.groupby("tw").p_cons.sum()}).reindex(wka).fillna(0)
        side_out = {"rec": recs, "pool": pools, "overlap": _overlap(Ta, side),
                    "qbchg": {"n": int(qf.sum()), "hits": int(Ta.y.to_numpy()[qf].sum()) if qf.any() else 0,
                              "rest": [int(len(Tq)), int(Tq.y.sum()), R(Tq.p_cons.sum(), 2)], "rest_vs": _boot(Wq, "h", "e")},
                    "first": int(done.tw.min()) if len(done) else None}
        # live week: the rule on this build's numbers, and the frozen log
        L = E[E.tw == live_tw].assign(scored=True)
        TL = _takes(L, side)
        TL = pd.concat([TL, _flags(TL, per, role_per)], axis=1) if len(TL) else TL
        fl_cols = [c for c in ("cv_dn", "cv_up", "rk3", "call", "ro") if c in TL]
        now_rows = [_row(r, side, fl_cols) for r in TL.itertuples()]
        Ls = _signed(L, side)
        nxt = Ls[(Ls.sg > 0) & (Ls.p_ours > Ls.p_cons) & ~Ls.player_id.isin(TL.player_id if len(TL) else [])]
        nxt = nxt.sort_values(["sg", "sraw", "c_ppr", "player_id"], ascending=[False, False, False, True]).head(3)
        nxt = [{"id": r.player_id, "name": r.full_name, "pos": r.pos, "team": r.team, "gap": R(r.gap_own, 2), "p": R(r.p_ours), "pc": R(r.p_cons)}
               for r in nxt.itertuples()]
        if key in log:
            logged = [dict(t) for t in log[key].get(side, [])]
            cur = {r["id"]: r for r in now_rows}
            st = L.set_index("player_id")
            for t in logged:                                       # frozen take; refresh only the injury line for display
                if t["id"] in st.index:
                    s_ = st.loc[t["id"]]
                    s_ = s_.iloc[0] if isinstance(s_, pd.DataFrame) else s_
                    t["status_now"] = None if pd.isna(s_.report_status) else s_.report_status
                t["still"] = int(t["id"] in cur)
            side_out["live"], side_out["logged_at"], side_out["skipped"] = logged, log[key].get("at"), log[key].get("skipped", {}).get(side, [])
            side_out["now_differs"] = [r["name"] for r in now_rows if r["id"] not in {t["id"] for t in logged}]
            side_out["next"] = log[key].get("next", {}).get(side, nxt)
        else:
            started = (lambda g: (kick.get(g) or "0") <= nows) if kick is not None else (lambda g: False)   # noqa: E731
            keep = [r for r in now_rows if not started(r["game"])]
            new_entry[side], new_next[side] = keep, nxt
            side_out["live"], side_out["logged_at"], side_out["now_differs"] = keep, None, []
            side_out["skipped"] = [r["name"] for r in now_rows if started(r["game"])]
            side_out["next"] = nxt
        for t in side_out["live"]:
            marks[t["id"]] = {"s": side, "p": t["p"], "c": t["pc"]}
        # forward record: logged takes where they exist, otherwise the rule re-run on the final data (marked)
        fw, src = [], {"logged": 0, "rerun": 0}
        for tw in sorted(int(w) for w in E.tw.unique() if FROZEN <= w < live_tw):
            s_, w_ = divmod(tw, 100)
            if not E[E.tw == tw].done.any():
                continue
            if str(tw) in log:
                rows = [dict(t) for t in log[str(tw)].get(side, [])]
                src["logged"] += 1
            else:
                Tr = _takes(E[(E.tw == tw)], side)
                rows = [_row(r, side) for r in Tr.itertuples()]
                src["rerun"] += 1
            fw.append({"tw": tw, "src": "log" if str(tw) in log else "rerun", "takes": _score_logged(rows, side, s_, w_, truth_pts, arrs)})
        side_out["fwd_weeks"] = fw
        seen = {}
        for r in T[T.tw < FROZEN].itertuples():
            seen.setdefault(int(r.tw), {})[r.player_id] = (int(r.y), float(r.p_cons))
        for w in fw:
            for t in w["takes"]:
                seen.setdefault(w["tw"], {})[t["id"]] = (int(t["hit"]), float(t["pc"]))
        order = sorted((int(w) for w in done.tw.unique() if w // 100 == cs), reverse=True)
        def hist(pid):
            h = [seen[w][pid] for w in order if pid in seen.get(w, {})]
            k = 0
            while k < len(order) and pid in seen.get(order[k], {}):
                k += 1
            return {"seas": [len(h), sum(a for a, _ in h), R(sum(b for _, b in h), 2)], "streak": k}
        side_out["live"] = [t | hist(t["id"]) for t in side_out["live"]]          # a new list: the log keeps the bare take
        ft = [t | {"tw": w["tw"]} for w in fw for t in w["takes"]]
        if ft:
            D_ = pd.DataFrame(ft)
            Wf = pd.DataFrame({"h": D_.groupby("tw").hit.sum(), "e": D_.groupby("tw").pc.sum(), "o": D_.groupby("tw").p.sum()}).reindex([w["tw"] for w in fw]).fillna(0)
            lo, hi = CA._wilson(int(D_.hit.sum()), len(D_))
            side_out["fwd"] = {"n": int(len(D_)), "hits": int(D_.hit.sum()), "exp": R(D_.pc.sum(), 2), "exp_ours": R(D_.p.sum(), 2), "lo": R(lo), "hi": R(hi),
                               "weeks": len(fw), "noshow": int(D_.noshow.sum()), "vs": _boot(Wf, "h", "e"), "src": src}
        else:
            side_out["fwd"] = None
        # the latest finished week, to show how the rule's takes turned out (forward if any, else the last back-test week)
        if fw:
            side_out["last"] = {"tw": fw[-1]["tw"], "src": fw[-1]["src"], "takes": fw[-1]["takes"]}
        elif len(T):
            lt = int(T.tw.max())
            Tl = T[T.tw == lt]
            side_out["last"] = {"tw": lt, "src": "back", "takes": [_row(r, side, fl_cols) | {"act": R(r.act if pd.notna(r.act) else 0.0, 1), "finish": int(r.finish),
                                                                                          "hit": int(r.y), "noshow": int(r.noshow)} for r in Tl.itertuples()]}
        info[side] = side_out
    both = {}
    for wn in WINDOWS:
        a, b = info["boom"]["rec"][wn], info["bust"]["rec"][wn]
        if a and b:
            both[wn] = {"n": a["n"] + b["n"], "hits": a["hits"] + b["hits"], "exp": R(a["exp"] + b["exp"], 2)}
    info["both"] = both
    if new_entry and write_log:
        log[key] = {"at": nows, "cons_at": cons_at, **new_entry, "next": new_next,
                    "skipped": {sd: info[sd]["skipped"] for sd in new_entry}}
        _log_save(log)
        for side in ("boom", "bust"):
            info[side]["logged_at"] = log[key]["at"]
    return info, marks
