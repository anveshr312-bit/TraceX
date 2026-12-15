from eth_abi import encode
from backend.investigation.bridges import cctp_v1_link,SENT,RECEIVED

def test_cctp_exact_message_match_and_wrong_domain_rejected():
    sender=bytes.fromhex('ab'*32);body=b'preserved message body';nonce=123
    message=(0).to_bytes(4,'big')+(0).to_bytes(4,'big')+(7).to_bytes(4,'big')+nonce.to_bytes(8,'big')+sender+b'\0'*64+body
    source={'status':'0x1','transactionHash':'source','logs':[{'address':'0xsource','topics':[SENT],'data':'0x'+encode(['bytes'],[message]).hex(),'logIndex':'0x1'}]}
    destination={'status':'0x1','transactionHash':'destination','logs':[{'address':'0xdest','topics':[RECEIVED,'0x'+'0'*64,hex(nonce)],'data':'0x'+encode(['uint32','bytes32','bytes'],[0,sender,body]).hex(),'logIndex':'0x2'}]}
    a,b={'address':'0xsource','domain':0},{'address':'0xdest','domain':7}
    assert cctp_v1_link(source,destination,a,b)['status']=='protocol_message_matched'
    assert cctp_v1_link(source,destination,a,{**b,'domain':8})['status']=='unresolved'
    destination['logs'][0]['data']='0x'+encode(['uint32','bytes32','bytes'],[0,sender,b'altered']).hex()
    assert cctp_v1_link(source,destination,a,b)['status']=='unresolved'

def test_malformed_and_unregistered_bridge_do_not_match():
    receipt={'status':'0x1','logs':[{'address':'x','topics':[SENT],'data':'0x1234'}]}
    assert cctp_v1_link(receipt,receipt,{'address':'x','domain':0},{'address':'y','domain':7})['status']=='unresolved'
