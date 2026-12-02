// =====================================================================
// Sentinel-1 SAR GRD (COPERNICUS/S1_GRD) - Gujrat District, Pakistan
// Period : last 1 month (rolling: today minus 1 month)
// Output : one CSV in Google Drive (start it from the "Tasks" tab)
// Columns: date, orbit, lon, lat, HH, HV, VV, VH, angle
// Paste into https://code.earthengine.google.com and click Run
// =====================================================================

// ---------------- 1. SETTINGS ----------------
var NUM_POINTS = 1000;       // sample points inside Gujrat (raise/lower as needed)
var SEED       = 42;         // same points on every run
var NODATA     = -9999;      // written when a band is absent in a scene
var DRIVE_FOLDER = 'GEE_Gujrat_S1';

// ---------------- 2. STUDY AREA: GUJRAT DISTRICT ----------------
var districts = ee.FeatureCollection('FAO/GAUL/2015/level2')
  .filter(ee.Filter.eq('ADM0_NAME', 'Pakistan'));

// Case-insensitive-ish match on the district name
var gujrat = districts.filter(ee.Filter.or(
  ee.Filter.stringContains('ADM2_NAME', 'Gujrat'),
  ee.Filter.stringContains('ADM2_NAME', 'GUJRAT'),
  ee.Filter.stringContains('ADM2_NAME', 'gujrat')
));

// Debug info: how many matches, and the Punjab district names in this dataset
print('Gujrat features found:', gujrat.size());
print('Punjab district names in GAUL:',
      districts.filter(ee.Filter.eq('ADM1_NAME', 'Punjab')).aggregate_array('ADM2_NAME'));

// Fallback: approximate bounding box around Gujrat district, used only if the
// name lookup finds nothing (this is what caused the "empty geometry" error).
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

// ---------------- 5. LAST MONTH COLLECTION ----------------
var now   = ee.Date(Date.now());
var start = now.advance(-1, 'month');

var col = ee.ImageCollection('COPERNICUS/S1_GRD')
  .filterBounds(region)
  .filterDate(start, now)
  .filter(ee.Filter.eq('instrumentMode', 'IW'));

print('Date range:', start.format('YYYY-MM-dd'), 'to', now.format('YYYY-MM-dd'));
print('Sentinel-1 scenes found:', col.size());

// Quick visual check
Map.addLayer(col.select(['VV', 'VH']).mean().clip(region),
             {bands: ['VV', 'VH', 'VV'], min: -25, max: 0}, 'Last month VV/VH');

// ---------------- 6. EXPORT TO CSV ----------------
Export.table.toDrive({
  collection: sampleCollection(col),
  description: 'S1_Gujrat_LastMonth',
  folder: DRIVE_FOLDER,
  fileNamePrefix: 'S1_Gujrat_LastMonth',
  fileFormat: 'CSV',
  selectors: ['date', 'orbit', 'lon', 'lat'].concat(BANDS)
});

// After Run: open the "Tasks" tab (top right) -> click RUN next to
// S1_Gujrat_LastMonth -> confirm. When it finishes, open Google Drive,
// folder GEE_Gujrat_S1, and download S1_Gujrat_LastMonth.csv.
