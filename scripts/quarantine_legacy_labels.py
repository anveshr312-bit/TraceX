"""Back up SQLite and quarantine unproven prototype labels; never promote them to canonical labels."""
import argparse
import hashlib
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

EXCHANGES = ['Binance','Kraken','Coinbase','Kucoin','Huobi','Bybit','OKX','Gate.io','Upbit','Bitfinex','CoinDCX','WazirX']

def migrate(path):
    path = Path(path).resolve()
    if not path.is_file():
        raise ValueError('Database file does not exist')
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    backup = path.with_name(path.name+'.'+stamp+'.backup')
    with sqlite3.connect(path) as db, sqlite3.connect(backup) as dest:
        db.backup(dest)
    fabricated = {'0x'+hashlib.sha256(f'{ex.lower()}_hot_cluster_node_{i:03d}'.encode()).hexdigest()[:40]
                  for ex in EXCHANGES for i in range(1,45)}
    fabricated.update(['0xbbbbbbbbbb1234567890abcdef12345678901234','0xbbbbbbbbbb9876543210fedcba09876543210987'])
    with sqlite3.connect(path) as db:
        if not db.execute("SELECT name FROM sqlite_master WHERE name='wallet_labels'").fetchone():
            return {'backup': str(backup), 'removed': 0, 'quarantined': 0}
        db.execute('CREATE TABLE IF NOT EXISTS legacy_label_quarantine (legacy_id INTEGER PRIMARY KEY, record TEXT NOT NULL, quarantined_at TEXT NOT NULL)')
        db.row_factory = sqlite3.Row
        rows = db.execute('SELECT * FROM wallet_labels').fetchall()
        for row in rows:
            db.execute('INSERT OR IGNORE INTO legacy_label_quarantine VALUES (?,?,?)', (row['id'], json.dumps(dict(row)), stamp))
        removed = 0
        for address in fabricated:
            removed += db.execute('DELETE FROM wallet_labels WHERE lower(address)=?', (address,)).rowcount
        db.execute("UPDATE wallet_labels SET source_db='QUARANTINED_UNVERIFIED', confidence_score=0")
        db.commit()
    return {'backup': str(backup), 'removed': removed, 'quarantined': len(rows)-removed}

if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('database')
    args=parser.parse_args()
    print(json.dumps(migrate(args.database), indent=2))
