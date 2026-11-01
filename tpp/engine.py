"""Steady-state screening models. Not validated against Astana CHP-2 operation."""
from datetime import datetime, timezone
import math
from scipy.optimize import linprog
from iapws import IAPWS97

VERSION = 'rankine-screening-0.1.0'

def now():
    return datetime.now(timezone.utc).isoformat()

def finite(value, name, lo, hi):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or not lo <= value <= hi:
        raise ValueError(f'{name}: expected finite value in [{lo}, {hi}]')
    return float(value)

def cycle(p):
    """Two-stage extraction turbine with mixing of heater drains and condensate.

    Units: MPa, degC, kg/s, kJ/kg, MW. Enthalpies use IF97.
    No regenerative train, reheat, blowdown, piping pressure loss, or startup model.
    """
    m = finite(p['steam_kg_s'], 'steam_kg_s', 1, 152.78)
    pressure = finite(p['pressure_mpa'], 'pressure_mpa', 1, 16)
    temp = finite(p['temperature_c'], 'temperature_c', 350, 565)
    pe = finite(p['extraction_mpa'], 'extraction_mpa', .05, 2)
    pc = finite(p['condenser_mpa'], 'condenser_mpa', .003, .03)
    if not pc < pe < pressure:
        raise ValueError('Require condenser < extraction < inlet pressure')
    eta = finite(p['turbine_efficiency'], 'turbine_efficiency', .5, .95)
    eta_b = finite(p['boiler_efficiency'], 'boiler_efficiency', .5, .98)
    eta_g = finite(p['generator_efficiency'], 'generator_efficiency', .8, 1)
    eta_p = finite(p['pump_efficiency'], 'pump_efficiency', .4, 1)
    lhv = finite(p['lhv_mj_kg'], 'lhv_mj_kg', 5, 40)
    heat = finite(p['heat_mw'], 'heat_mw', 0, 240)
    ua = finite(p['ua_mw_k'], 'ua_mw_k', .1, 30)
    fouling = finite(p['ua_fraction'], 'ua_fraction', .2, 1)
    water = finite(p['network_water_kg_s'], 'network_water_kg_s', 10, 5000)
    ret = finite(p['return_c'], 'return_c', 20, 100)
    aux = finite(p['other_aux_mw'], 'other_aux_mw', 0, 30)
    inlet = IAPWS97(P=pressure, T=temp + 273.15)
    he = inlet.h - eta * (inlet.h - IAPWS97(P=pe, s=inlet.s).h)
    ext = IAPWS97(P=pe, h=he)
    hc = he - eta * (he - IAPWS97(P=pc, s=ext.s).h)
    drain = IAPWS97(P=pe, x=0)
    cond = IAPWS97(P=pc, x=0)
    # Condensing-steam heat exchanger: effectiveness = 1 - exp(-UA/Cwater).
    capacity = water * 4.18 / 1000
    qmax = capacity * max(0, drain.T - 273.15 - ret) * (1 - math.exp(-ua * fouling / capacity))
    extraction = heat * 1000 / (he - drain.h)
    if heat > qmax + 1e-8 or extraction > .85 * m:
        raise ValueError(f'Heat request infeasible: HX capacity {qmax:.2f} MW; extraction {extraction:.2f} kg/s (limit {0.85*m:.2f})')
    wp_specific = cond.v * (pressure - pc) * 1000 / eta_p
    mix_h = (extraction * drain.h + (m - extraction) * cond.h) / m
    feed_h = mix_h + wp_specific
    boiler = m * (inlet.h - feed_h) / 1000
    shaft = (m * (inlet.h - he) + (m - extraction) * (he - hc)) / 1000
    gross = shaft * eta_g
    pump = m * wp_specific / 1000
    condenser = (m - extraction) * (hc - cond.h) / 1000
    fuel = boiler / eta_b
    # First-law closure at fluid-cycle boundary, pump work is an input.
    residual = boiler + pump - shaft - heat - condenser
    result = dict(steam_kg_s=m, extraction_kg_s=extraction, condenser_flow_kg_s=m-extraction,
                  heat_mw=heat, heater_capacity_mw=qmax, network_supply_c=ret+heat/capacity,
                  boiler_mw=boiler, fuel_mw=fuel, fuel_t_h=fuel/lhv*3.6,
                  gross_mw=gross, net_mw=gross-pump-aux, pump_mw=pump,
                  aux_mw=pump+aux, condenser_mw=condenser,
                  generator_loss_mw=shaft-gross, boiler_loss_mw=fuel-boiler,
                  energy_residual_mw=residual, mass_residual_kg_s=m-extraction-(m-extraction),
                  utilization=(gross-pump-aux+heat)/fuel)
    return {'values':result, 'units':{k: ('MW' if k.endswith('_mw') else 'kg/s' if k.endswith('_kg_s') else 't/h' if k.endswith('_t_h') else 'degC' if k.endswith('_c') else '1') for k in result},
            'kind':'calculated', 'source':'IF97 + explicit screening assumptions', 'timestamp':now(),
            'model_version':VERSION, 'validation':'not_validated_for_plant',
            'uncertainty':'Not quantified: operating data and equipment curves required', 'inputs':p}

def dispatch(boilers, demand, unavailable=()):
    """LP screening of common-header boiler steam allocation using published nominal fuel ratios.
    Zero lower bound does NOT establish admissible minimum load or startup feasibility.
    """
    demand = finite(demand, 'steam_demand_t_h', 0, 3620)
    if any(x not in [b['id'] for b in boilers] for x in unavailable):
        raise ValueError('Unknown unavailable boiler')
    rates = [b['fuel_t_h']/b['steam_t_h'] for b in boilers]
    bounds = [(0, 0 if b['id'] in unavailable else b['steam_t_h']) for b in boilers]
    sol = linprog(rates, A_eq=[[1]*len(boilers)], b_eq=[demand], bounds=bounds, method='highs')
    if not sol.success:
        return {'feasible':False,'reason':'Available nominal steam capacity is insufficient','model_version':'nominal-dispatch-0.1'}
    capacity = sum(b[1] for b in bounds)
    base = [demand * b[1]/capacity if capacity else 0 for b in bounds]
    base_fuel = sum(x*r for x,r in zip(base,rates))
    return {'feasible':True, 'allocation':[{'id':b['id'],'baseline_t_h':x,'proposed_t_h':float(y)} for b,x,y in zip(boilers,base,sol.x)],
            'fuel_t_h':float(sol.fun), 'baseline_fuel_t_h':base_fuel, 'potential_t_h':base_fuel-float(sol.fun),
            'model_version':'nominal-dispatch-0.1','kind':'recommended','timestamp':now(),
            'status':'screening_only','source':'public nominal ratings, not measured heat-rate curves',
            'limitations':['Minimum stable loads unknown','No startup/ramp constraints','Heat and electrical demands must be checked by coupled model','No operational recommendation approved'],
            'uncertainty':'Unknown off-design error; potential is not a savings claim'}

def analytics(rows, limit=None):
    """OLS forecast on timestamps + robust residual flags; minimum data and no made-up probability."""
    import numpy as np
    if len(rows) < 12:
        return {'status':'insufficient_data','required':12,'available':len(rows)}
    if any(r.get('quality') != 'good' for r in rows):
        raise ValueError('Analytics requires quality-approved observations')
    times = [datetime.fromisoformat(r['timestamp']) for r in rows]
    if any(t.tzinfo is None for t in times) or any(b <= a for a,b in zip(times,times[1:])):
        raise ValueError('Require ordered, unique timezone-aware timestamps')
    x = np.array([(t-times[0]).total_seconds()/3600 for t in times])
    y = np.array([finite(r['value'],'value',-1e9,1e9) for r in rows])
    split = max(6, int(len(x)*.7))
    coef = np.polyfit(x[:split],y[:split],1)
    held = y[split:] - np.polyval(coef,x[split:])
    full = np.polyfit(x,y,1)
    residual = y-np.polyval(full,x)
    mad = np.median(np.abs(residual-np.median(residual)))
    scale = max(1e-9,1.4826*mad)
    forecast = float(np.polyval(full,x[-1]+1))
    return {'status':'screening','forecast_1h':forecast,'held_out_mae':float(np.mean(abs(held))),
            'trend_per_hour':float(full[0]),'flagged_indices':[int(i) for i in np.where(abs(residual)>3*scale)[0]],
            'limit_crossing_point_forecast': None if limit is None else forecast > limit,
            'limit_probability':None,'diagnosis':'Check measurement and operating conditions; cause not established',
            'model_version':'ols-mad-0.1','kind':'forecast','timestamp':now()}

def coupled_dispatch(parameters, electrical_mw, heat_mw, max_steam):
    """Joint heat/power dispatch for two assumed extraction cycles, at fixed pressures.

    Linear coefficients are derived from the physical cycle, not fitted to nominal ratings.
    Both units remain online; min load and fixed auxiliaries are explicit assumptions.
    """
    electrical_mw=finite(electrical_mw,'electrical_mw',0,300)
    heat_mw=finite(heat_mw,'heat_mw',0,400)
    if len(parameters)!=2 or len(max_steam)!=2: raise ValueError('Two cycles required')
    coeff=[]
    for p in parameters:
        a=cycle({**p,'steam_kg_s':100,'heat_mw':0})['values']
        b=cycle({**p,'steam_kg_s':100,'heat_mw':1})['values']
        coeff.append({'p_m':(a['net_mw']+p['other_aux_mw'])/100,
                      'p_q':b['net_mw']-a['net_mw'],
                      'f_m':a['fuel_mw']/100,'f_q':b['fuel_mw']-a['fuel_mw'],
                      'ext_q':b['extraction_kg_s'],'qmax':a['heater_capacity_mw']})
    c=coeff
    objective=[c[0]['f_m'],c[1]['f_m'],c[0]['f_q'],c[1]['f_q']]
    aeq=[[c[0]['p_m'],c[1]['p_m'],c[0]['p_q'],c[1]['p_q']],[0,0,1,1]]
    beq=[electrical_mw+sum(p['other_aux_mw'] for p in parameters),heat_mw]
    aub=[[-.85,0,c[0]['ext_q'],0],[0,-.85,0,c[1]['ext_q']]]
    bounds=[(1,finite(m,'max_steam',1,152.78)) for m in max_steam]+[(0,x['qmax']) for x in c]
    sol=linprog(objective,A_eq=aeq,b_eq=beq,A_ub=aub,b_ub=[0,0],bounds=bounds,method='highs')
    if not sol.success: return {'feasible':False,'reason':'No solution within specified heat, electrical and steam constraints'}
    cycles=[cycle({**p,'steam_kg_s':float(sol.x[i]),'heat_mw':float(sol.x[i+2])}) for i,p in enumerate(parameters)]
    net=sum(r['values']['net_mw'] for r in cycles); heat=sum(r['values']['heat_mw'] for r in cycles)
    if abs(net-electrical_mw)>1e-5 or abs(heat-heat_mw)>1e-5: raise ValueError('Dispatch failed independent cycle recheck')
    return {'feasible':True,'cycles':cycles,'total_net_mw':net,'total_heat_mw':heat,'total_fuel_mw':float(sol.fun),
            'model_version':VERSION,'kind':'recommended','timestamp':now(),'status':'unvalidated_screening',
            'limitations':['Two assumed cycles, fixed pressures and fixed auxiliary load','Both units online; 1 kg/s minimum is mathematical, not plant-approved','No ramps, startup, CHP-wide electrical load-flow or regenerative train','No baseline saving claimed']}

def process_mining(events):
    from collections import defaultdict, Counter
    cases = defaultdict(list)
    for e in events:
        t = datetime.fromisoformat(e['timestamp'])
        if t.tzinfo is None: raise ValueError('Event timestamps require timezone')
        cases[e['case_id']].append((t,e['activity']))
    edges, variants, repeats = defaultdict(list), Counter(), 0
    for seq in cases.values():
        seq.sort()
        names = [e[1] for e in seq]
        variants[' → '.join(names)] += 1
        repeats += len(names)-len(set(names))
        for a,b in zip(seq,seq[1:]): edges[(a[1],b[1])].append((b[0]-a[0]).total_seconds()/3600)
    return {'cases':len(cases),'repeated_activities':repeats,'variants':dict(variants),
            'transitions':sorted([{'from':a,'to':b,'count':len(v),'mean_hours':sum(v)/len(v),'max_hours':max(v)} for (a,b),v in edges.items()],key=lambda e:e['mean_hours'],reverse=True),
            'note':'Elapsed time is not automatically an avoidable delay; missing events are not inferred.'}
