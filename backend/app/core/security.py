"""Password hashing, JWT, and Google OAuth/OIDC helpers.

Google verification uses Google's JWKS via python-jose (already required
for our own JWTs), so no extra Google SDK dependency is needed.
"""
import datetime
import secrets
from urllib.parse import urlencode

import httpx
from jose import JWTError, jwt
from passlib.context import CryptContext

from .config import (
    SECRET_KEY, ALGORITHM, ACCESS_TOKEN_EXPIRE_MINUTES,
    GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI,
)

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")


def hash_password(password: str) -> str:
    return pwd_context.hash(password)


def verify_password(plain: str, hashed) -> bool:
    if not hashed:
        return False  # Google-only accounts have no password
    return pwd_context.verify(plain, hashed)


def create_access_token(data: dict, expires_minutes: int = ACCESS_TOKEN_EXPIRE_MINUTES) -> str:
    to_encode = data.copy()
    to_encode.update({"exp": datetime.datetime.utcnow() + datetime.timedelta(minutes=expires_minutes)})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)


def decode_token(token: str) -> dict:
    return jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])


class GoogleNotConfigured(Exception):
    pass


class GoogleAuthError(Exception):
    pass


def google_configured() -> bool:
    return bool(GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET)


def build_google_authorization_url(next_url: str = "/") -> str:
    if not google_configured():
        raise GoogleNotConfigured("Google OAuth is not configured on this backend.")
    state = jwt.encode(
        {
            "next": next_url,
            "nonce": secrets.token_urlsafe(16),
            "exp": datetime.datetime.utcnow() + datetime.timedelta(minutes=10),
        },
        SECRET_KEY,
        algorithm=ALGORITHM,
    )
    params = urlencode({
        "client_id": GOOGLE_CLIENT_ID,
        "redirect_uri": GOOGLE_REDIRECT_URI,
        "response_type": "code",
        "scope": "openid email profile",
        "access_type": "offline",
        "prompt": "select_account",
        "state": state,
    })
    return f"https://accounts.google.com/o/oauth2/v2/auth?{params}"


def verify_google_state(state: str) -> str:
    try:
        payload = jwt.decode(state, SECRET_KEY, algorithms=[ALGORITHM])
        return payload.get("next", "/")
    except JWTError:
        raise GoogleAuthError("Invalid or expired OAuth state.")


def exchange_google_code(code: str) -> dict:
    """Exchanges the code and verifies the ID token. Returns verified claims."""
    if not google_configured():
        raise GoogleNotConfigured("Google OAuth is not configured on this backend.")
    try:
        resp = httpx.post(
            "https://oauth2.googleapis.com/token",
            data={
                "code": code,
                "client_id": GOOGLE_CLIENT_ID,
                "client_secret": GOOGLE_CLIENT_SECRET,
                "redirect_uri": GOOGLE_REDIRECT_URI,
                "grant_type": "authorization_code",
            },
            timeout=15,
        )
        resp.raise_for_status()
        id_token = resp.json().get("id_token")
        if not id_token:
            raise GoogleAuthError("Google did not return an ID token.")
    except GoogleAuthError:
        raise
    except Exception as e:
        raise GoogleAuthError(f"Google token exchange failed: {e}")

    try:
        jwks = httpx.get("https://www.googleapis.com/oauth2/v3/certs", timeout=15).json()
        header = jwt.get_unverified_header(id_token)
        key = next((k for k in jwks.get("keys", []) if k.get("kid") == header.get("kid")), None)
        if key is None:
            raise GoogleAuthError("Google signing key not found.")
        claims = jwt.decode(
            id_token, key, algorithms=["RS256"],
            audience=GOOGLE_CLIENT_ID, options={"verify_at_hash": False},
        )
    except GoogleAuthError:
        raise
    except Exception as e:
        raise GoogleAuthError(f"Google ID token verification failed: {e}")

    if claims.get("iss") not in ("https://accounts.google.com", "accounts.google.com"):
        raise GoogleAuthError("Unexpected ID token issuer.")
    if not claims.get("email_verified"):
        raise GoogleAuthError("Google account email is not verified.")
    if not claims.get("email"):
        raise GoogleAuthError("Google ID token has no email claim.")
    return claims
