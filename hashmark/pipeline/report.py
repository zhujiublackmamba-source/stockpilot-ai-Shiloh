"""Season report card: every published number for the current season scored against what happened.

"Accuracy" is reported under several honest definitions, because a single one hides the trade-off:
  points   -- how close the projection is (MAE, share within +-N), next to the noise ceiling: the score a
              forecaster who knew every player's true distribution would get
  range    -- how often the stated 80% / 90% band contains the result (the 90% band is conformally
              rescaled week by week from earlier weeks so that it really is 90%)
  decision -- when the board says A over B, how often A outscored B, by size of the projected gap
  tier     -- how many projected starters finished as starters
"""
from __future__ import annotations

import numpy as np
import pandas as pd

R = lambda v, d=3: None if v is None or not np.isfinite(v) else round(float(v), d)
START = {"QB": 12, "RB": 24, "WR": 30, "TE": 12}
GRID = np.round(np.arange(0.8, 2.01, 0.05), 2)
GAPS = [(0, 1), (1, 2), (2, 3), (3, 5), (5, 7), (7, 10), (10, 99)]


def _pts(p, a):
    e = np.abs(p - a)
    return {"mae": R(e.mean()), "rmse": R(np.sqrt((e ** 2).mean())), "r": R(np.corrcoef(p, a)[0, 1]) if len(p) > 2 else None,
            "w3": R((e <= 3).mean()), "w5": R((e <= 5).mean()), "w7": R((e <= 7).mean()), "w10": R((e <= 10).mean()),
            "r50": R(np.quantile(e, .5), 1), "r80": R(np.quantile(e, .8), 1), "r90": R(np.quantile(e, .9), 1)}


def _pairs(h, col):
    """All same-week same-position pairs: was the higher projection the higher score?"""
    rows = []
    for (_, pos), g in h.groupby(["week", "pos"]):
        p, a = g[col].to_numpy(), g.a.to_numpy()
        i, k = np.triu_indices(len(g), 1)
        d, da = p[i] - p[k], a[i] - a[k]
        m = (d != 0) & (da != 0)
        rows.append(pd.DataFrame({"pos": pos, "gap": np.abs(d[m]), "ok": (np.sign(d[m]) == np.sign(da[m]))}))
    return pd.concat(rows, ignore_index=True) if rows else pd.DataFrame(columns=["pos", "gap", "ok"])


def season(hist: pd.DataFrame, pt: pd.DataFrame, cs: int, week: int) -> tuple[dict, dict]:
    """hist: one row per player-week of the season with fp_ppr (published), raw_ppr, c_ppr, b_ewm, a (actual).
    pt: simulation draws per player-week (pit_table).  Returns (report, live band scale per position)."""
    out = {"season": cs, "weeks": [int(hist.week.min()), int(hist.week.max())] if len(hist) else None}
    h = hist[(hist.fp_ppr >= 5) & hist.pos.isin(list(START))].copy()
    a = h.a.to_numpy()
    out["n"] = int(len(h))
    out["points"] = {"final": _pts(h.fp_ppr.to_numpy(), a), "naive": _pts(h.b_ewm.to_numpy(), a)}
    hc = h[h.c_ppr.notna()] if "c_ppr" in h else h.iloc[:0]
    if len(hc):
        out["points_h2h"] = {"n": int(len(hc)), "final": _pts(hc.fp_ppr.to_numpy(), hc.a.to_numpy()), "cons": _pts(hc.c_ppr.to_numpy(), hc.a.to_numpy()),
                             "raw": _pts(hc.raw_ppr.to_numpy(), hc.a.to_numpy())}
    out["pos"] = {pos: {"n": int(len(g)), **_pts(g.fp_ppr.to_numpy(), g.a.to_numpy())} for pos, g in h.groupby("pos")}
    out["weekly"] = [{"week": int(w), "n": int(len(g)), "mae": R(np.abs(g.fp_ppr - g.a).mean()), "w5": R((np.abs(g.fp_ppr - g.a) <= 5).mean()),
                      "cons": R(np.abs(g.c_ppr - g.a)[g.c_ppr.notna()].mean()) if "c_ppr" in g and g.c_ppr.notna().any() else None,
                      "r": R(np.corrcoef(g.fp_ppr, g.a)[0, 1])} for w, g in h.groupby("week")]
    # ---- noise ceiling and range accuracy, from the simulated distributions ----
    P = pt[pt.pos.isin(list(START))].reset_index(drop=True)
    scale = {}
    if len(P):
        act, m = P.act.to_numpy(), P.proj.to_numpy()
        q = np.array([np.quantile(x, [0.05, 0.10, 0.5, 0.90, 0.95]) for x in P.draws])
        ceil = {k: [] for k in ("mae", "w3", "w5", "w7", "w10")}
        for x, mu in zip(P.draws, m):
            e = np.abs(x - mu)
            ceil["mae"].append(e.mean())
            for n_ in (3, 5, 7, 10):
                ceil[f"w{n_}"].append((e <= n_).mean())
        e0 = np.abs(m - act)
        out["ceiling"] = {"n": int(len(P)), **{k: R(np.mean(v)) for k, v in ceil.items()},
                          "got": {"mae": R(e0.mean()), "w3": R((e0 <= 3).mean()), "w5": R((e0 <= 5).mean()), "w7": R((e0 <= 7).mean()), "w10": R((e0 <= 10).mean())}}
        med = q[:, 2]
        cov = lambda lo, hi, mk: float(((act[mk] >= lo[mk]) & (act[mk] <= hi[mk])).mean())
        allm = np.ones(len(P), bool)
        # conformal rescale of the 90% band: factor for week w is the smallest that covered 90% in earlier weeks
        kk = np.ones(len(P))
        posv, wkv = P.pos.to_numpy(), P.week.to_numpy()
        def pick(mk):
            for k_ in GRID:
                lo, hi = np.clip(med - k_ * (med - q[:, 0]), 0, None), med + k_ * (q[:, 4] - med)
                if cov(lo, hi, mk) >= 0.90:
                    return float(k_)
            return float(GRID[-1])
        for w in np.unique(wkv):
            for pos in START:
                pr = (wkv < w) & (posv == pos)
                pr_all = wkv < w
                k_ = pick(pr) if pr.sum() >= 120 else (pick(pr_all) if pr_all.sum() >= 150 else 1.0)
                kk[(wkv == w) & (posv == pos)] = k_
        lo90, hi90 = np.clip(med - kk * (med - q[:, 0]), 0, None), med + kk * (q[:, 4] - med)
        out["range"] = {"n": int(len(P)), "cov80": R(cov(q[:, 1], q[:, 3], allm)), "cov90_raw": R(cov(q[:, 0], q[:, 4], allm)), "cov90": R(cov(lo90, hi90, allm)),
                        "width90": R(float((hi90 - lo90).mean()), 1), "below": R(float((act < lo90).mean())), "above": R(float((act > hi90).mean())),
                        "pos": {pos: {"n": int((posv == pos).sum()), "cov80": R(cov(q[:, 1], q[:, 3], posv == pos)), "cov90": R(cov(lo90, hi90, posv == pos)),
                                      "width90": R(float((hi90 - lo90)[posv == pos].mean()), 1)} for pos in START if (posv == pos).any()},
                        "weekly": [{"week": int(w), "cov90": R(cov(lo90, hi90, wkv == w)), "n": int((wkv == w).sum())} for w in np.unique(wkv)]}
        for pos in START:
            mk = posv == pos
            scale[pos] = pick(mk) if mk.sum() >= 120 else pick(allm)
        out["range"]["k_live"] = scale
    # ---- decisions: pairwise start/sit ----
    hs = h[h.fp_ppr >= 7]                                            # players someone would actually consider starting
    pr = _pairs(hs, "fp_ppr")
    if len(pr):
        d = {"n": int(len(pr)), "acc": R(pr.ok.mean()), "bins": [], "pos": {p_: {"n": int(len(g)), "acc": R(g.ok.mean())} for p_, g in pr.groupby("pos")}}
        for lo, hi in GAPS:
            g = pr[(pr.gap >= lo) & (pr.gap < hi)]
            if len(g):
                d["bins"].append({"lo": lo, "hi": hi, "n": int(len(g)), "acc": R(g.ok.mean())})
        cum = []
        for thr in (0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20):
            g = pr[pr.gap >= thr]
            if len(g) >= 300:                                        # small tails are luck, not accuracy
                cum.append({"thr": thr, "n": int(len(g)), "acc": R(g.ok.mean()), "share": R(len(g) / len(pr))})
        d["cum"] = cum
        d["thr90"] = next((c["thr"] for c in cum if c["acc"] >= 0.90), None)
        d["thr80"] = next((c["thr"] for c in cum if c["acc"] >= 0.80), None)
        if "c_ppr" in hs and hs.c_ppr.notna().any():
            hc2 = hs[hs.c_ppr.notna()]
            d["h2h"] = {"final": R(_pairs(hc2, "fp_ppr").ok.mean()), "cons": R(_pairs(hc2, "c_ppr").ok.mean()), "raw": R(_pairs(hc2, "raw_ppr").ok.mean()),
                        "naive": R(_pairs(hc2.assign(b=hc2.b_ewm), "b").ok.mean())}
        out["decision"] = d
    # ---- tiers: projected starters who finished as starters ----
    full = hist[hist.pos.isin(list(START))]
    tr = {}
    for pos, n_ in START.items():
        hit = tot = hit15 = bust = 0
        for _, g in full[full.pos == pos].groupby("week"):
            if len(g) < n_ * 1.5:
                continue
            pr_ = g.fp_ppr.rank(ascending=False, method="first")
            ar_ = g.a.rank(ascending=False, method="first")
            top = pr_ <= n_
            hit += int((ar_[top] <= n_).sum()); hit15 += int((ar_[top] <= n_ * 1.5).sum()); tot += int(top.sum())
            bust += int((ar_[top] > n_ * 2).sum())
        if tot:
            tr[pos] = {"n": tot, "start_n": n_, "hit": R(hit / tot), "hit15": R(hit15 / tot), "bust": R(bust / tot)}
    out["tier"] = tr
    if tr:
        tot = sum(v["n"] for v in tr.values())
        out["tier_all"] = {"hit": R(sum(v["hit"] * v["n"] for v in tr.values()) / tot), "hit15": R(sum(v["hit15"] * v["n"] for v in tr.values()) / tot),
                           "bust": R(sum(v["bust"] * v["n"] for v in tr.values()) / tot), "n": tot}
    return out, scale


# ----------------------------------------------------------------------------- error anatomy (nothing averaged away)
BUCKETS = [(5, 8), (8, 11), (11, 14), (14, 18), (18, 99)]
WIN = 3.0


def mode_window(xs: np.ndarray, half: float = WIN) -> tuple[float, float]:
    """Centre of the 2*half-wide window that holds the most draws, and the share it holds."""
    xs = np.sort(xs[np.isfinite(xs)])
    if len(xs) < 20:
        return float("nan"), float("nan")
    hi = np.searchsorted(xs, xs + 2 * half, side="right")
    cnt = hi - np.arange(len(xs))
    best = cnt.max()
    i = np.where(cnt >= best - max(1, int(0.01 * len(xs))))[0]            # near-ties: take the middle, less jitter
    i = int(i[len(i) // 2])
    return float(xs[i] + half), float(cnt[i] / len(xs))


def _decomp(h: pd.DataFrame, hist: pd.DataFrame, truth: pd.DataFrame, cs: int):
    """Split every error into volume (team total / own share), efficiency, touchdowns and the rest.
    Returns the frame with the pieces, the scale that maps the raw stat line onto the published points,
    and the per-channel inputs the noise floor needs."""
    tcols = ["targets", "receptions", "receiving_yards", "receiving_tds", "carries", "rushing_yards", "rushing_tds", "attempts", "passing_yards", "passing_tds"]
    tr = truth[["player_id", "season", "week"] + tcols].drop_duplicates(["player_id", "season", "week"])
    d = h.merge(tr, on=["player_id", "season", "week"], how="left")
    k = (d.fp_ppr / d.raw_ppr.where(d.raw_ppr > 0.5)).clip(0.25, 2.5).fillna(1.0)
    z = lambda c: d[c].fillna(0).to_numpy(float)
    kk = k.to_numpy()
    chan = [("rec", z("tgt") * kk, (z("rec") + z("rec_yds") / 10) * kk, z("targets"), z("receptions") + z("receiving_yards") / 10),
            ("rush", z("rush_att") * kk, z("rush_yds") / 10 * kk, z("carries"), z("rushing_yards") / 10),
            ("pass", z("pass_att") * kk, z("pass_yds") / 25 * kk, z("attempts"), z("passing_yards") / 25)]
    # team totals (actual and projected) so a volume miss can be split into "the team ran more/fewer plays" and "his share moved"
    ta = truth[(truth.season == cs)].groupby(["team", "week"], as_index=False).agg(Ta_rec=("targets", "sum"), Ta_rush=("carries", "sum"))
    tp = hist.assign(_t=hist.tgt.fillna(0), _c=hist.rush_att.fillna(0)).groupby(["team", "week"], as_index=False).agg(Tp_rec=("_t", "sum"), Tp_rush=("_c", "sum"))
    d = d.merge(ta, on=["team", "week"], how="left").merge(tp, on=["team", "week"], how="left")
    vol, eff, vteam, vshare = np.zeros(len(d)), np.zeros(len(d)), np.zeros(len(d)), np.zeros(len(d))
    ch = {}
    for nm, Op, Pp, Oa, Pa in chan:
        rate = np.where(Op > 0.05, Pp / np.maximum(Op, 0.05), 0.0)
        v_ = (Oa - Op) * rate
        vol += v_
        eff += Pa - Oa * rate
        ch[nm] = {"Op": Op, "Oa": Oa, "rate": rate}
        if nm in ("rec", "rush"):
            Ta, Tp = d["Ta_" + nm].fillna(0).to_numpy(float), d["Tp_" + nm].fillna(0).to_numpy(float)
            okt = (Ta > 0) & (Tp > 0)
            sp = np.where(okt, Op / np.maximum(Tp, 1), 0.0)
            tm_ = np.where(okt, (Ta - Tp) * sp * rate, 0.0)
            vteam += tm_
            vshare += v_ - tm_                                           # = (actual - share x actual team total) x rate
            ch[nm].update({"Ta": np.where(okt, Ta, 0.0), "sp": np.clip(sp, 0.0, 0.95)})
        else:
            vteam += v_
    lam = {"rec": z("rec_td") * kk, "rush": z("rush_td") * kk, "pass": z("pass_td") * kk}
    acttd = {"rec": z("receiving_tds"), "rush": z("rushing_tds"), "pass": z("passing_tds")}
    td = 6 * (acttd["rec"] - lam["rec"]) + 6 * (acttd["rush"] - lam["rush"]) + 4 * (acttd["pass"] - lam["pass"])
    err = d.err.to_numpy()
    d["c_vol"], d["c_eff"], d["c_td"], d["c_oth"] = vol, eff, td, err - vol - eff - td
    d["c_team"], d["c_share"] = vteam, vshare
    return d, k, {"ch": ch, "lam": lam, "acttd": acttd}


def anatomy(hist: pd.DataFrame, pt: pd.DataFrame, truth: pd.DataFrame, cs: int, week: int) -> dict:
    out = {}
    h = hist[(hist.fp_ppr >= 5) & hist.pos.isin(list(START))].copy()
    h["err"] = h.a - h.fp_ppr
    h["ae"] = h.err.abs()
    # ---- by projection level: averages hide that a 20-point player and a 6-point player are different problems ----
    def row(g):
        e, ae = g.err.to_numpy(), g.ae.to_numpy()
        return {"n": int(len(g)), "proj": R(g.fp_ppr.mean(), 1), "mae": R(ae.mean(), 2), "med": R(np.median(ae), 2), "w3": R((ae <= 3).mean()), "w5": R((ae <= 5).mean()),
                "bias": R(e.mean(), 2), "over": R((e < -3).mean()), "under": R((e > 3).mean()), "p90": R(np.quantile(ae, .9), 1), "rel": R(float(np.median(ae / g.fp_ppr)), 2)}
    out["buckets"] = [{"lo": lo, "hi": hi, **row(g)} for lo, hi in BUCKETS for g in [h[(h.fp_ppr >= lo) & (h.fp_ppr < hi)]] if len(g) >= 30]
    out["pos_buckets"] = {pos: [{"lo": lo, "hi": hi, **row(g)} for lo, hi in BUCKETS for g in [h[(h.pos == pos) & (h.fp_ppr >= lo) & (h.fp_ppr < hi)]] if len(g) >= 25] for pos in START}
    ae = h.ae.to_numpy()
    out["dist"] = {"edges": list(range(0, 21)), "share": [R(((ae >= k) & (ae < k + 1)).mean(), 4) for k in range(0, 20)] + [R((ae >= 20).mean(), 4)],
                   "signed": [R(((h.err >= k) & (h.err < k + 2)).mean(), 4) for k in range(-20, 20, 2)], "lt": R((h.err < -20).mean(), 4), "gt": R((h.err >= 20).mean(), 4)}
    # ---- where each miss came from: volume, efficiency, touchdowns ----
    d, k, _ = _decomp(h, hist, truth, cs)
    vol, eff, td, oth = (d[c].to_numpy() for c in ("c_vol", "c_eff", "c_td", "c_oth"))
    vteam, vshare, err = d.c_team.to_numpy(), d.c_share.to_numpy(), d.err.to_numpy()
    def share(m):
        v = np.var(err[m])
        return {"n": int(m.sum()), **{nm: R(float(np.cov(c[m], err[m])[0, 1] / v), 3) for nm, c in (("vol", vol), ("eff", eff), ("td", td), ("oth", oth))},
                "abs": {nm: R(float(np.abs(c[m]).mean()), 2) for nm, c in (("vol", vol), ("eff", eff), ("td", td), ("oth", oth))},
                "team": R(float(np.cov(vteam[m], err[m])[0, 1] / v), 3), "share": R(float(np.cov(vshare[m], err[m])[0, 1] / v), 3),
                "abs_team": R(float(np.abs(vteam[m]).mean()), 2), "abs_share": R(float(np.abs(vshare[m]).mean()), 2),
                "mae": R(float(np.abs(err[m]).mean()), 2), "w3": R(float((np.abs(err[m]) <= 3).mean())),
                "no_td": {"mae": R(float(np.abs(err[m] - td[m]).mean()), 2), "w3": R(float((np.abs(err[m] - td[m]) <= 3).mean()))},
                "no_td_eff": {"mae": R(float(np.abs(vol[m] + oth[m]).mean()), 2), "w3": R(float((np.abs(vol[m] + oth[m]) <= 3).mean()))}}
    allm = np.ones(len(d), bool)
    out["source"] = {"all": share(allm), **{pos: share((d.pos == pos).to_numpy()) for pos in START}}
    # ---- the biggest misses of the season, each with its main cause ----
    big = d.reindex(d.ae.sort_values(ascending=False).index).head(14)
    names = {"c_vol": "vol", "c_eff": "eff", "c_td": "td", "c_oth": "oth"}
    out["misses"] = [{"w": int(r.week), "name": r.full_name, "pos": r.pos, "team": r.team, "proj": R(r.fp_ppr, 1), "act": R(r.a, 1),
                      "vol": R(r.c_vol, 1), "eff": R(r.c_eff, 1), "td": R(r.c_td, 1), "oth": R(r.c_oth, 1),
                      "cause": names[max(names, key=lambda c: r[c] * np.sign(r.err))],
                      "tds": int(r.receiving_tds + r.rushing_tds + r.passing_tds), "opp": int(r.targets + r.carries), "opp_p": R((r.tgt + r.rush_att) * k.loc[r.name], 1)} for _, r in big.iterrows()]
    # ---- the best single number for "within 3": the densest 6-point window, not the mean ----
    P = pt[pt.pos.isin(list(START))].reset_index(drop=True)
    if len(P):
        mw = np.array([mode_window(x) for x in P.draws])
        act, mean, med = P.act.to_numpy(), P.proj.to_numpy(), np.array([np.median(x) for x in P.draws])
        pin_mean = np.array([float((np.abs(x - m_) <= WIN).mean()) for x, m_ in zip(P.draws, mean)])
        hit = lambda c: np.abs(act - c) <= WIN
        ok = np.isfinite(mw[:, 0])
        out["likely"] = {"n": int(ok.sum()), "mean": R(hit(mean)[ok].mean()), "median": R(hit(med)[ok].mean()), "mode": R(hit(mw[:, 0])[ok].mean()),
                         "ceil_mean": R(pin_mean[ok].mean()), "ceil_mode": R(mw[ok, 1].mean()),
                         "mae_mean": R(np.abs(act - mean)[ok].mean(), 2), "mae_median": R(np.abs(act - med)[ok].mean(), 2), "mae_mode": R(np.abs(act - mw[:, 0])[ok].mean(), 2),
                         "shift": R(float((mw[ok, 0] - mean[ok]).mean()), 2),
                         "pos": {pos: {"n": int((ok & (P.pos == pos)).sum()), "mean": R(hit(mean)[ok & (P.pos == pos).to_numpy()].mean()), "mode": R(hit(mw[:, 0])[ok & (P.pos == pos).to_numpy()].mean())} for pos in START}}
        # confidence: when the model says a player is tight, is he?
        conf, h3 = mw[ok, 1], hit(mw[:, 0])[ok]
        order = np.argsort(-conf)
        bins = []
        for q in range(5):
            idx = order[int(len(order) * q / 5): int(len(order) * (q + 1) / 5)]
            bins.append({"q": q + 1, "n": int(len(idx)), "said": R(conf[idx].mean()), "got": R(h3[idx].mean()), "proj": R(float(mean[ok][idx].mean()), 1)})
        top = order[: max(int(len(order) * 0.1), 30)]
        pv = P.pos.to_numpy()[ok]
        out["conf"] = {"bins": bins, "top10": {"n": int(len(top)), "said": R(conf[top].mean()), "got": R(h3[top].mean()), "proj": R(float(mean[ok][top].mean()), 1)},
                       "pos": {pos: {"n": int((pv == pos).sum()), "said": R(conf[pv == pos].mean()), "got": R(h3[pv == pos].mean())} for pos in START if (pv == pos).sum() >= 40},
                       "brier": R(float(((conf - h3) ** 2).mean()), 4), "brier_base": R(float(((h3.mean() - h3) ** 2).mean()), 4)}
    # ---- every player's own record this season ----
    pl = {}
    for pid, g in h.groupby("player_id"):
        if len(g) >= 3:
            pl[pid] = {"n": int(len(g)), "mae": R(g.ae.mean(), 2), "w3": R((g.ae <= 3).mean(), 2), "w5": R((g.ae <= 5).mean(), 2), "bias": R(g.err.mean(), 2), "worst": R(g.ae.max(), 1),
                       "e": [[int(w), R(e_, 1)] for w, e_ in zip(g.week, g.err)]}
    out["players"] = pl
    vals = [v for v in pl.values() if v["n"] >= 6]
    if vals:
        m = np.array([v["mae"] for v in vals])
        out["player_spread"] = {"n": len(vals), "le3": R(float((m <= 3).mean())), "le4": R(float((m <= 4).mean())), "le5": R(float((m <= 5).mean())), "ge7": R(float((m >= 7).mean())),
                                "q": [R(float(np.quantile(m, q)), 2) for q in (0.1, 0.25, 0.5, 0.75, 0.9)]}
    return out


# ----------------------------------------------------------------------------- the dice floor (first principles)
def _pools(plays: pd.DataFrame, pos_of: dict, cs: int) -> dict:
    """Per-play outcomes around the player's own average in that same game, so matchup, form and game plan are already
    removed and only play-to-play chance is left.  Points per target / carry / pass attempt, touchdowns excluded."""
    P = plays[(plays.season >= cs - 1) & (plays.season_type == "REG")]

    def pool(df, ids, x):
        q = pd.DataFrame({"k": np.asarray(ids), "g": df.game_id.to_numpy(), "x": np.asarray(x, float)})
        q["pos"] = q.k.map(pos_of)
        q = q.dropna(subset=["pos", "x"])
        grp = q.groupby(["k", "g"]).x
        n, mu = grp.transform("size"), grp.transform("mean")
        r = (q.x - mu) * np.sqrt(n / (n - 1).clip(lower=1))               # undo the shrink of demeaning within a small game
        return {p: r[(n >= 2) & (q.pos == p)].to_numpy() for p in START}
    t, a = P[P.tgt == 1], P[P.att == 1]
    r = P[(P.des == 1) | (P.scr == 1)]
    return {"rec": pool(t, t.receiver_player_id, t.cmp * (1 + t.yds / 10)),
            "rush": pool(r, r.rusher_player_id.fillna(r.passer_player_id), r.yds / 10),
            "pass": pool(a, a.passer_player_id, a.cmp * a.yds / 25)}


def floor(hist: pd.DataFrame, truth: pd.DataFrame, plays: pd.DataFrame, cs: int, n_sim: int = 400, seed: int = 11) -> dict:
    """How much of the error is dice that no forecast can call.

    An oracle is granted everything a forecast could ever know: each player's true share, true per-play efficiency and
    true touchdown rate for that game, and even the team's exact number of pass targets and carries.  What is left is
      share  -- which of the team's targets / carries went to him: Binomial(team total, share)
      play   -- how each of his plays turned out: resampled from real plays around the player's own same-game average
      score  -- whether a touchdown came: Binomial(opportunities, rate)
    The three are independent given the oracle's knowledge.  Team play volume is not counted at all, so this is a
    lower bound on the irreducible error."""
    h = hist[(hist.fp_ppr >= 5) & hist.pos.isin(list(START))].copy()
    h["err"] = h.a - h.fp_ppr
    h["ae"] = h.err.abs()
    d, _, X = _decomp(h, hist, truth, cs)
    n, pos = len(d), d.pos.to_numpy()
    if n < 200:
        return {}
    pos_of = truth[truth.season >= cs - 1].drop_duplicates("player_id", keep="last").set_index("player_id").position.to_dict()
    pools = _pools(plays, pos_of, cs)
    rng = np.random.default_rng(seed)
    v = {k_: np.zeros(n) for k_ in ("share", "play", "score")}
    s = {k_: np.zeros((n_sim, n)) for k_ in ("share", "play", "score")}
    for nm in ("rec", "rush"):
        c = X["ch"][nm]
        Ta, sp, rate = np.round(c["Ta"]).astype(int), c["sp"], c["rate"]
        v["share"] += Ta * sp * (1 - sp) * rate ** 2
        s["share"] += (rng.binomial(Ta, sp, size=(n_sim, n)) - Ta * sp) * rate
    per_play = {}
    for nm in ("rec", "rush", "pass"):
        Oa = np.round(X["ch"][nm]["Oa"]).astype(int)
        for p_ in START:
            m, pool = (pos == p_) & (Oa > 0), pools[nm].get(p_)
            if not m.any() or pool is None or len(pool) < 300:
                continue
            per_play[f"{nm}_{p_}"] = R(float(pool.std()), 2)
            v["play"][m] += Oa[m] * pool.var()
            cnt = Oa[m]
            draws = rng.choice(pool, size=(n_sim, int(cnt.sum())))
            s["play"][:, m] += np.add.reduceat(draws, np.concatenate([[0], np.cumsum(cnt)[:-1]]), axis=1)
    for nm, pts in (("rec", 6.0), ("rush", 6.0), ("pass", 4.0)):
        lam, act, Op = X["lam"][nm].copy(), X["acttd"][nm], X["ch"][nm]["Op"]
        for p_ in START:                                                  # a floor must not inherit a level bias
            m = pos == p_
            if lam[m].sum() > 1:
                lam[m] *= act[m].sum() / lam[m].sum()
        N = np.maximum(np.round(Op), 1).astype(int)
        pr = np.clip(lam / N, 0.0, 0.9)
        v["score"] += pts ** 2 * N * pr * (1 - pr)
        s["score"] += pts * (rng.binomial(N, pr, size=(n_sim, n)) - N * pr)
    S = s["share"] + s["play"] + s["score"]
    best = np.array([mode_window(S[:, i])[1] for i in range(n)])          # best possible single number: densest 6-point window
    err, obs = d.err.to_numpy(), {"share": d.c_share.to_numpy(), "play": d.c_eff.to_numpy(), "score": d.c_td.to_numpy(),
                                  "team": d.c_team.to_numpy(), "other": d.c_oth.to_numpy()}

    def block(m):
        if m.sum() < 40:
            return None
        o = {"n": int(m.sum()),
             "mae": R(float(np.abs(err[m]).mean()), 2), "mae_floor": R(float(np.abs(S[:, m]).mean()), 2),
             "w3": R(float((np.abs(err[m]) <= WIN).mean())), "w3_floor": R(float((np.abs(S[:, m]) <= WIN).mean())), "w3_floor_best": R(float(best[m].mean())),
             "w5": R(float((np.abs(err[m]) <= 5).mean())), "w5_floor": R(float((np.abs(S[:, m]) <= 5).mean())),
             "rmse": R(float(np.sqrt((err[m] ** 2).mean())), 2), "rmse_floor": R(float(np.sqrt(sum(v[k_][m].mean() for k_ in v))), 2),
             "parts": {}}
        tot_f = sum(float(v[k_][m].mean()) for k_ in v)
        o["var_share"] = R(tot_f / float((err[m] ** 2).mean()))
        for k_ in ("share", "play", "score", "team", "other"):
            ms = float((obs[k_][m] ** 2).mean())
            fl = float(v[k_][m].mean()) if k_ in v else None
            o["parts"][k_] = {"obs": R(np.sqrt(ms), 2), "floor": None if fl is None else R(np.sqrt(fl), 2), "dice": None if fl is None or ms <= 0 else R(min(fl / ms, 1.5), 3)}
        return o
    out = {"all": block(np.ones(n, bool)), "pos": {p_: block(pos == p_) for p_ in START}, "per_play": per_play, "sims": n_sim,
           "buckets": [{"lo": lo, "hi": hi, **b} for lo, hi in BUCKETS for b in [block(((d.fp_ppr >= lo) & (d.fp_ppr < hi)).to_numpy())] if b]}
    return out
