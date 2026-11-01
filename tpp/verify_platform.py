"""End-to-end acceptance on existing OpenEgiz. Publishes explicitly synthetic test data.

Usage: python verify_platform.py --platform-env /path/to/openegiz/.env --output report.json
"""
import argparse
import json
import time
import uuid
from datetime import datetime, timezone, timedelta
from pathlib import Path
import requests
import paho.mqtt.publish as mqtt
from attach_platform import read_env

def verify(env_path, output, base):
    root = Path(__file__).resolve().parent
    env, local = read_env(env_path), read_env(root / '.env.platform')
    s = requests.Session(); s.trust_env = False
    ditto = 'http://127.0.0.1:' + env.get('DITTO_PORT', '8080')
    extended = 'http://127.0.0.1:' + env.get('EXTENDED_API_PORT', '8085')
    influx = 'http://127.0.0.1:' + env.get('INFLUXDB_PORT', '8086')
    grafana = 'http://127.0.0.1:' + env.get('GRAFANA_PORT', '3000')
    dauth = ('ditto', env['DITTO_PASSWORD'])
    gauth = ('admin', env['GRAFANA_ADMIN_PASSWORD'])
    report = {'started': datetime.now(timezone.utc).isoformat(), 'deployment': 'existing OpenEgiz', 'base_url': base, 'checks': [], 'synthetic_records': []}
    def save(): Path(output).write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    def get(url, **kw):
        r = s.get(url, timeout=15, **kw); r.raise_for_status(); return r.json()
    def check(name, callback, retry=1):
        error = None
        for attempt in range(retry):
            try:
                detail = callback()
                if detail is False: raise AssertionError(name)
                report['checks'].append({'name': name, 'passed': True, 'detail': detail})
                save(); print('PASS:', name, flush=True); return detail
            except Exception as e:
                error = type(e).__name__ + ': ' + str(e)
                if attempt < retry - 1: time.sleep(2)
        report['checks'].append({'name': name, 'passed': False, 'error': error}); save()
        raise RuntimeError(name + ': ' + error)
    catalog = check('TPP catalog: 20 assets', lambda: len(get(base + '/api/catalog')['assets']) == 20)
    ids = ['org.openegiz:astana'] + ['org.openegiz:astana-' + n + '-shop' for n in ('boiler', 'turbine', 'water')]
    ids += [a['id'] for a in get(base + '/api/catalog')['assets']]
    def hierarchy():
        things = get(ditto + '/api/2/things', auth=dauth, params={'ids': ','.join(ids)})
        assert len(things) == 24
        station = next(t for t in things if t['thingId'] == 'org.openegiz:astana')
        assert station['attributes'].get('_parents') is None
        return {'things': len(things), 'root': station['thingId']}
    check('Ditto hierarchy: station, 3 departments, 20 assets', hierarchy, 45)
    check('TPP reads 20 twins from Ditto', lambda: len(get(base + '/api/twins')) == 20)
    check('Extended API returns TPP station', lambda: bool(get(extended + '/api/twins/org.openegiz:astana', auth=dauth)), 20)
    check('Grafana OpenTwins plugin enabled', lambda: get(grafana + '/api/plugins/ertis-opentwins-app/settings', auth=gauth)['enabled'])
    check('Grafana TPP datasource healthy', lambda: get(grafana + '/api/datasources/uid/tpp-influx/health', auth=gauth)['status'] == 'OK')
    check('Grafana TPP dashboard installed', lambda: get(grafana + '/api/dashboards/uid/tpp-monitoring', auth=gauth)['dashboard']['uid'] == 'tpp-monitoring')
    aid = 'org.openegiz:astana-b01'
    record = {'id': 'acceptance-' + uuid.uuid4().hex, 'asset_id': aid, 'metric': 'steam_t_h', 'unit': 't/h', 'value': 123.45,
              'timestamp': datetime.now(timezone.utc).isoformat(), 'source': 'explicit OpenEgiz integration acceptance test', 'kind': 'synthetic'}
    report['synthetic_records'].append(record); save()
    def publish(r): mqtt.single('tpp/telemetry/' + aid, json.dumps(r), hostname='127.0.0.1', port=int(env.get('MQTT_PORT', '1883')), qos=1)
    publish(record)
    def twin_record(): return get(ditto + '/api/2/things/' + aid, auth=dauth)['features']['synthetic_steam_t_h']['properties']
    check('MQTT -> Ditto exact test record', lambda: twin_record()['id'] == record['id'], 30)
    check('API history confirms platform persistence', lambda: any(r['id'] == record['id'] and r['persisted_to_platform'] for r in get(base + '/api/history/' + aid)), 20)
    query = 'from(bucket:"tpp") |> range(start:-10m) |> filter(fn:(r)=>r._measurement=="tpp" and r.kind=="synthetic" and r.thingId=="' + aid + '" and r._value==123.45)'
    def flux():
        r = s.post(influx + '/api/v2/query', params={'org': local['INFLUX_ORG']}, headers={'Authorization': 'Token ' + local['INFLUX_TOKEN'], 'Content-Type': 'application/vnd.flux'}, data=query, timeout=15)
        r.raise_for_status(); return '123.45' in r.text
    check('InfluxDB contains labelled synthetic value', flux, 15)
    def native_history():
        q = 'from(bucket:"default") |> range(start:-10m) |> filter(fn:(r)=>r.thingId=="' + aid + '" and r._field=="value_properties_id" and r._value=="' + record['id'] + '")'
        r = s.post(influx + '/api/v2/query', params={'org': 'opentwins'}, headers={'Authorization': 'Token ' + env['INFLUXDB_TOKEN'], 'Content-Type': 'application/vnd.flux'}, data=q, timeout=15)
        r.raise_for_status(); return record['id'] in r.text
    check('Native OpenEgiz: Ditto -> MQTT events -> Telegraf -> InfluxDB', native_history, 20)
    publish(record)
    older = {**record, 'id': 'acceptance-old-' + uuid.uuid4().hex, 'value': 98.76, 'timestamp': (datetime.fromisoformat(record['timestamp']) - timedelta(seconds=30)).isoformat()}
    report['synthetic_records'].append(older); save(); publish(older)
    check('Older sample persisted', lambda: any(r['id'] == older['id'] and r['persisted_to_platform'] for r in get(base + '/api/history/' + aid)), 20)
    check('Older sample does not replace current twin', lambda: twin_record()['id'] == record['id'])
    check('MQTT duplicate is not duplicated in history', lambda: sum(r['id'] == record['id'] for r in get(base + '/api/history/' + aid)) == 1)
    params = get(base + '/api/defaults')['parameters']
    for endpoint in ('calculate', 'scenario', 'heater-study', 'optimization'):
        payload = {'asset_id': 'org.openegiz:astana-t01', 'parameters': params, 'assumptions_accepted': True} if endpoint != 'optimization' else {'steam_demand_t_h': 800}
        r = s.post(base + '/api/' + endpoint, json=payload, timeout=45); r.raise_for_status(); run = r.json()
        check(endpoint + ' report synchronized to Ditto', lambda run=run: any(row['id'] == run['id'] and row['synced'] for row in get(base + '/api/reports')), 20)
    check('Platform health: MQTT, Ditto, Influx; queue empty', lambda: all(get(base + '/api/health')[key] for key in ('mqtt', 'ditto', 'influx')) and get(base + '/api/health')['pending_telemetry'] == 0)
    for path in ('/', '/static/plant.html', '/static/process.js', '/static/heater.html', '/static/vendor/three.module.min.js'):
        check('HTTP asset ' + path, lambda path=path: s.get(base + path, timeout=10).status_code == 200)
    report['completed'] = datetime.now(timezone.utc).isoformat(); report['passed'] = True; save()
    print('ALL ACCEPTANCE CHECKS PASSED', flush=True)

if __name__ == '__main__':
    p = argparse.ArgumentParser(); p.add_argument('--platform-env', required=True); p.add_argument('--output', default='PLATFORM_VERIFICATION.json'); p.add_argument('--url', default='http://127.0.0.1:8098')
    a = p.parse_args(); verify(a.platform_env, a.output, a.url)
