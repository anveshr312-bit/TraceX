import time
from fastapi.testclient import TestClient
from sqlalchemy import select
from backend.investigation.application import app
from backend.investigation.store import initialize, Session, User, Case, Evidence, Export
from backend.investigation.auth import password_hash
from backend.investigation.worker import run_one

def login(client,username):
    initialize()
    with Session() as db:
        if not db.get(User,username):
            db.add(User(username=username,password_hash=password_hash('long-test-password')));db.commit()
    response=client.post('/api/v1/auth/login',json={'username':username,'password':'long-test-password'})
    assert response.status_code==200
    client.headers['X-CSRF-Token']=response.json()['csrf']

def test_case_auth_evidence_mode_and_recovery():
    with TestClient(app) as client:
        assert client.get('/api/v1/cases').status_code==401
        login(client,'alice')
        payload={'reference':'Controlled demo','mode':'DEMONSTRATION','chain':'ETH','tx_hash':'0x'+'0'*64}
        assert client.post('/api/v1/cases',json=payload,headers={'X-CSRF-Token':''}).status_code==403
        case=client.post('/api/v1/cases',json=payload).json();cid=case['id']
        # Simulate an abandoned worker claim; it must be reclaimed safely.
        with Session() as db:
            row=db.get(Case,cid);row.status='running';row.lease_until=time.time()-1;row.attempts=1;db.commit()
        assert run_one()
        result=client.get('/api/v1/cases/'+cid).json()
        assert result['mode']=='DEMONSTRATION' and result['attempts']==2
        assert result['result']['edges'][0]['mode']=='DEMONSTRATION'
        bundle=client.post(f'/api/v1/cases/{cid}/evidence/export',json={}).json()
        verify={'export_id':bundle['manifest']['export_id'],'manifest':bundle['manifest'],'files':bundle['files']}
        assert client.post(f'/api/v1/cases/{cid}/evidence/verify',json=verify).json()['valid']
        verify['files']={}
        assert not client.post(f'/api/v1/cases/{cid}/evidence/verify',json=verify).json()['valid']
        assert client.post(f'/api/v1/cases/{cid}/notice-draft',json={'label_id':'fake'}).status_code==422
        assert client.post('/api/v1/cases/nonexistent/copilot/chat',json={'message':'hi'}).status_code==404
        with TestClient(app) as other:
            login(other,'bob')
            assert other.get('/api/v1/cases/'+cid).status_code==404
            assert other.post(f'/api/v1/cases/{cid}/evidence/export',json={}).status_code==404
        assert client.post('/api/v1/trace',json={}).status_code==404

def test_unconfigured_live_case_fails_without_fixtures(monkeypatch):
    monkeypatch.delenv('BSC_RPC_URL',raising=False)
    with TestClient(app) as client:
        login(client,'charlie')
        response=client.post('/api/v1/cases',json={'reference':'No provider','chain':'BSC','tx_hash':'0x'+'1'*64})
        cid=response.json()['id'];assert run_one()
        result=client.get('/api/v1/cases/'+cid).json()
        assert result['status']=='failed' and result['result'] is None
        assert 'not configured' in result['error']

def test_socket_permissions_and_stored_integrity():
    import pytest
    from starlette.websockets import WebSocketDisconnect
    with TestClient(app) as client:
        login(client,'socket-owner')
        cid=client.post('/api/v1/cases',json={'reference':'Integrity','mode':'DEMONSTRATION','chain':'ETH','tx_hash':'0x'+'0'*64}).json()['id']
        assert run_one()
        with client.websocket_connect('/ws/trace/'+cid,headers={'origin':'http://testserver'}) as socket:
            assert socket.receive_json()['id']==cid
        with pytest.raises(WebSocketDisconnect):
            with client.websocket_connect('/ws/trace/'+cid,headers={'origin':'https://untrusted.invalid'}):pass
        with TestClient(app) as other:
            login(other,'socket-other')
            with pytest.raises(WebSocketDisconnect):
                with other.websocket_connect('/ws/trace/'+cid,headers={'origin':'http://testserver'}):pass
        with Session() as db:
            record=db.scalar(select(Evidence).where(Evidence.case_id==cid))
            record.content={**record.content,'altered':True};db.commit()
        assert client.post(f'/api/v1/cases/{cid}/evidence/export',json={}).status_code==409


def test_retention_requires_admin_release_and_confirmation():
    with TestClient(app) as client:
        login(client,'retention-admin')
        with Session() as db:
            user=db.get(User,'retention-admin');user.role='ADMIN';db.commit()
        cid=client.post('/api/v1/cases',json={'reference':'Retention','mode':'DEMONSTRATION','chain':'ETH','tx_hash':'0x'+'0'*64}).json()['id']
        assert run_one()
        payload={'confirm_case_id':cid,'reason':'Controlled test data cleanup'}
        assert client.post(f'/api/v1/cases/{cid}/purge',json=payload).status_code==409
        assert client.post(f'/api/v1/cases/{cid}/retention',json={'hold':False,'reason':'Controlled test data only; no legal hold'}).status_code==200
        assert client.post(f'/api/v1/cases/{cid}/purge',json=payload).json()['dry_run']
        assert client.get('/api/v1/cases/'+cid).status_code==200
        assert client.post(f'/api/v1/cases/{cid}/purge',json={**payload,'dry_run':False}).status_code==200
        assert client.get('/api/v1/cases/'+cid).status_code==404

def test_explicit_local_development_access(monkeypatch):
    monkeypatch.setenv('TRACEX_DEV_AUTH_BYPASS','true')
    with TestClient(app,base_url='http://127.0.0.1',client=('127.0.0.1',50000)) as client:
        me=client.get('/api/v1/auth/me')
        assert me.status_code==200 and me.json()['development_mode']
        assert me.json()['username']=='local-developer'
        assert not client.cookies
        payload={'reference':'Development session','mode':'DEMONSTRATION','chain':'ETH','tx_hash':'0x'+'0'*64}
        assert client.post('/api/v1/cases',json=payload).status_code==403
        client.headers['X-CSRF-Token']=me.json()['csrf']
        case=client.post('/api/v1/cases',json=payload)
        assert case.status_code==201
        cid=case.json()['id']
        assert case.json()['owner']=='local-developer'
        assert client.post(f'/api/v1/cases/{cid}/cancel',json={}).status_code==200
        monkeypatch.setattr('backend.investigation.application.ORIGINS',['http://127.0.0.1'])
        with client.websocket_connect('ws://127.0.0.1/ws/trace/'+cid,headers={'origin':'http://127.0.0.1'}) as ws:
            assert ws.receive_json()['id']==cid
        assert client.get('/api/v1/auth/me',headers={'origin':'https://evil.invalid'}).status_code==401
        monkeypatch.setenv('TRACEX_DEV_AUTH_BYPASS','false')
        assert client.get('/api/v1/auth/me').status_code==401


def test_development_bypass_rejects_remote_peers_and_hosts(monkeypatch):
    monkeypatch.setenv('TRACEX_DEV_AUTH_BYPASS','true')
    with TestClient(app,base_url='http://127.0.0.1',client=('192.0.2.1',50000)) as client:
        assert client.get('/api/v1/auth/me').status_code==401
    with TestClient(app,base_url='http://remote.invalid',client=('127.0.0.1',50000)) as client:
        assert client.get('/api/v1/auth/me').status_code==401

