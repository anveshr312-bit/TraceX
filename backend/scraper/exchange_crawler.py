"""Retired unsourced label seeder. Use the authenticated reviewed-label registry."""

KNOWN_CURATED_LABELS = []

class ExchangeCrawler:
    def __init__(self, *args, **kwargs):
        pass

    def fetch_exchange_addresses(self, exchange_name):
        raise RuntimeError('Search snippets do not establish exchange ownership. Submit reviewed provenance through POST /api/v1/labels.')

    def seed_wallet_labels(self):
        raise RuntimeError('Legacy label seeding is disabled. No fabricated or unsourced labels will be inserted. Use POST /api/v1/labels after review.')
