"""OpenTwins hierarchy compatibility: root and child metadata, preserve existing twins."""
import requests
import platform_io as io

def test_bootstrap_uses_opentwins_parent_contract(monkeypatch):
    writes = {}
    def fake(method, path, **kwargs):
        if method == 'GET':
            response = requests.Response(); response.status_code = 404
            raise requests.HTTPError(response=response)
        writes[path] = kwargs['json']
    monkeypatch.setattr(io, 'ditto', fake)
    io.bootstrap()
    root = writes['things/org.openegiz:astana']['attributes']
    assert root['_parents'] is None
    assert root['_isType'] is False
    assert root['name']
    child = writes['things/org.openegiz:astana-b01']['attributes']
    assert child['_parents'] == 'org.openegiz:astana-boiler-shop'
    assert len([p for p in writes if p.startswith('things/')]) == 24

def test_bootstrap_preserves_existing_twin_state(monkeypatch):
    writes = []
    def fake(method, path, **kwargs):
        if method == 'GET': return {'features': {'observed_steam_t_h': {'properties': {'value': 100}}}}
        writes.append(path)
    monkeypatch.setattr(io, 'ditto', fake)
    io.bootstrap()
    assert not any(p.startswith('things/') for p in writes)

def test_connection_probe_detects_influx_failure_without_new_telemetry(monkeypatch):
    monkeypatch.setattr(io, 'health', {'ditto':False, 'influx':True})
    monkeypatch.setattr(io, 'ditto', lambda *a, **kw: {})
    def unavailable(*a, **kw): raise requests.ConnectionError('unreachable')
    monkeypatch.setattr(io.requests, 'post', unavailable)
    assert io.check_connections() == ['InfluxDB unavailable']
    assert io.health == {'ditto':True, 'influx':False}

def test_connection_probe_recovers_without_writing_samples(monkeypatch):
    monkeypatch.setattr(io, 'health', {'ditto':False, 'influx':False})
    monkeypatch.setattr(io, 'ditto', lambda *a, **kw: {})
    def query(url, **kw):
        assert url.endswith('/api/v2/query')
        assert 'from(bucket:' in kw['json']['query']
        r=requests.Response(); r.status_code=200; return r
    monkeypatch.setattr(io.requests, 'post', query)
    assert io.check_connections() == []
    assert all(io.health.values())
