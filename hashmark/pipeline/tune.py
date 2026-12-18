"""Coordinate search over the engine's hyper-parameters.

Objective: PPR mean-absolute-error on the TUNE seasons only. The latest season is never
looked at here - it is the untouched test set reported on the site.
"""
import json, sys, time
from dataclasses import replace, asdict
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).parent))
from model import Engine, Params
import evaluate as EV

GRID = {
    "hl_short": [1.5, 2.5, 4.0], "hl_long": [6.0, 9.0, 14.0], "hl_team": [6.0, 9.0, 14.0],
    "hl_skill": [14.0, 22.0, 40.0], "gap": [3.0, 5.0, 8.0], "k_qb": [80.0, 140.0, 250.0],
    "k_ypt": [60.0, 110.0, 200.0], "k_tdr": [120.0, 220.0, 400.0], "k_ypc": [100.0, 170.0, 300.0],
    "grp_lambda": [0.25, 0.5, 0.75], "funnel_mu": [0.0, 0.5, 1.0], "scale_hi": [1.35, 1.6, 2.0],
    "hl_qb": [6.0, 10.0, 16.0], "k_def": [2.0, 4.0, 8.0], "qb_full": [0.95, 0.97, 1.0],
}


def main(current=2026, tune=(2024, 2025)):
    e = Engine(current, verbose=False)

    def obj(P):
        e.P = P
        e.models = {}
        e.run()
        s = EV.score(e.proj, e.truth, list(tune))
        r = s[s.pos == "ALL"].iloc[0]
        return float(r.model_mae + 0.5 * r.model_rmse)
    best = Params()
    fb = obj(best)
    log = [{"step": "start", "obj": fb}]
    print("start", round(fb, 4), flush=True)
    for name, vals in GRID.items():
        for v in vals:
            if v == getattr(best, name):
                continue
            f = obj(replace(best, **{name: v}))
            print(name, v, round(f, 4), flush=True)
            if f < fb - 1e-4:
                fb, best = f, replace(best, **{name: v})
        log.append({"step": name, "value": getattr(best, name), "obj": fb})
    out = Path(__file__).parent / "params.json"
    out.write_text(json.dumps({"params": asdict(best), "tuned_on": list(tune), "objective": fb, "log": log}, indent=1))
    print("best", asdict(best), fb)


if __name__ == "__main__":
    main()
