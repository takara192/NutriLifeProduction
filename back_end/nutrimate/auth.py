import base64
import hashlib
import re
import secrets

import bcrypt
import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError


legacy_hasher = PasswordHasher()
cookie = "nutrimate_session"
refresh_cookie = "nutrimate_refresh"
JWT_ISSUER = "nutrimate"
JWT_AUDIENCE = "nutrimate-session"
LEGACY_TOKEN = re.compile(r"[A-Za-z0-9_-]{43}")
LOCAL_JWT_SECRET = secrets.token_bytes(32)
LONG_PASSWORD_PREFIX = "bcrypt-sha384:"


def hash_password(password):
    raw = password.encode()
    prefix = ""
    if len(raw) > 72:
        raw = base64.b64encode(hashlib.sha384(raw).digest())
        prefix = LONG_PASSWORD_PREFIX
    return prefix + bcrypt.hashpw(raw, bcrypt.gensalt()).decode("ascii")


dummy_hash = hash_password(secrets.token_urlsafe())


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def issue_token(secret, user_id, session_id, issued_at, expires_at):
    return jwt.encode({"iss": JWT_ISSUER, "aud": JWT_AUDIENCE, "sub": user_id,
                       "sid": session_id, "iat": issued_at, "exp": expires_at},
                      secret, algorithm="HS256")


def read_credentials(request):
    request.state.auth_token = None
    request.state.auth_claims = None
    scheme, _, bearer = request.headers.get("authorization", "").partition(" ")
    request.state.auth_via_bearer = scheme.lower() == "bearer"
    token = bearer if request.state.auth_via_bearer else request.cookies.get(cookie)
    if not token:
        return
    # Existing sessions still use a hashed, opaque 32-byte token.
    if not LEGACY_TOKEN.fullmatch(token):
        try:
            claims = jwt.decode(token, request.app.state.jwt_secret, algorithms=["HS256"],
                                issuer=JWT_ISSUER, audience=JWT_AUDIENCE,
                                options={"require": ["iss", "aud", "sub", "sid", "iat", "exp"]})
        except jwt.InvalidTokenError:
            return
        if not isinstance(claims["sid"], str):
            return
        request.state.auth_claims = claims
    request.state.auth_token = token


def verify(encoded, password):
    try:
        if encoded.startswith("$argon2"):
            return legacy_hasher.verify(encoded, password)
        raw = password.encode()
        if encoded.startswith(LONG_PASSWORD_PREFIX):
            raw = base64.b64encode(hashlib.sha384(raw).digest())
            encoded = encoded.removeprefix(LONG_PASSWORD_PREFIX)
        if len(raw) > 72:
            bcrypt.checkpw(b"invalid-password", dummy_hash.encode("ascii"))
            return False
        return bcrypt.checkpw(raw, encoded.encode("ascii"))
    except (InvalidHashError, VerificationError, ValueError):
        return False
