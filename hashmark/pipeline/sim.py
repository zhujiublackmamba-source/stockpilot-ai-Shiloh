"""Layer 7 - correlated Monte Carlo.

Each game is played N times. One draw produces a coherent box score: a game-level scoring
shock shared by both teams, game script feeding pass/run volume, who is active, how the
targets and carries are split, catches, yards and touchdowns. Because the quarterback's
line is literally the sum of his receivers', stacks and fades come out correlated the way
they are on Sundays.

Draws are finally re-centred on the analytic projection so the simulation only contributes
shape (floor, ceiling, odds), never a second opinion about the mean.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd


@dataclass
class SimParams:
    n: int = 4000
    sig_pts: float = 0.42       # log-sd of a team's scoring multiplier
    rho_game: float = 0.25      # share of that shock common to both teams (shoot-out factor)
    sig_eff: float = 0.13       # log-sd of pass-game efficiency
    rho_eff: float = 0.55       # correlation of efficiency with scoring
    sig_reff: float = 0.14
    script_pass: float = 0.10   # trailing teams drop back more ...
    script_run: float = 0.16    # ... leading teams run more
    kappa_t: float = 28.0       # Dirichlet concentration of target shares
    kappa_c: float = 22.0
    k_rec: float = 1.1          # gamma shape of yards per catch
    var_carry: float = 38.0     # variance of yards on one carry
    sig_player: float = 0.10    # idiosyncratic per-player efficiency noise
    drives: int = 11
    keep: int = 240             # draws stored per player for the site


def _gamma_sum(rng, n, mean_each, shape_each):
    """Sum of n iid gammas with given mean and shape (n is an int array)."""
    n = np.asarray(n, float)
    out = rng.gamma(np.maximum(n * shape_each, 1e-9), np.maximum(mean_each, 1e-9) / shape_each)
    return np.where(n > 0, out, 0.0)


def simulate_game(rng, sides: list[dict], S: SimParams) -> dict:
    """sides: two dicts {team:{...means}, players: DataFrame, kicker: row|None, dst: row}"""
    N = S.n
    zg = rng.standard_normal(N)
    out, f = {}, {}
    for s in sides:
        zt = rng.standard_normal(N)
        s["z"] = S.rho_game * zg + np.sqrt(1 - S.rho_game ** 2) * zt
        f[s["team"]["team"]] = np.exp(S.sig_pts * s["z"] - S.sig_pts ** 2 / 2)
    names = [s["team"]["team"] for s in sides]
    res = {}
    for i, s in enumerate(sides):
        t, pl = s["team"], s["players"].reset_index(drop=True)
        me, opp = f[names[i]], f[names[1 - i]]
        m = np.clip(me - opp, -2, 2)
        # a team only gets ~11 possessions, so touchdowns are binomial (tighter than Poisson)
        td_tot = rng.binomial(S.drives, np.clip(t["t_td"] * me / S.drives, 0.01, 0.9))
        ptd = rng.binomial(td_tot, t["t_ptdf"])
        rtd = td_tot - ptd
        db = rng.poisson(np.maximum(t["t_db"] * np.exp(-S.script_pass * m), 1))
        des = rng.poisson(np.maximum(t["t_des"] * np.exp(S.script_run * m), 1))
        z2 = rng.standard_normal(N)
        eff = np.exp(S.sig_eff * (S.rho_eff * s["z"] + np.sqrt(1 - S.rho_eff ** 2) * z2) - S.sig_eff ** 2 / 2)
        reff = np.exp(S.sig_reff * rng.standard_normal(N) - S.sig_reff ** 2 / 2)

        n = len(pl)
        act = rng.random((N, n)) < pl.p_play.to_numpy()[None, :]
        isq = pl.is_qb1.to_numpy() == 1
        sacks = rng.binomial(db, t["t_sackr"])
        scr = rng.binomial(db - sacks, min(t["t_scr"] / max(1 - t["t_sackr"], .5), .5))
        T = rng.binomial(np.maximum(db - sacks - scr, 0), min(t["t_tpd"] / max(1 - t["t_sackr"] - t["t_scr"], .6), .995))

        # --- targets (last column is the "everyone else" bucket)
        a = np.r_[pl.tshare.to_numpy(), 0.015] * S.kappa_t
        g = rng.gamma(np.maximum(a, 1e-6)[None, :], 1.0, size=(N, n + 1)) * np.c_[act, np.ones(N, bool)]
        g[:, -1] += 1e-9
        sh = g / g.sum(1, keepdims=True)
        tg = rng.multinomial(T, sh)
        tgt, tgt_o = tg[:, :n], tg[:, -1]
        pe = np.exp(S.sig_player * rng.standard_normal((N, n)) - S.sig_player ** 2 / 2)
        cr = np.clip(pl.cr.to_numpy()[None, :] * eff[:, None] ** 0.5, 0, .97)
        rec = rng.binomial(tgt, cr)
        ypr = (pl.ypt.to_numpy() / np.maximum(pl.cr.to_numpy(), .2))[None, :] * eff[:, None] ** 0.5 * pe
        kshape = np.clip(S.k_rec + 0.25 - 0.022 * pl.adot.to_numpy(), 0.7, 1.5)[None, :]
        ryd = _gamma_sum(rng, rec, ypr, kshape)
        rec_o = rng.binomial(tgt_o, .62)
        ryd_o = _gamma_sum(rng, rec_o, 10.0 * eff, 1.0)

        # --- carries
        a = np.r_[pl.cshare.to_numpy(), 0.015] * S.kappa_c
        g = rng.gamma(np.maximum(a, 1e-6)[None, :], 1.0, size=(N, n + 1)) * np.c_[act, np.ones(N, bool)]
        g[:, -1] += 1e-9
        car = rng.multinomial(des, g / g.sum(1, keepdims=True))[:, :n]
        mu = np.maximum(pl.ypc.to_numpy()[None, :] * reff[:, None], 0.5) + 2.0
        ruy = _gamma_sum(rng, car, mu, mu ** 2 / S.var_carry) - 2.0 * car
        scr_y = _gamma_sum(rng, scr, np.full(N, max(float(t["q_yscr"]), 4.0)), 0.9)

        # --- touchdowns follow the simulated usage
        wt = (tgt + 0.35 * pl.tgt.to_numpy()[None, :] * act) * pl.td_w.to_numpy()[None, :] + 1e-9
        wt = np.c_[wt, np.full(N, 0.015 * 0.04 * 30)]
        rtd_n = rng.multinomial(ptd, wt / wt.sum(1, keepdims=True))[:, :n]
        wr = (car + 0.35 * pl.car.to_numpy()[None, :] * act) * pl.rtd_w.to_numpy()[None, :] + 1e-9
        wq = np.where(isq[None, :], scr[:, None] * 0.035, 0.0)
        wr = np.c_[wr + wq, np.full(N, 0.01)]
        ru_td = rng.multinomial(rtd, wr / wr.sum(1, keepdims=True))[:, :n]

        # --- quarterback
        full = np.where(rng.random(N) < 0.045, rng.uniform(0.1, 0.9, N), 1.0)
        att = T + rng.binomial(T, 0.035)
        p_yds = (ryd.sum(1) + ryd_o) * full
        p_cmp = (rec.sum(1) + rec_o) * full
        p_td = rng.binomial(ptd, full)
        ints = rng.binomial(att, np.clip(t["t_intr"] * np.exp(-0.12 * m), 0.003, 0.08))
        std = (ruy + ryd) / 10 + 6 * (ru_td + rtd_n)
        fum = rng.poisson(np.maximum(pl.fum.to_numpy(), 1e-9)[None, :], size=(N, n)) * act
        two = rng.poisson(np.maximum(pl.two_pt.to_numpy(), 1e-9)[None, :], size=(N, n)) * act
        std = std - 2 * fum + 2 * two
        if isq.any():
            qi = int(np.argmax(isq))
            std[:, qi] += (p_yds / 25 + 4 * p_td - 2 * ints * full + (scr_y * full) / 10)
        recs = rec.astype(float)
        std = np.where(act, std, np.nan)
        recs = np.where(act, recs, np.nan)

        # --- kicker and the points this offence puts on the board
        # drives that end in the end zone cannot end in a kick
        fga = rng.poisson(np.maximum(t["t_fga"] * np.exp(-0.10 * (td_tot - t["t_td"])), 0.05))
        k = s.get("kicker")
        pm = float(k["fgm"] / max(t["t_fga"], 0.2)) if k is not None else 0.84
        fgm = rng.binomial(fga, np.clip(pm, .5, .97))
        val = float(k["fg_pts"] / max(k["fgm"], 0.2)) if k is not None else 3.6
        p5, p4 = np.clip((val - 3) * 0.33, 0.02, .5), np.clip((val - 3) * 0.34, 0.05, .5)
        n5 = rng.binomial(fgm, p5)
        n4 = rng.binomial(fgm - n5, p4 / (1 - p5))
        xpm = rng.binomial(td_tot, 0.87)
        kpts = 3 * (fgm - n5 - n4) + 4 * n4 + 5 * n5 + xpm
        pts = 6 * td_tot + xpm + 3 * fgm
        res[names[i]] = dict(std=std, rec=recs, kpts=kpts, pts=pts, sacks=sacks, ints=ints, players=pl,
                             att=att, p_yds=p_yds)
    # --- defences are scored off the opposing offence's simulated game
    for i, s in enumerate(sides):
        d, o = s["dst"], res[names[1 - i]]
        fr = rng.poisson(max(float(d["fr"]), 1e-6), N)
        to = o["ints"] + fr
        dtd = rng.poisson(0.085 * to + 0.03 + 0.004 * o["sacks"])
        saf = rng.poisson(max(float(d["saf"]), 1e-6), N)
        pa = o["pts"] + 6.9 * rng.poisson(0.12, N)         # return scores against that the D is charged with
        tier = np.select([pa <= 0, pa <= 6, pa <= 13, pa <= 20, pa <= 27, pa <= 34], [10, 7, 4, 1, 0, -1], -4)
        res[names[i]]["dst"] = o["sacks"] + 2 * o["ints"] + 2 * fr + 6 * dtd + 2 * saf + tier
        res[names[i]]["pa"] = pa
    return res


QS = [5, 10, 25, 50, 75, 90, 95]


def summarise(x: np.ndarray) -> dict:
    v = x[np.isfinite(x)]
    if len(v) == 0:
        return {f"q{q}": 0.0 for q in QS} | {"mean": 0.0, "sd": 0.0}
    return {f"q{q}": float(np.percentile(v, q)) for q in QS} | {"mean": float(v.mean()), "sd": float(v.std())}


def run_week(proj: pd.DataFrame, tg: pd.DataFrame, kick: pd.DataFrame, dst: pd.DataFrame,
             season: int, week: int, S: SimParams, seed: int = 7, min_fp: float = 0.4) -> dict:
    """Simulate every game of one week. Returns per-player draws (std points, receptions)."""
    rng = np.random.default_rng(seed + season * 100 + week)
    P = proj[(proj.season == season) & (proj.week == week) & ((proj.p_play > 0.01))].copy()
    P = P[(P.tshare + P.cshare > 0.002) | (P.is_qb1 == 1)]
    P["td_w"] = (P.x_tdr * P.sk_tdr).fillna(0.04)
    P["rtd_w"] = P.x_rtdr.fillna(0.03)
    T = tg[(tg.season == season) & (tg.week == week)]
    K = kick[(kick.season == season) & (kick.week == week)].set_index("team")
    Dd = dst[(dst.season == season) & (dst.week == week)].set_index("team")
    out = {"players": {}, "kickers": {}, "dst": {}, "games": {}}
    for gid, g in T.groupby("game_id"):
        if len(g) != 2:
            continue
        sides = []
        for _, t in g.iterrows():
            sides.append({"team": t.to_dict(), "players": P[(P.game_id == gid) & (P.team == t.team)],
                          "kicker": K.loc[t.team].to_dict() if t.team in K.index else None,
                          "dst": Dd.loc[t.team].to_dict()})
        if any(len(s["players"]) == 0 for s in sides):
            continue
        r = simulate_game(rng, sides, S)
        for team, o in r.items():
            pl = o["players"]
            for j, pid in enumerate(pl.player_id):
                out["players"][pid] = (o["std"][:, j], o["rec"][:, j])
            if team in K.index:
                out["kickers"][K.loc[team, "player_id"]] = o["kpts"].astype(float)
            out["dst"][team] = o["dst"].astype(float)
            out["games"][(gid, team)] = {"pts": o["pts"].astype(float), "pa": o["pa"].astype(float)}
    return out
