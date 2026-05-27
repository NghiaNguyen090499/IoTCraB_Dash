"""
@nhom      : cuaLot-system / Sensor Service
@chucnang  : Web Push sender — gửi cảnh báo browser push bằng VAPID
@lienquan  : services/sensor/main.py, services/sensor/mqtt_handler.py, services/sensor/db.py
@alias     : webpush, push, notification, vapid
"""

import asyncio
import json
import os
from dataclasses import dataclass

from db import (
    get_push_subscriptions_for_roles,
    get_push_subscriptions_for_user,
    mark_push_subscription_result,
)

try:
    from pywebpush import webpush
except ImportError:  # pragma: no cover - dependency is installed in Docker image
    webpush = None


VAPID_PUBLIC_KEY = os.getenv("VAPID_PUBLIC_KEY", "").strip()
VAPID_PRIVATE_KEY = os.getenv("VAPID_PRIVATE_KEY", "").strip()
VAPID_PRIVATE_KEY_FILE = os.getenv("VAPID_PRIVATE_KEY_FILE", "").strip()
VAPID_SUBJECT = os.getenv("VAPID_SUBJECT", "mailto:admin@example.com").strip()
PUSH_TTL_SECONDS = int(os.getenv("PUSH_TTL_SECONDS", "900"))


@dataclass
class PushSendSummary:
    attempted: int
    sent: int
    failed: int
    disabled: int
    configured: bool


def is_web_push_configured() -> bool:
    return bool(VAPID_PUBLIC_KEY and (VAPID_PRIVATE_KEY or VAPID_PRIVATE_KEY_FILE) and webpush)


def get_vapid_public_key() -> str:
    return VAPID_PUBLIC_KEY


def _private_key_value() -> str:
    if VAPID_PRIVATE_KEY_FILE:
        return VAPID_PRIVATE_KEY_FILE
    return VAPID_PRIVATE_KEY


def build_alert_payload(
    alert_type: str,
    device_id: str,
    title: str,
    body: str,
    severity: str = "warning",
    url: str = "/alerts",
) -> dict:
    return {
        "type": alert_type,
        "severity": severity,
        "title": title,
        "body": body,
        "tag": f"{device_id}:{alert_type}",
        "url": url,
        "icon": "/icons/icon.svg",
        "badge": "/icons/icon.svg",
        "requireInteraction": severity in {"critical", "warning"},
        "data": {
            "device_id": device_id,
            "type": alert_type,
            "severity": severity,
        },
    }


async def send_push_to_user(user_id: str, payload: dict) -> PushSendSummary:
    subscriptions = await get_push_subscriptions_for_user(user_id)
    return await _send_to_subscriptions(subscriptions, payload)


async def send_alert_to_roles(payload: dict, roles: list[str]) -> PushSendSummary:
    subscriptions = await get_push_subscriptions_for_roles(roles)
    return await _send_to_subscriptions(subscriptions, payload)


async def _send_to_subscriptions(subscriptions: list[dict], payload: dict) -> PushSendSummary:
    if not subscriptions:
        return PushSendSummary(attempted=0, sent=0, failed=0, disabled=0, configured=is_web_push_configured())

    if not is_web_push_configured():
        return PushSendSummary(
            attempted=len(subscriptions),
            sent=0,
            failed=len(subscriptions),
            disabled=0,
            configured=False,
        )

    results = await asyncio.gather(
        *[_send_one(subscription, payload) for subscription in subscriptions],
        return_exceptions=False,
    )

    sent = sum(1 for item in results if item["success"])
    disabled = sum(1 for item in results if item["disabled"])
    return PushSendSummary(
        attempted=len(subscriptions),
        sent=sent,
        failed=len(subscriptions) - sent,
        disabled=disabled,
        configured=True,
    )


async def _send_one(subscription: dict, payload: dict) -> dict:
    subscription_info = {
        "endpoint": subscription["endpoint"],
        "keys": {
            "p256dh": subscription["p256dh"],
            "auth": subscription["auth"],
        },
    }
    payload_data = json.dumps(payload, ensure_ascii=False)

    try:
        await asyncio.to_thread(
            webpush,
            subscription_info=subscription_info,
            data=payload_data,
            vapid_private_key=_private_key_value(),
            vapid_claims={"sub": VAPID_SUBJECT},
            ttl=PUSH_TTL_SECONDS,
        )
        await mark_push_subscription_result(subscription["endpoint"], success=True)
        return {"success": True, "disabled": False}
    except Exception as exc:
        status_code = _status_code_from_exception(exc)
        deactivate = status_code in {404, 410}
        await mark_push_subscription_result(
            subscription["endpoint"],
            success=False,
            error=str(exc),
            deactivate=deactivate,
        )
        return {"success": False, "disabled": deactivate}


def _status_code_from_exception(exc: Exception) -> int | None:
    response = getattr(exc, "response", None)
    return getattr(response, "status_code", None)
