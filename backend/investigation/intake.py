"""Complaint discovery: identify candidate transfers, never choose an incident implicitly."""
import os
import re
from decimal import Decimal
from typing import Literal
from pydantic import BaseModel, Field, model_validator, field_validator
from backend.investigation.providers import CHAINS, Unavailable
from backend.investigation.engine import amount

class Intake(BaseModel):
    reference: str = Field(min_length=1,max_length=160)
    wallet: str
    chain: Literal['ETH','POLYGON','BSC','TRON']='ETH'
    incident_timestamp: int = Field(ge=0)
    window_hours: int = Field(default=24,ge=1,le=168)
    asset: str = Field(default='native',max_length=80)
    amount: str | None = Field(default=None,pattern=r'^\d{1,78}(\.\d{1,30})?$')
    tx_hash: str | None = None
    direction: Literal['received','sent','either']='received'
    source_system: Literal['manual','authorized_import']='manual'
    external_reference: str | None = Field(default=None,max_length=160)

    @field_validator('reference','wallet','asset','amount','tx_hash','external_reference',mode='before')
    @classmethod
    def trim_pasted_text(cls,value,info):
        if isinstance(value,str):
            value=value.strip()
            if not value and info.field_name in ('amount','tx_hash','external_reference'):
                return None
        return value

    @model_validator(mode='after')
    def normalize(self):
        pattern=r'T[1-9A-HJ-NP-Za-km-z]{33}' if self.chain=='TRON' else r'0x[a-fA-F0-9]{40}'
        if not re.fullmatch(pattern,self.wallet):raise ValueError('Invalid wallet address for selected chain')
        if self.chain!='TRON':self.wallet=self.wallet.lower()
        native={'ETH':'ETH','POLYGON':'POL','BSC':'BNB','TRON':'TRX'}[self.chain]
        if self.asset.lower()=='any':self.asset='any'
        elif self.asset.lower()=='native' or self.asset.upper()==native:self.asset='native'
        elif not re.fullmatch(pattern,self.asset):raise ValueError('For tokens supply the contract address; symbols alone are ambiguous')
        elif self.chain!='TRON':self.asset=self.asset.lower()
        if self.tx_hash:
            if not re.fullmatch(r'(0x)?[a-fA-F0-9]{64}',self.tx_hash):raise ValueError('Invalid transaction hash')
            self.tx_hash=self.tx_hash.lower().removeprefix('0x')
            if self.chain!='TRON':self.tx_hash='0x'+self.tx_hash
        if not self.reference.strip():raise ValueError('Reference required')
        return self

def discover(payload, provider):
    if payload.asset=='any':
        combined={};limitations=[]
        for scope in ('native','tokens'):
            try:
                items,gaps=discover(payload.model_copy(update={'asset':scope}),provider)
                combined.update({item['id']:item for item in items});limitations.extend(gaps)
            except Unavailable as exc:limitations.append(f'{scope} discovery unavailable: {exc}')
        return sorted(combined.values(),key=lambda e:(e['reported_amount_matches'] is False,abs(e['timestamp']-payload.incident_timestamp),e['id'])),sorted(set(limitations))
    start=max(0,payload.incident_timestamp-payload.window_hours*3600)
    end=payload.incident_timestamp+payload.window_hours*3600
    hashes=[];limitations=[]
    if payload.tx_hash:
        hashes=[payload.tx_hash]
    elif payload.chain!='TRON':
        key=os.getenv('ETHERSCAN_API_KEY')
        if not key:raise Unavailable('ETHERSCAN_API_KEY is required for wallet discovery')
        base={'chainid':CHAINS[payload.chain][0],'apikey':key}
        def block_at(timestamp,closest):
            data,_=provider.http('GET','https://api.etherscan.io/v2/api',params={**base,'module':'block','action':'getblocknobytime','timestamp':timestamp,'closest':closest})
            if data.get('status')!='1':raise Unavailable('Unable to resolve incident time to a block')
            return int(data['result'])
        # Overlap boundary blocks, then apply exact timestamps to decoded events.
        first=block_at(start,'before');last=block_at(min(end,int(__import__('time').time())-60),'before')
        for page in range(1,provider.pages+1):
            params={**base,'module':'account','action':'txlist' if payload.asset=='native' else 'tokentx',
                    'address':payload.wallet,'startblock':first,'endblock':last,'page':page,'offset':100,'sort':'asc'}
            if payload.asset not in ('native','tokens'):params['contractaddress']=payload.asset
            data,_=provider.http('GET','https://api.etherscan.io/v2/api',params=params)
            rows=data.get('result')
            if data.get('status')=='0' and rows==[]:break
            if data.get('status')!='1' or not isinstance(rows,list):raise Unavailable('Wallet history unavailable or rate limited')
            hashes.extend(row['hash'].lower() for row in rows)
            if len(rows)<100:break
        else:limitations.append('Candidate history page limit reached')
    else:
        suffix='/trc20' if payload.asset!='native' else ''
        params={'only_confirmed':'true','limit':200,'min_timestamp':start*1000,'max_timestamp':end*1000,'order_by':'block_timestamp,asc'}
        if suffix and payload.asset!='tokens':params['contract_address']=payload.asset
        for _ in range(provider.pages):
            data,_=provider.call(f'/v1/accounts/{payload.wallet}/transactions{suffix}',params=params.copy())
            if not data.get('success'):raise Unavailable('TRON history unavailable')
            rows=data.get('data',[])
            hashes.extend(row.get('transaction_id') or row.get('txID') for row in rows)
            fingerprint=data.get('meta',{}).get('fingerprint')
            if not fingerprint or not rows:break
            params['fingerprint']=fingerprint
        else:limitations.append('Candidate history page limit reached')
    candidates=[]
    unique=list(dict.fromkeys(hashes))
    if len(unique)>100:limitations.append('Candidate receipt limit reached (100 transactions)')
    for tx in unique[:100]:
        try:
            events=provider.events(tx)
        except Unavailable as exc:
            limitations.append(str(exc));continue
        for event in events:
            matches=(event['to']==payload.wallet if payload.direction=='received' else event['from']==payload.wallet if payload.direction=='sent' else payload.wallet in (event['from'],event['to']))
            asset_match=(event['asset']!='native') if payload.asset=='tokens' else event['asset']==payload.asset
            if not matches or not asset_match or not start<=event['timestamp']<=end:continue
            formatted=amount(event['raw_amount'],event['decimals'])
            candidates.append({**event,'amount':formatted,'reported_amount_matches':None if payload.amount is None else Decimal(formatted)==Decimal(payload.amount),
                               'seconds_from_reported_time':abs(event['timestamp']-payload.incident_timestamp)})
    return sorted(candidates,key=lambda e:(e['reported_amount_matches'] is False,abs(e['timestamp']-payload.incident_timestamp),e['id'])),sorted(set(limitations)|provider.reasons)
