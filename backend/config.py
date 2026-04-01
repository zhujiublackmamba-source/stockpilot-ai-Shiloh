from pydantic_settings import BaseSettings
from typing import Optional
import os


class Settings(BaseSettings):
    # API Keys
    anthropic_api_key: str = ""
    alpha_vantage_api_key: str = ""
    news_api_key: str = ""
    youtube_api_key: str = ""
    google_api_key: str = ""
    google_cx: str = ""  # Custom Search Engine ID
    reddit_client_id: str = ""
    reddit_client_secret: str = ""
    reddit_user_agent: str = "StockPilot/1.0"

    # Additional AI providers
    groq_api_key: str = ""
    gemini_api_key: str = ""
    finnhub_api_key: str = ""

    # New data sources
    fred_api_key: str = ""
    fmp_api_key: str = ""
    twelve_data_api_key: str = ""

    # Robinhood
    robinhood_username: str = ""
    robinhood_password: str = ""

    # App
    secret_key: str = "stockpilot-secret-key-change-in-production"
    database_url: str = "sqlite+aiosqlite:///./stockpilot.db"
    refresh_interval: int = 60  # seconds

    # Trading defaults
    default_confidence_threshold: float = 75.0
    default_max_position_size: float = 1000.0
    default_stop_loss_pct: float = 5.0
    default_risk_level: str = "balanced"  # conservative/balanced/aggressive

    class Config:
        env_file = ".env"
        extra = "allow"
        env_ignore_empty = True  # Don't let empty shell vars (e.g. from Claude Desktop) override .env


settings = Settings()

AUTO_UPDATE_WATCHLIST = True  # Scanner top20 replaces non-manual watchlist entries

DEFAULT_WATCHLIST = [
    "AAPL", "MSFT", "NVDA", "TSLA", "AMZN",
    "GOOGL", "META", "AMD", "PLTR", "SOFI",
    "RIVN", "NIO", "COIN", "MSTR", "SPY",
    "QQQ", "SOXL", "TQQQ", "IONQ", "RKLB"
]
