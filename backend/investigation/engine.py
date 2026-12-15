"""Chronological, single-asset tracked-funds-first attribution (an inference, not ownership proof)."""
import heapq
from collections import defaultdict, deque
from backend.investigation.providers import Unavailable, BudgetExhausted, RetryableUnavailable

VERSION = 'tracex-investigation-3.2'

def amount(raw, decimals):
    # Integer formatting avoids Decimal context rounding for uint256 token quantities.
    value = str(int(raw)).zfill(decimals+1)
    return value if decimals == 0 else value[:-decimals] + '.' + value[-decimals:]

def analyze(edges):
    findings = []
    outgoing, incoming = defaultdict(list), defaultdict(list)
    for edge in edges:
        outgoing[edge['from']].append(edge)
        incoming[edge['to']].append(edge)
    for direction, groups, endpoint in [('fan_out', outgoing, 'to'), ('fan_in', incoming, 'from')]:
        for address, group in sorted(groups.items()):
            peers = {e[endpoint] for e in group}
            if len(peers) >= 3:
                findings.append({'rule': direction, 'classification': 'observation', 'address': address,
                                 'explanation': f'{len(peers)} distinct counterparties observed; this does not establish common control.',
                                 'evidence_ids': [e['evidence_id'] for e in group]})
    pairs = defaultdict(list)
    for edge in edges:
        pairs[(edge['from'], edge['to'])].append(edge)
    for pair, group in sorted(pairs.items()):
        if len(group) > 1:
            findings.append({'rule': 'repeated_counterparty', 'classification': 'observation',
                             'address': pair[0], 'explanation': f'{len(group)} distinct events to {pair[1]}.',
                             'evidence_ids': [e['evidence_id'] for e in group]})
    for funder, group in sorted(outgoing.items()):
        peers = sorted({e['to'] for e in group if int(e.get('raw_amount', '0')) > 0 and e['to'] != funder})
        if len(peers) >= 2:
            findings.append({'rule': 'shared_funding', 'classification': 'inference', 'address': funder,
                             'related_addresses': peers,
                             'explanation': 'These addresses received the traced asset from the same sender. Shared funding can arise from services or unrelated customers and does not establish common control. Scope is this incident graph only, not gas-funder history.',
                             'evidence_ids': sorted({e['evidence_id'] for e in group})})
    for wallet in sorted(set(incoming) & set(outgoing)):
        for entry in incoming[wallet]:
            candidates = [e for e in outgoing[wallet] if 0 <= e['timestamp']-entry['timestamp'] <= 300]
            if candidates:
                findings.append({'rule': 'temporal_proximity', 'classification': 'inference', 'address': wallet,
                                 'explanation': 'Outgoing movement within 5 minutes of an incoming event. Temporal proximity is not proof of intent or common ownership.',
                                 'evidence_ids': [entry['evidence_id'], *[e['evidence_id'] for e in candidates]]})
                break
    return findings

def trace(request, provider, labels=(), checkpoint=None):
    candidates = [checkpoint['root']] if checkpoint else provider.events(request['tx_hash'])
    root = next((e for e in candidates if e['event_index'] == request['event_index']), None)
    if root is None:
        raise Unavailable('Selected incident transfer is unavailable, unsuccessful, or not a supported transfer event')
    provider.focus_asset = root['asset']
    expected=request.get('expected_root')
    if expected and any(str(root.get(k))!=str(v) for k,v in expected.items()):
        raise Unavailable('Confirmed transfer changed from preserved selection/protocol proof; review required')
    principal=int(request.get('root_attributed_raw',root['raw_amount']))
    if not 0 <= principal <= int(root['raw_amount']):
        raise ValueError('Continuation principal exceeds observed transfer')
    end = request.get('end_timestamp')
    if end is not None and end < root['timestamp']:
        raise ValueError('End time precedes incident transfer')
    reasons, edges, nodes = set(), [], {root['from'], root['to']}
    root = {**root, 'hop_number': 0, 'attributed_raw': str(principal), 'attribution': 'supported_continuation' if 'root_attributed_raw' in request else 'reported_incident',
            'amount': amount(root['raw_amount'], root['decimals'])}
    edges.append(root)
    lots = defaultdict(deque)
    lots[root['to']].append([principal, 0, root['order'], [root['id']]])
    pending, scheduled, expanded = [], {root['id']}, set()
    by_address = {l['address']: l for l in labels if l['chain'] == root['chain']}
    exits, boundaries = [], []
    stopped_branches = []
    active_scan = None
    if checkpoint:
        reasons = set(checkpoint['reasons'])
        edges, nodes = checkpoint['edges'], set(checkpoint['nodes'])
        lots = defaultdict(deque, {a:deque(values) for a,values in checkpoint['lots'].items()})
        pending = [(tuple(order), eid, event) for order,eid,event in checkpoint['pending']]
        heapq.heapify(pending)
        scheduled, expanded = set(checkpoint['scheduled']), set(checkpoint['expanded'])
        exits, boundaries = checkpoint['exits'], checkpoint['boundaries']
        stopped_branches = checkpoint.get('stopped_branches', [])
        active_scan = checkpoint['active_scan']
        provider.reasons.update(checkpoint['provider_reasons'])
        provider.scan_cursors = checkpoint.get('scan_cursors', {})
        provider.coverage_gaps = checkpoint.get('provider_coverage_gaps', [])
        if checkpoint.get('snapshot_block') is not None:
            provider.snapshot_block = checkpoint['snapshot_block']

    def frontier():
        # A partially scanned address must finish before the heap advances.
        return {'root': root, 'reasons':sorted(reasons), 'edges':edges, 'nodes':sorted(nodes),
                'lots':{a:list(values) for a,values in lots.items()}, 'pending':pending,
                'scheduled':sorted(scheduled), 'expanded':sorted(expanded - {active_scan[0]}),
                'exits':exits, 'boundaries':boundaries, 'active_scan':active_scan,
                'stopped_branches':stopped_branches,'provider_coverage_gaps':getattr(provider,'coverage_gaps',[]),
                'provider_reasons':sorted(provider.reasons),
                'scan_cursors':getattr(provider,'scan_cursors',{}),
                'snapshot_block':getattr(provider,'snapshot_block',None)}

    def stopped(address, code, explanation, event_id=None):
        entry={'address':address,'code':code,'explanation':explanation,'event_id':event_id}
        if entry not in stopped_branches:stopped_branches.append(entry)

    def snapshot(in_progress=False):
        limitations = reasons | provider.reasons
        if in_progress:
            limitations = limitations | {'Investigation is still running; displayed paths are provisional'}
        return {'version': VERSION, 'mode': request['mode'], 'chain': root['chain'], 'asset': root['asset'],
                'principal_raw': str(principal), 'decimals': root['decimals'], 'incident': root,
                'nodes': sorted(nodes), 'edges': list(edges), 'findings': analyze(edges), 'exits': list(exits),
                'boundaries': list(boundaries), 'coverage': 'partial' if limitations else 'complete_within_scope',
                'stopped_branches':list(stopped_branches),
                'limitations': sorted(limitations), 'attribution_method': 'tracked_funds_first_upper_bound',
                'attribution_explanation': 'Only the reported asset is followed. Tracked funds are allocated before untracked funds. This is an upper-bound investigative hypothesis, not a claim of ownership, criminality, or complete FIFO accounting.',
                'remaining_attributed_raw': {a: str(sum(l[0] for l in ls)) for a, ls in lots.items()}}

    def publish():
        if getattr(provider, 'progress', None):
            provider.progress(snapshot(in_progress=True))

    def expand(address, depth):
        nonlocal active_scan
        if address in expanded:
            return
        expanded.add(address)
        label = by_address.get(address)
        if label:
            if label['kind'] == 'EXCHANGE':
                exits.append({**label, 'classification': 'sourced_address_attribution',
                              'customer_identity': 'not established', 'account_balance': None})
                return
            if label['kind'] in ('BRIDGE', 'MIXER'):
                boundaries.append({'address': address, 'kind': label['kind'], 'source': label['source'], 'status': 'unresolved'})
                reasons.add(f"Unresolved {label['kind'].lower()} boundary at {address}")
                stopped(address,'protocol_boundary','Protocol-specific evidence is required before continuation')
                return
        if depth >= request['max_hops']:
            reasons.add('Hop budget reached; downstream activity not examined')
            stopped(address,'hop_limit','Downstream depth limit reached; later activity was not examined')
            return
        try:
            active_scan = [address, depth]
            for event in provider.outgoing(address, root):
                if event['id'] in scheduled or event['asset'] != root['asset'] or event['chain'] != root['chain']:
                    continue
                if event['decimals'] != root['decimals']:
                    reasons.add('Asset decimal metadata changed; event excluded')
                    continue
                if event['order'] <= root['order'] or (end is not None and event['timestamp'] > end):
                    continue
                if root['chain'] == 'TRON' and event['block'] <= root['block']:
                    continue
                scheduled.add(event['id'])
                heapq.heappush(pending, (tuple(event['order']), event['id'], event))
            for gap in getattr(provider,'coverage_gaps',[]):
                if gap['address']==address:stopped(address,'history_limit',gap['reason'])
        except (BudgetExhausted, RetryableUnavailable) as exc:
            exc.partial_result = snapshot(in_progress=True)
            exc.checkpoint = frontier()
            raise
        except Unavailable as exc:
            reasons.add(str(exc))
            stopped(address,'provider_unavailable',str(exc))
        active_scan = None

    publish()
    if checkpoint and active_scan:
        expand(*active_scan)
    elif principal > 0:
        expand(root['to'], 0)
    while pending:
        _, _, event = heapq.heappop(pending)
        sender, recipient = event['from'], event['to']
        eligible = [lot for lot in lots[sender] if lot[0] and lot[2] < event['order']
                    and (root['chain'] != 'TRON' or lot[2][0] < event['block'])]
        if not eligible:
            continue
        raw = int(event['raw_amount'])
        if recipient not in nodes and len(nodes) >= request['max_nodes']:
            reasons.add('Node budget reached')
            stopped(sender,'node_limit','Address limit reached; this transfer and remaining queued activity were not processed',event['id'])
            break
        if len(edges) >= 5000:
            reasons.add('Event budget reached')
            stopped(sender,'event_limit','Event limit reached; remaining queued activity was not processed',event['id'])
            break
        allocations, left = [], raw
        for lot in eligible:
            if not left:
                break
            if lot[1] >= request['max_hops']:
                reasons.add('Hop budget reached')
                continue
            used = min(left, lot[0])
            allocations.append((lot, used))
            left -= used
        attributed = sum(used for _, used in allocations)
        if raw and attributed == 0:
            continue
        depth = max((lot[1]+1 for lot, _ in allocations), default=min(l[1] for l in eligible)+1)
        if depth > request['max_hops']:
            reasons.add('Hop budget reached')
            continue
        # Consume before credit, including self-transfers; preserve each lot's hop depth.
        for lot, used in allocations:
            lot[0] -= used
        for lot, used in allocations:
            lots[recipient].append([used, lot[1]+1, event['order'], lot[3]+[event['id']]])
        edges.append({**event, 'attributed_raw': str(attributed), 'hop_number': depth,
                      'allocation_paths': [{'raw_amount':str(used),'event_ids':lot[3]+[event['id']]} for lot,used in allocations],
                      'amount': amount(event['raw_amount'], event['decimals']),
                      'attribution': 'tracked_funds_first_upper_bound'})
        nodes.add(recipient)
        publish()
        if attributed:
            expand(recipient, depth)
    reasons.update(provider.reasons)
    return snapshot()

class DemoProvider:
    """Explicit deterministic fixture; never used as a provider failure fallback."""
    reasons = {'Demonstration fixture: no real chain evidence'}
    def __init__(self, capture):
        self.capture = capture
    def events(self, tx_hash):
        record = {'id': 'DEMO:incident:0', 'tx_hash': tx_hash, 'event_index': -1, 'chain': 'ETH',
                  'from': 'demo-victim', 'to': 'demo-recipient', 'raw_amount': '1000000', 'decimals': 6,
                  'asset': 'demo-token', 'block': 1, 'timestamp': 1700000000, 'order': [1, 0, -1],
                  'mode': 'DEMONSTRATION', 'classification': 'simulated_transfer'}
        return [{**record, 'evidence_id': self.capture({'mode': 'DEMONSTRATION', 'fixture': record})}]
    def outgoing(self, address, root):
        return []
