// =====================================================================
// DROUGHT DATASET v2 (FULL SCRIPT): ~400 locations over Pakistan, 2000 -> today
// Points  : 23 cities + ~380 stratified random points (Punjab, Sind, Balochistan, KPK)
// Sources : ERA5-Land daily, CHIRPS daily rainfall, SRTM elevation
// Output  : 27 CSV files (one per year) in Google Drive folder GEE_Pakistan_Drought_v2
// HOW TO USE: select ALL old code in the editor, delete it, paste this, click Run.
//             Then open the Tasks tab and click RUN ALL.
// =====================================================================

// ---------------- 1. SETTINGS ----------------
var START_YEAR  = 2000;
var END_YEAR    = 2026;
var CHUNK_YEARS = 1;          // 1 = 27 tasks (safest). Use 2 for 14 tasks if you prefer.
var BUFFER_M    = 5000;       // mean over a 5 km circle around each point
var SCALE       = 5566;       // between CHIRPS (5.5 km) and ERA5-Land (11 km) native size
var SEED        = 42;
var NODATA      = -9999;
var DRIVE_FOLDER = 'GEE_Pakistan_Drought_v2';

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
print('Pakistan ADM1 names in GAUL:', prov.aggregate_array('ADM1_NAME'));
var pakistan = prov.geometry();

var provParts = ALLOC.map(function (a) {
  var match = prov.filter(ee.Filter.stringContains('ADM1_NAME', a[1]));
  var fallback = ee.Geometry.Rectangle(a[3]).intersection(pakistan, 1000);
  var geom = ee.Geometry(ee.Algorithms.If(match.size().gt(0), match.geometry(), fallback));
  print('Province ' + a[0] + ': GAUL matches', match.size());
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

// ---------------- 4. DATASETS ----------------
var era5   = ee.ImageCollection('ECMWF/ERA5_LAND/DAILY_AGGR');
var chirps = ee.ImageCollection('UCSB-CHG/CHIRPS/DAILY');
var srtm   = ee.Image('USGS/SRTMGL1_003').select('elevation').rename('elev_m');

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

  var out = ee.Image.cat([sm, smRoot, t2m, dew, pet, pEra, pCh, srtm]);
  return ee.Image(out.set('date', d.format('YYYY-MM-dd')));
}

function rowsForImage(img) {
  var daily = ee.Image(buildDaily(img));
  var date = daily.get('date');
  return ee.FeatureCollection(daily.reduceRegions({
    collection: pointFC, reducer: ee.Reducer.mean(), scale: SCALE
  })).map(function (f) { return ee.Feature(f).set('date', date); });
}

// ---------------- 5. QUICK TEST (prints only, no export) ----------------
var testImg = era5.filterDate('2025-07-15', '2025-07-16').first();
print('Test rows (first 5):', rowsForImage(testImg).limit(5));

// ---------------- 6. EXPORT TASKS ----------------
var SELECTORS = ['date', 'point_id', 'kind', 'province', 'lat', 'lon', 'elev_m',
  'sm_l1', 'sm_l2', 'sm_l3', 'sm_l4', 'sm_root_0_100',
  't2m_c', 'dewpoint_c', 'pet_mm', 'precip_era5_mm', 'precip_chirps_mm'];

function exportChunk(y0, y1) {                    // y1 is exclusive
  var col = era5.filterDate(ee.Date.fromYMD(y0, 1, 1), ee.Date.fromYMD(y1, 1, 1));
  var rows = ee.FeatureCollection(ee.ImageCollection(col).map(rowsForImage)).flatten();
  var name = 'DroughtV2_' + y0 + '_' + (y1 - 1);
  Export.table.toDrive({
    collection: rows,
    description: name,
    folder: DRIVE_FOLDER,
    fileNamePrefix: name,
    fileFormat: 'CSV',
    selectors: SELECTORS
  });
}
for (var y = START_YEAR; y <= END_YEAR; y += CHUNK_YEARS) {
  exportChunk(y, Math.min(y + CHUNK_YEARS, END_YEAR + 1));
}

// After Run: open the Tasks tab (top right). If it still lists old "Drought_Daily_..."
// tasks, click CLEAR first. Then click RUN ALL for the 27 "DroughtV2_..." tasks.
// Files appear in Drive folder GEE_Pakistan_Drought_v2.
