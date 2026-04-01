"""
Yahoo Finance client with proper cookie + crumb authentication.
"""
import requests
import time
import logging
import threading
from typing import Optional

logger = logging.getLogger(__name__)

_lock = threading.Lock()
_session = None  # type: Optional[requests.Session]
_crumb = None  # type: Optional[str]
_last_refresh: float = 0
_CRUMB_TTL = 3600  # refresh crumb every hour


def _build_session() -> requests.Session:
    s = requests.Session()
    s.headers.update({
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
        "Accept": "application/json,text/html,*/*",
        "Accept-Language": "en-US,en;q=0.9",
        "Accept-Encoding": "gzip, deflate",
        "Referer": "https://finance.yahoo.com",
        "Origin": "https://finance.yahoo.com",
    })
    return s


def _refresh_crumb(s: requests.Session) -> Optional[str]:
    """Get fresh crumb from Yahoo Finance."""
    try:
        # Step 1: get consent / cookies
        r = s.get("https://finance.yahoo.com/quote/AAPL", timeout=10)
        # Step 2: fetch crumb
        crumb_r = s.get("https://query1.finance.yahoo.com/v1/test/getcrumb", timeout=10)
        if crumb_r.status_code == 200 and crumb_r.text and crumb_r.text != "":
            logger.info(f"Got crumb: {crumb_r.text[:8]}...")
            return crumb_r.text.strip()
    except Exception as e:
        logger.warning(f"Crumb fetch failed: {e}")
    return None


def get_session_and_crumb():
    global _session, _crumb, _last_refresh
    with _lock:
        now = time.time()
        if _session is None or (now - _last_refresh) > _CRUMB_TTL:
            logger.info("Refreshing Yahoo Finance session + crumb...")
            s = _build_session()
            crumb = _refresh_crumb(s)
            _session = s
            _crumb = crumb
            _last_refresh = now
    return _session, _crumb


def get(url: str, params: dict = None, retries: int = 2) -> requests.Response:
    """Authenticated GET with retry logic."""
    session, crumb = get_session_and_crumb()
    p = dict(params or {})
    if crumb:
        p["crumb"] = crumb
    for attempt in range(retries + 1):
        try:
            r = session.get(url, params=p, timeout=15)
            if r.status_code == 401 or r.status_code == 403:
                # Force session refresh
                global _last_refresh
                _last_refresh = 0
                session, crumb = get_session_and_crumb()
                if crumb:
                    p["crumb"] = crumb
                continue
            if r.status_code == 429:
                wait = 2 ** attempt
                logger.warning(f"Rate limited, waiting {wait}s...")
                time.sleep(wait)
                continue
            return r
        except requests.Timeout:
            logger.warning(f"Timeout on attempt {attempt + 1} for {url}")
            if attempt < retries:
                time.sleep(1)
    raise Exception(f"Failed to fetch {url} after {retries + 1} attempts")
