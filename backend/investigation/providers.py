"""Read-only providers. Empty results and unavailable providers never become simulations."""
import os
import time
import base64
import json
from urllib.parse import urlsplit
import requests

TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
CHAINS = {'ETH': ('1', 'ETH'), 'POLYGON': ('137', 'POL'), 'BSC': ('56', 'BNB')}

class Unavailable(RuntimeError):
    pass

class BudgetExhausted(Unavailable):
    """A scheduling boundary, not a terminal investigation failure."""

class RetryableUnavailable(Unavailable):
    """A transient provider failure; the worker schedules a bounded retry."""
    def __init__(self, message, retry_after=None):
        super().__init__(message)
        self.retry_after = retry_after

def retry_delay(value, now=None):
    """RFC 9110 Retry-After: decimal seconds or an HTTP date; invalid values ignored."""
    from email.utils import parsedate_to_datetime
    if not value:return None
    try:
        value=str(value).strip()
        seconds=int(value) if value.isdigit() else parsedate_to_datetime(value).timestamp()-(time.time() if now is None else now)
        return max(0,seconds)
    except (ValueError,TypeError,OverflowError):
        return None

def reusable_response(content):
    data = content.get('response')
    if content.get('status') != 200 or not isinstance(data, dict) or 'error' in data:
        return False
    # Etherscan returns errors/rate limits as HTTP 200 with a string result.
    if data.get('status') == '0' and not isinstance(data.get('result'), list):
        return False
    return True

def query_identity(query):
    # Public TRON paths contain the address being queried. RPC paths may contain
    # secrets and are intentionally absent; chain/provider scope is per run.
    from backend.investigation.store import canonical
    return canonical({k: query.get(k) for k in ('method', 'parameters', 'payload', 'public_path')})

def public_query(method, url, params=None, payload=None):
    source = urlsplit(url)
    query = {'method': method, 'provider': source.hostname,
             'parameters': {k: v for k, v in (params or {}).items() if k.lower() not in ('apikey', 'api_key')},
             'payload': payload}
    if source.hostname == 'api.trongrid.io':
        query['public_path'] = source.path
    return query

class Provider:
    def __init__(self, chain, capture, pages=5, deadline=None):
        self.chain, self.capture, self.pages = chain, capture, pages
        slice_secs = int(os.getenv('TRACEX_SLICE_SECONDS', '20' if os.getenv('VERCEL') else '180'))
        self.deadline = deadline or time.monotonic() + slice_secs
        self.reasons = set()
        self.cache = {}
        self.responses = {}
        self.end_timestamp = None
        self.scan_cursors = {}
        self.coverage_gaps = []

    def restore(self, records):
        """Reuse hash-checked evidence from this run, including across worker slices."""
        from backend.investigation.store import digest
        for record in records:
            if digest(record.content) != record.id:
                raise Unavailable('Preserved provider evidence changed; continuation refused')
            content = record.content
            if 'query' in content and reusable_response(content):
                self.responses.setdefault(query_identity(content['query']), (content['response'], record.id))

    def http(self, method, url, *, params=None, payload=None, headers=None):
        query = public_query(method, url, params, payload)
        identity = query_identity(query)
        if identity in self.responses:
            return self.responses[identity]
        if time.monotonic() >= self.deadline:
            raise BudgetExhausted('Background work slice ended; saved responses will be reused automatically')
        # Configured RPC paths may contain credentials, so never persist the URL path.
        try:
            with requests.request(method, url, params=params, json=payload, headers=headers,
                                  timeout=min(15, max(1, self.deadline-time.monotonic())),
                                  allow_redirects=False, stream=True) as response:
                chunks, size = [], 0
                for chunk in response.iter_content(65536):
                    size += len(chunk)
                    if size > 10_000_000:
                        raise Unavailable('Provider response exceeds the 10 MB response limit')
                    if time.monotonic() >= self.deadline:
                        raise BudgetExhausted('Background work slice ended while receiving a response')
                    chunks.append(chunk)
                raw = b''.join(chunks)
                retry_after=response.headers.get('Retry-After') or response.headers.get('retry-after')
                try:
                    data = json.loads(raw)
                except (ValueError, UnicodeDecodeError):
                    data = None
                evidence = self.capture({'query': query, 'status': response.status_code, 'response': data,
                                         'body_base64': base64.b64encode(raw).decode(),
                                         'body_scope': 'HTTP entity bytes after transport decompression',
                                         'content_type': response.headers.get('content-type'),
                                         'retry_after': str(retry_after)[:128] if retry_after else None,
                                         'retrieved_at': time.time(), 'mode': 'INVESTIGATION'})
                if response.status_code in (429, 502, 503, 504):
                    delay=retry_delay(retry_after)
                    if delay is not None and delay>86400:
                        raise Unavailable('Provider requests a wait longer than one day; administrator should review quota/service availability')
                    raise RetryableUnavailable(f'Provider temporarily unavailable (HTTP {response.status_code}); saved evidence retained',retry_after=delay)
                if response.status_code in (401,403):
                    raise Unavailable(f'Provider access denied (HTTP {response.status_code}); administrator must check credentials, plan quota and origin restrictions')
                if response.status_code != 200 or not isinstance(data, dict):
                    raise Unavailable(f'Provider returned unusable HTTP {response.status_code} response; evidence {evidence}')
                if data.get('status') == '0' and isinstance(data.get('result'), str) and any(
                        text in data['result'].lower() for text in ('rate limit', 'max rate', 'timeout', 'temporarily unavailable')):
                    raise RetryableUnavailable('Historical index temporarily unavailable or rate limited')
                if reusable_response({'status':response.status_code,'response':data}):
                    self.responses[identity] = (data, evidence)
                return data, evidence
        except (requests.RequestException, ValueError):
            if time.monotonic() >= self.deadline:
                raise BudgetExhausted('Background work slice ended during a provider request') from None
            raise RetryableUnavailable('Provider request failed; saved evidence retained') from None

    def event(self, tx, index, sender, recipient, raw, decimals, asset, block, timestamp, order, evidence):
        raw = int(raw)
        if raw < 0 or not 0 <= decimals <= 255:
            raise Unavailable('Invalid provider amount or decimals')
        return {'id': f'{self.chain}:{tx}:{index}', 'chain': self.chain, 'tx_hash': tx,
                'event_index': index, 'from': sender, 'to': recipient, 'raw_amount': str(raw),
                'decimals': decimals, 'asset': asset, 'block': block, 'timestamp': timestamp,
                'order': [block, order, index], 'evidence_id': evidence, 'mode': 'INVESTIGATION',
                'classification': 'observed_transfer'}

class EVMProvider(Provider):
    def rpc(self, method, params):
        key = ('rpc', method, json.dumps(params, sort_keys=True))
        if key in self.cache:
            return self.cache[key]
        endpoint = 'https://recorded.invalid' if getattr(self, 'replay', False) else os.getenv(f'{self.chain}_RPC_URL')
        if not endpoint:
            raise Unavailable(f'{self.chain}_RPC_URL is not configured')
        data, eid = self.http('POST', endpoint, payload={'jsonrpc': '2.0', 'id': 1, 'method': method, 'params': params})
        if isinstance(data.get('error'),dict):
            error=data['error'];code=error.get('code');message=str(error.get('message','')).lower()
            if code==429 or any(s in message for s in ('rate limit','too many requests','compute units per second')):
                raise RetryableUnavailable(f'RPC {method} rate limited; evidence {eid}')
            if code==-32603 or any(s in message for s in ('temporarily unavailable','please try again','internal server error')):
                raise RetryableUnavailable(f'RPC {method} temporarily unavailable; evidence {eid}')
            if code==-32601:
                raise Unavailable(f'RPC {method} is unsupported by this provider; administrator must configure the required capability')
            if any(s in message for s in ('missing trie','historical state','archive')):
                raise Unavailable(f'RPC {method} requires historical/archive access unavailable from this provider')
        if 'error' in data or data.get('result') is None:
            raise Unavailable(f'RPC {method} returned no usable result')
        self.cache[key] = (data['result'], eid)
        return self.cache[key]

    def events(self, tx_hash):
        if tx_hash in self.cache:
            return self.cache[tx_hash]
        chain_id, _ = self.rpc('eth_chainId', [])
        if int(chain_id, 16) != int(CHAINS[self.chain][0]):
            raise Unavailable('Configured RPC chain ID does not match investigation')
        tx, _ = self.rpc('eth_getTransactionByHash', [tx_hash])
        receipt, eid = self.rpc('eth_getTransactionReceipt', [tx_hash])
        if receipt.get('status') != '0x1':
            self.cache[tx_hash] = []
            return []
        if receipt.get('transactionHash', '').lower() != tx_hash.lower():
            raise Unavailable('Provider receipt transaction mismatch')
        block_num = int(receipt['blockNumber'], 16)
        latest, _ = self.rpc('eth_blockNumber', [])
        confirmations = getattr(self, 'confirmations', None)
        if confirmations is None:
            confirmations = int(os.getenv('EVM_CONFIRMATIONS', '12'))
        self.snapshot_block = int(latest, 16) - confirmations
        if int(latest, 16) - block_num < confirmations:
            raise Unavailable('Transaction has insufficient confirmations')
        block, _ = self.rpc('eth_getBlockByHash', [receipt['blockHash'], False])
        timestamp, order = int(block['timestamp'], 16), int(receipt['transactionIndex'], 16)
        output = []
        if tx.get('to'):
            output.append(self.event(tx_hash, -1, tx['from'].lower(), tx['to'].lower(), int(tx['value'], 16),
                                     18, 'native', block_num, timestamp, order, eid))
        for log in receipt.get('logs', []):
            topics = log.get('topics', [])
            if len(topics) != 3 or topics[0].lower() != TRANSFER or log.get('removed'):
                continue
            contract = log['address'].lower()
            if getattr(self, 'focus_asset', contract) != contract:
                continue
            key = ('decimals', contract, receipt['blockNumber'])
            if key not in self.cache:
                try:
                    value, _ = self.rpc('eth_call', [{'to': contract, 'data': '0x313ce567'}, receipt['blockNumber']])
                except Unavailable as exc:
                    if getattr(self, 'focus_asset', None) == contract:
                        raise
                    self.reasons.add(f'Skipped ERC-20 log for {contract}: {exc}')
                    continue
                dec = None
                if isinstance(value, str):
                    clean = value.strip()
                    if clean.startswith(('0x', '0X')) and len(clean) > 2:
                        try:
                            parsed = int(clean, 16)
                            if 0 <= parsed <= 255:
                                dec = parsed
                        except ValueError:
                            dec = None
                if dec is None:
                    if getattr(self, 'focus_asset', None) == contract:
                        raise Unavailable(f'ERC-20 decimal metadata unavailable for {contract}')
                    self.reasons.add(f'Skipped ERC-20 log for {contract}: decimal metadata unavailable')
                    continue
                self.cache[key] = dec
            output.append(self.event(tx_hash, int(log['logIndex'], 16), '0x'+topics[1][-40:].lower(),
                                     '0x'+topics[2][-40:].lower(), int(log['data'], 16), self.cache[key],
                                     contract, block_num, timestamp, order, eid))
        self.cache[tx_hash] = output
        if getattr(self,'include_internal',False):
            try:
                calls, trace_evidence=self.rpc('debug_traceTransaction',[tx_hash,{'tracer':'callTracer','timeout':'10s'}])
                from backend.investigation.movements import native_calls
                for movement in native_calls(calls):
                    item=self.event(tx_hash,movement['index'],movement['from'],movement['to'],movement['raw_amount'],18,'native',block_num,timestamp,order,trace_evidence)
                    item['call_path']=movement['call_path'];item['movement_type']='internal_native';output.append(item)
            except (BudgetExhausted, RetryableUnavailable):
                self.cache.pop(tx_hash, None)
                raise
            except Unavailable as exc:
                self.reasons.add('Internal transfer tracing unavailable: '+str(exc))
        return output

    def outgoing(self, address, root):
        key = 'recorded' if getattr(self, 'replay', False) else os.getenv('ETHERSCAN_API_KEY')
        if not key:
            raise Unavailable('ETHERSCAN_API_KEY is required for historical discovery')
        self.reasons.add('Swaps are not automatically followed; use supported protocol review for a separate capped continuation')
        if not getattr(self,'include_internal',False):self.reasons.add('Internal native transfers are excluded')
        action = 'txlist' if root['asset'] == 'native' else 'tokentx'
        end_block = getattr(self, 'snapshot_block', 999999999)
        if self.end_timestamp is not None:
            boundary, _ = self.http('GET', 'https://api.etherscan.io/v2/api', params={
                'chainid': CHAINS[self.chain][0], 'module': 'block', 'action': 'getblocknobytime',
                'timestamp': self.end_timestamp, 'closest': 'before', 'apikey': key})
            if boundary.get('status') != '1' or not str(boundary.get('result', '')).isdigit():
                raise Unavailable('Historical index could not resolve the investigation end time to a block')
            end_block = min(end_block, int(boundary['result']))
            if not getattr(self, 'replay', False):
                time.sleep(0.25)
        actions = [action]
        if root['asset']=='native' and getattr(self,'include_internal',False):
            actions.append('txlistinternal')
        seen = set()
        for history_action in actions:
            cursor_key = address + ':' + history_action
            cursor = self.scan_cursors.setdefault(cursor_key, {'page':1, 'row':0, 'done':False})
            if cursor['done']:
                continue
            for page in range(cursor['page'], self.pages+1):
                if page > 1 and not getattr(self, 'replay', False):
                    time.sleep(0.25)
                params = {'chainid':CHAINS[self.chain][0], 'module':'account', 'action':history_action,
                          'address':address, 'startblock':root['block'], 'endblock':end_block,
                          'page':page, 'offset':100, 'sort':'asc', 'apikey':key}
                if history_action=='tokentx':
                    params['contractaddress']=root['asset']
                data,_=self.http('GET','https://api.etherscan.io/v2/api',params=params)
                rows=data.get('result')
                if data.get('status')=='0' and rows==[]:
                    cursor['done']=True
                    break
                if data.get('status')!='1' or not isinstance(rows,list):
                    raise Unavailable('Historical index unavailable, unsupported plan, or invalid credentials')
                for index in range(cursor['row'], len(rows)):
                    row=rows[index]
                    after_end=self.end_timestamp is not None and row.get('timeStamp') and int(row['timeStamp'])>self.end_timestamp
                    if not after_end and row.get('from','').lower()==address:
                        for item in self.events(row['hash'].lower()):
                            if item['from']==address and item['asset']==root['asset'] and item['id'] not in seen:
                                seen.add(item['id'])
                                yield item
                    cursor['row']=index+1
                if len(rows)<100:
                    cursor['done']=True
                    break
                cursor.update(page=page+1,row=0)
            else:
                self.reasons.add('Internal transfer history page budget reached' if history_action=='txlistinternal' else 'Historical provider page budget reached')
                self.coverage_gaps.append({'address':address,'reason':f'{history_action} history page limit reached; later pages were not examined'})
                cursor['done']=True
        return


def tron_address(hex_address):
    """Base58Check conversion; case is significant on TRON."""
    import hashlib
    alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
    raw = bytes.fromhex(hex_address)
    raw += hashlib.sha256(hashlib.sha256(raw).digest()).digest()[:4]
    value, result = int.from_bytes(raw, 'big'), ''
    while value:
        value, mod = divmod(value, 58)
        result = alphabet[mod] + result
    return '1' * (len(raw)-len(raw.lstrip(b'\0'))) + result

class TronProvider(Provider):
    def call(self, path, payload=None, params=None):
        headers = {'TRON-PRO-API-KEY': os.getenv('TRONGRID_API_KEY', '')}
        return self.http('POST' if payload is not None else 'GET', 'https://api.trongrid.io'+path,
                         payload=payload, params=params, headers=headers)

    def events(self, tx_hash):
        if tx_hash in self.cache:
            return self.cache[tx_hash]
        tx, _ = self.call('/walletsolidity/gettransactionbyid', {'value': tx_hash})
        info, eid = self.call('/walletsolidity/gettransactioninfobyid', {'value': tx_hash})
        if not tx or not info:
            raise Unavailable('Confirmed TRON transaction unavailable')
        if not all(r.get('contractRet') == 'SUCCESS' for r in tx.get('ret', [])) or not tx.get('ret'):
            self.cache[tx_hash] = []
            return []
        block, timestamp = info['blockNumber'], info['blockTimeStamp']//1000
        # TRON account APIs do not provide transaction order within a block: conservative boundary.
        self.reasons.add('TRON same-block ordering unresolved; same-block downstream movements are excluded')
        output = []
        for contract in tx.get('raw_data', {}).get('contract', []):
            if contract['type'] == 'TransferContract':
                v = contract['parameter']['value']
                output.append(self.event(tx_hash, -1, tron_address(v['owner_address']), tron_address(v['to_address']),
                                         v['amount'], 6, 'native', block, timestamp, 0, eid))
        for index, log in enumerate(info.get('log', [])):
            topics = log.get('topics', [])
            if len(topics) != 3 or topics[0].lower() != TRANSFER[2:]:
                continue
            address = tron_address('41'+log['address'][-40:])
            if getattr(self, 'focus_asset', address) != address:
                continue
            decimals, _ = self.call('/walletsolidity/triggerconstantcontract', {
                'owner_address': '41'+topics[1][-40:], 'contract_address': '41'+log['address'][-40:],
                'function_selector': 'decimals()', 'visible': False})
            values = decimals.get('constant_result', [])
            if not values:
                raise Unavailable('TRC-20 decimal metadata unavailable')
            output.append(self.event(tx_hash, index, tron_address('41'+topics[1][-40:]),
                                     tron_address('41'+topics[2][-40:]), int(log['data'], 16), int(values[0], 16),
                                     address, block, timestamp, 0, eid))
        self.cache[tx_hash] = output
        return output

    def outgoing(self, address, root):
        suffix = '/trc20' if root['asset'] != 'native' else ''
        params = {'only_confirmed': 'true', 'only_from': 'true', 'limit': 200,
                  'min_timestamp': root['timestamp']*1000, 'order_by': 'block_timestamp,asc'}
        if self.end_timestamp is not None:
            params['max_timestamp'] = self.end_timestamp * 1000
        if suffix:
            params['contract_address'] = root['asset']
        cursor=self.scan_cursors.setdefault(address, {'page':0,'row':0,'fingerprint':None,'done':False})
        if cursor['done']:
            return
        seen=set()
        for page in range(cursor['page'],self.pages):
            if cursor['fingerprint']:
                params['fingerprint']=cursor['fingerprint']
            data,_=self.call(f'/v1/accounts/{address}/transactions{suffix}',params=params.copy())
            if data.get('success') is not True or not isinstance(data.get('data'),list):
                raise Unavailable('TRON history index unavailable')
            rows=data['data']
            for index in range(cursor['row'],len(rows)):
                row=rows[index]
                tx_hash=row.get('transaction_id') or row.get('txID')
                if not tx_hash:
                    raise Unavailable('TRON history missing transaction identity')
                for item in self.events(tx_hash):
                    if item['from']==address and item['asset']==root['asset'] and item['id'] not in seen:
                        seen.add(item['id'])
                        yield item
                cursor['row']=index+1
            fingerprint=data.get('meta',{}).get('fingerprint')
            if not fingerprint or not rows:
                cursor['done']=True
                break
            cursor.update(page=page+1,row=0,fingerprint=fingerprint)
        else:
            self.reasons.add('Historical provider page budget reached')
            self.coverage_gaps.append({'address':address,'reason':'TRON history page limit reached; later pages were not examined'})
            cursor['done']=True
        self.reasons.add('Internal TRX transfers and swaps are not followed')
        return


def provider_for(chain, capture, pages=5):
    return (TronProvider if chain == 'TRON' else EVMProvider)(chain, capture, pages)
