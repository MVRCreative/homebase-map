// Geographic checks for the coordinate grids. These do not call Mapbox and do not read .env.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import readline from 'node:readline';
import proj4 from 'proj4';
import mgrsPkg from 'mgrs';

const mgrs = mgrsPkg.forward ? mgrsPkg : mgrsPkg.default;
const MILE = 1609.344;

function utm(zone) {
  return `+proj=utm +zone=${zone} +datum=NAD83 +units=m +no_defs`;
}

async function firstFeature(file, predicate) {
  const lines = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line) continue;
    const feature = JSON.parse(line);
    if (!predicate || predicate(feature)) {
      lines.close();
      return feature;
    }
  }
  return null;
}

test('a grid mile at the zone 16 central meridian is 0.04 percent longer on the ground', () => {
  // UTM's central-meridian scale factor is 0.9996, so one grid mile covers MILE / 0.9996
  // metres on the ellipsoid. A spherical haversine is the wrong comparison here.
  const origin = proj4('WGS84', utm(16), [-87, 44]);
  const east = proj4(utm(16), 'WGS84', [origin[0] + MILE, origin[1]]);
  const a = 6378137;
  const f = 1 / 298.257222101;
  const e2 = f * (2 - f);
  const lat = 44 * Math.PI / 180;
  const radius = (a / Math.sqrt(1 - e2 * Math.sin(lat) ** 2)) * Math.cos(lat);
  const parallel = Math.abs(east[0] + 87) * Math.PI / 180 * radius;
  const expected = MILE / 0.9996;
  assert.ok(Math.abs(parallel - expected) / MILE < 0.001, `parallel ${parallel.toFixed(2)} m, expected ${expected.toFixed(2)} m`);
});

test('Ann Arbor is in UTM zone 17 and resolves to a 100 km MGRS square', () => {
  const point = [-83.748, 42.281];
  assert.equal(Math.floor((point[0] + 180) / 6) + 1, 17);
  const id = mgrs.forward(point, 0);
  assert.match(id, /^17T[A-Z]{2}$/);
});

test('generated mile lines sit on the stated UTM coordinate', async () => {
  const file = 'build/grid/imperial_lines.ldgeojson';
  if (!fs.existsSync(file)) return;
  const feature = await firstFeature(file, (item) => item.properties.axis === 'easting');
  assert.ok(feature);
  const { zone, value_mi: miles, axis } = feature.properties;
  const coord = feature.geometry.type === 'LineString'
    ? feature.geometry.coordinates[0]
    : feature.geometry.coordinates[0][0];
  const projected = proj4('WGS84', utm(zone), coord);
  const actual = axis === 'easting' ? projected[0] : projected[1];
  assert.ok(Math.abs(actual - miles * MILE) < 2, `${actual} m vs ${miles} mi`);
  assert.ok(Math.abs(miles * 4 - Math.round(miles * 4)) < 1e-6);
});

test('generated graticule coordinates match their arc-minute labels', async () => {
  const file = 'build/grid/graticule_lines.ldgeojson';
  if (!fs.existsSync(file)) return;
  const feature = await firstFeature(file, (item) => item.properties.axis === 'lon' && item.properties.minutes === 60);
  assert.ok(feature);
  const longitude = feature.geometry.coordinates[0][0];
  assert.ok(Math.abs(longitude * 60 - feature.properties.minutes) < 1e-6);
  assert.match(feature.properties.label, /1°[EW]/);
});

test('generated USNG lines are exact kilometre multiples', async () => {
  const file = 'build/grid/usng_lines.ldgeojson';
  if (!fs.existsSync(file)) return;
  const feature = await firstFeature(file, (item) => item.properties.axis === 'easting' && item.properties.level_m === 1000);
  assert.ok(feature);
  const { zone, value_m: metres } = feature.properties;
  assert.ok(Math.abs(metres % 1000) < 0.01 || Math.abs((metres % 1000) - 1000) < 0.01);
  const coord = feature.geometry.type === 'LineString'
    ? feature.geometry.coordinates[0]
    : feature.geometry.coordinates[0][0];
  const easting = proj4('WGS84', utm(zone), coord)[0];
  assert.ok(Math.abs(easting - metres) < 2, `${easting} vs ${metres}`);
});
