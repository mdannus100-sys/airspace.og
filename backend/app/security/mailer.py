"""Outbound e-mail abstraction.

The demo has no mail provider. In development the reset link is written to the server log; in tests
messages are captured in ``OUTBOX``. Production must plug in a real provider before enabling resets.
Reset links carry the token in the URL *fragment* so it is never sent to servers or leaked via Referer.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass

logger = logging.getLogger("airspace.mail")


@dataclass
class Message:
    to: str
    subject: str
    body: str
    token: str | None = None


OUTBOX: list[Message] = []


def send_password_reset(environment: str, to: str, token: str, frontend_origin: str) -> None:
    link = f"{frontend_origin}/account/reset-password#token={token}"
    message = Message(
        to=to,
        subject="Reset your airspace.og demo password",
        body=f"Use this link within 15 minutes to choose a new password: {link}",
        token=token,
    )
    if environment == "test":
        OUTBOX.append(message)
    elif environment == "development":
        logger.warning("DEV MAIL (not sent) to=%s subject=%s link=%s", to, message.subject, link)
    else:
        logger.error("No mail provider configured; password reset e-mail suppressed")
