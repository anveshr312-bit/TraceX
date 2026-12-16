"""Reviewed attribution records and conflict-aware bulk staging; never a guessed label feed."""
import uuid
import re
from datetime import date, datetime, timedelta, timezone
from fastapi import HTTPException
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select
from backend.investigation.store import Label, LabelVersion, digest, audit


def today():
    return datetime.now(timezone.utc).date()


class LabelInput(BaseModel):
    chain: str = Field(pattern='^(ETH|POLYGON|BSC|TRON)$')
    address: str = Field(min_length=34, max_length=42)
    name: str = Field(min_length=1, max_length=160)
    kind: str = Field(pattern='^(EXCHANGE|BRIDGE|MIXER)$')
    source: str = Field(pattern=r'^https://', max_length=2000)
    verified_at: str
    jurisdiction: str = Field(min_length=1,max_length=160)
    compliance_contact: str = Field(min_length=1,max_length=300)
    confidence_basis: str = Field(min_length=10,max_length=2000)
    supporting_evidence: str = Field(min_length=20,max_length=50000)
    contact_source: str = Field(pattern=r'^https://',max_length=2000)
    contact_verified_at: str
    review_due_at: str | None = None
    status: str = Field(default='active',pattern='^(active|revoked)$')

    @model_validator(mode='after')
    def validate_review(self):
        self.address=self.address.strip() if self.chain=='TRON' else self.address.strip().lower()
        if not re.fullmatch(r'T[1-9A-HJ-NP-Za-km-z]{33}' if self.chain=='TRON' else r'0x[a-f0-9]{40}',self.address):
            raise ValueError('Invalid chain address')
        verified,contact=date.fromisoformat(self.verified_at),date.fromisoformat(self.contact_verified_at)
        if max(verified,contact)>today():raise ValueError('Verification dates cannot be in the future')
        if not self.review_due_at:self.review_due_at=(verified+timedelta(days=365)).isoformat()
        due=date.fromisoformat(self.review_due_at)
        if due<verified:raise ValueError('Review due date cannot precede verification')
        if self.status=='active' and due<today():raise ValueError('Expired attribution must be reviewed before activation')
        return self


def eligibility(label,at=None):
    at=at or today()
    if label.details.get('status')!='active':return 'revoked_or_unreviewed'
    due=label.details.get('review_due_at')
    if not due:return 'review_required'
    try:return 'expired' if date.fromisoformat(due)<at else 'active'
    except ValueError:return 'review_required'


def contact_status(label,at=None):
    try:
        verified=date.fromisoformat(label.details.get('contact_verified_at',''))
        return 'review_due' if (at or today())>verified+timedelta(days=180) else 'reviewed'
    except ValueError:return 'unreviewed'


def revision(label):
    return None if not label else digest({'name':label.name,'kind':label.kind,'source':label.source,
                                         'verified_at':label.verified_at,'details':label.details})


def save_label(db,payload,reviewer):
    data=payload.model_dump();lid=f'{payload.chain}:{payload.address}'
    previous=db.get(Label,lid)
    if previous and not db.scalar(select(LabelVersion).where(LabelVersion.label_id==lid)):
        old={'chain':previous.chain,'address':previous.address,'name':previous.name,'kind':previous.kind,
             'source':previous.source,'verified_at':previous.verified_at,'details':previous.details,'legacy_snapshot':True}
        db.add(LabelVersion(label_id=lid,payload=old,reviewer=reviewer,sha256=digest(old)))
    vid=str(uuid.uuid4())
    details={k:data[k] for k in ('jurisdiction','compliance_contact','confidence_basis','supporting_evidence',
                               'contact_source','contact_verified_at','status','review_due_at')}
    details.update(version_id=vid,reviewer=reviewer)
    db.merge(Label(id=lid,chain=payload.chain,address=payload.address,name=payload.name,kind=payload.kind,
                   source=payload.source,verified_at=payload.verified_at,details=details))
    db.add(LabelVersion(id=vid,label_id=lid,payload=data,reviewer=reviewer,sha256=digest(data)))
    audit(db,'system',reviewer,'label_reviewed',data)
    return data


class ImportInput(BaseModel):
    records:list[LabelInput]=Field(min_length=1,max_length=200)
    source_description:str=Field(min_length=20,max_length=2000)

    @model_validator(mode='after')
    def unique_addresses(self):
        identities=[(r.chain,r.address) for r in self.records]
        if len(set(identities))!=len(identities):raise ValueError('Conflicting or duplicate chain/address entries in import')
        return self

class ImportApproval(BaseModel):
    review_note:str=Field(min_length=20,max_length=4000)


STARTER_REVIEWED_LABELS = [
    {
        'chain': 'ETH',
        'address': '0xd90e2f925da726b50c4ed8d0fb90ad053324f31b',
        'name': 'Tornado Cash Router',
        'kind': 'MIXER',
        'source': 'https://etherscan.io/address/0xd90e2f925da726b50c4ed8d0fb90ad053324f31b',
        'verified_at': '2026-12-01',
        'jurisdiction': 'Decentralized / OFAC Sanctioned Protocol',
        'compliance_contact': 'N/A — decentralized smart contract router',
        'contact_source': 'https://etherscan.io/address/0xd90e2f925da726b50c4ed8d0fb90ad053324f31b',
        'contact_verified_at': '2026-12-01',
        'review_due_at': '2027-12-01',
        'confidence_basis': 'Publicly verified Tornado Cash Router contract deployed on Ethereum mainnet and documented in OFAC SDN / Etherscan.',
        'supporting_evidence': 'Etherscan verified contract 0xd90e2f925da726b50c4ed8d0fb90ad053324f31b (TornadoCash: Router) used for pool deposits and withdrawals.',
        'status': 'active',
    },
    {
        'chain': 'ETH',
        'address': '0xbd3fbaf3072ba674ae3d84a71fd5a323ebd684cc',
        'name': 'Circle CCTP TokenMessenger (ETH)',
        'kind': 'BRIDGE',
        'source': 'https://etherscan.io/address/0xbd3fbaf3072ba674ae3d84a71fd5a323ebd684cc',
        'verified_at': '2026-12-01',
        'jurisdiction': 'United States (Circle Internet Financial)',
        'compliance_contact': 'lawenforcement@circle.com',
        'contact_source': 'https://www.circle.com/en/legal/law-enforcement',
        'contact_verified_at': '2026-12-01',
        'review_due_at': '2027-12-01',
        'confidence_basis': 'Official Circle CCTP TokenMessenger contract address published in Circle developer documentation and verified on Etherscan.',
        'supporting_evidence': 'Etherscan verified contract 0xbd3fbaf3072ba674ae3d84a71fd5a323ebd684cc (TokenMessenger) handling USDC cross-chain burns.',
        'status': 'active',
    },
    {
        'chain': 'ETH',
        'address': '0x28c6c06298d514db089934071355e5743bf21d60',
        'name': 'Binance 14 (Publicly Tagged Hot Wallet)',
        'kind': 'EXCHANGE',
        'source': 'https://etherscan.io/address/0x28c6c06298d514db089934071355e5743bf21d60',
        'verified_at': '2026-12-01',
        'jurisdiction': 'Global / Multi-jurisdictional VASP',
        'compliance_contact': 'https://www.binance.com/en/support/law-enforcement',
        'contact_source': 'https://www.binance.com/en/support/law-enforcement',
        'contact_verified_at': '2026-12-01',
        'review_due_at': '2027-12-01',
        'confidence_basis': 'Publicly attributed Binance 14 hot wallet label on Etherscan with high-volume exchange deposit/withdrawal flows.',
        'supporting_evidence': 'Etherscan public name tag Binance 14 on 0x28c6c06298d514db089934071355e5743bf21d60; requires VASP verification for customer records.',
        'status': 'active',
    },
]


def seed_starter_labels(db, reviewer: str) -> dict:
    """Import publicly documented starter labels after full LabelInput validation."""
    seeded = []
    skipped = []
    for raw in STARTER_REVIEWED_LABELS:
        payload = LabelInput.model_validate(raw)
        lid = f'{payload.chain}:{payload.address}'
        if db.get(Label, lid):
            skipped.append(lid)
            continue
        save_label(db, payload, reviewer)
        seeded.append(lid)
    return {'seeded': seeded, 'skipped': skipped, 'count': len(seeded)}
