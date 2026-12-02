// =====================================================================
// MODIS Terra Vegetation Indices 16-Day Global 250m (MODIS/061/MOD13Q1)
// Area   : Gujrat District, Pakistan
// Period : last 16 days (rolling: today minus 16 days)
// Output : one CSV in Google Drive (start it from the "Tasks" tab)
// Columns: date, lon, lat, NDVI, EVI, red, NIR, blue, MIR, SummaryQA,
//          DayOfYear, ViewZenith, SolarZenith, RelativeAzimuth
// Paste into https://code.earthengine.google.com and click Run
// =====================================================================

// ---------------- 1. SETTINGS ----------------
var DAYS_BACK  = 16;
var NUM_POINTS = 1000;       // sample points inside Gujrat
var SEED       = 42;
var DRIVE_FOLDER = 'GEE_Gujrat_MODIS';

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

// ---------------- 3. MODIS COLLECTION ----------------
var now   = ee.Date(Date.now());
var start = now.advance(-DAYS_BACK, 'day');

var all = ee.ImageCollection('MODIS/061/MOD13Q1');

var inWindow = all.filterDate(start, now);
print('Date range:', start.format('YYYY-MM-dd'), 'to', now.format('YYYY-MM-dd'));
print('MODIS composites in the last ' + DAYS_BACK + ' days:', inWindow.size());

// MOD13Q1 is published with a delay, so the window can be empty. In that case
// fall back to the most recent composite that exists.
var latest = all.sort('system:time_start', false).limit(1);
var col = ee.ImageCollection(ee.Algorithms.If(inWindow.size().gt(0), inWindow, latest));
print('Composite date(s) actually used:',
      col.aggregate_array('system:time_start').map(function (t) {
        return ee.Date(t).format('YYYY-MM-dd');
      }));

// ---------------- 4. SCALE + RENAME BANDS ----------------
// NDVI/EVI/reflectance scale factor 0.0001, angles 0.01 (per the dataset docs)
function prep(img) {
  img = ee.Image(img);
  var out = ee.Image.cat([
    img.select('NDVI').multiply(0.0001).rename('NDVI'),
    img.select('EVI').multiply(0.0001).rename('EVI'),
    img.select('sur_refl_b01').multiply(0.0001).rename('red'),
    img.select('sur_refl_b02').multiply(0.0001).rename('NIR'),
    img.select('sur_refl_b03').multiply(0.0001).rename('blue'),
    img.select('sur_refl_b07').multiply(0.0001).rename('MIR'),
    img.select('SummaryQA').rename('SummaryQA'),
    img.select('DayOfYear').rename('DayOfYear'),
    img.select('ViewZenith').multiply(0.01).rename('ViewZenith'),
    img.select('SolarZenith').multiply(0.01).rename('SolarZenith'),
    img.select('RelativeAzimuth').multiply(0.01).rename('RelativeAzimuth')
  ]);
  return ee.Image(out.copyProperties(img, ['system:time_start']));
}

var VARS = ['NDVI', 'EVI', 'red', 'NIR', 'blue', 'MIR', 'SummaryQA',
            'DayOfYear', 'ViewZenith', 'SolarZenith', 'RelativeAzimuth'];

// ---------------- 5. SAMPLE POINTS ----------------
var samples = ee.FeatureCollection(ee.ImageCollection(col).map(function (img) {
  img = ee.Image(img);
  var date = ee.Date(img.get('system:time_start')).format('YYYY-MM-dd');
  return ee.FeatureCollection(ee.Image(prep(img)).sampleRegions({
    collection: points,
    scale: 250,
    geometries: true
  })).map(function (f) {
    f = ee.Feature(f);
    var c = f.geometry().coordinates();
    return f.set({date: date, lon: c.get(0), lat: c.get(1)});
  });
})).flatten();

// Quick visual check: NDVI of the first composite used
var ndviViz = {min: 0, max: 0.9, palette: ['#d73027', '#fee08b', '#a6d96a', '#1a9850']};
Map.addLayer(ee.Image(prep(ee.Image(col.first()))).select('NDVI').clip(region), ndviViz, 'NDVI');

// ---------------- 6. EXPORT TO CSV ----------------
Export.table.toDrive({
  collection: samples,
  description: 'MODIS_MOD13Q1_Gujrat_Last16Days',
  folder: DRIVE_FOLDER,
  fileNamePrefix: 'MODIS_MOD13Q1_Gujrat_Last16Days',
  fileFormat: 'CSV',
  selectors: ['date', 'lon', 'lat'].concat(VARS)
});

// After Run: open the "Tasks" tab (top right) -> click RUN next to
// MODIS_MOD13Q1_Gujrat_Last16Days -> confirm. When it finishes, open Google
// Drive, folder GEE_Gujrat_MODIS, and download the CSV.
