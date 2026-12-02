# ===== HEALTH CHECK: run in a NEW cell at the bottom of the notebook =====
import io, contextlib, os
import numpy as np, pandas as pd

buf = io.StringIO()
def P(*a):
    print(*a); print(*a, file=buf)

chk = pd.read_csv(os.path.join(OUT_DIR, 'drought_daily_ddi_v3.csv'), parse_dates=['date'])
days = (chk['date'].max() - chk['date'].min()).days + 1
npts = chk['city'].nunique()
P('1) SIZE   rows:', len(chk), '| points:', npts, '| days:', days, '| expected rows ~', npts * days)
P('   range:', chk['date'].min().date(), '->', chk['date'].max().date())
P('   points by province:', chk.drop_duplicates('city')['province'].value_counts().to_dict())

P('\n2) MISSING (fraction)  - expect ~0 for all except spi30 (arid season) and the first/last few days')
P(chk[['sm_root_0_100', 't2m_c', 'pet_mm', 'precip_chirps_mm', 'sm_z', 'pet_z', 'spi30', 'ddi']].isna().mean().round(3).to_string())

P('\n3) VALUE RANGES - expect soil moisture 0.02-0.5, temp -15..50, PET >= 0, DDI roughly -4..+3')
P(chk[['sm_root_0_100', 't2m_c', 'pet_mm', 'precip_chirps_mm', 'ddi']].describe().loc[['min', 'mean', 'max']].round(2).to_string())
P('   DDI percentiles 0.1/1/50/99/99.9:', chk['ddi'].quantile([.001, .01, .5, .99, .999]).round(2).tolist())

names = {0: 'No-Risk', 1: 'Watch', 2: 'Warning', 3: 'Severe'}
per = np.where(chk['date'] <= '2020-12-31', 'train 2000-20', np.where(chk['date'] <= '2022-12-31', 'val 2021-22', 'test 2023+'))
P('\n4) TIER SHARE by period - expect No-Risk ~75-85%, Warning+Severe ~5-9%, Severe small but not zero')
P(pd.crosstab(per, chk['tier'].map(names), normalize='index').round(3).to_string())

ps = chk.groupby('city')['tier'].apply(lambda s: (s >= 2).mean())
P('\n5) PER-POINT Warning+Severe share: min', round(ps.min(), 3), '| median', round(ps.median(), 3), '| max', round(ps.max(), 3),
  '| points below 2%:', int((ps < 0.02).sum()), '| points above 15%:', int((ps > 0.15).sum()))
P('   by province:', chk.groupby('province')['tier'].apply(lambda s: round((s >= 2).mean(), 3)).to_dict())

P('\n6) YEARLY mean DDI of all points (known dry/wet years should stand out; 2022 should look wet in Sindh)')
P(chk.groupby(chk['date'].dt.year)['ddi'].mean().round(2).to_string())
P('   Sind 2022 mean DDI:', round(chk[(chk['province'] == 'Sind') & (chk['date'].dt.year == 2022)]['ddi'].mean(), 2))

try:
    r = pd.read_csv(os.path.join(OUT_DIR, 'baseline_results_v3.csv'))
    gb = r[(r['method'] == 'grad_boosting') & (r['split'].isin(['test_seen', 'test_unseen']))]
    P('\n7) BASELINE (gradient boosting) - skill vs persistence should be > 0, larger at +1 day than +5')
    P(gb.pivot(index='horizon', columns='split', values='skill_vs_persistence').round(3).to_string())
except Exception as e:
    P('\n7) baseline_results_v3.csv not found:', e)

# small files you can upload to me instead of the big data
ps.rename('warning_severe_share').reset_index().to_csv(os.path.join(OUT_DIR, 'per_point_summary.csv'), index=False)
open(os.path.join(OUT_DIR, 'health_report.txt'), 'w').write(buf.getvalue())
P('\nSaved health_report.txt and per_point_summary.csv in', OUT_DIR)
