"""Data layer: download nflverse releases, normalise them into three tidy tables.

  plays  - one row per offensive snap that matters (dropbacks, designed runs, kicks)
  tg     - one row per team per game (offence perspective) incl. market + weather
  truth  - official weekly box scores (fantasy scoring ground truth)

Everything downstream is derived from these, so the model can be rebuilt for any
"as of" week without touching the network again.
"""
from __future__ import annotations

import os
import re
import subprocess
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".cache"
REL = "https://github.com/nflverse/nflverse-data/releases/download"
GAMES_URL = "https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv"
FIRST_SEASON = 2022

PBP_COLS = [
    "game_id", "play_id", "season", "week", "season_type", "posteam", "defteam", "home_team",
    "play_type", "qb_dropback", "qb_scramble", "sack", "pass_attempt", "complete_pass",
    "interception", "air_yards", "yards_after_catch", "yards_gained", "pass_location",
    "run_location", "run_gap", "yardline_100", "down", "ydstogo", "receiver_player_id",
    "rusher_player_id", "passer_player_id", "touchdown", "pass_touchdown", "rush_touchdown",
    "td_team", "epa", "success", "xpass", "pass_oe", "qb_hit", "two_point_attempt",
    "fumble_lost", "field_goal_result", "kick_distance", "kicker_player_id",
    "extra_point_result", "shotgun", "no_huddle", "weather", "wp", "score_differential",
    "qb_kneel", "qb_spike", "penalty", "return_touchdown", "safety", "fumble",
]


def _dl(url: str, dest: Path, force: bool = False) -> bool:
    if dest.exists() and dest.stat().st_size > 0 and not force:
        return True
    tmp = dest.with_suffix(dest.suffix + ".part")
    r = subprocess.run(["curl", "-sSL", "--fail", "--retry", "3", "--max-time", "300", url, "-o", str(tmp)],
                       capture_output=True)
    if r.returncode != 0 or not tmp.exists() or tmp.stat().st_size == 0:
        tmp.unlink(missing_ok=True)
        return False
    tmp.replace(dest)
    return True


def fetch(current_season: int, refresh_current: bool = True) -> None:
    """Download everything. Past seasons are immutable so they are cached forever."""
    CACHE.mkdir(parents=True, exist_ok=True)
    jobs = []
    for y in range(FIRST_SEASON, current_season + 1):
        cur = refresh_current and y == current_season
        jobs += [
            (f"{REL}/pbp/play_by_play_{y}.parquet", f"pbp_{y}.parquet", cur),
            (f"{REL}/stats_player/stats_player_week_{y}.csv", f"sp_{y}.csv", cur),
            (f"{REL}/snap_counts/snap_counts_{y}.csv", f"snaps_{y}.csv", cur),
            (f"{REL}/ftn_charting/ftn_charting_{y}.csv", f"ftn_{y}.csv", cur),
            (f"{REL}/injuries/injuries_{y}.csv", f"inj_{y}.csv", cur),
            (f"{REL}/weekly_rosters/roster_weekly_{y}.csv", f"roster_{y}.csv", cur),
        ]
    jobs += [(f"{REL}/players/players.csv", "players.csv", refresh_current),
             (GAMES_URL, "games.csv", refresh_current)]
    for url, name, force in jobs:
        ok = _dl(url, CACHE / name, force)
        if not ok and not (CACHE / name).exists():
            print(f"  [warn] could not fetch {name}")


# ----------------------------------------------------------------------------- weather
_T = re.compile(r"Temp:\s*(-?\d+)")
_W = re.compile(r"Wind:\s*[A-Za-z]*\s*(\d+)")
_P = re.compile(r"rain|snow|shower|drizzle|sleet|flurr|storm|wintry", re.I)


def parse_weather(txt) -> tuple[float, float, float]:
    if not isinstance(txt, str):
        return (np.nan, np.nan, np.nan)
    t, w = _T.search(txt), _W.search(txt)
    # the free-text field leads with the sky condition ("Rain Temp: 58° F ...")
    head = txt.split("Temp:")[0]
    return (float(t.group(1)) if t else np.nan,
            float(w.group(1)) if w else (0.0 if "calm" in txt.lower() else np.nan),
            1.0 if _P.search(head) else 0.0)


# ----------------------------------------------------------------------------- loaders
def load_games() -> pd.DataFrame:
    g = pd.read_csv(CACHE / "games.csv")
    g = g[(g.season >= FIRST_SEASON) & (g.game_type == "REG")].copy()
    import live
    return live.lines(g)


def load_plays(seasons) -> pd.DataFrame:
    out = []
    for y in seasons:
        f = CACHE / f"pbp_{y}.parquet"
        if not f.exists():
            continue
        import pyarrow.parquet as pq
        have = set(pq.ParquetFile(f).schema.names)
        p = pd.read_parquet(f, columns=[c for c in PBP_COLS if c in have])
        p = p[p.season_type == "REG"]
        ff = CACHE / f"ftn_{y}.csv"
        if ff.exists():
            ft = pd.read_csv(ff, usecols=["nflverse_game_id", "nflverse_play_id", "n_defense_box", "is_motion",
                                          "is_play_action", "is_screen_pass", "is_rpo", "n_blitzers",
                                          "n_pass_rushers", "is_no_huddle", "is_qb_out_of_pocket",
                                          "is_contested_ball", "is_drop", "is_catchable_ball"])
            ft = ft.rename(columns={"nflverse_game_id": "game_id", "nflverse_play_id": "play_id"})
            ft = ft.drop_duplicates(["game_id", "play_id"])
            ft.loc[ft.n_blitzers > 8, "n_blitzers"] = np.nan  # charting typos (52, 63 ...)
            p = p.merge(ft, on=["game_id", "play_id"], how="left")
        out.append(p)
    p = pd.concat(out, ignore_index=True)
    for c in p.columns:
        if str(p[c].dtype).startswith(("str", "string")):
            p[c] = p[c].astype(object)
        elif p[c].dtype == bool:
            p[c] = p[c].astype(float)
    p = p[p.posteam.notna() & (p.two_point_attempt.fillna(0) == 0)].copy()
    p["season"] = p.season.astype(int)
    p["week"] = p.week.astype(int)
    return p


def load_truth(seasons) -> pd.DataFrame:
    out = []
    for y in seasons:
        f = CACHE / f"sp_{y}.csv"
        if f.exists():
            d = pd.read_csv(f, low_memory=False)
            out.append(d[d.season_type == "REG"])
    t = pd.concat(out, ignore_index=True).fillna({"position": "?"}).copy()
    num = t.select_dtypes("number").columns
    t[num] = t[num].fillna(0)
    t["fum_lost"] = t.sack_fumbles_lost + t.rushing_fumbles_lost + t.receiving_fumbles_lost
    t["two_pt"] = t.passing_2pt_conversions + t.rushing_2pt_conversions + t.receiving_2pt_conversions
    t["fp_std"] = (t.passing_yards / 25 + 4 * t.passing_tds - 2 * t.passing_interceptions
                   + (t.rushing_yards + t.receiving_yards) / 10
                   + 6 * (t.rushing_tds + t.receiving_tds + t.special_teams_tds + t.fumble_recovery_tds)
                   + 2 * t.two_pt - 2 * t.fum_lost)
    t["fp_ppr"] = t.fp_std + t.receptions
    t["fp_half"] = t.fp_std + 0.5 * t.receptions
    return t


def load_players() -> pd.DataFrame:
    p = pd.read_csv(CACHE / "players.csv", low_memory=False)
    keep = [c for c in ["gsis_id", "display_name", "position", "pfr_id", "headshot", "latest_team",
                        "birth_date", "rookie_season", "draft_pick", "years_of_experience"] if c in p.columns]
    return p[keep].dropna(subset=["gsis_id"]).drop_duplicates("gsis_id")


def load_snaps(seasons, players: pd.DataFrame) -> pd.DataFrame:
    out = []
    for y in seasons:
        f = CACHE / f"snaps_{y}.csv"
        if f.exists():
            d = pd.read_csv(f)
            out.append(d[d.game_type == "REG"])
    s = pd.concat(out, ignore_index=True)
    m = players.dropna(subset=["pfr_id"]).drop_duplicates("pfr_id").set_index("pfr_id").gsis_id
    s["player_id"] = s.pfr_player_id.map(m)
    s = s.dropna(subset=["player_id"])
    return s[["game_id", "season", "week", "team", "player_id", "offense_snaps", "offense_pct"]]


def load_injuries(seasons) -> pd.DataFrame:
    out = [pd.read_csv(CACHE / f"inj_{y}.csv") for y in seasons if (CACHE / f"inj_{y}.csv").exists()]
    i = pd.concat(out, ignore_index=True)
    i = i[i.game_type == "REG"] if "game_type" in i else i
    i = i[["season", "week", "team", "gsis_id", "report_status", "practice_status",
           "report_primary_injury", "practice_primary_injury"]]
    import live
    return live.injuries(i).rename(columns={"gsis_id": "player_id"})


def load_rosters(seasons) -> pd.DataFrame:
    out = []
    for y in seasons:
        f = CACHE / f"roster_{y}.csv"
        if f.exists():
            out.append(pd.read_csv(f, low_memory=False,
                                   usecols=["season", "week", "team", "position", "status", "full_name",
                                            "gsis_id", "game_type", "headshot_url", "depth_chart_position"]))
    r = pd.concat(out, ignore_index=True).dropna(subset=["gsis_id"])
    r = r[r.game_type == "REG"]
    return r.rename(columns={"gsis_id": "player_id"})


# ----------------------------------------------------------------------------- team-game frame
def team_games(games: pd.DataFrame, plays: pd.DataFrame) -> pd.DataFrame:
    """Two rows per game (one per offence), carrying the market and the weather."""
    wx = (plays.dropna(subset=["weather"]).groupby("game_id").weather.first()
          .map(parse_weather).apply(pd.Series).rename(columns={0: "t2", 1: "w2", 2: "precip"}))
    g = games.merge(wx, left_on="game_id", right_index=True, how="left")
    g["temp"] = g.temp.fillna(g.t2)
    g["wind"] = g.wind.fillna(g.w2)
    indoor = g.roof.isin(["dome", "closed"])
    g.loc[indoor, ["temp", "wind", "precip"]] = [70.0, 0.0, 0.0]
    g["indoor"] = indoor.astype(int)
    rows = []
    for side, opp, sgn in (("home", "away", 1), ("away", "home", -1)):
        d = pd.DataFrame({
            "game_id": g.game_id, "season": g.season, "week": g.week, "gameday": g.gameday,
            "gametime": g.gametime, "weekday": g.weekday,
            "team": g[f"{side}_team"], "opp": g[f"{opp}_team"], "home": int(side == "home"),
            "spread": sgn * g.spread_line, "total": g.total_line,
            "pts": g[f"{side}_score"], "pts_allowed": g[f"{opp}_score"],
            "qb_id": g[f"{side}_qb_id"], "qb_name": g[f"{side}_qb_name"], "coach": g[f"{side}_coach"],
            "rest": g[f"{side}_rest"], "opp_rest": g[f"{opp}_rest"], "div_game": g.div_game,
            "roof": g.roof, "surface": g.surface, "temp": g.temp, "wind": g.wind, "precip": g.precip,
            "indoor": g.indoor, "stadium": g.stadium, "stadium_id": g.stadium_id,
        })
        rows.append(d)
    tg = pd.concat(rows, ignore_index=True)
    tg["implied"] = tg.total / 2 + tg.spread / 2
    tg["played"] = tg.pts.notna()
    return tg.sort_values(["season", "week", "game_id", "home"]).reset_index(drop=True)
