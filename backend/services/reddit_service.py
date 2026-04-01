import asyncio
from concurrent.futures import ThreadPoolExecutor
from typing import Optional
from config import settings
import logging

logger = logging.getLogger(__name__)
_executor = ThreadPoolExecutor(max_workers=2)

SUBREDDITS = ["stocks", "wallstreetbets", "investing"]


def _fetch_reddit_sync(ticker: str) -> dict:
    try:
        import praw
        if not settings.reddit_client_id or not settings.reddit_client_secret:
            return _mock_reddit(ticker)

        reddit = praw.Reddit(
            client_id=settings.reddit_client_id,
            client_secret=settings.reddit_client_secret,
            user_agent=settings.reddit_user_agent,
        )

        posts = []
        sentiment_scores = []

        for sub_name in SUBREDDITS:
            try:
                subreddit = reddit.subreddit(sub_name)
                for post in subreddit.search(ticker, limit=5, time_filter="week", sort="hot"):
                    sentiment = _analyze_post_sentiment(post.title + " " + (post.selftext[:200] if post.selftext else ""))
                    sentiment_scores.append(sentiment["score"])
                    posts.append({
                        "title": post.title,
                        "subreddit": sub_name,
                        "score": post.score,
                        "num_comments": post.num_comments,
                        "url": f"https://reddit.com{post.permalink}",
                        "created_utc": post.created_utc,
                        "sentiment": sentiment["label"],
                    })
            except Exception as e:
                logger.warning(f"Reddit subreddit {sub_name} error: {e}")

        # Sort by score
        posts.sort(key=lambda x: x["score"], reverse=True)

        avg_sentiment = sum(sentiment_scores) / len(sentiment_scores) if sentiment_scores else 0
        overall_label = "bullish" if avg_sentiment > 0.2 else ("bearish" if avg_sentiment < -0.2 else "neutral")

        return {
            "ticker": ticker,
            "posts": posts[:8],
            "overall_sentiment": overall_label,
            "sentiment_score": round(avg_sentiment, 3),
            "total_mentions": len(posts),
            "subreddits_checked": SUBREDDITS,
        }
    except Exception as e:
        logger.error(f"Reddit error for {ticker}: {e}")
        return _mock_reddit(ticker)


def _analyze_post_sentiment(text: str) -> dict:
    text_lower = text.lower()
    bullish = ["moon", "buy", "bullish", "calls", "yolo", "squeeze", "breakout", "🚀", "bull", "long", "hodl"]
    bearish = ["puts", "short", "crash", "dump", "bearish", "sell", "bear", "drop", "overvalued"]
    bull_count = sum(1 for w in bullish if w in text_lower)
    bear_count = sum(1 for w in bearish if w in text_lower)
    score = (bull_count - bear_count) / max(bull_count + bear_count, 1)
    label = "bullish" if score > 0 else ("bearish" if score < 0 else "neutral")
    return {"score": score, "label": label}


def _mock_reddit(ticker: str) -> dict:
    return {
        "ticker": ticker,
        "posts": [
            {
                "title": f"{ticker} looking strong at support - DD inside",
                "subreddit": "stocks",
                "score": 847,
                "num_comments": 234,
                "url": "#",
                "created_utc": 1710633600,
                "sentiment": "bullish",
            },
            {
                "title": f"Weekly Discussion: {ticker} price targets and analysis",
                "subreddit": "investing",
                "score": 412,
                "num_comments": 156,
                "url": "#",
                "created_utc": 1710547200,
                "sentiment": "neutral",
            },
        ],
        "overall_sentiment": "neutral",
        "sentiment_score": 0.1,
        "total_mentions": 2,
        "subreddits_checked": SUBREDDITS,
    }


async def fetch_reddit_sentiment(ticker: str) -> dict:
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(_executor, _fetch_reddit_sync, ticker)
