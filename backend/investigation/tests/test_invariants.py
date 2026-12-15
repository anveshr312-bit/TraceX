import copy
import pytest
from backend.investigation.engine import trace, amount
from backend.investigation.providers import EVMProvider, Unavailable, tron_address

def event(name, sender, recipient, value, block, index=-1, asset='native'):
    return {'id':name,'from':sender,'to':recipient,'raw_amount':str(value),'decimals':6,'asset':asset,
            'chain':'ETH','tx_hash':name,'block':block,'timestamp':block*10,'order':[block,0,index],
            'event_index':index,'evidence_id':'evidence-'+name,'mode':'INVESTIGATION'}

class Fixture:
    def __init__(self, edges):self.edges=edges;self.reasons=set()
    def events(self, _):return [self.edges[0]]
    def outgoing(self,address,root):return [copy.deepcopy(e) for e in self.edges[1:] if e['from']==address]

def run(edges, **kwargs):
    return trace({'tx_hash':'root','event_index':-1,'mode':'INVESTIGATION','max_hops':5,'max_nodes':20,**kwargs},Fixture(edges))

def test_conservation_zero_and_precision():
    r=run([event('root','v','a',1,1),event('one','a','b',1,2),event('two','a','c',1,3)])
    assert [e['id'] for e in r['edges']]==['root','one']
    assert sum(int(v) for v in r['remaining_attributed_raw'].values())==1
    assert amount(0,6)=='0.000000'
    assert amount(2**256-1,18).replace('.','')==str(2**256-1)

def test_time_asset_failed_and_bounds():
    edges=[event('root','v','a',100,2),event('old','a','b',10,1),event('other','a','b',10,3,asset='other'),event('one','a','b',10,3),event('two','b','c',10,4)]
    r=run(edges,max_hops=1)
    assert [e['id'] for e in r['edges']]==['root','one']
    assert max(e['hop_number'] for e in r['edges'])==1
    r=run(edges,max_nodes=2)
    assert len(r['nodes'])==2 and r['coverage']=='partial'
    r=run(edges,end_timestamp=25)
    assert len(r['edges'])==1

def test_multiple_incoming_lots_and_cycle():
    edges=[event('root','v','a',100,1),event('ab','a','b',30,2),event('ac','a','c',70,3),event('cb','c','b',70,4),event('ba','b','a',100,5),event('ax','a','x',100,6)]
    r=run(edges,max_hops=5)
    assert int(r['remaining_attributed_raw']['x'])==100
    assert sum(int(v) for v in r['remaining_attributed_raw'].values())==100
    assert len({e['id'] for e in r['edges']})==len(r['edges'])

def test_missing_root_and_provider_failure():
    provider=Fixture([event('root','v','a',100,1)])
    provider.outgoing=lambda *args: (_ for _ in ()).throw(Unavailable('offline'))
    r=trace({'tx_hash':'root','event_index':-1,'mode':'INVESTIGATION','max_hops':2,'max_nodes':10},provider)
    assert r['coverage']=='partial' and len(r['edges'])==1
    with pytest.raises(Unavailable):
        trace({'tx_hash':'root','event_index':9},provider)

def test_rpc_never_falls_back(monkeypatch):
    monkeypatch.delenv('ETH_RPC_URL',raising=False)
    with pytest.raises(Unavailable):EVMProvider('ETH',lambda _: 'id').events('0x'+'1'*64)

def test_failed_receipt_and_decimals(monkeypatch):
    p=EVMProvider('BSC',lambda _: 'id')
    p.rpc=lambda method,args: ('0x38' if method=='eth_chainId' else {'to':'b','from':'a','value':'0x0'} if method=='eth_getTransactionByHash' else {'status':'0x0'},'id')
    assert p.events('hash')==[]
    assert tron_address('410000000000000000000000000000000000000000')=='T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb'

def test_shared_funding_is_scoped_inference():
    r=run([event('root','v','a',100,1),event('ab','a','b',40,2),event('ac','a','c',60,3)])
    finding=next(f for f in r['findings'] if f['rule']=='shared_funding')
    assert finding['classification']=='inference'
    assert finding['related_addresses']==['b','c']
    assert len(finding['evidence_ids'])==2

def test_selected_root_cannot_silently_change_after_confirmation():
    edges=[event('root','a','b',100,1)]
    with pytest.raises(Unavailable,match='changed'):
        run(edges,expected_root={'raw_amount':'99'})
