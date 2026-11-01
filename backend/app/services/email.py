"""Transactional email (password reset + email verification).

Without SMTP, sending is a no-op returning a generic success (no user
enumeration) and printing nothing, unless ALLOW_DEV_EMAIL_PRINT is
explicitly enabled — on a shared host, logs are not private, so reset
and verification links must never be printed by default.
"""
import smtplib
from email.mime.text import MIMEText

from ..core.config import (
    SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_FROM,
    FRONTEND_BASE_URL, ALLOW_DEV_EMAIL_PRINT,
)


def is_configured() -> bool:
    return bool(SMTP_HOST and SMTP_USER and SMTP_PASSWORD)


def _send(to_email: str, subject: str, body: str, link: str, kind: str) -> None:
    if not is_configured():
        if ALLOW_DEV_EMAIL_PRINT:
            print(f"\n==================== {kind} (dev print enabled) ====================\n"
                  f"To: {to_email}\nLink: {link}\n"
                  "====================================================================\n")
        return
    msg = MIMEText(body)
    msg["Subject"] = subject
    msg["From"] = SMTP_FROM
    msg["To"] = to_email
    with smtplib.SMTP(SMTP_HOST, SMTP_PORT) as server:
        server.starttls()
        server.login(SMTP_USER, SMTP_PASSWORD)
        server.sendmail(SMTP_FROM, [to_email], msg.as_string())


def send_password_reset_email(to_email: str, token: str) -> None:
    link = f"{FRONTEND_BASE_URL}/reset-password?token={token}"
    _send(to_email, "Reset your AI Project Evaluator password",
          f"Someone requested a password reset for this account.\n\n"
          f"Reset your password here (valid 30 minutes):\n{link}\n\n"
          f"If you didn't request this, you can safely ignore this email.",
          link, "PASSWORD RESET")


def send_verification_email(to_email: str, token: str) -> None:
    link = f"{FRONTEND_BASE_URL}/login?verify={token}"
    _send(to_email, "Verify your AI Project Evaluator email",
          f"Welcome! Confirm this is your institutional email by opening:\n{link}\n\n"
          f"The link is valid for 24 hours. If you didn't create this account, ignore this email.",
          link, "EMAIL VERIFICATION")
