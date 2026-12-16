import pytest
from fastapi.testclient import TestClient
from backend.investigation.application import app
from backend.investigation.providers import EVMProvider, Unavailable
from backend.investigation.store import Session, User
from backend.investigation.auth import password_hash


def test_erc20_invalid_decimals_guarded():
    provider = EVMProvider('ETH', capture=lambda _: 'ev-1')
    tx_hash = '0x' + '1' * 64
    tx = {
        'hash': tx_hash,
        'from': '0x' + 'a' * 40,
        'to': '0x' + 'b' * 40,
        'value': '0x0',
        'blockNumber': '0x10',
        'transactionIndex': '0x0',
    }
    receipt = {
        'transactionHash': tx_hash,
        'blockHash': '0x' + '2' * 64,
        'status': '0x1',
        'blockNumber': '0x10',
        'transactionIndex': '0x0',
        'logs': [
            {
                'address': '0x' + 'c' * 40,
                'topics': [
                    '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',
                    '0x' + '0' * 24 + 'a' * 40,
                    '0x' + '0' * 24 + 'b' * 40,
                ],
                'data': '0x64',
                'logIndex': '0x0',
            }
        ],
    }

    def fake_rpc(method, params):
        if method == 'eth_chainId':
            return '0x1', 'ev-cid'
        if method == 'eth_blockNumber':
            return '0x100', 'ev-head'
        if method == 'eth_getTransactionByHash':
            return tx, 'ev-tx'
        if method == 'eth_getTransactionReceipt':
            return receipt, 'ev-rc'
        if method in ('eth_getBlockByNumber', 'eth_getBlockByHash'):
            return {'timestamp': '0x65000000'}, 'ev-blk'
        if method == 'eth_call':
            return '0x', 'ev-dec'
        raise AssertionError(method)

    provider.rpc = fake_rpc
    events = provider.events(tx_hash)
    assert len(events) == 1
    assert any('decimal metadata unavailable' in r for r in provider.reasons)

    provider2 = EVMProvider('ETH', capture=lambda _: 'ev-2')
    provider2.focus_asset = '0x' + 'c' * 40
    provider2.rpc = fake_rpc
    with pytest.raises(Unavailable):
        provider2.events(tx_hash)


def test_starter_registry_seed_and_pdf_report():
    with TestClient(app) as client:
        with Session() as db:
            if not db.get(User, 'admin_gaps'):
                db.add(User(username='admin_gaps', password_hash=password_hash('very-strong-password-123'), role='ADMIN', disabled=0))
                db.commit()

        login = client.post('/api/v1/auth/login', json={'username': 'admin_gaps', 'password': 'very-strong-password-123'})
        assert login.status_code == 200
        csrf = login.json()['csrf']

        seed = client.post('/api/v1/registry/seed-starter', headers={'X-CSRF-Token': csrf})
        assert seed.status_code == 200
        assert 'ETH:0xd90e2f925da726b50c4ed8d0fb90ad053324f31b' in seed.json()['seeded']

        reg = client.get('/api/v1/registry')
        assert reg.status_code == 200
        assert any(r['address'] == '0xd90e2f925da726b50c4ed8d0fb90ad053324f31b' for r in reg.json())

        created = client.post(
            '/api/v1/cases',
            headers={'X-CSRF-Token': csrf},
            json={
                'reference': 'PDF-TEST-001',
                'mode': 'DEMONSTRATION',
                'chain': 'ETH',
                'tx_hash': '0x' + '0' * 64,
                'event_index': -1,
                'max_hops': 2,
                'max_nodes': 10,
                'max_pages': 1,
            },
        )
        assert created.status_code == 201
        case_id = created.json()['id']

        from backend.investigation.worker import run_one
        assert run_one() is True

        pdf_resp = client.get(f'/api/v1/cases/{case_id}/report.pdf')
        assert pdf_resp.status_code == 200
        assert pdf_resp.headers['content-type'] == 'application/pdf'
        assert pdf_resp.content.startswith(b'%PDF-1.4')
        assert b'PENDING' in pdf_resp.content
        assert b'NOT CONNECTED' in pdf_resp.content
