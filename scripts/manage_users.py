"""Provision server-side users locally; never ship shared credentials."""
import argparse
import getpass
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from dotenv import load_dotenv
load_dotenv()
from backend.investigation.store import initialize, Session, User, audit
from backend.investigation.auth import password_hash

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('username')
    parser.add_argument('--role', choices=['ADMIN', 'SUPERVISOR', 'INVESTIGATOR'], default='INVESTIGATOR')
    args = parser.parse_args()
    password = getpass.getpass('New password (at least 14 characters): ')
    if len(password) < 14 or password != getpass.getpass('Confirm password: '):
        raise SystemExit('Password too short or confirmation mismatch')
    initialize()
    with Session() as db:
        if db.get(User, args.username):
            raise SystemExit('User exists; refusing implicit overwrite')
        db.add(User(username=args.username, password_hash=password_hash(password), role=args.role))
        audit(db, 'system', 'local-administrator', 'user_provisioned', {'username': args.username, 'role': args.role})
        db.commit()
    print('User provisioned. No default password is stored in source.')
