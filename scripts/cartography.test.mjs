import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { labelAt, shownAt, svgMarkup, SYMBOLS, symbolById, visibleSymbolIds } from '../cartography/symbols.mjs';
import { formatCoordinate } from '../cartography/coordinates.mjs';
import {
  addPoint, createSequence, distanceMeters, formatDistance, historyCommit, historyRedo, historyStart, historyUndo,
  movePoint, removePoint, renamePoint, sequenceMetrics, sequencesFromGeoJSON, sequencesToGeoJSON,
} from '../cartography/measure.mjs';
import { runtimeGroup } from '../cartography/groups.mjs';
import { COVERAGE_UNKNOWN, coverageStatement } from '../coverage/model.mjs';

test('symbols are distinct shapes and stay off the national map', () => {
  const shapes = new Set(SYMBOLS.map((symbol) => symbol.shape));
  assert.equal(shapes.size, SYMBOLS.length);
  const required = ['hospital', 'police', 'fire', 'shelter', 'airport', 'campground', 'fuel', 'pharmacy', 'noaa_weather', 'amateur_repeater', 'gmrs_repeater', 'meshtastic', 'waypoint'];
  for (const id of required) {
    assert.ok(symbolById(id), id);
    const svg = svgMarkup(id);
    assert.equal(svg.includes('<text'), false, id);
    assert.match(svg, /<(path|rect|circle|polygon|line)/);
  }
  assert.equal(shownAt('hospital', 4.2), false);
  assert.equal(shownAt('fire', 6), false);
  assert.equal(shownAt('noaa_weather', 5.4), false);
  assert.equal(shownAt('noaa_weather', 6), true);
  assert.equal(shownAt('hospital', 10), true);
  assert.equal(shownAt('fire', 10), false);
  assert.equal(shownAt('fire', 14), true);
  assert.equal(labelAt('hospital', 10), false);
  assert.equal(labelAt('hospital', 12), true);
  assert.deepEqual(visibleSymbolIds(4.2, 'service'), []);
});

test('coordinates format as decimal, DMS, and USNG', () => {
  const decimal = formatCoordinate(-83.743, 42.2808, 'decimal');
  assert.match(decimal.latitude, /42\.28080° N/);
  assert.match(decimal.longitude, /83\.74300° W/);
  const dms = formatCoordinate(-83.743, 42.2808, 'dms');
  assert.match(dms.latitude, /42° 16′/);
  assert.match(dms.latitude, /N/);
  assert.match(dms.longitude, /W/);
  const grid = formatCoordinate(-83.743, 42.2808, 'usng');
  assert.match(grid.pair, /^17T KG \d{5} \d{5}$/);
});

test('waypoint distance is geodesic and undo restores a point', () => {
  const north = distanceMeters({ longitude: -83.748, latitude: 42.281 }, { longitude: -83.748, latitude: 43.281 });
  assert.ok(Math.abs(north - 111195) < 80, String(north));
  assert.equal(formatDistance(1609.344, 'short'), '1.0 mi');
  assert.equal(formatDistance(1609.344, 'long'), '1.0 miles');
  assert.match(formatDistance(30.48, 'long'), /100 feet/);
  let route = createSequence('Traverse');
  route = addPoint(route, -83.75, 42.2);
  route = addPoint(route, -83.7, 42.2);
  route = addPoint(route, -83.7, 42.25);
  route = renamePoint(route, route.points[1].id, 'Cache');
  const metrics = sequenceMetrics(route);
  assert.equal(metrics.segments.length, 2);
  assert.ok(metrics.totalMeters > metrics.segments[0].meters);
  assert.equal(route.points[1].name, 'Cache');
  const moved = movePoint(route, route.points[0].id, -83.76, 42.21);
  assert.equal(moved.points[0].longitude, -83.76);
  let history = historyStart(route);
  history = historyCommit(history, removePoint(route, route.points[2].id));
  assert.equal(history.present.points.length, 2);
  history = historyUndo(history);
  assert.equal(history.present.points.length, 3);
  history = historyRedo(history);
  assert.equal(history.present.points.length, 2);
  const geo = sequencesToGeoJSON([route]);
  const imported = sequencesFromGeoJSON(geo);
  assert.equal(imported.length, 1);
  assert.equal(imported[0].points.length, 3);
  assert.equal(imported[0].points[1].name, 'Cache');
  assert.equal(geo.features.find((feature) => feature.geometry.type === 'LineString').properties.distance_kind, 'straight-line');
});

test('transport and water layers sort into visibility groups', () => {
  assert.equal(runtimeGroup('road-motorway-trunk'), 'highways');
  assert.equal(runtimeGroup('basemap/road-street'), 'streets');
  assert.equal(runtimeGroup('road-secondary-tertiary'), 'arterials');
  assert.equal(runtimeGroup('hb-road-unpaved'), 'trails');
  assert.equal(runtimeGroup('road-rail'), 'rail');
  assert.equal(runtimeGroup('water'), 'water');
  assert.equal(runtimeGroup('water-shadow'), null);
  assert.equal(runtimeGroup('land-structure-polygon'), 'buildings');
  assert.equal(runtimeGroup('poi-label'), null);
});

test('NOAA Weather Radio has transmitter points and no published coverage radius', () => {
  const collection = JSON.parse(fs.readFileSync(new URL('../data/public/noaa-nwr-mi.geojson', import.meta.url), 'utf8'));
  const detroit = collection.features.filter((feature) => feature.properties.callsign === 'KEC63');
  assert.equal(detroit.length, 1);
  assert.equal(detroit[0].properties.city, 'Southfield');
  assert.equal(coverageStatement(detroit[0].properties), COVERAGE_UNKNOWN);
  assert.equal(collection.features.filter((feature) => feature.properties.radius_m != null).length, 0);
  for (const feature of collection.features) assert.equal(coverageStatement(feature.properties), COVERAGE_UNKNOWN);
  const estimated = coverageStatement({ radius_m: 5000 });
  assert.match(estimated, /Not verified radio reception/);
});
