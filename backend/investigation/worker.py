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
