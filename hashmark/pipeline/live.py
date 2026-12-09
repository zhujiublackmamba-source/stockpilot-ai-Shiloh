"""Same-week signals that nflverse publishes too late: ESPN's running injury list and current lines.

Both are optional. When the host is unreachable the pipeline falls back to the last nflverse report
(flagged as stale) and to the lines in the nflverse schedule.
"""
from __future__ import annotations

import json
import subprocess

import pandas as pd

import data as D

ESPN = "https://site.api.espn.com/apis/site/v2/sports/football/nfl"
TEAM = {"WSH": "WAS", "LAR": "LA"}
STATUS = {"QUESTIONABLE": "Questionable", "DOUBTFUL": "Doubtful", "OUT": "Out", "IR": "Out", "IR-R": "Out",
          "SUSPENSION": "Out", "PUP": "Out", "NFI": "Out"}
INJ, LINES = "espn_inj.csv", "espn_lines.csv"


def _get(url: str) -> dict | None:
    r = subprocess.run(["curl", "-sS", "--fail", "--retry", "2", "--max-time", "40", url], capture_output=True)
    if r.returncode != 0:
        return None
    try:
        return json.loads(r.stdout)
    except ValueError:
        return None


def fetch(season: int, week: int) -> dict:
    """Write this week's injury list and lines into the cache. Returns what was fetched."""
    got = {"injuries": 0, "lines": 0}
    j = _get(f"{ESPN}/injuries")
    if j and j.get("injuries"):
        players = pd.read_csv(D.CACHE / "players.csv", low_memory=False, usecols=["gsis_id", "espn_id"])
        ids = players.dropna().assign(espn_id=lambda d: d.espn_id.astype(int).astype(str)).set_index("espn_id").gsis_id
        rows = []
        for tm in j["injuries"]:
            for x in tm.get("injuries", []):
                det = x.get("details") or {}
                st = STATUS.get(((det.get("fantasyStatus") or {}).get("abbreviation") or "").upper())
                href = ((x.get("athlete") or {}).get("links") or [{}])[0].get("href", "")
                eid = href.split("/id/")[1].split("/")[0] if "/id/" in href else None
                if st and eid in ids.index:
                    ab = ((x["athlete"].get("team") or {}).get("abbreviation") or "")
                    rows.append({"season": season, "week": week, "team": TEAM.get(ab, ab), "gsis_id": ids[eid],
                                 "report_status": st, "practice_status": None,
                                 "report_primary_injury": det.get("type"), "practice_primary_injury": None,
                                 "as_of": x.get("date")})
        if rows:
            pd.DataFrame(rows).drop_duplicates("gsis_id").to_csv(D.CACHE / INJ, index=False)
            got["injuries"] = len(rows)
    s = _get(f"{ESPN}/scoreboard?week={week}&seasontype=2&dates={season}")
    if s and s.get("events"):
        rows = []
        for e in s["events"]:
            c = e["competitions"][0]
            o = (c.get("odds") or [None])[0]
            side = {t["homeAway"]: TEAM.get(t["team"]["abbreviation"], t["team"]["abbreviation"]) for t in c["competitors"]}
            if o and o.get("spread") is not None and o.get("overUnder") is not None:
                # ESPN: negative spread = home favoured. nflverse spread_line: positive = home favoured.
                rows.append({"season": season, "week": week, "home_team": side["home"], "away_team": side["away"],
                             "spread_line": -float(o["spread"]), "total_line": float(o["overUnder"])})
        if rows:
            pd.DataFrame(rows).to_csv(D.CACHE / LINES, index=False)
            got["lines"] = len(rows)
    return got


def injuries(nfl: pd.DataFrame) -> pd.DataFrame:
    """Append the ESPN list, but only for a week the official nflverse report has not reached yet."""
    f = D.CACHE / INJ
    if not f.exists():
        return nfl
    e = pd.read_csv(f)
    if e.empty:
        return nfl
    s, w = int(e.season.iloc[0]), int(e.week.iloc[0])
    have = nfl[nfl.season == s].week.max()
    if pd.notna(have) and have >= w:
        return nfl
    return pd.concat([nfl, e.drop(columns=["as_of"])], ignore_index=True)


def injuries_as_of() -> str | None:
    f = D.CACHE / INJ
    if not f.exists():
        return None
    e = pd.read_csv(f)
    return None if e.empty else str(e.as_of.max())


def lines(games: pd.DataFrame) -> pd.DataFrame:
    """Overwrite spread and total of games that have not been played with the current ESPN line."""
    f = D.CACHE / LINES
    if not f.exists():
        return games
    e = pd.read_csv(f).set_index(["season", "week", "home_team", "away_team"])
    g = games.copy()
    key = list(zip(g.season, g.week, g.home_team, g.away_team))
    hit = pd.Series([k in e.index for k in key], index=g.index) & g.result.isna()
    for i in g.index[hit]:
        k = (g.at[i, "season"], g.at[i, "week"], g.at[i, "home_team"], g.at[i, "away_team"])
        g.at[i, "spread_line"], g.at[i, "total_line"] = e.at[k, "spread_line"], e.at[k, "total_line"]
    return g
