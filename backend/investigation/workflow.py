"""Authenticated complaint intake and investigator workflow."""
import time
import uuid
import html
from datetime import datetime, timezone
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import HTMLResponse, Response
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select, func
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

def _utc_fmt(ts) -> str:
    if ts is None:
        return 'Not bounded'
    try:
        return datetime.fromtimestamp(float(ts), timezone.utc).strftime('%Y-%m-%d %H:%M:%S UTC')
    except (ValueError, TypeError, OSError):
        return str(ts)


def _report_context(db, case):
    from backend.investigation.discovery import discovery
    from backend.investigation.engine import amount as fmt_amount
    from backend.investigation.store import AuditEvent, Evidence, TraceWork

    r = case.result or {}
    d = discovery(r)
    result_sha256 = digest(r)
    sha_short = result_sha256[:16]
    incident = r.get('incident') or {}
    req = case.request or {}
    exec_req = r.get('execution_request') or req
    decimals = int(r.get('decimals', 18) or 0)
    principal_raw = str(r.get('principal_raw', '0'))
    principal_formatted = fmt_amount(principal_raw, decimals)
    work = db.get(TraceWork, case.id)
    saved_responses = (
        work.payload.get('saved_responses')
        if work and work.payload
        else db.scalar(select(func.count()).select_from(Evidence).where(Evidence.case_id == case.id)) or 0
    )
    chain = r.get('chain') or req.get('chain') or 'ETH'
    if case.mode == 'DEMONSTRATION':
        provider_sources = 'Synthetic DemoProvider fixture (no external chain queries)'
        legal_banner = 'SIMULATED DEMONSTRATION'
    elif r.get('coverage') == 'partial':
        provider_sources = 'TronGrid API' if chain == 'TRON' else 'Configured EVM JSON-RPC, Etherscan V2'
        legal_banner = 'PARTIAL COVERAGE'
    else:
        provider_sources = 'TronGrid API' if chain == 'TRON' else 'Configured EVM JSON-RPC, Etherscan V2'
        legal_banner = 'COMPLETE WITHIN SCOPE'

    annotations = [
        {'actor': x.actor, 'timestamp': x.timestamp, **x.details}
        for x in db.scalars(select(AuditEvent).where(AuditEvent.case_id == case.id, AuditEvent.action == 'annotation'))
    ]
    reviews = [
        {'actor': x.actor, 'decision': x.decision, 'note': x.note}
        for x in db.scalars(select(CaseReview).where(CaseReview.case_id == case.id))
    ]
    return {
        'case': case,
        'r': r,
        'd': d,
        'result_sha256': result_sha256,
        'sha_short': sha_short,
        'legal_banner': legal_banner,
        'coverage': r.get('coverage', 'partial'),
        'chain': chain,
        'asset': r.get('asset', 'native'),
        'decimals': decimals,
        'principal_raw': principal_raw,
        'principal_formatted': principal_formatted,
        'incident_tx_hash': incident.get('tx_hash') or req.get('tx_hash') or 'Unavailable',
        'incident_event_index': incident.get('event_index', req.get('event_index', -1)),
        'end_timestamp_utc': _utc_fmt(exec_req.get('end_timestamp')),
        'created_at_utc': _utc_fmt(case.created),
        'generated_at_utc': _utc_fmt(time.time()),
        'saved_responses_count': saved_responses,
        'provider_sources': provider_sources,
        'annotations': annotations,
        'reviews': reviews,
    }


@router.get('/cases/{case_id}/report', response_class=HTMLResponse)
def report(case_id: str, user=Depends(current_user)):
    esc = lambda x: html.escape(str(x))
    with Session() as db:
        case = permitted(db, case_id, user)
        if not case.result or case.status not in ('partial', 'completed'):
            raise HTTPException(409, 'Finished investigation result required')
        ctx = _report_context(db, case)
        r = ctx['r']
        req = case.request or {}
        audit(db, case_id, user.username, 'report_generated', {'result_sha256': ctx['result_sha256'], 'format': 'html'})
        db.commit()

        limitations = r.get('limitations') or []
        limitations_html = (
            ''.join(f'<li>{esc(x)}</li>' for x in limitations)
            if limitations
            else '<li>None recorded within configured scope.</li>'
        )
        stopped = r.get('stopped_branches') or []
        stopped_rows = (
            ''.join(
                f"<tr><td>{esc(b.get('address',''))}</td><td>{esc(b.get('code',''))}</td>"
                f"<td>{esc(b.get('explanation',''))}</td><td>{esc(b.get('event_id') or 'N/A')}</td></tr>"
                for b in stopped
            )
            if stopped
            else '<tr><td colspan="4">None established in this scope.</td></tr>'
        )
        exits = r.get('exits') or []
        exit_rows = (
            ''.join(
                f"<tr><td>{esc(x.get('address',''))}</td><td>{esc(x.get('name',''))}</td><td>{esc(x.get('kind','EXCHANGE'))}</td>"
                f"<td>{esc(x.get('source',''))}</td><td>{esc((x.get('details') or {}).get('compliance_contact','Not recorded'))} "
                f"({esc((x.get('details') or {}).get('contact_review_status','review_required'))})</td></tr>"
                for x in exits
            )
            if exits
            else '<tr><td colspan="5">None established in this scope (unresolved; not proof of absence).</td></tr>'
        )
        boundaries = r.get('boundaries') or []
        boundary_rows = (
            ''.join(
                f"<tr><td>{esc(b.get('address',''))}</td><td>{esc(b.get('kind',''))}</td>"
                f"<td>{esc(b.get('source',''))}</td><td>{esc(b.get('status','unresolved'))} (protocol review required)</td></tr>"
                for b in boundaries
            )
            if boundaries
            else '<tr><td colspan="4">None established in this scope.</td></tr>'
        )
        findings = r.get('findings') or []
        finding_rows = (
            ''.join(
                f"<tr><td>{esc(f.get('rule',''))}</td><td>{esc(f.get('classification',''))}</td>"
                f"<td>{esc(f.get('address',''))}</td><td>{esc(f.get('explanation',''))}</td>"
                f"<td>{esc(', '.join(f.get('evidence_ids') or []))}</td></tr>"
                for f in findings
            )
            if findings
            else '<tr><td colspan="5">None established in this scope.</td></tr>'
        )
        edges = r.get('edges') or []
        edge_rows = (
            ''.join(
                f"<tr><td>Hop {esc(e.get('hop_number',0))}</td><td>{esc(e.get('from',''))}</td><td>{esc(e.get('to',''))}</td>"
                f"<td>{esc(e.get('amount','0'))} {esc(ctx['asset'])}</td><td>{esc(e.get('attributed_raw','0'))}</td>"
                f"<td>{esc(e.get('tx_hash',''))} / {esc(e.get('evidence_id',''))}</td></tr>"
                for e in edges
            )
            if edges
            else '<tr><td colspan="6">None established in this scope.</td></tr>'
        )

        return (
            '<!doctype html><html><head><meta charset="utf-8">'
            '<title>TraceX Blockchain Forensics Investigation Report</title>'
            '<style>'
            '@page{size:A4;margin:20mm 16mm}'
            'body{font:13px/1.45 system-ui,-apple-system,sans-serif;color:#111827;margin:24px auto;max-width:1040px}'
            '.hdr{font-size:10px;color:#4b5563;border-bottom:1px solid #d1d5db;padding-bottom:6px;margin-bottom:14px}'
            '.ftr{font-size:10px;color:#4b5563;border-top:1px solid #d1d5db;padding-top:6px;margin-top:20px}'
            '.banner{border:2px solid #92400e;background:#fffbeb;padding:12px 14px;margin:12px 0 18px}'
            '.banner strong{display:block;font-size:13px;color:#78350f;margin-bottom:4px}'
            'h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:20px 0 8px;border-bottom:1px solid #e5e7eb;padding-bottom:4px}'
            'h3{font-size:13px;margin:14px 0 6px}'
            'table{border-collapse:collapse;width:100%;font-size:11px;margin:8px 0 14px}'
            'th,td{border:1px solid #9ca3af;padding:6px 8px;text-align:left;vertical-align:top;overflow-wrap:anywhere}'
            'th{background:#f3f4f6;font-weight:600}.kpi th,.kpi td{text-align:center;width:25%}'
            '.kpi td{font-size:16px;font-weight:600}.appendix{page-break-before:always;margin-top:28px}'
            '</style></head><body>'
            '<div class="hdr">TRACEX DIGITAL FORENSICS — CASE REPORT (SWGDE 18-Q-002 + BSA SEC. 63 DRAFT)</div>'
            '<h1>TRACEX BLOCKCHAIN FORENSICS INVESTIGATION REPORT</h1>'
            '<p>Technical Fund-Flow Reconstruction and Evidence Preservation Record (Structured per SWGDE 18-Q-002 with Draft BSA Section 63 Appendix)</p>'
            f'<div class="banner"><strong>LEGAL &amp; OPERATIONAL STATUS: {esc(ctx["legal_banner"])} (UNSIGNED TECHNICAL DRAFT)</strong>'
            f'Mode: {esc(case.mode)} | Coverage: {esc(ctx["coverage"])} | Legal Review: PENDING | Statutory Signatory: NONE (Unsigned Draft) | NCRP / SAHYOG Integration: NOT CONNECTED<br>'
            'Notice: This technical report is not a judicial freeze order, is not a signed BSA Section 63 certificate, and does not establish legal guilt or customer KYC identity.</div>'
            '<h2>1. Administrative and Case Identification</h2>'
            '<p>This section records the administrative identifiers, target network parameters, and cryptographic fingerprints bound to this automated investigation run.</p>'
            '<table>'
            f'<tr><th>Case Reference</th><td>{esc(case.reference)}</td></tr>'
            f'<tr><th>Case UUID</th><td>{esc(case.id)}</td></tr>'
            f'<tr><th>Assigned Investigator</th><td>{esc(case.owner)}</td></tr>'
            f'<tr><th>Engine &amp; Software Version</th><td>{esc(r.get("version",""))}</td></tr>'
            f'<tr><th>Execution Mode</th><td>{esc(case.mode)}</td></tr>'
            f'<tr><th>Blockchain Network &amp; Asset</th><td>{esc(ctx["chain"])} | Asset: {esc(ctx["asset"])} (Decimals: {esc(ctx["decimals"])})</td></tr>'
            f'<tr><th>Root Incident TX Hash</th><td>{esc(ctx["incident_tx_hash"])} (Event Index: {esc(ctx["incident_event_index"])})</td></tr>'
            f'<tr><th>Reported Principal Amount</th><td>{esc(ctx["principal_formatted"])} (Raw: {esc(ctx["principal_raw"])})</td></tr>'
            f'<tr><th>Configured Budgets</th><td>Max Hops: {esc(req.get("max_hops",""))} | Max Addresses: {esc(req.get("max_nodes",""))} | Max Pages: {esc(req.get("max_pages",""))}</td></tr>'
            f'<tr><th>Observation Window End (UTC)</th><td>{esc(ctx["end_timestamp_utc"])}</td></tr>'
            f'<tr><th>Report Generated (UTC)</th><td>{esc(ctx["generated_at_utc"])}</td></tr>'
            f'<tr><th>Result SHA-256 Digest</th><td>{esc(ctx["result_sha256"])}</td></tr>'
            '</table>'
            '<h2>2. Scope, Methodology, and Attribution Model</h2>'
            f'<p>TraceX reconstructs downstream cryptocurrency movements using a bounded chronological graph traversal starting from the confirmed incident transfer. Only the single reported asset ({esc(ctx["asset"])}) is followed; quantities are computed in integer base units without floating-point rounding or unverified fiat conversions.</p>'
            f'<p><strong>Allocation Method ({esc(r.get("attribution_method",""))}):</strong> {esc(r.get("attribution_explanation",""))} Address attribution relies strictly on operator-reviewed entries in the active label registry (investigation_labels) with recorded source URLs and verification dates; exchange identities are never inferred solely from transaction heuristics.</p>'
            '<h2>3. Investigation Coverage and Explicit Limitations</h2>'
            f'<p>Coverage status for this run is <strong>{esc(ctx["coverage"])}</strong>. Missing provider history, exhausted budgets, and unfollowed protocol boundaries are reported explicitly below rather than omitted.</p>'
            '<table class="kpi"><tr><th>Addresses Examined</th><th>Observed Transfers</th><th>Reached VASP Exits</th><th>Unresolved Boundaries</th></tr>'
            f'<tr><td>{len(r.get("nodes") or [])}</td><td>{len(edges)}</td><td>{len(exits)}</td><td>{len(boundaries)}</td></tr></table>'
            f'<h3>3.1 Recorded Coverage Limitations</h3><ul>{limitations_html}</ul>'
            '<h3>3.2 Stopped Traversal Branches</h3>'
            f'<table><tr><th>Wallet / Contract Address</th><th>Stop Reason Code</th><th>Explanation</th><th>Transfer / Event ID</th></tr>{stopped_rows}</table>'
            '<h2>4. Reached Service Endpoints and Protocol Boundaries</h2>'
            '<p>An exchange address attribution identifies a sourced service endpoint on the ledger; it does not establish a customer KYC identity or account balance without formal VASP compliance verification.</p>'
            f'<h3>4.1 Reached VASP / Exchange Endpoints ({len(exits)})</h3>'
            f'<table><tr><th>Deposit Address</th><th>Entity / VASP Name</th><th>Kind</th><th>Registry Source</th><th>Compliance Contact / Review</th></tr>{exit_rows}</table>'
            f'<h3>4.2 Unresolved Protocol Boundaries — Mixers &amp; Bridges ({len(boundaries)})</h3>'
            f'<table><tr><th>Contract Address</th><th>Boundary Kind</th><th>Registry Source</th><th>Resolution Status</th></tr>{boundary_rows}</table>'
            '<h2>5. Deterministic Pattern Observations</h2>'
            '<p>The findings below are generated deterministically from observed transfer topology. They represent investigative observations and inferences for analyst triage, not automated determinations of guilt.</p>'
            f'<table><tr><th>Rule</th><th>Classification</th><th>Address</th><th>Explanation</th><th>Supporting Evidence IDs</th></tr>{finding_rows}</table>'
            '<h2>6. Chronological Multi-Hop Transfer Ledger</h2>'
            '<p>Each row below represents a preserved on-chain transfer event ordered chronologically. Attributed amounts reflect the tracked_funds_first_upper_bound allocation across hops.</p>'
            f'<table><tr><th>Hop</th><th>From Address</th><th>To Address</th><th>Observed Amount</th><th>Attributed (Raw)</th><th>TX Hash / Evidence ID</th></tr>{edge_rows}</table>'
            '<h2>7. Evidence Integrity and Verification Procedure</h2>'
            f'<p>All raw JSON-RPC, historical index, and receipt responses captured during this run are stored immutably and hashed with SHA-256. The integrity of any exported evidence bundle can be independently verified against the server-retained manifest via POST /api/v1/cases/{esc(case.id)}/evidence/verify.</p>'
            '<table>'
            f'<tr><th>Canonical Result SHA-256</th><td>{esc(ctx["result_sha256"])}</td></tr>'
            f'<tr><th>Preserved Provider Responses</th><td>{esc(ctx["saved_responses_count"])}</td></tr>'
            f'<tr><th>Export Manifest Verification</th><td>POST /api/v1/cases/{esc(case.id)}/evidence/verify</td></tr>'
            f'<tr><th>Audit Log Endpoint</th><td>GET /api/v1/cases/{esc(case.id)}/audit</td></tr>'
            '</table>'
            '<div class="appendix">'
            '<h2>Appendix A: Draft Electronic Evidence Certificate (BSA Section 63)</h2>'
            '<p><strong>DRAFT ONLY — UNSIGNED:</strong> Prepared for review under Section 63(4)(c) of the Bharatiya Sakshya Adhiniyam, 2023. This appendix has no legal effect until verified, completed, and signed by the custodian and an authorized expert.</p>'
            '<h3>Part A — Electronic Record Identification (System Pre-Filled Draft)</h3>'
            '<table>'
            f'<tr><th>System / Software</th><td>TraceX Automated Forensics Platform ({esc(r.get("version",""))})</td></tr>'
            f'<tr><th>Case Reference / UUID</th><td>{esc(case.reference)} ({esc(case.id)})</td></tr>'
            f'<tr><th>Data Sources Queried</th><td>{esc(ctx["provider_sources"])}</td></tr>'
            f'<tr><th>Capture Timeframe (UTC)</th><td>{esc(ctx["created_at_utc"])} to {esc(ctx["end_timestamp_utc"])}</td></tr>'
            f'<tr><th>Output File / Result SHA-256</th><td>{esc(ctx["result_sha256"])}</td></tr>'
            '<tr><th>Name &amp; Designation of Submitting Officer</th><td>________________________________________ (Pending)</td></tr>'
            '<tr><th>Date &amp; Signature (Part A)</th><td>________________________________________ (Unsigned Draft)</td></tr>'
            '</table>'
            '<h3>Part B — Technical Expert Certification (To Be Completed Manually)</h3>'
            '<table>'
            '<tr><th>Certifying Expert Name</th><td>________________________________________</td></tr>'
            '<tr><th>Designation &amp; Organization</th><td>________________________________________</td></tr>'
            '<tr><th>Verification Method Used</th><td>SHA-256 digest verification against preserved provider responses</td></tr>'
            '<tr><th>Remarks / Qualifications</th><td>________________________________________</td></tr>'
            '<tr><th>Date, Place &amp; Official Seal</th><td>________________________________________ (Pending Statutory Signatory)</td></tr>'
            '</table>'
            '</div>'
            f'<div class="ftr">Case ID: {esc(case.id)} | Result SHA-256: {esc(ctx["sha_short"])}</div>'
            '</body></html>'
        )


def _build_structured_pdf(sections: list[dict], appendix_items: list[dict], header_text: str, case_id: str, sha_short: str) -> bytes:
    """Build a static, print-ready PDF 1.4 report with vector borders, running header/footer (Page X of Y), and zero active scripts."""
    def _esc(s: str) -> str:
        ascii_s = str(s).encode('latin-1', 'replace').decode('latin-1')
        return ascii_s.replace('\\', '\\\\').replace('(', '\\(').replace(')', '\\)')

    def _wrap(text: str, width: int) -> list[str]:
        if not text:
            return ['']
        out_lines: list[str] = []
        for para in str(text).splitlines() or ['']:
            if not para:
                out_lines.append('')
                continue
            cur = para
            while len(cur) > width:
                out_lines.append(cur[:width])
                cur = cur[width:]
            out_lines.append(cur)
        return out_lines

    pages: list[list[str]] = [[]]
    y_cursor = [736.0]
    MARGIN_X = 42.0
    CONTENT_W = 528.0
    BOTTOM_Y = 56.0

    def new_page():
        pages.append([])
        y_cursor[0] = 736.0

    def ensure(h: float):
        if y_cursor[0] - h < BOTTOM_Y:
            new_page()

    def draw_text(x: float, y: float, text: str, bold: bool = False, size: float = 9.0):
        font = '/F2' if bold else '/F1'
        pages[-1].append(f'BT {font} {size:.1f} Tf {x:.1f} {y:.1f} Td ({_esc(text)}) Tj ET')

    def draw_items(items: list[dict]):
        for item in items:
            kind = item['type']
            if kind == 'title':
                ensure(34)
                draw_text(MARGIN_X, y_cursor[0], item['text'], bold=True, size=14.0)
                y_cursor[0] -= 16
                if item.get('sub'):
                    for ln in _wrap(item['sub'], 96):
                        ensure(12)
                        draw_text(MARGIN_X, y_cursor[0], ln, bold=False, size=8.5)
                        y_cursor[0] -= 11
                y_cursor[0] -= 4
            elif kind == 'banner':
                lines = _wrap(item['text'], 94)
                box_h = 12 + len(lines) * 11
                ensure(box_h + 8)
                top = y_cursor[0] + 6
                pages[-1].append(f'0.6 w {MARGIN_X:.1f} {top - box_h:.1f} {CONTENT_W:.1f} {box_h:.1f} re S')
                ty = y_cursor[0] - 5
                for i, ln in enumerate(lines):
                    draw_text(MARGIN_X + 6, ty, ln, bold=(i == 0), size=8.5)
                    ty -= 11
                y_cursor[0] = top - box_h - 10
            elif kind == 'heading':
                ensure(24)
                y_cursor[0] -= 4
                draw_text(MARGIN_X, y_cursor[0], item['text'], bold=True, size=11.0)
                pages[-1].append(
                    f'0.5 w {MARGIN_X:.1f} {y_cursor[0] - 4:.1f} m {MARGIN_X + CONTENT_W:.1f} {y_cursor[0] - 4:.1f} l S'
                )
                y_cursor[0] -= 16
            elif kind == 'subheading':
                ensure(18)
                draw_text(MARGIN_X, y_cursor[0], item['text'], bold=True, size=9.5)
                y_cursor[0] -= 13
            elif kind == 'para':
                for ln in _wrap(item['text'], 98):
                    ensure(12)
                    draw_text(MARGIN_X, y_cursor[0], ln, bold=False, size=8.5)
                    y_cursor[0] -= 11
                y_cursor[0] -= 3
            elif kind == 'bullets':
                for b in item['items']:
                    wrapped = _wrap(f'- {b}', 95)
                    ensure(len(wrapped) * 11 + 2)
                    for ln in wrapped:
                        draw_text(MARGIN_X + 6, y_cursor[0], ln, bold=False, size=8.5)
                        y_cursor[0] -= 11
                y_cursor[0] -= 4
            elif kind == 'table':
                cols = item['cols']
                rows = item['rows']
                col_widths = [CONTENT_W * w for _, w in cols]
                hdr_lines = [_wrap(h, max(8, int(w / 5.2))) for (h, _), w in zip(cols, col_widths)]
                hdr_h = 8 + max(len(ls) for ls in hdr_lines) * 10
                ensure(hdr_h + 14)
                cx = MARGIN_X
                top = y_cursor[0] + 6
                for (ls, cw) in zip(hdr_lines, col_widths):
                    pages[-1].append(f'0.4 w {cx:.1f} {top - hdr_h:.1f} {cw:.1f} {hdr_h:.1f} re S')
                    ly = top - 11
                    for ln in ls:
                        draw_text(cx + 3, ly, ln, bold=True, size=8.0)
                        ly -= 10
                    cx += cw
                y_cursor[0] = top - hdr_h
                for row in rows:
                    cell_lines = [_wrap(str(val), max(8, int(w / 5.0))) for val, w in zip(row, col_widths)]
                    row_h = 7 + max(len(ls) for ls in cell_lines) * 10
                    if y_cursor[0] - row_h < BOTTOM_Y:
                        new_page()
                        cx = MARGIN_X
                        top = y_cursor[0] + 6
                        for (ls, cw) in zip(hdr_lines, col_widths):
                            pages[-1].append(f'0.4 w {cx:.1f} {top - hdr_h:.1f} {cw:.1f} {hdr_h:.1f} re S')
                            ly = top - 11
                            for ln in ls:
                                draw_text(cx + 3, ly, ln, bold=True, size=8.0)
                                ly -= 10
                            cx += cw
                        y_cursor[0] = top - hdr_h
                    cx = MARGIN_X
                    row_top = y_cursor[0]
                    for ls, cw in zip(cell_lines, col_widths):
                        pages[-1].append(f'0.4 w {cx:.1f} {row_top - row_h:.1f} {cw:.1f} {row_h:.1f} re S')
                        ly = row_top - 10
                        for ln in ls:
                            draw_text(cx + 3, ly, ln, bold=False, size=7.8)
                            ly -= 10
                        cx += cw
                    y_cursor[0] = row_top - row_h
                y_cursor[0] -= 10

    draw_items(sections)
    new_page()
    draw_items(appendix_items)

    total_pages = len(pages)
    objects: list[bytes] = [b'<< /Type /Catalog /Pages 2 0 R >>']
    page_ids = [5 + idx * 2 for idx in range(total_pages)]
    kids = ' '.join(f'{pid} 0 R' for pid in page_ids).encode()
    objects.append(b'<< /Type /Pages /Kids [ ' + kids + b' ] /Count ' + str(total_pages).encode() + b' >>')
    objects.append(b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
    objects.append(b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>')

    for p_idx, cmds in enumerate(pages, start=1):
        hdr_cmd = (
            f'BT /F1 7.5 Tf {MARGIN_X:.1f} 768.0 Td ({_esc(header_text)}) Tj ET\n'
            f'0.4 w {MARGIN_X:.1f} 762.0 m {MARGIN_X + CONTENT_W:.1f} 762.0 l S'
        )
        ftr_text = f'Case ID: {case_id}  |  Result SHA-256: {sha_short}  |  Page {p_idx} of {total_pages}'
        ftr_cmd = (
            f'0.4 w {MARGIN_X:.1f} 42.0 m {MARGIN_X + CONTENT_W:.1f} 42.0 l S\n'
            f'BT /F1 7.5 Tf {MARGIN_X:.1f} 30.0 Td ({_esc(ftr_text)}) Tj ET'
        )
        stream_bytes = '\n'.join([hdr_cmd, *cmds, ftr_cmd]).encode('latin-1')
        content_id = 5 + (p_idx - 1) * 2 + 1
        objects.append(
            f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {content_id} 0 R >>'.encode()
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
    with Session() as db:
        case = permitted(db, case_id, user)
        if not case.result or case.status not in ('partial', 'completed'):
            raise HTTPException(409, 'Finished investigation result required')
        ctx = _report_context(db, case)
        r = ctx['r']
        req = case.request or {}
        exits = r.get('exits') or []
        boundaries = r.get('boundaries') or []
        findings = r.get('findings') or []
        edges = r.get('edges') or []
        stopped = r.get('stopped_branches') or []
        limitations = r.get('limitations') or ['None recorded within configured scope.']

        sections = [
            {
                'type': 'title',
                'text': 'TRACEX BLOCKCHAIN FORENSICS INVESTIGATION REPORT',
                'sub': 'Technical Fund-Flow Reconstruction and Evidence Preservation Record (Structured per SWGDE 18-Q-002 with Draft BSA Section 63 Appendix)',
            },
            {
                'type': 'banner',
                'text': (
                    f"LEGAL & OPERATIONAL STATUS: {ctx['legal_banner']} (UNSIGNED TECHNICAL DRAFT)\n"
                    f"Mode: {case.mode} | Coverage: {ctx['coverage']} | Legal Review: PENDING | Statutory Signatory: NONE (Unsigned Draft) | NCRP / SAHYOG Integration: NOT CONNECTED\n"
                    'Notice: This technical report is not a judicial freeze order, is not a signed BSA Section 63 certificate, and does not establish legal guilt or customer KYC identity.'
                ),
            },
            {'type': 'heading', 'text': '1. Administrative and Case Identification'},
            {'type': 'para', 'text': 'This section records the administrative identifiers, target network parameters, and cryptographic fingerprints bound to this automated investigation run.'},
            {
                'type': 'table',
                'cols': [('Field', 0.34), ('Recorded Value', 0.66)],
                'rows': [
                    ['Case Reference', case.reference],
                    ['Case UUID', case.id],
                    ['Assigned Investigator', case.owner],
                    ['Engine & Software Version', r.get('version', '')],
                    ['Execution Mode', case.mode],
                    ['Blockchain Network & Asset', f"{ctx['chain']} | Asset: {ctx['asset']} (Decimals: {ctx['decimals']})"],
                    ['Root Incident TX Hash', f"{ctx['incident_tx_hash']} (Event Index: {ctx['incident_event_index']})"],
                    ['Reported Principal Amount', f"{ctx['principal_formatted']} (Raw: {ctx['principal_raw']})"],
                    ['Configured Budgets', f"Max Hops: {req.get('max_hops','')} | Max Addresses: {req.get('max_nodes','')} | Max Pages: {req.get('max_pages','')}"],
                    ['Observation Window End (UTC)', ctx['end_timestamp_utc']],
                    ['Report Generated (UTC)', ctx['generated_at_utc']],
                    ['Result SHA-256 Digest', ctx['result_sha256']],
                ],
            },
            {'type': 'heading', 'text': '2. Scope, Methodology, and Attribution Model'},
            {
                'type': 'para',
                'text': f"TraceX reconstructs downstream cryptocurrency movements using a bounded chronological graph traversal starting from the confirmed incident transfer. Only the single reported asset ({ctx['asset']}) is followed; quantities are computed in integer base units without floating-point rounding or unverified fiat conversions.",
            },
            {
                'type': 'para',
                'text': f"Allocation Method ({r.get('attribution_method','')}): {r.get('attribution_explanation','')} Address attribution relies strictly on operator-reviewed entries in the active label registry (investigation_labels) with recorded source URLs and verification dates; exchange identities are never inferred solely from transaction heuristics.",
            },
            {'type': 'heading', 'text': '3. Investigation Coverage and Explicit Limitations'},
            {'type': 'para', 'text': f"Coverage status for this run is {ctx['coverage']}. Missing provider history, exhausted budgets, and unfollowed protocol boundaries are reported explicitly below rather than omitted."},
            {
                'type': 'table',
                'cols': [('Addresses Examined', 0.25), ('Observed Transfers', 0.25), ('Reached VASP Exits', 0.25), ('Unresolved Boundaries', 0.25)],
                'rows': [[len(r.get('nodes') or []), len(edges), len(exits), len(boundaries)]],
            },
            {'type': 'subheading', 'text': '3.1 Recorded Coverage Limitations'},
            {'type': 'bullets', 'items': limitations},
            {'type': 'subheading', 'text': '3.2 Stopped Traversal Branches'},
            {
                'type': 'table',
                'cols': [('Wallet / Contract Address', 0.28), ('Stop Reason Code', 0.18), ('Explanation', 0.34), ('Transfer / Event ID', 0.20)],
                'rows': [
                    [b.get('address', ''), b.get('code', ''), b.get('explanation', ''), b.get('event_id') or 'N/A']
                    for b in stopped
                ] if stopped else [['None established in this scope.', '-', '-', '-']],
            },
            {'type': 'heading', 'text': '4. Reached Service Endpoints and Protocol Boundaries'},
            {'type': 'para', 'text': 'An exchange address attribution identifies a sourced service endpoint on the ledger; it does not establish a customer KYC identity or account balance without formal VASP compliance verification.'},
            {'type': 'subheading', 'text': f'4.1 Reached VASP / Exchange Endpoints ({len(exits)})'},
            {
                'type': 'table',
                'cols': [('Deposit Address', 0.24), ('Entity / VASP Name', 0.20), ('Kind', 0.10), ('Registry Source', 0.24), ('Compliance Contact', 0.22)],
                'rows': [
                    [
                        x.get('address', ''),
                        x.get('name', ''),
                        x.get('kind', 'EXCHANGE'),
                        x.get('source', ''),
                        f"{(x.get('details') or {}).get('compliance_contact','Not recorded')} ({(x.get('details') or {}).get('contact_review_status','review_required')})",
                    ]
                    for x in exits
                ] if exits else [['None established in this scope (unresolved; not proof of absence).', '-', '-', '-', '-']],
            },
            {'type': 'subheading', 'text': f'4.2 Unresolved Protocol Boundaries — Mixers & Bridges ({len(boundaries)})'},
            {
                'type': 'table',
                'cols': [('Contract Address', 0.30), ('Boundary Kind', 0.16), ('Registry Source', 0.30), ('Resolution Status', 0.24)],
                'rows': [
                    [b.get('address', ''), b.get('kind', ''), b.get('source', ''), f"{b.get('status','unresolved')} (protocol review required)"]
                    for b in boundaries
                ] if boundaries else [['None established in this scope.', '-', '-', '-']],
            },
            {'type': 'heading', 'text': '5. Deterministic Pattern Observations'},
            {'type': 'para', 'text': 'The findings below are generated deterministically from observed transfer topology. They represent investigative observations and inferences for analyst triage, not automated determinations of guilt.'},
            {
                'type': 'table',
                'cols': [('Rule', 0.15), ('Classification', 0.13), ('Address', 0.22), ('Explanation', 0.32), ('Evidence IDs', 0.18)],
                'rows': [
                    [f.get('rule', ''), f.get('classification', ''), f.get('address', ''), f.get('explanation', ''), ', '.join(f.get('evidence_ids') or [])]
                    for f in findings
                ] if findings else [['None established in this scope.', '-', '-', '-', '-']],
            },
            {'type': 'heading', 'text': '6. Chronological Multi-Hop Transfer Ledger'},
            {'type': 'para', 'text': 'Each row below represents a preserved on-chain transfer event ordered chronologically. Attributed amounts reflect the tracked_funds_first_upper_bound allocation across hops.'},
            {
                'type': 'table',
                'cols': [('Hop', 0.08), ('From Address', 0.21), ('To Address', 0.21), ('Observed Amount', 0.16), ('Attr (Raw)', 0.12), ('TX Hash / Evidence ID', 0.22)],
                'rows': [
                    [f"Hop {e.get('hop_number',0)}", e.get('from', ''), e.get('to', ''), f"{e.get('amount','0')} {ctx['asset']}", e.get('attributed_raw', '0'), f"{e.get('tx_hash','')} / {e.get('evidence_id','')}"]
                    for e in edges[:250]
                ] if edges else [['-', 'None established in this scope.', '-', '-', '-', '-']],
            },
            {'type': 'heading', 'text': '7. Evidence Integrity and Verification Procedure'},
            {'type': 'para', 'text': f"All raw JSON-RPC, historical index, and receipt responses captured during this run are stored immutably and hashed with SHA-256. The integrity of any exported evidence bundle can be independently verified against the server-retained manifest via POST /api/v1/cases/{case.id}/evidence/verify."},
            {
                'type': 'table',
                'cols': [('Verification Field', 0.34), ('Value / Endpoint', 0.66)],
                'rows': [
                    ['Canonical Result SHA-256', ctx['result_sha256']],
                    ['Preserved Provider Responses', ctx['saved_responses_count']],
                    ['Export Manifest Verification', f'POST /api/v1/cases/{case.id}/evidence/verify'],
                    ['Audit Log Endpoint', f'GET /api/v1/cases/{case.id}/audit'],
                ],
            },
        ]

        appendix_items = [
            {'type': 'heading', 'text': 'Appendix A: Draft Electronic Evidence Certificate (BSA Section 63)'},
            {'type': 'para', 'text': 'DRAFT ONLY — UNSIGNED: Prepared for review under Section 63(4)(c) of the Bharatiya Sakshya Adhiniyam, 2023. This appendix has no legal effect until verified, completed, and signed by the custodian and an authorized expert.'},
            {'type': 'subheading', 'text': 'Part A — Electronic Record Identification (System Pre-Filled Draft)'},
            {
                'type': 'table',
                'cols': [('Certificate Field', 0.36), ('Pre-Filled / Pending Value', 0.64)],
                'rows': [
                    ['System / Software', f"TraceX Automated Forensics Platform ({r.get('version','')})"],
                    ['Case Reference / UUID', f'{case.reference} ({case.id})'],
                    ['Data Sources Queried', ctx['provider_sources']],
                    ['Capture Timeframe (UTC)', f"{ctx['created_at_utc']} to {ctx['end_timestamp_utc']}"],
                    ['Output File / Result SHA-256', ctx['result_sha256']],
                    ['Name & Designation of Submitting Officer', '________________________________________ (Pending)'],
                    ['Date & Signature (Part A)', '________________________________________ (Unsigned Draft)'],
                ],
            },
            {'type': 'subheading', 'text': 'Part B — Technical Expert Certification (To Be Completed Manually)'},
            {
                'type': 'table',
                'cols': [('Certification Field', 0.36), ('Manual Entry', 0.64)],
                'rows': [
                    ['Certifying Expert Name', '________________________________________'],
                    ['Designation & Organization', '________________________________________'],
                    ['Verification Method Used', 'SHA-256 digest verification against preserved provider responses'],
                    ['Remarks / Qualifications', '________________________________________'],
                    ['Date, Place & Official Seal', '________________________________________ (Pending Statutory Signatory)'],
                ],
            },
        ]

        pdf_bytes = _build_structured_pdf(
            sections,
            appendix_items,
            'TRACEX DIGITAL FORENSICS — CASE REPORT (SWGDE 18-Q-002 + BSA SEC. 63 DRAFT)',
            case.id,
            ctx['sha_short'],
        )
        audit(db, case_id, user.username, 'report_generated', {'result_sha256': ctx['result_sha256'], 'format': 'pdf'})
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
