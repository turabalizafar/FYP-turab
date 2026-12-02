// =====================================================================
// MODIS LAND SURFACE TEMPERATURE (LST) for the same ~403 drought locations, 2000 -> today
// Points  : EXACTLY the same points as pakistan_drought_v2_FULL.js (same cities, same seed,
//           same 5 km circle), so point_id matches the DDI dataset.
// Source  : MODIS Terra MOD11A1 v061 (daily, 1 km): day (~10:30) and night (~22:30) LST.
//           Only good-quality pixels are used (cloudy / bad pixels are left out).
// Output  : 27 CSV files (one per year) in Google Drive folder GEE_Pakistan_LST
//           Columns: date, point_id, lat, lon, lst_day_c, lst_night_c, day_valid_frac, night_valid_frac
//           lst_*_c        = mean LST in deg C over the 5 km circle (empty if fully cloudy that day)
//           *_valid_frac   = share of the circle with a good-quality value (0 to 1)
// HOW TO USE: open a NEW script in the Code Editor, paste this, click Run.
//             Check the Console (see section 5), then open the Tasks tab and run the 27 tasks.
// The model is NOT retrained. This data is for a separate "temperature deviation" check.
// =====================================================================

// ---------------- 1. SETTINGS ----------------
var START_YEAR  = 2000;       // MOD11A1 starts on 24 Feb 2000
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

// ---------------- 4. MODIS LST ----------------
var modis = ee.ImageCollection('MODIS/061/MOD11A1');

// Quality check (QC band): bits 0-1 = 0 good / 1 other quality / 2-3 no value (cloud);
// bits 6-7 = expected LST error 0 (<=1 K) / 1 (<=2 K) / 2 (<=3 K) / 3 (>3 K).
// Keep: produced values with error <= 2 K.
function goodQuality(qc) {
  var mandatory = qc.bitwiseAnd(3);
  var err = qc.rightShift(6).bitwiseAnd(3);
  return mandatory.lte(1).and(err.lte(1));
}

function buildDaily(img) {
  img = ee.Image(img);
  var d = ee.Date(img.get('system:time_start'));
  var day = img.select('LST_Day_1km').multiply(0.02).subtract(273.15)      // Kelvin*50 -> deg C
               .updateMask(goodQuality(img.select('QC_Day'))).rename('lst_day_c');
  var night = img.select('LST_Night_1km').multiply(0.02).subtract(273.15)
               .updateMask(goodQuality(img.select('QC_Night'))).rename('lst_night_c');
  var dayFrac = day.mask().unmask(0).rename('day_valid_frac');             // 1 = good value, 0 = none
  var nightFrac = night.mask().unmask(0).rename('night_valid_frac');
  return ee.Image.cat([day, night, dayFrac, nightFrac]).set('date', d.format('YYYY-MM-dd'));
}

function rowsForImage(img) {
  var daily = ee.Image(buildDaily(img));
  var date = daily.get('date');
  return ee.FeatureCollection(daily.reduceRegions({
    collection: pointFC, reducer: ee.Reducer.mean(), scale: SCALE
  })).map(function (f) { return ee.Feature(f).set('date', date); });
}

// ---------------- 5. QUICK TEST (prints only, no export) ----------------
// In the Console you should see 5 rows with lst_day_c around 35-60 (July in Pakistan)
// and lst_night_c around 20-35. An empty value only means that place was cloudy that day.
var testImg = modis.filterDate('2025-07-15', '2025-07-16').first();
print('Test rows (first 5):', rowsForImage(testImg).limit(5));

// ---------------- 6. EXPORT TASKS (one per year) ----------------
var SELECTORS = ['date', 'point_id', 'lat', 'lon',
  'lst_day_c', 'lst_night_c', 'day_valid_frac', 'night_valid_frac'];

function exportYear(y) {
  var col = modis.filterDate(ee.Date.fromYMD(y, 1, 1), ee.Date.fromYMD(y + 1, 1, 1));
  var rows = ee.FeatureCollection(col.map(rowsForImage)).flatten();
  var name = 'LST_MOD11A1_' + y;
  Export.table.toDrive({
    collection: rows,
    description: name,
    folder: DRIVE_FOLDER,
    fileNamePrefix: name,
    fileFormat: 'CSV',
    selectors: SELECTORS
  });
}
for (var y = START_YEAR; y <= END_YEAR; y++) {
  exportYear(y);
}

// After Run: open the Tasks tab (top right) and run the 27 "LST_MOD11A1_..." tasks.
// Files appear in Drive folder GEE_Pakistan_LST. They stay in Drive; no laptop download needed.
