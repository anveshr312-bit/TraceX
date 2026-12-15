import hashlib
import json
import os
import time
import uuid
from sqlalchemy import Column, String, Integer, Float, JSON, Text, create_engine, event
from sqlalchemy.orm import declarative_base, sessionmaker

Base = declarative_base()
_raw_db_url = next(
    (os.getenv(k, '').strip() for k in ('DATABASE_URL', 'TRACEX_DATABASE_URL', 'TRACEX_POSTGRES_URL', 'POSTGRES_URL') if '://' in os.getenv(k, '')),
    '',
)
if _raw_db_url.startswith('postgres://'):
    _raw_db_url = 'postgresql+psycopg2://' + _raw_db_url[len('postgres://'):]
elif _raw_db_url.startswith('postgresql+psycopg://'):
    _raw_db_url = 'postgresql+psycopg2://' + _raw_db_url[len('postgresql+psycopg://'):]
elif _raw_db_url.startswith('postgresql://'):
    _raw_db_url = 'postgresql+psycopg2://' + _raw_db_url[len('postgresql://'):]
if '://' not in _raw_db_url:
    _raw_db_url = 'sqlite:////tmp/cryptofraud.db' if os.getenv('VERCEL') else 'sqlite:///./cryptofraud.db'
DATABASE_URL = _raw_db_url
engine = create_engine(DATABASE_URL, pool_pre_ping=True,
                       connect_args={'check_same_thread': False, 'timeout': 30} if DATABASE_URL.startswith('sqlite') else {})
if DATABASE_URL.startswith('sqlite'):
    @event.listens_for(engine, 'connect')
    def sqlite_config(connection, _):
        connection.execute('PRAGMA journal_mode=WAL')
        connection.execute('PRAGMA busy_timeout=30000')
Session = sessionmaker(engine, expire_on_commit=False)

def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False, allow_nan=False)

def digest(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()

class User(Base):
    __tablename__ = 'investigation_users'
    username = Column(String, primary_key=True)
    password_hash = Column(String, nullable=False)
    role = Column(String, nullable=False, default='INVESTIGATOR')
    disabled = Column(Integer, default=0)

class LoginSession(Base):
    __tablename__ = 'investigation_sessions'
    token_hash = Column(String, primary_key=True)
    username = Column(String, nullable=False, index=True)
    expires = Column(Float, nullable=False)

class Case(Base):
    __tablename__ = 'investigation_cases'
    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    owner = Column(String, nullable=False, index=True)
    reference = Column(String, nullable=False)
    mode = Column(String, nullable=False)
    request = Column(JSON, nullable=False)
    status = Column(String, nullable=False, default='queued')
    result = Column(JSON, nullable=True)
    error = Column(Text, nullable=True)
    created = Column(Float, default=time.time)
    lease_until = Column(Float, default=0)
    lease_token = Column(String, nullable=True)
    attempts = Column(Integer, default=0)

class AuditEvent(Base):
    __tablename__ = 'investigation_audit'
    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    case_id = Column(String, index=True, nullable=False)
    actor = Column(String, nullable=False)
    action = Column(String, nullable=False)
    timestamp = Column(Float, default=time.time)
    details = Column(JSON, nullable=False)
    content_hash = Column(String, nullable=False)

class Evidence(Base):
    __tablename__ = 'investigation_evidence'
    id = Column(String, primary_key=True)
    case_id = Column(String, nullable=False, index=True)
    content = Column(JSON, nullable=False)
    captured = Column(Float, default=time.time)

class Export(Base):
    __tablename__ = 'investigation_exports'
    id = Column(String, primary_key=True)
    case_id = Column(String, nullable=False, index=True)
    manifest = Column(JSON, nullable=False)
    bundle = Column(JSON, nullable=False)

class Label(Base):
    __tablename__ = 'investigation_labels'
    id = Column(String, primary_key=True)
    chain = Column(String, nullable=False)
    address = Column(String, nullable=False)
    name = Column(String, nullable=False)
    kind = Column(String, nullable=False)
    source = Column(String, nullable=False)
    verified_at = Column(String, nullable=False)
    details = Column(JSON, nullable=False)

class LoginAttempt(Base):
    __tablename__ = 'investigation_login_attempts'
    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    key = Column(String, nullable=False, index=True)
    timestamp = Column(Float, default=time.time)

class WorkerHeartbeat(Base):
    __tablename__ = 'investigation_worker_heartbeat'
    id = Column(String, primary_key=True)
    updated = Column(Float, nullable=False)

class TraceWork(Base):
    """Additive schema: durable run metadata, independent of worker leases."""
    __tablename__ = 'investigation_trace_work'
    case_id = Column(String, primary_key=True)
    payload = Column(JSON, nullable=False)

class RetentionControl(Base):
    __tablename__ = 'investigation_retention'
    case_id = Column(String, primary_key=True)
    hold = Column(Integer, nullable=False, default=1)
    reason = Column(Text, nullable=False)

def audit(db, case_id, actor, action, details):
    record = {'case_id': case_id, 'actor': actor, 'action': action, 'details': details, 'timestamp': time.time()}
    db.add(AuditEvent(**record, content_hash=digest(record)))

def initialize():
    Base.metadata.create_all(engine)

class Complaint(Base):
    __tablename__ = 'investigation_complaints'
    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    owner = Column(String, nullable=False, index=True)
    payload = Column(JSON, nullable=False)
    candidates = Column(JSON, default=list)
    limitations = Column(JSON, default=list)
    created = Column(Float, default=time.time)
    status = Column(String, default='searching')

class LabelVersion(Base):
    __tablename__ = 'investigation_label_versions'
    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    label_id = Column(String, nullable=False, index=True)
    payload = Column(JSON, nullable=False)
    reviewer = Column(String, nullable=False)
    created = Column(Float, default=time.time)
    sha256 = Column(String, nullable=False)

class RegistryImport(Base):
    __tablename__ = 'investigation_registry_imports'
    id = Column(String, primary_key=True)
    owner = Column(String, nullable=False)
    payload = Column(JSON, nullable=False)
    sha256 = Column(String, nullable=False)
    expires = Column(Float, nullable=False)
    approved_at = Column(Float, nullable=True)

class Watch(Base):
    __tablename__ = 'investigation_watches'
    case_id = Column(String, primary_key=True)
    owner = Column(String, nullable=False)
    enabled = Column(Integer, default=1)
    interval = Column(Integer, default=300)
    next_run = Column(Float, default=time.time)
    lease = Column(String, nullable=True)
    last_case_id = Column(String, nullable=True)
    state = Column(JSON, default=dict)

class Alert(Base):
    __tablename__ = 'investigation_alerts'
    id = Column(String, primary_key=True)
    case_id = Column(String, nullable=False, index=True)
    kind = Column(String, nullable=False)
    payload = Column(JSON, nullable=False)
    created = Column(Float, default=time.time)
    acknowledged_by = Column(String, nullable=True)

class CaseReview(Base):
    __tablename__ = 'investigation_reviews'
    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    case_id = Column(String, nullable=False, index=True)
    actor = Column(String, nullable=False)
    decision = Column(String, nullable=False)
    note = Column(Text, nullable=False)
    result_sha256 = Column(String, nullable=False)
    created = Column(Float, default=time.time)
