"""Weather lab: measure what wind / cold / precipitation actually did to NFL offences.

Uses every regular-season team-game since 2012 (box scores + kickoff weather). Each game is
compared with that team's own season average, so a windy Buffalo game is judged against
Buffalo, not against a dome team. Effects are expressed as a fraction of the baseline per
mph of wind above 8, per degree below 40F, and for a wet game.

Wind and temperature come from 14 seasons; precipitation only from the seasons whose
play-by-play carries a sky description, so it is the least certain of the three.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

import data as D

START = 2012
WIND0, COLD0 = 8.0, 40.0


def _load(current: int, tg_precip: pd.DataFrame) -> pd.DataFrame:
    g = pd.read_csv(D.CACHE / "games.csv")
    g = g[(g.season >= START) & (g.game_type == "REG") & g.result.notna()]
    rows = []
    for y in range(START, current + 1):
        f = D.CACHE / f"st_{y}.csv"
        if not f.exists():
            D._dl(f"{D.REL}/stats_team/stats_team_week_{y}.csv", f)
        if f.exists():
            s = pd.read_csv(f)
            rows.append(s[s.season_type == "REG"])
    s = pd.concat(rows, ignore_index=True)
    s = s.merge(g[["game_id", "roof", "temp", "wind", "home_team", "spread_line", "total_line",
                   "home_score", "away_score"]], on="game_id")
    s = s.merge(tg_precip, on=["game_id", "team"], how="left")
    s["temp"], s["wind"] = s.temp.fillna(s.temp2), s.wind.fillna(s.wind2)
    indoor = s.roof.isin(["dome", "closed"])
    s.loc[indoor, ["temp", "wind", "precip"]] = [70.0, 0.0, 0.0]
    s = s[s.temp.notna() & s.wind.notna()].copy()
    s["indoor"] = indoor.loc[s.index].astype(int)
    home = s.team == s.home_team
    s["pts"] = np.where(home, s.home_score, s.away_score)
    s["implied"] = s.total_line / 2 + np.where(home, 1, -1) * s.spread_line / 2
    s["wind_x"] = (s.wind - WIND0).clip(lower=0)
    s["cold_x"] = (COLD0 - s.temp).clip(lower=0)
    s["ypt"] = s.passing_yards / s.attempts.replace(0, np.nan)
    s["cr"] = s.completions / s.attempts.replace(0, np.nan)
    s["db_share"] = (s.attempts + s.sacks_suffered) / (s.attempts + s.sacks_suffered + s.carries)
    s["ypc"] = s.rushing_yards / s.carries.replace(0, np.nan)
    s["fg"] = s.fg_made / s.fg_att.replace(0, np.nan)
    s["mkt"] = s.pts / s.implied.replace(0, np.nan)
    return s


def fit(current: int, tg0: pd.DataFrame) -> dict:
    pr = tg0[["game_id", "team", "precip", "temp", "wind"]].rename(columns={"temp": "temp2", "wind": "wind2"})
    s = _load(current, pr)
    out = {"meta": {"seasons": [int(s.season.min()), int(s.season.max())], "team_games": int(len(s)),
                    "outdoor_games": int((s.indoor == 0).sum()), "wind0": WIND0, "cold0": COLD0,
                    "windy_games": int((s.wind >= 15).sum()), "cold_games": int((s.temp <= 32).sum()),
                    "wet_games": int((s.precip == 1).sum())}}
    w = {"ypt": "attempts", "cr": "attempts", "db_share": None, "ypc": "carries", "fg": "fg_att", "mkt": None}
    for k, wc in w.items():
        d = s[s[k].notna()].copy()
        wt = d[wc].astype(float) if wc else pd.Series(1.0, index=d.index)
        base = (d[k] * wt).groupby([d.team, d.season]).transform("sum") / wt.groupby([d.team, d.season]).transform("sum")
        d["rel"] = d[k] / base - 1
        # wind + cold on all seasons
        X = np.c_[np.ones(len(d)), d.wind_x, d.cold_x]
        W = wt.to_numpy()
        A = X.T @ (X * W[:, None])
        b = np.linalg.solve(A, X.T @ (d.rel.to_numpy() * W))
        res = d.rel.to_numpy() - X @ b
        Ai = np.linalg.inv(A)                                     # heteroskedasticity-robust errors
        se = np.sqrt(np.diag(Ai @ (X.T @ (X * (W ** 2 * res ** 2)[:, None])) @ Ai))
        c = {"wind": float(b[1]), "cold": float(b[2]), "wind_se": float(se[1]), "cold_se": float(se[2])}
        # precipitation on the seasons that have it, net of wind/cold
        p = d[d.precip.notna()]
        if len(p) > 300 and p.precip.sum() > 20:
            r2 = p.rel.to_numpy() - np.c_[np.ones(len(p)), p.wind_x, p.cold_x] @ b
            wp = wt.loc[p.index].to_numpy()
            wet = p.precip.to_numpy() == 1
            c["precip"] = float(np.average(r2[wet], weights=wp[wet]) - np.average(r2[~wet], weights=wp[~wet]))
            c["precip_n"] = int(wet.sum())
            c["precip_se"] = float(np.sqrt(np.average((r2[wet] - np.average(r2[wet], weights=wp[wet])) ** 2,
                                                      weights=wp[wet]) / max(wet.sum(), 1)))
        else:
            c["precip"], c["precip_n"], c["precip_se"] = 0.0, 0, 0.0
        # dose-response for the chart
        bins = [(-1, 5, "0-5"), (5, 10, "6-10"), (10, 15, "11-15"), (15, 20, "16-20"), (20, 99, "21+")]
        c["by_wind"] = []
        od = d[d.indoor == 0]
        for lo, hi, lab in bins:
            m = (od.wind > lo) & (od.wind <= hi)
            if m.sum():
                v, ww = od.rel[m].to_numpy(), wt.loc[od.index][m].to_numpy()
                mu = float(np.average(v, weights=ww))
                c["by_wind"].append({"bin": lab, "rel": mu, "n": int(m.sum()),
                                     "se": float(np.sqrt(np.average((v - mu) ** 2, weights=ww) / m.sum()))})
        tb = [(-99, 20, "<=20"), (20, 32, "21-32"), (32, 45, "33-45"), (45, 60, "46-60"), (60, 75, "61-75"), (75, 199, "76+")]
        c["by_temp"] = []
        for lo, hi, lab in tb:
            m = (od.temp > lo) & (od.temp <= hi)
            if m.sum():
                v, ww = od.rel[m].to_numpy(), wt.loc[od.index][m].to_numpy()
                mu = float(np.average(v, weights=ww))
                c["by_temp"].append({"bin": lab, "rel": mu, "n": int(m.sum()),
                                     "se": float(np.sqrt(np.average((v - mu) ** 2, weights=ww) / m.sum()))})
        out[k] = c
    # only keep effects that clear noise (|t| >= 2); the rest are set to zero for the model
    for k in ("ypt", "cr", "db_share", "ypc", "fg"):
        c = out[k]
        for v in ("wind", "cold", "precip"):
            se = c.get(v + "_se", 0) or 1e9
            c[v + "_used"] = bool(abs(c[v]) / se >= 2.0)
    return out


def model_coefs(lab: dict) -> dict:
    return {k: {v: (lab[k][v] if lab[k].get(v + "_used") else 0.0) for v in ("wind", "cold", "precip")}
            for k in ("ypt", "cr", "db_share", "ypc", "fg")}


# stadium coordinates (lat, lon) for forecasts; keyed by nflverse stadium_id
STADIUMS = {
    "ATL97": (33.755, -84.401), "BAL00": (39.278, -76.623), "BOS00": (42.091, -71.264), "BUF00": (42.774, -78.787),
    "BUF01": (42.774, -78.790), "CAR00": (35.226, -80.853), "CHI98": (41.862, -87.617), "CIN00": (39.095, -84.516),
    "CLE00": (41.506, -81.699), "DAL00": (32.748, -97.093), "DEN00": (39.744, -105.020), "DET00": (42.340, -83.046),
    "GNB00": (44.501, -88.062), "HOU00": (29.685, -95.411), "IND00": (39.760, -86.164), "JAX00": (30.324, -81.637),
    "KAN00": (39.049, -94.484), "LAX01": (33.953, -118.339), "VEG00": (36.091, -115.183), "MIA00": (25.958, -80.239),
    "MIN01": (44.974, -93.258), "NAS00": (36.166, -86.771), "NOR00": (29.951, -90.081), "NYC01": (40.813, -74.074),
    "PHI00": (39.901, -75.168), "PHO00": (33.528, -112.263), "PIT00": (40.447, -80.016), "SEA00": (47.595, -122.332),
    "SFO01": (37.403, -121.970), "TAM00": (27.976, -82.503), "WAS00": (38.908, -76.864),
    "LON00": (51.556, -0.280), "LON02": (51.604, -0.066), "MUN01": (48.219, 11.625), "FRA00": (50.068, 8.645),
    "MEX00": (19.303, -99.150), "MAD01": (40.453, -3.688), "RIO00": (-22.912, -43.230), "SAO00": (-23.545, -46.474),
    "PAR00": (48.924, 2.360), "MEL00": (-37.820, 144.983), "DUB00": (53.361, -6.251), "BER00": (52.515, 13.239),
}


def climatology(games: pd.DataFrame, plays_wx: pd.DataFrame) -> pd.DataFrame:
    """Typical kickoff weather by stadium and month: the fallback when no forecast is reachable."""
    g = games[(games.season >= START) & games.temp.notna() & ~games.roof.isin(["dome", "closed"])].copy()
    g["month"] = pd.to_datetime(g.gameday).dt.month
    c = g.groupby(["stadium_id", "month"]).agg(temp=("temp", "mean"), wind=("wind", "mean"), n=("temp", "size"))
    h = g.groupby(["home_team", "month"]).agg(temp=("temp", "mean"), wind=("wind", "mean"), n=("temp", "size"))
    return c, h


def forecast(lat: float, lon: float, when_utc: pd.Timestamp) -> dict | None:
    """Open-Meteo hourly forecast at kickoff. Returns None when the host is unreachable."""
    import json, subprocess
    day = when_utc.strftime("%Y-%m-%d")
    url = ("https://api.open-meteo.com/v1/forecast?"
           f"latitude={lat}&longitude={lon}&hourly=temperature_2m,wind_speed_10m,wind_gusts_10m,precipitation,"
           "precipitation_probability,weather_code&temperature_unit=fahrenheit&wind_speed_unit=mph"
           f"&timezone=UTC&start_date={day}&end_date={(when_utc + pd.Timedelta(days=1)).strftime('%Y-%m-%d')}")
    import time
    for attempt in range(4):                                   # the host resets connections now and then
        r = subprocess.run(["curl", "-sS", "--fail", "--max-time", "20", url], capture_output=True)
        if r.returncode == 0:
            break
        time.sleep(1.5 * (attempt + 1))
    if r.returncode != 0:
        return None
    try:
        h = json.loads(r.stdout)["hourly"]
        t = pd.to_datetime(h["time"])
        i = int(np.argmin(np.abs((t - when_utc.tz_localize(None)).total_seconds())))
        sl = slice(i, min(i + 4, len(t)))                      # the ~3.5 hours a game lasts
        precip = float(np.sum(h["precipitation"][sl]))
        return {"temp": float(np.mean(h["temperature_2m"][sl])), "wind": float(np.mean(h["wind_speed_10m"][sl])),
                "gust": float(np.max(h["wind_gusts_10m"][sl])), "precip_mm": precip,
                "precip_prob": float(np.nanmax([x if x is not None else 0 for x in h["precipitation_probability"][sl]])),
                "precip": 1.0 if precip >= 1.0 else 0.0, "code": int(h["weather_code"][i]), "source": "forecast"}
    except Exception:
        return None
