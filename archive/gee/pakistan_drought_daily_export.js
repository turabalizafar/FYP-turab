// =====================================================================
// DROUGHT DATASET: daily history for 23 Pakistani cities (2000 -> today)
// Sources : ERA5-Land daily (ECMWF/ERA5_LAND/DAILY_AGGR)
//           CHIRPS daily rainfall (UCSB-CHG/CHIRPS/DAILY)
//           MODIS Terra LST daily (MODIS/061/MOD11A1)
//           MODIS Terra NDVI/EVI 16-day (MODIS/061/MOD13Q1)
//           SRTM elevation
// Output  : one CSV per CHUNK_YEARS years, in Google Drive (Tasks tab)
// Paste into https://code.earthengine.google.com and click Run
// =====================================================================

// ---------------- 1. SETTINGS ----------------
var START_YEAR  = 2000;
var END_YEAR    = 2026;      // last year to include (data stops at latest available day)
var CHUNK_YEARS = 2;         // years per export task; use 1 if a task times out
var BUFFER_M    = 5000;      // mean over a 5 km circle around each city centre
var NODATA      = -9999;     // used when a whole source has no image for that day
var DRIVE_FOLDER = 'GEE_Pakistan_Drought';

// ---------------- 2. CITIES: [name, lat, lon, region] ----------------
var CITIES = [
  ['Gujrat', 32.57, 74.08, 'Punjab-North'],
  ['Sialkot', 32.49, 74.53, 'Punjab-North'],
  ['Sargodha', 32.08, 72.67, 'Punjab-North'],
  ['Islamabad', 33.68, 73.05, 'Punjab-North'],
  ['Lahore', 31.55, 74.34, 'Punjab-North'],
  ['Faisalabad', 31.42, 73.08, 'Punjab-North'],
  ['Multan', 30.20, 71.47, 'Punjab-South'],
  ['Bahawalpur', 29.40, 71.68, 'Punjab-South'],
  ['Bahawalnagar', 29.99, 73.25, 'Punjab-South'],
  ['RahimYarKhan', 28.42, 70.30, 'Punjab-South'],
  ['DGKhan', 30.05, 70.64, 'Punjab-South'],
  ['Jacobabad', 28.28, 68.44, 'Sindh'],
  ['Sukkur', 27.70, 68.86, 'Sindh'],
  ['Larkana', 27.56, 68.21, 'Sindh'],
  ['Dadu', 26.73, 67.78, 'Sindh'],
  ['Nawabshah', 26.25, 68.41, 'Sindh'],
  ['Hyderabad', 25.39, 68.37, 'Sindh'],
  ['Karachi', 24.86, 67.01, 'Coastal'],
  ['Peshawar', 34.01, 71.58, 'KPK'],
  ['DIKhan', 31.83, 70.90, 'KPK'],
  ['Quetta', 30.18, 66.99, 'Balochistan'],
  ['Dalbandin', 28.89, 64.41, 'Balochistan'],
  ['Turbat', 26.00, 63.05, 'Balochistan']
];

var cityFC = ee.FeatureCollection(CITIES.map(function (c) {
  return ee.Feature(ee.Geometry.Point([c[2], c[1]]).buffer(BUFFER_M),
                    {city: c[0], lat: c[1], lon: c[2], region: c[3]});
}));
Map.centerObject(cityFC, 5);
Map.addLayer(cityFC, {color: 'red'}, 'Cities (5 km buffers)');
print('Number of cities:', cityFC.size());

// ---------------- 3. DATASETS ----------------
var era5    = ee.ImageCollection('ECMWF/ERA5_LAND/DAILY_AGGR');
var chirps  = ee.ImageCollection('UCSB-CHG/CHIRPS/DAILY');
var lstAll  = ee.ImageCollection('MODIS/061/MOD11A1');
var ndviAll = ee.ImageCollection('MODIS/061/MOD13Q1');
var srtm    = ee.Image('USGS/SRTMGL1_003').select('elevation').rename('elev_m');

// If a source has no image for the day, return NODATA-filled bands instead of failing.
function pick(col, fn, names) {
  col = ee.ImageCollection(col);
  return ee.Image(ee.Algorithms.If(
    col.size().gt(0),
    fn(col.mosaic()),
    ee.Image.constant(ee.List.repeat(NODATA, names.length)).rename(names)
  ));
}

// ---------------- 4. BUILD ONE DAILY IMAGE ----------------
function buildDaily(img) {
  img = ee.Image(img);
  var d  = ee.Date(img.get('system:time_start'));
  var d1 = d.advance(1, 'day');

  // ERA5-Land (daily aggregated)
  var sm = img.select([
    'volumetric_soil_water_layer_1', 'volumetric_soil_water_layer_2',
    'volumetric_soil_water_layer_3', 'volumetric_soil_water_layer_4'
  ]).rename(['sm_l1', 'sm_l2', 'sm_l3', 'sm_l4']);
  // depth-weighted 0-100 cm root-zone soil moisture (layers 7 / 21 / 72 cm thick)
  var smRoot = sm.select('sm_l1').multiply(7)
    .add(sm.select('sm_l2').multiply(21))
    .add(sm.select('sm_l3').multiply(72))
    .divide(100).rename('sm_root_0_100');
  var t2m  = img.select('temperature_2m').subtract(273.15).rename('t2m_c');
  var dew  = img.select('dewpoint_temperature_2m').subtract(273.15).rename('dewpoint_c');
  // ERA5 reports evaporation as negative metres; flip sign -> positive mm of demand
  var pet  = img.select('potential_evaporation_sum').multiply(-1000).rename('pet_mm');
  var pEra = img.select('total_precipitation_sum').multiply(1000).rename('precip_era5_mm');

  // CHIRPS rainfall (mm/day)
  var pChirps = pick(chirps.filterDate(d, d1), function (i) {
    return i.select('precipitation').rename('precip_chirps_mm');
  }, ['precip_chirps_mm']);

  // MODIS land surface temperature (deg C)
  var lst = pick(lstAll.filterDate(d, d1), function (i) {
    return i.select(['LST_Day_1km', 'LST_Night_1km']).multiply(0.02).subtract(273.15)
      .rename(['lst_day_c', 'lst_night_c']);
  }, ['lst_day_c', 'lst_night_c']);

  // MODIS NDVI/EVI: use ONLY the latest composite that has already finished
  // (composite starts <= day-16), so no future data leaks into a given day.
  var veg = pick(ndviAll.filterDate(d.advance(-31, 'day'), d.advance(-15, 'day')), function (i) {
    return i.select(['NDVI', 'EVI']).multiply(0.0001).rename(['ndvi', 'evi']);
  }, ['ndvi', 'evi']);

  var out = ee.Image.cat([sm, smRoot, t2m, dew, pet, pEra, pChirps, lst, veg, srtm]);
  return ee.Image(out.set('date', d.format('YYYY-MM-dd')));
}

function rowsForImage(img) {
  var daily = ee.Image(buildDaily(img));
  var date  = daily.get('date');
  return ee.FeatureCollection(daily.reduceRegions({
    collection: cityFC,
    reducer: ee.Reducer.mean(),
    scale: 1000
  })).map(function (f) {
    return ee.Feature(f).set('date', date);
  });
}

// ---------------- 5. QUICK TEST (no export, just prints) ----------------
var testImg = era5.filterDate('2025-07-15', '2025-07-16').first();
print('Test rows for 2025-07-15 (first 5):', rowsForImage(testImg).limit(5));

// ---------------- 6. EXPORT TASKS ----------------
var SELECTORS = ['date', 'city', 'region', 'lat', 'lon', 'elev_m',
  'sm_l1', 'sm_l2', 'sm_l3', 'sm_l4', 'sm_root_0_100',
  't2m_c', 'dewpoint_c', 'pet_mm', 'precip_era5_mm', 'precip_chirps_mm',
  'lst_day_c', 'lst_night_c', 'ndvi', 'evi'];

function exportChunk(startYear, endYear) {           // endYear is exclusive
  var col = era5.filterDate(ee.Date.fromYMD(startYear, 1, 1), ee.Date.fromYMD(endYear, 1, 1));
  var rows = ee.FeatureCollection(ee.ImageCollection(col).map(rowsForImage)).flatten();
  var name = 'Drought_Daily_' + startYear + '_' + (endYear - 1);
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

// After Run: open the "Tasks" tab (top right) and start every task listed
// (Drought_Daily_2000_2001 ... Drought_Daily_2026_2026). If the tab has a
// "Run all" button, use it. Files appear in Drive folder GEE_Pakistan_Drought.
