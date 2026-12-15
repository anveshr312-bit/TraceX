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
