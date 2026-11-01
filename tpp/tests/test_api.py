import os
os.environ['TPP_OFFLINE']='1'
from fastapi.testclient import TestClient
import pytest
import app, platform_io as io

@pytest.fixture
def client(tmp_path,monkeypatch):
    monkeypatch.setattr(io,'DB',str(tmp_path/'state.sqlite'))
    with TestClient(app.app) as c: yield c

def test_reference_is_not_live(client):
    assert len(client.get('/api/catalog').json()['assets'])==20
    assert client.get('/api/twins').status_code==503
    assert client.get('/api/reports').json()==[]

def test_cycle_is_persisted_and_reviewed(client):
    params=client.get('/api/defaults').json()['parameters']
    body={'asset_id':'org.openegiz:astana-t01','parameters':params,'assumptions_accepted':True}
    r=client.post('/api/calculate',json=body)
    assert r.status_code==200
    rid=r.json()['id']
    review=client.post('/api/decisions',json={'run_id':rid,'engineer':'Test engineer','decision':'accepted_for_review','reason':'Check historian first'})
    assert review.status_code==200
    assert review.json()['payload']['effect_status']=='not_confirmed'
    assert len(client.get('/api/reports').json())==2

def test_bad_inputs(client):
    assert client.post('/api/calculate',json={}).status_code==422
    assert client.post('/api/optimization',json={'steam_demand_t_h':-1}).status_code==422

def test_mqtt_record_dedup_and_units(client):
    r={'id':'record1','asset_id':'org.openegiz:astana-b01','metric':'steam_t_h','unit':'t/h','value':300,'timestamp':'2022-01-01T00:00:00+00:00','source':'test fixture','kind':'synthetic'}
    io.enqueue(r);io.enqueue(r)
    assert len(client.get('/api/history/org.openegiz:astana-b01').json())==1
    with pytest.raises(ValueError): io.enqueue({**r,'unit':'kg/s'})

def test_events(client):
    r={'case_id':'case1','asset_id':'org.openegiz:astana-b01','activity':'detected','timestamp':'2022-01-01T00:00:00Z'}
    assert client.post('/api/events',json=r).status_code==200
    assert client.get('/api/maintenance').json()['analysis']['cases']==1

def test_heater_study_requires_context_and_saves_reproducible_inputs(client):
    p=client.get('/api/defaults').json()['parameters']
    body={'asset_id':'org.openegiz:astana-t01','parameters':p,'assumptions_accepted':True}
    assert client.post('/api/heater-study',json={**body,'assumptions_accepted':False}).status_code==422
    assert client.post('/api/heater-study',json={**body,'asset_id':'invented-heater'}).status_code==422
    result=client.post('/api/heater-study',json=body)
    assert result.status_code==200
    saved=client.get('/api/reports').json()[0]
    assert saved['kind']=='heater_study'
    assert saved['payload']['geometry_asset_id'] is None
    assert saved['payload']['result']['inputs']==p
    assert saved['payload']['result']['fuel_difference_t_h']==0
