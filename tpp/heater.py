"""Illustrative network-heater study, linked to the existing steady-state cycle.

Not a manufacturer model: constant water cp, isothermal condensing steam,
effective UA, no pressure loss, drain cooler or transient dynamics.
"""
import math
from iapws import IAPWS97
import engine

VERSION = 'heater-epsilon-ntu-1.0'


def compare(parameters, restored_fraction=1.0):
    p = dict(parameters)
    # Validate all cycle inputs even when the requested heater duty is infeasible.
    engine.cycle({**p, 'heat_mw': 0})
    duty = engine.finite(p['heat_mw'], 'heat_mw', 0, 240)
    restored = engine.finite(restored_fraction, 'restored_fraction', p['ua_fraction'], 1)
    ts = IAPWS97(P=p['extraction_mpa'], x=0).T - 273.15
    if p['return_c'] >= ts:
        raise ValueError('Return water must be below the steam saturation temperature for this condensing-heater model')
    c = p['network_water_kg_s'] * 4.18 / 1000
    variants = []
    for name, fraction in [('current', p['ua_fraction']), ('cleaned', restored)]:
        ua = p['ua_mw_k'] * fraction
        epsilon = -math.expm1(-ua/c)
        capacity = c * max(ts-p['return_c'], 0) * epsilon
        # Display an axial profile at maximum exchanger duty, explicitly separate
        # from the requested duty / actual operating temperature of a feasible cycle.
        profile = [{'position': i/24, 'water_c': ts-(ts-p['return_c'])*math.exp(-ua/c*i/24)} for i in range(25)]
        try:
            result = engine.cycle({**p, 'ua_fraction': fraction})
            feasible, reason = True, None
        except ValueError as exc:
            result, feasible, reason = None, False, str(exc)
        variants.append(dict(name=name, ua_fraction=fraction, ua_mw_k=ua,
                             capacity_mw=capacity, capacity_margin_mw=capacity-duty,
                             effectiveness=epsilon, profile_at_capacity=profile,
                             outlet_at_capacity_c=profile[-1]['water_c'],
                             feasible=feasible, reason=reason, cycle=result))
    a,b = variants
    both = a['feasible'] and b['feasible']
    return dict(kind='calculated', inputs=p, restored_fraction=restored,
                steam_saturation_c=ts, water_capacity_mw_k=c,
                required_outlet_c=p['return_c']+duty/c,
                variants=variants, capacity_gain_mw=b['capacity_mw']-a['capacity_mw'],
                comparable_energy_service=both,
                fuel_difference_t_h=(b['cycle']['values']['fuel_t_h']-a['cycle']['values']['fuel_t_h']) if both else None,
                model_version=VERSION, cycle_version=engine.VERSION, timestamp=engine.now(),
                validation='not_validated_for_plant', asset_geometry='illustrative_unidentified_heater',
                profile_basis='capacity_at_fixed_condensing_temperature_not_actual_duty',
                economic_effect=None, uncertainty='Not quantified; operating data required',
                assumptions=['Steady state, isothermal steam condensation and constant water cp=4.18 kJ/kg/K',
                             'UA fraction is an assumed characteristic, not a measured fouling thickness',
                             'Steam flow, extraction pressure and required heat duty are fixed in the cycle comparison',
                             'Geometry and particles illustrate the principle, not CFD or transient response',
                             'No automatic fuel saving or cleaning recommendation; no cleaning cost or outage model'])
