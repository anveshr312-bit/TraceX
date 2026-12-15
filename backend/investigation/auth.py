import hashlib
import hmac
import os
import secrets
import time
from urllib.parse import urlsplit
from fastapi import HTTPException, Request, Depends
from backend.investigation.store import Session, User, LoginSession, Case

DEV_CSRF = secrets.token_urlsafe(32)
LOOPBACK = {'127.0.0.1', '::1', 'localhost'}

def development_access(request):
    if os.getenv('TRACEX_DEV_AUTH_BYPASS', '').lower() != 'true':
        return False
    # Check the peer and host; never trust forwarded headers to enable a bypass.
    origin = request.headers.get('origin')
    return (request.client is not None and request.client.host in LOOPBACK
            and request.url.hostname in LOOPBACK
            and (not origin or urlsplit(origin).hostname in LOOPBACK))

def password_hash(password, salt=None):
    salt = salt or secrets.token_hex(16)
    return salt + ':' + hashlib.pbkdf2_hmac('sha256', password.encode(), bytes.fromhex(salt), 600000).hex()

def verify_password(password, saved):
    return hmac.compare_digest(password_hash(password, saved.split(':')[0]), saved)

def token_digest(token):
    return hashlib.sha256(token.encode()).hexdigest()

def identify(token):
    if not token:
        raise HTTPException(401, 'Authentication required')
    with Session() as db:
        session = db.get(LoginSession, token_digest(token))
        user = db.get(User, session.username) if session and session.expires > time.time() else None
        if not user or user.disabled:
            raise HTTPException(401, 'Session expired or invalid')
        return user

def current_user(request: Request):
    if development_access(request):
        return User(username='local-developer', role='ADMIN', disabled=0)
    return identify(request.cookies.get('tracex_session'))

def permitted(db, case_id, user):
    case = db.get(Case, case_id)
    if not case or (case.owner != user.username and user.role not in ('ADMIN', 'SUPERVISOR')):
        raise HTTPException(404, 'Case not found')
    return case
