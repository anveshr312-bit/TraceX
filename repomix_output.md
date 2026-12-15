This file is a merged representation of a subset of the codebase, containing files not matching ignore patterns, combined into a single document by Repomix.

# File Summary

## Purpose
This file contains a packed representation of a subset of the repository's contents that is considered the most important context.
It is designed to be easily consumable by AI systems for analysis, code review,
or other automated processes.

## File Format
The content is organized as follows:
1. This summary section
2. Repository information
3. Directory structure
4. Repository files (if enabled)
5. Multiple file entries, each consisting of:
  a. A header with the file path (## File: path/to/file)
  b. The full contents of the file in a code block

## Usage Guidelines
- This file should be treated as read-only. Any changes should be made to the
  original repository files, not this packed version.
- When processing this file, use the file path to distinguish
  between different files in the repository.
- Be aware that this file may contain sensitive information. Handle it with
  the same level of security as you would the original repository.

## Notes
- Some files may have been excluded based on .gitignore rules and Repomix's configuration
- Binary files are not included in this packed representation. Please refer to the Repository Structure section for a complete list of file paths, including binary files
- Files matching these patterns are excluded: .audit/**, .venv/**, .venv-investigation/**, cryptofraud.db*, *.zip, new-ui/dist/**, new-ui/node_modules/**, frontend/node_modules/**, frontend/.next/**
- Files matching patterns in .gitignore are excluded
- Files matching default ignore patterns are excluded
- Files are sorted by Git change count (files with more changes are at the bottom)

# Directory Structure
````
backend/
  investigation/
    tests/
      conftest.py
      test_api.py
      test_bridges.py
      test_checkpoints.py
      test_demo_scam.py
      test_invariants.py
      test_movements.py
      test_providers.py
      test_remaining.py
      test_workflow.py
    __init__.py
    api.py
    application.py
    auth.py
    bridges.py
    demo_scam_generator.py
    discovery.py
    engine.py
    evaluation.py
    intake.py
    models.py
    monitoring.py
    movements.py
    providers.py
    registry.py
    replay.py
    store.py
    worker.py
    workflow.py
  main.py
  requirements-test.in
  requirements-test.txt
  requirements.in
  requirements.txt
docker/
  compose.investigation.yml
  docker-compose.yml
  Dockerfile.backend
  Dockerfile.frontend
  init-db.sh
  neo4j-init.cypher
  nginx.conf
new-ui/
  src/
    components/
      studio/
        ForensicCanvas3D.tsx
        Scene3D.tsx
    utils/
      mapTraceToGraph.ts
    App.tsx
    index.css
    investigation.css
    InvestigationApp.tsx
    main.tsx
    vite-env.d.ts
    WorkflowPanels.tsx
  .env.example
  .gitignore
  index.html
  metadata.json
  package.json
  README.md
  tsconfig.json
  vercel.json
  vite.config.ts
scripts/
  benchmark.py
  evaluate_investigations.py
  manage_users.py
  quarantine_legacy_labels.py
  run_live_acceptance.py
  seed_demo_scenarios.py
  seed_exchanges.py
  test_ws_streaming.py
.dockerignore
.env.example
.gitignore
AUDIT_REPORT.md
CONTINUE_HERE.md
docker-compose.yml
IMPLEMENTATION_STATUS.md
pytest.ini
README.md
requirements.txt
vercel.json
````

# Files

## File: backend/investigation/tests/conftest.py
````python
import os
import tempfile
from pathlib import Path
os.environ['DATABASE_URL'] = 'sqlite:///' + str(Path(tempfile.mkdtemp(prefix='tracex-tests-'))/'test.db').replace('\\','/')
os.environ['COOKIE_SECURE'] = 'false'
os.environ['TRACEX_DEV_AUTH_BYPASS'] = 'false'
os.environ['ALLOWED_ORIGINS'] = 'http://testserver'
````

## File: backend/investigation/tests/test_api.py
````python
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
````

## File: backend/investigation/tests/test_bridges.py
````python
from eth_abi import encode
from backend.investigation.bridges import cctp_v1_link,SENT,RECEIVED

def test_cctp_exact_message_match_and_wrong_domain_rejected():
    sender=bytes.fromhex('ab'*32);body=b'preserved message body';nonce=123
    message=(0).to_bytes(4,'big')+(0).to_bytes(4,'big')+(7).to_bytes(4,'big')+nonce.to_bytes(8,'big')+sender+b'\0'*64+body
    source={'status':'0x1','transactionHash':'source','logs':[{'address':'0xsource','topics':[SENT],'data':'0x'+encode(['bytes'],[message]).hex(),'logIndex':'0x1'}]}
    destination={'status':'0x1','transactionHash':'destination','logs':[{'address':'0xdest','topics':[RECEIVED,'0x'+'0'*64,hex(nonce)],'data':'0x'+encode(['uint32','bytes32','bytes'],[0,sender,body]).hex(),'logIndex':'0x2'}]}
    a,b={'address':'0xsource','domain':0},{'address':'0xdest','domain':7}
    assert cctp_v1_link(source,destination,a,b)['status']=='protocol_message_matched'
    assert cctp_v1_link(source,destination,a,{**b,'domain':8})['status']=='unresolved'
    destination['logs'][0]['data']='0x'+encode(['uint32','bytes32','bytes'],[0,sender,b'altered']).hex()
    assert cctp_v1_link(source,destination,a,b)['status']=='unresolved'

def test_malformed_and_unregistered_bridge_do_not_match():
    receipt={'status':'0x1','logs':[{'address':'x','topics':[SENT],'data':'0x1234'}]}
    assert cctp_v1_link(receipt,receipt,{'address':'x','domain':0},{'address':'y','domain':7})['status']=='unresolved'
````

## File: backend/investigation/tests/test_checkpoints.py
````python
import json
import uuid
from collections import Counter
from sqlalchemy import select
from backend.investigation.store import initialize, Session, Case, Evidence, TraceWork, digest
from backend.investigation.models import CreateCase
from backend.investigation.providers import BudgetExhausted, EVMProvider, Provider, Unavailable, public_query, query_identity, TRANSFER
from backend.investigation.worker import run_one
from backend.investigation.replay import replay
import pytest

A='0x'+'a'*40
B='0x'+'b'*40
C='0x'+'d'*40
TOKEN='0x'+'c'*40
TX='0x'+'1'*64
NEXT='0x'+'2'*64


def network_fixture(monkeypatch, interrupt=True):
    monkeypatch.setenv('ETH_RPC_URL','https://fixture.invalid/secret-key')
    monkeypatch.setenv('ETHERSCAN_API_KEY','test-key')
    counts=Counter()
    interrupted=[False]
    class Response:
        status_code=200
        headers={'content-type':'application/json'}
        def __init__(self,data):self.data=data
        def __enter__(self):return self
        def __exit__(self,*args):pass
        def iter_content(self,*args):yield json.dumps(self.data).encode()
    def request(method,url,params=None,json=None,**kwargs):
        name=json['method'] if json else ('block_at_time' if params.get('action')=='getblocknobytime' else 'history')
        args=json['params'] if json else []
        identity=(name,str(args))
        if interrupt and name=='eth_getTransactionReceipt' and args==[NEXT] and not interrupted[0]:
            interrupted[0]=True
            raise BudgetExhausted('Controlled scheduling interruption')
        counts[identity]+=1
        if name=='block_at_time':return Response({'status':'1','result':'244'})
        if name=='history':
            return Response({'status':'1','result':[{'from':B,'hash':NEXT,'timeStamp':'1010'}]})
        if name=='eth_chainId':result='0x1'
        elif name=='eth_blockNumber':result='0x100'
        elif name=='eth_getTransactionByHash':result={'from':A if args[0]==TX else B,'to':B if args[0]==TX else C,'value':'0x0'}
        elif name=='eth_getTransactionReceipt':
            root=args[0]==TX
            sender,recipient=(A,B) if root else (B,C)
            result={'status':'0x1','transactionHash':args[0],'blockNumber':'0x10' if root else '0x11',
                    'blockHash':'block1' if root else 'block2','transactionIndex':'0x0',
                    'logs':[{'address':TOKEN,'topics':[TRANSFER,'0x'+'0'*24+sender[2:],'0x'+'0'*24+recipient[2:]],
                             'logIndex':'0x0','data':hex(1000000)}]}
        elif name=='eth_getBlockByHash':result={'timestamp':hex(1000 if args[0]=='block1' else 1010)}
        elif name=='eth_call':result='0x6'
        else:raise AssertionError(name)
        return Response({'jsonrpc':'2.0','id':1,'result':result})
    monkeypatch.setattr('backend.investigation.providers.requests.request',request)
    return counts


def create_case():
    initialize()
    request=CreateCase(reference='Checkpoint regression',chain='ETH',tx_hash=TX,event_index=0,max_hops=1).model_dump()
    cid=str(uuid.uuid4())
    with Session() as db:
        db.add(Case(id=cid,owner='checkpoint-test',reference=request['reference'],mode='INVESTIGATION',request=request,created=-1))
        db.commit()
    return cid


def test_worker_resumes_without_refetching_and_replays_all_slices(monkeypatch):
    counts=network_fixture(monkeypatch)
    cid=create_case()
    assert run_one()
    with Session() as db:
        case=db.get(Case,cid);work=db.get(TraceWork,cid)
        assert case.status=='queued' and case.attempts==0
        assert len(case.result['edges'])==1
        assert work.payload['saved_responses']>0
        first_ids={r.id for r in db.scalars(select(Evidence).where(Evidence.case_id==cid))}
    assert run_one()
    with Session() as db:
        case=db.get(Case,cid);work=db.get(TraceWork,cid)
        assert case.status=='partial' and work.payload['slices']==2
        assert len(case.result['edges'])==2
        assert sum(int(v) for v in case.result['remaining_attributed_raw'].values())==1000000
        records=db.scalars(select(Evidence).where(Evidence.case_id==cid).order_by(Evidence.captured)).all()
        assert first_ids.issubset({r.id for r in records})
        expected={k:v for k,v in case.result.items() if k not in ('attempt_id','run_id','label_snapshot','execution_request')}
        # Any network access during replay would fail this assertion.
        monkeypatch.setattr('backend.investigation.providers.requests.request',lambda *a,**k:pytest.fail('Replay used network'))
        monkeypatch.setenv('EVM_CONFIRMATIONS','10000')
        assert replay(case.result['execution_request'],records,case.result['label_snapshot'])==expected
        assert len({r.content['attempt_id'] for r in records})==2
    assert all(value==1 for value in counts.values()),counts


def test_checkpoint_rejects_tampered_preserved_response(monkeypatch):
    network_fixture(monkeypatch)
    cid=create_case();assert run_one()
    with Session() as db:
        record=db.scalar(select(Evidence).where(Evidence.case_id==cid))
        record.content={**record.content,'response':{'result':'altered'}};db.commit()
    assert run_one()
    with Session() as db:
        case=db.get(Case,cid)
        assert case.status=='failed' and 'changed' in case.error


def test_tron_account_paths_are_distinct_and_credentials_are_not_saved():
    one=public_query('GET','https://api.trongrid.io/v1/accounts/one/transactions',{'apikey':'secret'})
    two=public_query('GET','https://api.trongrid.io/v1/accounts/two/transactions',{'apikey':'secret'})
    assert query_identity(one)!=query_identity(two)
    assert 'secret' not in str(one)
    rpc=public_query('POST','https://rpc.invalid/private-key',payload={'method':'eth_chainId'})
    assert 'private-key' not in str(rpc)


def test_work_slice_cap_preserves_partial_result(monkeypatch):
    network_fixture(monkeypatch)
    monkeypatch.setenv('TRACEX_MAX_WORK_SLICES','1')
    cid=create_case();assert run_one()
    with Session() as db:
        case=db.get(Case,cid)
        assert case.status=='partial' and len(case.result['edges'])==1
        assert 'continuation limit' in case.error
        assert case.error in case.result['limitations']

def test_budget_pause_can_resume_without_reentering_the_complaint(monkeypatch):
    from fastapi.testclient import TestClient
    from backend.investigation.application import app
    from backend.investigation.tests.test_api import login
    network_fixture(monkeypatch)
    monkeypatch.setenv('TRACEX_MAX_WORK_SLICES','1')
    cid=create_case();assert run_one()
    with TestClient(app) as client:
        login(client,'checkpoint-test')
        response=client.post(f'/api/v1/cases/{cid}/resume',json={})
        assert response.status_code==200 and response.json()['status']=='queued'
        assert client.post(f'/api/v1/cases/{cid}/resume',json={}).status_code==409
        assert client.post(f'/api/v1/cases/{cid}/replay',json={}).status_code==409
        assert client.get(f'/api/v1/cases/{cid}/report').status_code==409
        assert client.post(f'/api/v1/cases/{cid}/watch',json={'enabled':True}).status_code==409
        assert client.post(f'/api/v1/cases/{cid}/notice-draft',json={'label_id':'none'}).status_code==409
        assert run_one()
        assert client.post(f'/api/v1/cases/{cid}/replay',json={}).json()['matches']
        result=client.get(f'/api/v1/cases/{cid}').json()
        assert len(result['result']['edges'])==2 and not result['progress']['paused_for_budget']

def test_streamed_history_keeps_verified_transfers_before_provider_failure(monkeypatch):
    from backend.investigation.engine import trace
    network_fixture(monkeypatch,interrupt=False)
    provider=EVMProvider('ETH',lambda _: 'fixture-evidence')
    original=provider.outgoing
    def interrupted(address,root):
        yield from original(address,root)
        raise Unavailable('Controlled history failure after verified transfer')
    provider.outgoing=interrupted
    request=CreateCase(reference='Partial history',chain='ETH',tx_hash=TX,event_index=0,max_hops=1).model_dump()
    result=trace(request,provider)
    assert len(result['edges'])==2
    assert 'Controlled history failure after verified transfer' in result['limitations']

def test_transient_provider_retry_waits_and_replays_after_recovery(monkeypatch):
    import time
    import requests
    network_fixture(monkeypatch,interrupt=False)
    network=requests.request
    failed=[False]
    class RateLimited:
        status_code=429
        headers={'content-type':'application/json'}
        def __enter__(self):return self
        def __exit__(self,*args):pass
        def iter_content(self,*args):yield b'{"error":"rate limited"}'
    def limited(method,url,**kwargs):
        if method=='GET' and not failed[0]:
            failed[0]=True
            return RateLimited()
        return network(method,url,**kwargs)
    monkeypatch.setattr('backend.investigation.providers.requests.request',limited)
    cid=create_case();assert run_one()
    with Session() as db:
        case=db.get(Case,cid)
        assert case.status=='queued' and case.lease_until>time.time()
        assert db.get(TraceWork,cid).payload['phase']=='waiting to retry provider'
    assert not run_one()  # The worker does not hammer the provider while waiting.
    with Session() as db:
        db.get(Case,cid).lease_until=0;db.commit()
    assert run_one()
    with Session() as db:
        case=db.get(Case,cid)
        assert case.status=='partial' and len(case.result['edges'])==2
        records=db.scalars(select(Evidence).where(Evidence.case_id==cid).order_by(Evidence.captured)).all()
        assert any(r.content.get('status')==429 for r in records)
        expected={k:v for k,v in case.result.items() if k not in ('attempt_id','run_id','label_snapshot','execution_request')}
        assert replay(case.result['execution_request'],records,case.result['label_snapshot'])==expected

def test_cancel_during_provider_response_cannot_be_overwritten(monkeypatch):
    import requests
    network_fixture(monkeypatch,interrupt=False)
    cid=create_case()
    network=requests.request
    def cancelled(method,url,**kwargs):
        with Session() as db:
            case=db.get(Case,cid);case.status='cancelled';case.lease_token=None;db.commit()
        return network(method,url,**kwargs)
    monkeypatch.setattr('backend.investigation.providers.requests.request',cancelled)
    assert run_one()
    with Session() as db:
        case=db.get(Case,cid)
        assert case.status=='cancelled' and case.result is None
        assert not db.scalar(select(Evidence).where(Evidence.case_id==cid))

def test_fresh_rerun_preserves_original_case_and_permissions(monkeypatch):
    from fastapi.testclient import TestClient
    from backend.investigation.application import app
    from backend.investigation.tests.test_api import login
    network_fixture(monkeypatch,interrupt=False)
    cid=create_case();assert run_one()
    with Session() as db:
        before=digest(db.get(Case,cid).result)
    with TestClient(app) as client:
        login(client,'unrelated-rerun-user')
        assert client.post(f'/api/v1/cases/{cid}/rerun',json={}).status_code==404
        login(client,'checkpoint-test')
        response=client.post(f'/api/v1/cases/{cid}/rerun',json={})
        assert response.status_code==201
        new=response.json()
        assert new['id']!=cid and new['status']=='queued' and new['request']['rerun_of']==cid
        assert new['request']['event_index']==0
        assert client.post(f"/api/v1/cases/{new['id']}/cancel",json={}).status_code==200
    with Session() as db:
        assert digest(db.get(Case,cid).result)==before

def test_yielded_trace_allows_another_case_to_run(monkeypatch):
    network_fixture(monkeypatch)
    first=create_case();assert run_one()
    second=create_case();assert run_one()
    with Session() as db:
        assert db.get(Case,first).status=='queued'
        assert db.get(Case,second).status=='partial'
    assert run_one()
    with Session() as db:
        assert db.get(Case,first).status=='partial'
        assert len(db.get(Case,first).result['edges'])==2
````

## File: backend/investigation/tests/test_demo_scam.py
````python
from backend.investigation.demo_scam_generator import generate_top_tier_scam
from backend.investigation.engine import analyze


def test_top_tier_scam_generator_scale_and_schema():
    captured = []

    def capture(record):
        eid = f'ev-{len(captured)}'
        captured.append(record)
        return eid

    result = generate_top_tier_scam(capture, '0x' + 'a' * 64, 'ETH')

    assert result['mode'] == 'DEMONSTRATION'
    assert len(result['nodes']) >= 1500
    assert len(result['edges']) >= 3500
    assert len(result['findings']) >= 10
    assert len(result['boundaries']) >= 2
    assert len(result['exits']) >= 2
    assert len(result['stopped_branches']) >= 2
    assert all(e['mode'] == 'DEMONSTRATION' and e['classification'] == 'simulated_transfer' for e in result['edges'])
    # Verify engine.analyze() runs cleanly on all generated edges
    all_findings = analyze(result['edges'])
    assert len(all_findings) >= 10
````

## File: backend/investigation/tests/test_invariants.py
````python
import copy
import pytest
from backend.investigation.engine import trace, amount
from backend.investigation.providers import EVMProvider, Unavailable, tron_address

def event(name, sender, recipient, value, block, index=-1, asset='native'):
    return {'id':name,'from':sender,'to':recipient,'raw_amount':str(value),'decimals':6,'asset':asset,
            'chain':'ETH','tx_hash':name,'block':block,'timestamp':block*10,'order':[block,0,index],
            'event_index':index,'evidence_id':'evidence-'+name,'mode':'INVESTIGATION'}

class Fixture:
    def __init__(self, edges):self.edges=edges;self.reasons=set()
    def events(self, _):return [self.edges[0]]
    def outgoing(self,address,root):return [copy.deepcopy(e) for e in self.edges[1:] if e['from']==address]

def run(edges, **kwargs):
    return trace({'tx_hash':'root','event_index':-1,'mode':'INVESTIGATION','max_hops':5,'max_nodes':20,**kwargs},Fixture(edges))

def test_conservation_zero_and_precision():
    r=run([event('root','v','a',1,1),event('one','a','b',1,2),event('two','a','c',1,3)])
    assert [e['id'] for e in r['edges']]==['root','one']
    assert sum(int(v) for v in r['remaining_attributed_raw'].values())==1
    assert amount(0,6)=='0.000000'
    assert amount(2**256-1,18).replace('.','')==str(2**256-1)

def test_time_asset_failed_and_bounds():
    edges=[event('root','v','a',100,2),event('old','a','b',10,1),event('other','a','b',10,3,asset='other'),event('one','a','b',10,3),event('two','b','c',10,4)]
    r=run(edges,max_hops=1)
    assert [e['id'] for e in r['edges']]==['root','one']
    assert max(e['hop_number'] for e in r['edges'])==1
    r=run(edges,max_nodes=2)
    assert len(r['nodes'])==2 and r['coverage']=='partial'
    r=run(edges,end_timestamp=25)
    assert len(r['edges'])==1

def test_multiple_incoming_lots_and_cycle():
    edges=[event('root','v','a',100,1),event('ab','a','b',30,2),event('ac','a','c',70,3),event('cb','c','b',70,4),event('ba','b','a',100,5),event('ax','a','x',100,6)]
    r=run(edges,max_hops=5)
    assert int(r['remaining_attributed_raw']['x'])==100
    assert sum(int(v) for v in r['remaining_attributed_raw'].values())==100
    assert len({e['id'] for e in r['edges']})==len(r['edges'])

def test_missing_root_and_provider_failure():
    provider=Fixture([event('root','v','a',100,1)])
    provider.outgoing=lambda *args: (_ for _ in ()).throw(Unavailable('offline'))
    r=trace({'tx_hash':'root','event_index':-1,'mode':'INVESTIGATION','max_hops':2,'max_nodes':10},provider)
    assert r['coverage']=='partial' and len(r['edges'])==1
    with pytest.raises(Unavailable):
        trace({'tx_hash':'root','event_index':9},provider)

def test_rpc_never_falls_back(monkeypatch):
    monkeypatch.delenv('ETH_RPC_URL',raising=False)
    with pytest.raises(Unavailable):EVMProvider('ETH',lambda _: 'id').events('0x'+'1'*64)

def test_failed_receipt_and_decimals(monkeypatch):
    p=EVMProvider('BSC',lambda _: 'id')
    p.rpc=lambda method,args: ('0x38' if method=='eth_chainId' else {'to':'b','from':'a','value':'0x0'} if method=='eth_getTransactionByHash' else {'status':'0x0'},'id')
    assert p.events('hash')==[]
    assert tron_address('410000000000000000000000000000000000000000')=='T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb'

def test_shared_funding_is_scoped_inference():
    r=run([event('root','v','a',100,1),event('ab','a','b',40,2),event('ac','a','c',60,3)])
    finding=next(f for f in r['findings'] if f['rule']=='shared_funding')
    assert finding['classification']=='inference'
    assert finding['related_addresses']==['b','c']
    assert len(finding['evidence_ids'])==2

def test_selected_root_cannot_silently_change_after_confirmation():
    edges=[event('root','a','b',100,1)]
    with pytest.raises(Unavailable,match='changed'):
        run(edges,expected_root={'raw_amount':'99'})
````

## File: backend/investigation/tests/test_movements.py
````python
import pytest
from eth_abi import encode
from backend.investigation.movements import native_calls,v2_swap,cctp_mint,SWAP,ZERO
from backend.investigation.providers import TRANSFER

A='0x'+'a'*40;POOL='0x'+'b'*40;T0='0x'+'c'*40;T1='0x'+'d'*40

def transfer(token,src,dst,value,index):
    return {'address':token,'topics':[TRANSFER,'0x'+'0'*24+src[2:],'0x'+'0'*24+dst[2:]],'data':hex(value),'logIndex':hex(index)}

def test_internal_calls_exclude_reverted_subtrees_and_delegate_value():
    tree={'type':'CALL','from':A,'to':POOL,'value':'0x64','calls':[
        {'type':'CALL','from':POOL,'to':A,'value':'0x5'},
        {'type':'CALL','error':'revert','calls':[{'type':'CALL','from':POOL,'to':A,'value':'0x9'}]},
        {'type':'DELEGATECALL','from':POOL,'to':A,'value':'0x64'}]}
    events=native_calls(tree)
    assert len(events)==1 and events[0]['raw_amount']=='5' and events[0]['call_path']==[0]
    tree['error']='revert';assert native_calls(tree)==[]

def test_direct_swap_caps_output_and_rejects_ambiguous_route():
    receipt={'status':'0x1','logs':[transfer(T0,A,POOL,100,4),transfer(T1,POOL,A,200,5),
        {'address':POOL,'topics':[SWAP,'0x'+'0'*64,'0x'+'0'*24+A[2:]],'data':'0x'+encode(['uint256']*4,[100,0,0,200]).hex(),'logIndex':'0x6'}]}
    edge={'to':POOL,'from':A,'asset':T0,'event_index':4,'raw_amount':'100','attributed_raw':'30'}
    proof=v2_swap(receipt,edge,{'token0':T0,'token1':T1})
    assert proof['root_attributed_raw']=='60' and proof['event_index']==5
    receipt['logs'].insert(0,transfer(T0,A,POOL,1,3))
    with pytest.raises(ValueError):v2_swap(receipt,edge,{'token0':T0,'token1':T1})

def test_cctp_continuation_requires_exact_attributed_burn_and_mint():
    sm='0x'+'1'*40;dm='0x'+'2'*40
    body=b'\0'*4+bytes.fromhex(T0[2:].zfill(64))+bytes.fromhex(A[2:].zfill(64))+(100).to_bytes(32,'big')+bytes.fromhex(A[2:].zfill(64))
    proof={'status':'protocol_message_matched','message_body_hex':body.hex(),'message_sender_hex':sm[2:].zfill(64),'message_recipient_hex':dm[2:].zfill(64),'source_tx':'source'}
    edges=[{'id':'burn','tx_hash':'source','asset':T0,'from':A,'to':ZERO,'raw_amount':'100','attributed_raw':'30','decimals':6}]
    receipt={'status':'0x1','logs':[transfer(T1,ZERO,A,100,9)]}
    sc={'messenger':sm,'token':T0};dc={'messenger':dm,'token':T1}
    result=cctp_mint(proof,edges,receipt,sc,dc)
    assert result['root_attributed_raw']=='30' and result['event_index']==9
    receipt['logs'][0]['data']=hex(101)
    with pytest.raises(ValueError):cctp_mint(proof,edges,receipt,sc,dc)
````

## File: backend/investigation/tests/test_providers.py
````python
from types import SimpleNamespace
import pytest
from backend.investigation.providers import EVMProvider,TronProvider,TRANSFER,Unavailable
from backend.investigation.replay import replay
from backend.investigation.engine import trace

def fixtures():
    tx='0x'+'1'*64;a='0x'+'a'*40;b='0x'+'b'*40;token='0x'+'c'*40
    responses={
        'eth_chainId':'0x1','eth_getTransactionByHash':{'from':a,'to':b,'value':'0x0'},
        'eth_getTransactionReceipt':{'status':'0x1','transactionHash':tx,'blockNumber':'0x10','blockHash':'block','transactionIndex':'0x0','logs':[
            {'address':token,'topics':[TRANSFER,'0x'+'0'*24+a[2:],'0x'+'0'*24+b[2:]],'logIndex':'0x0','data':hex(1234567)}]},
        'eth_blockNumber':'0x30','eth_getBlockByHash':{'timestamp':'0x100'},'eth_call':'0x6'}
    return tx,responses

def test_evm_token_raw_decimal_zero_and_offline_replay(monkeypatch):
    monkeypatch.setenv('ETH_RPC_URL','https://configured.invalid');monkeypatch.setenv('ETHERSCAN_API_KEY','not-used')
    tx,responses=fixtures();records=[]
    class RecordedNetwork(EVMProvider):
        def http(self,method,url,params=None,payload=None,headers=None):
            result={'result':responses[payload['method']]} if payload else {'status':'1','result':[]}
            record={'query':{'method':method,'parameters':{k:v for k,v in (params or {}).items() if k!='apikey'},'payload':payload},'status':200,'response':result}
            eid=str(len(records));records.append(SimpleNamespace(content=record,id=eid));return result,eid
    p=RecordedNetwork('ETH',lambda _:None)
    request={'tx_hash':tx,'event_index':0,'mode':'INVESTIGATION','chain':'ETH','max_pages':5,'max_hops':3,'max_nodes':10}
    actual=trace(request,p)
    assert actual['edges'][0]['amount']=='1.234567'
    assert p.events(tx)[0]['raw_amount']=='0'
    reconstructed=replay(request,records,[])
    assert reconstructed==actual

def test_rpc_chain_mismatch():
    p=EVMProvider('ETH',lambda _:None);p.rpc=lambda *args:('0x38','id')
    with pytest.raises(Unavailable,match='chain ID'):p.events('x')

def test_tron_native_confirmed_zero():
    p=TronProvider('TRON',lambda _:None)
    tx={'ret':[{'contractRet':'SUCCESS'}],'raw_data':{'contract':[{'type':'TransferContract','parameter':{'value':{'owner_address':'41'+'0'*40,'to_address':'41'+'1'*40,'amount':0}}}]}}
    p.call=lambda path,*args,**kwargs:(tx if path.endswith('/gettransactionbyid') else {'blockNumber':10,'blockTimeStamp':10000},'eid')
    event=p.events('hash')[0]
    assert event['raw_amount']=='0' and event['decimals']==6 and event['from'].startswith('T')

def test_history_pagination_marks_incomplete(monkeypatch):
    monkeypatch.setenv('ETHERSCAN_API_KEY','not-used')
    p=EVMProvider('BSC',lambda _:None,pages=1)
    p.http=lambda *args,**kwargs:({'status':'1','result':[{'from':'other'}]*100},'eid')
    assert list(p.outgoing('target',{'asset':'native','block':0}))==[]
    assert 'Historical provider page budget reached' in p.reasons

def test_provider_preserves_original_bytes_and_non_json_failure(monkeypatch):
    import base64
    from backend.investigation.providers import Provider
    class Response:
        status_code=200
        headers={'content-type':'application/json'}
        body=b'{ "result" : 0 }'
        def __enter__(self):return self
        def __exit__(self,*args):pass
        def iter_content(self,*args):yield self.body
    response=Response();records=[]
    monkeypatch.setattr('backend.investigation.providers.requests.request',lambda *args,**kwargs:response)
    p=Provider('ETH',lambda record:records.append(record) or 'evidence')
    result,_=p.http('GET','https://provider.invalid/private-api-key',params={'apikey':'secret','address':'wallet'})
    assert result['result']==0
    assert base64.b64decode(records[0]['body_base64'])==response.body
    assert 'secret' not in str(records[0]) and 'private-api-key' not in str(records[0])
    response.body=b'upstream unavailable';response.status_code=503
    with pytest.raises(Unavailable):p.http('GET','https://provider.invalid')
    assert base64.b64decode(records[1]['body_base64'])==response.body
````

## File: backend/investigation/tests/test_remaining.py
````python
import json
import time
from datetime import timedelta
from types import SimpleNamespace
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from backend.investigation.application import app
from backend.investigation.store import Session,User,Label,LabelVersion,RegistryImport,digest
from backend.investigation.tests.test_api import login
from backend.investigation.tests.test_invariants import event
from backend.investigation.providers import EVMProvider,BudgetExhausted,RetryableUnavailable,Unavailable,retry_delay
from backend.investigation.engine import trace
from backend.investigation.registry import eligibility,today


def label_input(address='0x'+'8'*40):
    return {'chain':'ETH','address':address,'name':'Controlled registry fixture','kind':'EXCHANGE',
            'source':'https://example.org/fixture','verified_at':today().isoformat(),
            'jurisdiction':'Test only','compliance_contact':'fixture@example.org','confidence_basis':'Controlled regression evidence',
            'supporting_evidence':'Synthetic test attribution; never used in live case data.',
            'contact_source':'https://example.org/contact','contact_verified_at':today().isoformat()}


def test_registry_import_requires_review_and_rejects_conflicting_versions():
    with TestClient(app) as client:
        login(client,'import-reviewer')
        data={'records':[label_input()],'source_description':'Controlled regression source description'}
        assert client.post('/api/v1/registry/imports',json=data).status_code==403
        with Session() as db:
            db.get(User,'import-reviewer').role='ADMIN';db.commit()
        preview=client.post('/api/v1/registry/imports',json=data)
        assert preview.status_code==201
        iid=preview.json()['id']
        with Session() as db:assert db.get(Label,'ETH:'+data['records'][0]['address']) is None
        assert client.post('/api/v1/labels',json=data['records'][0]).status_code==200
        assert client.post(f'/api/v1/registry/imports/{iid}/approve',json={'review_note':'Verified the controlled fixture source'}).status_code==409
        second=client.post('/api/v1/registry/imports',json=data).json()
        assert len(second['updates_existing'])==1
        approved=client.post(f"/api/v1/registry/imports/{second['id']}/approve",json={'review_note':'Reviewed the changed controlled record'})
        assert approved.status_code==200 and approved.json()['count']==1
        assert client.post(f"/api/v1/registry/imports/{second['id']}/approve",json={'review_note':'Reviewed the changed controlled record'}).json()['status']=='already_approved'
        assert client.post('/api/v1/registry/imports',json={**data,'records':data['records']*2}).status_code==422
        expired={**label_input(),'review_due_at':(today()-timedelta(days=1)).isoformat()}
        assert client.post('/api/v1/labels',json=expired).status_code==422
        with Session() as db:
            label=db.get(Label,'ETH:'+data['records'][0]['address'])
            label.details={**label.details,'review_due_at':(today()-timedelta(days=1)).isoformat()}
            assert eligibility(label)=='expired'
            label.details={**label.details,'status':'revoked'};db.commit()


def test_frontier_resumes_row_and_ledger_without_redecoding_completed_transfer(monkeypatch):
    monkeypatch.setenv('ETHERSCAN_API_KEY','fixture')
    a,b,c,d=['0x'+x*40 for x in 'abcd']
    edges={'root':event('root',a,b,100,1),'first':event('first',b,c,60,2),'second':event('second',b,d,40,3)}
    class History(EVMProvider):
        def __init__(self,fail=False):super().__init__('ETH',lambda _:None);self.fail=fail;self.calls=[]
        def http(self,*args,**kwargs):return {'status':'1','result':[{'from':b,'hash':'first'},{'from':b,'hash':'second'}]},'history-evidence'
        def events(self,tx):
            self.calls.append(tx)
            if self.fail and tx=='second':raise BudgetExhausted('Controlled scan interruption')
            return [edges[tx].copy()]
    request={'tx_hash':'root','event_index':-1,'mode':'INVESTIGATION','max_hops':1,'max_nodes':10}
    first=History(True)
    with pytest.raises(BudgetExhausted) as caught:trace(request,first)
    checkpoint=json.loads(json.dumps(caught.value.checkpoint))
    assert checkpoint['scan_cursors'][b+':txlist']['row']==1
    assert len(checkpoint['pending'])==1
    resumed=History();result=trace(request,resumed,checkpoint=checkpoint)
    assert resumed.calls==['second']
    assert [e['id'] for e in result['edges']]==['root','first','second']
    assert result==trace(request,History())
    assert sum(int(v) for v in result['remaining_attributed_raw'].values())==100


def test_retry_after_and_rpc_error_classification(monkeypatch):
    from email.utils import formatdate
    assert retry_delay('120',now=1000)==120
    assert retry_delay(formatdate(1300,usegmt=True),now=1000)==300
    assert retry_delay('nonsense') is None
    monkeypatch.setenv('ETH_RPC_URL','https://fixture.invalid')
    provider=EVMProvider('ETH',lambda _:None)
    provider.http=lambda *a,**k:({'error':{'code':429,'message':'capacity'}},'saved')
    with pytest.raises(RetryableUnavailable):provider.rpc('eth_call',[])
    provider.http=lambda *a,**k:({'error':{'code':-32601,'message':'unsupported'}},'saved')
    with pytest.raises(Unavailable,match='unsupported'):provider.rpc('debug_traceTransaction',[])
    provider.http=lambda *a,**k:({'error':{'code':-32000,'message':'missing trie node'}},'saved')
    with pytest.raises(Unavailable,match='archive'):provider.rpc('eth_call',[])


def test_protocol_discovery_finds_reviewed_swap_and_queues_capped_child(monkeypatch):
    from eth_abi import encode
    from backend.investigation.tests.test_movements import transfer,A,POOL,T0,T1,SWAP
    from backend.investigation.tests.test_invariants import Fixture
    from backend.investigation.store import Case,Evidence
    tx='0x'+'3'*64;cid='protocol-discovery-fixture'
    receipt={'status':'0x1','transactionHash':tx,'logs':[transfer(T0,A,POOL,100,4),transfer(T1,POOL,A,200,5),
        {'address':POOL,'topics':[SWAP,'0x'+'0'*64,'0x'+'0'*24+A[2:]],'data':'0x'+encode(['uint256']*4,[100,0,0,200]).hex(),'logIndex':'0x6'}]}
    config={'token0':T0,'token1':T1,'source':'https://example.org/controlled-pool','verified_at':today().isoformat()}
    monkeypatch.setenv('V2_POOL_REGISTRY',json.dumps({'ETH':{POOL:config}}))
    with TestClient(app) as client:
        login(client,'protocol-tester')
        content={'case_id':cid,'query':{'payload':{'method':'eth_getTransactionReceipt'}},'response':{'result':receipt},'status':200}
        eid=digest(content)
        root={**event(tx,A,POOL,100,1,index=4,asset=T0),'evidence_id':eid}
        request={'chain':'ETH','tx_hash':tx,'event_index':4,'mode':'INVESTIGATION','max_hops':3,'max_nodes':10,'root_attributed_raw':'30'}
        result=trace(request,Fixture([root]))
        with Session() as db:
            db.add(Case(id=cid,owner='protocol-tester',reference='Protocol fixture',mode='INVESTIGATION',request=request,status='completed',result=result))
            db.add(Evidence(id=eid,case_id=cid,content=content));db.commit()
        found=client.get(f'/api/v1/cases/{cid}/protocol-candidates').json()
        assert len(found['candidates'])==1
        candidate=found['candidates'][0]
        assert candidate['proof']['root_attributed_raw']=='60'
        child=client.post(f'/api/v1/cases/{cid}/continue-swap',json={'event_id':candidate['event_id']})
        assert child.status_code==200
        child_id=child.json()['id']
        assert client.get(f'/api/v1/cases/{child_id}').json()['request']['root_attributed_raw']=='60'
        assert client.post(f'/api/v1/cases/{cid}/continue-swap',json={'event_id':candidate['event_id']}).json()['id']==child_id
        client.post(f'/api/v1/cases/{child_id}/cancel',json={})
        login(client,'protocol-outsider')
        assert client.get(f'/api/v1/cases/{cid}/protocol-candidates').status_code==404


def test_frontier_preserves_allocations_after_a_completed_hop():
    from backend.investigation.tests.test_invariants import Fixture
    edges=[event('root','a','b',100,1),event('bc','b','c',60,2),event('be','b','e',40,3),event('cd','c','d',60,4)]
    request={'tx_hash':'root','event_index':-1,'mode':'INVESTIGATION','max_hops':3,'max_nodes':10}
    class Interrupted(Fixture):
        def outgoing(self,address,root):
            yield from super().outgoing(address,root)
            if address=='c':raise BudgetExhausted('Paused after decoding c')
    with pytest.raises(BudgetExhausted) as caught:trace(request,Interrupted(edges))
    checkpoint=json.loads(json.dumps(caught.value.checkpoint))
    assert [e['id'] for e in checkpoint['edges']]==['root','bc']
    resumed=trace(request,Fixture(edges),checkpoint=checkpoint)
    assert resumed==trace(request,Fixture(edges))
    assert sum(int(v) for v in resumed['remaining_attributed_raw'].values())==100

def test_wallet_intake_can_discover_assets_and_ranks_without_hiding_mismatches():
    from backend.investigation.intake import Intake,discover
    a='0x'+'a'*40;b='0x'+'b'*40;token='0x'+'c'*40;tx='0x'+'9'*64
    native={**event(tx,a,b,1000000,100),'timestamp':1000}
    matching={**native,'id':'token-match','asset':token,'timestamp':1002}
    mismatch={**matching,'id':'token-mismatch','raw_amount':'2000000','timestamp':1001}
    provider=SimpleNamespace(events=lambda _:[native,matching,mismatch],reasons=set())
    payload=Intake(reference='Asset discovery',wallet=b,incident_timestamp=1002,asset='any',amount='1',tx_hash=tx)
    found,gaps=discover(payload,provider)
    assert [e['id'] for e in found]==['token-match',tx,'token-mismatch']
    assert {e['asset'] for e in found}=={'native',token}
    assert found[-1]['reported_amount_matches'] is False
    assert not gaps
````

## File: backend/investigation/tests/test_workflow.py
````python
import time
from types import SimpleNamespace
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from backend.investigation.application import app
from backend.investigation.store import Session,Case,User,LabelVersion,Label,Watch,Alert,Complaint,Evidence
from backend.investigation.tests.test_api import login
from backend.investigation.tests.test_invariants import event,Fixture
from backend.investigation.intake import Intake,discover
from backend.investigation.engine import trace
from backend.investigation.discovery import discovery
from backend.investigation.monitoring import process_result
from backend.investigation.evaluation import evaluate

A='0x'+'a'*40;B='0x'+'b'*40;C='0x'+'c'*40;TX='0x'+'1'*64

def test_intake_trims_pasted_values_before_validation():
    token='0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48'
    payload=Intake(reference=' TEST \n',wallet='\t'+B+' ',incident_timestamp=1000,
                   asset='\t'+token+'\r\n',amount=' 10393056.789298 ',tx_hash=' '+TX+'\n')
    assert payload.asset==token and payload.wallet==B and payload.tx_hash==TX
    assert payload.reference=='TEST' and payload.amount=='10393056.789298'
    blank=Intake(reference='test',wallet=B,incident_timestamp=1000,amount='\t ',tx_hash='\n')
    assert blank.amount is None and blank.tx_hash is None
    with pytest.raises(ValueError):
        Intake(reference='test',wallet=B,incident_timestamp=1000,asset=token[:10]+' '+token[10:])

def test_transaction_intake_discovers_asset_time_and_event_without_manual_fields(monkeypatch):
    class Provider:
        reasons=set()
        def __init__(self,capture):self.capture=capture
        def events(self,tx):
            eid=self.capture({'response':{'result':'controlled transfer'},'mode':'INVESTIGATION'})
            return [{**event(tx,A,B,15000000,10),'event_index':254,'asset':C,'decimals':6,'evidence_id':eid}]
    monkeypatch.setattr('backend.investigation.workflow.provider_for',lambda chain,capture,pages:Provider(capture))
    with TestClient(app) as client:
        login(client,'transaction-intake-owner')
        response=client.post('/api/v1/complaints/from-transaction',json={'reference':'Simple lookup','chain':'ETH','tx_hash':'\t'+TX+' '})
        assert response.status_code==201
        candidate=response.json()['candidates'][0]
        assert candidate['amount']=='15.000000' and candidate['asset']==C and candidate['event_index']==254
        cid=response.json()['id']
        confirmed=client.post(f'/api/v1/complaints/{cid}/confirm',json={'candidate_id':candidate['id']})
        assert confirmed.status_code==201
        case_id=confirmed.json()['id']
        case=client.get(f'/api/v1/cases/{case_id}').json()
        assert case['request']['event_index']==254 and case['request']['expected_root']['asset']==C
        assert client.post(f'/api/v1/cases/{case_id}/cancel',json={}).status_code==200
        assert client.post('/api/v1/complaints/from-transaction',json={'reference':'Bad hash','chain':'ETH','tx_hash':'invented'}).status_code==422

def test_intake_filters_direction_time_asset_without_hiding_amount_mismatch():
    e=event(TX,A,B,100,10);e['timestamp']=1000;e['asset']='native'
    p=SimpleNamespace(events=lambda _: [e,{**e,'id':'wrong','asset':C},{**e,'id':'late','timestamp':90000}],reasons=set())
    payload=Intake(reference='Complaint',wallet=B,incident_timestamp=1000,window_hours=1,asset='native',amount='2',tx_hash=TX)
    candidates,_=discover(payload,p)
    assert len(candidates)==1 and candidates[0]['reported_amount_matches'] is False
    assert candidates[0]['event_index']==-1
    payload.direction='sent';assert discover(payload,p)[0]==[]


def test_complaint_confirm_preserves_evidence_and_enforces_permissions(monkeypatch):
    class Provider:
        reasons=set()
        def __init__(self,capture):self.capture=capture
        def events(self,tx):
            eid=self.capture({'response':{'result':'fixture receipt'},'mode':'INVESTIGATION'})
            return [{**event(tx,A,B,100,10),'timestamp':1000,'asset':'native','evidence_id':eid}]
    monkeypatch.setattr('backend.investigation.workflow.provider_for',lambda chain,capture,pages:Provider(capture))
    with TestClient(app) as client:
        login(client,'intake-owner')
        payload={'reference':'Complaint workflow','wallet':B,'incident_timestamp':1000,'asset':'native','tx_hash':TX}
        found=client.post('/api/v1/complaints',json=payload);assert found.status_code==201
        cid=found.json()['id'];candidate=found.json()['candidates'][0]
        with TestClient(app) as other:
            login(other,'intake-other')
            assert other.post(f'/api/v1/complaints/{cid}/confirm',json={'candidate_id':candidate['id']}).status_code==404
        assert client.post(f'/api/v1/complaints/{cid}/confirm',json={'candidate_id':'invented'}).status_code==422
        response=client.post(f'/api/v1/complaints/{cid}/confirm',json={'candidate_id':candidate['id']});assert response.status_code==201
        case_id=response.json()['id']
        with Session() as db:
            case=db.get(Case,case_id);assert case.request['event_index']==-1
            assert db.scalar(select(Evidence).where(Evidence.case_id==case_id))
        assert client.post(f'/api/v1/cases/{case_id}/cancel',json={}).status_code==200


def test_registry_versioning_revocation_and_role_checks():
    payload={'chain':'ETH','address':C,'name':'Controlled test VASP','kind':'EXCHANGE','source':'https://example.org/controlled-source',
             'verified_at':'2026-01-01','jurisdiction':'Test jurisdiction','compliance_contact':'test@example.org','confidence_basis':'Controlled test attribution only',
             'supporting_evidence':'Synthetic provenance for regression only; never a real attribution.','contact_source':'https://example.org/contact','contact_verified_at':'2026-01-01'}
    with TestClient(app) as client:
        login(client,'registry-reviewer')
        assert client.post('/api/v1/labels',json=payload).status_code==403
        with Session() as db:
            user=db.get(User,'registry-reviewer');user.role='ADMIN';db.commit()
        assert client.post('/api/v1/labels',json=payload).status_code==200
        assert client.post('/api/v1/labels',json={**payload,'status':'revoked'}).status_code==200
        history=client.get('/api/v1/registry/history',params={'label_id':'ETH:'+C}).json()
        assert len(history)==2 and history[0]['payload']['status']=='active' and history[1]['payload']['status']=='revoked'
        assert client.post('/api/v1/labels',json={**payload,'verified_at':'2026-02-31'}).status_code==422


def test_discovery_paths_and_continuation_principal_conservation():
    edges=[event('root',A,B,100,1),event('bc',B,C,60,2)]
    request={'tx_hash':'root','event_index':-1,'mode':'INVESTIGATION','max_hops':3,'max_nodes':10,'root_attributed_raw':'40'}
    labels=[{'id':'ETH:'+C,'chain':'ETH','address':C,'name':'Fixture exchange','kind':'EXCHANGE','source':'https://example.org','verified_at':'2026-01-01','details':{}}]
    result=trace(request,Fixture(edges),labels);data=discovery(result)
    assert result['principal_raw']=='40'
    assert data['attributed_to_vasps_raw']=='40' and data['unresolved_raw']=='0'
    assert data['endpoints'][0]['paths'][0]['event_ids']==['root','bc']
    assert data['endpoints'][0]['minimum_hops']==1
    assert sum(int(v) for v in result['remaining_attributed_raw'].values())==40


def test_monitor_deduplicates_transfer_and_vasp_alerts():
    with Session() as db:
        watch=Watch(case_id='monitor-fixture',owner='tester',state={'seen_events':['old'],'seen_exits':[]})
        db.add(watch)
        child=Case(id='monitor-child',owner='tester',reference='Fixture',mode='INVESTIGATION',request={},status='partial',result={
            'edges':[{'id':'old','to':B,'evidence_id':'e1'},{'id':'new','to':C,'evidence_id':'e2'}],
            'exits':[{'id':'ETH:'+C,'address':C}],'limitations':['Hop limit']})
        db.add(child);db.flush();process_result(db,watch,child);db.commit()
        process_result(db,watch,child);db.commit()
        rows=db.scalars(select(Alert).where(Alert.case_id==watch.case_id)).all()
        assert sorted(a.kind for a in rows)==['monitor_coverage_limited','new_observed_transfer','sourced_vasp_reached']
        assert watch.state['seen_events']==['new','old']


def test_evaluation_reports_false_attributions_and_no_unmeasured_claims():
    result=evaluate([{'expected_vasp_ids':['a','b'],'predicted_vasp_ids':['a','c'],'validation_kind':'controlled','replay_matches':True}])
    assert result['precision']==.5 and result['recall']==.5
    assert result['false_positive_endpoints']==1 and result['missed_endpoints']==1
    assert result['median_seconds_saved_on_exact_matches'] is None
    assert 'no real-case' in result['evidence_basis']

def test_worker_schedule_is_durable_and_only_one_poll_is_queued():
    from backend.investigation.monitoring import schedule_one
    from backend.investigation.store import Watch
    with Session() as db:
        # Isolate scheduler candidates within this controlled test database.
        for existing in db.scalars(select(Watch)):existing.enabled=0
        parent=Case(id='schedule-parent',owner='scheduler-owner',reference='Schedule',mode='INVESTIGATION',request={'max_hops':3},status='partial',result={'edges':[],'exits':[]})
        db.add(parent);db.add(Watch(case_id=parent.id,owner=parent.owner,next_run=0,interval=60,state={}));db.commit()
    assert schedule_one()
    with Session() as db:
        watch=db.get(Watch,'schedule-parent');child_id=watch.last_case_id
        assert db.get(Case,child_id).request['monitor_parent']=='schedule-parent'
        watch.next_run=0;db.commit()
    assert schedule_one()
    with Session() as db:
        watch=db.get(Watch,'schedule-parent');assert watch.last_case_id==child_id
        watch.enabled=0;db.get(Case,child_id).status='cancelled';db.commit()


def test_assignment_review_and_printable_report_are_permissioned_and_escaped():
    with TestClient(app) as client:
        login(client,'workflow-supervisor')
        with TestClient(app) as other:login(other,'workflow-assignee')
        with Session() as db:
            u=db.get(User,'workflow-supervisor');u.role='SUPERVISOR'
            result=trace({'tx_hash':'root','event_index':-1,'mode':'INVESTIGATION','max_hops':3,'max_nodes':10},Fixture([event('root',A,B,1,1)]))
            db.add(Case(id='review-fixture',owner='workflow-supervisor',reference='<script>alert(1)</script>',mode='INVESTIGATION',request={},status='partial',result=result));db.commit()
        assert client.post('/api/v1/cases/review-fixture/review',json={'decision':'inconclusive','note':'No independent identity evidence'}).status_code==200
        report=client.get('/api/v1/cases/review-fixture/report')
        assert report.status_code==200 and '<script>alert(1)</script>' not in report.text and '&lt;script&gt;' in report.text
        assert client.post('/api/v1/cases/review-fixture/assign',json={'username':'workflow-assignee','reason':'Assign for controlled review'}).status_code==200
        with TestClient(app) as other:
            login(other,'workflow-assignee')
            assert other.get('/api/v1/cases/review-fixture').status_code==200
            assert other.post('/api/v1/cases/review-fixture/review',json={'decision':'inconclusive','note':'Not a supervisor review'}).status_code==403
````

## File: backend/investigation/__init__.py
````python
"""Canonical investigation service. Prototype modules are not public API routes."""
````

## File: backend/investigation/auth.py
````python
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
````

## File: backend/investigation/bridges.py
````python
"""CCTP v1 exact message correspondence. No amount/time heuristic and no inferred continuation."""
from eth_abi import decode
from eth_abi.exceptions import DecodingError
from eth_utils import keccak

SENT = '0x'+keccak(text='MessageSent(bytes)').hex()
RECEIVED = '0x'+keccak(text='MessageReceived(address,uint32,uint64,bytes32,bytes)').hex()

def cctp_v1_link(source_receipt, destination_receipt, source_config, destination_config):
    if source_receipt.get('status') != '0x1' or destination_receipt.get('status') != '0x1':
        return {'status':'unresolved','reason':'Successful receipts required'}
    for sent in source_receipt.get('logs', []):
        if sent.get('address','').lower()!=source_config['address'].lower() or sent.get('topics',[]) != [SENT] or sent.get('removed'):
            continue
        try:
            message, = decode(['bytes'], bytes.fromhex(sent['data'][2:]))
            if len(message)<116 or int.from_bytes(message[:4],'big')!=0:
                continue  # v2 is not silently parsed as v1.
            src, dst = int.from_bytes(message[4:8],'big'), int.from_bytes(message[8:12],'big')
            nonce, sender, body = int.from_bytes(message[12:20],'big'), message[20:52], message[116:]
            if src != source_config['domain'] or dst != destination_config['domain']:
                continue
            for received in destination_receipt.get('logs', []):
                topics=received.get('topics',[])
                if received.get('address','').lower()!=destination_config['address'].lower() or len(topics)!=3 or topics[0]!=RECEIVED or received.get('removed'):
                    continue
                domain, received_sender, received_body = decode(['uint32','bytes32','bytes'],bytes.fromhex(received['data'][2:]))
                if domain==src and int(topics[2],16)==nonce and received_sender==sender and received_body==body:
                    return {'status':'protocol_message_matched','protocol':'CCTP_V1','message_keccak256':'0x'+keccak(message).hex(),
                            'source_domain':src,'destination_domain':dst,'nonce':str(nonce),
                            'source_tx':source_receipt['transactionHash'],'destination_tx':destination_receipt['transactionHash'],
                            'source_log_index':sent['logIndex'],'destination_log_index':received['logIndex'],
                            'message_body_hex':body.hex(),'message_sender_hex':sender.hex(),'message_recipient_hex':message[52:84].hex(),
                            'scope':'Exact protocol message correspondence; token-mint attribution and automatic cross-chain continuation are not inferred.'}
        except (ValueError, KeyError, OverflowError, DecodingError):
            continue
    return {'status':'unresolved','reason':'No matching CCTP v1 message at the configured verified transmitters'}
````

## File: backend/investigation/demo_scam_generator.py
````python
"""Deterministic large-scale scam topology generator for DEMONSTRATION mode only."""
import hashlib
import random
from backend.investigation.engine import VERSION, amount, analyze


def _addr(seed: str) -> str:
    return '0x' + hashlib.sha256(f'demo-addr:{seed}'.encode()).hexdigest()[:40]


def _tx(seed: str) -> str:
    return '0x' + hashlib.sha256(f'demo-tx:{seed}'.encode()).hexdigest()


def generate_top_tier_scam(capture, tx_hash: str, chain: str = 'ETH') -> dict:
    """Build a deterministic 2,000+ wallet, 4,000+ edge DEMONSTRATION laundering graph."""
    rng = random.Random(20261216)
    asset = '0xdac17f958d2ee523a2206206994597c13d831ec7'
    decimals = 6
    principal_raw = 4_850_000 * (10 ** decimals)  # 4,850,000 USDT
    base_ts = 1730000000
    base_block = 21_100_000

    victim = _addr('victim-0')
    drainer = _addr('syndicate-drainer-hub')

    stage_evidence: dict[int, str] = {}
    for h in range(0, 9):
        stage_evidence[h] = capture({
            'mode': 'DEMONSTRATION',
            'classification': 'simulated_transfer',
            'stage': f'hop_{h}',
            'note': 'Synthetic industrial approval-phishing topology; no real-world attribution.',
        })

    edges: list[dict] = []
    nodes: set[str] = {victim, drainer}
    tx_counter = 0

    def add_edge(sender: str, recipient: str, raw_val: int, hop: int, dt: int) -> None:
        nonlocal tx_counter
        tx_counter += 1
        nodes.add(sender)
        nodes.add(recipient)
        ts = base_ts + dt
        blk = base_block + (dt // 12)
        h = tx_hash if hop == 0 else _tx(f'{hop}:{tx_counter}')
        eid = stage_evidence[hop]
        raw_s = str(max(1, raw_val))
        edges.append({
            'id': f'DEMO:scam:{hop}:{tx_counter}',
            'tx_hash': h,
            'event_index': 0 if hop == 0 else tx_counter % 5,
            'chain': chain,
            'from': sender,
            'to': recipient,
            'raw_amount': raw_s,
            'attributed_raw': raw_s,
            'decimals': decimals,
            'asset': asset,
            'block': blk,
            'timestamp': ts,
            'order': [blk, tx_counter, 0],
            'hop_number': hop,
            'evidence_id': eid,
            'mode': 'DEMONSTRATION',
            'classification': 'simulated_transfer',
            'amount': amount(raw_s, decimals),
            'attribution': 'tracked_funds_first_upper_bound',
        })

    # Hop 0: Victim -> Drainer Hub
    add_edge(victim, drainer, principal_raw, 0, 0)

    # Hop 1: Rapid fan-out into 45 primary mule branches
    mule_count = 45
    mules = [_addr(f'mule-1-{i}') for i in range(mule_count)]
    per_mule = principal_raw // mule_count
    for i, m in enumerate(mules):
        add_edge(drainer, m, per_mule, 1, 60 + i * 3)

    # Hop 2: Automated peel chains (85% forward / 15% peeled off to secondary wallets)
    hop2_forward: list[tuple[str, int]] = []
    for i, m in enumerate(mules):
        peel_a = _addr(f'peel-2a-{i}')
        peel_b = _addr(f'peel-2b-{i}')
        fwd_val = (per_mule * 85) // 100
        peel_val = per_mule - fwd_val
        add_edge(m, peel_a, fwd_val, 2, 210 + i * 4)
        add_edge(m, peel_b, peel_val, 2, 230 + i * 4)
        hop2_forward.append((peel_a, fwd_val))

    # Hop 3-4: Shared relayer & Sybil layering (~1,600 fresh intermediary addresses)
    relayers = [_addr(f'relayer-3-{i}') for i in range(18)]
    relayer_totals = [0] * len(relayers)
    for i, (src, val) in enumerate(hop2_forward):
        r_idx = i % len(relayers)
        add_edge(src, relayers[r_idx], val, 3, 500 + i * 5)
        relayer_totals[r_idx] += val

    sybil_nodes: list[tuple[str, int]] = []
    sybil_idx = 0
    for r_idx, relayer in enumerate(relayers):
        fan = 85  # 18 * 85 = 1,530 Sybil addresses
        chunk = relayer_totals[r_idx] // fan
        for j in range(fan):
            syb = _addr(f'sybil-4-{sybil_idx}')
            sybil_idx += 1
            add_edge(relayer, syb, chunk, 4, 900 + sybil_idx)
            sybil_nodes.append((syb, chunk))

    # Hop 5: Protocol boundaries (mixers/bridges) + reconsolidation into 18 aggregation hubs
    boundary_specs = [
        (_addr('boundary-mixer-1'), 'MIXER', 'https://example.invalid/demo-mixer-1'),
        (_addr('boundary-mixer-2'), 'MIXER', 'https://example.invalid/demo-mixer-2'),
        (_addr('boundary-bridge-1'), 'BRIDGE', 'https://example.invalid/demo-bridge-1'),
        (_addr('boundary-bridge-2'), 'BRIDGE', 'https://example.invalid/demo-bridge-2'),
    ]
    boundaries = [
        {'address': addr, 'kind': kind, 'source': src, 'status': 'unresolved'}
        for addr, kind, src in boundary_specs
    ]
    stopped_branches = [
        {
            'address': addr,
            'code': 'protocol_boundary',
            'explanation': f'Simulated {kind.lower()} boundary; protocol-specific proof required.',
            'event_id': stage_evidence[5],
        }
        for addr, kind, _ in boundary_specs
    ]

    agg_hubs = [_addr(f'agg-5-{i}') for i in range(18)]
    agg_totals = [0] * len(agg_hubs)
    for i, (syb, val) in enumerate(sybil_nodes):
        if i < 40:
            b_addr = boundary_specs[i % len(boundary_specs)][0]
            add_edge(syb, b_addr, val, 5, 2800 + i * 2)
        else:
            hub_idx = i % len(agg_hubs)
            add_edge(syb, agg_hubs[hub_idx], val, 5, 2800 + i * 2)
            agg_totals[hub_idx] += val
            if i % 7 == 0:
                # Repeated counterparty / split movement for realism
                alt_hub = agg_hubs[(hub_idx + 1) % len(agg_hubs)]
                add_edge(syb, alt_hub, max(1, val // 10), 5, 2850 + i * 2)

    # Hop 6: Secondary layering into 360 consolidation wallets
    consolidation_wallets: list[tuple[str, int]] = []
    c_idx = 0
    for h_idx, hub in enumerate(agg_hubs):
        sub = 20  # 18 * 20 = 360 wallets
        sub_val = agg_totals[h_idx] // sub
        for _ in range(sub):
            cw = _addr(f'cons-6-{c_idx}')
            c_idx += 1
            add_edge(hub, cw, sub_val, 6, 6200 + c_idx * 2)
            consolidation_wallets.append((cw, sub_val))

    # Hop 7-8: Final off-ramp routing into 6 simulated VASP deposit addresses
    vasp_specs = [
        (_addr('vasp-exit-1'), 'Simulated Offshore VASP A (Demo)'),
        (_addr('vasp-exit-2'), 'Simulated Offshore VASP B (Demo)'),
        (_addr('vasp-exit-3'), 'Simulated OTC Desk C (Demo)'),
        (_addr('vasp-exit-4'), 'Simulated Exchange Hot Wallet D (Demo)'),
        (_addr('vasp-exit-5'), 'Simulated P2P Broker E (Demo)'),
        (_addr('vasp-exit-6'), 'Simulated Custodial Off-Ramp F (Demo)'),
    ]
    exits = [
        {
            'id': f'DEMO:{chain}:{addr}',
            'chain': chain,
            'address': addr,
            'name': name,
            'kind': 'EXCHANGE',
            'source': 'https://example.invalid/demo-vasp-fixture',
            'verified_at': '2026-01-01',
            'classification': 'simulated_attribution',
            'customer_identity': 'simulated / not established',
            'account_balance': None,
            'details': {'status': 'demonstration_fixture', 'jurisdiction': 'Simulated'},
        }
        for addr, name in vasp_specs
    ]

    for i, (cw, val) in enumerate(consolidation_wallets):
        deposit_proxy = _addr(f'deposit-7-{i}')
        vasp_addr = vasp_specs[i % len(vasp_specs)][0]
        add_edge(cw, deposit_proxy, val, 7, 7500 + i * 3)
        add_edge(deposit_proxy, vasp_addr, val, 8, 7600 + i * 3)

    findings = analyze(edges)
    # Keep findings bounded to top 120 most significant entries so UI & JSON stay snappy
    if len(findings) > 120:
        findings = findings[:120]

    return {
        'version': VERSION,
        'mode': 'DEMONSTRATION',
        'chain': chain,
        'asset': asset,
        'principal_raw': str(principal_raw),
        'decimals': decimals,
        'incident': {
            'id': edges[0]['id'],
            'tx_hash': tx_hash,
            'from': victim,
            'to': drainer,
            'asset': asset,
            'decimals': decimals,
            'raw_amount': str(principal_raw),
            'timestamp': base_ts,
        },
        'nodes': sorted(nodes),
        'edges': edges,
        'findings': findings,
        'exits': exits,
        'boundaries': boundaries,
        'coverage': 'complete_within_scope',
        'stopped_branches': stopped_branches,
        'limitations': [
            'DEMONSTRATION fixture: simulated 8-hop industrial approval-phishing topology; no real chain evidence or real VASP attribution.'
        ],
        'attribution_method': 'tracked_funds_first_upper_bound',
        'attribution_explanation': (
            'Simulated multi-stage laundering topology (4,850,000 USDT across 8 hops). '
            'Every edge is tagged mode=DEMONSTRATION and classification=simulated_transfer.'
        ),
        'remaining_attributed_raw': {},
    }
````

## File: backend/investigation/discovery.py
````python
"""Explain reached VASPs from persisted, causally allocated transfers."""
from backend.investigation.engine import amount

def discovery(result):
    edges={e['id']:e for e in result.get('edges',[])}
    endpoints=[]
    for label in result.get('exits',[]):
        incoming=[e for e in edges.values() if e['to']==label['address'] and int(e['attributed_raw'])>0]
        paths=[]
        for event in incoming:
            allocations=event.get('allocation_paths') or ([{'raw_amount':event['attributed_raw'],'event_ids':[event['id']]}] if event['hop_number']==0 else [])
            for allocation in allocations:
                path=[edges[eid] for eid in allocation['event_ids'] if eid in edges]
                paths.append({'event_ids':allocation['event_ids'],'addresses':[path[0]['from']]+[e['to'] for e in path] if path else [],
                              'evidence_ids':list(dict.fromkeys(e['evidence_id'] for e in path)), 'amount':amount(allocation['raw_amount'],result['decimals']),
                              'raw_amount':allocation['raw_amount'],'hops':len(path)-1})
        raw=sum(int(e['attributed_raw']) for e in incoming)
        endpoints.append({**label,'asset':result['asset'],'chain':result['chain'],'amount':amount(raw,result['decimals']),
                          'attributed_raw':str(raw),'paths':paths,'minimum_hops':min((p['hops'] for p in paths),default=min((e['hop_number'] for e in incoming),default=None)),
                          'event_ids':[e['id'] for e in incoming], 'evidence_ids':sorted({e['evidence_id'] for e in incoming}),
                          'path_coverage':'available' if paths else 'legacy_result_requires_rerun'})
    endpoints.sort(key=lambda e:(e['minimum_hops'] if e['minimum_hops'] is not None else 999,e['id']))
    total=sum(int(e['attributed_raw']) for e in endpoints)
    recommendations=[]
    for endpoint in endpoints:
        recommendations.append({'kind':'vasp_followup','text':f"Review the attribution source for {endpoint['name']}, then prepare an authorized preservation/information request using its verified contact. Customer identity remains unconfirmed.", 'evidence_ids':endpoint['evidence_ids']})
    if not endpoints:recommendations.append({'kind':'unresolved','text':'No reviewed VASP endpoint was established. Review unexplored branches and attribution coverage; do not guess an exchange.','evidence_ids':[]})
    if any('Hop budget' in x or 'Node budget' in x for x in result.get('limitations',[])):
        recommendations.append({'kind':'expand_scope','text':'Tracing stopped at configured limits. Consider a new investigation with a larger justified hop/node budget.','evidence_ids':[]})
    for boundary in result.get('boundaries',[]):
        recommendations.append({'kind':'protocol_evidence','text':f"Unresolved {boundary['kind']} at {boundary['address']}: obtain protocol-specific evidence before continuing.",'evidence_ids':[]})
    return {'definition':'Nearest means fewest supported downstream transfers from the selected incident, within the examined scope. All reached labelled branches are reported.',
            'endpoints':endpoints,'attributed_to_vasps_raw':str(total),'asset':result.get('asset'),'coverage':result.get('coverage'),
            'unresolved_raw':str(max(0,int(result.get('principal_raw','0'))-total)),
            'limitations':result.get('limitations',[]),'recommendations':recommendations,
            'warning':'Amounts are attribution upper bounds, not current balances, customer identities, recovered funds or confirmed loss.'}
````

## File: backend/investigation/engine.py
````python
"""Chronological, single-asset tracked-funds-first attribution (an inference, not ownership proof)."""
import heapq
from collections import defaultdict, deque
from backend.investigation.providers import Unavailable, BudgetExhausted, RetryableUnavailable

VERSION = 'tracex-investigation-3.2'

def amount(raw, decimals):
    # Integer formatting avoids Decimal context rounding for uint256 token quantities.
    value = str(int(raw)).zfill(decimals+1)
    return value if decimals == 0 else value[:-decimals] + '.' + value[-decimals:]

def analyze(edges):
    findings = []
    outgoing, incoming = defaultdict(list), defaultdict(list)
    for edge in edges:
        outgoing[edge['from']].append(edge)
        incoming[edge['to']].append(edge)
    for direction, groups, endpoint in [('fan_out', outgoing, 'to'), ('fan_in', incoming, 'from')]:
        for address, group in sorted(groups.items()):
            peers = {e[endpoint] for e in group}
            if len(peers) >= 3:
                findings.append({'rule': direction, 'classification': 'observation', 'address': address,
                                 'explanation': f'{len(peers)} distinct counterparties observed; this does not establish common control.',
                                 'evidence_ids': [e['evidence_id'] for e in group]})
    pairs = defaultdict(list)
    for edge in edges:
        pairs[(edge['from'], edge['to'])].append(edge)
    for pair, group in sorted(pairs.items()):
        if len(group) > 1:
            findings.append({'rule': 'repeated_counterparty', 'classification': 'observation',
                             'address': pair[0], 'explanation': f'{len(group)} distinct events to {pair[1]}.',
                             'evidence_ids': [e['evidence_id'] for e in group]})
    for funder, group in sorted(outgoing.items()):
        peers = sorted({e['to'] for e in group if int(e.get('raw_amount', '0')) > 0 and e['to'] != funder})
        if len(peers) >= 2:
            findings.append({'rule': 'shared_funding', 'classification': 'inference', 'address': funder,
                             'related_addresses': peers,
                             'explanation': 'These addresses received the traced asset from the same sender. Shared funding can arise from services or unrelated customers and does not establish common control. Scope is this incident graph only, not gas-funder history.',
                             'evidence_ids': sorted({e['evidence_id'] for e in group})})
    for wallet in sorted(set(incoming) & set(outgoing)):
        for entry in incoming[wallet]:
            candidates = [e for e in outgoing[wallet] if 0 <= e['timestamp']-entry['timestamp'] <= 300]
            if candidates:
                findings.append({'rule': 'temporal_proximity', 'classification': 'inference', 'address': wallet,
                                 'explanation': 'Outgoing movement within 5 minutes of an incoming event. Temporal proximity is not proof of intent or common ownership.',
                                 'evidence_ids': [entry['evidence_id'], *[e['evidence_id'] for e in candidates]]})
                break
    return findings

def trace(request, provider, labels=(), checkpoint=None):
    candidates = [checkpoint['root']] if checkpoint else provider.events(request['tx_hash'])
    root = next((e for e in candidates if e['event_index'] == request['event_index']), None)
    if root is None:
        raise Unavailable('Selected incident transfer is unavailable, unsuccessful, or not a supported transfer event')
    provider.focus_asset = root['asset']
    expected=request.get('expected_root')
    if expected and any(str(root.get(k))!=str(v) for k,v in expected.items()):
        raise Unavailable('Confirmed transfer changed from preserved selection/protocol proof; review required')
    principal=int(request.get('root_attributed_raw',root['raw_amount']))
    if not 0 <= principal <= int(root['raw_amount']):
        raise ValueError('Continuation principal exceeds observed transfer')
    end = request.get('end_timestamp')
    if end is not None and end < root['timestamp']:
        raise ValueError('End time precedes incident transfer')
    reasons, edges, nodes = set(), [], {root['from'], root['to']}
    root = {**root, 'hop_number': 0, 'attributed_raw': str(principal), 'attribution': 'supported_continuation' if 'root_attributed_raw' in request else 'reported_incident',
            'amount': amount(root['raw_amount'], root['decimals'])}
    edges.append(root)
    lots = defaultdict(deque)
    lots[root['to']].append([principal, 0, root['order'], [root['id']]])
    pending, scheduled, expanded = [], {root['id']}, set()
    by_address = {l['address']: l for l in labels if l['chain'] == root['chain']}
    exits, boundaries = [], []
    stopped_branches = []
    active_scan = None
    if checkpoint:
        reasons = set(checkpoint['reasons'])
        edges, nodes = checkpoint['edges'], set(checkpoint['nodes'])
        lots = defaultdict(deque, {a:deque(values) for a,values in checkpoint['lots'].items()})
        pending = [(tuple(order), eid, event) for order,eid,event in checkpoint['pending']]
        heapq.heapify(pending)
        scheduled, expanded = set(checkpoint['scheduled']), set(checkpoint['expanded'])
        exits, boundaries = checkpoint['exits'], checkpoint['boundaries']
        stopped_branches = checkpoint.get('stopped_branches', [])
        active_scan = checkpoint['active_scan']
        provider.reasons.update(checkpoint['provider_reasons'])
        provider.scan_cursors = checkpoint.get('scan_cursors', {})
        provider.coverage_gaps = checkpoint.get('provider_coverage_gaps', [])
        if checkpoint.get('snapshot_block') is not None:
            provider.snapshot_block = checkpoint['snapshot_block']

    def frontier():
        # A partially scanned address must finish before the heap advances.
        return {'root': root, 'reasons':sorted(reasons), 'edges':edges, 'nodes':sorted(nodes),
                'lots':{a:list(values) for a,values in lots.items()}, 'pending':pending,
                'scheduled':sorted(scheduled), 'expanded':sorted(expanded - {active_scan[0]}),
                'exits':exits, 'boundaries':boundaries, 'active_scan':active_scan,
                'stopped_branches':stopped_branches,'provider_coverage_gaps':getattr(provider,'coverage_gaps',[]),
                'provider_reasons':sorted(provider.reasons),
                'scan_cursors':getattr(provider,'scan_cursors',{}),
                'snapshot_block':getattr(provider,'snapshot_block',None)}

    def stopped(address, code, explanation, event_id=None):
        entry={'address':address,'code':code,'explanation':explanation,'event_id':event_id}
        if entry not in stopped_branches:stopped_branches.append(entry)

    def snapshot(in_progress=False):
        limitations = reasons | provider.reasons
        if in_progress:
            limitations = limitations | {'Investigation is still running; displayed paths are provisional'}
        return {'version': VERSION, 'mode': request['mode'], 'chain': root['chain'], 'asset': root['asset'],
                'principal_raw': str(principal), 'decimals': root['decimals'], 'incident': root,
                'nodes': sorted(nodes), 'edges': list(edges), 'findings': analyze(edges), 'exits': list(exits),
                'boundaries': list(boundaries), 'coverage': 'partial' if limitations else 'complete_within_scope',
                'stopped_branches':list(stopped_branches),
                'limitations': sorted(limitations), 'attribution_method': 'tracked_funds_first_upper_bound',
                'attribution_explanation': 'Only the reported asset is followed. Tracked funds are allocated before untracked funds. This is an upper-bound investigative hypothesis, not a claim of ownership, criminality, or complete FIFO accounting.',
                'remaining_attributed_raw': {a: str(sum(l[0] for l in ls)) for a, ls in lots.items()}}

    def publish():
        if getattr(provider, 'progress', None):
            provider.progress(snapshot(in_progress=True))

    def expand(address, depth):
        nonlocal active_scan
        if address in expanded:
            return
        expanded.add(address)
        label = by_address.get(address)
        if label:
            if label['kind'] == 'EXCHANGE':
                exits.append({**label, 'classification': 'sourced_address_attribution',
                              'customer_identity': 'not established', 'account_balance': None})
                return
            if label['kind'] in ('BRIDGE', 'MIXER'):
                boundaries.append({'address': address, 'kind': label['kind'], 'source': label['source'], 'status': 'unresolved'})
                reasons.add(f"Unresolved {label['kind'].lower()} boundary at {address}")
                stopped(address,'protocol_boundary','Protocol-specific evidence is required before continuation')
                return
        if depth >= request['max_hops']:
            reasons.add('Hop budget reached; downstream activity not examined')
            stopped(address,'hop_limit','Downstream depth limit reached; later activity was not examined')
            return
        try:
            active_scan = [address, depth]
            for event in provider.outgoing(address, root):
                if event['id'] in scheduled or event['asset'] != root['asset'] or event['chain'] != root['chain']:
                    continue
                if event['decimals'] != root['decimals']:
                    reasons.add('Asset decimal metadata changed; event excluded')
                    continue
                if event['order'] <= root['order'] or (end is not None and event['timestamp'] > end):
                    continue
                if root['chain'] == 'TRON' and event['block'] <= root['block']:
                    continue
                scheduled.add(event['id'])
                heapq.heappush(pending, (tuple(event['order']), event['id'], event))
            for gap in getattr(provider,'coverage_gaps',[]):
                if gap['address']==address:stopped(address,'history_limit',gap['reason'])
        except (BudgetExhausted, RetryableUnavailable) as exc:
            exc.partial_result = snapshot(in_progress=True)
            exc.checkpoint = frontier()
            raise
        except Unavailable as exc:
            reasons.add(str(exc))
            stopped(address,'provider_unavailable',str(exc))
        active_scan = None

    publish()
    if checkpoint and active_scan:
        expand(*active_scan)
    elif principal > 0:
        expand(root['to'], 0)
    while pending:
        _, _, event = heapq.heappop(pending)
        sender, recipient = event['from'], event['to']
        eligible = [lot for lot in lots[sender] if lot[0] and lot[2] < event['order']
                    and (root['chain'] != 'TRON' or lot[2][0] < event['block'])]
        if not eligible:
            continue
        raw = int(event['raw_amount'])
        if recipient not in nodes and len(nodes) >= request['max_nodes']:
            reasons.add('Node budget reached')
            stopped(sender,'node_limit','Address limit reached; this transfer and remaining queued activity were not processed',event['id'])
            break
        if len(edges) >= 5000:
            reasons.add('Event budget reached')
            stopped(sender,'event_limit','Event limit reached; remaining queued activity was not processed',event['id'])
            break
        allocations, left = [], raw
        for lot in eligible:
            if not left:
                break
            if lot[1] >= request['max_hops']:
                reasons.add('Hop budget reached')
                continue
            used = min(left, lot[0])
            allocations.append((lot, used))
            left -= used
        attributed = sum(used for _, used in allocations)
        if raw and attributed == 0:
            continue
        depth = max((lot[1]+1 for lot, _ in allocations), default=min(l[1] for l in eligible)+1)
        if depth > request['max_hops']:
            reasons.add('Hop budget reached')
            continue
        # Consume before credit, including self-transfers; preserve each lot's hop depth.
        for lot, used in allocations:
            lot[0] -= used
        for lot, used in allocations:
            lots[recipient].append([used, lot[1]+1, event['order'], lot[3]+[event['id']]])
        edges.append({**event, 'attributed_raw': str(attributed), 'hop_number': depth,
                      'allocation_paths': [{'raw_amount':str(used),'event_ids':lot[3]+[event['id']]} for lot,used in allocations],
                      'amount': amount(event['raw_amount'], event['decimals']),
                      'attribution': 'tracked_funds_first_upper_bound'})
        nodes.add(recipient)
        publish()
        if attributed:
            expand(recipient, depth)
    reasons.update(provider.reasons)
    return snapshot()

class DemoProvider:
    """Explicit deterministic fixture; never used as a provider failure fallback."""
    reasons = {'Demonstration fixture: no real chain evidence'}
    def __init__(self, capture):
        self.capture = capture
    def events(self, tx_hash):
        record = {'id': 'DEMO:incident:0', 'tx_hash': tx_hash, 'event_index': -1, 'chain': 'ETH',
                  'from': 'demo-victim', 'to': 'demo-recipient', 'raw_amount': '1000000', 'decimals': 6,
                  'asset': 'demo-token', 'block': 1, 'timestamp': 1700000000, 'order': [1, 0, -1],
                  'mode': 'DEMONSTRATION', 'classification': 'simulated_transfer'}
        return [{**record, 'evidence_id': self.capture({'mode': 'DEMONSTRATION', 'fixture': record})}]
    def outgoing(self, address, root):
        return []
````

## File: backend/investigation/evaluation.py
````python
"""Measured evaluation from explicit ground truth; never infer accuracy from demo success."""
from statistics import median

def evaluate(records):
    tp=fp=fn=unresolved=0;times=[];savings=[];replay_pass=0;replay_total=0
    for row in records:
        expected=set(row['expected_vasp_ids']);predicted=set(row['predicted_vasp_ids'])
        tp+=len(expected&predicted);fp+=len(predicted-expected);fn+=len(expected-predicted)
        unresolved+=not bool(predicted)
        if row.get('seconds_to_first_vasp') is not None and predicted:times.append(row['seconds_to_first_vasp'])
        if row.get('manual_baseline_seconds') is not None and row.get('seconds_to_first_vasp') is not None and expected==predicted and predicted:
            savings.append(row['manual_baseline_seconds']-row['seconds_to_first_vasp'])
        if row.get('replay_matches') is not None:replay_total+=1;replay_pass+=bool(row['replay_matches'])
    independent=all(r.get('validation_kind')=='independent' and r.get('ground_truth_source') and r.get('reviewer') for r in records) and bool(records)
    return {'cases':len(records),'true_positive_endpoints':tp,'false_positive_endpoints':fp,'missed_endpoints':fn,
            'precision':tp/(tp+fp) if tp+fp else None,'recall':tp/(tp+fn) if tp+fn else None,
            'unresolved_cases':unresolved,'median_seconds_to_first_vasp':median(times) if times else None,
            'median_seconds_saved_on_exact_matches':median(savings) if savings else None,
            'replay_match_rate':replay_pass/replay_total if replay_total else None,
            'evidence_basis':'declared independent dataset; provenance still requires review' if independent else 'controlled/mixed/unverified dataset; no real-case benefit claim',
            'risk_detection':'Not evaluated by VASP attribution metrics; requires separately labelled typology data'}
````

## File: backend/investigation/intake.py
````python
"""Complaint discovery: identify candidate transfers, never choose an incident implicitly."""
import os
import re
from decimal import Decimal
from typing import Literal
from pydantic import BaseModel, Field, model_validator, field_validator
from backend.investigation.providers import CHAINS, Unavailable
from backend.investigation.engine import amount

class Intake(BaseModel):
    reference: str = Field(min_length=1,max_length=160)
    wallet: str
    chain: Literal['ETH','POLYGON','BSC','TRON']='ETH'
    incident_timestamp: int = Field(ge=0)
    window_hours: int = Field(default=24,ge=1,le=168)
    asset: str = Field(default='native',max_length=80)
    amount: str | None = Field(default=None,pattern=r'^\d{1,78}(\.\d{1,30})?$')
    tx_hash: str | None = None
    direction: Literal['received','sent','either']='received'
    source_system: Literal['manual','authorized_import']='manual'
    external_reference: str | None = Field(default=None,max_length=160)

    @field_validator('reference','wallet','asset','amount','tx_hash','external_reference',mode='before')
    @classmethod
    def trim_pasted_text(cls,value,info):
        if isinstance(value,str):
            value=value.strip()
            if not value and info.field_name in ('amount','tx_hash','external_reference'):
                return None
        return value

    @model_validator(mode='after')
    def normalize(self):
        pattern=r'T[1-9A-HJ-NP-Za-km-z]{33}' if self.chain=='TRON' else r'0x[a-fA-F0-9]{40}'
        if not re.fullmatch(pattern,self.wallet):raise ValueError('Invalid wallet address for selected chain')
        if self.chain!='TRON':self.wallet=self.wallet.lower()
        native={'ETH':'ETH','POLYGON':'POL','BSC':'BNB','TRON':'TRX'}[self.chain]
        if self.asset.lower()=='any':self.asset='any'
        elif self.asset.lower()=='native' or self.asset.upper()==native:self.asset='native'
        elif not re.fullmatch(pattern,self.asset):raise ValueError('For tokens supply the contract address; symbols alone are ambiguous')
        elif self.chain!='TRON':self.asset=self.asset.lower()
        if self.tx_hash:
            if not re.fullmatch(r'(0x)?[a-fA-F0-9]{64}',self.tx_hash):raise ValueError('Invalid transaction hash')
            self.tx_hash=self.tx_hash.lower().removeprefix('0x')
            if self.chain!='TRON':self.tx_hash='0x'+self.tx_hash
        if not self.reference.strip():raise ValueError('Reference required')
        return self

def discover(payload, provider):
    if payload.asset=='any':
        combined={};limitations=[]
        for scope in ('native','tokens'):
            try:
                items,gaps=discover(payload.model_copy(update={'asset':scope}),provider)
                combined.update({item['id']:item for item in items});limitations.extend(gaps)
            except Unavailable as exc:limitations.append(f'{scope} discovery unavailable: {exc}')
        return sorted(combined.values(),key=lambda e:(e['reported_amount_matches'] is False,abs(e['timestamp']-payload.incident_timestamp),e['id'])),sorted(set(limitations))
    start=max(0,payload.incident_timestamp-payload.window_hours*3600)
    end=payload.incident_timestamp+payload.window_hours*3600
    hashes=[];limitations=[]
    if payload.tx_hash:
        hashes=[payload.tx_hash]
    elif payload.chain!='TRON':
        key=os.getenv('ETHERSCAN_API_KEY')
        if not key:raise Unavailable('ETHERSCAN_API_KEY is required for wallet discovery')
        base={'chainid':CHAINS[payload.chain][0],'apikey':key}
        def block_at(timestamp,closest):
            data,_=provider.http('GET','https://api.etherscan.io/v2/api',params={**base,'module':'block','action':'getblocknobytime','timestamp':timestamp,'closest':closest})
            if data.get('status')!='1':raise Unavailable('Unable to resolve incident time to a block')
            return int(data['result'])
        # Overlap boundary blocks, then apply exact timestamps to decoded events.
        first=block_at(start,'before');last=block_at(min(end,int(__import__('time').time())-60),'before')
        for page in range(1,provider.pages+1):
            params={**base,'module':'account','action':'txlist' if payload.asset=='native' else 'tokentx',
                    'address':payload.wallet,'startblock':first,'endblock':last,'page':page,'offset':100,'sort':'asc'}
            if payload.asset not in ('native','tokens'):params['contractaddress']=payload.asset
            data,_=provider.http('GET','https://api.etherscan.io/v2/api',params=params)
            rows=data.get('result')
            if data.get('status')=='0' and rows==[]:break
            if data.get('status')!='1' or not isinstance(rows,list):raise Unavailable('Wallet history unavailable or rate limited')
            hashes.extend(row['hash'].lower() for row in rows)
            if len(rows)<100:break
        else:limitations.append('Candidate history page limit reached')
    else:
        suffix='/trc20' if payload.asset!='native' else ''
        params={'only_confirmed':'true','limit':200,'min_timestamp':start*1000,'max_timestamp':end*1000,'order_by':'block_timestamp,asc'}
        if suffix and payload.asset!='tokens':params['contract_address']=payload.asset
        for _ in range(provider.pages):
            data,_=provider.call(f'/v1/accounts/{payload.wallet}/transactions{suffix}',params=params.copy())
            if not data.get('success'):raise Unavailable('TRON history unavailable')
            rows=data.get('data',[])
            hashes.extend(row.get('transaction_id') or row.get('txID') for row in rows)
            fingerprint=data.get('meta',{}).get('fingerprint')
            if not fingerprint or not rows:break
            params['fingerprint']=fingerprint
        else:limitations.append('Candidate history page limit reached')
    candidates=[]
    unique=list(dict.fromkeys(hashes))
    if len(unique)>100:limitations.append('Candidate receipt limit reached (100 transactions)')
    for tx in unique[:100]:
        try:
            events=provider.events(tx)
        except Unavailable as exc:
            limitations.append(str(exc));continue
        for event in events:
            matches=(event['to']==payload.wallet if payload.direction=='received' else event['from']==payload.wallet if payload.direction=='sent' else payload.wallet in (event['from'],event['to']))
            asset_match=(event['asset']!='native') if payload.asset=='tokens' else event['asset']==payload.asset
            if not matches or not asset_match or not start<=event['timestamp']<=end:continue
            formatted=amount(event['raw_amount'],event['decimals'])
            candidates.append({**event,'amount':formatted,'reported_amount_matches':None if payload.amount is None else Decimal(formatted)==Decimal(payload.amount),
                               'seconds_from_reported_time':abs(event['timestamp']-payload.incident_timestamp)})
    return sorted(candidates,key=lambda e:(e['reported_amount_matches'] is False,abs(e['timestamp']-payload.incident_timestamp),e['id'])),sorted(set(limitations)|provider.reasons)
````

## File: backend/investigation/monitoring.py
````python
"""Durable periodic monitoring. Each poll creates a separate evidence-preserving case."""
import time
import uuid
from sqlalchemy import select, update
from backend.investigation.store import Session, Watch, Alert, Case, audit, digest

def process_result(db,watch,case):
    state=dict(watch.state or {})
    if state.get('processed_case')==case.id:return
    def alert(kind,identity,payload):
        aid=digest({'watch':watch.case_id,'kind':kind,'identity':identity})
        if not db.get(Alert,aid):db.add(Alert(id=aid,case_id=watch.case_id,kind=kind,payload={'followup_case_id':case.id,**payload}))
    if case.result:
        seen=set(state.get('seen_events',[]));exits=set(state.get('seen_exits',[]))
        for event in case.result['edges']:
            if event['id'] not in seen:
                alert('new_observed_transfer',event['id'],{'event':event,'meaning':'Newly observed within monitored scope; not a fraud verdict'})
            seen.add(event['id'])
        for endpoint in case.result['exits']:
            if endpoint['id'] not in exits:
                supporting=[e for e in case.result['edges'] if e['to']==endpoint['address']]
                alert('sourced_vasp_reached',endpoint['id'],{'endpoint':endpoint,'evidence_ids':[e['evidence_id'] for e in supporting],'meaning':'Reviewed address attribution, not confirmed customer identity'})
            exits.add(endpoint['id'])
        current_ids={e['id'] for e in case.result['edges']}
        missing=set(state.get('previous_events',state.get('seen_events',[])))-current_ids
        if missing:alert('coverage_changed',case.id,{'missing_previously_observed_events':sorted(missing),'meaning':'Possible provider coverage change or chain revision; review preserved evidence. No deletion or automatic retraction.'})
        state.update(seen_events=sorted(seen),seen_exits=sorted(exits),previous_events=sorted(current_ids),limitations=case.result.get('limitations',[]))
        limitations=case.result.get('limitations',[])
        if limitations:
            alert('monitor_coverage_limited',digest(limitations),{'limitations':limitations,'meaning':'Monitoring is bounded; no alert does not mean no movement'})
        if len(seen)>50000:
            watch.enabled=0;alert('monitor_limit',case.id,{'reason':'50,000 event monitoring budget reached; review and create a new scope'})
    else:
        alert('monitor_unavailable',case.id,{'error':case.error or case.status})
    state['processed_case']=case.id;state['last_checked']=time.time();watch.state=state
    audit(db,watch.case_id,'monitor','monitor_result',{'case_id':case.id,'status':case.status})

def schedule_one():
    now=time.time()
    with Session() as db:
        watch=db.scalar(select(Watch).where(Watch.enabled==1,Watch.next_run<=now).order_by(Watch.next_run).limit(1))
        if not watch:return False
        token=str(uuid.uuid4())
        changed=db.execute(update(Watch).where(Watch.case_id==watch.case_id,Watch.next_run<=now,Watch.enabled==1).values(next_run=now+240,lease=token))
        if changed.rowcount!=1:db.rollback();return False
        db.commit();watch=db.get(Watch,watch.case_id,populate_existing=True)
        original=db.get(Case,watch.case_id)
        if not original:watch.enabled=0;db.commit();return True
        last=db.get(Case,watch.last_case_id) if watch.last_case_id else None
        if last and last.status in ('queued','running'):
            watch.next_run=now+30;db.commit();return True
        if last:process_result(db,watch,last)
        if not watch.enabled:db.commit();return True
        # Polling is bounded by the original case budgets and provider confirmations.
        if len(db.scalars(select(Case).where(Case.owner==original.owner,Case.status.in_(['queued','running']))).all())>=3:
            watch.next_run=now+60;db.commit();return True
        request=dict(original.request);request['monitor_parent']=original.id
        child=Case(id=str(uuid.uuid4()),owner=original.owner,reference=original.reference+' [monitor]',mode='INVESTIGATION',request=request,status='queued')
        db.add(child);watch.last_case_id=child.id;watch.next_run=now+watch.interval
        audit(db,original.id,'monitor','monitor_poll_queued',{'followup_case_id':child.id})
        audit(db,child.id,'monitor','case_created',{'parent_case_id':original.id,'request':request})
        db.commit();return True
````

## File: backend/investigation/movements.py
````python
"""Strict supported movement decoders. Unsupported routes stay unresolved."""
from eth_abi import decode
from eth_utils import keccak
from backend.investigation.providers import TRANSFER
SWAP='0x'+keccak(text='Swap(address,uint256,uint256,uint256,uint256,address)').hex()
ZERO='0x'+'0'*40

def native_calls(root):
    output=[];index=0
    def visit(frame,path=()):
        nonlocal index
        index+=1
        if frame.get('error'):return
        kind=frame.get('type','').upper()
        raw=int(frame.get('value','0x0'),16)
        if path and kind in ('CALL','CREATE','CREATE2','SELFDESTRUCT') and raw>0 and frame.get('from') and frame.get('to'):
            output.append({'index':1_000_000_000+index,'from':frame['from'].lower(),'to':frame['to'].lower(),'raw_amount':str(raw),'call_path':list(path)})
        for child_index,child in enumerate(frame.get('calls',[])):visit(child,path+(child_index,))
    visit(root)
    return output

def transfer_logs(receipt):
    result=[]
    for log in receipt.get('logs',[]):
        topics=log.get('topics',[])
        if log.get('removed') or len(topics)!=3 or topics[0].lower()!=TRANSFER:continue
        result.append({'index':int(log['logIndex'],16),'token':log['address'].lower(),'from':'0x'+topics[1][-40:].lower(),'to':'0x'+topics[2][-40:].lower(),'amount':int(log['data'],16)})
    return result

def v2_swap(receipt,edge,pool_config):
    """Only one registered pair and a direct same-wallet token-in/token-out route."""
    if receipt.get('status')!='0x1':raise ValueError('Successful receipt required')
    pool=edge['to'];token0=pool_config['token0'].lower();token1=pool_config['token1'].lower()
    logs=transfer_logs(receipt)
    swaps=[l for l in receipt.get('logs',[]) if l['address'].lower()==pool and l.get('topics',[None])[0]==SWAP and not l.get('removed')]
    if len(swaps)!=1:raise ValueError('Exactly one registered pool swap is supported')
    swap=swaps[0]
    if len(swap['topics'])!=3:raise ValueError('Malformed swap topics')
    a,b,c,d=decode(['uint256']*4,bytes.fromhex(swap['data'][2:]))
    if a>0 and b==0 and c==0 and d>0:incoming,outgoing,quantity,received=token0,token1,a,d
    elif b>0 and a==0 and d==0 and c>0:incoming,outgoing,quantity,received=token1,token0,b,c
    else:raise ValueError('Multi-sided/flash liquidity movement is unsupported')
    recipient='0x'+swap['topics'][2][-40:].lower()
    if recipient!=edge['from'] or edge['asset']!=incoming or int(edge['raw_amount'])!=quantity:raise ValueError('Only direct same-wallet swaps with exact input evidence are supported')
    ins=[l for l in logs if l['token']==incoming and l['to']==pool]
    outs=[l for l in logs if l['token']==outgoing and l['from']==pool]
    if len(ins)!=1 or len(outs)!=1 or ins[0]['index']!=edge['event_index'] or outs[0]['to']!=recipient or outs[0]['amount']!=received:
        raise ValueError('Ambiguous, fee-on-transfer or routed swap cannot be attributed')
    tracked=int(edge['attributed_raw'])
    if not 0<tracked<=quantity:raise ValueError('No valid attributed input')
    # Proportional upper bound, rounding up by at most one output base unit.
    cap=min(received,(received*tracked+quantity-1)//quantity)
    return {'protocol':'UNISWAP_V2_DIRECT','event_index':outs[0]['index'],'asset':outgoing,'root_attributed_raw':str(cap),
            'observed_output_raw':str(received),'input_attributed_raw':str(tracked),'input_observed_raw':str(quantity),
            'method':'proportional upper bound, rounded up to one output base unit','registry':pool_config}

def cctp_mint(proof,source_edges,destination_receipt,source_config,destination_config):
    if destination_receipt.get('status')!='0x1':raise ValueError('Successful destination receipt required')
    if proof.get('status')!='protocol_message_matched':raise ValueError('Exact protocol message match required')
    body=bytes.fromhex(proof['message_body_hex'])
    if len(body)!=132 or int.from_bytes(body[:4],'big')!=0:raise ValueError('Unsupported CCTP burn message')
    # Bind generic transmitter messages to reviewed token messengers and tokens.
    sender='0x'+proof['message_sender_hex'][-40:]
    recipient='0x'+proof['message_recipient_hex'][-40:]
    if sender!=source_config['messenger'].lower() or recipient!=destination_config['messenger'].lower():raise ValueError('Token messenger registry mismatch')
    token='0x'+body[4:36].hex()[-40:];owner='0x'+body[100:132].hex()[-40:]
    target='0x'+body[36:68].hex()[-40:];value=int.from_bytes(body[68:100],'big')
    if token!=source_config['token'].lower():raise ValueError('Source token registry mismatch')
    candidates=[e for e in source_edges if e['tx_hash']==proof['source_tx'] and e['asset']==token and e['from']==owner and e['to']==ZERO and int(e['raw_amount'])==value and int(e['attributed_raw'])>0]
    mints=[l for l in transfer_logs(destination_receipt) if l['token']==destination_config['token'].lower() and l['from']==ZERO and l['to']==target and l['amount']==value]
    if len(candidates)!=1 or len(mints)!=1:raise ValueError('Unique attributed burn and exact mint required; this crossing remains unresolved')
    return {'protocol':'CCTP_V1_BURN_MINT','event_index':mints[0]['index'],'asset':destination_config['token'].lower(),
            'expected_decimals':candidates[0]['decimals'],
            'root_attributed_raw':candidates[0]['attributed_raw'],'source_event_id':candidates[0]['id'],
            'observed_output_raw':str(value),'method':'Exact verified burn/mint message, carrying only the attributed input base units',
            'source_registry':source_config,'destination_registry':destination_config}
````

## File: backend/investigation/registry.py
````python
"""Reviewed attribution records and conflict-aware bulk staging; never a guessed label feed."""
import uuid
import re
from datetime import date, datetime, timedelta, timezone
from fastapi import HTTPException
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select
from backend.investigation.store import Label, LabelVersion, digest, audit


def today():
    return datetime.now(timezone.utc).date()


class LabelInput(BaseModel):
    chain: str = Field(pattern='^(ETH|POLYGON|BSC|TRON)$')
    address: str = Field(min_length=34, max_length=42)
    name: str = Field(min_length=1, max_length=160)
    kind: str = Field(pattern='^(EXCHANGE|BRIDGE|MIXER)$')
    source: str = Field(pattern=r'^https://', max_length=2000)
    verified_at: str
    jurisdiction: str = Field(min_length=1,max_length=160)
    compliance_contact: str = Field(min_length=1,max_length=300)
    confidence_basis: str = Field(min_length=10,max_length=2000)
    supporting_evidence: str = Field(min_length=20,max_length=50000)
    contact_source: str = Field(pattern=r'^https://',max_length=2000)
    contact_verified_at: str
    review_due_at: str | None = None
    status: str = Field(default='active',pattern='^(active|revoked)$')

    @model_validator(mode='after')
    def validate_review(self):
        self.address=self.address.strip() if self.chain=='TRON' else self.address.strip().lower()
        if not re.fullmatch(r'T[1-9A-HJ-NP-Za-km-z]{33}' if self.chain=='TRON' else r'0x[a-f0-9]{40}',self.address):
            raise ValueError('Invalid chain address')
        verified,contact=date.fromisoformat(self.verified_at),date.fromisoformat(self.contact_verified_at)
        if max(verified,contact)>today():raise ValueError('Verification dates cannot be in the future')
        if not self.review_due_at:self.review_due_at=(verified+timedelta(days=365)).isoformat()
        due=date.fromisoformat(self.review_due_at)
        if due<verified:raise ValueError('Review due date cannot precede verification')
        if self.status=='active' and due<today():raise ValueError('Expired attribution must be reviewed before activation')
        return self


def eligibility(label,at=None):
    at=at or today()
    if label.details.get('status')!='active':return 'revoked_or_unreviewed'
    due=label.details.get('review_due_at')
    if not due:return 'review_required'
    try:return 'expired' if date.fromisoformat(due)<at else 'active'
    except ValueError:return 'review_required'


def contact_status(label,at=None):
    try:
        verified=date.fromisoformat(label.details.get('contact_verified_at',''))
        return 'review_due' if (at or today())>verified+timedelta(days=180) else 'reviewed'
    except ValueError:return 'unreviewed'


def revision(label):
    return None if not label else digest({'name':label.name,'kind':label.kind,'source':label.source,
                                         'verified_at':label.verified_at,'details':label.details})


def save_label(db,payload,reviewer):
    data=payload.model_dump();lid=f'{payload.chain}:{payload.address}'
    previous=db.get(Label,lid)
    if previous and not db.scalar(select(LabelVersion).where(LabelVersion.label_id==lid)):
        old={'chain':previous.chain,'address':previous.address,'name':previous.name,'kind':previous.kind,
             'source':previous.source,'verified_at':previous.verified_at,'details':previous.details,'legacy_snapshot':True}
        db.add(LabelVersion(label_id=lid,payload=old,reviewer=reviewer,sha256=digest(old)))
    vid=str(uuid.uuid4())
    details={k:data[k] for k in ('jurisdiction','compliance_contact','confidence_basis','supporting_evidence',
                               'contact_source','contact_verified_at','status','review_due_at')}
    details.update(version_id=vid,reviewer=reviewer)
    db.merge(Label(id=lid,chain=payload.chain,address=payload.address,name=payload.name,kind=payload.kind,
                   source=payload.source,verified_at=payload.verified_at,details=details))
    db.add(LabelVersion(id=vid,label_id=lid,payload=data,reviewer=reviewer,sha256=digest(data)))
    audit(db,'system',reviewer,'label_reviewed',data)
    return data


class ImportInput(BaseModel):
    records:list[LabelInput]=Field(min_length=1,max_length=200)
    source_description:str=Field(min_length=20,max_length=2000)

    @model_validator(mode='after')
    def unique_addresses(self):
        identities=[(r.chain,r.address) for r in self.records]
        if len(set(identities))!=len(identities):raise ValueError('Conflicting or duplicate chain/address entries in import')
        return self

class ImportApproval(BaseModel):
    review_note:str=Field(min_length=20,max_length=4000)
````

## File: backend/investigation/replay.py
````python
"""Deterministic offline replay from preserved provider responses; network is never consulted."""
from collections import defaultdict, deque
from backend.investigation.store import canonical
from backend.investigation.providers import EVMProvider, TronProvider, Unavailable, query_identity, public_query, reusable_response
from backend.investigation.engine import trace

def replay(request, records, labels):
    responses = defaultdict(deque)
    def key(query):
        return query_identity(query)
    for record in records:
        content = record.content
        if 'query' in content:
            responses[key(content['query'])].append((content, record.id))
    class Recorded:
        replay = True
        def http(self, method, url, *, params=None, payload=None, headers=None):
            query = public_query(method, url, params, payload)
            queue = responses.get(key(query))
            if not queue:
                raise Unavailable('Recorded response missing; offline replay does not fetch replacement evidence')
            content, eid = next((item for item in queue if reusable_response(item[0])), queue[0])
            if content['status'] != 200:
                raise Unavailable(f"Provider returned HTTP {content['status']}; evidence {eid}")
            return content['response'], eid
    provider_class = type('RecordedProvider', (Recorded, TronProvider if request['chain']=='TRON' else EVMProvider), {})
    provider=provider_class(request['chain'], lambda _: None, request['max_pages'])
    provider.include_internal=request.get('include_internal',False)
    if 'evm_confirmations' in request:
        provider.confirmations=int(request['evm_confirmations'])
    provider.end_timestamp=request.get('end_timestamp')
    return trace(request, provider, labels)
````

## File: backend/requirements-test.in
````
-r requirements.in
pytest>=9.1.1,<10
httpx>=0.28.1,<1
````

## File: backend/requirements-test.txt
````
# This file was autogenerated by uv via the following command:
#    uv pip compile backend/requirements-test.in --universal --python-version 3.11 --generate-hashes -o backend/requirements-test.txt
annotated-doc==0.0.6 \
    --hash=sha256:361ca0950cc7082f53fa69e9328409f40a62c61e57e0a47e1825a08078a58a53 \
    --hash=sha256:7969bb69912085b2285849c0dcac0b4b374fd180c13cf10a87f284ffcf347bbf
    # via fastapi
annotated-types==0.8.0 \
    --hash=sha256:13b2beaad985e05e2d6407ee4c4f35590b11f8d693a258a561055cac8f64cab7 \
    --hash=sha256:f072f4d804ea359e4eaf198b1af7a8b0943881a87f31bb764f8bf219bb9419e0
    # via pydantic
anyio==4.16.0 \
    --hash=sha256:59bb03251907983d1603d27c3087ddb1e93299ea2163adcdba37899a4fb12ffb \
    --hash=sha256:c66ae634e0b8228396b801741beb3294326d4b6102f7bba4041c0dfb58c29026
    # via
    #   fastapi
    #   httpx
    #   starlette
    #   watchfiles
certifi==2026.10.23 \
    --hash=sha256:a9895e6e2758b371e0545e321a3a8fd1fcfd9829ada8824a936dfb16aaaf36cd \
    --hash=sha256:e9b54de76e530bb6cf0ccd036787103acb58fd42ba930ea8bf948ddbaa2f61d1
    # via
    #   httpcore
    #   httpx
    #   requests
charset-normalizer==3.5.2 \
    --hash=sha256:01077390b03f7988f11d700a2194e69b119741a86b1a638b1db88891e3eced8e \
    --hash=sha256:01b0c0d2262a9e28e8484a278c7e1b5d650e3ac8cf2683d2967e25899f208bdf \
    --hash=sha256:04851f73ae72b8413dddadb16a49dfee95263553741fd42d546f7d66907e6be5 \
    --hash=sha256:0521c5665880b33d603717defa76c094048900010897909952397feb3039da56 \
    --hash=sha256:0774bf9bf620249fee3e0b8b9fd3065de213be30f3aa94ce2494b3b638949e26 \
    --hash=sha256:0891b9d3903c5571c03771ca669a4b0ec5618ca722a5c957d3d29cd4e5062848 \
    --hash=sha256:0c951d5e6dd9c2ff60609476752bee49da4206adde960ebc247766937f72e718 \
    --hash=sha256:0fed1d06615f022ee3b13caf5e8b180cfea32bb2c5aded8a9d44277afc040f93 \
    --hash=sha256:114e4d0c92d618409ed82a99e22b5c5e768fe995f2973f78265f4524f49d4640 \
    --hash=sha256:11912e4bb14baae7c5d8791aa55ba0a3a03ec6729073307b0f57270abaa713d3 \
    --hash=sha256:11a4d68a6ecda3292cb1e50239e111543ba5d709bb62a6b4ea1afcfa729d8875 \
    --hash=sha256:124fbf1a8ff966d87ae05bb8bd45a71f966055ed8bba320d0c7cf450bc5f4d0e \
    --hash=sha256:1461ac396c4fdb983a675f20aa555624f0ee18ac83d832b9244ffff3d8055275 \
    --hash=sha256:1503bccbeb36d5527790c3930327704c39af22de3112f1b1666a9f3ce15ee204 \
    --hash=sha256:15bb4005af6320d259dc7593ca84a38d7fe06a421dbcf7b910ae23979101e787 \
    --hash=sha256:15c44f7edfd477b06f517a5cc317fc1707edb9de2c865f43d4b6513907473234 \
    --hash=sha256:16fa0eccf81304b79c5cd87f9271c3b85dd9dd99245e4422ae9c0dd45e0f99d3 \
    --hash=sha256:183b88127acdb4fabe59d951ab424faf1af7b63cdbb5f776186c1ea2ffcaed98 \
    --hash=sha256:195c26fb65950f8fce54e26349852b7bdd7c5f120aeefbcc440b8a20faaed4a3 \
    --hash=sha256:1afb975bd5d68d5ce9f6b6d44fdf2f7e34b895a35e95708a7a91b20a3b51d187 \
    --hash=sha256:1b4cbc7c3491ccb4aa17fcd8165649d01cf39f76de1696da8631b5f71b85401d \
    --hash=sha256:1bc0baf5ef96b6ede57d47f4b8fe4d9d84019c3bfcbeb20a41edc6a6ee341f1f \
    --hash=sha256:1c50fe28bbc2ced33386f298650d91218076c05420e6cbd790b913adc41659e7 \
    --hash=sha256:1db38f4c5496827c1a501846d64d14c3b80c7e6714e406cd7dc36a9899fa1011 \
    --hash=sha256:211d5a3eb6af8f513b8d4ca19a8c1b7accab1b5f0d3175f9826b03c1a920dc1f \
    --hash=sha256:23851fb4e1b85ed3f6c2a27b777cdfe2e19fb5b38429a8faf38c7542b7665869 \
    --hash=sha256:254eb48b9fa5ee9898a3c445825a1f340fe53712a098904b39b0bddba8ea3cb1 \
    --hash=sha256:2625388c6c754520c37abaf3b41eb34d1cc4a373f457898f08606c8e362b891d \
    --hash=sha256:281cb91036248400f4cc957495cccd44c275c2e0c5854f7e45ac5cf7dc193847 \
    --hash=sha256:28a15fdad492a99b6eccfaaed66ef3f74050680545ea61ec8b2f4c538f1f1320 \
    --hash=sha256:28b4f0d66fb834ff90f28209ac7bce77868c45d8c93e26f906709d9b7c2e1af9 \
    --hash=sha256:2a925889534b3748302dae5dead07cc13480de1dac3aea80a941b729b471ef93 \
    --hash=sha256:2b7b3bbfb4fe8ef40600792d762fbaa9057559f9d3fad209525b7a22b99e91fd \
    --hash=sha256:2c9ad19a6cfcd5ea5c0d41161d22f9df1dcc277e9bef2751391334546a314c00 \
    --hash=sha256:2cc961b171b3f3440f410489ab3573e86aea8736134ebbb40ea1338b7f0831bc \
    --hash=sha256:2ce45c6627b22c47e390bc91a41c3d13032192e699fa0bea96e9671b373d69b0 \
    --hash=sha256:2e06a3a98f916dd41d27f3105e02e7a40181c98c94b9158733d03a6f80506c09 \
    --hash=sha256:304d5463e65a35d7bb0850550e0780395395f6fcf452f04db7d5ca7cecc425ac \
    --hash=sha256:304d8e4d493af723536393eee0c689eb7813f4a474c8b479dee63f1fdd98f621 \
    --hash=sha256:30fcd120b732aa79317f08dee04d7de0847822e4cf7ee0e9f445bb958832252c \
    --hash=sha256:31f3930700408d211f13378ccbe1c40845d8da54bd0681fac3a9b5aae81c7aa8 \
    --hash=sha256:34276fd796040bf0993ab33a369aa572e6979c7aab225a88893667ad8eac8f7a \
    --hash=sha256:355ad8011081dec5412240c087a9a0c9d4d5039f3ed11a3f13e18c2b29b56c51 \
    --hash=sha256:38a873987f3be698494da8b2e3085e29da02da7b633dce73e79c699a113d7bf0 \
    --hash=sha256:39de2a259fc954455c57274dc94c79d5842774e1247a016aff30bc0efed0f4ef \
    --hash=sha256:3d14b50de6bf4d0edf857a9386836846f982b8f524e188e2e68b96d702bcf4aa \
    --hash=sha256:3d21b8b13c7592db2ac5e544a6d83187b995257472b0c9e8351b6d507ae37ed6 \
    --hash=sha256:3d31298449090ab8d47b7b1b2a555ff73cac7ed438a08b7ac160980c7ebed649 \
    --hash=sha256:3ddacd27458c45bdacd6bd6db644bfb730efbf9e830310186e3045c9c5be8fb2 \
    --hash=sha256:3df041de8887954562c9b261cba85ca0e9ded74048daf125f45edcfaa4832229 \
    --hash=sha256:40ab6bffa02ae10a0581e6c198be7d2d8ca5c2a0c64e4ed3465d766df457573e \
    --hash=sha256:4275811936e2f06feff5e598fb42a1b7ae852da8e39605211892b56b81a34efd \
    --hash=sha256:443eae2bf318abeaf6f15d785138f71fd6de770e99a92158b8b814265e079115 \
    --hash=sha256:447441e76ec720b15e64418d32e092297340387053047c7c694f579efb0ee1d9 \
    --hash=sha256:4495c5002a7b28557e7e222e77e0b661183e432b7d6d2e788101e3f240e05b8c \
    --hash=sha256:44bd4fbb29dfbeba60e7d2bd000c59e4b21ddb3cc53912b14048d37092706d7c \
    --hash=sha256:4685902cf26edf013ed7a3da0f426ebba7a00ebb9541386d835afbf002c11cab \
    --hash=sha256:498dc3188ca05a68231ac3fdbfc7f57eb67e1343c30e0fea17f8218c1599b253 \
    --hash=sha256:4c2b5031f63e331e3839b40aed2dd6f191e9c07edbde303e7876846ea1946995 \
    --hash=sha256:4d48f2d08b9de5864e2c8744d4461b862fb149a18274abc8b698c45975573438 \
    --hash=sha256:4f87960d57feabfb618e4e0af6e7371645fa26a277860739d6e5d6e0012c92f0 \
    --hash=sha256:50e3adfb96fc189eb27b1cf62d3b598b89b4bb0420d93a3d3e42e137409011be \
    --hash=sha256:51cf45226a9b588d0d2b4880c62d686934b63ab0bd79ca23ab0e9762eb27441b \
    --hash=sha256:52aa6992700996af31f375de0c6bacd402b0097fe40b53c426b9f51a90ebabc7 \
    --hash=sha256:55ea99acb17b9325618de155a0cd6a2e8f5d10be008113e1d433bbb58db543b2 \
    --hash=sha256:56bc200a365efb37383b7852e4cc5898d3b2da5987289b543956cf8cad71018a \
    --hash=sha256:588461c2e8384d309bd63e5826019b6977bc66d629b99ac8737bb795d7b2cb5a \
    --hash=sha256:58ca3755ee7ff7f59b57789ec9833c9de9ea275405cdd240eda1f193112e398a \
    --hash=sha256:58f361dcbab699cf8f42db3f47c8e7fd1036f138c23a5d08de9fde5f425a730c \
    --hash=sha256:598a11a2c7ebaa5334bf698bf29568c9c390abac6a154d8170fedecd1cea38c5 \
    --hash=sha256:59f63901b0031c3136cf64704dcb21de0bbae62ce2c9529bc39d27665463de37 \
    --hash=sha256:5cde776b7cc66e4f6c99612cea4aa7269aa65863f7a15841b2c264f103822f4e \
    --hash=sha256:5e2b6b57e9733d39f0c9fd3185efa6b8e29652c4cd8fe94180272cf6ed9a78c4 \
    --hash=sha256:5fb29fb8cd1a46c27a1bf9613ad5ec2599310d46b4025d9556404a6b6a292800 \
    --hash=sha256:6045373d5a89a5ec71afde535db987ca28e76dfa276c2d4c818265b375d4b055 \
    --hash=sha256:619799369eeef6366ed3e8755a5670f4f2f0fb6b30a0fd7264dc0fdc2357058e \
    --hash=sha256:62588a277bfb59def052abd940703fa35107152bf479781a878617d60faf8fb5 \
    --hash=sha256:62603db9a7caa0802eaa28c1c46fecd7b3a263a774069c24c3c28c302448721c \
    --hash=sha256:65cd72beeeca9d3aaea1201e5923859f308f952f9c71de93f06063c79f0f7a3b \
    --hash=sha256:68eb192d85ab8e5f6ec69c2bc6ac0179fbf04a5ac1569d12fbef74883fe102d0 \
    --hash=sha256:6bd128f206a7752ae1f2ab6c61bf8a24ba28913a10df8b14c2637b973ff97a80 \
    --hash=sha256:6be488a102b8cf28d0391d8c4ba7748938ae28b78ad901f8585520fca33ead1a \
    --hash=sha256:7218e8f32b0956cfcd048fd42d9d5779809745ca1d86113ca56f66e7ae1549c4 \
    --hash=sha256:7441d755b7ab94f8d4eb3e43ec05482d760842fd263d003a99102d742cd835e2 \
    --hash=sha256:749e97e1b32313717a565abbe321bc2190bc8b35f1a67e4cdbc7c56c8d8ffe58 \
    --hash=sha256:75a3ceed0724d625d64b86ca20aba182e4df462e04c2414fc941c0f523f06aac \
    --hash=sha256:780fbe7cab297b81dad9fb8dc5eb003c0468ffb0d9e5f65068c53a34661a96bc \
    --hash=sha256:78456a747de8dc58360ffa581f30a002baf5aa28cb262536545e91f113ed7639 \
    --hash=sha256:7967d08cf06dee78443b874f98c98036f624f3a4e73e11f9f64f5be4d25393cf \
    --hash=sha256:7a881931aa470808df94a8c380eed2bbbc76cd9dc622310f99665658c821eb6d \
    --hash=sha256:7dcd882da75ef9adf94903b1e3b9419e8aa8fb4c7396822b834b9ef7fb96954f \
    --hash=sha256:7e841fb9010836c992c9f12fcbd43a831de93a5f726fc1ccd8ca1d0268c5014c \
    --hash=sha256:7fdde2c9fd9e3eca40631e024664cf2584272cc8f96308cbe5fdfc930f51d8bc \
    --hash=sha256:8024d00c3faf3fc0c16e07a69f4405e8eac7cc0ab15f65fe6cf43827c4cf72b4 \
    --hash=sha256:80d02b6f04e92601a081dd97b23d3128033098bff5d35d392ddcc0476ea11253 \
    --hash=sha256:838dcc90063569a0448120554591a1d6c4a4ffe11babf048908793154ab86ade \
    --hash=sha256:849df64e889b2e17230d58410a03dba311a65b163508fd33679b2b737d4b7858 \
    --hash=sha256:87475fabc8d9996fd9c27debb395e642e8c838d78a00b6e932227a0e06b81e26 \
    --hash=sha256:87e50a3e7cb90af586b6c5faf23e302a970415ac73bd7bd90a515a04b427ef96 \
    --hash=sha256:89b53f3cda69831909888e0494f4fa0bcd3537e3e138dabeb620bd6ad946bae8 \
    --hash=sha256:8a893cc101149f80a653f82062ebc95b34525a2614382e1da5458fe7c6997249 \
    --hash=sha256:8b2bfab86aa71ae13aa41a6a26aab338e0db2b8bc75434b05aea89e011ff35a4 \
    --hash=sha256:8d86d6fc60743dc916eb79e2eb1ec4818e21e427731543af40a3021851174a13 \
    --hash=sha256:915563965d418f986e7e145accc592eae9e1a1be3566ff98a05d7a9ec42a76e1 \
    --hash=sha256:92888bb3187c5ba50500b00b3b310c9f2c651709d28036077680cb5255450a03 \
    --hash=sha256:93223adc95033dd47133a46ccfc316a0139176fd79085762e27202ec56018f03 \
    --hash=sha256:9373ad13ef0d2c0fb761e04e55bfdee5a08b52cef2c882c8fbe9935b1517152e \
    --hash=sha256:9409a8bf35cf78353942504b24a57de3d75b708997a1e4bd8db71ac8633ce364 \
    --hash=sha256:9b7f416ff0978e2f2249330527f0ad6fa02f4932e6199692d3b52da2048c19e4 \
    --hash=sha256:9bde855991b7e362c146535e3136a50bfaffc0487d38b33ca7e5edefc6e23849 \
    --hash=sha256:9cae88599c7219005d879f98e5ed53341e9a122af585e1091200358a3003d2a0 \
    --hash=sha256:9cf9b1a857e25c4baceeb3624e92a56df3668f398c4acba74e174d81fb4d1d3a \
    --hash=sha256:9f56f72050826f63dcee7a7f55b0a77168cb3bfc553fd405e7f8f9ece75a4036 \
    --hash=sha256:a090bb2c68df85450502e3e20d665e3a5af9c65a84d6508ed477badd49166fd3 \
    --hash=sha256:a192e2c40070d92c3ccf777e3a5c4ff515573cd2bb7ed0c537fdadbbec5bbf21 \
    --hash=sha256:a19a731138fc27d5682277d3b9df22855cea1239bce7fcec5f78f42ef2d1f3c3 \
    --hash=sha256:a66c3bc5ab1f0ff2164fc9965ddd611ff0802173f4b9d24554c563f6ab7e1d6e \
    --hash=sha256:a815775b6c38d4e0ff7bcffbeba67feded90202bb6a226b8dd35f1c855217413 \
    --hash=sha256:a89012d6d5476ee112d20d998570ed58df2260a852afb1758809cd6900411d21 \
    --hash=sha256:ae4f5fea5b8b8ccff88238cc8569303e5ee95efae67fa62922a311397a71f346 \
    --hash=sha256:b6856554c4f44d79fc2307d5768854310a8f0096e501c75637542c82292b0429 \
    --hash=sha256:b6b751274acb69d77b3323d6b7dbaa3c7fdfc1eb829b7eb61d262f32e1af9685 \
    --hash=sha256:b736353c0a625bbd5fcec108576e2385db3496f4f771f785ff32e108d3c3bc45 \
    --hash=sha256:b7fd005a73d9e657273b7a10dc71a9e03c8fb9ee6999798d6918ce095b81ac7f \
    --hash=sha256:b91363207bd9dc966a691e959bb47f64b30f7ac4b072be9968b366982f7db77c \
    --hash=sha256:ba0b1d2620edf869789c3879223f52bf2afc5d31b3cb47cc57b3a12c05e2aa9d \
    --hash=sha256:bbbfc8e28816f19d7c0f1816664980c0a9875d01b27cdf8eedddb639d9e108ad \
    --hash=sha256:bd16aabe4a02a297c23417aa17ac6299dbd8c49f673bcd645b4929b11f5a4400 \
    --hash=sha256:c0afc6800ba57ccc350374c5bd6150419915d95ce93cdbab2d783d75eaf30ecb \
    --hash=sha256:c6708715abcf3c73b99508253e961a9967f02fe536532834149574eda6de0d1c \
    --hash=sha256:c7c9ab723cde841fefb34efbad91e87f00a674b1fe1cd0784fde742bf2c154dc \
    --hash=sha256:c8f3d67aeaf55f017982b73683f0e7342ba2f6635a78f69ce89ebb26aa411e5c \
    --hash=sha256:c9790464842f85f437dbbb54417eda1e0e6bfc52dd8d22d6fd1c994b73b2dc74 \
    --hash=sha256:ca403d7e4798f525fdfc78e258820419cbbd0f0ecbab9de7840e3c017cf6b8cf \
    --hash=sha256:d008d90a7f2471519aef0c90dfbe73b3e6e4d5e66ac48e19154c17e89e98b604 \
    --hash=sha256:d19fbd981a488e22cd04883659ca6b08f50b5974f9fd7c95655ef6a043e5893f \
    --hash=sha256:d1befeed746d247c81127bb14de9dc3d30edb6e5976d34f83f86ed262b1d9105 \
    --hash=sha256:d2374b62878abb00cd8309b32af6c0b715cd02dec0ca74ef12e5069bdc64144a \
    --hash=sha256:d376bbd28b3a8999db1a103b3b388aee6f1ddeb3e51bc2172993efdcd86e064d \
    --hash=sha256:d4a7319f304a774bed22115bc891618e45f85065ab44ea6acd07d274e750519a \
    --hash=sha256:d6734d2ef8a50fbf8445c139477da401f50d62a0606bf00e20ec6d87773fefb1 \
    --hash=sha256:d760fe2a4d7c3b226cb9026d6a842868d52a7901bd98420e1baf14e80da85cf5 \
    --hash=sha256:d913de495d90407cd859d263bee2e5d1a4ed3eb6573c04e70d9ec619a7cbed7f \
    --hash=sha256:db19d07e2e0129e974a0e65d0064fc222a446cd5122c2fd4184d2af9fc734a9e \
    --hash=sha256:dca9ab98072a5a54ebacebdc45f53e645336b320c667410b061be1ca588ae709 \
    --hash=sha256:ddc7dacc8ece3a182e7f15cb862d1fd616b46d076cb1ae9dd232b2c38b655874 \
    --hash=sha256:ddf19c062bea7a0cc80f519243d2c01dd091be0cf952a0750d4ad576709559f5 \
    --hash=sha256:def79fa35ef0cef8d2accec024f4fdc7ead3012ff02f5215c783f39f03ef8cfc \
    --hash=sha256:df29a0a7107f7011e77f4eebdddec4c7331e24d787a0b21a46d63bdf7445da95 \
    --hash=sha256:e09a3942ecbdee5cce73ea9d42da82b81b72ac1bf031ce069b93b5adf4eac8cd \
    --hash=sha256:e242bb1c5e76e97dfa9e7f209a71e93a01d7f19ffdd5cfbb2e2d55b4f08f8ab0 \
    --hash=sha256:e243bd13217235fc7290c621941c3f5cc8b66e4872495be821d7436ba2fb838d \
    --hash=sha256:e2af3aad578aa6bd1384bcf4750fc285e5a9de53f40b7d41e5a0bf748edeb2b3 \
    --hash=sha256:e4e81e09c1578b8df602e3db08b0b3ea0a6947ad612f52bf8dc5ea8d47691f0c \
    --hash=sha256:e54da4baf05720032d527874d40b65fa4d7e5c6c6a43d0c3adbeffcaf275a2b3 \
    --hash=sha256:e80e6c2f55656b4824d72065abb4ddd6a525c74bd78a0aab5d9fc2cf4fb5af50 \
    --hash=sha256:ed2a239c0ea213acc1908150a3037257083c7c083128f1a4cec2ec4b97dca491 \
    --hash=sha256:ed905975ab14056a2e5eb1c376cb2e1ebc5396baf84163939c518556fccde9f5 \
    --hash=sha256:ee21e28f0430bd6dc9086c6e525d5e818a44a5ad19720c8a0ef766792f3eb5e5 \
    --hash=sha256:ee43c17b173d46a3212baa6ead3ae258eeabdae48c263a01ccf0218c366dd655 \
    --hash=sha256:ef4fcbf3327382cd4c9f540babd61248208af7b93eec4de397b4d5f58a09e288 \
    --hash=sha256:eff0ac9dbe711a4aee69bf04a83896aa9b85f19641264053a9f6d48573abb7dd \
    --hash=sha256:f0aa869112ef88429ae17820d99c3dd9504c9e9c671d3c246f3d7442cb051084 \
    --hash=sha256:f3c96f633825733f735c5a9cf21d21a257d8e1edf0b1cee0a064b9c424ca0f7d \
    --hash=sha256:f5833ad231be5eb6553de524a70f48d71b2c8563101750531e0b80184e175cd4 \
    --hash=sha256:f5ec61164adcec446f8969a3358ec3f9b26bbda3b9213e5586d219afa8df2915 \
    --hash=sha256:f7d486c83842422badd511868fd8a9a20e9407ace71564b6af47ce7e60a336c1 \
    --hash=sha256:fb9e68df06293761f9fe66ade60a9bc6d0f5e42b8acf2939a9158af86ab0e5bd \
    --hash=sha256:fc14a032f813bf5fe624d991960ea83e9715adc27e4c1830a2361eb1d02ac341 \
    --hash=sha256:fcff63213e8e6e47770541a4607175404f47cbb3ebea7b6058cc82d524a0e424 \
    --hash=sha256:fd1fbe0f116b6e55da77aca2c6ddcddcfac2186cbf78bdebf40fc156efca389d \
    --hash=sha256:fe9753dfee015c570d73df76f899f18444d41388bffcde097deba51c4fadbb9f
    # via requests
click==8.5.1 \
    --hash=sha256:8bb5376d2006950386f8c6427613334a2acadc5f559cb80e638d00b4df957e37 \
    --hash=sha256:9bbfada76703fd1d784b83eea012e3e8c6a001a876543ef104fa56aaaeb072b4
    # via uvicorn
colorama==0.4.6 ; sys_platform == 'win32' \
    --hash=sha256:08695f5cb7ed6e0531a20572697297273c47b8cae5a63ffc6d6ed5c201be6e44 \
    --hash=sha256:4f1d9991f5acc0ca119f9d443620b77f9d6b33703e51011c16baf57afb285fc6
    # via pytest
cytoolz==1.2.0 ; implementation_name == 'cpython' \
    --hash=sha256:014accc95d06d7ef5040f482567dd4833d8ecfc99c2c3503594d860d80b4e055 \
    --hash=sha256:018ac56c3263b1d258c5f2be0473494a2a3cc6e3c1568a609adedfb28d93bf41 \
    --hash=sha256:023f62bd5cc9324da6f837386a8e5f960b576063ebaa75ebd2ec54a5c8e9f9d1 \
    --hash=sha256:0240efe4710e274b76594c1a04c47819ace3cc6c0a8281d6c885562bd52aa1da \
    --hash=sha256:0298a3eb3b6f9b441cab463cc8273dbb99c6acd79491bcccf48a195f55a9e9f5 \
    --hash=sha256:040bc9f38b3867428884cb902503032b312fc5d3306fa4689ac2b114fa981341 \
    --hash=sha256:047a1a54d58718738e4bd79a11ca83989129e0b2ec997311e6d15b8ebe2d5a16 \
    --hash=sha256:0544835a24a4239aa221fec3e49e35f05c775ba7ac1e20b2a6a2064c297b0418 \
    --hash=sha256:059117147f90646dc99958bb7875531e8d7cf2ec7b39f9ee3d23fac1300b9730 \
    --hash=sha256:08a9cb2d25e40919bc5f49857da044300bf4fb7c7fb0280c125669cbe34115b6 \
    --hash=sha256:092701b9c1fcc5169156fadd393db1a1ed0473e86475fd402241cd843df7b037 \
    --hash=sha256:09296d0aaca108c89323e8301558bddf8ac4c1e85ac572633c2852474329dc76 \
    --hash=sha256:0b3f663bfa65d4d38acd3b98b8cfc82b0ca2914ccb8285d60435d5f7d7e7727e \
    --hash=sha256:0d8b5b0e9af57a9ee253cf7f29775e1eabbacad4e6ad41a2e30498f9054835cf \
    --hash=sha256:0f88b60393636ce8f6801d11335cfd9213725c89efd46b8fe788f16f7d1a8657 \
    --hash=sha256:101633cfee814f6d9a5e2d5f3ff16019db9697d55d149e3436e7316c5a19f8ec \
    --hash=sha256:102a293f27a49a20b0f7f205e3a4915d55e9c31c2c540ed0c83ca424bff2374e \
    --hash=sha256:10389a0711f4a00630bece585da224c115be81ea7bef1d38c4a8529b0a631c00 \
    --hash=sha256:117c3a8c154b56e95c3cc0d96e8febaf727bdf846fe5fed28280ed6a6d8b2b36 \
    --hash=sha256:11ed7cb04e0ff4d777698d19ea7e7d3aa247f300a6c86d942b88a4e05108b5fa \
    --hash=sha256:12796227b954cd8fd9e264b4a4a3bc4036b4ca73fe35b5737481e78879d9cbaf \
    --hash=sha256:132ef98602b3d4ec2d83bb0e073de280ca69538841e4b2ff1079fedb07882324 \
    --hash=sha256:1842d175dddbbb14bf7ef7a06e9f39907db60d9d41dcc13366f51af128717606 \
    --hash=sha256:1a819a4f512944b364b86dc551c391aaab901e890f41d65f0aecc7e7e7b8a2e3 \
    --hash=sha256:1b5bc4bf6af65af7039276ab701abf09f1f1f1ee66b7059f2377c64d4faeef56 \
    --hash=sha256:1c967cb0073aee5c6c4c46534d7591a7a2ba4d8b1387a1ddc353f97cc9a11d5e \
    --hash=sha256:20339e9aadcc20fa6b9a64063d92978b36fa338a444dc0657f54f0ccaa649d3b \
    --hash=sha256:20fee7dc262a3b49fea974efb3ca6c5523b8bebcd3942cb9bb8ef34e60f07f9b \
    --hash=sha256:21724ba0e21b92289122ec84185b5c3b1882395958de505e5aa2b95a2e967966 \
    --hash=sha256:22c060a3de0c3628fcb7f9e7690ba7b5164e8cd78d831628046a33657715afa6 \
    --hash=sha256:243d533c949c334286cb06080ae0d94f7efbdc64218d05f7f0f9acb754f5efc9 \
    --hash=sha256:26726524d5348adbecdec799aed4a1cb277ceac9fb0df042cb0979abce8c19c4 \
    --hash=sha256:2a83a4c8d2274fa28b9445b973e25965314b852a0c0a29ba5fb70f7416a839ff \
    --hash=sha256:2c4badd009e02702f3e410ac7e8bcfd37c40699526ed2814bcf73c5795e8db57 \
    --hash=sha256:2d0164d7d418e7099501de66bb40068e53585e35341469dc7548a39f320c7ab1 \
    --hash=sha256:2e76017e5ebdcf803eb3f313eee5afd696701e129a31b0d169e2f55816712714 \
    --hash=sha256:2ef10773f9a41baceec29432ce5dabfd9267bdc7608cd0c28ce53b0e354434be \
    --hash=sha256:30134d21ae4c5319bede38ce153bb906585be78d168bfd77a050ffd5bf5c6bfa \
    --hash=sha256:30f5987bd84f2743bee69b5b776b3d39613228d7779a44fdf14b77b199cc35f6 \
    --hash=sha256:34fab06d105869b48af8bb8316c4293bfa165f2a07cefbd18f550ec2ec03d536 \
    --hash=sha256:3546b76c00cdf4ed9c37a6a39426f35e05435b5c9f288a6d074c42c93e3055c5 \
    --hash=sha256:386f26bbde26e87b76ccc68daabb6ca50dc73e87e144690a9240bac1a5325114 \
    --hash=sha256:3afe377ed8dd31174f0457bb641e05df12b50fd5981c69e8801aae1cd6ed9155 \
    --hash=sha256:3b04cbb776ab4a996cf6b61c03af931c4b62b4b0ff9e0cc20e26a64155631e74 \
    --hash=sha256:3d1b76bf267b59fe437beb5fa1013cc56efd0e84ce04cbfa6d077940426f3980 \
    --hash=sha256:3d77764cca1a097b738e0ea5969bcfdae513441c3a34724a9ba59769b5efe910 \
    --hash=sha256:3ee7c5dddee7cdfd1fbacce06d2c6bb9c1d9041f4920809ca5100a0ff18c8ab7 \
    --hash=sha256:3eebe9e05af65052c168a204551a7bd2db61a38bfda9e512688bfd939878630b \
    --hash=sha256:3f2b78d40376094216e15969afeccb0aa6730bd8e2237f9ef9c978bca080d2bb \
    --hash=sha256:3faf310d09b98e6e53c85f84f7705ebf24a903b672219d5510880ab7be92cff3 \
    --hash=sha256:3fcecd2000087515d19cb6abfab26e58078059bc204b6d3839976a08868dd56f \
    --hash=sha256:3fefc24a365673fa77c0bc10c4314d8761a1d4153edc912d834f3abfa0928eea \
    --hash=sha256:407e3111d7ad2f4120aca06682a36f12e920819bee73225b81bd9eb1e8c01cc8 \
    --hash=sha256:4279744ddcdd751085488abc3cb3c32e35e301e625f9cc1120d679017dcaec39 \
    --hash=sha256:430e22e81900a714da93a69ef02c4c326b85717b1d9346e316ef1a36401321cc \
    --hash=sha256:4397cf6bb88fd202ba57c5d3d9bb474edebc758d3564c6b60a6cad4c4a6dbf06 \
    --hash=sha256:44eb992772bac234a43a6c5345d7748e21643762a9a26612934bb387515912e6 \
    --hash=sha256:46078aae6e4d55962a7e331ca12bac637b0eeea7c4d7ba27763b7ac7561ac9f7 \
    --hash=sha256:473c769c5886141bdd1b5de9806f0992f4ca512a692ee65ce05f78ae1bef5b2a \
    --hash=sha256:4815f2cf3d2b5ff40c8f1edb9089e6e479fd81b0eef107fe494e28e12c1f81ed \
    --hash=sha256:484211d4732bd9b587c7422e5043e00775e3327017519f81d8ff166b00c85af7 \
    --hash=sha256:49093863e870e79a158c189ed11485bd63a7c7f5b7b12eb87f627f64fcc5366b \
    --hash=sha256:496d4e8e3586bbcef58f42f51784a679ed3bababd9f19e7ddb7adaa3de1ddf1a \
    --hash=sha256:4d4078d0b9860b0e0a07cf82dee774a8ca7baaffa343e607732b77fdbec28157 \
    --hash=sha256:50997f36106a784831fb8a39a8adba274040382e85e74c96598f69f9f13333a1 \
    --hash=sha256:517cd4efc345df2a8eb146e65f002934e24b7b9245af8ea74ed1b3611d7df6f2 \
    --hash=sha256:51e389999d225f092ec660011c307e14d9de0a5ad8b14963d7ee18ea9d0ad59b \
    --hash=sha256:529165b178b7bea732e40d8122fbe04339948ac79188a58c72c64bfc19a54e56 \
    --hash=sha256:53c81e501d35affceedbb810ac43de56eafa45cd45b45a2970396da746587597 \
    --hash=sha256:5418e99f53aa0be404cf7fa2f1f1915bd0bd6340bcba38cdde6d2164cebaf0ac \
    --hash=sha256:558889d8cc6c6c9da71c4c3219d8ce83f0b64346e5a9822454ddb5410312e82e \
    --hash=sha256:59c8b1f59fd36dcf6eade8a54031804ea4a81bca004ae5c89c0ca19348e52782 \
    --hash=sha256:5a5567b397218529989c492fb646d7484b754d3ba1c8e50d7baced86b878aa63 \
    --hash=sha256:5a67a1ae9746a2942448743a097d836a4567b7119be93e01ec962b605a16cac2 \
    --hash=sha256:602b7f6f081f89bbd115ef255572ffa204480163d23ffb6e6529c778bc7d7359 \
    --hash=sha256:60870e904fde37aaa7aaf57eaaa287fa574d3b721d1c4913284984236f10fe44 \
    --hash=sha256:662ba3e27eeb9662e258f9d8e3f17ce55a3e4c6484bfcdc8dff9ae754f0f4099 \
    --hash=sha256:66fad0e07f0ab568030db93298d583b204cba7123b7728a64a20260ec4ca40ca \
    --hash=sha256:6721c3bac1a2c1fc0a151f2d0e41b152aacb0ecb79c66cae624641bf1b695df0 \
    --hash=sha256:68028b49df3fa5b1126f0f266085bed81aeabe726dc13659875d0953da92df60 \
    --hash=sha256:69b74289052caf6f892d85b3bf36f53e63fbbeb34cb4e9e3d6f5eb509917527a \
    --hash=sha256:6aa47e523ebebddf4c8da475985befc30470cc908cafa41fdb25bd3db5373baf \
    --hash=sha256:6b17ac998160b59d9ad31f8337078c663971a473ac17b4570739a938b2b8b298 \
    --hash=sha256:6c1f4ea53877632c92b7b0471b8ce128dcba2ecaa40d13c051bee715ecdca255 \
    --hash=sha256:6e6c3c2815ade563a496c7f4dc29630c16ba1f76547542c948bf2d46bb53736a \
    --hash=sha256:6ebe99f69fb9854ab956d4c066bb82833ee09401977cfd6a5a1274171e27c310 \
    --hash=sha256:6f468aa68a751d254d3f6159cfa99c273c3c08196dd796ba0fe913ff2dc7e267 \
    --hash=sha256:718248bab4d91dc28d3fa7b9bb77b89ab8d48c4c1dee89e3d411dde5cb4d0a4a \
    --hash=sha256:72eeb2b32bcbacefbed82b236386ade1867fff1da261e2b030cc703ffeea0feb \
    --hash=sha256:73ffb4e056217328269aa12e1932726cd2839353fa47100ff3e441a339495a47 \
    --hash=sha256:756442c6b537af09b07b58aa2596b036e558a82ec257de7dcfde1624c1ebd6d5 \
    --hash=sha256:762aff004c487e0ed24d6de2ce6791ca688cf76b2364e7a679872b82fec8c96a \
    --hash=sha256:76b344d42f34d89e8ddd175b8918aad3216b93de0c224ecff022afdc6bb95e74 \
    --hash=sha256:788ef782e107781be3d5e26f139723330efe2501e3af7311d00ff0c95eb6d948 \
    --hash=sha256:79029525176cdb3890a5c646a464d6ea760bdf4c7a046735ef50c5d79e953d09 \
    --hash=sha256:795285dc9baa51c6b96ab34c3769f85ef6f8d991b498f265d873a7871126beab \
    --hash=sha256:7b5b620748488cfc379e5376b845dbd5116429882ca0d1aa954afaa636ffb9d9 \
    --hash=sha256:7e479e89b13fa41a4fa3d70cbe94265df197a0b1a6b9e3497dba61cf02f101d5 \
    --hash=sha256:808cd21ccbd11a861e3d71757b7e2bb3077bb43e217f777302a1962a5271249e \
    --hash=sha256:80f25953abfd097e9426e852d0ee5af91013b38203c3b7686fca008774d79151 \
    --hash=sha256:84784c3ba3a6676f4498c85eac60ba4be90b3afd5a292e2664024e105055d436 \
    --hash=sha256:85eac212c9c371ab0e67d5167a0679427c9a914482368276bf3398d9a45e1f8d \
    --hash=sha256:8750d01346b2daee5084766b5b0e306c105e877b8bbe74a8e68682c4c29bbebc \
    --hash=sha256:87cefa6e471672802630bab22fb808bdda41c58b50a2ab0b1cdc8f507ae2f950 \
    --hash=sha256:87d56e129b50e69df8321c804f614ce7681324da03226802ee5da4884a81ab52 \
    --hash=sha256:883cef4cc648e3506121b77e486ee4abdaf7819a8f4264345c7b39accbd52d48 \
    --hash=sha256:88636d4e3f722f38943560f7ed581807acbe9d88790c8f20a251660127b9c02c \
    --hash=sha256:89f4d870d53cbf0a8876ced47aed11da66757bf93b523af309c1bbb5dc695eb4 \
    --hash=sha256:8a46ee8f86cc9644f60d440633a71a304d987f88ad62cd7f97418d08a7317a7a \
    --hash=sha256:8b67af224d2d5530abf5dcfc5b869628d8cabd69d969ba7efbb03495cf157160 \
    --hash=sha256:8dcd865382e37ff11c95b74144d4b2a14b87e840c4d3e9ca0b41aaa4b16b0648 \
    --hash=sha256:8f0f1c48e204ba3ea4a5adbc0de12f09b440e4d88f50da5512e42a580d774366 \
    --hash=sha256:91817f4bee837996ce9d623210cf8da8d1ad0876672c088ab14b8ae96c60dd33 \
    --hash=sha256:91da85729205c16877fa6e9631c9e8f141677b7a9986473f718b39c8fc4c0ba9 \
    --hash=sha256:91fba29f49057375ade7622c98eeb3fc4f718c809b2f2b16bfbdbaeada442250 \
    --hash=sha256:921e256e70436a719ea9887fd07ece4adbd54f5d19a9d0131f6789743af62686 \
    --hash=sha256:9424e82acf7001ad5fcc7b3346a239967022b1f4b7a1b057dbaaebd746cf168f \
    --hash=sha256:958b793f01a4ab5d9df91aba30dbde225b8acf1d83dd0394b159030b2ad82972 \
    --hash=sha256:979217911f7a6749a225c84fe642b3357476d4f723a94557bd9ce9d4f106daa3 \
    --hash=sha256:994c39a0fc47498927beedf7b50aa45f3a16ad2d2fe4358cf06c2e77874eded3 \
    --hash=sha256:9ba345986e31edc60276061c33533f839b0f5b165a160b7e0235dc019fe3eaa4 \
    --hash=sha256:9bb93d6cc39708daf4ac6d91b5ac92a1955c2f3bef54f8e51c7ab664a88c0d62 \
    --hash=sha256:9e1dff3d8e2c6020d239e4ecfad5b9ed46b04e2aeafb395ed8e6c011c1d394cc \
    --hash=sha256:9e99002216c0fc79e544297677641031b48fc03c84b0d39f4364fc5a49730c46 \
    --hash=sha256:9f37c629ffe37c82e08946e9171a23f2e33cfd8aaf2d982fdbdc9a066994e648 \
    --hash=sha256:9f4cf9332500cb990f5076403f8e7f69391823dbab4ea9b3ecefc277a7169794 \
    --hash=sha256:9f725efd5755af042ce91b7f25ccfd91fcb45eecdc9cfb9d8225c0d4ce805822 \
    --hash=sha256:a088a9c2922ce596a6e4d971e6781f23f594ded8399f143328d406da2f03b8a4 \
    --hash=sha256:a0a7867e88c87f7c5a7ae44b00f70ae088053c1a3b2203b0fb5ca47c14f5b744 \
    --hash=sha256:a129044d3ab46c1229fd41281dc1241b8c9433baf08b5bc0d555718ff7be98a5 \
    --hash=sha256:a4b26666d525ad638863e5231905e742f1217234a48ed8fbc0286716e87bbfcb \
    --hash=sha256:a7128d458a724d9c8cbb9dc21af51308234ff6a6ccb235ea7098e18343b3597c \
    --hash=sha256:a7e06dc453dbdce1d15ff74f1609d1f750ba4f23c9feac208d53310be77aea79 \
    --hash=sha256:a91588f87c8b11759d85597de96e64ca52208461ad5f066b7a6e2b8227427fee \
    --hash=sha256:aada80b66f628c77f01c5f10e70639476eddfe350de8e56bfb7b958a6453b39f \
    --hash=sha256:ad70512f0c2abd9e209efe479b123dfdd775c77ace703f414445f0a640ef7b1f \
    --hash=sha256:ae87173e2e064fedd939cfdc712946b56fefeede8065437792dbe592746b0f51 \
    --hash=sha256:afb91aa6cba01311e2ad16c5e707c8f4db08fad78d95d19b30c59eb659039d7a \
    --hash=sha256:b092364312772f2eb525f6690b9726ecc27afd2378127246e21636fb4db8bf28 \
    --hash=sha256:b1920ffb98a70403f9e25268badeecef2dce5de0ea430534f19b3da44d5e4ecd \
    --hash=sha256:b244b33f99e66342665566cac09d3c69e0573c8864015fc9e2482229cb1ef17d \
    --hash=sha256:b2ef6e50f18f49f894b5fea22b8599928c8d6dbfbc0e2818d3117fa228a47672 \
    --hash=sha256:b3b0716b3f7e2f42029fcae249cf9885b4f612165ea02302f12e7ff0d23a8035 \
    --hash=sha256:b3ebfdc9abb0c3b7170353bdfbc2a4e404581bace4a32c6941362f039363990b \
    --hash=sha256:b7bb3afc573cd848bbf647a29f0b71b867346a5c572f99dbad5050e320e53c11 \
    --hash=sha256:b9c213a8e100c4a89eb9c2166c030e0e1be13e18dd46616b075f1d3005b5af15 \
    --hash=sha256:ba71ece8a063ee71af70b3ec3c084d2b1328ac5c54fdfd35d16c0316028f5f56 \
    --hash=sha256:bb854a744dc7fed783dd1a20731c1c0eeccde747260c5591e4265daa435b3148 \
    --hash=sha256:bbccc7c9593afe50a4463cb6c594a6375999d15ef31f28bfe0493177a531ef6f \
    --hash=sha256:c007ab8317b4005ccbde5c744d9e862264fd503a8aa2635f456215bb16abacba \
    --hash=sha256:c0d774707b2630688b3b3009ab621da65b3d913c5e56354d150dad62044ccd19 \
    --hash=sha256:c243a175f5767299e3a0c5b1d08b229e4c1f1be4b7491d0a0cfc3526ee213ccc \
    --hash=sha256:c2b0b668e3f6ca38306a77d94be6e659c8d49e441e09174dbbb9c55b73a0157a \
    --hash=sha256:c3a5ab8905b0d01c0077dd28786efa7128908edcdcabe29935a3c45dcbae3128 \
    --hash=sha256:c6bfa292551f40ed36633a2a15e53f3aa07ac7ec584ecc04b7fb86fd45458f1c \
    --hash=sha256:c72bec295c681485e15562f87b104d90ce28cb75f800c48a60af8cb605b10cf8 \
    --hash=sha256:c8d6a9e3441cbe2d4a1ad45bf41071f8a8287d58a2ef84bed8d629524adaaaeb \
    --hash=sha256:c8da085fe30af35a184a74f70cd551fc30ac12eb06fdbb94825459db6baefa7f \
    --hash=sha256:cc21da21983be662ce185069a150bbb17cc00d46785ee63ef427baa250ac495d \
    --hash=sha256:cd2a1e188c6968aa2cc639073c10eda88b03798a2e09e3b2724be370065b35a7 \
    --hash=sha256:cd6df6b95a4c115d71104fe1aa84cbcb8c263f83de940725652c4bd9403b4716 \
    --hash=sha256:cf8144bf363b31fcb1b4e766ac181c5128e38469aee1f37a666fad9867c4e5f6 \
    --hash=sha256:d0e8b96fdf3201cb30fdf0037ceec516eac4eb3289696f3ca73e99f5cbd792af \
    --hash=sha256:d113195501ee883e22708653f89958b231a6acce76dbd9c69b5210a8f01d4132 \
    --hash=sha256:d1ef13738b7241439a5f514a87568e9b9696384078500b510612e615c2435ac0 \
    --hash=sha256:d251e040c91fe15f732ee829d9f4b94d8b8d7efdb04671b912288dfd95657b27 \
    --hash=sha256:d2729207b36de62871d987e1a2325806adc2044b37f352c812d36f95c092ed34 \
    --hash=sha256:d6d6f7eb24d3e4cffb44f973ed55c4ef895fbe5913323365b782b627e0971d7f \
    --hash=sha256:d9003634a330deec2fd475499ca447546c1e82c7076883926ef0d9ef5b934344 \
    --hash=sha256:da923ff6ec226925f901b8e59c50c7e8a011827deb9aaa9143bfde51a2ca1474 \
    --hash=sha256:db5c8885138f1789a1316f341bf643ac23626a1530005db0e5b30b425b3140d1 \
    --hash=sha256:dcaa296cec85c8654fdd95beff236c3b6db227361136dc16287e3f1a9420e21d \
    --hash=sha256:dd0c7c7cbba43a498a05c26f349b88f50513232d9f3ac9c2722494a8102d0321 \
    --hash=sha256:de697334697ca13c89bb544753c28301e309ac312c347b3029605ed0a1eca278 \
    --hash=sha256:de81bb9875723d1d8dff275df49045e7c51b9192948fc65c3f297c4efddcc1a7 \
    --hash=sha256:df5ac6f78b50a7aa7b497fd8a02d6503d9ff9d3825afbfb16cd8e8098bf2c48f \
    --hash=sha256:e2b2e2dbd74d64159bd7d8df19bb1e7f9f17fbc0e960ebf22107f41b0cd71682 \
    --hash=sha256:e2ca6c753b160cf67cc8a32666f9f8cdb6b387e480e2e27f1ba079b90c81aac9 \
    --hash=sha256:e4a7ffe2e7c3602df8b23e03ee0e501c782e4a810c9671cbf6cacc9dea6ca51c \
    --hash=sha256:e5a1b7790ec8ab8e226b599a39fcf5170a022354c245b29d7cf615bd5cb1c5ee \
    --hash=sha256:e76bf3aa13fa58cb358082314c76be315a155598d3209ad0cb6ee7c74c4eec1b \
    --hash=sha256:e786ff4d376e54db46da4eef66abd4f6b61f5db1bda0276a8ca02c79b9206ef9 \
    --hash=sha256:e816d321906868190df9ad83520bdf7bc1a9ac23be521ef55eacbc185987e9c4 \
    --hash=sha256:e8eaaa893ec327cdb170a1da48438108f4de2bbc319c2ae52fd76ba96d57e947 \
    --hash=sha256:e9445048a3ddf363f49ace4cdb8341461b623930849cbf59cc66ef20c139064e \
    --hash=sha256:ea77262e4ff9c27cbc9c2ca077b46e03a3d8af5ca6b5e88f1ac4d97d811f2e61 \
    --hash=sha256:eb457a27a7bff3ceff2690f421f848d3f92054c5c80f02460675ce95fea6470f \
    --hash=sha256:ed62012c6717cf33cc179c6a9ce15bd875253e75cfadc19b32a7b88d963533d1 \
    --hash=sha256:ef3f757e2381a8b28541bbb60d966938baf1d3f26dcea7eb6e4e51f4b3bcfbf5 \
    --hash=sha256:ef469b837877b1cc067ef5e24833bc3545a3ea34614be5b4c0b2cff3dec9e9ad \
    --hash=sha256:f022df618f8cbd902a1aabbcad6b6320248da7b0f3e901247fee3d438bc1a6f7 \
    --hash=sha256:f0e9b425255b228e1e960ac053b9355b2d41c33e4c24a3065aec689dc83648ed \
    --hash=sha256:f464a0505cf3e0b18bb23494a25f19f7550f90f53ad1b61f7fa5bdae12f0d48e \
    --hash=sha256:f4c7d2d7db6ed6b6b9a11beb198ef60689d2b085a625b50906f612c5f67b3a77 \
    --hash=sha256:f76d0e5f0afc81afd46d31c052002873f32bb77d01bd00fa59ee1645fe004029 \
    --hash=sha256:f7e8d6c2af4b02157c0dec3d17aca222ce314030ecf8fd12e21210ec294c6a1c \
    --hash=sha256:f7ed31a13159fa2fbad8a1548f3ebc4f826810d89c6b1ce63939003445a26bcd \
    --hash=sha256:f871459b311f33119766b6ecd07e89509b12e004dc2c29a210cf9e1584352e48 \
    --hash=sha256:f89a57f79f4647b220d947e4612b24a12f5bec3613e2eb965aecdc29873576a5 \
    --hash=sha256:f99e8e1f1e84522257c4c762ed194106b6b40eeca5a5d181b180fdeb3e927ef5 \
    --hash=sha256:f9dee6caeb80aafb9c2519481249dcc2f2ea7cf96c36ac49293bcd3ceb2fe152 \
    --hash=sha256:fab21ca27e20e63ed9878447dd2ef11c4be4a0ca04a3523f559ded0e612d349e \
    --hash=sha256:fafe98bb24c3e271937d62bce13378be09a208afcf1d15a5553338b0d5fa0138 \
    --hash=sha256:fb13f3904a2bd4c0712e39a85f7ae8825322b202bfd0fc2cc313cb1fafc21ae5 \
    --hash=sha256:fba475df3ffdbb28f1f84c99169c1ec1b54e5faddf96502f65a0debe850f8989 \
    --hash=sha256:fbe3036e47d4389e55482a7dfc6207b5b298373bead77f371e0bc18a3fbb6061 \
    --hash=sha256:fdd8ded8a93e1be009577fccddaacf78aa21cbe7dc6ec53c229def0198a1ffa5 \
    --hash=sha256:fe02199daecf1f4d7cdc4351bc451b590f4574ef4aff30f04d630a5c0cc327ea
    # via eth-utils
eth-abi==6.0.0 \
    --hash=sha256:05ad63b50bd5448cfac0079b3cc5464de7464b4336a2496bf368d5808c7f9e9f \
    --hash=sha256:e83a0ed91f2dadeeb50236d673736fe2edc6fcc0a1c1e13d461192d4b23d5bcc
    # via -r backend/requirements.in
eth-hash==0.8.0 \
    --hash=sha256:523718a51b369ab89866b929a5c93c52978cd866ea309192ad980dd8271f9fac \
    --hash=sha256:b009752b620da2e9c7668014849d1f5fadbe4f138603f1871cc5d4ca706896b1
    # via
    #   -r backend/requirements.in
    #   eth-utils
eth-typing==6.0.0 \
    --hash=sha256:315dd460dc0b71c15a6cd51e3c0b70d237eec8771beb844144f3a1fb4adb2392 \
    --hash=sha256:ee74fb641eb36dd885e1c42c2a3055314efa532b3e71480816df70a94d35cfb9
    # via
    #   eth-abi
    #   eth-utils
eth-utils==6.0.0 \
    --hash=sha256:63cf48ee32c45541cb5748751909a8345c470432fb6f0fed4bd7c53fd6400469 \
    --hash=sha256:eb54b2f82dd300d3142c49a89da195e823f5e5284d43203593f87c67bad92a96
    # via
    #   -r backend/requirements.in
    #   eth-abi
fastapi==0.163.1 \
    --hash=sha256:3d364b02a68b67292e833ff2dfed3b8dc3aeadf73e271c15316c6c166668792f \
    --hash=sha256:68f2d8050f5c3583121c0d203046cc7def5c16a7d6c43a0e7707a8ea610fe2d3
    # via -r backend/requirements.in
h11==0.16.0 \
    --hash=sha256:4e35b956cf45792e4caa5885e69fba00bdbc6ffafbfa020300e549b208ee5ff1 \
    --hash=sha256:63cf8bbe7522de3bf65932fda1d9c2772064ffb3dae62d55932da54b31cb6c86
    # via
    #   httpcore
    #   uvicorn
httpcore==1.0.9 \
    --hash=sha256:2d400746a40668fc9dec9810239072b40b4484b640a8c38fd654a024c7a1bf55 \
    --hash=sha256:6e34463af53fd2ab5d807f399a9b45ea31c3dfa2276f15a2c3f00afff6e176e8
    # via httpx
httptools==0.9.0 \
    --hash=sha256:02bc5b3dcb6394b9d825fd62a7bfa0b2943063a3c89abc4492ad45e334a20eb5 \
    --hash=sha256:050f7ab098121873c8f13e35857f97ab60a76185c8302bde9a384939bb7c3b96 \
    --hash=sha256:050f84b7ec46a6efe0e5f521cf8729e3397c1cef4384f62ed8d5d68ca0045776 \
    --hash=sha256:06bfe7fad972a417269d8a5fc53b87e4eca970354abf5e9e24336fd06d64292e \
    --hash=sha256:088de1738e1af624466a01c35d652dbe6fb825be887c76d68aa850621d81db88 \
    --hash=sha256:0adc974916efe1fbf89d0363a86dcb2c746727643e362ff398de1a4b50b6bc77 \
    --hash=sha256:0cc339a807c156d840b54f8bf050ba0fc265eb81692c24bca8535b52fbd797c6 \
    --hash=sha256:0fd73d0bbf700a30dd87e4412adf41cfa71542a533d6b390c7244bbb8a1152bb \
    --hash=sha256:130635fea6e611a6b2026120037965ddb88b3dafd11bb64e264b101a70a76630 \
    --hash=sha256:13873eb8aef5972fcfee614f63d47064312ad4efbfe65ade15b8a3b77f8c8659 \
    --hash=sha256:18d800aaa2d6bff7d889df810d1b19a5fde72b1f6c0ca96e8d9f28a692fe5460 \
    --hash=sha256:1a4050a651e1f2faf05eb028ce9f2168abbcee9e24b209f5c1f2eb96d8c569e4 \
    --hash=sha256:1a7f1df31829c258158be01bb04eb668c4fba7df1ddf2262131a972962e651b6 \
    --hash=sha256:1b01c0fcd6725a8d79a164ecdc4116866282479d68bb3d6d74a909bf994656c4 \
    --hash=sha256:1b95775f6292d72cb452c33e5c0f8b8551807c29a10e3c1671fef7f61361370a \
    --hash=sha256:1f6da814aeecbc6cb8872d6d3e85ed16e8ab1653f9557cea8658725ce212348a \
    --hash=sha256:2095207b75a83c9e947346da9c127fb7e4fb29f41589df2643764f06b750989c \
    --hash=sha256:22ab1b10b06d357f01092e60f5e6856a0d479ed79b0ec2166a339ea26c699be2 \
    --hash=sha256:2319858018eedd0c0b2f950a620413c0a9d1352607be4267eb28209eca8b1e3f \
    --hash=sha256:268d18601feb5367885c6ebf6f402c18fc25a324cee215784adafe0a1eef925f \
    --hash=sha256:26e1d9629f3bf70d23f0d22238152aec51c837a7c9e384cb74f356fdccad7eb3 \
    --hash=sha256:272db0c51e8b71e953c1f2ecbe63402b819680e4564be2ef285cfd4584ee8355 \
    --hash=sha256:289f213d2a3dde2e8312c415ffecec5a01698589ec6249ec4e8fb3b47c0444ba \
    --hash=sha256:29b0d823e3c1e7cd1093a5dc889245db693ef13ada624cd66e2262421ef38867 \
    --hash=sha256:310266a2db1377ffae3bdf6556ab4973f4f94508a8ce37b2f6bb096a89bcefa1 \
    --hash=sha256:3238e198429cb8909ec42951b82d6a33fe0fdfcf86371732f8f09311c5b8ac32 \
    --hash=sha256:34266cec8c1d4e3e91fcca7efe38971d6bdda64a7944f2a46ab576da15173680 \
    --hash=sha256:36fac804b8cfd6b935ae64f71349f833d2b6298404626d017a2c57bb942bc643 \
    --hash=sha256:3af4e45ff455fce5511fdf2653c1ce428ef09c56fe37a83eb4d924c2d474f31e \
    --hash=sha256:3e3201fe4d46e0d15d7ff9fafc94a605da9eb82d2c5b9837f0368acb325481f1 \
    --hash=sha256:45b3002392948dcf578029c89f6318e1289a993a1a5ec38a4161560fab60f811 \
    --hash=sha256:465bc1526debf53a3be92022a16ca0c38f891ea3b5c1587af4f52e44020f8a07 \
    --hash=sha256:48c705bd0b1afb6253ed71eca9f9ba7ac7d47838e5fed1ef7891d67f21ecd4de \
    --hash=sha256:4a4d8c2c7e73ba5967be74d7c3a5ff81fde815ee1b48d9c5c0f14de8463a847b \
    --hash=sha256:4a85401b0c3f893cf5695c1199e8679fbf673f7f78c2f6c11d6b1850f8c7e358 \
    --hash=sha256:4c58dc91aefb31adad500aa68054334f429b840b36dd29e34e834101044cb2ef \
    --hash=sha256:4efbee349138a3fee7a4cc3a95abd2d499fae70dd5bff9fed9138d6f570f4283 \
    --hash=sha256:4fb995082fe41ec410b33c48b54fb1d44abb8a6ee762c31e8c42519e8c3a30a9 \
    --hash=sha256:5042aa1c7e2b1a24c17dab31d8770b63a5101c9abc25f832c6aef6b201e1ca4f \
    --hash=sha256:52fe0176682a25b15370f23f5b0f1366a84771df89144fb0cd979cb72a94b5ca \
    --hash=sha256:5332a020a60bbe32ede4bda1a62b3d56c4831d309cdf0932842c0fca8ad6aaa3 \
    --hash=sha256:563e4568217dc907a91843f38c737be865222c0400a38cdcd0d26ce92b3db271 \
    --hash=sha256:581b27663c6e9f4df68068f32fe6d1cd7647b31fac90237221a66f8821c342eb \
    --hash=sha256:58a1b0ec4cbb930e69669f9771715b2c7898d3cdf064d9811f7a66afef96b544 \
    --hash=sha256:5cc5d3a29f9ec86ce406e5ec09c241dd8dc4d30e838f74f68d728b89131a3acf \
    --hash=sha256:63d38e9a9a10a20fb57593742e63c6b1e78dd7f6ef5472de8e0b1e4cf4f3db26 \
    --hash=sha256:6b1ac7f1bc6c0dbf90684b77571a51a21b2463909fd916ce0ac9bfc4d566dc75 \
    --hash=sha256:6b900073e7b8481ef1aaf4f6c1789d210a1db01a9da8789821578cfeb4c2d540 \
    --hash=sha256:6c12d0393a903b58bc5f5a7406d6c5290acfb8284290d68547ce620c06f7d133 \
    --hash=sha256:6e2780e33a58a93f27cc3bb74a55bae6f9a8278a1dbabdff392940d30d381671 \
    --hash=sha256:6ebd39ee26db460cfe5ab8b71a15d1149b289139a0d3981522757d6af620887e \
    --hash=sha256:6f8b41299b203ce8f627db670cfea82067d9638853dbeaf86dccd93878879b85 \
    --hash=sha256:6f9549ca354a1d6d6167c458a1f1b12147726b968f02dd64b6a5801dba91ae0f \
    --hash=sha256:6ff0145b34610e57c9fae20df4e133c8d54266447387de6fcc0bdabfe4db4569 \
    --hash=sha256:6ff5f0ed70783dcb9562dbd20edca51c3d4d277f128223709e3da6b75986d1d4 \
    --hash=sha256:714bf348f468532d86bed670837e7d5ddff3834dd7f5d3c08066da400c86f088 \
    --hash=sha256:757e3f79cb865a7db94e0db5f4d0ed3284a69e39d53568f433982ea13c60cac1 \
    --hash=sha256:7e32b83bd8c2f8b6fa726ef34e63e21c4d7eddc277d40d4ef7245ea3ed28e5b6 \
    --hash=sha256:805b0f2618e5d4c3e28f45b731eb1a0539691ae4a2f97b4ce014de0bf96a1ff5 \
    --hash=sha256:80eae881cfb69383303e9a4d7961a478025b89c24f38f2e69b30c516fa0d57f2 \
    --hash=sha256:813a32f94991b9627795528053c73a57d2ce3eb98ede89f0e1c7a31095938e81 \
    --hash=sha256:8463b34ebde3f000627e9dbd8a545f995ad49fbf7ff9dd5abc0cd507da98a603 \
    --hash=sha256:8a59c749a73fbdbc8e63b895a3079825fa085d752e75bc0a500042cb8a801e48 \
    --hash=sha256:8d90d10e9b6594c28f27896a68fab97fd784c43804e9fe419dab8e8dcfcf4b02 \
    --hash=sha256:8e1e037bb57dbc549c6fe20370b763ea74bdb09413cdcf857e4f14d9e4e2fb13 \
    --hash=sha256:931f45f84e15daafec5f82cc92e6710569e1f50933f3253d206eab4132bec678 \
    --hash=sha256:995b52f7c260ac7023640221f27472303968753cb6fc6fce1ddfb0e9db59a398 \
    --hash=sha256:9b4da5789d7cf576c7e81f0088c632f6ee3786d87d17f08e90e703c22ce15633 \
    --hash=sha256:a3ed60ea9a7c352c590182c67404599e6b5a0c901e75ae4cceee9a9fd6bfa455 \
    --hash=sha256:a4d1ecad62e83cc65b411ea0125972cf3af98821e8117129947fd1e3a113f8d2 \
    --hash=sha256:ae9bb62a7902e2ab65782447cd3eeb753510feace4e3ea03937a85489b01b16b \
    --hash=sha256:b2ab3aad55d75d0b8df8d8a1b5920baaec9b161112cd5e95984848b4d2cd3dfe \
    --hash=sha256:b2cc6991f16f6d666d48e4b57318104e7b29109e32e2f6b86e9d44c4e6a27f4e \
    --hash=sha256:b5a3f5f70967a1aa2bc47fec42a1e19d2fb38c61700e3ee62b63a4af4f4fd001 \
    --hash=sha256:b68fb053b37c258a473ab67f4965c3b439500dc160fe364667035a6833eaf50a \
    --hash=sha256:b6ee42112d785a913dd63ec0335435a3dddbea5040c151252db815b0095cf066 \
    --hash=sha256:b928ab0ecaa664e8caecc529dcb8bc881b6b35bb2b74bf9a39ae25f982ee8812 \
    --hash=sha256:b9430f65db521db7962ad951571d446171213686f96c998a54dc18ed574821e2 \
    --hash=sha256:b9cd15cb7cf0d5cc41f649fd789aae12c56c3b83eff593f8e095c1d4555ad5c3 \
    --hash=sha256:bb1533541c729ad422f870a780d8b4af924f9817d45b5f580390418cda72eaa2 \
    --hash=sha256:bbf7377fbd41b7c87d47820e25b9876724963681c2a1d6f6ff2adb4db46ac174 \
    --hash=sha256:bca180cbe84e4fba7807eb408a8655295f697928512324517e30a091ede522a8 \
    --hash=sha256:beb2c8a34cc90fb4d862b7284eafdb322030d6a8b2ee5eb6a744f84205beedc3 \
    --hash=sha256:bfdabac0c6d3d6a5be8c2a100a001c92c14a39bbafd5999545a675c493626e64 \
    --hash=sha256:c0e45def4d9ce7073e2226535572442d9d6efb4047c7a5fd8960807e877ce70a \
    --hash=sha256:c0f537e5e8152e8d9cae82804024790cb973061abd3b7ef8f66f46e2b5c7bb51 \
    --hash=sha256:c195a69df0ab2541252ab5b1d76e3c182e5688ac2a9b708e5e6f66aaeda91e9a \
    --hash=sha256:c271bfb832be5c5c020b4e2fcbc1e70a0b990adba6de874b0bba1184b89cdea3 \
    --hash=sha256:c42424213c28804f8d0e20f5692106cfb57bf72e1dbc4092b8481fb2f9e4c707 \
    --hash=sha256:c4fa57d3c31889722f64bfa785545a5e603a893b6f29ac1a41bfa830abeaefd5 \
    --hash=sha256:cb2bb3ac0af7fdab2311b895c9eb95442b45deb14cc949b9e65545e74aa0be69 \
    --hash=sha256:cb3e7a4fd0168e362673a980380bf4fd6ae3b1555150e60c5390b4b10d9c50c4 \
    --hash=sha256:cbbfcd5d15056fbd1edd5e725cf3feeb47c7cbccbe205927ebab422cc229f417 \
    --hash=sha256:cd3e55223a77d6e08d5730ebacb4930ecca5d2ce7c57e7ba10833be7e52903f1 \
    --hash=sha256:ce8e723b4637034b76f5382a30a6b725518c332273e8d62a6c7d46e90837c947 \
    --hash=sha256:d1e329a1866981efe0201d05a374617f6c6cf14434a501d78ab22793d1ab1fa6 \
    --hash=sha256:d20ba5c84cf0592afb2713336f07e2b6ced082e4ae803ceada153a85613efc9f \
    --hash=sha256:d2b095129b9a98eb46a271ee9631089529c4e40354576b4aa74e24de9d2bf2f7 \
    --hash=sha256:d3906b5c549ff2ad2473cb711e1fc65d76715c2726a402108fbf55eab6c6b49d \
    --hash=sha256:d484ebb7e3a3f3597b0f645fbd1b85633674ca808c1f5ba11c2caf7c66f5c8b6 \
    --hash=sha256:db735a23ecb0f0450d2b24e0a05fb00a8a35c9db172919c4d3e023e7c7ee4c9b \
    --hash=sha256:dbc9fd1521e573045d71b6afab7398439c5cc259e8cb9d416fe62d485c4899c6 \
    --hash=sha256:df3867518b205be3648e2fbd522bf380c851b5c2500588047505afdd786b6669 \
    --hash=sha256:e0acbd474d0af4afacc6e66c4273f8a19e25f8af4379fc816388095ea6b01371 \
    --hash=sha256:eacf0f45ca3ff84c01481c60c15da9ee56711f7292f66663df0f57af61e011c2 \
    --hash=sha256:ead1a40543a033a6732a9e1e515944979a19db3737ce77363fc0660e38554344 \
    --hash=sha256:eae4e9c7a0785a1a715de0a74fb822ab40084c060f444f18f075d05e322aa7ef \
    --hash=sha256:ecf7037e491c220cd73987838c1ac3958d787bb098c3be0bfaf7f04204a6162c \
    --hash=sha256:ecfeee649184ffd800955068be9a6b579a0f33fc3c98535d685d5779cb59347f \
    --hash=sha256:edd5aa045fa3cc57143db018dd32ce7962bd5b525d05230709015d7e570100aa \
    --hash=sha256:f0ef48ce353f6b6a52232ba23d0983d4c2c84c84a778899404e34b4718509bf2 \
    --hash=sha256:f1734bd6f588975ffc246211e8b96c11933344087ca280d2cbcbf35cf835d7a9 \
    --hash=sha256:f67db0ba2bedafec15b8e5330d40da1e1c7921559fa715af021252bfef81a6f8 \
    --hash=sha256:f6ac1414556b910a879c108d79736f77e797871f9919ed0d2c3cf8cf3ecca986 \
    --hash=sha256:f78f7ae1c2e5aabf29583fc0d302d8081a663776f84578025662eb6f5d63a921 \
    --hash=sha256:f9489c1d87160c126f73b004742fe8654fa1ce37ed89e9e01330a1c10aaecde4 \
    --hash=sha256:f9ccc9884241efceb4547a92955d128574c864681f11b7ea3ecbde295fafbe8b \
    --hash=sha256:fc1a4f9d18d32a6e0a0a0a382986a60a2126f5144dd08715be7adb8df18e8a46
    # via uvicorn
httpx==0.28.1 \
    --hash=sha256:75e98c5f16b0f35b567856f597f06ff2270a374470a5c2392242528e3e3e42fc \
    --hash=sha256:d909fcccc110f8c7faf814ca82a9a4d816bc5a6dbfea25d6591d6985b8ba59ad
    # via -r backend/requirements-test.in
idna==3.20 \
    --hash=sha256:a7db850025b95ded1eae8a46181a1a6c56c92c96f0e2b005d9ff8dc0210cab44 \
    --hash=sha256:ab7ae7122974553370f0bdb919e1a960b2cd1bc1ef0276416d896db81c14582c
    # via
    #   anyio
    #   httpx
    #   requests
iniconfig==2.3.1 \
    --hash=sha256:67f4b9c50da0dedf52af349e7749a80a9057a5031199791b906c3bb3ae878960 \
    --hash=sha256:9121e2c1fdb355232495be3194c8dfe87ccc2d5dee45947b78e68f499790d7a7
    # via pytest
opentelemetry-api==1.45.2 \
    --hash=sha256:2cbd737377e710ee740d261c94e93fa0f08e6d037c18f17513cc0a2d94479a34 \
    --hash=sha256:d7b0008e21e5fd61cbe7a7f34ca3b6905a78ab677d9bc395e299359c75cda6b4
    # via fastapi
packaging==26.3 \
    --hash=sha256:94edc256424af38762eb31306eed28beb9f0efc50a8837492c9d6fd6004aed79 \
    --hash=sha256:d7193f7c8e4e93f444fde0262bf90af30e16fa0ad0ad44cb553c87339b23cd1c
    # via pytest
parsimonious==0.10.0 \
    --hash=sha256:8281600da180ec8ae35427a4ab4f7b82bfec1e3d1e52f80cb60ea82b9512501c \
    --hash=sha256:982ab435fabe86519b57f6b35610aa4e4e977e9f02a14353edf4bbc75369fc0f
    # via eth-abi
pluggy==1.7.0 \
    --hash=sha256:7dd7b0d8832ba3cb632c306926ded123429211b83641b35dc5c41ad2d34f9bec \
    --hash=sha256:d1eaa46ebb595891b860ab086b4d09c8588af65ebd4361b8e8f4bb8920b90ba8
    # via pytest
psycopg2-binary==2.9.13 \
    --hash=sha256:0405dd4d97720e7ab177aa02e493f524907c4cb3c445ac173e2627948d3d0528 \
    --hash=sha256:0463c00f946517f3e69192a59e6601e023ff9de45ad0a875eda3d6b1bebeb7ce \
    --hash=sha256:07b7bd9f410650c34c3532162cc329f112368d78a3fc8668cb1ea9df61bc11bf \
    --hash=sha256:086659ab083119f7ee87a779e31b94211cf162b708fc9a6bec771f75c73ac3e6 \
    --hash=sha256:08d3b81a6a91775c937abf97d4c58fc9142e8e35fb91c387d24f81d15c98e6cf \
    --hash=sha256:0a6444ac48e2c04f691c2ddd542b38ba30c89463a2d446b3d74ec7d8fc90c964 \
    --hash=sha256:0ebcf3c4266a695df9d0ef51296155f60c86ac51cf82f0d0dd2e827255a891c5 \
    --hash=sha256:13d955f6054a705a19554364fe9888d0a6e8b0746dc7ebc08a447c7b4fd4145c \
    --hash=sha256:1752b9821f1377404d65ac43af03d59a1eccc57fb2c1eb8305f9a3fe8eb7a8ba \
    --hash=sha256:190c18b97d9ef72f2e88c451b6588af90d6bd7bf54cb94b963280dc86a2c7076 \
    --hash=sha256:1f4c7bdbafdf9dc018efbc29213b73f8308332888ba76a4cf503f560bfd21705 \
    --hash=sha256:202dedd5cadb3e5dfd4d0415ab2fc5d5b44f4208de5308938e3e74ae222b638e \
    --hash=sha256:215777c62ce81c3b487cefdb6a41969944eb982309f91349ff3ca0323d6f17ed \
    --hash=sha256:27e539b4cafd5e03dcd32921db1b12dd72fe549dd06bae6d4d2a5b5838465f24 \
    --hash=sha256:28eb30bf4a52c1117406f45771038faa96f882fdeeeb0ce43b960a1dbc6c1fd2 \
    --hash=sha256:2bf9f97a6df69a5d89d054b8cf5257a0916096c479800715fbfe7974dbcb3a26 \
    --hash=sha256:2ca263643ae37998ae04d18e431df34d0d61f12b47640dab585f14b6dbe00798 \
    --hash=sha256:31db6cba66df5231dfd91d9f69188bec3fe6c8baae384e93a0ce792067ee2d98 \
    --hash=sha256:32cd049095135d2b69e824aea9056745a4aaaa9115a9febbc65584793665d0d0 \
    --hash=sha256:33a6d3c47f9655b481b2cdc1b4bf71c235e054e55663d3066036b6ce5fbe5165 \
    --hash=sha256:376ebf7d8aee4b7386b2bac31fdc27911e7e57cd0a88f1e038b8b149398ac008 \
    --hash=sha256:38397def2d794ffde9db80f63d6820253e61b17483112652a318355f51a56f50 \
    --hash=sha256:3aea95340825f5ff236e7b40f0b5602c2c77a1e95943f71fae34909834043d29 \
    --hash=sha256:3dc3372b3731b3ef23407fe06b94f640ef87a2bda242fa386033d5589c87514a \
    --hash=sha256:3e60b06ec7f9dc3e5f1106d12706514b6d6b92c3dc438fcdf4e43e65cc660d1b \
    --hash=sha256:3f699a5225094a5c61402984e2fc1eca20e940223e76767c88189efb0c313f69 \
    --hash=sha256:41c2eb569ebd0e1b02d30d361a46932923b193fe1b5e641fb4d547c75e218955 \
    --hash=sha256:4c0214c7da18a28d108aa7108c8a3cca8035c7911ec97ef9ec0827569c9a2720 \
    --hash=sha256:4d66bfd44a46eb88cff0287929a4193fb45166b6c1f84bb1b233cc17ece0813c \
    --hash=sha256:4e55357d1943673d491bbabb171c891704fc6a22441fea539e05a5c27a79ea3c \
    --hash=sha256:4ff0f575cbb14f30445858dcfdd751e043486f5290915df78a9818bc74042eff \
    --hash=sha256:5085f7ff7b1e890f279577cedeb8c628957869a340fa34a39f7f406500b3c916 \
    --hash=sha256:541a487a9ccd72b5e38f37f27b0ce78cb7eb3e336e7b5277d45463010c03a7a8 \
    --hash=sha256:562fe2a43b30e781848dce63d9080c15414c777c96df348c4342558338cc7bf3 \
    --hash=sha256:5d89e064bb12b40cad696cf4975e6da86f8c60f14cd06cb6c1bc0a7f5d01761f \
    --hash=sha256:5f04ae99c9fbb94c3197ec88599ed7db921f6adcddfe83687a74c7ead4037c22 \
    --hash=sha256:691da68ae5dd7c3ac77514357d35ece7b1ba8b5f3e6c92735198aa6159c355c8 \
    --hash=sha256:6e696297891b56ff0115f0665de6ad774e1e301e4f60745b8d5024001ae7c2f6 \
    --hash=sha256:6ede8595767e19d30a7e8a84a7d47bfde6176d45d194fed08dbb68d1584a780b \
    --hash=sha256:70d091f5c3a6177fac50c0da20181ce0e0c053f1e43c872d5f75bd6d9429c020 \
    --hash=sha256:7e2405196a8cfe6cd3e54172a54452dcf85c241eaf2e9dde7190d7469f7f5ef7 \
    --hash=sha256:81404c37e0344ebcf10aac127d33d35137e5dbab1daf9f3deee46188fd5879c2 \
    --hash=sha256:81682c227cc1849c4a6adf7b85274229073bb4c9d6ad5697222c695dcea5a8a7 \
    --hash=sha256:8cb734989420c18ca1b71a82da880e11988f5ff3fcdaadd669161de3e98794ac \
    --hash=sha256:930e7e58b33a4f9c39e7532d7a40147925cf3372baed4229cbebe0cf3ba9ce6b \
    --hash=sha256:aa37089795bd9701576edc2eb5849ce77a439eda9dfdfa47857449332cfa5292 \
    --hash=sha256:b6ae51708201f501a171b02419d0c30878a743c369c9054eb1289f0f8d5979e2 \
    --hash=sha256:c00ebe9a2f31151aade0db233dc1446513a95e92c39ce055ee097af0ae86be1c \
    --hash=sha256:c24c98fe1a113db287dfb1958771eafca97b7db812f23b7897c2a12b6b904c22 \
    --hash=sha256:c519e406287085f43aa0d3061936edf1ba51286093532f215315c6ab8ba92c3b \
    --hash=sha256:d19aec88857d2a52f99eefcefdbbb45921fb2f777bee5186a355a23d9cf8a0b9 \
    --hash=sha256:d2fc9342aad969b9a28490a4c3eaba94b35beb2d26e9a39b31d1430378aa71b2 \
    --hash=sha256:d79530b4c1af657d5620a1d21b8e39f2996aa06821d5564d05b22d6b8cd413d0 \
    --hash=sha256:db31cf7f617a51625f1473d8a66fc35dac159af8b28e80bc014ed3ee994a9fbf \
    --hash=sha256:dddfe650e7dda464d676c27fbedb5061f1ad05e1604627f54c770d7f799d36e9 \
    --hash=sha256:dde942b46ce20f6c4464cdf551f3293207f803f4e4354454eb1f5599c3eb1fa1 \
    --hash=sha256:dff5c70ed9789ccb0d97ff4a7da51dc523a255c4ec95df188fa5d44adcae4ea8 \
    --hash=sha256:e324ecf60f952d21dd11413b8bbed0951bbd99579a06fd06f28bfc37737cd373 \
    --hash=sha256:e3861eba31f8ea8663fd876166b032fd89179e42aa63764d6feb281f13f9eb60 \
    --hash=sha256:f04ada42bcd537adbaf8b7f3140237a204e452a88d0c1831cfce69f7d2e59f4e \
    --hash=sha256:f124954a32640dfb5c000d33028f48053930d7ff226bc74cde5fb316f9c6fcb6 \
    --hash=sha256:f28b5f2fa8154d0d97e97a664136f58d1639ca008d45d6e09e69fff24826abee \
    --hash=sha256:f3088eb80f58ed933c62d87128741d31e786edc862e23266d3c286763d646de0 \
    --hash=sha256:f47f23db2d70db39cfb714b64fd5df76595b51b2ec0a669710a78f2dceb0c3f8 \
    --hash=sha256:f4cdfe41149dcc5583a3b7a2f0ad433f75bb3afd1c7a7332e63df89b05e34666 \
    --hash=sha256:f818161d2302b3b3e9c75d5a1d0a5c5679e92e45cfec6432b9d5432dde5ff1f1 \
    --hash=sha256:feb7b1856f6ca805cc0e08739858f6cdfed8ce903390126af30343c62899a389
    # via -r backend/requirements.in
pycryptodome==3.24.1 \
    --hash=sha256:0003d83a044639d3f7442bb3282db83ab8cf0b3977bb44d4018aacc2f901e839 \
    --hash=sha256:03cc4a9be177c323425b1204884c1bae3195061d7348e27f6a150833a8e3bf1a \
    --hash=sha256:056071457f1a04b5857c42440b30cd7aa827f33bcfe6e2f9864ba1c1b67df28c \
    --hash=sha256:096ffa2fcaf5b98a370e58105ff9f866f5e23cca3736ac6eb95b1216775ad6d5 \
    --hash=sha256:1190c5fb29b1ef4ea22bb9bf981d99cc603a64d17482f7048c036cdc873e2898 \
    --hash=sha256:16ae982b46b5241e2db0f383482dda5315099bd84b418e2d28dc50387fbc96e0 \
    --hash=sha256:1c07b5d8ac5f89d7b80dbadf09e34b919f660238843922cfe060aa3f7930d793 \
    --hash=sha256:1f781f2d6c209d60353ca1d5ef4bde2c622a80c38b0508aa27d007ac6853ea34 \
    --hash=sha256:21fae00c354cfa3044d87539a7bfbfaa8ecda11a19a6eeeacdb934251edfd14a \
    --hash=sha256:250028005ae2c61faed72821672ea18037865d316f7a15385281d17ad31b059b \
    --hash=sha256:38c99da804315f7a13cdf51e48a11830bcb8c5c7c16eb5c98cc773b6cf956ce3 \
    --hash=sha256:3f9e74444c0ecbec7af232a95d282c74b114d53212ce075ed17b7fd7dca32bb3 \
    --hash=sha256:50dda0ca14d65af1a5d648847964df0709752e25b8955c8d3794a61af86748e5 \
    --hash=sha256:558b9233ff2afb42f92115ae9b4414d08c0e567790619e878cf72947d7c38a11 \
    --hash=sha256:58149f7dbebeacc05d89e4887f4a4f75c46b4a5859fba8c5e5a33bfdee0d0611 \
    --hash=sha256:5cac508283b5a1126945816613748a92395fbcdc70044b2c0cf2151caac5cdc9 \
    --hash=sha256:5f0036f664f5ae5f092a0acb8a8afc4b719f60f7c88aad69984a65e49b4a32a4 \
    --hash=sha256:67f6c39d36794a81a50af571eaba13838ad6740da20cfb3f227bbb5c532f72ef \
    --hash=sha256:763e9f1913ae54b8f109661a0916bfabc871e85636fed3ff55fcc6931f92285f \
    --hash=sha256:7cc28463049657362788e05785bc222765972ca5febd7328e8d85a295d001574 \
    --hash=sha256:7f8435faea51598cb3123c6d1d7055a4f5ba0f255966206637bcd86fa7a81578 \
    --hash=sha256:848971744559908a515e2dd96bffeb3ace6a2a411cd6cf1016cf84979b409ac2 \
    --hash=sha256:91c0a79c97bf0c24a608d29423c44c5463e26214b60a685d53fb4de3b69b7fc8 \
    --hash=sha256:93619c3117a8f14ea1267b427e465d152a66c89c3d3c643262070c05b2855aae \
    --hash=sha256:94e88c7672b71517d6aa3fc90ec183e6318e523b5f6438be565a841491fe88ee \
    --hash=sha256:96f602fcfdb9a381d152938da68cabfd4b956525a80730da4150af52dfcf5ef6 \
    --hash=sha256:9f8a311825b56b6d60169d75e71b68f11d882a77f1d1b042b8f35a80b4943cbd \
    --hash=sha256:a089e49fcaa978302447b2e63118b2b0f366a25e914c5d7ac8c30b3e5cc61e3a \
    --hash=sha256:a1144617199294fa63f03d0b18dc3bc438cf7bf5beb21c2975256a3d9a22d3d7 \
    --hash=sha256:a6ccffd6da4488319439ce9e90e694aff71631444f46fe1fbd4f7c7c12cd049e \
    --hash=sha256:ab77c93385095d1eeb89c81cfa1b47d8f1a0f8b20010b2f6083f8b692d4101c7 \
    --hash=sha256:becb84847713a9109c8a7e1e2f4997419a34d1b769bd747753a6025f62f85556 \
    --hash=sha256:bf8908252f6b3ff6e860e08a0f7606ea32417ae572c0632e136d3402cd88bccf \
    --hash=sha256:c00aa444033bac0379413728e92223c7e2f2b5b85fb3e9284fee19239b6ad8a4 \
    --hash=sha256:c728441838966e46b5f95cb0973975c85bff80b65686206ef37fef7611759475 \
    --hash=sha256:c96ad454e26aa7797d7b49094e9fabd1f1d1716231a78bb8c50dedd9052ac7e1 \
    --hash=sha256:cb980fbd4e16866a57af32df42bc88c75c6af8f59fdc5249e085343aa927a74b \
    --hash=sha256:d09d1a9334565a35fcc5866bd4051bf20a596d385c189d783cbd4913d30678e9 \
    --hash=sha256:e037624ee3b38339ee5b2d3942ef701b09a04307b59f337d732c6651b7859a2b \
    --hash=sha256:e08b5d918f4be5be59aa9534f55ae80e286ba3a28d5b8dcb3582850c7cea6105 \
    --hash=sha256:ebe1534c29606232c8da2331718a6051012b8ed584a3ea5f53a5e88cbf8e93c9 \
    --hash=sha256:f4bdc3f6b34cf9d05fce5b7ef02c48b767edf75679301f2658bc8f13f328faeb \
    --hash=sha256:f9f3231051f23c3779206de45f40396d571a69eabde2905947d5e89421d23acd
    # via eth-hash
pydantic==2.14.3 \
    --hash=sha256:1054f237f4d4733e5a30e1e2333bd33a2004ab9ab1510bd053a9a31bb48e232d \
    --hash=sha256:3f7b347782ab7e4cf4c798496ae3a82787d9f21ec12676a9c564355eeef8daa8
    # via
    #   -r backend/requirements.in
    #   eth-utils
    #   fastapi
pydantic-core==2.50.4 \
    --hash=sha256:0001d6920e3a5d92758cda460d6dc9f918a78ad6d5d092f1c8b5395e6b775356 \
    --hash=sha256:0574866e05f6adeecc520d87e87dd06210c0a51706341f6ef8421572f5a64444 \
    --hash=sha256:09450778e3ab58d3f565899fcfbf6c82926e31af29e28e799d1d50941316e0cb \
    --hash=sha256:0af56dbf8822ba9f4efcbbfdc15478f8b6fb08f1609860cb50aa2cc8476b3c34 \
    --hash=sha256:0b059a7968b1911be5a2d9a8234827ab0bef9d1e465d4b42da525894143550e8 \
    --hash=sha256:0ec20aca2b067369913716847f7dfe5f4dddf16a46965b7a70bbad5defaaba86 \
    --hash=sha256:0f87ae9db5ba8d8de40dcb93982cf8dd544e6552a80d3345af51941cc2146b80 \
    --hash=sha256:1239daaf063e62213ca1f34d96663900bd7510c42a786e843fd328af70e46445 \
    --hash=sha256:13b6dd62b5279f5b9d72f3bf918a35443ee8bd549241d9dc52d79a2c3b6d7016 \
    --hash=sha256:15bece43a02ad543c621c8305e67dedb5f27d378c5ba741e5a2c36523f8ef37f \
    --hash=sha256:16902a147b3da4840612164a5e67947104d63e978f7a57c395877a5e26690b9c \
    --hash=sha256:1afefe44ec042fbabfb4483ea258c04cf75ff4ff328d754f09b321fdaa232aca \
    --hash=sha256:1de7be9a66fc8536770481ab64a05aae5067c725f2b29a09543af00e6a417b97 \
    --hash=sha256:1e20cbde2b6deb33a51d08cd168454dd9044ec7d4474056f4d98d63f51578783 \
    --hash=sha256:2039e323acee9abfec1fb5f661776e8965fe5928f3b7f8431900a774cba5c317 \
    --hash=sha256:219114f8dcdcbe4720d82ef016b1287ce5a0a67d7c69ca61524eb72e82aac344 \
    --hash=sha256:22e874666bdbd96d6bf629d32cd8ab376fedf1fd62585b52a42b9fa9fa6c20b6 \
    --hash=sha256:23a9ba564b2db709ff16eca990992ba95a19069972b34bff87c81d4b473cd755 \
    --hash=sha256:25e7e1080f9f7ce7cd9d114b31470ce912771bd02f38c824721d3c35d312abff \
    --hash=sha256:26cb012c4b8ca9f847bd0ac15978bd3d0f55b050bfbe6c47355edfc7e945029b \
    --hash=sha256:29358a8ca74e7d81158d14e2b10c904bd18773293ae3788716c0626fe0342347 \
    --hash=sha256:2980a701be88f9128a7470189fa3bcda5387f76c298a6f8e000fc29eb2a6f4e7 \
    --hash=sha256:2a60ec2a57ac3ef3767e526e9bf706ec75aa3d79c4ea134d9d4fcf7c62a297a7 \
    --hash=sha256:2f42584e5785385f681163a42506cab0d51295e17599a648396c52a7046c1372 \
    --hash=sha256:2f5cc5bcb94063fbbdfd285a2b302da34af07491337c10bb35de1d5220fa1583 \
    --hash=sha256:2f6767122b37c780bb756a720a4eef2bc6a050a0a1143428834b3cbc89448bd2 \
    --hash=sha256:300753f71c73302e218124baf995f00058e085cd01869bd9610bcbd0bd4500c1 \
    --hash=sha256:30d4dc35bc0eea52202a90b3820445ee0072c820241bfa710a623a078c9b267b \
    --hash=sha256:32a991aebd165f227b7c7c60bb9d66c2c7de9c24308552da264c9938fde0f8d6 \
    --hash=sha256:32d6dda86383645ec428ea64dfc277036f5cbc60a72238eab28b91a3fdb9a113 \
    --hash=sha256:33b21f69540a12c2053cd1d95766d8bd9667a3897f7c712a642de8aa37eb0865 \
    --hash=sha256:39f489ce31272073e6e146f6781690f9c1ee8c126836e6403361ef91154d89fe \
    --hash=sha256:3a48a5254d15a0ad050318bfc7a9566d4ec740118187e8f303e47a6840287eb7 \
    --hash=sha256:3b8ee2589a082739c522c1fe4be227412fcf108b903abb6672ae2f5570558882 \
    --hash=sha256:3de6c2a4df2af0ac9ab4dc1488746fe8b1a90e27955d870d9edda3187d20092b \
    --hash=sha256:3e0b395648c6cb871bceb2906907f255dc876ec425f2d5b024e129985cea8519 \
    --hash=sha256:3e547ceec1da7382f01f9e13963023e53367a71802c88778b21b9645a077cbdf \
    --hash=sha256:41b2cd8b29dbb5a4c9828a70f50d1abfc92011115c813213d3a91205c6f731b3 \
    --hash=sha256:41f4f8ae714e4fea1d635880f8a1af715ecf080eed4d13c5b04a0f3210f9c61a \
    --hash=sha256:474f7e598c7902165662a5d5160d3fce31037890a2975a9871ebf7c05862300b \
    --hash=sha256:477af785d1846e4e96bf56983b92ea7553aaeccdeb8acdaa55c7cee9eda0ae32 \
    --hash=sha256:49eb1241a969a5994db6880c18c012b6cbe2340343d8f529721571806583e500 \
    --hash=sha256:4c29b8f2d6417069bb1f257e6b9113f5d64dc2f554cc200ea90b4fe2c5cdb733 \
    --hash=sha256:4eb15be588407148ef5937dc8d9256a71f6b115e6cddadb7aa20b6ee384680dc \
    --hash=sha256:4eda7e3fdef382b7d4492745988a5baaf6953923a337f8b9dde5f76fa8afde20 \
    --hash=sha256:523466eba8ee10f7480f3c2057563145978011c583130d2cc01fb1e7af808e25 \
    --hash=sha256:57fa0a9490785139f1a4e4f43891830d55dfe4408845c0c9cb5eff4aeaf75f69 \
    --hash=sha256:5b26e5f1793b96cdc60242bf38da86ff24a27a708aa396214cac9b534bf571c7 \
    --hash=sha256:5bc1811ef2b4d4ba63e8e452f6e332b6374bd1d2cbbfdf66826c8cb1f71dd10d \
    --hash=sha256:5c074454dc6d4f6f4ba6561a56bf33a14db7651d882a5a5321ba3ae8868e082d \
    --hash=sha256:5c1013647be741647895c102831dcf79c34209662dbb683df9efb864417ed7d5 \
    --hash=sha256:601fce6cea9ddeaa85329e12e7f351def38d233075f42a3012b9c48071b02941 \
    --hash=sha256:6118e5a5550e36582e19bac1a403711a748f9f18251b054c326d3db02aaa7a18 \
    --hash=sha256:629eae995185540406e3635df5d5cf1d44f19ea240840b835d3f44541ff694d8 \
    --hash=sha256:6348ad12fa741bcc9c2f173e99fbf27cbc038826d8c31a4a7d836eca27878ba2 \
    --hash=sha256:65376dbe1ab4dbc768ca2b72b7c13993562c035f5925fd3bc7ff9c8c585c515d \
    --hash=sha256:6619d49a89a15cd04334f76fec530c155923bfc60da74ff5d815a52629e1aa6c \
    --hash=sha256:664e74848c2f5fc27db8505fe24e1ecd3ac669412913bf73d176916f86cc08e2 \
    --hash=sha256:67f7cc397e1d5556a801d1cba74de0d27d827eb242e6c036c0ca273c745414f1 \
    --hash=sha256:696613a0c0e7b2b35356e389ba4195ce20cfe7a2fc2e992c87d974d973eabec7 \
    --hash=sha256:6c5687b59b6ba0f663c4f2f15470f68507d6b45ccd3a19ee6d224f95cbee70d8 \
    --hash=sha256:6c7d7b0b596319e9ce79ef96ce57a14054a2eac629c0588a0539187a218be799 \
    --hash=sha256:70dbc9f83c41f37a4faa62dae5203853847223a891da446f48ef2efcfd5df806 \
    --hash=sha256:71395a43da5584bb70556f380387e15f845c0dcf76373c1afbfa0025737576ac \
    --hash=sha256:71ade6d2e445839350d589ff99bbddfde16f3f32db28da5c894a09f99c8b2a03 \
    --hash=sha256:71e03d2ea1a221d020cfc5b6cc8bbbedef23a06704c70fcf4d0afb42965b22d1 \
    --hash=sha256:7210398a1607ad607dc73196e575b3148b00a333cbb602ddbe1b60ba54554f43 \
    --hash=sha256:7472c39480ccc11dda69a196d1b7c7a6b48eb6594b77f05d945599d3e47f731c \
    --hash=sha256:7646353a5a7c553c04167aca628e2550b538f492765b03ccf34321a560acc43c \
    --hash=sha256:76e0065998159244ff4c097a6c05ff08019c6fbb6e597a85846e73044f0215b3 \
    --hash=sha256:789a6453e5ffd18a7ab6b8c3a0dd8403053829197ec258ecb90c604c21ffcc99 \
    --hash=sha256:789f88dea57841cdebef392b5d6e90444d767117e9ff2e0d9172df5c9de6690c \
    --hash=sha256:7ac2769a7ddd661e07e26c12220adc31b17014c48234b2a5a88993b8d4109e09 \
    --hash=sha256:817953730e4a73a09008b010c4a42396cefe799616a22df2ac21d3927b3080cf \
    --hash=sha256:83d2beac85b757bfc404c5c0612df51c4ef33bbb7be65cf4a96b4da7cbc4ff4f \
    --hash=sha256:86c7c4615634b5c57a79770f5b738354e45ae219a89949aeae84f19169a05283 \
    --hash=sha256:8923fcd49f875e8a0448d7223d1fdf1a9973ae2d1f20d4158753ceb8909facd2 \
    --hash=sha256:8cceae48ae7f94990c2f4e36291e9ec9868735e8b0f19e4489a17b0422338466 \
    --hash=sha256:92f8f63df729061bb14558ed740e7a222f6e2aa6c2e6a5bcfb4e706676562049 \
    --hash=sha256:930ad463d3fb7a340d323bcc496ec32dae469ec9974c29ff569f19806b6b03b4 \
    --hash=sha256:94733cb447c37b0ce6f71b39ca1288d5f966a084023a5617b4cc35a852586859 \
    --hash=sha256:9be1cfe715ecaa060ffd5d599ef410b94ef2697a0eed4cee562f788a2aa2175b \
    --hash=sha256:a0c5210d038418a115e7cf8706bfa611bd14add2f5787274dba45aadca3155e0 \
    --hash=sha256:a2f8716344bbbd10443391be0b1f2003b34949e3c4e6883005c2bc498ab6b64b \
    --hash=sha256:a4bb174bd65f795c39ad6642d9d5bdc43351b306b7d0a654ab0d0abb38be245f \
    --hash=sha256:a70d5effebd81ebd8e15a8aabdc7980832367b2b00c36543bac378977004cc80 \
    --hash=sha256:a9ee990bf2cfbd81574c5d4f9f6c9d480a14b5b43d2c4f2ca13f4c6f48089394 \
    --hash=sha256:ab2822bcdcefb54d1e8ca29f5e3ec3afe160fb794bb3a3a73b09d11ed2671104 \
    --hash=sha256:ad92d255a165cde5f9882ff69699eaf5495e0a1f32e97566bbbb80f11e46781f \
    --hash=sha256:aead3b74b68396bf0feab5d57e050b730ded7df55853c1e048a87e00aaf033c6 \
    --hash=sha256:aeb2e123cbf978a905e9f55155c1b8316fbbfa7cf64d04521fe174bab302d100 \
    --hash=sha256:aec3c2d741a8e3ee993de7f95f37afb51e31b169c95dbd29da4cf6688f340914 \
    --hash=sha256:b0cdb655fbd1562c2dfc9986f9103a106f7058cd0915afc6e656d4b1d73f3387 \
    --hash=sha256:b26f39a5be3cd91a2035818be3d0ffdf5282c3e1f5f53d3b80b7024021acee52 \
    --hash=sha256:b2f2d13239487cecaae98c9f4d5904ad0737643cdf8873c88ec6a78b12214f20 \
    --hash=sha256:b300a30304c4c6aeab03ed06809819d9eceacdd58441d3c7dffe41edfd006091 \
    --hash=sha256:b42f64825f5d750228f08318a9bf4d723b7ecb4c472aedcb3013c3ec2dc1f949 \
    --hash=sha256:b67d38e8bb0ade7e6e84575e4bb153fab35b122458077273aeb08fdf12be9d2c \
    --hash=sha256:b867f9fd183d76977f810c626d539265183c25b2284762893a31e8d6cacc81c0 \
    --hash=sha256:b99bed995ed7c41515c11fe2beb86f8a6cc298e5537cae2f736de2f982f74ef0 \
    --hash=sha256:bd46bcc28ed85d3cf71581b42d90b4ebd1f2062f81879519fed209f8a4d1cfc6 \
    --hash=sha256:bee28aab5a580eec673f7b68dfa8dece3dd37bd207ef8d22fafe23a8e9837296 \
    --hash=sha256:c04e9d920e2674f54651fd260a15c5d2843526c73d5242ee4311325ddc9573b3 \
    --hash=sha256:c4c5a1770ecfe8bdb6c6f09f8d81ea4de04f7efb012fac1efa4ad315dccc1fd1 \
    --hash=sha256:c733087ecf7dde06b1d071679bfd5f3ba03266ba77814c1c7253bc48c9adedd9 \
    --hash=sha256:c813ada7a651193acda85b6bc1cf12abd4b37cd25c7c6a75d7183512cc374969 \
    --hash=sha256:c81d98e27d9d9261909dcccab1ba5d6ea1c98b0bb9470e368604614fd1d36ddd \
    --hash=sha256:c81e35862aced259177a537ce1a6264c3a97bae1ced184ca9dc10ea754563688 \
    --hash=sha256:c856e439a9d54d514e81a7131229ba151cdf81df7c408e0f6c89340e5003dfe2 \
    --hash=sha256:c9e70012926e97069cdd09221861aff412aa94e4cac2e019055cdb79485b150c \
    --hash=sha256:ca83a32b2b41653d89f09a3d22b770bca96da72273bef8f7a68136bdd1e8b823 \
    --hash=sha256:cbf0777d54672990b10cb8ca9b0523499e182d7e2ea39f86b138519a902aa601 \
    --hash=sha256:d49127f137f871cde3c5650af33bbbdcee02679dae76e020902fa106f522b8ae \
    --hash=sha256:d690121e80ab16e623415351ab24713534d4e500b3cadff216409cb6826063d4 \
    --hash=sha256:d6a166978f22f10cb91413f70519861605219346decf65bc79008f9257c94afe \
    --hash=sha256:d6e3485a5e5c01fb5339c1ee3d4b9e21e2135a2a9d44caafb71acd994487ee7c \
    --hash=sha256:d7d406709ae924cf0b08b8282ca2f0e1c90526911d93bc040557cbc83b74c55f \
    --hash=sha256:d8201c9f9035520cdcc7dcad383b039ec8123969b87e01cf27c3dd883c02313b \
    --hash=sha256:da779ae50b46f3f7d1e1b5f362fdc0ad376a49fd55f6f3122dc2b6149936cdf7 \
    --hash=sha256:dcf2c7eaaa4cafe8e49b017e5bb49e76e084ab6f0cd712ee4019c812b5cf68b8 \
    --hash=sha256:dd8bed00731a21e3106e5dd6bbffb6c775a2c0bbc7c0c9face534d830057bdc9 \
    --hash=sha256:df1c174796cd63eb6b139f7daf783affe1f3ed659605850e843b24764c21bfc5 \
    --hash=sha256:dfcf6e51000b34f7026322cd9ea9bc340d745637e27e0bbc22f504b4f6b967ee \
    --hash=sha256:e498900bfbf7ddddd862f810440c09e9b81674739e8a11d619b40906dccd4a9a \
    --hash=sha256:e512c75ec5cf4475c1aa50ad975ecdf253f4963b06e152e1a11edd6de4010753 \
    --hash=sha256:e5bd109d095aaae989a0463d5ef0fcc43e9ddd5de125e656d3c119a79e466380 \
    --hash=sha256:e6b4b08d09054310a4dc389fa61ee22a7a5a292cb23ab8a985136ca8828bf924 \
    --hash=sha256:e6da138a1ecc1341c8b788a5ee822670b03788e1f5decf7af9d461de6e508b8e \
    --hash=sha256:ea2f61b0bc12f3592288503961b764579dea0658852d96a0b3d823614d808821 \
    --hash=sha256:ed9c0b6f236648dbf30d57e9f57e1f74878caafa04833a19f529b5ba5164b7a8 \
    --hash=sha256:edbca8789fd10f0de534b660a6b4c71f1fd18039679c918dad392ab044bb37e4 \
    --hash=sha256:edc17549ab592e33cfcaf285f047bb75fcd98f608aa9309af1187fd736ce9641 \
    --hash=sha256:ef8a9ddb2e2a4eae4abb72dc0710eca6c2726779b0664bd10c3ce9fcfaed8c4e \
    --hash=sha256:f08ee8248aad2d054e5bc4c73554d4505464698f6d754f16198dbc5764e9821d \
    --hash=sha256:f1d62fb172db35c6478c9323da34ff37d1f3d37d7d44337a9d94ba8c583e5730 \
    --hash=sha256:f8fd23653a252cefabea11cd041efd7b80bdf403e43a36dea53f9cb0aaa21f0f \
    --hash=sha256:faa4e96385c820ce9d7f7a623486e23d4134ae3c9ba2071e44e0ab5a5a5002c4 \
    --hash=sha256:fb2bb5b557080da398b866408117d98fe9731a12334afd0cdff221b458cdc5dc \
    --hash=sha256:fc04affef30be98c1f36f0c422a4061ef618fdc1dde79f5ad5458dd496fecffa \
    --hash=sha256:ffb616d8d55965839670301dc3bae3abacff560a7e137a89056058a8a9da4d96
    # via pydantic
pygments==2.21.0 \
    --hash=sha256:2363c69b61c4a97c838da3b130dcd6468f4848992b21a82f2a63ec34377137d9 \
    --hash=sha256:610ca751c9bc2492b38eb9a38a7fbc93edbbb2d7182edaf34e66ae493dee5c8c
    # via pytest
pytest==9.2.0 \
    --hash=sha256:07acdcf88ec174f907dc01af70bf52d49b014bbab03faeeade31c96b18c2e588 \
    --hash=sha256:97c4f3b1f3c7414aa36465e09b8220f1d03627993bd51b1282e193753c80557b
    # via -r backend/requirements-test.in
python-dotenv==1.2.4 \
    --hash=sha256:42269a8a5b3fd54ffa6f3d84b18abed50064717576b4ecf03dc4a55d8aa04fdc \
    --hash=sha256:f0d53e69935a851c0dcc78f3ab7aaccd8cabef0b92382b576b824212902873c0
    # via
    #   -r backend/requirements.in
    #   uvicorn
pyyaml==6.0.3 \
    --hash=sha256:00c4bdeba853cc34e7dd471f16b4114f4162dc03e6b7afcc2128711f0eca823c \
    --hash=sha256:0150219816b6a1fa26fb4699fb7daa9caf09eb1999f3b70fb6e786805e80375a \
    --hash=sha256:02893d100e99e03eda1c8fd5c441d8c60103fd175728e23e431db1b589cf5ab3 \
    --hash=sha256:02ea2dfa234451bbb8772601d7b8e426c2bfa197136796224e50e35a78777956 \
    --hash=sha256:0f29edc409a6392443abf94b9cf89ce99889a1dd5376d94316ae5145dfedd5d6 \
    --hash=sha256:10892704fc220243f5305762e276552a0395f7beb4dbf9b14ec8fd43b57f126c \
    --hash=sha256:16249ee61e95f858e83976573de0f5b2893b3677ba71c9dd36b9cf8be9ac6d65 \
    --hash=sha256:1d37d57ad971609cf3c53ba6a7e365e40660e3be0e5175fa9f2365a379d6095a \
    --hash=sha256:1ebe39cb5fc479422b83de611d14e2c0d3bb2a18bbcb01f229ab3cfbd8fee7a0 \
    --hash=sha256:214ed4befebe12df36bcc8bc2b64b396ca31be9304b8f59e25c11cf94a4c033b \
    --hash=sha256:2283a07e2c21a2aa78d9c4442724ec1eb15f5e42a723b99cb3d822d48f5f7ad1 \
    --hash=sha256:22ba7cfcad58ef3ecddc7ed1db3409af68d023b7f940da23c6c2a1890976eda6 \
    --hash=sha256:27c0abcb4a5dac13684a37f76e701e054692a9b2d3064b70f5e4eb54810553d7 \
    --hash=sha256:28c8d926f98f432f88adc23edf2e6d4921ac26fb084b028c733d01868d19007e \
    --hash=sha256:2e71d11abed7344e42a8849600193d15b6def118602c4c176f748e4583246007 \
    --hash=sha256:34d5fcd24b8445fadc33f9cf348c1047101756fd760b4dacb5c3e99755703310 \
    --hash=sha256:37503bfbfc9d2c40b344d06b2199cf0e96e97957ab1c1b546fd4f87e53e5d3e4 \
    --hash=sha256:3c5677e12444c15717b902a5798264fa7909e41153cdf9ef7ad571b704a63dd9 \
    --hash=sha256:3ff07ec89bae51176c0549bc4c63aa6202991da2d9a6129d7aef7f1407d3f295 \
    --hash=sha256:41715c910c881bc081f1e8872880d3c650acf13dfa8214bad49ed4cede7c34ea \
    --hash=sha256:418cf3f2111bc80e0933b2cd8cd04f286338bb88bdc7bc8e6dd775ebde60b5e0 \
    --hash=sha256:44edc647873928551a01e7a563d7452ccdebee747728c1080d881d68af7b997e \
    --hash=sha256:4a2e8cebe2ff6ab7d1050ecd59c25d4c8bd7e6f400f5f82b96557ac0abafd0ac \
    --hash=sha256:4ad1906908f2f5ae4e5a8ddfce73c320c2a1429ec52eafd27138b7f1cbe341c9 \
    --hash=sha256:501a031947e3a9025ed4405a168e6ef5ae3126c59f90ce0cd6f2bfc477be31b7 \
    --hash=sha256:5190d403f121660ce8d1d2c1bb2ef1bd05b5f68533fc5c2ea899bd15f4399b35 \
    --hash=sha256:5498cd1645aa724a7c71c8f378eb29ebe23da2fc0d7a08071d89469bf1d2defb \
    --hash=sha256:5cf4e27da7e3fbed4d6c3d8e797387aaad68102272f8f9752883bc32d61cb87b \
    --hash=sha256:5e0b74767e5f8c593e8c9b5912019159ed0533c70051e9cce3e8b6aa699fcd69 \
    --hash=sha256:5ed875a24292240029e4483f9d4a4b8a1ae08843b9c54f43fcc11e404532a8a5 \
    --hash=sha256:5fcd34e47f6e0b794d17de1b4ff496c00986e1c83f7ab2fb8fcfe9616ff7477b \
    --hash=sha256:5fdec68f91a0c6739b380c83b951e2c72ac0197ace422360e6d5a959d8d97b2c \
    --hash=sha256:6344df0d5755a2c9a276d4473ae6b90647e216ab4757f8426893b5dd2ac3f369 \
    --hash=sha256:64386e5e707d03a7e172c0701abfb7e10f0fb753ee1d773128192742712a98fd \
    --hash=sha256:652cb6edd41e718550aad172851962662ff2681490a8a711af6a4d288dd96824 \
    --hash=sha256:66291b10affd76d76f54fad28e22e51719ef9ba22b29e1d7d03d6777a9174198 \
    --hash=sha256:66e1674c3ef6f541c35191caae2d429b967b99e02040f5ba928632d9a7f0f065 \
    --hash=sha256:6adc77889b628398debc7b65c073bcb99c4a0237b248cacaf3fe8a557563ef6c \
    --hash=sha256:79005a0d97d5ddabfeeea4cf676af11e647e41d81c9a7722a193022accdb6b7c \
    --hash=sha256:7c6610def4f163542a622a73fb39f534f8c101d690126992300bf3207eab9764 \
    --hash=sha256:7f047e29dcae44602496db43be01ad42fc6f1cc0d8cd6c83d342306c32270196 \
    --hash=sha256:8098f252adfa6c80ab48096053f512f2321f0b998f98150cea9bd23d83e1467b \
    --hash=sha256:850774a7879607d3a6f50d36d04f00ee69e7fc816450e5f7e58d7f17f1ae5c00 \
    --hash=sha256:8d1fab6bb153a416f9aeb4b8763bc0f22a5586065f86f7664fc23339fc1c1fac \
    --hash=sha256:8da9669d359f02c0b91ccc01cac4a67f16afec0dac22c2ad09f46bee0697eba8 \
    --hash=sha256:8dc52c23056b9ddd46818a57b78404882310fb473d63f17b07d5c40421e47f8e \
    --hash=sha256:9149cad251584d5fb4981be1ecde53a1ca46c891a79788c0df828d2f166bda28 \
    --hash=sha256:93dda82c9c22deb0a405ea4dc5f2d0cda384168e466364dec6255b293923b2f3 \
    --hash=sha256:96b533f0e99f6579b3d4d4995707cf36df9100d67e0c8303a0c55b27b5f99bc5 \
    --hash=sha256:9c57bb8c96f6d1808c030b1687b9b5fb476abaa47f0db9c0101f5e9f394e97f4 \
    --hash=sha256:9c7708761fccb9397fe64bbc0395abcae8c4bf7b0eac081e12b809bf47700d0b \
    --hash=sha256:9f3bfb4965eb874431221a3ff3fdcddc7e74e3b07799e0e84ca4a0f867d449bf \
    --hash=sha256:a33284e20b78bd4a18c8c2282d549d10bc8408a2a7ff57653c0cf0b9be0afce5 \
    --hash=sha256:a80cb027f6b349846a3bf6d73b5e95e782175e52f22108cfa17876aaeff93702 \
    --hash=sha256:b30236e45cf30d2b8e7b3e85881719e98507abed1011bf463a8fa23e9c3e98a8 \
    --hash=sha256:b3bc83488de33889877a0f2543ade9f70c67d66d9ebb4ac959502e12de895788 \
    --hash=sha256:b865addae83924361678b652338317d1bd7e79b1f4596f96b96c77a5a34b34da \
    --hash=sha256:b8bb0864c5a28024fac8a632c443c87c5aa6f215c0b126c449ae1a150412f31d \
    --hash=sha256:ba1cc08a7ccde2d2ec775841541641e4548226580ab850948cbfda66a1befcdc \
    --hash=sha256:bdb2c67c6c1390b63c6ff89f210c8fd09d9a1217a465701eac7316313c915e4c \
    --hash=sha256:c1ff362665ae507275af2853520967820d9124984e0f7466736aea23d8611fba \
    --hash=sha256:c2514fceb77bc5e7a2f7adfaa1feb2fb311607c9cb518dbc378688ec73d8292f \
    --hash=sha256:c3355370a2c156cffb25e876646f149d5d68f5e0a3ce86a5084dd0b64a994917 \
    --hash=sha256:c458b6d084f9b935061bc36216e8a69a7e293a2f1e68bf956dcd9e6cbcd143f5 \
    --hash=sha256:d0eae10f8159e8fdad514efdc92d74fd8d682c933a6dd088030f3834bc8e6b26 \
    --hash=sha256:d76623373421df22fb4cf8817020cbb7ef15c725b9d5e45f17e189bfc384190f \
    --hash=sha256:ebc55a14a21cb14062aa4162f906cd962b28e2e9ea38f9b4391244cd8de4ae0b \
    --hash=sha256:eda16858a3cab07b80edaf74336ece1f986ba330fdb8ee0d6c0d68fe82bc96be \
    --hash=sha256:ee2922902c45ae8ccada2c5b501ab86c36525b883eff4255313a253a3160861c \
    --hash=sha256:efd7b85f94a6f21e4932043973a7ba2613b059c4a000551892ac9f1d11f5baf3 \
    --hash=sha256:f7057c9a337546edc7973c0d3ba84ddcdf0daa14533c2065749c9075001090e6 \
    --hash=sha256:fa160448684b4e94d80416c0fa4aac48967a969efe22931448d853ada8baf926 \
    --hash=sha256:fc09d0aa354569bc501d4e787133afc08552722d3ab34836a80547331bb5d4a0
    # via uvicorn
regex==2026.11.15 \
    --hash=sha256:03e3e31271f40e17f038e2810014a15b3e9b0950c8dac5ca910a3375ffc7b112 \
    --hash=sha256:058e6aa045d02985490d6622b986cb7db25929890384faf642233539439b804c \
    --hash=sha256:0a24a03358c429457365e600ad639ca6111b61a6275dd2756b4e02a792ec8477 \
    --hash=sha256:0e1cd15586d8afa75a925f1837ad347e61e3d32d9bbe0b0e63edb194b4d718c5 \
    --hash=sha256:0fa62f316890f582ec536aa4e993b8e3679d493b45d87de77b59e9df2325ad28 \
    --hash=sha256:119909bbaae76605210572042196de125e261037f915dec273af3b13fae65c06 \
    --hash=sha256:14feb390805c099e16bf7d37e5f574068eeac59c55336a76d0c1c6f7388b2510 \
    --hash=sha256:150f52dbcaf759d94c73a61dc31ccc60eb8a552acafa43e99e3ed76405173170 \
    --hash=sha256:19989877c737d3f648a6addd2cba45b2698b895cd15ac37388eb4af48b6af819 \
    --hash=sha256:1b34d1f63493a14845e70b72a53eb6b1542f63c44cb615ecf2fd68ec470ed489 \
    --hash=sha256:1bdcc15a5e10be63a05f6660ac28679f7ab50cd48d8a53c9328b030d2bc36060 \
    --hash=sha256:1c3c89fbbb08d2f75e36179d27154e867836656a9ab57616aaf8042c089c0d20 \
    --hash=sha256:1f05e0ea23b59b4a69e08498c6d2b58eb94719dd1966e97b73e4c1df1604db38 \
    --hash=sha256:20a86cd29d0323feab48ddb630cd7a48e66355504e6f4661329f11a931ed58f2 \
    --hash=sha256:20fb02e33c0e3c0a265d1b767c359c92d0df9292292c280ff67ace49e3e05467 \
    --hash=sha256:2388100a73abc2205b22b37f292661bfd1b221be0fde996e5e4f1ad272335471 \
    --hash=sha256:259abe2f6d24a87928715f758f55ad8bad58f02c950447cad42f46752cd96c66 \
    --hash=sha256:2ade9b8a36259183539c2eb82cc163ebaac1c38d14b4a30da9433295a4610dc0 \
    --hash=sha256:3232156a2b62a063f21aa155154e9cc943ca05eeae1d1a00dca7910c7cc1976c \
    --hash=sha256:34fd5add8dedc9b1de724049951e3835afddc21cc43e2741cdce6e1c92b88b81 \
    --hash=sha256:37f839f3a65368314d232376c754eee726ce4a34030c18247c76d238ef0ff249 \
    --hash=sha256:3a16f20dcfb68ad67bcc326757facad9b3e922693409c1c8c0deea3869e70669 \
    --hash=sha256:3b896ba13443de0048e7adc18632ea04a163641a77e977a010cc178f45b2352c \
    --hash=sha256:415ae840ea09b36e40fe602d65a84c2fec12a5bff845d932a6cc863c94a60b96 \
    --hash=sha256:42f9f6d0f3698f8b32cfe45b03cbd1830a7c203c9930fe15a1516ab9dda19c36 \
    --hash=sha256:481626b285706374a83f7ce569f2d1a0c640700a569d5ca54dba1d2668e03a04 \
    --hash=sha256:49ca893a13a1fb68fcec24ddf19e8c8dfb13fef697c1ed9d65711b5881d03180 \
    --hash=sha256:55db42bd5d8de089e2ab3e5ef48a83c013fa6eb81cc69e3e124556762b61cff3 \
    --hash=sha256:5607a1d49b4ef9d4a61de1a84902a09e4bd6619be71712d7c32381292ece5063 \
    --hash=sha256:5de7aeead82b6f40ec8524555bcbfdf21824ac97fd8e219598008befba56fc91 \
    --hash=sha256:66a49a7a63c0d77d0abe20edcc2d9466c8bb7b6a78d77c61871c768d6894f72f \
    --hash=sha256:681e92c0de78a5124e5a2e53788538c7acba4c8086d90623fc8101840583d40b \
    --hash=sha256:6dace895669eb1a4e4c02ffa6595fc4f02873de53f88fc21e70d41c4451220a7 \
    --hash=sha256:7011045ea36d3d642ae5207f2f80f0486f3495f6107326bc1d9a9c68b2ba9f72 \
    --hash=sha256:702089e41de56efc2cf4a690dcdc6c16e80833bb336eeee70b61c147bbb608f4 \
    --hash=sha256:7288fae326a15b1ea57c6b07225a1b6e0b68def5dbe7670651a35e4af61f785b \
    --hash=sha256:74e0b34c79b7c27e47d5929e565ab703a2149e89c5d50d99e06e33410ff29394 \
    --hash=sha256:76d4a6f241bd25e915ee292722cd06610d417689d11f9b1080fcb3693952fe6c \
    --hash=sha256:7848463f856954ca7991c076cad16734329596417e8ed266b1753ac09dc51097 \
    --hash=sha256:7912578bc32a25cde9648f35ef00e064464792980f43fa0a690501277e33042e \
    --hash=sha256:7ad141cdbb94ee48a9128b7118bf82b4df2b80f3b3caa22c36045da49e765481 \
    --hash=sha256:7ddabafb036132a20a8868637bfade62a98e5edefc574a52a91ce73961bc4e47 \
    --hash=sha256:7e0562f26fbe338b614691a3ab7040392b17c5ed1cb26e04032c9c1a874b0040 \
    --hash=sha256:808be73b8fcb4bc9f1996ce0dead2e49aaeee0cd11db0691f7b63eea7c0f8448 \
    --hash=sha256:81130194b54191230abe0bc57f15f70f18147d1c1c7c237f85e6a2425c1c0445 \
    --hash=sha256:81a0a8a2cecab76abc0fbb4d50f849d004a6128accb32d77109b92e8324d4272 \
    --hash=sha256:82abe7618741745c83a8cf3f0decc4605c3bb5a2b6e1bc5e7412be01ed10eabb \
    --hash=sha256:8721e5331ed77ddc52e86e2f3111840e58e3182bb049195fb632c441e8ed853b \
    --hash=sha256:88da86058c8ee083aa4ecb8c73bcbb46e388a34a4d548b73c834e77409a445a1 \
    --hash=sha256:8965eafcd408db9f44d7ae9debf052dfbad3748972510bc1c7e2d6241645a3bf \
    --hash=sha256:8a194defd67c120d7dfbd8459b9d98057bdcd03a8466b977d4d237a526c053a7 \
    --hash=sha256:8a3cb0651bc61270f3db6f733a277a9c1bea006ab9e0bf17d5a1ae36ea55def6 \
    --hash=sha256:8ba7541b08666615b6a5348fb9b2553dcdb7b6543089f318b77135667c3a7d43 \
    --hash=sha256:8f1c6871464b8da493f1f6828f1073725a0e9cbaacb1181a3334e65422c062ef \
    --hash=sha256:930c3244a9128d9546c50f9b03c01c22b3674bf006fd8830f2581e74bb5f1105 \
    --hash=sha256:958661f35e8f260fea889a9a4b42db0e2756f85971c8f7371d9059cfd1997f70 \
    --hash=sha256:95cf02fb529fdda5f9414303e3a9c0e1807bc4a00ae5b0ac214e66812fa175aa \
    --hash=sha256:99e61a4f575b3439de59de524bed94d144b22a11877407c81c702ce98fb4e1d3 \
    --hash=sha256:9a7d15f046e1ea4be447749462ad588effe5fe4c6e26271649385d89767d6e9b \
    --hash=sha256:9d304418a1de575974d85c1d3b4ca04b8371d18cbe55c9f953fbaebcb61741c6 \
    --hash=sha256:9dee9001be6426e1ca58411e5b77dbf297d89cfe4f1d3abe78595ecd912adba7 \
    --hash=sha256:9f94950edcaee1925e1e9ab11d1b458029d525f42b32eb8014c93ead19a22fdb \
    --hash=sha256:9fc28a3e2f8a1d6930dcdbefb31a80a82caa86619980f147d5bfeca30eae76b3 \
    --hash=sha256:a489fde13c1f49325ff8b3f4ac2138631edd093c02dfbfa31921cd8a478e8aff \
    --hash=sha256:a99aa9a355ebe33cc7a68e6651c20712f338fa57a8e8cebd782e4208543c3b46 \
    --hash=sha256:aafeb64c8569d69edfbf772feba49d2a001d3dca0f43e6a71e3735587ecb8222 \
    --hash=sha256:ac637b5ad26f868091fd939426dc5aa4b75237c2cc72196cab756a861abd107e \
    --hash=sha256:b22436339fe2fbf5e932f4b187dd1244663f05fe96d255c11c0cb1adaaa13576 \
    --hash=sha256:b2bc7e596c7fd46f303a42ce40b4e9c08fdd37f431695052acbee2e7ac7db6ae \
    --hash=sha256:b55f41770984827e083808892b25022b618a74e228887bdfc51574621dcf96e9 \
    --hash=sha256:b569ef5adf7dc957c24602b243cc3af6f4e8fc80d688d528ec478b4164f3f1b8 \
    --hash=sha256:b90e34261f0cc8ab174602a86bfc0b9b89825ba7fa05b996a1c97a1426730267 \
    --hash=sha256:b9aff8d89f72818646f192632c8249f3848a23d2c9527360de356d6025c5bcee \
    --hash=sha256:bbe5efba8a008a2a684173286be44b85b2cfc3427107662440903ccce6ec00d5 \
    --hash=sha256:befb860301d5c4736e0cdfabbbe2ea5887a7a643594f5e32c59d9a28f94a5f75 \
    --hash=sha256:c2873cc9abe12d0ad55e4ff5b616856c2e1b764f39d58e931038c06b37e5a7f4 \
    --hash=sha256:c487f7832327bbaf68d66b47e8848586e2d07ceb0028ba71a42cd5ec10585bd3 \
    --hash=sha256:c56b4d165feb65211571007f4b016d142b52fffb91b30bb4b38175cf3acd3917 \
    --hash=sha256:c58f6a5c1f080384010dfa8b33378fdc554b4ad96299d3dcbe362a7aaa50857d \
    --hash=sha256:c5d722af534ac05fea28db7876d45aaae1f8b6c504cf82a5ab27cd80e543e9fe \
    --hash=sha256:c6c868a2b8a2ca126930d2699b1a9ea7bd2134fe32107f8b5608d352783adce3 \
    --hash=sha256:c91d5a2a0b8fbf1e9deddbc2c59df93eb0de5c2314d9384969866cfaff6096c2 \
    --hash=sha256:c9d594f5785a4b0b7ad6a949ce8c799c67ee8105a6ffc8b4d5f4fd39f53bb9cb \
    --hash=sha256:ca38887219a8b77e56a8ded792a4ca6b0e78138c0ea0817de44022b0f73da3a7 \
    --hash=sha256:caeba590c348e1960ef9ce99589af4ab53b481f68b35ebd7f536abec2b072d54 \
    --hash=sha256:cb35195054f5eb044a9022a9d1c1799e0524adaa3f9ba936d2f134f3c7fa1d01 \
    --hash=sha256:cde33ba347b399d6b4f4c4ad03679a2570f945222596a56f9ca335e8ceea9340 \
    --hash=sha256:ce6afc332face9c5978dccf74c9bbee095d43b9794bc256f5acec1565c3e3fde \
    --hash=sha256:cfaf14e2080f5ced2699ebfbd5fd6cede980d331e14b2dc25235480bbd3de61d \
    --hash=sha256:d55cb1bb1f4309e7462324d70491d99b8cfe7af62c41a0e5bf42835f164fa2bc \
    --hash=sha256:d6ec7e29e62ebf93ab2a593d1137022b6025497d8610e5cb666d52f9ee5bb0ce \
    --hash=sha256:d7882799ee96f80e07cc0cc049e609ed3ccacf08fec81e47fdbbb06c0b8ea2c1 \
    --hash=sha256:d8d8f0dcd2583c0095e1764d591f35d9b974b6d98afec20b33512cc7778f389a \
    --hash=sha256:d96b2621622b040e5fec358cd9f45341845ab8517fd4d06d28088ea4a2fb2d5b \
    --hash=sha256:d9ab084d9c09cb95cce2e93bb59e19d55b98347e01649beeadf595d129111475 \
    --hash=sha256:da8dcbb501d6b3bc2c47db82fd1f3c78b7e980941db820e98562955e59c4a562 \
    --hash=sha256:dcb2f4ce63699ba4606d928ccf1e9f81557ba8b2ff263c52610253324856e199 \
    --hash=sha256:e3b0bac7b125515fee40b4df7069b2c3a89b4f722e159ccaaf78d44fe4fec261 \
    --hash=sha256:e4e69107963c47c35ca2d5f3c400e4dfe7eab5b107ab02830f712058e34e9846 \
    --hash=sha256:e53de052944732050022a81ea14f6dea25fbcfddc1c0c38def00e2ea3da1257a \
    --hash=sha256:e64ed603efac109f0ca26bb7e69ddcb5735aac463ca7dd15f7ca1eb7cf212f02 \
    --hash=sha256:e6cd01d3cefde448faacee38fcb1372e8e8687dd05a23d767e684b5081bcd0b4 \
    --hash=sha256:e7d10c6ac4e4a7cc65cc12ad61daa188c7fd16b32ba1919913b5da054ec6fd35 \
    --hash=sha256:e809decf3539660a2080b806d48a9b716b58b011a43f62f4272d256ec9cdf0c6 \
    --hash=sha256:e933aa169c3ec81518ce52b4db533eb3c7bfe5e55426a3e7f57742300263c4c0 \
    --hash=sha256:ece2f6ae38a8cd3eae07c8ca723af420351385294f989a76235a2b5bd465045a \
    --hash=sha256:f07145c751729bc78aa1a231018e4c98316c1e516514c09e926fbcb0d3b14ec8 \
    --hash=sha256:f11f0d4110a071aa6d8da35c199fdcc607271cb8c23babbf00aadc2d02b85b00 \
    --hash=sha256:f3758c3b1689ab778f3e1ae0f9aa4d22b8e4efc362e2e4cfdbbc5a208fed0bc1 \
    --hash=sha256:f48429378adb4a3e2c93ef4b551265350d712cb7cc5071538b7841a66da17014 \
    --hash=sha256:f5749d2d16ebd65e60ae1e1a2661c80ac1717e5cb2db50fb47cbeb0073108b5e \
    --hash=sha256:f8b2e49c18439db0a77533429d3ed7330671a262b8e82bdb6e9cf03b4ea91adc \
    --hash=sha256:fd90d5f29b349833fd692860ecdea1a9e6fd24127582b96234bfae15c1ae18ae \
    --hash=sha256:ff36007d31a0ba241f7bb09fd179febe221f52b3bf11798ab1b48e8b20a43220
    # via parsimonious
requests==2.34.2 \
    --hash=sha256:2a0d60c172f83ac6ab31e4554906c0f3b3588d37b5cb939b1c061f4907e278e0 \
    --hash=sha256:f288924cae4e29463698d6d60bc6a4da69c89185ad1e0bcc4104f584e960b9ed
    # via -r backend/requirements.in
sqlalchemy==2.1.9 \
    --hash=sha256:0970970fe6bc64e1718d85acf45a32728e5d33817de4c89a8bf6d5b3a3fa4f4d \
    --hash=sha256:0b44f50bd32fac29e12fce362f37a8b7e8f1e4d0dea02dcc837f00b5238ef5fc \
    --hash=sha256:0b6a25e87f313154e639632fdee02311c9b855ea957dc1a2c9e91ef1bd9b96cd \
    --hash=sha256:0c133621f738fb04bb9ce4f019c9626d61dfd29c8c54af23259bc3e54802dfd3 \
    --hash=sha256:1067003a2ae897c38600a54cb0ed9672780705c96d2002599844c782a87388f9 \
    --hash=sha256:1329560cc12ce4f345aa0e925df1bf0bc4a521a34f20f97cf9ec732f12b62bef \
    --hash=sha256:150ddf9a2a54cae9f3d44b32b8cbe5c2bcbf32b34a9f421c1a2a5c08242c4d1f \
    --hash=sha256:15fb00f016b72e4e89bff3cd3b71f95012882aa5493c6c8c92a46d40714fa0dc \
    --hash=sha256:165ce424cd48f761da91aaabdb858ba523399a708f70bcce6f90e0f8209df119 \
    --hash=sha256:1c25b817d2a71a21467c6a14bcf8f875a680e7a5a040a82f732e19571db74e20 \
    --hash=sha256:1fe87d8319f8169b937621e21637dc3a34f69c1ad2c060088839c228ddc08455 \
    --hash=sha256:21ac08d200391224caf30d7af1ab613ec9ad3a1e0a26c31a299c7698d6a10160 \
    --hash=sha256:26785148cdd107fcd247675eb04d156fc8e73a564e8000676b977ba6587e0894 \
    --hash=sha256:270316120e888b117a396f09401bff0517a2c66fe367f07a82133b661d29fcca \
    --hash=sha256:28c86f96f35b456c5e011797b727e7c42a4b862c8e14f9d2666638afb3a450b8 \
    --hash=sha256:291a98eda626118253d325019f8b48f9ffbee91c7028fb76604da434bb1a7fae \
    --hash=sha256:2a88a1084e7968ad4abc7feba09258ff3eeb3e8f67cc79d2a06103afaa39554b \
    --hash=sha256:2aa3c04ce13d0066595bcfa4fb743ae20ed9e0b6ef4d95cfd116ffd79511c54b \
    --hash=sha256:2fa4d3726e4e72706d93b137637fbdc43f868e938cbcb36c338d2c97ea0dc106 \
    --hash=sha256:3196a027c0505f6069966169c436ec98b0f26263df394086ce30481de02ad166 \
    --hash=sha256:31b560adf8163528d6400ddb41ad5437315dae024fdb164e2a9fc19f5291f74f \
    --hash=sha256:33f72d808b15daca5c236911559220e2a7fa31327a549bc31888ccb9a6761c4c \
    --hash=sha256:35c888a3a48addf18475966c06695cf93ae921e5cbf7444cac6fb7f96d86fb9f \
    --hash=sha256:3a24b459e52b3ac138f6a05e99a4bd0589443a1ae18041a59c1cfdee12134a2b \
    --hash=sha256:3c05f8823fa9e1d09f8c3751adb26c830b3416726210a0e9242b6638c2bdd3dd \
    --hash=sha256:3c0b5ae779051e98a1d1b614fa8f73c973f7ce65ad6ea2411b916e304da02652 \
    --hash=sha256:3df67abfb222f9865fe529b987458e4cc20f546dab8f0110db22ca7782538ce4 \
    --hash=sha256:41d80583158f9322003269660181196f08d357dca5fd160bc75898e16e5cf930 \
    --hash=sha256:43f06bc438916c29b1eb7b16b4041a4112fb6b88dd90489b48aff5126ecd2fcf \
    --hash=sha256:449fed5c2caa3b278cc57499d09db001fb3f28dc7f18affc48142aee4dcc0cdf \
    --hash=sha256:4790b72d53f7e38465d27733e33136cf63c5e68c6b3d2b231c771f4bbd0f4cef \
    --hash=sha256:4f14a26742437f50c188f41611a07e5f205eb336c502033a16b92c2713c14876 \
    --hash=sha256:525684729a2143c43ed5516f1e51cd434e73c5672a32112112cb9adb25fc6608 \
    --hash=sha256:5aaa251aacbe1e44aa8db5945e9b723df26143910864fce7a3aeb930047bd439 \
    --hash=sha256:5ce2535f442a5aa018c3be5a5dc7521d4a23f712e0caba17b621339901771042 \
    --hash=sha256:5d49ca5a67876b07551ea7aed7d20ef1af424cfc53edefa488c130605d586ba9 \
    --hash=sha256:65b8257c62c6151f8c5f03680fe6e470153a94c92196e9e5d00be3f1510edae3 \
    --hash=sha256:65db26ed0e2b33b2ffdee9ddee217ce909b172f8a2b93d7c4eaa99f7460886b3 \
    --hash=sha256:6aa5d70f1dcdeb73ef56ea8fd442f997baa4b0cd17f810c0df1d5a28ca96e257 \
    --hash=sha256:7d87e6efad46a57f8fc38866dda15e5696565cf8aa4f7d2fbff5a19856923e4d \
    --hash=sha256:7dcbcdb1e478b9483c0bfa37d45ddd458f2f8ecc01e42e8822912e6830bfbe73 \
    --hash=sha256:7fa9e073eaabcd9286fd60ec587a9e0d7a2ff10136056df954c50639815785c6 \
    --hash=sha256:832ef6152ce2a21ad40ed4581d90cd57defcfbc4028cede11d6509989484b173 \
    --hash=sha256:88dff46df7c8661f507052e15b24ec66938ca532e64098e1e65a8c6221fd9a5d \
    --hash=sha256:9322b7e32ed3151031f28e5cdbc562d0daa947cec84fc4ecbbdee7d27ca2d906 \
    --hash=sha256:941a86634943cd820b0bf90ba9a0556d62993a2a7f3b446bca2c6afba27471ca \
    --hash=sha256:a34db4877c03138d12488b36a5935485bfb9de618eeb75248ffcc3ee87a1509b \
    --hash=sha256:a5e474bbfdf98c01e17e625954759f6237f0394af18bae7c0bc742151aca507a \
    --hash=sha256:a6f231831edf7d51b22187078c161c853fbb07e89886c7de8f2e1c2ef83c80e9 \
    --hash=sha256:aa51a902e2ce569ab97a9462bfd9237bd4d8c266ab75a259819d17e27e93bae3 \
    --hash=sha256:aa5497a470a3e10b2e1fadf6813bd8edabfaff14a64b03244585927f3f9fcd03 \
    --hash=sha256:ad7eab72de4b3b6d5b87beb532e28e0fa8272069cb71d68eb43a633c52da76f2 \
    --hash=sha256:b142698c27f862694f0d37c17d7e90064f3bbc7606185ce30e58bf347c356fb8 \
    --hash=sha256:c3f64ba66781c76c22e092188ac138a25b046ddf55bb5bd341722bb5e787f8cd \
    --hash=sha256:c752098e3c5d8b452628dd87868d4232ac2e1eb893d413a3dcb951dfc44e43c7 \
    --hash=sha256:c75ef03c2ad895480748a081a968314e5e6f1f6a48b3cc65c6d664fdfc5110e8 \
    --hash=sha256:c7d8e10c1f9b82c21be141a21f3fb94469eec820d946c14544e0734de42e7614 \
    --hash=sha256:ca4819ce57c6f520026ef603c954e13f34cc029c17a6bae9b4d01154535ccb2d \
    --hash=sha256:cc6abcaa02c3efcd369ef33dc6e05a1c028338beda0af96f6ef776faa0fd06bb \
    --hash=sha256:ccdfb9948e7636f10a8269cb38c24d89c18d86f0f453877e6982ae346c61860f \
    --hash=sha256:d31cdf9e0b6d4c5cb2ed30131c85be50ec1a74143e4fdeb4f961ffdf64d5b483 \
    --hash=sha256:d700a8b2edfb26282a470333d6bc4a454c4acda4d201a3bea7b72fa76c217d28 \
    --hash=sha256:dd84494baba79f6689cb413b0e6b2251dcc33fa1e0ad1ccc896078009929e525 \
    --hash=sha256:e285d6cf781fb70359113707d72c48bd6ed42fbd7d6bfc092d0c60c58a51ecf0 \
    --hash=sha256:ec9224840e51d03d28ec1e55a01b01b114fa44c0e113deab6d46fb39492e8523 \
    --hash=sha256:ed8ac76df0b6a03a9ac76dadc0d242eb47774d2f27458b35ac6a3597886177ac \
    --hash=sha256:f0d2193cd3e9ce0d28671ad00474bb2a6d30afa37578f90670e64ffe67726c12 \
    --hash=sha256:f54e630683df1548cadbd764ed0ba3bc0b7818ee90c1eca1c988dba4113fb33d \
    --hash=sha256:f5e3be1ad5277ce9215e32b235271a97970b449f30277851c20a5a7cdea23ff7 \
    --hash=sha256:fa03eb713c7a67a09d4c53f0ce3acaf6452b6fd3e9358014045082bbb120400f \
    --hash=sha256:fcff5267a11d865efaff9ffc37ba3c8eab775bb4f4880a957c13dd7e63df5469 \
    --hash=sha256:fead94f45b0f7fe21fad9725a4c935722acefb3d4da175562b02fc630044e4d3
    # via -r backend/requirements.in
starlette==1.10.0 \
    --hash=sha256:478c0ab3b4ced6e82719849c118fa406f0278a3499c1a898cd15cd31bdc38ce4 \
    --hash=sha256:b8399098d4c1e3522734f7235dc79b1fc967f96cf139c81e0fa30479e0685f9b
    # via fastapi
toolz==1.2.0 ; implementation_name == 'cpython' or implementation_name == 'pypy' \
    --hash=sha256:890f820b1cb8152785aaf9386d8707770110809035800985ca65cb24ce1120ef \
    --hash=sha256:9667a038e9d6ecba37995e26cb2f59ec6420b6ad8dd9677de59db9b956b08490
    # via
    #   cytoolz
    #   eth-utils
typing-extensions==4.16.0 \
    --hash=sha256:481caa481374e813c1b176ada14e97f1f67a4539ce9cfeb3f350d78d6370c2e8 \
    --hash=sha256:dc983d19a509c94dba722ee6abd33940f7c05a89e243c47e907eb4db6f1a43e5
    # via
    #   anyio
    #   eth-typing
    #   fastapi
    #   opentelemetry-api
    #   pydantic
    #   pydantic-core
    #   sqlalchemy
    #   starlette
    #   typing-inspection
typing-inspection==0.4.5 \
    --hash=sha256:7f16c411e7930dc79596d42ab44672a3fe5f60eb34b781a1647e7872363120c7 \
    --hash=sha256:bc210535442b39e1bf2805e0c7a17dfd6a4ace760c84c7f7d16245d23a6b1c39
    # via
    #   fastapi
    #   pydantic
urllib3==2.8.0 \
    --hash=sha256:0cf3cae568d36aa9576b28dfb35f11328f1cb974ca7647d9475ebb86c75ac6e3 \
    --hash=sha256:63bf2ead4c879426ebf22ef2a781eeb4aa3b4ae798a0435506f8687fd5bb9b63
    # via requests
uvicorn==0.54.0 \
    --hash=sha256:505bdb0f318731d45f1f712071fc781a8981f6847a31c902c9f5e652d4f67faf \
    --hash=sha256:a2e33cbfaa0306f8e6b0c13e0cb89d7d7a2da3e62b90c66e18c33d9807b28620
    # via -r backend/requirements.in
uvloop==0.23.0 ; platform_python_implementation != 'PyPy' and sys_platform != 'cygwin' and sys_platform != 'win32' \
    --hash=sha256:0305871ac712f54b62af73f943dbf21ae3ce80a44bc0f0151424484affa85645 \
    --hash=sha256:090865d8ce7a03986755a3ce711b7dd0d4b44eb14ab74368b717f3fad1180208 \
    --hash=sha256:098a85e1393ef5202767b7e5fb41a32cd8bd81e6ee4af364c179801c4aa3f6d4 \
    --hash=sha256:0efdd55bddbd36bb2fcb842d64c0d5f6407c6958c68088cc25df8c09edc5b5fd \
    --hash=sha256:12634f15e6625f78b3f2922f91404c4d7173487eba11746764153f556e9852dc \
    --hash=sha256:1748321e3c59a14a75404b1ae8d5a8d81c4e201803ea0e14c1b6fd84421024b5 \
    --hash=sha256:19c64108b507cd0bc140e400e3396bacebd9d504956aa7726272bf6de7d9aabb \
    --hash=sha256:1e84575f11873c109cf3962ad0bdf679094466184125f4cadcc41a73febff41f \
    --hash=sha256:24c58ae4a83e93a04c504bcc678125e36a0bfc44af928ad69444880c60f187a5 \
    --hash=sha256:28d160f51ab4da3b187063652e643dea6831072add4adc1e6d62afbe73b6be27 \
    --hash=sha256:2dcff2d69be43e6559e5dad2c5a7a2dbfb60e05a77311b6c4b7a4a8123d86c65 \
    --hash=sha256:31e0cf90bc8fd88784f6802cdba968a51fb1aec1cc3feec74d862b2d371d1330 \
    --hash=sha256:378188efbb1524f2219d05246a3e1e5907217848d2882144dff59585f1b81d55 \
    --hash=sha256:42feced24b9b44b856c633eafb5cc5dec354972da55ce77598db6844c054bc7c \
    --hash=sha256:4448e9124537620f9c25d004c227bb5104440b58955c19bbd312d910af919a63 \
    --hash=sha256:4a08875543bbd4519faf30497506c9cda8a48470467ffdf967c7313c7a5981a8 \
    --hash=sha256:4b8e207c67d207a8608fec57e116511030af3495dc0109b8c333cf9cb412b16f \
    --hash=sha256:4bb7f5d0b62b5afaaaea2b7b60d508921c24b0fe39c22c1438bec1811ffe10ec \
    --hash=sha256:4f1798f56c6f4ba5ac11fa2869e5717926e4470d97a1dd42b4f59219d43b5027 \
    --hash=sha256:514698d3683189031dcbfdc31e87115992e5ce9e1b19fe5359941323f2df800c \
    --hash=sha256:53c2c5d7e2024e46776c2d90e6c637d01102126b61aaf5faa5edaf05f8b5722a \
    --hash=sha256:55d6f4135d914305929fe9e9c44d8b5383a9b3fa1bee3bfcf60ee97e01af07ea \
    --hash=sha256:5a2bbad3a63007f7e9524d4903ba04fee252557c2acd86f9a3d4f91786695254 \
    --hash=sha256:5a3e0f56ec19bfd9ad1605572878dd6ff7f01b325f4fc154812ae70d615c3aff \
    --hash=sha256:5bb9be71d9ee39b4359b832f9569518ec9bc08704194034e79e4958e6bc4d46d \
    --hash=sha256:60ec798c40a1810d282ee046f61ecac1c5675cb898763d9f08d97d53a5e00a81 \
    --hash=sha256:6b3cbc4f96ddfa1fb88a78a69dd851369825b7816d9702eee8c4461505ba172e \
    --hash=sha256:6c7ef4701a96553514b2688e342ef1bf2beae6cfd172d89a76c768292aabf405 \
    --hash=sha256:7337b06a9f9ed9ea3049f04b76f65819db9b19bb832ee598e97b388eadf25e5f \
    --hash=sha256:76345f51367fb1f23e08605c6efb18374f669be5b223658fbab6b17627950507 \
    --hash=sha256:7e35c9bc977760981693e1a7a51493b58ee5a501f9ebb1e547565ee40b6c6208 \
    --hash=sha256:80cac5cb90ed7b9b72a217a1d6982b15b829cdbd0ee6bc19b93e3a9e47fb0ac9 \
    --hash=sha256:8af88fe5c7dd68fe1fec6dea8155caa1a47155d219a750ff34049541cf536a5e \
    --hash=sha256:8fcd721113260ffb5e38bf14a8725b17d431f34209f7d1c7005b667946e630b3 \
    --hash=sha256:93087a845cdfb35753e539354ac9551bdd2ff528c202a98df0ae46e852bcf021 \
    --hash=sha256:93935ab27b6eaef4c3e5489aebc84284f0644592f7ab516df60ee1b27eaf5eb3 \
    --hash=sha256:9bf08e4b6362dd1c08623bbfa2d061e8bac0f1da8fc2007062cfe1dc360a49fa \
    --hash=sha256:a6ac96da66c35bf789bdcde78a88dc7d56b7907d8379648c54adc1c61594575d \
    --hash=sha256:ab17b3a8aa754be0de0e397f7b95f13b14e56f077a4c6ae295e3d4afd199b325 \
    --hash=sha256:b0d106d9314546d69b3df1b5352639aa628530ec3ecef8a98a21942d2a2a64f5 \
    --hash=sha256:b90397a50ad6332ed3e459c648ac20d182cce24a557354363ad85fc9ea4a17cd \
    --hash=sha256:bbbdb8fcd5e7062e546eec1ac78c28bb21ae7df54c18f8e4b06e15a18d661a49 \
    --hash=sha256:bd6f2f81c7b9da99d301c0b16b82044e76fe887086e42e1590ecf520b94dbdac \
    --hash=sha256:be53e1d5f83de43dc175c87612ecc128d444b38e5c56cb3f807f5a73d6887476 \
    --hash=sha256:c3f23f403a273900d57de6ee5ca0614c650f7f58563065dad1a4744498960e53 \
    --hash=sha256:cbe8d03d4efcccdb7fcedecbaa1e1fa02913eaf3a74cb933634a6bc6d2ea9e2a \
    --hash=sha256:ce17bc317d089f361b33521654c13e30eacfd3d2034fd34e613ca9c51c969686 \
    --hash=sha256:d918d6f304a309222a784bbd140b85ec5594d97e4dc0e79f590549d28970663a \
    --hash=sha256:dc61e4f9e37b507069dc7e659ae28bca7adcb04c993c3508214315d12c63f848 \
    --hash=sha256:e095f9e105af76593b4c183bb0bcbdae64bd913a59ec595732dc108b48730ab5 \
    --hash=sha256:e2cba180d6451822763eda8364f342435a873bcfb3849cbd82fdeca248ca65eb \
    --hash=sha256:e49eba8f1e28e7c03648b7a476e1ba05309e087ccdea859fc6dd659564aa8d7e \
    --hash=sha256:f1341c6abcee1c31277cfe28d34e46196f2143ec3d755e6efe7452126e1f626d \
    --hash=sha256:f3fbfe82829d8e381426a289b87e59e585278728361db9ce975b88b51f64f410 \
    --hash=sha256:f50b580fad005a092ed87c5a3a4683459b21d1620497d6a5bccad203bee4c071 \
    --hash=sha256:f5576e8ae1723ece60d8f93c6710abf784714e99388bcf023ba9ca800bc587f6 \
    --hash=sha256:f673d835bdb1a60229cc3609a113fd2c9ce3f4a3c75ad4eaed111180c00199d2 \
    --hash=sha256:f7548ede3ee908cfabc0d068106e303a9a2d811af959cdf6ab85676344cedcda \
    --hash=sha256:fa8ed556fcc87a4091cf61587ef172fa104323dc89ecc085a618ba7ff8629a8f \
    --hash=sha256:fefea5cf8cdda9053b962ca8a90216fb0b1d40907dcb6819382b42e483e6e9f6 \
    --hash=sha256:ff7144d8167e513fe39fbb46bffb4f6f192dfb1f4b0b4e9102e1fd4f212e4747
    # via uvicorn
watchfiles==1.3.0 \
    --hash=sha256:000b9688fc8133037a8b075c8ebf98f32844ff8964dda61e85c1db547dafc441 \
    --hash=sha256:025b108f2d5cc2799cb941f79380df3e8b22bfb589c218e801767fe78d598c95 \
    --hash=sha256:04c5500faa725d69a99b0f63750e80795e455bb951849e9c98a811b4324997c4 \
    --hash=sha256:1acabde19b67e673274e89a04d613b7fb1f122e2c4b8ec9a581e59c149264b61 \
    --hash=sha256:26b81bc515a0f03f66a69a6fea86eea54c8eca4173c46dd7222569f79dd2f977 \
    --hash=sha256:380f513d26cc2e598266b88d66456e07d67ef4be8f0f435a1154d9c44b43d509 \
    --hash=sha256:45726c6b5a8d67c8087eb2933c4398948546d04206ef40f629dc4881d65d23d1 \
    --hash=sha256:4af9c464d410e8c44b58ddf1cbec7c3a02c1cb2c6c80df9c74659ba2fbda0ab5 \
    --hash=sha256:509d9f74d2bec5c1f4cd868ddcfe0c9601f7ea53066dfcb19d8ede742c4de661 \
    --hash=sha256:591de392458bca26f6130fea4e667c06b657e873ad334ea06fad5a79f5086cef \
    --hash=sha256:5ec46a1ff4c1d81405a5fc645abdbff5e4e9388f7c9a6cdb392316a7c29b884f \
    --hash=sha256:6398d250994baff581147ccba846223076fe6492ca93c0d1b3588fcf5355eb5c \
    --hash=sha256:7398930a2b76b9dc67a4e6b8bfc7baf30946892a86f417a3920c07bdd6febc30 \
    --hash=sha256:7c1125e99f84934a92996ae343501285617373acd66f16b59fd5654b27ad8d80 \
    --hash=sha256:81c989d7267bfb7b676cd32c83bec97914e396870983cbf493e29415037bff5e \
    --hash=sha256:99aee4a07847c06820765fd7b1b49ceac4f3f711ccb7d104655a33231de1c207 \
    --hash=sha256:a5b631db08fd3032db57ec6a92d1777cd60f88803287e4e941a4858c53aab1e0 \
    --hash=sha256:a85e243c87109d9f48a2e0d10d6abdee8768cc114848b32281ec83d7f81d86ef \
    --hash=sha256:b5768b49e426fd5b550b012c866db347cdf15c398ef98dc557b6e6b72fa74cd1 \
    --hash=sha256:bbc1198edfdc90fda0600f825aa94150f428dfcbf8138746f55998e0e660d64c \
    --hash=sha256:be9ef3cd403d756a304a0a08a112163c63da7ec72c8c9d083c98818291ff8f29 \
    --hash=sha256:ca39661934749df580d89f3dde266f2af7c6968f4c21c72ce2dc387d299e6aa7 \
    --hash=sha256:d36c72fcdc08f143d87316a4c4c3b064e340da2c7383d39803950740ed418935 \
    --hash=sha256:d4593392e87669836670f87d62fc754059eaeb0e6157af44060a46558cebe5a3 \
    --hash=sha256:d754e049006e81a9be49dc78ba7802081cee426e968cbc63ee19e164fa2d0e39 \
    --hash=sha256:d978cc1dd7ba44f5590d7de74f7a9c8be7262d9e469c2c0efb8bbfc2574321dc \
    --hash=sha256:da213822ec9082b62cadf3008e07a8c690ec7a3c89f6dc5e55a8cf07b56a1b26 \
    --hash=sha256:dd538c71766c59c732e2c5cedc39323c99c11897b99f93eac773438e54af206a \
    --hash=sha256:e0204f90677b7fb8d3a824279a71a01166bea9f6e53923b8056592d87b33b0b6 \
    --hash=sha256:e5871d4a7f788a9f64fb06f5793389d29d171e5c32d37c3ebfd520b017cc7694 \
    --hash=sha256:eb94e40b9a0db19636b5e3fed0a9803452ecc7381df13b385272abb779ee83ca \
    --hash=sha256:ec3cd4bb181a7b6329134204c2277c7144ab5f62cce9c5335d6f901ee7ce8d6a \
    --hash=sha256:f0c9865240e065a2247f4b5248528ae3d01e0e8ae071462c250c884dc16e3ee3
    # via uvicorn
websockets==17.4 \
    --hash=sha256:00ad98e4bb0df7a6711c645eec16d5a9fdf99f0692bd4f5b6cb85a68677ba8df \
    --hash=sha256:0132e3cbd3f5cfc1ec77588961b302d72a02e2603b82c2c23fd5fb59dc4fa206 \
    --hash=sha256:023dc13bdc42a55e152acc81c39c90ec6cc4159ed17d23c6d73460fa2a73ab16 \
    --hash=sha256:02f380df26de14999ecace203fe1396ac14d1c6132afc7924eb6f8c8b646c69d \
    --hash=sha256:03ddf4eb76ced8725dcbb000ff60b0fb8d7330ed011f6dc725a1925c5fe02051 \
    --hash=sha256:043945a43873c7c11a3f75238d475c95f902e967de329eb8763704546cfaa6b6 \
    --hash=sha256:046ed16d3d83d64594e4a40655fef061ccf36059d8c30a01feca8a9481fe13b8 \
    --hash=sha256:06ea46717553cdd10f2682126cf7a66e91c8ed17b6969f4a95e94b4e01d06188 \
    --hash=sha256:09d3939b70df0c8ad2da145ebd50978bccaee1d565e838b0e7921a34d38571eb \
    --hash=sha256:0a57b99f2e28922b5a2434317580fd23fdf118caff4c5b752f5452836426205a \
    --hash=sha256:0c22a9c6b2349204f56123dd0ca7779e989d68e336d0dc02ad823485d44925de \
    --hash=sha256:0dcce83837328e6795225ead920d3aa8d867cc9d6922aa558b0e9111599fdbb9 \
    --hash=sha256:0e51546a3bedadd80dfa5c2efaed840ac51b8632d8db7f9f502175f5349382a9 \
    --hash=sha256:156221ad7638b5abccefd6f798916bf3f8ffd6ac51480eb4ba5b05df914ccbf3 \
    --hash=sha256:16550e24ac22c27e0a728100d8de196b5f054bab6748ef9f0b168fb8b3c32e35 \
    --hash=sha256:18d3710becc612ec6f0229425bd6495133dfcbf30f7b6569585acc8ed2f1b452 \
    --hash=sha256:1962f3bfde085af18878f1bb1aafb300c9a6ac33da886d0b0d97e33c9ce7a222 \
    --hash=sha256:203e42eb77e06f85778a908b34c5ad032f34e98a68ef33920d6685c1e65a9420 \
    --hash=sha256:2103982762460a764a7ef0021443bb471f46d45ecc6858276e4fe699ebac6b94 \
    --hash=sha256:25eb661d8ba7e2b85ebb4e7a1bb9f6a3280910ed10b84330a7abfb5ed32d2764 \
    --hash=sha256:29b615c2d5dd883f89c107a782681b73a7aa8b2bd894130310e45eb09b143913 \
    --hash=sha256:2a9cb5bbfc33b4ebd3c8d3714d6e09805437f60a14977774e4bd11b5ace46c23 \
    --hash=sha256:2b23dacf7a8a88afe92f77bcdbf4cf043a84692bac2f2da02f4011c687e19b48 \
    --hash=sha256:2fd562372d4afaf18d1c7f1c68e39bd32818bb16d5f57f778a4a4ed88eedcaae \
    --hash=sha256:32110d954d9d0e51f36edb0396673bf4d35193a0a80ba7013bf7f7d58a33ca07 \
    --hash=sha256:332b88022d0acd47c44158bcd43f47f14eaddcd979247f242b1a33291c45cdd1 \
    --hash=sha256:361f9a21a33191d5287e7a75f508fc3b9bf47aaffb0241198d6b7be3384f294e \
    --hash=sha256:37ed7782972545e67d97ef9a172e9499d25459b1e32cb99d1c2a30c572f2441b \
    --hash=sha256:3acc45494c08a4d27375a2c28474537f68910219f42624a08011221b04623d04 \
    --hash=sha256:3b76837cd051d8875913f3934b27205f7a592f78b8a4f4a1f3abc36a2420c5bc \
    --hash=sha256:3b78b39377630a70aa2198e5f03be416e690364a046b1d8af80a9263733083d0 \
    --hash=sha256:3d27153a0413696767b98b5d96173a2a7e27cbfca02000a6069cea7b977765a7 \
    --hash=sha256:3d512e3a6c528c42ce220ed9c3caff83c6fdcd98a1b98249f08ccfc66ad111b1 \
    --hash=sha256:4073ab7cefe5a2e7dc368c1f01eb27716dc8ea8f1c69e9b7725ebce05aa53cf7 \
    --hash=sha256:42d7a6e818214336cf7af9a3aae5c6923f94f09fa07ac5aab98268ba2a98a6d5 \
    --hash=sha256:4441d655a53185ef1b01b1d42ad9b3a96b905110a9219043e3fdaec855ba3b6e \
    --hash=sha256:47beedf07a706140b50786457e082497ee6b5970c41e49bcd1572ee3f4c73f80 \
    --hash=sha256:48c83103f82fce36191a9e3a8a80731d4340e2da544eae8c5aaaf6a45280e7d0 \
    --hash=sha256:4b79ea31cf277c72d2307c6cb8bd32a2c151959e80a2f24fa85df620c5f2860c \
    --hash=sha256:4c792e6cce24d08f92199d907785c9e64f74c357deeed3dbaf7d699ed5930b64 \
    --hash=sha256:4d2636a5b61c69e32db0e74b57073dd4a66f1ad195e9398c5f01bba41090deea \
    --hash=sha256:4fb2db1f649b6464711846b5bb9c1611bd906ce939d9460cbd1fa419552cd6c3 \
    --hash=sha256:506623128d7a55b726a5a46e4c9a8eae4c9dd0f04ff60b041fe7df85b9d034fe \
    --hash=sha256:51adfc30f467077293a6695d8149bcef501c0728386f3a491054f835dadb60b2 \
    --hash=sha256:52c31d123f5adf14dec694c2a4036bf42c523df7cefc641d31cd05653de56e49 \
    --hash=sha256:5830f94a7190a33e55d06d89242ea951ee2009c3a27fc31538f3ac9386b27edd \
    --hash=sha256:5cec3e7fbc911ff4fcf43b24aaf1b96906381ad36030f42897def3ff4b78729e \
    --hash=sha256:5da7f7f1ecf866186f195f7ecc374c915e1838496b86f2f3b41da27c798a25c3 \
    --hash=sha256:5ec906bb21b35e66cfdcc2ea0133f249f52b7d89e3e45ec8d2bd2d84a0255d7d \
    --hash=sha256:5f772007dfba8941873dbd276b6a6845428cc740888b5c6c37bf483b1ea34b42 \
    --hash=sha256:648adde345cfd13335342e23cfe94871c7f7f55a43fb254f3b95acb071072968 \
    --hash=sha256:6531540aa63e6864cb0615a3a5da70ae03191334507852a5385320bb7916df3f \
    --hash=sha256:6597a1f7413189b4bc58437babcdf39b79da416e5c477ae98323a88ecc108188 \
    --hash=sha256:6686d29eaafddeeab9e48af92103dc0d26161035faa4be083b8b488f1ab47219 \
    --hash=sha256:679eef0123861ca381dd8fd9bdc1920e87636ac55eae6cff875c53dcb05fbcf8 \
    --hash=sha256:6afc32a7a1a40b071070419537df3559d26907086556769683fa97b7b6e90fd5 \
    --hash=sha256:6b061ea7ca94966af7cd7a87cb189ff15972c103244611a2b1e8408c04f1dbe6 \
    --hash=sha256:6cf4c002268da5c11cae9083aec71ac943bce9d95e0f83c8bf9a95a3ce421fbb \
    --hash=sha256:6e6558efbb256b532c9f06a21ba42bcac729718e365c505819f181f25e5c0eca \
    --hash=sha256:6fd8cac4907fec8302726d49e6969acfffaf720bc39b1cee23f473b81f4dce01 \
    --hash=sha256:70293c25d79d1f084fdd665894481547575e429d2a75e8d72caec2f6b6b07af8 \
    --hash=sha256:71f76bb8e59be847330b8a8d3753f85397677e128f9f9692c215f8cf721cefc7 \
    --hash=sha256:725be1aff55f1c873a79cea0f612df9dff21a9d2c2e05783665b824b8aa7c24e \
    --hash=sha256:72d0a731eccf482d5661c6711abfcd5921f3dbfbbb0789061e1918ef4bc89c70 \
    --hash=sha256:7390e060f830b3d132f484b21ac2783a2d227b682ef62bb8146e1c1b4ca0e45a \
    --hash=sha256:73b00645316121105274fd266ed54a20e6514650126d399cdea39876ab1e7b04 \
    --hash=sha256:74e46409666c358b93fce0d8c6f4cb107d8dd7cba1302a38d49adf6fa8193c7e \
    --hash=sha256:75b32cf33ea40f945f226f97bc1d43151e1a5adff21f420b5e63c468b1a28114 \
    --hash=sha256:769e4f7b090e10cae4c082e3e39b9458ec2444505df84953c16c0468b16539c4 \
    --hash=sha256:7849a096d6fdba3f2bdf849eb89f2d233a24400c92faa3efb25fa8dc615b706c \
    --hash=sha256:799c5a23126c9589cb10b6c6b54f9087246940dad20cd74bf3f06fc9ae3bbab5 \
    --hash=sha256:7a7e9321822ca59ba56fa8744c3e3f01ef74d547aafe0d383d000d7a4d11eb79 \
    --hash=sha256:7b23db4b469d9e051ac74d96db9bf61e27c9054de64f8263fefa32bf72867ba1 \
    --hash=sha256:7b4ee34acefa9ba1333f02b817982f1e4127f6f9b975017a707c4e738d7f9fb9 \
    --hash=sha256:829bcaa90be8737c132d9515d6a466e8528e3b3d050d3f3466f36ea94d3beb48 \
    --hash=sha256:8588edf317fbe4f16a949bc5a6ccdd22b6e6fd5b4745d128bc40bccf31024ce5 \
    --hash=sha256:868744c68e9342768888c7326604da2228c19bb6946aa46b5f9e1ac32ea8d40b \
    --hash=sha256:88ba8a439b2bad97bb69c38db5bf0ec16a061ee834cf0f244089186ee803e899 \
    --hash=sha256:8b45d40f07081b377f0b837ddbfba4a9ab4a89a7b569d3c095436564e767a27b \
    --hash=sha256:8c00c5c49f80a588a2c4f99d519d2abed4ce26cdca11273041bc8b7e60af60de \
    --hash=sha256:8c51ac7b31578a7275650f580aac985940985b6d2e57247ac6d5e07f2c936cd6 \
    --hash=sha256:8d148b4b295224d3a19e7bd9f02ebe7344de254b3b2c4d0628ce42ade0bca119 \
    --hash=sha256:8f32a6cb0b101170abc2d8053af1473a2a29ef2a06d7130994ee8455a50f5dbf \
    --hash=sha256:8fd30d217a4275107667fe1d4f601e2d50c797d0727148cfbb384536d65f04d3 \
    --hash=sha256:927d602fb8fb595a69e6b1ae998a6ec19851d0fb9391759456e6425090996647 \
    --hash=sha256:94622cf24e80d03054ceb69a06a86c950e12fe993ed06b933f7895232cacbc3e \
    --hash=sha256:954d43574f72be244b65f0fa61e2f814214b024f2ec849f487aa2f553f7c6e71 \
    --hash=sha256:98f16db5e79f2605194c0f899d0532005bb12269e698bf96f62a5635bcf33010 \
    --hash=sha256:9a4e95d56994a45ac76541853796720436ffe462957d0b1b89e87ff3d3b1627e \
    --hash=sha256:9ae1429ee9e52b139167ed0169757806a27ed7307e942e8c62037a9184e9843b \
    --hash=sha256:9e282f35ece8895b9fa5af406fc6a4cb42f01e1009525cf46641de584781c83b \
    --hash=sha256:9ff89e36451a19775e7556d95ebfa4a0b24b84cc87565d6b5d0ec8ea82bf3f2c \
    --hash=sha256:a0457561e8a87a6a3b509e21c35084d7d207ced262139de3f738e9676a476bbd \
    --hash=sha256:a50bd9b44dd9b7b845802030b4d88610c01c7f95571b4cbd3a1aeec17a34c9fd \
    --hash=sha256:a703f23ca15a51251fc94f1774683f5aa511588a7ad6bbb83960cdb2a4dcd978 \
    --hash=sha256:a920e99155d75d1b1c08172da8aaa7200e7b30871fb628d1631d7891a333e30e \
    --hash=sha256:a9b0026538719f7a532998d84640ab2e91ca1a051ce4b8d924fdcb607307e921 \
    --hash=sha256:ab9e4bd60796866c578e3afa0a17c98636887827a39c2e238a61989c18fd8e7b \
    --hash=sha256:accb5e9492b9bc9c9aeec5b72ea8f2ddcbefc6143d1c626fba960ecbdc89807e \
    --hash=sha256:ad2e9e152bec6c4f7e4cdb4adcea6b708400090eec04bfe5ee5b30d368ffd721 \
    --hash=sha256:adc30e5d064c9e33049e825408fa4e952f4e8a0cf4c329dc2ded72e1bb5bae08 \
    --hash=sha256:b529ad6c81ad21db2f4e3d6e33db78ce3b9f272066b438b5d673361f9282898d \
    --hash=sha256:b6c7f91520c29420639925fd1cecceac9ca07366b50c09ea24eac1cd116b4866 \
    --hash=sha256:b7ea61af293a153f2d67430038cf0efc10140caa623f2bdf5a9f5a457ff20f57 \
    --hash=sha256:b8451f31ae24620cc9372acd2728d87922f2bb0cae3fa57aed68b152844cdf08 \
    --hash=sha256:bbb6bed49f083e2ec8ae0bb21c00c7c5171ab8e08a8b008c61a43fc6c944fdac \
    --hash=sha256:bc581579885728bb54ef15000295c20e6a64a200b1b73d5cfca71879a3eb3e1f \
    --hash=sha256:bcad49104711f88b2b7c3ba166de172857d837248205e541b044a552558fecc3 \
    --hash=sha256:bfc86dff091104eec770c29ea1831dbe191968a70aa2d8ae8eda3240d863970a \
    --hash=sha256:c00f0c45851a2c61efffd03dde8fb4d594026b5cc18196c94e15460f1225f2ed \
    --hash=sha256:c0cc2cb47face4dae64bd70a9268dbebddb3e48c1b48cf6d7b6ac1471609fd88 \
    --hash=sha256:c2db7b9e2d726f7e051bedb67abcf460b84b11437b2f9fdacda7e6931dace85b \
    --hash=sha256:c44776f82b04e623eb9e1b81fcd17ac6e9808ae1ba5cdf8edce1f7c869a95a9b \
    --hash=sha256:c564d1e6531611bf87078c28780456ecc75459dcca189629fff2fe7c020d8e67 \
    --hash=sha256:c568e72f5425a74616daeb824afe28da460cbeea036432f41c6af5380b83300d \
    --hash=sha256:c5e970d3996c597186c9dbb6e77a8048737a834ac03cb13186a54999e0e1c31e \
    --hash=sha256:c634053459278cf31fb404ddb5ecd38124e4609e8b609166da621edc2d5796db \
    --hash=sha256:c63c0d7832956d5f3bb77888b93c854569d13f806289ff75c43926d25c6e5fd2 \
    --hash=sha256:c6bd2c9781915592b209160d0f017d4c7c82ad53075e6b0c24d2a89299e7f9e9 \
    --hash=sha256:c74954409ea5789f7a60daa5f94580c00ad0b60b20751c47b35c4784877b5057 \
    --hash=sha256:c7a56140fcbf4662cb263754a754c651a16fe2196cae1fd232d18f89acd30c83 \
    --hash=sha256:c7b996c02de5e032cb63dc65482b73693b7ecaa586654126be2749ddea239c40 \
    --hash=sha256:c7f66a53e9b7ec831abb15e3d9b6cee8f52d6a24cd0a374786bf46c3ec218bc6 \
    --hash=sha256:c8052c3058c402d53602583da5ddcf1a15a63ab1efe0222f47c7be59944e6463 \
    --hash=sha256:c9f8fdb7bbefc4907c2bb3593f810f2b67a2d5329e1d38724a1aa3d763cf63eb \
    --hash=sha256:cbdf4b42f4514422051889424fd03bc269be8c5d751bf39ec29ad761590bd10d \
    --hash=sha256:cc0cd4065a65ac98f3e2742ee9f314da9d224db49b07dc17d3a20cef0d79658d \
    --hash=sha256:cebad8f4796248b91fc2168515e507e5cb6b663a32befd09f3b1e7920acdcb1a \
    --hash=sha256:cf99debb17227a50620aee16647bb33a0387f5fa5418d628666c0f05745e0d2a \
    --hash=sha256:cfbbba4597f19ad717f79fd3f2a67ae7efae647bd6a61e14554e1b5ad242a5bf \
    --hash=sha256:d0acd8191c0e5a61d1c27bfa33b6ec8431982299f5d71c02129aa4f16f182ad0 \
    --hash=sha256:d0b6a9bd86f865ebc9d847a1eb0a655a0e2b447cbcde743dda97c4298415cc0b \
    --hash=sha256:d0f943b53bb1d7389d72a5380078670e5fcc34a1328142148b72d20fd82031c7 \
    --hash=sha256:d48795c7d64ca1c42e3d61fcc6478cb15a19b6ad3f9c882bc8d8dee49d4a420f \
    --hash=sha256:d8255971f6789cf0cb365e3e22b9b166eba978548a26241eaa5b7af0440d885a \
    --hash=sha256:ddab54dc0ec46ed09ef9ac131252cb5740ed21fbe6fc145f3c6fed0b575a8f15 \
    --hash=sha256:dde9cd67f18803949ebf96de8aba12b8ec5ee3115e34c75a2db85a3b0a6c20d5 \
    --hash=sha256:de29795f23833cdfb68ba45c8a5cc0ec49778ea5deb670188f4465bba5930d25 \
    --hash=sha256:e0feb03a338f8f5e819ae23a73aabb7b46fd3b73f15f7df782dd12d99e2b02ad \
    --hash=sha256:e30550965c78223439815dbdf40c93eb8931dfbf12427110dcfcaeebef76feb6 \
    --hash=sha256:e3e80cad85ba68c07c1e8d4ccc9cf51e63bf6a73d6bf631640be947bd72b6b63 \
    --hash=sha256:e4beaef2f4796558e738e15ca0b8802e35f419a9fa374a978e41706f43c48b26 \
    --hash=sha256:e6d2a185ec4ff0478089305abd833da3a9fda8803eb77325b89ebeae5585a3b7 \
    --hash=sha256:ed7fe197b8bb66eef4f62c052e33752d456d2fdda74805469d4bd954950ab339 \
    --hash=sha256:ee48728a07566c32e097d267f4d4d01b85123c9ae748a42da02185b908cbedc4 \
    --hash=sha256:ee6c4e0085bff5f6621bf9c53452584dcb91ebd993ce841e1f4061ac12b6b556 \
    --hash=sha256:ef03fb4b3685df0ed9dc6a074a090f030345cad2c23c61818da3e08e693a9caa \
    --hash=sha256:f01a680d4b66fd15cc7513fae55c673cc8cc340d41340305b7f9a782abdbefed \
    --hash=sha256:f0494d3d97502e270282cc6a1f8648cd7335b4fe8d5c452006e5b7f9d62b8892 \
    --hash=sha256:f24bed98595b9d854da8d6debaf82754abf3e8fe63ec90505ef560566814df7e \
    --hash=sha256:f42671900e0b602d05a074c52fd3d757c2f8e5c4f73f771794dae1aa4aea5f0e \
    --hash=sha256:f5b1d315a615cec81a79e2ce3a94221dc5c23e7fd4012897085d3b5e5a5638d0 \
    --hash=sha256:f5f06f59e19aa0770aaf651ce91c196fa620b35aed49a7e6c36e7335f3f83db7 \
    --hash=sha256:fcac44d917672ad6257ad64b80b5168306f168a78cab5c0612e4c699caed18cf
    # via uvicorn
````

## File: backend/requirements.in
````
fastapi>=0.141.1,<1
uvicorn[standard]>=0.52.4,<1
sqlalchemy>=2.0.52,<3
psycopg2-binary>=2.9.9
requests>=2.34.2,<3
pydantic>=2.13.5,<3
python-dotenv>=1.2.3,<2
eth-abi>=6,<7
eth-utils>=6,<7
eth-hash[pycryptodome]>=0.8,<1
````

## File: docker/compose.investigation.yml
````yaml
services:
  postgres:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: tracex
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?Set POSTGRES_PASSWORD in your private environment}
      POSTGRES_DB: tracex
    volumes:
      - investigation_data:/var/lib/postgresql/data
    healthcheck:
      test: [CMD-SHELL, "pg_isready -U tracex -d tracex"]
      interval: 5s
      timeout: 3s
      retries: 10
  backend:
    build:
      context: ..
      dockerfile: docker/Dockerfile.backend
    restart: unless-stopped
    environment: &backend_environment
      DATABASE_URL: postgresql://tracex:${POSTGRES_PASSWORD}@postgres:5432/tracex
      COOKIE_SECURE: ${COOKIE_SECURE:-true}
      ALLOWED_ORIGINS: ${ALLOWED_ORIGINS:-http://localhost:3000}
      ETH_RPC_URL: ${ETH_RPC_URL:-}
      POLYGON_RPC_URL: ${POLYGON_RPC_URL:-}
      BSC_RPC_URL: ${BSC_RPC_URL:-}
      ETHERSCAN_API_KEY: ${ETHERSCAN_API_KEY:-}
      TRONGRID_API_KEY: ${TRONGRID_API_KEY:-}
      CCTP_V1_TRANSMITTERS: ${CCTP_V1_TRANSMITTERS:-}
      V2_POOL_REGISTRY: ${V2_POOL_REGISTRY:-}
      EVM_CONFIRMATIONS: ${EVM_CONFIRMATIONS:-12}
      TRACEX_MAX_WORK_SLICES: ${TRACEX_MAX_WORK_SLICES:-20}
    depends_on:
      postgres:
        condition: service_healthy
    healthcheck:
      test: [CMD, curl, -f, http://localhost:8000/api/health]
      interval: 10s
      timeout: 3s
      retries: 5
  worker:
    build:
      context: ..
      dockerfile: docker/Dockerfile.backend
    restart: unless-stopped
    command: [python, -m, backend.investigation.worker]
    environment: *backend_environment
    depends_on:
      backend:
        condition: service_healthy
  frontend:
    build:
      context: ..
      dockerfile: docker/Dockerfile.frontend
    restart: unless-stopped
    ports:
      - "127.0.0.1:3000:80"
    depends_on:
      backend:
        condition: service_healthy
volumes:
  investigation_data:
````

## File: docker/init-db.sh
````bash
#!/bin/bash
set -e

echo "Initializing CryptoFraud Trace databases..."
# PostgreSQL initialization is handled by docker-entrypoint-initdb.d
# Neo4j cypher initialization is loaded via cypher-shell

echo "Databases initialized."
````

## File: docker/neo4j-init.cypher
````
CREATE INDEX wallet_address_index IF NOT EXISTS FOR (w:Wallet) ON (w.address);
CREATE INDEX transfer_tx_index IF NOT EXISTS FOR (t:TRANSFERS_TO) ON (t.tx_hash);
````

## File: docker/nginx.conf
````ini
server {
    listen 80;
    server_name _;
    root /usr/share/nginx/html;
    client_max_body_size 20m;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy no-referrer always;
    add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'" always;
    location /api/ {
        proxy_pass http://backend:8000;
        proxy_set_header Host $host;
        proxy_read_timeout 240s;
    }
    location /ws/ {
        proxy_pass http://backend:8000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_read_timeout 300s;
    }
    location / { try_files $uri $uri/ /index.html; }
}
````

## File: new-ui/src/utils/mapTraceToGraph.ts
````typescript
export type NodeType = 'FRAUD_ORIGIN' | 'EXCHANGE_EXIT' | 'MIXER' | 'PEEL_CHAIN' | 'INTERMEDIATE';

export interface TraceEvent {
  id: string;
  from: string;
  to: string;
  amount: string;
  raw_amount: string;
  attributed_raw: string;
  decimals: number;
  asset: string;
  tx_hash: string;
  hop_number: number;
  evidence_id: string;
  timestamp: number;
  mode: string;
}

export interface TraceFinding {
  classification: string;
  rule: string;
  explanation: string;
  evidence_ids: string[];
}

export interface TraceExit {
  id: string;
  name: string;
  address: string;
  kind: string;
  source: string;
  verified_at: string;
  customer_identity?: string;
}

export interface TraceBoundary {
  address: string;
  kind: string;
  source: string;
  status: string;
}

export interface TraceResult {
  nodes: string[];
  edges: TraceEvent[];
  findings: TraceFinding[];
  exits: TraceExit[];
  boundaries: TraceBoundary[];
  limitations: string[];
  attribution_explanation: string;
  stopped_branches?: any[];
  label_snapshot?: any[];
  principal_raw?: string;
  decimals?: number;
  asset?: string;
  incident?: {from?: string; to?: string; asset?: string; decimals?: number};
  execution_request?: {end_timestamp?: number};
}

export interface GraphNodeData {
  id: string;
  address: string;
  type: NodeType;
  hop_number: number;
  attributed_raw: string;
  amount: string;
  decimals: number;
  asset: string;
  evidence_ids: string[];
  findings: TraceFinding[];
  exit?: TraceExit;
  boundary?: TraceBoundary;
  inboundCount: number;
  outboundCount: number;
}

export interface GraphEdgeData extends TraceEvent {
  findings: TraceFinding[];
}

export interface MappedTraceGraph {
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
  minHop: number;
  maxHop: number;
}

export function formatUnits(raw: string | undefined, decimals = 18): string {
  if (!raw) return '0';
  const clean = raw.replace(/^0+/, '') || '0';
  if (decimals <= 0) return clean;
  const padded = clean.padStart(decimals + 1, '0');
  const whole = padded.slice(0, -decimals);
  const frac = padded.slice(-decimals).replace(/0+$/, '');
  return frac ? `${whole}.${frac.slice(0, 6)}` : whole;
}

export function mapTraceToGraph(result?: TraceResult | null): MappedTraceGraph {
  if (!result || (!result.nodes?.length && !result.edges?.length)) {
    return {nodes: [], edges: [], minHop: 0, maxHop: 0};
  }

  const edges = result.edges || [];
  const findings = result.findings || [];
  const decimals = result.decimals ?? edges[0]?.decimals ?? 18;
  const asset = result.asset ?? edges[0]?.asset ?? 'native';

  const originAddr = (result.incident?.from || edges[0]?.from || result.nodes[0] || '').toLowerCase();
  const exitByAddr = new Map<string, TraceExit>();
  for (const ex of result.exits || []) {
    if (ex?.address) exitByAddr.set(ex.address.toLowerCase(), ex);
  }
  const boundaryByAddr = new Map<string, TraceBoundary>();
  for (const b of result.boundaries || []) {
    if (b?.address) boundaryByAddr.set(b.address.toLowerCase(), b);
  }

  const hopByAddr = new Map<string, number>();
  const attrByAddr = new Map<string, bigint>();
  const inboundCount = new Map<string, number>();
  const outboundCount = new Map<string, number>();
  const evidenceByAddr = new Map<string, Set<string>>();

  if (originAddr) {
    hopByAddr.set(originAddr, 0);
  }

  for (const e of edges) {
    const fromL = e.from.toLowerCase();
    const toL = e.to.toLowerCase();

    if (!hopByAddr.has(fromL)) hopByAddr.set(fromL, e.hop_number);
    const nextHop = e.hop_number + 1;
    const prevToHop = hopByAddr.get(toL);
    if (prevToHop === undefined || nextHop < prevToHop) {
      hopByAddr.set(toL, nextHop);
    }

    inboundCount.set(toL, (inboundCount.get(toL) || 0) + 1);
    outboundCount.set(fromL, (outboundCount.get(fromL) || 0) + 1);

    const attr = BigInt(e.attributed_raw || '0');
    attrByAddr.set(toL, (attrByAddr.get(toL) || 0n) + attr);
    if (fromL === originAddr && !attrByAddr.has(originAddr)) {
      attrByAddr.set(originAddr, BigInt(result.principal_raw || e.attributed_raw || '0'));
    }

    if (!evidenceByAddr.has(fromL)) evidenceByAddr.set(fromL, new Set());
    if (!evidenceByAddr.has(toL)) evidenceByAddr.set(toL, new Set());
    if (e.evidence_id) {
      evidenceByAddr.get(fromL)!.add(e.evidence_id);
      evidenceByAddr.get(toL)!.add(e.evidence_id);
    }
  }

  const allAddrs = new Set<string>();
  for (const n of result.nodes || []) allAddrs.add(n);
  for (const e of edges) {
    allAddrs.add(e.from);
    allAddrs.add(e.to);
  }

  const mappedEdges: GraphEdgeData[] = edges.map(e => ({
    ...e,
    findings: findings.filter(f => f.evidence_ids?.includes(e.evidence_id)),
  }));

  const mappedNodes: GraphNodeData[] = Array.from(allAddrs).map(addr => {
    const lower = addr.toLowerCase();
    const hop = hopByAddr.get(lower) ?? 0;
    const exit = exitByAddr.get(lower);
    const boundary = boundaryByAddr.get(lower);
    const evSet = evidenceByAddr.get(lower) || new Set<string>();
    const evIds = Array.from(evSet);
    const nodeFindings = findings.filter(f => f.evidence_ids?.some(id => evSet.has(id)));
    const hasPeel = nodeFindings.some(f => f.rule.toLowerCase().includes('peel'));

    let type: NodeType = 'INTERMEDIATE';
    if (lower === originAddr) type = 'FRAUD_ORIGIN';
    else if (exit) type = 'EXCHANGE_EXIT';
    else if (boundary) type = 'MIXER';
    else if (hop === 1 || hasPeel) type = 'PEEL_CHAIN';

    const attrRaw = (attrByAddr.get(lower) || 0n).toString();
    return {
      id: addr,
      address: addr,
      type,
      hop_number: hop,
      attributed_raw: attrRaw,
      amount: formatUnits(attrRaw, decimals),
      decimals,
      asset,
      evidence_ids: evIds,
      findings: nodeFindings,
      exit,
      boundary,
      inboundCount: inboundCount.get(lower) || 0,
      outboundCount: outboundCount.get(lower) || 0,
    };
  });

  const hopNumbers = edges.map(e => e.hop_number);
  const minHop = hopNumbers.length ? Math.min(...hopNumbers) : 0;
  const maxHop = hopNumbers.length ? Math.max(...hopNumbers) : 0;

  return {nodes: mappedNodes, edges: mappedEdges, minHop, maxHop};
}
````

## File: new-ui/src/index.css
````css
@import "tailwindcss";

@layer base {
  :root {
    --bg-ink: #131114;
    --bg-panel: #1C1A1E;
    --text-ivory: #EDE8DE;
    --accent-brass: #B8935F;
    --risk-oxblood: #8C3B3B;
    --risk-amber: #B8935F;
    --risk-emerald: #3B6B54;
  }

  body {
    background-color: #131114;
    color: #EDE8DE;
    font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
  }

  h1, h2, h3, .font-serif-editorial {
    font-family: 'Fraunces', Georgia, serif;
    font-optical-sizing: auto;
  }
}

/* Subtle glass / metallic precision instrument panel treatment */
.panel-dossier {
  background-color: #1C1A1E;
  position: relative;
  box-shadow: inset 0 1px 0 0 rgba(255, 255, 255, 0.04), inset 0 0 0 1px rgba(255, 255, 255, 0.02);
  border: 1px solid rgba(184, 147, 95, 0.12);
}

.panel-dossier-subtle {
  background-color: #18161A;
  position: relative;
  box-shadow: inset 0 1px 0 0 rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.04);
}

/* Precision ruler / crosshair guides for evidence room feel */
.evidence-grid {
  background-image: 
    radial-gradient(circle at 1px 1px, rgba(184, 147, 95, 0.06) 1px, transparent 0);
  background-size: 28px 28px;
}

/* Smooth custom scrollbar for dossier tables and details */
::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}
::-webkit-scrollbar-track {
  background: #131114;
}
::-webkit-scrollbar-thumb {
  background: #2A272D;
  border-radius: 3px;
}
::-webkit-scrollbar-thumb:hover {
  background: #3A363E;
}
````

## File: new-ui/src/main.tsx
````typescript
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
````

## File: new-ui/src/vite-env.d.ts
````typescript
/// <reference types="vite/client" />
````

## File: new-ui/.gitignore
````
node_modules/
build/
dist/
coverage/
.DS_Store
*.log
.env*
!.env.example
````

## File: new-ui/metadata.json
````json
{
  "name": "TraceX — Blockchain Forensics Dossier",
  "description": "Cryptocurrency fund-flow tracking and exchange identification platform for Indian law enforcement (I4C).",
  "requestFramePermissions": [],
  "majorCapabilities": ["MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API"]
}
````

## File: new-ui/README.md
````markdown
<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/ef42e339-b323-4e14-b8ed-3b27051e6ba0

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`
````

## File: new-ui/tsconfig.json
````json
{
  "compilerOptions": {
    "target": "ES2022",
    "experimentalDecorators": true,
    "useDefineForClassFields": false,
    "module": "ESNext",
    "lib": [
      "ES2022",
      "DOM",
      "DOM.Iterable"
    ],
    "skipLibCheck": true,
    "moduleResolution": "bundler",
    "isolatedModules": true,
    "moduleDetection": "force",
    "allowJs": true,
    "jsx": "react-jsx",
    "paths": {
      "@/*": [
        "./*"
      ]
    },
    "allowImportingTsExtensions": true,
    "noEmit": true
  }
}
````

## File: new-ui/vercel.json
````json
{
  "buildCommand": "npm install && npm run build",
  "outputDirectory": "dist",
  "installCommand": "npm install",
  "framework": "vite",
  "rewrites": [
    { "source": "/(.*)", "destination": "/index.html" }
  ]
}
````

## File: scripts/benchmark.py
````python
#!/usr/bin/env python3
"""
Performance & latency benchmark suite for CryptoFraud Trace.
Verifies targets:
- 10 hops trace < 10s
- 50 hops trace < 25s
- 100 hops trace < 30s
- PDF freeze notice generation < 5s
"""
import sys
import os
import time
import asyncio

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

from backend.blockchain.tracer import BlockchainTracer
from backend.blockchain.rpc_client import BlockchainClient
from backend.neo4j.client import Neo4jClient
from backend.legal.notice_generator import NoticeGenerator
from backend.database.schemas import Trace

async def benchmark_tracer(hops_target: int, max_sec: float):
    rpc = BlockchainClient()
    neo4j = Neo4jClient()
    tracer = BlockchainTracer(rpc, neo4j, max_hops=hops_target, timeout_seconds=int(max_sec) + 5)

    test_addr = f"0x{'beef'*9}{hops_target:04d}"
    t0 = time.time()
    res = await tracer.trace(test_addr, f"bench-trace-{hops_target}")
    elapsed = time.time() - t0

    hops_found = res.get('hops_count', 0)
    passed = elapsed < max_sec
    status_str = "✓ PASS" if passed else "✗ FAIL"
    print(f"[{status_str}] Trace {hops_target:3d} hops target: {elapsed:6.2f}s (Threshold: < {max_sec:.1f}s | Hops discovered: {hops_found})")
    return passed

def benchmark_pdf_generation():
    generator = NoticeGenerator()
    dummy_trace = {
        'id': 'bench-trace-pdf-001',
        'complaint_id': 'NCRP-2024-BENCH',
        'source_wallet': '0x1234567890abcdef1234567890abcdef12345678',
        'hops_count': 12,
        'risk_score': 0.94,
        'hops_data': {
            'hops': [
                {'from': '0x1234567890abcdef1234567890abcdef12345678', 'to': '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd', 'value': '10.5', 'asset': 'ETH', 'tx_hash': '0x9999'}
            ],
            'identified_exchanges': [
                {'address': '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd', 'name': 'Binance', 'entity_type': 'EXCHANGE'}
            ]
        }
    }
    t0 = time.time()
    pdf_bytes = generator.generate(dummy_trace, "Binance")
    elapsed = time.time() - t0
    passed = elapsed < 5.0 and len(pdf_bytes) > 500
    status_str = "✓ PASS" if passed else "✗ FAIL"
    print(f"[{status_str}] PDF Freeze Notice Generation: {elapsed:6.2f}s (Threshold: < 5.0s | Size: {len(pdf_bytes)} bytes)")
    return passed

async def main():
    print("==========================================================")
    print(" CRYPTOFRAUD TRACE - FORENSIC ENGINE BENCHMARK SUITE      ")
    print("==========================================================")
    
    p1 = await benchmark_tracer(10, 10.0)
    p2 = await benchmark_tracer(50, 25.0)
    p3 = await benchmark_tracer(100, 30.0)
    p4 = benchmark_pdf_generation()

    print("==========================================================")
    if all([p1, p2, p3, p4]):
        print("✓ ALL BENCHMARK PERFORMANCE TARGETS SATISFIED!")
    else:
        print("⚠ Some benchmarks exceeded target latency thresholds.")
    print("==========================================================")

if __name__ == '__main__':
    asyncio.run(main())
````

## File: scripts/evaluate_investigations.py
````python
"""Evaluate an explicit JSON ground-truth dataset; no network or fabricated accuracy."""
import argparse,json,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from backend.investigation.evaluation import evaluate
if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('dataset');parser.add_argument('--output',required=True);args=parser.parse_args()
    records=json.loads(Path(args.dataset).read_text(encoding='utf-8'))
    if not isinstance(records,list):raise SystemExit('Dataset must be a list')
    for record in records:
        for field in ('expected_vasp_ids','predicted_vasp_ids'):
            if not isinstance(record.get(field),list):raise SystemExit('Each case needs expected_vasp_ids and predicted_vasp_ids lists')
        for field in ('seconds_to_first_vasp','manual_baseline_seconds'):
            if record.get(field) is not None and (not isinstance(record[field],(int,float)) or record[field]<0):raise SystemExit('Timing fields must be nonnegative measured seconds')
    Path(args.output).write_text(json.dumps(evaluate(records),indent=2),encoding='utf-8')
````

## File: scripts/manage_users.py
````python
"""Provision server-side users locally; never ship shared credentials."""
import argparse
import getpass
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from dotenv import load_dotenv
load_dotenv()
from backend.investigation.store import initialize, Session, User, audit
from backend.investigation.auth import password_hash

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('username')
    parser.add_argument('--role', choices=['ADMIN', 'SUPERVISOR', 'INVESTIGATOR'], default='INVESTIGATOR')
    args = parser.parse_args()
    password = getpass.getpass('New password (at least 14 characters): ')
    if len(password) < 14 or password != getpass.getpass('Confirm password: '):
        raise SystemExit('Password too short or confirmation mismatch')
    initialize()
    with Session() as db:
        if db.get(User, args.username):
            raise SystemExit('User exists; refusing implicit overwrite')
        db.add(User(username=args.username, password_hash=password_hash(password), role=args.role))
        audit(db, 'system', 'local-administrator', 'user_provisioned', {'username': args.username, 'role': args.role})
        db.commit()
    print('User provisioned. No default password is stored in source.')
````

## File: scripts/quarantine_legacy_labels.py
````python
"""Back up SQLite and quarantine unproven prototype labels; never promote them to canonical labels."""
import argparse
import hashlib
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

EXCHANGES = ['Binance','Kraken','Coinbase','Kucoin','Huobi','Bybit','OKX','Gate.io','Upbit','Bitfinex','CoinDCX','WazirX']

def migrate(path):
    path = Path(path).resolve()
    if not path.is_file():
        raise ValueError('Database file does not exist')
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    backup = path.with_name(path.name+'.'+stamp+'.backup')
    with sqlite3.connect(path) as db, sqlite3.connect(backup) as dest:
        db.backup(dest)
    fabricated = {'0x'+hashlib.sha256(f'{ex.lower()}_hot_cluster_node_{i:03d}'.encode()).hexdigest()[:40]
                  for ex in EXCHANGES for i in range(1,45)}
    fabricated.update(['0xbbbbbbbbbb1234567890abcdef12345678901234','0xbbbbbbbbbb9876543210fedcba09876543210987'])
    with sqlite3.connect(path) as db:
        if not db.execute("SELECT name FROM sqlite_master WHERE name='wallet_labels'").fetchone():
            return {'backup': str(backup), 'removed': 0, 'quarantined': 0}
        db.execute('CREATE TABLE IF NOT EXISTS legacy_label_quarantine (legacy_id INTEGER PRIMARY KEY, record TEXT NOT NULL, quarantined_at TEXT NOT NULL)')
        db.row_factory = sqlite3.Row
        rows = db.execute('SELECT * FROM wallet_labels').fetchall()
        for row in rows:
            db.execute('INSERT OR IGNORE INTO legacy_label_quarantine VALUES (?,?,?)', (row['id'], json.dumps(dict(row)), stamp))
        removed = 0
        for address in fabricated:
            removed += db.execute('DELETE FROM wallet_labels WHERE lower(address)=?', (address,)).rowcount
        db.execute("UPDATE wallet_labels SET source_db='QUARANTINED_UNVERIFIED', confidence_score=0")
        db.commit()
    return {'backup': str(backup), 'removed': removed, 'quarantined': len(rows)-removed}

if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('database')
    args=parser.parse_args()
    print(json.dumps(migrate(args.database), indent=2))
````

## File: scripts/run_live_acceptance.py
````python
"""Bounded live acceptance in a NEW SQLite database; never updates the source case."""
import argparse
import json
import os
from pathlib import Path
import sqlite3
import sys
import time
import uuid
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source-db',required=True)
    parser.add_argument('--output-db',required=True)
    parser.add_argument('--output',required=True)
    parser.add_argument('--reference',required=True)
    parser.add_argument('--max-slices',type=int,default=2,choices=range(1,6))
    args=parser.parse_args()
    source=Path(args.source_db).resolve();target=Path(args.output_db).resolve();report=Path(args.output).resolve()
    if not source.is_file() or target.exists() or report.exists() or source in (target,report) or target==report:
        parser.error('Use an existing source database and distinct, new output paths')
    with sqlite3.connect('file:'+source.as_posix()+'?mode=ro',uri=True) as db:
        row=db.execute('SELECT request, result FROM investigation_cases WHERE reference=? AND mode=? ORDER BY created DESC LIMIT 1',(args.reference,'INVESTIGATION')).fetchone()
    if not row:parser.error('Investigation reference not found')
    request=json.loads(row[0]);baseline=json.loads(row[1]) if row[1] else None
    from dotenv import load_dotenv
    load_dotenv(Path(__file__).resolve().parents[1]/'.env')
    if not os.getenv(request['chain']+'_RPC_URL') and request['chain']!='TRON':parser.error('Required RPC is not configured')
    target.parent.mkdir(parents=True,exist_ok=True);report.parent.mkdir(parents=True,exist_ok=True)
    os.environ['DATABASE_URL']='sqlite:///'+target.as_posix()
    from backend.investigation.store import initialize,Session,Case,Evidence,digest,TraceWork
    from backend.investigation.worker import run_one
    from backend.investigation.replay import replay
    from sqlalchemy import select
    initialize();cid=str(uuid.uuid4())
    with Session() as db:
        db.add(Case(id=cid,owner='acceptance-operator',reference=args.reference+' [isolated acceptance]',mode='INVESTIGATION',request=request));db.commit()
    started=time.monotonic()
    for _ in range(args.max_slices):
        run_one()
        with Session() as db:
            case=db.get(Case,cid)
            print(json.dumps({'status':case.status,'edges':len((case.result or {}).get('edges',[])),
                              'saved_responses':db.get(TraceWork,cid).payload.get('saved_responses',0)}),flush=True)
            if case.status!='queued' or case.lease_until>time.time():break
    with Session() as db:
        case=db.get(Case,cid)
        records=db.scalars(select(Evidence).where(Evidence.case_id==cid).order_by(Evidence.captured)).all()
        result=case.result
        matches=None
        if result and case.status in ('partial','completed'):
            try:
                replayed=replay(result['execution_request'],records,result['label_snapshot'])
                expected={k:v for k,v in result.items() if k not in ('attempt_id','run_id','execution_request','label_snapshot')}
                matches=digest(expected)==digest(replayed)
            except Exception:matches=False
        summary={'case_id':cid,'status':case.status,'elapsed_seconds':round(time.monotonic()-started,3),
                 'provider_responses':len(records),'edges':len((result or {}).get('edges',[])),
                 'baseline_edges':len((baseline or {}).get('edges',[])), 'error':case.error,
                 'limitations':(result or {}).get('limitations',[]),'offline_replay_matches':matches,
                 'registry_scope':'Empty isolated registry; this run does not evaluate VASP attribution accuracy',
                 'path':[{'from':e['from'],'to':e['to'],'amount':e['amount'],'asset':e['asset']} for e in (result or {}).get('edges',[])],
                 'source_database_modified':False,'budget_note':'Bounded acceptance runner; queued work is retained but no background worker is launched for it'}
        report.write_text(json.dumps(summary,indent=2),encoding='utf-8')
        print(json.dumps({k:v for k,v in summary.items() if k not in ('path','limitations')}),flush=True)

if __name__=='__main__':main()
````

## File: scripts/seed_demo_scenarios.py
````python
#!/usr/bin/env python3
"""
Pre-seed database with 3 realistic, high-impact cryptocurrency fraud scenarios:
1. Investment Ponzi Scheme (Multi-hop layering ending in Binance)
2. Romance Scam with Privacy Mixer Hop (Tornado.Cash routing to CoinDCX)
3. Ransomware Extortion Campaign (Multi-hop peeling chain to Kraken & Coinbase)
"""
import sys
import os
import uuid
from datetime import datetime

# Add root directory to python path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

from backend.database.db import init_db, SessionLocal
from backend.database.schemas import Complaint, Trace, WalletLabel, ClusteringResult
from backend.scraper.exchange_crawler import ExchangeCrawler

def seed_scenario_1():
    """Investment Ponzi Scheme: 12 hops ending at Binance KYC deposit wallet"""
    db = SessionLocal()
    try:
        victim = "0x98f4a1c5123456789abcdef12345678901234567"
        attacker = "0x71c841a5423456789abcdef12345678901234568"
        binance = "0x28c6c06298d514db089934071355e5743bf21d60"

        complaint_id = "NCRP-2024-PONZI-001"
        trace_id = "trace-ponzi-001"

        # Check existing
        if db.query(Trace).filter_by(id=trace_id).first():
            print("Scenario 1 already exists, updating...")
            db.query(Trace).filter_by(id=trace_id).delete()
            db.query(Complaint).filter_by(id=complaint_id).delete()
            db.commit()

        complaint = Complaint(
            id=complaint_id,
            victim_wallet=victim,
            tx_hashes=["0x4a8b9c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b"],
            status="completed",
            source="NCRP"
        )
        db.add(complaint)

        hops = []
        curr_from = victim
        nodes = [{"data": {"id": victim, "label": "Victim (0x98f4...4567)", "type": "victim", "riskScore": 0.05}}]
        edges = []

        for i in range(1, 13):
            if i == 1:
                curr_to = attacker
                node_type = "attacker"
                node_lbl = "Ponzi Smart Contract"
                r_score = 0.95
            elif i == 12:
                curr_to = binance
                node_type = "exchange"
                node_lbl = "Binance 14 (Deposit)"
                r_score = 0.30
            else:
                curr_to = f"0x{'a'*36}{i:04d}"
                node_type = "mule"
                node_lbl = f"Transit Mule #{i}"
                r_score = 0.85

            amt = f"{max(0.2, 15.0 - (i * 0.9)):.2f}"
            tx_h = f"0x{'tx'*30}{i:04d}"

            hops.append({
                "hop_number": i,
                "from": curr_from,
                "to": curr_to,
                "value": amt,
                "tx_hash": tx_h,
                "asset": "ETH",
                "chain": "ETH"
            })

            nodes.append({"data": {"id": curr_to, "label": node_lbl, "type": node_type, "riskScore": r_score}})
            edges.append({"data": {"id": f"e_{i}", "source": curr_from, "target": curr_to, "label": f"{amt} ETH", "amount": amt, "tx_hash": tx_h}})
            curr_from = curr_to

        trace = Trace(
            id=trace_id,
            complaint_id=complaint_id,
            source_wallet=victim,
            target_vasp="Binance 14",
            hops_count=12,
            risk_score=0.94,
            hops_data={
                "trace_id": trace_id,
                "source": victim,
                "hops": hops,
                "hops_count": 12,
                "risk_score": 0.94,
                "identified_exchanges": [
                    {"address": binance, "name": "Binance 14", "entity_type": "EXCHANGE", "confidence": 0.99, "source": "ForensicsCurated"}
                ],
                "target_vasp": "Binance 14",
                "graph": {"nodes": nodes, "edges": edges}
            }
        )
        db.add(trace)
        db.commit()
        print("✓ Scenario 1 seeded: High-Yield Ponzi Scheme (12 hops -> Binance)")
    finally:
        db.close()

def seed_scenario_2():
    """Romance Scam with Privacy Mixer Hop: 8 hops through Tornado.Cash to CoinDCX"""
    db = SessionLocal()
    try:
        victim = "0x55a1b2c3d4e5f60718293a4b5c6d7e8f90123456"
        mixer = "0xd90e2f925da726b50c4ed8d0fb90ad053324f31b"
        coindcx = "0x3f5ce5fbfe3e9af3971dd833d26ba9b5c936f0be"

        complaint_id = "SAHYOG-2024-ROMANCE-002"
        trace_id = "trace-romance-mixer-002"

        if db.query(Trace).filter_by(id=trace_id).first():
            db.query(Trace).filter_by(id=trace_id).delete()
            db.query(Complaint).filter_by(id=complaint_id).delete()
            db.commit()

        complaint = Complaint(
            id=complaint_id,
            victim_wallet=victim,
            tx_hashes=["0x8e7d6c5b4a3f2e1d0c9b8a7f6e5d4c3b2a1f0e9d8c7b6a5f4e3d2c1b0a9f8e7d"],
            status="completed",
            source="SAHYOG"
        )
        db.add(complaint)

        hops = []
        curr_from = victim
        nodes = [{"data": {"id": victim, "label": "Victim (0x55a1...3456)", "type": "victim", "riskScore": 0.10}}]
        edges = []

        sequence = [
            ("0x1111222233334444555566667777888899990001", "attacker", "Impersonator Wallet", 0.96),
            ("0x1111222233334444555566667777888899990002", "mule", "Mule Splitter 1", 0.88),
            (mixer, "mixer", "Tornado.Cash Router", 0.99),
            ("0x1111222233334444555566667777888899990003", "mixer", "Mixer Relayer Pool", 0.92),
            ("0x1111222233334444555566667777888899990004", "mule", "Transit Mule 2", 0.84),
            ("0x1111222233334444555566667777888899990005", "mule", "Transit Mule 3", 0.80),
            (coindcx, "exchange", "CoinDCX Treasury", 0.35),
        ]

        for i, (addr, n_type, n_lbl, r_sc) in enumerate(sequence, 1):
            amt = f"{max(0.5, 8.5 - (i * 0.7)):.2f}"
            tx_h = f"0x{'tx'*28}rom{i:04d}"
            hops.append({
                "hop_number": i,
                "from": curr_from,
                "to": addr,
                "value": amt,
                "tx_hash": tx_h,
                "asset": "ETH",
                "chain": "ETH"
            })
            nodes.append({"data": {"id": addr, "label": n_lbl, "type": n_type, "riskScore": r_sc}})
            edges.append({"data": {"id": f"e_rom_{i}", "source": curr_from, "target": addr, "label": f"{amt} ETH", "amount": amt, "tx_hash": tx_h}})
            curr_from = addr

        trace = Trace(
            id=trace_id,
            complaint_id=complaint_id,
            source_wallet=victim,
            target_vasp="CoinDCX Treasury",
            hops_count=len(hops),
            risk_score=0.91,
            hops_data={
                "trace_id": trace_id,
                "source": victim,
                "hops": hops,
                "hops_count": len(hops),
                "risk_score": 0.91,
                "identified_exchanges": [
                    {"address": mixer, "name": "Tornado.Cash Router", "entity_type": "MIXER", "confidence": 0.99, "source": "ForensicsCurated"},
                    {"address": coindcx, "name": "CoinDCX Treasury", "entity_type": "EXCHANGE", "confidence": 0.97, "source": "ForensicsCurated"}
                ],
                "target_vasp": "CoinDCX Treasury",
                "graph": {"nodes": nodes, "edges": edges}
            }
        )
        db.add(trace)
        db.commit()
        print("✓ Scenario 2 seeded: Romance Scam with Mixer (7 hops -> CoinDCX)")
    finally:
        db.close()

def seed_scenario_3():
    """Ransomware Extortion: 15 hops peeling chain cashout into Kraken & Coinbase"""
    db = SessionLocal()
    try:
        victim = "0x3344556677889900aabbccddeeff001122334455"
        kraken = "0x2910543af39aba0cd09dbb2d50200b3e800a63d2"
        coinbase = "0x71660c4005ba85c37ccec55d0c4493e66fe775d3"

        complaint_id = "I4C-2024-RANSOM-003"
        trace_id = "trace-ransomware-003"

        if db.query(Trace).filter_by(id=trace_id).first():
            db.query(Trace).filter_by(id=trace_id).delete()
            db.query(Complaint).filter_by(id=complaint_id).delete()
            db.commit()

        complaint = Complaint(
            id=complaint_id,
            victim_wallet=victim,
            tx_hashes=["0xbb99aa887766554433221100ffeeddccbbaa99887766554433221100ffeeddcc"],
            status="completed",
            source="I4C_DIRECT"
        )
        db.add(complaint)

        hops = []
        nodes = [{"data": {"id": victim, "label": "Enterprise Victim (0x3344...4455)", "type": "victim", "riskScore": 0.05}}]
        edges = []

        curr_from = victim
        for i in range(1, 16):
            if i == 1:
                curr_to = "0x8576acc5c05d6ce88f4e49bf65bdf0c62f91353c"
                n_type = "attacker"
                n_lbl = "Ransomware Treasury"
                r_sc = 0.98
            elif i == 8:
                curr_to = kraken
                n_type = "exchange"
                n_lbl = "Kraken 1 (Exit Rail 1)"
                r_sc = 0.30
            elif i == 15:
                curr_to = coinbase
                n_type = "exchange"
                n_lbl = "Coinbase 1 (Exit Rail 2)"
                r_sc = 0.30
            else:
                curr_to = f"0x{'c'*36}{i:04d}"
                n_type = "mule"
                n_lbl = f"Peeling Hop #{i}"
                r_sc = 0.88

            amt = f"{max(1.0, 45.0 - (i * 2.5)):.2f}"
            tx_h = f"0x{'rn'*28}{i:04d}"

            hops.append({
                "hop_number": i,
                "from": curr_from,
                "to": curr_to,
                "value": amt,
                "tx_hash": tx_h,
                "asset": "ETH",
                "chain": "ETH"
            })
            nodes.append({"data": {"id": curr_to, "label": n_lbl, "type": n_type, "riskScore": r_sc}})
            edges.append({"data": {"id": f"e_rn_{i}", "source": curr_from, "target": curr_to, "label": f"{amt} ETH", "amount": amt, "tx_hash": tx_h}})
            curr_from = curr_to

        trace = Trace(
            id=trace_id,
            complaint_id=complaint_id,
            source_wallet=victim,
            target_vasp="Kraken 1 / Coinbase 1",
            hops_count=15,
            risk_score=0.96,
            hops_data={
                "trace_id": trace_id,
                "source": victim,
                "hops": hops,
                "hops_count": 15,
                "risk_score": 0.96,
                "identified_exchanges": [
                    {"address": kraken, "name": "Kraken 1", "entity_type": "EXCHANGE", "confidence": 0.99, "source": "ForensicsCurated"},
                    {"address": coinbase, "name": "Coinbase 1", "entity_type": "EXCHANGE", "confidence": 0.99, "source": "ForensicsCurated"}
                ],
                "target_vasp": "Kraken 1 / Coinbase 1",
                "graph": {"nodes": nodes, "edges": edges}
            }
        )
        db.add(trace)
        db.commit()
        print("✓ Scenario 3 seeded: Ransomware Campaign (15 hops -> Kraken + Coinbase)")
    finally:
        db.close()

def seed_scenario_4():
    """3-Hop Phishing Scam: Victim -> Attacker -> Mule -> Binance 14"""
    db = SessionLocal()
    try:
        victim = "0x3a9b1c8f4d7e2a5b6c0d8f1e3a5c7e9b2d4f6a81"
        attacker = "0x7b2c9d4e1f8a3b5c6d0e2f4a6b8d1c3e5f7a9b02"
        mule = "0x4f1a8b3c9d2e5f7a6b0c8d1e3f5a7b9c2d4e6f03"
        binance = "0x28c6c06298d514db089934071355e5743bf21d60"

        complaint_id = "NCRP-2024-3HOP-004"
        trace_id = "trace-3hop-004"

        if db.query(Trace).filter_by(id=trace_id).first():
            db.query(Trace).filter_by(id=trace_id).delete()
            db.query(Complaint).filter_by(id=complaint_id).delete()
            db.commit()

        complaint = Complaint(
            id=complaint_id,
            victim_wallet=victim,
            tx_hashes=["0x3311aa22bb33cc44dd55ee66ff77aa88bb99cc00112233445566778899aabbcc"],
            status="completed",
            source="NCRP"
        )
        db.add(complaint)

        hops = [
            {
                "hop_number": 1,
                "from": victim,
                "to": attacker,
                "value": "4.50",
                "tx_hash": "0x3311aa22bb33cc44dd55ee66ff77aa88bb99cc00112233445566778899aabbcc",
                "asset": "ETH",
                "chain": "ETH"
            },
            {
                "hop_number": 2,
                "from": attacker,
                "to": mule,
                "value": "4.48",
                "tx_hash": "0x5522bb33cc44dd55ee66ff77aa88bb99cc00112233445566778899aabbcc1122",
                "asset": "ETH",
                "chain": "ETH"
            },
            {
                "hop_number": 3,
                "from": mule,
                "to": binance,
                "value": "4.45",
                "tx_hash": "0x7733cc44dd55ee66ff77aa88bb99cc00112233445566778899aabbcc22334455",
                "asset": "ETH",
                "chain": "ETH"
            }
        ]

        nodes = [
            {"data": {"id": victim, "label": "Victim (0x3a9b...6a81)", "type": "victim", "riskScore": 0.05}},
            {"data": {"id": attacker, "label": "Phishing Attacker", "type": "attacker", "riskScore": 0.95}},
            {"data": {"id": mule, "label": "Transit Mule #1", "type": "mule", "riskScore": 0.82}},
            {"data": {"id": binance, "label": "Binance 14 (Deposit)", "type": "exchange", "riskScore": 0.30}}
        ]

        edges = [
            {"data": {"id": "e_3h_1", "source": victim, "target": attacker, "label": "4.50 ETH", "amount": "4.50", "tx_hash": hops[0]["tx_hash"]}},
            {"data": {"id": "e_3h_2", "source": attacker, "target": mule, "label": "4.48 ETH", "amount": "4.48", "tx_hash": hops[1]["tx_hash"]}},
            {"data": {"id": "e_3h_3", "source": mule, "target": binance, "label": "4.45 ETH", "amount": "4.45", "tx_hash": hops[2]["tx_hash"]}}
        ]

        trace = Trace(
            id=trace_id,
            complaint_id=complaint_id,
            source_wallet=victim,
            target_vasp="Binance 14",
            hops_count=3,
            risk_score=0.92,
            hops_data={
                "trace_id": trace_id,
                "source": victim,
                "hops": hops,
                "hops_count": 3,
                "risk_score": 0.92,
                "identified_exchanges": [
                    {"address": binance, "name": "Binance 14", "entity_type": "EXCHANGE", "confidence": 0.99, "source": "ForensicsCurated"}
                ],
                "target_vasp": "Binance 14",
                "graph": {"nodes": nodes, "edges": edges}
            }
        )
        db.add(trace)
        db.commit()
        print("✓ Scenario 4 seeded: 3-Hop Phishing Case (3 hops -> Binance)")
    finally:
        db.close()

def main():
    print("=====================================================")
    print(" CRYPTOFRAUD TRACE - PRE-SEEDING DEMO SCENARIOS      ")
    print("=====================================================")
    init_db()
    ExchangeCrawler().seed_wallet_labels()
    seed_scenario_1()
    seed_scenario_2()
    seed_scenario_3()
    seed_scenario_4()
    print("=====================================================")
    print("✓ ALL DEMO SCENARIOS SEEDED & READY FOR PRESENTATION")
    print("=====================================================")

if __name__ == '__main__':
    main()
````

## File: scripts/test_ws_streaming.py
````python
import asyncio
import json
import logging
import sys
from pathlib import Path

# Ensure project root is in sys.path
PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from backend.main import app
import uvicorn
import httpx
import websockets
import uuid

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("ws_test")

TEST_ADDRESS = "0xebc29148c3363ba6738b576f571650c8223c30bc" # Euler finance exploiter (real on-chain target)

async def run_server(server: uvicorn.Server):
    await server.serve()

async def main():
    # 1. Start uvicorn server in background
    config = uvicorn.Config(
        app,
        host="127.0.0.1",
        port=8000,
        log_level="info"
    )
    server = uvicorn.Server(config)
    server_task = asyncio.create_task(run_server(server))

    # Wait for server to start
    for _ in range(30):
        if server.started:
            break
        await asyncio.sleep(0.5)

    logger.info("Server started on http://127.0.0.1:8000")

    trace_id = None
    received_events = []

    # 2. Trigger trace via HTTP POST
    async with httpx.AsyncClient(base_url="http://127.0.0.1:8000", timeout=15.0) as client:
        resp = await client.post("/api/v1/trace", json={
            "victim_wallet": TEST_ADDRESS,
            "complaint_id": f"TEST-{uuid.uuid4().hex[:6]}",
            "chain": "ETH",
            "max_hops": 3,
            "max_nodes": 50,
            "stop_at_vasp": True
        })
        logger.info(f"Trace initiation HTTP response: {resp.status_code} - {resp.json()}")
        assert resp.status_code == 200, f"Expected 200, got {resp.status_code}"
        trace_id = resp.json()["trace_id"]

    # 3. Connect to WebSocket stream for this trace
    ws_url = f"ws://127.0.0.1:8000/ws/trace/{trace_id}"
    logger.info(f"Connecting to WebSocket at {ws_url}...")
    
    async with websockets.connect(ws_url) as ws:
        logger.info("WebSocket connected successfully! Listening for streamed events...")
        
        timeout_seconds = 45
        start_time = asyncio.get_event_loop().time()
        
        while True:
            elapsed = asyncio.get_event_loop().time() - start_time
            if elapsed > timeout_seconds:
                logger.warning("Timeout waiting for trace completion")
                break

            try:
                msg = await asyncio.wait_for(ws.recv(), timeout=5.0)
                data = json.loads(msg)
                event_type = data.get("event")
                received_events.append(data)
                
                if event_type == "HOP_DISCOVERED":
                    hop = data.get("hop", {})
                    logger.info(
                        f"[REAL-TIME WS HOP] Hop #{hop.get('hop_number')}: "
                        f"{hop.get('from')} -> {hop.get('to')} "
                        f"({hop.get('value')} {hop.get('asset')}) Tx: {hop.get('tx_hash')}"
                    )
                elif event_type == "TRACE_COMPLETED":
                    logger.info(
                        f"[REAL-TIME WS COMPLETE] Trace {trace_id} finished! "
                        f"Total hops: {data.get('hops_count')}, Risk: {data.get('risk_score')}, "
                        f"Target VASP: {data.get('target_vasp')}"
                    )
                    break
                elif event_type == "TRACE_FAILED":
                    logger.error(f"[REAL-TIME WS FAILED] Trace failed: {data.get('error')}")
                    break
                else:
                    logger.info(f"[WS EVENT] {data}")
            except asyncio.TimeoutError:
                # Check if trace finished in backend DB
                async with httpx.AsyncClient(base_url="http://127.0.0.1:8000") as client:
                    check_resp = await client.get(f"/api/v1/trace/{trace_id}")
                    if check_resp.status_code == 200 and check_resp.json().get("status") == "completed":
                        logger.info("Backend finished trace in DB")
                        break

    # 4. Stop server
    server.should_exit = True
    await server_task

    logger.info("=" * 60)
    logger.info(f"TEST SUMMARY: Received {len(received_events)} WebSocket event(s)")
    hop_events = [e for e in received_events if e.get("event") == "HOP_DISCOVERED"]
    complete_events = [e for e in received_events if e.get("event") == "TRACE_COMPLETED"]
    logger.info(f"Hop Events: {len(hop_events)}")
    logger.info(f"Completion Events: {len(complete_events)}")
    logger.info("=" * 60)

    assert len(hop_events) > 0, "No HOP_DISCOVERED events were broadcast over WebSocket!"
    logger.info("SUCCESS: Real-time WebSocket streaming verified in isolation!")

if __name__ == "__main__":
    asyncio.run(main())
````

## File: .dockerignore
````
.git
.env*
.audit
.venv
**/node_modules
**/__pycache__
**/.pytest_cache
**/dist
*.db*
*.backup
*.zip
AUDIT_REPORT.md
````

## File: AUDIT_REPORT.md
````markdown
# TraceX audit — 17 November 2026

## Verdict and scope

**Neither reviewed revision is ready for dependable forensic investigations or evidentiary use.** The principal blockers are fabricated evidence entering live results, missing server authorization, incorrect attribution/accounting, and disconnected application paths. Visual polish and successful bundling do not validate forensic correctness.

- Local checkout: `9de72c3`, initially clean; origin is `https://github.com/apoorvgarewal07/TraceX.git`.
- Requested repository: `https://github.com/anveshr312-bit/TraceX`, branch `integration/phase-0-baseline`, HEAD `11b84f3e5bae4c14e89a73b9016a4584bbea63be`. Downloaded independently to `.audit/github`; the local branch and remote configuration were not changed.
- Reviewed backend tracing/RPC, database, graph storage, ML, API/WebSocket/tasks, crawler, notice generation, both local frontends, the GitHub workstation/intelligence/copilot/stubs, deployment files, tests, dependency lockfiles, and documentation.
- No application fixes were made. Audit harnesses, logs, downloaded source, dependency installations, and build outputs are review artifacts.
- This is a source and targeted execution audit, not a guarantee that every defect has been found. No production penetration testing, real credential use, live chain correctness certification, browser interaction/accessibility review, full historical secret scan, or legal opinion was performed. Docker is unavailable on this host. Ignored local `.env`, database contents, and the ZIP were not treated as canonical source.

## Verification

The audit harness `.audit/run_backend_checks.py` uses an isolated SQLite database, mocks HTTP/Redis/Neo4j, and runs the existing tests without changing them. Unmodified test attempts hung in Windows asyncio's socketpair under sandbox restrictions; a stack trace identified that environment limitation. The isolated harness was then run outside the sandbox. These are mocked-service results, not live integration certification.

| Check | Result |
|---|---|
| Local modern UI TypeScript / Vite build | Both passed |
| Local legacy Next.js frontend build | Failed: invalid `shadow-blur` Cytoscape style property in `components/CytoscapeGraph.tsx:121` |
| GitHub modern UI TypeScript | Failed: five diagnostics in `App.tsx` and `studio/CopilotDrawer.tsx` |
| GitHub modern UI Vite build | Passed despite type errors; JS bundle approximately 1.74 MB uncompressed / 495 KB gzip |
| Local backend suite under isolated harness | 14 passed, 1 failed: configured 5-hop limit emits hop 6 |
| GitHub backend suite | Full run crashed with a native Windows access violation during scikit-learn scoring in `test_trace_basic`; rerun excluding `test_tracer.py`: 45 passed in 2.85s. Tracer boundary defects independently reproduced by probes. |
| Local modern UI npm audit | 6 advisories: 1 critical, 4 high, 1 moderate |
| GitHub modern UI npm audit | 6 advisories: 1 critical, 4 high, 1 moderate |
| Legacy frontend npm audit | 5 advisories: 1 critical, 3 high, 1 moderate |

Advisory counts are package-level reports from npm on the audit date, not six/five demonstrated remotely exploitable application vulnerabilities. Raw reports include affected versions, advisory URLs, and fix availability: `.audit/audit-local-npm.json`, `.audit/audit-github-npm.json`, `.audit/audit-legacy-npm.json`. Modern UI reports include `proxy-addr` (critical), `body-parser`, `follow-redirects`, `source-map-js`, `vite` (high), and `qs` (moderate); legacy reports include `next` (critical). Some dependencies may be unused or build-only; assess reachability before assigning application exploit severity. Backend requirements are unbounded minimum versions without a lockfile; a Python vulnerability audit was not completed, and the provided virtualenv has no pip module.

### Reproduced invariants

Results are saved in `.audit/local-probes.txt`, `.audit/github-probes.txt`, and `.audit/frontend-probes.txt`.

| Input / condition | Observed result |
|---|---|
| Provider returns no transfers | Backend invents 2 transfers |
| GitHub synthetic result fetched twice | `SIMULATION` becomes `CACHED` |
| `max_hops=1` | Edge at hop 2 |
| `max_nodes=1` | Graph has 2 nodes |
| Completed trace with no transfers | API reports `processing` |
| GitHub source taint 1, two outgoing transfers of 1 | Total outgoing taint 2 |
| Nonexistent case queried through copilot tool | Returns 9 fixture edges with `data_mode=LIVE` |
| Persisted real trace containing `hops` and `graph` | Intelligence extractor returns 0 edges |
| Two same-pair edges of 1 ETH and 2 ETH | Adapter displays aggregate 2 ETH, not 3 |
| No exchange identified / risk score zero | Adapter displays Binance / risk 50 |
| Evidence manifest lists a file but `files=[]` | Verifier returns `valid=true`, checked count 0 |
| Mock live address with provider balance zero | Workstation reports 10 ETH and adds invented Binance edge, still `LIVE_BLOCKCHAIN` |

## Critical integrity and access findings

### F01 — GitHub live renderer fabricates exchange exits (GitHub; reproduced)

`new-ui/src/services/liveBlockchainService.ts:374` inserts VASP nodes absent from provider results, invents their balances, and adds arbitrary feeder edges with invented amounts/block numbers. The address path similarly injects Binance at approximately lines 640–672. Both return `isLive: true`. A minimal mocked chain yielded an invented Binance self-loop and 6.5 ETH taint. Remove all synthetic augmentation from live paths; use a separate explicit demo mode and retain transaction-level provenance.

### F02 — Empty/error RPC responses become invented transactions (both; reproduced)

Local `backend/blockchain/rpc_client.py:230`, GitHub `:272`: empty successful responses, provider failures, missing keys, and selected valid hexadecimal address prefixes fall through to deterministic synthetic transfers. `get_transaction` and `get_balance` also synthesize results. An empty wallet can therefore acquire a nonexistent fraud trail. GitHub adds mode fields, but does not stop this behavior; cache reads at `:164` overwrite original provenance with `CACHED`. Preserve LIVE/SIMULATION provenance independently of cache status; return empty/unavailable accurately and forbid simulation in investigation requests.

### F03 — No server-side authentication or case authorization (both; source verified)

`backend/api/routes.py`, `backend/main.py`, and GitHub's intelligence/copilot routes expose trace listing, trace content, execution, PDF generation, and WebSocket streams without a principal/ownership check. Global notification subscribers receive every trace's events. GitHub `new-ui/src/api/client.ts:48` enables `USE_AUTH_STUB`; `authStub.ts:65` stores the username in a writable browser cookie. Changing that cookie to `admin` selects the admin user without server verification. Implement authenticated server sessions, role/ownership checks on every API and stream, and remove production stub toggles. CORS does not provide authorization.

### F04 — Copilot grounds arbitrary cases in unrelated fixture evidence (GitHub; reproduced)

`backend/copilot/tools.py:48` falls back to `SAMPLE_TRACE_EDGES` even for nonexistent cases. Real tracer output uses `hops`, while this reader expects top-level `edges`, so ordinary persisted traces also miss the real data path. `list_findings` explicitly passes `data_mode="LIVE"` and sample exits. Citation validation then accepts IDs obtained from those fixtures. A valid citation identifier does not make the underlying evidence real or case-specific. Require a case record, normalize real trace edges, and return unavailable when evidence is absent.

### F05 — Taint can be created after the stolen amount is exhausted (GitHub; reproduced)

`backend/blockchain/tracer.py:189` uses the full transfer value when remaining taint is zero. Starting with 1 ETH, two 1 ETH outflows receive 2 ETH total taint. It also mixes assets in one wallet float balance and traverses without a transaction-order FIFO ledger. Use per-chain/per-asset ordered lots with conservation tests, correct zero behavior, precise units, and incident-time boundaries.

### F06 — Local exchange database contains 528 invented attributed addresses (local; source verified)

`backend/scraper/exchange_crawler.py:117` generates 12 × 44 addresses by hashing exchange names, assigns confidence 0.90, and records source `SerpAPI_Crawler`. These are not discovered exchange wallets. GitHub removes the generation loop but **does not delete already persisted generated rows**; its comment claiming they were purged is not a migration. Quarantine/remove known generated rows, separate demo fixtures, and require source evidence for labels.

## High-priority correctness and integration findings

### F07 — “Live” values and balances are modified or invented (both/GitHub; reproduced in UI)

Both RPC clients replace a zero-value Blockscout transaction with `0.05` native units (local `rpc_client.py:213`, GitHub `:254`), round amounts to four decimals, and do not filter failed transaction status. GitHub live service uses invented nonzero defaults and leaves a real zero balance at its default 10 ETH (`:501–511`). Token transfers use 18 decimals irrespective of contract decimals (`:221`), corrupting e.g. six-decimal token amounts. Preserve exact raw integers, decimals, token contracts, receipts, and legitimate zeros; do not equate every transaction with a successful asset transfer.

### F08 — Trace bounds are not enforced (both; reproduced and existing test failure)

Local `tracer.py:111`, GitHub `:140` expands a wallet at depth `max_hops`, then emits depth `max_hops+1`. The node cap counts visited/queued wallets but every recipient is added to output before admission checks. A cap of one still returns two nodes. Enforce limits before emitting edges/nodes, deduplicate pending work, and return explicit truncation metadata.

### F09 — Requested time windows and chronological causality are missing (both; source verified)

RPC `start_time`/`end_time` are accepted but unused and absent from cache keys. Blockscout fallback also ignores requested block bounds. BFS requests each wallet's history without requiring downstream transfers to occur after its inbound incident funds. Local `tx_hashes` are stored but never used to anchor tracing. GitHub resolves a fraud transaction but still does not anchor subsequent history to its time/block. Historical unrelated transactions can be presented as the stolen trail. Enforce filters consistently and carry causal transaction order.

### F10 — Transfers are silently truncated; coverage differs by provider (both)

The tracer asks for at most 50 transfers per wallet; Alchemy `pageKey` and Blockscout pagination are ignored. Blockscout fallback reads `/transactions`, not ERC-20 transfer events. Missing pages/token movements are not reported as incomplete. Implement bounded pagination and explicit coverage/truncation indicators; do not claim complete tracing across a provider change.

### F11 — Terminal status is inferred from edge count (both; reproduced)

Local `api/routes.py:218,239` and corresponding GitHub code classify zero-hop results as processing forever. Failed background jobs only change process memory; retrieval prefers the pre-created database record and hides failure state. Progress callbacks append memory-only hops, while ordinary GETs return database hops only after completion. Persist status/error/progress separately, including completed-empty, failed, cancelled, and partial states.

### F12 — Frontend case, intelligence, and evidence workflows remain stubs (GitHub)

All four `USE_*_STUB` flags are true in `new-ui/src/api/client.ts`. Cases exist only in a module-level array and disappear on reload; sample/new cases are marked LIVE. Backend `api/routes.py:357` onward returns fixed Binance exits, gas sponsors, and cross-complaint records for any case ID, including nonexistent IDs. Disabling flags is insufficient: expected auth/case/evidence routes do not exist, and client `/cross-complaint-matches` differs from server `/cross-complaints`. Implement contracts and persistence before exposing these functions as working integrations.

### F13 — Evidence verification accepts missing files (GitHub; reproduced)

`new-ui/src/api/evidenceStub.ts` verifies only files supplied by the caller. It does not ensure manifest-listed files exist, validate file counts/root, or authenticate the expected manifest. Removing every file returns valid. Export is a fixed sample ledger/findings/log with a substituted case ID, rather than the actual trace. Compare complete manifest membership and trusted roots; distinguish integrity checking from authenticity and export actual case evidence.

### F14 — Active workstation has disconnected evidence and 2D state (GitHub)

`ForensicWorkstation.tsx:358` updates only title/rootAnchor after a new live trace, retaining prior `PRIMARY_CASE` categories, terminals, findings, and dossier metadata. `studio/EvidencePanel.tsx:4` always reads `EVIDENCE_RECORDS` fixtures, not current trace records. The active workstation performs its own browser Blockscout fetches instead of using backend tracing/evidence. A new root can be shown with a previous case's findings and evidence. Use one canonical case/trace model for 2D, 3D, dossier, and export.

### F15 — Intelligence endpoints cannot consume normal trace output (GitHub; reproduced)

`backend/api/routes_intelligence.py:23` accepts top-level `edges` or a list, whereas persistence contains `hops` and `graph`. A real UUID case returns no findings; IDs beginning `trace-` instead receive sample fixtures. Recompute marks results LIVE merely because a DB row exists. Introduce an explicit adapter and require provenance; test real create→trace→findings, not just fixtures.

### F16 — Adapter loses transactions, invents exchange identity, and inflates totals (local active UI; also retained in GitHub)

`new-ui/src/utils/graphAdapter.ts:332` matches only sender/recipient, so multiple transfers reuse the first transfer's amount/hash. Grouping also ignores token identity. A 1 ETH + 2 ETH pair displays 2 ETH. Lines 423–432 default missing/unrecognized exchange names to Binance. Lines 434 onward sum every hop as stolen/recoverable volume, double-counting money moved repeatedly and mixing tokens; fixed ETH/other-asset INR rates are used without provenance. Zero risk becomes 50 at line 371. Keep immutable transaction/event IDs, aggregate by asset, derive incident principal separately, and show unknown values as unknown.

### F17 — ML risk and clustering lack the claimed evidentiary basis (both)

`backend/ml/risk_scorer.py` trains on synthetic distributions every initialization and uses an arbitrary score mapping, without recorded evaluation/calibration. `tracer.py:313–314` supplies the same invented balance 2.5 and age 14 to every unlabelled wallet. `api/routes.py:98,281` passes only addresses to clustering, producing identical default feature vectors. The tracer labels ordinary unknown nodes attacker/mixer/mule from thresholds. Gather measured features, preserve unknowns, evaluate against independent data, and separate anomalies from identity/criminal attribution.

### F18 — Frontend type/build errors and broken copilot calculations (both; build checked)

`App.tsx:603` passes props to a parameterless `CaseListPage`. `studio/CopilotDrawer.tsx:33,82,83` reads nonexistent edge `value`, `to`, and `toAddress` instead of `taintAmount`/`target`, so totals/inflows become zero. It multiplies 0–100 risk scores by 100, allowing e.g. 98 to display as 9800%. The drawer is a local keyword responder, not the backend citation-validated copilot. Fix the contracts and require typechecking in the build/CI; Vite bundling alone does not catch these errors.

The local legacy Next.js frontend also fails its production build at `frontend/components/CytoscapeGraph.tsx:121`: `shadow-blur` is not allowed by the installed Cytoscape style types. Build log: `.audit/legacy-build.txt`. Correct the styles/API compatibility rather than suppressing typechecking. The local modern UI passes its build/typecheck.

### F19 — Deployment is broken in different ways in the two revisions (both; static verification)

Local root and nested Compose reference `frontend/Dockerfile`, which does not exist; the provided file is `docker/Dockerfile.frontend` and expects root-relative COPY inputs. GitHub fixes the file location, but publishes `5173:5173` while package `dev` runs Vite on port 3000. GitHub nested Compose still references removed legacy frontend paths. Align context, Dockerfile, process port, and published port; verify both documented launch paths.

### F20 — PDF claims are not supported by the implementation (both)

`backend/legal/notice_generator.py` prints `SHA256:` followed by a trace-ID fragment, not a computed evidence digest, and claims evidence is archived in NCRP with no such integration. Its wallet table includes only the first eight hops, may omit the terminal exchange, and labels every recognized exchange address with the user-supplied exchange name, irrespective of actual ownership. It derives attribution confidence from anomaly risk. GitHub improves the header with a draft disclaimer, but retains these false evidence statements. Generate from verified destination-specific evidence, compute real hashes, preserve the actual artifact, and remove unsupported certification/agency claims. This is an implementation finding, not legal validation of the cited provisions.

### F21 — Publicly exposed development services and credentials (both)

Compose binds PostgreSQL, Redis, Neo4j browser/Bolt, and backend ports to all interfaces with default database credentials and unauthenticated Redis. Backend uses `--reload`, frontend runs a dev server, and the README calls this production-recommended. Restrict internal services to the private Docker network or loopback, supply managed credentials, and provide a real production deployment profile.

## Reliability, maintainability, and documentation findings

### F22 — Health checks can report success with unavailable storage (both)

`database/db.py` catches engine construction errors, but SQLAlchemy connects lazily; an unavailable PostgreSQL server generally fails later, so the promised SQLite fallback does not work for that outage. `init_db` returns false, startup continues, and `/api/health` always returns OK. Neo4j Compose health uses `|| exit 0`, masking failure. Implement separate liveness/readiness and fail startup/readiness on mandatory dependency errors.

### F23 — Neo4j initialization skips indexes and graph identity is incomplete (both)

`neo4j/client.py` calls `_create_indexes()` while `_connected` is false, so it returns immediately; then sets `_connected=True` without verifying connectivity. The intended relationship index syntax also uses node-form `FOR (t:TRANSFERS_TO)` rather than a relationship pattern. Wallet MERGE keys omit chain; relationship keys omit token/log index and trace context. Multiple token events in one transaction can collapse. Memory edges duplicate indefinitely across repeated traces. Verify connection, use correct indexes and canonical chain/event identity, and bound/deduplicate memory state.

### F24 — Tasks and state are not durable or multi-worker safe (both)

`BackgroundTasks` executes traces inside the API process despite a deployed Celery worker. Progress, WebSocket connection lists, RPC fallback caches, VASP cache, and GitHub findings caches are process-local and unbounded. Restart loses task/progress; different workers cannot share subscriptions. Scoring, clustering, DB queries, and synchronous cache operations run in async request/task paths and can block the event loop. Use durable jobs and state, distributed events, cancellation/time budgets, and bounded caches.

### F25 — WebSocket subscription and reconnection defects (both)

`main.py` global subscribe calls `manager.connect` on an already accepted socket, causing a second `accept`; the exception is silently swallowed. Disconnect removes only the global subscription, not the selected trace. Failed sends are not pruned, and slow clients are awaited serially. Frontend hooks lack reconnect/replay and do not reset state when changing between two nonempty trace IDs. Separate accepting from subscribing, track current subscriptions, remove dead connections, and replay persisted progress.

### F26 — Input budgets and entity classification are insufficient (both)

Wallet validation checks prefix and length but not hexadecimal digits. Hop/node limits have no min/max validation, chain is a free string (non-ETH RPC values route to Polygon), time/block ranges are unchecked, and pagination limits are unbounded. Every wallet label is treated as a VASP boundary, including ATTACKER/DEX/CONTRACT, and zero confidence is replaced with 0.95. Enforce typed bounded request fields and explicit eligible terminal entity classes.

### F27 — Frontend polling and case changes can leave stale results (local; retained legacy path on GitHub)

`new-ui/src/App.tsx:480` creates an interval not cancelled when switching cases, unmounting, or receiving completion over WebSocket. It stops after roughly 31.5 seconds while backend tracing permits 120 seconds plus scoring/persistence. An old request can overwrite a newly selected case; failures are mostly hidden. Use abortable per-trace effects, explicit failed/partial state, and a server-defined deadline. Local API failures also silently replace the requested investigation with an invented fraud case (`:511`). GitHub labels that older fallback simulation, but the active workstation is a separate implementation.

### F28 — Exchange discovery is not the advertised verified OSINT pipeline (both)

`fetch_exchange_addresses` imports `serpapi.GoogleSearch`, but requirements do not include its package. Startup seeding never calls this method. Address format matching does not establish ownership or checksum validation; curated records lack auditable source URLs, dates, and chain IDs. Local USDT contract is incorrectly named WazirX; GitHub corrects that label but retains other unverified records and synthetic-looking curated entries. Audit ownership independently, retain source records, and avoid claimed precision without measurement.

### F29 — Setup instructions, tests, and performance claims overstate coverage (both)

README uses a placeholder clone URL and tells users to run `uvicorn backend.main:app` after changing into `backend`, where the package root is not on the normal import path. `.env` is not loaded by backend code, despite environment-copy instructions. Docs still describe Next.js even when GitHub removed it. `scripts/benchmark.py` checks elapsed time only, not whether target depth was reached; timeout/partial traces can be counted as successful and script failure does not set a failing exit code. Existing tests largely check result shape and synthetic happy paths; GitHub's case-intelligence test explicitly accepts hardcoded results for nonexistent cases. No tracked CI workflow was found. Add reproducible installation, a dependency lock, invariant/integration tests, and measured benchmark artifacts.

### F30 — Evidence identifiers do not uniquely bind actual transfer content (GitHub)

`tracer.py:207–209` constructs edge IDs from short hash/address prefixes without token/log index and hashes only transaction hash plus rounded taint amount. Different transfer events or altered sender/recipient/asset/time can share the same evidence ID. The intelligence rules also use `taint_amount or value`, so a legitimate zero taint becomes full transaction value. Define canonical full event records, hash their serialized content, retain raw provider evidence, and distinguish zero from missing.

## Repair order

1. Disable fabricated live data, fixed case findings/exits, and unsupported evidence certification; make unknown/empty/provider-failure explicit.
2. Establish a canonical persisted case/trace/event schema with chain, token decimals, log index, timestamp, provenance, and terminal status. Connect every view/tool/export to it.
3. Implement backend authentication/authorization and remove production stubs; isolate infrastructure.
4. Correct incident anchoring, ordered per-asset taint accounting, limits, pagination, event deduplication, and failure handling; add invariant tests using known small transaction graphs.
5. Repair UI contracts, evidence verification/export, notice generation, deployment, dependency findings, CI, and benchmark assertions.
6. Validate the repaired system against independently verified cases before making attribution precision, speed, recovery, or evidentiary claims.

Useful artifacts: `.audit/run_backend_checks.py`, `.audit/frontend-probes.ts`, probe/test logs, npm audit JSONs, and the pinned GitHub checkout. The local application source and original Git remotes were left unchanged.
````

## File: CONTINUE_HERE.md
````markdown
# Continue TraceX here — 2026-11-19

## Objective and current state

Make TraceX reduce an investigator's work: accept complaint information, follow supported fund movements automatically, identify sourced exchange/VASP endpoints when evidence permits, and present the result with evidence and unresolved coverage. Do not require an officer to manage provider timeouts, enter event indices, or invent exchange labels.

Workspace: `A:\Trace X`. Branch: `codex/forensic-integrity`. The working tree intentionally contains substantial uncommitted work from earlier passes, including the entire `backend/investigation` service. Nothing has been committed or pushed. Preserve it. The active entrypoints are `backend/main.py` and `new-ui/src/App.tsx`; retained legacy prototype modules are not the active implementation.

## Completed in the latest pass

1. **Background continuation:** a normal 180-second provider slice requeues automatically. `TraceWork` stores run identity, immutable execution request, label snapshot, response count, slice allowance and progress. Evidence is committed as it arrives. Ordinary yields do not consume the worker's crash-recovery allowance.
2. **Reuse instead of refetch:** hash-check all restored evidence; cache successful HTTP/RPC responses for the run. Repeated chain/head/block/historical-decimal queries are reused. Cache keys distinguish public TRON account paths and omit credential-bearing RPC paths/API keys.
3. **Stable scope:** freeze the run cutoff and confirmation policy; cap EVM history to a resolved end block and TRON history to a timestamp. Pin labels for the run. A fresh investigation uses current sources and leaves the previous case unchanged.
4. **Transient recovery:** recognized rate limits, HTTP 429/502/503/504 and request failures schedule bounded retries with 30/60-second waits. Three crash/transient attempts are allowed. Temporary failure responses remain evidence but do not poison successful-response caches. A yielded job gives other eligible jobs a turn.
5. **Preserved partial work:** providers yield decoded transfers incrementally. A later scan failure does not discard all previously decoded transfers. Progress results are explicitly provisional. Cancelled/superseded workers cannot publish evidence or overwrite the case.
6. **Resume and rerun:** the overall slice allowance defaults to 20 (`TRACEX_MAX_WORK_SLICES`, range 1–100). At this cap, one button extends the allowance. A separate fresh-run button copies trusted case details without asking the officer to re-enter them. Permissions and active-case limits apply.
7. **Simple transaction intake:** `POST /api/v1/complaints/from-transaction` requires only reference, chain and transaction hash. It preserves and displays decoded transfers, amounts, time and token contracts. The officer confirms the relevant payment; event-index selection is automatic. Wallet-based intake is retained.
8. **Plain-language outcome:** above the graph, show the status of exchange identification, scope and next action. Explicitly disclose when the run has no reviewed exchange addresses for its chain. Show response count, transfer count, slice and retry time.
9. **Replay/finalization:** replay uses evidence across all slices of the run and the fixed confirmation policy. In-progress results cannot be exported/replayed, turned into finalized reports/notices, approved, or used as monitoring baselines. Operational result metrics exclude active provisional results.

Tracing/application version: **3.1**. Old v3.0 cases remain preserved; exact replay of those requires their original software. Use the fresh-run button for current analysis. Do not silently relabel or overwrite historical results.

## Architecture detail that matters

This checkpoint is **response-based**: each slice reconstructs the chronological heap and tracked-fund lots from saved responses, then fetches missing responses. It is not yet a serialized traversal frontier. This is deliberately conservative: consuming later events while an earlier address scan is unfinished can corrupt attribution. A future frontier implementation must preserve scan cursors, pending events, lot depths/paths, consumed identities, labels, policy and evidence bindings atomically.

The engine still follows one asset and uses tracked-funds-first upper bounds. Hop/node/page/event caps still apply. Neither a graph edge nor an exchange-address label identifies a person, proves guilt, or establishes a current balance. No LLM is used in the active application.

## Important files

- `backend/investigation/providers.py`: HTTP evidence, memoization, transient errors, incremental event yields, cutoff filters.
- `backend/investigation/worker.py`: leases, response restoration, fixed execution scope, progress, automatic scheduling/retries.
- `backend/investigation/store.py`: additive `investigation_trace_work` table. Startup creates it; no existing cases are reset.
- `backend/investigation/engine.py`: chronological allocation, provisional snapshots, exception propagation.
- `backend/investigation/replay.py`: offline reconstruction using all run slices; successful retry response selection.
- `backend/investigation/api.py`: progress projection, resume/rerun permissions, replay and notice guards.
- `backend/investigation/workflow.py`: transaction lookup, confirmation, reports, workflow guards and metrics.
- `new-ui/src/InvestigationApp.tsx`, `WorkflowPanels.tsx`: progress, simple intake, outcome and continuation buttons.
- `backend/investigation/tests/test_checkpoints.py`: scheduling, interruption, tampering, replay, retry, cancellation, fresh-run permissions and fairness tests.
- `README.md`, `IMPLEMENTATION_STATUS.md`: current behavior and earlier scope.

## Verification

**Final verification: 44 tests passed; TypeScript/Vite production build passed; Python compilation passed; tracked-file `git diff --check` passed.** One upstream Starlette/httpx deprecation warning remains. The test run completed in 26.24 seconds on this host; that duration is not a live tracing performance measurement. Tests use temporary isolated SQLite databases and controlled provider fixtures. No live-case speed or exchange-attribution accuracy improvement has been measured in this pass. No original local case was overwritten or automatically rerun. No Docker runtime or new visual browser acceptance test was performed.

Commands from the workspace root:

```powershell
.audit/implementation-venv/Scripts/python.exe -m pytest -q
```

From `A:\Trace X\new-ui`:

```powershell
npm run build
```

The clean audit environment is Python 3.11. Windows TestClient/socket tests may require approved unsandboxed execution; they use isolated databases. One existing Starlette/httpx deprecation warning is expected. Never print private `.env` values.

## Next acceptance check after restarting the services

Restart the API, worker and frontend to load the changes. Existing startup commands remain valid. The additive checkpoint table is initialized at startup.

1. Open the existing `COMPLAINT-TEST-002` case and choose **Run a fresh investigation with these details**, or use the new transaction intake with `0x847b8403e8a4816a4de1e63db321705cdb6f998fb01ab58f653b863fda988647`.
2. Confirm the relevant **15,000 cmETH** payment. The known screenshot used contract `0xe6829d9a7ee3040e1276fa75293bde931859e8fa`; do not infer a symbol/contract match without receipt evidence.
3. Check that progress updates, completed provider responses are retained, time-slice boundaries requeue, and provider errors are differentiated from resource caps.
4. Compare the known initial path: `0x1db92e2eebc8e0c075a02bea49a2935bcd2dfcf4` → `0x47666fab8bd0ac7003bce3f5c3585383f09486e2` → `0x1542368a03ad1f03d96d51b414f4738961cf4443` → `0x12be34be067ebd201f6eaf78a861d90b2a66b113`. The prior screenshot showed 15,000, then 1 and 14,999 units. This is a comparison target, not a newly verified complete case or established VASP endpoint.
5. Export and replay the new finished run. Confirm exact replay, no invented exchange names, and preservation of the old case.
6. Record elapsed time, provider-call counts, unresolved branches and operator actions against the prior baseline. Do not equate fewer requests in controlled tests with demonstrated investigator time savings.

## Remaining work, in priority order

### P0 — dependable investigative answer

- **Real attribution source:** obtain/curate independently reviewed chain-specific exchange/VASP address evidence, jurisdiction and verified contacts. Build a reviewed import/update path, expiry/revocation controls and conflict handling. The registry infrastructure exists, but a dependable comprehensive dataset does not. Do not promote legacy fabricated labels, infer an exchange from wallet activity, or claim KYC from public chain data.
- **Live acceptance and benchmarks:** run the above test and independently established positive/negative VASP cases. Measure precision, false attributions, unresolved coverage, reproducibility, provider requests and officer time. Keep controlled fixtures distinct from independently verified cases.
- **True traversal checkpoints/indexing:** persist scan/page/receipt cursors and the causal frontier instead of rebuilding the entire ledger. Add scalable indexing and shared immutable chain data with strict case/mode/source provenance. Test interruptions at every scan boundary and converging branches before deploying.
- **Provider resilience:** add provider-specific RPC error classification, Retry-After support, supported failover, quota/backpressure observability and explicit plan/coverage diagnosis. Current retries are bounded and use fixed waits. A missing key/archive plan is not solved by waiting longer.
- **Live progress usability:** browser acceptance of the new forms, mobile/long-address layouts, progress and resume buttons. Put precise stopped-branch locations and concrete admin actions beside unresolved outcomes.

### P1 — reduce remaining manual tracing work

- **Supported protocol discovery:** automatically detect registered swaps/bridges, fetch matching destination proof where supported, and offer evidence-backed continuation without requiring receipt IDs. Current direct v2 swap/CCTP v1 proof routes exist, but discovery is manual and coverage deliberately narrow.
- **Cross-chain accounting:** a deduplicated parent/child asset ledger with conversion provenance, fees and overlap controls. Never sum parent and child principals as separate losses.
- **Incremental monitoring:** resume from validated chain cursors and handle reorganizations/changed receipts. Current monitoring creates separate evidence snapshots by re-running the trace; it is not a chain-index subscription.
- **Wallet-only intake:** chain-aware token selection and better candidate ranking using evidence and complaint fields; keep confirmation for ambiguity. Known-transaction intake is now simpler, but wallet-only users still need asset information.
- **Investigator workflow:** readable evidence details instead of raw JSON, concise supervisor brief, evidence-linked follow-up packages, contact verification state, assignment/review usability and alert prioritization without unsupported fraud scores.

### P2 — external dependencies and production readiness

- Approved NCRP/SAHYOG integration schemas, credentials and access; the generic intake API is not an integration.
- Legally reviewed report/certificate templates, independently protected/signed manifests, stronger custody controls and binary attachments.
- Production auth/SSO/MFA, role/access validation, TLS, backup/restore drills, retention, load/penetration testing and actual Docker runtime verification. Development bypass must remain loopback-only and explicitly disabled for deployment.
- Broader BSC/TRON/DeFi acceptance and adversarial-token tests; current adapters are not a claim of complete ecosystem coverage.
- Fraud/risk models only after independently labelled evaluation; keep transfer observations separate from criminality inferences.

## Resume instructions for the next coding pass

Read this file and any applicable AGENTS.md, inspect the working tree without resetting it, and keep all existing case/evidence data. Start with the highest-priority independent work above. Do not claim external data, legal review or approvals have been obtained. Do not commit/push without a request. Keep the user informed of verified changes and remaining limits.
````

## File: IMPLEMENTATION_STATUS.md
````markdown
# Implementation status — 2026-11-17

## Baseline and scope

Fetched and fast-forwarded the checkout from `9de72c3` to the requested GitHub branch `integration/phase-0-baseline` at `11b84f3e5bae4c14e89a73b9016a4584bbea63be`. Work is uncommitted on `codex/forensic-integrity`; nothing was pushed. The audit is in `AUDIT_REPORT.md`.

This is a replacement of the active prototype execution path, not a claim that every retained legacy module is repaired. The active UI is now a simpler authenticated investigation workspace with an SVG graph; the former 3D workstation is no longer mounted.

## Request coverage

| Requested work | Implemented | Remaining limit or validation |
|---|---|---|
| Remove fabricated live data | New service never falls back to simulation; no invented balances, KYC or fraud score | Retained historical source must not be used as an alternate service |
| Demo/investigation separation | Explicit persisted mode, evidence, graph, summary and exports; separate cases, no shared live/demo cache | Only one explicit ETH fixture |
| Accounting and incident anchor | Integer quantities, exact event IDs, zero values, single-asset causal trace, conserved tracked lots | Upper-bound attribution, not complete clean-fund FIFO, gas/internal/swap accounting |
| Bounds and completeness | Hop/node/page/event/time limits, receipt success, confirmation checks, partial reasons | Provider availability and coverage need live acceptance testing; TRON same-block movements excluded |
| Exchange labels | Empty reviewed registry with source, jurisdiction, contact, date and review basis; legacy quarantine script and actual DB cleanup | No independently verified comprehensive off-ramp registry; no automatic KYC identity |
| Authentication and permissions | Password hashing, expiring server sessions, CSRF/origins, API and WebSocket permissions, login throttling | External penetration/load testing and organizational SSO/MFA not implemented |
| Unified case data | Persisted results drive graph, findings, summary, notices and evidence | Historical workstation replaced, not integrated |
| Operational blockers | TypeScript build fixed; pinned/audited dependencies; separate durable worker; heartbeat readiness; static frontend Docker build | Docker runtime unavailable on this host; actual container build/start remains unverified |
| Original evidence | Provider response bytes/JSON, query provenance, receipt/block details, capture time; external UTF-8 attachments | Not binary file ingestion; provider trust is not independently established |
| Investigative steps | Operator/input/filter/version/label/annotation/export audit records | Hashes are not signatures or an immutable custody ledger |
| Integrity | Actual file bytes hashed; server-retained manifest, changed/missing files rejected; stored evidence checked before export/replay/bridge proof | Trust depends on database protection; independent signed/WORM anchoring not implemented |
| Reproducibility | Offline replay from preserved attempt records and label snapshot | New live data is not substituted for missing records; replay may correctly report insufficient evidence |
| Observations/inference | Transfer observations, pattern inferences, distinct reviewed exchange identity annotations | Human review cannot itself establish authenticity of a forged submission |
| Reports/notices | Evidence JSON bundle and unsigned exchange-specific draft; no fake stamps/hashes | No legally reviewed PDF/certificate template; qualified BSA Section 63 review remains outstanding |
| BSC/TRON | Dedicated adapters and controlled decoding/pagination tests | Live mainnet acceptance and adversarial token behavior need external validation |
| Bridge tracing | Exact preserved CCTP v1 message comparison and unresolved boundaries | Not full cross-chain tracing: no destination discovery, automatic continuation, v2 or other protocols |
| Address relationships | Fan-in/out, incident-scoped shared funding, repeated counterparties and temporal proximity with evidence and uncertainty | Broader historical gas-funder clustering and cross-case graph analysis not implemented |
| Private operation | Self-host deployment, cookie auth, audit records, default holds, previewed admin purge, provider disclosure | TLS infrastructure, backup retention/encryption and provider agreements are operator responsibilities |
| Controlled validation | Regression fixtures for accounting, providers, protocol proof, authorization and evidence | No independently verified real transaction dataset or anonymized investigator cases supplied; no real-case readiness claim |

## Actual local database cleanup

`cryptofraud.db` was backed up using SQLite backup to `cryptofraud.db.20261117T145509575979Z.backup`. All legacy labels were archived in `legacy_label_quarantine`; 530 generated/fabricated entries were removed and the remaining 19 marked unverified. No historical label was promoted into the new reviewed registry. The backup remains local and ignored by Git. The canonical new tables preserve old case records separately rather than silently interpreting old demo results as evidence.

## Verification evidence

- Fresh Python 3.11 environment installed solely from the hashed test lock: 18 tests passed. One upstream Starlette/httpx deprecation warning remains.
- Frontend `npm run build` (TypeScript plus Vite): passed.
- Python locked-runtime advisory check: no known vulnerabilities reported, including the explicit Keccak backend.
- Frontend dependency audit: no known vulnerabilities reported during dependency remediation.
- Tests use controlled synthetic fixtures, not sensitive real case records. Docker execution and visual browser acceptance are not claimed.

## External review references

- [Official BSA text](https://www.indiacode.nic.in/indiacode/bitstream/123456789/20063/1/aa202347.pdf): qualified counsel must review Section 63 and the certificate schedule for the actual electronic records and workflow. No software label establishes admissibility.
- [Etherscan V2 token transfer API](https://docs.etherscan.io/api-reference/endpoint/tokentx)
- [TRON confirmed token-history API](https://developers.tron.network/reference/get-trc20-transaction-info-by-account-address)
- [Circle CCTP deployments](https://developers.circle.com/cctp/references/contract-addresses) and [v1 MessageTransmitter source](https://github.com/circlefin/evm-cctp-contracts/blob/master/src/MessageTransmitter.sol)



## 2026-11-18 implementation update

Added complaint wallet/time/asset/amount intake with preserved candidate selection, reviewed label version history and revocation, VASP amounts/causal paths/recommendations, durable periodic in-app monitoring, case assignment and supervisor review, printable HTML reports, operational metrics and a ground-truth evaluation CLI.

Movement support now includes opt-in Geth callTracer internal EVM native transfers, strict registered direct Uniswap v2 swap continuations and CCTP v1 burn/mint-proven continuations. These are deliberately restricted adapters, not general DeFi/bridge coverage. The registry must be independently reviewed by an operator. Destination case selection remains manual; token transformations and separate continuation cases do not form a universal cross-chain loss ledger.

NCRP/SAHYOG remain unconnected: only a generic authorised intake API is implemented. Approval, credentials and schemas were not supplied. No independently verified live-case benchmark dataset was supplied, so accuracy, time savings and recovery improvements remain unproven. The evaluation tooling measures supplied results and explicitly distinguishes controlled fixtures from declared independent data.

The earlier feature table describes the prior baseline; the README update above supersedes it for the newly added scope. Existing data is retained: new tables are created on backend/worker startup; no existing case or evidence is reset. Older results require a new run to gain causal paths.

Verification for the 2026-11-18 update: 32 automated tests passed (one upstream Starlette/httpx deprecation warning); TypeScript/Vite production build passed; a separate preview database and loopback servers were used to confirm automatic development access and render the complaint intake workspace in the browser. Preview servers were stopped afterward. This was a UI smoke check, not a live-chain or approved-integration acceptance test. Original case data was not replaced.

The tracing version is now `tracex-investigation-3.0`. Historical v2 results are retained; exact offline replay requires the original tracing version. New v3 cases can be replayed with v3. Run new cases to obtain allocation paths and the new result structure.


## 2026-11-19 continuation update — tracing v3.1

Implemented background response checkpoints, fixed run cutoff/confirmation policy/label snapshot, automatic time-slice continuation, bounded transient-provider retries, fairer worker scheduling, preserved provisional results and progress, single-click resume and fresh reruns, transaction-hash-only intake, and an answer-first result summary with an explicit empty-registry warning. Offline replay spans all slices and distinguishes TRON account paths. Finalization guards prevent in-progress results being used for reports, notices, monitoring baselines or approvals.

The checkpoint preserves provider responses and rebuilds the chronological ledger, rather than serializing the complete heap/lot/page frontier. This avoids refetching successful requests but still incurs CPU/database work when rebuilding long traces. Incremental chain indexing, automatic protocol discovery, incremental monitoring and a comprehensive sourced VASP registry remain open. No original local case was replaced or automatically re-investigated in this pass.

See CONTINUE_HERE.md for final verification, implementation notes, current limitations and the next acceptance scenario. No commit or push was performed.

Final verification for this continuation: **44 tests passed**, TypeScript/Vite production build passed, Python compilation passed, and tracked-file whitespace checks passed. One upstream Starlette/httpx deprecation warning remains. Tests include interrupted continuation, hash tampering, cross-slice offline replay, confirmation-policy stability, bounded provider retry, cancellation, permissioned fresh reruns and fair scheduling. No new live-chain or browser-visual acceptance result is claimed.
````

## File: pytest.ini
````ini
[pytest]
testpaths = backend/investigation/tests
addopts = -ra
````

## File: requirements.txt
````
# This file was autogenerated by uv via the following command:
#    uv pip compile backend/requirements.in --universal --python-version 3.11 --generate-hashes -o backend/requirements.txt
annotated-doc==0.0.6 \
    --hash=sha256:361ca0950cc7082f53fa69e9328409f40a62c61e57e0a47e1825a08078a58a53 \
    --hash=sha256:7969bb69912085b2285849c0dcac0b4b374fd180c13cf10a87f284ffcf347bbf
    # via fastapi
annotated-types==0.8.0 \
    --hash=sha256:13b2beaad985e05e2d6407ee4c4f35590b11f8d693a258a561055cac8f64cab7 \
    --hash=sha256:f072f4d804ea359e4eaf198b1af7a8b0943881a87f31bb764f8bf219bb9419e0
    # via pydantic
anyio==4.16.0 \
    --hash=sha256:59bb03251907983d1603d27c3087ddb1e93299ea2163adcdba37899a4fb12ffb \
    --hash=sha256:c66ae634e0b8228396b801741beb3294326d4b6102f7bba4041c0dfb58c29026
    # via
    #   fastapi
    #   starlette
    #   watchfiles
certifi==2026.10.23 \
    --hash=sha256:a9895e6e2758b371e0545e321a3a8fd1fcfd9829ada8824a936dfb16aaaf36cd \
    --hash=sha256:e9b54de76e530bb6cf0ccd036787103acb58fd42ba930ea8bf948ddbaa2f61d1
    # via requests
charset-normalizer==3.5.2 \
    --hash=sha256:01077390b03f7988f11d700a2194e69b119741a86b1a638b1db88891e3eced8e \
    --hash=sha256:01b0c0d2262a9e28e8484a278c7e1b5d650e3ac8cf2683d2967e25899f208bdf \
    --hash=sha256:04851f73ae72b8413dddadb16a49dfee95263553741fd42d546f7d66907e6be5 \
    --hash=sha256:0521c5665880b33d603717defa76c094048900010897909952397feb3039da56 \
    --hash=sha256:0774bf9bf620249fee3e0b8b9fd3065de213be30f3aa94ce2494b3b638949e26 \
    --hash=sha256:0891b9d3903c5571c03771ca669a4b0ec5618ca722a5c957d3d29cd4e5062848 \
    --hash=sha256:0c951d5e6dd9c2ff60609476752bee49da4206adde960ebc247766937f72e718 \
    --hash=sha256:0fed1d06615f022ee3b13caf5e8b180cfea32bb2c5aded8a9d44277afc040f93 \
    --hash=sha256:114e4d0c92d618409ed82a99e22b5c5e768fe995f2973f78265f4524f49d4640 \
    --hash=sha256:11912e4bb14baae7c5d8791aa55ba0a3a03ec6729073307b0f57270abaa713d3 \
    --hash=sha256:11a4d68a6ecda3292cb1e50239e111543ba5d709bb62a6b4ea1afcfa729d8875 \
    --hash=sha256:124fbf1a8ff966d87ae05bb8bd45a71f966055ed8bba320d0c7cf450bc5f4d0e \
    --hash=sha256:1461ac396c4fdb983a675f20aa555624f0ee18ac83d832b9244ffff3d8055275 \
    --hash=sha256:1503bccbeb36d5527790c3930327704c39af22de3112f1b1666a9f3ce15ee204 \
    --hash=sha256:15bb4005af6320d259dc7593ca84a38d7fe06a421dbcf7b910ae23979101e787 \
    --hash=sha256:15c44f7edfd477b06f517a5cc317fc1707edb9de2c865f43d4b6513907473234 \
    --hash=sha256:16fa0eccf81304b79c5cd87f9271c3b85dd9dd99245e4422ae9c0dd45e0f99d3 \
    --hash=sha256:183b88127acdb4fabe59d951ab424faf1af7b63cdbb5f776186c1ea2ffcaed98 \
    --hash=sha256:195c26fb65950f8fce54e26349852b7bdd7c5f120aeefbcc440b8a20faaed4a3 \
    --hash=sha256:1afb975bd5d68d5ce9f6b6d44fdf2f7e34b895a35e95708a7a91b20a3b51d187 \
    --hash=sha256:1b4cbc7c3491ccb4aa17fcd8165649d01cf39f76de1696da8631b5f71b85401d \
    --hash=sha256:1bc0baf5ef96b6ede57d47f4b8fe4d9d84019c3bfcbeb20a41edc6a6ee341f1f \
    --hash=sha256:1c50fe28bbc2ced33386f298650d91218076c05420e6cbd790b913adc41659e7 \
    --hash=sha256:1db38f4c5496827c1a501846d64d14c3b80c7e6714e406cd7dc36a9899fa1011 \
    --hash=sha256:211d5a3eb6af8f513b8d4ca19a8c1b7accab1b5f0d3175f9826b03c1a920dc1f \
    --hash=sha256:23851fb4e1b85ed3f6c2a27b777cdfe2e19fb5b38429a8faf38c7542b7665869 \
    --hash=sha256:254eb48b9fa5ee9898a3c445825a1f340fe53712a098904b39b0bddba8ea3cb1 \
    --hash=sha256:2625388c6c754520c37abaf3b41eb34d1cc4a373f457898f08606c8e362b891d \
    --hash=sha256:281cb91036248400f4cc957495cccd44c275c2e0c5854f7e45ac5cf7dc193847 \
    --hash=sha256:28a15fdad492a99b6eccfaaed66ef3f74050680545ea61ec8b2f4c538f1f1320 \
    --hash=sha256:28b4f0d66fb834ff90f28209ac7bce77868c45d8c93e26f906709d9b7c2e1af9 \
    --hash=sha256:2a925889534b3748302dae5dead07cc13480de1dac3aea80a941b729b471ef93 \
    --hash=sha256:2b7b3bbfb4fe8ef40600792d762fbaa9057559f9d3fad209525b7a22b99e91fd \
    --hash=sha256:2c9ad19a6cfcd5ea5c0d41161d22f9df1dcc277e9bef2751391334546a314c00 \
    --hash=sha256:2cc961b171b3f3440f410489ab3573e86aea8736134ebbb40ea1338b7f0831bc \
    --hash=sha256:2ce45c6627b22c47e390bc91a41c3d13032192e699fa0bea96e9671b373d69b0 \
    --hash=sha256:2e06a3a98f916dd41d27f3105e02e7a40181c98c94b9158733d03a6f80506c09 \
    --hash=sha256:304d5463e65a35d7bb0850550e0780395395f6fcf452f04db7d5ca7cecc425ac \
    --hash=sha256:304d8e4d493af723536393eee0c689eb7813f4a474c8b479dee63f1fdd98f621 \
    --hash=sha256:30fcd120b732aa79317f08dee04d7de0847822e4cf7ee0e9f445bb958832252c \
    --hash=sha256:31f3930700408d211f13378ccbe1c40845d8da54bd0681fac3a9b5aae81c7aa8 \
    --hash=sha256:34276fd796040bf0993ab33a369aa572e6979c7aab225a88893667ad8eac8f7a \
    --hash=sha256:355ad8011081dec5412240c087a9a0c9d4d5039f3ed11a3f13e18c2b29b56c51 \
    --hash=sha256:38a873987f3be698494da8b2e3085e29da02da7b633dce73e79c699a113d7bf0 \
    --hash=sha256:39de2a259fc954455c57274dc94c79d5842774e1247a016aff30bc0efed0f4ef \
    --hash=sha256:3d14b50de6bf4d0edf857a9386836846f982b8f524e188e2e68b96d702bcf4aa \
    --hash=sha256:3d21b8b13c7592db2ac5e544a6d83187b995257472b0c9e8351b6d507ae37ed6 \
    --hash=sha256:3d31298449090ab8d47b7b1b2a555ff73cac7ed438a08b7ac160980c7ebed649 \
    --hash=sha256:3ddacd27458c45bdacd6bd6db644bfb730efbf9e830310186e3045c9c5be8fb2 \
    --hash=sha256:3df041de8887954562c9b261cba85ca0e9ded74048daf125f45edcfaa4832229 \
    --hash=sha256:40ab6bffa02ae10a0581e6c198be7d2d8ca5c2a0c64e4ed3465d766df457573e \
    --hash=sha256:4275811936e2f06feff5e598fb42a1b7ae852da8e39605211892b56b81a34efd \
    --hash=sha256:443eae2bf318abeaf6f15d785138f71fd6de770e99a92158b8b814265e079115 \
    --hash=sha256:447441e76ec720b15e64418d32e092297340387053047c7c694f579efb0ee1d9 \
    --hash=sha256:4495c5002a7b28557e7e222e77e0b661183e432b7d6d2e788101e3f240e05b8c \
    --hash=sha256:44bd4fbb29dfbeba60e7d2bd000c59e4b21ddb3cc53912b14048d37092706d7c \
    --hash=sha256:4685902cf26edf013ed7a3da0f426ebba7a00ebb9541386d835afbf002c11cab \
    --hash=sha256:498dc3188ca05a68231ac3fdbfc7f57eb67e1343c30e0fea17f8218c1599b253 \
    --hash=sha256:4c2b5031f63e331e3839b40aed2dd6f191e9c07edbde303e7876846ea1946995 \
    --hash=sha256:4d48f2d08b9de5864e2c8744d4461b862fb149a18274abc8b698c45975573438 \
    --hash=sha256:4f87960d57feabfb618e4e0af6e7371645fa26a277860739d6e5d6e0012c92f0 \
    --hash=sha256:50e3adfb96fc189eb27b1cf62d3b598b89b4bb0420d93a3d3e42e137409011be \
    --hash=sha256:51cf45226a9b588d0d2b4880c62d686934b63ab0bd79ca23ab0e9762eb27441b \
    --hash=sha256:52aa6992700996af31f375de0c6bacd402b0097fe40b53c426b9f51a90ebabc7 \
    --hash=sha256:55ea99acb17b9325618de155a0cd6a2e8f5d10be008113e1d433bbb58db543b2 \
    --hash=sha256:56bc200a365efb37383b7852e4cc5898d3b2da5987289b543956cf8cad71018a \
    --hash=sha256:588461c2e8384d309bd63e5826019b6977bc66d629b99ac8737bb795d7b2cb5a \
    --hash=sha256:58ca3755ee7ff7f59b57789ec9833c9de9ea275405cdd240eda1f193112e398a \
    --hash=sha256:58f361dcbab699cf8f42db3f47c8e7fd1036f138c23a5d08de9fde5f425a730c \
    --hash=sha256:598a11a2c7ebaa5334bf698bf29568c9c390abac6a154d8170fedecd1cea38c5 \
    --hash=sha256:59f63901b0031c3136cf64704dcb21de0bbae62ce2c9529bc39d27665463de37 \
    --hash=sha256:5cde776b7cc66e4f6c99612cea4aa7269aa65863f7a15841b2c264f103822f4e \
    --hash=sha256:5e2b6b57e9733d39f0c9fd3185efa6b8e29652c4cd8fe94180272cf6ed9a78c4 \
    --hash=sha256:5fb29fb8cd1a46c27a1bf9613ad5ec2599310d46b4025d9556404a6b6a292800 \
    --hash=sha256:6045373d5a89a5ec71afde535db987ca28e76dfa276c2d4c818265b375d4b055 \
    --hash=sha256:619799369eeef6366ed3e8755a5670f4f2f0fb6b30a0fd7264dc0fdc2357058e \
    --hash=sha256:62588a277bfb59def052abd940703fa35107152bf479781a878617d60faf8fb5 \
    --hash=sha256:62603db9a7caa0802eaa28c1c46fecd7b3a263a774069c24c3c28c302448721c \
    --hash=sha256:65cd72beeeca9d3aaea1201e5923859f308f952f9c71de93f06063c79f0f7a3b \
    --hash=sha256:68eb192d85ab8e5f6ec69c2bc6ac0179fbf04a5ac1569d12fbef74883fe102d0 \
    --hash=sha256:6bd128f206a7752ae1f2ab6c61bf8a24ba28913a10df8b14c2637b973ff97a80 \
    --hash=sha256:6be488a102b8cf28d0391d8c4ba7748938ae28b78ad901f8585520fca33ead1a \
    --hash=sha256:7218e8f32b0956cfcd048fd42d9d5779809745ca1d86113ca56f66e7ae1549c4 \
    --hash=sha256:7441d755b7ab94f8d4eb3e43ec05482d760842fd263d003a99102d742cd835e2 \
    --hash=sha256:749e97e1b32313717a565abbe321bc2190bc8b35f1a67e4cdbc7c56c8d8ffe58 \
    --hash=sha256:75a3ceed0724d625d64b86ca20aba182e4df462e04c2414fc941c0f523f06aac \
    --hash=sha256:780fbe7cab297b81dad9fb8dc5eb003c0468ffb0d9e5f65068c53a34661a96bc \
    --hash=sha256:78456a747de8dc58360ffa581f30a002baf5aa28cb262536545e91f113ed7639 \
    --hash=sha256:7967d08cf06dee78443b874f98c98036f624f3a4e73e11f9f64f5be4d25393cf \
    --hash=sha256:7a881931aa470808df94a8c380eed2bbbc76cd9dc622310f99665658c821eb6d \
    --hash=sha256:7dcd882da75ef9adf94903b1e3b9419e8aa8fb4c7396822b834b9ef7fb96954f \
    --hash=sha256:7e841fb9010836c992c9f12fcbd43a831de93a5f726fc1ccd8ca1d0268c5014c \
    --hash=sha256:7fdde2c9fd9e3eca40631e024664cf2584272cc8f96308cbe5fdfc930f51d8bc \
    --hash=sha256:8024d00c3faf3fc0c16e07a69f4405e8eac7cc0ab15f65fe6cf43827c4cf72b4 \
    --hash=sha256:80d02b6f04e92601a081dd97b23d3128033098bff5d35d392ddcc0476ea11253 \
    --hash=sha256:838dcc90063569a0448120554591a1d6c4a4ffe11babf048908793154ab86ade \
    --hash=sha256:849df64e889b2e17230d58410a03dba311a65b163508fd33679b2b737d4b7858 \
    --hash=sha256:87475fabc8d9996fd9c27debb395e642e8c838d78a00b6e932227a0e06b81e26 \
    --hash=sha256:87e50a3e7cb90af586b6c5faf23e302a970415ac73bd7bd90a515a04b427ef96 \
    --hash=sha256:89b53f3cda69831909888e0494f4fa0bcd3537e3e138dabeb620bd6ad946bae8 \
    --hash=sha256:8a893cc101149f80a653f82062ebc95b34525a2614382e1da5458fe7c6997249 \
    --hash=sha256:8b2bfab86aa71ae13aa41a6a26aab338e0db2b8bc75434b05aea89e011ff35a4 \
    --hash=sha256:8d86d6fc60743dc916eb79e2eb1ec4818e21e427731543af40a3021851174a13 \
    --hash=sha256:915563965d418f986e7e145accc592eae9e1a1be3566ff98a05d7a9ec42a76e1 \
    --hash=sha256:92888bb3187c5ba50500b00b3b310c9f2c651709d28036077680cb5255450a03 \
    --hash=sha256:93223adc95033dd47133a46ccfc316a0139176fd79085762e27202ec56018f03 \
    --hash=sha256:9373ad13ef0d2c0fb761e04e55bfdee5a08b52cef2c882c8fbe9935b1517152e \
    --hash=sha256:9409a8bf35cf78353942504b24a57de3d75b708997a1e4bd8db71ac8633ce364 \
    --hash=sha256:9b7f416ff0978e2f2249330527f0ad6fa02f4932e6199692d3b52da2048c19e4 \
    --hash=sha256:9bde855991b7e362c146535e3136a50bfaffc0487d38b33ca7e5edefc6e23849 \
    --hash=sha256:9cae88599c7219005d879f98e5ed53341e9a122af585e1091200358a3003d2a0 \
    --hash=sha256:9cf9b1a857e25c4baceeb3624e92a56df3668f398c4acba74e174d81fb4d1d3a \
    --hash=sha256:9f56f72050826f63dcee7a7f55b0a77168cb3bfc553fd405e7f8f9ece75a4036 \
    --hash=sha256:a090bb2c68df85450502e3e20d665e3a5af9c65a84d6508ed477badd49166fd3 \
    --hash=sha256:a192e2c40070d92c3ccf777e3a5c4ff515573cd2bb7ed0c537fdadbbec5bbf21 \
    --hash=sha256:a19a731138fc27d5682277d3b9df22855cea1239bce7fcec5f78f42ef2d1f3c3 \
    --hash=sha256:a66c3bc5ab1f0ff2164fc9965ddd611ff0802173f4b9d24554c563f6ab7e1d6e \
    --hash=sha256:a815775b6c38d4e0ff7bcffbeba67feded90202bb6a226b8dd35f1c855217413 \
    --hash=sha256:a89012d6d5476ee112d20d998570ed58df2260a852afb1758809cd6900411d21 \
    --hash=sha256:ae4f5fea5b8b8ccff88238cc8569303e5ee95efae67fa62922a311397a71f346 \
    --hash=sha256:b6856554c4f44d79fc2307d5768854310a8f0096e501c75637542c82292b0429 \
    --hash=sha256:b6b751274acb69d77b3323d6b7dbaa3c7fdfc1eb829b7eb61d262f32e1af9685 \
    --hash=sha256:b736353c0a625bbd5fcec108576e2385db3496f4f771f785ff32e108d3c3bc45 \
    --hash=sha256:b7fd005a73d9e657273b7a10dc71a9e03c8fb9ee6999798d6918ce095b81ac7f \
    --hash=sha256:b91363207bd9dc966a691e959bb47f64b30f7ac4b072be9968b366982f7db77c \
    --hash=sha256:ba0b1d2620edf869789c3879223f52bf2afc5d31b3cb47cc57b3a12c05e2aa9d \
    --hash=sha256:bbbfc8e28816f19d7c0f1816664980c0a9875d01b27cdf8eedddb639d9e108ad \
    --hash=sha256:bd16aabe4a02a297c23417aa17ac6299dbd8c49f673bcd645b4929b11f5a4400 \
    --hash=sha256:c0afc6800ba57ccc350374c5bd6150419915d95ce93cdbab2d783d75eaf30ecb \
    --hash=sha256:c6708715abcf3c73b99508253e961a9967f02fe536532834149574eda6de0d1c \
    --hash=sha256:c7c9ab723cde841fefb34efbad91e87f00a674b1fe1cd0784fde742bf2c154dc \
    --hash=sha256:c8f3d67aeaf55f017982b73683f0e7342ba2f6635a78f69ce89ebb26aa411e5c \
    --hash=sha256:c9790464842f85f437dbbb54417eda1e0e6bfc52dd8d22d6fd1c994b73b2dc74 \
    --hash=sha256:ca403d7e4798f525fdfc78e258820419cbbd0f0ecbab9de7840e3c017cf6b8cf \
    --hash=sha256:d008d90a7f2471519aef0c90dfbe73b3e6e4d5e66ac48e19154c17e89e98b604 \
    --hash=sha256:d19fbd981a488e22cd04883659ca6b08f50b5974f9fd7c95655ef6a043e5893f \
    --hash=sha256:d1befeed746d247c81127bb14de9dc3d30edb6e5976d34f83f86ed262b1d9105 \
    --hash=sha256:d2374b62878abb00cd8309b32af6c0b715cd02dec0ca74ef12e5069bdc64144a \
    --hash=sha256:d376bbd28b3a8999db1a103b3b388aee6f1ddeb3e51bc2172993efdcd86e064d \
    --hash=sha256:d4a7319f304a774bed22115bc891618e45f85065ab44ea6acd07d274e750519a \
    --hash=sha256:d6734d2ef8a50fbf8445c139477da401f50d62a0606bf00e20ec6d87773fefb1 \
    --hash=sha256:d760fe2a4d7c3b226cb9026d6a842868d52a7901bd98420e1baf14e80da85cf5 \
    --hash=sha256:d913de495d90407cd859d263bee2e5d1a4ed3eb6573c04e70d9ec619a7cbed7f \
    --hash=sha256:db19d07e2e0129e974a0e65d0064fc222a446cd5122c2fd4184d2af9fc734a9e \
    --hash=sha256:dca9ab98072a5a54ebacebdc45f53e645336b320c667410b061be1ca588ae709 \
    --hash=sha256:ddc7dacc8ece3a182e7f15cb862d1fd616b46d076cb1ae9dd232b2c38b655874 \
    --hash=sha256:ddf19c062bea7a0cc80f519243d2c01dd091be0cf952a0750d4ad576709559f5 \
    --hash=sha256:def79fa35ef0cef8d2accec024f4fdc7ead3012ff02f5215c783f39f03ef8cfc \
    --hash=sha256:df29a0a7107f7011e77f4eebdddec4c7331e24d787a0b21a46d63bdf7445da95 \
    --hash=sha256:e09a3942ecbdee5cce73ea9d42da82b81b72ac1bf031ce069b93b5adf4eac8cd \
    --hash=sha256:e242bb1c5e76e97dfa9e7f209a71e93a01d7f19ffdd5cfbb2e2d55b4f08f8ab0 \
    --hash=sha256:e243bd13217235fc7290c621941c3f5cc8b66e4872495be821d7436ba2fb838d \
    --hash=sha256:e2af3aad578aa6bd1384bcf4750fc285e5a9de53f40b7d41e5a0bf748edeb2b3 \
    --hash=sha256:e4e81e09c1578b8df602e3db08b0b3ea0a6947ad612f52bf8dc5ea8d47691f0c \
    --hash=sha256:e54da4baf05720032d527874d40b65fa4d7e5c6c6a43d0c3adbeffcaf275a2b3 \
    --hash=sha256:e80e6c2f55656b4824d72065abb4ddd6a525c74bd78a0aab5d9fc2cf4fb5af50 \
    --hash=sha256:ed2a239c0ea213acc1908150a3037257083c7c083128f1a4cec2ec4b97dca491 \
    --hash=sha256:ed905975ab14056a2e5eb1c376cb2e1ebc5396baf84163939c518556fccde9f5 \
    --hash=sha256:ee21e28f0430bd6dc9086c6e525d5e818a44a5ad19720c8a0ef766792f3eb5e5 \
    --hash=sha256:ee43c17b173d46a3212baa6ead3ae258eeabdae48c263a01ccf0218c366dd655 \
    --hash=sha256:ef4fcbf3327382cd4c9f540babd61248208af7b93eec4de397b4d5f58a09e288 \
    --hash=sha256:eff0ac9dbe711a4aee69bf04a83896aa9b85f19641264053a9f6d48573abb7dd \
    --hash=sha256:f0aa869112ef88429ae17820d99c3dd9504c9e9c671d3c246f3d7442cb051084 \
    --hash=sha256:f3c96f633825733f735c5a9cf21d21a257d8e1edf0b1cee0a064b9c424ca0f7d \
    --hash=sha256:f5833ad231be5eb6553de524a70f48d71b2c8563101750531e0b80184e175cd4 \
    --hash=sha256:f5ec61164adcec446f8969a3358ec3f9b26bbda3b9213e5586d219afa8df2915 \
    --hash=sha256:f7d486c83842422badd511868fd8a9a20e9407ace71564b6af47ce7e60a336c1 \
    --hash=sha256:fb9e68df06293761f9fe66ade60a9bc6d0f5e42b8acf2939a9158af86ab0e5bd \
    --hash=sha256:fc14a032f813bf5fe624d991960ea83e9715adc27e4c1830a2361eb1d02ac341 \
    --hash=sha256:fcff63213e8e6e47770541a4607175404f47cbb3ebea7b6058cc82d524a0e424 \
    --hash=sha256:fd1fbe0f116b6e55da77aca2c6ddcddcfac2186cbf78bdebf40fc156efca389d \
    --hash=sha256:fe9753dfee015c570d73df76f899f18444d41388bffcde097deba51c4fadbb9f
    # via requests
click==8.5.1 \
    --hash=sha256:8bb5376d2006950386f8c6427613334a2acadc5f559cb80e638d00b4df957e37 \
    --hash=sha256:9bbfada76703fd1d784b83eea012e3e8c6a001a876543ef104fa56aaaeb072b4
    # via uvicorn
cytoolz==1.2.0 ; implementation_name == 'cpython' \
    --hash=sha256:014accc95d06d7ef5040f482567dd4833d8ecfc99c2c3503594d860d80b4e055 \
    --hash=sha256:018ac56c3263b1d258c5f2be0473494a2a3cc6e3c1568a609adedfb28d93bf41 \
    --hash=sha256:023f62bd5cc9324da6f837386a8e5f960b576063ebaa75ebd2ec54a5c8e9f9d1 \
    --hash=sha256:0240efe4710e274b76594c1a04c47819ace3cc6c0a8281d6c885562bd52aa1da \
    --hash=sha256:0298a3eb3b6f9b441cab463cc8273dbb99c6acd79491bcccf48a195f55a9e9f5 \
    --hash=sha256:040bc9f38b3867428884cb902503032b312fc5d3306fa4689ac2b114fa981341 \
    --hash=sha256:047a1a54d58718738e4bd79a11ca83989129e0b2ec997311e6d15b8ebe2d5a16 \
    --hash=sha256:0544835a24a4239aa221fec3e49e35f05c775ba7ac1e20b2a6a2064c297b0418 \
    --hash=sha256:059117147f90646dc99958bb7875531e8d7cf2ec7b39f9ee3d23fac1300b9730 \
    --hash=sha256:08a9cb2d25e40919bc5f49857da044300bf4fb7c7fb0280c125669cbe34115b6 \
    --hash=sha256:092701b9c1fcc5169156fadd393db1a1ed0473e86475fd402241cd843df7b037 \
    --hash=sha256:09296d0aaca108c89323e8301558bddf8ac4c1e85ac572633c2852474329dc76 \
    --hash=sha256:0b3f663bfa65d4d38acd3b98b8cfc82b0ca2914ccb8285d60435d5f7d7e7727e \
    --hash=sha256:0d8b5b0e9af57a9ee253cf7f29775e1eabbacad4e6ad41a2e30498f9054835cf \
    --hash=sha256:0f88b60393636ce8f6801d11335cfd9213725c89efd46b8fe788f16f7d1a8657 \
    --hash=sha256:101633cfee814f6d9a5e2d5f3ff16019db9697d55d149e3436e7316c5a19f8ec \
    --hash=sha256:102a293f27a49a20b0f7f205e3a4915d55e9c31c2c540ed0c83ca424bff2374e \
    --hash=sha256:10389a0711f4a00630bece585da224c115be81ea7bef1d38c4a8529b0a631c00 \
    --hash=sha256:117c3a8c154b56e95c3cc0d96e8febaf727bdf846fe5fed28280ed6a6d8b2b36 \
    --hash=sha256:11ed7cb04e0ff4d777698d19ea7e7d3aa247f300a6c86d942b88a4e05108b5fa \
    --hash=sha256:12796227b954cd8fd9e264b4a4a3bc4036b4ca73fe35b5737481e78879d9cbaf \
    --hash=sha256:132ef98602b3d4ec2d83bb0e073de280ca69538841e4b2ff1079fedb07882324 \
    --hash=sha256:1842d175dddbbb14bf7ef7a06e9f39907db60d9d41dcc13366f51af128717606 \
    --hash=sha256:1a819a4f512944b364b86dc551c391aaab901e890f41d65f0aecc7e7e7b8a2e3 \
    --hash=sha256:1b5bc4bf6af65af7039276ab701abf09f1f1f1ee66b7059f2377c64d4faeef56 \
    --hash=sha256:1c967cb0073aee5c6c4c46534d7591a7a2ba4d8b1387a1ddc353f97cc9a11d5e \
    --hash=sha256:20339e9aadcc20fa6b9a64063d92978b36fa338a444dc0657f54f0ccaa649d3b \
    --hash=sha256:20fee7dc262a3b49fea974efb3ca6c5523b8bebcd3942cb9bb8ef34e60f07f9b \
    --hash=sha256:21724ba0e21b92289122ec84185b5c3b1882395958de505e5aa2b95a2e967966 \
    --hash=sha256:22c060a3de0c3628fcb7f9e7690ba7b5164e8cd78d831628046a33657715afa6 \
    --hash=sha256:243d533c949c334286cb06080ae0d94f7efbdc64218d05f7f0f9acb754f5efc9 \
    --hash=sha256:26726524d5348adbecdec799aed4a1cb277ceac9fb0df042cb0979abce8c19c4 \
    --hash=sha256:2a83a4c8d2274fa28b9445b973e25965314b852a0c0a29ba5fb70f7416a839ff \
    --hash=sha256:2c4badd009e02702f3e410ac7e8bcfd37c40699526ed2814bcf73c5795e8db57 \
    --hash=sha256:2d0164d7d418e7099501de66bb40068e53585e35341469dc7548a39f320c7ab1 \
    --hash=sha256:2e76017e5ebdcf803eb3f313eee5afd696701e129a31b0d169e2f55816712714 \
    --hash=sha256:2ef10773f9a41baceec29432ce5dabfd9267bdc7608cd0c28ce53b0e354434be \
    --hash=sha256:30134d21ae4c5319bede38ce153bb906585be78d168bfd77a050ffd5bf5c6bfa \
    --hash=sha256:30f5987bd84f2743bee69b5b776b3d39613228d7779a44fdf14b77b199cc35f6 \
    --hash=sha256:34fab06d105869b48af8bb8316c4293bfa165f2a07cefbd18f550ec2ec03d536 \
    --hash=sha256:3546b76c00cdf4ed9c37a6a39426f35e05435b5c9f288a6d074c42c93e3055c5 \
    --hash=sha256:386f26bbde26e87b76ccc68daabb6ca50dc73e87e144690a9240bac1a5325114 \
    --hash=sha256:3afe377ed8dd31174f0457bb641e05df12b50fd5981c69e8801aae1cd6ed9155 \
    --hash=sha256:3b04cbb776ab4a996cf6b61c03af931c4b62b4b0ff9e0cc20e26a64155631e74 \
    --hash=sha256:3d1b76bf267b59fe437beb5fa1013cc56efd0e84ce04cbfa6d077940426f3980 \
    --hash=sha256:3d77764cca1a097b738e0ea5969bcfdae513441c3a34724a9ba59769b5efe910 \
    --hash=sha256:3ee7c5dddee7cdfd1fbacce06d2c6bb9c1d9041f4920809ca5100a0ff18c8ab7 \
    --hash=sha256:3eebe9e05af65052c168a204551a7bd2db61a38bfda9e512688bfd939878630b \
    --hash=sha256:3f2b78d40376094216e15969afeccb0aa6730bd8e2237f9ef9c978bca080d2bb \
    --hash=sha256:3faf310d09b98e6e53c85f84f7705ebf24a903b672219d5510880ab7be92cff3 \
    --hash=sha256:3fcecd2000087515d19cb6abfab26e58078059bc204b6d3839976a08868dd56f \
    --hash=sha256:3fefc24a365673fa77c0bc10c4314d8761a1d4153edc912d834f3abfa0928eea \
    --hash=sha256:407e3111d7ad2f4120aca06682a36f12e920819bee73225b81bd9eb1e8c01cc8 \
    --hash=sha256:4279744ddcdd751085488abc3cb3c32e35e301e625f9cc1120d679017dcaec39 \
    --hash=sha256:430e22e81900a714da93a69ef02c4c326b85717b1d9346e316ef1a36401321cc \
    --hash=sha256:4397cf6bb88fd202ba57c5d3d9bb474edebc758d3564c6b60a6cad4c4a6dbf06 \
    --hash=sha256:44eb992772bac234a43a6c5345d7748e21643762a9a26612934bb387515912e6 \
    --hash=sha256:46078aae6e4d55962a7e331ca12bac637b0eeea7c4d7ba27763b7ac7561ac9f7 \
    --hash=sha256:473c769c5886141bdd1b5de9806f0992f4ca512a692ee65ce05f78ae1bef5b2a \
    --hash=sha256:4815f2cf3d2b5ff40c8f1edb9089e6e479fd81b0eef107fe494e28e12c1f81ed \
    --hash=sha256:484211d4732bd9b587c7422e5043e00775e3327017519f81d8ff166b00c85af7 \
    --hash=sha256:49093863e870e79a158c189ed11485bd63a7c7f5b7b12eb87f627f64fcc5366b \
    --hash=sha256:496d4e8e3586bbcef58f42f51784a679ed3bababd9f19e7ddb7adaa3de1ddf1a \
    --hash=sha256:4d4078d0b9860b0e0a07cf82dee774a8ca7baaffa343e607732b77fdbec28157 \
    --hash=sha256:50997f36106a784831fb8a39a8adba274040382e85e74c96598f69f9f13333a1 \
    --hash=sha256:517cd4efc345df2a8eb146e65f002934e24b7b9245af8ea74ed1b3611d7df6f2 \
    --hash=sha256:51e389999d225f092ec660011c307e14d9de0a5ad8b14963d7ee18ea9d0ad59b \
    --hash=sha256:529165b178b7bea732e40d8122fbe04339948ac79188a58c72c64bfc19a54e56 \
    --hash=sha256:53c81e501d35affceedbb810ac43de56eafa45cd45b45a2970396da746587597 \
    --hash=sha256:5418e99f53aa0be404cf7fa2f1f1915bd0bd6340bcba38cdde6d2164cebaf0ac \
    --hash=sha256:558889d8cc6c6c9da71c4c3219d8ce83f0b64346e5a9822454ddb5410312e82e \
    --hash=sha256:59c8b1f59fd36dcf6eade8a54031804ea4a81bca004ae5c89c0ca19348e52782 \
    --hash=sha256:5a5567b397218529989c492fb646d7484b754d3ba1c8e50d7baced86b878aa63 \
    --hash=sha256:5a67a1ae9746a2942448743a097d836a4567b7119be93e01ec962b605a16cac2 \
    --hash=sha256:602b7f6f081f89bbd115ef255572ffa204480163d23ffb6e6529c778bc7d7359 \
    --hash=sha256:60870e904fde37aaa7aaf57eaaa287fa574d3b721d1c4913284984236f10fe44 \
    --hash=sha256:662ba3e27eeb9662e258f9d8e3f17ce55a3e4c6484bfcdc8dff9ae754f0f4099 \
    --hash=sha256:66fad0e07f0ab568030db93298d583b204cba7123b7728a64a20260ec4ca40ca \
    --hash=sha256:6721c3bac1a2c1fc0a151f2d0e41b152aacb0ecb79c66cae624641bf1b695df0 \
    --hash=sha256:68028b49df3fa5b1126f0f266085bed81aeabe726dc13659875d0953da92df60 \
    --hash=sha256:69b74289052caf6f892d85b3bf36f53e63fbbeb34cb4e9e3d6f5eb509917527a \
    --hash=sha256:6aa47e523ebebddf4c8da475985befc30470cc908cafa41fdb25bd3db5373baf \
    --hash=sha256:6b17ac998160b59d9ad31f8337078c663971a473ac17b4570739a938b2b8b298 \
    --hash=sha256:6c1f4ea53877632c92b7b0471b8ce128dcba2ecaa40d13c051bee715ecdca255 \
    --hash=sha256:6e6c3c2815ade563a496c7f4dc29630c16ba1f76547542c948bf2d46bb53736a \
    --hash=sha256:6ebe99f69fb9854ab956d4c066bb82833ee09401977cfd6a5a1274171e27c310 \
    --hash=sha256:6f468aa68a751d254d3f6159cfa99c273c3c08196dd796ba0fe913ff2dc7e267 \
    --hash=sha256:718248bab4d91dc28d3fa7b9bb77b89ab8d48c4c1dee89e3d411dde5cb4d0a4a \
    --hash=sha256:72eeb2b32bcbacefbed82b236386ade1867fff1da261e2b030cc703ffeea0feb \
    --hash=sha256:73ffb4e056217328269aa12e1932726cd2839353fa47100ff3e441a339495a47 \
    --hash=sha256:756442c6b537af09b07b58aa2596b036e558a82ec257de7dcfde1624c1ebd6d5 \
    --hash=sha256:762aff004c487e0ed24d6de2ce6791ca688cf76b2364e7a679872b82fec8c96a \
    --hash=sha256:76b344d42f34d89e8ddd175b8918aad3216b93de0c224ecff022afdc6bb95e74 \
    --hash=sha256:788ef782e107781be3d5e26f139723330efe2501e3af7311d00ff0c95eb6d948 \
    --hash=sha256:79029525176cdb3890a5c646a464d6ea760bdf4c7a046735ef50c5d79e953d09 \
    --hash=sha256:795285dc9baa51c6b96ab34c3769f85ef6f8d991b498f265d873a7871126beab \
    --hash=sha256:7b5b620748488cfc379e5376b845dbd5116429882ca0d1aa954afaa636ffb9d9 \
    --hash=sha256:7e479e89b13fa41a4fa3d70cbe94265df197a0b1a6b9e3497dba61cf02f101d5 \
    --hash=sha256:808cd21ccbd11a861e3d71757b7e2bb3077bb43e217f777302a1962a5271249e \
    --hash=sha256:80f25953abfd097e9426e852d0ee5af91013b38203c3b7686fca008774d79151 \
    --hash=sha256:84784c3ba3a6676f4498c85eac60ba4be90b3afd5a292e2664024e105055d436 \
    --hash=sha256:85eac212c9c371ab0e67d5167a0679427c9a914482368276bf3398d9a45e1f8d \
    --hash=sha256:8750d01346b2daee5084766b5b0e306c105e877b8bbe74a8e68682c4c29bbebc \
    --hash=sha256:87cefa6e471672802630bab22fb808bdda41c58b50a2ab0b1cdc8f507ae2f950 \
    --hash=sha256:87d56e129b50e69df8321c804f614ce7681324da03226802ee5da4884a81ab52 \
    --hash=sha256:883cef4cc648e3506121b77e486ee4abdaf7819a8f4264345c7b39accbd52d48 \
    --hash=sha256:88636d4e3f722f38943560f7ed581807acbe9d88790c8f20a251660127b9c02c \
    --hash=sha256:89f4d870d53cbf0a8876ced47aed11da66757bf93b523af309c1bbb5dc695eb4 \
    --hash=sha256:8a46ee8f86cc9644f60d440633a71a304d987f88ad62cd7f97418d08a7317a7a \
    --hash=sha256:8b67af224d2d5530abf5dcfc5b869628d8cabd69d969ba7efbb03495cf157160 \
    --hash=sha256:8dcd865382e37ff11c95b74144d4b2a14b87e840c4d3e9ca0b41aaa4b16b0648 \
    --hash=sha256:8f0f1c48e204ba3ea4a5adbc0de12f09b440e4d88f50da5512e42a580d774366 \
    --hash=sha256:91817f4bee837996ce9d623210cf8da8d1ad0876672c088ab14b8ae96c60dd33 \
    --hash=sha256:91da85729205c16877fa6e9631c9e8f141677b7a9986473f718b39c8fc4c0ba9 \
    --hash=sha256:91fba29f49057375ade7622c98eeb3fc4f718c809b2f2b16bfbdbaeada442250 \
    --hash=sha256:921e256e70436a719ea9887fd07ece4adbd54f5d19a9d0131f6789743af62686 \
    --hash=sha256:9424e82acf7001ad5fcc7b3346a239967022b1f4b7a1b057dbaaebd746cf168f \
    --hash=sha256:958b793f01a4ab5d9df91aba30dbde225b8acf1d83dd0394b159030b2ad82972 \
    --hash=sha256:979217911f7a6749a225c84fe642b3357476d4f723a94557bd9ce9d4f106daa3 \
    --hash=sha256:994c39a0fc47498927beedf7b50aa45f3a16ad2d2fe4358cf06c2e77874eded3 \
    --hash=sha256:9ba345986e31edc60276061c33533f839b0f5b165a160b7e0235dc019fe3eaa4 \
    --hash=sha256:9bb93d6cc39708daf4ac6d91b5ac92a1955c2f3bef54f8e51c7ab664a88c0d62 \
    --hash=sha256:9e1dff3d8e2c6020d239e4ecfad5b9ed46b04e2aeafb395ed8e6c011c1d394cc \
    --hash=sha256:9e99002216c0fc79e544297677641031b48fc03c84b0d39f4364fc5a49730c46 \
    --hash=sha256:9f37c629ffe37c82e08946e9171a23f2e33cfd8aaf2d982fdbdc9a066994e648 \
    --hash=sha256:9f4cf9332500cb990f5076403f8e7f69391823dbab4ea9b3ecefc277a7169794 \
    --hash=sha256:9f725efd5755af042ce91b7f25ccfd91fcb45eecdc9cfb9d8225c0d4ce805822 \
    --hash=sha256:a088a9c2922ce596a6e4d971e6781f23f594ded8399f143328d406da2f03b8a4 \
    --hash=sha256:a0a7867e88c87f7c5a7ae44b00f70ae088053c1a3b2203b0fb5ca47c14f5b744 \
    --hash=sha256:a129044d3ab46c1229fd41281dc1241b8c9433baf08b5bc0d555718ff7be98a5 \
    --hash=sha256:a4b26666d525ad638863e5231905e742f1217234a48ed8fbc0286716e87bbfcb \
    --hash=sha256:a7128d458a724d9c8cbb9dc21af51308234ff6a6ccb235ea7098e18343b3597c \
    --hash=sha256:a7e06dc453dbdce1d15ff74f1609d1f750ba4f23c9feac208d53310be77aea79 \
    --hash=sha256:a91588f87c8b11759d85597de96e64ca52208461ad5f066b7a6e2b8227427fee \
    --hash=sha256:aada80b66f628c77f01c5f10e70639476eddfe350de8e56bfb7b958a6453b39f \
    --hash=sha256:ad70512f0c2abd9e209efe479b123dfdd775c77ace703f414445f0a640ef7b1f \
    --hash=sha256:ae87173e2e064fedd939cfdc712946b56fefeede8065437792dbe592746b0f51 \
    --hash=sha256:afb91aa6cba01311e2ad16c5e707c8f4db08fad78d95d19b30c59eb659039d7a \
    --hash=sha256:b092364312772f2eb525f6690b9726ecc27afd2378127246e21636fb4db8bf28 \
    --hash=sha256:b1920ffb98a70403f9e25268badeecef2dce5de0ea430534f19b3da44d5e4ecd \
    --hash=sha256:b244b33f99e66342665566cac09d3c69e0573c8864015fc9e2482229cb1ef17d \
    --hash=sha256:b2ef6e50f18f49f894b5fea22b8599928c8d6dbfbc0e2818d3117fa228a47672 \
    --hash=sha256:b3b0716b3f7e2f42029fcae249cf9885b4f612165ea02302f12e7ff0d23a8035 \
    --hash=sha256:b3ebfdc9abb0c3b7170353bdfbc2a4e404581bace4a32c6941362f039363990b \
    --hash=sha256:b7bb3afc573cd848bbf647a29f0b71b867346a5c572f99dbad5050e320e53c11 \
    --hash=sha256:b9c213a8e100c4a89eb9c2166c030e0e1be13e18dd46616b075f1d3005b5af15 \
    --hash=sha256:ba71ece8a063ee71af70b3ec3c084d2b1328ac5c54fdfd35d16c0316028f5f56 \
    --hash=sha256:bb854a744dc7fed783dd1a20731c1c0eeccde747260c5591e4265daa435b3148 \
    --hash=sha256:bbccc7c9593afe50a4463cb6c594a6375999d15ef31f28bfe0493177a531ef6f \
    --hash=sha256:c007ab8317b4005ccbde5c744d9e862264fd503a8aa2635f456215bb16abacba \
    --hash=sha256:c0d774707b2630688b3b3009ab621da65b3d913c5e56354d150dad62044ccd19 \
    --hash=sha256:c243a175f5767299e3a0c5b1d08b229e4c1f1be4b7491d0a0cfc3526ee213ccc \
    --hash=sha256:c2b0b668e3f6ca38306a77d94be6e659c8d49e441e09174dbbb9c55b73a0157a \
    --hash=sha256:c3a5ab8905b0d01c0077dd28786efa7128908edcdcabe29935a3c45dcbae3128 \
    --hash=sha256:c6bfa292551f40ed36633a2a15e53f3aa07ac7ec584ecc04b7fb86fd45458f1c \
    --hash=sha256:c72bec295c681485e15562f87b104d90ce28cb75f800c48a60af8cb605b10cf8 \
    --hash=sha256:c8d6a9e3441cbe2d4a1ad45bf41071f8a8287d58a2ef84bed8d629524adaaaeb \
    --hash=sha256:c8da085fe30af35a184a74f70cd551fc30ac12eb06fdbb94825459db6baefa7f \
    --hash=sha256:cc21da21983be662ce185069a150bbb17cc00d46785ee63ef427baa250ac495d \
    --hash=sha256:cd2a1e188c6968aa2cc639073c10eda88b03798a2e09e3b2724be370065b35a7 \
    --hash=sha256:cd6df6b95a4c115d71104fe1aa84cbcb8c263f83de940725652c4bd9403b4716 \
    --hash=sha256:cf8144bf363b31fcb1b4e766ac181c5128e38469aee1f37a666fad9867c4e5f6 \
    --hash=sha256:d0e8b96fdf3201cb30fdf0037ceec516eac4eb3289696f3ca73e99f5cbd792af \
    --hash=sha256:d113195501ee883e22708653f89958b231a6acce76dbd9c69b5210a8f01d4132 \
    --hash=sha256:d1ef13738b7241439a5f514a87568e9b9696384078500b510612e615c2435ac0 \
    --hash=sha256:d251e040c91fe15f732ee829d9f4b94d8b8d7efdb04671b912288dfd95657b27 \
    --hash=sha256:d2729207b36de62871d987e1a2325806adc2044b37f352c812d36f95c092ed34 \
    --hash=sha256:d6d6f7eb24d3e4cffb44f973ed55c4ef895fbe5913323365b782b627e0971d7f \
    --hash=sha256:d9003634a330deec2fd475499ca447546c1e82c7076883926ef0d9ef5b934344 \
    --hash=sha256:da923ff6ec226925f901b8e59c50c7e8a011827deb9aaa9143bfde51a2ca1474 \
    --hash=sha256:db5c8885138f1789a1316f341bf643ac23626a1530005db0e5b30b425b3140d1 \
    --hash=sha256:dcaa296cec85c8654fdd95beff236c3b6db227361136dc16287e3f1a9420e21d \
    --hash=sha256:dd0c7c7cbba43a498a05c26f349b88f50513232d9f3ac9c2722494a8102d0321 \
    --hash=sha256:de697334697ca13c89bb544753c28301e309ac312c347b3029605ed0a1eca278 \
    --hash=sha256:de81bb9875723d1d8dff275df49045e7c51b9192948fc65c3f297c4efddcc1a7 \
    --hash=sha256:df5ac6f78b50a7aa7b497fd8a02d6503d9ff9d3825afbfb16cd8e8098bf2c48f \
    --hash=sha256:e2b2e2dbd74d64159bd7d8df19bb1e7f9f17fbc0e960ebf22107f41b0cd71682 \
    --hash=sha256:e2ca6c753b160cf67cc8a32666f9f8cdb6b387e480e2e27f1ba079b90c81aac9 \
    --hash=sha256:e4a7ffe2e7c3602df8b23e03ee0e501c782e4a810c9671cbf6cacc9dea6ca51c \
    --hash=sha256:e5a1b7790ec8ab8e226b599a39fcf5170a022354c245b29d7cf615bd5cb1c5ee \
    --hash=sha256:e76bf3aa13fa58cb358082314c76be315a155598d3209ad0cb6ee7c74c4eec1b \
    --hash=sha256:e786ff4d376e54db46da4eef66abd4f6b61f5db1bda0276a8ca02c79b9206ef9 \
    --hash=sha256:e816d321906868190df9ad83520bdf7bc1a9ac23be521ef55eacbc185987e9c4 \
    --hash=sha256:e8eaaa893ec327cdb170a1da48438108f4de2bbc319c2ae52fd76ba96d57e947 \
    --hash=sha256:e9445048a3ddf363f49ace4cdb8341461b623930849cbf59cc66ef20c139064e \
    --hash=sha256:ea77262e4ff9c27cbc9c2ca077b46e03a3d8af5ca6b5e88f1ac4d97d811f2e61 \
    --hash=sha256:eb457a27a7bff3ceff2690f421f848d3f92054c5c80f02460675ce95fea6470f \
    --hash=sha256:ed62012c6717cf33cc179c6a9ce15bd875253e75cfadc19b32a7b88d963533d1 \
    --hash=sha256:ef3f757e2381a8b28541bbb60d966938baf1d3f26dcea7eb6e4e51f4b3bcfbf5 \
    --hash=sha256:ef469b837877b1cc067ef5e24833bc3545a3ea34614be5b4c0b2cff3dec9e9ad \
    --hash=sha256:f022df618f8cbd902a1aabbcad6b6320248da7b0f3e901247fee3d438bc1a6f7 \
    --hash=sha256:f0e9b425255b228e1e960ac053b9355b2d41c33e4c24a3065aec689dc83648ed \
    --hash=sha256:f464a0505cf3e0b18bb23494a25f19f7550f90f53ad1b61f7fa5bdae12f0d48e \
    --hash=sha256:f4c7d2d7db6ed6b6b9a11beb198ef60689d2b085a625b50906f612c5f67b3a77 \
    --hash=sha256:f76d0e5f0afc81afd46d31c052002873f32bb77d01bd00fa59ee1645fe004029 \
    --hash=sha256:f7e8d6c2af4b02157c0dec3d17aca222ce314030ecf8fd12e21210ec294c6a1c \
    --hash=sha256:f7ed31a13159fa2fbad8a1548f3ebc4f826810d89c6b1ce63939003445a26bcd \
    --hash=sha256:f871459b311f33119766b6ecd07e89509b12e004dc2c29a210cf9e1584352e48 \
    --hash=sha256:f89a57f79f4647b220d947e4612b24a12f5bec3613e2eb965aecdc29873576a5 \
    --hash=sha256:f99e8e1f1e84522257c4c762ed194106b6b40eeca5a5d181b180fdeb3e927ef5 \
    --hash=sha256:f9dee6caeb80aafb9c2519481249dcc2f2ea7cf96c36ac49293bcd3ceb2fe152 \
    --hash=sha256:fab21ca27e20e63ed9878447dd2ef11c4be4a0ca04a3523f559ded0e612d349e \
    --hash=sha256:fafe98bb24c3e271937d62bce13378be09a208afcf1d15a5553338b0d5fa0138 \
    --hash=sha256:fb13f3904a2bd4c0712e39a85f7ae8825322b202bfd0fc2cc313cb1fafc21ae5 \
    --hash=sha256:fba475df3ffdbb28f1f84c99169c1ec1b54e5faddf96502f65a0debe850f8989 \
    --hash=sha256:fbe3036e47d4389e55482a7dfc6207b5b298373bead77f371e0bc18a3fbb6061 \
    --hash=sha256:fdd8ded8a93e1be009577fccddaacf78aa21cbe7dc6ec53c229def0198a1ffa5 \
    --hash=sha256:fe02199daecf1f4d7cdc4351bc451b590f4574ef4aff30f04d630a5c0cc327ea
    # via eth-utils
eth-abi==6.0.0 \
    --hash=sha256:05ad63b50bd5448cfac0079b3cc5464de7464b4336a2496bf368d5808c7f9e9f \
    --hash=sha256:e83a0ed91f2dadeeb50236d673736fe2edc6fcc0a1c1e13d461192d4b23d5bcc
    # via -r backend/requirements.in
eth-hash==0.8.0 \
    --hash=sha256:523718a51b369ab89866b929a5c93c52978cd866ea309192ad980dd8271f9fac \
    --hash=sha256:b009752b620da2e9c7668014849d1f5fadbe4f138603f1871cc5d4ca706896b1
    # via
    #   -r backend/requirements.in
    #   eth-utils
eth-typing==6.0.0 \
    --hash=sha256:315dd460dc0b71c15a6cd51e3c0b70d237eec8771beb844144f3a1fb4adb2392 \
    --hash=sha256:ee74fb641eb36dd885e1c42c2a3055314efa532b3e71480816df70a94d35cfb9
    # via
    #   eth-abi
    #   eth-utils
eth-utils==6.0.0 \
    --hash=sha256:63cf48ee32c45541cb5748751909a8345c470432fb6f0fed4bd7c53fd6400469 \
    --hash=sha256:eb54b2f82dd300d3142c49a89da195e823f5e5284d43203593f87c67bad92a96
    # via
    #   -r backend/requirements.in
    #   eth-abi
fastapi==0.163.1 \
    --hash=sha256:3d364b02a68b67292e833ff2dfed3b8dc3aeadf73e271c15316c6c166668792f \
    --hash=sha256:68f2d8050f5c3583121c0d203046cc7def5c16a7d6c43a0e7707a8ea610fe2d3
    # via -r backend/requirements.in
h11==0.16.0 \
    --hash=sha256:4e35b956cf45792e4caa5885e69fba00bdbc6ffafbfa020300e549b208ee5ff1 \
    --hash=sha256:63cf8bbe7522de3bf65932fda1d9c2772064ffb3dae62d55932da54b31cb6c86
    # via uvicorn
httptools==0.9.0 \
    --hash=sha256:02bc5b3dcb6394b9d825fd62a7bfa0b2943063a3c89abc4492ad45e334a20eb5 \
    --hash=sha256:050f7ab098121873c8f13e35857f97ab60a76185c8302bde9a384939bb7c3b96 \
    --hash=sha256:050f84b7ec46a6efe0e5f521cf8729e3397c1cef4384f62ed8d5d68ca0045776 \
    --hash=sha256:06bfe7fad972a417269d8a5fc53b87e4eca970354abf5e9e24336fd06d64292e \
    --hash=sha256:088de1738e1af624466a01c35d652dbe6fb825be887c76d68aa850621d81db88 \
    --hash=sha256:0adc974916efe1fbf89d0363a86dcb2c746727643e362ff398de1a4b50b6bc77 \
    --hash=sha256:0cc339a807c156d840b54f8bf050ba0fc265eb81692c24bca8535b52fbd797c6 \
    --hash=sha256:0fd73d0bbf700a30dd87e4412adf41cfa71542a533d6b390c7244bbb8a1152bb \
    --hash=sha256:130635fea6e611a6b2026120037965ddb88b3dafd11bb64e264b101a70a76630 \
    --hash=sha256:13873eb8aef5972fcfee614f63d47064312ad4efbfe65ade15b8a3b77f8c8659 \
    --hash=sha256:18d800aaa2d6bff7d889df810d1b19a5fde72b1f6c0ca96e8d9f28a692fe5460 \
    --hash=sha256:1a4050a651e1f2faf05eb028ce9f2168abbcee9e24b209f5c1f2eb96d8c569e4 \
    --hash=sha256:1a7f1df31829c258158be01bb04eb668c4fba7df1ddf2262131a972962e651b6 \
    --hash=sha256:1b01c0fcd6725a8d79a164ecdc4116866282479d68bb3d6d74a909bf994656c4 \
    --hash=sha256:1b95775f6292d72cb452c33e5c0f8b8551807c29a10e3c1671fef7f61361370a \
    --hash=sha256:1f6da814aeecbc6cb8872d6d3e85ed16e8ab1653f9557cea8658725ce212348a \
    --hash=sha256:2095207b75a83c9e947346da9c127fb7e4fb29f41589df2643764f06b750989c \
    --hash=sha256:22ab1b10b06d357f01092e60f5e6856a0d479ed79b0ec2166a339ea26c699be2 \
    --hash=sha256:2319858018eedd0c0b2f950a620413c0a9d1352607be4267eb28209eca8b1e3f \
    --hash=sha256:268d18601feb5367885c6ebf6f402c18fc25a324cee215784adafe0a1eef925f \
    --hash=sha256:26e1d9629f3bf70d23f0d22238152aec51c837a7c9e384cb74f356fdccad7eb3 \
    --hash=sha256:272db0c51e8b71e953c1f2ecbe63402b819680e4564be2ef285cfd4584ee8355 \
    --hash=sha256:289f213d2a3dde2e8312c415ffecec5a01698589ec6249ec4e8fb3b47c0444ba \
    --hash=sha256:29b0d823e3c1e7cd1093a5dc889245db693ef13ada624cd66e2262421ef38867 \
    --hash=sha256:310266a2db1377ffae3bdf6556ab4973f4f94508a8ce37b2f6bb096a89bcefa1 \
    --hash=sha256:3238e198429cb8909ec42951b82d6a33fe0fdfcf86371732f8f09311c5b8ac32 \
    --hash=sha256:34266cec8c1d4e3e91fcca7efe38971d6bdda64a7944f2a46ab576da15173680 \
    --hash=sha256:36fac804b8cfd6b935ae64f71349f833d2b6298404626d017a2c57bb942bc643 \
    --hash=sha256:3af4e45ff455fce5511fdf2653c1ce428ef09c56fe37a83eb4d924c2d474f31e \
    --hash=sha256:3e3201fe4d46e0d15d7ff9fafc94a605da9eb82d2c5b9837f0368acb325481f1 \
    --hash=sha256:45b3002392948dcf578029c89f6318e1289a993a1a5ec38a4161560fab60f811 \
    --hash=sha256:465bc1526debf53a3be92022a16ca0c38f891ea3b5c1587af4f52e44020f8a07 \
    --hash=sha256:48c705bd0b1afb6253ed71eca9f9ba7ac7d47838e5fed1ef7891d67f21ecd4de \
    --hash=sha256:4a4d8c2c7e73ba5967be74d7c3a5ff81fde815ee1b48d9c5c0f14de8463a847b \
    --hash=sha256:4a85401b0c3f893cf5695c1199e8679fbf673f7f78c2f6c11d6b1850f8c7e358 \
    --hash=sha256:4c58dc91aefb31adad500aa68054334f429b840b36dd29e34e834101044cb2ef \
    --hash=sha256:4efbee349138a3fee7a4cc3a95abd2d499fae70dd5bff9fed9138d6f570f4283 \
    --hash=sha256:4fb995082fe41ec410b33c48b54fb1d44abb8a6ee762c31e8c42519e8c3a30a9 \
    --hash=sha256:5042aa1c7e2b1a24c17dab31d8770b63a5101c9abc25f832c6aef6b201e1ca4f \
    --hash=sha256:52fe0176682a25b15370f23f5b0f1366a84771df89144fb0cd979cb72a94b5ca \
    --hash=sha256:5332a020a60bbe32ede4bda1a62b3d56c4831d309cdf0932842c0fca8ad6aaa3 \
    --hash=sha256:563e4568217dc907a91843f38c737be865222c0400a38cdcd0d26ce92b3db271 \
    --hash=sha256:581b27663c6e9f4df68068f32fe6d1cd7647b31fac90237221a66f8821c342eb \
    --hash=sha256:58a1b0ec4cbb930e69669f9771715b2c7898d3cdf064d9811f7a66afef96b544 \
    --hash=sha256:5cc5d3a29f9ec86ce406e5ec09c241dd8dc4d30e838f74f68d728b89131a3acf \
    --hash=sha256:63d38e9a9a10a20fb57593742e63c6b1e78dd7f6ef5472de8e0b1e4cf4f3db26 \
    --hash=sha256:6b1ac7f1bc6c0dbf90684b77571a51a21b2463909fd916ce0ac9bfc4d566dc75 \
    --hash=sha256:6b900073e7b8481ef1aaf4f6c1789d210a1db01a9da8789821578cfeb4c2d540 \
    --hash=sha256:6c12d0393a903b58bc5f5a7406d6c5290acfb8284290d68547ce620c06f7d133 \
    --hash=sha256:6e2780e33a58a93f27cc3bb74a55bae6f9a8278a1dbabdff392940d30d381671 \
    --hash=sha256:6ebd39ee26db460cfe5ab8b71a15d1149b289139a0d3981522757d6af620887e \
    --hash=sha256:6f8b41299b203ce8f627db670cfea82067d9638853dbeaf86dccd93878879b85 \
    --hash=sha256:6f9549ca354a1d6d6167c458a1f1b12147726b968f02dd64b6a5801dba91ae0f \
    --hash=sha256:6ff0145b34610e57c9fae20df4e133c8d54266447387de6fcc0bdabfe4db4569 \
    --hash=sha256:6ff5f0ed70783dcb9562dbd20edca51c3d4d277f128223709e3da6b75986d1d4 \
    --hash=sha256:714bf348f468532d86bed670837e7d5ddff3834dd7f5d3c08066da400c86f088 \
    --hash=sha256:757e3f79cb865a7db94e0db5f4d0ed3284a69e39d53568f433982ea13c60cac1 \
    --hash=sha256:7e32b83bd8c2f8b6fa726ef34e63e21c4d7eddc277d40d4ef7245ea3ed28e5b6 \
    --hash=sha256:805b0f2618e5d4c3e28f45b731eb1a0539691ae4a2f97b4ce014de0bf96a1ff5 \
    --hash=sha256:80eae881cfb69383303e9a4d7961a478025b89c24f38f2e69b30c516fa0d57f2 \
    --hash=sha256:813a32f94991b9627795528053c73a57d2ce3eb98ede89f0e1c7a31095938e81 \
    --hash=sha256:8463b34ebde3f000627e9dbd8a545f995ad49fbf7ff9dd5abc0cd507da98a603 \
    --hash=sha256:8a59c749a73fbdbc8e63b895a3079825fa085d752e75bc0a500042cb8a801e48 \
    --hash=sha256:8d90d10e9b6594c28f27896a68fab97fd784c43804e9fe419dab8e8dcfcf4b02 \
    --hash=sha256:8e1e037bb57dbc549c6fe20370b763ea74bdb09413cdcf857e4f14d9e4e2fb13 \
    --hash=sha256:931f45f84e15daafec5f82cc92e6710569e1f50933f3253d206eab4132bec678 \
    --hash=sha256:995b52f7c260ac7023640221f27472303968753cb6fc6fce1ddfb0e9db59a398 \
    --hash=sha256:9b4da5789d7cf576c7e81f0088c632f6ee3786d87d17f08e90e703c22ce15633 \
    --hash=sha256:a3ed60ea9a7c352c590182c67404599e6b5a0c901e75ae4cceee9a9fd6bfa455 \
    --hash=sha256:a4d1ecad62e83cc65b411ea0125972cf3af98821e8117129947fd1e3a113f8d2 \
    --hash=sha256:ae9bb62a7902e2ab65782447cd3eeb753510feace4e3ea03937a85489b01b16b \
    --hash=sha256:b2ab3aad55d75d0b8df8d8a1b5920baaec9b161112cd5e95984848b4d2cd3dfe \
    --hash=sha256:b2cc6991f16f6d666d48e4b57318104e7b29109e32e2f6b86e9d44c4e6a27f4e \
    --hash=sha256:b5a3f5f70967a1aa2bc47fec42a1e19d2fb38c61700e3ee62b63a4af4f4fd001 \
    --hash=sha256:b68fb053b37c258a473ab67f4965c3b439500dc160fe364667035a6833eaf50a \
    --hash=sha256:b6ee42112d785a913dd63ec0335435a3dddbea5040c151252db815b0095cf066 \
    --hash=sha256:b928ab0ecaa664e8caecc529dcb8bc881b6b35bb2b74bf9a39ae25f982ee8812 \
    --hash=sha256:b9430f65db521db7962ad951571d446171213686f96c998a54dc18ed574821e2 \
    --hash=sha256:b9cd15cb7cf0d5cc41f649fd789aae12c56c3b83eff593f8e095c1d4555ad5c3 \
    --hash=sha256:bb1533541c729ad422f870a780d8b4af924f9817d45b5f580390418cda72eaa2 \
    --hash=sha256:bbf7377fbd41b7c87d47820e25b9876724963681c2a1d6f6ff2adb4db46ac174 \
    --hash=sha256:bca180cbe84e4fba7807eb408a8655295f697928512324517e30a091ede522a8 \
    --hash=sha256:beb2c8a34cc90fb4d862b7284eafdb322030d6a8b2ee5eb6a744f84205beedc3 \
    --hash=sha256:bfdabac0c6d3d6a5be8c2a100a001c92c14a39bbafd5999545a675c493626e64 \
    --hash=sha256:c0e45def4d9ce7073e2226535572442d9d6efb4047c7a5fd8960807e877ce70a \
    --hash=sha256:c0f537e5e8152e8d9cae82804024790cb973061abd3b7ef8f66f46e2b5c7bb51 \
    --hash=sha256:c195a69df0ab2541252ab5b1d76e3c182e5688ac2a9b708e5e6f66aaeda91e9a \
    --hash=sha256:c271bfb832be5c5c020b4e2fcbc1e70a0b990adba6de874b0bba1184b89cdea3 \
    --hash=sha256:c42424213c28804f8d0e20f5692106cfb57bf72e1dbc4092b8481fb2f9e4c707 \
    --hash=sha256:c4fa57d3c31889722f64bfa785545a5e603a893b6f29ac1a41bfa830abeaefd5 \
    --hash=sha256:cb2bb3ac0af7fdab2311b895c9eb95442b45deb14cc949b9e65545e74aa0be69 \
    --hash=sha256:cb3e7a4fd0168e362673a980380bf4fd6ae3b1555150e60c5390b4b10d9c50c4 \
    --hash=sha256:cbbfcd5d15056fbd1edd5e725cf3feeb47c7cbccbe205927ebab422cc229f417 \
    --hash=sha256:cd3e55223a77d6e08d5730ebacb4930ecca5d2ce7c57e7ba10833be7e52903f1 \
    --hash=sha256:ce8e723b4637034b76f5382a30a6b725518c332273e8d62a6c7d46e90837c947 \
    --hash=sha256:d1e329a1866981efe0201d05a374617f6c6cf14434a501d78ab22793d1ab1fa6 \
    --hash=sha256:d20ba5c84cf0592afb2713336f07e2b6ced082e4ae803ceada153a85613efc9f \
    --hash=sha256:d2b095129b9a98eb46a271ee9631089529c4e40354576b4aa74e24de9d2bf2f7 \
    --hash=sha256:d3906b5c549ff2ad2473cb711e1fc65d76715c2726a402108fbf55eab6c6b49d \
    --hash=sha256:d484ebb7e3a3f3597b0f645fbd1b85633674ca808c1f5ba11c2caf7c66f5c8b6 \
    --hash=sha256:db735a23ecb0f0450d2b24e0a05fb00a8a35c9db172919c4d3e023e7c7ee4c9b \
    --hash=sha256:dbc9fd1521e573045d71b6afab7398439c5cc259e8cb9d416fe62d485c4899c6 \
    --hash=sha256:df3867518b205be3648e2fbd522bf380c851b5c2500588047505afdd786b6669 \
    --hash=sha256:e0acbd474d0af4afacc6e66c4273f8a19e25f8af4379fc816388095ea6b01371 \
    --hash=sha256:eacf0f45ca3ff84c01481c60c15da9ee56711f7292f66663df0f57af61e011c2 \
    --hash=sha256:ead1a40543a033a6732a9e1e515944979a19db3737ce77363fc0660e38554344 \
    --hash=sha256:eae4e9c7a0785a1a715de0a74fb822ab40084c060f444f18f075d05e322aa7ef \
    --hash=sha256:ecf7037e491c220cd73987838c1ac3958d787bb098c3be0bfaf7f04204a6162c \
    --hash=sha256:ecfeee649184ffd800955068be9a6b579a0f33fc3c98535d685d5779cb59347f \
    --hash=sha256:edd5aa045fa3cc57143db018dd32ce7962bd5b525d05230709015d7e570100aa \
    --hash=sha256:f0ef48ce353f6b6a52232ba23d0983d4c2c84c84a778899404e34b4718509bf2 \
    --hash=sha256:f1734bd6f588975ffc246211e8b96c11933344087ca280d2cbcbf35cf835d7a9 \
    --hash=sha256:f67db0ba2bedafec15b8e5330d40da1e1c7921559fa715af021252bfef81a6f8 \
    --hash=sha256:f6ac1414556b910a879c108d79736f77e797871f9919ed0d2c3cf8cf3ecca986 \
    --hash=sha256:f78f7ae1c2e5aabf29583fc0d302d8081a663776f84578025662eb6f5d63a921 \
    --hash=sha256:f9489c1d87160c126f73b004742fe8654fa1ce37ed89e9e01330a1c10aaecde4 \
    --hash=sha256:f9ccc9884241efceb4547a92955d128574c864681f11b7ea3ecbde295fafbe8b \
    --hash=sha256:fc1a4f9d18d32a6e0a0a0a382986a60a2126f5144dd08715be7adb8df18e8a46
    # via uvicorn
idna==3.20 \
    --hash=sha256:a7db850025b95ded1eae8a46181a1a6c56c92c96f0e2b005d9ff8dc0210cab44 \
    --hash=sha256:ab7ae7122974553370f0bdb919e1a960b2cd1bc1ef0276416d896db81c14582c
    # via
    #   anyio
    #   requests
opentelemetry-api==1.45.2 \
    --hash=sha256:2cbd737377e710ee740d261c94e93fa0f08e6d037c18f17513cc0a2d94479a34 \
    --hash=sha256:d7b0008e21e5fd61cbe7a7f34ca3b6905a78ab677d9bc395e299359c75cda6b4
    # via fastapi
parsimonious==0.10.0 \
    --hash=sha256:8281600da180ec8ae35427a4ab4f7b82bfec1e3d1e52f80cb60ea82b9512501c \
    --hash=sha256:982ab435fabe86519b57f6b35610aa4e4e977e9f02a14353edf4bbc75369fc0f
    # via eth-abi
psycopg2-binary==2.9.13 \
    --hash=sha256:0405dd4d97720e7ab177aa02e493f524907c4cb3c445ac173e2627948d3d0528 \
    --hash=sha256:0463c00f946517f3e69192a59e6601e023ff9de45ad0a875eda3d6b1bebeb7ce \
    --hash=sha256:07b7bd9f410650c34c3532162cc329f112368d78a3fc8668cb1ea9df61bc11bf \
    --hash=sha256:086659ab083119f7ee87a779e31b94211cf162b708fc9a6bec771f75c73ac3e6 \
    --hash=sha256:08d3b81a6a91775c937abf97d4c58fc9142e8e35fb91c387d24f81d15c98e6cf \
    --hash=sha256:0a6444ac48e2c04f691c2ddd542b38ba30c89463a2d446b3d74ec7d8fc90c964 \
    --hash=sha256:0ebcf3c4266a695df9d0ef51296155f60c86ac51cf82f0d0dd2e827255a891c5 \
    --hash=sha256:13d955f6054a705a19554364fe9888d0a6e8b0746dc7ebc08a447c7b4fd4145c \
    --hash=sha256:1752b9821f1377404d65ac43af03d59a1eccc57fb2c1eb8305f9a3fe8eb7a8ba \
    --hash=sha256:190c18b97d9ef72f2e88c451b6588af90d6bd7bf54cb94b963280dc86a2c7076 \
    --hash=sha256:1f4c7bdbafdf9dc018efbc29213b73f8308332888ba76a4cf503f560bfd21705 \
    --hash=sha256:202dedd5cadb3e5dfd4d0415ab2fc5d5b44f4208de5308938e3e74ae222b638e \
    --hash=sha256:215777c62ce81c3b487cefdb6a41969944eb982309f91349ff3ca0323d6f17ed \
    --hash=sha256:27e539b4cafd5e03dcd32921db1b12dd72fe549dd06bae6d4d2a5b5838465f24 \
    --hash=sha256:28eb30bf4a52c1117406f45771038faa96f882fdeeeb0ce43b960a1dbc6c1fd2 \
    --hash=sha256:2bf9f97a6df69a5d89d054b8cf5257a0916096c479800715fbfe7974dbcb3a26 \
    --hash=sha256:2ca263643ae37998ae04d18e431df34d0d61f12b47640dab585f14b6dbe00798 \
    --hash=sha256:31db6cba66df5231dfd91d9f69188bec3fe6c8baae384e93a0ce792067ee2d98 \
    --hash=sha256:32cd049095135d2b69e824aea9056745a4aaaa9115a9febbc65584793665d0d0 \
    --hash=sha256:33a6d3c47f9655b481b2cdc1b4bf71c235e054e55663d3066036b6ce5fbe5165 \
    --hash=sha256:376ebf7d8aee4b7386b2bac31fdc27911e7e57cd0a88f1e038b8b149398ac008 \
    --hash=sha256:38397def2d794ffde9db80f63d6820253e61b17483112652a318355f51a56f50 \
    --hash=sha256:3aea95340825f5ff236e7b40f0b5602c2c77a1e95943f71fae34909834043d29 \
    --hash=sha256:3dc3372b3731b3ef23407fe06b94f640ef87a2bda242fa386033d5589c87514a \
    --hash=sha256:3e60b06ec7f9dc3e5f1106d12706514b6d6b92c3dc438fcdf4e43e65cc660d1b \
    --hash=sha256:3f699a5225094a5c61402984e2fc1eca20e940223e76767c88189efb0c313f69 \
    --hash=sha256:41c2eb569ebd0e1b02d30d361a46932923b193fe1b5e641fb4d547c75e218955 \
    --hash=sha256:4c0214c7da18a28d108aa7108c8a3cca8035c7911ec97ef9ec0827569c9a2720 \
    --hash=sha256:4d66bfd44a46eb88cff0287929a4193fb45166b6c1f84bb1b233cc17ece0813c \
    --hash=sha256:4e55357d1943673d491bbabb171c891704fc6a22441fea539e05a5c27a79ea3c \
    --hash=sha256:4ff0f575cbb14f30445858dcfdd751e043486f5290915df78a9818bc74042eff \
    --hash=sha256:5085f7ff7b1e890f279577cedeb8c628957869a340fa34a39f7f406500b3c916 \
    --hash=sha256:541a487a9ccd72b5e38f37f27b0ce78cb7eb3e336e7b5277d45463010c03a7a8 \
    --hash=sha256:562fe2a43b30e781848dce63d9080c15414c777c96df348c4342558338cc7bf3 \
    --hash=sha256:5d89e064bb12b40cad696cf4975e6da86f8c60f14cd06cb6c1bc0a7f5d01761f \
    --hash=sha256:5f04ae99c9fbb94c3197ec88599ed7db921f6adcddfe83687a74c7ead4037c22 \
    --hash=sha256:691da68ae5dd7c3ac77514357d35ece7b1ba8b5f3e6c92735198aa6159c355c8 \
    --hash=sha256:6e696297891b56ff0115f0665de6ad774e1e301e4f60745b8d5024001ae7c2f6 \
    --hash=sha256:6ede8595767e19d30a7e8a84a7d47bfde6176d45d194fed08dbb68d1584a780b \
    --hash=sha256:70d091f5c3a6177fac50c0da20181ce0e0c053f1e43c872d5f75bd6d9429c020 \
    --hash=sha256:7e2405196a8cfe6cd3e54172a54452dcf85c241eaf2e9dde7190d7469f7f5ef7 \
    --hash=sha256:81404c37e0344ebcf10aac127d33d35137e5dbab1daf9f3deee46188fd5879c2 \
    --hash=sha256:81682c227cc1849c4a6adf7b85274229073bb4c9d6ad5697222c695dcea5a8a7 \
    --hash=sha256:8cb734989420c18ca1b71a82da880e11988f5ff3fcdaadd669161de3e98794ac \
    --hash=sha256:930e7e58b33a4f9c39e7532d7a40147925cf3372baed4229cbebe0cf3ba9ce6b \
    --hash=sha256:aa37089795bd9701576edc2eb5849ce77a439eda9dfdfa47857449332cfa5292 \
    --hash=sha256:b6ae51708201f501a171b02419d0c30878a743c369c9054eb1289f0f8d5979e2 \
    --hash=sha256:c00ebe9a2f31151aade0db233dc1446513a95e92c39ce055ee097af0ae86be1c \
    --hash=sha256:c24c98fe1a113db287dfb1958771eafca97b7db812f23b7897c2a12b6b904c22 \
    --hash=sha256:c519e406287085f43aa0d3061936edf1ba51286093532f215315c6ab8ba92c3b \
    --hash=sha256:d19aec88857d2a52f99eefcefdbbb45921fb2f777bee5186a355a23d9cf8a0b9 \
    --hash=sha256:d2fc9342aad969b9a28490a4c3eaba94b35beb2d26e9a39b31d1430378aa71b2 \
    --hash=sha256:d79530b4c1af657d5620a1d21b8e39f2996aa06821d5564d05b22d6b8cd413d0 \
    --hash=sha256:db31cf7f617a51625f1473d8a66fc35dac159af8b28e80bc014ed3ee994a9fbf \
    --hash=sha256:dddfe650e7dda464d676c27fbedb5061f1ad05e1604627f54c770d7f799d36e9 \
    --hash=sha256:dde942b46ce20f6c4464cdf551f3293207f803f4e4354454eb1f5599c3eb1fa1 \
    --hash=sha256:dff5c70ed9789ccb0d97ff4a7da51dc523a255c4ec95df188fa5d44adcae4ea8 \
    --hash=sha256:e324ecf60f952d21dd11413b8bbed0951bbd99579a06fd06f28bfc37737cd373 \
    --hash=sha256:e3861eba31f8ea8663fd876166b032fd89179e42aa63764d6feb281f13f9eb60 \
    --hash=sha256:f04ada42bcd537adbaf8b7f3140237a204e452a88d0c1831cfce69f7d2e59f4e \
    --hash=sha256:f124954a32640dfb5c000d33028f48053930d7ff226bc74cde5fb316f9c6fcb6 \
    --hash=sha256:f28b5f2fa8154d0d97e97a664136f58d1639ca008d45d6e09e69fff24826abee \
    --hash=sha256:f3088eb80f58ed933c62d87128741d31e786edc862e23266d3c286763d646de0 \
    --hash=sha256:f47f23db2d70db39cfb714b64fd5df76595b51b2ec0a669710a78f2dceb0c3f8 \
    --hash=sha256:f4cdfe41149dcc5583a3b7a2f0ad433f75bb3afd1c7a7332e63df89b05e34666 \
    --hash=sha256:f818161d2302b3b3e9c75d5a1d0a5c5679e92e45cfec6432b9d5432dde5ff1f1 \
    --hash=sha256:feb7b1856f6ca805cc0e08739858f6cdfed8ce903390126af30343c62899a389
    # via -r backend/requirements.in
pycryptodome==3.24.1 \
    --hash=sha256:0003d83a044639d3f7442bb3282db83ab8cf0b3977bb44d4018aacc2f901e839 \
    --hash=sha256:03cc4a9be177c323425b1204884c1bae3195061d7348e27f6a150833a8e3bf1a \
    --hash=sha256:056071457f1a04b5857c42440b30cd7aa827f33bcfe6e2f9864ba1c1b67df28c \
    --hash=sha256:096ffa2fcaf5b98a370e58105ff9f866f5e23cca3736ac6eb95b1216775ad6d5 \
    --hash=sha256:1190c5fb29b1ef4ea22bb9bf981d99cc603a64d17482f7048c036cdc873e2898 \
    --hash=sha256:16ae982b46b5241e2db0f383482dda5315099bd84b418e2d28dc50387fbc96e0 \
    --hash=sha256:1c07b5d8ac5f89d7b80dbadf09e34b919f660238843922cfe060aa3f7930d793 \
    --hash=sha256:1f781f2d6c209d60353ca1d5ef4bde2c622a80c38b0508aa27d007ac6853ea34 \
    --hash=sha256:21fae00c354cfa3044d87539a7bfbfaa8ecda11a19a6eeeacdb934251edfd14a \
    --hash=sha256:250028005ae2c61faed72821672ea18037865d316f7a15385281d17ad31b059b \
    --hash=sha256:38c99da804315f7a13cdf51e48a11830bcb8c5c7c16eb5c98cc773b6cf956ce3 \
    --hash=sha256:3f9e74444c0ecbec7af232a95d282c74b114d53212ce075ed17b7fd7dca32bb3 \
    --hash=sha256:50dda0ca14d65af1a5d648847964df0709752e25b8955c8d3794a61af86748e5 \
    --hash=sha256:558b9233ff2afb42f92115ae9b4414d08c0e567790619e878cf72947d7c38a11 \
    --hash=sha256:58149f7dbebeacc05d89e4887f4a4f75c46b4a5859fba8c5e5a33bfdee0d0611 \
    --hash=sha256:5cac508283b5a1126945816613748a92395fbcdc70044b2c0cf2151caac5cdc9 \
    --hash=sha256:5f0036f664f5ae5f092a0acb8a8afc4b719f60f7c88aad69984a65e49b4a32a4 \
    --hash=sha256:67f6c39d36794a81a50af571eaba13838ad6740da20cfb3f227bbb5c532f72ef \
    --hash=sha256:763e9f1913ae54b8f109661a0916bfabc871e85636fed3ff55fcc6931f92285f \
    --hash=sha256:7cc28463049657362788e05785bc222765972ca5febd7328e8d85a295d001574 \
    --hash=sha256:7f8435faea51598cb3123c6d1d7055a4f5ba0f255966206637bcd86fa7a81578 \
    --hash=sha256:848971744559908a515e2dd96bffeb3ace6a2a411cd6cf1016cf84979b409ac2 \
    --hash=sha256:91c0a79c97bf0c24a608d29423c44c5463e26214b60a685d53fb4de3b69b7fc8 \
    --hash=sha256:93619c3117a8f14ea1267b427e465d152a66c89c3d3c643262070c05b2855aae \
    --hash=sha256:94e88c7672b71517d6aa3fc90ec183e6318e523b5f6438be565a841491fe88ee \
    --hash=sha256:96f602fcfdb9a381d152938da68cabfd4b956525a80730da4150af52dfcf5ef6 \
    --hash=sha256:9f8a311825b56b6d60169d75e71b68f11d882a77f1d1b042b8f35a80b4943cbd \
    --hash=sha256:a089e49fcaa978302447b2e63118b2b0f366a25e914c5d7ac8c30b3e5cc61e3a \
    --hash=sha256:a1144617199294fa63f03d0b18dc3bc438cf7bf5beb21c2975256a3d9a22d3d7 \
    --hash=sha256:a6ccffd6da4488319439ce9e90e694aff71631444f46fe1fbd4f7c7c12cd049e \
    --hash=sha256:ab77c93385095d1eeb89c81cfa1b47d8f1a0f8b20010b2f6083f8b692d4101c7 \
    --hash=sha256:becb84847713a9109c8a7e1e2f4997419a34d1b769bd747753a6025f62f85556 \
    --hash=sha256:bf8908252f6b3ff6e860e08a0f7606ea32417ae572c0632e136d3402cd88bccf \
    --hash=sha256:c00aa444033bac0379413728e92223c7e2f2b5b85fb3e9284fee19239b6ad8a4 \
    --hash=sha256:c728441838966e46b5f95cb0973975c85bff80b65686206ef37fef7611759475 \
    --hash=sha256:c96ad454e26aa7797d7b49094e9fabd1f1d1716231a78bb8c50dedd9052ac7e1 \
    --hash=sha256:cb980fbd4e16866a57af32df42bc88c75c6af8f59fdc5249e085343aa927a74b \
    --hash=sha256:d09d1a9334565a35fcc5866bd4051bf20a596d385c189d783cbd4913d30678e9 \
    --hash=sha256:e037624ee3b38339ee5b2d3942ef701b09a04307b59f337d732c6651b7859a2b \
    --hash=sha256:e08b5d918f4be5be59aa9534f55ae80e286ba3a28d5b8dcb3582850c7cea6105 \
    --hash=sha256:ebe1534c29606232c8da2331718a6051012b8ed584a3ea5f53a5e88cbf8e93c9 \
    --hash=sha256:f4bdc3f6b34cf9d05fce5b7ef02c48b767edf75679301f2658bc8f13f328faeb \
    --hash=sha256:f9f3231051f23c3779206de45f40396d571a69eabde2905947d5e89421d23acd
    # via eth-hash
pydantic==2.14.3 \
    --hash=sha256:1054f237f4d4733e5a30e1e2333bd33a2004ab9ab1510bd053a9a31bb48e232d \
    --hash=sha256:3f7b347782ab7e4cf4c798496ae3a82787d9f21ec12676a9c564355eeef8daa8
    # via
    #   -r backend/requirements.in
    #   eth-utils
    #   fastapi
pydantic-core==2.50.4 \
    --hash=sha256:0001d6920e3a5d92758cda460d6dc9f918a78ad6d5d092f1c8b5395e6b775356 \
    --hash=sha256:0574866e05f6adeecc520d87e87dd06210c0a51706341f6ef8421572f5a64444 \
    --hash=sha256:09450778e3ab58d3f565899fcfbf6c82926e31af29e28e799d1d50941316e0cb \
    --hash=sha256:0af56dbf8822ba9f4efcbbfdc15478f8b6fb08f1609860cb50aa2cc8476b3c34 \
    --hash=sha256:0b059a7968b1911be5a2d9a8234827ab0bef9d1e465d4b42da525894143550e8 \
    --hash=sha256:0ec20aca2b067369913716847f7dfe5f4dddf16a46965b7a70bbad5defaaba86 \
    --hash=sha256:0f87ae9db5ba8d8de40dcb93982cf8dd544e6552a80d3345af51941cc2146b80 \
    --hash=sha256:1239daaf063e62213ca1f34d96663900bd7510c42a786e843fd328af70e46445 \
    --hash=sha256:13b6dd62b5279f5b9d72f3bf918a35443ee8bd549241d9dc52d79a2c3b6d7016 \
    --hash=sha256:15bece43a02ad543c621c8305e67dedb5f27d378c5ba741e5a2c36523f8ef37f \
    --hash=sha256:16902a147b3da4840612164a5e67947104d63e978f7a57c395877a5e26690b9c \
    --hash=sha256:1afefe44ec042fbabfb4483ea258c04cf75ff4ff328d754f09b321fdaa232aca \
    --hash=sha256:1de7be9a66fc8536770481ab64a05aae5067c725f2b29a09543af00e6a417b97 \
    --hash=sha256:1e20cbde2b6deb33a51d08cd168454dd9044ec7d4474056f4d98d63f51578783 \
    --hash=sha256:2039e323acee9abfec1fb5f661776e8965fe5928f3b7f8431900a774cba5c317 \
    --hash=sha256:219114f8dcdcbe4720d82ef016b1287ce5a0a67d7c69ca61524eb72e82aac344 \
    --hash=sha256:22e874666bdbd96d6bf629d32cd8ab376fedf1fd62585b52a42b9fa9fa6c20b6 \
    --hash=sha256:23a9ba564b2db709ff16eca990992ba95a19069972b34bff87c81d4b473cd755 \
    --hash=sha256:25e7e1080f9f7ce7cd9d114b31470ce912771bd02f38c824721d3c35d312abff \
    --hash=sha256:26cb012c4b8ca9f847bd0ac15978bd3d0f55b050bfbe6c47355edfc7e945029b \
    --hash=sha256:29358a8ca74e7d81158d14e2b10c904bd18773293ae3788716c0626fe0342347 \
    --hash=sha256:2980a701be88f9128a7470189fa3bcda5387f76c298a6f8e000fc29eb2a6f4e7 \
    --hash=sha256:2a60ec2a57ac3ef3767e526e9bf706ec75aa3d79c4ea134d9d4fcf7c62a297a7 \
    --hash=sha256:2f42584e5785385f681163a42506cab0d51295e17599a648396c52a7046c1372 \
    --hash=sha256:2f5cc5bcb94063fbbdfd285a2b302da34af07491337c10bb35de1d5220fa1583 \
    --hash=sha256:2f6767122b37c780bb756a720a4eef2bc6a050a0a1143428834b3cbc89448bd2 \
    --hash=sha256:300753f71c73302e218124baf995f00058e085cd01869bd9610bcbd0bd4500c1 \
    --hash=sha256:30d4dc35bc0eea52202a90b3820445ee0072c820241bfa710a623a078c9b267b \
    --hash=sha256:32a991aebd165f227b7c7c60bb9d66c2c7de9c24308552da264c9938fde0f8d6 \
    --hash=sha256:32d6dda86383645ec428ea64dfc277036f5cbc60a72238eab28b91a3fdb9a113 \
    --hash=sha256:33b21f69540a12c2053cd1d95766d8bd9667a3897f7c712a642de8aa37eb0865 \
    --hash=sha256:39f489ce31272073e6e146f6781690f9c1ee8c126836e6403361ef91154d89fe \
    --hash=sha256:3a48a5254d15a0ad050318bfc7a9566d4ec740118187e8f303e47a6840287eb7 \
    --hash=sha256:3b8ee2589a082739c522c1fe4be227412fcf108b903abb6672ae2f5570558882 \
    --hash=sha256:3de6c2a4df2af0ac9ab4dc1488746fe8b1a90e27955d870d9edda3187d20092b \
    --hash=sha256:3e0b395648c6cb871bceb2906907f255dc876ec425f2d5b024e129985cea8519 \
    --hash=sha256:3e547ceec1da7382f01f9e13963023e53367a71802c88778b21b9645a077cbdf \
    --hash=sha256:41b2cd8b29dbb5a4c9828a70f50d1abfc92011115c813213d3a91205c6f731b3 \
    --hash=sha256:41f4f8ae714e4fea1d635880f8a1af715ecf080eed4d13c5b04a0f3210f9c61a \
    --hash=sha256:474f7e598c7902165662a5d5160d3fce31037890a2975a9871ebf7c05862300b \
    --hash=sha256:477af785d1846e4e96bf56983b92ea7553aaeccdeb8acdaa55c7cee9eda0ae32 \
    --hash=sha256:49eb1241a969a5994db6880c18c012b6cbe2340343d8f529721571806583e500 \
    --hash=sha256:4c29b8f2d6417069bb1f257e6b9113f5d64dc2f554cc200ea90b4fe2c5cdb733 \
    --hash=sha256:4eb15be588407148ef5937dc8d9256a71f6b115e6cddadb7aa20b6ee384680dc \
    --hash=sha256:4eda7e3fdef382b7d4492745988a5baaf6953923a337f8b9dde5f76fa8afde20 \
    --hash=sha256:523466eba8ee10f7480f3c2057563145978011c583130d2cc01fb1e7af808e25 \
    --hash=sha256:57fa0a9490785139f1a4e4f43891830d55dfe4408845c0c9cb5eff4aeaf75f69 \
    --hash=sha256:5b26e5f1793b96cdc60242bf38da86ff24a27a708aa396214cac9b534bf571c7 \
    --hash=sha256:5bc1811ef2b4d4ba63e8e452f6e332b6374bd1d2cbbfdf66826c8cb1f71dd10d \
    --hash=sha256:5c074454dc6d4f6f4ba6561a56bf33a14db7651d882a5a5321ba3ae8868e082d \
    --hash=sha256:5c1013647be741647895c102831dcf79c34209662dbb683df9efb864417ed7d5 \
    --hash=sha256:601fce6cea9ddeaa85329e12e7f351def38d233075f42a3012b9c48071b02941 \
    --hash=sha256:6118e5a5550e36582e19bac1a403711a748f9f18251b054c326d3db02aaa7a18 \
    --hash=sha256:629eae995185540406e3635df5d5cf1d44f19ea240840b835d3f44541ff694d8 \
    --hash=sha256:6348ad12fa741bcc9c2f173e99fbf27cbc038826d8c31a4a7d836eca27878ba2 \
    --hash=sha256:65376dbe1ab4dbc768ca2b72b7c13993562c035f5925fd3bc7ff9c8c585c515d \
    --hash=sha256:6619d49a89a15cd04334f76fec530c155923bfc60da74ff5d815a52629e1aa6c \
    --hash=sha256:664e74848c2f5fc27db8505fe24e1ecd3ac669412913bf73d176916f86cc08e2 \
    --hash=sha256:67f7cc397e1d5556a801d1cba74de0d27d827eb242e6c036c0ca273c745414f1 \
    --hash=sha256:696613a0c0e7b2b35356e389ba4195ce20cfe7a2fc2e992c87d974d973eabec7 \
    --hash=sha256:6c5687b59b6ba0f663c4f2f15470f68507d6b45ccd3a19ee6d224f95cbee70d8 \
    --hash=sha256:6c7d7b0b596319e9ce79ef96ce57a14054a2eac629c0588a0539187a218be799 \
    --hash=sha256:70dbc9f83c41f37a4faa62dae5203853847223a891da446f48ef2efcfd5df806 \
    --hash=sha256:71395a43da5584bb70556f380387e15f845c0dcf76373c1afbfa0025737576ac \
    --hash=sha256:71ade6d2e445839350d589ff99bbddfde16f3f32db28da5c894a09f99c8b2a03 \
    --hash=sha256:71e03d2ea1a221d020cfc5b6cc8bbbedef23a06704c70fcf4d0afb42965b22d1 \
    --hash=sha256:7210398a1607ad607dc73196e575b3148b00a333cbb602ddbe1b60ba54554f43 \
    --hash=sha256:7472c39480ccc11dda69a196d1b7c7a6b48eb6594b77f05d945599d3e47f731c \
    --hash=sha256:7646353a5a7c553c04167aca628e2550b538f492765b03ccf34321a560acc43c \
    --hash=sha256:76e0065998159244ff4c097a6c05ff08019c6fbb6e597a85846e73044f0215b3 \
    --hash=sha256:789a6453e5ffd18a7ab6b8c3a0dd8403053829197ec258ecb90c604c21ffcc99 \
    --hash=sha256:789f88dea57841cdebef392b5d6e90444d767117e9ff2e0d9172df5c9de6690c \
    --hash=sha256:7ac2769a7ddd661e07e26c12220adc31b17014c48234b2a5a88993b8d4109e09 \
    --hash=sha256:817953730e4a73a09008b010c4a42396cefe799616a22df2ac21d3927b3080cf \
    --hash=sha256:83d2beac85b757bfc404c5c0612df51c4ef33bbb7be65cf4a96b4da7cbc4ff4f \
    --hash=sha256:86c7c4615634b5c57a79770f5b738354e45ae219a89949aeae84f19169a05283 \
    --hash=sha256:8923fcd49f875e8a0448d7223d1fdf1a9973ae2d1f20d4158753ceb8909facd2 \
    --hash=sha256:8cceae48ae7f94990c2f4e36291e9ec9868735e8b0f19e4489a17b0422338466 \
    --hash=sha256:92f8f63df729061bb14558ed740e7a222f6e2aa6c2e6a5bcfb4e706676562049 \
    --hash=sha256:930ad463d3fb7a340d323bcc496ec32dae469ec9974c29ff569f19806b6b03b4 \
    --hash=sha256:94733cb447c37b0ce6f71b39ca1288d5f966a084023a5617b4cc35a852586859 \
    --hash=sha256:9be1cfe715ecaa060ffd5d599ef410b94ef2697a0eed4cee562f788a2aa2175b \
    --hash=sha256:a0c5210d038418a115e7cf8706bfa611bd14add2f5787274dba45aadca3155e0 \
    --hash=sha256:a2f8716344bbbd10443391be0b1f2003b34949e3c4e6883005c2bc498ab6b64b \
    --hash=sha256:a4bb174bd65f795c39ad6642d9d5bdc43351b306b7d0a654ab0d0abb38be245f \
    --hash=sha256:a70d5effebd81ebd8e15a8aabdc7980832367b2b00c36543bac378977004cc80 \
    --hash=sha256:a9ee990bf2cfbd81574c5d4f9f6c9d480a14b5b43d2c4f2ca13f4c6f48089394 \
    --hash=sha256:ab2822bcdcefb54d1e8ca29f5e3ec3afe160fb794bb3a3a73b09d11ed2671104 \
    --hash=sha256:ad92d255a165cde5f9882ff69699eaf5495e0a1f32e97566bbbb80f11e46781f \
    --hash=sha256:aead3b74b68396bf0feab5d57e050b730ded7df55853c1e048a87e00aaf033c6 \
    --hash=sha256:aeb2e123cbf978a905e9f55155c1b8316fbbfa7cf64d04521fe174bab302d100 \
    --hash=sha256:aec3c2d741a8e3ee993de7f95f37afb51e31b169c95dbd29da4cf6688f340914 \
    --hash=sha256:b0cdb655fbd1562c2dfc9986f9103a106f7058cd0915afc6e656d4b1d73f3387 \
    --hash=sha256:b26f39a5be3cd91a2035818be3d0ffdf5282c3e1f5f53d3b80b7024021acee52 \
    --hash=sha256:b2f2d13239487cecaae98c9f4d5904ad0737643cdf8873c88ec6a78b12214f20 \
    --hash=sha256:b300a30304c4c6aeab03ed06809819d9eceacdd58441d3c7dffe41edfd006091 \
    --hash=sha256:b42f64825f5d750228f08318a9bf4d723b7ecb4c472aedcb3013c3ec2dc1f949 \
    --hash=sha256:b67d38e8bb0ade7e6e84575e4bb153fab35b122458077273aeb08fdf12be9d2c \
    --hash=sha256:b867f9fd183d76977f810c626d539265183c25b2284762893a31e8d6cacc81c0 \
    --hash=sha256:b99bed995ed7c41515c11fe2beb86f8a6cc298e5537cae2f736de2f982f74ef0 \
    --hash=sha256:bd46bcc28ed85d3cf71581b42d90b4ebd1f2062f81879519fed209f8a4d1cfc6 \
    --hash=sha256:bee28aab5a580eec673f7b68dfa8dece3dd37bd207ef8d22fafe23a8e9837296 \
    --hash=sha256:c04e9d920e2674f54651fd260a15c5d2843526c73d5242ee4311325ddc9573b3 \
    --hash=sha256:c4c5a1770ecfe8bdb6c6f09f8d81ea4de04f7efb012fac1efa4ad315dccc1fd1 \
    --hash=sha256:c733087ecf7dde06b1d071679bfd5f3ba03266ba77814c1c7253bc48c9adedd9 \
    --hash=sha256:c813ada7a651193acda85b6bc1cf12abd4b37cd25c7c6a75d7183512cc374969 \
    --hash=sha256:c81d98e27d9d9261909dcccab1ba5d6ea1c98b0bb9470e368604614fd1d36ddd \
    --hash=sha256:c81e35862aced259177a537ce1a6264c3a97bae1ced184ca9dc10ea754563688 \
    --hash=sha256:c856e439a9d54d514e81a7131229ba151cdf81df7c408e0f6c89340e5003dfe2 \
    --hash=sha256:c9e70012926e97069cdd09221861aff412aa94e4cac2e019055cdb79485b150c \
    --hash=sha256:ca83a32b2b41653d89f09a3d22b770bca96da72273bef8f7a68136bdd1e8b823 \
    --hash=sha256:cbf0777d54672990b10cb8ca9b0523499e182d7e2ea39f86b138519a902aa601 \
    --hash=sha256:d49127f137f871cde3c5650af33bbbdcee02679dae76e020902fa106f522b8ae \
    --hash=sha256:d690121e80ab16e623415351ab24713534d4e500b3cadff216409cb6826063d4 \
    --hash=sha256:d6a166978f22f10cb91413f70519861605219346decf65bc79008f9257c94afe \
    --hash=sha256:d6e3485a5e5c01fb5339c1ee3d4b9e21e2135a2a9d44caafb71acd994487ee7c \
    --hash=sha256:d7d406709ae924cf0b08b8282ca2f0e1c90526911d93bc040557cbc83b74c55f \
    --hash=sha256:d8201c9f9035520cdcc7dcad383b039ec8123969b87e01cf27c3dd883c02313b \
    --hash=sha256:da779ae50b46f3f7d1e1b5f362fdc0ad376a49fd55f6f3122dc2b6149936cdf7 \
    --hash=sha256:dcf2c7eaaa4cafe8e49b017e5bb49e76e084ab6f0cd712ee4019c812b5cf68b8 \
    --hash=sha256:dd8bed00731a21e3106e5dd6bbffb6c775a2c0bbc7c0c9face534d830057bdc9 \
    --hash=sha256:df1c174796cd63eb6b139f7daf783affe1f3ed659605850e843b24764c21bfc5 \
    --hash=sha256:dfcf6e51000b34f7026322cd9ea9bc340d745637e27e0bbc22f504b4f6b967ee \
    --hash=sha256:e498900bfbf7ddddd862f810440c09e9b81674739e8a11d619b40906dccd4a9a \
    --hash=sha256:e512c75ec5cf4475c1aa50ad975ecdf253f4963b06e152e1a11edd6de4010753 \
    --hash=sha256:e5bd109d095aaae989a0463d5ef0fcc43e9ddd5de125e656d3c119a79e466380 \
    --hash=sha256:e6b4b08d09054310a4dc389fa61ee22a7a5a292cb23ab8a985136ca8828bf924 \
    --hash=sha256:e6da138a1ecc1341c8b788a5ee822670b03788e1f5decf7af9d461de6e508b8e \
    --hash=sha256:ea2f61b0bc12f3592288503961b764579dea0658852d96a0b3d823614d808821 \
    --hash=sha256:ed9c0b6f236648dbf30d57e9f57e1f74878caafa04833a19f529b5ba5164b7a8 \
    --hash=sha256:edbca8789fd10f0de534b660a6b4c71f1fd18039679c918dad392ab044bb37e4 \
    --hash=sha256:edc17549ab592e33cfcaf285f047bb75fcd98f608aa9309af1187fd736ce9641 \
    --hash=sha256:ef8a9ddb2e2a4eae4abb72dc0710eca6c2726779b0664bd10c3ce9fcfaed8c4e \
    --hash=sha256:f08ee8248aad2d054e5bc4c73554d4505464698f6d754f16198dbc5764e9821d \
    --hash=sha256:f1d62fb172db35c6478c9323da34ff37d1f3d37d7d44337a9d94ba8c583e5730 \
    --hash=sha256:f8fd23653a252cefabea11cd041efd7b80bdf403e43a36dea53f9cb0aaa21f0f \
    --hash=sha256:faa4e96385c820ce9d7f7a623486e23d4134ae3c9ba2071e44e0ab5a5a5002c4 \
    --hash=sha256:fb2bb5b557080da398b866408117d98fe9731a12334afd0cdff221b458cdc5dc \
    --hash=sha256:fc04affef30be98c1f36f0c422a4061ef618fdc1dde79f5ad5458dd496fecffa \
    --hash=sha256:ffb616d8d55965839670301dc3bae3abacff560a7e137a89056058a8a9da4d96
    # via pydantic
python-dotenv==1.2.4 \
    --hash=sha256:42269a8a5b3fd54ffa6f3d84b18abed50064717576b4ecf03dc4a55d8aa04fdc \
    --hash=sha256:f0d53e69935a851c0dcc78f3ab7aaccd8cabef0b92382b576b824212902873c0
    # via
    #   -r backend/requirements.in
    #   uvicorn
pyyaml==6.0.3 \
    --hash=sha256:00c4bdeba853cc34e7dd471f16b4114f4162dc03e6b7afcc2128711f0eca823c \
    --hash=sha256:0150219816b6a1fa26fb4699fb7daa9caf09eb1999f3b70fb6e786805e80375a \
    --hash=sha256:02893d100e99e03eda1c8fd5c441d8c60103fd175728e23e431db1b589cf5ab3 \
    --hash=sha256:02ea2dfa234451bbb8772601d7b8e426c2bfa197136796224e50e35a78777956 \
    --hash=sha256:0f29edc409a6392443abf94b9cf89ce99889a1dd5376d94316ae5145dfedd5d6 \
    --hash=sha256:10892704fc220243f5305762e276552a0395f7beb4dbf9b14ec8fd43b57f126c \
    --hash=sha256:16249ee61e95f858e83976573de0f5b2893b3677ba71c9dd36b9cf8be9ac6d65 \
    --hash=sha256:1d37d57ad971609cf3c53ba6a7e365e40660e3be0e5175fa9f2365a379d6095a \
    --hash=sha256:1ebe39cb5fc479422b83de611d14e2c0d3bb2a18bbcb01f229ab3cfbd8fee7a0 \
    --hash=sha256:214ed4befebe12df36bcc8bc2b64b396ca31be9304b8f59e25c11cf94a4c033b \
    --hash=sha256:2283a07e2c21a2aa78d9c4442724ec1eb15f5e42a723b99cb3d822d48f5f7ad1 \
    --hash=sha256:22ba7cfcad58ef3ecddc7ed1db3409af68d023b7f940da23c6c2a1890976eda6 \
    --hash=sha256:27c0abcb4a5dac13684a37f76e701e054692a9b2d3064b70f5e4eb54810553d7 \
    --hash=sha256:28c8d926f98f432f88adc23edf2e6d4921ac26fb084b028c733d01868d19007e \
    --hash=sha256:2e71d11abed7344e42a8849600193d15b6def118602c4c176f748e4583246007 \
    --hash=sha256:34d5fcd24b8445fadc33f9cf348c1047101756fd760b4dacb5c3e99755703310 \
    --hash=sha256:37503bfbfc9d2c40b344d06b2199cf0e96e97957ab1c1b546fd4f87e53e5d3e4 \
    --hash=sha256:3c5677e12444c15717b902a5798264fa7909e41153cdf9ef7ad571b704a63dd9 \
    --hash=sha256:3ff07ec89bae51176c0549bc4c63aa6202991da2d9a6129d7aef7f1407d3f295 \
    --hash=sha256:41715c910c881bc081f1e8872880d3c650acf13dfa8214bad49ed4cede7c34ea \
    --hash=sha256:418cf3f2111bc80e0933b2cd8cd04f286338bb88bdc7bc8e6dd775ebde60b5e0 \
    --hash=sha256:44edc647873928551a01e7a563d7452ccdebee747728c1080d881d68af7b997e \
    --hash=sha256:4a2e8cebe2ff6ab7d1050ecd59c25d4c8bd7e6f400f5f82b96557ac0abafd0ac \
    --hash=sha256:4ad1906908f2f5ae4e5a8ddfce73c320c2a1429ec52eafd27138b7f1cbe341c9 \
    --hash=sha256:501a031947e3a9025ed4405a168e6ef5ae3126c59f90ce0cd6f2bfc477be31b7 \
    --hash=sha256:5190d403f121660ce8d1d2c1bb2ef1bd05b5f68533fc5c2ea899bd15f4399b35 \
    --hash=sha256:5498cd1645aa724a7c71c8f378eb29ebe23da2fc0d7a08071d89469bf1d2defb \
    --hash=sha256:5cf4e27da7e3fbed4d6c3d8e797387aaad68102272f8f9752883bc32d61cb87b \
    --hash=sha256:5e0b74767e5f8c593e8c9b5912019159ed0533c70051e9cce3e8b6aa699fcd69 \
    --hash=sha256:5ed875a24292240029e4483f9d4a4b8a1ae08843b9c54f43fcc11e404532a8a5 \
    --hash=sha256:5fcd34e47f6e0b794d17de1b4ff496c00986e1c83f7ab2fb8fcfe9616ff7477b \
    --hash=sha256:5fdec68f91a0c6739b380c83b951e2c72ac0197ace422360e6d5a959d8d97b2c \
    --hash=sha256:6344df0d5755a2c9a276d4473ae6b90647e216ab4757f8426893b5dd2ac3f369 \
    --hash=sha256:64386e5e707d03a7e172c0701abfb7e10f0fb753ee1d773128192742712a98fd \
    --hash=sha256:652cb6edd41e718550aad172851962662ff2681490a8a711af6a4d288dd96824 \
    --hash=sha256:66291b10affd76d76f54fad28e22e51719ef9ba22b29e1d7d03d6777a9174198 \
    --hash=sha256:66e1674c3ef6f541c35191caae2d429b967b99e02040f5ba928632d9a7f0f065 \
    --hash=sha256:6adc77889b628398debc7b65c073bcb99c4a0237b248cacaf3fe8a557563ef6c \
    --hash=sha256:79005a0d97d5ddabfeeea4cf676af11e647e41d81c9a7722a193022accdb6b7c \
    --hash=sha256:7c6610def4f163542a622a73fb39f534f8c101d690126992300bf3207eab9764 \
    --hash=sha256:7f047e29dcae44602496db43be01ad42fc6f1cc0d8cd6c83d342306c32270196 \
    --hash=sha256:8098f252adfa6c80ab48096053f512f2321f0b998f98150cea9bd23d83e1467b \
    --hash=sha256:850774a7879607d3a6f50d36d04f00ee69e7fc816450e5f7e58d7f17f1ae5c00 \
    --hash=sha256:8d1fab6bb153a416f9aeb4b8763bc0f22a5586065f86f7664fc23339fc1c1fac \
    --hash=sha256:8da9669d359f02c0b91ccc01cac4a67f16afec0dac22c2ad09f46bee0697eba8 \
    --hash=sha256:8dc52c23056b9ddd46818a57b78404882310fb473d63f17b07d5c40421e47f8e \
    --hash=sha256:9149cad251584d5fb4981be1ecde53a1ca46c891a79788c0df828d2f166bda28 \
    --hash=sha256:93dda82c9c22deb0a405ea4dc5f2d0cda384168e466364dec6255b293923b2f3 \
    --hash=sha256:96b533f0e99f6579b3d4d4995707cf36df9100d67e0c8303a0c55b27b5f99bc5 \
    --hash=sha256:9c57bb8c96f6d1808c030b1687b9b5fb476abaa47f0db9c0101f5e9f394e97f4 \
    --hash=sha256:9c7708761fccb9397fe64bbc0395abcae8c4bf7b0eac081e12b809bf47700d0b \
    --hash=sha256:9f3bfb4965eb874431221a3ff3fdcddc7e74e3b07799e0e84ca4a0f867d449bf \
    --hash=sha256:a33284e20b78bd4a18c8c2282d549d10bc8408a2a7ff57653c0cf0b9be0afce5 \
    --hash=sha256:a80cb027f6b349846a3bf6d73b5e95e782175e52f22108cfa17876aaeff93702 \
    --hash=sha256:b30236e45cf30d2b8e7b3e85881719e98507abed1011bf463a8fa23e9c3e98a8 \
    --hash=sha256:b3bc83488de33889877a0f2543ade9f70c67d66d9ebb4ac959502e12de895788 \
    --hash=sha256:b865addae83924361678b652338317d1bd7e79b1f4596f96b96c77a5a34b34da \
    --hash=sha256:b8bb0864c5a28024fac8a632c443c87c5aa6f215c0b126c449ae1a150412f31d \
    --hash=sha256:ba1cc08a7ccde2d2ec775841541641e4548226580ab850948cbfda66a1befcdc \
    --hash=sha256:bdb2c67c6c1390b63c6ff89f210c8fd09d9a1217a465701eac7316313c915e4c \
    --hash=sha256:c1ff362665ae507275af2853520967820d9124984e0f7466736aea23d8611fba \
    --hash=sha256:c2514fceb77bc5e7a2f7adfaa1feb2fb311607c9cb518dbc378688ec73d8292f \
    --hash=sha256:c3355370a2c156cffb25e876646f149d5d68f5e0a3ce86a5084dd0b64a994917 \
    --hash=sha256:c458b6d084f9b935061bc36216e8a69a7e293a2f1e68bf956dcd9e6cbcd143f5 \
    --hash=sha256:d0eae10f8159e8fdad514efdc92d74fd8d682c933a6dd088030f3834bc8e6b26 \
    --hash=sha256:d76623373421df22fb4cf8817020cbb7ef15c725b9d5e45f17e189bfc384190f \
    --hash=sha256:ebc55a14a21cb14062aa4162f906cd962b28e2e9ea38f9b4391244cd8de4ae0b \
    --hash=sha256:eda16858a3cab07b80edaf74336ece1f986ba330fdb8ee0d6c0d68fe82bc96be \
    --hash=sha256:ee2922902c45ae8ccada2c5b501ab86c36525b883eff4255313a253a3160861c \
    --hash=sha256:efd7b85f94a6f21e4932043973a7ba2613b059c4a000551892ac9f1d11f5baf3 \
    --hash=sha256:f7057c9a337546edc7973c0d3ba84ddcdf0daa14533c2065749c9075001090e6 \
    --hash=sha256:fa160448684b4e94d80416c0fa4aac48967a969efe22931448d853ada8baf926 \
    --hash=sha256:fc09d0aa354569bc501d4e787133afc08552722d3ab34836a80547331bb5d4a0
    # via uvicorn
regex==2026.11.15 \
    --hash=sha256:03e3e31271f40e17f038e2810014a15b3e9b0950c8dac5ca910a3375ffc7b112 \
    --hash=sha256:058e6aa045d02985490d6622b986cb7db25929890384faf642233539439b804c \
    --hash=sha256:0a24a03358c429457365e600ad639ca6111b61a6275dd2756b4e02a792ec8477 \
    --hash=sha256:0e1cd15586d8afa75a925f1837ad347e61e3d32d9bbe0b0e63edb194b4d718c5 \
    --hash=sha256:0fa62f316890f582ec536aa4e993b8e3679d493b45d87de77b59e9df2325ad28 \
    --hash=sha256:119909bbaae76605210572042196de125e261037f915dec273af3b13fae65c06 \
    --hash=sha256:14feb390805c099e16bf7d37e5f574068eeac59c55336a76d0c1c6f7388b2510 \
    --hash=sha256:150f52dbcaf759d94c73a61dc31ccc60eb8a552acafa43e99e3ed76405173170 \
    --hash=sha256:19989877c737d3f648a6addd2cba45b2698b895cd15ac37388eb4af48b6af819 \
    --hash=sha256:1b34d1f63493a14845e70b72a53eb6b1542f63c44cb615ecf2fd68ec470ed489 \
    --hash=sha256:1bdcc15a5e10be63a05f6660ac28679f7ab50cd48d8a53c9328b030d2bc36060 \
    --hash=sha256:1c3c89fbbb08d2f75e36179d27154e867836656a9ab57616aaf8042c089c0d20 \
    --hash=sha256:1f05e0ea23b59b4a69e08498c6d2b58eb94719dd1966e97b73e4c1df1604db38 \
    --hash=sha256:20a86cd29d0323feab48ddb630cd7a48e66355504e6f4661329f11a931ed58f2 \
    --hash=sha256:20fb02e33c0e3c0a265d1b767c359c92d0df9292292c280ff67ace49e3e05467 \
    --hash=sha256:2388100a73abc2205b22b37f292661bfd1b221be0fde996e5e4f1ad272335471 \
    --hash=sha256:259abe2f6d24a87928715f758f55ad8bad58f02c950447cad42f46752cd96c66 \
    --hash=sha256:2ade9b8a36259183539c2eb82cc163ebaac1c38d14b4a30da9433295a4610dc0 \
    --hash=sha256:3232156a2b62a063f21aa155154e9cc943ca05eeae1d1a00dca7910c7cc1976c \
    --hash=sha256:34fd5add8dedc9b1de724049951e3835afddc21cc43e2741cdce6e1c92b88b81 \
    --hash=sha256:37f839f3a65368314d232376c754eee726ce4a34030c18247c76d238ef0ff249 \
    --hash=sha256:3a16f20dcfb68ad67bcc326757facad9b3e922693409c1c8c0deea3869e70669 \
    --hash=sha256:3b896ba13443de0048e7adc18632ea04a163641a77e977a010cc178f45b2352c \
    --hash=sha256:415ae840ea09b36e40fe602d65a84c2fec12a5bff845d932a6cc863c94a60b96 \
    --hash=sha256:42f9f6d0f3698f8b32cfe45b03cbd1830a7c203c9930fe15a1516ab9dda19c36 \
    --hash=sha256:481626b285706374a83f7ce569f2d1a0c640700a569d5ca54dba1d2668e03a04 \
    --hash=sha256:49ca893a13a1fb68fcec24ddf19e8c8dfb13fef697c1ed9d65711b5881d03180 \
    --hash=sha256:55db42bd5d8de089e2ab3e5ef48a83c013fa6eb81cc69e3e124556762b61cff3 \
    --hash=sha256:5607a1d49b4ef9d4a61de1a84902a09e4bd6619be71712d7c32381292ece5063 \
    --hash=sha256:5de7aeead82b6f40ec8524555bcbfdf21824ac97fd8e219598008befba56fc91 \
    --hash=sha256:66a49a7a63c0d77d0abe20edcc2d9466c8bb7b6a78d77c61871c768d6894f72f \
    --hash=sha256:681e92c0de78a5124e5a2e53788538c7acba4c8086d90623fc8101840583d40b \
    --hash=sha256:6dace895669eb1a4e4c02ffa6595fc4f02873de53f88fc21e70d41c4451220a7 \
    --hash=sha256:7011045ea36d3d642ae5207f2f80f0486f3495f6107326bc1d9a9c68b2ba9f72 \
    --hash=sha256:702089e41de56efc2cf4a690dcdc6c16e80833bb336eeee70b61c147bbb608f4 \
    --hash=sha256:7288fae326a15b1ea57c6b07225a1b6e0b68def5dbe7670651a35e4af61f785b \
    --hash=sha256:74e0b34c79b7c27e47d5929e565ab703a2149e89c5d50d99e06e33410ff29394 \
    --hash=sha256:76d4a6f241bd25e915ee292722cd06610d417689d11f9b1080fcb3693952fe6c \
    --hash=sha256:7848463f856954ca7991c076cad16734329596417e8ed266b1753ac09dc51097 \
    --hash=sha256:7912578bc32a25cde9648f35ef00e064464792980f43fa0a690501277e33042e \
    --hash=sha256:7ad141cdbb94ee48a9128b7118bf82b4df2b80f3b3caa22c36045da49e765481 \
    --hash=sha256:7ddabafb036132a20a8868637bfade62a98e5edefc574a52a91ce73961bc4e47 \
    --hash=sha256:7e0562f26fbe338b614691a3ab7040392b17c5ed1cb26e04032c9c1a874b0040 \
    --hash=sha256:808be73b8fcb4bc9f1996ce0dead2e49aaeee0cd11db0691f7b63eea7c0f8448 \
    --hash=sha256:81130194b54191230abe0bc57f15f70f18147d1c1c7c237f85e6a2425c1c0445 \
    --hash=sha256:81a0a8a2cecab76abc0fbb4d50f849d004a6128accb32d77109b92e8324d4272 \
    --hash=sha256:82abe7618741745c83a8cf3f0decc4605c3bb5a2b6e1bc5e7412be01ed10eabb \
    --hash=sha256:8721e5331ed77ddc52e86e2f3111840e58e3182bb049195fb632c441e8ed853b \
    --hash=sha256:88da86058c8ee083aa4ecb8c73bcbb46e388a34a4d548b73c834e77409a445a1 \
    --hash=sha256:8965eafcd408db9f44d7ae9debf052dfbad3748972510bc1c7e2d6241645a3bf \
    --hash=sha256:8a194defd67c120d7dfbd8459b9d98057bdcd03a8466b977d4d237a526c053a7 \
    --hash=sha256:8a3cb0651bc61270f3db6f733a277a9c1bea006ab9e0bf17d5a1ae36ea55def6 \
    --hash=sha256:8ba7541b08666615b6a5348fb9b2553dcdb7b6543089f318b77135667c3a7d43 \
    --hash=sha256:8f1c6871464b8da493f1f6828f1073725a0e9cbaacb1181a3334e65422c062ef \
    --hash=sha256:930c3244a9128d9546c50f9b03c01c22b3674bf006fd8830f2581e74bb5f1105 \
    --hash=sha256:958661f35e8f260fea889a9a4b42db0e2756f85971c8f7371d9059cfd1997f70 \
    --hash=sha256:95cf02fb529fdda5f9414303e3a9c0e1807bc4a00ae5b0ac214e66812fa175aa \
    --hash=sha256:99e61a4f575b3439de59de524bed94d144b22a11877407c81c702ce98fb4e1d3 \
    --hash=sha256:9a7d15f046e1ea4be447749462ad588effe5fe4c6e26271649385d89767d6e9b \
    --hash=sha256:9d304418a1de575974d85c1d3b4ca04b8371d18cbe55c9f953fbaebcb61741c6 \
    --hash=sha256:9dee9001be6426e1ca58411e5b77dbf297d89cfe4f1d3abe78595ecd912adba7 \
    --hash=sha256:9f94950edcaee1925e1e9ab11d1b458029d525f42b32eb8014c93ead19a22fdb \
    --hash=sha256:9fc28a3e2f8a1d6930dcdbefb31a80a82caa86619980f147d5bfeca30eae76b3 \
    --hash=sha256:a489fde13c1f49325ff8b3f4ac2138631edd093c02dfbfa31921cd8a478e8aff \
    --hash=sha256:a99aa9a355ebe33cc7a68e6651c20712f338fa57a8e8cebd782e4208543c3b46 \
    --hash=sha256:aafeb64c8569d69edfbf772feba49d2a001d3dca0f43e6a71e3735587ecb8222 \
    --hash=sha256:ac637b5ad26f868091fd939426dc5aa4b75237c2cc72196cab756a861abd107e \
    --hash=sha256:b22436339fe2fbf5e932f4b187dd1244663f05fe96d255c11c0cb1adaaa13576 \
    --hash=sha256:b2bc7e596c7fd46f303a42ce40b4e9c08fdd37f431695052acbee2e7ac7db6ae \
    --hash=sha256:b55f41770984827e083808892b25022b618a74e228887bdfc51574621dcf96e9 \
    --hash=sha256:b569ef5adf7dc957c24602b243cc3af6f4e8fc80d688d528ec478b4164f3f1b8 \
    --hash=sha256:b90e34261f0cc8ab174602a86bfc0b9b89825ba7fa05b996a1c97a1426730267 \
    --hash=sha256:b9aff8d89f72818646f192632c8249f3848a23d2c9527360de356d6025c5bcee \
    --hash=sha256:bbe5efba8a008a2a684173286be44b85b2cfc3427107662440903ccce6ec00d5 \
    --hash=sha256:befb860301d5c4736e0cdfabbbe2ea5887a7a643594f5e32c59d9a28f94a5f75 \
    --hash=sha256:c2873cc9abe12d0ad55e4ff5b616856c2e1b764f39d58e931038c06b37e5a7f4 \
    --hash=sha256:c487f7832327bbaf68d66b47e8848586e2d07ceb0028ba71a42cd5ec10585bd3 \
    --hash=sha256:c56b4d165feb65211571007f4b016d142b52fffb91b30bb4b38175cf3acd3917 \
    --hash=sha256:c58f6a5c1f080384010dfa8b33378fdc554b4ad96299d3dcbe362a7aaa50857d \
    --hash=sha256:c5d722af534ac05fea28db7876d45aaae1f8b6c504cf82a5ab27cd80e543e9fe \
    --hash=sha256:c6c868a2b8a2ca126930d2699b1a9ea7bd2134fe32107f8b5608d352783adce3 \
    --hash=sha256:c91d5a2a0b8fbf1e9deddbc2c59df93eb0de5c2314d9384969866cfaff6096c2 \
    --hash=sha256:c9d594f5785a4b0b7ad6a949ce8c799c67ee8105a6ffc8b4d5f4fd39f53bb9cb \
    --hash=sha256:ca38887219a8b77e56a8ded792a4ca6b0e78138c0ea0817de44022b0f73da3a7 \
    --hash=sha256:caeba590c348e1960ef9ce99589af4ab53b481f68b35ebd7f536abec2b072d54 \
    --hash=sha256:cb35195054f5eb044a9022a9d1c1799e0524adaa3f9ba936d2f134f3c7fa1d01 \
    --hash=sha256:cde33ba347b399d6b4f4c4ad03679a2570f945222596a56f9ca335e8ceea9340 \
    --hash=sha256:ce6afc332face9c5978dccf74c9bbee095d43b9794bc256f5acec1565c3e3fde \
    --hash=sha256:cfaf14e2080f5ced2699ebfbd5fd6cede980d331e14b2dc25235480bbd3de61d \
    --hash=sha256:d55cb1bb1f4309e7462324d70491d99b8cfe7af62c41a0e5bf42835f164fa2bc \
    --hash=sha256:d6ec7e29e62ebf93ab2a593d1137022b6025497d8610e5cb666d52f9ee5bb0ce \
    --hash=sha256:d7882799ee96f80e07cc0cc049e609ed3ccacf08fec81e47fdbbb06c0b8ea2c1 \
    --hash=sha256:d8d8f0dcd2583c0095e1764d591f35d9b974b6d98afec20b33512cc7778f389a \
    --hash=sha256:d96b2621622b040e5fec358cd9f45341845ab8517fd4d06d28088ea4a2fb2d5b \
    --hash=sha256:d9ab084d9c09cb95cce2e93bb59e19d55b98347e01649beeadf595d129111475 \
    --hash=sha256:da8dcbb501d6b3bc2c47db82fd1f3c78b7e980941db820e98562955e59c4a562 \
    --hash=sha256:dcb2f4ce63699ba4606d928ccf1e9f81557ba8b2ff263c52610253324856e199 \
    --hash=sha256:e3b0bac7b125515fee40b4df7069b2c3a89b4f722e159ccaaf78d44fe4fec261 \
    --hash=sha256:e4e69107963c47c35ca2d5f3c400e4dfe7eab5b107ab02830f712058e34e9846 \
    --hash=sha256:e53de052944732050022a81ea14f6dea25fbcfddc1c0c38def00e2ea3da1257a \
    --hash=sha256:e64ed603efac109f0ca26bb7e69ddcb5735aac463ca7dd15f7ca1eb7cf212f02 \
    --hash=sha256:e6cd01d3cefde448faacee38fcb1372e8e8687dd05a23d767e684b5081bcd0b4 \
    --hash=sha256:e7d10c6ac4e4a7cc65cc12ad61daa188c7fd16b32ba1919913b5da054ec6fd35 \
    --hash=sha256:e809decf3539660a2080b806d48a9b716b58b011a43f62f4272d256ec9cdf0c6 \
    --hash=sha256:e933aa169c3ec81518ce52b4db533eb3c7bfe5e55426a3e7f57742300263c4c0 \
    --hash=sha256:ece2f6ae38a8cd3eae07c8ca723af420351385294f989a76235a2b5bd465045a \
    --hash=sha256:f07145c751729bc78aa1a231018e4c98316c1e516514c09e926fbcb0d3b14ec8 \
    --hash=sha256:f11f0d4110a071aa6d8da35c199fdcc607271cb8c23babbf00aadc2d02b85b00 \
    --hash=sha256:f3758c3b1689ab778f3e1ae0f9aa4d22b8e4efc362e2e4cfdbbc5a208fed0bc1 \
    --hash=sha256:f48429378adb4a3e2c93ef4b551265350d712cb7cc5071538b7841a66da17014 \
    --hash=sha256:f5749d2d16ebd65e60ae1e1a2661c80ac1717e5cb2db50fb47cbeb0073108b5e \
    --hash=sha256:f8b2e49c18439db0a77533429d3ed7330671a262b8e82bdb6e9cf03b4ea91adc \
    --hash=sha256:fd90d5f29b349833fd692860ecdea1a9e6fd24127582b96234bfae15c1ae18ae \
    --hash=sha256:ff36007d31a0ba241f7bb09fd179febe221f52b3bf11798ab1b48e8b20a43220
    # via parsimonious
requests==2.34.2 \
    --hash=sha256:2a0d60c172f83ac6ab31e4554906c0f3b3588d37b5cb939b1c061f4907e278e0 \
    --hash=sha256:f288924cae4e29463698d6d60bc6a4da69c89185ad1e0bcc4104f584e960b9ed
    # via -r backend/requirements.in
sqlalchemy==2.1.9 \
    --hash=sha256:0970970fe6bc64e1718d85acf45a32728e5d33817de4c89a8bf6d5b3a3fa4f4d \
    --hash=sha256:0b44f50bd32fac29e12fce362f37a8b7e8f1e4d0dea02dcc837f00b5238ef5fc \
    --hash=sha256:0b6a25e87f313154e639632fdee02311c9b855ea957dc1a2c9e91ef1bd9b96cd \
    --hash=sha256:0c133621f738fb04bb9ce4f019c9626d61dfd29c8c54af23259bc3e54802dfd3 \
    --hash=sha256:1067003a2ae897c38600a54cb0ed9672780705c96d2002599844c782a87388f9 \
    --hash=sha256:1329560cc12ce4f345aa0e925df1bf0bc4a521a34f20f97cf9ec732f12b62bef \
    --hash=sha256:150ddf9a2a54cae9f3d44b32b8cbe5c2bcbf32b34a9f421c1a2a5c08242c4d1f \
    --hash=sha256:15fb00f016b72e4e89bff3cd3b71f95012882aa5493c6c8c92a46d40714fa0dc \
    --hash=sha256:165ce424cd48f761da91aaabdb858ba523399a708f70bcce6f90e0f8209df119 \
    --hash=sha256:1c25b817d2a71a21467c6a14bcf8f875a680e7a5a040a82f732e19571db74e20 \
    --hash=sha256:1fe87d8319f8169b937621e21637dc3a34f69c1ad2c060088839c228ddc08455 \
    --hash=sha256:21ac08d200391224caf30d7af1ab613ec9ad3a1e0a26c31a299c7698d6a10160 \
    --hash=sha256:26785148cdd107fcd247675eb04d156fc8e73a564e8000676b977ba6587e0894 \
    --hash=sha256:270316120e888b117a396f09401bff0517a2c66fe367f07a82133b661d29fcca \
    --hash=sha256:28c86f96f35b456c5e011797b727e7c42a4b862c8e14f9d2666638afb3a450b8 \
    --hash=sha256:291a98eda626118253d325019f8b48f9ffbee91c7028fb76604da434bb1a7fae \
    --hash=sha256:2a88a1084e7968ad4abc7feba09258ff3eeb3e8f67cc79d2a06103afaa39554b \
    --hash=sha256:2aa3c04ce13d0066595bcfa4fb743ae20ed9e0b6ef4d95cfd116ffd79511c54b \
    --hash=sha256:2fa4d3726e4e72706d93b137637fbdc43f868e938cbcb36c338d2c97ea0dc106 \
    --hash=sha256:3196a027c0505f6069966169c436ec98b0f26263df394086ce30481de02ad166 \
    --hash=sha256:31b560adf8163528d6400ddb41ad5437315dae024fdb164e2a9fc19f5291f74f \
    --hash=sha256:33f72d808b15daca5c236911559220e2a7fa31327a549bc31888ccb9a6761c4c \
    --hash=sha256:35c888a3a48addf18475966c06695cf93ae921e5cbf7444cac6fb7f96d86fb9f \
    --hash=sha256:3a24b459e52b3ac138f6a05e99a4bd0589443a1ae18041a59c1cfdee12134a2b \
    --hash=sha256:3c05f8823fa9e1d09f8c3751adb26c830b3416726210a0e9242b6638c2bdd3dd \
    --hash=sha256:3c0b5ae779051e98a1d1b614fa8f73c973f7ce65ad6ea2411b916e304da02652 \
    --hash=sha256:3df67abfb222f9865fe529b987458e4cc20f546dab8f0110db22ca7782538ce4 \
    --hash=sha256:41d80583158f9322003269660181196f08d357dca5fd160bc75898e16e5cf930 \
    --hash=sha256:43f06bc438916c29b1eb7b16b4041a4112fb6b88dd90489b48aff5126ecd2fcf \
    --hash=sha256:449fed5c2caa3b278cc57499d09db001fb3f28dc7f18affc48142aee4dcc0cdf \
    --hash=sha256:4790b72d53f7e38465d27733e33136cf63c5e68c6b3d2b231c771f4bbd0f4cef \
    --hash=sha256:4f14a26742437f50c188f41611a07e5f205eb336c502033a16b92c2713c14876 \
    --hash=sha256:525684729a2143c43ed5516f1e51cd434e73c5672a32112112cb9adb25fc6608 \
    --hash=sha256:5aaa251aacbe1e44aa8db5945e9b723df26143910864fce7a3aeb930047bd439 \
    --hash=sha256:5ce2535f442a5aa018c3be5a5dc7521d4a23f712e0caba17b621339901771042 \
    --hash=sha256:5d49ca5a67876b07551ea7aed7d20ef1af424cfc53edefa488c130605d586ba9 \
    --hash=sha256:65b8257c62c6151f8c5f03680fe6e470153a94c92196e9e5d00be3f1510edae3 \
    --hash=sha256:65db26ed0e2b33b2ffdee9ddee217ce909b172f8a2b93d7c4eaa99f7460886b3 \
    --hash=sha256:6aa5d70f1dcdeb73ef56ea8fd442f997baa4b0cd17f810c0df1d5a28ca96e257 \
    --hash=sha256:7d87e6efad46a57f8fc38866dda15e5696565cf8aa4f7d2fbff5a19856923e4d \
    --hash=sha256:7dcbcdb1e478b9483c0bfa37d45ddd458f2f8ecc01e42e8822912e6830bfbe73 \
    --hash=sha256:7fa9e073eaabcd9286fd60ec587a9e0d7a2ff10136056df954c50639815785c6 \
    --hash=sha256:832ef6152ce2a21ad40ed4581d90cd57defcfbc4028cede11d6509989484b173 \
    --hash=sha256:88dff46df7c8661f507052e15b24ec66938ca532e64098e1e65a8c6221fd9a5d \
    --hash=sha256:9322b7e32ed3151031f28e5cdbc562d0daa947cec84fc4ecbbdee7d27ca2d906 \
    --hash=sha256:941a86634943cd820b0bf90ba9a0556d62993a2a7f3b446bca2c6afba27471ca \
    --hash=sha256:a34db4877c03138d12488b36a5935485bfb9de618eeb75248ffcc3ee87a1509b \
    --hash=sha256:a5e474bbfdf98c01e17e625954759f6237f0394af18bae7c0bc742151aca507a \
    --hash=sha256:a6f231831edf7d51b22187078c161c853fbb07e89886c7de8f2e1c2ef83c80e9 \
    --hash=sha256:aa51a902e2ce569ab97a9462bfd9237bd4d8c266ab75a259819d17e27e93bae3 \
    --hash=sha256:aa5497a470a3e10b2e1fadf6813bd8edabfaff14a64b03244585927f3f9fcd03 \
    --hash=sha256:ad7eab72de4b3b6d5b87beb532e28e0fa8272069cb71d68eb43a633c52da76f2 \
    --hash=sha256:b142698c27f862694f0d37c17d7e90064f3bbc7606185ce30e58bf347c356fb8 \
    --hash=sha256:c3f64ba66781c76c22e092188ac138a25b046ddf55bb5bd341722bb5e787f8cd \
    --hash=sha256:c752098e3c5d8b452628dd87868d4232ac2e1eb893d413a3dcb951dfc44e43c7 \
    --hash=sha256:c75ef03c2ad895480748a081a968314e5e6f1f6a48b3cc65c6d664fdfc5110e8 \
    --hash=sha256:c7d8e10c1f9b82c21be141a21f3fb94469eec820d946c14544e0734de42e7614 \
    --hash=sha256:ca4819ce57c6f520026ef603c954e13f34cc029c17a6bae9b4d01154535ccb2d \
    --hash=sha256:cc6abcaa02c3efcd369ef33dc6e05a1c028338beda0af96f6ef776faa0fd06bb \
    --hash=sha256:ccdfb9948e7636f10a8269cb38c24d89c18d86f0f453877e6982ae346c61860f \
    --hash=sha256:d31cdf9e0b6d4c5cb2ed30131c85be50ec1a74143e4fdeb4f961ffdf64d5b483 \
    --hash=sha256:d700a8b2edfb26282a470333d6bc4a454c4acda4d201a3bea7b72fa76c217d28 \
    --hash=sha256:dd84494baba79f6689cb413b0e6b2251dcc33fa1e0ad1ccc896078009929e525 \
    --hash=sha256:e285d6cf781fb70359113707d72c48bd6ed42fbd7d6bfc092d0c60c58a51ecf0 \
    --hash=sha256:ec9224840e51d03d28ec1e55a01b01b114fa44c0e113deab6d46fb39492e8523 \
    --hash=sha256:ed8ac76df0b6a03a9ac76dadc0d242eb47774d2f27458b35ac6a3597886177ac \
    --hash=sha256:f0d2193cd3e9ce0d28671ad00474bb2a6d30afa37578f90670e64ffe67726c12 \
    --hash=sha256:f54e630683df1548cadbd764ed0ba3bc0b7818ee90c1eca1c988dba4113fb33d \
    --hash=sha256:f5e3be1ad5277ce9215e32b235271a97970b449f30277851c20a5a7cdea23ff7 \
    --hash=sha256:fa03eb713c7a67a09d4c53f0ce3acaf6452b6fd3e9358014045082bbb120400f \
    --hash=sha256:fcff5267a11d865efaff9ffc37ba3c8eab775bb4f4880a957c13dd7e63df5469 \
    --hash=sha256:fead94f45b0f7fe21fad9725a4c935722acefb3d4da175562b02fc630044e4d3
    # via -r backend/requirements.in
starlette==1.10.0 \
    --hash=sha256:478c0ab3b4ced6e82719849c118fa406f0278a3499c1a898cd15cd31bdc38ce4 \
    --hash=sha256:b8399098d4c1e3522734f7235dc79b1fc967f96cf139c81e0fa30479e0685f9b
    # via fastapi
toolz==1.2.0 ; implementation_name == 'cpython' or implementation_name == 'pypy' \
    --hash=sha256:890f820b1cb8152785aaf9386d8707770110809035800985ca65cb24ce1120ef \
    --hash=sha256:9667a038e9d6ecba37995e26cb2f59ec6420b6ad8dd9677de59db9b956b08490
    # via
    #   cytoolz
    #   eth-utils
typing-extensions==4.16.0 \
    --hash=sha256:481caa481374e813c1b176ada14e97f1f67a4539ce9cfeb3f350d78d6370c2e8 \
    --hash=sha256:dc983d19a509c94dba722ee6abd33940f7c05a89e243c47e907eb4db6f1a43e5
    # via
    #   anyio
    #   eth-typing
    #   fastapi
    #   opentelemetry-api
    #   pydantic
    #   pydantic-core
    #   sqlalchemy
    #   starlette
    #   typing-inspection
typing-inspection==0.4.5 \
    --hash=sha256:7f16c411e7930dc79596d42ab44672a3fe5f60eb34b781a1647e7872363120c7 \
    --hash=sha256:bc210535442b39e1bf2805e0c7a17dfd6a4ace760c84c7f7d16245d23a6b1c39
    # via
    #   fastapi
    #   pydantic
urllib3==2.8.0 \
    --hash=sha256:0cf3cae568d36aa9576b28dfb35f11328f1cb974ca7647d9475ebb86c75ac6e3 \
    --hash=sha256:63bf2ead4c879426ebf22ef2a781eeb4aa3b4ae798a0435506f8687fd5bb9b63
    # via requests
uvicorn==0.54.0 \
    --hash=sha256:505bdb0f318731d45f1f712071fc781a8981f6847a31c902c9f5e652d4f67faf \
    --hash=sha256:a2e33cbfaa0306f8e6b0c13e0cb89d7d7a2da3e62b90c66e18c33d9807b28620
    # via -r backend/requirements.in
uvloop==0.23.0 ; platform_python_implementation != 'PyPy' and sys_platform != 'cygwin' and sys_platform != 'win32' \
    --hash=sha256:0305871ac712f54b62af73f943dbf21ae3ce80a44bc0f0151424484affa85645 \
    --hash=sha256:090865d8ce7a03986755a3ce711b7dd0d4b44eb14ab74368b717f3fad1180208 \
    --hash=sha256:098a85e1393ef5202767b7e5fb41a32cd8bd81e6ee4af364c179801c4aa3f6d4 \
    --hash=sha256:0efdd55bddbd36bb2fcb842d64c0d5f6407c6958c68088cc25df8c09edc5b5fd \
    --hash=sha256:12634f15e6625f78b3f2922f91404c4d7173487eba11746764153f556e9852dc \
    --hash=sha256:1748321e3c59a14a75404b1ae8d5a8d81c4e201803ea0e14c1b6fd84421024b5 \
    --hash=sha256:19c64108b507cd0bc140e400e3396bacebd9d504956aa7726272bf6de7d9aabb \
    --hash=sha256:1e84575f11873c109cf3962ad0bdf679094466184125f4cadcc41a73febff41f \
    --hash=sha256:24c58ae4a83e93a04c504bcc678125e36a0bfc44af928ad69444880c60f187a5 \
    --hash=sha256:28d160f51ab4da3b187063652e643dea6831072add4adc1e6d62afbe73b6be27 \
    --hash=sha256:2dcff2d69be43e6559e5dad2c5a7a2dbfb60e05a77311b6c4b7a4a8123d86c65 \
    --hash=sha256:31e0cf90bc8fd88784f6802cdba968a51fb1aec1cc3feec74d862b2d371d1330 \
    --hash=sha256:378188efbb1524f2219d05246a3e1e5907217848d2882144dff59585f1b81d55 \
    --hash=sha256:42feced24b9b44b856c633eafb5cc5dec354972da55ce77598db6844c054bc7c \
    --hash=sha256:4448e9124537620f9c25d004c227bb5104440b58955c19bbd312d910af919a63 \
    --hash=sha256:4a08875543bbd4519faf30497506c9cda8a48470467ffdf967c7313c7a5981a8 \
    --hash=sha256:4b8e207c67d207a8608fec57e116511030af3495dc0109b8c333cf9cb412b16f \
    --hash=sha256:4bb7f5d0b62b5afaaaea2b7b60d508921c24b0fe39c22c1438bec1811ffe10ec \
    --hash=sha256:4f1798f56c6f4ba5ac11fa2869e5717926e4470d97a1dd42b4f59219d43b5027 \
    --hash=sha256:514698d3683189031dcbfdc31e87115992e5ce9e1b19fe5359941323f2df800c \
    --hash=sha256:53c2c5d7e2024e46776c2d90e6c637d01102126b61aaf5faa5edaf05f8b5722a \
    --hash=sha256:55d6f4135d914305929fe9e9c44d8b5383a9b3fa1bee3bfcf60ee97e01af07ea \
    --hash=sha256:5a2bbad3a63007f7e9524d4903ba04fee252557c2acd86f9a3d4f91786695254 \
    --hash=sha256:5a3e0f56ec19bfd9ad1605572878dd6ff7f01b325f4fc154812ae70d615c3aff \
    --hash=sha256:5bb9be71d9ee39b4359b832f9569518ec9bc08704194034e79e4958e6bc4d46d \
    --hash=sha256:60ec798c40a1810d282ee046f61ecac1c5675cb898763d9f08d97d53a5e00a81 \
    --hash=sha256:6b3cbc4f96ddfa1fb88a78a69dd851369825b7816d9702eee8c4461505ba172e \
    --hash=sha256:6c7ef4701a96553514b2688e342ef1bf2beae6cfd172d89a76c768292aabf405 \
    --hash=sha256:7337b06a9f9ed9ea3049f04b76f65819db9b19bb832ee598e97b388eadf25e5f \
    --hash=sha256:76345f51367fb1f23e08605c6efb18374f669be5b223658fbab6b17627950507 \
    --hash=sha256:7e35c9bc977760981693e1a7a51493b58ee5a501f9ebb1e547565ee40b6c6208 \
    --hash=sha256:80cac5cb90ed7b9b72a217a1d6982b15b829cdbd0ee6bc19b93e3a9e47fb0ac9 \
    --hash=sha256:8af88fe5c7dd68fe1fec6dea8155caa1a47155d219a750ff34049541cf536a5e \
    --hash=sha256:8fcd721113260ffb5e38bf14a8725b17d431f34209f7d1c7005b667946e630b3 \
    --hash=sha256:93087a845cdfb35753e539354ac9551bdd2ff528c202a98df0ae46e852bcf021 \
    --hash=sha256:93935ab27b6eaef4c3e5489aebc84284f0644592f7ab516df60ee1b27eaf5eb3 \
    --hash=sha256:9bf08e4b6362dd1c08623bbfa2d061e8bac0f1da8fc2007062cfe1dc360a49fa \
    --hash=sha256:a6ac96da66c35bf789bdcde78a88dc7d56b7907d8379648c54adc1c61594575d \
    --hash=sha256:ab17b3a8aa754be0de0e397f7b95f13b14e56f077a4c6ae295e3d4afd199b325 \
    --hash=sha256:b0d106d9314546d69b3df1b5352639aa628530ec3ecef8a98a21942d2a2a64f5 \
    --hash=sha256:b90397a50ad6332ed3e459c648ac20d182cce24a557354363ad85fc9ea4a17cd \
    --hash=sha256:bbbdb8fcd5e7062e546eec1ac78c28bb21ae7df54c18f8e4b06e15a18d661a49 \
    --hash=sha256:bd6f2f81c7b9da99d301c0b16b82044e76fe887086e42e1590ecf520b94dbdac \
    --hash=sha256:be53e1d5f83de43dc175c87612ecc128d444b38e5c56cb3f807f5a73d6887476 \
    --hash=sha256:c3f23f403a273900d57de6ee5ca0614c650f7f58563065dad1a4744498960e53 \
    --hash=sha256:cbe8d03d4efcccdb7fcedecbaa1e1fa02913eaf3a74cb933634a6bc6d2ea9e2a \
    --hash=sha256:ce17bc317d089f361b33521654c13e30eacfd3d2034fd34e613ca9c51c969686 \
    --hash=sha256:d918d6f304a309222a784bbd140b85ec5594d97e4dc0e79f590549d28970663a \
    --hash=sha256:dc61e4f9e37b507069dc7e659ae28bca7adcb04c993c3508214315d12c63f848 \
    --hash=sha256:e095f9e105af76593b4c183bb0bcbdae64bd913a59ec595732dc108b48730ab5 \
    --hash=sha256:e2cba180d6451822763eda8364f342435a873bcfb3849cbd82fdeca248ca65eb \
    --hash=sha256:e49eba8f1e28e7c03648b7a476e1ba05309e087ccdea859fc6dd659564aa8d7e \
    --hash=sha256:f1341c6abcee1c31277cfe28d34e46196f2143ec3d755e6efe7452126e1f626d \
    --hash=sha256:f3fbfe82829d8e381426a289b87e59e585278728361db9ce975b88b51f64f410 \
    --hash=sha256:f50b580fad005a092ed87c5a3a4683459b21d1620497d6a5bccad203bee4c071 \
    --hash=sha256:f5576e8ae1723ece60d8f93c6710abf784714e99388bcf023ba9ca800bc587f6 \
    --hash=sha256:f673d835bdb1a60229cc3609a113fd2c9ce3f4a3c75ad4eaed111180c00199d2 \
    --hash=sha256:f7548ede3ee908cfabc0d068106e303a9a2d811af959cdf6ab85676344cedcda \
    --hash=sha256:fa8ed556fcc87a4091cf61587ef172fa104323dc89ecc085a618ba7ff8629a8f \
    --hash=sha256:fefea5cf8cdda9053b962ca8a90216fb0b1d40907dcb6819382b42e483e6e9f6 \
    --hash=sha256:ff7144d8167e513fe39fbb46bffb4f6f192dfb1f4b0b4e9102e1fd4f212e4747
    # via uvicorn
watchfiles==1.3.0 \
    --hash=sha256:000b9688fc8133037a8b075c8ebf98f32844ff8964dda61e85c1db547dafc441 \
    --hash=sha256:025b108f2d5cc2799cb941f79380df3e8b22bfb589c218e801767fe78d598c95 \
    --hash=sha256:04c5500faa725d69a99b0f63750e80795e455bb951849e9c98a811b4324997c4 \
    --hash=sha256:1acabde19b67e673274e89a04d613b7fb1f122e2c4b8ec9a581e59c149264b61 \
    --hash=sha256:26b81bc515a0f03f66a69a6fea86eea54c8eca4173c46dd7222569f79dd2f977 \
    --hash=sha256:380f513d26cc2e598266b88d66456e07d67ef4be8f0f435a1154d9c44b43d509 \
    --hash=sha256:45726c6b5a8d67c8087eb2933c4398948546d04206ef40f629dc4881d65d23d1 \
    --hash=sha256:4af9c464d410e8c44b58ddf1cbec7c3a02c1cb2c6c80df9c74659ba2fbda0ab5 \
    --hash=sha256:509d9f74d2bec5c1f4cd868ddcfe0c9601f7ea53066dfcb19d8ede742c4de661 \
    --hash=sha256:591de392458bca26f6130fea4e667c06b657e873ad334ea06fad5a79f5086cef \
    --hash=sha256:5ec46a1ff4c1d81405a5fc645abdbff5e4e9388f7c9a6cdb392316a7c29b884f \
    --hash=sha256:6398d250994baff581147ccba846223076fe6492ca93c0d1b3588fcf5355eb5c \
    --hash=sha256:7398930a2b76b9dc67a4e6b8bfc7baf30946892a86f417a3920c07bdd6febc30 \
    --hash=sha256:7c1125e99f84934a92996ae343501285617373acd66f16b59fd5654b27ad8d80 \
    --hash=sha256:81c989d7267bfb7b676cd32c83bec97914e396870983cbf493e29415037bff5e \
    --hash=sha256:99aee4a07847c06820765fd7b1b49ceac4f3f711ccb7d104655a33231de1c207 \
    --hash=sha256:a5b631db08fd3032db57ec6a92d1777cd60f88803287e4e941a4858c53aab1e0 \
    --hash=sha256:a85e243c87109d9f48a2e0d10d6abdee8768cc114848b32281ec83d7f81d86ef \
    --hash=sha256:b5768b49e426fd5b550b012c866db347cdf15c398ef98dc557b6e6b72fa74cd1 \
    --hash=sha256:bbc1198edfdc90fda0600f825aa94150f428dfcbf8138746f55998e0e660d64c \
    --hash=sha256:be9ef3cd403d756a304a0a08a112163c63da7ec72c8c9d083c98818291ff8f29 \
    --hash=sha256:ca39661934749df580d89f3dde266f2af7c6968f4c21c72ce2dc387d299e6aa7 \
    --hash=sha256:d36c72fcdc08f143d87316a4c4c3b064e340da2c7383d39803950740ed418935 \
    --hash=sha256:d4593392e87669836670f87d62fc754059eaeb0e6157af44060a46558cebe5a3 \
    --hash=sha256:d754e049006e81a9be49dc78ba7802081cee426e968cbc63ee19e164fa2d0e39 \
    --hash=sha256:d978cc1dd7ba44f5590d7de74f7a9c8be7262d9e469c2c0efb8bbfc2574321dc \
    --hash=sha256:da213822ec9082b62cadf3008e07a8c690ec7a3c89f6dc5e55a8cf07b56a1b26 \
    --hash=sha256:dd538c71766c59c732e2c5cedc39323c99c11897b99f93eac773438e54af206a \
    --hash=sha256:e0204f90677b7fb8d3a824279a71a01166bea9f6e53923b8056592d87b33b0b6 \
    --hash=sha256:e5871d4a7f788a9f64fb06f5793389d29d171e5c32d37c3ebfd520b017cc7694 \
    --hash=sha256:eb94e40b9a0db19636b5e3fed0a9803452ecc7381df13b385272abb779ee83ca \
    --hash=sha256:ec3cd4bb181a7b6329134204c2277c7144ab5f62cce9c5335d6f901ee7ce8d6a \
    --hash=sha256:f0c9865240e065a2247f4b5248528ae3d01e0e8ae071462c250c884dc16e3ee3
    # via uvicorn
websockets==17.4 \
    --hash=sha256:00ad98e4bb0df7a6711c645eec16d5a9fdf99f0692bd4f5b6cb85a68677ba8df \
    --hash=sha256:0132e3cbd3f5cfc1ec77588961b302d72a02e2603b82c2c23fd5fb59dc4fa206 \
    --hash=sha256:023dc13bdc42a55e152acc81c39c90ec6cc4159ed17d23c6d73460fa2a73ab16 \
    --hash=sha256:02f380df26de14999ecace203fe1396ac14d1c6132afc7924eb6f8c8b646c69d \
    --hash=sha256:03ddf4eb76ced8725dcbb000ff60b0fb8d7330ed011f6dc725a1925c5fe02051 \
    --hash=sha256:043945a43873c7c11a3f75238d475c95f902e967de329eb8763704546cfaa6b6 \
    --hash=sha256:046ed16d3d83d64594e4a40655fef061ccf36059d8c30a01feca8a9481fe13b8 \
    --hash=sha256:06ea46717553cdd10f2682126cf7a66e91c8ed17b6969f4a95e94b4e01d06188 \
    --hash=sha256:09d3939b70df0c8ad2da145ebd50978bccaee1d565e838b0e7921a34d38571eb \
    --hash=sha256:0a57b99f2e28922b5a2434317580fd23fdf118caff4c5b752f5452836426205a \
    --hash=sha256:0c22a9c6b2349204f56123dd0ca7779e989d68e336d0dc02ad823485d44925de \
    --hash=sha256:0dcce83837328e6795225ead920d3aa8d867cc9d6922aa558b0e9111599fdbb9 \
    --hash=sha256:0e51546a3bedadd80dfa5c2efaed840ac51b8632d8db7f9f502175f5349382a9 \
    --hash=sha256:156221ad7638b5abccefd6f798916bf3f8ffd6ac51480eb4ba5b05df914ccbf3 \
    --hash=sha256:16550e24ac22c27e0a728100d8de196b5f054bab6748ef9f0b168fb8b3c32e35 \
    --hash=sha256:18d3710becc612ec6f0229425bd6495133dfcbf30f7b6569585acc8ed2f1b452 \
    --hash=sha256:1962f3bfde085af18878f1bb1aafb300c9a6ac33da886d0b0d97e33c9ce7a222 \
    --hash=sha256:203e42eb77e06f85778a908b34c5ad032f34e98a68ef33920d6685c1e65a9420 \
    --hash=sha256:2103982762460a764a7ef0021443bb471f46d45ecc6858276e4fe699ebac6b94 \
    --hash=sha256:25eb661d8ba7e2b85ebb4e7a1bb9f6a3280910ed10b84330a7abfb5ed32d2764 \
    --hash=sha256:29b615c2d5dd883f89c107a782681b73a7aa8b2bd894130310e45eb09b143913 \
    --hash=sha256:2a9cb5bbfc33b4ebd3c8d3714d6e09805437f60a14977774e4bd11b5ace46c23 \
    --hash=sha256:2b23dacf7a8a88afe92f77bcdbf4cf043a84692bac2f2da02f4011c687e19b48 \
    --hash=sha256:2fd562372d4afaf18d1c7f1c68e39bd32818bb16d5f57f778a4a4ed88eedcaae \
    --hash=sha256:32110d954d9d0e51f36edb0396673bf4d35193a0a80ba7013bf7f7d58a33ca07 \
    --hash=sha256:332b88022d0acd47c44158bcd43f47f14eaddcd979247f242b1a33291c45cdd1 \
    --hash=sha256:361f9a21a33191d5287e7a75f508fc3b9bf47aaffb0241198d6b7be3384f294e \
    --hash=sha256:37ed7782972545e67d97ef9a172e9499d25459b1e32cb99d1c2a30c572f2441b \
    --hash=sha256:3acc45494c08a4d27375a2c28474537f68910219f42624a08011221b04623d04 \
    --hash=sha256:3b76837cd051d8875913f3934b27205f7a592f78b8a4f4a1f3abc36a2420c5bc \
    --hash=sha256:3b78b39377630a70aa2198e5f03be416e690364a046b1d8af80a9263733083d0 \
    --hash=sha256:3d27153a0413696767b98b5d96173a2a7e27cbfca02000a6069cea7b977765a7 \
    --hash=sha256:3d512e3a6c528c42ce220ed9c3caff83c6fdcd98a1b98249f08ccfc66ad111b1 \
    --hash=sha256:4073ab7cefe5a2e7dc368c1f01eb27716dc8ea8f1c69e9b7725ebce05aa53cf7 \
    --hash=sha256:42d7a6e818214336cf7af9a3aae5c6923f94f09fa07ac5aab98268ba2a98a6d5 \
    --hash=sha256:4441d655a53185ef1b01b1d42ad9b3a96b905110a9219043e3fdaec855ba3b6e \
    --hash=sha256:47beedf07a706140b50786457e082497ee6b5970c41e49bcd1572ee3f4c73f80 \
    --hash=sha256:48c83103f82fce36191a9e3a8a80731d4340e2da544eae8c5aaaf6a45280e7d0 \
    --hash=sha256:4b79ea31cf277c72d2307c6cb8bd32a2c151959e80a2f24fa85df620c5f2860c \
    --hash=sha256:4c792e6cce24d08f92199d907785c9e64f74c357deeed3dbaf7d699ed5930b64 \
    --hash=sha256:4d2636a5b61c69e32db0e74b57073dd4a66f1ad195e9398c5f01bba41090deea \
    --hash=sha256:4fb2db1f649b6464711846b5bb9c1611bd906ce939d9460cbd1fa419552cd6c3 \
    --hash=sha256:506623128d7a55b726a5a46e4c9a8eae4c9dd0f04ff60b041fe7df85b9d034fe \
    --hash=sha256:51adfc30f467077293a6695d8149bcef501c0728386f3a491054f835dadb60b2 \
    --hash=sha256:52c31d123f5adf14dec694c2a4036bf42c523df7cefc641d31cd05653de56e49 \
    --hash=sha256:5830f94a7190a33e55d06d89242ea951ee2009c3a27fc31538f3ac9386b27edd \
    --hash=sha256:5cec3e7fbc911ff4fcf43b24aaf1b96906381ad36030f42897def3ff4b78729e \
    --hash=sha256:5da7f7f1ecf866186f195f7ecc374c915e1838496b86f2f3b41da27c798a25c3 \
    --hash=sha256:5ec906bb21b35e66cfdcc2ea0133f249f52b7d89e3e45ec8d2bd2d84a0255d7d \
    --hash=sha256:5f772007dfba8941873dbd276b6a6845428cc740888b5c6c37bf483b1ea34b42 \
    --hash=sha256:648adde345cfd13335342e23cfe94871c7f7f55a43fb254f3b95acb071072968 \
    --hash=sha256:6531540aa63e6864cb0615a3a5da70ae03191334507852a5385320bb7916df3f \
    --hash=sha256:6597a1f7413189b4bc58437babcdf39b79da416e5c477ae98323a88ecc108188 \
    --hash=sha256:6686d29eaafddeeab9e48af92103dc0d26161035faa4be083b8b488f1ab47219 \
    --hash=sha256:679eef0123861ca381dd8fd9bdc1920e87636ac55eae6cff875c53dcb05fbcf8 \
    --hash=sha256:6afc32a7a1a40b071070419537df3559d26907086556769683fa97b7b6e90fd5 \
    --hash=sha256:6b061ea7ca94966af7cd7a87cb189ff15972c103244611a2b1e8408c04f1dbe6 \
    --hash=sha256:6cf4c002268da5c11cae9083aec71ac943bce9d95e0f83c8bf9a95a3ce421fbb \
    --hash=sha256:6e6558efbb256b532c9f06a21ba42bcac729718e365c505819f181f25e5c0eca \
    --hash=sha256:6fd8cac4907fec8302726d49e6969acfffaf720bc39b1cee23f473b81f4dce01 \
    --hash=sha256:70293c25d79d1f084fdd665894481547575e429d2a75e8d72caec2f6b6b07af8 \
    --hash=sha256:71f76bb8e59be847330b8a8d3753f85397677e128f9f9692c215f8cf721cefc7 \
    --hash=sha256:725be1aff55f1c873a79cea0f612df9dff21a9d2c2e05783665b824b8aa7c24e \
    --hash=sha256:72d0a731eccf482d5661c6711abfcd5921f3dbfbbb0789061e1918ef4bc89c70 \
    --hash=sha256:7390e060f830b3d132f484b21ac2783a2d227b682ef62bb8146e1c1b4ca0e45a \
    --hash=sha256:73b00645316121105274fd266ed54a20e6514650126d399cdea39876ab1e7b04 \
    --hash=sha256:74e46409666c358b93fce0d8c6f4cb107d8dd7cba1302a38d49adf6fa8193c7e \
    --hash=sha256:75b32cf33ea40f945f226f97bc1d43151e1a5adff21f420b5e63c468b1a28114 \
    --hash=sha256:769e4f7b090e10cae4c082e3e39b9458ec2444505df84953c16c0468b16539c4 \
    --hash=sha256:7849a096d6fdba3f2bdf849eb89f2d233a24400c92faa3efb25fa8dc615b706c \
    --hash=sha256:799c5a23126c9589cb10b6c6b54f9087246940dad20cd74bf3f06fc9ae3bbab5 \
    --hash=sha256:7a7e9321822ca59ba56fa8744c3e3f01ef74d547aafe0d383d000d7a4d11eb79 \
    --hash=sha256:7b23db4b469d9e051ac74d96db9bf61e27c9054de64f8263fefa32bf72867ba1 \
    --hash=sha256:7b4ee34acefa9ba1333f02b817982f1e4127f6f9b975017a707c4e738d7f9fb9 \
    --hash=sha256:829bcaa90be8737c132d9515d6a466e8528e3b3d050d3f3466f36ea94d3beb48 \
    --hash=sha256:8588edf317fbe4f16a949bc5a6ccdd22b6e6fd5b4745d128bc40bccf31024ce5 \
    --hash=sha256:868744c68e9342768888c7326604da2228c19bb6946aa46b5f9e1ac32ea8d40b \
    --hash=sha256:88ba8a439b2bad97bb69c38db5bf0ec16a061ee834cf0f244089186ee803e899 \
    --hash=sha256:8b45d40f07081b377f0b837ddbfba4a9ab4a89a7b569d3c095436564e767a27b \
    --hash=sha256:8c00c5c49f80a588a2c4f99d519d2abed4ce26cdca11273041bc8b7e60af60de \
    --hash=sha256:8c51ac7b31578a7275650f580aac985940985b6d2e57247ac6d5e07f2c936cd6 \
    --hash=sha256:8d148b4b295224d3a19e7bd9f02ebe7344de254b3b2c4d0628ce42ade0bca119 \
    --hash=sha256:8f32a6cb0b101170abc2d8053af1473a2a29ef2a06d7130994ee8455a50f5dbf \
    --hash=sha256:8fd30d217a4275107667fe1d4f601e2d50c797d0727148cfbb384536d65f04d3 \
    --hash=sha256:927d602fb8fb595a69e6b1ae998a6ec19851d0fb9391759456e6425090996647 \
    --hash=sha256:94622cf24e80d03054ceb69a06a86c950e12fe993ed06b933f7895232cacbc3e \
    --hash=sha256:954d43574f72be244b65f0fa61e2f814214b024f2ec849f487aa2f553f7c6e71 \
    --hash=sha256:98f16db5e79f2605194c0f899d0532005bb12269e698bf96f62a5635bcf33010 \
    --hash=sha256:9a4e95d56994a45ac76541853796720436ffe462957d0b1b89e87ff3d3b1627e \
    --hash=sha256:9ae1429ee9e52b139167ed0169757806a27ed7307e942e8c62037a9184e9843b \
    --hash=sha256:9e282f35ece8895b9fa5af406fc6a4cb42f01e1009525cf46641de584781c83b \
    --hash=sha256:9ff89e36451a19775e7556d95ebfa4a0b24b84cc87565d6b5d0ec8ea82bf3f2c \
    --hash=sha256:a0457561e8a87a6a3b509e21c35084d7d207ced262139de3f738e9676a476bbd \
    --hash=sha256:a50bd9b44dd9b7b845802030b4d88610c01c7f95571b4cbd3a1aeec17a34c9fd \
    --hash=sha256:a703f23ca15a51251fc94f1774683f5aa511588a7ad6bbb83960cdb2a4dcd978 \
    --hash=sha256:a920e99155d75d1b1c08172da8aaa7200e7b30871fb628d1631d7891a333e30e \
    --hash=sha256:a9b0026538719f7a532998d84640ab2e91ca1a051ce4b8d924fdcb607307e921 \
    --hash=sha256:ab9e4bd60796866c578e3afa0a17c98636887827a39c2e238a61989c18fd8e7b \
    --hash=sha256:accb5e9492b9bc9c9aeec5b72ea8f2ddcbefc6143d1c626fba960ecbdc89807e \
    --hash=sha256:ad2e9e152bec6c4f7e4cdb4adcea6b708400090eec04bfe5ee5b30d368ffd721 \
    --hash=sha256:adc30e5d064c9e33049e825408fa4e952f4e8a0cf4c329dc2ded72e1bb5bae08 \
    --hash=sha256:b529ad6c81ad21db2f4e3d6e33db78ce3b9f272066b438b5d673361f9282898d \
    --hash=sha256:b6c7f91520c29420639925fd1cecceac9ca07366b50c09ea24eac1cd116b4866 \
    --hash=sha256:b7ea61af293a153f2d67430038cf0efc10140caa623f2bdf5a9f5a457ff20f57 \
    --hash=sha256:b8451f31ae24620cc9372acd2728d87922f2bb0cae3fa57aed68b152844cdf08 \
    --hash=sha256:bbb6bed49f083e2ec8ae0bb21c00c7c5171ab8e08a8b008c61a43fc6c944fdac \
    --hash=sha256:bc581579885728bb54ef15000295c20e6a64a200b1b73d5cfca71879a3eb3e1f \
    --hash=sha256:bcad49104711f88b2b7c3ba166de172857d837248205e541b044a552558fecc3 \
    --hash=sha256:bfc86dff091104eec770c29ea1831dbe191968a70aa2d8ae8eda3240d863970a \
    --hash=sha256:c00f0c45851a2c61efffd03dde8fb4d594026b5cc18196c94e15460f1225f2ed \
    --hash=sha256:c0cc2cb47face4dae64bd70a9268dbebddb3e48c1b48cf6d7b6ac1471609fd88 \
    --hash=sha256:c2db7b9e2d726f7e051bedb67abcf460b84b11437b2f9fdacda7e6931dace85b \
    --hash=sha256:c44776f82b04e623eb9e1b81fcd17ac6e9808ae1ba5cdf8edce1f7c869a95a9b \
    --hash=sha256:c564d1e6531611bf87078c28780456ecc75459dcca189629fff2fe7c020d8e67 \
    --hash=sha256:c568e72f5425a74616daeb824afe28da460cbeea036432f41c6af5380b83300d \
    --hash=sha256:c5e970d3996c597186c9dbb6e77a8048737a834ac03cb13186a54999e0e1c31e \
    --hash=sha256:c634053459278cf31fb404ddb5ecd38124e4609e8b609166da621edc2d5796db \
    --hash=sha256:c63c0d7832956d5f3bb77888b93c854569d13f806289ff75c43926d25c6e5fd2 \
    --hash=sha256:c6bd2c9781915592b209160d0f017d4c7c82ad53075e6b0c24d2a89299e7f9e9 \
    --hash=sha256:c74954409ea5789f7a60daa5f94580c00ad0b60b20751c47b35c4784877b5057 \
    --hash=sha256:c7a56140fcbf4662cb263754a754c651a16fe2196cae1fd232d18f89acd30c83 \
    --hash=sha256:c7b996c02de5e032cb63dc65482b73693b7ecaa586654126be2749ddea239c40 \
    --hash=sha256:c7f66a53e9b7ec831abb15e3d9b6cee8f52d6a24cd0a374786bf46c3ec218bc6 \
    --hash=sha256:c8052c3058c402d53602583da5ddcf1a15a63ab1efe0222f47c7be59944e6463 \
    --hash=sha256:c9f8fdb7bbefc4907c2bb3593f810f2b67a2d5329e1d38724a1aa3d763cf63eb \
    --hash=sha256:cbdf4b42f4514422051889424fd03bc269be8c5d751bf39ec29ad761590bd10d \
    --hash=sha256:cc0cd4065a65ac98f3e2742ee9f314da9d224db49b07dc17d3a20cef0d79658d \
    --hash=sha256:cebad8f4796248b91fc2168515e507e5cb6b663a32befd09f3b1e7920acdcb1a \
    --hash=sha256:cf99debb17227a50620aee16647bb33a0387f5fa5418d628666c0f05745e0d2a \
    --hash=sha256:cfbbba4597f19ad717f79fd3f2a67ae7efae647bd6a61e14554e1b5ad242a5bf \
    --hash=sha256:d0acd8191c0e5a61d1c27bfa33b6ec8431982299f5d71c02129aa4f16f182ad0 \
    --hash=sha256:d0b6a9bd86f865ebc9d847a1eb0a655a0e2b447cbcde743dda97c4298415cc0b \
    --hash=sha256:d0f943b53bb1d7389d72a5380078670e5fcc34a1328142148b72d20fd82031c7 \
    --hash=sha256:d48795c7d64ca1c42e3d61fcc6478cb15a19b6ad3f9c882bc8d8dee49d4a420f \
    --hash=sha256:d8255971f6789cf0cb365e3e22b9b166eba978548a26241eaa5b7af0440d885a \
    --hash=sha256:ddab54dc0ec46ed09ef9ac131252cb5740ed21fbe6fc145f3c6fed0b575a8f15 \
    --hash=sha256:dde9cd67f18803949ebf96de8aba12b8ec5ee3115e34c75a2db85a3b0a6c20d5 \
    --hash=sha256:de29795f23833cdfb68ba45c8a5cc0ec49778ea5deb670188f4465bba5930d25 \
    --hash=sha256:e0feb03a338f8f5e819ae23a73aabb7b46fd3b73f15f7df782dd12d99e2b02ad \
    --hash=sha256:e30550965c78223439815dbdf40c93eb8931dfbf12427110dcfcaeebef76feb6 \
    --hash=sha256:e3e80cad85ba68c07c1e8d4ccc9cf51e63bf6a73d6bf631640be947bd72b6b63 \
    --hash=sha256:e4beaef2f4796558e738e15ca0b8802e35f419a9fa374a978e41706f43c48b26 \
    --hash=sha256:e6d2a185ec4ff0478089305abd833da3a9fda8803eb77325b89ebeae5585a3b7 \
    --hash=sha256:ed7fe197b8bb66eef4f62c052e33752d456d2fdda74805469d4bd954950ab339 \
    --hash=sha256:ee48728a07566c32e097d267f4d4d01b85123c9ae748a42da02185b908cbedc4 \
    --hash=sha256:ee6c4e0085bff5f6621bf9c53452584dcb91ebd993ce841e1f4061ac12b6b556 \
    --hash=sha256:ef03fb4b3685df0ed9dc6a074a090f030345cad2c23c61818da3e08e693a9caa \
    --hash=sha256:f01a680d4b66fd15cc7513fae55c673cc8cc340d41340305b7f9a782abdbefed \
    --hash=sha256:f0494d3d97502e270282cc6a1f8648cd7335b4fe8d5c452006e5b7f9d62b8892 \
    --hash=sha256:f24bed98595b9d854da8d6debaf82754abf3e8fe63ec90505ef560566814df7e \
    --hash=sha256:f42671900e0b602d05a074c52fd3d757c2f8e5c4f73f771794dae1aa4aea5f0e \
    --hash=sha256:f5b1d315a615cec81a79e2ce3a94221dc5c23e7fd4012897085d3b5e5a5638d0 \
    --hash=sha256:f5f06f59e19aa0770aaf651ce91c196fa620b35aed49a7e6c36e7335f3f83db7 \
    --hash=sha256:fcac44d917672ad6257ad64b80b5168306f168a78cab5c0612e4c699caed18cf
    # via uvicorn
````

## File: vercel.json
````json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "services": {
    "frontend": {
      "root": "new-ui",
      "rewrites": [
        { "source": "/(.*)", "destination": "/index.html" }
      ]
    },
    "backend": {
      "root": ".",
      "entrypoint": "backend/main.py"
    }
  },
  "rewrites": [
    { "source": "/api/(.*)", "destination": { "service": "backend" } },
    { "source": "/ws/(.*)", "destination": { "service": "backend" } },
    { "source": "/(.*)", "destination": { "service": "frontend" } }
  ]
}
````

## File: backend/investigation/api.py
````python
import hashlib
import os
import secrets
import time
import uuid
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import select, delete
from backend.investigation.store import Session, Case, Evidence, Export, Label, AuditEvent, User, LoginSession, LoginAttempt, TraceWork, canonical, digest, audit
from backend.investigation.auth import current_user, permitted, verify_password, token_digest, password_hash
from backend.investigation.models import CreateCase, Credentials
from backend.investigation.engine import VERSION

router = APIRouter(prefix='/api/v1')
DUMMY_HASH = password_hash('not-a-valid-password')

class RetentionInput(BaseModel):
    hold: bool
    reason: str = Field(min_length=15, max_length=2000)

@router.post('/cases/{case_id}/retention')
def retention(case_id: str, payload: RetentionInput, user=Depends(current_user)):
    from backend.investigation.store import RetentionControl
    if user.role != 'ADMIN':
        raise HTTPException(403, 'Administrator required')
    with Session() as db:
        permitted(db, case_id, user)
        db.merge(RetentionControl(case_id=case_id, hold=int(payload.hold), reason=payload.reason))
        audit(db, case_id, user.username, 'retention_reviewed', payload.model_dump())
        db.commit()
    return payload.model_dump()

class PurgeInput(BaseModel):
    confirm_case_id: str
    reason: str = Field(min_length=15, max_length=2000)
    dry_run: bool = True

@router.post('/cases/{case_id}/purge')
def purge(case_id: str, payload: PurgeInput, user=Depends(current_user)):
    from backend.investigation.store import RetentionControl, Watch, Alert, CaseReview
    if user.role != 'ADMIN' or payload.confirm_case_id != case_id:
        raise HTTPException(403, 'Administrator and exact case confirmation required')
    with Session() as db:
        case=permitted(db, case_id, user)
        control=db.get(RetentionControl, case_id)
        if not control or control.hold or case.status in ('queued','running'):
            raise HTTPException(409, 'Case is held by default or still running; explicit retention review required')
        counts={table.__tablename__:len(db.scalars(select(table).where(table.case_id==case_id)).all())
                for table in (Evidence, Export, AuditEvent)}
        if not payload.dry_run:
            for table in (Evidence, Export, AuditEvent, RetentionControl, Watch, Alert, CaseReview, TraceWork):
                db.execute(delete(table).where(table.case_id==case_id))
            db.delete(case)
        audit(db, 'system', user.username, 'purge_preview' if payload.dry_run else 'case_purged',
              {'case_id':case_id,'reason':payload.reason,'counts':counts,'backup_erasure':'separate operator responsibility'})
        db.commit()
        return {'dry_run':payload.dry_run,'counts':counts,'backups_deleted':False}

def csrf(token):
    return hashlib.sha256(('csrf:'+token).encode()).hexdigest()

def public_case(case):
    from sqlalchemy.orm import object_session
    db = object_session(case)
    work = db.get(TraceWork, case.id) if db else None
    progress = {k: work.payload.get(k) for k in ('phase', 'slices', 'saved_responses', 'updated', 'paused_for_budget', 'retry_at')} if work else None
    if progress:
        frontier=work.payload.get('frontier') or {}
        progress['interrupted_address']=(frontier.get('active_scan') or [None])[0]
    return {'id': case.id, 'owner': case.owner, 'reference': case.reference, 'mode': case.mode,
            'request': case.request, 'status': case.status, 'result': case.result, 'error': case.error,
            'created': case.created, 'attempts': case.attempts, 'progress': progress}

@router.post('/cases/{case_id}/resume')
def resume(case_id: str, user=Depends(current_user)):
    from backend.investigation.worker import slice_allowance
    with Session() as db:
        case = permitted(db, case_id, user)
        work = db.get(TraceWork, case_id)
        if case.status != 'partial' or not work or not work.payload.get('paused_for_budget'):
            raise HTTPException(409, 'This case has no paused automatic-continuation checkpoint')
        if work.payload['version'] != VERSION or work.payload['request_sha256'] != digest(case.request):
            raise HTTPException(409, 'Checkpoint version or request changed; start a new investigation')
        if len(db.scalars(select(Case).where(Case.owner == case.owner, Case.status.in_(['queued','running']))).all()) >= 3:
            raise HTTPException(429, 'At most three active cases per user')
        work.payload = {**work.payload, 'slice_limit': work.payload['slices'] + slice_allowance(),
                        'paused_for_budget': False, 'phase': 'continuing automatically', 'updated': time.time()}
        case.status, case.error, case.attempts = 'queued', None, 0
        audit(db, case_id, user.username, 'continuation_requested', {'run_id':work.payload['run_id'], 'slice_limit':work.payload['slice_limit']})
        db.commit()
        return public_case(case)

@router.post('/cases/{case_id}/rerun', status_code=201)
def rerun(case_id: str, user=Depends(current_user)):
    with Session() as db:
        original = permitted(db, case_id, user)
        if original.status in ('queued','running'):
            raise HTTPException(409, 'This investigation is already running')
        if len(db.scalars(select(Case).where(Case.owner == user.username, Case.status.in_(['queued','running']))).all()) >= 3:
            raise HTTPException(429, 'At most three active cases per user')
        # Copy the trusted persisted request, never accept a client-supplied
        # principal cap or protocol proof through this convenience endpoint.
        request = {**original.request, 'rerun_of': original.id}
        request.pop('monitor_parent', None)
        case = Case(id=str(uuid.uuid4()), owner=user.username, reference=original.reference,
                    mode=original.mode, request=request)
        db.add(case)
        audit(db, case.id, user.username, 'fresh_run_requested',
              {'previous_case_id': original.id, 'previous_result_sha256':digest(original.result), 'request':request})
        db.commit()
        return public_case(case)

@router.post('/auth/login')
def login(credentials: Credentials, request: Request, response: Response):
    key = digest({'username': credentials.username})
    ip_key = digest({'ip': request.client.host if request.client else ''})
    with Session() as db:
        db.execute(delete(LoginAttempt).where(LoginAttempt.timestamp < time.time()-900))
        count = len(db.scalars(select(LoginAttempt).where(LoginAttempt.key == key)).all())
        ip_count = len(db.scalars(select(LoginAttempt).where(LoginAttempt.key == ip_key)).all())
        if count >= 10 or ip_count >= 30:
            raise HTTPException(429, 'Too many login attempts; retry in 15 minutes')
        db.add(LoginAttempt(key=key))
        db.add(LoginAttempt(key=ip_key))
        db.commit()
        user = db.get(User, credentials.username)
        valid = verify_password(credentials.password, user.password_hash if user else DUMMY_HASH)
        if not valid or not user or user.disabled:
            raise HTTPException(401, 'Invalid credentials')
        token = secrets.token_urlsafe(48)
        db.add(LoginSession(token_hash=token_digest(token), username=user.username, expires=time.time()+28800))
        db.execute(delete(LoginSession).where(LoginSession.expires < time.time()))
        audit(db, 'system', user.username, 'login', {})
        db.commit()
        response.set_cookie('tracex_session', token, httponly=True, secure=os.getenv('COOKIE_SECURE', 'true') == 'true',
                            samesite='strict', max_age=28800, path='/')
        return {'username': user.username, 'role': user.role, 'csrf': csrf(token)}

@router.get('/auth/me')
def me(request: Request, user=Depends(current_user)):
    from backend.investigation.auth import development_access, DEV_CSRF
    if development_access(request):
        return {'username': user.username, 'role': user.role, 'csrf': DEV_CSRF, 'development_mode': True}
    return {'username': user.username, 'role': user.role, 'csrf': csrf(request.cookies['tracex_session'])}

@router.post('/auth/logout')
def logout(request: Request, response: Response, user=Depends(current_user)):
    from backend.investigation.auth import development_access
    if development_access(request):
        return {'status': 'development_mode', 'detail': 'Disable TRACEX_DEV_AUTH_BYPASS to restore login'}
    with Session() as db:
        db.execute(delete(LoginSession).where(LoginSession.token_hash == token_digest(request.cookies['tracex_session'])))
        audit(db, 'system', user.username, 'logout', {})
        db.commit()
    response.delete_cookie('tracex_session', path='/')
    return {'status': 'logged_out'}

@router.post('/cases', status_code=201)
def create_case(payload: CreateCase, user=Depends(current_user)):
    if payload.mode == 'DEMONSTRATION' and payload.chain != 'ETH':
        raise HTTPException(422, 'The explicit demonstration fixture uses ETH only')
    with Session() as db:
        if len(db.scalars(select(Case).where(Case.owner == user.username, Case.status.in_(['queued', 'running']))).all()) >= 3:
            raise HTTPException(429, 'At most three queued/running investigations per user')
        case = Case(id=str(uuid.uuid4()), owner=user.username, reference=payload.reference.strip(),
                    mode=payload.mode, request=payload.model_dump(), status='queued')
        db.add(case)
        audit(db, case.id, user.username, 'case_created', {'request': payload.model_dump(), 'software': VERSION})
        db.commit()
        return public_case(case)

@router.get('/cases')
def list_cases(user=Depends(current_user), limit: int = 50):
    if not 1 <= limit <= 200:
        raise HTTPException(422, 'Limit must be 1–200')
    with Session() as db:
        query = select(Case).order_by(Case.created.desc()).limit(limit)
        if user.role not in ('ADMIN', 'SUPERVISOR'):
            query = query.where(Case.owner == user.username)
        return [public_case(c) for c in db.scalars(query)]

@router.get('/cases/{case_id}')
def get_case(case_id: str, user=Depends(current_user)):
    with Session() as db:
        case = permitted(db, case_id, user)
        should_run = bool(
            os.getenv('VERCEL')
            and case.status == 'queued'
            and (case.lease_until or 0) <= time.time()
            and (case.attempts or 0) < 3
        )
    if should_run:
        from backend.investigation.worker import run_one
        try:
            run_one()
        except Exception:
            pass
    with Session() as db:
        case = permitted(db, case_id, user)
        audit(db, case_id, user.username, 'case_viewed', {})
        db.commit()
        return public_case(case)

@router.post('/cases/{case_id}/cancel')
def cancel(case_id: str, user=Depends(current_user)):
    with Session() as db:
        case = permitted(db, case_id, user)
        if case.status not in ('queued', 'running'):
            raise HTTPException(409, 'Case is not running')
        case.status, case.lease_token = 'cancelled', None
        audit(db, case_id, user.username, 'cancelled', {})
        db.commit()
        return public_case(case)

class Annotation(BaseModel):
    text: str = Field(min_length=1, max_length=4000)
    classification: str = Field(pattern='^(observation|inference|exchange_confirmed_identity)$')
    evidence_ids: list[str] = Field(default_factory=list, max_length=30)

@router.post('/cases/{case_id}/annotations')
def annotate(case_id: str, payload: Annotation, user=Depends(current_user)):
    with Session() as db:
        permitted(db, case_id, user)
        for eid in payload.evidence_ids:
            evidence = db.get(Evidence, eid)
            if not evidence or evidence.case_id != case_id:
                raise HTTPException(422, 'Evidence must belong to this case')
        if payload.classification == 'exchange_confirmed_identity':
            if user.role not in ('ADMIN','SUPERVISOR') or not payload.evidence_ids:
                raise HTTPException(422, 'Exchange identity confirmation requires supervisor review and supporting evidence')
            if not any(db.get(Evidence,eid).content.get('kind') == 'exchange_response' for eid in payload.evidence_ids):
                raise HTTPException(422, 'Attach the exchange response; chain receipts alone do not establish customer identity')
        audit(db, case_id, user.username, 'annotation', payload.model_dump())
        db.commit()
    return {'status': 'recorded'}

@router.get('/cases/{case_id}/audit')
def audit_events(case_id: str, user=Depends(current_user)):
    with Session() as db:
        permitted(db, case_id, user)
        return [{'id': a.id, 'actor': a.actor, 'action': a.action, 'timestamp': a.timestamp,
                 'details': a.details, 'sha256': a.content_hash}
                for a in db.scalars(select(AuditEvent).where(AuditEvent.case_id == case_id).order_by(AuditEvent.timestamp))]

@router.get('/cases/{case_id}/evidence/{evidence_id}')
def evidence(case_id: str, evidence_id: str, user=Depends(current_user)):
    with Session() as db:
        permitted(db, case_id, user)
        record = db.get(Evidence, evidence_id)
        if not record or record.case_id != case_id:
            raise HTTPException(404, 'Evidence not found')
        audit(db, case_id, user.username, 'evidence_viewed', {'evidence_id': evidence_id})
        db.commit()
        return {'id': record.id, 'content': record.content, 'captured': record.captured}

@router.post('/cases/{case_id}/evidence/export')
def export(case_id: str, user=Depends(current_user)):
    from backend.investigation.store import CaseReview, Alert, Watch
    from backend.investigation.discovery import discovery
    with Session() as db:
        case = permitted(db, case_id, user)
        if case.status in ('queued', 'running'):
            raise HTTPException(409, 'Export requires a terminal investigation state')
        export_id = str(uuid.uuid4())
        audit(db, case_id, user.username, 'export_created', {'export_id': export_id, 'mode': case.mode})
        db.flush()
        evidence_rows = db.scalars(select(Evidence).where(Evidence.case_id == case_id).order_by(Evidence.id)).all()
        audit_rows = db.scalars(select(AuditEvent).where(AuditEvent.case_id == case_id).order_by(AuditEvent.timestamp)).all()
        for e in evidence_rows:
            if digest(e.content) != e.id:
                raise HTTPException(409, 'Preserved evidence integrity mismatch; export refused')
        for a in audit_rows:
            expected={'case_id':a.case_id,'actor':a.actor,'action':a.action,'details':a.details,'timestamp':a.timestamp}
            if digest(expected) != a.content_hash:
                raise HTTPException(409, 'Audit record integrity mismatch; export refused')
        files = {'investigation.json': canonical(public_case(case)),
                 'discovery.json':canonical(discovery(case.result) if case.result else None),
                 'reviews.json':canonical([{'actor':r.actor,'decision':r.decision,'note':r.note,'result_sha256':r.result_sha256,'created':r.created} for r in db.scalars(select(CaseReview).where(CaseReview.case_id==case_id))]),
                 'alerts.json':canonical([{'id':a.id,'kind':a.kind,'payload':a.payload,'created':a.created,'acknowledged_by':a.acknowledged_by} for a in db.scalars(select(Alert).where(Alert.case_id==case_id))]),
                 'evidence.json': canonical([{'id': e.id, 'content': e.content} for e in evidence_rows]),
                 'audit.json': canonical([{'actor': a.actor, 'action': a.action, 'timestamp': a.timestamp,
                                          'details': a.details, 'sha256': a.content_hash} for a in audit_rows]),
                 'readme.txt': f'Mode: {case.mode}\nSoftware: {VERSION}\nIntegrity hashes do not establish truth, ownership, admissibility, or official certification. Attribution is an investigative hypothesis. Legal review pending.\n'}
        manifest = {'export_id': export_id, 'case_id': case_id, 'mode': case.mode, 'software': VERSION,
                    'created_at': time.time(), 'files': {name: {'sha256': hashlib.sha256(content.encode()).hexdigest(),
                    'bytes': len(content.encode())} for name, content in files.items()}}
        bundle = {'manifest': manifest, 'manifest_sha256': digest(manifest), 'files': files}
        db.add(Export(id=export_id, case_id=case_id, manifest=manifest, bundle=bundle))
        db.commit()
        return bundle

class VerifyPayload(BaseModel):
    export_id: str
    files: dict[str, str]
    manifest: dict

@router.post('/cases/{case_id}/evidence/verify')
def verify(case_id: str, payload: VerifyPayload, user=Depends(current_user)):
    with Session() as db:
        permitted(db, case_id, user)
        saved = db.get(Export, payload.export_id)
        if not saved or saved.case_id != case_id:
            raise HTTPException(404, 'Trusted export manifest not found')
        expected = saved.manifest['files']
        errors = []
        if payload.manifest != saved.manifest:
            errors.append('Manifest differs from server-retained original')
        if set(payload.files) != set(expected):
            errors.append('Missing or unexpected files')
        for name, definition in expected.items():
            content = payload.files.get(name)
            if content is None or len(content.encode()) != definition['bytes'] or hashlib.sha256(content.encode()).hexdigest() != definition['sha256']:
                errors.append(f'Integrity mismatch: {name}')
        audit(db, case_id, user.username, 'export_verified', {'export_id': payload.export_id, 'errors': errors})
        db.commit()
        return {'valid': not errors, 'errors': errors, 'scope': 'Byte integrity against server-retained manifest, not factual/legal authenticity'}

class Chat(BaseModel):
    message: str = Field(min_length=1, max_length=2000)

@router.post('/cases/{case_id}/copilot/chat')
def chat(case_id: str, payload: Chat, user=Depends(current_user)):
    with Session() as db:
        case = permitted(db, case_id, user)
        result = case.result or {}
        audit(db, case_id, user.username, 'assistant_query', {'message': payload.message, 'software': VERSION})
        db.commit()
        return {'mode': case.mode, 'engine': 'deterministic_evidence_summary', 'is_llm': False,
                'reply': f"Case {case.reference}: {case.status}. {len(result.get('edges', []))} observed/simulated events. This summary does not determine guilt or customer identity.",
                'findings': result.get('findings', []), 'limitations': result.get('limitations', []),
                'citations': sorted({e['evidence_id'] for e in result.get('edges', [])})}

class Notice(BaseModel):
    label_id: str

@router.post('/cases/{case_id}/notice-draft')
def notice(case_id: str, payload: Notice, user=Depends(current_user)):
    with Session() as db:
        case = permitted(db, case_id, user)
        if case.status not in ('partial','completed'):
            raise HTTPException(409, 'A finished investigation result is required before drafting a request')
        result = case.result or {}
        match = next((x for x in result.get('exits', []) if x['id'] == payload.label_id), None)
        if not match or case.mode != 'INVESTIGATION':
            raise HTTPException(422, 'A sourced exchange endpoint in an investigation is required')
        selected = [e for e in result['edges'] if e['to'] == match['address']]
        draft = {'title': 'Investigative information request — unsigned draft', 'case_reference': case.reference,
                 'recipient': match['name'], 'address': match['address'], 'source': match['source'],
                 'compliance_contact':match.get('details',{}).get('compliance_contact'),
                 'contact_review_status':match.get('details',{}).get('contact_review_status','review_required'),
                 'contact_instruction':'Reverify contact details and authority before sending; no communication has been sent',
                 'events': selected, 'request': 'Please review and preserve relevant account and transaction records, subject to applicable authority and procedure.',
                 'legal_review': 'PENDING', 'legal_basis': None, 'signatory': None,
                 'bsa_section_63_preparation': {'record_description': 'Attached investigation and original provider records',
                    'production_method': VERSION, 'device_details': None, 'lawful_control_and_operation': None,
                    'responsible_person': None, 'expert_part': None, 'hash_report': 'Use server-retained evidence export manifest'},
                 'disclaimer': 'Not a freeze order, certificate, government communication, or determination of admissibility. Applicable authority and BSA Section 63 certificate schedule must be reviewed and completed by qualified authorized persons.'}
        audit(db, case_id, user.username, 'notice_draft', draft)
        db.commit()
        return draft

from backend.investigation.registry import LabelInput, save_label, ImportInput, ImportApproval, revision

@router.post('/labels')
def label(payload:LabelInput,user=Depends(current_user)):
    if user.role!='ADMIN':raise HTTPException(403,'Administrator review required')
    with Session() as db:
        data=save_label(db,payload,user.username)
        db.commit()
        return data

@router.post('/registry/imports',status_code=201)
def stage_registry_import(payload:ImportInput,user=Depends(current_user)):
    from backend.investigation.store import RegistryImport
    if user.role!='ADMIN':raise HTTPException(403,'Administrator review required')
    with Session() as db:
        rows=[r.model_dump() for r in payload.records]
        expected={f"{r.chain}:{r.address}":revision(db.get(Label,f"{r.chain}:{r.address}")) for r in payload.records}
        data={'records':rows,'expected_revisions':expected,'source_description':payload.source_description}
        row=RegistryImport(id=str(uuid.uuid4()),owner=user.username,payload=data,sha256=digest(data),expires=time.time()+1800)
        db.add(row);audit(db,'system',user.username,'registry_import_staged',{'id':row.id,'sha256':row.sha256,'count':len(rows)})
        db.commit()
        return {'id':row.id,'records':rows,'updates_existing':[key for key,value in expected.items() if value is not None],
                'expires':row.expires,'warning':'No labels changed. Review every source and contact before approving. Uploaded claims are not independently verified by TraceX.'}

@router.post('/registry/imports/{import_id}/approve')
def approve_registry_import(import_id:str,payload:ImportApproval,user=Depends(current_user)):
    from backend.investigation.store import RegistryImport
    if user.role!='ADMIN':raise HTTPException(403,'Administrator review required')
    with Session() as db:
        row=db.scalar(select(RegistryImport).where(RegistryImport.id==import_id).with_for_update())
        if not row:raise HTTPException(404,'Import not found')
        if row.approved_at:return {'id':row.id,'status':'already_approved'}
        if row.expires<time.time():raise HTTPException(409,'Import preview expired; upload again for current conflict checks')
        if digest(row.payload)!=row.sha256:raise HTTPException(409,'Import integrity mismatch')
        for lid,expected in row.payload['expected_revisions'].items():
            current=db.scalar(select(Label).where(Label.id==lid).with_for_update())
            if revision(current)!=expected:raise HTTPException(409,'Registry changed after preview; upload again and review the conflict')
        # Revalidate expiry/date policy at approval, not only at upload time.
        try:records=[LabelInput.model_validate(data) for data in row.payload['records']]
        except ValueError:raise HTTPException(409,'Review dates are no longer valid; stage a corrected import') from None
        for record in records:save_label(db,record,user.username)
        row.approved_at=time.time()
        audit(db,'system',user.username,'registry_import_approved',{'id':row.id,'sha256':row.sha256,'count':len(records),'review_note':payload.review_note})
        from sqlalchemy.exc import IntegrityError, OperationalError
        try:db.commit()
        except (IntegrityError,OperationalError):
            db.rollback()
            raise HTTPException(409,'Concurrent registry update; no batch committed. Preview again before approval') from None
        return {'id':row.id,'status':'approved','count':len(records)}

class EvidenceUpload(BaseModel):
    filename: str = Field(min_length=1,max_length=200)
    content: str = Field(max_length=5_000_000)
    source_description: str = Field(min_length=10,max_length=2000)
    kind: str = Field(pattern='^(exchange_response|external_document)$')

@router.post('/cases/{case_id}/evidence/attach')
def attach_evidence(case_id: str, payload: EvidenceUpload, user=Depends(current_user)):
    with Session() as db:
        case=permitted(db,case_id,user)
        content={'case_id':case_id,'mode':case.mode,'submitted_by':user.username,'submitted_at':time.time(),
                 'authenticity':'unverified_submission','file_sha256':hashlib.sha256(payload.content.encode()).hexdigest(),**payload.model_dump()}
        eid=digest(content)
        db.add(Evidence(id=eid,case_id=case_id,content=content))
        audit(db,case_id,user.username,'external_evidence_attached',{'evidence_id':eid,'filename':payload.filename,'kind':payload.kind})
        db.commit()
        return {'evidence_id':eid,'authenticity':'unverified_submission'}

@router.post('/cases/{case_id}/replay')
def replay_case(case_id: str, user=Depends(current_user)):
    from backend.investigation.replay import replay
    from backend.investigation.providers import Unavailable
    with Session() as db:
        case = permitted(db, case_id, user)
        if case.mode != 'INVESTIGATION' or not case.result:
            raise HTTPException(409, 'Replay requires a preserved investigation result')
        if case.status in ('queued', 'running'):
            raise HTTPException(409, 'Wait for the background investigation to finish before replay')
        if case.result.get('version') != VERSION:
            raise HTTPException(409, 'Replay requires the original software version; this result predates the current tracing method. Preserve it and create a new run for current analysis.')
        records = [r for r in db.scalars(select(Evidence).where(Evidence.case_id == case_id).order_by(Evidence.captured))
                   if (r.content.get('run_id') == case.result['run_id'] if case.result.get('run_id')
                       else r.content.get('attempt_id') == case.result.get('attempt_id'))]
        try:
            if any(digest(r.content) != r.id for r in records):
                raise HTTPException(409, 'Preserved evidence integrity mismatch; replay refused')
            replayed = replay(case.result.get('execution_request', case.request), records, case.result.get('label_snapshot', []))
        except (Unavailable, ValueError):
            raise HTTPException(409, 'Recorded evidence is insufficient for offline replay') from None
        original = {k:v for k,v in case.result.items() if k not in ('attempt_id','label_snapshot','run_id','execution_request')}
        same = digest(original) == digest(replayed)
        audit(db, case_id, user.username, 'offline_replay', {'matches':same,'original':digest(original),'replayed':digest(replayed)})
        db.commit()
        return {'matches':same,'original_sha256':digest(original),'replayed_sha256':digest(replayed),'network_used':False}

class BridgeLink(BaseModel):
    destination_case_id: str
    source_evidence_id: str
    destination_evidence_id: str

@router.post('/cases/{case_id}/bridge-links')
def bridge_link(case_id: str, payload: BridgeLink, user=Depends(current_user)):
    import json
    from backend.investigation.bridges import cctp_v1_link
    with Session() as db:
        source = permitted(db, case_id, user)
        destination = permitted(db, payload.destination_case_id, user)
        if source.mode != 'INVESTIGATION' or destination.mode != 'INVESTIGATION':
            raise HTTPException(422, 'Bridge proof requires investigation evidence')
        if source.request['chain'] == destination.request['chain']:
            raise HTTPException(422, 'Different chains required')
        try:
            configs=json.loads(os.getenv('CCTP_V1_TRANSMITTERS') or '{}')
        except ValueError:
            raise HTTPException(503, 'Invalid bridge registry configuration') from None
        if not all(c.request['chain'] in configs for c in (source,destination)):
            raise HTTPException(409, 'Verified CCTP v1 contract/domain registry is not configured')
        receipts=[]
        for case,eid in ((source,payload.source_evidence_id),(destination,payload.destination_evidence_id)):
            record=db.get(Evidence,eid)
            if record and digest(record.content) != record.id:
                raise HTTPException(409, 'Preserved evidence integrity mismatch')
            if not record or record.case_id!=case.id or record.content.get('query',{}).get('payload',{}).get('method')!='eth_getTransactionReceipt':
                raise HTTPException(422, 'Preserved receipt evidence required for each case')
            receipt=record.content['response'].get('result',{})
            if receipt.get('transactionHash') not in {e['tx_hash'] for e in (case.result or {}).get('edges',[])}:
                raise HTTPException(422, 'Receipt must correspond to a persisted case event')
            receipts.append(receipt)
        result=cctp_v1_link(*receipts,configs[source.request['chain']],configs[destination.request['chain']])
        result['evidence_ids']=[payload.source_evidence_id,payload.destination_evidence_id]
        audit(db,case_id,user.username,'bridge_link_reviewed',result)
        audit(db,destination.id,user.username,'bridge_link_reviewed',result)
        db.commit()
        return result
````

## File: backend/investigation/models.py
````python
from typing import Literal
from pydantic import BaseModel, Field, model_validator

class CreateCase(BaseModel):
    reference: str = Field(min_length=1, max_length=160)
    mode: Literal['INVESTIGATION', 'DEMONSTRATION'] = 'INVESTIGATION'
    chain: Literal['ETH', 'POLYGON', 'BSC', 'TRON'] = 'ETH'
    tx_hash: str = Field(pattern=r'^(0x)?[a-fA-F0-9]{64}$')
    event_index: int = Field(default=-1, ge=-1)
    max_hops: int = Field(default=5, ge=1, le=15)
    max_nodes: int = Field(default=100, ge=2, le=1000)
    max_pages: int = Field(default=5, ge=1, le=20)
    end_timestamp: int | None = Field(default=None, ge=0)
    include_internal: bool = False
    demo_preset: Literal['basic', 'top_tier_scam'] | None = None

    @model_validator(mode='after')
    def canonical_hash(self):
        self.tx_hash = self.tx_hash.lower()
        if self.chain == 'TRON':
            self.tx_hash = self.tx_hash.removeprefix('0x')
        elif not self.tx_hash.startswith('0x'):
            raise ValueError('EVM transaction hashes must start with 0x')
        if not self.reference.strip():
            raise ValueError('Reference cannot be blank')
        return self

class Credentials(BaseModel):
    username: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=1, max_length=256)
````

## File: backend/investigation/worker.py
````python
"""Durable database queue worker: python -m backend.investigation.worker."""
import time
import uuid
import logging
import os
from dotenv import load_dotenv
load_dotenv()
from sqlalchemy import select, update, or_
from backend.investigation.store import Session, Case, Evidence, Label, WorkerHeartbeat, audit, digest, initialize, TraceWork
from backend.investigation.providers import provider_for, BudgetExhausted, RetryableUnavailable, Unavailable
from backend.investigation.engine import trace, DemoProvider, VERSION
from backend.investigation.registry import eligibility, contact_status

def slice_allowance():
    try:
        return max(1, min(100, int(os.getenv('TRACEX_MAX_WORK_SLICES', '20'))))
    except ValueError:
        return 20

def run_one():
    now = time.time()
    with Session() as db:
        db.merge(WorkerHeartbeat(id='worker', updated=now))
        db.commit()
        for stale in db.scalars(select(Case).where(Case.status == 'running', Case.lease_until < now, Case.attempts >= 3)):
            stale.status, stale.error = 'failed', 'Worker lease expired after three attempts; evidence remains available'
            audit(db, stale.id, 'worker', 'lease_exhausted', {})
        db.commit()
        eligible = or_((Case.status == 'queued') & (Case.lease_until <= now), (Case.status == 'running') & (Case.lease_until < now))
        # Fresh jobs and older yielded slices get a turn before a just-yielded
        # case; a large investigation must not monopolize the single worker.
        candidate = db.scalar(select(Case).where(eligible, Case.attempts < 3).order_by(Case.lease_until, Case.created).limit(1))
        if not candidate:
            return False
        case_id, token = candidate.id, str(uuid.uuid4())
        changed = db.execute(update(Case).where(Case.id == case_id, eligible).values(
            status='running', lease_token=token, lease_until=now+240, attempts=Case.attempts+1))
        db.commit()
        if changed.rowcount != 1:
            return True
        case = db.get(Case, case_id, populate_existing=True)
        request = dict(case.request)
        labels = [{'id': l.id, 'chain': l.chain, 'address': l.address, 'name': l.name, 'kind': l.kind,
                                'source': l.source, 'verified_at': l.verified_at, 'details': {**l.details,'contact_review_status':contact_status(l)}} for l in db.scalars(select(Label)) if eligibility(l) == 'active']
        work = db.get(TraceWork, case_id)
        if work is None:
            execution_request = dict(request)
            execution_request['evm_confirmations'] = os.getenv('EVM_CONFIRMATIONS', '12')
            if execution_request.get('end_timestamp') is None:
                execution_request['end_timestamp'] = int(now)
            else:
                execution_request['end_timestamp'] = min(execution_request['end_timestamp'], int(now))
            work = TraceWork(case_id=case_id, payload={
                'run_id': str(uuid.uuid4()), 'version': VERSION, 'request_sha256': digest(request),
                'execution_request': execution_request, 'label_snapshot': labels,
                'slices': 0, 'slice_limit': slice_allowance(), 'paused_for_budget': False,
                'saved_responses': 0, 'phase': 'starting', 'updated': now})
            db.add(work)
        state = dict(work.payload)
        state['slices'] += 1
        state.update(phase='running', updated=now)
        work.payload = state
        labels = state['label_snapshot']
        execution_request = state['execution_request']
        records = [r for r in db.scalars(select(Evidence).where(Evidence.case_id == case_id).order_by(Evidence.captured))
                   if r.content.get('run_id') == state['run_id']]
        audit(db, case_id, 'worker', 'trace_started', {'attempt': case.attempts, 'slice': state['slices'],
                  'software': VERSION, 'request': execution_request, 'label_snapshot': labels,
                  'reused_responses': len(records), 'run_id': state['run_id']})
        db.commit()

    def leased(db):
        case = db.get(Case, case_id)
        if not case or case.status != 'running' or case.lease_token != token:
            raise RuntimeError('Investigation cancelled or worker lease superseded')
        case.lease_until = time.time() + 240
        db.merge(WorkerHeartbeat(id='worker', updated=time.time()))
        return case

    def decorate(result):
        return {**result, 'label_snapshot': labels, 'attempt_id': token,
                'run_id': state['run_id'], 'execution_request': execution_request}

    def capture(record):
        content = {'case_id': case_id, 'attempt_id': token, 'run_id': state['run_id'], **record}
        eid = digest(content)
        with Session() as db:
            leased(db)
            db.merge(Evidence(id=eid, case_id=case_id, content=content))
            work = db.get(TraceWork, case_id)
            work.payload = {**work.payload, 'saved_responses': work.payload['saved_responses'] + 1,
                            'phase': 'fetching evidence', 'updated': time.time()}
            db.commit()
        return eid

    last_progress = [0.0]
    def progress(result):
        if time.monotonic() - last_progress[0] < 0.5:
            return
        with Session() as db:
            case = leased(db)
            # Rebuilding the chronological ledger from saved responses must not
            # make the visible graph shrink at the beginning of every slice.
            if not case.result or len(result['edges']) >= len(case.result.get('edges', [])):
                case.result = decorate(result)
            work = db.get(TraceWork, case_id)
            work.payload = {**work.payload, 'phase': 'following transfers', 'updated': time.time()}
            db.commit()
        last_progress[0] = time.monotonic()

    yielded = False
    retry_at = None
    next_frontier = state.get('frontier')
    try:
        if state['version'] != VERSION or state['request_sha256'] != digest(request):
            raise Unavailable('Checkpoint software or request changed; preserve this case and start a new run')
        if next_frontier is not None and digest(next_frontier) != state.get('frontier_sha256'):
            raise Unavailable('Traversal checkpoint integrity mismatch; continuation refused')
        if request['mode'] == 'DEMONSTRATION' and request.get('demo_preset') == 'top_tier_scam':
            from backend.investigation.demo_scam_generator import generate_top_tier_scam
            result = decorate(generate_top_tier_scam(capture, request['tx_hash'], request.get('chain', 'ETH')))
        else:
            provider = DemoProvider(capture) if request['mode'] == 'DEMONSTRATION' else provider_for(request['chain'], capture, request['max_pages'])
            provider.include_internal = request.get('include_internal', False)
            provider.confirmations = int(execution_request.get('evm_confirmations', '12'))
            if not 0 <= provider.confirmations <= 10000:
                raise ValueError('EVM_CONFIRMATIONS must be between 0 and 10000')
            provider.end_timestamp = execution_request.get('end_timestamp')
            provider.progress = progress
            if request['mode'] != 'DEMONSTRATION':
                provider.restore(records)
            result = decorate(trace(execution_request, provider, labels, checkpoint=next_frontier))
        next_frontier = None
        status = 'partial' if result['coverage'] == 'partial' else 'completed'
        error = None
    except RetryableUnavailable as exc:
        next_frontier = getattr(exc, 'checkpoint', next_frontier)
        partial = getattr(exc, 'partial_result', None)
        with Session() as db:
            previous = db.get(Case, case_id)
            result = decorate(partial) if partial else previous.result
            failures = previous.attempts
        status = 'queued' if failures < 3 else ('partial' if result else 'failed')
        error = str(exc)
        if status == 'queued':
            retry_at = time.time() + max(min(120, 30 * (2 ** (failures - 1))), getattr(exc,'retry_after',None) or 0)
        elif result:
            result = {**result, 'coverage':'partial', 'limitations':sorted(set(result['limitations']) | {'Automatic provider retries exhausted: '+error})}
    except BudgetExhausted as exc:
        next_frontier = getattr(exc, 'checkpoint', next_frontier)
        yielded = True
        partial = getattr(exc, 'partial_result', None)
        with Session() as db:
            previous = db.get(Case, case_id).result
        result = decorate(partial) if partial else previous
        # Bounded automatic continuation protects the shared provider quota.
        # Normal time slices do not consume crash-recovery attempts.
        limit = state.get('slice_limit', slice_allowance())
        status = 'queued' if state['slices'] < limit else 'partial'
        error = None if status == 'queued' else 'Automatic continuation limit reached; preserved work is available for review'
        if status == 'partial' and result:
            result = {**result, 'coverage': 'partial', 'limitations': sorted(set(result['limitations']) | {error})}
    except Exception as exc:
        logging.error('Case %s failed with exception type %s', case_id, type(exc).__name__)
        with Session() as db:
            result = db.get(Case, case_id).result
        status = 'failed'
        error = str(exc) if isinstance(exc, (Unavailable, ValueError)) else 'Investigation failed; inspect private worker logs'
    with Session() as db:
        case = db.get(Case, case_id)
        if case and case.status == 'running' and case.lease_token == token:
            case.result, case.status, case.error = result, status, error
            case.lease_until = (retry_at or time.time()) if status == 'queued' else 0
            if yielded:
                case.attempts = max(0, case.attempts - 1)
            work = db.get(TraceWork, case_id)
            work.payload = {**work.payload, 'phase': 'waiting to retry provider' if retry_at else 'continuing automatically' if status == 'queued' else status,
                            'frontier':next_frontier, 'frontier_sha256':digest(next_frontier) if next_frontier else None,
                            'paused_for_budget': yielded and status == 'partial',
                            'retry_at': retry_at,
                            'updated': time.time()}
            audit(db, case_id, 'worker', 'provider_retry_scheduled' if retry_at else 'trace_checkpointed' if yielded else 'trace_finished',
                  {'status': status, 'error': error, 'slice': state['slices'],
                   'retry_at':retry_at, 'run_id': state['run_id'], 'result_sha256': digest(result) if result else None})
            db.commit()
    return True

def main():
    initialize()
    from backend.investigation.monitoring import schedule_one
    while True:
        schedule_one()
        if not run_one():
            time.sleep(2)

if __name__ == '__main__':
    main()
````

## File: backend/investigation/workflow.py
````python
"""Authenticated complaint intake and investigator workflow."""
import time
import uuid
import html
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import HTMLResponse, Response
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select
from backend.investigation.auth import current_user, permitted
from backend.investigation.store import Session, Complaint, Case, Evidence, User, CaseReview, Watch, Alert, Label, LabelVersion, audit, digest
from backend.investigation.intake import Intake, discover
from backend.investigation.models import CreateCase
from backend.investigation.providers import provider_for, Unavailable

router=APIRouter(prefix='/api/v1')

def complaint_access(db,cid,user):
    row=db.get(Complaint,cid)
    if not row or (row.owner!=user.username and user.role not in ('ADMIN','SUPERVISOR')):raise HTTPException(404,'Complaint not found')
    return row

class TransactionLookup(BaseModel):
    reference: str = Field(min_length=1, max_length=160)
    chain: Literal['ETH','POLYGON','BSC','TRON'] = 'ETH'
    tx_hash: str

    @model_validator(mode='after')
    def normalize(self):
        validated = CreateCase(reference=self.reference.strip(), chain=self.chain, tx_hash=self.tx_hash.strip())
        self.reference, self.tx_hash = validated.reference, validated.tx_hash
        return self

@router.post('/complaints/from-transaction', status_code=201)
def transaction_complaint(payload:TransactionLookup, user=Depends(current_user)):
    """Decode a known transaction so officers need not find a token or log index."""
    from backend.investigation.engine import amount
    cid = str(uuid.uuid4())
    reported = {**payload.model_dump(), 'source_system':'manual_transaction_lookup'}
    with Session() as db:
        db.add(Complaint(id=cid, owner=user.username, payload=reported))
        audit(db,cid,user.username,'transaction_lookup_requested',reported)
        db.commit()
    def capture(data):
        content={'case_id':cid,'purpose':'complaint_candidate_discovery',**data}
        eid=digest(content)
        with Session() as db:
            db.merge(Evidence(id=eid,case_id=cid,content=content));db.commit()
        return eid
    candidates=[]
    try:
        provider=provider_for(payload.chain,capture,pages=1)
        provider.deadline=time.monotonic()+60
        candidates=[{**event,'amount':amount(event['raw_amount'],event['decimals']),
                     'reported_amount_matches':None} for event in provider.events(payload.tx_hash)]
        limitations=sorted(provider.reasons)
        status='candidates_ready'
    except (Unavailable,ValueError) as exc:
        limitations=[str(exc)];status='unavailable'
    except Exception as exc:
        import logging
        logging.error('Transaction lookup %s failed with %s',cid,type(exc).__name__)
        limitations=['Provider response could not be interpreted; no replacement data was generated'];status='unavailable'
    with Session() as db:
        row=db.get(Complaint,cid)
        row.candidates,row.limitations,row.status=candidates,limitations,status
        audit(db,cid,user.username,'candidate_search_finished',{'count':len(candidates),'limitations':limitations})
        db.commit()
    return {'id':cid,'status':status,'candidates':candidates,'limitations':limitations,'selection_required':True}

@router.post('/complaints',status_code=201)
def complaint(payload:Intake,user=Depends(current_user)):
    if payload.incident_timestamp>time.time()+300:raise HTTPException(422,'Incident time cannot be in the future')
    with Session() as db:
        row=Complaint(id=str(uuid.uuid4()),owner=user.username,payload=payload.model_dump())
        db.add(row);audit(db,row.id,user.username,'complaint_received',payload.model_dump());db.commit();cid=row.id
    def capture(data):
        content={'case_id':cid,'purpose':'complaint_candidate_discovery',**data};eid=digest(content)
        with Session() as db:
            db.merge(Evidence(id=eid,case_id=cid,content=content));db.commit()
        return eid
    try:
        provider=provider_for(payload.chain,capture,pages=3)
        provider.deadline=time.monotonic()+60
        candidates,limitations=discover(payload,provider)
        status='candidates_ready'
    except (Unavailable,ValueError) as exc:
        candidates,limitations,status=[],[str(exc)],'unavailable'
    except Exception as exc:
        import logging
        logging.error('Complaint %s lookup failed with %s',cid,type(exc).__name__)
        candidates,limitations,status=[],['Provider response could not be interpreted; no replacement data was generated'],'unavailable'
    with Session() as db:
        row=db.get(Complaint,cid);row.candidates=candidates;row.limitations=limitations;row.status=status
        audit(db,cid,user.username,'candidate_search_finished',{'count':len(candidates),'limitations':limitations});db.commit()
    return {'id':cid,'status':status,'candidates':candidates,'limitations':limitations,'selection_required':True}

@router.get('/complaints')
def complaints(user=Depends(current_user)):
    with Session() as db:
        query=select(Complaint).order_by(Complaint.created.desc()).limit(100)
        if user.role not in ('ADMIN','SUPERVISOR'):query=query.where(Complaint.owner==user.username)
        return [{'id':r.id,'payload':r.payload,'status':r.status,'candidates':r.candidates,'limitations':r.limitations} for r in db.scalars(query)]

class Confirm(BaseModel):
    candidate_id:str
    max_hops:int=Field(default=5,ge=1,le=15)
    max_nodes:int=Field(default=100,ge=2,le=1000)

@router.post('/complaints/{complaint_id}/confirm',status_code=201)
def confirm(complaint_id:str,payload:Confirm,user=Depends(current_user)):
    with Session() as db:
        row=complaint_access(db,complaint_id,user)
        event=next((e for e in row.candidates if e['id']==payload.candidate_id),None)
        if not event:raise HTTPException(422,'Select a preserved candidate transfer')
        if len(db.scalars(select(Case).where(Case.owner==user.username,Case.status.in_(['queued','running']))).all())>=3:raise HTTPException(429,'At most three active cases per user')
        evidence=db.get(Evidence,event['evidence_id'])
        if not evidence or digest(evidence.content)!=evidence.id:raise HTTPException(409,'Candidate evidence is missing or altered')
        request=CreateCase(reference=row.payload['reference'],chain=row.payload['chain'],tx_hash=event['tx_hash'],event_index=event['event_index'],max_hops=payload.max_hops,max_nodes=payload.max_nodes).model_dump()
        request['complaint']={'id':row.id,'reported':row.payload,'selected_event':event,'limitations':row.limitations}
        request['expected_root']={k:event[k] for k in ('id','from','to','asset','raw_amount','decimals','block')}
        case=Case(id=str(uuid.uuid4()),owner=user.username,reference=row.payload['reference'],mode='INVESTIGATION',request=request)
        db.add(case)
        copied=[]
        for original in db.scalars(select(Evidence).where(Evidence.case_id==row.id)):
            if digest(original.content)!=original.id:raise HTTPException(409,'Intake evidence integrity mismatch')
            content={**original.content,'case_id':case.id,'original_evidence_id':original.id}
            eid=digest(content);db.add(Evidence(id=eid,case_id=case.id,content=content));copied.append(eid)
        audit(db,case.id,user.username,'incident_confirmed',{'complaint_id':row.id,'candidate':event,'evidence_ids':copied})
        db.commit();return {'id':case.id,'status':'queued'}

class Assign(BaseModel):
    username:str=Field(min_length=1,max_length=80)
    reason:str=Field(min_length=10,max_length=2000)

@router.post('/cases/{case_id}/assign')
def assign(case_id:str,payload:Assign,user=Depends(current_user)):
    if user.role not in ('ADMIN','SUPERVISOR'):raise HTTPException(403,'Supervisor required')
    with Session() as db:
        case=permitted(db,case_id,user);target=db.get(User,payload.username)
        if not target or target.disabled:raise HTTPException(422,'Active provisioned user required')
        previous=case.owner;case.owner=target.username
        watch=db.get(Watch,case_id)
        if watch:watch.owner=target.username
        audit(db,case_id,user.username,'case_assigned',{'previous':previous,**payload.model_dump()});db.commit()
    return {'owner':payload.username}

class Review(BaseModel):
    decision:Literal['approved_for_followup','changes_requested','inconclusive']
    note:str=Field(min_length=10,max_length=4000)

@router.post('/cases/{case_id}/review')
def review(case_id:str,payload:Review,user=Depends(current_user)):
    if user.role not in ('ADMIN','SUPERVISOR'):raise HTTPException(403,'Supervisor required')
    with Session() as db:
        case=permitted(db,case_id,user)
        if not case.result or case.status not in ('partial','completed'):raise HTTPException(409,'Finished result required')
        row=CaseReview(case_id=case_id,actor=user.username,result_sha256=digest(case.result),**payload.model_dump());db.add(row)
        audit(db,case_id,user.username,'supervisor_review',{**payload.model_dump(),'result_sha256':row.result_sha256});db.commit()
    return {'status':'recorded','meaning':'Workflow review only; not proof of guilt or legal certification'}

@router.get('/cases/{case_id}/workflow')
def workflow(case_id:str,user=Depends(current_user)):
    with Session() as db:
        case=permitted(db,case_id,user)
        reviews=[{'actor':r.actor,'decision':r.decision,'note':r.note,'created':r.created,'result_sha256':r.result_sha256} for r in db.scalars(select(CaseReview).where(CaseReview.case_id==case_id).order_by(CaseReview.created))]
        watch=db.get(Watch,case_id)
        return {'owner':case.owner,'reviews':reviews,'watch':None if not watch else {'enabled':bool(watch.enabled),'interval':watch.interval,'next_run':watch.next_run,'last_case_id':watch.last_case_id,'state':watch.state}}

class WatchInput(BaseModel):
    enabled:bool=True
    interval:int=Field(default=300,ge=60,le=86400)

@router.post('/cases/{case_id}/watch')
def watch_case(case_id:str,payload:WatchInput,user=Depends(current_user)):
    with Session() as db:
        case=permitted(db,case_id,user)
        if case.mode!='INVESTIGATION' or not case.result or case.status not in ('partial','completed'):raise HTTPException(409,'A finished investigation result is required to establish a monitoring baseline')
        if case.request.get('end_timestamp'):raise HTTPException(422,'A fixed end-time case cannot monitor future transfers')
        row=db.get(Watch,case_id)
        if not row:
            row=Watch(case_id=case_id,owner=case.owner,state={'seen_events':[e['id'] for e in case.result['edges']], 'seen_exits':[e['id'] for e in case.result['exits']]});db.add(row)
        row.enabled=int(payload.enabled);row.interval=payload.interval;row.next_run=time.time()
        audit(db,case_id,user.username,'monitor_configured',payload.model_dump());db.commit()
    return {'status':'enabled' if payload.enabled else 'paused','delivery':'In-app only; periodic confirmed-data polling, not instant or exhaustive surveillance'}

@router.get('/cases/{case_id}/alerts')
def alerts(case_id:str,user=Depends(current_user)):
    with Session() as db:
        permitted(db,case_id,user)
        return [{'id':a.id,'kind':a.kind,'payload':a.payload,'created':a.created,'acknowledged_by':a.acknowledged_by} for a in db.scalars(select(Alert).where(Alert.case_id==case_id).order_by(Alert.created.desc()).limit(200))]

@router.post('/cases/{case_id}/alerts/{alert_id}/acknowledge')
def acknowledge(case_id:str,alert_id:str,user=Depends(current_user)):
    with Session() as db:
        permitted(db,case_id,user);row=db.get(Alert,alert_id)
        if not row or row.case_id!=case_id:raise HTTPException(404,'Alert not found')
        row.acknowledged_by=user.username;audit(db,case_id,user.username,'alert_acknowledged',{'alert_id':alert_id});db.commit()
    return {'status':'acknowledged'}

@router.get('/registry')
def registry(user=Depends(current_user)):
    from backend.investigation.registry import eligibility, contact_status
    with Session() as db:
        return [{'id':r.id,'chain':r.chain,'address':r.address,'name':r.name,'kind':r.kind,'source':r.source,'verified_at':r.verified_at,'details':r.details,'eligibility':eligibility(r),'contact_review_status':contact_status(r)} for r in db.scalars(select(Label).order_by(Label.id).limit(1000))]

@router.get('/registry/history')
def registry_history(label_id:str,user=Depends(current_user)):
    with Session() as db:
        return [{'id':r.id,'payload':r.payload,'reviewer':r.reviewer,'created':r.created,'sha256':r.sha256} for r in db.scalars(select(LabelVersion).where(LabelVersion.label_id==label_id).order_by(LabelVersion.created))]

@router.get('/integrations/status')
def integrations(user=Depends(current_user)):
    return {'NCRP':'Not connected: approved access and agreed schema required','SAHYOG':'Not connected: approved access and agreed schema required','authorized_import':'POST /api/v1/complaints with source_system=authorized_import and external_reference; same permissions and human confirmation as manual intake. This is not an approved NCRP/SAHYOG connector.'}

@router.get('/cases/{case_id}/report',response_class=HTMLResponse)
def report(case_id:str,user=Depends(current_user)):
    from backend.investigation.discovery import discovery
    from backend.investigation.store import AuditEvent
    esc=lambda x:html.escape(str(x))
    with Session() as db:
        case=permitted(db,case_id,user)
        if not case.result or case.status not in ('partial','completed'):raise HTTPException(409,'Finished investigation result required')
        r=case.result;d=discovery(r)
        rows=''.join('<tr>'+''.join('<td>'+esc(v)+'</td>' for v in [e['hop_number'],e['from'],e['to'],e['amount'],e['attributed_raw'],e['evidence_id']])+'</tr>' for e in r['edges'])
        exits=''.join('<li>'+esc(x['name'])+' — '+esc(x['amount'])+' '+esc(x['asset'])+'; source: '+esc(x['source'])+'</li>' for x in d['endpoints'])
        recommendations=''.join('<li>'+esc(x['text'])+'</li>' for x in d['recommendations'])
        annotations=[{'actor':x.actor,'timestamp':x.timestamp,**x.details} for x in db.scalars(select(AuditEvent).where(AuditEvent.case_id==case_id,AuditEvent.action=='annotation'))]
        reviews=[{'actor':x.actor,'decision':x.decision,'note':x.note} for x in db.scalars(select(CaseReview).where(CaseReview.case_id==case_id))]
        audit(db,case_id,user.username,'report_generated',{'result_sha256':digest(r),'format':'html'});db.commit()
        return '<!doctype html><html><head><meta charset="utf-8"><title>TraceX investigation report</title><style>body{font:16px system-ui;margin:3em;color:#182230}table{border-collapse:collapse;width:100%;font-size:11px}td,th{border:1px solid #aaa;padding:8px;overflow-wrap:anywhere}h1{font-size:26px}@media print{body{margin:1cm}}</style></head><body><h1>TraceX — unsigned investigation report</h1><p>'+esc(case.reference)+' | '+esc(case.id)+' | '+esc(case.mode)+' | '+esc(case.status)+'</p><p>Owner: '+esc(case.owner)+'; software: '+esc(r['version'])+'</p><p>Result SHA-256: '+digest(r)+'</p><h2>Scope and method</h2><p>'+esc(r['attribution_explanation'])+'</p><p>'+esc('; '.join(r['limitations']))+'</p><h2>Reached VASP endpoints</h2><ul>'+exits+'</ul><p>Customer identity and current account balances are not established. No endpoint listed means unresolved, not absence of VASP involvement.</p><h2>Recommended follow-up</h2><ul>'+recommendations+'</ul><h2>Transfer ledger</h2><p>Attributed values below are integer base units; asset: '+esc(r['asset'])+'; decimals: '+esc(r['decimals'])+'. Do not sum all hops as loss.</p><table><tr><th>Hop</th><th>From</th><th>To</th><th>Observed units</th><th>Attributed base units</th><th>Evidence ID</th></tr>'+rows+'</table><h2>Supervisor reviews</h2><pre>'+esc(reviews)+'</pre><h2>Investigator annotations</h2><pre>'+esc(annotations)+'</pre><h2>Complaint selection</h2><pre>'+esc(case.request.get('complaint','Advanced transaction input'))+'</pre><p>This is not a government certificate, freeze order, ownership determination or legal admissibility claim. Retain the evidence export with this report.</p></body></html>'

def _build_static_pdf(lines: list[str]) -> bytes:
    """Build a minimal, static, print-ready PDF 1.4 document with no active scripts."""
    def _pdf_escape(s: str) -> str:
        ascii_s = s.encode('latin-1', 'replace').decode('latin-1')
        return ascii_s.replace('\\', '\\\\').replace('(', '\\(').replace(')', '\\)')

    wrapped: list[str] = []
    for raw in lines:
        text = str(raw)
        if not text:
            wrapped.append('')
            continue
        while len(text) > 92:
            wrapped.append(text[:92])
            text = text[92:]
        wrapped.append(text)

    pages_lines = [wrapped[i:i + 48] for i in range(0, max(1, len(wrapped)), 48)]
    objects: list[bytes] = []
    # 1: Catalog, 2: Pages, 3: Font
    objects.append(b'<< /Type /Catalog /Pages 2 0 R >>')
    page_ids = []
    content_start_id = 4
    for idx in range(len(pages_lines)):
        page_ids.append(content_start_id + idx * 2)
    kids = ' '.join(f'{pid} 0 R' for pid in page_ids).encode()
    objects.append(b'<< /Type /Pages /Kids [ ' + kids + b' ] /Count ' + str(len(page_ids)).encode() + b' >>')
    objects.append(b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')

    for page_chunk in pages_lines:
        page_id = len(objects) + 1
        content_id = page_id + 1
        stream_cmds = ['BT', '/F1 10 Tf', '48 756 Td', '14 TL']
        for line in page_chunk:
            stream_cmds.append(f'({_pdf_escape(line)}) Tj T*')
        stream_cmds.append('ET')
        stream_bytes = '\n'.join(stream_cmds).encode('latin-1')
        objects.append(
            f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents {content_id} 0 R >>'.encode()
        )
        objects.append(
            b'<< /Length ' + str(len(stream_bytes)).encode() + b' >>\nstream\n' + stream_bytes + b'\nendstream'
        )

    out = bytearray(b'%PDF-1.4\n')
    offsets = [0]
    for i, obj in enumerate(objects, start=1):
        offsets.append(len(out))
        out.extend(f'{i} 0 obj\n'.encode())
        out.extend(obj)
        out.extend(b'\nendobj\n')
    xref_pos = len(out)
    out.extend(f'xref\n0 {len(objects) + 1}\n0000000000 65535 f \n'.encode())
    for off in offsets[1:]:
        out.extend(f'{off:010d} 00000 n \n'.encode())
    out.extend(f'trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n'.encode())
    return bytes(out)

@router.get('/cases/{case_id}/report.pdf')
def report_pdf(case_id: str, user=Depends(current_user)):
    from backend.investigation.discovery import discovery
    with Session() as db:
        case = permitted(db, case_id, user)
        if not case.result or case.status not in ('partial', 'completed'):
            raise HTTPException(409, 'Finished investigation result required')
        r = case.result
        d = discovery(r)
        lines = [
            'TRACEX - UNSIGNED INVESTIGATION REPORT & DRAFT NOTICE (PENDING LEGAL SIGN-OFF)',
            f'Reference: {case.reference} | Case ID: {case.id}',
            f'Mode: {case.mode} | Status: {case.status} | Owner: {case.owner}',
            f'Engine: {r["version"]} | Result SHA-256: {digest(r)}',
            'NCRP / SAHYOG Integration: NOT CONNECTED (PENDING approved access and schema)',
            'Legal Review: PENDING | Statutory Signatory: NONE (Unsigned Draft)',
            '',
            'SCOPE AND METHOD:',
            r['attribution_explanation'],
        ]
        if r['limitations']:
            lines.append('LIMITATIONS: ' + '; '.join(r['limitations']))
        lines.append('')
        lines.append('REACHED VASP ENDPOINTS:')
        if d['endpoints']:
            for x in d['endpoints']:
                lines.append(f"- {x['name']} | {x['amount']} {x['asset']} | {x['address']} | Source: {x['source']}")
        else:
            lines.append('- None established in this scope (unresolved; not proof of absence).')
        lines.append('')
        lines.append(f"TRANSFER LEDGER (Asset: {r['asset']}, Decimals: {r['decimals']}):")
        for e in r['edges']:
            lines.append(
                f"Hop {e['hop_number']}: {e['from']} -> {e['to']} | Obs: {e['amount']} | Attr(raw): {e['attributed_raw']} | Ev: {e['evidence_id']}"
            )
        lines.append('')
        lines.append('DISCLAIMER: Not a freeze order, BSA Section 63 certificate, or legal admissibility claim.')
        pdf_bytes = _build_static_pdf(lines)
        audit(db, case_id, user.username, 'report_generated', {'result_sha256': digest(r), 'format': 'pdf'})
        db.commit()
        return Response(
            content=pdf_bytes,
            media_type='application/pdf',
            headers={'Content-Disposition': f'attachment; filename="tracex_{case.id}_report.pdf"'},
        )

@router.get('/cases/{case_id}/discovery')
def vasp_discovery(case_id:str,user=Depends(current_user)):
    from backend.investigation.discovery import discovery
    with Session() as db:
        case=permitted(db,case_id,user)
        if not case.result:raise HTTPException(409,'Result required')
        return discovery(case.result)

class SwapContinuation(BaseModel):
    event_id:str

class BridgeContinuation(BaseModel):
    destination_case_id:str
    source_evidence_id:str
    destination_evidence_id:str

def receipt_for(db,case,eid):
    record=db.get(Evidence,eid)
    if not record or record.case_id!=case.id or digest(record.content)!=record.id:raise HTTPException(409,'Preserved evidence missing or altered')
    if record.content.get('query',{}).get('payload',{}).get('method')!='eth_getTransactionReceipt':raise HTTPException(422,'Receipt evidence required')
    return record.content['response']['result']

def queue_continuation(db,parent,user,chain,tx,proof,evidence_records):
    if parent.status not in ('partial','completed'):raise HTTPException(409,'Finish the source investigation before protocol continuation')
    if len(db.scalars(select(Case).where(Case.owner==user.username,Case.status.in_(['queued','running']))).all())>=3:raise HTTPException(429,'At most three active cases per user')
    key=digest({'parent':parent.id,'chain':chain,'tx':tx,'proof':proof})
    # Deterministic ID makes repeated submissions idempotent within the same parent proof.
    cid=str(uuid.uuid5(uuid.NAMESPACE_URL,key))
    existing=db.get(Case,cid)
    if existing:
        permitted(db,cid,user)
        return {'id':cid,'status':existing.status,'existing':True}
    request=CreateCase(reference=parent.reference[:120]+' [continuation]',chain=chain,tx_hash=tx,event_index=proof['event_index'],max_hops=parent.request['max_hops'],max_nodes=parent.request['max_nodes']).model_dump()
    request.update(root_attributed_raw=proof['root_attributed_raw'],continuation={'parent_case_id':parent.id,'proof':proof},
                   expected_root={'asset':proof['asset'],'raw_amount':proof['observed_output_raw']})
    if proof.get('expected_decimals') is not None:request['expected_root']['decimals']=proof['expected_decimals']
    case=Case(id=cid,owner=user.username,reference=request['reference'],mode='INVESTIGATION',request=request);db.add(case)
    for record in evidence_records:
        content={**record.content,'case_id':cid,'parent_evidence_id':record.id};eid=digest(content)
        if not db.get(Evidence,eid):db.add(Evidence(id=eid,case_id=cid,content=content))
    audit(db,cid,user.username,'supported_continuation_created',request['continuation'])
    audit(db,parent.id,user.username,'supported_continuation_queued',{'case_id':cid,'proof':proof});db.commit()
    return {'id':cid,'status':'queued','proof':proof,'warning':'Separate asset/chain accounting; do not add parent and child principals as new loss'}

@router.post('/cases/{case_id}/continue-swap')
def continue_swap(case_id:str,payload:SwapContinuation,user=Depends(current_user)):
    import json,os
    from backend.investigation.movements import v2_swap
    with Session() as db:
        case=permitted(db,case_id,user)
        if case.mode!='INVESTIGATION' or not case.result:raise HTTPException(409,'Investigation result required')
        edge=next((e for e in case.result['edges'] if e['id']==payload.event_id),None)
        if not edge:raise HTTPException(422,'Persisted event required')
        receipt=receipt_for(db,case,edge['evidence_id'])
        try:
            registry=json.loads(os.getenv('V2_POOL_REGISTRY') or '{}')
            config=registry[case.request['chain']][edge['to']]
            if not config.get('source') or not config.get('verified_at'):raise ValueError('Reviewed pool source/date required')
            proof=v2_swap(receipt,edge,config)
        except (KeyError,ValueError,TypeError):raise HTTPException(422,'No supported direct swap proof at a reviewed pool; routed/ambiguous swaps remain unresolved') from None
        return queue_continuation(db,case,user,case.request['chain'],edge['tx_hash'],proof,[db.get(Evidence,edge['evidence_id'])])

@router.get('/cases/{case_id}/protocol-candidates')
def protocol_candidates(case_id:str,user=Depends(current_user)):
    """Discover only receipt-proven routes, using authorized persisted cases."""
    import json,os
    from backend.investigation.movements import v2_swap,cctp_mint
    from backend.investigation.bridges import cctp_v1_link
    with Session() as db:
        source=permitted(db,case_id,user)
        if source.mode!='INVESTIGATION' or source.status not in ('partial','completed') or not source.result:
            raise HTTPException(409,'Finished investigation required')
        try:
            pools=json.loads(os.getenv('V2_POOL_REGISTRY') or '{}')
            transmitters=json.loads(os.getenv('CCTP_V1_TRANSMITTERS') or '{}')
            if not isinstance(pools,dict) or not isinstance(transmitters,dict):raise ValueError()
            if any(not isinstance(v,dict) for v in transmitters.values()):raise ValueError()
            if any(not isinstance(v,dict) or any(not isinstance(p,dict) for p in v.values()) for v in pools.values()):raise ValueError()
        except (ValueError,TypeError):raise HTTPException(409,'Administrator must correct the reviewed protocol registry') from None
        found=[];unresolved=[];source_receipts={}
        for edge in source.result['edges']:
            if int(edge.get('attributed_raw','0'))<=0:continue
            try:receipt=receipt_for(db,source,edge['evidence_id'])
            except HTTPException:continue
            source_receipts[edge['evidence_id']]=receipt
            config=pools.get(source.request['chain'],{}).get(edge['to'])
            if not config:continue
            try:
                if not config.get('source') or not config.get('verified_at'):raise ValueError('Pool source/date absent')
                proof=v2_swap(receipt,edge,config)
                found.append({'kind':'swap','event_id':edge['id'],'source_evidence_id':edge['evidence_id'],'proof':proof})
            except (ValueError,KeyError,TypeError):
                unresolved.append({'event_id':edge['id'],'reason':'Registered pool encountered, but no unambiguous supported direct-swap proof'})
        limits=[];tested=0;seen=set()
        sc=transmitters.get(source.request['chain'])
        if sc:
            query=select(Case).where(Case.mode=='INVESTIGATION',Case.status.in_(['partial','completed']),Case.id!=source.id).order_by(Case.created.desc()).limit(100)
            if user.role not in ('ADMIN','SUPERVISOR'):query=query.where(Case.owner==user.username)
            for destination in db.scalars(query):
                dc=transmitters.get(destination.request.get('chain'))
                if not dc or destination.request.get('chain')==source.request['chain'] or not destination.result:continue
                ids={e['evidence_id'] for e in destination.result['edges']}
                for did in sorted(ids):
                    try:dr=receipt_for(db,destination,did)
                    except HTTPException:continue
                    for sid,sr in source_receipts.items():
                        tested+=1
                        if tested>1000:break
                        try:
                            message=cctp_v1_link(sr,dr,sc,dc)
                            proof=cctp_mint(message,source.result['edges'],dr,sc,dc)
                            identity=(destination.request['chain'],dr['transactionHash'],proof['event_index'])
                            if identity in seen:continue
                            seen.add(identity)
                            found.append({'kind':'bridge','destination_case_id':destination.id,'source_evidence_id':sid,
                                          'destination_evidence_id':did,'proof':proof})
                        except (ValueError,KeyError,TypeError):continue
                    if tested>1000:break
                if tested>1000:
                    limits.append('Receipt pairing limit reached (1000)');break
        return {'candidates':found,'unresolved':unresolved,'limitations':limits,
                'scope':'Registered direct v2 swaps and CCTP v1 matches within the most recent 100 authorized finished cases; no external destination discovery',
                'warning':'Continuations are separate asset/chain analyses. Do not sum their principals as additional loss.'}

@router.post('/cases/{case_id}/continue-bridge')
def continue_bridge(case_id:str,payload:BridgeContinuation,user=Depends(current_user)):
    import json,os
    from backend.investigation.bridges import cctp_v1_link
    from backend.investigation.movements import cctp_mint
    with Session() as db:
        source=permitted(db,case_id,user);destination=permitted(db,payload.destination_case_id,user)
        if source.mode!='INVESTIGATION' or destination.mode!='INVESTIGATION' or not source.result or not destination.result or source.status not in ('partial','completed') or destination.status not in ('partial','completed'):raise HTTPException(409,'Two finished investigation results required')
        if source.request['chain']==destination.request['chain']:raise HTTPException(422,'Different chains required')
        sr=receipt_for(db,source,payload.source_evidence_id);dr=receipt_for(db,destination,payload.destination_evidence_id)
        if dr.get('transactionHash') not in {e['tx_hash'] for e in destination.result['edges']}:raise HTTPException(422,'Destination receipt must be a case transfer')
        try:
            config=json.loads(os.getenv('CCTP_V1_TRANSMITTERS') or '{}');sc=config[source.request['chain']];dc=config[destination.request['chain']]
            proof=cctp_v1_link(sr,dr,sc,dc)
            mint=cctp_mint(proof,source.result['edges'],dr,sc,dc)
            mint['message_proof']=proof
        except (KeyError,ValueError,TypeError):raise HTTPException(422,'No supported burn/mint proof; verify transmitters, messengers, tokens and matching attributed events') from None
        return queue_continuation(db,source,user,destination.request['chain'],dr['transactionHash'],mint,[db.get(Evidence,payload.source_evidence_id),db.get(Evidence,payload.destination_evidence_id)])

@router.get('/metrics')
def metrics(user=Depends(current_user)):
    from backend.investigation.store import AuditEvent
    from statistics import median
    with Session() as db:
        query=select(Case).where(Case.mode=='INVESTIGATION').order_by(Case.created.desc()).limit(1000)
        if user.role not in ('ADMIN','SUPERVISOR'):query=query.where(Case.owner==user.username)
        rows=db.scalars(query).all();durations=[];reached=0;unresolved=0;partial=0;replays=[]
        for row in rows:
            if row.result and row.status in ('partial','completed'):
                reached+=bool(row.result.get('exits'));unresolved+=not bool(row.result.get('exits'));partial+=row.status=='partial'
            events=db.scalars(select(AuditEvent).where(AuditEvent.case_id==row.id)).all()
            starts=[a.timestamp for a in events if a.action=='trace_started'];finishes=[a.timestamp for a in events if a.action=='trace_finished']
            if row.result and row.status in ('partial','completed') and row.result.get('exits') and starts and finishes:durations.append(max(finishes)-min(starts))
            replays.extend(a.details['matches'] for a in events if a.action=='offline_replay')
        return {'scope':'Most recent 1000 accessible investigation runs, including monitor/continuation runs; not unique complaints',
                'runs':len(rows),'runs_with_result':sum(bool(r.result) and r.status in ('partial','completed') for r in rows),'running_runs':sum(r.status in ('queued','running') for r in rows),'runs_reaching_reviewed_vasp':reached,'unresolved_result_runs':unresolved,
                'partial_result_runs':partial,'failed_runs':sum(r.status=='failed' for r in rows),
                'median_worker_seconds_for_vasp_results':median(durations) if durations else None,
                'replay_checks':len(replays),'replay_matches':sum(replays),
                'accuracy':'Not established without independently reviewed ground truth','recovery':'Not measured','risk_model':'No validated fraud score is deployed'}
````

## File: backend/requirements.txt
````
# This file was autogenerated by uv via the following command:
#    uv pip compile backend/requirements.in --universal --python-version 3.11 --generate-hashes -o backend/requirements.txt
annotated-doc==0.0.6 \
    --hash=sha256:361ca0950cc7082f53fa69e9328409f40a62c61e57e0a47e1825a08078a58a53 \
    --hash=sha256:7969bb69912085b2285849c0dcac0b4b374fd180c13cf10a87f284ffcf347bbf
    # via fastapi
annotated-types==0.8.0 \
    --hash=sha256:13b2beaad985e05e2d6407ee4c4f35590b11f8d693a258a561055cac8f64cab7 \
    --hash=sha256:f072f4d804ea359e4eaf198b1af7a8b0943881a87f31bb764f8bf219bb9419e0
    # via pydantic
anyio==4.16.0 \
    --hash=sha256:59bb03251907983d1603d27c3087ddb1e93299ea2163adcdba37899a4fb12ffb \
    --hash=sha256:c66ae634e0b8228396b801741beb3294326d4b6102f7bba4041c0dfb58c29026
    # via
    #   fastapi
    #   starlette
    #   watchfiles
certifi==2026.10.23 \
    --hash=sha256:a9895e6e2758b371e0545e321a3a8fd1fcfd9829ada8824a936dfb16aaaf36cd \
    --hash=sha256:e9b54de76e530bb6cf0ccd036787103acb58fd42ba930ea8bf948ddbaa2f61d1
    # via requests
charset-normalizer==3.5.2 \
    --hash=sha256:01077390b03f7988f11d700a2194e69b119741a86b1a638b1db88891e3eced8e \
    --hash=sha256:01b0c0d2262a9e28e8484a278c7e1b5d650e3ac8cf2683d2967e25899f208bdf \
    --hash=sha256:04851f73ae72b8413dddadb16a49dfee95263553741fd42d546f7d66907e6be5 \
    --hash=sha256:0521c5665880b33d603717defa76c094048900010897909952397feb3039da56 \
    --hash=sha256:0774bf9bf620249fee3e0b8b9fd3065de213be30f3aa94ce2494b3b638949e26 \
    --hash=sha256:0891b9d3903c5571c03771ca669a4b0ec5618ca722a5c957d3d29cd4e5062848 \
    --hash=sha256:0c951d5e6dd9c2ff60609476752bee49da4206adde960ebc247766937f72e718 \
    --hash=sha256:0fed1d06615f022ee3b13caf5e8b180cfea32bb2c5aded8a9d44277afc040f93 \
    --hash=sha256:114e4d0c92d618409ed82a99e22b5c5e768fe995f2973f78265f4524f49d4640 \
    --hash=sha256:11912e4bb14baae7c5d8791aa55ba0a3a03ec6729073307b0f57270abaa713d3 \
    --hash=sha256:11a4d68a6ecda3292cb1e50239e111543ba5d709bb62a6b4ea1afcfa729d8875 \
    --hash=sha256:124fbf1a8ff966d87ae05bb8bd45a71f966055ed8bba320d0c7cf450bc5f4d0e \
    --hash=sha256:1461ac396c4fdb983a675f20aa555624f0ee18ac83d832b9244ffff3d8055275 \
    --hash=sha256:1503bccbeb36d5527790c3930327704c39af22de3112f1b1666a9f3ce15ee204 \
    --hash=sha256:15bb4005af6320d259dc7593ca84a38d7fe06a421dbcf7b910ae23979101e787 \
    --hash=sha256:15c44f7edfd477b06f517a5cc317fc1707edb9de2c865f43d4b6513907473234 \
    --hash=sha256:16fa0eccf81304b79c5cd87f9271c3b85dd9dd99245e4422ae9c0dd45e0f99d3 \
    --hash=sha256:183b88127acdb4fabe59d951ab424faf1af7b63cdbb5f776186c1ea2ffcaed98 \
    --hash=sha256:195c26fb65950f8fce54e26349852b7bdd7c5f120aeefbcc440b8a20faaed4a3 \
    --hash=sha256:1afb975bd5d68d5ce9f6b6d44fdf2f7e34b895a35e95708a7a91b20a3b51d187 \
    --hash=sha256:1b4cbc7c3491ccb4aa17fcd8165649d01cf39f76de1696da8631b5f71b85401d \
    --hash=sha256:1bc0baf5ef96b6ede57d47f4b8fe4d9d84019c3bfcbeb20a41edc6a6ee341f1f \
    --hash=sha256:1c50fe28bbc2ced33386f298650d91218076c05420e6cbd790b913adc41659e7 \
    --hash=sha256:1db38f4c5496827c1a501846d64d14c3b80c7e6714e406cd7dc36a9899fa1011 \
    --hash=sha256:211d5a3eb6af8f513b8d4ca19a8c1b7accab1b5f0d3175f9826b03c1a920dc1f \
    --hash=sha256:23851fb4e1b85ed3f6c2a27b777cdfe2e19fb5b38429a8faf38c7542b7665869 \
    --hash=sha256:254eb48b9fa5ee9898a3c445825a1f340fe53712a098904b39b0bddba8ea3cb1 \
    --hash=sha256:2625388c6c754520c37abaf3b41eb34d1cc4a373f457898f08606c8e362b891d \
    --hash=sha256:281cb91036248400f4cc957495cccd44c275c2e0c5854f7e45ac5cf7dc193847 \
    --hash=sha256:28a15fdad492a99b6eccfaaed66ef3f74050680545ea61ec8b2f4c538f1f1320 \
    --hash=sha256:28b4f0d66fb834ff90f28209ac7bce77868c45d8c93e26f906709d9b7c2e1af9 \
    --hash=sha256:2a925889534b3748302dae5dead07cc13480de1dac3aea80a941b729b471ef93 \
    --hash=sha256:2b7b3bbfb4fe8ef40600792d762fbaa9057559f9d3fad209525b7a22b99e91fd \
    --hash=sha256:2c9ad19a6cfcd5ea5c0d41161d22f9df1dcc277e9bef2751391334546a314c00 \
    --hash=sha256:2cc961b171b3f3440f410489ab3573e86aea8736134ebbb40ea1338b7f0831bc \
    --hash=sha256:2ce45c6627b22c47e390bc91a41c3d13032192e699fa0bea96e9671b373d69b0 \
    --hash=sha256:2e06a3a98f916dd41d27f3105e02e7a40181c98c94b9158733d03a6f80506c09 \
    --hash=sha256:304d5463e65a35d7bb0850550e0780395395f6fcf452f04db7d5ca7cecc425ac \
    --hash=sha256:304d8e4d493af723536393eee0c689eb7813f4a474c8b479dee63f1fdd98f621 \
    --hash=sha256:30fcd120b732aa79317f08dee04d7de0847822e4cf7ee0e9f445bb958832252c \
    --hash=sha256:31f3930700408d211f13378ccbe1c40845d8da54bd0681fac3a9b5aae81c7aa8 \
    --hash=sha256:34276fd796040bf0993ab33a369aa572e6979c7aab225a88893667ad8eac8f7a \
    --hash=sha256:355ad8011081dec5412240c087a9a0c9d4d5039f3ed11a3f13e18c2b29b56c51 \
    --hash=sha256:38a873987f3be698494da8b2e3085e29da02da7b633dce73e79c699a113d7bf0 \
    --hash=sha256:39de2a259fc954455c57274dc94c79d5842774e1247a016aff30bc0efed0f4ef \
    --hash=sha256:3d14b50de6bf4d0edf857a9386836846f982b8f524e188e2e68b96d702bcf4aa \
    --hash=sha256:3d21b8b13c7592db2ac5e544a6d83187b995257472b0c9e8351b6d507ae37ed6 \
    --hash=sha256:3d31298449090ab8d47b7b1b2a555ff73cac7ed438a08b7ac160980c7ebed649 \
    --hash=sha256:3ddacd27458c45bdacd6bd6db644bfb730efbf9e830310186e3045c9c5be8fb2 \
    --hash=sha256:3df041de8887954562c9b261cba85ca0e9ded74048daf125f45edcfaa4832229 \
    --hash=sha256:40ab6bffa02ae10a0581e6c198be7d2d8ca5c2a0c64e4ed3465d766df457573e \
    --hash=sha256:4275811936e2f06feff5e598fb42a1b7ae852da8e39605211892b56b81a34efd \
    --hash=sha256:443eae2bf318abeaf6f15d785138f71fd6de770e99a92158b8b814265e079115 \
    --hash=sha256:447441e76ec720b15e64418d32e092297340387053047c7c694f579efb0ee1d9 \
    --hash=sha256:4495c5002a7b28557e7e222e77e0b661183e432b7d6d2e788101e3f240e05b8c \
    --hash=sha256:44bd4fbb29dfbeba60e7d2bd000c59e4b21ddb3cc53912b14048d37092706d7c \
    --hash=sha256:4685902cf26edf013ed7a3da0f426ebba7a00ebb9541386d835afbf002c11cab \
    --hash=sha256:498dc3188ca05a68231ac3fdbfc7f57eb67e1343c30e0fea17f8218c1599b253 \
    --hash=sha256:4c2b5031f63e331e3839b40aed2dd6f191e9c07edbde303e7876846ea1946995 \
    --hash=sha256:4d48f2d08b9de5864e2c8744d4461b862fb149a18274abc8b698c45975573438 \
    --hash=sha256:4f87960d57feabfb618e4e0af6e7371645fa26a277860739d6e5d6e0012c92f0 \
    --hash=sha256:50e3adfb96fc189eb27b1cf62d3b598b89b4bb0420d93a3d3e42e137409011be \
    --hash=sha256:51cf45226a9b588d0d2b4880c62d686934b63ab0bd79ca23ab0e9762eb27441b \
    --hash=sha256:52aa6992700996af31f375de0c6bacd402b0097fe40b53c426b9f51a90ebabc7 \
    --hash=sha256:55ea99acb17b9325618de155a0cd6a2e8f5d10be008113e1d433bbb58db543b2 \
    --hash=sha256:56bc200a365efb37383b7852e4cc5898d3b2da5987289b543956cf8cad71018a \
    --hash=sha256:588461c2e8384d309bd63e5826019b6977bc66d629b99ac8737bb795d7b2cb5a \
    --hash=sha256:58ca3755ee7ff7f59b57789ec9833c9de9ea275405cdd240eda1f193112e398a \
    --hash=sha256:58f361dcbab699cf8f42db3f47c8e7fd1036f138c23a5d08de9fde5f425a730c \
    --hash=sha256:598a11a2c7ebaa5334bf698bf29568c9c390abac6a154d8170fedecd1cea38c5 \
    --hash=sha256:59f63901b0031c3136cf64704dcb21de0bbae62ce2c9529bc39d27665463de37 \
    --hash=sha256:5cde776b7cc66e4f6c99612cea4aa7269aa65863f7a15841b2c264f103822f4e \
    --hash=sha256:5e2b6b57e9733d39f0c9fd3185efa6b8e29652c4cd8fe94180272cf6ed9a78c4 \
    --hash=sha256:5fb29fb8cd1a46c27a1bf9613ad5ec2599310d46b4025d9556404a6b6a292800 \
    --hash=sha256:6045373d5a89a5ec71afde535db987ca28e76dfa276c2d4c818265b375d4b055 \
    --hash=sha256:619799369eeef6366ed3e8755a5670f4f2f0fb6b30a0fd7264dc0fdc2357058e \
    --hash=sha256:62588a277bfb59def052abd940703fa35107152bf479781a878617d60faf8fb5 \
    --hash=sha256:62603db9a7caa0802eaa28c1c46fecd7b3a263a774069c24c3c28c302448721c \
    --hash=sha256:65cd72beeeca9d3aaea1201e5923859f308f952f9c71de93f06063c79f0f7a3b \
    --hash=sha256:68eb192d85ab8e5f6ec69c2bc6ac0179fbf04a5ac1569d12fbef74883fe102d0 \
    --hash=sha256:6bd128f206a7752ae1f2ab6c61bf8a24ba28913a10df8b14c2637b973ff97a80 \
    --hash=sha256:6be488a102b8cf28d0391d8c4ba7748938ae28b78ad901f8585520fca33ead1a \
    --hash=sha256:7218e8f32b0956cfcd048fd42d9d5779809745ca1d86113ca56f66e7ae1549c4 \
    --hash=sha256:7441d755b7ab94f8d4eb3e43ec05482d760842fd263d003a99102d742cd835e2 \
    --hash=sha256:749e97e1b32313717a565abbe321bc2190bc8b35f1a67e4cdbc7c56c8d8ffe58 \
    --hash=sha256:75a3ceed0724d625d64b86ca20aba182e4df462e04c2414fc941c0f523f06aac \
    --hash=sha256:780fbe7cab297b81dad9fb8dc5eb003c0468ffb0d9e5f65068c53a34661a96bc \
    --hash=sha256:78456a747de8dc58360ffa581f30a002baf5aa28cb262536545e91f113ed7639 \
    --hash=sha256:7967d08cf06dee78443b874f98c98036f624f3a4e73e11f9f64f5be4d25393cf \
    --hash=sha256:7a881931aa470808df94a8c380eed2bbbc76cd9dc622310f99665658c821eb6d \
    --hash=sha256:7dcd882da75ef9adf94903b1e3b9419e8aa8fb4c7396822b834b9ef7fb96954f \
    --hash=sha256:7e841fb9010836c992c9f12fcbd43a831de93a5f726fc1ccd8ca1d0268c5014c \
    --hash=sha256:7fdde2c9fd9e3eca40631e024664cf2584272cc8f96308cbe5fdfc930f51d8bc \
    --hash=sha256:8024d00c3faf3fc0c16e07a69f4405e8eac7cc0ab15f65fe6cf43827c4cf72b4 \
    --hash=sha256:80d02b6f04e92601a081dd97b23d3128033098bff5d35d392ddcc0476ea11253 \
    --hash=sha256:838dcc90063569a0448120554591a1d6c4a4ffe11babf048908793154ab86ade \
    --hash=sha256:849df64e889b2e17230d58410a03dba311a65b163508fd33679b2b737d4b7858 \
    --hash=sha256:87475fabc8d9996fd9c27debb395e642e8c838d78a00b6e932227a0e06b81e26 \
    --hash=sha256:87e50a3e7cb90af586b6c5faf23e302a970415ac73bd7bd90a515a04b427ef96 \
    --hash=sha256:89b53f3cda69831909888e0494f4fa0bcd3537e3e138dabeb620bd6ad946bae8 \
    --hash=sha256:8a893cc101149f80a653f82062ebc95b34525a2614382e1da5458fe7c6997249 \
    --hash=sha256:8b2bfab86aa71ae13aa41a6a26aab338e0db2b8bc75434b05aea89e011ff35a4 \
    --hash=sha256:8d86d6fc60743dc916eb79e2eb1ec4818e21e427731543af40a3021851174a13 \
    --hash=sha256:915563965d418f986e7e145accc592eae9e1a1be3566ff98a05d7a9ec42a76e1 \
    --hash=sha256:92888bb3187c5ba50500b00b3b310c9f2c651709d28036077680cb5255450a03 \
    --hash=sha256:93223adc95033dd47133a46ccfc316a0139176fd79085762e27202ec56018f03 \
    --hash=sha256:9373ad13ef0d2c0fb761e04e55bfdee5a08b52cef2c882c8fbe9935b1517152e \
    --hash=sha256:9409a8bf35cf78353942504b24a57de3d75b708997a1e4bd8db71ac8633ce364 \
    --hash=sha256:9b7f416ff0978e2f2249330527f0ad6fa02f4932e6199692d3b52da2048c19e4 \
    --hash=sha256:9bde855991b7e362c146535e3136a50bfaffc0487d38b33ca7e5edefc6e23849 \
    --hash=sha256:9cae88599c7219005d879f98e5ed53341e9a122af585e1091200358a3003d2a0 \
    --hash=sha256:9cf9b1a857e25c4baceeb3624e92a56df3668f398c4acba74e174d81fb4d1d3a \
    --hash=sha256:9f56f72050826f63dcee7a7f55b0a77168cb3bfc553fd405e7f8f9ece75a4036 \
    --hash=sha256:a090bb2c68df85450502e3e20d665e3a5af9c65a84d6508ed477badd49166fd3 \
    --hash=sha256:a192e2c40070d92c3ccf777e3a5c4ff515573cd2bb7ed0c537fdadbbec5bbf21 \
    --hash=sha256:a19a731138fc27d5682277d3b9df22855cea1239bce7fcec5f78f42ef2d1f3c3 \
    --hash=sha256:a66c3bc5ab1f0ff2164fc9965ddd611ff0802173f4b9d24554c563f6ab7e1d6e \
    --hash=sha256:a815775b6c38d4e0ff7bcffbeba67feded90202bb6a226b8dd35f1c855217413 \
    --hash=sha256:a89012d6d5476ee112d20d998570ed58df2260a852afb1758809cd6900411d21 \
    --hash=sha256:ae4f5fea5b8b8ccff88238cc8569303e5ee95efae67fa62922a311397a71f346 \
    --hash=sha256:b6856554c4f44d79fc2307d5768854310a8f0096e501c75637542c82292b0429 \
    --hash=sha256:b6b751274acb69d77b3323d6b7dbaa3c7fdfc1eb829b7eb61d262f32e1af9685 \
    --hash=sha256:b736353c0a625bbd5fcec108576e2385db3496f4f771f785ff32e108d3c3bc45 \
    --hash=sha256:b7fd005a73d9e657273b7a10dc71a9e03c8fb9ee6999798d6918ce095b81ac7f \
    --hash=sha256:b91363207bd9dc966a691e959bb47f64b30f7ac4b072be9968b366982f7db77c \
    --hash=sha256:ba0b1d2620edf869789c3879223f52bf2afc5d31b3cb47cc57b3a12c05e2aa9d \
    --hash=sha256:bbbfc8e28816f19d7c0f1816664980c0a9875d01b27cdf8eedddb639d9e108ad \
    --hash=sha256:bd16aabe4a02a297c23417aa17ac6299dbd8c49f673bcd645b4929b11f5a4400 \
    --hash=sha256:c0afc6800ba57ccc350374c5bd6150419915d95ce93cdbab2d783d75eaf30ecb \
    --hash=sha256:c6708715abcf3c73b99508253e961a9967f02fe536532834149574eda6de0d1c \
    --hash=sha256:c7c9ab723cde841fefb34efbad91e87f00a674b1fe1cd0784fde742bf2c154dc \
    --hash=sha256:c8f3d67aeaf55f017982b73683f0e7342ba2f6635a78f69ce89ebb26aa411e5c \
    --hash=sha256:c9790464842f85f437dbbb54417eda1e0e6bfc52dd8d22d6fd1c994b73b2dc74 \
    --hash=sha256:ca403d7e4798f525fdfc78e258820419cbbd0f0ecbab9de7840e3c017cf6b8cf \
    --hash=sha256:d008d90a7f2471519aef0c90dfbe73b3e6e4d5e66ac48e19154c17e89e98b604 \
    --hash=sha256:d19fbd981a488e22cd04883659ca6b08f50b5974f9fd7c95655ef6a043e5893f \
    --hash=sha256:d1befeed746d247c81127bb14de9dc3d30edb6e5976d34f83f86ed262b1d9105 \
    --hash=sha256:d2374b62878abb00cd8309b32af6c0b715cd02dec0ca74ef12e5069bdc64144a \
    --hash=sha256:d376bbd28b3a8999db1a103b3b388aee6f1ddeb3e51bc2172993efdcd86e064d \
    --hash=sha256:d4a7319f304a774bed22115bc891618e45f85065ab44ea6acd07d274e750519a \
    --hash=sha256:d6734d2ef8a50fbf8445c139477da401f50d62a0606bf00e20ec6d87773fefb1 \
    --hash=sha256:d760fe2a4d7c3b226cb9026d6a842868d52a7901bd98420e1baf14e80da85cf5 \
    --hash=sha256:d913de495d90407cd859d263bee2e5d1a4ed3eb6573c04e70d9ec619a7cbed7f \
    --hash=sha256:db19d07e2e0129e974a0e65d0064fc222a446cd5122c2fd4184d2af9fc734a9e \
    --hash=sha256:dca9ab98072a5a54ebacebdc45f53e645336b320c667410b061be1ca588ae709 \
    --hash=sha256:ddc7dacc8ece3a182e7f15cb862d1fd616b46d076cb1ae9dd232b2c38b655874 \
    --hash=sha256:ddf19c062bea7a0cc80f519243d2c01dd091be0cf952a0750d4ad576709559f5 \
    --hash=sha256:def79fa35ef0cef8d2accec024f4fdc7ead3012ff02f5215c783f39f03ef8cfc \
    --hash=sha256:df29a0a7107f7011e77f4eebdddec4c7331e24d787a0b21a46d63bdf7445da95 \
    --hash=sha256:e09a3942ecbdee5cce73ea9d42da82b81b72ac1bf031ce069b93b5adf4eac8cd \
    --hash=sha256:e242bb1c5e76e97dfa9e7f209a71e93a01d7f19ffdd5cfbb2e2d55b4f08f8ab0 \
    --hash=sha256:e243bd13217235fc7290c621941c3f5cc8b66e4872495be821d7436ba2fb838d \
    --hash=sha256:e2af3aad578aa6bd1384bcf4750fc285e5a9de53f40b7d41e5a0bf748edeb2b3 \
    --hash=sha256:e4e81e09c1578b8df602e3db08b0b3ea0a6947ad612f52bf8dc5ea8d47691f0c \
    --hash=sha256:e54da4baf05720032d527874d40b65fa4d7e5c6c6a43d0c3adbeffcaf275a2b3 \
    --hash=sha256:e80e6c2f55656b4824d72065abb4ddd6a525c74bd78a0aab5d9fc2cf4fb5af50 \
    --hash=sha256:ed2a239c0ea213acc1908150a3037257083c7c083128f1a4cec2ec4b97dca491 \
    --hash=sha256:ed905975ab14056a2e5eb1c376cb2e1ebc5396baf84163939c518556fccde9f5 \
    --hash=sha256:ee21e28f0430bd6dc9086c6e525d5e818a44a5ad19720c8a0ef766792f3eb5e5 \
    --hash=sha256:ee43c17b173d46a3212baa6ead3ae258eeabdae48c263a01ccf0218c366dd655 \
    --hash=sha256:ef4fcbf3327382cd4c9f540babd61248208af7b93eec4de397b4d5f58a09e288 \
    --hash=sha256:eff0ac9dbe711a4aee69bf04a83896aa9b85f19641264053a9f6d48573abb7dd \
    --hash=sha256:f0aa869112ef88429ae17820d99c3dd9504c9e9c671d3c246f3d7442cb051084 \
    --hash=sha256:f3c96f633825733f735c5a9cf21d21a257d8e1edf0b1cee0a064b9c424ca0f7d \
    --hash=sha256:f5833ad231be5eb6553de524a70f48d71b2c8563101750531e0b80184e175cd4 \
    --hash=sha256:f5ec61164adcec446f8969a3358ec3f9b26bbda3b9213e5586d219afa8df2915 \
    --hash=sha256:f7d486c83842422badd511868fd8a9a20e9407ace71564b6af47ce7e60a336c1 \
    --hash=sha256:fb9e68df06293761f9fe66ade60a9bc6d0f5e42b8acf2939a9158af86ab0e5bd \
    --hash=sha256:fc14a032f813bf5fe624d991960ea83e9715adc27e4c1830a2361eb1d02ac341 \
    --hash=sha256:fcff63213e8e6e47770541a4607175404f47cbb3ebea7b6058cc82d524a0e424 \
    --hash=sha256:fd1fbe0f116b6e55da77aca2c6ddcddcfac2186cbf78bdebf40fc156efca389d \
    --hash=sha256:fe9753dfee015c570d73df76f899f18444d41388bffcde097deba51c4fadbb9f
    # via requests
click==8.5.1 \
    --hash=sha256:8bb5376d2006950386f8c6427613334a2acadc5f559cb80e638d00b4df957e37 \
    --hash=sha256:9bbfada76703fd1d784b83eea012e3e8c6a001a876543ef104fa56aaaeb072b4
    # via uvicorn
cytoolz==1.2.0 ; implementation_name == 'cpython' \
    --hash=sha256:014accc95d06d7ef5040f482567dd4833d8ecfc99c2c3503594d860d80b4e055 \
    --hash=sha256:018ac56c3263b1d258c5f2be0473494a2a3cc6e3c1568a609adedfb28d93bf41 \
    --hash=sha256:023f62bd5cc9324da6f837386a8e5f960b576063ebaa75ebd2ec54a5c8e9f9d1 \
    --hash=sha256:0240efe4710e274b76594c1a04c47819ace3cc6c0a8281d6c885562bd52aa1da \
    --hash=sha256:0298a3eb3b6f9b441cab463cc8273dbb99c6acd79491bcccf48a195f55a9e9f5 \
    --hash=sha256:040bc9f38b3867428884cb902503032b312fc5d3306fa4689ac2b114fa981341 \
    --hash=sha256:047a1a54d58718738e4bd79a11ca83989129e0b2ec997311e6d15b8ebe2d5a16 \
    --hash=sha256:0544835a24a4239aa221fec3e49e35f05c775ba7ac1e20b2a6a2064c297b0418 \
    --hash=sha256:059117147f90646dc99958bb7875531e8d7cf2ec7b39f9ee3d23fac1300b9730 \
    --hash=sha256:08a9cb2d25e40919bc5f49857da044300bf4fb7c7fb0280c125669cbe34115b6 \
    --hash=sha256:092701b9c1fcc5169156fadd393db1a1ed0473e86475fd402241cd843df7b037 \
    --hash=sha256:09296d0aaca108c89323e8301558bddf8ac4c1e85ac572633c2852474329dc76 \
    --hash=sha256:0b3f663bfa65d4d38acd3b98b8cfc82b0ca2914ccb8285d60435d5f7d7e7727e \
    --hash=sha256:0d8b5b0e9af57a9ee253cf7f29775e1eabbacad4e6ad41a2e30498f9054835cf \
    --hash=sha256:0f88b60393636ce8f6801d11335cfd9213725c89efd46b8fe788f16f7d1a8657 \
    --hash=sha256:101633cfee814f6d9a5e2d5f3ff16019db9697d55d149e3436e7316c5a19f8ec \
    --hash=sha256:102a293f27a49a20b0f7f205e3a4915d55e9c31c2c540ed0c83ca424bff2374e \
    --hash=sha256:10389a0711f4a00630bece585da224c115be81ea7bef1d38c4a8529b0a631c00 \
    --hash=sha256:117c3a8c154b56e95c3cc0d96e8febaf727bdf846fe5fed28280ed6a6d8b2b36 \
    --hash=sha256:11ed7cb04e0ff4d777698d19ea7e7d3aa247f300a6c86d942b88a4e05108b5fa \
    --hash=sha256:12796227b954cd8fd9e264b4a4a3bc4036b4ca73fe35b5737481e78879d9cbaf \
    --hash=sha256:132ef98602b3d4ec2d83bb0e073de280ca69538841e4b2ff1079fedb07882324 \
    --hash=sha256:1842d175dddbbb14bf7ef7a06e9f39907db60d9d41dcc13366f51af128717606 \
    --hash=sha256:1a819a4f512944b364b86dc551c391aaab901e890f41d65f0aecc7e7e7b8a2e3 \
    --hash=sha256:1b5bc4bf6af65af7039276ab701abf09f1f1f1ee66b7059f2377c64d4faeef56 \
    --hash=sha256:1c967cb0073aee5c6c4c46534d7591a7a2ba4d8b1387a1ddc353f97cc9a11d5e \
    --hash=sha256:20339e9aadcc20fa6b9a64063d92978b36fa338a444dc0657f54f0ccaa649d3b \
    --hash=sha256:20fee7dc262a3b49fea974efb3ca6c5523b8bebcd3942cb9bb8ef34e60f07f9b \
    --hash=sha256:21724ba0e21b92289122ec84185b5c3b1882395958de505e5aa2b95a2e967966 \
    --hash=sha256:22c060a3de0c3628fcb7f9e7690ba7b5164e8cd78d831628046a33657715afa6 \
    --hash=sha256:243d533c949c334286cb06080ae0d94f7efbdc64218d05f7f0f9acb754f5efc9 \
    --hash=sha256:26726524d5348adbecdec799aed4a1cb277ceac9fb0df042cb0979abce8c19c4 \
    --hash=sha256:2a83a4c8d2274fa28b9445b973e25965314b852a0c0a29ba5fb70f7416a839ff \
    --hash=sha256:2c4badd009e02702f3e410ac7e8bcfd37c40699526ed2814bcf73c5795e8db57 \
    --hash=sha256:2d0164d7d418e7099501de66bb40068e53585e35341469dc7548a39f320c7ab1 \
    --hash=sha256:2e76017e5ebdcf803eb3f313eee5afd696701e129a31b0d169e2f55816712714 \
    --hash=sha256:2ef10773f9a41baceec29432ce5dabfd9267bdc7608cd0c28ce53b0e354434be \
    --hash=sha256:30134d21ae4c5319bede38ce153bb906585be78d168bfd77a050ffd5bf5c6bfa \
    --hash=sha256:30f5987bd84f2743bee69b5b776b3d39613228d7779a44fdf14b77b199cc35f6 \
    --hash=sha256:34fab06d105869b48af8bb8316c4293bfa165f2a07cefbd18f550ec2ec03d536 \
    --hash=sha256:3546b76c00cdf4ed9c37a6a39426f35e05435b5c9f288a6d074c42c93e3055c5 \
    --hash=sha256:386f26bbde26e87b76ccc68daabb6ca50dc73e87e144690a9240bac1a5325114 \
    --hash=sha256:3afe377ed8dd31174f0457bb641e05df12b50fd5981c69e8801aae1cd6ed9155 \
    --hash=sha256:3b04cbb776ab4a996cf6b61c03af931c4b62b4b0ff9e0cc20e26a64155631e74 \
    --hash=sha256:3d1b76bf267b59fe437beb5fa1013cc56efd0e84ce04cbfa6d077940426f3980 \
    --hash=sha256:3d77764cca1a097b738e0ea5969bcfdae513441c3a34724a9ba59769b5efe910 \
    --hash=sha256:3ee7c5dddee7cdfd1fbacce06d2c6bb9c1d9041f4920809ca5100a0ff18c8ab7 \
    --hash=sha256:3eebe9e05af65052c168a204551a7bd2db61a38bfda9e512688bfd939878630b \
    --hash=sha256:3f2b78d40376094216e15969afeccb0aa6730bd8e2237f9ef9c978bca080d2bb \
    --hash=sha256:3faf310d09b98e6e53c85f84f7705ebf24a903b672219d5510880ab7be92cff3 \
    --hash=sha256:3fcecd2000087515d19cb6abfab26e58078059bc204b6d3839976a08868dd56f \
    --hash=sha256:3fefc24a365673fa77c0bc10c4314d8761a1d4153edc912d834f3abfa0928eea \
    --hash=sha256:407e3111d7ad2f4120aca06682a36f12e920819bee73225b81bd9eb1e8c01cc8 \
    --hash=sha256:4279744ddcdd751085488abc3cb3c32e35e301e625f9cc1120d679017dcaec39 \
    --hash=sha256:430e22e81900a714da93a69ef02c4c326b85717b1d9346e316ef1a36401321cc \
    --hash=sha256:4397cf6bb88fd202ba57c5d3d9bb474edebc758d3564c6b60a6cad4c4a6dbf06 \
    --hash=sha256:44eb992772bac234a43a6c5345d7748e21643762a9a26612934bb387515912e6 \
    --hash=sha256:46078aae6e4d55962a7e331ca12bac637b0eeea7c4d7ba27763b7ac7561ac9f7 \
    --hash=sha256:473c769c5886141bdd1b5de9806f0992f4ca512a692ee65ce05f78ae1bef5b2a \
    --hash=sha256:4815f2cf3d2b5ff40c8f1edb9089e6e479fd81b0eef107fe494e28e12c1f81ed \
    --hash=sha256:484211d4732bd9b587c7422e5043e00775e3327017519f81d8ff166b00c85af7 \
    --hash=sha256:49093863e870e79a158c189ed11485bd63a7c7f5b7b12eb87f627f64fcc5366b \
    --hash=sha256:496d4e8e3586bbcef58f42f51784a679ed3bababd9f19e7ddb7adaa3de1ddf1a \
    --hash=sha256:4d4078d0b9860b0e0a07cf82dee774a8ca7baaffa343e607732b77fdbec28157 \
    --hash=sha256:50997f36106a784831fb8a39a8adba274040382e85e74c96598f69f9f13333a1 \
    --hash=sha256:517cd4efc345df2a8eb146e65f002934e24b7b9245af8ea74ed1b3611d7df6f2 \
    --hash=sha256:51e389999d225f092ec660011c307e14d9de0a5ad8b14963d7ee18ea9d0ad59b \
    --hash=sha256:529165b178b7bea732e40d8122fbe04339948ac79188a58c72c64bfc19a54e56 \
    --hash=sha256:53c81e501d35affceedbb810ac43de56eafa45cd45b45a2970396da746587597 \
    --hash=sha256:5418e99f53aa0be404cf7fa2f1f1915bd0bd6340bcba38cdde6d2164cebaf0ac \
    --hash=sha256:558889d8cc6c6c9da71c4c3219d8ce83f0b64346e5a9822454ddb5410312e82e \
    --hash=sha256:59c8b1f59fd36dcf6eade8a54031804ea4a81bca004ae5c89c0ca19348e52782 \
    --hash=sha256:5a5567b397218529989c492fb646d7484b754d3ba1c8e50d7baced86b878aa63 \
    --hash=sha256:5a67a1ae9746a2942448743a097d836a4567b7119be93e01ec962b605a16cac2 \
    --hash=sha256:602b7f6f081f89bbd115ef255572ffa204480163d23ffb6e6529c778bc7d7359 \
    --hash=sha256:60870e904fde37aaa7aaf57eaaa287fa574d3b721d1c4913284984236f10fe44 \
    --hash=sha256:662ba3e27eeb9662e258f9d8e3f17ce55a3e4c6484bfcdc8dff9ae754f0f4099 \
    --hash=sha256:66fad0e07f0ab568030db93298d583b204cba7123b7728a64a20260ec4ca40ca \
    --hash=sha256:6721c3bac1a2c1fc0a151f2d0e41b152aacb0ecb79c66cae624641bf1b695df0 \
    --hash=sha256:68028b49df3fa5b1126f0f266085bed81aeabe726dc13659875d0953da92df60 \
    --hash=sha256:69b74289052caf6f892d85b3bf36f53e63fbbeb34cb4e9e3d6f5eb509917527a \
    --hash=sha256:6aa47e523ebebddf4c8da475985befc30470cc908cafa41fdb25bd3db5373baf \
    --hash=sha256:6b17ac998160b59d9ad31f8337078c663971a473ac17b4570739a938b2b8b298 \
    --hash=sha256:6c1f4ea53877632c92b7b0471b8ce128dcba2ecaa40d13c051bee715ecdca255 \
    --hash=sha256:6e6c3c2815ade563a496c7f4dc29630c16ba1f76547542c948bf2d46bb53736a \
    --hash=sha256:6ebe99f69fb9854ab956d4c066bb82833ee09401977cfd6a5a1274171e27c310 \
    --hash=sha256:6f468aa68a751d254d3f6159cfa99c273c3c08196dd796ba0fe913ff2dc7e267 \
    --hash=sha256:718248bab4d91dc28d3fa7b9bb77b89ab8d48c4c1dee89e3d411dde5cb4d0a4a \
    --hash=sha256:72eeb2b32bcbacefbed82b236386ade1867fff1da261e2b030cc703ffeea0feb \
    --hash=sha256:73ffb4e056217328269aa12e1932726cd2839353fa47100ff3e441a339495a47 \
    --hash=sha256:756442c6b537af09b07b58aa2596b036e558a82ec257de7dcfde1624c1ebd6d5 \
    --hash=sha256:762aff004c487e0ed24d6de2ce6791ca688cf76b2364e7a679872b82fec8c96a \
    --hash=sha256:76b344d42f34d89e8ddd175b8918aad3216b93de0c224ecff022afdc6bb95e74 \
    --hash=sha256:788ef782e107781be3d5e26f139723330efe2501e3af7311d00ff0c95eb6d948 \
    --hash=sha256:79029525176cdb3890a5c646a464d6ea760bdf4c7a046735ef50c5d79e953d09 \
    --hash=sha256:795285dc9baa51c6b96ab34c3769f85ef6f8d991b498f265d873a7871126beab \
    --hash=sha256:7b5b620748488cfc379e5376b845dbd5116429882ca0d1aa954afaa636ffb9d9 \
    --hash=sha256:7e479e89b13fa41a4fa3d70cbe94265df197a0b1a6b9e3497dba61cf02f101d5 \
    --hash=sha256:808cd21ccbd11a861e3d71757b7e2bb3077bb43e217f777302a1962a5271249e \
    --hash=sha256:80f25953abfd097e9426e852d0ee5af91013b38203c3b7686fca008774d79151 \
    --hash=sha256:84784c3ba3a6676f4498c85eac60ba4be90b3afd5a292e2664024e105055d436 \
    --hash=sha256:85eac212c9c371ab0e67d5167a0679427c9a914482368276bf3398d9a45e1f8d \
    --hash=sha256:8750d01346b2daee5084766b5b0e306c105e877b8bbe74a8e68682c4c29bbebc \
    --hash=sha256:87cefa6e471672802630bab22fb808bdda41c58b50a2ab0b1cdc8f507ae2f950 \
    --hash=sha256:87d56e129b50e69df8321c804f614ce7681324da03226802ee5da4884a81ab52 \
    --hash=sha256:883cef4cc648e3506121b77e486ee4abdaf7819a8f4264345c7b39accbd52d48 \
    --hash=sha256:88636d4e3f722f38943560f7ed581807acbe9d88790c8f20a251660127b9c02c \
    --hash=sha256:89f4d870d53cbf0a8876ced47aed11da66757bf93b523af309c1bbb5dc695eb4 \
    --hash=sha256:8a46ee8f86cc9644f60d440633a71a304d987f88ad62cd7f97418d08a7317a7a \
    --hash=sha256:8b67af224d2d5530abf5dcfc5b869628d8cabd69d969ba7efbb03495cf157160 \
    --hash=sha256:8dcd865382e37ff11c95b74144d4b2a14b87e840c4d3e9ca0b41aaa4b16b0648 \
    --hash=sha256:8f0f1c48e204ba3ea4a5adbc0de12f09b440e4d88f50da5512e42a580d774366 \
    --hash=sha256:91817f4bee837996ce9d623210cf8da8d1ad0876672c088ab14b8ae96c60dd33 \
    --hash=sha256:91da85729205c16877fa6e9631c9e8f141677b7a9986473f718b39c8fc4c0ba9 \
    --hash=sha256:91fba29f49057375ade7622c98eeb3fc4f718c809b2f2b16bfbdbaeada442250 \
    --hash=sha256:921e256e70436a719ea9887fd07ece4adbd54f5d19a9d0131f6789743af62686 \
    --hash=sha256:9424e82acf7001ad5fcc7b3346a239967022b1f4b7a1b057dbaaebd746cf168f \
    --hash=sha256:958b793f01a4ab5d9df91aba30dbde225b8acf1d83dd0394b159030b2ad82972 \
    --hash=sha256:979217911f7a6749a225c84fe642b3357476d4f723a94557bd9ce9d4f106daa3 \
    --hash=sha256:994c39a0fc47498927beedf7b50aa45f3a16ad2d2fe4358cf06c2e77874eded3 \
    --hash=sha256:9ba345986e31edc60276061c33533f839b0f5b165a160b7e0235dc019fe3eaa4 \
    --hash=sha256:9bb93d6cc39708daf4ac6d91b5ac92a1955c2f3bef54f8e51c7ab664a88c0d62 \
    --hash=sha256:9e1dff3d8e2c6020d239e4ecfad5b9ed46b04e2aeafb395ed8e6c011c1d394cc \
    --hash=sha256:9e99002216c0fc79e544297677641031b48fc03c84b0d39f4364fc5a49730c46 \
    --hash=sha256:9f37c629ffe37c82e08946e9171a23f2e33cfd8aaf2d982fdbdc9a066994e648 \
    --hash=sha256:9f4cf9332500cb990f5076403f8e7f69391823dbab4ea9b3ecefc277a7169794 \
    --hash=sha256:9f725efd5755af042ce91b7f25ccfd91fcb45eecdc9cfb9d8225c0d4ce805822 \
    --hash=sha256:a088a9c2922ce596a6e4d971e6781f23f594ded8399f143328d406da2f03b8a4 \
    --hash=sha256:a0a7867e88c87f7c5a7ae44b00f70ae088053c1a3b2203b0fb5ca47c14f5b744 \
    --hash=sha256:a129044d3ab46c1229fd41281dc1241b8c9433baf08b5bc0d555718ff7be98a5 \
    --hash=sha256:a4b26666d525ad638863e5231905e742f1217234a48ed8fbc0286716e87bbfcb \
    --hash=sha256:a7128d458a724d9c8cbb9dc21af51308234ff6a6ccb235ea7098e18343b3597c \
    --hash=sha256:a7e06dc453dbdce1d15ff74f1609d1f750ba4f23c9feac208d53310be77aea79 \
    --hash=sha256:a91588f87c8b11759d85597de96e64ca52208461ad5f066b7a6e2b8227427fee \
    --hash=sha256:aada80b66f628c77f01c5f10e70639476eddfe350de8e56bfb7b958a6453b39f \
    --hash=sha256:ad70512f0c2abd9e209efe479b123dfdd775c77ace703f414445f0a640ef7b1f \
    --hash=sha256:ae87173e2e064fedd939cfdc712946b56fefeede8065437792dbe592746b0f51 \
    --hash=sha256:afb91aa6cba01311e2ad16c5e707c8f4db08fad78d95d19b30c59eb659039d7a \
    --hash=sha256:b092364312772f2eb525f6690b9726ecc27afd2378127246e21636fb4db8bf28 \
    --hash=sha256:b1920ffb98a70403f9e25268badeecef2dce5de0ea430534f19b3da44d5e4ecd \
    --hash=sha256:b244b33f99e66342665566cac09d3c69e0573c8864015fc9e2482229cb1ef17d \
    --hash=sha256:b2ef6e50f18f49f894b5fea22b8599928c8d6dbfbc0e2818d3117fa228a47672 \
    --hash=sha256:b3b0716b3f7e2f42029fcae249cf9885b4f612165ea02302f12e7ff0d23a8035 \
    --hash=sha256:b3ebfdc9abb0c3b7170353bdfbc2a4e404581bace4a32c6941362f039363990b \
    --hash=sha256:b7bb3afc573cd848bbf647a29f0b71b867346a5c572f99dbad5050e320e53c11 \
    --hash=sha256:b9c213a8e100c4a89eb9c2166c030e0e1be13e18dd46616b075f1d3005b5af15 \
    --hash=sha256:ba71ece8a063ee71af70b3ec3c084d2b1328ac5c54fdfd35d16c0316028f5f56 \
    --hash=sha256:bb854a744dc7fed783dd1a20731c1c0eeccde747260c5591e4265daa435b3148 \
    --hash=sha256:bbccc7c9593afe50a4463cb6c594a6375999d15ef31f28bfe0493177a531ef6f \
    --hash=sha256:c007ab8317b4005ccbde5c744d9e862264fd503a8aa2635f456215bb16abacba \
    --hash=sha256:c0d774707b2630688b3b3009ab621da65b3d913c5e56354d150dad62044ccd19 \
    --hash=sha256:c243a175f5767299e3a0c5b1d08b229e4c1f1be4b7491d0a0cfc3526ee213ccc \
    --hash=sha256:c2b0b668e3f6ca38306a77d94be6e659c8d49e441e09174dbbb9c55b73a0157a \
    --hash=sha256:c3a5ab8905b0d01c0077dd28786efa7128908edcdcabe29935a3c45dcbae3128 \
    --hash=sha256:c6bfa292551f40ed36633a2a15e53f3aa07ac7ec584ecc04b7fb86fd45458f1c \
    --hash=sha256:c72bec295c681485e15562f87b104d90ce28cb75f800c48a60af8cb605b10cf8 \
    --hash=sha256:c8d6a9e3441cbe2d4a1ad45bf41071f8a8287d58a2ef84bed8d629524adaaaeb \
    --hash=sha256:c8da085fe30af35a184a74f70cd551fc30ac12eb06fdbb94825459db6baefa7f \
    --hash=sha256:cc21da21983be662ce185069a150bbb17cc00d46785ee63ef427baa250ac495d \
    --hash=sha256:cd2a1e188c6968aa2cc639073c10eda88b03798a2e09e3b2724be370065b35a7 \
    --hash=sha256:cd6df6b95a4c115d71104fe1aa84cbcb8c263f83de940725652c4bd9403b4716 \
    --hash=sha256:cf8144bf363b31fcb1b4e766ac181c5128e38469aee1f37a666fad9867c4e5f6 \
    --hash=sha256:d0e8b96fdf3201cb30fdf0037ceec516eac4eb3289696f3ca73e99f5cbd792af \
    --hash=sha256:d113195501ee883e22708653f89958b231a6acce76dbd9c69b5210a8f01d4132 \
    --hash=sha256:d1ef13738b7241439a5f514a87568e9b9696384078500b510612e615c2435ac0 \
    --hash=sha256:d251e040c91fe15f732ee829d9f4b94d8b8d7efdb04671b912288dfd95657b27 \
    --hash=sha256:d2729207b36de62871d987e1a2325806adc2044b37f352c812d36f95c092ed34 \
    --hash=sha256:d6d6f7eb24d3e4cffb44f973ed55c4ef895fbe5913323365b782b627e0971d7f \
    --hash=sha256:d9003634a330deec2fd475499ca447546c1e82c7076883926ef0d9ef5b934344 \
    --hash=sha256:da923ff6ec226925f901b8e59c50c7e8a011827deb9aaa9143bfde51a2ca1474 \
    --hash=sha256:db5c8885138f1789a1316f341bf643ac23626a1530005db0e5b30b425b3140d1 \
    --hash=sha256:dcaa296cec85c8654fdd95beff236c3b6db227361136dc16287e3f1a9420e21d \
    --hash=sha256:dd0c7c7cbba43a498a05c26f349b88f50513232d9f3ac9c2722494a8102d0321 \
    --hash=sha256:de697334697ca13c89bb544753c28301e309ac312c347b3029605ed0a1eca278 \
    --hash=sha256:de81bb9875723d1d8dff275df49045e7c51b9192948fc65c3f297c4efddcc1a7 \
    --hash=sha256:df5ac6f78b50a7aa7b497fd8a02d6503d9ff9d3825afbfb16cd8e8098bf2c48f \
    --hash=sha256:e2b2e2dbd74d64159bd7d8df19bb1e7f9f17fbc0e960ebf22107f41b0cd71682 \
    --hash=sha256:e2ca6c753b160cf67cc8a32666f9f8cdb6b387e480e2e27f1ba079b90c81aac9 \
    --hash=sha256:e4a7ffe2e7c3602df8b23e03ee0e501c782e4a810c9671cbf6cacc9dea6ca51c \
    --hash=sha256:e5a1b7790ec8ab8e226b599a39fcf5170a022354c245b29d7cf615bd5cb1c5ee \
    --hash=sha256:e76bf3aa13fa58cb358082314c76be315a155598d3209ad0cb6ee7c74c4eec1b \
    --hash=sha256:e786ff4d376e54db46da4eef66abd4f6b61f5db1bda0276a8ca02c79b9206ef9 \
    --hash=sha256:e816d321906868190df9ad83520bdf7bc1a9ac23be521ef55eacbc185987e9c4 \
    --hash=sha256:e8eaaa893ec327cdb170a1da48438108f4de2bbc319c2ae52fd76ba96d57e947 \
    --hash=sha256:e9445048a3ddf363f49ace4cdb8341461b623930849cbf59cc66ef20c139064e \
    --hash=sha256:ea77262e4ff9c27cbc9c2ca077b46e03a3d8af5ca6b5e88f1ac4d97d811f2e61 \
    --hash=sha256:eb457a27a7bff3ceff2690f421f848d3f92054c5c80f02460675ce95fea6470f \
    --hash=sha256:ed62012c6717cf33cc179c6a9ce15bd875253e75cfadc19b32a7b88d963533d1 \
    --hash=sha256:ef3f757e2381a8b28541bbb60d966938baf1d3f26dcea7eb6e4e51f4b3bcfbf5 \
    --hash=sha256:ef469b837877b1cc067ef5e24833bc3545a3ea34614be5b4c0b2cff3dec9e9ad \
    --hash=sha256:f022df618f8cbd902a1aabbcad6b6320248da7b0f3e901247fee3d438bc1a6f7 \
    --hash=sha256:f0e9b425255b228e1e960ac053b9355b2d41c33e4c24a3065aec689dc83648ed \
    --hash=sha256:f464a0505cf3e0b18bb23494a25f19f7550f90f53ad1b61f7fa5bdae12f0d48e \
    --hash=sha256:f4c7d2d7db6ed6b6b9a11beb198ef60689d2b085a625b50906f612c5f67b3a77 \
    --hash=sha256:f76d0e5f0afc81afd46d31c052002873f32bb77d01bd00fa59ee1645fe004029 \
    --hash=sha256:f7e8d6c2af4b02157c0dec3d17aca222ce314030ecf8fd12e21210ec294c6a1c \
    --hash=sha256:f7ed31a13159fa2fbad8a1548f3ebc4f826810d89c6b1ce63939003445a26bcd \
    --hash=sha256:f871459b311f33119766b6ecd07e89509b12e004dc2c29a210cf9e1584352e48 \
    --hash=sha256:f89a57f79f4647b220d947e4612b24a12f5bec3613e2eb965aecdc29873576a5 \
    --hash=sha256:f99e8e1f1e84522257c4c762ed194106b6b40eeca5a5d181b180fdeb3e927ef5 \
    --hash=sha256:f9dee6caeb80aafb9c2519481249dcc2f2ea7cf96c36ac49293bcd3ceb2fe152 \
    --hash=sha256:fab21ca27e20e63ed9878447dd2ef11c4be4a0ca04a3523f559ded0e612d349e \
    --hash=sha256:fafe98bb24c3e271937d62bce13378be09a208afcf1d15a5553338b0d5fa0138 \
    --hash=sha256:fb13f3904a2bd4c0712e39a85f7ae8825322b202bfd0fc2cc313cb1fafc21ae5 \
    --hash=sha256:fba475df3ffdbb28f1f84c99169c1ec1b54e5faddf96502f65a0debe850f8989 \
    --hash=sha256:fbe3036e47d4389e55482a7dfc6207b5b298373bead77f371e0bc18a3fbb6061 \
    --hash=sha256:fdd8ded8a93e1be009577fccddaacf78aa21cbe7dc6ec53c229def0198a1ffa5 \
    --hash=sha256:fe02199daecf1f4d7cdc4351bc451b590f4574ef4aff30f04d630a5c0cc327ea
    # via eth-utils
eth-abi==6.0.0 \
    --hash=sha256:05ad63b50bd5448cfac0079b3cc5464de7464b4336a2496bf368d5808c7f9e9f \
    --hash=sha256:e83a0ed91f2dadeeb50236d673736fe2edc6fcc0a1c1e13d461192d4b23d5bcc
    # via -r backend/requirements.in
eth-hash==0.8.0 \
    --hash=sha256:523718a51b369ab89866b929a5c93c52978cd866ea309192ad980dd8271f9fac \
    --hash=sha256:b009752b620da2e9c7668014849d1f5fadbe4f138603f1871cc5d4ca706896b1
    # via
    #   -r backend/requirements.in
    #   eth-utils
eth-typing==6.0.0 \
    --hash=sha256:315dd460dc0b71c15a6cd51e3c0b70d237eec8771beb844144f3a1fb4adb2392 \
    --hash=sha256:ee74fb641eb36dd885e1c42c2a3055314efa532b3e71480816df70a94d35cfb9
    # via
    #   eth-abi
    #   eth-utils
eth-utils==6.0.0 \
    --hash=sha256:63cf48ee32c45541cb5748751909a8345c470432fb6f0fed4bd7c53fd6400469 \
    --hash=sha256:eb54b2f82dd300d3142c49a89da195e823f5e5284d43203593f87c67bad92a96
    # via
    #   -r backend/requirements.in
    #   eth-abi
fastapi==0.163.1 \
    --hash=sha256:3d364b02a68b67292e833ff2dfed3b8dc3aeadf73e271c15316c6c166668792f \
    --hash=sha256:68f2d8050f5c3583121c0d203046cc7def5c16a7d6c43a0e7707a8ea610fe2d3
    # via -r backend/requirements.in
h11==0.16.0 \
    --hash=sha256:4e35b956cf45792e4caa5885e69fba00bdbc6ffafbfa020300e549b208ee5ff1 \
    --hash=sha256:63cf8bbe7522de3bf65932fda1d9c2772064ffb3dae62d55932da54b31cb6c86
    # via uvicorn
httptools==0.9.0 \
    --hash=sha256:02bc5b3dcb6394b9d825fd62a7bfa0b2943063a3c89abc4492ad45e334a20eb5 \
    --hash=sha256:050f7ab098121873c8f13e35857f97ab60a76185c8302bde9a384939bb7c3b96 \
    --hash=sha256:050f84b7ec46a6efe0e5f521cf8729e3397c1cef4384f62ed8d5d68ca0045776 \
    --hash=sha256:06bfe7fad972a417269d8a5fc53b87e4eca970354abf5e9e24336fd06d64292e \
    --hash=sha256:088de1738e1af624466a01c35d652dbe6fb825be887c76d68aa850621d81db88 \
    --hash=sha256:0adc974916efe1fbf89d0363a86dcb2c746727643e362ff398de1a4b50b6bc77 \
    --hash=sha256:0cc339a807c156d840b54f8bf050ba0fc265eb81692c24bca8535b52fbd797c6 \
    --hash=sha256:0fd73d0bbf700a30dd87e4412adf41cfa71542a533d6b390c7244bbb8a1152bb \
    --hash=sha256:130635fea6e611a6b2026120037965ddb88b3dafd11bb64e264b101a70a76630 \
    --hash=sha256:13873eb8aef5972fcfee614f63d47064312ad4efbfe65ade15b8a3b77f8c8659 \
    --hash=sha256:18d800aaa2d6bff7d889df810d1b19a5fde72b1f6c0ca96e8d9f28a692fe5460 \
    --hash=sha256:1a4050a651e1f2faf05eb028ce9f2168abbcee9e24b209f5c1f2eb96d8c569e4 \
    --hash=sha256:1a7f1df31829c258158be01bb04eb668c4fba7df1ddf2262131a972962e651b6 \
    --hash=sha256:1b01c0fcd6725a8d79a164ecdc4116866282479d68bb3d6d74a909bf994656c4 \
    --hash=sha256:1b95775f6292d72cb452c33e5c0f8b8551807c29a10e3c1671fef7f61361370a \
    --hash=sha256:1f6da814aeecbc6cb8872d6d3e85ed16e8ab1653f9557cea8658725ce212348a \
    --hash=sha256:2095207b75a83c9e947346da9c127fb7e4fb29f41589df2643764f06b750989c \
    --hash=sha256:22ab1b10b06d357f01092e60f5e6856a0d479ed79b0ec2166a339ea26c699be2 \
    --hash=sha256:2319858018eedd0c0b2f950a620413c0a9d1352607be4267eb28209eca8b1e3f \
    --hash=sha256:268d18601feb5367885c6ebf6f402c18fc25a324cee215784adafe0a1eef925f \
    --hash=sha256:26e1d9629f3bf70d23f0d22238152aec51c837a7c9e384cb74f356fdccad7eb3 \
    --hash=sha256:272db0c51e8b71e953c1f2ecbe63402b819680e4564be2ef285cfd4584ee8355 \
    --hash=sha256:289f213d2a3dde2e8312c415ffecec5a01698589ec6249ec4e8fb3b47c0444ba \
    --hash=sha256:29b0d823e3c1e7cd1093a5dc889245db693ef13ada624cd66e2262421ef38867 \
    --hash=sha256:310266a2db1377ffae3bdf6556ab4973f4f94508a8ce37b2f6bb096a89bcefa1 \
    --hash=sha256:3238e198429cb8909ec42951b82d6a33fe0fdfcf86371732f8f09311c5b8ac32 \
    --hash=sha256:34266cec8c1d4e3e91fcca7efe38971d6bdda64a7944f2a46ab576da15173680 \
    --hash=sha256:36fac804b8cfd6b935ae64f71349f833d2b6298404626d017a2c57bb942bc643 \
    --hash=sha256:3af4e45ff455fce5511fdf2653c1ce428ef09c56fe37a83eb4d924c2d474f31e \
    --hash=sha256:3e3201fe4d46e0d15d7ff9fafc94a605da9eb82d2c5b9837f0368acb325481f1 \
    --hash=sha256:45b3002392948dcf578029c89f6318e1289a993a1a5ec38a4161560fab60f811 \
    --hash=sha256:465bc1526debf53a3be92022a16ca0c38f891ea3b5c1587af4f52e44020f8a07 \
    --hash=sha256:48c705bd0b1afb6253ed71eca9f9ba7ac7d47838e5fed1ef7891d67f21ecd4de \
    --hash=sha256:4a4d8c2c7e73ba5967be74d7c3a5ff81fde815ee1b48d9c5c0f14de8463a847b \
    --hash=sha256:4a85401b0c3f893cf5695c1199e8679fbf673f7f78c2f6c11d6b1850f8c7e358 \
    --hash=sha256:4c58dc91aefb31adad500aa68054334f429b840b36dd29e34e834101044cb2ef \
    --hash=sha256:4efbee349138a3fee7a4cc3a95abd2d499fae70dd5bff9fed9138d6f570f4283 \
    --hash=sha256:4fb995082fe41ec410b33c48b54fb1d44abb8a6ee762c31e8c42519e8c3a30a9 \
    --hash=sha256:5042aa1c7e2b1a24c17dab31d8770b63a5101c9abc25f832c6aef6b201e1ca4f \
    --hash=sha256:52fe0176682a25b15370f23f5b0f1366a84771df89144fb0cd979cb72a94b5ca \
    --hash=sha256:5332a020a60bbe32ede4bda1a62b3d56c4831d309cdf0932842c0fca8ad6aaa3 \
    --hash=sha256:563e4568217dc907a91843f38c737be865222c0400a38cdcd0d26ce92b3db271 \
    --hash=sha256:581b27663c6e9f4df68068f32fe6d1cd7647b31fac90237221a66f8821c342eb \
    --hash=sha256:58a1b0ec4cbb930e69669f9771715b2c7898d3cdf064d9811f7a66afef96b544 \
    --hash=sha256:5cc5d3a29f9ec86ce406e5ec09c241dd8dc4d30e838f74f68d728b89131a3acf \
    --hash=sha256:63d38e9a9a10a20fb57593742e63c6b1e78dd7f6ef5472de8e0b1e4cf4f3db26 \
    --hash=sha256:6b1ac7f1bc6c0dbf90684b77571a51a21b2463909fd916ce0ac9bfc4d566dc75 \
    --hash=sha256:6b900073e7b8481ef1aaf4f6c1789d210a1db01a9da8789821578cfeb4c2d540 \
    --hash=sha256:6c12d0393a903b58bc5f5a7406d6c5290acfb8284290d68547ce620c06f7d133 \
    --hash=sha256:6e2780e33a58a93f27cc3bb74a55bae6f9a8278a1dbabdff392940d30d381671 \
    --hash=sha256:6ebd39ee26db460cfe5ab8b71a15d1149b289139a0d3981522757d6af620887e \
    --hash=sha256:6f8b41299b203ce8f627db670cfea82067d9638853dbeaf86dccd93878879b85 \
    --hash=sha256:6f9549ca354a1d6d6167c458a1f1b12147726b968f02dd64b6a5801dba91ae0f \
    --hash=sha256:6ff0145b34610e57c9fae20df4e133c8d54266447387de6fcc0bdabfe4db4569 \
    --hash=sha256:6ff5f0ed70783dcb9562dbd20edca51c3d4d277f128223709e3da6b75986d1d4 \
    --hash=sha256:714bf348f468532d86bed670837e7d5ddff3834dd7f5d3c08066da400c86f088 \
    --hash=sha256:757e3f79cb865a7db94e0db5f4d0ed3284a69e39d53568f433982ea13c60cac1 \
    --hash=sha256:7e32b83bd8c2f8b6fa726ef34e63e21c4d7eddc277d40d4ef7245ea3ed28e5b6 \
    --hash=sha256:805b0f2618e5d4c3e28f45b731eb1a0539691ae4a2f97b4ce014de0bf96a1ff5 \
    --hash=sha256:80eae881cfb69383303e9a4d7961a478025b89c24f38f2e69b30c516fa0d57f2 \
    --hash=sha256:813a32f94991b9627795528053c73a57d2ce3eb98ede89f0e1c7a31095938e81 \
    --hash=sha256:8463b34ebde3f000627e9dbd8a545f995ad49fbf7ff9dd5abc0cd507da98a603 \
    --hash=sha256:8a59c749a73fbdbc8e63b895a3079825fa085d752e75bc0a500042cb8a801e48 \
    --hash=sha256:8d90d10e9b6594c28f27896a68fab97fd784c43804e9fe419dab8e8dcfcf4b02 \
    --hash=sha256:8e1e037bb57dbc549c6fe20370b763ea74bdb09413cdcf857e4f14d9e4e2fb13 \
    --hash=sha256:931f45f84e15daafec5f82cc92e6710569e1f50933f3253d206eab4132bec678 \
    --hash=sha256:995b52f7c260ac7023640221f27472303968753cb6fc6fce1ddfb0e9db59a398 \
    --hash=sha256:9b4da5789d7cf576c7e81f0088c632f6ee3786d87d17f08e90e703c22ce15633 \
    --hash=sha256:a3ed60ea9a7c352c590182c67404599e6b5a0c901e75ae4cceee9a9fd6bfa455 \
    --hash=sha256:a4d1ecad62e83cc65b411ea0125972cf3af98821e8117129947fd1e3a113f8d2 \
    --hash=sha256:ae9bb62a7902e2ab65782447cd3eeb753510feace4e3ea03937a85489b01b16b \
    --hash=sha256:b2ab3aad55d75d0b8df8d8a1b5920baaec9b161112cd5e95984848b4d2cd3dfe \
    --hash=sha256:b2cc6991f16f6d666d48e4b57318104e7b29109e32e2f6b86e9d44c4e6a27f4e \
    --hash=sha256:b5a3f5f70967a1aa2bc47fec42a1e19d2fb38c61700e3ee62b63a4af4f4fd001 \
    --hash=sha256:b68fb053b37c258a473ab67f4965c3b439500dc160fe364667035a6833eaf50a \
    --hash=sha256:b6ee42112d785a913dd63ec0335435a3dddbea5040c151252db815b0095cf066 \
    --hash=sha256:b928ab0ecaa664e8caecc529dcb8bc881b6b35bb2b74bf9a39ae25f982ee8812 \
    --hash=sha256:b9430f65db521db7962ad951571d446171213686f96c998a54dc18ed574821e2 \
    --hash=sha256:b9cd15cb7cf0d5cc41f649fd789aae12c56c3b83eff593f8e095c1d4555ad5c3 \
    --hash=sha256:bb1533541c729ad422f870a780d8b4af924f9817d45b5f580390418cda72eaa2 \
    --hash=sha256:bbf7377fbd41b7c87d47820e25b9876724963681c2a1d6f6ff2adb4db46ac174 \
    --hash=sha256:bca180cbe84e4fba7807eb408a8655295f697928512324517e30a091ede522a8 \
    --hash=sha256:beb2c8a34cc90fb4d862b7284eafdb322030d6a8b2ee5eb6a744f84205beedc3 \
    --hash=sha256:bfdabac0c6d3d6a5be8c2a100a001c92c14a39bbafd5999545a675c493626e64 \
    --hash=sha256:c0e45def4d9ce7073e2226535572442d9d6efb4047c7a5fd8960807e877ce70a \
    --hash=sha256:c0f537e5e8152e8d9cae82804024790cb973061abd3b7ef8f66f46e2b5c7bb51 \
    --hash=sha256:c195a69df0ab2541252ab5b1d76e3c182e5688ac2a9b708e5e6f66aaeda91e9a \
    --hash=sha256:c271bfb832be5c5c020b4e2fcbc1e70a0b990adba6de874b0bba1184b89cdea3 \
    --hash=sha256:c42424213c28804f8d0e20f5692106cfb57bf72e1dbc4092b8481fb2f9e4c707 \
    --hash=sha256:c4fa57d3c31889722f64bfa785545a5e603a893b6f29ac1a41bfa830abeaefd5 \
    --hash=sha256:cb2bb3ac0af7fdab2311b895c9eb95442b45deb14cc949b9e65545e74aa0be69 \
    --hash=sha256:cb3e7a4fd0168e362673a980380bf4fd6ae3b1555150e60c5390b4b10d9c50c4 \
    --hash=sha256:cbbfcd5d15056fbd1edd5e725cf3feeb47c7cbccbe205927ebab422cc229f417 \
    --hash=sha256:cd3e55223a77d6e08d5730ebacb4930ecca5d2ce7c57e7ba10833be7e52903f1 \
    --hash=sha256:ce8e723b4637034b76f5382a30a6b725518c332273e8d62a6c7d46e90837c947 \
    --hash=sha256:d1e329a1866981efe0201d05a374617f6c6cf14434a501d78ab22793d1ab1fa6 \
    --hash=sha256:d20ba5c84cf0592afb2713336f07e2b6ced082e4ae803ceada153a85613efc9f \
    --hash=sha256:d2b095129b9a98eb46a271ee9631089529c4e40354576b4aa74e24de9d2bf2f7 \
    --hash=sha256:d3906b5c549ff2ad2473cb711e1fc65d76715c2726a402108fbf55eab6c6b49d \
    --hash=sha256:d484ebb7e3a3f3597b0f645fbd1b85633674ca808c1f5ba11c2caf7c66f5c8b6 \
    --hash=sha256:db735a23ecb0f0450d2b24e0a05fb00a8a35c9db172919c4d3e023e7c7ee4c9b \
    --hash=sha256:dbc9fd1521e573045d71b6afab7398439c5cc259e8cb9d416fe62d485c4899c6 \
    --hash=sha256:df3867518b205be3648e2fbd522bf380c851b5c2500588047505afdd786b6669 \
    --hash=sha256:e0acbd474d0af4afacc6e66c4273f8a19e25f8af4379fc816388095ea6b01371 \
    --hash=sha256:eacf0f45ca3ff84c01481c60c15da9ee56711f7292f66663df0f57af61e011c2 \
    --hash=sha256:ead1a40543a033a6732a9e1e515944979a19db3737ce77363fc0660e38554344 \
    --hash=sha256:eae4e9c7a0785a1a715de0a74fb822ab40084c060f444f18f075d05e322aa7ef \
    --hash=sha256:ecf7037e491c220cd73987838c1ac3958d787bb098c3be0bfaf7f04204a6162c \
    --hash=sha256:ecfeee649184ffd800955068be9a6b579a0f33fc3c98535d685d5779cb59347f \
    --hash=sha256:edd5aa045fa3cc57143db018dd32ce7962bd5b525d05230709015d7e570100aa \
    --hash=sha256:f0ef48ce353f6b6a52232ba23d0983d4c2c84c84a778899404e34b4718509bf2 \
    --hash=sha256:f1734bd6f588975ffc246211e8b96c11933344087ca280d2cbcbf35cf835d7a9 \
    --hash=sha256:f67db0ba2bedafec15b8e5330d40da1e1c7921559fa715af021252bfef81a6f8 \
    --hash=sha256:f6ac1414556b910a879c108d79736f77e797871f9919ed0d2c3cf8cf3ecca986 \
    --hash=sha256:f78f7ae1c2e5aabf29583fc0d302d8081a663776f84578025662eb6f5d63a921 \
    --hash=sha256:f9489c1d87160c126f73b004742fe8654fa1ce37ed89e9e01330a1c10aaecde4 \
    --hash=sha256:f9ccc9884241efceb4547a92955d128574c864681f11b7ea3ecbde295fafbe8b \
    --hash=sha256:fc1a4f9d18d32a6e0a0a0a382986a60a2126f5144dd08715be7adb8df18e8a46
    # via uvicorn
idna==3.20 \
    --hash=sha256:a7db850025b95ded1eae8a46181a1a6c56c92c96f0e2b005d9ff8dc0210cab44 \
    --hash=sha256:ab7ae7122974553370f0bdb919e1a960b2cd1bc1ef0276416d896db81c14582c
    # via
    #   anyio
    #   requests
opentelemetry-api==1.45.2 \
    --hash=sha256:2cbd737377e710ee740d261c94e93fa0f08e6d037c18f17513cc0a2d94479a34 \
    --hash=sha256:d7b0008e21e5fd61cbe7a7f34ca3b6905a78ab677d9bc395e299359c75cda6b4
    # via fastapi
parsimonious==0.10.0 \
    --hash=sha256:8281600da180ec8ae35427a4ab4f7b82bfec1e3d1e52f80cb60ea82b9512501c \
    --hash=sha256:982ab435fabe86519b57f6b35610aa4e4e977e9f02a14353edf4bbc75369fc0f
    # via eth-abi
psycopg2-binary==2.9.13 \
    --hash=sha256:0405dd4d97720e7ab177aa02e493f524907c4cb3c445ac173e2627948d3d0528 \
    --hash=sha256:0463c00f946517f3e69192a59e6601e023ff9de45ad0a875eda3d6b1bebeb7ce \
    --hash=sha256:07b7bd9f410650c34c3532162cc329f112368d78a3fc8668cb1ea9df61bc11bf \
    --hash=sha256:086659ab083119f7ee87a779e31b94211cf162b708fc9a6bec771f75c73ac3e6 \
    --hash=sha256:08d3b81a6a91775c937abf97d4c58fc9142e8e35fb91c387d24f81d15c98e6cf \
    --hash=sha256:0a6444ac48e2c04f691c2ddd542b38ba30c89463a2d446b3d74ec7d8fc90c964 \
    --hash=sha256:0ebcf3c4266a695df9d0ef51296155f60c86ac51cf82f0d0dd2e827255a891c5 \
    --hash=sha256:13d955f6054a705a19554364fe9888d0a6e8b0746dc7ebc08a447c7b4fd4145c \
    --hash=sha256:1752b9821f1377404d65ac43af03d59a1eccc57fb2c1eb8305f9a3fe8eb7a8ba \
    --hash=sha256:190c18b97d9ef72f2e88c451b6588af90d6bd7bf54cb94b963280dc86a2c7076 \
    --hash=sha256:1f4c7bdbafdf9dc018efbc29213b73f8308332888ba76a4cf503f560bfd21705 \
    --hash=sha256:202dedd5cadb3e5dfd4d0415ab2fc5d5b44f4208de5308938e3e74ae222b638e \
    --hash=sha256:215777c62ce81c3b487cefdb6a41969944eb982309f91349ff3ca0323d6f17ed \
    --hash=sha256:27e539b4cafd5e03dcd32921db1b12dd72fe549dd06bae6d4d2a5b5838465f24 \
    --hash=sha256:28eb30bf4a52c1117406f45771038faa96f882fdeeeb0ce43b960a1dbc6c1fd2 \
    --hash=sha256:2bf9f97a6df69a5d89d054b8cf5257a0916096c479800715fbfe7974dbcb3a26 \
    --hash=sha256:2ca263643ae37998ae04d18e431df34d0d61f12b47640dab585f14b6dbe00798 \
    --hash=sha256:31db6cba66df5231dfd91d9f69188bec3fe6c8baae384e93a0ce792067ee2d98 \
    --hash=sha256:32cd049095135d2b69e824aea9056745a4aaaa9115a9febbc65584793665d0d0 \
    --hash=sha256:33a6d3c47f9655b481b2cdc1b4bf71c235e054e55663d3066036b6ce5fbe5165 \
    --hash=sha256:376ebf7d8aee4b7386b2bac31fdc27911e7e57cd0a88f1e038b8b149398ac008 \
    --hash=sha256:38397def2d794ffde9db80f63d6820253e61b17483112652a318355f51a56f50 \
    --hash=sha256:3aea95340825f5ff236e7b40f0b5602c2c77a1e95943f71fae34909834043d29 \
    --hash=sha256:3dc3372b3731b3ef23407fe06b94f640ef87a2bda242fa386033d5589c87514a \
    --hash=sha256:3e60b06ec7f9dc3e5f1106d12706514b6d6b92c3dc438fcdf4e43e65cc660d1b \
    --hash=sha256:3f699a5225094a5c61402984e2fc1eca20e940223e76767c88189efb0c313f69 \
    --hash=sha256:41c2eb569ebd0e1b02d30d361a46932923b193fe1b5e641fb4d547c75e218955 \
    --hash=sha256:4c0214c7da18a28d108aa7108c8a3cca8035c7911ec97ef9ec0827569c9a2720 \
    --hash=sha256:4d66bfd44a46eb88cff0287929a4193fb45166b6c1f84bb1b233cc17ece0813c \
    --hash=sha256:4e55357d1943673d491bbabb171c891704fc6a22441fea539e05a5c27a79ea3c \
    --hash=sha256:4ff0f575cbb14f30445858dcfdd751e043486f5290915df78a9818bc74042eff \
    --hash=sha256:5085f7ff7b1e890f279577cedeb8c628957869a340fa34a39f7f406500b3c916 \
    --hash=sha256:541a487a9ccd72b5e38f37f27b0ce78cb7eb3e336e7b5277d45463010c03a7a8 \
    --hash=sha256:562fe2a43b30e781848dce63d9080c15414c777c96df348c4342558338cc7bf3 \
    --hash=sha256:5d89e064bb12b40cad696cf4975e6da86f8c60f14cd06cb6c1bc0a7f5d01761f \
    --hash=sha256:5f04ae99c9fbb94c3197ec88599ed7db921f6adcddfe83687a74c7ead4037c22 \
    --hash=sha256:691da68ae5dd7c3ac77514357d35ece7b1ba8b5f3e6c92735198aa6159c355c8 \
    --hash=sha256:6e696297891b56ff0115f0665de6ad774e1e301e4f60745b8d5024001ae7c2f6 \
    --hash=sha256:6ede8595767e19d30a7e8a84a7d47bfde6176d45d194fed08dbb68d1584a780b \
    --hash=sha256:70d091f5c3a6177fac50c0da20181ce0e0c053f1e43c872d5f75bd6d9429c020 \
    --hash=sha256:7e2405196a8cfe6cd3e54172a54452dcf85c241eaf2e9dde7190d7469f7f5ef7 \
    --hash=sha256:81404c37e0344ebcf10aac127d33d35137e5dbab1daf9f3deee46188fd5879c2 \
    --hash=sha256:81682c227cc1849c4a6adf7b85274229073bb4c9d6ad5697222c695dcea5a8a7 \
    --hash=sha256:8cb734989420c18ca1b71a82da880e11988f5ff3fcdaadd669161de3e98794ac \
    --hash=sha256:930e7e58b33a4f9c39e7532d7a40147925cf3372baed4229cbebe0cf3ba9ce6b \
    --hash=sha256:aa37089795bd9701576edc2eb5849ce77a439eda9dfdfa47857449332cfa5292 \
    --hash=sha256:b6ae51708201f501a171b02419d0c30878a743c369c9054eb1289f0f8d5979e2 \
    --hash=sha256:c00ebe9a2f31151aade0db233dc1446513a95e92c39ce055ee097af0ae86be1c \
    --hash=sha256:c24c98fe1a113db287dfb1958771eafca97b7db812f23b7897c2a12b6b904c22 \
    --hash=sha256:c519e406287085f43aa0d3061936edf1ba51286093532f215315c6ab8ba92c3b \
    --hash=sha256:d19aec88857d2a52f99eefcefdbbb45921fb2f777bee5186a355a23d9cf8a0b9 \
    --hash=sha256:d2fc9342aad969b9a28490a4c3eaba94b35beb2d26e9a39b31d1430378aa71b2 \
    --hash=sha256:d79530b4c1af657d5620a1d21b8e39f2996aa06821d5564d05b22d6b8cd413d0 \
    --hash=sha256:db31cf7f617a51625f1473d8a66fc35dac159af8b28e80bc014ed3ee994a9fbf \
    --hash=sha256:dddfe650e7dda464d676c27fbedb5061f1ad05e1604627f54c770d7f799d36e9 \
    --hash=sha256:dde942b46ce20f6c4464cdf551f3293207f803f4e4354454eb1f5599c3eb1fa1 \
    --hash=sha256:dff5c70ed9789ccb0d97ff4a7da51dc523a255c4ec95df188fa5d44adcae4ea8 \
    --hash=sha256:e324ecf60f952d21dd11413b8bbed0951bbd99579a06fd06f28bfc37737cd373 \
    --hash=sha256:e3861eba31f8ea8663fd876166b032fd89179e42aa63764d6feb281f13f9eb60 \
    --hash=sha256:f04ada42bcd537adbaf8b7f3140237a204e452a88d0c1831cfce69f7d2e59f4e \
    --hash=sha256:f124954a32640dfb5c000d33028f48053930d7ff226bc74cde5fb316f9c6fcb6 \
    --hash=sha256:f28b5f2fa8154d0d97e97a664136f58d1639ca008d45d6e09e69fff24826abee \
    --hash=sha256:f3088eb80f58ed933c62d87128741d31e786edc862e23266d3c286763d646de0 \
    --hash=sha256:f47f23db2d70db39cfb714b64fd5df76595b51b2ec0a669710a78f2dceb0c3f8 \
    --hash=sha256:f4cdfe41149dcc5583a3b7a2f0ad433f75bb3afd1c7a7332e63df89b05e34666 \
    --hash=sha256:f818161d2302b3b3e9c75d5a1d0a5c5679e92e45cfec6432b9d5432dde5ff1f1 \
    --hash=sha256:feb7b1856f6ca805cc0e08739858f6cdfed8ce903390126af30343c62899a389
    # via -r backend/requirements.in
pycryptodome==3.24.1 \
    --hash=sha256:0003d83a044639d3f7442bb3282db83ab8cf0b3977bb44d4018aacc2f901e839 \
    --hash=sha256:03cc4a9be177c323425b1204884c1bae3195061d7348e27f6a150833a8e3bf1a \
    --hash=sha256:056071457f1a04b5857c42440b30cd7aa827f33bcfe6e2f9864ba1c1b67df28c \
    --hash=sha256:096ffa2fcaf5b98a370e58105ff9f866f5e23cca3736ac6eb95b1216775ad6d5 \
    --hash=sha256:1190c5fb29b1ef4ea22bb9bf981d99cc603a64d17482f7048c036cdc873e2898 \
    --hash=sha256:16ae982b46b5241e2db0f383482dda5315099bd84b418e2d28dc50387fbc96e0 \
    --hash=sha256:1c07b5d8ac5f89d7b80dbadf09e34b919f660238843922cfe060aa3f7930d793 \
    --hash=sha256:1f781f2d6c209d60353ca1d5ef4bde2c622a80c38b0508aa27d007ac6853ea34 \
    --hash=sha256:21fae00c354cfa3044d87539a7bfbfaa8ecda11a19a6eeeacdb934251edfd14a \
    --hash=sha256:250028005ae2c61faed72821672ea18037865d316f7a15385281d17ad31b059b \
    --hash=sha256:38c99da804315f7a13cdf51e48a11830bcb8c5c7c16eb5c98cc773b6cf956ce3 \
    --hash=sha256:3f9e74444c0ecbec7af232a95d282c74b114d53212ce075ed17b7fd7dca32bb3 \
    --hash=sha256:50dda0ca14d65af1a5d648847964df0709752e25b8955c8d3794a61af86748e5 \
    --hash=sha256:558b9233ff2afb42f92115ae9b4414d08c0e567790619e878cf72947d7c38a11 \
    --hash=sha256:58149f7dbebeacc05d89e4887f4a4f75c46b4a5859fba8c5e5a33bfdee0d0611 \
    --hash=sha256:5cac508283b5a1126945816613748a92395fbcdc70044b2c0cf2151caac5cdc9 \
    --hash=sha256:5f0036f664f5ae5f092a0acb8a8afc4b719f60f7c88aad69984a65e49b4a32a4 \
    --hash=sha256:67f6c39d36794a81a50af571eaba13838ad6740da20cfb3f227bbb5c532f72ef \
    --hash=sha256:763e9f1913ae54b8f109661a0916bfabc871e85636fed3ff55fcc6931f92285f \
    --hash=sha256:7cc28463049657362788e05785bc222765972ca5febd7328e8d85a295d001574 \
    --hash=sha256:7f8435faea51598cb3123c6d1d7055a4f5ba0f255966206637bcd86fa7a81578 \
    --hash=sha256:848971744559908a515e2dd96bffeb3ace6a2a411cd6cf1016cf84979b409ac2 \
    --hash=sha256:91c0a79c97bf0c24a608d29423c44c5463e26214b60a685d53fb4de3b69b7fc8 \
    --hash=sha256:93619c3117a8f14ea1267b427e465d152a66c89c3d3c643262070c05b2855aae \
    --hash=sha256:94e88c7672b71517d6aa3fc90ec183e6318e523b5f6438be565a841491fe88ee \
    --hash=sha256:96f602fcfdb9a381d152938da68cabfd4b956525a80730da4150af52dfcf5ef6 \
    --hash=sha256:9f8a311825b56b6d60169d75e71b68f11d882a77f1d1b042b8f35a80b4943cbd \
    --hash=sha256:a089e49fcaa978302447b2e63118b2b0f366a25e914c5d7ac8c30b3e5cc61e3a \
    --hash=sha256:a1144617199294fa63f03d0b18dc3bc438cf7bf5beb21c2975256a3d9a22d3d7 \
    --hash=sha256:a6ccffd6da4488319439ce9e90e694aff71631444f46fe1fbd4f7c7c12cd049e \
    --hash=sha256:ab77c93385095d1eeb89c81cfa1b47d8f1a0f8b20010b2f6083f8b692d4101c7 \
    --hash=sha256:becb84847713a9109c8a7e1e2f4997419a34d1b769bd747753a6025f62f85556 \
    --hash=sha256:bf8908252f6b3ff6e860e08a0f7606ea32417ae572c0632e136d3402cd88bccf \
    --hash=sha256:c00aa444033bac0379413728e92223c7e2f2b5b85fb3e9284fee19239b6ad8a4 \
    --hash=sha256:c728441838966e46b5f95cb0973975c85bff80b65686206ef37fef7611759475 \
    --hash=sha256:c96ad454e26aa7797d7b49094e9fabd1f1d1716231a78bb8c50dedd9052ac7e1 \
    --hash=sha256:cb980fbd4e16866a57af32df42bc88c75c6af8f59fdc5249e085343aa927a74b \
    --hash=sha256:d09d1a9334565a35fcc5866bd4051bf20a596d385c189d783cbd4913d30678e9 \
    --hash=sha256:e037624ee3b38339ee5b2d3942ef701b09a04307b59f337d732c6651b7859a2b \
    --hash=sha256:e08b5d918f4be5be59aa9534f55ae80e286ba3a28d5b8dcb3582850c7cea6105 \
    --hash=sha256:ebe1534c29606232c8da2331718a6051012b8ed584a3ea5f53a5e88cbf8e93c9 \
    --hash=sha256:f4bdc3f6b34cf9d05fce5b7ef02c48b767edf75679301f2658bc8f13f328faeb \
    --hash=sha256:f9f3231051f23c3779206de45f40396d571a69eabde2905947d5e89421d23acd
    # via eth-hash
pydantic==2.14.3 \
    --hash=sha256:1054f237f4d4733e5a30e1e2333bd33a2004ab9ab1510bd053a9a31bb48e232d \
    --hash=sha256:3f7b347782ab7e4cf4c798496ae3a82787d9f21ec12676a9c564355eeef8daa8
    # via
    #   -r backend/requirements.in
    #   eth-utils
    #   fastapi
pydantic-core==2.50.4 \
    --hash=sha256:0001d6920e3a5d92758cda460d6dc9f918a78ad6d5d092f1c8b5395e6b775356 \
    --hash=sha256:0574866e05f6adeecc520d87e87dd06210c0a51706341f6ef8421572f5a64444 \
    --hash=sha256:09450778e3ab58d3f565899fcfbf6c82926e31af29e28e799d1d50941316e0cb \
    --hash=sha256:0af56dbf8822ba9f4efcbbfdc15478f8b6fb08f1609860cb50aa2cc8476b3c34 \
    --hash=sha256:0b059a7968b1911be5a2d9a8234827ab0bef9d1e465d4b42da525894143550e8 \
    --hash=sha256:0ec20aca2b067369913716847f7dfe5f4dddf16a46965b7a70bbad5defaaba86 \
    --hash=sha256:0f87ae9db5ba8d8de40dcb93982cf8dd544e6552a80d3345af51941cc2146b80 \
    --hash=sha256:1239daaf063e62213ca1f34d96663900bd7510c42a786e843fd328af70e46445 \
    --hash=sha256:13b6dd62b5279f5b9d72f3bf918a35443ee8bd549241d9dc52d79a2c3b6d7016 \
    --hash=sha256:15bece43a02ad543c621c8305e67dedb5f27d378c5ba741e5a2c36523f8ef37f \
    --hash=sha256:16902a147b3da4840612164a5e67947104d63e978f7a57c395877a5e26690b9c \
    --hash=sha256:1afefe44ec042fbabfb4483ea258c04cf75ff4ff328d754f09b321fdaa232aca \
    --hash=sha256:1de7be9a66fc8536770481ab64a05aae5067c725f2b29a09543af00e6a417b97 \
    --hash=sha256:1e20cbde2b6deb33a51d08cd168454dd9044ec7d4474056f4d98d63f51578783 \
    --hash=sha256:2039e323acee9abfec1fb5f661776e8965fe5928f3b7f8431900a774cba5c317 \
    --hash=sha256:219114f8dcdcbe4720d82ef016b1287ce5a0a67d7c69ca61524eb72e82aac344 \
    --hash=sha256:22e874666bdbd96d6bf629d32cd8ab376fedf1fd62585b52a42b9fa9fa6c20b6 \
    --hash=sha256:23a9ba564b2db709ff16eca990992ba95a19069972b34bff87c81d4b473cd755 \
    --hash=sha256:25e7e1080f9f7ce7cd9d114b31470ce912771bd02f38c824721d3c35d312abff \
    --hash=sha256:26cb012c4b8ca9f847bd0ac15978bd3d0f55b050bfbe6c47355edfc7e945029b \
    --hash=sha256:29358a8ca74e7d81158d14e2b10c904bd18773293ae3788716c0626fe0342347 \
    --hash=sha256:2980a701be88f9128a7470189fa3bcda5387f76c298a6f8e000fc29eb2a6f4e7 \
    --hash=sha256:2a60ec2a57ac3ef3767e526e9bf706ec75aa3d79c4ea134d9d4fcf7c62a297a7 \
    --hash=sha256:2f42584e5785385f681163a42506cab0d51295e17599a648396c52a7046c1372 \
    --hash=sha256:2f5cc5bcb94063fbbdfd285a2b302da34af07491337c10bb35de1d5220fa1583 \
    --hash=sha256:2f6767122b37c780bb756a720a4eef2bc6a050a0a1143428834b3cbc89448bd2 \
    --hash=sha256:300753f71c73302e218124baf995f00058e085cd01869bd9610bcbd0bd4500c1 \
    --hash=sha256:30d4dc35bc0eea52202a90b3820445ee0072c820241bfa710a623a078c9b267b \
    --hash=sha256:32a991aebd165f227b7c7c60bb9d66c2c7de9c24308552da264c9938fde0f8d6 \
    --hash=sha256:32d6dda86383645ec428ea64dfc277036f5cbc60a72238eab28b91a3fdb9a113 \
    --hash=sha256:33b21f69540a12c2053cd1d95766d8bd9667a3897f7c712a642de8aa37eb0865 \
    --hash=sha256:39f489ce31272073e6e146f6781690f9c1ee8c126836e6403361ef91154d89fe \
    --hash=sha256:3a48a5254d15a0ad050318bfc7a9566d4ec740118187e8f303e47a6840287eb7 \
    --hash=sha256:3b8ee2589a082739c522c1fe4be227412fcf108b903abb6672ae2f5570558882 \
    --hash=sha256:3de6c2a4df2af0ac9ab4dc1488746fe8b1a90e27955d870d9edda3187d20092b \
    --hash=sha256:3e0b395648c6cb871bceb2906907f255dc876ec425f2d5b024e129985cea8519 \
    --hash=sha256:3e547ceec1da7382f01f9e13963023e53367a71802c88778b21b9645a077cbdf \
    --hash=sha256:41b2cd8b29dbb5a4c9828a70f50d1abfc92011115c813213d3a91205c6f731b3 \
    --hash=sha256:41f4f8ae714e4fea1d635880f8a1af715ecf080eed4d13c5b04a0f3210f9c61a \
    --hash=sha256:474f7e598c7902165662a5d5160d3fce31037890a2975a9871ebf7c05862300b \
    --hash=sha256:477af785d1846e4e96bf56983b92ea7553aaeccdeb8acdaa55c7cee9eda0ae32 \
    --hash=sha256:49eb1241a969a5994db6880c18c012b6cbe2340343d8f529721571806583e500 \
    --hash=sha256:4c29b8f2d6417069bb1f257e6b9113f5d64dc2f554cc200ea90b4fe2c5cdb733 \
    --hash=sha256:4eb15be588407148ef5937dc8d9256a71f6b115e6cddadb7aa20b6ee384680dc \
    --hash=sha256:4eda7e3fdef382b7d4492745988a5baaf6953923a337f8b9dde5f76fa8afde20 \
    --hash=sha256:523466eba8ee10f7480f3c2057563145978011c583130d2cc01fb1e7af808e25 \
    --hash=sha256:57fa0a9490785139f1a4e4f43891830d55dfe4408845c0c9cb5eff4aeaf75f69 \
    --hash=sha256:5b26e5f1793b96cdc60242bf38da86ff24a27a708aa396214cac9b534bf571c7 \
    --hash=sha256:5bc1811ef2b4d4ba63e8e452f6e332b6374bd1d2cbbfdf66826c8cb1f71dd10d \
    --hash=sha256:5c074454dc6d4f6f4ba6561a56bf33a14db7651d882a5a5321ba3ae8868e082d \
    --hash=sha256:5c1013647be741647895c102831dcf79c34209662dbb683df9efb864417ed7d5 \
    --hash=sha256:601fce6cea9ddeaa85329e12e7f351def38d233075f42a3012b9c48071b02941 \
    --hash=sha256:6118e5a5550e36582e19bac1a403711a748f9f18251b054c326d3db02aaa7a18 \
    --hash=sha256:629eae995185540406e3635df5d5cf1d44f19ea240840b835d3f44541ff694d8 \
    --hash=sha256:6348ad12fa741bcc9c2f173e99fbf27cbc038826d8c31a4a7d836eca27878ba2 \
    --hash=sha256:65376dbe1ab4dbc768ca2b72b7c13993562c035f5925fd3bc7ff9c8c585c515d \
    --hash=sha256:6619d49a89a15cd04334f76fec530c155923bfc60da74ff5d815a52629e1aa6c \
    --hash=sha256:664e74848c2f5fc27db8505fe24e1ecd3ac669412913bf73d176916f86cc08e2 \
    --hash=sha256:67f7cc397e1d5556a801d1cba74de0d27d827eb242e6c036c0ca273c745414f1 \
    --hash=sha256:696613a0c0e7b2b35356e389ba4195ce20cfe7a2fc2e992c87d974d973eabec7 \
    --hash=sha256:6c5687b59b6ba0f663c4f2f15470f68507d6b45ccd3a19ee6d224f95cbee70d8 \
    --hash=sha256:6c7d7b0b596319e9ce79ef96ce57a14054a2eac629c0588a0539187a218be799 \
    --hash=sha256:70dbc9f83c41f37a4faa62dae5203853847223a891da446f48ef2efcfd5df806 \
    --hash=sha256:71395a43da5584bb70556f380387e15f845c0dcf76373c1afbfa0025737576ac \
    --hash=sha256:71ade6d2e445839350d589ff99bbddfde16f3f32db28da5c894a09f99c8b2a03 \
    --hash=sha256:71e03d2ea1a221d020cfc5b6cc8bbbedef23a06704c70fcf4d0afb42965b22d1 \
    --hash=sha256:7210398a1607ad607dc73196e575b3148b00a333cbb602ddbe1b60ba54554f43 \
    --hash=sha256:7472c39480ccc11dda69a196d1b7c7a6b48eb6594b77f05d945599d3e47f731c \
    --hash=sha256:7646353a5a7c553c04167aca628e2550b538f492765b03ccf34321a560acc43c \
    --hash=sha256:76e0065998159244ff4c097a6c05ff08019c6fbb6e597a85846e73044f0215b3 \
    --hash=sha256:789a6453e5ffd18a7ab6b8c3a0dd8403053829197ec258ecb90c604c21ffcc99 \
    --hash=sha256:789f88dea57841cdebef392b5d6e90444d767117e9ff2e0d9172df5c9de6690c \
    --hash=sha256:7ac2769a7ddd661e07e26c12220adc31b17014c48234b2a5a88993b8d4109e09 \
    --hash=sha256:817953730e4a73a09008b010c4a42396cefe799616a22df2ac21d3927b3080cf \
    --hash=sha256:83d2beac85b757bfc404c5c0612df51c4ef33bbb7be65cf4a96b4da7cbc4ff4f \
    --hash=sha256:86c7c4615634b5c57a79770f5b738354e45ae219a89949aeae84f19169a05283 \
    --hash=sha256:8923fcd49f875e8a0448d7223d1fdf1a9973ae2d1f20d4158753ceb8909facd2 \
    --hash=sha256:8cceae48ae7f94990c2f4e36291e9ec9868735e8b0f19e4489a17b0422338466 \
    --hash=sha256:92f8f63df729061bb14558ed740e7a222f6e2aa6c2e6a5bcfb4e706676562049 \
    --hash=sha256:930ad463d3fb7a340d323bcc496ec32dae469ec9974c29ff569f19806b6b03b4 \
    --hash=sha256:94733cb447c37b0ce6f71b39ca1288d5f966a084023a5617b4cc35a852586859 \
    --hash=sha256:9be1cfe715ecaa060ffd5d599ef410b94ef2697a0eed4cee562f788a2aa2175b \
    --hash=sha256:a0c5210d038418a115e7cf8706bfa611bd14add2f5787274dba45aadca3155e0 \
    --hash=sha256:a2f8716344bbbd10443391be0b1f2003b34949e3c4e6883005c2bc498ab6b64b \
    --hash=sha256:a4bb174bd65f795c39ad6642d9d5bdc43351b306b7d0a654ab0d0abb38be245f \
    --hash=sha256:a70d5effebd81ebd8e15a8aabdc7980832367b2b00c36543bac378977004cc80 \
    --hash=sha256:a9ee990bf2cfbd81574c5d4f9f6c9d480a14b5b43d2c4f2ca13f4c6f48089394 \
    --hash=sha256:ab2822bcdcefb54d1e8ca29f5e3ec3afe160fb794bb3a3a73b09d11ed2671104 \
    --hash=sha256:ad92d255a165cde5f9882ff69699eaf5495e0a1f32e97566bbbb80f11e46781f \
    --hash=sha256:aead3b74b68396bf0feab5d57e050b730ded7df55853c1e048a87e00aaf033c6 \
    --hash=sha256:aeb2e123cbf978a905e9f55155c1b8316fbbfa7cf64d04521fe174bab302d100 \
    --hash=sha256:aec3c2d741a8e3ee993de7f95f37afb51e31b169c95dbd29da4cf6688f340914 \
    --hash=sha256:b0cdb655fbd1562c2dfc9986f9103a106f7058cd0915afc6e656d4b1d73f3387 \
    --hash=sha256:b26f39a5be3cd91a2035818be3d0ffdf5282c3e1f5f53d3b80b7024021acee52 \
    --hash=sha256:b2f2d13239487cecaae98c9f4d5904ad0737643cdf8873c88ec6a78b12214f20 \
    --hash=sha256:b300a30304c4c6aeab03ed06809819d9eceacdd58441d3c7dffe41edfd006091 \
    --hash=sha256:b42f64825f5d750228f08318a9bf4d723b7ecb4c472aedcb3013c3ec2dc1f949 \
    --hash=sha256:b67d38e8bb0ade7e6e84575e4bb153fab35b122458077273aeb08fdf12be9d2c \
    --hash=sha256:b867f9fd183d76977f810c626d539265183c25b2284762893a31e8d6cacc81c0 \
    --hash=sha256:b99bed995ed7c41515c11fe2beb86f8a6cc298e5537cae2f736de2f982f74ef0 \
    --hash=sha256:bd46bcc28ed85d3cf71581b42d90b4ebd1f2062f81879519fed209f8a4d1cfc6 \
    --hash=sha256:bee28aab5a580eec673f7b68dfa8dece3dd37bd207ef8d22fafe23a8e9837296 \
    --hash=sha256:c04e9d920e2674f54651fd260a15c5d2843526c73d5242ee4311325ddc9573b3 \
    --hash=sha256:c4c5a1770ecfe8bdb6c6f09f8d81ea4de04f7efb012fac1efa4ad315dccc1fd1 \
    --hash=sha256:c733087ecf7dde06b1d071679bfd5f3ba03266ba77814c1c7253bc48c9adedd9 \
    --hash=sha256:c813ada7a651193acda85b6bc1cf12abd4b37cd25c7c6a75d7183512cc374969 \
    --hash=sha256:c81d98e27d9d9261909dcccab1ba5d6ea1c98b0bb9470e368604614fd1d36ddd \
    --hash=sha256:c81e35862aced259177a537ce1a6264c3a97bae1ced184ca9dc10ea754563688 \
    --hash=sha256:c856e439a9d54d514e81a7131229ba151cdf81df7c408e0f6c89340e5003dfe2 \
    --hash=sha256:c9e70012926e97069cdd09221861aff412aa94e4cac2e019055cdb79485b150c \
    --hash=sha256:ca83a32b2b41653d89f09a3d22b770bca96da72273bef8f7a68136bdd1e8b823 \
    --hash=sha256:cbf0777d54672990b10cb8ca9b0523499e182d7e2ea39f86b138519a902aa601 \
    --hash=sha256:d49127f137f871cde3c5650af33bbbdcee02679dae76e020902fa106f522b8ae \
    --hash=sha256:d690121e80ab16e623415351ab24713534d4e500b3cadff216409cb6826063d4 \
    --hash=sha256:d6a166978f22f10cb91413f70519861605219346decf65bc79008f9257c94afe \
    --hash=sha256:d6e3485a5e5c01fb5339c1ee3d4b9e21e2135a2a9d44caafb71acd994487ee7c \
    --hash=sha256:d7d406709ae924cf0b08b8282ca2f0e1c90526911d93bc040557cbc83b74c55f \
    --hash=sha256:d8201c9f9035520cdcc7dcad383b039ec8123969b87e01cf27c3dd883c02313b \
    --hash=sha256:da779ae50b46f3f7d1e1b5f362fdc0ad376a49fd55f6f3122dc2b6149936cdf7 \
    --hash=sha256:dcf2c7eaaa4cafe8e49b017e5bb49e76e084ab6f0cd712ee4019c812b5cf68b8 \
    --hash=sha256:dd8bed00731a21e3106e5dd6bbffb6c775a2c0bbc7c0c9face534d830057bdc9 \
    --hash=sha256:df1c174796cd63eb6b139f7daf783affe1f3ed659605850e843b24764c21bfc5 \
    --hash=sha256:dfcf6e51000b34f7026322cd9ea9bc340d745637e27e0bbc22f504b4f6b967ee \
    --hash=sha256:e498900bfbf7ddddd862f810440c09e9b81674739e8a11d619b40906dccd4a9a \
    --hash=sha256:e512c75ec5cf4475c1aa50ad975ecdf253f4963b06e152e1a11edd6de4010753 \
    --hash=sha256:e5bd109d095aaae989a0463d5ef0fcc43e9ddd5de125e656d3c119a79e466380 \
    --hash=sha256:e6b4b08d09054310a4dc389fa61ee22a7a5a292cb23ab8a985136ca8828bf924 \
    --hash=sha256:e6da138a1ecc1341c8b788a5ee822670b03788e1f5decf7af9d461de6e508b8e \
    --hash=sha256:ea2f61b0bc12f3592288503961b764579dea0658852d96a0b3d823614d808821 \
    --hash=sha256:ed9c0b6f236648dbf30d57e9f57e1f74878caafa04833a19f529b5ba5164b7a8 \
    --hash=sha256:edbca8789fd10f0de534b660a6b4c71f1fd18039679c918dad392ab044bb37e4 \
    --hash=sha256:edc17549ab592e33cfcaf285f047bb75fcd98f608aa9309af1187fd736ce9641 \
    --hash=sha256:ef8a9ddb2e2a4eae4abb72dc0710eca6c2726779b0664bd10c3ce9fcfaed8c4e \
    --hash=sha256:f08ee8248aad2d054e5bc4c73554d4505464698f6d754f16198dbc5764e9821d \
    --hash=sha256:f1d62fb172db35c6478c9323da34ff37d1f3d37d7d44337a9d94ba8c583e5730 \
    --hash=sha256:f8fd23653a252cefabea11cd041efd7b80bdf403e43a36dea53f9cb0aaa21f0f \
    --hash=sha256:faa4e96385c820ce9d7f7a623486e23d4134ae3c9ba2071e44e0ab5a5a5002c4 \
    --hash=sha256:fb2bb5b557080da398b866408117d98fe9731a12334afd0cdff221b458cdc5dc \
    --hash=sha256:fc04affef30be98c1f36f0c422a4061ef618fdc1dde79f5ad5458dd496fecffa \
    --hash=sha256:ffb616d8d55965839670301dc3bae3abacff560a7e137a89056058a8a9da4d96
    # via pydantic
python-dotenv==1.2.4 \
    --hash=sha256:42269a8a5b3fd54ffa6f3d84b18abed50064717576b4ecf03dc4a55d8aa04fdc \
    --hash=sha256:f0d53e69935a851c0dcc78f3ab7aaccd8cabef0b92382b576b824212902873c0
    # via
    #   -r backend/requirements.in
    #   uvicorn
pyyaml==6.0.3 \
    --hash=sha256:00c4bdeba853cc34e7dd471f16b4114f4162dc03e6b7afcc2128711f0eca823c \
    --hash=sha256:0150219816b6a1fa26fb4699fb7daa9caf09eb1999f3b70fb6e786805e80375a \
    --hash=sha256:02893d100e99e03eda1c8fd5c441d8c60103fd175728e23e431db1b589cf5ab3 \
    --hash=sha256:02ea2dfa234451bbb8772601d7b8e426c2bfa197136796224e50e35a78777956 \
    --hash=sha256:0f29edc409a6392443abf94b9cf89ce99889a1dd5376d94316ae5145dfedd5d6 \
    --hash=sha256:10892704fc220243f5305762e276552a0395f7beb4dbf9b14ec8fd43b57f126c \
    --hash=sha256:16249ee61e95f858e83976573de0f5b2893b3677ba71c9dd36b9cf8be9ac6d65 \
    --hash=sha256:1d37d57ad971609cf3c53ba6a7e365e40660e3be0e5175fa9f2365a379d6095a \
    --hash=sha256:1ebe39cb5fc479422b83de611d14e2c0d3bb2a18bbcb01f229ab3cfbd8fee7a0 \
    --hash=sha256:214ed4befebe12df36bcc8bc2b64b396ca31be9304b8f59e25c11cf94a4c033b \
    --hash=sha256:2283a07e2c21a2aa78d9c4442724ec1eb15f5e42a723b99cb3d822d48f5f7ad1 \
    --hash=sha256:22ba7cfcad58ef3ecddc7ed1db3409af68d023b7f940da23c6c2a1890976eda6 \
    --hash=sha256:27c0abcb4a5dac13684a37f76e701e054692a9b2d3064b70f5e4eb54810553d7 \
    --hash=sha256:28c8d926f98f432f88adc23edf2e6d4921ac26fb084b028c733d01868d19007e \
    --hash=sha256:2e71d11abed7344e42a8849600193d15b6def118602c4c176f748e4583246007 \
    --hash=sha256:34d5fcd24b8445fadc33f9cf348c1047101756fd760b4dacb5c3e99755703310 \
    --hash=sha256:37503bfbfc9d2c40b344d06b2199cf0e96e97957ab1c1b546fd4f87e53e5d3e4 \
    --hash=sha256:3c5677e12444c15717b902a5798264fa7909e41153cdf9ef7ad571b704a63dd9 \
    --hash=sha256:3ff07ec89bae51176c0549bc4c63aa6202991da2d9a6129d7aef7f1407d3f295 \
    --hash=sha256:41715c910c881bc081f1e8872880d3c650acf13dfa8214bad49ed4cede7c34ea \
    --hash=sha256:418cf3f2111bc80e0933b2cd8cd04f286338bb88bdc7bc8e6dd775ebde60b5e0 \
    --hash=sha256:44edc647873928551a01e7a563d7452ccdebee747728c1080d881d68af7b997e \
    --hash=sha256:4a2e8cebe2ff6ab7d1050ecd59c25d4c8bd7e6f400f5f82b96557ac0abafd0ac \
    --hash=sha256:4ad1906908f2f5ae4e5a8ddfce73c320c2a1429ec52eafd27138b7f1cbe341c9 \
    --hash=sha256:501a031947e3a9025ed4405a168e6ef5ae3126c59f90ce0cd6f2bfc477be31b7 \
    --hash=sha256:5190d403f121660ce8d1d2c1bb2ef1bd05b5f68533fc5c2ea899bd15f4399b35 \
    --hash=sha256:5498cd1645aa724a7c71c8f378eb29ebe23da2fc0d7a08071d89469bf1d2defb \
    --hash=sha256:5cf4e27da7e3fbed4d6c3d8e797387aaad68102272f8f9752883bc32d61cb87b \
    --hash=sha256:5e0b74767e5f8c593e8c9b5912019159ed0533c70051e9cce3e8b6aa699fcd69 \
    --hash=sha256:5ed875a24292240029e4483f9d4a4b8a1ae08843b9c54f43fcc11e404532a8a5 \
    --hash=sha256:5fcd34e47f6e0b794d17de1b4ff496c00986e1c83f7ab2fb8fcfe9616ff7477b \
    --hash=sha256:5fdec68f91a0c6739b380c83b951e2c72ac0197ace422360e6d5a959d8d97b2c \
    --hash=sha256:6344df0d5755a2c9a276d4473ae6b90647e216ab4757f8426893b5dd2ac3f369 \
    --hash=sha256:64386e5e707d03a7e172c0701abfb7e10f0fb753ee1d773128192742712a98fd \
    --hash=sha256:652cb6edd41e718550aad172851962662ff2681490a8a711af6a4d288dd96824 \
    --hash=sha256:66291b10affd76d76f54fad28e22e51719ef9ba22b29e1d7d03d6777a9174198 \
    --hash=sha256:66e1674c3ef6f541c35191caae2d429b967b99e02040f5ba928632d9a7f0f065 \
    --hash=sha256:6adc77889b628398debc7b65c073bcb99c4a0237b248cacaf3fe8a557563ef6c \
    --hash=sha256:79005a0d97d5ddabfeeea4cf676af11e647e41d81c9a7722a193022accdb6b7c \
    --hash=sha256:7c6610def4f163542a622a73fb39f534f8c101d690126992300bf3207eab9764 \
    --hash=sha256:7f047e29dcae44602496db43be01ad42fc6f1cc0d8cd6c83d342306c32270196 \
    --hash=sha256:8098f252adfa6c80ab48096053f512f2321f0b998f98150cea9bd23d83e1467b \
    --hash=sha256:850774a7879607d3a6f50d36d04f00ee69e7fc816450e5f7e58d7f17f1ae5c00 \
    --hash=sha256:8d1fab6bb153a416f9aeb4b8763bc0f22a5586065f86f7664fc23339fc1c1fac \
    --hash=sha256:8da9669d359f02c0b91ccc01cac4a67f16afec0dac22c2ad09f46bee0697eba8 \
    --hash=sha256:8dc52c23056b9ddd46818a57b78404882310fb473d63f17b07d5c40421e47f8e \
    --hash=sha256:9149cad251584d5fb4981be1ecde53a1ca46c891a79788c0df828d2f166bda28 \
    --hash=sha256:93dda82c9c22deb0a405ea4dc5f2d0cda384168e466364dec6255b293923b2f3 \
    --hash=sha256:96b533f0e99f6579b3d4d4995707cf36df9100d67e0c8303a0c55b27b5f99bc5 \
    --hash=sha256:9c57bb8c96f6d1808c030b1687b9b5fb476abaa47f0db9c0101f5e9f394e97f4 \
    --hash=sha256:9c7708761fccb9397fe64bbc0395abcae8c4bf7b0eac081e12b809bf47700d0b \
    --hash=sha256:9f3bfb4965eb874431221a3ff3fdcddc7e74e3b07799e0e84ca4a0f867d449bf \
    --hash=sha256:a33284e20b78bd4a18c8c2282d549d10bc8408a2a7ff57653c0cf0b9be0afce5 \
    --hash=sha256:a80cb027f6b349846a3bf6d73b5e95e782175e52f22108cfa17876aaeff93702 \
    --hash=sha256:b30236e45cf30d2b8e7b3e85881719e98507abed1011bf463a8fa23e9c3e98a8 \
    --hash=sha256:b3bc83488de33889877a0f2543ade9f70c67d66d9ebb4ac959502e12de895788 \
    --hash=sha256:b865addae83924361678b652338317d1bd7e79b1f4596f96b96c77a5a34b34da \
    --hash=sha256:b8bb0864c5a28024fac8a632c443c87c5aa6f215c0b126c449ae1a150412f31d \
    --hash=sha256:ba1cc08a7ccde2d2ec775841541641e4548226580ab850948cbfda66a1befcdc \
    --hash=sha256:bdb2c67c6c1390b63c6ff89f210c8fd09d9a1217a465701eac7316313c915e4c \
    --hash=sha256:c1ff362665ae507275af2853520967820d9124984e0f7466736aea23d8611fba \
    --hash=sha256:c2514fceb77bc5e7a2f7adfaa1feb2fb311607c9cb518dbc378688ec73d8292f \
    --hash=sha256:c3355370a2c156cffb25e876646f149d5d68f5e0a3ce86a5084dd0b64a994917 \
    --hash=sha256:c458b6d084f9b935061bc36216e8a69a7e293a2f1e68bf956dcd9e6cbcd143f5 \
    --hash=sha256:d0eae10f8159e8fdad514efdc92d74fd8d682c933a6dd088030f3834bc8e6b26 \
    --hash=sha256:d76623373421df22fb4cf8817020cbb7ef15c725b9d5e45f17e189bfc384190f \
    --hash=sha256:ebc55a14a21cb14062aa4162f906cd962b28e2e9ea38f9b4391244cd8de4ae0b \
    --hash=sha256:eda16858a3cab07b80edaf74336ece1f986ba330fdb8ee0d6c0d68fe82bc96be \
    --hash=sha256:ee2922902c45ae8ccada2c5b501ab86c36525b883eff4255313a253a3160861c \
    --hash=sha256:efd7b85f94a6f21e4932043973a7ba2613b059c4a000551892ac9f1d11f5baf3 \
    --hash=sha256:f7057c9a337546edc7973c0d3ba84ddcdf0daa14533c2065749c9075001090e6 \
    --hash=sha256:fa160448684b4e94d80416c0fa4aac48967a969efe22931448d853ada8baf926 \
    --hash=sha256:fc09d0aa354569bc501d4e787133afc08552722d3ab34836a80547331bb5d4a0
    # via uvicorn
regex==2026.11.15 \
    --hash=sha256:03e3e31271f40e17f038e2810014a15b3e9b0950c8dac5ca910a3375ffc7b112 \
    --hash=sha256:058e6aa045d02985490d6622b986cb7db25929890384faf642233539439b804c \
    --hash=sha256:0a24a03358c429457365e600ad639ca6111b61a6275dd2756b4e02a792ec8477 \
    --hash=sha256:0e1cd15586d8afa75a925f1837ad347e61e3d32d9bbe0b0e63edb194b4d718c5 \
    --hash=sha256:0fa62f316890f582ec536aa4e993b8e3679d493b45d87de77b59e9df2325ad28 \
    --hash=sha256:119909bbaae76605210572042196de125e261037f915dec273af3b13fae65c06 \
    --hash=sha256:14feb390805c099e16bf7d37e5f574068eeac59c55336a76d0c1c6f7388b2510 \
    --hash=sha256:150f52dbcaf759d94c73a61dc31ccc60eb8a552acafa43e99e3ed76405173170 \
    --hash=sha256:19989877c737d3f648a6addd2cba45b2698b895cd15ac37388eb4af48b6af819 \
    --hash=sha256:1b34d1f63493a14845e70b72a53eb6b1542f63c44cb615ecf2fd68ec470ed489 \
    --hash=sha256:1bdcc15a5e10be63a05f6660ac28679f7ab50cd48d8a53c9328b030d2bc36060 \
    --hash=sha256:1c3c89fbbb08d2f75e36179d27154e867836656a9ab57616aaf8042c089c0d20 \
    --hash=sha256:1f05e0ea23b59b4a69e08498c6d2b58eb94719dd1966e97b73e4c1df1604db38 \
    --hash=sha256:20a86cd29d0323feab48ddb630cd7a48e66355504e6f4661329f11a931ed58f2 \
    --hash=sha256:20fb02e33c0e3c0a265d1b767c359c92d0df9292292c280ff67ace49e3e05467 \
    --hash=sha256:2388100a73abc2205b22b37f292661bfd1b221be0fde996e5e4f1ad272335471 \
    --hash=sha256:259abe2f6d24a87928715f758f55ad8bad58f02c950447cad42f46752cd96c66 \
    --hash=sha256:2ade9b8a36259183539c2eb82cc163ebaac1c38d14b4a30da9433295a4610dc0 \
    --hash=sha256:3232156a2b62a063f21aa155154e9cc943ca05eeae1d1a00dca7910c7cc1976c \
    --hash=sha256:34fd5add8dedc9b1de724049951e3835afddc21cc43e2741cdce6e1c92b88b81 \
    --hash=sha256:37f839f3a65368314d232376c754eee726ce4a34030c18247c76d238ef0ff249 \
    --hash=sha256:3a16f20dcfb68ad67bcc326757facad9b3e922693409c1c8c0deea3869e70669 \
    --hash=sha256:3b896ba13443de0048e7adc18632ea04a163641a77e977a010cc178f45b2352c \
    --hash=sha256:415ae840ea09b36e40fe602d65a84c2fec12a5bff845d932a6cc863c94a60b96 \
    --hash=sha256:42f9f6d0f3698f8b32cfe45b03cbd1830a7c203c9930fe15a1516ab9dda19c36 \
    --hash=sha256:481626b285706374a83f7ce569f2d1a0c640700a569d5ca54dba1d2668e03a04 \
    --hash=sha256:49ca893a13a1fb68fcec24ddf19e8c8dfb13fef697c1ed9d65711b5881d03180 \
    --hash=sha256:55db42bd5d8de089e2ab3e5ef48a83c013fa6eb81cc69e3e124556762b61cff3 \
    --hash=sha256:5607a1d49b4ef9d4a61de1a84902a09e4bd6619be71712d7c32381292ece5063 \
    --hash=sha256:5de7aeead82b6f40ec8524555bcbfdf21824ac97fd8e219598008befba56fc91 \
    --hash=sha256:66a49a7a63c0d77d0abe20edcc2d9466c8bb7b6a78d77c61871c768d6894f72f \
    --hash=sha256:681e92c0de78a5124e5a2e53788538c7acba4c8086d90623fc8101840583d40b \
    --hash=sha256:6dace895669eb1a4e4c02ffa6595fc4f02873de53f88fc21e70d41c4451220a7 \
    --hash=sha256:7011045ea36d3d642ae5207f2f80f0486f3495f6107326bc1d9a9c68b2ba9f72 \
    --hash=sha256:702089e41de56efc2cf4a690dcdc6c16e80833bb336eeee70b61c147bbb608f4 \
    --hash=sha256:7288fae326a15b1ea57c6b07225a1b6e0b68def5dbe7670651a35e4af61f785b \
    --hash=sha256:74e0b34c79b7c27e47d5929e565ab703a2149e89c5d50d99e06e33410ff29394 \
    --hash=sha256:76d4a6f241bd25e915ee292722cd06610d417689d11f9b1080fcb3693952fe6c \
    --hash=sha256:7848463f856954ca7991c076cad16734329596417e8ed266b1753ac09dc51097 \
    --hash=sha256:7912578bc32a25cde9648f35ef00e064464792980f43fa0a690501277e33042e \
    --hash=sha256:7ad141cdbb94ee48a9128b7118bf82b4df2b80f3b3caa22c36045da49e765481 \
    --hash=sha256:7ddabafb036132a20a8868637bfade62a98e5edefc574a52a91ce73961bc4e47 \
    --hash=sha256:7e0562f26fbe338b614691a3ab7040392b17c5ed1cb26e04032c9c1a874b0040 \
    --hash=sha256:808be73b8fcb4bc9f1996ce0dead2e49aaeee0cd11db0691f7b63eea7c0f8448 \
    --hash=sha256:81130194b54191230abe0bc57f15f70f18147d1c1c7c237f85e6a2425c1c0445 \
    --hash=sha256:81a0a8a2cecab76abc0fbb4d50f849d004a6128accb32d77109b92e8324d4272 \
    --hash=sha256:82abe7618741745c83a8cf3f0decc4605c3bb5a2b6e1bc5e7412be01ed10eabb \
    --hash=sha256:8721e5331ed77ddc52e86e2f3111840e58e3182bb049195fb632c441e8ed853b \
    --hash=sha256:88da86058c8ee083aa4ecb8c73bcbb46e388a34a4d548b73c834e77409a445a1 \
    --hash=sha256:8965eafcd408db9f44d7ae9debf052dfbad3748972510bc1c7e2d6241645a3bf \
    --hash=sha256:8a194defd67c120d7dfbd8459b9d98057bdcd03a8466b977d4d237a526c053a7 \
    --hash=sha256:8a3cb0651bc61270f3db6f733a277a9c1bea006ab9e0bf17d5a1ae36ea55def6 \
    --hash=sha256:8ba7541b08666615b6a5348fb9b2553dcdb7b6543089f318b77135667c3a7d43 \
    --hash=sha256:8f1c6871464b8da493f1f6828f1073725a0e9cbaacb1181a3334e65422c062ef \
    --hash=sha256:930c3244a9128d9546c50f9b03c01c22b3674bf006fd8830f2581e74bb5f1105 \
    --hash=sha256:958661f35e8f260fea889a9a4b42db0e2756f85971c8f7371d9059cfd1997f70 \
    --hash=sha256:95cf02fb529fdda5f9414303e3a9c0e1807bc4a00ae5b0ac214e66812fa175aa \
    --hash=sha256:99e61a4f575b3439de59de524bed94d144b22a11877407c81c702ce98fb4e1d3 \
    --hash=sha256:9a7d15f046e1ea4be447749462ad588effe5fe4c6e26271649385d89767d6e9b \
    --hash=sha256:9d304418a1de575974d85c1d3b4ca04b8371d18cbe55c9f953fbaebcb61741c6 \
    --hash=sha256:9dee9001be6426e1ca58411e5b77dbf297d89cfe4f1d3abe78595ecd912adba7 \
    --hash=sha256:9f94950edcaee1925e1e9ab11d1b458029d525f42b32eb8014c93ead19a22fdb \
    --hash=sha256:9fc28a3e2f8a1d6930dcdbefb31a80a82caa86619980f147d5bfeca30eae76b3 \
    --hash=sha256:a489fde13c1f49325ff8b3f4ac2138631edd093c02dfbfa31921cd8a478e8aff \
    --hash=sha256:a99aa9a355ebe33cc7a68e6651c20712f338fa57a8e8cebd782e4208543c3b46 \
    --hash=sha256:aafeb64c8569d69edfbf772feba49d2a001d3dca0f43e6a71e3735587ecb8222 \
    --hash=sha256:ac637b5ad26f868091fd939426dc5aa4b75237c2cc72196cab756a861abd107e \
    --hash=sha256:b22436339fe2fbf5e932f4b187dd1244663f05fe96d255c11c0cb1adaaa13576 \
    --hash=sha256:b2bc7e596c7fd46f303a42ce40b4e9c08fdd37f431695052acbee2e7ac7db6ae \
    --hash=sha256:b55f41770984827e083808892b25022b618a74e228887bdfc51574621dcf96e9 \
    --hash=sha256:b569ef5adf7dc957c24602b243cc3af6f4e8fc80d688d528ec478b4164f3f1b8 \
    --hash=sha256:b90e34261f0cc8ab174602a86bfc0b9b89825ba7fa05b996a1c97a1426730267 \
    --hash=sha256:b9aff8d89f72818646f192632c8249f3848a23d2c9527360de356d6025c5bcee \
    --hash=sha256:bbe5efba8a008a2a684173286be44b85b2cfc3427107662440903ccce6ec00d5 \
    --hash=sha256:befb860301d5c4736e0cdfabbbe2ea5887a7a643594f5e32c59d9a28f94a5f75 \
    --hash=sha256:c2873cc9abe12d0ad55e4ff5b616856c2e1b764f39d58e931038c06b37e5a7f4 \
    --hash=sha256:c487f7832327bbaf68d66b47e8848586e2d07ceb0028ba71a42cd5ec10585bd3 \
    --hash=sha256:c56b4d165feb65211571007f4b016d142b52fffb91b30bb4b38175cf3acd3917 \
    --hash=sha256:c58f6a5c1f080384010dfa8b33378fdc554b4ad96299d3dcbe362a7aaa50857d \
    --hash=sha256:c5d722af534ac05fea28db7876d45aaae1f8b6c504cf82a5ab27cd80e543e9fe \
    --hash=sha256:c6c868a2b8a2ca126930d2699b1a9ea7bd2134fe32107f8b5608d352783adce3 \
    --hash=sha256:c91d5a2a0b8fbf1e9deddbc2c59df93eb0de5c2314d9384969866cfaff6096c2 \
    --hash=sha256:c9d594f5785a4b0b7ad6a949ce8c799c67ee8105a6ffc8b4d5f4fd39f53bb9cb \
    --hash=sha256:ca38887219a8b77e56a8ded792a4ca6b0e78138c0ea0817de44022b0f73da3a7 \
    --hash=sha256:caeba590c348e1960ef9ce99589af4ab53b481f68b35ebd7f536abec2b072d54 \
    --hash=sha256:cb35195054f5eb044a9022a9d1c1799e0524adaa3f9ba936d2f134f3c7fa1d01 \
    --hash=sha256:cde33ba347b399d6b4f4c4ad03679a2570f945222596a56f9ca335e8ceea9340 \
    --hash=sha256:ce6afc332face9c5978dccf74c9bbee095d43b9794bc256f5acec1565c3e3fde \
    --hash=sha256:cfaf14e2080f5ced2699ebfbd5fd6cede980d331e14b2dc25235480bbd3de61d \
    --hash=sha256:d55cb1bb1f4309e7462324d70491d99b8cfe7af62c41a0e5bf42835f164fa2bc \
    --hash=sha256:d6ec7e29e62ebf93ab2a593d1137022b6025497d8610e5cb666d52f9ee5bb0ce \
    --hash=sha256:d7882799ee96f80e07cc0cc049e609ed3ccacf08fec81e47fdbbb06c0b8ea2c1 \
    --hash=sha256:d8d8f0dcd2583c0095e1764d591f35d9b974b6d98afec20b33512cc7778f389a \
    --hash=sha256:d96b2621622b040e5fec358cd9f45341845ab8517fd4d06d28088ea4a2fb2d5b \
    --hash=sha256:d9ab084d9c09cb95cce2e93bb59e19d55b98347e01649beeadf595d129111475 \
    --hash=sha256:da8dcbb501d6b3bc2c47db82fd1f3c78b7e980941db820e98562955e59c4a562 \
    --hash=sha256:dcb2f4ce63699ba4606d928ccf1e9f81557ba8b2ff263c52610253324856e199 \
    --hash=sha256:e3b0bac7b125515fee40b4df7069b2c3a89b4f722e159ccaaf78d44fe4fec261 \
    --hash=sha256:e4e69107963c47c35ca2d5f3c400e4dfe7eab5b107ab02830f712058e34e9846 \
    --hash=sha256:e53de052944732050022a81ea14f6dea25fbcfddc1c0c38def00e2ea3da1257a \
    --hash=sha256:e64ed603efac109f0ca26bb7e69ddcb5735aac463ca7dd15f7ca1eb7cf212f02 \
    --hash=sha256:e6cd01d3cefde448faacee38fcb1372e8e8687dd05a23d767e684b5081bcd0b4 \
    --hash=sha256:e7d10c6ac4e4a7cc65cc12ad61daa188c7fd16b32ba1919913b5da054ec6fd35 \
    --hash=sha256:e809decf3539660a2080b806d48a9b716b58b011a43f62f4272d256ec9cdf0c6 \
    --hash=sha256:e933aa169c3ec81518ce52b4db533eb3c7bfe5e55426a3e7f57742300263c4c0 \
    --hash=sha256:ece2f6ae38a8cd3eae07c8ca723af420351385294f989a76235a2b5bd465045a \
    --hash=sha256:f07145c751729bc78aa1a231018e4c98316c1e516514c09e926fbcb0d3b14ec8 \
    --hash=sha256:f11f0d4110a071aa6d8da35c199fdcc607271cb8c23babbf00aadc2d02b85b00 \
    --hash=sha256:f3758c3b1689ab778f3e1ae0f9aa4d22b8e4efc362e2e4cfdbbc5a208fed0bc1 \
    --hash=sha256:f48429378adb4a3e2c93ef4b551265350d712cb7cc5071538b7841a66da17014 \
    --hash=sha256:f5749d2d16ebd65e60ae1e1a2661c80ac1717e5cb2db50fb47cbeb0073108b5e \
    --hash=sha256:f8b2e49c18439db0a77533429d3ed7330671a262b8e82bdb6e9cf03b4ea91adc \
    --hash=sha256:fd90d5f29b349833fd692860ecdea1a9e6fd24127582b96234bfae15c1ae18ae \
    --hash=sha256:ff36007d31a0ba241f7bb09fd179febe221f52b3bf11798ab1b48e8b20a43220
    # via parsimonious
requests==2.34.2 \
    --hash=sha256:2a0d60c172f83ac6ab31e4554906c0f3b3588d37b5cb939b1c061f4907e278e0 \
    --hash=sha256:f288924cae4e29463698d6d60bc6a4da69c89185ad1e0bcc4104f584e960b9ed
    # via -r backend/requirements.in
sqlalchemy==2.1.9 \
    --hash=sha256:0970970fe6bc64e1718d85acf45a32728e5d33817de4c89a8bf6d5b3a3fa4f4d \
    --hash=sha256:0b44f50bd32fac29e12fce362f37a8b7e8f1e4d0dea02dcc837f00b5238ef5fc \
    --hash=sha256:0b6a25e87f313154e639632fdee02311c9b855ea957dc1a2c9e91ef1bd9b96cd \
    --hash=sha256:0c133621f738fb04bb9ce4f019c9626d61dfd29c8c54af23259bc3e54802dfd3 \
    --hash=sha256:1067003a2ae897c38600a54cb0ed9672780705c96d2002599844c782a87388f9 \
    --hash=sha256:1329560cc12ce4f345aa0e925df1bf0bc4a521a34f20f97cf9ec732f12b62bef \
    --hash=sha256:150ddf9a2a54cae9f3d44b32b8cbe5c2bcbf32b34a9f421c1a2a5c08242c4d1f \
    --hash=sha256:15fb00f016b72e4e89bff3cd3b71f95012882aa5493c6c8c92a46d40714fa0dc \
    --hash=sha256:165ce424cd48f761da91aaabdb858ba523399a708f70bcce6f90e0f8209df119 \
    --hash=sha256:1c25b817d2a71a21467c6a14bcf8f875a680e7a5a040a82f732e19571db74e20 \
    --hash=sha256:1fe87d8319f8169b937621e21637dc3a34f69c1ad2c060088839c228ddc08455 \
    --hash=sha256:21ac08d200391224caf30d7af1ab613ec9ad3a1e0a26c31a299c7698d6a10160 \
    --hash=sha256:26785148cdd107fcd247675eb04d156fc8e73a564e8000676b977ba6587e0894 \
    --hash=sha256:270316120e888b117a396f09401bff0517a2c66fe367f07a82133b661d29fcca \
    --hash=sha256:28c86f96f35b456c5e011797b727e7c42a4b862c8e14f9d2666638afb3a450b8 \
    --hash=sha256:291a98eda626118253d325019f8b48f9ffbee91c7028fb76604da434bb1a7fae \
    --hash=sha256:2a88a1084e7968ad4abc7feba09258ff3eeb3e8f67cc79d2a06103afaa39554b \
    --hash=sha256:2aa3c04ce13d0066595bcfa4fb743ae20ed9e0b6ef4d95cfd116ffd79511c54b \
    --hash=sha256:2fa4d3726e4e72706d93b137637fbdc43f868e938cbcb36c338d2c97ea0dc106 \
    --hash=sha256:3196a027c0505f6069966169c436ec98b0f26263df394086ce30481de02ad166 \
    --hash=sha256:31b560adf8163528d6400ddb41ad5437315dae024fdb164e2a9fc19f5291f74f \
    --hash=sha256:33f72d808b15daca5c236911559220e2a7fa31327a549bc31888ccb9a6761c4c \
    --hash=sha256:35c888a3a48addf18475966c06695cf93ae921e5cbf7444cac6fb7f96d86fb9f \
    --hash=sha256:3a24b459e52b3ac138f6a05e99a4bd0589443a1ae18041a59c1cfdee12134a2b \
    --hash=sha256:3c05f8823fa9e1d09f8c3751adb26c830b3416726210a0e9242b6638c2bdd3dd \
    --hash=sha256:3c0b5ae779051e98a1d1b614fa8f73c973f7ce65ad6ea2411b916e304da02652 \
    --hash=sha256:3df67abfb222f9865fe529b987458e4cc20f546dab8f0110db22ca7782538ce4 \
    --hash=sha256:41d80583158f9322003269660181196f08d357dca5fd160bc75898e16e5cf930 \
    --hash=sha256:43f06bc438916c29b1eb7b16b4041a4112fb6b88dd90489b48aff5126ecd2fcf \
    --hash=sha256:449fed5c2caa3b278cc57499d09db001fb3f28dc7f18affc48142aee4dcc0cdf \
    --hash=sha256:4790b72d53f7e38465d27733e33136cf63c5e68c6b3d2b231c771f4bbd0f4cef \
    --hash=sha256:4f14a26742437f50c188f41611a07e5f205eb336c502033a16b92c2713c14876 \
    --hash=sha256:525684729a2143c43ed5516f1e51cd434e73c5672a32112112cb9adb25fc6608 \
    --hash=sha256:5aaa251aacbe1e44aa8db5945e9b723df26143910864fce7a3aeb930047bd439 \
    --hash=sha256:5ce2535f442a5aa018c3be5a5dc7521d4a23f712e0caba17b621339901771042 \
    --hash=sha256:5d49ca5a67876b07551ea7aed7d20ef1af424cfc53edefa488c130605d586ba9 \
    --hash=sha256:65b8257c62c6151f8c5f03680fe6e470153a94c92196e9e5d00be3f1510edae3 \
    --hash=sha256:65db26ed0e2b33b2ffdee9ddee217ce909b172f8a2b93d7c4eaa99f7460886b3 \
    --hash=sha256:6aa5d70f1dcdeb73ef56ea8fd442f997baa4b0cd17f810c0df1d5a28ca96e257 \
    --hash=sha256:7d87e6efad46a57f8fc38866dda15e5696565cf8aa4f7d2fbff5a19856923e4d \
    --hash=sha256:7dcbcdb1e478b9483c0bfa37d45ddd458f2f8ecc01e42e8822912e6830bfbe73 \
    --hash=sha256:7fa9e073eaabcd9286fd60ec587a9e0d7a2ff10136056df954c50639815785c6 \
    --hash=sha256:832ef6152ce2a21ad40ed4581d90cd57defcfbc4028cede11d6509989484b173 \
    --hash=sha256:88dff46df7c8661f507052e15b24ec66938ca532e64098e1e65a8c6221fd9a5d \
    --hash=sha256:9322b7e32ed3151031f28e5cdbc562d0daa947cec84fc4ecbbdee7d27ca2d906 \
    --hash=sha256:941a86634943cd820b0bf90ba9a0556d62993a2a7f3b446bca2c6afba27471ca \
    --hash=sha256:a34db4877c03138d12488b36a5935485bfb9de618eeb75248ffcc3ee87a1509b \
    --hash=sha256:a5e474bbfdf98c01e17e625954759f6237f0394af18bae7c0bc742151aca507a \
    --hash=sha256:a6f231831edf7d51b22187078c161c853fbb07e89886c7de8f2e1c2ef83c80e9 \
    --hash=sha256:aa51a902e2ce569ab97a9462bfd9237bd4d8c266ab75a259819d17e27e93bae3 \
    --hash=sha256:aa5497a470a3e10b2e1fadf6813bd8edabfaff14a64b03244585927f3f9fcd03 \
    --hash=sha256:ad7eab72de4b3b6d5b87beb532e28e0fa8272069cb71d68eb43a633c52da76f2 \
    --hash=sha256:b142698c27f862694f0d37c17d7e90064f3bbc7606185ce30e58bf347c356fb8 \
    --hash=sha256:c3f64ba66781c76c22e092188ac138a25b046ddf55bb5bd341722bb5e787f8cd \
    --hash=sha256:c752098e3c5d8b452628dd87868d4232ac2e1eb893d413a3dcb951dfc44e43c7 \
    --hash=sha256:c75ef03c2ad895480748a081a968314e5e6f1f6a48b3cc65c6d664fdfc5110e8 \
    --hash=sha256:c7d8e10c1f9b82c21be141a21f3fb94469eec820d946c14544e0734de42e7614 \
    --hash=sha256:ca4819ce57c6f520026ef603c954e13f34cc029c17a6bae9b4d01154535ccb2d \
    --hash=sha256:cc6abcaa02c3efcd369ef33dc6e05a1c028338beda0af96f6ef776faa0fd06bb \
    --hash=sha256:ccdfb9948e7636f10a8269cb38c24d89c18d86f0f453877e6982ae346c61860f \
    --hash=sha256:d31cdf9e0b6d4c5cb2ed30131c85be50ec1a74143e4fdeb4f961ffdf64d5b483 \
    --hash=sha256:d700a8b2edfb26282a470333d6bc4a454c4acda4d201a3bea7b72fa76c217d28 \
    --hash=sha256:dd84494baba79f6689cb413b0e6b2251dcc33fa1e0ad1ccc896078009929e525 \
    --hash=sha256:e285d6cf781fb70359113707d72c48bd6ed42fbd7d6bfc092d0c60c58a51ecf0 \
    --hash=sha256:ec9224840e51d03d28ec1e55a01b01b114fa44c0e113deab6d46fb39492e8523 \
    --hash=sha256:ed8ac76df0b6a03a9ac76dadc0d242eb47774d2f27458b35ac6a3597886177ac \
    --hash=sha256:f0d2193cd3e9ce0d28671ad00474bb2a6d30afa37578f90670e64ffe67726c12 \
    --hash=sha256:f54e630683df1548cadbd764ed0ba3bc0b7818ee90c1eca1c988dba4113fb33d \
    --hash=sha256:f5e3be1ad5277ce9215e32b235271a97970b449f30277851c20a5a7cdea23ff7 \
    --hash=sha256:fa03eb713c7a67a09d4c53f0ce3acaf6452b6fd3e9358014045082bbb120400f \
    --hash=sha256:fcff5267a11d865efaff9ffc37ba3c8eab775bb4f4880a957c13dd7e63df5469 \
    --hash=sha256:fead94f45b0f7fe21fad9725a4c935722acefb3d4da175562b02fc630044e4d3
    # via -r backend/requirements.in
starlette==1.10.0 \
    --hash=sha256:478c0ab3b4ced6e82719849c118fa406f0278a3499c1a898cd15cd31bdc38ce4 \
    --hash=sha256:b8399098d4c1e3522734f7235dc79b1fc967f96cf139c81e0fa30479e0685f9b
    # via fastapi
toolz==1.2.0 ; implementation_name == 'cpython' or implementation_name == 'pypy' \
    --hash=sha256:890f820b1cb8152785aaf9386d8707770110809035800985ca65cb24ce1120ef \
    --hash=sha256:9667a038e9d6ecba37995e26cb2f59ec6420b6ad8dd9677de59db9b956b08490
    # via
    #   cytoolz
    #   eth-utils
typing-extensions==4.16.0 \
    --hash=sha256:481caa481374e813c1b176ada14e97f1f67a4539ce9cfeb3f350d78d6370c2e8 \
    --hash=sha256:dc983d19a509c94dba722ee6abd33940f7c05a89e243c47e907eb4db6f1a43e5
    # via
    #   anyio
    #   eth-typing
    #   fastapi
    #   opentelemetry-api
    #   pydantic
    #   pydantic-core
    #   sqlalchemy
    #   starlette
    #   typing-inspection
typing-inspection==0.4.5 \
    --hash=sha256:7f16c411e7930dc79596d42ab44672a3fe5f60eb34b781a1647e7872363120c7 \
    --hash=sha256:bc210535442b39e1bf2805e0c7a17dfd6a4ace760c84c7f7d16245d23a6b1c39
    # via
    #   fastapi
    #   pydantic
urllib3==2.8.0 \
    --hash=sha256:0cf3cae568d36aa9576b28dfb35f11328f1cb974ca7647d9475ebb86c75ac6e3 \
    --hash=sha256:63bf2ead4c879426ebf22ef2a781eeb4aa3b4ae798a0435506f8687fd5bb9b63
    # via requests
uvicorn==0.54.0 \
    --hash=sha256:505bdb0f318731d45f1f712071fc781a8981f6847a31c902c9f5e652d4f67faf \
    --hash=sha256:a2e33cbfaa0306f8e6b0c13e0cb89d7d7a2da3e62b90c66e18c33d9807b28620
    # via -r backend/requirements.in
uvloop==0.23.0 ; platform_python_implementation != 'PyPy' and sys_platform != 'cygwin' and sys_platform != 'win32' \
    --hash=sha256:0305871ac712f54b62af73f943dbf21ae3ce80a44bc0f0151424484affa85645 \
    --hash=sha256:090865d8ce7a03986755a3ce711b7dd0d4b44eb14ab74368b717f3fad1180208 \
    --hash=sha256:098a85e1393ef5202767b7e5fb41a32cd8bd81e6ee4af364c179801c4aa3f6d4 \
    --hash=sha256:0efdd55bddbd36bb2fcb842d64c0d5f6407c6958c68088cc25df8c09edc5b5fd \
    --hash=sha256:12634f15e6625f78b3f2922f91404c4d7173487eba11746764153f556e9852dc \
    --hash=sha256:1748321e3c59a14a75404b1ae8d5a8d81c4e201803ea0e14c1b6fd84421024b5 \
    --hash=sha256:19c64108b507cd0bc140e400e3396bacebd9d504956aa7726272bf6de7d9aabb \
    --hash=sha256:1e84575f11873c109cf3962ad0bdf679094466184125f4cadcc41a73febff41f \
    --hash=sha256:24c58ae4a83e93a04c504bcc678125e36a0bfc44af928ad69444880c60f187a5 \
    --hash=sha256:28d160f51ab4da3b187063652e643dea6831072add4adc1e6d62afbe73b6be27 \
    --hash=sha256:2dcff2d69be43e6559e5dad2c5a7a2dbfb60e05a77311b6c4b7a4a8123d86c65 \
    --hash=sha256:31e0cf90bc8fd88784f6802cdba968a51fb1aec1cc3feec74d862b2d371d1330 \
    --hash=sha256:378188efbb1524f2219d05246a3e1e5907217848d2882144dff59585f1b81d55 \
    --hash=sha256:42feced24b9b44b856c633eafb5cc5dec354972da55ce77598db6844c054bc7c \
    --hash=sha256:4448e9124537620f9c25d004c227bb5104440b58955c19bbd312d910af919a63 \
    --hash=sha256:4a08875543bbd4519faf30497506c9cda8a48470467ffdf967c7313c7a5981a8 \
    --hash=sha256:4b8e207c67d207a8608fec57e116511030af3495dc0109b8c333cf9cb412b16f \
    --hash=sha256:4bb7f5d0b62b5afaaaea2b7b60d508921c24b0fe39c22c1438bec1811ffe10ec \
    --hash=sha256:4f1798f56c6f4ba5ac11fa2869e5717926e4470d97a1dd42b4f59219d43b5027 \
    --hash=sha256:514698d3683189031dcbfdc31e87115992e5ce9e1b19fe5359941323f2df800c \
    --hash=sha256:53c2c5d7e2024e46776c2d90e6c637d01102126b61aaf5faa5edaf05f8b5722a \
    --hash=sha256:55d6f4135d914305929fe9e9c44d8b5383a9b3fa1bee3bfcf60ee97e01af07ea \
    --hash=sha256:5a2bbad3a63007f7e9524d4903ba04fee252557c2acd86f9a3d4f91786695254 \
    --hash=sha256:5a3e0f56ec19bfd9ad1605572878dd6ff7f01b325f4fc154812ae70d615c3aff \
    --hash=sha256:5bb9be71d9ee39b4359b832f9569518ec9bc08704194034e79e4958e6bc4d46d \
    --hash=sha256:60ec798c40a1810d282ee046f61ecac1c5675cb898763d9f08d97d53a5e00a81 \
    --hash=sha256:6b3cbc4f96ddfa1fb88a78a69dd851369825b7816d9702eee8c4461505ba172e \
    --hash=sha256:6c7ef4701a96553514b2688e342ef1bf2beae6cfd172d89a76c768292aabf405 \
    --hash=sha256:7337b06a9f9ed9ea3049f04b76f65819db9b19bb832ee598e97b388eadf25e5f \
    --hash=sha256:76345f51367fb1f23e08605c6efb18374f669be5b223658fbab6b17627950507 \
    --hash=sha256:7e35c9bc977760981693e1a7a51493b58ee5a501f9ebb1e547565ee40b6c6208 \
    --hash=sha256:80cac5cb90ed7b9b72a217a1d6982b15b829cdbd0ee6bc19b93e3a9e47fb0ac9 \
    --hash=sha256:8af88fe5c7dd68fe1fec6dea8155caa1a47155d219a750ff34049541cf536a5e \
    --hash=sha256:8fcd721113260ffb5e38bf14a8725b17d431f34209f7d1c7005b667946e630b3 \
    --hash=sha256:93087a845cdfb35753e539354ac9551bdd2ff528c202a98df0ae46e852bcf021 \
    --hash=sha256:93935ab27b6eaef4c3e5489aebc84284f0644592f7ab516df60ee1b27eaf5eb3 \
    --hash=sha256:9bf08e4b6362dd1c08623bbfa2d061e8bac0f1da8fc2007062cfe1dc360a49fa \
    --hash=sha256:a6ac96da66c35bf789bdcde78a88dc7d56b7907d8379648c54adc1c61594575d \
    --hash=sha256:ab17b3a8aa754be0de0e397f7b95f13b14e56f077a4c6ae295e3d4afd199b325 \
    --hash=sha256:b0d106d9314546d69b3df1b5352639aa628530ec3ecef8a98a21942d2a2a64f5 \
    --hash=sha256:b90397a50ad6332ed3e459c648ac20d182cce24a557354363ad85fc9ea4a17cd \
    --hash=sha256:bbbdb8fcd5e7062e546eec1ac78c28bb21ae7df54c18f8e4b06e15a18d661a49 \
    --hash=sha256:bd6f2f81c7b9da99d301c0b16b82044e76fe887086e42e1590ecf520b94dbdac \
    --hash=sha256:be53e1d5f83de43dc175c87612ecc128d444b38e5c56cb3f807f5a73d6887476 \
    --hash=sha256:c3f23f403a273900d57de6ee5ca0614c650f7f58563065dad1a4744498960e53 \
    --hash=sha256:cbe8d03d4efcccdb7fcedecbaa1e1fa02913eaf3a74cb933634a6bc6d2ea9e2a \
    --hash=sha256:ce17bc317d089f361b33521654c13e30eacfd3d2034fd34e613ca9c51c969686 \
    --hash=sha256:d918d6f304a309222a784bbd140b85ec5594d97e4dc0e79f590549d28970663a \
    --hash=sha256:dc61e4f9e37b507069dc7e659ae28bca7adcb04c993c3508214315d12c63f848 \
    --hash=sha256:e095f9e105af76593b4c183bb0bcbdae64bd913a59ec595732dc108b48730ab5 \
    --hash=sha256:e2cba180d6451822763eda8364f342435a873bcfb3849cbd82fdeca248ca65eb \
    --hash=sha256:e49eba8f1e28e7c03648b7a476e1ba05309e087ccdea859fc6dd659564aa8d7e \
    --hash=sha256:f1341c6abcee1c31277cfe28d34e46196f2143ec3d755e6efe7452126e1f626d \
    --hash=sha256:f3fbfe82829d8e381426a289b87e59e585278728361db9ce975b88b51f64f410 \
    --hash=sha256:f50b580fad005a092ed87c5a3a4683459b21d1620497d6a5bccad203bee4c071 \
    --hash=sha256:f5576e8ae1723ece60d8f93c6710abf784714e99388bcf023ba9ca800bc587f6 \
    --hash=sha256:f673d835bdb1a60229cc3609a113fd2c9ce3f4a3c75ad4eaed111180c00199d2 \
    --hash=sha256:f7548ede3ee908cfabc0d068106e303a9a2d811af959cdf6ab85676344cedcda \
    --hash=sha256:fa8ed556fcc87a4091cf61587ef172fa104323dc89ecc085a618ba7ff8629a8f \
    --hash=sha256:fefea5cf8cdda9053b962ca8a90216fb0b1d40907dcb6819382b42e483e6e9f6 \
    --hash=sha256:ff7144d8167e513fe39fbb46bffb4f6f192dfb1f4b0b4e9102e1fd4f212e4747
    # via uvicorn
watchfiles==1.3.0 \
    --hash=sha256:000b9688fc8133037a8b075c8ebf98f32844ff8964dda61e85c1db547dafc441 \
    --hash=sha256:025b108f2d5cc2799cb941f79380df3e8b22bfb589c218e801767fe78d598c95 \
    --hash=sha256:04c5500faa725d69a99b0f63750e80795e455bb951849e9c98a811b4324997c4 \
    --hash=sha256:1acabde19b67e673274e89a04d613b7fb1f122e2c4b8ec9a581e59c149264b61 \
    --hash=sha256:26b81bc515a0f03f66a69a6fea86eea54c8eca4173c46dd7222569f79dd2f977 \
    --hash=sha256:380f513d26cc2e598266b88d66456e07d67ef4be8f0f435a1154d9c44b43d509 \
    --hash=sha256:45726c6b5a8d67c8087eb2933c4398948546d04206ef40f629dc4881d65d23d1 \
    --hash=sha256:4af9c464d410e8c44b58ddf1cbec7c3a02c1cb2c6c80df9c74659ba2fbda0ab5 \
    --hash=sha256:509d9f74d2bec5c1f4cd868ddcfe0c9601f7ea53066dfcb19d8ede742c4de661 \
    --hash=sha256:591de392458bca26f6130fea4e667c06b657e873ad334ea06fad5a79f5086cef \
    --hash=sha256:5ec46a1ff4c1d81405a5fc645abdbff5e4e9388f7c9a6cdb392316a7c29b884f \
    --hash=sha256:6398d250994baff581147ccba846223076fe6492ca93c0d1b3588fcf5355eb5c \
    --hash=sha256:7398930a2b76b9dc67a4e6b8bfc7baf30946892a86f417a3920c07bdd6febc30 \
    --hash=sha256:7c1125e99f84934a92996ae343501285617373acd66f16b59fd5654b27ad8d80 \
    --hash=sha256:81c989d7267bfb7b676cd32c83bec97914e396870983cbf493e29415037bff5e \
    --hash=sha256:99aee4a07847c06820765fd7b1b49ceac4f3f711ccb7d104655a33231de1c207 \
    --hash=sha256:a5b631db08fd3032db57ec6a92d1777cd60f88803287e4e941a4858c53aab1e0 \
    --hash=sha256:a85e243c87109d9f48a2e0d10d6abdee8768cc114848b32281ec83d7f81d86ef \
    --hash=sha256:b5768b49e426fd5b550b012c866db347cdf15c398ef98dc557b6e6b72fa74cd1 \
    --hash=sha256:bbc1198edfdc90fda0600f825aa94150f428dfcbf8138746f55998e0e660d64c \
    --hash=sha256:be9ef3cd403d756a304a0a08a112163c63da7ec72c8c9d083c98818291ff8f29 \
    --hash=sha256:ca39661934749df580d89f3dde266f2af7c6968f4c21c72ce2dc387d299e6aa7 \
    --hash=sha256:d36c72fcdc08f143d87316a4c4c3b064e340da2c7383d39803950740ed418935 \
    --hash=sha256:d4593392e87669836670f87d62fc754059eaeb0e6157af44060a46558cebe5a3 \
    --hash=sha256:d754e049006e81a9be49dc78ba7802081cee426e968cbc63ee19e164fa2d0e39 \
    --hash=sha256:d978cc1dd7ba44f5590d7de74f7a9c8be7262d9e469c2c0efb8bbfc2574321dc \
    --hash=sha256:da213822ec9082b62cadf3008e07a8c690ec7a3c89f6dc5e55a8cf07b56a1b26 \
    --hash=sha256:dd538c71766c59c732e2c5cedc39323c99c11897b99f93eac773438e54af206a \
    --hash=sha256:e0204f90677b7fb8d3a824279a71a01166bea9f6e53923b8056592d87b33b0b6 \
    --hash=sha256:e5871d4a7f788a9f64fb06f5793389d29d171e5c32d37c3ebfd520b017cc7694 \
    --hash=sha256:eb94e40b9a0db19636b5e3fed0a9803452ecc7381df13b385272abb779ee83ca \
    --hash=sha256:ec3cd4bb181a7b6329134204c2277c7144ab5f62cce9c5335d6f901ee7ce8d6a \
    --hash=sha256:f0c9865240e065a2247f4b5248528ae3d01e0e8ae071462c250c884dc16e3ee3
    # via uvicorn
websockets==17.4 \
    --hash=sha256:00ad98e4bb0df7a6711c645eec16d5a9fdf99f0692bd4f5b6cb85a68677ba8df \
    --hash=sha256:0132e3cbd3f5cfc1ec77588961b302d72a02e2603b82c2c23fd5fb59dc4fa206 \
    --hash=sha256:023dc13bdc42a55e152acc81c39c90ec6cc4159ed17d23c6d73460fa2a73ab16 \
    --hash=sha256:02f380df26de14999ecace203fe1396ac14d1c6132afc7924eb6f8c8b646c69d \
    --hash=sha256:03ddf4eb76ced8725dcbb000ff60b0fb8d7330ed011f6dc725a1925c5fe02051 \
    --hash=sha256:043945a43873c7c11a3f75238d475c95f902e967de329eb8763704546cfaa6b6 \
    --hash=sha256:046ed16d3d83d64594e4a40655fef061ccf36059d8c30a01feca8a9481fe13b8 \
    --hash=sha256:06ea46717553cdd10f2682126cf7a66e91c8ed17b6969f4a95e94b4e01d06188 \
    --hash=sha256:09d3939b70df0c8ad2da145ebd50978bccaee1d565e838b0e7921a34d38571eb \
    --hash=sha256:0a57b99f2e28922b5a2434317580fd23fdf118caff4c5b752f5452836426205a \
    --hash=sha256:0c22a9c6b2349204f56123dd0ca7779e989d68e336d0dc02ad823485d44925de \
    --hash=sha256:0dcce83837328e6795225ead920d3aa8d867cc9d6922aa558b0e9111599fdbb9 \
    --hash=sha256:0e51546a3bedadd80dfa5c2efaed840ac51b8632d8db7f9f502175f5349382a9 \
    --hash=sha256:156221ad7638b5abccefd6f798916bf3f8ffd6ac51480eb4ba5b05df914ccbf3 \
    --hash=sha256:16550e24ac22c27e0a728100d8de196b5f054bab6748ef9f0b168fb8b3c32e35 \
    --hash=sha256:18d3710becc612ec6f0229425bd6495133dfcbf30f7b6569585acc8ed2f1b452 \
    --hash=sha256:1962f3bfde085af18878f1bb1aafb300c9a6ac33da886d0b0d97e33c9ce7a222 \
    --hash=sha256:203e42eb77e06f85778a908b34c5ad032f34e98a68ef33920d6685c1e65a9420 \
    --hash=sha256:2103982762460a764a7ef0021443bb471f46d45ecc6858276e4fe699ebac6b94 \
    --hash=sha256:25eb661d8ba7e2b85ebb4e7a1bb9f6a3280910ed10b84330a7abfb5ed32d2764 \
    --hash=sha256:29b615c2d5dd883f89c107a782681b73a7aa8b2bd894130310e45eb09b143913 \
    --hash=sha256:2a9cb5bbfc33b4ebd3c8d3714d6e09805437f60a14977774e4bd11b5ace46c23 \
    --hash=sha256:2b23dacf7a8a88afe92f77bcdbf4cf043a84692bac2f2da02f4011c687e19b48 \
    --hash=sha256:2fd562372d4afaf18d1c7f1c68e39bd32818bb16d5f57f778a4a4ed88eedcaae \
    --hash=sha256:32110d954d9d0e51f36edb0396673bf4d35193a0a80ba7013bf7f7d58a33ca07 \
    --hash=sha256:332b88022d0acd47c44158bcd43f47f14eaddcd979247f242b1a33291c45cdd1 \
    --hash=sha256:361f9a21a33191d5287e7a75f508fc3b9bf47aaffb0241198d6b7be3384f294e \
    --hash=sha256:37ed7782972545e67d97ef9a172e9499d25459b1e32cb99d1c2a30c572f2441b \
    --hash=sha256:3acc45494c08a4d27375a2c28474537f68910219f42624a08011221b04623d04 \
    --hash=sha256:3b76837cd051d8875913f3934b27205f7a592f78b8a4f4a1f3abc36a2420c5bc \
    --hash=sha256:3b78b39377630a70aa2198e5f03be416e690364a046b1d8af80a9263733083d0 \
    --hash=sha256:3d27153a0413696767b98b5d96173a2a7e27cbfca02000a6069cea7b977765a7 \
    --hash=sha256:3d512e3a6c528c42ce220ed9c3caff83c6fdcd98a1b98249f08ccfc66ad111b1 \
    --hash=sha256:4073ab7cefe5a2e7dc368c1f01eb27716dc8ea8f1c69e9b7725ebce05aa53cf7 \
    --hash=sha256:42d7a6e818214336cf7af9a3aae5c6923f94f09fa07ac5aab98268ba2a98a6d5 \
    --hash=sha256:4441d655a53185ef1b01b1d42ad9b3a96b905110a9219043e3fdaec855ba3b6e \
    --hash=sha256:47beedf07a706140b50786457e082497ee6b5970c41e49bcd1572ee3f4c73f80 \
    --hash=sha256:48c83103f82fce36191a9e3a8a80731d4340e2da544eae8c5aaaf6a45280e7d0 \
    --hash=sha256:4b79ea31cf277c72d2307c6cb8bd32a2c151959e80a2f24fa85df620c5f2860c \
    --hash=sha256:4c792e6cce24d08f92199d907785c9e64f74c357deeed3dbaf7d699ed5930b64 \
    --hash=sha256:4d2636a5b61c69e32db0e74b57073dd4a66f1ad195e9398c5f01bba41090deea \
    --hash=sha256:4fb2db1f649b6464711846b5bb9c1611bd906ce939d9460cbd1fa419552cd6c3 \
    --hash=sha256:506623128d7a55b726a5a46e4c9a8eae4c9dd0f04ff60b041fe7df85b9d034fe \
    --hash=sha256:51adfc30f467077293a6695d8149bcef501c0728386f3a491054f835dadb60b2 \
    --hash=sha256:52c31d123f5adf14dec694c2a4036bf42c523df7cefc641d31cd05653de56e49 \
    --hash=sha256:5830f94a7190a33e55d06d89242ea951ee2009c3a27fc31538f3ac9386b27edd \
    --hash=sha256:5cec3e7fbc911ff4fcf43b24aaf1b96906381ad36030f42897def3ff4b78729e \
    --hash=sha256:5da7f7f1ecf866186f195f7ecc374c915e1838496b86f2f3b41da27c798a25c3 \
    --hash=sha256:5ec906bb21b35e66cfdcc2ea0133f249f52b7d89e3e45ec8d2bd2d84a0255d7d \
    --hash=sha256:5f772007dfba8941873dbd276b6a6845428cc740888b5c6c37bf483b1ea34b42 \
    --hash=sha256:648adde345cfd13335342e23cfe94871c7f7f55a43fb254f3b95acb071072968 \
    --hash=sha256:6531540aa63e6864cb0615a3a5da70ae03191334507852a5385320bb7916df3f \
    --hash=sha256:6597a1f7413189b4bc58437babcdf39b79da416e5c477ae98323a88ecc108188 \
    --hash=sha256:6686d29eaafddeeab9e48af92103dc0d26161035faa4be083b8b488f1ab47219 \
    --hash=sha256:679eef0123861ca381dd8fd9bdc1920e87636ac55eae6cff875c53dcb05fbcf8 \
    --hash=sha256:6afc32a7a1a40b071070419537df3559d26907086556769683fa97b7b6e90fd5 \
    --hash=sha256:6b061ea7ca94966af7cd7a87cb189ff15972c103244611a2b1e8408c04f1dbe6 \
    --hash=sha256:6cf4c002268da5c11cae9083aec71ac943bce9d95e0f83c8bf9a95a3ce421fbb \
    --hash=sha256:6e6558efbb256b532c9f06a21ba42bcac729718e365c505819f181f25e5c0eca \
    --hash=sha256:6fd8cac4907fec8302726d49e6969acfffaf720bc39b1cee23f473b81f4dce01 \
    --hash=sha256:70293c25d79d1f084fdd665894481547575e429d2a75e8d72caec2f6b6b07af8 \
    --hash=sha256:71f76bb8e59be847330b8a8d3753f85397677e128f9f9692c215f8cf721cefc7 \
    --hash=sha256:725be1aff55f1c873a79cea0f612df9dff21a9d2c2e05783665b824b8aa7c24e \
    --hash=sha256:72d0a731eccf482d5661c6711abfcd5921f3dbfbbb0789061e1918ef4bc89c70 \
    --hash=sha256:7390e060f830b3d132f484b21ac2783a2d227b682ef62bb8146e1c1b4ca0e45a \
    --hash=sha256:73b00645316121105274fd266ed54a20e6514650126d399cdea39876ab1e7b04 \
    --hash=sha256:74e46409666c358b93fce0d8c6f4cb107d8dd7cba1302a38d49adf6fa8193c7e \
    --hash=sha256:75b32cf33ea40f945f226f97bc1d43151e1a5adff21f420b5e63c468b1a28114 \
    --hash=sha256:769e4f7b090e10cae4c082e3e39b9458ec2444505df84953c16c0468b16539c4 \
    --hash=sha256:7849a096d6fdba3f2bdf849eb89f2d233a24400c92faa3efb25fa8dc615b706c \
    --hash=sha256:799c5a23126c9589cb10b6c6b54f9087246940dad20cd74bf3f06fc9ae3bbab5 \
    --hash=sha256:7a7e9321822ca59ba56fa8744c3e3f01ef74d547aafe0d383d000d7a4d11eb79 \
    --hash=sha256:7b23db4b469d9e051ac74d96db9bf61e27c9054de64f8263fefa32bf72867ba1 \
    --hash=sha256:7b4ee34acefa9ba1333f02b817982f1e4127f6f9b975017a707c4e738d7f9fb9 \
    --hash=sha256:829bcaa90be8737c132d9515d6a466e8528e3b3d050d3f3466f36ea94d3beb48 \
    --hash=sha256:8588edf317fbe4f16a949bc5a6ccdd22b6e6fd5b4745d128bc40bccf31024ce5 \
    --hash=sha256:868744c68e9342768888c7326604da2228c19bb6946aa46b5f9e1ac32ea8d40b \
    --hash=sha256:88ba8a439b2bad97bb69c38db5bf0ec16a061ee834cf0f244089186ee803e899 \
    --hash=sha256:8b45d40f07081b377f0b837ddbfba4a9ab4a89a7b569d3c095436564e767a27b \
    --hash=sha256:8c00c5c49f80a588a2c4f99d519d2abed4ce26cdca11273041bc8b7e60af60de \
    --hash=sha256:8c51ac7b31578a7275650f580aac985940985b6d2e57247ac6d5e07f2c936cd6 \
    --hash=sha256:8d148b4b295224d3a19e7bd9f02ebe7344de254b3b2c4d0628ce42ade0bca119 \
    --hash=sha256:8f32a6cb0b101170abc2d8053af1473a2a29ef2a06d7130994ee8455a50f5dbf \
    --hash=sha256:8fd30d217a4275107667fe1d4f601e2d50c797d0727148cfbb384536d65f04d3 \
    --hash=sha256:927d602fb8fb595a69e6b1ae998a6ec19851d0fb9391759456e6425090996647 \
    --hash=sha256:94622cf24e80d03054ceb69a06a86c950e12fe993ed06b933f7895232cacbc3e \
    --hash=sha256:954d43574f72be244b65f0fa61e2f814214b024f2ec849f487aa2f553f7c6e71 \
    --hash=sha256:98f16db5e79f2605194c0f899d0532005bb12269e698bf96f62a5635bcf33010 \
    --hash=sha256:9a4e95d56994a45ac76541853796720436ffe462957d0b1b89e87ff3d3b1627e \
    --hash=sha256:9ae1429ee9e52b139167ed0169757806a27ed7307e942e8c62037a9184e9843b \
    --hash=sha256:9e282f35ece8895b9fa5af406fc6a4cb42f01e1009525cf46641de584781c83b \
    --hash=sha256:9ff89e36451a19775e7556d95ebfa4a0b24b84cc87565d6b5d0ec8ea82bf3f2c \
    --hash=sha256:a0457561e8a87a6a3b509e21c35084d7d207ced262139de3f738e9676a476bbd \
    --hash=sha256:a50bd9b44dd9b7b845802030b4d88610c01c7f95571b4cbd3a1aeec17a34c9fd \
    --hash=sha256:a703f23ca15a51251fc94f1774683f5aa511588a7ad6bbb83960cdb2a4dcd978 \
    --hash=sha256:a920e99155d75d1b1c08172da8aaa7200e7b30871fb628d1631d7891a333e30e \
    --hash=sha256:a9b0026538719f7a532998d84640ab2e91ca1a051ce4b8d924fdcb607307e921 \
    --hash=sha256:ab9e4bd60796866c578e3afa0a17c98636887827a39c2e238a61989c18fd8e7b \
    --hash=sha256:accb5e9492b9bc9c9aeec5b72ea8f2ddcbefc6143d1c626fba960ecbdc89807e \
    --hash=sha256:ad2e9e152bec6c4f7e4cdb4adcea6b708400090eec04bfe5ee5b30d368ffd721 \
    --hash=sha256:adc30e5d064c9e33049e825408fa4e952f4e8a0cf4c329dc2ded72e1bb5bae08 \
    --hash=sha256:b529ad6c81ad21db2f4e3d6e33db78ce3b9f272066b438b5d673361f9282898d \
    --hash=sha256:b6c7f91520c29420639925fd1cecceac9ca07366b50c09ea24eac1cd116b4866 \
    --hash=sha256:b7ea61af293a153f2d67430038cf0efc10140caa623f2bdf5a9f5a457ff20f57 \
    --hash=sha256:b8451f31ae24620cc9372acd2728d87922f2bb0cae3fa57aed68b152844cdf08 \
    --hash=sha256:bbb6bed49f083e2ec8ae0bb21c00c7c5171ab8e08a8b008c61a43fc6c944fdac \
    --hash=sha256:bc581579885728bb54ef15000295c20e6a64a200b1b73d5cfca71879a3eb3e1f \
    --hash=sha256:bcad49104711f88b2b7c3ba166de172857d837248205e541b044a552558fecc3 \
    --hash=sha256:bfc86dff091104eec770c29ea1831dbe191968a70aa2d8ae8eda3240d863970a \
    --hash=sha256:c00f0c45851a2c61efffd03dde8fb4d594026b5cc18196c94e15460f1225f2ed \
    --hash=sha256:c0cc2cb47face4dae64bd70a9268dbebddb3e48c1b48cf6d7b6ac1471609fd88 \
    --hash=sha256:c2db7b9e2d726f7e051bedb67abcf460b84b11437b2f9fdacda7e6931dace85b \
    --hash=sha256:c44776f82b04e623eb9e1b81fcd17ac6e9808ae1ba5cdf8edce1f7c869a95a9b \
    --hash=sha256:c564d1e6531611bf87078c28780456ecc75459dcca189629fff2fe7c020d8e67 \
    --hash=sha256:c568e72f5425a74616daeb824afe28da460cbeea036432f41c6af5380b83300d \
    --hash=sha256:c5e970d3996c597186c9dbb6e77a8048737a834ac03cb13186a54999e0e1c31e \
    --hash=sha256:c634053459278cf31fb404ddb5ecd38124e4609e8b609166da621edc2d5796db \
    --hash=sha256:c63c0d7832956d5f3bb77888b93c854569d13f806289ff75c43926d25c6e5fd2 \
    --hash=sha256:c6bd2c9781915592b209160d0f017d4c7c82ad53075e6b0c24d2a89299e7f9e9 \
    --hash=sha256:c74954409ea5789f7a60daa5f94580c00ad0b60b20751c47b35c4784877b5057 \
    --hash=sha256:c7a56140fcbf4662cb263754a754c651a16fe2196cae1fd232d18f89acd30c83 \
    --hash=sha256:c7b996c02de5e032cb63dc65482b73693b7ecaa586654126be2749ddea239c40 \
    --hash=sha256:c7f66a53e9b7ec831abb15e3d9b6cee8f52d6a24cd0a374786bf46c3ec218bc6 \
    --hash=sha256:c8052c3058c402d53602583da5ddcf1a15a63ab1efe0222f47c7be59944e6463 \
    --hash=sha256:c9f8fdb7bbefc4907c2bb3593f810f2b67a2d5329e1d38724a1aa3d763cf63eb \
    --hash=sha256:cbdf4b42f4514422051889424fd03bc269be8c5d751bf39ec29ad761590bd10d \
    --hash=sha256:cc0cd4065a65ac98f3e2742ee9f314da9d224db49b07dc17d3a20cef0d79658d \
    --hash=sha256:cebad8f4796248b91fc2168515e507e5cb6b663a32befd09f3b1e7920acdcb1a \
    --hash=sha256:cf99debb17227a50620aee16647bb33a0387f5fa5418d628666c0f05745e0d2a \
    --hash=sha256:cfbbba4597f19ad717f79fd3f2a67ae7efae647bd6a61e14554e1b5ad242a5bf \
    --hash=sha256:d0acd8191c0e5a61d1c27bfa33b6ec8431982299f5d71c02129aa4f16f182ad0 \
    --hash=sha256:d0b6a9bd86f865ebc9d847a1eb0a655a0e2b447cbcde743dda97c4298415cc0b \
    --hash=sha256:d0f943b53bb1d7389d72a5380078670e5fcc34a1328142148b72d20fd82031c7 \
    --hash=sha256:d48795c7d64ca1c42e3d61fcc6478cb15a19b6ad3f9c882bc8d8dee49d4a420f \
    --hash=sha256:d8255971f6789cf0cb365e3e22b9b166eba978548a26241eaa5b7af0440d885a \
    --hash=sha256:ddab54dc0ec46ed09ef9ac131252cb5740ed21fbe6fc145f3c6fed0b575a8f15 \
    --hash=sha256:dde9cd67f18803949ebf96de8aba12b8ec5ee3115e34c75a2db85a3b0a6c20d5 \
    --hash=sha256:de29795f23833cdfb68ba45c8a5cc0ec49778ea5deb670188f4465bba5930d25 \
    --hash=sha256:e0feb03a338f8f5e819ae23a73aabb7b46fd3b73f15f7df782dd12d99e2b02ad \
    --hash=sha256:e30550965c78223439815dbdf40c93eb8931dfbf12427110dcfcaeebef76feb6 \
    --hash=sha256:e3e80cad85ba68c07c1e8d4ccc9cf51e63bf6a73d6bf631640be947bd72b6b63 \
    --hash=sha256:e4beaef2f4796558e738e15ca0b8802e35f419a9fa374a978e41706f43c48b26 \
    --hash=sha256:e6d2a185ec4ff0478089305abd833da3a9fda8803eb77325b89ebeae5585a3b7 \
    --hash=sha256:ed7fe197b8bb66eef4f62c052e33752d456d2fdda74805469d4bd954950ab339 \
    --hash=sha256:ee48728a07566c32e097d267f4d4d01b85123c9ae748a42da02185b908cbedc4 \
    --hash=sha256:ee6c4e0085bff5f6621bf9c53452584dcb91ebd993ce841e1f4061ac12b6b556 \
    --hash=sha256:ef03fb4b3685df0ed9dc6a074a090f030345cad2c23c61818da3e08e693a9caa \
    --hash=sha256:f01a680d4b66fd15cc7513fae55c673cc8cc340d41340305b7f9a782abdbefed \
    --hash=sha256:f0494d3d97502e270282cc6a1f8648cd7335b4fe8d5c452006e5b7f9d62b8892 \
    --hash=sha256:f24bed98595b9d854da8d6debaf82754abf3e8fe63ec90505ef560566814df7e \
    --hash=sha256:f42671900e0b602d05a074c52fd3d757c2f8e5c4f73f771794dae1aa4aea5f0e \
    --hash=sha256:f5b1d315a615cec81a79e2ce3a94221dc5c23e7fd4012897085d3b5e5a5638d0 \
    --hash=sha256:f5f06f59e19aa0770aaf651ce91c196fa620b35aed49a7e6c36e7335f3f83db7 \
    --hash=sha256:fcac44d917672ad6257ad64b80b5168306f168a78cab5c0612e4c699caed18cf
    # via uvicorn
````

## File: docker/docker-compose.yml
````yaml
include:
  - path: ./compose.investigation.yml
    project_directory: .
````

## File: docker/Dockerfile.backend
````
FROM python:3.11-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/*
COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/main.py ./backend/main.py
COPY backend/investigation ./backend/investigation
COPY scripts/manage_users.py ./scripts/manage_users.py
RUN useradd --create-home tracex
USER tracex
EXPOSE 8000
CMD ["uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", "8000"]
````

## File: new-ui/src/WorkflowPanels.tsx
````typescript
import {useEffect, useState} from 'react';

type Api = (path: string, body?: unknown) => Promise<any>;
type Props = {api: Api; onError: (s: string) => void};
const chains = ['ETH', 'POLYGON', 'BSC', 'TRON'];
const trimmed = (f: FormData, key: string) => String(f.get(key) || '').trim();
const stamp = (v: FormDataEntryValue | null) => Math.floor(new Date(String(v)).getTime() / 1000);

export function ComplaintIntake({
  api,
  onError,
  onCreated,
}: {
  api: Api;
  onError: (s: string) => void;
  onCreated: (id: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState<any>(null);
  const [saved, setSaved] = useState<any[]>([]);
  const [hasTransaction, setHasTransaction] = useState(false);
  const [assetMode, setAssetMode] = useState('any');

  return (
    <section>
      <h2>Start from a complaint</h2>
      <p>Find transfers involving the reported wallet, then confirm the correct payment. No event index needed.</p>
      <div className="btn-row">
        <button
          className={!hasTransaction ? 'primary' : ''}
          disabled={busy}
          aria-pressed={!hasTransaction}
          onClick={() => {
            setHasTransaction(false);
            setSearch(null);
          }}
        >
          Wallet address
        </button>
        <button
          className={hasTransaction ? 'primary' : ''}
          disabled={busy}
          aria-pressed={hasTransaction}
          onClick={() => {
            setHasTransaction(true);
            setSearch(null);
          }}
        >
          Transaction hash
        </button>
      </div>

      {hasTransaction ? (
        <form
          onSubmit={async e => {
            e.preventDefault();
            setBusy(true);
            setSearch(null);
            const f = new FormData(e.currentTarget);
            try {
              setSearch(
                await api('/complaints/from-transaction', {
                  reference: trimmed(f, 'reference'),
                  chain: f.get('chain'),
                  tx_hash: trimmed(f, 'tx'),
                }),
              );
            } catch (e: any) {
              onError(e.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <p className="muted">
            Paste the transaction hash. TraceX reads the recorded transfers, amounts, token contracts, and time for you.
          </p>
          <label>
            Complaint reference
            <input name="reference" required maxLength={160} />
          </label>
          <label>
            Blockchain
            <select name="chain">
              {chains.map(c => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            Transaction hash
            <input name="tx" required />
          </label>
          <div className="btn-row">
            <button className="primary" disabled={busy}>
              {busy ? 'Reading transaction evidence…' : 'Find transfers in this transaction'}
            </button>
          </div>
        </form>
      ) : (
        <form
          onSubmit={async e => {
            e.preventDefault();
            setBusy(true);
            setSearch(null);
            const f = new FormData(e.currentTarget);
            try {
              setSearch(
                await api('/complaints', {
                  reference: trimmed(f, 'reference'),
                  wallet: trimmed(f, 'wallet'),
                  chain: f.get('chain'),
                  incident_timestamp: stamp(f.get('time')),
                  window_hours: Number(f.get('window')),
                  asset: assetMode === 'contract' ? trimmed(f, 'asset') : assetMode,
                  amount: trimmed(f, 'amount') || null,
                  tx_hash: trimmed(f, 'tx') || null,
                  direction: f.get('direction'),
                }),
              );
            } catch (e: any) {
              onError(e.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Complaint reference
            <input name="reference" maxLength={160} required />
          </label>
          <label>
            Blockchain
            <select name="chain">
              {chains.map(c => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            Reported wallet address
            <input name="wallet" required />
          </label>
          <label>
            Approximate incident time (local)
            <input name="time" type="datetime-local" required />
          </label>
          <label>
            Search hours before and after
            <input name="window" type="number" min={1} max={168} defaultValue={24} required />
          </label>
          <label>
            Asset information
            <select value={assetMode} onChange={e => setAssetMode(e.target.value)}>
              <option value="any">Discover supported assets from transfers</option>
              <option value="native">Native coin only (ETH / BNB / POL / TRX)</option>
              <option value="contract">I know the token contract</option>
            </select>
          </label>
          {assetMode === 'contract' && (
            <label>
              Token contract
              <input name="asset" required />
            </label>
          )}
          <small>
            Discovery examines supported native and token transfers within provider limits. Candidates are ordered by amount agreement and closeness to the reported time; this is not a fraud score.
          </small>
          <label>
            Reported amount (optional)
            <input name="amount" inputMode="decimal" pattern="[0-9]+(\.[0-9]+)?" />
          </label>
          <label>
            Transaction reference (optional)
            <input name="tx" />
          </label>
          <label>
            Wallet&apos;s role
            <select name="direction">
              <option value="received">Received the reported payment</option>
              <option value="sent">Sent the reported payment</option>
              <option value="either">Either direction</option>
            </select>
          </label>
          <div className="btn-row">
            <button className="primary" disabled={busy}>
              {busy ? 'Looking up preserved transfer records…' : 'Find candidate transfers'}
            </button>
          </div>
        </form>
      )}

      <div className="btn-row">
        <button
          onClick={async () => {
            try {
              setSaved(await api('/complaints'));
            } catch (e: any) {
              onError(e.message);
            }
          }}
        >
          Load saved complaint searches
        </button>
        {saved.map(c => (
          <button key={c.id} onClick={() => setSearch(c)}>
            {c.payload.reference} · {c.status}
          </button>
        ))}
      </div>

      {search && (
        <section>
          <h3>Choose the incident transfer</h3>
          <p>
            {search.status} · {search.candidates.length} candidates. Amount mismatches remain visible for review.
          </p>
          {search.limitations.map((x: string) => (
            <p className="warning" key={x}>
              {x}
            </p>
          ))}
          {search.candidates.map((c: any) => (
            <article key={c.id}>
              <strong>
                {c.amount} · {c.asset}
              </strong>
              <p>{new Date(c.timestamp * 1000).toLocaleString()}</p>
              {c.seconds_from_reported_time !== undefined && (
                <small>{c.seconds_from_reported_time} seconds from reported time</small>
              )}
              <p className="address">
                {c.from} → {c.to}
              </p>
              <small>
                Reported amount: {c.reported_amount_matches === null ? 'not specified' : c.reported_amount_matches ? 'exact match' : 'different'}
              </small>
              <div className="btn-row">
                <button
                  className="primary"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      const result = await api(`/complaints/${search.id}/confirm`, {
                        candidate_id: c.id,
                        max_hops: 5,
                        max_nodes: 100,
                      });
                      onCreated(result.id);
                    } catch (e: any) {
                      onError(e.message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Confirm this transfer and trace
                </button>
              </div>
            </article>
          ))}
        </section>
      )}
    </section>
  );
}

export function RegistryPanel({api, onError, role}: Props & {role: string}) {
  const [rows, setRows] = useState<any[]>([]);
  const [history, setHistory] = useState<any>(null);
  const [editing, setEditing] = useState<any>(null);
  const [preview, setPreview] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  async function refresh() {
    setRows(await api('/registry'));
  }

  return (
    <details className="registry-panel">
      <summary>Reviewed VASP / address registry</summary>
      <p className="muted">
        Only sourced, human-reviewed attribution is used. Historical versions remain available; registry inclusion does not identify customers.
      </p>
      <div className="btn-row">
        <button onClick={() => refresh().catch(e => onError(e.message))}>Load registry</button>
        {role === 'ADMIN' && <button onClick={() => setEditing({})}>Add reviewed address</button>}
      </div>

      {rows.map(r => (
        <article key={r.id}>
          <strong>
            {r.name} · {r.chain} · {r.eligibility || r.details.status || 'legacy'}
          </strong>
          <p className="address">{r.address}</p>
          <p>
            <a href={r.source} target="_blank" rel="noreferrer">
              Attribution source
            </a>
          </p>
          <p>
            Verified: {r.verified_at} · review due: {r.details.review_due_at || 'not set'} · contact: {r.contact_review_status} · {r.details.jurisdiction}
          </p>
          <div className="btn-row">
            <button
              onClick={async () => {
                try {
                  setHistory(await api('/registry/history?label_id=' + encodeURIComponent(r.id)));
                } catch (e: any) {
                  onError(e.message);
                }
              }}
            >
              Version history
            </button>
            {role === 'ADMIN' && <button onClick={() => setEditing({...r, ...r.details})}>Edit / revoke</button>}
          </div>
        </article>
      ))}

      {role === 'ADMIN' && editing && (
        <form
          key={editing.id || 'new'}
          onSubmit={async e => {
            e.preventDefault();
            setBusy(true);
            try {
              await api('/labels', Object.fromEntries(new FormData(e.currentTarget)));
              setEditing(null);
              await refresh();
            } catch (e: any) {
              onError(e.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Chain
            <select name="chain" defaultValue={editing.chain || 'ETH'}>
              {chains.map(c => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            Kind
            <select name="kind" defaultValue={editing.kind || 'EXCHANGE'}>
              <option>EXCHANGE</option>
              <option>BRIDGE</option>
              <option>MIXER</option>
            </select>
          </label>
          {['address', 'name', 'source', 'jurisdiction', 'compliance_contact', 'contact_source'].map(n => (
            <label key={n}>
              {n.replaceAll('_', ' ')}
              <input name={n} defaultValue={editing[n] || ''} required type={n.includes('source') ? 'url' : 'text'} />
            </label>
          ))}
          {['verified_at', 'contact_verified_at', 'review_due_at'].map(n => (
            <label key={n}>
              {n.replaceAll('_', ' ')}
              <input name={n} type="date" defaultValue={editing[n] || ''} required />
            </label>
          ))}
          <label>
            Confidence basis
            <textarea name="confidence_basis" defaultValue={editing.confidence_basis || ''} minLength={10} required />
          </label>
          <label>
            Supporting evidence / source excerpt and acquisition details
            <textarea name="supporting_evidence" minLength={20} defaultValue={editing.supporting_evidence || ''} required />
          </label>
          <label>
            Registry status
            <select name="status" defaultValue={editing.status || 'active'}>
              <option value="active">Active — reviewed</option>
              <option value="revoked">Revoked — exclude from new traces</option>
            </select>
          </label>
          <div className="btn-row">
            <button className="primary" disabled={busy}>
              Save reviewed version
            </button>
            <button type="button" onClick={() => setEditing(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {role === 'ADMIN' && (
        <details>
          <summary>Import reviewed attribution records</summary>
          <p className="muted">
            Upload a JSON array using the same fields as the editor. A preview changes no labels. Review every source and contact before approving; TraceX does not authenticate uploaded claims.
          </p>
          <form
            onSubmit={async e => {
              e.preventDefault();
              setBusy(true);
              setPreview(null);
              try {
                const f = new FormData(e.currentTarget);
                const file = f.get('file') as File;
                if (file.size > 2_000_000) throw new Error('Import exceeds 2 MB');
                const records = JSON.parse(await file.text());
                setPreview(await api('/registry/imports', {records, source_description: f.get('source')}));
              } catch (e: any) {
                onError(e.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              JSON records
              <input name="file" type="file" accept="application/json" required />
            </label>
            <label>
              Source and acquisition details
              <textarea name="source" minLength={20} required />
            </label>
            <div className="btn-row">
              <button disabled={busy}>Preview import</button>
            </div>
          </form>
          {preview && (
            <article>
              <p>{preview.warning}</p>
              <p>
                {preview.records.length} records; {preview.updates_existing.length} existing addresses will receive a new reviewed version.
              </p>
              <details>
                <summary>Inspect every proposed record</summary>
                <pre>{JSON.stringify(preview.records, null, 2)}</pre>
              </details>
              <form
                onSubmit={async e => {
                  e.preventDefault();
                  setBusy(true);
                  try {
                    const f = new FormData(e.currentTarget);
                    await api(`/registry/imports/${preview.id}/approve`, {review_note: f.get('note')});
                    setPreview(null);
                    await refresh();
                  } catch (e: any) {
                    onError(e.message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <label>
                  Review findings and verification performed
                  <textarea name="note" minLength={20} required />
                </label>
                <div className="btn-row">
                  <button className="primary" disabled={busy}>
                    Approve reviewed import
                  </button>
                </div>
              </form>
            </article>
          )}
        </details>
      )}
      {history && <pre>{JSON.stringify(history, null, 2)}</pre>}
    </details>
  );
}

export function CaseWorkflow({
  api,
  onError,
  caseId,
  status,
  mode,
  role,
  onCreated,
}: Props & {caseId: string; status: string; mode: string; role: string; onCreated: (id: string) => void}) {
  const [protocols, setProtocols] = useState<any>(null);
  const [discovery, setDiscovery] = useState<any>(null);
  const [workflow, setWorkflow] = useState<any>(null);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [purgePreview, setPurgePreview] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    async function load() {
      try {
        const [w, a] = await Promise.all([api(`/cases/${caseId}/workflow`), api(`/cases/${caseId}/alerts`)]);
        if (alive) {
          setWorkflow(w);
          setAlerts(a);
        }
      } catch (e: any) {
        if (alive) onError(e.message);
      }
    }
    load();
    const timer = setInterval(load, 10000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [caseId]);

  useEffect(() => {
    let alive = true;
    setDiscovery(null);
    if (['partial', 'completed'].includes(status)) {
      api(`/cases/${caseId}/discovery`)
        .then(d => {
          if (alive) setDiscovery(d);
        })
        .catch(e => {
          if (alive) onError(e.message);
        });
    }
    return () => {
      alive = false;
    };
  }, [caseId, status]);

  useEffect(() => {
    let alive = true;
    setProtocols(null);
    if (mode === 'INVESTIGATION' && ['partial', 'completed'].includes(status)) {
      api(`/cases/${caseId}/protocol-candidates`)
        .then(value => {
          if (alive) setProtocols(value);
        })
        .catch(e => {
          if (alive) onError(e.message);
        });
    }
    return () => {
      alive = false;
    };
  }, [caseId, status, mode]);

  async function act(path: string, payload: unknown) {
    setBusy(true);
    try {
      const value = await api(`/cases/${caseId}` + path, payload);
      setWorkflow(await api(`/cases/${caseId}/workflow`));
      return value;
    } catch (e: any) {
      onError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="case-workflow">
      <h3>VASP discovery and next steps</h3>
      {discovery ? (
        <>
          <p>{discovery.definition}</p>
          <p className="warning">{discovery.warning}</p>
          {discovery.endpoints.length === 0 && <p>No reviewed VASP endpoint established in this scope.</p>}
          {discovery.endpoints.map((x: any) => (
            <article key={x.id}>
              <strong>
                {x.name} · {x.amount} {x.asset}
              </strong>
              <p>
                Nearest reached path: {x.minimum_hops} downstream steps. Attribution version: {x.details.version_id || 'legacy snapshot'}.
              </p>
              {x.paths.map((p: any, i: number) => (
                <p className="address" key={i}>
                  {p.addresses.join(' → ')}
                  <br />
                  {p.amount} · evidence: {p.evidence_ids.join(', ')}
                </p>
              ))}
            </article>
          ))}
          <ul>
            {discovery.recommendations.map((r: any, i: number) => (
              <li key={i}>{r.text}</li>
            ))}
          </ul>
          <div className="btn-row">
            <a target="_blank" rel="noreferrer" href={(import.meta.env.VITE_API_URL || '') + `/api/v1/cases/${caseId}/report`}>
              Open printable investigation report
            </a>
            <a target="_blank" rel="noreferrer" href={(import.meta.env.VITE_API_URL || '') + `/api/v1/cases/${caseId}/report.pdf`}>
              Download static PDF report (pending legal review)
            </a>
          </div>
        </>
      ) : (
        <p className="muted">Discovery results appear when tracing finishes.</p>
      )}

      {mode === 'INVESTIGATION' && (
        <>
          <h3>Monitor this incident</h3>
          <p>
            Confirmed-data polling preserves each follow-up as a separate case. Notifications appear here; no external messages are sent. Existing hop/page limits still apply.
          </p>
          <p className="muted">{workflow?.watch?.enabled ? 'Monitoring enabled' : 'Monitoring paused / not enabled'}</p>
          <form
            onSubmit={async e => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              await act('/watch', {enabled: true, interval: Number(f.get('interval'))});
            }}
          >
            <label>
              Check interval (seconds)
              <input name="interval" type="number" min={60} max={86400} defaultValue={300} />
            </label>
            <div className="btn-row">
              <button disabled={busy || !discovery}>Enable monitoring</button>
              <button
                type="button"
                disabled={busy || !workflow?.watch}
                onClick={() => act('/watch', {enabled: false, interval: workflow?.watch?.interval || 300})}
              >
                Pause monitoring
              </button>
              {workflow?.watch?.last_case_id && (
                <button type="button" onClick={() => onCreated(workflow.watch.last_case_id)}>
                  Open latest monitoring run
                </button>
              )}
            </div>
          </form>

          {alerts.map(a => (
            <article key={a.id}>
              <strong>{a.kind.replaceAll('_', ' ')}</strong>
              <p>{new Date(a.created * 1000).toLocaleString()}</p>
              <pre>{JSON.stringify(a.payload, null, 2)}</pre>
              {a.acknowledged_by ? (
                <small>Acknowledged by {a.acknowledged_by}</small>
              ) : (
                <button
                  onClick={async () => {
                    await act(`/alerts/${a.id}/acknowledge`, {});
                    setAlerts(await api(`/cases/${caseId}/alerts`));
                  }}
                >
                  Acknowledge
                </button>
              )}
            </article>
          ))}

          {protocols && (
            <section>
              <h3>Detected supported protocol continuations</h3>
              <p>{protocols.scope}</p>
              {protocols.candidates.length === 0 && (
                <p>No supported crossing established from the available evidence and protocol registry.</p>
              )}
              {protocols.candidates.map((p: any, i: number) => (
                <article key={i}>
                  <strong>{p.proof.protocol}</strong>
                  <p>Output asset: {p.proof.asset}</p>
                  <p>Attributed output cap (base units): {p.proof.root_attributed_raw}</p>
                  <p>{p.proof.method}</p>
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={async () => {
                      const next = await act(
                        p.kind === 'swap' ? '/continue-swap' : '/continue-bridge',
                        p.kind === 'swap'
                          ? {event_id: p.event_id}
                          : {
                              destination_case_id: p.destination_case_id,
                              source_evidence_id: p.source_evidence_id,
                              destination_evidence_id: p.destination_evidence_id,
                            },
                      );
                      if (next) onCreated(next.id);
                    }}
                  >
                    Continue with verified protocol evidence
                  </button>
                </article>
              ))}
              {protocols.unresolved.map((p: any, i: number) => (
                <p className="warning" key={i}>
                  {p.reason} · {p.event_id}
                </p>
              ))}
              {protocols.limitations.map((p: string) => (
                <p key={p}>{p}</p>
              ))}
              <p className="muted">{protocols.warning}</p>
            </section>
          )}

          <details>
            <summary>Advanced protocol proof references (continue case)</summary>
            <p className="muted">
              Requires preserved evidence and an operator-reviewed protocol registry. Ambiguous or unsupported movements are rejected. Continuations retain separate asset accounting.
            </p>
            <form
              onSubmit={async e => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                const value = await act('/continue-swap', {event_id: f.get('event_id')});
                if (value) onCreated(value.id);
              }}
            >
              <label>
                Input transfer event ID from evidence ledger
                <input name="event_id" required />
              </label>
              <div className="btn-row">
                <button disabled={busy}>Verify direct v2 swap and continue</button>
              </div>
            </form>
            <form
              onSubmit={async e => {
                e.preventDefault();
                const value = await act('/continue-bridge', Object.fromEntries(new FormData(e.currentTarget)));
                if (value) onCreated(value.id);
              }}
            >
              {['destination_case_id', 'source_evidence_id', 'destination_evidence_id'].map(n => (
                <label key={n}>
                  {n.replaceAll('_', ' ')}
                  <input name={n} required />
                </label>
              ))}
              <div className="btn-row">
                <button disabled={busy}>Verify CCTP v1 burn/mint and continue</button>
              </div>
            </form>
          </details>
        </>
      )}

      {['ADMIN', 'SUPERVISOR'].includes(role) && (
        <details>
          <summary>Supervisor review and assignment</summary>
          <form
            onSubmit={async e => {
              e.preventDefault();
              await act('/assign', Object.fromEntries(new FormData(e.currentTarget)));
            }}
          >
            <label>
              Assign to provisioned username
              <input name="username" required />
            </label>
            <label>
              Reason
              <textarea name="reason" minLength={10} required />
            </label>
            <div className="btn-row">
              <button disabled={busy}>Assign case</button>
            </div>
          </form>
          <form
            onSubmit={async e => {
              e.preventDefault();
              await act('/review', Object.fromEntries(new FormData(e.currentTarget)));
            }}
          >
            <label>
              Decision
              <select name="decision">
                <option value="approved_for_followup">Approved for follow-up</option>
                <option value="changes_requested">Changes requested</option>
                <option value="inconclusive">Inconclusive</option>
              </select>
            </label>
            <label>
              Review note
              <textarea name="note" minLength={10} required />
            </label>
            <div className="btn-row">
              <button disabled={busy || !discovery}>Record review of this result</button>
            </div>
          </form>
          {workflow?.reviews.map((r: any, i: number) => (
            <p key={i}>
              {r.actor}: {r.decision} — {r.note}
            </p>
          ))}
        </details>
      )}

      {role === 'ADMIN' && (
        <details>
          <summary>Admin retention and purge controls</summary>
          <p className="muted">
            Cases are held by default. Release retention hold before previewing or purging a completed case.
          </p>
          <form
            onSubmit={async e => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              await act('/retention', {hold: f.get('hold') === 'true', reason: f.get('reason')});
            }}
          >
            <label>
              Retention hold
              <select name="hold" defaultValue="true">
                <option value="true">Hold — prevent purge</option>
                <option value="false">Release — eligible for purge</option>
              </select>
            </label>
            <label>
              Retention decision reason
              <textarea name="reason" minLength={15} required />
            </label>
            <div className="btn-row">
              <button disabled={busy}>Update retention hold</button>
            </div>
          </form>
          <form
            onSubmit={async e => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const res = await act('/purge', {
                confirm_case_id: f.get('confirm_case_id'),
                reason: f.get('reason'),
                dry_run: f.get('dry_run') === 'true',
              });
              if (res) setPurgePreview(res);
            }}
          >
            <label>
              Confirm case ID ({caseId})
              <input name="confirm_case_id" required />
            </label>
            <label>
              Purge mode
              <select name="dry_run" defaultValue="true">
                <option value="true">Dry run preview (safe)</option>
                <option value="false">Permanent delete</option>
              </select>
            </label>
            <label>
              Purge reason
              <textarea name="reason" minLength={15} required />
            </label>
            <div className="btn-row">
              <button disabled={busy}>Run purge check</button>
            </div>
          </form>
          {purgePreview && <pre>{JSON.stringify(purgePreview, null, 2)}</pre>}
        </details>
      )}
    </section>
  );
}
````

## File: new-ui/.env.example
````
# TraceX Frontend — Environment Variables
# Copy this to .env.local for local dev, or set these in Vercel dashboard

# Render backend URL (no trailing slash)
VITE_API_URL=https://tracex-backend-h8f4.onrender.com
VITE_WS_URL=wss://tracex-backend-h8f4.onrender.com
````

## File: new-ui/index.html
````html
<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>TraceX — Investigation workspace</title>
  <meta name="description" content="Evidence-linked cryptocurrency investigation prototype. Independent validation and legal review pending." />
</head>
<body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body>
</html>
````

## File: new-ui/vite.config.ts
````typescript
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      host: '127.0.0.1',
      port: 3000,
      proxy: {
        '/api': 'http://127.0.0.1:8000',
        '/ws': {target: 'ws://127.0.0.1:8000', ws: true},
      },
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
````

## File: scripts/seed_exchanges.py
````python
"""Retired: labels require authenticated human review and supporting provenance."""
if __name__ == '__main__':
    raise SystemExit('Automatic label seeding is disabled. Use the ADMIN-only POST /api/v1/labels endpoint. Existing legacy data can be quarantined with scripts/quarantine_legacy_labels.py.')
````

## File: .env.example
````
# Private configuration. Never commit your populated .env.
DATABASE_URL=sqlite:///./cryptofraud.db
# Set false ONLY for loopback HTTP development. Keep true behind production TLS.
COOKIE_SECURE=false
# Optional loopback-only development login bypass; never enable for deployment.
TRACEX_DEV_AUTH_BYPASS=false
ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
POSTGRES_PASSWORD=
ETH_RPC_URL=
POLYGON_RPC_URL=
BSC_RPC_URL=
ETHERSCAN_API_KEY=
TRONGRID_API_KEY=
EVM_CONFIRMATIONS=12
# Automatic 180-second work slices before a one-click resource-budget pause.
# Range 1-100. Saved evidence is reused; this does not change tracing depth.
TRACEX_MAX_WORK_SLICES=20
# Operator-reviewed CCTP v1 contract/domain registry; empty means unresolved.
CCTP_V1_TRANSMITTERS={}

# Reviewed direct Uniswap v2 pool registry; empty rejects swap continuation.
V2_POOL_REGISTRY={}
````

## File: backend/investigation/application.py
````python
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
    if admin_user and len(admin_pass) >= 14:
        from backend.investigation.store import User, audit
        from backend.investigation.auth import password_hash
        with Session() as db:
            if not db.get(User, admin_user):
                db.add(User(username=admin_user, password_hash=password_hash(admin_pass), role='ADMIN', disabled=0))
                audit(db, 'system', 'bootstrap', 'user_provisioned', {'username': admin_user, 'role': 'ADMIN'})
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
````

## File: backend/investigation/providers.py
````python
"""Read-only providers. Empty results and unavailable providers never become simulations."""
import os
import time
import base64
import json
from urllib.parse import urlsplit
import requests

TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
CHAINS = {'ETH': ('1', 'ETH'), 'POLYGON': ('137', 'POL'), 'BSC': ('56', 'BNB')}

class Unavailable(RuntimeError):
    pass

class BudgetExhausted(Unavailable):
    """A scheduling boundary, not a terminal investigation failure."""

class RetryableUnavailable(Unavailable):
    """A transient provider failure; the worker schedules a bounded retry."""
    def __init__(self, message, retry_after=None):
        super().__init__(message)
        self.retry_after = retry_after

def retry_delay(value, now=None):
    """RFC 9110 Retry-After: decimal seconds or an HTTP date; invalid values ignored."""
    from email.utils import parsedate_to_datetime
    if not value:return None
    try:
        value=str(value).strip()
        seconds=int(value) if value.isdigit() else parsedate_to_datetime(value).timestamp()-(time.time() if now is None else now)
        return max(0,seconds)
    except (ValueError,TypeError,OverflowError):
        return None

def reusable_response(content):
    data = content.get('response')
    if content.get('status') != 200 or not isinstance(data, dict) or 'error' in data:
        return False
    # Etherscan returns errors/rate limits as HTTP 200 with a string result.
    if data.get('status') == '0' and not isinstance(data.get('result'), list):
        return False
    return True

def query_identity(query):
    # Public TRON paths contain the address being queried. RPC paths may contain
    # secrets and are intentionally absent; chain/provider scope is per run.
    from backend.investigation.store import canonical
    return canonical({k: query.get(k) for k in ('method', 'parameters', 'payload', 'public_path')})

def public_query(method, url, params=None, payload=None):
    source = urlsplit(url)
    query = {'method': method, 'provider': source.hostname,
             'parameters': {k: v for k, v in (params or {}).items() if k.lower() not in ('apikey', 'api_key')},
             'payload': payload}
    if source.hostname == 'api.trongrid.io':
        query['public_path'] = source.path
    return query

class Provider:
    def __init__(self, chain, capture, pages=5, deadline=None):
        self.chain, self.capture, self.pages = chain, capture, pages
        slice_secs = int(os.getenv('TRACEX_SLICE_SECONDS', '20' if os.getenv('VERCEL') else '180'))
        self.deadline = deadline or time.monotonic() + slice_secs
        self.reasons = set()
        self.cache = {}
        self.responses = {}
        self.end_timestamp = None
        self.scan_cursors = {}
        self.coverage_gaps = []

    def restore(self, records):
        """Reuse hash-checked evidence from this run, including across worker slices."""
        from backend.investigation.store import digest
        for record in records:
            if digest(record.content) != record.id:
                raise Unavailable('Preserved provider evidence changed; continuation refused')
            content = record.content
            if 'query' in content and reusable_response(content):
                self.responses.setdefault(query_identity(content['query']), (content['response'], record.id))

    def http(self, method, url, *, params=None, payload=None, headers=None):
        query = public_query(method, url, params, payload)
        identity = query_identity(query)
        if identity in self.responses:
            return self.responses[identity]
        if time.monotonic() >= self.deadline:
            raise BudgetExhausted('Background work slice ended; saved responses will be reused automatically')
        # Configured RPC paths may contain credentials, so never persist the URL path.
        try:
            with requests.request(method, url, params=params, json=payload, headers=headers,
                                  timeout=min(15, max(1, self.deadline-time.monotonic())),
                                  allow_redirects=False, stream=True) as response:
                chunks, size = [], 0
                for chunk in response.iter_content(65536):
                    size += len(chunk)
                    if size > 10_000_000:
                        raise Unavailable('Provider response exceeds the 10 MB response limit')
                    if time.monotonic() >= self.deadline:
                        raise BudgetExhausted('Background work slice ended while receiving a response')
                    chunks.append(chunk)
                raw = b''.join(chunks)
                retry_after=response.headers.get('Retry-After') or response.headers.get('retry-after')
                try:
                    data = json.loads(raw)
                except (ValueError, UnicodeDecodeError):
                    data = None
                evidence = self.capture({'query': query, 'status': response.status_code, 'response': data,
                                         'body_base64': base64.b64encode(raw).decode(),
                                         'body_scope': 'HTTP entity bytes after transport decompression',
                                         'content_type': response.headers.get('content-type'),
                                         'retry_after': str(retry_after)[:128] if retry_after else None,
                                         'retrieved_at': time.time(), 'mode': 'INVESTIGATION'})
                if response.status_code in (429, 502, 503, 504):
                    delay=retry_delay(retry_after)
                    if delay is not None and delay>86400:
                        raise Unavailable('Provider requests a wait longer than one day; administrator should review quota/service availability')
                    raise RetryableUnavailable(f'Provider temporarily unavailable (HTTP {response.status_code}); saved evidence retained',retry_after=delay)
                if response.status_code in (401,403):
                    raise Unavailable(f'Provider access denied (HTTP {response.status_code}); administrator must check credentials, plan quota and origin restrictions')
                if response.status_code != 200 or not isinstance(data, dict):
                    raise Unavailable(f'Provider returned unusable HTTP {response.status_code} response; evidence {evidence}')
                if data.get('status') == '0' and isinstance(data.get('result'), str) and any(
                        text in data['result'].lower() for text in ('rate limit', 'max rate', 'timeout', 'temporarily unavailable')):
                    raise RetryableUnavailable('Historical index temporarily unavailable or rate limited')
                if reusable_response({'status':response.status_code,'response':data}):
                    self.responses[identity] = (data, evidence)
                return data, evidence
        except (requests.RequestException, ValueError):
            if time.monotonic() >= self.deadline:
                raise BudgetExhausted('Background work slice ended during a provider request') from None
            raise RetryableUnavailable('Provider request failed; saved evidence retained') from None

    def event(self, tx, index, sender, recipient, raw, decimals, asset, block, timestamp, order, evidence):
        raw = int(raw)
        if raw < 0 or not 0 <= decimals <= 255:
            raise Unavailable('Invalid provider amount or decimals')
        return {'id': f'{self.chain}:{tx}:{index}', 'chain': self.chain, 'tx_hash': tx,
                'event_index': index, 'from': sender, 'to': recipient, 'raw_amount': str(raw),
                'decimals': decimals, 'asset': asset, 'block': block, 'timestamp': timestamp,
                'order': [block, order, index], 'evidence_id': evidence, 'mode': 'INVESTIGATION',
                'classification': 'observed_transfer'}

class EVMProvider(Provider):
    def rpc(self, method, params):
        key = ('rpc', method, json.dumps(params, sort_keys=True))
        if key in self.cache:
            return self.cache[key]
        endpoint = 'https://recorded.invalid' if getattr(self, 'replay', False) else os.getenv(f'{self.chain}_RPC_URL')
        if not endpoint:
            raise Unavailable(f'{self.chain}_RPC_URL is not configured')
        data, eid = self.http('POST', endpoint, payload={'jsonrpc': '2.0', 'id': 1, 'method': method, 'params': params})
        if isinstance(data.get('error'),dict):
            error=data['error'];code=error.get('code');message=str(error.get('message','')).lower()
            if code==429 or any(s in message for s in ('rate limit','too many requests','compute units per second')):
                raise RetryableUnavailable(f'RPC {method} rate limited; evidence {eid}')
            if code==-32603 or any(s in message for s in ('temporarily unavailable','please try again','internal server error')):
                raise RetryableUnavailable(f'RPC {method} temporarily unavailable; evidence {eid}')
            if code==-32601:
                raise Unavailable(f'RPC {method} is unsupported by this provider; administrator must configure the required capability')
            if any(s in message for s in ('missing trie','historical state','archive')):
                raise Unavailable(f'RPC {method} requires historical/archive access unavailable from this provider')
        if 'error' in data or data.get('result') is None:
            raise Unavailable(f'RPC {method} returned no usable result')
        self.cache[key] = (data['result'], eid)
        return self.cache[key]

    def events(self, tx_hash):
        if tx_hash in self.cache:
            return self.cache[tx_hash]
        chain_id, _ = self.rpc('eth_chainId', [])
        if int(chain_id, 16) != int(CHAINS[self.chain][0]):
            raise Unavailable('Configured RPC chain ID does not match investigation')
        tx, _ = self.rpc('eth_getTransactionByHash', [tx_hash])
        receipt, eid = self.rpc('eth_getTransactionReceipt', [tx_hash])
        if receipt.get('status') != '0x1':
            self.cache[tx_hash] = []
            return []
        if receipt.get('transactionHash', '').lower() != tx_hash.lower():
            raise Unavailable('Provider receipt transaction mismatch')
        block_num = int(receipt['blockNumber'], 16)
        latest, _ = self.rpc('eth_blockNumber', [])
        confirmations = getattr(self, 'confirmations', None)
        if confirmations is None:
            confirmations = int(os.getenv('EVM_CONFIRMATIONS', '12'))
        self.snapshot_block = int(latest, 16) - confirmations
        if int(latest, 16) - block_num < confirmations:
            raise Unavailable('Transaction has insufficient confirmations')
        block, _ = self.rpc('eth_getBlockByHash', [receipt['blockHash'], False])
        timestamp, order = int(block['timestamp'], 16), int(receipt['transactionIndex'], 16)
        output = []
        if tx.get('to'):
            output.append(self.event(tx_hash, -1, tx['from'].lower(), tx['to'].lower(), int(tx['value'], 16),
                                     18, 'native', block_num, timestamp, order, eid))
        for log in receipt.get('logs', []):
            topics = log.get('topics', [])
            if len(topics) != 3 or topics[0].lower() != TRANSFER or log.get('removed'):
                continue
            contract = log['address'].lower()
            if getattr(self, 'focus_asset', contract) != contract:
                continue
            key = ('decimals', contract, receipt['blockNumber'])
            if key not in self.cache:
                try:
                    value, _ = self.rpc('eth_call', [{'to': contract, 'data': '0x313ce567'}, receipt['blockNumber']])
                except Unavailable as exc:
                    if getattr(self, 'focus_asset', None) == contract:
                        raise
                    self.reasons.add(f'Skipped ERC-20 log for {contract}: {exc}')
                    continue
                dec = None
                if isinstance(value, str):
                    clean = value.strip()
                    if clean.startswith(('0x', '0X')) and len(clean) > 2:
                        try:
                            parsed = int(clean, 16)
                            if 0 <= parsed <= 255:
                                dec = parsed
                        except ValueError:
                            dec = None
                if dec is None:
                    if getattr(self, 'focus_asset', None) == contract:
                        raise Unavailable(f'ERC-20 decimal metadata unavailable for {contract}')
                    self.reasons.add(f'Skipped ERC-20 log for {contract}: decimal metadata unavailable')
                    continue
                self.cache[key] = dec
            output.append(self.event(tx_hash, int(log['logIndex'], 16), '0x'+topics[1][-40:].lower(),
                                     '0x'+topics[2][-40:].lower(), int(log['data'], 16), self.cache[key],
                                     contract, block_num, timestamp, order, eid))
        self.cache[tx_hash] = output
        if getattr(self,'include_internal',False):
            try:
                calls, trace_evidence=self.rpc('debug_traceTransaction',[tx_hash,{'tracer':'callTracer','timeout':'10s'}])
                from backend.investigation.movements import native_calls
                for movement in native_calls(calls):
                    item=self.event(tx_hash,movement['index'],movement['from'],movement['to'],movement['raw_amount'],18,'native',block_num,timestamp,order,trace_evidence)
                    item['call_path']=movement['call_path'];item['movement_type']='internal_native';output.append(item)
            except (BudgetExhausted, RetryableUnavailable):
                self.cache.pop(tx_hash, None)
                raise
            except Unavailable as exc:
                self.reasons.add('Internal transfer tracing unavailable: '+str(exc))
        return output

    def outgoing(self, address, root):
        key = 'recorded' if getattr(self, 'replay', False) else os.getenv('ETHERSCAN_API_KEY')
        if not key:
            raise Unavailable('ETHERSCAN_API_KEY is required for historical discovery')
        self.reasons.add('Swaps are not automatically followed; use supported protocol review for a separate capped continuation')
        if not getattr(self,'include_internal',False):self.reasons.add('Internal native transfers are excluded')
        action = 'txlist' if root['asset'] == 'native' else 'tokentx'
        end_block = getattr(self, 'snapshot_block', 999999999)
        if self.end_timestamp is not None:
            boundary, _ = self.http('GET', 'https://api.etherscan.io/v2/api', params={
                'chainid': CHAINS[self.chain][0], 'module': 'block', 'action': 'getblocknobytime',
                'timestamp': self.end_timestamp, 'closest': 'before', 'apikey': key})
            if boundary.get('status') != '1' or not str(boundary.get('result', '')).isdigit():
                raise Unavailable('Historical index could not resolve the investigation end time to a block')
            end_block = min(end_block, int(boundary['result']))
        actions = [action]
        if root['asset']=='native' and getattr(self,'include_internal',False):
            actions.append('txlistinternal')
        seen = set()
        for history_action in actions:
            cursor_key = address + ':' + history_action
            cursor = self.scan_cursors.setdefault(cursor_key, {'page':1, 'row':0, 'done':False})
            if cursor['done']:
                continue
            for page in range(cursor['page'], self.pages+1):
                params = {'chainid':CHAINS[self.chain][0], 'module':'account', 'action':history_action,
                          'address':address, 'startblock':root['block'], 'endblock':end_block,
                          'page':page, 'offset':100, 'sort':'asc', 'apikey':key}
                if history_action=='tokentx':
                    params['contractaddress']=root['asset']
                data,_=self.http('GET','https://api.etherscan.io/v2/api',params=params)
                rows=data.get('result')
                if data.get('status')=='0' and rows==[]:
                    cursor['done']=True
                    break
                if data.get('status')!='1' or not isinstance(rows,list):
                    raise Unavailable('Historical index unavailable, unsupported plan, or invalid credentials')
                for index in range(cursor['row'], len(rows)):
                    row=rows[index]
                    after_end=self.end_timestamp is not None and row.get('timeStamp') and int(row['timeStamp'])>self.end_timestamp
                    if not after_end and row.get('from','').lower()==address:
                        for item in self.events(row['hash'].lower()):
                            if item['from']==address and item['asset']==root['asset'] and item['id'] not in seen:
                                seen.add(item['id'])
                                yield item
                    cursor['row']=index+1
                if len(rows)<100:
                    cursor['done']=True
                    break
                cursor.update(page=page+1,row=0)
            else:
                self.reasons.add('Internal transfer history page budget reached' if history_action=='txlistinternal' else 'Historical provider page budget reached')
                self.coverage_gaps.append({'address':address,'reason':f'{history_action} history page limit reached; later pages were not examined'})
                cursor['done']=True
        return


def tron_address(hex_address):
    """Base58Check conversion; case is significant on TRON."""
    import hashlib
    alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
    raw = bytes.fromhex(hex_address)
    raw += hashlib.sha256(hashlib.sha256(raw).digest()).digest()[:4]
    value, result = int.from_bytes(raw, 'big'), ''
    while value:
        value, mod = divmod(value, 58)
        result = alphabet[mod] + result
    return '1' * (len(raw)-len(raw.lstrip(b'\0'))) + result

class TronProvider(Provider):
    def call(self, path, payload=None, params=None):
        headers = {'TRON-PRO-API-KEY': os.getenv('TRONGRID_API_KEY', '')}
        return self.http('POST' if payload is not None else 'GET', 'https://api.trongrid.io'+path,
                         payload=payload, params=params, headers=headers)

    def events(self, tx_hash):
        if tx_hash in self.cache:
            return self.cache[tx_hash]
        tx, _ = self.call('/walletsolidity/gettransactionbyid', {'value': tx_hash})
        info, eid = self.call('/walletsolidity/gettransactioninfobyid', {'value': tx_hash})
        if not tx or not info:
            raise Unavailable('Confirmed TRON transaction unavailable')
        if not all(r.get('contractRet') == 'SUCCESS' for r in tx.get('ret', [])) or not tx.get('ret'):
            self.cache[tx_hash] = []
            return []
        block, timestamp = info['blockNumber'], info['blockTimeStamp']//1000
        # TRON account APIs do not provide transaction order within a block: conservative boundary.
        self.reasons.add('TRON same-block ordering unresolved; same-block downstream movements are excluded')
        output = []
        for contract in tx.get('raw_data', {}).get('contract', []):
            if contract['type'] == 'TransferContract':
                v = contract['parameter']['value']
                output.append(self.event(tx_hash, -1, tron_address(v['owner_address']), tron_address(v['to_address']),
                                         v['amount'], 6, 'native', block, timestamp, 0, eid))
        for index, log in enumerate(info.get('log', [])):
            topics = log.get('topics', [])
            if len(topics) != 3 or topics[0].lower() != TRANSFER[2:]:
                continue
            address = tron_address('41'+log['address'][-40:])
            if getattr(self, 'focus_asset', address) != address:
                continue
            decimals, _ = self.call('/walletsolidity/triggerconstantcontract', {
                'owner_address': '41'+topics[1][-40:], 'contract_address': '41'+log['address'][-40:],
                'function_selector': 'decimals()', 'visible': False})
            values = decimals.get('constant_result', [])
            if not values:
                raise Unavailable('TRC-20 decimal metadata unavailable')
            output.append(self.event(tx_hash, index, tron_address('41'+topics[1][-40:]),
                                     tron_address('41'+topics[2][-40:]), int(log['data'], 16), int(values[0], 16),
                                     address, block, timestamp, 0, eid))
        self.cache[tx_hash] = output
        return output

    def outgoing(self, address, root):
        suffix = '/trc20' if root['asset'] != 'native' else ''
        params = {'only_confirmed': 'true', 'only_from': 'true', 'limit': 200,
                  'min_timestamp': root['timestamp']*1000, 'order_by': 'block_timestamp,asc'}
        if self.end_timestamp is not None:
            params['max_timestamp'] = self.end_timestamp * 1000
        if suffix:
            params['contract_address'] = root['asset']
        cursor=self.scan_cursors.setdefault(address, {'page':0,'row':0,'fingerprint':None,'done':False})
        if cursor['done']:
            return
        seen=set()
        for page in range(cursor['page'],self.pages):
            if cursor['fingerprint']:
                params['fingerprint']=cursor['fingerprint']
            data,_=self.call(f'/v1/accounts/{address}/transactions{suffix}',params=params.copy())
            if data.get('success') is not True or not isinstance(data.get('data'),list):
                raise Unavailable('TRON history index unavailable')
            rows=data['data']
            for index in range(cursor['row'],len(rows)):
                row=rows[index]
                tx_hash=row.get('transaction_id') or row.get('txID')
                if not tx_hash:
                    raise Unavailable('TRON history missing transaction identity')
                for item in self.events(tx_hash):
                    if item['from']==address and item['asset']==root['asset'] and item['id'] not in seen:
                        seen.add(item['id'])
                        yield item
                cursor['row']=index+1
            fingerprint=data.get('meta',{}).get('fingerprint')
            if not fingerprint or not rows:
                cursor['done']=True
                break
            cursor.update(page=page+1,row=0,fingerprint=fingerprint)
        else:
            self.reasons.add('Historical provider page budget reached')
            self.coverage_gaps.append({'address':address,'reason':'TRON history page limit reached; later pages were not examined'})
            cursor['done']=True
        self.reasons.add('Internal TRX transfers and swaps are not followed')
        return


def provider_for(chain, capture, pages=5):
    return (TronProvider if chain == 'TRON' else EVMProvider)(chain, capture, pages)
````

## File: docker/Dockerfile.frontend
````
FROM node:22-alpine AS build
WORKDIR /app
COPY new-ui/package.json new-ui/package-lock.json ./
RUN npm ci
COPY new-ui ./
RUN npm run build
FROM nginx:alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
````

## File: docker-compose.yml
````yaml
include:
  - path: ./docker/compose.investigation.yml
    project_directory: ./docker
````

## File: backend/investigation/store.py
````python
import hashlib
import json
import os
import time
import uuid
from sqlalchemy import Column, String, Integer, Float, JSON, Text, create_engine, event
from sqlalchemy.orm import declarative_base, sessionmaker

Base = declarative_base()
_raw_db_url = next(
    (os.getenv(k, '').strip() for k in ('DATABASE_URL', 'TRACEX_DATABASE_URL', 'TRACEX_POSTGRES_URL', 'POSTGRES_URL') if '://' in os.getenv(k, '')),
    '',
)
if _raw_db_url.startswith('postgres://'):
    _raw_db_url = 'postgresql+psycopg2://' + _raw_db_url[len('postgres://'):]
elif _raw_db_url.startswith('postgresql+psycopg://'):
    _raw_db_url = 'postgresql+psycopg2://' + _raw_db_url[len('postgresql+psycopg://'):]
elif _raw_db_url.startswith('postgresql://'):
    _raw_db_url = 'postgresql+psycopg2://' + _raw_db_url[len('postgresql://'):]
if '://' not in _raw_db_url:
    _raw_db_url = 'sqlite:////tmp/cryptofraud.db' if os.getenv('VERCEL') else 'sqlite:///./cryptofraud.db'
DATABASE_URL = _raw_db_url
engine = create_engine(DATABASE_URL, pool_pre_ping=True,
                       connect_args={'check_same_thread': False, 'timeout': 30} if DATABASE_URL.startswith('sqlite') else {})
if DATABASE_URL.startswith('sqlite'):
    @event.listens_for(engine, 'connect')
    def sqlite_config(connection, _):
        connection.execute('PRAGMA journal_mode=WAL')
        connection.execute('PRAGMA busy_timeout=30000')
Session = sessionmaker(engine, expire_on_commit=False)

def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False, allow_nan=False)

def digest(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()

class User(Base):
    __tablename__ = 'investigation_users'
    username = Column(String, primary_key=True)
    password_hash = Column(String, nullable=False)
    role = Column(String, nullable=False, default='INVESTIGATOR')
    disabled = Column(Integer, default=0)

class LoginSession(Base):
    __tablename__ = 'investigation_sessions'
    token_hash = Column(String, primary_key=True)
    username = Column(String, nullable=False, index=True)
    expires = Column(Float, nullable=False)

class Case(Base):
    __tablename__ = 'investigation_cases'
    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    owner = Column(String, nullable=False, index=True)
    reference = Column(String, nullable=False)
    mode = Column(String, nullable=False)
    request = Column(JSON, nullable=False)
    status = Column(String, nullable=False, default='queued')
    result = Column(JSON, nullable=True)
    error = Column(Text, nullable=True)
    created = Column(Float, default=time.time)
    lease_until = Column(Float, default=0)
    lease_token = Column(String, nullable=True)
    attempts = Column(Integer, default=0)

class AuditEvent(Base):
    __tablename__ = 'investigation_audit'
    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    case_id = Column(String, index=True, nullable=False)
    actor = Column(String, nullable=False)
    action = Column(String, nullable=False)
    timestamp = Column(Float, default=time.time)
    details = Column(JSON, nullable=False)
    content_hash = Column(String, nullable=False)

class Evidence(Base):
    __tablename__ = 'investigation_evidence'
    id = Column(String, primary_key=True)
    case_id = Column(String, nullable=False, index=True)
    content = Column(JSON, nullable=False)
    captured = Column(Float, default=time.time)

class Export(Base):
    __tablename__ = 'investigation_exports'
    id = Column(String, primary_key=True)
    case_id = Column(String, nullable=False, index=True)
    manifest = Column(JSON, nullable=False)
    bundle = Column(JSON, nullable=False)

class Label(Base):
    __tablename__ = 'investigation_labels'
    id = Column(String, primary_key=True)
    chain = Column(String, nullable=False)
    address = Column(String, nullable=False)
    name = Column(String, nullable=False)
    kind = Column(String, nullable=False)
    source = Column(String, nullable=False)
    verified_at = Column(String, nullable=False)
    details = Column(JSON, nullable=False)

class LoginAttempt(Base):
    __tablename__ = 'investigation_login_attempts'
    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    key = Column(String, nullable=False, index=True)
    timestamp = Column(Float, default=time.time)

class WorkerHeartbeat(Base):
    __tablename__ = 'investigation_worker_heartbeat'
    id = Column(String, primary_key=True)
    updated = Column(Float, nullable=False)

class TraceWork(Base):
    """Additive schema: durable run metadata, independent of worker leases."""
    __tablename__ = 'investigation_trace_work'
    case_id = Column(String, primary_key=True)
    payload = Column(JSON, nullable=False)

class RetentionControl(Base):
    __tablename__ = 'investigation_retention'
    case_id = Column(String, primary_key=True)
    hold = Column(Integer, nullable=False, default=1)
    reason = Column(Text, nullable=False)

def audit(db, case_id, actor, action, details):
    record = {'case_id': case_id, 'actor': actor, 'action': action, 'details': details, 'timestamp': time.time()}
    db.add(AuditEvent(**record, content_hash=digest(record)))

def initialize():
    Base.metadata.create_all(engine)

class Complaint(Base):
    __tablename__ = 'investigation_complaints'
    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    owner = Column(String, nullable=False, index=True)
    payload = Column(JSON, nullable=False)
    candidates = Column(JSON, default=list)
    limitations = Column(JSON, default=list)
    created = Column(Float, default=time.time)
    status = Column(String, default='searching')

class LabelVersion(Base):
    __tablename__ = 'investigation_label_versions'
    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    label_id = Column(String, nullable=False, index=True)
    payload = Column(JSON, nullable=False)
    reviewer = Column(String, nullable=False)
    created = Column(Float, default=time.time)
    sha256 = Column(String, nullable=False)

class RegistryImport(Base):
    __tablename__ = 'investigation_registry_imports'
    id = Column(String, primary_key=True)
    owner = Column(String, nullable=False)
    payload = Column(JSON, nullable=False)
    sha256 = Column(String, nullable=False)
    expires = Column(Float, nullable=False)
    approved_at = Column(Float, nullable=True)

class Watch(Base):
    __tablename__ = 'investigation_watches'
    case_id = Column(String, primary_key=True)
    owner = Column(String, nullable=False)
    enabled = Column(Integer, default=1)
    interval = Column(Integer, default=300)
    next_run = Column(Float, default=time.time)
    lease = Column(String, nullable=True)
    last_case_id = Column(String, nullable=True)
    state = Column(JSON, default=dict)

class Alert(Base):
    __tablename__ = 'investigation_alerts'
    id = Column(String, primary_key=True)
    case_id = Column(String, nullable=False, index=True)
    kind = Column(String, nullable=False)
    payload = Column(JSON, nullable=False)
    created = Column(Float, default=time.time)
    acknowledged_by = Column(String, nullable=True)

class CaseReview(Base):
    __tablename__ = 'investigation_reviews'
    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    case_id = Column(String, nullable=False, index=True)
    actor = Column(String, nullable=False)
    decision = Column(String, nullable=False)
    note = Column(Text, nullable=False)
    result_sha256 = Column(String, nullable=False)
    created = Column(Float, default=time.time)
````

## File: new-ui/src/components/studio/ForensicCanvas3D.tsx
````typescript
import React, {Suspense} from 'react';
import {Canvas} from '@react-three/fiber';
import * as THREE from 'three';
import {Scene3D} from './Scene3D';
import {GraphEdgeData, GraphNodeData, NodeType} from '../../utils/mapTraceToGraph';

interface ForensicCanvas3DProps {
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
  hiddenNodeTypes: Set<NodeType>;
  focusedNodeIds: Set<string> | null;
  visibleHop: number;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  onSelectNode: (node: GraphNodeData) => void;
  onSelectEdge: (edge: GraphEdgeData) => void;
  resetViewTrigger: number;
  onDeselect?: () => void;
  isPlaying: boolean;
  playbackSpeed: 0.5 | 1 | 2 | 4;
  replayTrigger: number;
  autoCamera: boolean;
  onUserCameraControl?: () => void;
  onPlaybackComplete?: () => void;
  onHopProgress?: (hop: number) => void;
  presentationMode?: boolean;
}

export const ForensicCanvas3D: React.FC<ForensicCanvas3DProps> = ({
  nodes,
  edges,
  hiddenNodeTypes,
  focusedNodeIds,
  visibleHop,
  selectedNodeId,
  selectedEdgeId,
  onSelectNode,
  onSelectEdge,
  resetViewTrigger,
  onDeselect,
  isPlaying,
  playbackSpeed,
  replayTrigger,
  autoCamera,
  onUserCameraControl,
  onPlaybackComplete,
  onHopProgress,
  presentationMode,
}) => {
  return (
    <div className={'canvas-3d-frame ' + (presentationMode ? 'presentation' : '')}>
      <Canvas
        camera={{position: [0, 12, 34], fov: 46}}
        onPointerMissed={() => onDeselect?.()}
        gl={{
          antialias: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.0,
          powerPreference: 'high-performance',
        }}
        dpr={[1, 2]}
      >
        <color attach="background" args={['#111318']} />
        <ambientLight intensity={0.65} />
        <directionalLight position={[12, 20, 16]} intensity={0.75} />

        <Suspense fallback={null}>
          <Scene3D
            nodes={nodes}
            edges={edges}
            hiddenNodeTypes={hiddenNodeTypes}
            focusedNodeIds={focusedNodeIds}
            visibleHop={visibleHop}
            selectedNodeId={selectedNodeId}
            selectedEdgeId={selectedEdgeId}
            onSelectNode={onSelectNode}
            onSelectEdge={onSelectEdge}
            resetViewTrigger={resetViewTrigger}
            isPlaying={isPlaying}
            playbackSpeed={playbackSpeed}
            replayTrigger={replayTrigger}
            autoCamera={autoCamera}
            onUserCameraControl={onUserCameraControl}
            onPlaybackComplete={onPlaybackComplete}
            onHopProgress={onHopProgress}
          />
        </Suspense>
      </Canvas>
    </div>
  );
};
````

## File: new-ui/src/investigation.css
````css
/* TraceX Investigation Workspace — Unslop Craft & 4px Grid */
:root {
  --bg: #111113;
  --surface: #18181b;
  --raised: #222226;
  --hairline: rgba(237, 232, 222, 0.09);
  --hairline-strong: rgba(237, 232, 222, 0.16);
  --text: #ede8de;
  --text-secondary: #b2aca2;
  --text-muted: #857f76;
  --accent: #d1b782;
  --accent-ink: #111113;
  --positive: #4cc38a;
  --positive-bg: rgba(76, 195, 138, 0.1);
  --warning: #d1b782;
  --warning-bg: rgba(209, 183, 130, 0.1);
  --danger: #e5484d;
  --danger-bg: rgba(229, 72, 77, 0.12);
  --ease: cubic-bezier(0.22, 1, 0.36, 1);
}

.ix {
  font-family: 'Plus Jakarta Sans', Inter, system-ui, -apple-system, sans-serif;
  background: var(--bg);
  color: var(--text);
  min-height: 100vh;
  padding: 24px;
  line-height: 1.5;
  max-width: 1520px;
  margin: 0 auto;
  font-variant-numeric: tabular-nums;
}

.ix *,
.ix *::before,
.ix *::after {
  box-sizing: border-box;
}

.ix header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  border-bottom: 1px solid var(--hairline);
  padding-bottom: 20px;
  margin-bottom: 20px;
}

.ix .header-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  font-size: 13px;
  color: var(--text-secondary);
}

.ix h1 {
  font-size: 28px;
  font-weight: 500;
  line-height: 1.15;
  margin: 4px 0 0;
  letter-spacing: -0.01em;
}

.ix h2 {
  font-size: 20px;
  font-weight: 500;
  line-height: 1.25;
  margin: 20px 0 12px;
}

.ix h3 {
  font-size: 16px;
  font-weight: 500;
  line-height: 1.3;
  margin: 24px 0 8px;
}

.ix h4 {
  font-size: 14px;
  font-weight: 500;
  margin: 0 0 8px;
}

.ix p {
  margin: 0 0 12px;
  color: var(--text-secondary);
}

.ix .eyebrow {
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 0.02em;
  color: var(--accent);
  margin: 0;
}

.ix .toolbar-row {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 16px;
}

.ix .toolbar-row > details {
  flex: 1 1 320px;
  margin: 0;
  background: var(--surface);
  border: 1px solid var(--hairline);
  border-radius: 12px;
  padding: 12px 16px;
}

.ix .workspace {
  display: grid;
  grid-template-columns: 340px minmax(0, 1fr);
  gap: 24px;
  align-items: start;
}

.ix aside {
  background: var(--surface);
  border: 1px solid var(--hairline);
  border-radius: 14px;
  padding: 16px;
  min-width: 0;
}

.ix main {
  min-width: 0;
}

.ix .section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 12px;
}

.ix .section-head h2 {
  margin: 0;
}

.ix .case-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 20px;
  max-height: 320px;
  overflow-y: auto;
  padding-right: 4px;
}

.ix label {
  display: block;
  font-size: 13px;
  color: var(--text-secondary);
  margin: 12px 0 0;
}

.ix label.checkbox {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  cursor: pointer;
  margin: 12px 0;
}

.ix input,
.ix select,
.ix textarea {
  display: block;
  width: 100%;
  padding: 8px 12px;
  border: 1px solid var(--hairline-strong);
  border-radius: 8px;
  background: var(--raised);
  color: var(--text);
  margin-top: 4px;
  font-size: 13px;
  font-family: inherit;
  transition: border-color 150ms var(--ease), background-color 150ms var(--ease);
}

.ix input:focus,
.ix select:focus,
.ix textarea:focus {
  border-color: var(--accent);
  outline: none;
}

.ix input[type='checkbox'] {
  width: 16px;
  height: 16px;
  margin: 2px 0 0;
  flex: 0 0 auto;
  accent-color: var(--accent);
}

.ix button,
.ix .file-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 36px;
  padding: 8px 14px;
  background: var(--raised);
  border: 1px solid var(--hairline-strong);
  border-radius: 8px;
  color: var(--text);
  cursor: pointer;
  font-size: 13px;
  font-weight: 500;
  font-family: inherit;
  line-height: 1.2;
  transition: background-color 150ms var(--ease), border-color 150ms var(--ease), transform 120ms var(--ease);
}

.ix button:hover:not(:disabled),
.ix .file-btn:hover {
  background: #2b2b30;
  border-color: rgba(237, 232, 222, 0.28);
}

.ix button:active:not(:disabled),
.ix .file-btn:active {
  transform: scale(0.98);
}

.ix button.primary {
  background: var(--accent);
  color: var(--accent-ink);
  border-color: var(--accent);
}

.ix button.primary:hover:not(:disabled) {
  background: #dcc596;
  border-color: #dcc596;
}

.ix button:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

.ix .btn-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 12px 0;
}

.ix .sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.ix .case {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 2px;
  width: 100%;
  text-align: left;
  padding: 8px 12px;
  min-height: 44px;
  background: transparent;
  border-color: transparent;
}

.ix .case:hover:not(:disabled) {
  background: var(--raised);
  border-color: var(--hairline);
}

.ix .chosen {
  background: var(--raised);
  border-color: var(--accent);
}

.ix small {
  display: block;
  overflow-wrap: anywhere;
  font-size: 12px;
  color: var(--text-muted);
  font-weight: 400;
}

.ix .mode {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 500;
  background: var(--positive-bg);
  color: var(--positive);
  border: 1px solid rgba(76, 195, 138, 0.25);
}

.ix .mode.demo {
  background: var(--warning-bg);
  color: var(--warning);
  border-color: rgba(209, 183, 130, 0.28);
}

.ix .status-dot {
  width: 6px;
  height: 6px;
  border-radius: 9999px;
  background: currentColor;
}

.ix .warning {
  background: var(--warning-bg);
  border: 1px solid rgba(209, 183, 130, 0.25);
  border-left: 3px solid var(--warning);
  border-radius: 8px;
  padding: 12px 16px;
  color: var(--text);
  margin: 12px 0;
}

.ix .error {
  background: var(--danger-bg);
  border: 1px solid rgba(229, 72, 77, 0.28);
  border-left: 3px solid var(--danger);
  border-radius: 8px;
  padding: 12px 16px;
  color: #f6b8ba;
  margin: 12px 0;
}

.ix .muted {
  color: var(--text-muted);
  font-size: 12px;
}

.ix .address,
.ix .mono {
  font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}

.ix .table {
  overflow-x: auto;
  border: 1px solid var(--hairline);
  border-radius: 12px;
  background: var(--surface);
  margin: 12px 0 20px;
}

.ix table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.ix th {
  text-align: left;
  font-size: 12px;
  font-weight: 500;
  color: var(--text-muted);
  border-bottom: 1px solid var(--hairline-strong);
  padding: 12px 16px;
  background: rgba(255, 255, 255, 0.02);
}

.ix td {
  text-align: left;
  border-bottom: 1px solid var(--hairline);
  padding: 12px 16px;
  vertical-align: top;
}

.ix tr:last-child td {
  border-bottom: 0;
}

.ix article,
.ix .case-outcome,
.ix .inspection-panel {
  padding: 16px 20px;
  margin: 12px 0;
  background: var(--surface);
  border: 1px solid var(--hairline);
  border-radius: 12px;
}

.ix .inspection-panel {
  border-color: var(--accent);
  background: #1a1918;
}

.ix .inspection-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.ix .inspection-head h3 {
  margin: 0;
}

.ix dl {
  display: grid;
  grid-template-columns: 180px minmax(0, 1fr);
  gap: 8px 16px;
  margin: 12px 0;
  font-size: 13px;
}

.ix dt {
  color: var(--text-muted);
}

.ix dd {
  margin: 0;
  color: var(--text);
  overflow-wrap: anywhere;
}

.ix a {
  color: var(--accent);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.ix pre {
  padding: 12px 16px;
  background: #0b0b0d;
  border: 1px solid var(--hairline);
  border-radius: 8px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 420px;
  overflow: auto;
  font-size: 12px;
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  color: var(--text-secondary);
}

.ix .graph {
  background: var(--surface);
  border: 1px solid var(--hairline);
  border-radius: 12px;
  padding: 16px;
  max-height: 520px;
  overflow: auto;
  margin: 12px 0;
}

.ix .graph-panel {
  background: var(--surface);
  border: 1px solid var(--hairline);
  border-radius: 12px;
  overflow: hidden;
  margin: 12px 0;
}

.ix .graph-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--hairline);
  background: rgba(255, 255, 255, 0.02);
}

.ix .graph-legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  font-size: 12px;
  color: var(--text-secondary);
}

.ix .legend-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.ix .legend-swatch {
  width: 8px;
  height: 8px;
  border-radius: 9999px;
  display: inline-block;
}

.ix .canvas-3d-frame {
  position: relative;
  width: 100%;
  height: 460px;
  background: #111318;
}

.ix .canvas-3d-frame.presentation {
  width: 100vw;
  height: 100vh;
}

.ix .presentation-overlay {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  z-index: 60;
  background: #111318;
  overflow: hidden;
}

.ix .presentation-notch {
  position: fixed;
  bottom: 16px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 70;
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  background: rgba(24, 24, 27, 0.92);
  border: 1px solid var(--hairline-strong);
  border-radius: 9999px;
  backdrop-filter: blur(8px);
  font-size: 13px;
  color: var(--text);
  white-space: nowrap;
}

.ix .presentation-notch .hop-pill {
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  font-size: 12px;
  color: var(--text-secondary);
  padding: 0 6px;
}

.ix .presentation-tooltip {
  position: fixed;
  top: 16px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 70;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 14px;
  background: rgba(24, 24, 27, 0.92);
  border: 1px solid var(--accent);
  border-radius: 8px;
  font-size: 12px;
  color: var(--text);
  max-width: 90vw;
}

.ix .replay-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 10px 16px;
  border-top: 1px solid var(--hairline);
  background: rgba(255, 255, 255, 0.02);
}

.ix .replay-bar select {
  width: auto;
  margin: 0;
  min-height: 32px;
  padding: 4px 10px;
}

.ix .workspace.presentation {
  grid-template-columns: 1fr;
}

.ix .hop-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  border-top: 1px solid var(--hairline);
  background: rgba(255, 255, 255, 0.02);
  font-size: 12px;
  color: var(--text-secondary);
}

.ix .hop-bar input[type='range'] {
  flex: 1 1 180px;
  margin: 0;
  padding: 0;
  background: transparent;
  border: 0;
  accent-color: var(--accent);
}

.ix .graph-inspector {
  padding: 16px 20px;
  border-top: 1px solid var(--hairline);
  background: #1a1918;
}

.ix .kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  margin: 16px 0;
}

.ix .kpi-card {
  background: var(--surface);
  border: 1px solid var(--hairline);
  border-radius: 12px;
  padding: 14px 16px;
}

.ix .kpi-label {
  font-size: 12px;
  color: var(--text-muted);
  margin: 0 0 6px;
}

.ix .kpi-value {
  font-size: 22px;
  font-weight: 500;
  color: var(--text);
  line-height: 1.15;
  margin: 0 0 4px;
  overflow-wrap: anywhere;
}

.ix .kpi-sub {
  font-size: 12px;
  color: var(--text-secondary);
  margin: 0;
}

.ix .graph-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
  align-items: start;
  margin: 12px 0 20px;
}

.ix .graph-split.with-inspector {
  grid-template-columns: minmax(0, 1fr) 340px;
}

.ix .graph-split .graph-panel {
  margin: 0;
}

.ix .inspector-drawer {
  background: var(--surface);
  border: 1px solid var(--accent);
  border-radius: 12px;
  padding: 16px;
  max-height: 576px;
  overflow-y: auto;
}

.ix .inspector-drawer dl {
  grid-template-columns: 1fr;
  gap: 4px;
}

.ix .inspector-drawer dt {
  margin-top: 8px;
}

.ix .filter-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 8px 0 16px;
}

.ix .filter-chip {
  min-height: 28px;
  padding: 4px 10px;
  font-size: 12px;
  border-radius: 6px;
}

.ix .filter-chip.active {
  border-color: var(--accent);
  background: rgba(209, 183, 130, 0.14);
}

.ix .modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(8, 9, 12, 0.78);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 32px 16px;
  overflow-y: auto;
  z-index: 50;
}

.ix .modal-card {
  width: 100%;
  max-width: 680px;
  background: var(--surface);
  border: 1px solid var(--hairline-strong);
  border-radius: 16px;
  padding: 24px;
}

@media (max-width: 1120px) {
  .ix .kpi-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .ix .graph-split.with-inspector {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 640px) {
  .ix .kpi-grid {
    grid-template-columns: 1fr;
  }
}

.ix .graph svg {
  display: block;
  width: 100%;
  min-width: 720px;
  height: auto;
}

.ix .empty {
  padding: 64px 24px;
  text-align: left;
  background: var(--surface);
  border: 1px solid var(--hairline);
  border-radius: 14px;
}

.ix.login {
  max-width: 480px;
  margin: 64px auto;
  background: var(--surface);
  border: 1px solid var(--hairline);
  border-radius: 16px;
  padding: 28px;
}

.ix.login button {
  margin-top: 16px;
  width: 100%;
}

.ix ul {
  padding-left: 20px;
  margin: 8px 0 12px;
  color: var(--text-secondary);
}

.ix nav.action-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin: 16px 0;
}

.ix details {
  margin: 12px 0;
  border-top: 1px solid var(--hairline);
  padding-top: 8px;
}

.ix details > summary {
  cursor: pointer;
  padding: 8px 0;
  font-size: 14px;
  font-weight: 500;
  color: var(--text);
  list-style-position: inside;
}

.ix .registry-panel form {
  max-width: 48rem;
}

.ix .case-workflow {
  border-top: 1px solid var(--hairline);
  margin-top: 24px;
  padding-top: 16px;
}

.ix aside article {
  background: var(--raised);
  padding: 12px;
  margin: 8px 0;
}

.ix :focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

@media (max-width: 920px) {
  .ix {
    padding: 16px;
  }

  .ix .workspace {
    grid-template-columns: 1fr;
  }

  .ix dl {
    grid-template-columns: 1fr;
    gap: 4px;
  }

  .ix h1 {
    font-size: 22px;
  }
}
````

## File: new-ui/package.json
````json
{
  "name": "react-example",
  "private": true,
  "version": "0.0.0",
  "type": "module",
  "scripts": {
    "dev": "vite --port=3000 --host=127.0.0.1",
    "build": "tsc --noEmit && vite build",
    "preview": "vite preview",
    "clean": "rm -rf dist server.js",
    "lint": "tsc --noEmit"
  },
  "dependencies": {
    "@react-three/drei": "^10.7.9",
    "@react-three/fiber": "^9.8.1",
    "@react-three/postprocessing": "^3.1.2",
    "@tailwindcss/vite": "^4.1.14",
    "@types/three": "^0.186.0",
    "@vitejs/plugin-react": "^5.0.4",
    "axios": "^1.20.0",
    "framer-motion": "^13.4.4",
    "lucide-react": "^0.546.0",
    "motion": "^12.23.24",
    "react": "^19.0.1",
    "react-dom": "^19.0.1",
    "react-router-dom": "^7.18.4",
    "three": "^0.186.1",
    "vite": "^6.2.3"
  },
  "devDependencies": {
    "@types/node": "^22.14.0",
    "autoprefixer": "^10.4.21",
    "esbuild": "^0.25.0",
    "tailwindcss": "^4.1.14",
    "tsx": "^4.21.0",
    "typescript": "~5.8.2",
    "vite": "^6.2.3"
  }
}
````

## File: .gitignore
````
# Python
__pycache__/
*.py[cod]
*$py.class
*.so
.Python
env/
venv/
.venv/
*.egg-info/
dist/
build/
.pytest_cache/
htmlcov/
.coverage
*.sqlite3
*.db

# Node / Next.js
node_modules/
.next/
out/
*.tsbuildinfo
.npm
npm-debug.log*
yarn-debug.log*
yarn-error.log*

# Environment & Secrets
.env
.env.local
.env.development.local
.env.test.local
.env.production.local

# IDE
.vscode/
.idea/
*.swp
*.swo
*~

# Operating System
.DS_Store
Thumbs.db
Desktop.ini

# Output / generated files
/tmp/
/output/
*.pdf
*.zip

# Ponytail
ponytail.md

# Internal planning & workflow docs (not for public repo)
.planning/
TRACEX_*.md
PERSON*.md
GITHUB_TWO_PERSON_WORKFLOW.md
TraceX_Person*_*.md

# AI Studio raw export (code is integrated into new-ui/)
tracex-ai-studio-export/
.audit/
*.db-wal
*.db-shm
*.backup
````

## File: backend/main.py
````python
"""Public API entrypoint; legacy prototype routers are intentionally not mounted."""
from backend.investigation.application import app
````

## File: new-ui/src/components/studio/Scene3D.tsx
````typescript
import React, {useEffect, useMemo, useRef, useState} from 'react';
import * as THREE from 'three';
import {ThreeEvent, useFrame, useThree} from '@react-three/fiber';
import {Html, OrbitControls} from '@react-three/drei';
import type {OrbitControls as OrbitControlsImpl} from 'three-stdlib';
import {GraphEdgeData, GraphNodeData, NodeType} from '../../utils/mapTraceToGraph';

interface Scene3DProps {
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
  hiddenNodeTypes: Set<NodeType>;
  focusedNodeIds: Set<string> | null;
  visibleHop: number;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  onSelectNode: (node: GraphNodeData) => void;
  onSelectEdge: (edge: GraphEdgeData) => void;
  resetViewTrigger: number;
  isPlaying: boolean;
  playbackSpeed: 0.5 | 1 | 2 | 4;
  replayTrigger: number;
  autoCamera: boolean;
  onUserCameraControl?: () => void;
  onPlaybackComplete?: () => void;
  onHopProgress?: (hop: number) => void;
}

const short = (s: string) => (s.length > 18 ? `${s.slice(0, 8)}…${s.slice(-6)}` : s);

export const NODE_COLORS: Record<NodeType, string> = {
  FRAUD_ORIGIN: '#e5484d',
  EXCHANGE_EXIT: '#4cc38a',
  MIXER: '#d1b782',
  PEEL_CHAIN: '#60a5fa',
  INTERMEDIATE: '#79a6bf',
};

const NODE_TYPES: NodeType[] = ['FRAUD_ORIGIN', 'EXCHANGE_EXIT', 'MIXER', 'PEEL_CHAIN', 'INTERMEDIATE'];

interface PositionedNode {
  node: GraphNodeData;
  position: [number, number, number];
  baseRadius: number;
}

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

export const Scene3D: React.FC<Scene3DProps> = ({
  nodes,
  edges,
  hiddenNodeTypes,
  focusedNodeIds,
  visibleHop,
  selectedNodeId,
  selectedEdgeId,
  onSelectNode,
  onSelectEdge,
  resetViewTrigger,
  isPlaying,
  playbackSpeed,
  replayTrigger,
  autoCamera,
  onUserCameraControl,
  onPlaybackComplete,
  onHopProgress,
}) => {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const {camera} = useThree();
  const [hoveredNode, setHoveredNode] = useState<GraphNodeData | null>(null);

  const meshRefs = useRef<Record<NodeType, THREE.InstancedMesh | null>>({
    FRAUD_ORIGIN: null,
    EXCHANGE_EXIT: null,
    MIXER: null,
    PEEL_CHAIN: null,
    INTERMEDIATE: null,
  });
  const edgeGeomRef = useRef<THREE.BufferGeometry | null>(null);

  const maxHop = useMemo(
    () => (edges.length > 0 ? Math.max(...edges.map(e => e.hop_number)) : 0),
    [edges],
  );

  // Growth progress: 0 = only Origin, maxHop + 1 = full tree complete
  const growthRef = useRef<number>(maxHop + 1);
  const completedNotifiedRef = useRef<boolean>(false);
  const lastReportedHopRef = useRef<number>(maxHop);

  // Reset growth to Hop 0 when Replay is triggered
  useEffect(() => {
    if (replayTrigger > 0) {
      growthRef.current = 0.05;
      completedNotifiedRef.current = false;
      lastReportedHopRef.current = 0;
      onHopProgress?.(0);
    }
  }, [replayTrigger, onHopProgress]);

  // Reset growth to Hop 0 when Replay is triggered
  useEffect(() => {
    if (replayTrigger > 0) {
      growthRef.current = 0.05;
      completedNotifiedRef.current = false;
    }
  }, [replayTrigger]);

  // Snap growth to manual visibleHop when paused
  useEffect(() => {
    if (!isPlaying && replayTrigger === 0) {
      growthRef.current = maxHop + 1;
    }
  }, [visibleHop, isPlaying, maxHop, replayTrigger]);

  // Organic hierarchical radial-branching tree layout
  const {groupedByType, visibleEdges, posMap, labelNodes, treeCenterX, treeSpan} = useMemo(() => {
    const filteredEdges = edges.filter(e => e.hop_number <= visibleHop);
    const activeAddrs = new Set<string>();
    for (const e of filteredEdges) {
      activeAddrs.add(e.from.toLowerCase());
      activeAddrs.add(e.to.toLowerCase());
    }

    const visibleNodes = nodes.filter(n => {
      if (hiddenNodeTypes.has(n.type)) return false;
      if (edges.length === 0) return true;
      return n.hop_number <= visibleHop + 1 && (activeAddrs.size === 0 || activeAddrs.has(n.address.toLowerCase()));
    });

    // Build parent -> children adjacency from earliest hop edge
    const nodeByAddr = new Map<string, GraphNodeData>();
    for (const n of visibleNodes) nodeByAddr.set(n.address.toLowerCase(), n);

    const parentOf = new Map<string, string>();
    const childrenOf = new Map<string, string[]>();
    for (const e of filteredEdges) {
      const f = e.from.toLowerCase();
      const t = e.to.toLowerCase();
      if (f === t || !nodeByAddr.has(f) || !nodeByAddr.has(t)) continue;
      if (!parentOf.has(t)) {
        parentOf.set(t, f);
        const list = childrenOf.get(f) || [];
        list.push(t);
        childrenOf.set(f, list);
      }
    }

    const byHop = new Map<number, GraphNodeData[]>();
    let maxH = 0;
    for (const n of visibleNodes) {
      if (n.hop_number > maxH) maxH = n.hop_number;
      const list = byHop.get(n.hop_number) || [];
      list.push(n);
      byHop.set(n.hop_number, list);
    }

    const pos = new Map<string, [number, number, number]>();
    const angleMap = new Map<string, {theta: number; radius: number}>();
    const hopSpacing = maxH > 5 ? 9.0 : 8.0;

    // Place Hop 0 at origin [0, 0, 0]
    for (const root of byHop.get(0) || []) {
      const l = root.address.toLowerCase();
      pos.set(l, [0, 0, 0]);
      angleMap.set(l, {theta: 0, radius: 0});
    }

    // Place Hop 1..maxH fanning outward from parent angle
    for (let h = 1; h <= maxH; h++) {
      const group = byHop.get(h) || [];
      const x = h * hopSpacing;
      const total = group.length;
      const baseR = total > 200 ? 6 + Math.sqrt(total) * 0.75 : 3.2 + Math.sqrt(total) * 1.1;

      // Group by parent so siblings stay together on the branch
      const siblingsByParent = new Map<string, GraphNodeData[]>();
      for (const n of group) {
        const p = parentOf.get(n.address.toLowerCase()) || '';
        const list = siblingsByParent.get(p) || [];
        list.push(n);
        siblingsByParent.set(p, list);
      }

      let globalIdx = 0;
      for (const [pAddr, sibs] of siblingsByParent.entries()) {
        const pInfo = angleMap.get(pAddr);
        const baseTheta = pInfo ? pInfo.theta : (globalIdx / Math.max(1, total)) * Math.PI * 2;
        const sector = sibs.length > 40 ? Math.PI * 1.4 : Math.min(Math.PI * 0.75, sibs.length * 0.14);

        sibs.forEach((node, sIdx) => {
          const offset = sibs.length === 1 ? 0 : ((sIdx / (sibs.length - 1)) - 0.5) * sector;
          const theta = baseTheta + offset + (globalIdx % 3) * 0.03;
          const ringTier = total > 200 ? 0.55 + ((globalIdx % 7) / 7) * 0.65 : 0.85 + ((sIdx % 3) * 0.15);
          const r = baseR * ringTier;
          const y = Math.sin(theta) * r;
          const z = Math.cos(theta) * r;
          const lower = node.address.toLowerCase();
          pos.set(lower, [x, y, z]);
          angleMap.set(lower, {theta, radius: r});
          globalIdx++;
        });
      }
    }

    const grouped: Record<NodeType, PositionedNode[]> = {
      FRAUD_ORIGIN: [],
      EXCHANGE_EXIT: [],
      MIXER: [],
      PEEL_CHAIN: [],
      INTERMEDIATE: [],
    };
    const labels: PositionedNode[] = [];
    for (const node of visibleNodes) {
      const p = pos.get(node.address.toLowerCase());
      if (!p) continue;
      const baseRadius =
        node.type === 'FRAUD_ORIGIN' || node.type === 'EXCHANGE_EXIT'
          ? 0.72
          : node.type === 'MIXER'
          ? 0.54
          : visibleNodes.length > 300
          ? 0.26
          : 0.42;
      const item = {node, position: p, baseRadius};
      grouped[node.type].push(item);
      if (node.type === 'FRAUD_ORIGIN' || node.type === 'EXCHANGE_EXIT') {
        labels.push(item);
      }
    }

    const keptEdges = filteredEdges.filter(
      e => pos.has(e.from.toLowerCase()) && pos.has(e.to.toLowerCase()),
    );

    const centerX = (maxH * hopSpacing) / 2;
    const span = Math.max(30, maxH * hopSpacing + 28);
    return {
      groupedByType: grouped,
      visibleEdges: keptEdges,
      posMap: pos,
      labelNodes: labels,
      treeCenterX: centerX,
      treeSpan: span,
    };
  }, [nodes, edges, hiddenNodeTypes, visibleHop]);

  // Reset camera cleanly on Recenter
  useEffect(() => {
    camera.position.set(treeCenterX, 14, treeSpan * 0.95);
    if (controlsRef.current) {
      controlsRef.current.target.set(treeCenterX, 0, 0);
      controlsRef.current.update();
    }
  }, [resetViewTrigger, camera, treeCenterX, treeSpan]);

  // Pre-allocate edge BufferGeometry
  const edgeGeometry = useMemo(() => {
    const geom = new THREE.BufferGeometry();
    const count = visibleEdges.length;
    if (count === 0) {
      geom.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
      geom.setAttribute('color', new THREE.Float32BufferAttribute([], 3));
      return geom;
    }
    const positions = new Float32Array(count * 6);
    const colors = new Float32Array(count * 6);
    const cStart = new THREE.Color('#d1b782');
    const cMid = new THREE.Color('#648da3');
    const cEnd = new THREE.Color('#4cc38a');
    const cSel = new THREE.Color('#ede8de');
    const denom = Math.max(1, maxHop);

    visibleEdges.forEach((edge, i) => {
      const a = posMap.get(edge.from.toLowerCase())!;
      const b = posMap.get(edge.to.toLowerCase())!;
      const off = i * 6;
      positions[off] = a[0];
      positions[off + 1] = a[1];
      positions[off + 2] = a[2];
      positions[off + 3] = b[0];
      positions[off + 4] = b[1];
      positions[off + 5] = b[2];

      const isSel = selectedEdgeId === edge.id;
      const t = Math.min(1, Math.max(0, edge.hop_number / denom));
      const col = isSel
        ? cSel
        : t < 0.5
        ? cStart.clone().lerp(cMid, t * 2)
        : cMid.clone().lerp(cEnd, (t - 0.5) * 2);

      colors[off] = col.r;
      colors[off + 1] = col.g;
      colors[off + 2] = col.b;
      colors[off + 3] = col.r;
      colors[off + 4] = col.g;
      colors[off + 5] = col.b;
    });

    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geom.computeBoundingSphere();
    return geom;
  }, [visibleEdges, posMap, maxHop, selectedEdgeId]);

  useEffect(() => {
    edgeGeomRef.current = edgeGeometry;
  }, [edgeGeometry]);

  // Update InstancedMesh colors when selection/focus changes
  useEffect(() => {
    const dimColor = new THREE.Color('#2a2d36');
    const selectedColor = new THREE.Color('#ede8de');
    for (const type of NODE_TYPES) {
      const mesh = meshRefs.current[type];
      const items = groupedByType[type];
      if (!mesh || items.length === 0) continue;
      const baseColor = new THREE.Color(NODE_COLORS[type]);
      items.forEach(({node}, idx) => {
        const lower = node.address.toLowerCase();
        const isSelected = selectedNodeId?.toLowerCase() === lower;
        const isFocused = focusedNodeIds === null || focusedNodeIds.has(lower);
        mesh.setColorAt(idx, isSelected ? selectedColor : isFocused ? baseColor : dimColor);
      });
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }, [groupedByType, focusedNodeIds, selectedNodeId]);

  // 60 FPS GPU animation loop: progressive edges, pop-in nodes, and Auto-Camera choreography
  const dummyObj = useMemo(() => new THREE.Object3D(), []);
  const targetCamPos = useMemo(() => new THREE.Vector3(), []);
  const targetLookAt = useMemo(() => new THREE.Vector3(), []);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);
    if (isPlaying) {
      growthRef.current = Math.min(maxHop + 1.2, growthRef.current + dt * playbackSpeed * 0.85);
      const floored = Math.min(maxHop, Math.max(0, Math.floor(growthRef.current)));
      if (floored !== lastReportedHopRef.current) {
        lastReportedHopRef.current = floored;
        onHopProgress?.(floored);
      }
      if (growthRef.current >= maxHop + 1.15 && !completedNotifiedRef.current) {
        completedNotifiedRef.current = true;
        onHopProgress?.(maxHop);
        onPlaybackComplete?.();
      }
    }

    const p = growthRef.current;
    const pulse = isPlaying ? 1 + 0.1 * Math.sin(state.clock.elapsedTime * 4) : 1;

    // Animate nodes
    for (const type of NODE_TYPES) {
      const mesh = meshRefs.current[type];
      const items = groupedByType[type];
      if (!mesh || items.length === 0) continue;
      for (let idx = 0; idx < items.length; idx++) {
        const {node, position, baseRadius} = items[idx];
        const lower = node.address.toLowerCase();
        const isSelected = selectedNodeId?.toLowerCase() === lower;
        let scale = 0;
        if (node.hop_number === 0) {
          scale = baseRadius * pulse;
        } else {
          const t = (p - (node.hop_number - 0.35)) / 0.45;
          scale = t <= 0 ? 0.0001 : baseRadius * easeOutCubic(t);
        }
        if (isSelected && scale > 0.01) scale *= 1.35;
        dummyObj.position.set(position[0], position[1], position[2]);
        dummyObj.scale.setScalar(scale);
        dummyObj.updateMatrix();
        mesh.setMatrixAt(idx, dummyObj.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }

    // Animate edges extending smoothly from parent -> child
    const geom = edgeGeomRef.current;
    if (geom && visibleEdges.length > 0) {
      const posAttr = geom.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      for (let i = 0; i < visibleEdges.length; i++) {
        const edge = visibleEdges[i];
        const a = posMap.get(edge.from.toLowerCase())!;
        const b = posMap.get(edge.to.toLowerCase())!;
        const edgeT = easeOutCubic((p - edge.hop_number) / 0.55);
        const off = i * 6;
        arr[off] = a[0];
        arr[off + 1] = a[1];
        arr[off + 2] = a[2];
        arr[off + 3] = a[0] + (b[0] - a[0]) * edgeT;
        arr[off + 4] = a[1] + (b[1] - a[1]) * edgeT;
        arr[off + 5] = a[2] + (b[2] - a[2]) * edgeT;
      }
      posAttr.needsUpdate = true;
    }

    // 3-Stage Damped Camera Choreography (frame-rate-independent THREE.MathUtils.damp)
    if (autoCamera && isPlaying && controlsRef.current) {
      const hopSpacing = maxHop > 5 ? 9.0 : 8.0;
      const stage3Start = Math.max(2.2, maxHop - 1.2);
      if (p < 1.5) {
        // Stage 1 (Hop 0 -> Hop 1): Angled 3/4 Origin close-up
        targetLookAt.set(Math.min(1, p) * 3.0, 0, 0);
        targetCamPos.set(-5, 5, 16);
      } else if (p < stage3Start) {
        // Stage 2 (Middle Hops): Elevated overhead "Upper View" over the expanding tree
        const lookX = Math.min(maxHop, p) * hopSpacing * 0.55;
        const elevY = Math.max(26, treeSpan * 0.62);
        const elevZ = Math.max(18, treeSpan * 0.34);
        targetLookAt.set(lookX, 0, 0);
        targetCamPos.set(lookX - 4, elevY, elevZ);
      } else {
        // Stage 3 (Final Hops -> Completion): Wide panoramic pull-back framing the full tree
        targetLookAt.set(treeCenterX, 0, 0);
        targetCamPos.set(treeCenterX, Math.max(18, treeSpan * 0.36), Math.max(36, treeSpan * 0.96));
      }
      const lambda = 2.6;
      camera.position.x = THREE.MathUtils.damp(camera.position.x, targetCamPos.x, lambda, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, targetCamPos.y, lambda, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, targetCamPos.z, lambda, dt);
      controlsRef.current.target.x = THREE.MathUtils.damp(controlsRef.current.target.x, targetLookAt.x, lambda, dt);
      controlsRef.current.target.y = THREE.MathUtils.damp(controlsRef.current.target.y, targetLookAt.y, lambda, dt);
      controlsRef.current.target.z = THREE.MathUtils.damp(controlsRef.current.target.z, targetLookAt.z, lambda, dt);
      controlsRef.current.update();
    }
  });

  const activeHighlight = useMemo(() => {
    const out: PositionedNode[] = [...labelNodes];
    const seen = new Set(out.map(x => x.node.address.toLowerCase()));
    if (hoveredNode) {
      const p = posMap.get(hoveredNode.address.toLowerCase());
      if (p && !seen.has(hoveredNode.address.toLowerCase())) {
        out.push({node: hoveredNode, position: p, baseRadius: 0.5});
        seen.add(hoveredNode.address.toLowerCase());
      }
    }
    if (selectedNodeId) {
      const p = posMap.get(selectedNodeId.toLowerCase());
      const found = nodes.find(n => n.address.toLowerCase() === selectedNodeId.toLowerCase());
      if (p && found && !seen.has(selectedNodeId.toLowerCase())) {
        out.push({node: found, position: p, baseRadius: 0.5});
      }
    }
    return out;
  }, [labelNodes, hoveredNode, selectedNodeId, posMap, nodes]);

  return (
    <>
      <OrbitControls
        ref={controlsRef}
        enableDamping
        dampingFactor={0.08}
        minDistance={6}
        maxDistance={220}
        onStart={() => onUserCameraControl?.()}
      />

      {visibleEdges.length > 0 && (
        <lineSegments
          geometry={edgeGeometry}
          onClick={(e: ThreeEvent<MouseEvent>) => {
            e.stopPropagation();
            if (e.index !== undefined) {
              const edgeIdx = Math.floor(e.index / 2);
              if (visibleEdges[edgeIdx]) onSelectEdge(visibleEdges[edgeIdx]);
            }
          }}
        >
          <lineBasicMaterial
            vertexColors
            transparent
            opacity={focusedNodeIds ? 0.3 : nodes.length > 400 ? 0.38 : 0.76}
          />
        </lineSegments>
      )}

      {NODE_TYPES.map(type => {
        const items = groupedByType[type];
        if (items.length === 0) return null;
        return (
          <instancedMesh
            key={type}
            ref={el => {
              meshRefs.current[type] = el;
            }}
            args={[undefined, undefined, items.length]}
            onClick={(e: ThreeEvent<MouseEvent>) => {
              e.stopPropagation();
              if (e.instanceId !== undefined && items[e.instanceId]) {
                onSelectNode(items[e.instanceId].node);
              }
            }}
            onPointerMove={(e: ThreeEvent<PointerEvent>) => {
              e.stopPropagation();
              if (e.instanceId !== undefined && items[e.instanceId]) {
                setHoveredNode(items[e.instanceId].node);
                document.body.style.cursor = 'pointer';
              }
            }}
            onPointerOut={() => {
              setHoveredNode(null);
              document.body.style.cursor = 'auto';
            }}
          >
            <sphereGeometry args={[1, 14, 14]} />
            <meshStandardMaterial roughness={0.35} metalness={0.15} />
          </instancedMesh>
        );
      })}

      {activeHighlight.slice(0, 24).map(({node, position}) => {
        const isSelected = selectedNodeId?.toLowerCase() === node.address.toLowerCase();
        return (
          <group key={node.id} position={position}>
            {isSelected && (
              <mesh rotation={[Math.PI / 2, 0, 0]}>
                <ringGeometry args={[0.9, 1.15, 32]} />
                <meshBasicMaterial color="#d1b782" side={THREE.DoubleSide} />
              </mesh>
            )}
            <Html position={[0, 1.0, 0]} center distanceFactor={28} style={{pointerEvents: 'none'}}>
              <div
                style={{
                  background: 'rgba(17, 19, 24, 0.94)',
                  border: `1px solid ${isSelected ? '#d1b782' : 'rgba(237,232,222,0.2)'}`,
                  borderRadius: '4px',
                  padding: '2px 6px',
                  color: '#ede8de',
                  fontSize: '11px',
                  fontFamily: 'JetBrains Mono, ui-monospace, monospace',
                  whiteSpace: 'nowrap',
                }}
              >
                {node.exit ? `${node.exit.name} · ` : node.boundary ? `${node.boundary.kind} · ` : ''}
                {short(node.address)}
              </div>
            </Html>
          </group>
        );
      })}
    </>
  );
};
````

## File: new-ui/src/InvestigationApp.tsx
````typescript
import {useEffect, useMemo, useRef, useState} from 'react';
import {
  Download,
  FileText,
  History,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import './investigation.css';
import {ComplaintIntake, RegistryPanel, CaseWorkflow} from './WorkflowPanels';
import {ForensicCanvas3D} from './components/studio/ForensicCanvas3D';
import {NODE_COLORS} from './components/studio/Scene3D';
import {
  formatUnits,
  GraphEdgeData,
  GraphNodeData,
  mapTraceToGraph,
  NodeType,
  TraceEvent,
  TraceResult,
} from './utils/mapTraceToGraph';

type Case = {
  id: string;
  reference: string;
  mode: string;
  status: string;
  error?: string;
  request: any;
  progress?: {
    phase: string;
    slices: number;
    saved_responses: number;
    updated: number;
    paused_for_budget?: boolean;
    retry_at?: number;
  };
  result?: TraceResult;
};

const NODE_TYPE_LABELS: Record<NodeType, string> = {
  FRAUD_ORIGIN: 'Origin',
  EXCHANGE_EXIT: 'VASP Exit',
  MIXER: 'Boundary / Mixer',
  PEEL_CHAIN: 'Hop 1 / Peel',
  INTERMEDIATE: 'Intermediate',
};

const ALL_NODE_TYPES: NodeType[] = ['FRAUD_ORIGIN', 'EXCHANGE_EXIT', 'MIXER', 'PEEL_CHAIN', 'INTERMEDIATE'];

const endpoint = import.meta.env.VITE_API_URL || '';
const short = (s: string) => (s.length > 22 ? `${s.slice(0, 10)}…${s.slice(-8)}` : s);
const exact = (raw: string, decimals: number) => {
  const s = raw.padStart(decimals + 1, '0');
  return decimals ? `${s.slice(0, -decimals)}.${s.slice(-decimals)}` : s;
};

function errorMessage(detail: any) {
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail
      .map(issue => {
        const field = (issue.loc || []).filter((p: string) => p !== 'body').join(' → ');
        return (field ? field + ': ' : '') + String(issue.msg || 'Invalid value').replace(/^Value error, /, '');
      })
      .join('; ');
  }
  return 'Request failed. Please check the form.';
}

export default function InvestigationApp() {
  const [user, setUser] = useState<any>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [cases, setCases] = useState<Case[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [active, setActive] = useState<Case | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState('INVESTIGATION');
  const [pollVersion, setPollVersion] = useState(0);
  const [showNewCase, setShowNewCase] = useState(false);
  const [showAdminTools, setShowAdminTools] = useState(false);

  const [hiddenNodeTypes, setHiddenNodeTypes] = useState<Set<NodeType>>(new Set());
  const [focusedFindingIdx, setFocusedFindingIdx] = useState<number | null>(null);
  const [selectedNode, setSelectedNode] = useState<GraphNodeData | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<GraphEdgeData | null>(null);
  const [viewMode, setViewMode] = useState<'3D' | '2D'>('3D');
  const [resetViewTrigger, setResetViewTrigger] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<0.5 | 1 | 2 | 4>(1);
  const [replayTrigger, setReplayTrigger] = useState(0);
  const [autoCamera, setAutoCamera] = useState(true);
  const [presentationMode, setPresentationMode] = useState(false);
  const [playbackHop, setPlaybackHop] = useState(0);
  const [playbackDone, setPlaybackDone] = useState(false);

  const csrf = useRef('');
  const selection = useRef<string | null>(null);
  const detailRef = useRef<HTMLElement | null>(null);

  async function call(path: string, body?: unknown, signal?: AbortSignal) {
    const response = await fetch(endpoint + '/api/v1' + path, {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'include',
      signal,
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrf.current,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let data: any = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = {detail: text || `HTTP ${response.status}`};
    }
    if (!response.ok) {
      if (response.status === 401) setUser(null);
      throw new Error(errorMessage(data.detail));
    }
    return data;
  }

  async function refresh() {
    setCases(await call('/cases'));
  }

  useEffect(() => {
    call('/auth/me')
      .then(u => {
        csrf.current = u.csrf;
        setUser(u);
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (user) refresh().catch(e => setError(e.message));
  }, [user]);

  useEffect(() => {
    selection.current = selected;
    setActive(null);
    setDetail(null);
    setError('');
    setSelectedNode(null);
    setSelectedEdge(null);
    setFocusedFindingIdx(null);
    setIsPlaying(false);
    setReplayTrigger(0);
    setPlaybackHop(0);
    setPlaybackDone(false);
    if (!selected) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const value = await call(`/cases/${selected}`, undefined, controller.signal);
        if (controller.signal.aborted) return;
        setActive(value);
        setCases(previous => previous.map(c => (c.id === value.id ? value : c)));
        if (['queued', 'running'].includes(value.status)) {
          timer = setTimeout(poll, 2000);
        }
      } catch (e: any) {
        if (!controller.signal.aborted) setError(e.message);
      }
    }
    poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [selected, pollVersion]);

  useEffect(() => {
    if (detail && detailRef.current) {
      detailRef.current.scrollIntoView({behavior: 'smooth', block: 'nearest'});
    }
  }, [detail]);

  const result = active?.result;
  const mappedGraph = useMemo(() => mapTraceToGraph(result), [result]);
  const [visibleHop, setVisibleHop] = useState<number>(0);

  useEffect(() => {
    setVisibleHop(mappedGraph.maxHop);
    setPlaybackHop(mappedGraph.maxHop);
  }, [mappedGraph.maxHop, active?.id]);

  const enterPresentation = () => {
    setPresentationMode(true);
    document.documentElement.requestFullscreen?.().catch(() => {});
  };

  const exitPresentation = () => {
    setPresentationMode(false);
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  useEffect(() => {
    if (!presentationMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') exitPresentation();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [presentationMode]);

  const focusedNodeIds = useMemo(() => {
    if (focusedFindingIdx === null || !result?.findings?.[focusedFindingIdx]) return null;
    const targetFinding = result.findings[focusedFindingIdx];
    const evSet = new Set(targetFinding.evidence_ids || []);
    const matched = new Set<string>();
    for (const edge of mappedGraph.edges) {
      if (evSet.has(edge.evidence_id)) {
        matched.add(edge.from.toLowerCase());
        matched.add(edge.to.toLowerCase());
      }
    }
    return matched.size > 0 ? matched : null;
  }, [focusedFindingIdx, result, mappedGraph.edges]);

  async function action(path: string, body?: unknown, download?: string) {
    const id = selected;
    setBusy(true);
    setError('');
    try {
      const value = await call(path, body);
      if (download) {
        const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], {type: 'application/json'}));
        const link = document.createElement('a');
        link.href = url;
        link.download = download;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      if (selection.current === id) setDetail(value);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const created = (id: string) => {
    setShowNewCase(false);
    setSelected(id);
    refresh().catch(e => setError(e.message));
  };

  if (!ready) {
    return (
      <main className="ix">
        <p>Checking session…</p>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="ix login">
        <p className="eyebrow">TraceX / Investigation workspace</p>
        <h1>Sign in to your workspace</h1>
        <p>Private case access. No shared or demonstration credentials.</p>
        <form
          onSubmit={async e => {
            e.preventDefault();
            setError('');
            const f = new FormData(e.currentTarget);
            try {
              const u = await call('/auth/login', {
                username: f.get('username'),
                password: f.get('password'),
              });
              csrf.current = u.csrf;
              setUser(u);
            } catch (e: any) {
              setError(e.message);
            }
          }}
        >
          <label>
            Username
            <input name="username" autoComplete="username" required />
          </label>
          <label>
            Password
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          <button className="primary">Sign in</button>
        </form>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </main>
    );
  }

  const isRunning = active ? ['queued', 'running'].includes(active.status) : false;
  const hasInspector = Boolean(selectedNode || selectedEdge);

  return (
    <div className="ix">
      {presentationMode && result && (
        <div className="presentation-overlay" role="region" aria-label="Full-screen 3D presentation">
          <ForensicCanvas3D
            nodes={mappedGraph.nodes}
            edges={mappedGraph.edges}
            hiddenNodeTypes={hiddenNodeTypes}
            focusedNodeIds={focusedNodeIds}
            visibleHop={visibleHop}
            selectedNodeId={selectedNode?.id || null}
            selectedEdgeId={selectedEdge?.id || null}
            onSelectNode={node => {
              setSelectedEdge(null);
              setSelectedNode(node);
            }}
            onSelectEdge={edge => {
              setSelectedNode(null);
              setSelectedEdge(edge);
            }}
            resetViewTrigger={resetViewTrigger}
            onDeselect={() => {
              setSelectedNode(null);
              setSelectedEdge(null);
            }}
            isPlaying={isPlaying}
            playbackSpeed={playbackSpeed}
            replayTrigger={replayTrigger}
            autoCamera={autoCamera}
            onUserCameraControl={() => setAutoCamera(false)}
            onPlaybackComplete={() => {
              setIsPlaying(false);
              setPlaybackDone(true);
            }}
            onHopProgress={setPlaybackHop}
            presentationMode
          />

          {(selectedNode || selectedEdge) && (
            <div className="presentation-tooltip">
              {selectedNode ? (
                <span>
                  <strong className="address">{short(selectedNode.address)}</strong> · Hop {selectedNode.hop_number} ·{' '}
                  {selectedNode.amount} {selectedNode.asset}
                  {selectedNode.exit ? ` · ${selectedNode.exit.name}` : ''}
                </span>
              ) : selectedEdge ? (
                <span>
                  <strong className="address">
                    {short(selectedEdge.from)} → {short(selectedEdge.to)}
                  </strong>{' '}
                  · Hop {selectedEdge.hop_number} · {selectedEdge.amount} {selectedEdge.asset}
                </span>
              ) : null}
              <button
                onClick={() => {
                  setSelectedNode(null);
                  setSelectedEdge(null);
                }}
              >
                <X size={14} strokeWidth={1.5} />
              </button>
            </div>
          )}

          <div className="presentation-notch">
            {playbackDone && !isPlaying ? (
              <button
                className="primary"
                onClick={() => {
                  setVisibleHop(mappedGraph.maxHop);
                  setPlaybackDone(false);
                  setAutoCamera(true);
                  setReplayTrigger(t => t + 1);
                  setIsPlaying(true);
                }}
              >
                <RotateCcw size={16} strokeWidth={1.5} />
                Replay
              </button>
            ) : (
              <button
                className="primary"
                onClick={() => {
                  if (!isPlaying && replayTrigger === 0) {
                    setVisibleHop(mappedGraph.maxHop);
                    setPlaybackDone(false);
                    setAutoCamera(true);
                    setReplayTrigger(t => t + 1);
                    setIsPlaying(true);
                  } else {
                    setIsPlaying(p => !p);
                  }
                }}
              >
                {isPlaying ? <Pause size={16} strokeWidth={1.5} /> : <Play size={16} strokeWidth={1.5} />}
                {isPlaying ? 'Pause' : 'Play'}
              </button>
            )}
            <span className="hop-pill">
              Hop {playbackHop} / {mappedGraph.maxHop}
            </span>
            <button
              onClick={() => {
                const order: Array<1 | 2 | 4> = [1, 2, 4];
                const idx = order.indexOf(playbackSpeed as 1 | 2 | 4);
                setPlaybackSpeed(order[(idx + 1) % order.length]);
              }}
              title="Cycle playback speed"
            >
              {playbackSpeed}x
            </button>
            <button className={autoCamera ? 'primary' : ''} onClick={() => setAutoCamera(a => !a)}>
              Cam: {autoCamera ? 'Auto' : 'Manual'}
            </button>
            <button onClick={exitPresentation} title="Exit presentation (Esc)">
              <Minimize2 size={16} strokeWidth={1.5} />
              Exit
            </button>
          </div>
        </div>
      )}

      <header>
        <div>
          <p className="eyebrow">TraceX / Forensic investigation dashboard</p>
          <h1>{active ? active.reference : 'Investigation workspace'}</h1>
        </div>
        <div className="header-meta">
          {active && (
            <span className={'mode ' + (active.mode === 'DEMONSTRATION' ? 'demo' : '')}>
              <span className="status-dot" />
              {active.mode} · {active.status.toUpperCase()}
            </span>
          )}
          <button className="primary" onClick={() => setShowNewCase(true)}>
            <Plus size={16} strokeWidth={1.5} />
            New Case
          </button>
          <button onClick={() => setShowAdminTools(v => !v)}>
            <SlidersHorizontal size={16} strokeWidth={1.5} />
            Registry &amp; Metrics
          </button>
          <span>
            {user.username} · {user.role}
          </span>
          {user.development_mode ? (
            <span className="muted">Local development</span>
          ) : (
            <button
              onClick={async () => {
                try {
                  await call('/auth/logout', {});
                  setUser(null);
                  setActive(null);
                  setCases([]);
                  setSelected(null);
                  csrf.current = '';
                } catch (e: any) {
                  setError(e.message);
                }
              }}
            >
              Sign out
            </button>
          )}
        </div>
      </header>

      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      {showAdminTools && (
        <div className="toolbar-row">
          <details open>
            <summary>Operational measurements and integrations</summary>
            <div className="btn-row">
              <button onClick={() => action('/metrics')}>Measured run statistics</button>
              <button onClick={() => action('/integrations/status')}>Integration availability</button>
            </div>
          </details>
          <RegistryPanel api={call} onError={setError} role={user.role} />
        </div>
      )}

      {showNewCase && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Open new case">
          <div className="modal-card">
            <div className="inspection-head">
              <h2>New investigation case</h2>
              <button onClick={() => setShowNewCase(false)}>
                <X size={16} strokeWidth={1.5} />
                Close
              </button>
            </div>
            <div className="btn-row">
              <button
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError('');
                  try {
                    const c = await call('/cases', {
                      reference: 'DEMO-TOP-TIER-SCAM-2000',
                      mode: 'DEMONSTRATION',
                      chain: 'ETH',
                      tx_hash: '0x' + 'a'.repeat(64),
                      event_index: 0,
                      max_hops: 8,
                      max_nodes: 1000,
                      max_pages: 5,
                      demo_preset: 'top_tier_scam',
                    });
                    await refresh();
                    created(c.id);
                  } catch (e: any) {
                    setError(e.message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Load Top-Tier Scam Simulation (2,000+ Wallets)
              </button>
            </div>
            <ComplaintIntake api={call} onError={setError} onCreated={created} />
            <details>
              <summary>Advanced transaction input / demonstration</summary>
              <form
                onSubmit={async e => {
                  e.preventDefault();
                  setBusy(true);
                  setError('');
                  const f = new FormData(e.currentTarget);
                  try {
                    const c = await call('/cases', {
                      reference: f.get('reference'),
                      mode,
                      chain: f.get('chain'),
                      tx_hash: mode === 'DEMONSTRATION' ? '0x' + '0'.repeat(64) : f.get('tx_hash'),
                      event_index: Number(f.get('event_index')),
                      max_hops: Number(f.get('max_hops')),
                      max_nodes: Number(f.get('max_nodes')),
                      max_pages: 5,
                      include_internal: f.get('include_internal') === 'on',
                      end_timestamp: f.get('end_time')
                        ? Math.floor(new Date(String(f.get('end_time'))).getTime() / 1000)
                        : null,
                    });
                    await refresh();
                    created(c.id);
                  } catch (e: any) {
                    setError(e.message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <label>
                  Reference
                  <input name="reference" required maxLength={160} />
                </label>
                <label>
                  Mode
                  <select value={mode} onChange={e => setMode(e.target.value)}>
                    <option>INVESTIGATION</option>
                    <option>DEMONSTRATION</option>
                  </select>
                </label>
                <label>
                  Chain
                  <select name="chain" key={mode}>
                    {(mode === 'DEMONSTRATION' ? ['ETH'] : ['ETH', 'POLYGON', 'BSC', 'TRON']).map(c => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                {mode === 'INVESTIGATION' ? (
                  <label>
                    Incident transaction hash
                    <input name="tx_hash" required pattern="(0x)?[a-fA-F0-9]{64}" />
                  </label>
                ) : (
                  <p className="warning">Explicit synthetic fixture. No real-world attribution.</p>
                )}
                <label>
                  Transfer event index (-1 for native transfer)
                  <input name="event_index" type="number" defaultValue={-1} min={-1} required />
                </label>
                <label>
                  Maximum downstream hops
                  <input name="max_hops" type="number" min={1} max={15} defaultValue={5} required />
                </label>
                <label>
                  Maximum addresses
                  <input name="max_nodes" type="number" min={2} max={1000} defaultValue={100} required />
                </label>
                <label>
                  End time (local; optional)
                  <input name="end_time" type="datetime-local" />
                </label>
                <label className="checkbox">
                  <input type="checkbox" name="include_internal" />
                  <span>Include supported EVM internal native transfers (requires callTracer)</span>
                </label>
                <div className="btn-row">
                  <button className="primary" disabled={busy}>
                    Queue investigation
                  </button>
                </div>
              </form>
            </details>
          </div>
        </div>
      )}

      <div className={'workspace ' + (presentationMode ? 'presentation' : '')}>
        {!presentationMode && (
          <aside>
          <div className="section-head">
            <h2>Cases</h2>
            <button onClick={() => refresh().catch(e => setError(e.message))} title="Refresh case list">
              <RefreshCw size={16} strokeWidth={1.5} />
              Refresh
            </button>
          </div>
          <div className="case-list">
            {cases.length === 0 && <p className="muted">No cases recorded yet. Click New Case to begin.</p>}
            {cases.map(c => (
              <button
                className={'case ' + (selected === c.id ? 'chosen' : '')}
                key={c.id}
                onClick={() => setSelected(c.id)}
              >
                <strong>{c.reference}</strong>
                <small>
                  {c.mode} · {c.status}
                </small>
              </button>
            ))}
          </div>

          {result && (
            <>
              <h3>Node filters</h3>
              <div className="filter-chips">
                {ALL_NODE_TYPES.map(t => {
                  const visible = !hiddenNodeTypes.has(t);
                  return (
                    <button
                      key={t}
                      className={'filter-chip ' + (visible ? 'active' : '')}
                      onClick={() =>
                        setHiddenNodeTypes(prev => {
                          const next = new Set(prev);
                          if (next.has(t)) next.delete(t);
                          else next.add(t);
                          return next;
                        })
                      }
                    >
                      <span className="legend-swatch" style={{background: NODE_COLORS[t]}} />
                      {NODE_TYPE_LABELS[t]}
                    </button>
                  );
                })}
              </div>

              <h3>Findings ({result.findings.length})</h3>
              {result.findings.length === 0 ? (
                <p className="muted">No rule findings for preserved events.</p>
              ) : (
                <div className="case-list">
                  {result.findings.map((f, idx) => (
                    <button
                      key={idx}
                      className={'case ' + (focusedFindingIdx === idx ? 'chosen' : '')}
                      onClick={() => setFocusedFindingIdx(prev => (prev === idx ? null : idx))}
                    >
                      <strong>{f.rule}</strong>
                      <small>{f.classification}</small>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </aside>
        )}

        <main>
          {detail && (
            <section ref={detailRef} className="inspection-panel" aria-live="polite">
              <div className="inspection-head">
                <h3>Inspection result</h3>
                <button onClick={() => setDetail(null)}>
                  <X size={16} strokeWidth={1.5} />
                  Close
                </button>
              </div>
              <EvidenceInspection detail={detail} />
            </section>
          )}

          {!active ? (
            <div className="empty">
              <h2>Select or open an investigation</h2>
              <p>Results appear only from a persisted case. Missing evidence stays unavailable.</p>
              <div className="btn-row">
                <button className="primary" onClick={() => setShowNewCase(true)}>
                  <Plus size={16} strokeWidth={1.5} />
                  New Case
                </button>
              </div>
            </div>
          ) : (
            <>
              {active.error && <p className="error">{active.error}</p>}

              {isRunning && (
                <section className="case-outcome" aria-live="polite">
                  <h3>Investigation running in background</h3>
                  <p>
                    {active.progress?.phase || 'Waiting for a worker'} · {active.progress?.saved_responses || 0} provider responses · {result?.edges.length || 0} transfers · slice {active.progress?.slices || 0}
                  </p>
                  {active.progress?.retry_at && (
                    <p>Next retry: {new Date(active.progress.retry_at * 1000).toLocaleTimeString()}</p>
                  )}
                  <button
                    onClick={async () => {
                      await action(`/cases/${active.id}/cancel`, {});
                      setSelected(null);
                      await refresh();
                    }}
                  >
                    Cancel investigation
                  </button>
                </section>
              )}

              {result ? (
                <>
                  {!presentationMode && (
                    <section className="kpi-grid" aria-label="Case summary metrics">
                      <div className="kpi-card">
                        <p className="kpi-label">Traced amount</p>
                        <p className="kpi-value">
                          {formatUnits(result.principal_raw, result.decimals ?? 18)}
                        </p>
                        <p className="kpi-sub">
                          {result.asset || 'native'} ({result.decimals ?? 18} decimals)
                        </p>
                      </div>
                      <div className="kpi-card">
                        <p className="kpi-label">Addresses examined</p>
                        <p className="kpi-value">{result.nodes.length}</p>
                        <p className="kpi-sub">Observed in scope</p>
                      </div>
                      <div className="kpi-card">
                        <p className="kpi-label">Observed transfers</p>
                        <p className="kpi-value">{result.edges.length}</p>
                        <p className="kpi-sub">
                          Hops {mappedGraph.minHop}–{mappedGraph.maxHop}
                        </p>
                      </div>
                      <div className="kpi-card">
                        <p className="kpi-label">Exits / Boundaries</p>
                        <p className="kpi-value">
                          {result.exits.length} / {result.boundaries.length}
                        </p>
                        <p className="kpi-sub">
                          {result.exits.length > 0 ? 'VASP reached' : 'Unresolved'}
                        </p>
                      </div>
                    </section>
                  )}

                  <div className={'graph-split ' + (hasInspector ? 'with-inspector' : '')}>
                    <div className="graph-panel">
                      <div className="graph-toolbar">
                        <div className="btn-row" style={{margin: 0}}>
                          <button
                            className={viewMode === '3D' ? 'primary' : ''}
                            onClick={() => setViewMode(v => (v === '3D' ? '2D' : '3D'))}
                          >
                            {viewMode === '3D' ? '2D View' : '3D View'}
                          </button>
                          {viewMode === '3D' && (
                            <button onClick={() => setResetViewTrigger(t => t + 1)}>
                              <RotateCcw size={16} strokeWidth={1.5} />
                              Recenter
                            </button>
                          )}
                          <button
                            disabled={busy || isRunning}
                            onClick={() =>
                              action(`/cases/${active.id}/evidence/export`, {}, `${active.mode}_${active.id}_evidence.json`)
                            }
                          >
                            <Download size={16} strokeWidth={1.5} />
                            Export
                          </button>
                          <a
                            target="_blank"
                            rel="noreferrer"
                            href={(import.meta.env.VITE_API_URL || '') + `/api/v1/cases/${active.id}/report.pdf`}
                          >
                            PDF Report
                          </a>
                          <a
                            target="_blank"
                            rel="noreferrer"
                            href={(import.meta.env.VITE_API_URL || '') + `/api/v1/cases/${active.id}/report`}
                          >
                            HTML Report
                          </a>
                        </div>
                      </div>

                      {mappedGraph.nodes.length === 0 ? (
                        <div className="empty">
                          <p>No transfers recorded for this case yet.</p>
                        </div>
                      ) : viewMode === '3D' ? (
                        <ForensicCanvas3D
                          nodes={mappedGraph.nodes}
                          edges={mappedGraph.edges}
                          hiddenNodeTypes={hiddenNodeTypes}
                          focusedNodeIds={focusedNodeIds}
                          visibleHop={visibleHop}
                          selectedNodeId={selectedNode?.id || null}
                          selectedEdgeId={selectedEdge?.id || null}
                          onSelectNode={node => {
                            setSelectedEdge(null);
                            setSelectedNode(node);
                          }}
                          onSelectEdge={edge => {
                            setSelectedNode(null);
                            setSelectedEdge(edge);
                          }}
                          resetViewTrigger={resetViewTrigger}
                          onDeselect={() => {
                            setSelectedNode(null);
                            setSelectedEdge(null);
                          }}
                          isPlaying={isPlaying}
                          playbackSpeed={playbackSpeed}
                          replayTrigger={replayTrigger}
                          autoCamera={autoCamera}
                          onUserCameraControl={() => setAutoCamera(false)}
                          onPlaybackComplete={() => {
                            setIsPlaying(false);
                            setPlaybackDone(true);
                          }}
                          onHopProgress={setPlaybackHop}
                          presentationMode={false}
                        />
                      ) : (
                        <TransferGraph
                          nodes={result.nodes}
                          edges={result.edges.filter(e => e.hop_number <= visibleHop)}
                        />
                      )}

                      {viewMode === '3D' && mappedGraph.nodes.length > 0 && (
                        <div className="replay-bar" aria-label="3D tree replay controls">
                          <button
                            className="primary"
                            onClick={() => {
                              if (!isPlaying && (replayTrigger === 0 || playbackDone)) {
                                setVisibleHop(mappedGraph.maxHop);
                                setPlaybackDone(false);
                                setAutoCamera(true);
                                setReplayTrigger(t => t + 1);
                                setIsPlaying(true);
                              } else {
                                setIsPlaying(p => !p);
                              }
                            }}
                          >
                            {isPlaying ? <Pause size={16} strokeWidth={1.5} /> : <Play size={16} strokeWidth={1.5} />}
                            {isPlaying ? 'Pause' : playbackDone ? 'Replay' : 'Play'}
                          </button>
                          <button
                            onClick={() => {
                              setVisibleHop(mappedGraph.maxHop);
                              setPlaybackDone(false);
                              setAutoCamera(true);
                              setReplayTrigger(t => t + 1);
                              setIsPlaying(true);
                            }}
                          >
                            <RotateCcw size={16} strokeWidth={1.5} />
                            Replay
                          </button>
                          <select
                            aria-label="Playback speed"
                            value={playbackSpeed}
                            onChange={e => setPlaybackSpeed(Number(e.target.value) as 0.5 | 1 | 2 | 4)}
                          >
                            <option value={0.5}>0.5x</option>
                            <option value={1}>1x</option>
                            <option value={2}>2x</option>
                            <option value={4}>4x</option>
                          </select>
                          <button
                            className={autoCamera ? 'primary' : ''}
                            onClick={() => setAutoCamera(a => !a)}
                          >
                            Auto-Camera: {autoCamera ? 'On' : 'Off'}
                          </button>
                          <button onClick={enterPresentation}>
                            <Maximize2 size={16} strokeWidth={1.5} />
                            Present
                          </button>
                        </div>
                      )}

                      {mappedGraph.maxHop > mappedGraph.minHop && (
                        <div className="hop-bar">
                          <span>
                            Hops {mappedGraph.minHop} → {visibleHop} (max {mappedGraph.maxHop})
                          </span>
                          <input
                            type="range"
                            min={mappedGraph.minHop}
                            max={mappedGraph.maxHop}
                            step={1}
                            value={visibleHop}
                            onChange={e => setVisibleHop(Number(e.target.value))}
                            aria-label="Filter visible hops"
                          />
                          <button
                            onClick={() => setVisibleHop(v => Math.max(mappedGraph.minHop, v - 1))}
                            disabled={visibleHop <= mappedGraph.minHop}
                          >
                            -1
                          </button>
                          <button
                            onClick={() => setVisibleHop(v => Math.min(mappedGraph.maxHop, v + 1))}
                            disabled={visibleHop >= mappedGraph.maxHop}
                          >
                            +1
                          </button>
                          <button
                            onClick={() => setVisibleHop(mappedGraph.maxHop)}
                            disabled={visibleHop === mappedGraph.maxHop}
                          >
                            All
                          </button>
                        </div>
                      )}
                    </div>

                    {hasInspector && (
                      <aside className="inspector-drawer" aria-label="Selected item inspector">
                        {selectedNode && (
                          <>
                            <div className="inspection-head">
                              <h4>Selected address</h4>
                              <button onClick={() => setSelectedNode(null)}>
                                <X size={16} strokeWidth={1.5} />
                              </button>
                            </div>
                            <dl>
                              <dt>Address</dt>
                              <dd className="address">{selectedNode.address}</dd>
                              <dt>Classification</dt>
                              <dd>{NODE_TYPE_LABELS[selectedNode.type]}</dd>
                              <dt>Observed hop</dt>
                              <dd>{selectedNode.hop_number}</dd>
                              <dt>Attributed inflow</dt>
                              <dd>
                                {selectedNode.amount} {selectedNode.asset} ({selectedNode.attributed_raw} raw)
                              </dd>
                              <dt>Transfers</dt>
                              <dd>
                                {selectedNode.inboundCount} in · {selectedNode.outboundCount} out
                              </dd>
                              <dt>Attribution / boundary</dt>
                              <dd>
                                {selectedNode.exit
                                  ? `${selectedNode.exit.name} (${selectedNode.exit.kind})`
                                  : selectedNode.boundary
                                  ? `${selectedNode.boundary.kind} (${selectedNode.boundary.status})`
                                  : 'Unattributed'}
                              </dd>
                            </dl>
                            {selectedNode.findings.length > 0 && (
                              <>
                                <h4>Linked findings</h4>
                                {selectedNode.findings.map((f, i) => (
                                  <p key={i} className="muted">
                                    <strong>{f.rule}:</strong> {f.explanation}
                                  </p>
                                ))}
                              </>
                            )}
                            {selectedNode.evidence_ids.length > 0 && (
                              <div className="btn-row">
                                {selectedNode.evidence_ids.map(eid => (
                                  <button key={eid} onClick={() => action(`/cases/${active.id}/evidence/${eid}`)}>
                                    Inspect {short(eid)}
                                  </button>
                                ))}
                              </div>
                            )}
                          </>
                        )}

                        {selectedEdge && (
                          <>
                            <div className="inspection-head">
                              <h4>Selected transfer</h4>
                              <button onClick={() => setSelectedEdge(null)}>
                                <X size={16} strokeWidth={1.5} />
                              </button>
                            </div>
                            <dl>
                              <dt>From → To</dt>
                              <dd className="address">
                                {selectedEdge.from} → {selectedEdge.to}
                              </dd>
                              <dt>Hop number</dt>
                              <dd>{selectedEdge.hop_number}</dd>
                              <dt>Observed amount</dt>
                              <dd>
                                {selectedEdge.amount} ({selectedEdge.asset})
                              </dd>
                              <dt>Attributed upper bound</dt>
                              <dd>{exact(selectedEdge.attributed_raw, selectedEdge.decimals)}</dd>
                              <dt>Transaction hash</dt>
                              <dd className="address">{selectedEdge.tx_hash}</dd>
                              <dt>Timestamp</dt>
                              <dd>{new Date(selectedEdge.timestamp * 1000).toISOString()}</dd>
                            </dl>
                            <div className="btn-row">
                              <button onClick={() => action(`/cases/${active.id}/evidence/${selectedEdge.evidence_id}`)}>
                                Inspect evidence {short(selectedEdge.evidence_id)}
                              </button>
                            </div>
                          </>
                        )}
                      </aside>
                    )}
                  </div>
                </>
              ) : (
                !isRunning && (
                  <div className="empty">
                    <p>No trace result persisted yet for this case.</p>
                  </div>
                )
              )}

              <nav className="action-bar" aria-label="Case actions">
                {!isRunning && (
                  <button
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        const next = await call(`/cases/${active.id}/rerun`, {});
                        created(next.id);
                      } catch (e: any) {
                        setError(e.message);
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    <RotateCcw size={16} strokeWidth={1.5} />
                    Rerun fresh
                  </button>
                )}
                {active.progress?.paused_for_budget && (
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await call(`/cases/${active.id}/resume`, {});
                        setPollVersion(v => v + 1);
                      } catch (e: any) {
                        setError(e.message);
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    <Play size={16} strokeWidth={1.5} />
                    Resume
                  </button>
                )}
                <button onClick={() => action(`/cases/${active.id}/audit`)}>
                  <History size={16} strokeWidth={1.5} />
                  Audit history
                </button>
                <button onClick={() => action(`/cases/${active.id}/copilot/chat`, {message: 'Summarize preserved findings'})}>
                  <FileText size={16} strokeWidth={1.5} />
                  Evidence summary
                </button>
                <button
                  disabled={active.mode !== 'INVESTIGATION' || !result || isRunning}
                  onClick={() => action(`/cases/${active.id}/replay`, {})}
                >
                  <RotateCcw size={16} strokeWidth={1.5} />
                  Replay
                </button>
                <label className="file-btn">
                  <Upload size={16} strokeWidth={1.5} />
                  <span>Verify export</span>
                  <input
                    className="sr-only"
                    type="file"
                    accept="application/json"
                    onChange={async e => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      try {
                        if (f.size > 20_000_000) throw new Error('File exceeds 20 MB');
                        const bundle = JSON.parse(await f.text());
                        await action(`/cases/${active.id}/evidence/verify`, {
                          export_id: bundle.manifest.export_id,
                          manifest: bundle.manifest,
                          files: bundle.files,
                        });
                      } catch (e: any) {
                        setError(e.message);
                      }
                      e.target.value = '';
                    }}
                  />
                </label>
              </nav>

              {result && (
                <>
                  <p className="muted">{result.attribution_explanation}</p>
                  {result.limitations.length > 0 && (
                    <section className="warning">
                      <h3>Coverage and limitations</h3>
                      <ul>
                        {result.limitations.map(s => (
                          <li key={s}>{s}</li>
                        ))}
                      </ul>
                    </section>
                  )}
                  {Boolean(result.stopped_branches?.length) && (
                    <details>
                      <summary>Where tracing stopped ({result.stopped_branches?.length})</summary>
                      {result.stopped_branches?.map((b: any, i: number) => (
                        <article key={i}>
                          <strong>{b.code.replaceAll('_', ' ')}</strong>
                          <p className="address">{b.address}</p>
                          <p>{b.explanation}</p>
                          {b.event_id && <small className="address">Transfer: {b.event_id}</small>}
                        </article>
                      ))}
                    </details>
                  )}

                  <details open>
                    <summary>Observed transfer ledger ({result.edges.length})</summary>
                    <div className="table">
                      <table>
                        <thead>
                          <tr>
                            <th>Hop</th>
                            <th>From → To</th>
                            <th>Observed amount / asset</th>
                            <th>Attributed upper bound</th>
                            <th>Evidence</th>
                          </tr>
                        </thead>
                        <tbody>
                          {result.edges.map(e => (
                            <tr key={e.id}>
                              <td>{e.hop_number}</td>
                              <td title={e.from + ' → ' + e.to}>
                                <span className="address">
                                  {short(e.from)} → {short(e.to)}
                                </span>
                                <small className="address" title={e.id}>
                                  Event: {e.id}
                                </small>
                                <small className="address">
                                  {short(e.tx_hash)} · {new Date(e.timestamp * 1000).toISOString()}
                                </small>
                              </td>
                              <td>
                                {e.amount}
                                <small>{e.asset}</small>
                              </td>
                              <td>{exact(e.attributed_raw, e.decimals)}</td>
                              <td>
                                <button onClick={() => action(`/cases/${active.id}/evidence/${e.evidence_id}`)}>
                                  Inspect
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>

                  <h3>Sourced off-ramps</h3>
                  {result.exits.length ? (
                    result.exits.map(x => (
                      <article key={x.id}>
                        <strong>{x.name}</strong>
                        <p className="address">{x.address}</p>
                        <p>
                          <a href={x.source} target="_blank" rel="noreferrer">
                            Attribution source
                          </a>
                        </p>
                        <p>
                          Customer identity: {x.customer_identity}. Verified {x.verified_at}.
                        </p>
                        <button
                          onClick={() =>
                            action(`/cases/${active.id}/notice-draft`, {label_id: x.id}, `${active.id}_unsigned_draft.json`)
                          }
                        >
                          Prepare unsigned request draft
                        </button>
                      </article>
                    ))
                  ) : (
                    <p className="muted">No sourced exchange endpoint established. KYC/customer identity is unavailable.</p>
                  )}
                </>
              )}

              <CaseWorkflow
                key={active.id}
                api={call}
                onError={setError}
                caseId={active.id}
                status={active.status}
                mode={active.mode}
                role={user.role}
                onCreated={created}
              />

              <details>
                <summary>Investigator annotation, evidence attachment &amp; CCTP v1 compare</summary>
                <h3>Investigator annotation</h3>
                <form
                  onSubmit={async e => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    await action(`/cases/${active.id}/annotations`, {
                      text: f.get('text'),
                      classification: f.get('classification'),
                      evidence_ids: String(f.get('evidence_ids') || '')
                        .split(',')
                        .map(s => s.trim())
                        .filter(Boolean),
                    });
                  }}
                >
                  <label>
                    Classification
                    <select name="classification">
                      <option>observation</option>
                      <option>inference</option>
                      <option>exchange_confirmed_identity</option>
                    </select>
                  </label>
                  <label>
                    Evidence IDs (comma separated)
                    <input name="evidence_ids" />
                  </label>
                  <label>
                    Note
                    <textarea name="text" required maxLength={4000} />
                  </label>
                  <div className="btn-row">
                    <button disabled={busy}>Record annotation</button>
                  </div>
                </form>

                <h3>Attach external evidence (UTF-8 text)</h3>
                <form
                  onSubmit={async e => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    const file = f.get('file') as File;
                    if (file.size > 5_000_000) {
                      setError('Attachment exceeds 5 MB');
                      return;
                    }
                    await action(`/cases/${active.id}/evidence/attach`, {
                      filename: file.name,
                      content: await file.text(),
                      kind: f.get('kind'),
                      source_description: f.get('source'),
                    });
                  }}
                >
                  <label>
                    Source and acquisition details
                    <textarea name="source" minLength={10} required />
                  </label>
                  <label>
                    Kind
                    <select name="kind">
                      <option>external_document</option>
                      <option>exchange_response</option>
                    </select>
                  </label>
                  <label>
                    File (UTF-8 text or JSON)
                    <input name="file" type="file" accept="text/plain,application/json" required />
                  </label>
                  <div className="btn-row">
                    <button disabled={busy}>Preserve submission</button>
                  </div>
                </form>

                <h3>Compare preserved CCTP v1 crossing</h3>
                <form
                  onSubmit={async e => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    await action(`/cases/${active.id}/bridge-links`, {
                      destination_case_id: f.get('destination_case_id'),
                      source_evidence_id: f.get('source_evidence_id'),
                      destination_evidence_id: f.get('destination_evidence_id'),
                    });
                  }}
                >
                  {['destination_case_id', 'source_evidence_id', 'destination_evidence_id'].map(n => (
                    <label key={n}>
                      {n.replaceAll('_', ' ')}
                      <input name={n} required />
                    </label>
                  ))}
                  <div className="btn-row">
                    <button disabled={busy}>Compare preserved protocol messages</button>
                  </div>
                </form>
              </details>
            </>
          )}
        </main>
      </div>
    </div>
  );
}

function TransferGraph({nodes, edges}: {nodes: string[]; edges: TraceEvent[]}) {
  const visible = nodes.slice(0, 60);
  const cols = 5;
  const colW = 200;
  const rowH = 132;
  const marginX = 110;
  const marginY = 64;
  const positions = new Map(
    visible.map((n, i) => [n, {x: marginX + (i % cols) * colW, y: marginY + Math.floor(i / cols) * rowH}]),
  );
  const svgW = marginX * 2 + (cols - 1) * colW;
  const svgH = Math.max(200, marginY + Math.ceil(Math.max(visible.length, 1) / cols) * rowH);

  return (
    <div className="graph">
      <svg
        role="img"
        aria-label="Observed transfers between case addresses"
        viewBox={`0 0 ${svgW} ${svgH}`}
        style={{minHeight: Math.min(svgH, 480)}}
      >
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="14" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#79a6bf" />
          </marker>
        </defs>
        {edges.map(e => {
          const a = positions.get(e.from);
          const b = positions.get(e.to);
          if (!a || !b) return null;
          const sameRow = Math.abs(a.y - b.y) < 1;
          const dist = Math.hypot(b.x - a.x, b.y - a.y);
          const curveLift = sameRow && dist > colW + 10 ? -48 : -24;
          const mx = (a.x + b.x) / 2;
          const my = Math.min(a.y, b.y) + curveLift;
          return (
            <path
              key={e.id}
              d={`M${a.x},${a.y} Q${mx},${my} ${b.x},${b.y}`}
              stroke="#79a6bf"
              strokeWidth={1.5}
              strokeOpacity={0.75}
              fill="none"
              markerEnd="url(#arrow)"
            >
              <title>
                {e.id}: {e.amount} {e.asset}
              </title>
            </path>
          );
        })}
        {visible.map(n => {
          const p = positions.get(n)!;
          return (
            <g key={n}>
              <circle cx={p.x} cy={p.y} r={7} fill="#d1b782" stroke="#18181b" strokeWidth={2} />
              <rect x={p.x - 68} y={p.y + 14} width={136} height={20} rx={4} fill="#111113" fillOpacity={0.9} />
              <text
                x={p.x}
                y={p.y + 28}
                textAnchor="middle"
                fill="#ede8de"
                fontSize={10}
                fontFamily="JetBrains Mono, ui-monospace, monospace"
              >
                {short(n)}
              </text>
              <title>{n}</title>
            </g>
          );
        })}
      </svg>
      {nodes.length > 60 && (
        <p className="muted">Graph preview shows 60 addresses; the complete event ledger is below.</p>
      )}
    </div>
  );
}

function EvidenceInspection({detail}: {detail: any}) {
  const content = detail?.content;
  if (!content) return <pre>{JSON.stringify(detail, null, 2)}</pre>;
  const query = content.query || {};
  const receipt = content.response?.result;
  return (
    <article>
      <h4>Preserved evidence record</h4>
      <p className="address">Evidence ID: {detail.id}</p>
      <dl>
        <dt>Source</dt>
        <dd>{query.provider || content.source_description || 'Submitted or demonstration record'}</dd>
        <dt>Retrieved / submitted</dt>
        <dd>
          {content.retrieved_at || content.submitted_at
            ? new Date((content.retrieved_at || content.submitted_at) * 1000).toLocaleString()
            : 'Not recorded in this record'}
        </dd>
        <dt>Request</dt>
        <dd>{query.payload?.method || query.parameters?.action || query.public_path || content.kind || 'See original record'}</dd>
        <dt>HTTP response</dt>
        <dd>{content.status ?? 'Not applicable'} — this describes delivery, not whether a blockchain transaction succeeded.</dd>
        {receipt?.transactionHash && (
          <>
            <dt>Transaction</dt>
            <dd className="address">{receipt.transactionHash}</dd>
            <dt>On-chain execution</dt>
            <dd>{receipt.status === '0x1' ? 'Succeeded' : receipt.status === '0x0' ? 'Failed' : 'Not established by this field'}</dd>
            <dt>Block</dt>
            <dd>{receipt.blockNumber ? String(parseInt(receipt.blockNumber, 16)) : 'Unavailable'}</dd>
            <dt>Recorded event logs</dt>
            <dd>{receipt.logs?.length ?? 0}</dd>
          </>
        )}
        {content.authenticity && (
          <>
            <dt>Submission authenticity</dt>
            <dd>{content.authenticity}</dd>
          </>
        )}
      </dl>
      <p className="muted">
        This is a preserved provider response or submission. Integrity checks detect changed bytes; they do not establish ownership or prove the source is truthful.
      </p>
      <details>
        <summary>Inspect original technical record</summary>
        <pre>{JSON.stringify(detail, null, 2)}</pre>
      </details>
    </article>
  );
}
````

## File: new-ui/src/App.tsx
````typescript
export { default } from "./InvestigationApp";
````

## File: README.md
````markdown
# TraceX

An evidence-linked crypto investigation prototype, intended to support investigator-controlled evaluation. It is not certified, independently validated, or approved for real cases.

## Active implementation

The public entrypoints are `backend/main.py` → `backend/investigation/application.py` and `new-ui/src/App.tsx` → `InvestigationApp.tsx`. They use a single persisted case, authenticated server sessions, per-case permissions, a durable worker queue, captured provider evidence, and server-retained export manifests. The assistant is a deterministic evidence summary: **no LLM is used by this active application**.

The former prototype routers, browser login, sample dashboard, 3D workstation, seeded attribution database and mock copilot remain historical source, but are not mounted by these entrypoints. The production backend image includes only the new service. Do not run legacy seeding scripts or old service launchers. Old documentation and tests may describe retired behavior; see [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) for current scope.

## Local development (PowerShell, Python 3.11, Node 22)

Keep an existing private `.env`; copy `.env.example` only when creating a new configuration. Set `COOKIE_SECURE=false` only for loopback HTTP development. Never use shared default credentials.

```powershell
python -m venv .venv-investigation
.venv-investigation/Scripts/python.exe -m pip install --require-hashes -r backend/requirements-test.txt
.venv-investigation/Scripts/python.exe scripts/manage_users.py investigator --role ADMIN
.venv-investigation/Scripts/python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

In a second terminal, from the repository root:

```powershell
.venv-investigation/Scripts/python.exe -m backend.investigation.worker
```

In a third terminal:

```powershell
cd new-ui
npm ci
npm run dev
```

Visit http://127.0.0.1:3000. The Vite proxy keeps API calls and cookies on the same origin. Login using the provisioned account. Explicit DEMONSTRATION mode uses a labeled ETH fixture without provider credentials. INVESTIGATION mode fails or reports partial coverage when providers are unavailable; it never substitutes demo data.

## Providers and tracing

- ETH, Polygon and BSC: configure the corresponding `ETH_RPC_URL`, `POLYGON_RPC_URL`, or `BSC_RPC_URL`, plus `ETHERSCAN_API_KEY`. Historical discovery uses Etherscan V2; transfers are decoded from receipts and token decimals are queried at the event block. Provider plan coverage and archive access may be necessary.
- TRON: TronGrid confirmed transaction endpoints, with optional `TRONGRID_API_KEY`, decode TRX and TRC-20 transfers separately. Same-block downstream ordering is conservatively excluded.
- Start with a reported wallet and approximate incident details, or choose **I have a transaction reference** and supply only the reference, chain and transaction hash. Confirm a decoded payment. The event index is selected automatically; manual indices remain an advanced option. Each investigation follows one selected asset.
- Amounts use integer base units and decimal formatting, not floating-point currency totals. Downstream allocation is explicitly a tracked-funds-first upper-bound hypothesis. It does not establish ownership or criminality. Gas, rebases and arbitrary token behavior remain outside the accounting model. Optional internal EVM transfers and narrowly supported swap/bridge continuations are described below.
- Hop, node, page and event limits are enforced. Provider time limits yield to another background work slice, reusing preserved responses. Missing discovery, unsupported movements and exhausted overall resource limits remain explicit partial coverage. An exchange label is not proof of a customer's KYC identity or account balance.
- CCTP **v1 only**: configure operator-reviewed `CCTP_V1_TRANSMITTERS` JSON mapping each supported EVM chain to `{"address":"0x…","domain":0}` using independently checked protocol deployments. The bridge-link endpoint/UI compares preserved source and destination receipt events by exact protocol message fields. The separate continuation route additionally requires reviewed messenger/token configuration and matching burn/mint evidence, as described below. Destination discovery and universal cross-chain tracing are not implemented. Missing proof remains unresolved.

All provider queries disclose requested addresses/transaction hashes, filters, and your server IP to the configured RPC operator, Etherscan, or TronGrid. No external LLM receives case data. The UI loads no external fonts. Use an appropriate network and provider agreement for sensitive data.

## Evidence, attribution and administration

Original HTTP entity bytes (after transport decompression), parsed responses, retrieval times, chain/block details, provider host and query inputs are retained. Credential-bearing RPC paths and API keys are excluded. UTF-8 external documents can be attached; submissions are marked unverified until reviewed. Binary document ingestion is not implemented.

Exports contain actual serialized investigation, evidence and audit files, hashes and a manifest retained in the database. Verification rejects missing, extra or altered files and a changed manifest. Offline replay reconstructs supported investigations from retained provider records and the label snapshot without network requests. A hash verifies byte integrity, not truth. Database administrators can still alter the trust store: use restricted access, encrypted backups and an independently protected/WORM manifest archive for stronger custody guarantees.

The API schema is at `/docs`. Mutations require the login cookie and `X-CSRF-Token` returned by login or `/api/v1/auth/me`. Roles are INVESTIGATOR (own cases), SUPERVISOR (all cases and reviewed identity annotations), ADMIN (all cases, labels, retention). Account creation is a local operator command; no public registration exists.

- `POST /api/v1/labels`: ADMIN-reviewed address, source URL, verification date, jurisdiction, compliance contact and confidence basis. No labels are automatically populated. URLs are provenance references, not automatic source validation.
- Case `/annotations`: distinguish observation, inference and supervisor-reviewed exchange-confirmed identity with attached exchange-response evidence.
- Case `/notice-draft`: unsigned structured draft naming only the selected sourced exchange. Legal authority and BSA certificate preparation fields remain incomplete until reviewed by qualified people. No agency endorsement, freeze authority or admissibility guarantee is generated.
- Case `/retention`: ADMIN may explicitly set/release a hold with a reason; every case is held by default.
- Case `/purge`: ADMIN, released hold, terminal case, exact `confirm_case_id`, reason; `dry_run` defaults true. Explicit false deletes active case records, evidence and trusted exports, retaining a system audit tombstone. Backups and previous downloaded exports require separate authorized retention procedures. Cross-case bridge references can become unavailable after deletion.

Audit records include operator, inputs, filters, software version, label snapshot, annotations and exports. They are hashed records, not signed append-only custody proofs. Current retention is operator-driven, not an automatic statutory retention policy.

## Private Docker deployment

Use Docker Compose v2 with include support. Set `POSTGRES_PASSWORD` (URL-safe generated password), explicit `ALLOWED_ORIGINS`, provider variables and `COOKIE_SECURE=true` for production TLS. The frontend binds loopback port 3000; backend/database have no host-published ports. Put a TLS reverse proxy in front of the frontend for production; for loopback-only HTTP testing set secure cookies false.

```powershell
docker compose up --build -d
docker compose exec backend python scripts/manage_users.py investigator --role ADMIN
```

`/api/health` checks database connectivity; `/api/readiness` additionally checks a recent worker heartbeat. Monitor both: an API health check alone does not imply tracing is operational. PostgreSQL stores queued/running jobs; abandoned leases are reclaimed with at most three attempts. Configure protected database backups and monitor disk growth. There is no automatic encryption-at-rest configuration or multi-worker load-test certification.

## Verification

```powershell
.venv-investigation/Scripts/python.exe -m pytest -q
cd new-ui
npm run build
npm audit
```

The default pytest suite covers the active investigation service. Retired prototype tests are not silently asserted to pass. Controlled fixtures test accounting, causal scope, boundaries, chain decoding, protocol matching, offline replay, authorization, evidence alteration, recovery and retention. Live chain-provider acceptance tests, independently verified case studies and external legal/security review are still required before sensitive case use.

## Skip login during local development

Set `TRACEX_DEV_AUTH_BYPASS=true` in your private `.env`, restart the backend, and open http://127.0.0.1:3000. The workspace opens automatically as `local-developer` (ADMIN), without cookies or a password. A development indicator replaces Sign out. Existing cases are visible to this local administrator; new cases and audit entries identify `local-developer`.

This requires both a loopback peer and a loopback request hostname; remote origins cannot activate it. CSRF tokens remain required for mutations. Run uvicorn bound to `127.0.0.1` without an externally exposed reverse proxy. Docker Compose does not forward this development switch. Set it back to `false` and restart to restore ordinary login. This flag does not change demonstration/investigation data modes.

## Complaint-to-VASP workflow (2026-11-18 update)

The default intake now accepts a reported wallet, chain, approximate local incident time, window (1–168 hours either side), native asset or exact token contract, optional reported amount and optional transaction hash. Candidate transfers are decoded from preserved provider responses. Amount differences remain visible. The officer explicitly confirms a candidate; the case stores its selection and evidence, and tracing rejects a changed root transfer. The old event-index form is retained under Advanced transaction input / demonstration.

The authenticated `/api/v1/complaints` endpoint also accepts `source_system=authorized_import` and `external_reference`. This is a generic authorised intake contract, **not an approved or connected NCRP/SAHYOG integration**. No external complaint-system data is accessed or sent. Their actual integration requires approved access, schemas, credentials and acceptance tests.

### Reviewed registry and VASP results

The registry editor requires provenance text, source URL, service identity, chain/address, jurisdiction, compliance contact, contact source, verification dates and confidence basis. Each save appends a hashed historical version; revocation excludes the entry from new traces without rewriting old results. Reviewers remain responsible for verifying the source and contact. No fabricated registry is bundled.

VASP discovery lists all reached reviewed endpoints, their attributed amounts, evidence and causal allocation paths. Nearest means the fewest supported downstream transfers within the examined scope. Paths are carried through attributed lots rather than reconstructed from an unrelated shortest path. Legacy results without allocation paths need a new run. VASP discovery does not identify customers, guarantee the currently held balance, or measure recovery.

### Supported movement expansion

- **Internal EVM native transfers:** opt in through Advanced transaction input. Requires `debug_traceTransaction` with Geth-compatible `callTracer` and Etherscan internal-history access. Successful CALL/CREATE/CREATE2/SELFDESTRUCT value movements are decoded; reverted subtrees and DELEGATECALL values are excluded. The provider may not support these methods. TRON internal transfers remain unsupported.
- **Direct Uniswap v2 swaps:** configure `V2_POOL_REGISTRY` as a JSON object keyed by chain and lower-case pool address. Each entry requires `token0`, `token1`, `source` and `verified_at`. Operators must verify deployments/tokens; no guessed pools are installed. The supported route has one registered pool swap and exact input/output transfer evidence returning to the same wallet. Routed, multi-pool, flash, fee-on-transfer and ambiguous cases are rejected. A separate continuation is capped using a proportional output upper bound, rounded up by at most one base unit. This model is an inference, not ownership proof.
- **CCTP v1 continuation:** extend each reviewed `CCTP_V1_TRANSMITTERS` entry with `messenger` and `token` as well as `address` and `domain`. Exact transmitter message correspondence, reviewed token messengers, a unique attributed token burn and an exact destination mint are required. The continuation carries only the attributed burn amount and verifies the destination decimals. The officer supplies a destination case and both receipt evidence IDs; destination discovery is not automatic. CCTP v2, other bridges, non-EVM destinations and ambiguous crossings remain unsupported.

Continuation cases preserve supporting records and parent references. Never sum parent and continuation principals as separate losses. Separate branches may overlap; child cases are investigative continuations, not an automatically deduplicated cross-case loss ledger.

### Monitoring, workflow and reporting

Enable periodic monitoring on a completed investigation without an end-time cutoff. The existing worker schedules separate follow-up cases, preserving prior results. Checks default to 300 seconds (minimum 60), use confirmed provider data and retain original tracing limits. Alerts are in-app only: newly observed transfer, reached sourced VASP, unavailable provider, changed coverage and limited monitoring scope. They are not risk scores. Duplicate transfer/VASP notifications are suppressed. Monitoring is not instant streaming, a complete chain index, or a reorganisation-proof surveillance feed. Pause it explicitly when no longer needed; provider quotas and data volume apply.

Supervisors can assign cases to provisioned users and record reviews against a result hash. Printable HTML reports include scope, transfer ledger, sourced endpoints, recommendations and supervisor reviews; they are unsigned and not certified legal documents. The browser can print/save a report. The evidence bundle remains the preservation artifact. Live operational metrics report run counts, partial/unresolved results, worker durations and replay checks, not unmeasured accuracy or recovery.

### Evaluation

Run `python scripts/evaluate_investigations.py dataset.json --output measurements.json`. The input is a list with `expected_vasp_ids`, `predicted_vasp_ids`, optional measured `seconds_to_first_vasp`, `manual_baseline_seconds`, `replay_matches`, `validation_kind`, `ground_truth_source` and `reviewer`. The evaluator reports endpoint precision/recall, false attributions, missed endpoints, unresolved cases, available timings and replay agreement. Controlled fixtures do not establish real-world performance. Fraud-risk detection requires a separate labelled evaluation; no fraud score has been deployed.


## Background continuation and simpler intake (2026-11-19)

Tracing version **3.1** adds durable provider-response checkpoints. A normal 180-second provider work slice requeues automatically and reuses hash-checked responses. The chronological ledger is reconstructed from those responses on each slice; it is not yet a persisted in-memory frontier. The run fixes its end timestamp, confirmation policy and reviewed attribution snapshot. Later monitoring runs obtain new evidence snapshots. Original case records are never overwritten by a fresh rerun.

- Repeated chain-ID, head-block, block and historical metadata calls are reused within a run. Historical queries apply the run cutoff, and unrelated token metadata is skipped after the incident asset is selected.
- Verified transfers are yielded incrementally from history scans. A later provider failure no longer discards all earlier decoded transfers from that scan. Displayed progress remains explicitly provisional while the worker is active.
- Temporary HTTP 429/502/503/504, request failures and recognized historical-index rate limits receive bounded retries with a wait. Crash/transient attempts share a three-attempt allowance; ordinary time slices do not consume it. New jobs can run between slices.
- `TRACEX_MAX_WORK_SLICES` defaults to 20, range 1–100. After this resource allowance, **Continue saved investigation** authorizes another batch without re-entering details. Existing hop/node/page/event caps are unchanged. **Run a fresh investigation with these details** creates a separate case, useful for older results or new provider/registry information.
- The UI shows saved-response count, work slice, transfer count, retry time, and a plain-language result summary. It explicitly warns when the run has no reviewed exchange addresses for its chain.
- `POST /api/v1/complaints/from-transaction` accepts `reference`, `chain`, and `tx_hash`, preserves provider records and presents decoded transfers for confirmation. No manually supplied token contract, amount, incident time or event index is required for this path. Wallet-only intake remains available.
- Replay uses all evidence slices belonging to the run. Cached response identity includes public TRON account paths, preventing different accounts from sharing a response accidentally. Reports, notices, monitoring baselines and supervisor approvals require a finished result.

Restart the API, worker and frontend after updating. The new checkpoint table is created on startup without resetting existing data. Older v3.0 results are preserved but exact replay requires their original software; use a fresh run for v3.1 analysis. These changes have controlled regression coverage; they do not establish live-case attribution accuracy or measured speed improvements. See [CONTINUE_HERE.md](CONTINUE_HERE.md) for remaining work and acceptance steps.
````
