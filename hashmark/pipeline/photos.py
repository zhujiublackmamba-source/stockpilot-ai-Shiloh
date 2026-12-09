"""Player headshots and team logos, packed into two sprite sheets the site can ship as plain files.

    site/data/faces.jpg   one 112 px tile per player with a headshot
    site/data/logos.png   one 96 px tile per team (transparent)
    site/data/photos.js   window.HM_PHOTOS = {tile, cols, faces: {player_id: index}, logo, lcols, logos: {TEAM: index}}

Downloads are cached under .cache/img. Everything is optional: with no network the site falls back to
its drawn avatars and badges.
"""
from __future__ import annotations

import json
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import data as D

IMG = D.CACHE / "img"
TEAMS_URL = "https://raw.githubusercontent.com/nflverse/nflverse-pbp/master/teams_colors_logos.csv"
ESPN_LOGO = {"LA": "lar", "WAS": "wsh"}
TILE, LOGO, COLS = 112, 96, 24
ALL_TEAMS = ("ARI ATL BAL BUF CAR CHI CIN CLE DAL DEN DET GB HOU IND JAX KC LA LAC LV MIA MIN NE NO NYG NYJ "
             "PHI PIT SEA SF TB TEN WAS").split()


def _dl(url: str, dest: Path) -> bool:
    if dest.exists() and dest.stat().st_size > 500:
        return True
    r = subprocess.run(["curl", "-sSL", "--fail", "--retry", "2", "--max-time", "40", url, "-o", str(dest)],
                       capture_output=True)
    if r.returncode != 0:
        dest.unlink(missing_ok=True)
        return False
    return True


def build(players: list[dict], teams: list[str], site: Path) -> dict:
    """players: [{id, img}] straight from the export. Returns counts."""
    from PIL import Image

    IMG.mkdir(parents=True, exist_ok=True)
    jobs = []
    for p in players:
        if p.get("img") and "/league/" in p["img"]:
            key = p["img"].rsplit("/", 1)[1]
            url = f"https://static.www.nfl.com/image/upload/c_fill,g_face,w_{TILE * 2},h_{TILE * 2},f_jpg,q_80/league/{key}"
            jobs.append((p["id"], url, IMG / f"face_{key}.jpg"))
    with ThreadPoolExecutor(8) as ex:
        ok = list(ex.map(lambda j: _dl(j[1], j[2]), jobs))
    faces, tiles = {}, []
    for (pid, _, f), good in zip(jobs, ok):
        if not good:
            continue
        try:
            tiles.append(Image.open(f).convert("RGB").resize((TILE, TILE), Image.LANCZOS))
            faces[pid] = len(tiles) - 1
        except Exception:
            f.unlink(missing_ok=True)
    out = site / "data"
    if tiles:
        rows = -(-len(tiles) // COLS)
        sheet = Image.new("RGB", (COLS * TILE, rows * TILE), (236, 238, 232))
        for i, t in enumerate(tiles):
            sheet.paste(t, ((i % COLS) * TILE, (i // COLS) * TILE))
        sheet.save(out / "faces.jpg", quality=78, optimize=True, progressive=True)

    logos, ltiles = {}, []
    for tm in sorted(teams):
        f = IMG / f"logo_{tm}.png"
        if _dl(f"https://a.espncdn.com/i/teamlogos/nfl/500/{ESPN_LOGO.get(tm, tm.lower())}.png", f):
            try:
                ltiles.append(Image.open(f).convert("RGBA").resize((LOGO, LOGO), Image.LANCZOS))
                logos[tm] = len(ltiles) - 1
            except Exception:
                f.unlink(missing_ok=True)
    if ltiles:
        sheet = Image.new("RGBA", (8 * LOGO, -(-len(ltiles) // 8) * LOGO), (0, 0, 0, 0))
        for i, t in enumerate(ltiles):
            sheet.paste(t, ((i % 8) * LOGO, (i // 8) * LOGO))
        sheet.save(out / "logos.png", optimize=True)
    (out / "photos.js").write_text("window.HM_PHOTOS=" + json.dumps(
        {"tile": TILE, "cols": COLS, "faces": faces, "logo": LOGO, "lcols": 8, "logos": logos},
        separators=(",", ":")) + ";\n")
    return {"faces": len(faces), "of": len(jobs), "logos": len(logos)}
