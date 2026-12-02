// =====================================================================
// RECENT DATA for the drought detection tool: the same ~403 locations, last ~14 months -> latest day
// Points  : EXACTLY the same points as pakistan_drought_v2_FULL.js (same cities, same seed,
//           same 5 km circle), so point_id matches the DDI dataset.
// Sources : ERA5-Land daily (same variables as the drought dataset + daily max/min air temperature)
//           and CHIRPS daily rainfall. Same calculations as pakistan_drought_v2_FULL.js.
//           ERA5-Land is about 1-2 weeks behind today; CHIRPS is about 6-8 weeks behind.
//           Days without CHIRPS get -9999 (the notebook handles this).
// Output  : 1 CSV in Drive folder GEE_Pakistan_Recent, named DroughtRecent_<today's date>.
// HOW TO USE: run this whenever you want a new drought status (for example once a week).
//             Open a NEW script in the Code Editor, paste this, click Run, check the Console,
//             then open the Tasks tab and run the 1 task. Then run drought_detect_today_v1.ipynb.
// =====================================================================

// ---------------- 1. SETTINGS ----------------
var DAYS_BACK   = 430;        // 365 days of history for the model + 30 days for SPI-30 + spare days
var BUFFER_M    = 5000;       // same 5 km circle as the drought dataset
var SCALE       = 5566;       // same as the drought dataset
var SEED        = 42;         // same seed as the drought dataset -> same random points
var NODATA      = -9999;
var DRIVE_FOLDER = 'GEE_Pakistan_Recent';
var TODAY = new Date().toISOString().slice(0, 10);                       // e.g. 2026-11-18
var START = ee.Date(TODAY).advance(-DAYS_BACK, 'day');

// ---------------- 2. THE SAME 403 POINTS (copied unchanged from pakistan_drought_v2_FULL.js) ----------------
// [label, text to look for in the province name, random points, fallback box [W,S,E,N]]
var ALLOC = [
  ['Punjab',      'Punjab',      130, [69.5, 28.0, 75.5, 33.0]],
  ['Sind',        'Sind',         90, [66.5, 23.5, 71.2, 28.6]],
  ['Balochistan', 'Baluch',      100, [60.8, 24.8, 70.3, 32.2]],
  ['KPK',         'Frontier',     60, [69.5, 31.3, 73.0, 35.7]]
];

// ---------------- 2. THE 23 CITIES ----------------
var CITIES = [
  ['Gujrat', 32.57, 74.08], ['Sialkot', 32.49, 74.53], ['Sargodha', 32.08, 72.67],
  ['Islamabad', 33.68, 73.05], ['Lahore', 31.55, 74.34], ['Faisalabad', 31.42, 73.08],
  ['Multan', 30.20, 71.47], ['Bahawalpur', 29.40, 71.68], ['Bahawalnagar', 29.99, 73.25],
  ['RahimYarKhan', 28.42, 70.30], ['DGKhan', 30.05, 70.64], ['Jacobabad', 28.28, 68.44],
  ['Sukkur', 27.70, 68.86], ['Larkana', 27.56, 68.21], ['Dadu', 26.73, 67.78],
  ['Nawabshah', 26.25, 68.41], ['Hyderabad', 25.39, 68.37], ['Karachi', 24.86, 67.01],
  ['Peshawar', 34.01, 71.58], ['DIKhan', 31.83, 70.90], ['Quetta', 30.18, 66.99],
  ['Dalbandin', 28.89, 64.41], ['Turbat', 26.00, 63.05]
];
var cityPts = ee.FeatureCollection(CITIES.map(function (c) {
  return ee.Feature(ee.Geometry.Point([c[2], c[1]]),
                    {name: c[0], kind: 'city', province: 'city'});
}));

// ---------------- 3. STRATIFIED RANDOM POINTS ----------------
var prov = ee.FeatureCollection('FAO/GAUL/2015/level1')
  .filter(ee.Filter.eq('ADM0_NAME', 'Pakistan'));
var pakistan = prov.geometry();

var provParts = ALLOC.map(function (a) {
  var match = prov.filter(ee.Filter.stringContains('ADM1_NAME', a[1]));
  var fallback = ee.Geometry.Rectangle(a[3]).intersection(pakistan, 1000);
  var geom = ee.Geometry(ee.Algorithms.If(match.size().gt(0), match.geometry(), fallback));
  return ee.FeatureCollection.randomPoints({region: geom, points: a[2], seed: SEED})
    .map(function (f) { return f.set({name: 'rand', kind: 'random', province: a[0]}); });
});
var randPts = ee.FeatureCollection(provParts).flatten();

var allPts = ee.FeatureCollection(cityPts.merge(randPts));
var n = allPts.size();
print('Total points (expect about 403):', n);

// give each point an id, lat, lon and a 5 km buffer
var ptList = allPts.toList(n);
var pointFC = ee.FeatureCollection(ee.List.sequence(0, n.subtract(1)).map(function (i) {
  var f = ee.Feature(ptList.get(i));
  var c = f.geometry().coordinates();
  var id = ee.Number(i).int();
  var label = ee.String(ee.Algorithms.If(ee.String(f.get('kind')).equals('city'),
                f.get('name'), ee.String('P').cat(id.format('%03d'))));
  return ee.Feature(f.geometry().buffer(BUFFER_M),
    {point_id: label, kind: f.get('kind'), province: f.get('province'),
     lon: c.get(0), lat: c.get(1)});
}));
Map.centerObject(pointFC, 5);
Map.addLayer(pointFC, {color: 'red'}, 'Points');

// ---------------- 3. DATASETS AND DAILY VALUES (same as pakistan_drought_v2_FULL.js) ----------------
var era5   = ee.ImageCollection('ECMWF/ERA5_LAND/DAILY_AGGR');
var chirps = ee.ImageCollection('UCSB-CHG/CHIRPS/DAILY');

function buildDaily(img) {
  img = ee.Image(img);
  var d  = ee.Date(img.get('system:time_start'));
  var sm = img.select(['volumetric_soil_water_layer_1', 'volumetric_soil_water_layer_2',
                       'volumetric_soil_water_layer_3', 'volumetric_soil_water_layer_4'])
              .rename(['sm_l1', 'sm_l2', 'sm_l3', 'sm_l4']);
  // depth-weighted 0-100 cm root-zone soil moisture (layers 7 / 21 / 72 cm thick)
  var smRoot = sm.select('sm_l1').multiply(7).add(sm.select('sm_l2').multiply(21))
                 .add(sm.select('sm_l3').multiply(72)).divide(100).rename('sm_root_0_100');
  var t2m  = img.select('temperature_2m').subtract(273.15).rename('t2m_c');
  var dew  = img.select('dewpoint_temperature_2m').subtract(273.15).rename('dewpoint_c');
  var pet  = img.select('potential_evaporation_sum').multiply(-1000).rename('pet_mm');
  var pEra = img.select('total_precipitation_sum').multiply(1000).rename('precip_era5_mm');

  var cdaily = chirps.filterDate(d, d.advance(1, 'day'));
  var pCh = ee.Image(ee.Algorithms.If(
    cdaily.size().gt(0),
    ee.Image(cdaily.first()).select('precipitation').rename('precip_chirps_mm'),
    ee.Image.constant(NODATA).rename('precip_chirps_mm')));

  var tmax = img.select('temperature_2m_max').subtract(273.15).rename('t2m_max_c');   // for the heat tier
  var tmin = img.select('temperature_2m_min').subtract(273.15).rename('t2m_min_c');
  var out = ee.Image.cat([sm, smRoot, t2m, dew, pet, pEra, pCh, tmax, tmin]);
  return ee.Image(out.set('date', d.format('YYYY-MM-dd')));
}

function rowsForImage(img) {
  var daily = ee.Image(buildDaily(img));
  var date = daily.get('date');
  return ee.FeatureCollection(daily.reduceRegions({
    collection: pointFC, reducer: ee.Reducer.mean(), scale: SCALE
  })).map(function (f) { return ee.Feature(f).set('date', date); });
}


// ---------------- 4. QUICK CHECKS (Console) ----------------
var col = era5.filterDate(START, ee.Date(TODAY).advance(1, 'day'));
print('Days requested from:', START.format('YYYY-MM-dd'));
print('ERA5-Land last day available:', ee.Date(col.aggregate_max('system:time_start')).format('YYYY-MM-dd'));
print('CHIRPS last day available:', ee.Date(chirps.filterDate(START, ee.Date(TODAY).advance(1, 'day'))
                                            .aggregate_max('system:time_start')).format('YYYY-MM-dd'));
print('Number of days to export:', col.size());
print('Test rows, last ERA5-Land day (first 3):', rowsForImage(col.sort('system:time_start', false).first()).limit(3));

// ---------------- 5. EXPORT (1 task) ----------------
var SELECTORS = ['date', 'point_id', 'kind', 'province', 'lat', 'lon',
  'sm_l1', 'sm_l2', 'sm_l3', 'sm_l4', 'sm_root_0_100',
  't2m_c', 'dewpoint_c', 'pet_mm', 'precip_era5_mm', 'precip_chirps_mm', 't2m_max_c', 't2m_min_c'];
var rows = ee.FeatureCollection(col.map(rowsForImage)).flatten();
var name = 'DroughtRecent_' + TODAY;
Export.table.toDrive({
  collection: rows, description: name.replace(/-/g, '_'), folder: DRIVE_FOLDER,
  fileNamePrefix: name, fileFormat: 'CSV', selectors: SELECTORS
});

// After Run: open the Tasks tab and run the 1 task "DroughtRecent_...".
// The file appears in Drive folder GEE_Pakistan_Recent. No laptop download needed.
