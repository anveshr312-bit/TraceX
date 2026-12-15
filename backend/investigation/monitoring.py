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
