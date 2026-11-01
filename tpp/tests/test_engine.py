import json, math
from pathlib import Path
import pytest
from engine import cycle,dispatch,analytics,process_mining,coupled_dispatch

P=json.loads((Path(__file__).parents[1]/'data/scenario-inputs.json').read_text())['parameters']

def test_first_law_and_mass():
    for m,q in [(80,30),(100,80),(115,90)]:
        v=cycle({**P,'steam_kg_s':m,'heat_mw':q})['values']
        assert abs(v['energy_residual_mw'])<1e-8
        assert abs(v['mass_residual_kg_s'])<1e-10
        assert v['fuel_mw']>v['net_mw']+v['heat_mw']>0

def test_extraction_reduces_power_and_condenser_duty():
    a=cycle({**P,'heat_mw':0})['values']; b=cycle(P)['values']
    assert a['gross_mw']>b['gross_mw']
    assert a['condenser_mw']>b['condenser_mw']

def test_cleaning_does_not_invent_fuel_savings():
    a=cycle(P)['values']; b=cycle({**P,'ua_fraction':1})['values']
    assert b['heater_capacity_mw']>a['heater_capacity_mw']
    assert b['fuel_t_h']==a['fuel_t_h']

@pytest.mark.parametrize('key,value',[('steam_kg_s',float('nan')),('heat_mw',240),('ua_fraction',0),('condenser_mpa',2),('pressure_mpa',True)])
def test_invalid_physics_rejected(key,value):
    with pytest.raises(ValueError): cycle({**P,key:value})

def test_dispatch_limits_and_outage():
    b=[{'id':'a','steam_t_h':100,'fuel_t_h':20},{'id':'b','steam_t_h':100,'fuel_t_h':10}]
    r=dispatch(b,150)
    assert r['feasible'] and r['fuel_t_h']==20
    assert sum(x['proposed_t_h'] for x in r['allocation'])==150
    assert not dispatch(b,150,['b'])['feasible']

def test_analytics_holdout_and_missing():
    assert analytics([])['status']=='insufficient_data'
    rows=[{'timestamp':f'2022-01-01T{i:02}:00:00+00:00','value':i*2+10,'quality':'good'} for i in range(20)]
    r=analytics(rows)
    assert r['forecast_1h']==pytest.approx(50)
    assert r['held_out_mae']<1e-10
    assert r['limit_probability'] is None

def test_process_mining_separates_cases_and_finds_rework():
    ev=[{'case_id':'x','timestamp':f'2022-01-01T{i:02}:00:00+00:00','activity':a} for i,a in [(0,'detected'),(3,'requested'),(8,'detected')]]
    ev.append({'case_id':'y','timestamp':'2022-01-01T02:00:00+00:00','activity':'approved'})
    r=process_mining(ev)
    assert r['cases']==2 and r['repeated_activities']==1
    assert len(r['transitions'])==2 and r['transitions'][0]['mean_hours']==5

def test_joint_dispatch_meets_both_demands():
    r=coupled_dispatch([P,{**P,'boiler_efficiency':.85}],180,160,[130,130])
    assert r['feasible']
    assert r['total_net_mw']==pytest.approx(180)
    assert r['total_heat_mw']==pytest.approx(160)
    assert not coupled_dispatch([P,P],300,400,[50,50])['feasible']
