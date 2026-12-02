# FYP Drought Module: Full Context and Q&A Log

Written 14 Nov 2026 from the whole working session, so a new Claude session (Claude Code in VS Code, another account) can continue without losing anything.

**How to read this.** Part 1 is the snapshot. Part 2 is every question asked and the answer given, in order, condensed. Part 3 lists the fixed settings and files. Part 4 lists results. Part 5 lists open issues, and Part 6 the next steps including the fine-tuning pivot. Part 7 explains what is verified and what is not.

---

## Part 1. Project snapshot

- **Project:** Multi-Hazard Alert System (flood, drought, heatwave), final year project, University of Gujrat. Supervisor: Dr. Mirza Ahsan Ullah.
- **Owner of this work:** Turab. He is responsible for the **drought module** only.
- **Goal of the drought module:** forecast drought severity **4-5 days ahead** for selected Pakistani locations from satellite and reanalysis data, and feed an alert pipeline (proposal: Python/Flask service, n8n workflow, SMS alerts, dashboard).
- **Proposal facts (as read earlier from `Multi-Hazard Proposal.pdf`; re-check against the PDF):** four tiers No-Risk / Watch / Warning / Severe; drought via a PDSI-style scale plus seasonal deviation; exclusion 1.7(e) said no deep-learning model trained from scratch and to use established methods; section 1.7(b) limits scope to 1-2 pilot regions because of Earth Engine quotas; the Gantt chart schedules individual and hybrid model training around Nov-Dec 2026.
- **Hard constraint from the team:** nothing may be retracted or moved in the proposal timeline.
- **Supervisor decisions so far:** Dr. Ahsan approved training the drought model **from scratch** (told 27 Oct 2026). He also said he wants no conflict or problem in the model output: it must be accurate and well trained. Turab said he informed him about the plan for more data; it is **not recorded** whether the percentile-standardisation change (Q21) was specifically confirmed by him, so confirm that.
- **Current status (14 Nov 2026):** A from-scratch GRU is trained and evaluated. It beats persistence, climatology and gradient boosting. Weaknesses are known (Part 5). **Turab now wants to switch to fine-tuning a pretrained model instead of from scratch** (Part 6).
- **Data:** 403 locations (23 cities + 380 stratified random points) x 9,790 days (2000-01-01 to 2026-10-20) = 3,945,370 rows, from Earth Engine (ERA5-Land, CHIRPS, SRTM).
- **Environment:** Earth Engine Code Editor for exports, Google Drive for files, Google Colab (T4 GPU) for notebooks, PyTorch for the GRU. Turab is moving to another Claude account and will use Claude Code in VS Code.

---

## Part 2. Question and answer log

### A. Sentinel-1 exports (first stage; later superseded by the drought focus)

**Q1. Give me Google Earth Engine code for Sentinel-1 SAR GRD data for Punjab, 2023-2026 plus the last month, exportable to CSV, with HH, HV, VV, VH, angle columns.**
A. Wrote `punjab_sentinel1_export.js`: 500 fixed random points in Punjab (FAO GAUL), IW mode only, one export task per year (2023, 2024, 2025, 2026 to date) plus a rolling last-month task, columns `date, orbit, lon, lat, HH, HV, VV, VH, angle`. HH and HV are written as `-9999` because Sentinel-1 over Pakistan is almost only VV+VH. Run from the Tasks tab; CSVs go to Drive.

**Q2. Error: `std.sampleRegions is not a function`.**
A. Earth Engine treats objects inside `.map()` as generic. Fix is to wrap with the proper type: `ee.Image(...)`, `ee.Feature(...)`, `ee.ImageCollection(...)`, `ee.FeatureCollection(...)`. Applied everywhere. The same class of error appeared again later in the MODIS script and was fixed the same way.

**Q3. What are the image properties (date, orbit) used for? I want this data for training from scratch.**
A. They become the `date` and `orbit` columns: needed for time-based train/test splits (never split randomly), and orbit (ascending/descending) changes backscatter. Noted that one `copyProperties` call was redundant. Warned that the CSV is tabular and suits tabular models; CNNs need image patches.

**Q4. The model is for flood forecasting.**
A. Sentinel-1 gives flood labels (water detection: low backscatter, roughly VH below -18 to -20 dB, VV below -15 to -18 dB, ideally vs a dry baseline) not predictors. Predictors would be rainfall (CHIRPS/IMERG lags), soil moisture, terrain, distance to river. Random Punjab points are mostly never-flooded, so sampling must focus on floodplains and be balanced. Validate labels against NDMA/UNOSAT. Only four years of data means few flood events.

**Q5. We have other datasets for heatwave and drought too.**
A. Use one master table of points x dates and join everything on `date, lon, lat`. SAR is strong for flood, weak for drought (soil moisture/vegetation, noisy over crops), almost useless for heatwave (use LST, ERA5-Land temperature, humidity). Asked for forecast horizon, other datasets, labels.

**Q6. (Attached the proposal PDF.)**
A. Findings: (1) training from scratch contradicts exclusion 1.7(e) while the Gantt chart lists model training; (2) the proposal describes **detection** (SAR change detection to four tiers) but the team talks about **forecasting**; (3) scope should be 1-2 pilot regions, not all Punjab; (4) a roll-number typo (cover vs declaration) for one team member. Suggested a pilot district (Gujrat/Chenab belt) and noted the 2025 monsoon floods as a validation event (dates to be confirmed from NDMA/PDMA).

**Q7. Is this script's output enough for model training?**
A. No. It is stage 1 (SAR inputs only). Missing: labels, other hazards' predictors, flood-prone sampling, HH/HV are empty, whole-province scope vs 1-2 pilot regions, and the scratch-vs-proposal conflict.

**Q8. Script for the last month for Gujrat.**
A. `gujrat_sentinel1_lastmonth.js`: GAUL level-2 Gujrat district, 1000 points, last month, CSV export to folder `GEE_Gujrat_S1`.

**Q9. Error: `Image.clip: The geometry for image clipping must not be empty`.**
A. The GAUL district-name lookup returned nothing. Fixed with case-insensitive `stringContains` matching plus a fallback rectangle (73.7-74.5 E, 32.1-32.95 N) used only if nothing matches. The script prints the number of matches.

**Q10. Script for the last 6 days (Gujrat).**
A. `gujrat_sentinel1_last6days.js` (parameter `DAYS_BACK = 6`). Warned that Sentinel-1 revisits every ~6-12 days so it may find 0-4 scenes; use 12 days if empty.

**Q11. MODIS MOD13Q1 for the last 16 days.**
A. `gujrat_modis_mod13q1_last16days.js`: NDVI/EVI/reflectance scaled by 0.0001, angles by 0.01, falls back to the latest composite because MOD13Q1 is published with delay. Same `ee.Image` wrapping error occurred and was fixed.

### B. Model strategy and the drought module

**Q12. I want an already-trained LLM for flood, heatwave and drought detection worldwide, then fine-tune it on Pakistan.**
A. No single pretrained model covers all three, and an LLM is the wrong tool (data are images/time series). Geospatial foundation models exist (Prithvi-EO-2.0 including a flood version fine-tuned on Sen1Floods11, TerraMind, Clay, TorchGeo weights), and weather models (Aurora, Prithvi WxC) for forecasting. Heatwave and drought are rule/index based (percentile temperature thresholds; SPI/SPEI/PDSI/NDVI anomalies). Flood fine-tuning needs image patches (e.g. 224x224 GeoTIFFs plus masks), not CSV rows. (Model availability was not verified at the time.)

**Q13. I am responsible for drought; train a deep-learning model on GEE data to predict drought 4-5 days ahead (NASA data also allowed). Where do I start without retracting anything from the proposal timeline?**
A. Start with data and target definition, not the model. Use 20+ years of daily data (2000-2026), a precise daily drought index, baselines first (persistence, climatology, XGBoost), then a GRU/LSTM. Persistence is very strong for slow drought, so report skill against it. Splits by time, plus held-out locations. Sensible inputs: ERA5-Land soil moisture/temperature/dewpoint/PET, CHIRPS or IMERG rainfall, MODIS LST/NDVI. Timeline impact: the Gantt chart already has model training from early November. Flagged exclusion 1.7(e) to be settled with the supervisor.

**Q14. How long will training from scratch take on Colab? I will not tell Dr. Ahsan.**
A. Training is small: about 5-20 minutes per run on a T4 for this data size; the real time is data export, cleaning, baselines, evaluation (about 2-3 weeks total, fits the Gantt chart). Advised **telling Dr. Ahsan**: the proposal says no training from scratch, he and examiners will compare, and concealment is the bigger risk. Suggested a two-line clarification message. He later approved.

**Q15. Dr. Ahsan approved from scratch. Write the target definition.**
A. Wrote the **Daily Drought Index (DDI)** (Part 3): three standardised components (soil moisture 0.5, SPI-30 rainfall deficit 0.3, evaporative demand 0.2), 3-day trailing mean, four tiers from McKee-style thresholds (0.5 / 1.0 / 1.5), climatology fitted on 2000-2020 only, arid-season rule for SPI, validation against PDSI (TerraClimate) and documented dry periods, time-based splits, metrics, and limitations (meteorological drought only, persistence is strong, ERA5-Land latency about 5 days).

**Q16. Give me the script to get the datasets.**
A. `pakistan_drought_daily_export.js`: 23 cities, 2000 to today, ERA5-Land + CHIRPS + MODIS LST + MODIS NDVI/EVI + SRTM, 5 km buffer mean, 14 yearly-pair tasks to folder `GEE_Pakistan_Drought`. NDVI uses only composites already finished (no future leakage).

**Q17. Is the output image or text? In production, does the model take image or text input?**
A. CSV text of numbers (Earth Engine already turned imagery into per-location values). Production input is a table of the last 60 days of daily values per location; output is five DDI forecast values mapped to tiers; only the final SMS is text. Flow: scheduled n8n job, Earth Engine pulls latest values, 60-day table, model API (Flask), tier lookup, alert engine, database/dashboard. ERA5-Land/CHIRPS lag a few days, so the forecast starts from the latest available day.

**Q18. It gives me data for odd years and then 2025 and 2026.**
A. That is correct: with `CHUNK_YEARS = 2` each task covers two full years (names show the second year). 14 tasks including `2026_2026`. Use **Run all**. A two-year file should have about 16,800 rows.

**Q19. (Screenshot of the task list.) Is this correct?**
A. Yes. Tasks `Drought_Daily_2000_2001` ... `2024_2025`, `2026_2026`.

**Q20. All files downloaded.**
A. Built a Colab notebook that stacks the CSVs, builds the DDI and tiers, runs baselines (initially `drought_dataset_and_baselines`).

**Q21. (Zip of the 14 real files attached.) Check it.**
A. Ran the notebook on the real data here. Data was clean: 225,170 rows, 23 cities, no duplicates or missing days; LST about 25% missing; NDVI and CHIRPS under 1% missing. **Found a flaw in my own target:** with plain z-scores, soil moisture in Sindh and south Punjab almost never goes below -1 SD (near the physical floor), so Warning/Severe almost never fired there, and the 2022 floods created z up to +15. **Fix:** `STANDARDISE = 'percentile'` (rank each value against the same point's 2000-2020 values for the same season, convert to a normal score). Warning+Severe then fires in every city (about 4-14% of days). Gradient boosting beat persistence at all horizons.

**Q22. Tell me in very short sentences what to do (credit limits).**
A. Check numbers match, tell Dr. Ahsan about the percentile change, wait for OK, then GRU and PDSI export.

**Q23. What does "Google Builders Hub" give me for the FYP?**
A. A free dashboard in the Google Developer Program (projects across Cloud/Firebase/AI Studio, learning paths, Cloud credits inside some Codelabs, badges, communities). Not a data or model source. Possibly useful for hosting the final API, not for training.

**Q24. Where did we leave off and what is next, in detail?**
A. Done: target definition, data, notebook v2, supervisor approval, percentile fix. Not done at that point: supervisor confirmation of the percentile change, PDSI validation, neural network. Steps: message supervisor, save baseline numbers, PDSI validation, GRU notebook, package for the alert system.

**Q25. Does step 1 mean the drought model will not work in Sindh and south Punjab?**
A. No. It is about how the **target** was built, not the model. The z-score target made the labels unfair in arid provinces. The percentile version asks "how dry compared with the same place and season?" It is still meteorological drought, not agricultural (canal irrigation not modelled), and the supervisor must know the target definition changed.

**Q26. Can we change strategy to fine-tuning instead of from scratch? Also the model must train seamlessly for all locations.**
A. No pretrained drought model exists; realistic options are fine-tuning a pretrained time-series foundation model (e.g. Chronos, TimesFM, Moirai, availability to be checked) on the DDI series. Suggested doing **both**: GRU from scratch as main and a fine-tuned model as comparison. For "all locations": train **one global model** with location inputs (lat, lon, elevation), hold out some locations, add new places by supplying their 60-day table, no retraining.

**Q27. No, we do from scratch. If data is small we need more data (like NDMA shows). What is next? (Supervisor informed.)**
A. More data comes from more **locations** (biggest lever) and, if wanted, more years. NDMA/PMD drought advisories are mostly qualitative, so use them to **validate**, not as labels. Wrote the v2 export (about 400 points).

**Q28. 2000-2026 is enough. Dr. Ahsan wants accurate, well-trained output with no conflict. What after Run all?**
A. Changed the export to start at 2000 (27 tasks). After exports: update the notebook for the new files, validate the target (PDSI and documented events), one global model, time-based splits, beat baselines, check alerts not only error, several seeds, fixed thresholds, then package.

**Q29. I already ran the notebook without error. What to do?**
A. Prepared notebook **v3** for the 403-point files (`DroughtV2_*.csv`, `point_id`, no LST/NDVI, faster SPI, hold-out about 10% of points) and tested it on synthetic data.

**Q30. Error: "Request had invalid authentication credentials" at line 35.**
A. Earth Engine login/session problem, not a code bug. Reload, check the signed-in account, sign out/in, incognito, ensure a registered Cloud project is selected.

**Q31. (Screenshot.) No "Total points" and no 27 tasks shown.**
A. The editor still held the **old 23-city script**. Select all, paste the new script, Run, Clear the old tasks.

**Q32. Generate a whole new script.**
A. `pakistan_drought_v2_FULL.js` (the current export): 23 cities + stratified random points (Punjab 130, Sind 90, Balochistan 100, KPK 60), province lookup by partial name with fallback box, folder `GEE_Pakistan_Drought_v2`, files `DroughtV2_YYYY_YYYY`.

**Q33. Notebook runs. How do I verify the results, what is next? The zip is 469 MB.**
A. Wrote a small health-check cell (`cells/health_check_cell.py`) that prints size, missing values, ranges, tier shares, per-point alert share, yearly mean DDI, baseline skill, and saves two tiny files so the big zip is not needed.

**Q34. NameError: OUT_DIR is not defined.**
A. Session restart. Define `OUT_DIR` and mount Drive at the top of the cell.

**Q35. (Health-check output.)**
A. Passed: 403 points, 3,945,370 rows exactly, missing values only in `spi30` (12.6%), DDI -3.18 to +3.11, Warning+Severe 7.1% train / 7.9% val / 4.6% test, every point between 2.9% and 19.1%. Yearly means matched known dry and wet periods. Gradient boosting skill vs persistence 0.444 (+1d) to 0.136 (+5d) on seen locations.

**Q36. How do I verify dry/wet years from NDMA or PMD? (Then: "you verify yourself.")**
A. Checked against PMD and ReliefWeb. Match: 2000-2002 drought (worst in 50 years), Aug 2011 Sindh floods (+271%), 2020 (4th wettest since 1961, Sindh +105%), 2022 monsoon (Sindh +426%, Balochistan +450%), 2023 (Sindh +50%, Punjab +30%, KP -11%). After Turab pasted a province-by-year table: Sindh and Balochistan matched in each event year, drift to 2018 drought peak matched (2018 monsoon: Sindh -69.5%, Balochistan -45%). Weak: 2021 Sindh (explained by a very wet September 2021, +234.9%), Punjab 2024-25, and 2019 not visible annually.

**Q37. (Turab pasted text from another AI tool claiming confirmations.)**
A. Checked its numbers: 2018 deficits and 2024 monsoon figures (national +51%, Balochistan +111%, Sindh +108%) confirmed; "Sindh Jul-Sep 2021 -50.8%" was **wrong** (Sept 2021 Sindh +234.9%); some other numbers unverified; its links were redirects. Advice: do not cite it, cite PMD/ReliefWeb directly.

**Q38. Is everything good to go to click Run all on the GRU notebook?**
A. Yes, with a pre-flight list: T4 GPU runtime, `device: cuda`, 403 points, 41 hold-out locations, about 2.7M training samples, val MSE should approach or beat about 0.085 (gradient boosting level) and persistence about 0.099. Honest note: the PyTorch part had not been executed by Claude, only the data preparation was tested on synthetic data.

**Q39. (GRU results pasted.) What next?**
A. GRU ensemble beat gradient boosting in 15 of 15 split/horizon cells. Caveats: +1/+2 day skill is partly built in by the 3-day smoothing; test years wet in Sindh/Balochistan (few drought events); hold-out points are interleaved with training points. Suggested backing up the model, showing the supervisor, running extra checks, then packaging. Saved a results summary to the Claude Project.

**Q40. NameError: `meta` not defined.**
A. Colab session reset. Re-run the first three code cells (skip training), reload `gru_drought_v3.pt` with a short cell that recomputes predictions, then run the extra checks.

**Q41. (Extra-checks output.)**
A. Skill is stable by year and province and the confidence intervals are tight. **Two weaknesses:** (1) Warning+Severe recall at +5 days is Punjab 0.567, KPK 0.595, Balochistan 0.151 (279 alert days), Sindh 0.000 (26 alert days); (2) onset detection: of 966 new Warning/Severe episodes, flagged 1 day ahead 59.6%, 2 days 20.8%, 3 days 4.1%, 4 days 2.9%, 5 days 1.9%. The model tracks conditions already in progress but cannot foresee a new dry spell 3-5 days ahead because it only sees past observations. Recommended honest framing in the report. Suggested next: validation-year province check, threshold calibration on validation data, a forecast-rainfall input experiment, then packaging.

**Q42 (current). I want fine-tuning instead of from scratch. Prepare a document with every question and answer of this project. I will shift to another account with Claude Pro and Claude Code in VS Code.**
A. This document, plus `CLAUDE.md`, plus all scripts and notebooks in one folder. Fine-tuning plan in Part 6.

---

## Part 3. Fixed settings and definitions

**DDI (higher = drier).** Per location and day:
`DDI = 0.5*(-SM_score) + 0.3*(-SPI30) + 0.2*(PET_score)`, then a 3-day trailing mean.
- `SM_score` and `PET_score`: **percentile normal score** of root-zone soil moisture (ERA5-Land layers 0-100 cm, depth-weighted 7/21/72 cm) and potential evaporation, ranked against the same point's 2000-2020 values within +-7 days of the same day of year.
- `SPI30`: 30-day CHIRPS rainfall total fitted to a gamma distribution with a zero-rain term (Thom closed-form estimate), per point and day-of-year with a +-15 day window, fitted on 2000-2020. If normal 30-day rainfall is under 1 mm, SPI is not used and the other weights are re-balanced.
- Soil moisture is mandatory; DDI is missing if it is missing.
- **Tiers:** No-Risk < 0.5, Watch 0.5 to < 1.0, Warning 1.0 to < 1.5, Severe >= 1.5. Fixed before training; do not tune on test.

**Splits.** Train 2000-2020, validation 2021-2022, test 2023-2025. **41 hold-out locations** (Larkana, Turbat, Bahawalnagar plus every 10th random point per province) excluded from training and used as `test_unseen`; `test_seen` is the other locations.

**GRU settings (fixed).** Window L=60 days; 15 input variables: ddi, sm_z, pet_z, spi30, sm_root, sm_l1, sm_l4, t2m, dew, pet, rain_era5 (log1p), rain_chirps (log1p), spi_missing, doy_sin, doy_cos; static inputs lat, lon, elevation. Normalisation from training years and training locations only. 2-layer GRU, hidden 128, dropout 0.1, head MLP (64). **Output = today's DDI + learned change** for +1..+5 days. AdamW, lr 2e-3, batch 1024, 500 steps per epoch, max 30 epochs, early stopping patience 5 on validation MSE, ReduceLROnPlateau. Loss weight 2.0 on days with target DDI >= 1.0. Seeds 0, 1, 2; ensemble = mean.

**Data.** `ECMWF/ERA5_LAND/DAILY_AGGR`, `UCSB-CHG/CHIRPS/DAILY`, `USGS/SRTMGL1_003`; 5 km buffer mean per point at scale 5566 m. Columns: `date, point_id, kind, province, lat, lon, elev_m, sm_l1..sm_l4, sm_root_0_100, t2m_c, dewpoint_c, pet_mm, precip_era5_mm, precip_chirps_mm`. `-9999` and empty cells both mean missing. Cities keep their names as `point_id`; random points are `P###`. Provinces: Punjab 130, Sind 90, Balochistan 100, KPK 60 random points, plus 23 cities.

**Drive layout.** `MyDrive/GEE_Pakistan_Drought_v2/` holds the 27 `DroughtV2_YYYY_YYYY.csv` files; `.../processed/` holds `drought_daily_ddi_v3.csv` (+ parquet), `baseline_results_v3.csv`, `gru_results_v3.csv`, `gru_drought_v3.pt`, `health_report.txt`, `per_point_summary.csv`.

**The 23 cities (landscape variety).** Gujrat, Sialkot, Sargodha, Islamabad, Lahore, Faisalabad, Multan, Bahawalpur, Bahawalnagar, RahimYarKhan, DGKhan, Jacobabad, Sukkur, Larkana, Dadu, Nawabshah, Hyderabad, Karachi, Peshawar, DIKhan, Quetta, Dalbandin, Turbat (coordinates are in `gee/pakistan_drought_v2_FULL.js`).

---

## Part 4. Results (from-scratch GRU, ensemble of 3 seeds)

**Test 2023-25, seen locations**

| | +1d | +2d | +3d | +4d | +5d |
|---|---|---|---|---|---|
| RMSE climatology | 0.814 | 0.814 | 0.814 | 0.813 | 0.813 |
| RMSE persistence | 0.115 | 0.204 | 0.272 | 0.317 | 0.352 |
| RMSE gradient boosting | 0.086 | 0.163 | 0.244 | 0.293 | 0.327 |
| RMSE GRU | 0.066 | 0.140 | 0.220 | 0.271 | 0.308 |
| Skill vs persistence, gradient boosting | 0.444 | 0.358 | 0.193 | 0.147 | 0.136 |
| Skill vs persistence, GRU | 0.664 | 0.532 | 0.346 | 0.267 | 0.231 |
| Warning+Severe recall, gradient boosting | 0.920 | 0.808 | 0.654 | 0.548 | 0.465 |
| Warning+Severe recall, GRU | 0.943 | 0.856 | 0.743 | 0.644 | 0.565 |
| False-alarm ratio, gradient boosting | 0.059 | 0.106 | 0.149 | 0.180 | 0.208 |
| False-alarm ratio, GRU | 0.060 | 0.114 | 0.164 | 0.196 | 0.222 |

**Hold-out locations:** GRU RMSE 0.067, 0.141, 0.223, 0.276, 0.313; skill 0.675, 0.544, 0.359, 0.281, 0.245. **Validation:** GRU RMSE 0.070, 0.148, 0.237, 0.300, 0.349.

**Robustness.** GRU beats gradient boosting in 15 of 15 split/horizon cells. Seed std of RMSE 0.001-0.003. 95% CI of skill (resampling locations): seen +5d [0.221, 0.241], unseen +5d [0.215, 0.269]. Skill by year at +5d: 0.235 / 0.228 / 0.230 (2023 / 24 / 25). Skill by province at +5d: Punjab 0.217, Sind 0.293, Balochistan 0.257, KPK 0.158.

**Weaknesses.** Recall at +5d by province: Punjab 0.567, KPK 0.595, Balochistan 0.151, Sind 0.000 (26 alert days). Onset detection (966 onsets, seen): 59.6% flagged 1 day ahead, 20.8% at 2, 4.1% at 3, 2.9% at 4, 1.9% at 5. Hold-out onsets (126): 52.4%, 18.3%, 4.8%, 2.4%, 2.4%.

**Target validation vs PMD/ReliefWeb.** See Q36-Q37. Weak spots: 2019 (not visible in annual means), Punjab 2024-25, Sindh 2021.

---

## Part 5. Open issues and caveats

1. **Onset prediction at 3-5 days is near zero.** Inputs contain only past observations; no weather forecasts. Needs forecast rainfall as an input to improve.
2. **Alert recall is poor in Sindh and Balochistan** in the test years (few events, wet years), possibly also smoothing of weak alerts below threshold. Check the validation years 2021-22 (drier) by changing `parts('test_seen')` to `parts('val')` in the extra-checks cell.
3. **+1 and +2 day skill is partly built in** by the 3-day trailing mean in the DDI.
4. **Hold-out locations are not far from training locations** (random points inside the same provinces). A leave-one-province-out test would be stronger evidence of generalisation.
5. **Test years are wet** (2023-25), so alert metrics rest on few drought events.
6. **Meteorological drought only.** ERA5-Land has no irrigation; canal-irrigated Punjab and Sindh can show "dry" index values while crops are fine.
7. **PDSI check promised in the proposal is not done** (TerraClimate `IDAHO_EPSCOR/TERRACLIMATE` band `pdsi`, monthly correlation with monthly mean DDI per city). PMD event checks were done instead.
8. **ERA5-Land and CHIRPS arrive with delay** (days), so a live system forecasts from the latest available day.
9. **Model not yet packaged** for the Flask/n8n/SMS pipeline.
10. **Colab sessions reset** after idle time; nothing is kept in memory. Save outputs to Drive.
11. **Proposal wording** (exclusion 1.7(e) on training from scratch) vs the approved from-scratch plan vs the new fine-tuning idea: keep the supervisor informed of every method change.

---

## Part 6. Next steps, including the fine-tuning pivot

Turab wants fine-tuning instead of training from scratch. Honest assessment from this project's results:

- The from-scratch GRU already works and beats the baselines. Dropping it would throw away a finished, validated result. Recommended: **keep it as the reference model** and add fine-tuning as the new main method or as a comparison. That also gives the report a stronger comparison table at no extra cost.
- The supervisor approved from scratch. **Tell Dr. Ahsan before switching** and say what is added or replaced. (The original proposal exclusion 1.7(e) actually favours pretrained methods, so a fine-tuning story fits the written proposal.)
- A fine-tuned model is not automatically more accurate. The main limit found here is information (no future rainfall), not model size.

**Fine-tuning options (verify current availability and licences before committing):**
1. **Fine-tune a pretrained time-series foundation model** (Chronos / Chronos-Bolt, TimesFM, Moirai, Lag-Llama or similar) on the DDI series of the 362 training locations, with covariates if the model supports them. Evaluate with exactly the same splits, hold-out locations and metrics as the GRU (`notebooks/drought_gru_model_v3.ipynb` section 4).
2. **Pretrain globally, then fine-tune on Pakistan (what Turab originally described).** Build the same ERA5-Land/CHIRPS dataset for many places worldwide (a few thousand points across climate zones), pretrain the same GRU on it, then fine-tune on the Pakistan locations. This is genuine fine-tuning of a model the team controls, and its benefit can be measured cleanly (Pakistan-only vs pretrained-then-fine-tuned). It needs a larger Earth Engine export and a global drought-index definition.
3. **Fine-tune a pretrained weather model** (Aurora, Prithvi WxC) for forecast inputs. Heavy; only worthwhile if forecast rainfall is the goal (see issue 1).

**Suggested order:**
1. Message Dr. Ahsan about the method change.
2. Run the validation-year province check and, if needed, threshold calibration on validation data (never on test).
3. Pick option 1 or 2 for fine-tuning; keep the exact evaluation protocol so numbers are comparable.
4. Run the PDSI validation (issue 7).
5. Package the best model as a service (JSON in: 60-day table per location; JSON out: five DDI values and tiers).
6. Write the report with the limitations in Part 5.

---

## Part 7. What is verified and what is not

- **Run and checked on real data:** data quality of the 14 city files (v2 notebook), the percentile-standardisation behaviour, and the v3 health check (the user pasted the output). The user ran the GRU notebook in Colab and pasted its results.
- **Tested by Claude only on synthetic data:** v3 data-preparation code, the health-check cell, the extra-checks cell. The PyTorch training code was never executed by Claude (no PyTorch in its environment); it ran successfully in the user's Colab.
- **Earth Engine scripts** were never executed by Claude; each was confirmed by the user's runs.
- **Historical rainfall facts** come from PMD (`cdpc.pmd.gov.pk` climate and monsoon reports) and ReliefWeb pages fetched during the session; events not listed in Q36-Q37 are unverified. Some drought history (e.g. 2014-15 Tharparkar, 2019) was not sourced.
- **Foundation-model names and availability** in Parts 2 and 6 come from general knowledge and were not checked online.
- Any statement that came from a different AI tool and was pasted into the chat has been marked as such and should not be cited.
