"""All API endpoints."""
import math
import os
import re
import secrets
import threading
import time
from datetime import datetime
from typing import Literal
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func
from sqlmodel import Session, desc, select

from .ath_logic import refresh_ath
from .db import get_session
from .models import AlertLog, AthTracker, Settings, Watchlist
from .price_service import get_current_price, get_prev_close, get_recent_history, get_usd_inr
from .scheduler import is_market_open, reschedule_price_check
from .whatsapp import format_alert_message, send_whatsapp

router = APIRouter(prefix="/api")


def require_write_token(x_app_token: str | None = Header(default=None)):
    """If APP_TOKEN is set in the environment, every write endpoint requires
    the matching X-App-Token header. Unset = open (local dev, default)."""
    expected = os.environ.get("APP_TOKEN", "")
    if expected and not secrets.compare_digest(x_app_token or "", expected):
        raise HTTPException(401, "Invalid or missing X-App-Token")


write_protected = [Depends(require_write_token)]


# ---------- status ----------

@router.get("/status")
def get_status(session: Session = Depends(get_session)):
    items = session.exec(select(Watchlist)).all()
    result = []
    for item in items:
        tracker = session.exec(
            select(AthTracker).where(AthTracker.ticker == item.ticker)
        ).first()
        price = get_current_price(item.ticker) if item.active else None

        if item.alert_mode == "momentum":
            prev_close = get_prev_close(item.ticker) if item.active and price else None
            daily_change = (
                round((price - prev_close) / prev_close * 100, 2)
                if price and prev_close and prev_close > 0
                else None
            )
            result.append({
                "id": item.id,
                "ticker": item.ticker,
                "display_name": item.display_name,
                "active": item.active,
                "alert_mode": "momentum",
                "current_price": price,
                "daily_change_pct": daily_change,
                # The reference the move is measured from, so the UI can state both
                # alert prices exactly instead of deriving them from a rounded percent.
                "prev_close": prev_close,
                "threshold_pct": item.threshold_pct,
                "invest_amount": item.invest_amount,
                "broker_url": item.broker_url,
                # dip-specific fields absent
                "ath_price": None,
                "ath_date": None,
                "drop_pct": None,
                "last_alerted_level": 0,
                "next_alert_level": None,
            })
        else:
            ath = tracker.ath_price if tracker else None
            drop_pct = None
            next_level = None
            if price is not None and ath:
                drop_pct = round((ath - price) / ath * 100, 2)
                last = tracker.last_alerted_level if tracker else 0
                crossed = math.floor(drop_pct / item.threshold_pct) if drop_pct > 0 else 0
                next_level = (max(last, crossed) + 1) * item.threshold_pct
            result.append({
                "id": item.id,
                "ticker": item.ticker,
                "display_name": item.display_name,
                "active": item.active,
                "alert_mode": "dip",
                "current_price": price,
                "daily_change_pct": None,
                "ath_price": ath,
                "ath_date": tracker.ath_date.isoformat() if tracker and tracker.ath_date else None,
                "drop_pct": drop_pct,
                "last_alerted_level": tracker.last_alerted_level if tracker else 0,
                "next_alert_level": next_level,
                "threshold_pct": item.threshold_pct,
                "invest_amount": item.invest_amount,
                "broker_url": item.broker_url,
            })
    # Display-only USD->INR spot, always supplied. Deliberately unconditional:
    # *which* assets get shown in rupees is a presentation decision owned solely
    # by `isMetal()` in frontend/src/lib.js. An earlier version guarded this with
    # a `needs_fx` ticker check that duplicated that rule in a second language,
    # so adding a US stock later would have needed both edited in step. The
    # backend now just states a fact and lets the UI decide what to do with it.
    #
    # The cost of dropping the guard is one Yahoo read per 15 minutes (the TTL in
    # get_usd_inr) even for an all-Indian watchlist — negligible beside the
    # per-asset price reads this same handler already performs on every request.
    # Null when unavailable, in which case the UI falls back to each asset's own
    # quote currency rather than guessing a rate.
    return {
        "market_open": is_market_open(),
        "usd_inr": get_usd_inr(),
        "items": result,
    }


TICKER_RE = re.compile(r"^[A-Z0-9.^=-]{1,24}$")


def normalize_ticker(value: str) -> str:
    value = value.strip().upper()
    if not TICKER_RE.fullmatch(value):
        raise ValueError("Ticker must be a Yahoo-style symbol using letters, digits, ., ^, =, or -")
    return value


@router.get("/history/{ticker:path}")
def get_history(
    ticker: str,
    days: int = Query(30, ge=1, le=365),
    session: Session = Depends(get_session),
):
    try:
        ticker = normalize_ticker(ticker)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    tracked = session.exec(select(Watchlist.id).where(Watchlist.ticker == ticker)).first()
    if tracked is None:
        raise HTTPException(404, "Ticker is not in the watchlist")
    return get_recent_history(ticker, days)


# ---------- watchlist ----------


class WatchlistIn(BaseModel):
    ticker: str = Field(min_length=1, max_length=24)
    display_name: str = Field(min_length=1, max_length=80)
    threshold_pct: float = Field(1.0, gt=0, le=50)
    invest_amount: int = Field(100000, ge=0, le=1_000_000_000)
    broker_url: str = Field("", max_length=300)
    active: bool = True
    alert_mode: Literal["dip", "momentum"] = "dip"

    @field_validator("ticker")
    @classmethod
    def validate_ticker(cls, value: str) -> str:
        return normalize_ticker(value)

    @field_validator("display_name", "broker_url")
    @classmethod
    def trim_string(cls, value: str) -> str:
        return value.strip()

    @field_validator("display_name")
    @classmethod
    def validate_display_name(cls, value: str) -> str:
        if any(ord(char) < 32 for char in value):
            raise ValueError("Display name cannot contain control characters")
        return value

    @field_validator("broker_url")
    @classmethod
    def validate_broker_url(cls, value: str) -> str:
        if not value:
            return value
        parsed = urlparse(value)
        if (
            parsed.scheme != "https"
            or not parsed.hostname
            or parsed.username is not None
            or parsed.password is not None
        ):
            raise ValueError("Broker URL must be blank or an https:// URL")
        return value


@router.get("/watchlist")
def list_watchlist(session: Session = Depends(get_session)):
    return session.exec(select(Watchlist)).all()


@router.post("/watchlist", status_code=201, dependencies=write_protected)
def add_watchlist(body: WatchlistIn, session: Session = Depends(get_session)):
    existing = session.exec(select(Watchlist).where(Watchlist.ticker == body.ticker)).first()
    if existing:
        raise HTTPException(409, f"{body.ticker} is already tracked")
    item = Watchlist(**body.model_dump())
    session.add(item)
    session.commit()
    session.refresh(item)
    # Momentum mode never uses ATH history.
    if item.alert_mode == "dip":
        refresh_ath(session, item.ticker)
    return item


@router.put("/watchlist/{item_id}", dependencies=write_protected)
def update_watchlist(item_id: int, body: WatchlistIn, session: Session = Depends(get_session)):
    item = session.get(Watchlist, item_id)
    if not item:
        raise HTTPException(404, "Watchlist item not found")
    if body.ticker != item.ticker:
        # Ticker is the key linking watchlist <-> ath_tracker; changing it would
        # orphan the tracker. Delete + re-add instead.
        raise HTTPException(400, "Ticker cannot be changed — delete this asset and add a new one")
    alert_rules_changed = (
        body.threshold_pct != item.threshold_pct or body.alert_mode != item.alert_mode
    )
    switched_to_dip = item.alert_mode != "dip" and body.alert_mode == "dip"
    for key, value in body.model_dump().items():
        setattr(item, key, value)
    if alert_rules_changed:
        tracker = session.exec(
            select(AthTracker).where(AthTracker.ticker == item.ticker)
        ).first()
        if tracker:
            # Stored level numbers are threshold-specific. Re-arm the dip state
            # whenever the threshold or alert mode changes.
            tracker.last_alerted_level = 0
            tracker.updated_at = datetime.utcnow()
    session.commit()
    session.refresh(item)
    if body.alert_mode == "dip" and (switched_to_dip or not session.exec(
        select(AthTracker.id).where(AthTracker.ticker == item.ticker)
    ).first()):
        # Mode changes from momentum need an ATH before the dashboard can show
        # dip levels; refresh immediately instead of waiting for a scheduler tick.
        refresh_ath(session, item.ticker)
    return item


@router.delete("/watchlist/{item_id}", status_code=204, dependencies=write_protected)
def delete_watchlist(item_id: int, session: Session = Depends(get_session)):
    item = session.get(Watchlist, item_id)
    if not item:
        raise HTTPException(404, "Watchlist item not found")
    tracker = session.exec(select(AthTracker).where(AthTracker.ticker == item.ticker)).first()
    if tracker:
        session.delete(tracker)
    session.delete(item)
    session.commit()


# ---------- alerts ----------

@router.get("/alerts")
def list_alerts(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    session: Session = Depends(get_session),
):
    offset = (page - 1) * page_size
    alerts = session.exec(
        select(AlertLog).order_by(desc(AlertLog.alerted_at)).offset(offset).limit(page_size)
    ).all()
    total = session.exec(select(func.count()).select_from(AlertLog)).one()
    return {"alerts": alerts, "total": total, "page": page, "page_size": page_size}


# ---------- settings ----------

class SettingsIn(BaseModel):
    # Blank phone/apikey mean "keep the stored value" — the UI never sees the
    # real secrets, so it can't echo them back.
    whatsapp_phone: str = Field("", max_length=32)
    callmebot_apikey: str = Field("", max_length=128)
    check_interval_min: int = Field(5, ge=1, le=60)
    clear_credentials: bool = False

    @field_validator("whatsapp_phone", "callmebot_apikey")
    @classmethod
    def trim_secret(cls, value: str) -> str:
        return value.strip()

    @field_validator("whatsapp_phone")
    @classmethod
    def validate_phone(cls, value: str) -> str:
        if value and not re.fullmatch(r"\+?[0-9]{8,20}", value):
            raise ValueError("WhatsApp phone must contain 8-20 digits with an optional leading +")
        return value

    @field_validator("callmebot_apikey")
    @classmethod
    def validate_apikey(cls, value: str) -> str:
        if any(char.isspace() or ord(char) < 32 for char in value):
            raise ValueError("CallMeBot API key cannot contain whitespace or control characters")
        return value


def _mask_phone(phone: str) -> str:
    if not phone:
        return ""
    if len(phone) < 8:
        return "••••"
    return f"{phone[:3]}••••{phone[-4:]}"


def _redacted(settings: Settings) -> dict:
    """Public shape of the settings row — never includes raw credentials."""
    return {
        "whatsapp_phone_masked": _mask_phone(settings.whatsapp_phone),
        "apikey_set": bool(settings.callmebot_apikey),
        "check_interval_min": settings.check_interval_min,
        # Lets the UI know whether writes need an X-App-Token header
        "write_protected": bool(os.environ.get("APP_TOKEN")),
    }


@router.get("/settings")
def get_settings(session: Session = Depends(get_session)):
    settings = session.exec(select(Settings)).first()
    if not settings:
        settings = Settings()
        session.add(settings)
        session.commit()
        session.refresh(settings)
    return _redacted(settings)


@router.put("/settings", dependencies=write_protected)
def update_settings(body: SettingsIn, session: Session = Depends(get_session)):
    settings = session.exec(select(Settings)).first()
    if not settings:
        settings = Settings()
        session.add(settings)
    old_interval = settings.check_interval_min
    if body.clear_credentials:
        settings.whatsapp_phone = ""
        settings.callmebot_apikey = ""
    else:
        if body.whatsapp_phone.strip():
            settings.whatsapp_phone = body.whatsapp_phone.strip()
        if body.callmebot_apikey.strip():
            settings.callmebot_apikey = body.callmebot_apikey.strip()
    settings.check_interval_min = body.check_interval_min
    session.commit()
    session.refresh(settings)
    if body.check_interval_min != old_interval:
        reschedule_price_check(body.check_interval_min)
    return _redacted(settings)


# ---------- test alert ----------

TEST_ALERT_COOLDOWN_SECONDS = 60
_last_test_alert_at: float | None = None
_test_alert_lock = threading.Lock()


@router.post("/test-alert", dependencies=write_protected)
def test_alert(session: Session = Depends(get_session)):
    global _last_test_alert_at
    settings = session.exec(select(Settings)).first()
    if not settings or not settings.whatsapp_phone or not settings.callmebot_apikey:
        raise HTTPException(400, "WhatsApp phone and API key must be configured first")

    with _test_alert_lock:
        now = time.monotonic()
        if _last_test_alert_at is not None:
            elapsed = now - _last_test_alert_at
            if elapsed < TEST_ALERT_COOLDOWN_SECONDS:
                raise HTTPException(
                    429, f"Please wait {int(TEST_ALERT_COOLDOWN_SECONDS - elapsed)}s before testing again"
                )
        # Rate-limit attempts, not only successful deliveries. Otherwise a bad
        # key or upstream outage allows repeated external requests.
        _last_test_alert_at = now

    message = format_alert_message(
        display_name="Test Asset",
        level_pct=1.0,
        current_price=25740.0,
        ath_price=26000.0,
        drop_pct=1.0,
        invest_amount=100000,
        broker_url="https://groww.in/etfs/sbietf-nifty",
    )
    message = "✅ TEST ALERT ✅\n" + message
    sent = send_whatsapp(settings.whatsapp_phone, settings.callmebot_apikey, message)
    if not sent:
        raise HTTPException(502, "CallMeBot request failed — check phone/apikey")
    return {"sent": True, "sent_at": datetime.utcnow().isoformat()}
