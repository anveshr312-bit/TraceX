"""Deterministic large-scale scam topology generator for DEMONSTRATION mode only."""
import hashlib
import random
from backend.investigation.engine import VERSION, amount, analyze


def _addr(seed: str) -> str:
    return '0x' + hashlib.sha256(f'demo-addr:{seed}'.encode()).hexdigest()[:40]


def _tx(seed: str) -> str:
    return '0x' + hashlib.sha256(f'demo-tx:{seed}'.encode()).hexdigest()


def generate_top_tier_scam(capture, tx_hash: str, chain: str = 'ETH') -> dict:
    """Build a deterministic 2,000+ wallet, 4,000+ edge DEMONSTRATION laundering graph."""
    rng = random.Random(20261216)
    asset = '0xdac17f958d2ee523a2206206994597c13d831ec7'
    decimals = 6
    principal_raw = 4_850_000 * (10 ** decimals)  # 4,850,000 USDT
    base_ts = 1730000000
    base_block = 21_100_000

    victim = _addr('victim-0')
    drainer = _addr('syndicate-drainer-hub')

    stage_evidence: dict[int, str] = {}
    for h in range(0, 9):
        stage_evidence[h] = capture({
            'mode': 'DEMONSTRATION',
            'classification': 'simulated_transfer',
            'stage': f'hop_{h}',
            'note': 'Synthetic industrial approval-phishing topology; no real-world attribution.',
        })

    edges: list[dict] = []
    nodes: set[str] = {victim, drainer}
    tx_counter = 0

    def add_edge(sender: str, recipient: str, raw_val: int, hop: int, dt: int) -> None:
        nonlocal tx_counter
        tx_counter += 1
        nodes.add(sender)
        nodes.add(recipient)
        ts = base_ts + dt
        blk = base_block + (dt // 12)
        h = tx_hash if hop == 0 else _tx(f'{hop}:{tx_counter}')
        eid = stage_evidence[hop]
        raw_s = str(max(1, raw_val))
        edges.append({
            'id': f'DEMO:scam:{hop}:{tx_counter}',
            'tx_hash': h,
            'event_index': 0 if hop == 0 else tx_counter % 5,
            'chain': chain,
            'from': sender,
            'to': recipient,
            'raw_amount': raw_s,
            'attributed_raw': raw_s,
            'decimals': decimals,
            'asset': asset,
            'block': blk,
            'timestamp': ts,
            'order': [blk, tx_counter, 0],
            'hop_number': hop,
            'evidence_id': eid,
            'mode': 'DEMONSTRATION',
            'classification': 'simulated_transfer',
            'amount': amount(raw_s, decimals),
            'attribution': 'tracked_funds_first_upper_bound',
        })

    # Hop 0: Victim -> Drainer Hub
    add_edge(victim, drainer, principal_raw, 0, 0)

    # Hop 1: Rapid fan-out into 45 primary mule branches
    mule_count = 45
    mules = [_addr(f'mule-1-{i}') for i in range(mule_count)]
    per_mule = principal_raw // mule_count
    for i, m in enumerate(mules):
        add_edge(drainer, m, per_mule, 1, 60 + i * 3)

    # Hop 2: Automated peel chains (85% forward / 15% peeled off to secondary wallets)
    hop2_forward: list[tuple[str, int]] = []
    for i, m in enumerate(mules):
        peel_a = _addr(f'peel-2a-{i}')
        peel_b = _addr(f'peel-2b-{i}')
        fwd_val = (per_mule * 85) // 100
        peel_val = per_mule - fwd_val
        add_edge(m, peel_a, fwd_val, 2, 210 + i * 4)
        add_edge(m, peel_b, peel_val, 2, 230 + i * 4)
        hop2_forward.append((peel_a, fwd_val))

    # Hop 3-4: Shared relayer & Sybil layering (~1,600 fresh intermediary addresses)
    relayers = [_addr(f'relayer-3-{i}') for i in range(18)]
    relayer_totals = [0] * len(relayers)
    for i, (src, val) in enumerate(hop2_forward):
        r_idx = i % len(relayers)
        add_edge(src, relayers[r_idx], val, 3, 500 + i * 5)
        relayer_totals[r_idx] += val

    sybil_nodes: list[tuple[str, int]] = []
    sybil_idx = 0
    for r_idx, relayer in enumerate(relayers):
        fan = 85  # 18 * 85 = 1,530 Sybil addresses
        chunk = relayer_totals[r_idx] // fan
        for j in range(fan):
            syb = _addr(f'sybil-4-{sybil_idx}')
            sybil_idx += 1
            add_edge(relayer, syb, chunk, 4, 900 + sybil_idx)
            sybil_nodes.append((syb, chunk))

    # Hop 5: Protocol boundaries (mixers/bridges) + reconsolidation into 18 aggregation hubs
    boundary_specs = [
        (_addr('boundary-mixer-1'), 'MIXER', 'https://example.invalid/demo-mixer-1'),
        (_addr('boundary-mixer-2'), 'MIXER', 'https://example.invalid/demo-mixer-2'),
        (_addr('boundary-bridge-1'), 'BRIDGE', 'https://example.invalid/demo-bridge-1'),
        (_addr('boundary-bridge-2'), 'BRIDGE', 'https://example.invalid/demo-bridge-2'),
    ]
    boundaries = [
        {'address': addr, 'kind': kind, 'source': src, 'status': 'unresolved'}
        for addr, kind, src in boundary_specs
    ]
    stopped_branches = [
        {
            'address': addr,
            'code': 'protocol_boundary',
            'explanation': f'Simulated {kind.lower()} boundary; protocol-specific proof required.',
            'event_id': stage_evidence[5],
        }
        for addr, kind, _ in boundary_specs
    ]

    agg_hubs = [_addr(f'agg-5-{i}') for i in range(18)]
    agg_totals = [0] * len(agg_hubs)
    for i, (syb, val) in enumerate(sybil_nodes):
        if i < 40:
            b_addr = boundary_specs[i % len(boundary_specs)][0]
            add_edge(syb, b_addr, val, 5, 2800 + i * 2)
        else:
            hub_idx = i % len(agg_hubs)
            add_edge(syb, agg_hubs[hub_idx], val, 5, 2800 + i * 2)
            agg_totals[hub_idx] += val
            if i % 7 == 0:
                # Repeated counterparty / split movement for realism
                alt_hub = agg_hubs[(hub_idx + 1) % len(agg_hubs)]
                add_edge(syb, alt_hub, max(1, val // 10), 5, 2850 + i * 2)

    # Hop 6: Secondary layering into 360 consolidation wallets
    consolidation_wallets: list[tuple[str, int]] = []
    c_idx = 0
    for h_idx, hub in enumerate(agg_hubs):
        sub = 20  # 18 * 20 = 360 wallets
        sub_val = agg_totals[h_idx] // sub
        for _ in range(sub):
            cw = _addr(f'cons-6-{c_idx}')
            c_idx += 1
            add_edge(hub, cw, sub_val, 6, 6200 + c_idx * 2)
            consolidation_wallets.append((cw, sub_val))

    # Hop 7-8: Final off-ramp routing into 6 simulated VASP deposit addresses
    vasp_specs = [
        (_addr('vasp-exit-1'), 'Simulated Offshore VASP A (Demo)'),
        (_addr('vasp-exit-2'), 'Simulated Offshore VASP B (Demo)'),
        (_addr('vasp-exit-3'), 'Simulated OTC Desk C (Demo)'),
        (_addr('vasp-exit-4'), 'Simulated Exchange Hot Wallet D (Demo)'),
        (_addr('vasp-exit-5'), 'Simulated P2P Broker E (Demo)'),
        (_addr('vasp-exit-6'), 'Simulated Custodial Off-Ramp F (Demo)'),
    ]
    exits = [
        {
            'id': f'DEMO:{chain}:{addr}',
            'chain': chain,
            'address': addr,
            'name': name,
            'kind': 'EXCHANGE',
            'source': 'https://example.invalid/demo-vasp-fixture',
            'verified_at': '2026-01-01',
            'classification': 'simulated_attribution',
            'customer_identity': 'simulated / not established',
            'account_balance': None,
            'details': {'status': 'demonstration_fixture', 'jurisdiction': 'Simulated'},
        }
        for addr, name in vasp_specs
    ]

    for i, (cw, val) in enumerate(consolidation_wallets):
        deposit_proxy = _addr(f'deposit-7-{i}')
        vasp_addr = vasp_specs[i % len(vasp_specs)][0]
        add_edge(cw, deposit_proxy, val, 7, 7500 + i * 3)
        add_edge(deposit_proxy, vasp_addr, val, 8, 7600 + i * 3)

    findings = analyze(edges)
    # Keep findings bounded to top 120 most significant entries so UI & JSON stay snappy
    if len(findings) > 120:
        findings = findings[:120]

    return {
        'version': VERSION,
        'mode': 'DEMONSTRATION',
        'chain': chain,
        'asset': asset,
        'principal_raw': str(principal_raw),
        'decimals': decimals,
        'incident': {
            'id': edges[0]['id'],
            'tx_hash': tx_hash,
            'from': victim,
            'to': drainer,
            'asset': asset,
            'decimals': decimals,
            'raw_amount': str(principal_raw),
            'timestamp': base_ts,
        },
        'nodes': sorted(nodes),
        'edges': edges,
        'findings': findings,
        'exits': exits,
        'boundaries': boundaries,
        'coverage': 'complete_within_scope',
        'stopped_branches': stopped_branches,
        'limitations': [
            'DEMONSTRATION fixture: simulated 8-hop industrial approval-phishing topology; no real chain evidence or real VASP attribution.'
        ],
        'attribution_method': 'tracked_funds_first_upper_bound',
        'attribution_explanation': (
            'Simulated multi-stage laundering topology (4,850,000 USDT across 8 hops). '
            'Every edge is tagged mode=DEMONSTRATION and classification=simulated_transfer.'
        ),
        'remaining_attributed_raw': {},
    }
