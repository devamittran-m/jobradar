"""In-app notifications, with optional e-mail delivery (SMTP) when configured."""
from __future__ import annotations

import logging
import smtplib
from email.message import EmailMessage

from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Notification

log = logging.getLogger("jobradar.notifications")


def notify(db: Session, kind: str, title: str, body: str | None = None, link: str | None = None) -> Notification:
    n = Notification(kind=kind, title=title[:255], body=body, link=link)
    db.add(n)
    settings = get_settings()
    if settings.email_enabled:
        try:
            send_email(f"Job Radar: {title}", f"{body or ''}\n\n{link or ''}")
            n.emailed = True
        except Exception:  # noqa: BLE001 - e-mail is optional, never break the caller
            log.warning("e-mail notification failed", exc_info=True)
    return n


def send_email(subject: str, text: str) -> None:
    s = get_settings()
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = s.smtp_from
    msg["To"] = s.notify_email_to
    msg.set_content(text)
    with smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=20) as smtp:
        smtp.starttls()
        if s.smtp_username and s.smtp_password:
            smtp.login(s.smtp_username, s.smtp_password)
        smtp.send_message(msg)
