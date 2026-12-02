// =====================================================================
// TEMPERATURE DATASET for the same ~403 drought locations, 2000 -> today
// Points  : EXACTLY the same points as pakistan_drought_v2_FULL.js (same cities, same seed,
//           same 5 km circle), so point_id matches the DDI dataset.
// Per day : 6 temperature values that cover the daily cycle
//   MODIS Terra MOD11A1 v061 (1 km)  land surface temperature  ~10:30 (day)  and ~22:30 (night)
//   MODIS Aqua  MYD11A1 v061 (1 km)  land surface temperature  ~13:30 (day)  and ~01:30 (night)
//   ERA5-Land daily                  air temperature at 2 m: daily maximum and daily minimum
//   (MODIS has only these 4 satellite passes a day; Aqua starts on 4 July 2002.)
//   Only good-quality MODIS pixels are used (cloudy / bad pixels are left out).
//   The real pass time of each MODIS value is saved too (*_time, local solar time in hours),
//   because the satellite pass times have shifted a little over the years.
// Output  : 27 daily CSV files (one per year) + 1 points-info CSV, in Drive folder GEE_Pakistan_LST
//   Daily columns: date, point_id,
//     terra_day_c, terra_night_c, aqua_day_c, aqua_night_c, t2m_max_c, t2m_min_c   (deg C)
//     *_frac  = share of the 5 km circle with a good-quality MODIS value (0 = none / cloudy)
//     *_time  = local solar time of the MODIS pass (hours)
//   Points-info columns: point_id, kind, province, lat, lon,
//     elev_m (mean height), elev_std_m (how hilly: high = mountains),
//     trees_frac, shrub_grass_frac, crop_frac, urban_frac, barren_frac (desert), water_snow_frac
//     (land cover shares from MODIS MCD12Q1, year 2020)
// Seasons, latitude, mountains and deserts are handled in the next step (notebook): each location
// is compared with ITS OWN normal for the SAME time of year (2000-2020), like the DDI.
// The Chronos-2 model is NOT retrained. This data is for a separate "temperature deviation" check.
// HOW TO USE: open a NEW script in the Code Editor, paste this, click Run.
//             Check the Console (section 6), then open the Tasks tab and run the 28 tasks.
// =====================================================================

// ---------------- 1. SETTINGS ----------------
var START_YEAR  = 2000;
var END_YEAR    = 2026;
var BUFFER_M    = 5000;       // same 5 km circle as the drought dataset
var SCALE       = 1000;       // MODIS LST native size (~1 km)
var SEED        = 42;         // same seed as the drought dataset -> same random points
var DRIVE_FOLDER = 'GEE_Pakistan_LST';

// [label, text to look for in the province name, random points, fallback box [W,S,E,N]]
// (copied unchanged from pakistan_drought_v2_FULL.js)
var ALLOC = [
  ['Punjab',      'Punjab',      130, [69.5, 28.0, 75.5, 33.0]],
  ['Sind',        'Sind',         90, [66.5, 23.5, 71.2, 28.6]],
  ['Balochistan', 'Baluch',      100, [60.8, 24.8, 70.3, 32.2]],
  ['KPK',         'Frontier',     60, [69.5, 31.3, 73.0, 35.7]]
];

// ---------------- 2. THE 23 CITIES (unchanged) ----------------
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

// ---------------- 3. STRATIFIED RANDOM POINTS (unchanged) ----------------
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

// ---------------- 4. DAILY TEMPERATURES ----------------
var era5  = ee.ImageCollection('ECMWF/ERA5_LAND/DAILY_AGGR');   // one image per day (the day list)
var terra = ee.ImageCollection('MODIS/061/MOD11A1');            // from 24 Feb 2000
var aqua  = ee.ImageCollection('MODIS/061/MYD11A1');            // from 4 Jul 2002

// MODIS quality band: bits 0-1 = 0 good / 1 other quality / 2-3 no value (cloud);
// bits 6-7 = expected LST error 0 (<=1 K) / 1 (<=2 K) / 2 (<=3 K) / 3 (>3 K).
// Keep: produced values with error <= 2 K.
function goodQuality(qc) {
  var mandatory = qc.bitwiseAnd(3);
  var err = qc.rightShift(6).bitwiseAnd(3);
  return mandatory.lte(1).and(err.lte(1));
}

// the 6 MODIS bands of one satellite on day d (empty values if there is no image that day)
function modisBands(col, d, sat) {
  var names = [sat + '_day_c', sat + '_night_c', sat + '_day_frac', sat + '_night_frac',
               sat + '_day_time', sat + '_night_time'];
  var c = col.filterDate(d, d.advance(1, 'day'));
  var empty = ee.Image.constant([0, 0, 0, 0, 0, 0]).rename(names)
                .updateMask(ee.Image.constant([0, 0, 1, 1, 0, 0]));   // values empty, valid share 0
  var img = ee.Image(c.first());
  var day = img.select('LST_Day_1km').multiply(0.02).subtract(273.15)       // Kelvin*50 -> deg C
               .updateMask(goodQuality(img.select('QC_Day')));
  var night = img.select('LST_Night_1km').multiply(0.02).subtract(273.15)
               .updateMask(goodQuality(img.select('QC_Night')));
  var full = ee.Image.cat([
    day, night,
    day.mask().unmask(0), night.mask().unmask(0),                           // 1 = good value, 0 = none
    img.select('Day_view_time').multiply(0.1).updateMask(day.mask()),       // hours, local solar time
    img.select('Night_view_time').multiply(0.1).updateMask(night.mask())
  ]).rename(names);
  return ee.Image(ee.Algorithms.If(c.size().gt(0), full, empty));
}

function buildDaily(e) {
  e = ee.Image(e);
  var d = ee.Date(e.get('system:time_start'));
  var tmax = e.select('temperature_2m_max').subtract(273.15).rename('t2m_max_c');
  var tmin = e.select('temperature_2m_min').subtract(273.15).rename('t2m_min_c');
  return ee.Image.cat([modisBands(terra, d, 'terra'), modisBands(aqua, d, 'aqua'), tmax, tmin])
           .set('date', d.format('YYYY-MM-dd'));
}

function rowsForImage(e) {
  var daily = ee.Image(buildDaily(e));
  var date = daily.get('date');
  return ee.FeatureCollection(daily.reduceRegions({
    collection: pointFC, reducer: ee.Reducer.mean(), scale: SCALE
  })).map(function (f) { return ee.Feature(f).set('date', date); });
}

// ---------------- 5. POINTS INFO (height, hills, land cover) ----------------
var srtm = ee.Image('USGS/SRTMGL1_003').select('elevation').toFloat();
var lc = ee.Image(ee.ImageCollection('MODIS/061/MCD12Q1')
           .filterDate('2020-01-01', '2021-01-01').first()).select('LC_Type1');   // IGBP classes
var infoImg = ee.Image.cat([
  srtm.rename('elev_m'),
  srtm.multiply(srtm).rename('elev_sq'),                                           // for the hilliness
  lc.lte(5).or(lc.eq(8)).rename('trees_frac'),                                     // forests, woody savanna
  lc.eq(6).or(lc.eq(7)).or(lc.eq(9)).or(lc.eq(10)).rename('shrub_grass_frac'),
  lc.eq(12).or(lc.eq(14)).rename('crop_frac'),
  lc.eq(13).rename('urban_frac'),
  lc.eq(16).rename('barren_frac'),                                                 // desert / bare ground
  lc.eq(11).or(lc.eq(15)).or(lc.eq(17)).rename('water_snow_frac')
]);
var pointsInfo = infoImg.reduceRegions({collection: pointFC, reducer: ee.Reducer.mean(), scale: 100})
  .map(function (f) {
    var m = ee.Number(f.get('elev_m'));
    var sd = ee.Number(f.get('elev_sq')).subtract(m.multiply(m)).max(0).sqrt();
    return f.set('elev_std_m', sd);
  });

// ---------------- 6. QUICK TEST (prints only, no export) ----------------
// Daily rows (15 July 2025): terra/aqua day about 35-65, night about 20-35, t2m_max about 30-48.
// An empty MODIS value only means that place was cloudy at that pass.
var testImg = era5.filterDate('2025-07-15', '2025-07-16').first();
print('Test daily rows (first 5):', rowsForImage(testImg).limit(5));
// Points info: elev_m in metres, elev_std_m larger in hills, the *_frac values between 0 and 1.
print('Test points info (first 5):', pointsInfo.limit(5));
// MODIS check on a mostly clear pre-monsoon day: how many of the 403 points got a value.
// Expect a large number for each (most of 403). 0 everywhere would mean a problem in the script.
var clearRows = rowsForImage(era5.filterDate('2025-05-25', '2025-05-26').first());
print('25 May 2025, points with a value (Terra day, Terra night, Aqua day, Aqua night):',
      clearRows.filter(ee.Filter.notNull(['terra_day_c'])).size(),
      clearRows.filter(ee.Filter.notNull(['terra_night_c'])).size(),
      clearRows.filter(ee.Filter.notNull(['aqua_day_c'])).size(),
      clearRows.filter(ee.Filter.notNull(['aqua_night_c'])).size());
print('25 May 2025, example row (Jacobabad):', clearRows.filter(ee.Filter.eq('point_id', 'Jacobabad')).first());

// ---------------- 7. EXPORT TASKS ----------------
var DAILY_COLS = ['date', 'point_id',
  'terra_day_c', 'terra_night_c', 'aqua_day_c', 'aqua_night_c', 't2m_max_c', 't2m_min_c',
  'terra_day_frac', 'terra_night_frac', 'aqua_day_frac', 'aqua_night_frac',
  'terra_day_time', 'terra_night_time', 'aqua_day_time', 'aqua_night_time'];
var INFO_COLS = ['point_id', 'kind', 'province', 'lat', 'lon', 'elev_m', 'elev_std_m',
  'trees_frac', 'shrub_grass_frac', 'crop_frac', 'urban_frac', 'barren_frac', 'water_snow_frac'];

function exportYear(y) {
  var col = era5.filterDate(ee.Date.fromYMD(y, 1, 1), ee.Date.fromYMD(y + 1, 1, 1));
  var rows = ee.FeatureCollection(col.map(rowsForImage)).flatten();
  var name = 'LST_daily_' + y;
  Export.table.toDrive({
    collection: rows, description: name, folder: DRIVE_FOLDER,
    fileNamePrefix: name, fileFormat: 'CSV', selectors: DAILY_COLS
  });
}
for (var y = START_YEAR; y <= END_YEAR; y++) {
  exportYear(y);
}
Export.table.toDrive({
  collection: pointsInfo, description: 'LST_points_info', folder: DRIVE_FOLDER,
  fileNamePrefix: 'LST_points_info', fileFormat: 'CSV', selectors: INFO_COLS
});

// After Run: open the Tasks tab (top right) and run the 28 tasks
// (27 "LST_daily_..." + 1 "LST_points_info"). Files appear in Drive folder GEE_Pakistan_LST.
// They stay in Drive; no laptop download needed.
