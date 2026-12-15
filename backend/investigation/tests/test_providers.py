from types import SimpleNamespace
import pytest
from backend.investigation.providers import EVMProvider,TronProvider,TRANSFER,Unavailable
from backend.investigation.replay import replay
from backend.investigation.engine import trace

def fixtures():
    tx='0x'+'1'*64;a='0x'+'a'*40;b='0x'+'b'*40;token='0x'+'c'*40
    responses={
        'eth_chainId':'0x1','eth_getTransactionByHash':{'from':a,'to':b,'value':'0x0'},
        'eth_getTransactionReceipt':{'status':'0x1','transactionHash':tx,'blockNumber':'0x10','blockHash':'block','transactionIndex':'0x0','logs':[
            {'address':token,'topics':[TRANSFER,'0x'+'0'*24+a[2:],'0x'+'0'*24+b[2:]],'logIndex':'0x0','data':hex(1234567)}]},
        'eth_blockNumber':'0x30','eth_getBlockByHash':{'timestamp':'0x100'},'eth_call':'0x6'}
    return tx,responses

def test_evm_token_raw_decimal_zero_and_offline_replay(monkeypatch):
    monkeypatch.setenv('ETH_RPC_URL','https://configured.invalid');monkeypatch.setenv('ETHERSCAN_API_KEY','not-used')
    tx,responses=fixtures();records=[]
    class RecordedNetwork(EVMProvider):
        def http(self,method,url,params=None,payload=None,headers=None):
            result={'result':responses[payload['method']]} if payload else {'status':'1','result':[]}
            record={'query':{'method':method,'parameters':{k:v for k,v in (params or {}).items() if k!='apikey'},'payload':payload},'status':200,'response':result}
            eid=str(len(records));records.append(SimpleNamespace(content=record,id=eid));return result,eid
    p=RecordedNetwork('ETH',lambda _:None)
    request={'tx_hash':tx,'event_index':0,'mode':'INVESTIGATION','chain':'ETH','max_pages':5,'max_hops':3,'max_nodes':10}
    actual=trace(request,p)
    assert actual['edges'][0]['amount']=='1.234567'
    assert p.events(tx)[0]['raw_amount']=='0'
    reconstructed=replay(request,records,[])
    assert reconstructed==actual

def test_rpc_chain_mismatch():
    p=EVMProvider('ETH',lambda _:None);p.rpc=lambda *args:('0x38','id')
    with pytest.raises(Unavailable,match='chain ID'):p.events('x')

def test_tron_native_confirmed_zero():
    p=TronProvider('TRON',lambda _:None)
    tx={'ret':[{'contractRet':'SUCCESS'}],'raw_data':{'contract':[{'type':'TransferContract','parameter':{'value':{'owner_address':'41'+'0'*40,'to_address':'41'+'1'*40,'amount':0}}}]}}
    p.call=lambda path,*args,**kwargs:(tx if path.endswith('/gettransactionbyid') else {'blockNumber':10,'blockTimeStamp':10000},'eid')
    event=p.events('hash')[0]
    assert event['raw_amount']=='0' and event['decimals']==6 and event['from'].startswith('T')

def test_history_pagination_marks_incomplete(monkeypatch):
    monkeypatch.setenv('ETHERSCAN_API_KEY','not-used')
    p=EVMProvider('BSC',lambda _:None,pages=1)
    p.http=lambda *args,**kwargs:({'status':'1','result':[{'from':'other'}]*100},'eid')
    assert list(p.outgoing('target',{'asset':'native','block':0}))==[]
    assert 'Historical provider page budget reached' in p.reasons

def test_provider_preserves_original_bytes_and_non_json_failure(monkeypatch):
    import base64
    from backend.investigation.providers import Provider
    class Response:
        status_code=200
        headers={'content-type':'application/json'}
        body=b'{ "result" : 0 }'
        def __enter__(self):return self
        def __exit__(self,*args):pass
        def iter_content(self,*args):yield self.body
    response=Response();records=[]
    monkeypatch.setattr('backend.investigation.providers.requests.request',lambda *args,**kwargs:response)
    p=Provider('ETH',lambda record:records.append(record) or 'evidence')
    result,_=p.http('GET','https://provider.invalid/private-api-key',params={'apikey':'secret','address':'wallet'})
    assert result['result']==0
    assert base64.b64decode(records[0]['body_base64'])==response.body
    assert 'secret' not in str(records[0]) and 'private-api-key' not in str(records[0])
    response.body=b'upstream unavailable';response.status_code=503
    with pytest.raises(Unavailable):p.http('GET','https://provider.invalid')
    assert base64.b64decode(records[1]['body_base64'])==response.body
