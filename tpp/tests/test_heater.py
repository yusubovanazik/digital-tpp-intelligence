import json
from pathlib import Path
import pytest
from heater import compare

P=json.loads((Path(__file__).parents[1]/'data/scenario-inputs.json').read_text())['parameters']

def test_capacity_profile_closes_energy_and_cleaning_preserves_service():
    r=compare(P);a,b=r['variants']
    assert b['capacity_mw']>a['capacity_mw']
    for v in r['variants']:
        assert v['capacity_mw']==pytest.approx(r['water_capacity_mw_k']*(v['outlet_at_capacity_c']-P['return_c']))
        assert all(x['water_c']<=y['water_c'] for x,y in zip(v['profile_at_capacity'],v['profile_at_capacity'][1:]))
        assert v['outlet_at_capacity_c']<r['steam_saturation_c']
        assert abs(v['cycle']['values']['energy_residual_mw'])<1e-7
    assert r['fuel_difference_t_h']==0
    assert r['comparable_energy_service']

def test_cleaning_can_restore_feasibility_without_fabricated_savings():
    initial=compare(P)
    q=sum(v['capacity_mw'] for v in initial['variants'])/2
    r=compare({**P,'heat_mw':q})
    assert not r['variants'][0]['feasible']
    assert r['variants'][1]['feasible']
    assert r['fuel_difference_t_h'] is None
    assert r['economic_effect'] is None

def test_equal_characteristic_no_gain_and_invalid_restoration():
    assert compare(P,P['ua_fraction'])['capacity_gain_mw']==0
    with pytest.raises(ValueError): compare(P,.2)
    with pytest.raises(ValueError): compare({**P,'heat_mw':float('nan')})

def test_non_heating_boundary_is_rejected():
    with pytest.raises(ValueError,match='Return water'):
        compare({**P,'extraction_mpa':.05,'return_c':100,'heat_mw':0})
