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

from backend.investigation.registry import LabelInput, save_label, ImportInput, ImportApproval, revision, seed_starter_labels

@router.post('/labels')
def label(payload:LabelInput,user=Depends(current_user)):
    if user.role!='ADMIN':raise HTTPException(403,'Administrator review required')
    with Session() as db:
        data=save_label(db,payload,user.username)
        db.commit()
        return data

@router.post('/registry/seed-starter')
def seed_starter_registry(user=Depends(current_user)):
    if user.role!='ADMIN':raise HTTPException(403,'Administrator review required')
    with Session() as db:
        result=seed_starter_labels(db,user.username)
        db.commit()
        return result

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
