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
