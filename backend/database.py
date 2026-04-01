from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy import Column, Integer, String, Float, DateTime, Text, Boolean, JSON
from datetime import datetime
from config import settings


engine = create_async_engine(settings.database_url, echo=False)
AsyncSessionLocal = async_sessionmaker(engine, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


# ── Core trading tables ────────────────────────────────────────────────────────

class TradeRecord(Base):
    __tablename__ = "trade_records"

    id = Column(Integer, primary_key=True, index=True)
    ticker = Column(String(10), index=True)
    action = Column(String(10))
    quantity = Column(Float)
    price = Column(Float)
    order_type = Column(String(20))
    status = Column(String(20))
    order_id = Column(String(100), nullable=True)
    is_auto = Column(Boolean, default=False)
    confidence = Column(Float, nullable=True)
    ai_signal = Column(String(50), nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    filled_at = Column(DateTime, nullable=True)


class WatchlistItem(Base):
    __tablename__ = "watchlist"

    id = Column(Integer, primary_key=True, index=True)
    ticker = Column(String(10), unique=True, index=True)
    added_at = Column(DateTime, default=datetime.utcnow)
    max_position_size = Column(Float, default=1000.0)
    is_active = Column(Boolean, default=True)
    is_manual = Column(Boolean, default=False)  # True = user-pinned, immune to scanner replacement


class AppSettings(Base):
    __tablename__ = "app_settings"

    id = Column(Integer, primary_key=True, index=True)
    key = Column(String(100), unique=True)
    value = Column(Text)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class AnalysisCache(Base):
    __tablename__ = "analysis_cache"

    id = Column(Integer, primary_key=True, index=True)
    ticker = Column(String(10), index=True)
    analysis_data = Column(JSON)
    signal = Column(String(50))
    confidence = Column(Float)
    created_at = Column(DateTime, default=datetime.utcnow)


# ── Scanner tables ─────────────────────────────────────────────────────────────

class ScannerResult(Base):
    __tablename__ = "scanner_results"

    id = Column(Integer, primary_key=True, index=True)
    ticker = Column(String(10), index=True)
    score = Column(Float)
    reasons = Column(Text)
    price = Column(Float, nullable=True)
    change_pct = Column(Float, nullable=True)
    company_name = Column(String(100), nullable=True)
    scanned_at = Column(Integer)
    rank = Column(Integer)


# ── Paper Trading tables (upgraded) ───────────────────────────────────────────

class PaperAccount(Base):
    __tablename__ = "paper_account"

    id = Column(Integer, primary_key=True)
    cash = Column(Float, default=200.0)
    total_value = Column(Float, default=200.0)
    created_at = Column(Integer)


class PaperPosition(Base):
    """Upgraded with ATR stop, trailing stop, entry factors."""
    __tablename__ = "paper_positions"

    id = Column(Integer, primary_key=True, index=True)
    ticker = Column(String(10), index=True)
    shares = Column(Float)
    avg_cost = Column(Float)
    current_price = Column(Float)
    opened_at = Column(Integer)
    # New strategy fields
    entry_score = Column(Float, nullable=True)       # seven-factor score at entry
    atr = Column(Float, nullable=True)               # ATR at entry
    atr_multiplier = Column(Float, nullable=True)    # adaptive ATR multiplier
    stop_price = Column(Float, nullable=True)        # initial ATR stop
    trailing_stop = Column(Float, nullable=True)     # moving trailing stop
    highest_price = Column(Float, nullable=True)     # peak price since entry
    entry_factors = Column(Text, nullable=True)      # JSON: per-factor scores
    partial_sold = Column(Boolean, default=False)    # whether 70% was sold in P5


class PaperTrade(Base):
    __tablename__ = "paper_trades"

    id = Column(Integer, primary_key=True, index=True)
    ticker = Column(String(10), index=True)
    action = Column(String(10))     # buy / sell / partial_sell
    shares = Column(Float)
    price = Column(Float)
    reason = Column(Text)
    timestamp = Column(Integer)
    pnl_realized = Column(Float, nullable=True)
    entry_score = Column(Float, nullable=True)


class PaperEquitySnapshot(Base):
    __tablename__ = "paper_equity_snapshots"

    id = Column(Integer, primary_key=True, index=True)
    timestamp = Column(Integer, index=True)
    total_value = Column(Float)
    is_capital_event = Column(Boolean, default=False)   # 本金调整标记
    event_note = Column(String(200), nullable=True)     # e.g. "注入 $300"


class CapitalAdjustment(Base):
    """Records every capital injection / withdrawal."""
    __tablename__ = "capital_adjustments"

    id = Column(Integer, primary_key=True, index=True)
    old_total = Column(Float)
    new_amount = Column(Float)
    delta = Column(Float)           # positive = injection, negative = withdrawal
    mode = Column(String(20))       # set / add / subtract
    reason = Column(Text, nullable=True)
    timestamp = Column(Integer)


class MarketContext(Base):
    """Market environment snapshot updated every 5 min."""
    __tablename__ = "market_context"

    id = Column(Integer, primary_key=True)
    spy_price = Column(Float, nullable=True)
    spy_sma50 = Column(Float, nullable=True)
    spy_sma200 = Column(Float, nullable=True)
    spy_1d_change = Column(Float, nullable=True)
    vix = Column(Float, nullable=True)
    market_state = Column(String(20), default="NEUTRAL")  # BULL/NEUTRAL/BEAR/PANIC
    trend_strength = Column(Float, default=50.0)          # 0-100
    updated_at = Column(Integer)


async def init_db():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    # ── SQLite ALTER TABLE migration shim ─────────────────────────────────────
    # Each ALTER is wrapped in try/except; SQLite raises if column already exists.
    _migrations = [
        # paper_equity_snapshots
        "ALTER TABLE paper_equity_snapshots ADD COLUMN is_capital_event INTEGER DEFAULT 0",
        "ALTER TABLE paper_equity_snapshots ADD COLUMN event_note TEXT",
        # paper_positions
        "ALTER TABLE paper_positions ADD COLUMN entry_score REAL",
        "ALTER TABLE paper_positions ADD COLUMN atr REAL",
        "ALTER TABLE paper_positions ADD COLUMN atr_multiplier REAL",
        "ALTER TABLE paper_positions ADD COLUMN stop_price REAL",
        "ALTER TABLE paper_positions ADD COLUMN trailing_stop REAL",
        "ALTER TABLE paper_positions ADD COLUMN highest_price REAL",
        "ALTER TABLE paper_positions ADD COLUMN entry_factors TEXT",
        "ALTER TABLE paper_positions ADD COLUMN partial_sold INTEGER DEFAULT 0",
        # paper_trades
        "ALTER TABLE paper_trades ADD COLUMN entry_score REAL",
        "ALTER TABLE paper_trades ADD COLUMN pnl_net REAL",  # after-tax PnL (76% of profit)
        # watchlist
        "ALTER TABLE watchlist ADD COLUMN is_manual INTEGER DEFAULT 0",
    ]
    async with engine.begin() as conn:
        from sqlalchemy import text
        for stmt in _migrations:
            try:
                await conn.execute(text(stmt))
            except Exception:
                pass  # column already exists — ignore

    import time as _time
    async with AsyncSessionLocal() as session:
        from sqlalchemy import select

        # Seed default watchlist
        from config import DEFAULT_WATCHLIST
        result = await session.execute(select(WatchlistItem))
        existing = {item.ticker for item in result.scalars().all()}
        for ticker in DEFAULT_WATCHLIST:
            if ticker not in existing:
                session.add(WatchlistItem(ticker=ticker))

        # Seed paper account
        pa_result = await session.execute(select(PaperAccount))
        if not pa_result.scalars().first():
            now = int(_time.time())
            session.add(PaperAccount(cash=200.0, total_value=200.0, created_at=now))
            session.add(PaperEquitySnapshot(
                timestamp=now, total_value=200.0,
                is_capital_event=True, event_note="初始资金 $200"
            ))

        # Seed market context
        mc_result = await session.execute(select(MarketContext))
        if not mc_result.scalars().first():
            session.add(MarketContext(
                market_state="NEUTRAL", trend_strength=50.0,
                updated_at=int(_time.time())
            ))

        await session.commit()


async def get_db():
    async with AsyncSessionLocal() as session:
        yield session
