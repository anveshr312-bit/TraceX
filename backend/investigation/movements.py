"""Strict supported movement decoders. Unsupported routes stay unresolved."""
from eth_abi import decode
from eth_utils import keccak
from backend.investigation.providers import TRANSFER
SWAP='0x'+keccak(text='Swap(address,uint256,uint256,uint256,uint256,address)').hex()
ZERO='0x'+'0'*40

def native_calls(root):
    output=[];index=0
    def visit(frame,path=()):
        nonlocal index
        index+=1
        if frame.get('error'):return
        kind=frame.get('type','').upper()
        raw=int(frame.get('value','0x0'),16)
        if path and kind in ('CALL','CREATE','CREATE2','SELFDESTRUCT') and raw>0 and frame.get('from') and frame.get('to'):
            output.append({'index':1_000_000_000+index,'from':frame['from'].lower(),'to':frame['to'].lower(),'raw_amount':str(raw),'call_path':list(path)})
        for child_index,child in enumerate(frame.get('calls',[])):visit(child,path+(child_index,))
    visit(root)
    return output

def transfer_logs(receipt):
    result=[]
    for log in receipt.get('logs',[]):
        topics=log.get('topics',[])
        if log.get('removed') or len(topics)!=3 or topics[0].lower()!=TRANSFER:continue
        result.append({'index':int(log['logIndex'],16),'token':log['address'].lower(),'from':'0x'+topics[1][-40:].lower(),'to':'0x'+topics[2][-40:].lower(),'amount':int(log['data'],16)})
    return result

def v2_swap(receipt,edge,pool_config):
    """Only one registered pair and a direct same-wallet token-in/token-out route."""
    if receipt.get('status')!='0x1':raise ValueError('Successful receipt required')
    pool=edge['to'];token0=pool_config['token0'].lower();token1=pool_config['token1'].lower()
    logs=transfer_logs(receipt)
    swaps=[l for l in receipt.get('logs',[]) if l['address'].lower()==pool and l.get('topics',[None])[0]==SWAP and not l.get('removed')]
    if len(swaps)!=1:raise ValueError('Exactly one registered pool swap is supported')
    swap=swaps[0]
    if len(swap['topics'])!=3:raise ValueError('Malformed swap topics')
    a,b,c,d=decode(['uint256']*4,bytes.fromhex(swap['data'][2:]))
    if a>0 and b==0 and c==0 and d>0:incoming,outgoing,quantity,received=token0,token1,a,d
    elif b>0 and a==0 and d==0 and c>0:incoming,outgoing,quantity,received=token1,token0,b,c
    else:raise ValueError('Multi-sided/flash liquidity movement is unsupported')
    recipient='0x'+swap['topics'][2][-40:].lower()
    if recipient!=edge['from'] or edge['asset']!=incoming or int(edge['raw_amount'])!=quantity:raise ValueError('Only direct same-wallet swaps with exact input evidence are supported')
    ins=[l for l in logs if l['token']==incoming and l['to']==pool]
    outs=[l for l in logs if l['token']==outgoing and l['from']==pool]
    if len(ins)!=1 or len(outs)!=1 or ins[0]['index']!=edge['event_index'] or outs[0]['to']!=recipient or outs[0]['amount']!=received:
        raise ValueError('Ambiguous, fee-on-transfer or routed swap cannot be attributed')
    tracked=int(edge['attributed_raw'])
    if not 0<tracked<=quantity:raise ValueError('No valid attributed input')
    # Proportional upper bound, rounding up by at most one output base unit.
    cap=min(received,(received*tracked+quantity-1)//quantity)
    return {'protocol':'UNISWAP_V2_DIRECT','event_index':outs[0]['index'],'asset':outgoing,'root_attributed_raw':str(cap),
            'observed_output_raw':str(received),'input_attributed_raw':str(tracked),'input_observed_raw':str(quantity),
            'method':'proportional upper bound, rounded up to one output base unit','registry':pool_config}

def cctp_mint(proof,source_edges,destination_receipt,source_config,destination_config):
    if destination_receipt.get('status')!='0x1':raise ValueError('Successful destination receipt required')
    if proof.get('status')!='protocol_message_matched':raise ValueError('Exact protocol message match required')
    body=bytes.fromhex(proof['message_body_hex'])
    if len(body)!=132 or int.from_bytes(body[:4],'big')!=0:raise ValueError('Unsupported CCTP burn message')
    # Bind generic transmitter messages to reviewed token messengers and tokens.
    sender='0x'+proof['message_sender_hex'][-40:]
    recipient='0x'+proof['message_recipient_hex'][-40:]
    if sender!=source_config['messenger'].lower() or recipient!=destination_config['messenger'].lower():raise ValueError('Token messenger registry mismatch')
    token='0x'+body[4:36].hex()[-40:];owner='0x'+body[100:132].hex()[-40:]
    target='0x'+body[36:68].hex()[-40:];value=int.from_bytes(body[68:100],'big')
    if token!=source_config['token'].lower():raise ValueError('Source token registry mismatch')
    candidates=[e for e in source_edges if e['tx_hash']==proof['source_tx'] and e['asset']==token and e['from']==owner and e['to']==ZERO and int(e['raw_amount'])==value and int(e['attributed_raw'])>0]
    mints=[l for l in transfer_logs(destination_receipt) if l['token']==destination_config['token'].lower() and l['from']==ZERO and l['to']==target and l['amount']==value]
    if len(candidates)!=1 or len(mints)!=1:raise ValueError('Unique attributed burn and exact mint required; this crossing remains unresolved')
    return {'protocol':'CCTP_V1_BURN_MINT','event_index':mints[0]['index'],'asset':destination_config['token'].lower(),
            'expected_decimals':candidates[0]['decimals'],
            'root_attributed_raw':candidates[0]['attributed_raw'],'source_event_id':candidates[0]['id'],
            'observed_output_raw':str(value),'method':'Exact verified burn/mint message, carrying only the attributed input base units',
            'source_registry':source_config,'destination_registry':destination_config}
