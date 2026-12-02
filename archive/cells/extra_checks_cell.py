# ===== EXTRA CHECKS: run this in a NEW cell at the bottom of the GRU notebook (same session) =====
# Uses variables already in memory: SETS, Y, ddi_raw, PRED, cities, meta, dates, is_hold, H
prov = meta.set_index('city').loc[cities, 'province'].values          # province of each point
rng = np.random.default_rng(0)

def parts(split):
    p, t = SETS[split]
    return p, t, Y[p, t], np.repeat(ddi_raw[p, t][:, None], H, axis=1), PRED[split].mean(0)

# 1) skill vs persistence and alert recall, by province and by year (test_seen, ensemble)
p, t, y, pers, gru = parts('test_seen')
yr = pd.DatetimeIndex(dates[t]).year.values
def group_table(keys):
    out = []
    for k in pd.unique(keys):
        m = keys == k
        row = {'group': k, 'n': int(m.sum())}
        for h in (2, 4):                                              # +3 and +5 days
            row[f'skill+{h+1}d'] = 1 - np.mean((y[m, h] - gru[m, h]) ** 2) / np.mean((y[m, h] - pers[m, h]) ** 2)
            a = y[m, h] >= 1.0
            row[f'recall+{h+1}d'] = ((gru[m, h] >= 1.0) & a).sum() / a.sum() if a.sum() > 20 else np.nan
            row[f'alert_days+{h+1}d'] = int(a.sum())
        out.append(row)
    return pd.DataFrame(out).set_index('group').round(3)
print('1a) BY PROVINCE (test 2023-25, seen locations)'); print(group_table(prov[p]).to_string())
print('\n1b) BY YEAR   (test 2023-25, seen locations)');   print(group_table(yr).to_string())

# 2) 95% confidence interval for skill vs persistence, resampling whole locations
print('\n2) 95% CI of skill vs persistence (resampling locations, 500 draws), ensemble')
for split in ('test_seen', 'test_unseen'):
    p, t, y, pers, gru = parts(split)
    P_ = len(cities)
    for h in (0, 2, 4):
        sg = np.bincount(p, weights=(y[:, h] - gru[:, h]) ** 2, minlength=P_)
        sp = np.bincount(p, weights=(y[:, h] - pers[:, h]) ** 2, minlength=P_)
        pts_ = np.unique(p)
        boot = []
        for _ in range(500):
            ix = rng.choice(pts_, len(pts_), replace=True)
            boot.append(1 - sg[ix].sum() / sp[ix].sum())
        print(f'   {split:12s} +{h+1}d: skill {1 - sg.sum()/sp.sum():.3f}  95% CI [{np.percentile(boot, 2.5):.3f}, {np.percentile(boot, 97.5):.3f}]')

# 3) onset detection: how often is the START of a Warning/Severe episode flagged k days ahead?
alert = np.nan_to_num(ddi_raw, nan=0.0) >= 1.0
cs = np.cumsum(alert, axis=1)
prev = np.zeros(alert.shape, dtype=int)
prev[:, 11:] = cs[:, 10:-1] - cs[:, :-11]                              # alert days in the 10 days before
onset = alert & (prev == 0)
onset[:, :11] = False
tm_test = (dates >= np.datetime64(TEST_RANGE[0])) & (dates <= np.datetime64(TEST_RANGE[1]))
print('\n3) ONSET DETECTION (new Warning/Severe episodes after >=10 quiet days; test 2023-25)')
for split, pm_ in (('test_seen', ~is_hold), ('test_unseen', is_hold)):
    p, t = SETS[split]
    rowidx = np.full(ddi_raw.shape, -1, dtype=np.int64)
    rowidx[p, t] = np.arange(len(p))
    ps, ss = np.nonzero(onset & tm_test[None, :] & pm_[:, None])
    print(f'   {split}: {len(ps)} onsets')
    for k in range(1, H + 1):
        r = rowidx[ps, ss - k]
        ok = r >= 0
        flagged = PRED[split].mean(0)[r[ok], k - 1] >= 1.0
        print(f'     flagged {k} day(s) ahead by the GRU: {flagged.mean():.1%}  ({int(flagged.sum())} of {int(ok.sum())})   '
              f'| persistence: 0% by construction (DDI was still below 1.0)')
