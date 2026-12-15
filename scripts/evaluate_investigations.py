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
