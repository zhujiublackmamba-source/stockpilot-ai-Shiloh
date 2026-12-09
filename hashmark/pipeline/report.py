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
    for nm, Op, Pp, Oa, Pa in chan:
        rate = np.where(Op > 0.05, Pp / np.maximum(Op, 0.05), 0.0)
        v_ = (Oa - Op) * rate
        vol += v_
        eff += Pa - Oa * rate
        if nm in ("rec", "rush"):
            Ta, Tp = d["Ta_" + nm].fillna(0).to_numpy(float), d["Tp_" + nm].fillna(0).to_numpy(float)
            okt = (Ta > 0) & (Tp > 0)
            sp = np.where(okt, Op / np.maximum(Tp, 1), 0.0)
            tm_ = np.where(okt, (Ta - Tp) * sp * rate, 0.0)
            vteam += tm_
            vshare += v_ - tm_
        else:
            vteam += v_
    td = 6 * (z("receiving_tds") - z("rec_td") * kk) + 6 * (z("rushing_tds") - z("rush_td") * kk) + 4 * (z("passing_tds") - z("pass_td") * kk)
    err = d.err.to_numpy()
    oth = err - vol - eff - td
    d["c_vol"], d["c_eff"], d["c_td"], d["c_oth"] = vol, eff, td, oth
    d["c_team"], d["c_share"] = vteam, vshare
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
        out["conf"] = {"bins": bins, "top10": {"n": int(len(top)), "said": R(conf[top].mean()), "got": R(h3[top].mean()), "proj": R(float(mean[ok][top].mean()), 1)}}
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
