import asyncio
from concurrent.futures import ThreadPoolExecutor
from typing import Optional
from cryptography.fernet import Fernet
import json
import os
import logging
from config import settings

logger = logging.getLogger(__name__)
_executor = ThreadPoolExecutor(max_workers=2)

_TOKEN_FILE = os.path.join(os.path.dirname(__file__), "../data/rh_token.enc")
_KEY_FILE = os.path.join(os.path.dirname(__file__), "../data/rh_key.key")

_rh_client = None


def _get_or_create_key() -> bytes:
    os.makedirs(os.path.dirname(_KEY_FILE), exist_ok=True)
    if os.path.exists(_KEY_FILE):
        with open(_KEY_FILE, "rb") as f:
            return f.read()
    key = Fernet.generate_key()
    with open(_KEY_FILE, "wb") as f:
        f.write(key)
    return key


def _encrypt_credentials(username: str, password: str) -> None:
    key = _get_or_create_key()
    fernet = Fernet(key)
    data = json.dumps({"username": username, "password": password}).encode()
    encrypted = fernet.encrypt(data)
    os.makedirs(os.path.dirname(_TOKEN_FILE), exist_ok=True)
    with open(_TOKEN_FILE, "wb") as f:
        f.write(encrypted)


def _decrypt_credentials() -> Optional[dict]:
    if not os.path.exists(_TOKEN_FILE) or not os.path.exists(_KEY_FILE):
        return None
    try:
        key = _get_or_create_key()
        fernet = Fernet(key)
        with open(_TOKEN_FILE, "rb") as f:
            encrypted = f.read()
        data = fernet.decrypt(encrypted)
        return json.loads(data.decode())
    except Exception as e:
        logger.error(f"Decrypt error: {e}")
        return None


def _login_sync(username: str, password: str, mfa_code: Optional[str] = None) -> dict:
    try:
        import robin_stocks.robinhood as rh
        global _rh_client
        kwargs = {}
        if mfa_code:
            kwargs["mfa_code"] = mfa_code
        result = rh.login(username, password, **kwargs)
        if result:
            _rh_client = rh
            _encrypt_credentials(username, password)
            return {"success": True, "message": "Logged in successfully"}
        return {"success": False, "message": "Login failed"}
    except Exception as e:
        logger.error(f"Robinhood login error: {e}")
        return {"success": False, "message": str(e)}


def _get_account_info_sync() -> dict:
    try:
        import robin_stocks.robinhood as rh
        profile = rh.load_account_profile()
        portfolio = rh.load_portfolio_profile()
        positions = rh.get_open_stock_positions()

        holdings = []
        if positions:
            for pos in positions:
                try:
                    instrument_url = pos.get("instrument")
                    if not instrument_url:
                        continue
                    instrument = rh.get_instrument_by_url(instrument_url)
                    ticker = instrument.get("symbol", "?")
                    qty = float(pos.get("quantity", 0))
                    avg_price = float(pos.get("average_buy_price", 0))
                    quote = rh.get_latest_price(ticker)
                    current_price = float(quote[0]) if quote else avg_price
                    market_value = qty * current_price
                    gain_loss = (current_price - avg_price) * qty
                    gain_loss_pct = ((current_price - avg_price) / avg_price * 100) if avg_price else 0
                    holdings.append({
                        "ticker": ticker,
                        "quantity": qty,
                        "avg_price": avg_price,
                        "current_price": current_price,
                        "market_value": round(market_value, 2),
                        "gain_loss": round(gain_loss, 2),
                        "gain_loss_pct": round(gain_loss_pct, 2),
                    })
                except Exception as e:
                    logger.warning(f"Position parse error: {e}")

        equity = float(portfolio.get("equity", 0)) if portfolio else 0
        prev_equity = float(portfolio.get("adjusted_equity_previous_close", equity)) if portfolio else equity
        today_pnl = equity - prev_equity

        return {
            "connected": True,
            "equity": round(equity, 2),
            "today_pnl": round(today_pnl, 2),
            "today_pnl_pct": round((today_pnl / prev_equity * 100) if prev_equity else 0, 2),
            "buying_power": round(float(profile.get("buying_power", 0)) if profile else 0, 2),
            "holdings": holdings,
        }
    except Exception as e:
        logger.error(f"Account info error: {e}")
        return {"connected": False, "error": str(e)}


def _place_order_sync(ticker: str, quantity: float, action: str, order_type: str = "market", limit_price: Optional[float] = None) -> dict:
    try:
        import robin_stocks.robinhood as rh

        if action.upper() == "BUY":
            if order_type == "market":
                result = rh.order_buy_market(ticker, quantity)
            else:
                result = rh.order_buy_limit(ticker, quantity, limit_price)
        else:
            if order_type == "market":
                result = rh.order_sell_market(ticker, quantity)
            else:
                result = rh.order_sell_limit(ticker, quantity, limit_price)

        if result and result.get("id"):
            return {
                "success": True,
                "order_id": result["id"],
                "state": result.get("state", "pending"),
                "ticker": ticker,
                "quantity": quantity,
                "action": action,
            }
        return {"success": False, "error": "No order ID returned", "raw": result}
    except Exception as e:
        logger.error(f"Order error {ticker} {action}: {e}")
        return {"success": False, "error": str(e)}


def _cancel_order_sync(order_id: str) -> dict:
    try:
        import robin_stocks.robinhood as rh
        result = rh.cancel_stock_order(order_id)
        return {"success": True, "result": result}
    except Exception as e:
        return {"success": False, "error": str(e)}


async def login(username: str, password: str, mfa_code: Optional[str] = None) -> dict:
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(_executor, _login_sync, username, password, mfa_code)


async def get_account_info() -> dict:
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(_executor, _get_account_info_sync)


async def place_order(ticker: str, quantity: float, action: str, order_type: str = "market", limit_price: Optional[float] = None) -> dict:
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(_executor, _place_order_sync, ticker, quantity, action, order_type, limit_price)


async def cancel_order(order_id: str) -> dict:
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(_executor, _cancel_order_sync, order_id)


def is_connected() -> bool:
    try:
        import robin_stocks.robinhood as rh
        profile = rh.load_account_profile()
        return bool(profile)
    except Exception:
        return False
