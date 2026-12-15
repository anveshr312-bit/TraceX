from typing import Literal
from pydantic import BaseModel, Field, model_validator

class CreateCase(BaseModel):
    reference: str = Field(min_length=1, max_length=160)
    mode: Literal['INVESTIGATION', 'DEMONSTRATION'] = 'INVESTIGATION'
    chain: Literal['ETH', 'POLYGON', 'BSC', 'TRON'] = 'ETH'
    tx_hash: str = Field(pattern=r'^(0x)?[a-fA-F0-9]{64}$')
    event_index: int = Field(default=-1, ge=-1)
    max_hops: int = Field(default=5, ge=1, le=15)
    max_nodes: int = Field(default=100, ge=2, le=1000)
    max_pages: int = Field(default=5, ge=1, le=20)
    end_timestamp: int | None = Field(default=None, ge=0)
    include_internal: bool = False
    demo_preset: Literal['basic', 'top_tier_scam'] | None = None

    @model_validator(mode='after')
    def canonical_hash(self):
        self.tx_hash = self.tx_hash.lower()
        if self.chain == 'TRON':
            self.tx_hash = self.tx_hash.removeprefix('0x')
        elif not self.tx_hash.startswith('0x'):
            raise ValueError('EVM transaction hashes must start with 0x')
        if not self.reference.strip():
            raise ValueError('Reference cannot be blank')
        return self

class Credentials(BaseModel):
    username: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=1, max_length=256)
