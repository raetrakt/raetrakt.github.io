// Isolated test for the "Load Kok oscillator scene" layout: node life/kok-scene.test.js
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const source = fs.readFileSync(path.join(__dirname, 'cgol.js'), 'utf8').replace(/\r\n/g, '\n');

function slice(startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert(start >= 0 && end > start, 'missing ' + startMarker);
  return source.slice(start, end);
}

const parseSource = slice('function parsePatternText', '\n  }\n') + '\n  }\n';
const sceneSource = slice('// kok-scene:begin', '// kok-scene:end');
const buildScene = new Function(parseSource + sceneSource + '\nreturn { buildKokScene, kokSceneClearance };')();

// Grid size exactly as setCanvasSize() computes it for the 800x450 preview at the scene's 27 rows (dpr 1).
const width = 800;
const height = 450;
const rows = Math.max(1, Math.min(27, Math.floor(height)));
const cols = Math.max(1, Math.round((width / height) * rows));
assert.deepStrictEqual([cols, rows], [48, 27]);

const scene = buildScene.buildKokScene(cols, rows);
const clearance = buildScene.kokSceneClearance;
assert(clearance >= 2);
assert.deepStrictEqual(
  scene.objects.map(function (o) { return o.name; }),
  ['kok-galaxy-p8', '22p36', '22p36', '20p4', '20p4'],
  'expected Kok, two mirrored 22P36 and two mirrored 20P4'
);

// Independent B3/S23 stepper with dead edges.
function step(grid) {
  const next = new Uint8Array(cols * rows);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && nx < cols && ny >= 0 && ny < rows) n += grid[ny * cols + nx];
        }
      }
      const alive = grid[y * cols + x];
      next[y * cols + x] = n === 3 || (alive && n === 2) ? 1 : 0;
    }
  }
  return next;
}

function toGrid(cellList) {
  const grid = new Uint8Array(cols * rows);
  cellList.forEach(function (cell) {
    assert(cell.x >= 0 && cell.x < cols && cell.y >= 0 && cell.y < rows, 'cell outside grid');
    assert(!grid[cell.y * cols + cell.x], 'overlapping cells');
    grid[cell.y * cols + cell.x] = 1;
  });
  return grid;
}

// Only still lifes, p2, p4, p8; no blinkers or line patterns.
const allowedPeriods = new Set([1, 2, 4, 8, 36]);
scene.objects.forEach(function (object) {
  assert(allowedPeriods.has(object.period), object.name + ' has period ' + object.period);
  assert(!/blinker/i.test(object.name));
  assert(object.width > 1 && object.height > 1, object.name + ' is a line pattern');
});

// Clearance: any two objects' all-phase footprints are at least `clearance` empty cells apart.
// Cells beyond the grid are dead, so footprints only have to stay inside the grid.
const edges = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
scene.objects.forEach(function (a, i) {
  a.footprint.forEach(function (cell) {
    assert(cell.x >= 0 && cell.y >= 0 && cell.x < cols && cell.y < rows, a.name + ' leaves the grid');
    edges.left = Math.min(edges.left, cell.x);
    edges.right = Math.max(edges.right, cell.x);
    edges.top = Math.min(edges.top, cell.y);
    edges.bottom = Math.max(edges.bottom, cell.y);
  });
  scene.objects.slice(i + 1).forEach(function (b) {
    const occupied = new Set(b.footprint.map(function (cell) { return cell.x + ',' + cell.y; }));
    a.footprint.forEach(function (cell) {
      for (let dy = -clearance; dy <= clearance; dy++) {
        for (let dx = -clearance; dx <= clearance; dx++) {
          assert(!occupied.has((cell.x + dx) + ',' + (cell.y + dy)), a.name + ' too close to ' + b.name);
        }
      }
    });
  });
});

// The composition fills the grid edge to edge (no passepartout).
assert.deepStrictEqual(edges, { left: 0, right: cols - 1, top: 0, bottom: rows - 1 });

// Every live cell, in every generation, must lie inside some object's own footprint.
const objectOf = new Int32Array(cols * rows).fill(-1);
scene.objects.forEach(function (object, index) {
  object.footprint.forEach(function (cell) { objectOf[cell.y * cols + cell.x] = index; });
});

const initial = toGrid(scene.cells);
let grid = initial;
let previousSignature = null;
const populations = [];
const generations = 200;
let period = 0;
const objectPeriods = scene.objects.map(function (o) { return o.period; });
const scenePeriod = objectPeriods.reduce(function (a, b) {
  const gcd = function (m, n) { return n ? gcd(n, m % n) : m; };
  return a * b / gcd(a, b);
}, 1);

for (let generation = 0; generation <= generations; generation++) {
  let population = 0;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (!grid[y * cols + x]) continue;
      population++;
      assert(objectOf[y * cols + x] >= 0, 'cell escaped its footprint at generation ' + generation + ' (' + x + ',' + y + ')');
    }
  }
  populations.push(population);
  if (generation > 0 && !period && grid.every(function (v, i) { return v === initial[i]; })) period = generation;
  grid = step(grid);
}

assert.strictEqual(period, scenePeriod, 'scene should repeat exactly every ' + scenePeriod + ' generations');
for (let g = 0; g + scenePeriod < populations.length; g++) {
  assert.strictEqual(populations[g], populations[g + scenePeriod], 'population not periodic at ' + g);
}
let run = 1;
let longestRise = 1;
for (let g = 1; g < populations.length; g++) {
  run = populations[g] > populations[g - 1] ? run + 1 : 1;
  longestRise = Math.max(longestRise, run);
}
assert(longestRise <= scenePeriod, 'population rises for more than one period');
assert.strictEqual(Math.max.apply(null, populations), Math.max.apply(null, populations.slice(0, scenePeriod)));

const counts = {};
scene.objects.forEach(function (o) { counts[o.name] = (counts[o.name] || 0) + 1; });
console.log('grid ' + cols + 'x' + rows + ', objects ' + scene.objects.length + ', scene period ' + scenePeriod);
console.log(JSON.stringify(counts));
console.log('population min/max ' + Math.min.apply(null, populations) + '/' + Math.max.apply(null, populations) +
  ' over ' + generations + ' generations (first 16: ' + populations.slice(0, 16).join(',') + ')');

const art = [];
for (let y = 0; y < rows; y++) {
  let line = '';
  for (let x = 0; x < cols; x++) line += initial[y * cols + x] ? '#' : '.';
  art.push(line);
}
console.log(art.join('\n'));
console.log('PASS');
