"""Sign in with GitHub. Who is signed in lives in a cookie that the server signs, so nobody can fake it.

The cookie looks exactly like the one of the Next.js app ("login.expires.signature", signed with AUTH_SECRET). Cookies
on localhost do not care about the port, so signing in on one app signs you in on the other as well.
"""

import base64
import hashlib
import hmac
import os
import secrets
import time

from captains import setting

SESSION = "session"  # the cookie that says who is signed in
STATE = "oauth_state"  # a random value that protects the way back from GitHub
DAYS = 30


def is_allowed(login: str) -> bool:
    """ALLOWED_USERS: GitHub names, separated by commas. "*" lets in everyone with a GitHub account."""
    allowed = [name.strip().lower() for name in setting("ALLOWED_USERS").split(",")]
    return "*" in allowed or login.lower() in allowed


def sign(value: str) -> str:
    digest = hmac.new(setting("AUTH_SECRET").encode(), value.encode(), hashlib.sha256).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode()


def random_state() -> str:
    return secrets.token_urlsafe(16)


def session_cookie(login: str) -> str:
    value = f"{login}.{int(time.time() * 1000) + DAYS * 24 * 60 * 60 * 1000}"
    return f"{value}.{sign(value)}"


def signed_in_user(cookie: str | None) -> str | None:
    """The GitHub name in the cookie, or None. Someone removed from ALLOWED_USERS is out at once."""
    if os.environ.get("AUTH_DISABLED") == "true":
        return os.environ.get("LOCAL_USER") or "local"  # local development only
    if not cookie or cookie.count(".") < 2:
        return None
    login, expires, signature = cookie.rsplit(".", 2)
    if not hmac.compare_digest(sign(f"{login}.{expires}"), signature):
        return None
    if not expires.isdigit() or int(expires) < time.time() * 1000 or not is_allowed(login):
        return None
    return login
