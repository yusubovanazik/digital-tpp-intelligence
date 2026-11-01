import json, os, threading, uuid
from contextlib import asynccontextmanager
from datetime import datetime,timezone
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
import engine
import heater
import platform_io as io

@asynccontextmanager
async def lifespan(app):
    io.init_db(); stop=threading.Event()
    if os.environ.get('TPP_OFFLINE') != '1':
        thread=threading.Thread(target=io.worker,args=(stop,),daemon=True); thread.start()
    yield
    stop.set()

app=FastAPI(title='OpenEgiz TPP Intelligence',lifespan=lifespan)

@app.exception_handler(ValueError)
async def bad_value(request,exc): return JSONResponse(status_code=422,content={'detail':str(exc)})

@app.exception_handler(KeyError)
async def missing(request,exc): return JSONResponse(status_code=422,content={'detail':'Missing field '+str(exc)})

def save(kind,payload):
    rid=str(uuid.uuid4()); ts=engine.now()
    with io.connect() as c: c.execute('INSERT INTO journal VALUES (?,?,?,?,0)',(rid,kind,ts,json.dumps(payload,ensure_ascii=False,allow_nan=False)))
    return {'id':rid,'timestamp':ts,'platform_sync':'pending','payload':payload}

@app.get('/api/catalog')
def catalog(): return io.CATALOG

@app.get('/api/health')
def health():
    with io.connect() as c:
        pending=c.execute('SELECT COUNT(*) FROM inbox WHERE done=0').fetchone()[0]
    return {**io.health,'pending_telemetry':pending,'mode':'reference_only' if os.environ.get('TPP_OFFLINE')=='1' else 'platform','model_validation':'not_validated_for_plant'}

@app.get('/api/twins')
def twins():
    if os.environ.get('TPP_OFFLINE')=='1': raise HTTPException(503,'Ditto not connected; local catalog is reference data only')
    try:
        return io.ditto('GET','things',params={'ids':','.join(sorted(io.IDS))})
    except Exception as e: raise HTTPException(503,'Ditto unavailable') from e

@app.get('/api/defaults')
def defaults(): return json.loads((io.ROOT/'data/scenario-inputs.json').read_text())

@app.post('/api/calculate')
def calculate(body:dict):
    if body.get('asset_id') not in {a['id'] for a in io.CATALOG['assets'] if a['type']=='turbine'}: raise ValueError('The cycle model must be associated with a turbine; no model for this equipment type')
    if body.get('assumptions_accepted') is not True: raise ValueError('Explicit acceptance of unvalidated scenario assumptions required')
    return save('calculation',{'asset_id':body['asset_id'],'result':engine.cycle(body['parameters'])})

@app.post('/api/scenario')
def scenario(body:dict):
    if body.get('asset_id') not in {a['id'] for a in io.CATALOG['assets'] if a['type']=='turbine'} or body.get('assumptions_accepted') is not True: raise ValueError('Known turbine and accepted assumptions required')
    original=body['parameters']; scenarios=[]
    for label,f in [('current',original['ua_fraction']),('partial_cleaning',(original['ua_fraction']+1)/2),('full_cleaning',1.0)]:
        p={**original,'ua_fraction':f}
        try: scenarios.append({'name':label,'feasible':True,'result':engine.cycle(p)})
        except ValueError as e: scenarios.append({'name':label,'feasible':False,'reason':str(e)})
    return save('scenario',{'asset_id':body['asset_id'],'variants':scenarios,'effect_status':'calculated_potential','note':'At fixed extraction pressure and heat duty, cleaning increases capacity; fuel saving is not assumed. Pressure optimization requires equipment curves.'})

@app.post('/api/optimization')
def optimize(body:dict):
    return save('optimization',engine.dispatch([a for a in io.CATALOG['assets'] if a['type']=='boiler'],body['steam_demand_t_h'],body.get('unavailable',[])))

@app.post('/api/heater-study')
def heater_study(body:dict):
    if body.get('assumptions_accepted') is not True:
        raise ValueError('Explicit acceptance of scenario assumptions required')
    if body.get('asset_id') not in {a['id'] for a in io.CATALOG['assets'] if a['type']=='turbine'}:
        raise ValueError('Select a known turbine as calculation context')
    return save('heater_study',{'asset_id':body['asset_id'],
        'geometry_asset_id':None, 'result':heater.compare(body['parameters'],body.get('restored_fraction',1))})

@app.post('/api/analytics')
def analytics(body:dict):
    rows=body['observations']
    if len(rows)>10000: raise ValueError('Maximum 10000 observations')
    if body.get('asset_id') not in io.IDS: raise ValueError('Unknown asset')
    for r in rows:
        if r.get('source') is None or r.get('unit') is None or r.get('kind') not in ('measured','synthetic'): raise ValueError('Source, unit and kind required')
    if len({r['unit'] for r in rows})>1 or len({r['kind'] for r in rows})>1: raise ValueError('Cannot mix units or synthetic and measured data')
    result=engine.analytics(rows,body.get('limit'))
    return save('analytics',{'asset_id':body['asset_id'],'observations':rows,'result':result})

@app.post('/api/optimization/coupled')
def coupled(body:dict):
    if body.get('assumptions_accepted') is not True: raise ValueError('Assumptions must be accepted')
    ids=body['asset_ids']
    if len(ids)!=2 or len(set(ids))!=2: raise ValueError('Choose two distinct turbines')
    assets=[next((a for a in io.CATALOG['assets'] if a['id']==i and a['type']=='turbine'),None) for i in ids]
    if any(a is None for a in assets): raise ValueError('Unknown turbine')
    result=engine.coupled_dispatch(body['parameters'],body['electrical_mw'],body['heat_mw'],[a['steam_t_h']/3.6 for a in assets])
    return save('coupled_optimization',{'asset_ids':ids,'inputs':body,'result':result})

@app.get('/api/reports')
def reports():
    with io.connect() as c: rows=c.execute('SELECT * FROM journal ORDER BY created DESC LIMIT 200').fetchall()
    return [{**dict(r),'payload':json.loads(r['payload'])} for r in rows]

@app.post('/api/decisions')
def decision(body:dict):
    if body.get('decision') not in ('accepted_for_review','rejected'): raise ValueError('Only review acceptance or rejection supported')
    if not body.get('engineer') or not body.get('reason'): raise ValueError('Engineer and reason required')
    with io.connect() as c: row=c.execute('SELECT * FROM journal WHERE id=?',(body['run_id'],)).fetchone()
    if not row: raise ValueError('Run not found')
    return save('decision',{**body,'effect_status':'not_confirmed','no_control_action':True})

@app.post('/api/events')
def event(body:dict):
    if body.get('asset_id') not in io.IDS: raise ValueError('Unknown asset')
    if body.get('activity') not in ('detected','registered','requested','approved','isolated','repaired','returned'): raise ValueError('Unknown activity')
    t=datetime.fromisoformat(body['timestamp'])
    if t.tzinfo is None: raise ValueError('Timezone required')
    if not isinstance(body.get('case_id'),str) or not body['case_id'].strip(): raise ValueError('case_id required')
    rid=str(uuid.uuid4())
    with io.connect() as c: c.execute('INSERT INTO events VALUES (?,?,?,?,?)',(rid,body['case_id'],body['asset_id'],body['activity'],t.astimezone(timezone.utc).isoformat()))
    save('maintenance_event',body)
    return {'id':rid}

@app.get('/api/maintenance')
def maintenance():
    with io.connect() as c: rows=[dict(r) for r in c.execute('SELECT * FROM events ORDER BY timestamp')]
    return {'events':rows,'analysis':engine.process_mining(rows)}

@app.get('/api/history/{asset_id}')
def history(asset_id:str):
    if asset_id not in io.IDS: raise ValueError('Unknown asset')
    with io.connect() as c: rows=c.execute('SELECT payload,done FROM inbox ORDER BY rowid DESC LIMIT 10000').fetchall()
    return [{**json.loads(r['payload']),'persisted_to_platform':bool(r['done'])} for r in rows if json.loads(r['payload'])['asset_id']==asset_id][:1000]

app.mount('/static',StaticFiles(directory=io.ROOT/'static'),name='static')
@app.get('/')
def index(): return FileResponse(io.ROOT/'static/index.html')
