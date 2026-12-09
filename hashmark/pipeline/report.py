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
