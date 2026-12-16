import asyncio
import hmac
import os
import time
from contextlib import asynccontextmanager
from dotenv import load_dotenv
load_dotenv()
from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from backend.investigation.store import initialize, engine, Session, WorkerHeartbeat
from backend.investigation.api import router, csrf, public_case
from backend.investigation.auth import identify, permitted, current_user, development_access, DEV_CSRF

ORIGINS = [x.strip() for x in os.getenv('ALLOWED_ORIGINS', 'http://localhost:3000,http://127.0.0.1:3000').split(',') if x.strip()]
for _v_host in (os.getenv('VERCEL_URL', ''), os.getenv('VERCEL_PROJECT_PRODUCTION_URL', ''), os.getenv('VERCEL_BRANCH_URL', '')):
    if _v_host.strip() and f'https://{_v_host.strip()}' not in ORIGINS:
        ORIGINS.append(f'https://{_v_host.strip()}')
if '*' in ORIGINS:
    raise RuntimeError('Explicit ALLOWED_ORIGINS required')

@asynccontextmanager
async def lifespan(app):
    initialize()
    admin_user = os.getenv('TRACEX_BOOTSTRAP_ADMIN_USER', '').strip()
    admin_pass = os.getenv('TRACEX_BOOTSTRAP_ADMIN_PASSWORD', '')
    if admin_user and len(admin_pass) >= 4:
        from backend.investigation.store import User, audit
        from backend.investigation.auth import password_hash, verify_password
        with Session() as db:
            existing = db.get(User, admin_user)
            if not existing:
                db.add(User(username=admin_user, password_hash=password_hash(admin_pass), role='ADMIN', disabled=0))
                audit(db, 'system', 'bootstrap', 'user_provisioned', {'username': admin_user, 'role': 'ADMIN'})
                db.commit()
            elif not verify_password(admin_pass, existing.password_hash):
                existing.password_hash = password_hash(admin_pass)
                existing.disabled = 0
                audit(db, 'system', 'bootstrap', 'user_password_updated', {'username': admin_user})
                db.commit()
    yield

app = FastAPI(title='TraceX investigation service', version='3.2', lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=ORIGINS, allow_credentials=True,
                   allow_methods=['GET', 'POST'], allow_headers=['Content-Type', 'X-CSRF-Token'])

@app.middleware('http')
async def security(request: Request, call_next):
    try:
        length = int(request.headers.get('content-length', '0'))
    except ValueError:
        return JSONResponse({'detail': 'Invalid content length'}, status_code=400)
    if length > 20_000_000:
        return JSONResponse({'detail': 'Request exceeds size limit'}, status_code=413)
    if request.method not in ('GET', 'HEAD', 'OPTIONS'):
        origin = request.headers.get('origin')
        if origin and origin not in ORIGINS:
            return JSONResponse({'detail': 'Origin not permitted'}, status_code=403)
        if request.url.path != '/api/v1/auth/login':
            token = request.cookies.get('tracex_session', '')
            expected = DEV_CSRF if development_access(request) else csrf(token) if token else None
            if not expected or not hmac.compare_digest(request.headers.get('x-csrf-token', ''), expected):
                return JSONResponse({'detail': 'CSRF verification failed'}, status_code=403)
    response = await call_next(request)
    response.headers['Cache-Control'] = 'no-store'
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['Referrer-Policy'] = 'no-referrer'
    return response

app.include_router(router)
from backend.investigation.workflow import router as workflow_router
app.include_router(workflow_router)

@app.get('/api/health')
def health():
    try:
        with engine.connect() as connection:
            connection.execute(text('SELECT 1'))
        return {'status': 'ok', 'database': 'ready', 'version': '3.0'}
    except Exception:
        return JSONResponse({'status': 'unavailable', 'database': 'unavailable'}, status_code=503)

@app.websocket('/ws/trace/{case_id}')
async def trace_socket(ws: WebSocket, case_id: str):
    if ws.headers.get('origin') not in ORIGINS:
        await ws.close(code=4403)
        return
    try:
        user = await asyncio.to_thread(current_user, ws)
        def snapshot():
            with Session() as db:
                return public_case(permitted(db, case_id, user))
        await asyncio.to_thread(snapshot)
        await ws.accept()
        while True:
            user = await asyncio.to_thread(current_user, ws)
            data = await asyncio.to_thread(snapshot)
            await ws.send_json(data)
            if data['status'] not in ('queued', 'running'):
                await ws.close(code=1000)
                break
            await asyncio.sleep(2)
    except HTTPException:
        await ws.close(code=4401)
    except (WebSocketDisconnect, RuntimeError):
        pass

@app.get('/api/readiness')
def readiness():
    try:
        with Session() as db:
            heartbeat=db.get(WorkerHeartbeat,'worker')
            ready=heartbeat is not None and time.time()-heartbeat.updated < 240
        return JSONResponse({'status':'ready' if ready else 'unavailable','worker':'active' if ready else 'missing_or_stale'},status_code=200 if ready else 503)
    except Exception:
        return JSONResponse({'status':'unavailable','database':'unavailable'},status_code=503)
