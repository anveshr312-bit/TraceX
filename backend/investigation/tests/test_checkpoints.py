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
