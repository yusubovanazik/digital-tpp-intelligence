"""Provision only the TPP bucket, scoped token, datasource and dashboard on existing OpenEgiz.

Usage: python attach_platform.py --platform-env /path/to/openegiz/.env
Credentials are read locally and never printed. Existing platform data is preserved.
"""
import argparse
import json
from pathlib import Path
import requests

def read_env(path):
    return {k.strip(): v.strip().strip('"').strip("'") for k, v in
            (line.split('=', 1) for line in Path(path).read_text(encoding='utf-8-sig').splitlines()
             if '=' in line and not line.lstrip().startswith('#'))}

def provision(path):
    root = Path(__file__).resolve().parent
    env = read_env(path)
    session = requests.Session(); session.trust_env = False
    influx = 'http://127.0.0.1:' + env.get('INFLUXDB_PORT', '8086')
    grafana = 'http://127.0.0.1:' + env.get('GRAFANA_PORT', '3000')
    headers = {'Authorization': 'Token ' + env['INFLUXDB_TOKEN']}
    def api(method, url, **kwargs):
        r = session.request(method, url, timeout=30, **kwargs)
        r.raise_for_status()
        return r.json() if r.content else None
    orgs = api('GET', influx + '/api/v2/orgs', headers=headers)['orgs']
    org = next(o for o in orgs if o['name'] == 'opentwins')
    found = session.get(influx + '/api/v2/buckets', headers=headers, params={'orgID': org['id'], 'name': 'tpp'}, timeout=30)
    if found.status_code == 404:
        buckets = []
    else:
        found.raise_for_status(); buckets = found.json()['buckets']
    bucket = buckets[0] if buckets else api('POST', influx + '/api/v2/buckets', headers=headers, json={'name': 'tpp', 'orgID': org['id'], 'retentionRules': []})
    target = root / '.env.platform'
    saved = read_env(target) if target.exists() else {}
    token = saved.get('INFLUX_TOKEN')
    if not token:
        token = api('POST', influx + '/api/v2/authorizations', headers=headers, json={
            'orgID': org['id'], 'description': 'OpenEgiz TPP bucket only',
            'permissions': [{'action': action, 'resource': {'type': 'buckets', 'id': bucket['id'], 'orgID': org['id']}} for action in ('read', 'write')]})['token']
    settings = {'DITTO_PASSWORD': env['DITTO_PASSWORD'], 'INFLUX_ORG': org['name'], 'INFLUX_BUCKET': 'tpp', 'INFLUX_TOKEN': token}
    target.write_text(''.join(k + '=' + v + '\n' for k, v in settings.items()), encoding='utf-8')
    auth = ('admin', env['GRAFANA_ADMIN_PASSWORD'])
    datasource = {'uid': 'tpp-influx', 'name': 'OpenEgiz TPP', 'type': 'influxdb', 'access': 'proxy', 'url': 'http://influxdb:8086',
                  'jsonData': {'version': 'Flux', 'organization': org['name'], 'defaultBucket': 'tpp'}, 'secureJsonData': {'token': token}}
    current = session.get(grafana + '/api/datasources/uid/tpp-influx', auth=auth, timeout=20)
    if current.status_code == 404:
        api('POST', grafana + '/api/datasources', auth=auth, json=datasource)
    else:
        current.raise_for_status()
        api('PUT', grafana + '/api/datasources/uid/tpp-influx', auth=auth, json=datasource)
    dashboard = json.loads((root / 'infra/dashboards/tpp.json').read_text(encoding='utf-8'))
    dashboard['links'][0]['url'] = 'http://127.0.0.1:8098'
    # The shared platform Telegraf writes its standard events to the default bucket.
    dashboard['panels'] = [p for p in dashboard['panels'] if p['id'] != 6]
    api('POST', grafana + '/api/dashboards/db', auth=auth, json={'dashboard': dashboard, 'overwrite': True, 'message': 'TPP integration dashboard'})
    print('TPP bucket, scoped token, datasource and dashboard configured. Credentials saved only to ignored .env.platform.')

if __name__ == '__main__':
    parser = argparse.ArgumentParser(); parser.add_argument('--platform-env', required=True)
    provision(parser.parse_args().platform_env)
