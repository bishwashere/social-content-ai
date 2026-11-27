"""Global posting policy, mirrored by src/lib/post-processing-window.ts."""
from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

POST_PROCESSING_TIME_ZONE = ZoneInfo("America/New_York")


def post_processing_window(now=None):
    now = now or datetime.now(timezone.utc)
    # PyMongo returns naive UTC dates by default.
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    yesterday = now.astimezone(POST_PROCESSING_TIME_ZONE).date() - timedelta(days=1)
    cutoff = datetime.combine(yesterday, time.min, POST_PROCESSING_TIME_ZONE)
    return {
        "$gte": cutoff.astimezone(timezone.utc).replace(tzinfo=None),
        "$lte": now.astimezone(timezone.utc).replace(tzinfo=None),
    }


def is_post_within_processing_window(date, now=None):
    if not isinstance(date, datetime):
        return False
    if date.tzinfo is not None:
        date = date.astimezone(timezone.utc).replace(tzinfo=None)
    window = post_processing_window(now)
    return window["$gte"] <= date <= window["$lte"]
