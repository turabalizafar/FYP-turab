// =====================================================================
// PDSI (TerraClimate, monthly) for the same ~403 drought locations, 2000 -> latest month
// Purpose : proposal Section 1.5(d)(ii): relate the drought tiers to the established PDSI scale.
// Points  : EXACTLY the same points as pakistan_drought_v2_FULL.js (same cities, same seed,
//           same 5 km circle), so point_id matches the DDI dataset.
// Source  : IDAHO_EPSCOR/TERRACLIMATE, band pdsi (Palmer Drought Severity Index, x0.01), ~4 km, monthly.
//           TerraClimate is updated once a year, so the last months may not be there yet.
// Output  : 1 CSV in Drive folder GEE_Pakistan_PDSI: month (YYYY-MM), point_id, lat, lon, pdsi
// HOW TO USE: open a NEW script in the Code Editor, paste this, click Run.
//             Check the Console (section 3), then open the Tasks tab and run the 1 task.
// =====================================================================

// ---------------- 1. SETTINGS ----------------
var BUFFER_M    = 5000;       // same 5 km circle as the drought dataset
var SEED        = 42;         // same seed as the drought dataset -> same random points
var DRIVE_FOLDER = 'GEE_Pakistan_PDSI';

// ---------------- 2. THE SAME 403 POINTS (copied unchanged from pakistan_drought_v2_FULL.js) ----------------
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

// ---------------- 3. PDSI ----------------
var tc = ee.ImageCollection('IDAHO_EPSCOR/TERRACLIMATE').filterDate('2000-01-01', '2027-01-01').select('pdsi');
print('TerraClimate: number of months from 2000:', tc.size());
print('TerraClimate: last month available:', ee.Date(tc.aggregate_max('system:time_start')).format('YYYY-MM'));

function rowsForMonth(img) {
  img = ee.Image(img);
  var month = ee.Date(img.get('system:time_start')).format('YYYY-MM');
  return img.multiply(0.01).rename('pdsi')
    .reduceRegions({collection: pointFC, reducer: ee.Reducer.mean().setOutputs(['pdsi']), scale: 4638})
    .map(function (f) { return ee.Feature(f).set('month', month); });
}

// QUICK TEST: Console should show rows with a pdsi number, mostly between -6 and +6.
// June 2001 was during the big 1998-2002 drought, so many points should be negative.
print('Test rows, June 2001 (first 5):',
      rowsForMonth(tc.filterDate('2001-06-01', '2001-07-01').first()).limit(5));

// ---------------- 4. EXPORT (1 task) ----------------
var rows = ee.FeatureCollection(tc.map(rowsForMonth)).flatten();
Export.table.toDrive({
  collection: rows, description: 'PDSI_TerraClimate_monthly', folder: DRIVE_FOLDER,
  fileNamePrefix: 'PDSI_TerraClimate_monthly', fileFormat: 'CSV',
  selectors: ['month', 'point_id', 'lat', 'lon', 'pdsi']
});

// After Run: open the Tasks tab (top right) and run the 1 task "PDSI_TerraClimate_monthly".
// The file appears in Drive folder GEE_Pakistan_PDSI. No laptop download needed.
