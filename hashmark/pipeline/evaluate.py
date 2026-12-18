"""Walk-forward evaluation against naive baselines. Every projection only saw earlier weeks."""
from __future__ import annotations
import numpy as np, pandas as pd
from features import decayed, asof


def baselines(truth: pd.DataFrame) -> pd.DataFrame:
    t = truth[truth.position.isin(["QB", "RB", "WR", "TE"])][["player_id", "season", "week", "fp_ppr", "fp_half", "fp_std"]].copy()
    t["g"] = 1.0
    out = t[["player_id", "season", "week"]].copy()
    for nm, hl, gap in (("b_season", 400.0, 60.0), ("b_last4", 2.0, 2.0), ("b_ewm", 5.0, 4.0)):
        h = decayed(t, "player_id", ["fp_ppr", "g"], hl, gap, "_h")
        a = asof(t[["player_id", "season", "week"]], h, "player_id", hl=hl, gap=gap)
        out[nm] = ((a.fp_ppr_h) / a.g_h.replace(0, np.nan)).to_numpy()
    return out


def score(proj: pd.DataFrame, truth: pd.DataFrame, seasons, col="fp_ppr", min_proj=5.0) -> pd.DataFrame:
    t = truth[["player_id", "season", "week", "fp_ppr", "fp_half", "fp_std"]].rename(
        columns={"fp_ppr": "a_ppr", "fp_half": "a_half", "fp_std": "a_std"})
    d = proj.merge(t, on=["player_id", "season", "week"], how="inner").merge(
        baselines(truth), on=["player_id", "season", "week"], how="left")
    d = d[d.season.isin(seasons) & (d[col] >= min_proj) & (d.week >= 2)]
    rows = []
    for pos, g in list(d.groupby("pos")) + [("ALL", d)]:
        y = g["a_" + col.split("_")[1]]
        r = {"pos": pos, "n": len(g)}
        for nm, c in (("model", col), ("season_avg", "b_season"), ("last4", "b_last4"), ("ewm", "b_ewm")):
            x = g[c].fillna(g[col])
            r[nm + "_mae"] = float(np.mean(np.abs(x - y)))
            r[nm + "_rmse"] = float(np.sqrt(np.mean((x - y) ** 2)))
            r[nm + "_r"] = float(np.corrcoef(x, y)[0, 1])
        r["bias"] = float(np.mean(g[col] - y))
        rows.append(r)
    return pd.DataFrame(rows)
