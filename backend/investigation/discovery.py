"""Explain reached VASPs from persisted, causally allocated transfers."""
from backend.investigation.engine import amount

def discovery(result):
    edges={e['id']:e for e in result.get('edges',[])}
    endpoints=[]
    for label in result.get('exits',[]):
        incoming=[e for e in edges.values() if e['to']==label['address'] and int(e['attributed_raw'])>0]
        paths=[]
        for event in incoming:
            allocations=event.get('allocation_paths') or ([{'raw_amount':event['attributed_raw'],'event_ids':[event['id']]}] if event['hop_number']==0 else [])
            for allocation in allocations:
                path=[edges[eid] for eid in allocation['event_ids'] if eid in edges]
                paths.append({'event_ids':allocation['event_ids'],'addresses':[path[0]['from']]+[e['to'] for e in path] if path else [],
                              'evidence_ids':list(dict.fromkeys(e['evidence_id'] for e in path)), 'amount':amount(allocation['raw_amount'],result['decimals']),
                              'raw_amount':allocation['raw_amount'],'hops':len(path)-1})
        raw=sum(int(e['attributed_raw']) for e in incoming)
        endpoints.append({**label,'asset':result['asset'],'chain':result['chain'],'amount':amount(raw,result['decimals']),
                          'attributed_raw':str(raw),'paths':paths,'minimum_hops':min((p['hops'] for p in paths),default=min((e['hop_number'] for e in incoming),default=None)),
                          'event_ids':[e['id'] for e in incoming], 'evidence_ids':sorted({e['evidence_id'] for e in incoming}),
                          'path_coverage':'available' if paths else 'legacy_result_requires_rerun'})
    endpoints.sort(key=lambda e:(e['minimum_hops'] if e['minimum_hops'] is not None else 999,e['id']))
    total=sum(int(e['attributed_raw']) for e in endpoints)
    recommendations=[]
    for endpoint in endpoints:
        recommendations.append({'kind':'vasp_followup','text':f"Review the attribution source for {endpoint['name']}, then prepare an authorized preservation/information request using its verified contact. Customer identity remains unconfirmed.", 'evidence_ids':endpoint['evidence_ids']})
    if not endpoints:recommendations.append({'kind':'unresolved','text':'No reviewed VASP endpoint was established. Review unexplored branches and attribution coverage; do not guess an exchange.','evidence_ids':[]})
    if any('Hop budget' in x or 'Node budget' in x for x in result.get('limitations',[])):
        recommendations.append({'kind':'expand_scope','text':'Tracing stopped at configured limits. Consider a new investigation with a larger justified hop/node budget.','evidence_ids':[]})
    for boundary in result.get('boundaries',[]):
        recommendations.append({'kind':'protocol_evidence','text':f"Unresolved {boundary['kind']} at {boundary['address']}: obtain protocol-specific evidence before continuing.",'evidence_ids':[]})
    return {'definition':'Nearest means fewest supported downstream transfers from the selected incident, within the examined scope. All reached labelled branches are reported.',
            'endpoints':endpoints,'attributed_to_vasps_raw':str(total),'asset':result.get('asset'),'coverage':result.get('coverage'),
            'unresolved_raw':str(max(0,int(result.get('principal_raw','0'))-total)),
            'limitations':result.get('limitations',[]),'recommendations':recommendations,
            'warning':'Amounts are attribution upper bounds, not current balances, customer identities, recovered funds or confirmed loss.'}
