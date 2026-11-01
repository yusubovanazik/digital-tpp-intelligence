"""Explicit integration acceptance test. Publishes ONE labelled synthetic test point."""
import time,uuid,os,requests
from datetime import datetime,timezone
import paho.mqtt.publish as publish

base=os.environ.get('TPP_URL','http://localhost:8090')
rid='smoke-'+str(uuid.uuid4())
r={'id':rid,'asset_id':'org.openegiz:astana-b01','metric':'steam_t_h','unit':'t/h','value':123.45,'timestamp':datetime.now(timezone.utc).isoformat(),'source':'explicit integration test','kind':'synthetic'}
import json
publish.single('tpp/telemetry/'+r['asset_id'],json.dumps(r),hostname=os.environ.get('MQTT_HOST','localhost'),qos=1)
for _ in range(60):
    try:
        twins=requests.get(base+'/api/twins',timeout=10);twins.raise_for_status()
        twin=next(t for t in twins.json() if t['thingId']==r['asset_id'])
        assert twin['features']['synthetic_steam_t_h']['properties']['id']==rid
        history=requests.get(base+'/api/history/'+r['asset_id'],timeout=10).json()
        assert any(x['id']==rid and x['persisted_to_platform'] for x in history)
        query='from(bucket:"tpp") |> range(start:-10m) |> filter(fn:(r)=>r._measurement=="tpp" and r.kind=="synthetic" and r.thingId=="org.openegiz:astana-b01")'
        iq=requests.post(os.environ.get('INFLUX_URL','http://localhost:8086')+'/api/v2/query?org=openegiz',headers={'Authorization':'Token '+os.environ.get('INFLUX_TOKEN','local-development-only-token'),'Content-Type':'application/vnd.flux'},data=query,timeout=10)
        iq.raise_for_status();assert '123.45' in iq.text
        print('PASS: MQTT -> Ditto -> InfluxDB -> API history');break
    except (Exception,) as e:
        last=str(e);time.sleep(2)
else:raise SystemExit('FAIL: '+last)
