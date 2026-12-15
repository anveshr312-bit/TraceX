"""Retired: labels require authenticated human review and supporting provenance."""
if __name__ == '__main__':
    raise SystemExit('Automatic label seeding is disabled. Use the ADMIN-only POST /api/v1/labels endpoint. Existing legacy data can be quarantined with scripts/quarantine_legacy_labels.py.')
