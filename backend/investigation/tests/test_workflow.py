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
