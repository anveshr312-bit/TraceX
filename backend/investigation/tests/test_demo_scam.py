from backend.investigation.demo_scam_generator import generate_top_tier_scam
from backend.investigation.engine import analyze


def test_top_tier_scam_generator_scale_and_schema():
    captured = []

    def capture(record):
        eid = f'ev-{len(captured)}'
        captured.append(record)
        return eid

    result = generate_top_tier_scam(capture, '0x' + 'a' * 64, 'ETH')

    assert result['mode'] == 'DEMONSTRATION'
    assert len(result['nodes']) >= 1500
    assert len(result['edges']) >= 3500
    assert len(result['findings']) >= 10
    assert len(result['boundaries']) >= 2
    assert len(result['exits']) >= 2
    assert len(result['stopped_branches']) >= 2
    assert all(e['mode'] == 'DEMONSTRATION' and e['classification'] == 'simulated_transfer' for e in result['edges'])
    # Verify engine.analyze() runs cleanly on all generated edges
    all_findings = analyze(result['edges'])
    assert len(all_findings) >= 10
