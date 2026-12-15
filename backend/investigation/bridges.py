"""CCTP v1 exact message correspondence. No amount/time heuristic and no inferred continuation."""
from eth_abi import decode
from eth_abi.exceptions import DecodingError
from eth_utils import keccak

SENT = '0x'+keccak(text='MessageSent(bytes)').hex()
RECEIVED = '0x'+keccak(text='MessageReceived(address,uint32,uint64,bytes32,bytes)').hex()

def cctp_v1_link(source_receipt, destination_receipt, source_config, destination_config):
    if source_receipt.get('status') != '0x1' or destination_receipt.get('status') != '0x1':
        return {'status':'unresolved','reason':'Successful receipts required'}
    for sent in source_receipt.get('logs', []):
        if sent.get('address','').lower()!=source_config['address'].lower() or sent.get('topics',[]) != [SENT] or sent.get('removed'):
            continue
        try:
            message, = decode(['bytes'], bytes.fromhex(sent['data'][2:]))
            if len(message)<116 or int.from_bytes(message[:4],'big')!=0:
                continue  # v2 is not silently parsed as v1.
            src, dst = int.from_bytes(message[4:8],'big'), int.from_bytes(message[8:12],'big')
            nonce, sender, body = int.from_bytes(message[12:20],'big'), message[20:52], message[116:]
            if src != source_config['domain'] or dst != destination_config['domain']:
                continue
            for received in destination_receipt.get('logs', []):
                topics=received.get('topics',[])
                if received.get('address','').lower()!=destination_config['address'].lower() or len(topics)!=3 or topics[0]!=RECEIVED or received.get('removed'):
                    continue
                domain, received_sender, received_body = decode(['uint32','bytes32','bytes'],bytes.fromhex(received['data'][2:]))
                if domain==src and int(topics[2],16)==nonce and received_sender==sender and received_body==body:
                    return {'status':'protocol_message_matched','protocol':'CCTP_V1','message_keccak256':'0x'+keccak(message).hex(),
                            'source_domain':src,'destination_domain':dst,'nonce':str(nonce),
                            'source_tx':source_receipt['transactionHash'],'destination_tx':destination_receipt['transactionHash'],
                            'source_log_index':sent['logIndex'],'destination_log_index':received['logIndex'],
                            'message_body_hex':body.hex(),'message_sender_hex':sender.hex(),'message_recipient_hex':message[52:84].hex(),
                            'scope':'Exact protocol message correspondence; token-mint attribution and automatic cross-chain continuation are not inferred.'}
        except (ValueError, KeyError, OverflowError, DecodingError):
            continue
    return {'status':'unresolved','reason':'No matching CCTP v1 message at the configured verified transmitters'}
