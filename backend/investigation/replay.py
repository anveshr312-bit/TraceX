"""Deterministic offline replay from preserved provider responses; network is never consulted."""
from collections import defaultdict, deque
from backend.investigation.store import canonical
from backend.investigation.providers import EVMProvider, TronProvider, Unavailable, query_identity, public_query, reusable_response
from backend.investigation.engine import trace

def replay(request, records, labels):
    responses = defaultdict(deque)
    def key(query):
        return query_identity(query)
    for record in records:
        content = record.content
        if 'query' in content:
            responses[key(content['query'])].append((content, record.id))
    class Recorded:
        replay = True
        def http(self, method, url, *, params=None, payload=None, headers=None):
            query = public_query(method, url, params, payload)
            queue = responses.get(key(query))
            if not queue:
                raise Unavailable('Recorded response missing; offline replay does not fetch replacement evidence')
            content, eid = next((item for item in queue if reusable_response(item[0])), queue[0])
            if content['status'] != 200:
                raise Unavailable(f"Provider returned HTTP {content['status']}; evidence {eid}")
            return content['response'], eid
    provider_class = type('RecordedProvider', (Recorded, TronProvider if request['chain']=='TRON' else EVMProvider), {})
    provider=provider_class(request['chain'], lambda _: None, request['max_pages'])
    provider.include_internal=request.get('include_internal',False)
    if 'evm_confirmations' in request:
        provider.confirmations=int(request['evm_confirmations'])
    provider.end_timestamp=request.get('end_timestamp')
    return trace(request, provider, labels)
