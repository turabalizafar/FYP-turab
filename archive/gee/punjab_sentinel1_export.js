// =====================================================================
// Sentinel-1 SAR GRD (COPERNICUS/S1_GRD) - Punjab, Pakistan
// Periods : 2023-01-01 -> today (split per year) + last 1 month
// Output  : CSV files in Google Drive (run from the "Tasks" tab)
// Columns : date, orbit, lon, lat, HH, HV, VV, VH, angle
// Paste into https://code.earthengine.google.com and click Run
// =====================================================================

// ---------------- 1. SETTINGS ----------------
var NUM_POINTS = 500;        // sample points inside Punjab (raise for denser data)
var SEED       = 42;         // keeps the same points every run
var NODATA     = -9999;      // value written when a band is absent in a scene
var DRIVE_FOLDER = 'GEE_Punjab_S1';

// ---------------- 2. STUDY AREA: PUNJAB, PAKISTAN ----------------
var punjab = ee.FeatureCollection('FAO/GAUL/2015/level1')
  .filter(ee.Filter.eq('ADM0_NAME', 'Pakistan'))
  .filter(ee.Filter.eq('ADM1_NAME', 'Punjab'));
var region = punjab.geometry();

Map.centerObject(region, 6);
Map.addLayer(punjab, {color: 'red'}, 'Punjab boundary');

// Fixed sample points (same locations for every period -> comparable time series)
var points = ee.FeatureCollection.randomPoints({
  region: region, points: NUM_POINTS, seed: SEED
});
Map.addLayer(points, {color: 'yellow'}, 'Sample points', false);

// ---------------- 3. BANDS (labels required in the CSV) ----------------
// HH, HV, VV, VH in dB (-50..1), angle in degrees (0..90)
var BANDS = ['HH', 'HV', 'VV', 'VH', 'angle'];

// ---------------- 4. HELPERS ----------------
// Sentinel-1 scenes carry only some polarizations (over Punjab mostly VV+VH).
// This builds a 5-band image so HH/HV/VV/VH/angle ALWAYS exist as CSV columns.
function standardize(img) {
  img = ee.Image(img);
  var present = img.bandNames().filter(ee.Filter.inList('item', BANDS)); // ignore any extra band
  var base = ee.Image.constant(ee.List.repeat(NODATA, BANDS.length)).rename(BANDS);
  var filled = base.addBands({srcImg: img.select(present), overwrite: true});
  return ee.Image(filled.copyProperties(img, ['system:time_start', 'orbitProperties_pass']));
}

function sampleCollection(col) {
  var perImage = ee.ImageCollection(col).map(function (img) {
    img = ee.Image(img);
    var std = ee.Image(standardize(img));
    var date  = ee.Date(img.get('system:time_start')).format('YYYY-MM-dd HH:mm:ss');
    var orbit = img.get('orbitProperties_pass');
    return ee.FeatureCollection(std.sampleRegions({
      collection: points,
      scale: 10,
      geometries: true
    })).map(function (f) {
      f = ee.Feature(f);
      var c = f.geometry().coordinates();
      return f.set({
        date: date,
        orbit: orbit,
        lon: c.get(0),
        lat: c.get(1)
      });
    });
  });
  return ee.FeatureCollection(perImage).flatten();
}

function getS1(start, end) {
  return ee.ImageCollection('COPERNICUS/S1_GRD')
    .filterBounds(region)
    .filterDate(start, end)
    .filter(ee.Filter.eq('instrumentMode', 'IW'));   // main land-acquisition mode
}

var SELECTORS = ['date', 'orbit', 'lon', 'lat'].concat(BANDS);

function exportCSV(name, start, end) {
  var col = getS1(start, end);
  print('Scenes for ' + name, col.size());
  Export.table.toDrive({
    collection: sampleCollection(col),
    description: name,
    folder: DRIVE_FOLDER,
    fileNamePrefix: name,
    fileFormat: 'CSV',
    selectors: SELECTORS
  });
}

// ---------------- 5. EXPORT TASKS ----------------
// 2023 - 2026 (one task per year keeps each job small enough to finish)
exportCSV('S1_Punjab_2023', '2023-01-01', '2024-01-01');
exportCSV('S1_Punjab_2024', '2024-01-01', '2025-01-01');
exportCSV('S1_Punjab_2025', '2025-01-01', '2026-01-01');
exportCSV('S1_Punjab_2026', '2026-01-01', ee.Date(Date.now()));   // 2026 up to today

// Most recent month (rolling: today minus 1 month)
var now = ee.Date(Date.now());
exportCSV('S1_Punjab_LastMonth', now.advance(-1, 'month'), now);

// Quick visual check: latest VV/VH composite of the last month
var recent = getS1(now.advance(-1, 'month'), now).select(['VV', 'VH']).mean().clip(region);
Map.addLayer(recent, {bands: ['VV', 'VH', 'VV'], min: -25, max: 0}, 'Last month VV/VH');

// After Run: open the "Tasks" tab (top right) -> click RUN on each of the 5 tasks.
