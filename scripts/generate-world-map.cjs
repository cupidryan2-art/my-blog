// Regenerates _includes/world-map.svg from Natural Earth data and _data/footprint.yml.
// Development tool only: the site build never runs it and needs no npm packages.
//
//   npm install --prefix "$TMP/geo" --no-package-lock d3-geo@3 topojson-client@3 topojson-simplify@3 world-atlas@2
//   ruby -ryaml -rjson -e 'puts JSON.generate(YAML.safe_load_file("_data/footprint.yml"))' \
//     | NODE_PATH="$TMP/geo/node_modules" node scripts/generate-world-map.cjs > _includes/world-map.svg
//
// Projection: Pacific-centred Natural Earth (true proportions, unlike the old vertically squashed map), fitted to the
// 960x500 viewBox that assets/js/qlog-map-geometry.js bounds. Antarctica is left out. Land is one
// merged path, countries containing a footprint are a second path, borders a third; markers carry the
// projected coordinates plus the YAML id/name/date/type that scripts/check-footprint.rb compares.
'use strict';
const d3 = require('d3-geo');
const topojson = require('topojson-client');
const simplify = require('topojson-simplify');
// 50m detail keeps small islands with footprints (Bali, Jeju); simplification keeps the inline SVG small.
const KEEP = Number(process.env.KEEP || 0.1);
const raw = require('world-atlas/countries-50m.json');
const presimplified = simplify.presimplify(raw, simplify.sphericalTriangleArea);
const world = simplify.simplify(presimplified, simplify.quantile(presimplified, KEEP));

const WIDTH = 960, HEIGHT = 500, PAD = 6;
const places = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
if (!Array.isArray(places) || !places.length) throw new Error('expected the footprint array on stdin');

const ANTARCTICA = '010';
const geometries = world.objects.countries.geometries.filter(g => g.id !== ANTARCTICA);
const countries = topojson.feature(world, { type: 'GeometryCollection', geometries }).features;
// Pacific-centred (155°E): every footprint sits mid-map and the cut runs through the Atlantic.
const projection = d3.geoNaturalEarth1()
  .rotate([-155, 0])
  .fitExtent([[PAD, PAD], [WIDTH - PAD, HEIGHT - PAD]], { type: 'FeatureCollection', features: countries });
const path = d3.geoPath(projection).digits(1);

// Containment is tested on the unsimplified shapes so small islands and city states still count.
const rawCountries = topojson.feature(raw, raw.objects.countries).features;
const visited = new Set(), offshore = [];
for (const place of places) {
  const hit = rawCountries.find(f => d3.geoContains(f, [place.lng, place.lat]));
  if (hit) visited.add(hit.id); else offshore.push(place.id);
}
const land = topojson.merge(world, geometries);
const visitedLand = topojson.merge(world, geometries.filter(g => visited.has(g.id)));
const borders = topojson.mesh(world, { type: 'GeometryCollection', geometries }, (a, b) => a !== b);

const attr = value => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const markers = places.map(place => {
  const [x, y] = projection([place.lng, place.lat]);
  if (!(x >= 0 && x <= WIDTH && y >= 0 && y <= HEIGHT)) throw new Error(`${place.id} projects outside the map`);
  return `<circle class="fp-pin" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${place.type === 'lived' ? 6 : 5}" ` +
    `data-id="${attr(place.id)}" data-type="${attr(place.type)}" data-name="${attr(place.name)}" data-date="${attr(place.date)}"/>`;
});

process.stdout.write([
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" preserveAspectRatio="xMidYMid meet" width="100%" height="100%">`,
  '<g id="countries">',
  `<path class="fp-land" d="${path(land)}"/>`,
  `<path class="fp-land-visited" d="${path(visitedLand)}"/>`,
  `<path class="fp-borders" d="${path(borders)}"/>`,
  '</g>',
  '<g id="markers">',
  ...markers,
  '</g>',
  '</svg>',
  '',
].join('\n'));

const xs = places.map(p => projection([p.lng, p.lat])[0]), ys = places.map(p => projection([p.lng, p.lat])[1]);
process.stderr.write(`countries with footprints: ${visited.size} (${[...visited].map(id => rawCountries.find(f => f.id === id).properties.name).join(', ')}); outside any country shape: ${offshore.join(', ') || 'none'}; footprint bounds x ${Math.min(...xs).toFixed(1)}..${Math.max(...xs).toFixed(1)}, y ${Math.min(...ys).toFixed(1)}..${Math.max(...ys).toFixed(1)}\n`);
