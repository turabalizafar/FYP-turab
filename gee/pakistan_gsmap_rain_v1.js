// =====================================================================
// GSMaP daily rain for the same 403 drought locations, 2021-2022 (validation years only)
// Purpose : test (no retraining) whether the fine-tuned drought model improves when it is given
//           real satellite rain for the days after the last ERA5-Land day.
//           Used by notebooks/drought_rain_known_test_v2.ipynb.
// Points  : EXACTLY the same points as pakistan_drought_v2_FULL.js (same cities, same seed,
//           same 5 km circle, same scale), so point_id matches the DDI dataset.
// Source  : JAXA/GPM_L3/GSMaP/v8/operational, hourly, 0.1 deg (~11 km), from 1998.
//           hourlyPrecipRateGC = rain rate adjusted to rain gauges (mm/hr)  <- used by the test
//           hourlyPrecipRate   = satellite only (mm/hr)                     <- information only
//           Daily rain (mm) = mean hourly rate over the UTC day x 24 (same UTC days as ERA5-Land).
//           Days with fewer than 20 hourly images get -9999.
// Output  : 2 CSVs (GSMaP_daily_2021, GSMaP_daily_2022) in Drive folder GEE_Pakistan_GSMaP:
//           date, point_id, lat, lon, gsmap_gc_mm, gsmap_raw_mm, n_hours
// HOW TO USE: open a NEW script in the Code Editor, paste this, click Run.
//             Check the Console (section 5), then open the Tasks tab and run the 2 tasks.
// =====================================================================

// ---------------- 1. SETTINGS ----------------
var BUFFER_M     = 5000;      // same 5 km circle as the drought dataset
var SCALE        = 5566;      // same as the drought dataset
var SEED         = 42;        // same seed as the drought dataset -> same random points
var NODATA       = -9999;
var MIN_HOURS    = 20;        // a day needs at least 20 of its 24 hourly images
var YEARS        = [2021, 2022];
var DRIVE_FOLDER = 'GEE_Pakistan_GSMaP';

// ---------------- 2. THE SAME 403 POINTS (copied unchanged from pakistan_drought_v2_FULL.js) ----------------
// [label, text to look for in the province name, random points, fallback box [W,S,E,N]]
var ALLOC = [
  ['Punjab',      'Punjab',      130, [69.5, 28.0, 75.5, 33.0]],
  ['Sind',        'Sind',         90, [66.5, 23.5, 71.2, 28.6]],
  ['Balochistan', 'Baluch',      100, [60.8, 24.8, 70.3, 32.2]],
  ['KPK',         'Frontier',     60, [69.5, 31.3, 73.0, 35.7]]
];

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

// ---------------- 3. GSMaP DAILY RAIN ----------------
var gsmap = ee.ImageCollection('JAXA/GPM_L3/GSMaP/v8/operational')
  .select(['hourlyPrecipRateGC', 'hourlyPrecipRate'], ['gsmap_gc_mm', 'gsmap_raw_mm']);

function dailyRain(d) {
  d = ee.Date(d);
  var hrs = gsmap.filterDate(d, d.advance(1, 'day'));
  var nh = hrs.size();
  var img = ee.Image(ee.Algorithms.If(nh.gte(MIN_HOURS),
    hrs.mean().multiply(24),                                         // mm/hr averaged over the day x 24 h = mm/day
    ee.Image.constant([NODATA, NODATA]).rename(['gsmap_gc_mm', 'gsmap_raw_mm'])));
  return img.set({date: d.format('YYYY-MM-dd'), n_hours: nh});
}

function rowsForImage(img) {
  img = ee.Image(img);
  return img.reduceRegions({collection: pointFC, reducer: ee.Reducer.mean(), scale: SCALE})
    .map(function (f) { return ee.Feature(f).set({date: img.get('date'), n_hours: img.get('n_hours')}); });
}

// ---------------- 4. CHECKS (prints only) ----------------
print('GSMaP hourly images in 2021-2022 (expect about 17520):',
      gsmap.filterDate('2021-01-01', '2023-01-01').size());
print('GSMaP status of an image in 2022 (provisional or permanent):',
      ee.Image(gsmap.filterDate('2022-06-01', '2022-06-02').first()).get('status'));
// 25 Aug 2022: heavy monsoon rain in Sindh during the 2022 floods, so many rows should show rain
print('Test rows, 2022-08-25 (first 5):', rowsForImage(dailyRain('2022-08-25')).limit(5));

// ---------------- 5. EXPORT (2 tasks, one per year) ----------------
var SELECTORS = ['date', 'point_id', 'lat', 'lon', 'gsmap_gc_mm', 'gsmap_raw_mm', 'n_hours'];
YEARS.forEach(function (y) {
  var start = ee.Date.fromYMD(y, 1, 1);
  var nDays = ee.Date.fromYMD(y + 1, 1, 1).difference(start, 'day');
  var days = ee.List.sequence(0, nDays.subtract(1)).map(function (k) { return dailyRain(start.advance(k, 'day')); });
  var rows = ee.FeatureCollection(ee.ImageCollection(days).map(rowsForImage)).flatten();
  var name = 'GSMaP_daily_' + y;
  Export.table.toDrive({
    collection: rows, description: name, folder: DRIVE_FOLDER,
    fileNamePrefix: name, fileFormat: 'CSV', selectors: SELECTORS
  });
});

// After Run: open the Tasks tab (top right) and run the 2 tasks "GSMaP_daily_2021" and "GSMaP_daily_2022".
// The files appear in Drive folder GEE_Pakistan_GSMaP. No laptop download needed.
