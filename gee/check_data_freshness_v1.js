// =====================================================================
// CHECK ONLY: how fresh is each dataset on Earth Engine? (prints dates, exports nothing)
// Used to decide whether a fast rain satellite (GSMaP or IMERG) can fill the days
// that ERA5-Land has not reached yet. Nothing here changes the model or the data.
// HOW TO USE: open a NEW script in the Code Editor, paste this, click Run, read the Console.
// =====================================================================

var NOW  = ee.Date(Date.now());
var FROM = NOW.advance(-200, 'day');     // look back 200 days (enough even for slow datasets)

function lastDay(name, id) {
  var col  = ee.ImageCollection(id).filterDate(FROM, NOW.advance(1, 'day'));
  var last = ee.Date(col.aggregate_max('system:time_start'));
  var txt  = ee.Algorithms.If(col.size().gt(0),
    last.format('YYYY-MM-dd HH:mm').cat('   (').cat(NOW.difference(last, 'day').format('%.1f')).cat(' days behind today)'),
    'no data in the last 200 days');
  print(name, txt);
}

lastDay('1. GSMaP rain (Japan, hourly):',              'JAXA/GPM_L3/GSMaP/v8/operational');
lastDay('2. IMERG rain (NASA, half-hourly):',          'NASA/GPM_L3/IMERG_V07');
lastDay('3. SMAP L4 soil moisture 0-100 cm (3-hourly):', 'NASA/SMAP/SPL4SMGP/008');
lastDay('4. ERA5-Land daily (what we use now):',       'ECMWF/ERA5_LAND/DAILY_AGGR');
lastDay('5. CHIRPS daily rain (what we use now):',     'UCSB-CHG/CHIRPS/DAILY');

// GSMaP marks new images as provisional (near real time) until the final version replaces them
var gs = ee.ImageCollection('JAXA/GPM_L3/GSMaP/v8/operational').filterDate(NOW.advance(-5, 'day'), NOW.advance(1, 'day'));
print('6. GSMaP newest image status:', ee.Algorithms.If(gs.size().gt(0),
  ee.Image(gs.sort('system:time_start', false).first()).get('status'), 'no image in the last 5 days'));
