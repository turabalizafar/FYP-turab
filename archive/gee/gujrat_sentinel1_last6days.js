// =====================================================================
// Sentinel-1 SAR GRD (COPERNICUS/S1_GRD) - Gujrat District, Pakistan
// Period : last 6 days (rolling: today minus 6 days)
// Output : one CSV in Google Drive (start it from the "Tasks" tab)
// Columns: date, orbit, lon, lat, HH, HV, VV, VH, angle
// Paste into https://code.earthengine.google.com and click Run
// =====================================================================

// ---------------- 1. SETTINGS ----------------
var DAYS_BACK  = 6;          // how many days back from now
var NUM_POINTS = 1000;       // sample points inside Gujrat
var SEED       = 42;         // same points on every run
var NODATA     = -9999;      // written when a band is absent in a scene
var DRIVE_FOLDER = 'GEE_Gujrat_S1';

// ---------------- 2. STUDY AREA: GUJRAT DISTRICT ----------------
var districts = ee.FeatureCollection('FAO/GAUL/2015/level2')
  .filter(ee.Filter.eq('ADM0_NAME', 'Pakistan'));

var gujrat = districts.filter(ee.Filter.or(
  ee.Filter.stringContains('ADM2_NAME', 'Gujrat'),
  ee.Filter.stringContains('ADM2_NAME', 'GUJRAT'),
  ee.Filter.stringContains('ADM2_NAME', 'gujrat')
));

print('Gujrat features found:', gujrat.size());

// Fallback: approximate bounding box, used only if the name lookup finds nothing
var fallback = ee.Geometry.Rectangle([73.7, 32.1, 74.5, 32.95]);
var region = ee.Geometry(ee.Algorithms.If(gujrat.size().gt(0), gujrat.geometry(), fallback));

Map.centerObject(region, 9);
Map.addLayer(region, {color: 'red'}, 'Study area (Gujrat)');

var points = ee.FeatureCollection.randomPoints({
  region: region, points: NUM_POINTS, seed: SEED
});
Map.addLayer(points, {color: 'yellow'}, 'Sample points', false);

// ---------------- 3. BANDS (labels required in the CSV) ----------------
var BANDS = ['HH', 'HV', 'VV', 'VH', 'angle'];

// ---------------- 4. HELPERS ----------------
// Guarantees all 5 bands exist, even if a scene lacks HH/HV.
function standardize(img) {
  img = ee.Image(img);
  var present = img.bandNames().filter(ee.Filter.inList('item', BANDS));
  var base = ee.Image.constant(ee.List.repeat(NODATA, BANDS.length)).rename(BANDS);
  return ee.Image(base.addBands({srcImg: img.select(present), overwrite: true}));
}

function sampleCollection(col) {
  var perImage = ee.ImageCollection(col).map(function (img) {
    img = ee.Image(img);
    var std = standardize(img);
    var date  = ee.Date(img.get('system:time_start')).format('YYYY-MM-dd HH:mm:ss');
    var orbit = img.get('orbitProperties_pass');
    return ee.FeatureCollection(std.sampleRegions({
      collection: points,
      scale: 10,
      geometries: true
    })).map(function (f) {
      f = ee.Feature(f);
      var c = f.geometry().coordinates();
      return f.set({date: date, orbit: orbit, lon: c.get(0), lat: c.get(1)});
    });
  });
  return ee.FeatureCollection(perImage).flatten();
}

// ---------------- 5. LAST 6 DAYS COLLECTION ----------------
var now   = ee.Date(Date.now());
var start = now.advance(-DAYS_BACK, 'day');

var col = ee.ImageCollection('COPERNICUS/S1_GRD')
  .filterBounds(region)
  .filterDate(start, now)
  .filter(ee.Filter.eq('instrumentMode', 'IW'));

print('Date range:', start.format('YYYY-MM-dd HH:mm'), 'to', now.format('YYYY-MM-dd HH:mm'));
print('Sentinel-1 scenes found:', col.size());

// Quick visual check (only drawn if at least one scene exists)
var count = col.size();
var preview = ee.Image(ee.Algorithms.If(
  count.gt(0),
  col.select(['VV', 'VH']).mean().clip(region),
  ee.Image.constant([0, 0]).rename(['VV', 'VH']).clip(region)
));
Map.addLayer(preview, {bands: ['VV', 'VH', 'VV'], min: -25, max: 0}, 'Last 6 days VV/VH');

// ---------------- 6. EXPORT TO CSV ----------------
Export.table.toDrive({
  collection: sampleCollection(col),
  description: 'S1_Gujrat_Last6Days',
  folder: DRIVE_FOLDER,
  fileNamePrefix: 'S1_Gujrat_Last6Days',
  fileFormat: 'CSV',
  selectors: ['date', 'orbit', 'lon', 'lat'].concat(BANDS)
});

// After Run: open the "Tasks" tab (top right) -> click RUN next to
// S1_Gujrat_Last6Days -> confirm. When it finishes, open Google Drive,
// folder GEE_Gujrat_S1, and download S1_Gujrat_Last6Days.csv.
