"""Measured evaluation from explicit ground truth; never infer accuracy from demo success."""
from statistics import median

def evaluate(records):
    tp=fp=fn=unresolved=0;times=[];savings=[];replay_pass=0;replay_total=0
    for row in records:
        expected=set(row['expected_vasp_ids']);predicted=set(row['predicted_vasp_ids'])
        tp+=len(expected&predicted);fp+=len(predicted-expected);fn+=len(expected-predicted)
        unresolved+=not bool(predicted)
        if row.get('seconds_to_first_vasp') is not None and predicted:times.append(row['seconds_to_first_vasp'])
        if row.get('manual_baseline_seconds') is not None and row.get('seconds_to_first_vasp') is not None and expected==predicted and predicted:
            savings.append(row['manual_baseline_seconds']-row['seconds_to_first_vasp'])
        if row.get('replay_matches') is not None:replay_total+=1;replay_pass+=bool(row['replay_matches'])
    independent=all(r.get('validation_kind')=='independent' and r.get('ground_truth_source') and r.get('reviewer') for r in records) and bool(records)
    return {'cases':len(records),'true_positive_endpoints':tp,'false_positive_endpoints':fp,'missed_endpoints':fn,
            'precision':tp/(tp+fp) if tp+fp else None,'recall':tp/(tp+fn) if tp+fn else None,
            'unresolved_cases':unresolved,'median_seconds_to_first_vasp':median(times) if times else None,
            'median_seconds_saved_on_exact_matches':median(savings) if savings else None,
            'replay_match_rate':replay_pass/replay_total if replay_total else None,
            'evidence_basis':'declared independent dataset; provenance still requires review' if independent else 'controlled/mixed/unverified dataset; no real-case benefit claim',
            'risk_detection':'Not evaluated by VASP attribution metrics; requires separately labelled typology data'}
