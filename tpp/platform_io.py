"""OpenEgiz bridge: durable MQTT inbox -> Ditto -> InfluxDB. No control topics."""
import json, os, re, sqlite3, threading, time, logging
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote
import requests
import paho.mqtt.client as mqtt

ROOT = Path(__file__).parent
DB = os.environ.get('TPP_DB',str(ROOT/'state.sqlite'))
DITTO = os.environ.get('DITTO_URL','http://localhost:8081')
INFLUX = os.environ.get('INFLUX_URL','http://localhost:8086')
TOKEN = os.environ.get('INFLUX_TOKEN','local-development-only-token')
CATALOG = json.loads((ROOT/'data/catalog.json').read_text(encoding='utf8'))
IDS = {a['id'] for a in CATALOG['assets']}
UNITS = {'steam_t_h':('t/h',0,600),'fuel_t_h':('t/h',0,150),'power_mw':('MW',0,150),'heat_mw':('MW',0,250),'temperature_c':('degC',0,600),'pressure_mpa':('MPa',0,16)}
health = {'mqtt':False,'ditto':False,'influx':False,'last_error':None}

def connect():
    c=sqlite3.connect(DB,timeout=30); c.row_factory=sqlite3.Row
    return c

def init_db():
    Path(DB).parent.mkdir(parents=True,exist_ok=True)
    with connect() as c:
        c.executescript('''PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS inbox(id TEXT PRIMARY KEY,payload TEXT NOT NULL,done INTEGER DEFAULT 0,error TEXT);
        CREATE TABLE IF NOT EXISTS journal(id TEXT PRIMARY KEY,kind TEXT,created TEXT,payload TEXT,synced INTEGER DEFAULT 0);
        CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,case_id TEXT,asset_id TEXT,activity TEXT,timestamp TEXT);
        CREATE TABLE IF NOT EXISTS latest(asset_id TEXT,metric TEXT,timestamp TEXT,PRIMARY KEY(asset_id,metric));''')

def ditto(method,path,**kwargs):
    headers={'x-ditto-pre-authenticated':os.environ.get('DITTO_SUBJECT','nginx:ditto')}
    if os.environ.get('DITTO_USER'):
        kwargs['auth']=(os.environ['DITTO_USER'],os.environ.get('DITTO_PASSWORD',''))
    r=requests.request(method,DITTO+'/api/2/'+path,headers=headers,timeout=8,**kwargs)
    r.raise_for_status(); health['ditto']=True
    return r.json() if r.content else None

def bootstrap():
    policy={'entries':{'engineers':{'subjects':{os.environ.get('DITTO_SUBJECT','nginx:ditto'):{'type':'OpenEgiz TPP service'}},'resources':{'thing:/':{'grant':['READ','WRITE'],'revoke':[]},'policy:/':{'grant':['READ','WRITE'],'revoke':[]}}}}}
    ditto('PUT','policies/org.openegiz:astana-policy',json=policy)
    parents=[('org.openegiz:astana','station',None)]+[(f'org.openegiz:astana-{s}-shop','department','org.openegiz:astana') for s in ('boiler','turbine','water')]
    names={'org.openegiz:astana':'Астанинская ТЭЦ-2','org.openegiz:astana-boiler-shop':'Котельный цех','org.openegiz:astana-turbine-shop':'Турбинный цех','org.openegiz:astana-water-shop':'Водогрейный цех'}
    objects=[{'id':i,'type':t,'parent':p,'status':'unknown','snapshot_year':2022} for i,t,p in parents]+CATALOG['assets']
    for a in objects:
        try: ditto('GET','things/'+a['id'])
        except requests.HTTPError as e:
            if e.response.status_code != 404: raise
            attrs={**a,'_parents':a.get('parent'),'_isType':False,'name':a.get('name',names.get(a['id'],a['id'])),'data_kind':'published_reference','model_status':'not_validated'}
            ditto('PUT','things/'+a['id'],json={'policyId':'org.openegiz:astana-policy','attributes':attrs,'features':{}})

def validate_record(r):
    import math
    if r.get('asset_id') not in IDS: raise ValueError('Unknown asset_id')
    if r.get('metric') not in UNITS: raise ValueError('Unknown metric')
    unit,lo,hi=UNITS[r['metric']]
    if r.get('unit') != unit: raise ValueError('Unit mismatch')
    v=r.get('value')
    if isinstance(v,bool) or not isinstance(v,(int,float)) or not math.isfinite(v) or not lo <= v <= hi: raise ValueError('Out of range')
    t=datetime.fromisoformat(r['timestamp'])
    if t.tzinfo is None or (t-datetime.now(timezone.utc)).total_seconds()>60: raise ValueError('Invalid or future timestamp')
    if r.get('kind') not in ('measured','synthetic'): raise ValueError('Explicit data kind required')
    if not isinstance(r.get('source'),str) or not r['source'].strip(): raise ValueError('Source required')
    if not re.fullmatch(r'[A-Za-z0-9_-]{1,80}',r.get('id','')): raise ValueError('Invalid id')
    return {**r,'timestamp':t.astimezone(timezone.utc).isoformat(),'quality':'good'}

def enqueue(r):
    r=validate_record(r)
    with connect() as c: c.execute('INSERT OR IGNORE INTO inbox(id,payload) VALUES (?,?)',(r['id'],json.dumps(r)))

def sync_record(r):
    metric=r['metric']; aid=r['asset_id']
    state_key=r['kind']+'_'+metric
    # Preserve raw value and separate qualified observation. Never overwrite a newer twin value.
    with connect() as c:
        last=c.execute('SELECT timestamp FROM latest WHERE asset_id=? AND metric=?',(aid,state_key)).fetchone()
    if last is None or r['timestamp'] >= last['timestamp']:
        prefix='observed' if r['kind']=='measured' else 'synthetic'
        ditto('PUT',f'things/{aid}/features/{prefix}_{metric}',json={'properties':r})
    # Influx timestamp + tags are deterministic, so a retry does not add duplicate points.
    ns=int(datetime.fromisoformat(r['timestamp']).timestamp()*1e9)
    line=f'tpp,thingId={aid},metric={metric},kind={r["kind"]} value={r["value"]} {ns}'
    res=requests.post(INFLUX+'/api/v2/write',params={'org':os.environ.get('INFLUX_ORG','openegiz'),'bucket':os.environ.get('INFLUX_BUCKET','tpp'),'precision':'ns'},headers={'Authorization':'Token '+TOKEN},data=line.encode(),timeout=8)
    res.raise_for_status(); health['influx']=True
    with connect() as c:
        c.execute('INSERT INTO latest VALUES (?,?,?) ON CONFLICT(asset_id,metric) DO UPDATE SET timestamp=MAX(timestamp,excluded.timestamp)',(aid,state_key,r['timestamp']))

def check_connections():
    """Refresh idle connection status without creating fake telemetry."""
    errors=[]
    try:
        ditto('GET','things/org.openegiz:astana')
        health['ditto']=True
    except requests.RequestException:
        health['ditto']=False; errors.append('Ditto unavailable')
    try:
        r=requests.post(INFLUX+'/api/v2/query',
            params={'org':os.environ.get('INFLUX_ORG','openegiz')},
            headers={'Authorization':'Token '+TOKEN,'Accept':'application/csv'},
            json={'query':'from(bucket: '+json.dumps(os.environ.get('INFLUX_BUCKET','tpp'))+') |> range(start: -1m) |> limit(n: 1)'},timeout=8)
        r.raise_for_status(); health['influx']=True
    except requests.RequestException:
        health['influx']=False; errors.append('InfluxDB unavailable')
    return errors

def worker(stop):
    client=mqtt.Client(mqtt.CallbackAPIVersion.VERSION2,client_id='openegiz-tpp-bridge',manual_ack=True)
    def on_connect(c,u,f,rc,p):
        health['mqtt']=rc==0
        if rc==0: c.subscribe('tpp/telemetry/+',qos=1)
    def on_message(c,u,msg):
        try:
            enqueue(json.loads(msg.payload)); c.ack(msg.mid,msg.qos)
        except (ValueError,KeyError,TypeError) as e:
            health['last_error']='Rejected telemetry: '+str(e)
            logging.warning(health['last_error']); c.ack(msg.mid,msg.qos)
    client.on_connect=on_connect; client.on_message=on_message
    client.on_disconnect=lambda *a:health.update(mqtt=False)
    client.connect_async(os.environ.get('MQTT_HOST','localhost'),int(os.environ.get('MQTT_PORT','1883')),60); client.loop_start()
    bootstrapped=False; next_probe=0
    while not stop.wait(2):
        if time.monotonic()>=next_probe:
            errors=check_connections()
            health['last_error']='; '.join(errors) or None
            next_probe=time.monotonic()+30
        try:
            if not bootstrapped: bootstrap(); bootstrapped=True
            with connect() as c: rows=c.execute('SELECT * FROM inbox WHERE done=0 LIMIT 100').fetchall()
            for row in rows:
                sync_record(json.loads(row['payload']))
                with connect() as c: c.execute('UPDATE inbox SET done=1,error=NULL WHERE id=?',(row['id'],))
            with connect() as c: rows=c.execute('SELECT * FROM journal WHERE synced=0 ORDER BY created LIMIT 100').fetchall()
            for row in rows:
                p=json.loads(row['payload']); aid=p.get('asset_id','org.openegiz:astana')
                ditto('PUT',f'things/{aid}/features/{row["kind"]}_latest',json={'properties':{'id':row['id'],'timestamp':row['created'],'result':p}})
                with connect() as c: c.execute('UPDATE journal SET synced=1 WHERE id=?',(row['id'],))
        except Exception as e:
            health['last_error']=str(e); health['ditto']=False
            logging.warning('Platform retry: %s',e)
    client.loop_stop(); client.disconnect()
