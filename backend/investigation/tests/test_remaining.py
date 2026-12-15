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
