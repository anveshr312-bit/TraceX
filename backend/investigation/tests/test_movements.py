import pytest
from eth_abi import encode
from backend.investigation.movements import native_calls,v2_swap,cctp_mint,SWAP,ZERO
from backend.investigation.providers import TRANSFER

A='0x'+'a'*40;POOL='0x'+'b'*40;T0='0x'+'c'*40;T1='0x'+'d'*40

def transfer(token,src,dst,value,index):
    return {'address':token,'topics':[TRANSFER,'0x'+'0'*24+src[2:],'0x'+'0'*24+dst[2:]],'data':hex(value),'logIndex':hex(index)}

def test_internal_calls_exclude_reverted_subtrees_and_delegate_value():
    tree={'type':'CALL','from':A,'to':POOL,'value':'0x64','calls':[
        {'type':'CALL','from':POOL,'to':A,'value':'0x5'},
        {'type':'CALL','error':'revert','calls':[{'type':'CALL','from':POOL,'to':A,'value':'0x9'}]},
        {'type':'DELEGATECALL','from':POOL,'to':A,'value':'0x64'}]}
    events=native_calls(tree)
    assert len(events)==1 and events[0]['raw_amount']=='5' and events[0]['call_path']==[0]
    tree['error']='revert';assert native_calls(tree)==[]

def test_direct_swap_caps_output_and_rejects_ambiguous_route():
    receipt={'status':'0x1','logs':[transfer(T0,A,POOL,100,4),transfer(T1,POOL,A,200,5),
        {'address':POOL,'topics':[SWAP,'0x'+'0'*64,'0x'+'0'*24+A[2:]],'data':'0x'+encode(['uint256']*4,[100,0,0,200]).hex(),'logIndex':'0x6'}]}
    edge={'to':POOL,'from':A,'asset':T0,'event_index':4,'raw_amount':'100','attributed_raw':'30'}
    proof=v2_swap(receipt,edge,{'token0':T0,'token1':T1})
    assert proof['root_attributed_raw']=='60' and proof['event_index']==5
    receipt['logs'].insert(0,transfer(T0,A,POOL,1,3))
    with pytest.raises(ValueError):v2_swap(receipt,edge,{'token0':T0,'token1':T1})

def test_cctp_continuation_requires_exact_attributed_burn_and_mint():
    sm='0x'+'1'*40;dm='0x'+'2'*40
    body=b'\0'*4+bytes.fromhex(T0[2:].zfill(64))+bytes.fromhex(A[2:].zfill(64))+(100).to_bytes(32,'big')+bytes.fromhex(A[2:].zfill(64))
    proof={'status':'protocol_message_matched','message_body_hex':body.hex(),'message_sender_hex':sm[2:].zfill(64),'message_recipient_hex':dm[2:].zfill(64),'source_tx':'source'}
    edges=[{'id':'burn','tx_hash':'source','asset':T0,'from':A,'to':ZERO,'raw_amount':'100','attributed_raw':'30','decimals':6}]
    receipt={'status':'0x1','logs':[transfer(T1,ZERO,A,100,9)]}
    sc={'messenger':sm,'token':T0};dc={'messenger':dm,'token':T1}
    result=cctp_mint(proof,edges,receipt,sc,dc)
    assert result['root_attributed_raw']=='30' and result['event_index']==9
    receipt['logs'][0]['data']=hex(101)
    with pytest.raises(ValueError):cctp_mint(proof,edges,receipt,sc,dc)
