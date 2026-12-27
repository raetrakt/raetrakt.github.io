(function () {
  'use strict';

  const canvas = document.getElementById('cgol-canvas');
  const stage = document.getElementById('cgol-stage');
  const frame = document.getElementById('cgol-frame');
  const panel = document.getElementById('settings-panel');
  const panelToggle = document.getElementById('panel-toggle');
  const status = document.getElementById('status');
  const messages = JSON.parse(document.getElementById('cgol-messages').textContent);
  const context = canvas.getContext('2d', { alpha: false, colorSpace: 'srgb' });
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const DEFAULTS_STORAGE_KEY = 'cgol-default-settings-v1';
  let defaultsLoadFailed = false;
  const savedDefaults = loadSavedDefaults();
  const offsets = [];

  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx !== 0 || dy !== 0) offsets.push({ x: dx, y: dy });
    }
  }

  const settings = {
    zoom: readNumber('zoom', 36, 4, 1000),
    frameMode: readChoice('frameMode', 'fullscreen', ['fullscreen', 'preview']),
    frameWidth: readNumber('frameWidth', 600, 200, 1600),
    frameHeight: readNumber('frameHeight', 150, 80, 1000),
    fitMode: readChoice('fitMode', 'contain', ['contain', 'adopt-aspect']),
    wrap: readEdges('wrap', 'wrap'),
    seed: readString('seed', 'genesis'),
    ashDensity: readNumber('ashDensity', 0.06, 0.005, 0.2),
    fill: readChoice('fill', 'ash', ['ash', 'soup']),
    loadedPatternAsh: readBoolean('loadedPatternAsh', false),
    rule: readString('rule', 'B3/S23'),
    mask: '11111111',
    ticksPerSecond: readNumber('ticksPerSecond', reducedMotion ? 5 : 30, 1, 240),
    brushRadius: readNumber('brushRadius', 2, 0.5, 8),
    brushDensity: readNumber('brushDensity', 0.8, 0.05, 1),
    brushEnabled: readBoolean('brushEnabled', true),
    renderMode: readChoice('renderMode', 'pixels', ['pixels', 'blobs']),
    blobRadius: readNumber('blobRadius', 0.4, 0.2, 0.6),
    blobThreshold: readNumber('blobThreshold', 0.55, 0.1, 1.5),
    blobSoftness: readNumber('blobSoftness', 1, 0.25, 3),
    bgColor: readColor('bgColor', '#101214'),
    cellColor: readColor('cellColor', '#e7f0e9'),
    invert: readBoolean('invert', false),
  };

  // These are visual weights, not census frequencies; the larger still lifes are intentionally common.
  const ashObjects = [
    { name: 'block', weight: 3, bitmap: '##/##' },
    { name: 'beehive', weight: 3, bitmap: '.##./#..#/.##.' },
    { name: 'loaf', weight: 2, bitmap: '.##./#..#/.#.#/..#.' },
    { name: 'boat', weight: 2, bitmap: '##./#.#/.#.' },
    { name: 'tub', weight: 1.5, bitmap: '.#./#.#/.#.' },
    { name: 'pond', weight: 2, bitmap: '.##./#..#/#..#/.##.' },
    { name: 'ship', weight: 2, bitmap: '##./#.#/.##' },
    { name: 'longboat', weight: 1.5, bitmap: '##../#.#./.#.#/..#.' },
    { name: 'ship_on_ship', weight: 2.5, bitmap: '....##/...#.#/...##./.##.../#.#.../##....' },
    { name: 'loaf_on_loaf', weight: 2.5, bitmap: '....##./...#..#/...#.#./.##.#../#..#.../#.#..../.#.....' },
    { name: 'mango', weight: 2.5, bitmap: '..##./.#..#/#..#./.##..' },
    { name: 'eater', weight: 2.5, bitmap: '..##/.#.#/.#../##..' },
    { name: 'longbarge', weight: 2, bitmap: '...#./..#.#/.#.#./#.#../.#...' },
    { name: 'paperclip', weight: 3, bitmap: '...##./.###.#/#....#/#.###./.##...' },
    { name: 'shillelagh', weight: 3, bitmap: '.##.#/#..##/##...' },
    { name: 'snake', weight: 2, bitmap: '##.#/#.##' },
    { name: 'big_S', weight: 3, bitmap: '.##..../#..#.../##.#.../...#.##/...#..#/....##.' },
    { name: 'pond_on_pond', weight: 3, bitmap: '....##./...#..#/...#..#/.##.##./#..#.../#..#.../.##....' },
    { name: 'integral_sign', weight: 2, bitmap: '...##/..#.#/..#../#.#../##...' },
    { name: 'barge', weight: 2, bitmap: '..#./.#.#/#.#./.#..' },
    { name: 'aircraft', weight: 2, bitmap: '..##/#..#/##..' },
    { name: 'longship', weight: 2, bitmap: '..##/.#.#/#.#./##..' },
    { name: 'boat_on_boat', weight: 2, bitmap: '....#./...#.#/...##./.##.../#.#.../.#....' },
    { name: 'trans-boat_with_tail', weight: 2, bitmap: '...##/..#.#/.#.#./.#.../##...' },
    { name: 'hat', weight: 2, bitmap: '##.##/.#.#./.#.#./..#..' },
    { name: 'ship_on_boat', weight: 2, bitmap: '....##/...#.#/...##./.##.../#.#.../.#....' },
    { name: 'very_longboat', weight: 2, bitmap: '...##/..#.#/.#.#./#.#../.#...' },
    { name: 'very_longship', weight: 2, bitmap: '...##/..#.#/.#.#./#.#../##...' },
    { name: 'sinking_ship', weight: 2, bitmap: '...##/..#.#/.#.../#..../##...' },
    { name: 'longsnake', weight: 2, bitmap: '##.../#.#.#/...##' },
  ];

  let rows = 0;
  let cols = 0;
  let cellPx = 0;
  // While set, the grid keeps a fixed size and the canvas shows a float number of rows of it, centred (see rowRamp).
  let smoothView = null;
  let pixelBuffer = new Uint8Array(0);
  let dpr = 1;
  let cells = new Uint8Array(0);
  let nextCells = new Uint8Array(0);
  let birthRule = new Uint8Array(9);
  let survivalRule = new Uint8Array(9);
  let maskOffsets = offsets.slice();
  let paused = false;
  let accumulator = 0;
  let lastFrameTime = 0;
  let frameId = 0;
  let resizeTimer = 0;
  let lastPointer = null;
  let pointerDown = false;
  const paintedCells = new Set();
  let webgl = null;

  function readString(key, fallback) {
    const value = readValue(key, fallback);
    return typeof value === 'string' ? value : fallback;
  }

  function readChoice(key, fallback, choices) {
    const value = readValue(key, fallback);
    return typeof value === 'string' && choices.indexOf(value) !== -1 ? value : fallback;
  }

  function readNumber(key, fallback, min, max) {
    const value = readValue(key, fallback);
    if (value === null || value === undefined || String(value).trim() === '') return fallback;
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
  }

  function readColor(key, fallback) {
    const value = readValue(key, fallback);
    return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
  }

  function readBoolean(key, fallback) {
    const value = readValue(key, fallback);
    if (typeof value === 'boolean') return value;
    if (value === '1' || value === 'true' || value === 'wrap') return true;
    if (value === '0' || value === 'false' || value === 'dead') return false;
    return fallback;
  }

  // Accepts the legacy boolean values from saved defaults and old links alongside the string choices.
  function readEdges(key, fallback) {
    const value = readValue(key, fallback);
    if (value === true || value === '1' || value === 'true') return 'wrap';
    if (value === false || value === '0' || value === 'false') return 'dead';
    return typeof value === 'string' && ['wrap', 'dead', 'extend'].indexOf(value) !== -1 ? value : fallback;
  }

  function readValue(key, fallback) {
    if (hash.has(key)) return hash.get(key);
    return Object.prototype.hasOwnProperty.call(savedDefaults, key) ? savedDefaults[key] : fallback;
  }

  function loadSavedDefaults() {
    try {
      const serialized = window.localStorage.getItem(DEFAULTS_STORAGE_KEY);
      if (!serialized) return {};
      const defaults = JSON.parse(serialized);
      if (!defaults || typeof defaults !== 'object' || Array.isArray(defaults)) {
        throw new Error('Saved CGOL defaults must be a settings object.');
      }
      return defaults;
    } catch (error) {
      defaultsLoadFailed = true;
      console.error('Could not load saved CGOL defaults.', error);
      return {};
    }
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function setStatus(message) {
    status.textContent = message;
  }

  function hashString(value) {
    let result = 2166136261;
    for (let i = 0; i < value.length; i++) {
      result ^= value.charCodeAt(i);
      result = Math.imul(result, 16777619);
    }
    return result >>> 0;
  }

  function seededRandom(seed) {
    let value = seed >>> 0;
    return function () {
      value += 0x6D2B79F5;
      let next = value;
      next = Math.imul(next ^ (next >>> 15), next | 1);
      next ^= next + Math.imul(next ^ (next >>> 7), next | 61);
      return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
    };
  }

  function parseRule(value) {
    const match = /^B([0-8]*)\/S([0-8]*)$/i.exec(value.trim());
    if (!match) return null;
    const birth = new Uint8Array(9);
    const survival = new Uint8Array(9);
    for (const count of match[1]) birth[Number(count)] = 1;
    for (const count of match[2]) survival[Number(count)] = 1;
    return { birth: birth, survival: survival };
  }

  function syncMask() {
    settings.mask = '11111111';
    maskOffsets = offsets.slice();
  }

  function syncHash() {
    const params = new URLSearchParams();
    Object.keys(settings).forEach(function (key) {
      let value = settings[key];
      if (key === 'invert') value = value ? '1' : '0';
      params.set(key, String(value));
    });
    window.history.replaceState(null, '', window.location.pathname + window.location.search + '#' + params.toString());
  }

  function setControlValues() {
    Object.keys(settings).forEach(function (key) {
      const input = document.getElementById(key);
      if (!input) return;
      if (input.type === 'checkbox') input.checked = settings[key];
      else input.value = String(settings[key]);
    });
    document.querySelectorAll('.cgol-neighborhood input').forEach(function (input, index) {
      input.checked = settings.mask[index] === '1';
    });
    document.querySelectorAll('input[type="range"]').forEach(updateOutput);
    document.getElementById('rulePreset').value = settings.rule;
    document.getElementById('bgColorHex').value = settings.bgColor.toUpperCase();
    document.getElementById('cellColorHex').value = settings.cellColor.toUpperCase();
  }

  function updateOutput(eventOrInput) {
    const input = eventOrInput.target || eventOrInput;
    const output = document.getElementById(input.id + '-output');
    if (output) output.value = input.value;
    const numberInput = document.getElementById(input.id + '-number');
    if (numberInput) numberInput.value = input.value;
  }

  function setRules(value) {
    const parsed = parseRule(value);
    if (!parsed) {
      setStatus(messages.invalidRule);
      return false;
    }
    settings.rule = value.toUpperCase();
    birthRule = parsed.birth;
    survivalRule = parsed.survival;
    document.getElementById('rule').value = settings.rule;
    document.getElementById('rulePreset').value = settings.rule;
    return true;
  }

  function parseBitmap(bitmap) {
    return bitmap.split('/').map(function (line) {
      return line.split('').map(function (cell) {
        return cell === '#' ? 1 : 0;
      });
    });
  }

  function transformPattern(pattern, rotate, reflect) {
    const transformed = [];
    pattern.forEach(function (line, y) {
      line.forEach(function (alive, x) {
        if (!alive) return;
        let nextX = reflect ? -x : x;
        let nextY = y;
        for (let turn = 0; turn < rotate; turn++) {
          const previousX = nextX;
          nextX = -nextY;
          nextY = previousX;
        }
        transformed.push({ x: nextX, y: nextY });
      });
    });
    const minX = Math.min.apply(null, transformed.map(function (cell) { return cell.x; }));
    const minY = Math.min.apply(null, transformed.map(function (cell) { return cell.y; }));
    transformed.forEach(function (cell) {
      cell.x -= minX;
      cell.y -= minY;
    });
    return {
      cells: transformed,
      width: Math.max.apply(null, transformed.map(function (cell) { return cell.x; })) + 1,
      height: Math.max.apply(null, transformed.map(function (cell) { return cell.y; })) + 1,
    };
  }

  function pickAshObject(random) {
    const total = ashObjects.reduce(function (sum, object) { return sum + object.weight; }, 0);
    let choice = random() * total;
    for (let i = 0; i < ashObjects.length; i++) {
      choice -= ashObjects[i].weight;
      if (choice <= 0) return ashObjects[i];
    }
    return ashObjects[0];
  }

  // Random soup: each cell is alive with probability ashDensity. Margin mode fills the margin too, as ash does.
  function seedSoup(target, width, height, seed) {
    const random = seededRandom(hashString(seed));
    const pad = settings.wrap === 'extend' ? edgeMargin : 0;
    const fullWidth = width + pad * 2;
    const full = new Uint8Array(fullWidth * (height + pad * 2));
    for (let i = 0; i < full.length; i++) full[i] = random() < settings.ashDensity ? 1 : 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) target[y * width + x] = full[(y + pad) * fullWidth + x + pad];
    }
    if (pad) pendingWorld = { key: fullWidth + 'x' + (height + pad * 2), data: full };
  }

  function seedAsh(target, width, height, seed) {
    if (settings.fill === 'soup') {
      seedSoup(target, width, height, seed);
      return;
    }
    const random = seededRandom(hashString(seed));
    // In margin mode, objects may overhang the grid edge. Their full shape is kept in a margin-sized array,
    // so the part outside the grid exists in the margin world and the visible part does not evolve alone.
    const overhang = settings.wrap === 'extend';
    const pad = overhang ? edgeMargin : 0;
    const fullWidth = width + pad * 2;
    const fullHeight = height + pad * 2;
    const occupied = new Uint8Array(fullWidth * fullHeight);
    const full = new Uint8Array(fullWidth * fullHeight);
    const clearance = 2; // Two dead cells keep neighboring patterns from interacting.
    let filled = 0;
    let attempts = 0;
    const targetCount = Math.floor(width * height * settings.ashDensity);
    const attemptLimit = Math.max(width * height * 16, 500);

    while (filled < targetCount && attempts < attemptLimit) {
      attempts++;
      const object = pickAshObject(random);
      const pattern = parseBitmap(object.bitmap);
      const transformed = transformPattern(pattern, Math.floor(random() * 4), random() < 0.5);
      if (transformed.width + clearance * 2 > width || transformed.height + clearance * 2 > height) continue;
      // Grid coordinates; they can be negative or past the edge when overhanging.
      const x = overhang
        ? Math.floor(random() * (width + transformed.width)) - transformed.width
        : clearance + Math.floor(random() * (width - transformed.width - clearance * 2 + 1));
      const y = overhang
        ? Math.floor(random() * (height + transformed.height)) - transformed.height
        : clearance + Math.floor(random() * (height - transformed.height - clearance * 2 + 1));
      const ex = x + pad;
      const ey = y + pad;
      let clear = true;
      for (let oy = -clearance; oy < transformed.height + clearance && clear; oy++) {
        for (let ox = -clearance; ox < transformed.width + clearance; ox++) {
          if (occupied[(ey + oy) * fullWidth + ex + ox]) {
            clear = false;
            break;
          }
        }
      }
      if (!clear) continue;
      transformed.cells.forEach(function (cell) {
        const index = (ey + cell.y) * fullWidth + ex + cell.x;
        occupied[index] = 1;
        full[index] = 1;
        const vx = x + cell.x;
        const vy = y + cell.y;
        if (vx >= 0 && vy >= 0 && vx < width && vy < height) {
          target[vy * width + vx] = 1;
          filled++;
        }
      });
    }
    if (overhang) pendingWorld = { key: fullWidth + 'x' + fullHeight, data: full };
  }

  function seedAshAroundPattern(target, width, height, seed, loadedCells) {
    const random = seededRandom(hashString(seed));
    const occupied = new Uint8Array(width * height);
    const clearance = 2;

    loadedCells.forEach(function (cell) {
      for (let oy = -clearance; oy <= clearance; oy++) {
        for (let ox = -clearance; ox <= clearance; ox++) {
          const x = cell.x + ox;
          const y = cell.y + oy;
          if (x >= 0 && x < width && y >= 0 && y < height) occupied[y * width + x] = 1;
        }
      }
    });

    let filled = 0;
    let attempts = 0;
    const availableCount = width * height - occupied.reduce(function (sum, value) { return sum + value; }, 0);
    const targetCount = Math.floor(Math.max(0, availableCount) * settings.ashDensity);
    const attemptLimit = Math.max(width * height * 16, 500);

    while (filled < targetCount && attempts < attemptLimit) {
      attempts++;
      const object = pickAshObject(random);
      const pattern = parseBitmap(object.bitmap);
      const transformed = transformPattern(pattern, Math.floor(random() * 4), random() < 0.5);
      if (transformed.width + clearance * 2 > width || transformed.height + clearance * 2 > height) continue;
      const x = clearance + Math.floor(random() * (width - transformed.width - clearance * 2 + 1));
      const y = clearance + Math.floor(random() * (height - transformed.height - clearance * 2 + 1));
      let clear = true;
      for (let oy = -clearance; oy < transformed.height + clearance && clear; oy++) {
        for (let ox = -clearance; ox < transformed.width + clearance; ox++) {
          if (occupied[(y + oy) * width + x + ox]) {
            clear = false;
            break;
          }
        }
      }
      if (!clear) continue;
      transformed.cells.forEach(function (cell) {
        const index = (y + cell.y) * width + x + cell.x;
        target[index] = 1;
        occupied[index] = 1;
        filled++;
      });
    }
  }

  function setCanvasSize() {
    const oldRows = rows;
    const oldCols = cols;
    const oldCells = cells;
    const viewportWidth = Math.max(1, window.innerWidth);
    const viewportHeight = Math.max(1, window.innerHeight);
    const width = settings.frameMode === 'preview'
      ? Math.min(settings.frameWidth, viewportWidth)
      : viewportWidth;
    const height = settings.frameMode === 'preview'
      ? Math.min(settings.frameHeight, viewportHeight)
      : viewportHeight;
    dpr = Math.min(2, window.devicePixelRatio || 1);

    let pixelWidth;
    let pixelHeight;
    if (smoothView) {
      rows = Math.max(1, settings.zoom);
      cols = Math.max(1, Math.round((width / height) * rows));
      pixelWidth = Math.max(1, Math.floor(width * dpr));
      pixelHeight = Math.max(1, Math.floor(height * dpr));
      cellPx = pixelHeight / smoothView.rows;
    } else {
      rows = Math.max(1, Math.min(settings.zoom, Math.floor(height * dpr)));
      cols = Math.max(1, Math.round((width / height) * rows));
      let proposedCellPx = Math.max(1, Math.floor((height * dpr) / rows));
      // Rounding the column count can overshoot a narrow viewport by part of one cell.
      proposedCellPx = Math.min(proposedCellPx, Math.max(1, Math.floor((width * dpr) / cols)));
      cellPx = proposedCellPx;
      pixelWidth = cols * cellPx;
      pixelHeight = rows * cellPx;
    }
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    canvas.style.width = (pixelWidth / dpr) + 'px';
    canvas.style.height = (pixelHeight / dpr) + 'px';
    stage.dataset.frameMode = settings.frameMode;
    frame.dataset.fitMode = settings.fitMode;
    frame.style.width = (settings.fitMode === 'adopt-aspect' ? pixelWidth / dpr : width) + 'px';
    frame.style.height = (settings.fitMode === 'adopt-aspect' ? pixelHeight / dpr : height) + 'px';

    const changed = oldRows !== rows || oldCols !== cols;
    if (changed || cells.length === 0) {
      cells = new Uint8Array(cols * rows);
      nextCells = new Uint8Array(cols * rows);
      seedAsh(cells, cols, rows, settings.seed + ':' + cols + 'x' + rows);
      if (oldCells.length > 0) {
        const copyRows = Math.min(oldRows, rows);
        const copyCols = Math.min(oldCols, cols);
        for (let y = 0; y < copyRows; y++) {
          for (let x = 0; x < copyCols; x++) {
            const nextIndex = y * cols + x;
            const oldIndex = y * oldCols + x;
            cells[nextIndex] = oldCells[oldIndex];
          }
        }
      }
    }

    if (webgl) webgl.resize(pixelWidth, pixelHeight);
    canvas.classList.toggle('is-pixels', settings.renderMode === 'pixels');
    canvas.classList.toggle('is-blobs', settings.renderMode === 'blobs');
  }

  function rebuildScene() {
    resetWorld();
    cells = new Uint8Array(cols * rows);
    nextCells = new Uint8Array(cols * rows);
    seedAsh(cells, cols, rows, settings.seed + ':' + cols + 'x' + rows);
    render();
  }

  function countNeighbors(index, x, y) {
    let total = 0;
    for (let i = 0; i < maskOffsets.length; i++) {
      let nx = x + maskOffsets[i].x;
      let ny = y + maskOffsets[i].y;
      if (settings.wrap === 'wrap') {
        nx = (nx + cols) % cols;
        ny = (ny + rows) % rows;
      } else if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) {
        continue;
      }
      total += cells[ny * cols + nx];
    }
    return total;
  }

  // Hidden band of cells past each visible edge. It keeps evolving between ticks, so patterns that
  // leave the view can return, and it is dead beyond the band.
  const edgeMargin = 200;
  let world = new Uint8Array(0);
  let worldNext = new Uint8Array(0);
  let worldKey = '';
  // Full margin-sized ash (see seedAsh), used as the initial world when the margin world is created.
  let pendingWorld = null;
  // Top-left of the visible area in world coordinates.
  let viewLeft = 0;
  let viewTop = 0;
  // The pattern and top-left position of the starting box while it can still be moved (before the first step).
  let startPlacement = null;
  // Row count ramp for patterns that grow the visible rows over time (see startPatterns).
  let rowRamp = null;

  function resetWorld() {
    worldKey = '';
    startPlacement = null;
    rowRamp = null;
    if (smoothView) {
      smoothView = null;
      setCanvasSize();
    }
  }

  // Pixels per cell and the grid position of the canvas's top-left corner.
  function viewMetrics() {
    if (!smoothView) return { scale: cellPx, left: 0, top: 0 };
    const scale = canvas.height / smoothView.rows;
    return {
      scale: scale,
      left: cols / 2 - canvas.width / scale / 2,
      top: rows / 2 - smoothView.rows / 2
    };
  }

  function stepExtendedSimulation() {
    const worldCols = cols + edgeMargin * 2;
    const worldRows = rows + edgeMargin * 2;
    const key = worldCols + 'x' + worldRows;
    if (worldKey !== key) {
      const seeded = pendingWorld && pendingWorld.key === key ? pendingWorld.data : null;
      world = seeded || new Uint8Array(worldCols * worldRows);
      pendingWorld = null;
      worldNext = new Uint8Array(worldCols * worldRows);
      worldKey = key;
      viewLeft = edgeMargin;
      viewTop = edgeMargin;
    }
    for (let y = 0; y < rows; y++) {
      world.set(cells.subarray(y * cols, (y + 1) * cols), (viewTop + y) * worldCols + viewLeft);
    }
    // Only the live bounding box (grown by the neighbourhood radius) can change, which keeps early steps cheap.
    let minX = worldCols;
    let maxX = -1;
    let minY = worldRows;
    let maxY = -1;
    for (let y = 0; y < worldRows; y++) {
      const base = y * worldCols;
      for (let x = 0; x < worldCols; x++) {
        if (!world[base + x]) continue;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        maxY = y;
      }
    }
    let reach = 1;
    for (let i = 0; i < maskOffsets.length; i++) {
      reach = Math.max(reach, Math.abs(maskOffsets[i].x), Math.abs(maskOffsets[i].y));
    }
    let startX = 0;
    let endX = worldCols - 1;
    let startY = 0;
    let endY = worldRows - 1;
    if (!birthRule[0]) {
      startX = Math.max(0, minX - reach);
      endX = Math.min(worldCols - 1, maxX + reach);
      startY = Math.max(0, minY - reach);
      endY = Math.min(worldRows - 1, maxY + reach);
    }
    worldNext.fill(0);
    for (let y = startY; y <= endY; y++) {
      for (let x = startX; x <= endX; x++) {
        let total = 0;
        for (let i = 0; i < maskOffsets.length; i++) {
          const nx = x + maskOffsets[i].x;
          const ny = y + maskOffsets[i].y;
          if (nx >= 0 && nx < worldCols && ny >= 0 && ny < worldRows) total += world[ny * worldCols + nx];
        }
        const index = y * worldCols + x;
        worldNext[index] = world[index] ? survivalRule[total] : birthRule[total];
      }
    }
    const previous = world;
    world = worldNext;
    worldNext = previous;
    for (let y = 0; y < rows; y++) {
      const base = (viewTop + y) * worldCols + viewLeft;
      cells.set(world.subarray(base, base + cols), y * cols);
    }
  }

  // Easing curves for the Multum ramp. Each is a cubic-bezier from (0,0) to (1,1), edited with the handles in the
  // settings panel. seconds is how long that curve takes to run.
  const rampCurves = {
    zoom: { x1: 0.42, y1: 0, x2: 0.58, y2: 1, seconds: 20 },
    speed: { x1: 0, y1: 0, x2: 1, y2: 1, seconds: 40 }
  };

  function bezierAxis(p1, p2, t) {
    const u = 1 - t;
    return 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t;
  }

  // Eased value for a linear progress x in [0, 1]: solves the bezier's x for t by bisection, then reads its y.
  function bezierEase(curve, x) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 40; i++) {
      const t = (lo + hi) / 2;
      if (bezierAxis(curve.x1, curve.x2, t) < x) lo = t;
      else hi = t;
    }
    return bezierAxis(curve.y1, curve.y2, (lo + hi) / 2);
  }

  function rampEase(curve) {
    return bezierEase(curve, Math.min(rowRamp.time / (curve.seconds * 1000), 1));
  }

  // Smooth zoom: the view rows follow the zoom curve from startRows to targetRows. Time-based, so it starts right
  // away, and it holds when paused.
  function applyRowRamp(elapsed) {
    const pattern = rowRamp.pattern;
    rowRamp.time += elapsed;
    const eased = rampEase(rampCurves.zoom);
    // Easing handles can overshoot, so keep the view within the grid.
    smoothView.rows = clamp(pattern.startRows + (pattern.targetRows - pattern.startRows) * eased, 4, pattern.rows);
  }

  // Steps per second moves geometrically from startTps to endTps along the speed curve.
  function currentTicksPerSecond() {
    if (!rowRamp) return settings.ticksPerSecond;
    const pattern = rowRamp.pattern;
    return clamp(pattern.startTps * Math.pow(pattern.endTps / pattern.startTps, rampEase(rampCurves.speed)), 0.1, 240);
  }

  function stepSimulation() {
    startPlacement = null;
    if (settings.wrap === 'extend') {
      stepExtendedSimulation();
      return;
    }
    worldKey = '';
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const index = y * cols + x;
        const neighbors = countNeighbors(index, x, y);
        nextCells[index] = cells[index] ? survivalRule[neighbors] : birthRule[neighbors];
      }
    }
    const previous = cells;
    cells = nextCells;
    nextCells = previous;
  }

  function colors() {
    return settings.invert
      ? { background: settings.cellColor, cell: settings.bgColor }
      : { background: settings.bgColor, cell: settings.cellColor };
  }

  function updateStageColor() {
    const palette = colors();
    stage.style.backgroundColor = palette.background;
    document.body.style.backgroundColor = palette.background;
  }

  function renderPixels() {
    const palette = colors();
    context.globalAlpha = 1;
    context.fillStyle = palette.background;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = palette.cell;
    const view = viewMetrics();
    const firstX = Math.max(0, Math.floor(view.left));
    const lastX = Math.min(cols, Math.ceil(view.left + canvas.width / view.scale));
    const firstY = Math.max(0, Math.floor(view.top));
    const lastY = Math.min(rows, Math.ceil(view.top + canvas.height / view.scale));
    for (let y = firstY; y < lastY; y++) {
      const top = Math.floor((y - view.top) * view.scale);
      const height = Math.ceil((y + 1 - view.top) * view.scale) - top;
      for (let x = firstX; x < lastX; x++) {
        if (!cells[y * cols + x]) continue;
        const left = Math.floor((x - view.left) * view.scale);
        context.fillRect(left, top, Math.ceil((x + 1 - view.left) * view.scale) - left, height);
      }
    }
    context.globalAlpha = 1;
  }

  function makeShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  function createWebGlRenderer() {
    const offscreen = document.createElement('canvas');
    let gl;
    try {
      gl = offscreen.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false });
    } catch (error) {
      return null;
    }
    if (!gl) return null;
    const vertexSource = [
      'attribute vec2 a_position;',
      'varying vec2 v_uv;',
      'void main() {',
      '  v_uv = vec2((a_position.x + 1.0) * 0.5, 1.0 - (a_position.y + 1.0) * 0.5);',
      '  gl_Position = vec4(a_position, 0.0, 1.0);',
      '}',
    ].join('\n');
    const fragmentSource = [
      'precision highp float;',
      'varying vec2 v_uv;',
      'uniform sampler2D u_state;',
      'uniform vec2 u_grid;',
      'uniform vec2 u_viewOrigin;',
      'uniform vec2 u_viewSpan;',
      'uniform float u_wrap;',
      'uniform float u_radius;',
      'uniform float u_threshold;',
      'uniform float u_softness;',
      'uniform float u_cellPx;',
      'uniform vec3 u_background;',
      'uniform vec3 u_cellColor;',
      'float getWeight(vec2 point) {',
      '  if (u_wrap > 0.5) {',
      '    point = mod(mod(point, u_grid) + u_grid, u_grid);',
      '  } else if (point.x < 0.0 || point.y < 0.0 || point.x >= u_grid.x || point.y >= u_grid.y) {',
      '    return 0.0;',
      '  }',
      '  return texture2D(u_state, (point + 0.5) / u_grid).r;',
      '}',
      'void main() {',
      '  vec2 position = u_viewOrigin + v_uv * u_viewSpan;',
      '  vec2 home = floor(position);',
      '  float field = 0.0;',
      '  for (int y = -2; y <= 2; y++) {',
      '    for (int x = -2; x <= 2; x++) {',
      '      vec2 offset = vec2(float(x), float(y));',
      '      vec2 center = home + offset + 0.5;',
      '      vec2 delta = position - center;',
      '      float radius = max(0.1, u_radius);',
      '      float weight = getWeight(home + offset);',
      '      field += weight * exp(-dot(delta, delta) / (2.0 * radius * radius));',
      '    }',
      '  }',
      '  float aa = max(0.0005, (1.0 / u_cellPx) * u_softness * 0.5);',
      '  float shape = smoothstep(u_threshold - aa, u_threshold + aa, field);',
      '  gl_FragColor = vec4(mix(u_background, u_cellColor, shape), 1.0);',
      '}',
    ].join('\n');
    const vertex = makeShader(gl, gl.VERTEX_SHADER, vertexSource);
    const fragment = makeShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
    if (!vertex || !fragment) return null;
    const program = gl.createProgram();
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const positionLocation = gl.getAttribLocation(program, 'a_position');
    gl.enableVertexAttribArray(positionLocation);
    gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);

    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(gl.getUniformLocation(program, 'u_state'), 0);

    return {
      resize: function (width, height) {
        offscreen.width = width;
        offscreen.height = height;
        gl.viewport(0, 0, width, height);
      },
      render: function (pixels, view) {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, cols, rows, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, pixels);
        gl.uniform2f(gl.getUniformLocation(program, 'u_grid'), cols, rows);
        gl.uniform2f(gl.getUniformLocation(program, 'u_viewOrigin'), view.left, view.top);
        gl.uniform2f(gl.getUniformLocation(program, 'u_viewSpan'), canvas.width / view.scale, canvas.height / view.scale);
        gl.uniform1f(gl.getUniformLocation(program, 'u_wrap'), settings.wrap === 'wrap' ? 1 : 0);
        gl.uniform1f(gl.getUniformLocation(program, 'u_radius'), settings.blobRadius);
        gl.uniform1f(gl.getUniformLocation(program, 'u_threshold'), settings.blobThreshold);
        gl.uniform1f(gl.getUniformLocation(program, 'u_softness'), settings.blobSoftness);
        gl.uniform1f(gl.getUniformLocation(program, 'u_cellPx'), view.scale);
        const palette = colors();
        gl.uniform3fv(gl.getUniformLocation(program, 'u_background'), colorVector(palette.background));
        gl.uniform3fv(gl.getUniformLocation(program, 'u_cellColor'), colorVector(palette.cell));
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        context.globalAlpha = 1;
        context.drawImage(offscreen, 0, 0);
      },
    };
  }

  function colorVector(color) {
    return [
      parseInt(color.slice(1, 3), 16) / 255,
      parseInt(color.slice(3, 5), 16) / 255,
      parseInt(color.slice(5, 7), 16) / 255,
    ];
  }

  function sampleField(x, y, view) {
    const gridX = view.left + x / view.scale;
    const gridY = view.top + y / view.scale;
    const homeX = Math.floor(gridX);
    const homeY = Math.floor(gridY);
    let field = 0;
    const radius = Math.max(0.1, settings.blobRadius);
    for (let oy = -2; oy <= 2; oy++) {
      for (let ox = -2; ox <= 2; ox++) {
        let sourceX = homeX + ox;
        let sourceY = homeY + oy;
        if (settings.wrap === 'wrap') {
          sourceX = (sourceX + cols) % cols;
          sourceY = (sourceY + rows) % rows;
        } else if (sourceX < 0 || sourceX >= cols || sourceY < 0 || sourceY >= rows) {
          continue;
        }
        const dx = gridX - (homeX + ox + 0.5);
        const dy = gridY - (homeY + oy + 0.5);
        field += cells[sourceY * cols + sourceX] * Math.exp(-(dx * dx + dy * dy) / (2 * radius * radius));
      }
    }
    return field;
  }

  function edgePoint(edge, x, y, step, values, threshold, keys) {
    let first;
    let second;
    let px;
    let py;
    let key;
    if (edge === 0) {
      first = values[0]; second = values[1];
      px = x + interpolate(first, second, threshold) * step; py = y;
      key = 'h:' + x + ':' + y;
    } else if (edge === 1) {
      first = values[1]; second = values[2];
      px = x + step; py = y + interpolate(first, second, threshold) * step;
      key = 'v:' + (x + step) + ':' + y;
    } else if (edge === 2) {
      first = values[3]; second = values[2];
      px = x + interpolate(first, second, threshold) * step; py = y + step;
      key = 'h:' + x + ':' + (y + step);
    } else {
      first = values[0]; second = values[3];
      px = x; py = y + interpolate(first, second, threshold) * step;
      key = 'v:' + x + ':' + y;
    }
    if (keys.has(key)) return keys.get(key);
    const point = { key: key, x: px, y: py };
    keys.set(key, point);
    return point;
  }

  function interpolate(first, second, threshold) {
    if (first === second) return 0.5;
    return clamp((threshold - first) / (second - first), 0, 1);
  }

  function drawContours(field, sampleCols, sampleRows, step, palette) {
    const threshold = settings.blobThreshold;
    const edgePairs = {
      1: [[3, 0]], 2: [[0, 1]], 3: [[3, 1]], 4: [[1, 2]],
      5: [[0, 1], [2, 3]], 6: [[0, 2]], 7: [[3, 2]], 8: [[2, 3]],
      9: [[0, 2]], 10: [[0, 3], [1, 2]], 11: [[1, 2]], 12: [[3, 1]],
      13: [[0, 1]], 14: [[3, 0]],
    };
    const segments = [];
    const pointCache = new Map();
    for (let y = 0; y < sampleRows - 1; y++) {
      for (let x = 0; x < sampleCols - 1; x++) {
        const index = y * sampleCols + x;
        const values = [field[index], field[index + 1], field[index + sampleCols + 1], field[index + sampleCols]];
        let code = 0;
        if (values[0] >= threshold) code |= 1;
        if (values[1] >= threshold) code |= 2;
        if (values[2] >= threshold) code |= 4;
        if (values[3] >= threshold) code |= 8;
        const pairs = edgePairs[code];
        if (!pairs) continue;
        pairs.forEach(function (pair) {
          segments.push({
            a: edgePoint(pair[0], x * step, y * step, step, values, threshold, pointCache),
            b: edgePoint(pair[1], x * step, y * step, step, values, threshold, pointCache),
            used: false,
          });
        });
      }
    }

    const adjacency = new Map();
    segments.forEach(function (segment, index) {
      [segment.a.key, segment.b.key].forEach(function (key) {
        if (!adjacency.has(key)) adjacency.set(key, []);
        adjacency.get(key).push(index);
      });
    });
    context.fillStyle = palette.cell;
    segments.forEach(function (segment, index) {
      if (segment.used) return;
      segment.used = true;
      const path = [segment.a, segment.b];
      const startKey = segment.a.key;
      let currentKey = segment.b.key;
      let guard = segments.length + 1;
      while (currentKey !== startKey && guard-- > 0) {
        const candidates = adjacency.get(currentKey) || [];
        let nextIndex = -1;
        for (let i = 0; i < candidates.length; i++) {
          if (!segments[candidates[i]].used) {
            nextIndex = candidates[i];
            break;
          }
        }
        if (nextIndex === -1) break;
        const next = segments[nextIndex];
        next.used = true;
        const point = next.a.key === currentKey ? next.b : next.a;
        path.push(point);
        currentKey = point.key;
      }
      if (path.length < 3) return;
      context.beginPath();
      const first = path[0];
      const last = path[path.length - 1];
      context.moveTo((first.x + last.x) / 2, (first.y + last.y) / 2);
      for (let i = 0; i < path.length; i++) {
        const current = path[i];
        const next = path[(i + 1) % path.length];
        context.quadraticCurveTo(current.x, current.y, (current.x + next.x) / 2, (current.y + next.y) / 2);
      }
      context.closePath();
      context.fill();
    });
  }

  function renderBlobFallback() {
    const palette = colors();
    context.globalAlpha = 1;
    context.fillStyle = palette.background;
    context.fillRect(0, 0, canvas.width, canvas.height);
    const view = viewMetrics();
    const step = Math.max(1, Math.floor(view.scale / 3));
    const sampleCols = Math.ceil(canvas.width / step) + 1;
    const sampleRows = Math.ceil(canvas.height / step) + 1;
    const field = new Float32Array(sampleCols * sampleRows);
    for (let y = 0; y < sampleRows; y++) {
      for (let x = 0; x < sampleCols; x++) {
        field[y * sampleCols + x] = sampleField(x * step, y * step, view);
      }
    }
    drawContours(field, sampleCols, sampleRows, step, palette);
  }

  function render() {
    if (settings.renderMode === 'pixels') {
      renderPixels();
      return;
    }
    if (webgl) {
      if (pixelBuffer.length !== cells.length) pixelBuffer = new Uint8Array(cells.length);
      for (let i = 0; i < cells.length; i++) pixelBuffer[i] = cells[i] ? 255 : 0;
      webgl.render(pixelBuffer, viewMetrics());
      return;
    }
    renderBlobFallback();
  }

  function animationFrame(time) {
    if (document.hidden) {
      frameId = 0;
      return;
    }
    if (!lastFrameTime) lastFrameTime = time;
    const elapsed = Math.min(100, time - lastFrameTime);
    lastFrameTime = time;
    if (!paused) {
      accumulator += elapsed;
      const interval = 1000 / currentTicksPerSecond();
      let steps = 0;
      while (accumulator >= interval && steps < 5) {
        stepSimulation();
        accumulator -= interval;
        steps++;
      }
      if (steps === 5) accumulator = 0;
      if (smoothView && rowRamp) applyRowRamp(elapsed);
    }
    render();
    frameId = window.requestAnimationFrame(animationFrame);
  }

  function scheduleResize() {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(function () {
      setCanvasSize();
      syncHash();
    }, 120);
  }

  function paintCell(x, y) {
    const radius = settings.brushRadius;
    const reach = Math.ceil(radius);
    for (let oy = -reach; oy <= reach; oy++) {
      for (let ox = -reach; ox <= reach; ox++) {
        const inside = (ox * ox + oy * oy) <= radius * radius;
        if (!inside || Math.random() > settings.brushDensity) continue;
        let cellX = x + ox;
        let cellY = y + oy;
        if (settings.wrap === 'wrap') {
          cellX = ((cellX % cols) + cols) % cols;
          cellY = ((cellY % rows) + rows) % rows;
        } else if (cellX < 0 || cellX >= cols || cellY < 0 || cellY >= rows) {
          continue;
        }
        const index = cellY * cols + cellX;
        if (paintedCells.has(index)) continue;
        cells[index] = cells[index] ? 0 : 1;
        paintedCells.add(index);
      }
    }
  }

  function paintAt(point) {
    const gx = clamp(Math.floor(point.x), 0, cols - 1);
    const gy = clamp(Math.floor(point.y), 0, rows - 1);
    paintCell(gx, gy);
  }

  function handlePointer(event) {
    if (!settings.brushEnabled) {
      lastPointer = null;
      return;
    }
    if (!pointerDown) return;
    const rect = canvas.getBoundingClientRect();
    const view = viewMetrics();
    const point = {
      x: view.left + ((event.clientX - rect.left) / rect.width) * (canvas.width / view.scale),
      y: view.top + ((event.clientY - rect.top) / rect.height) * (canvas.height / view.scale),
    };
    if (point.x < 0 || point.x > cols || point.y < 0 || point.y > rows) {
      lastPointer = null;
      return;
    }
    if (!lastPointer) {
      paintAt(point);
    } else {
      const dx = point.x - lastPointer.x;
      const dy = point.y - lastPointer.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      const steps = Math.max(1, Math.ceil(distance / 0.4));
      for (let i = 1; i <= steps; i++) {
        paintAt({ x: lastPointer.x + (dx * i) / steps, y: lastPointer.y + (dy * i) / steps });
      }
    }
    lastPointer = point;
  }

  function updateSettings(key, value) {
    settings[key] = value;
    syncHash();
  }

  function updateFitMode() {
    setCanvasSize();
    syncHash();
  }

  function reseed() {
    settings.seed = String(Date.now()) + '-' + Math.floor(Math.random() * 1000000);
    document.getElementById('seed').value = settings.seed;
    rebuildScene();
    syncHash();
    setStatus(messages.running);
  }

  function clearScene() {
    resetWorld();
    cells.fill(0);
    nextCells.fill(0);
    render();
  }

  function parsePatternText(text) {
    const lines = text.replace(/\r/g, '').split('\n');
    let rule = null;

    for (const line of lines) {
      const ruleMatch = /^#R\s*(B[0-8]*\/S[0-8]*)$/i.exec(line.trim());
      if (ruleMatch) rule = ruleMatch[1].toUpperCase();
    }

    if (lines.some(function (line) { return /^\s*x\s*=/.test(line); })) {
      let payload = '';
      let width = 0;
      let height = 0;
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const header = /^x\s*=\s*(\d+)\s*,\s*y\s*=\s*(\d+)(?:\s*,\s*rule\s*=\s*([^,\s]+))?/i.exec(trimmed);
        if (header) {
          width = Number(header[1]);
          height = Number(header[2]);
          if (header[3] && /^B[0-8]*\/S[0-8]*$/i.test(header[3])) rule = header[3].toUpperCase();
          continue;
        }
        if (trimmed[0] === '#') continue;
        payload += trimmed;
      }

      const pattern = [];
      let row = 0;
      let column = 0;
      let count = 0;
      let contentFound = false;
      for (let i = 0; i < payload.length; i++) {
        const character = payload[i];
        if (/^\d$/.test(character)) {
          count = count * 10 + Number(character);
          continue;
        }
        const repeat = count || 1;
        count = 0;
        if (character === 'o' || character === 'x' || character === 'y') {
          contentFound = true;
          for (let n = 0; n < repeat; n++) pattern.push({ x: column++, y: row });
        } else if (character === 'b' || character === '.') {
          column += repeat;
        } else if (character === '$') {
          row += repeat;
          column = 0;
        } else if (character === '!') {
          break;
        } else if (/\s/.test(character)) {
          continue;
        } else {
          throw new Error('Unsupported RLE character.');
        }
      }
      if (!contentFound) throw new Error('RLE pattern contains no live cells.');
      return { pattern: pattern, rule: rule };
    }

    if (lines.some(function (line) { return /^#Life\s+1\.06$/i.test(line.trim()); })) {
      const pattern = [];
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed[0] === '#') continue;
        const match = /^([+-]?\d+)\s+([+-]?\d+)$/.exec(trimmed);
        if (!match) throw new Error('Unsupported Life 1.06 format.');
        pattern.push({ x: Number(match[1]), y: Number(match[2]) });
      }
      if (!pattern.length) throw new Error('Pattern contains no live cells.');
      const minX = Math.min.apply(null, pattern.map(function (cell) { return cell.x; }));
      const minY = Math.min.apply(null, pattern.map(function (cell) { return cell.y; }));
      pattern.forEach(function (cell) { cell.x -= minX; cell.y -= minY; });
      return { pattern: pattern, rule: rule };
    }

    const pattern = [];
    let firstPatternRow = -1;
    for (let y = 0; y < lines.length; y++) {
      const line = lines[y];
      if (/^[#!]/.test(line.trim()) || line.trim() === '') continue;
      if (firstPatternRow === -1) firstPatternRow = y;
      for (let x = 0; x < line.length; x++) {
        if (line[x] === 'O' || line[x] === 'o') pattern.push({ x: x, y: y - firstPatternRow });
        else if (line[x] !== '.' && line[x] !== ' ') throw new Error('Unsupported .cells format.');
      }
    }
    if (!pattern.length) throw new Error('Pattern contains no live cells.');
    const minX = Math.min.apply(null, pattern.map(function (cell) { return cell.x; }));
    const minY = Math.min.apply(null, pattern.map(function (cell) { return cell.y; }));
    pattern.forEach(function (cell) { cell.x -= minX; cell.y -= minY; });
    return { pattern: pattern, rule: rule };
  }

  function loadPatternText(text, filename) {
    const parsed = parsePatternText(text);
    if (parsed.rule && setRules(parsed.rule)) syncHash();

    const patternWidth = 1 + Math.max.apply(null, parsed.pattern.map(function (cell) { return cell.x; }));
    const patternHeight = 1 + Math.max.apply(null, parsed.pattern.map(function (cell) { return cell.y; }));
    const clipped = patternWidth > cols || patternHeight > rows;

    resetWorld();
    cells.fill(0);
    nextCells.fill(0);
    const offsetX = Math.floor((cols - patternWidth) / 2);
    const offsetY = Math.floor((rows - patternHeight) / 2);
    const visibleLoadedCells = [];
    parsed.pattern.forEach(function (cell) {
      const x = offsetX + cell.x;
      const y = offsetY + cell.y;
      if (x >= 0 && x < cols && y >= 0 && y < rows) {
        cells[y * cols + x] = 1;
        visibleLoadedCells.push({ x: x, y: y });
      }
    });
    if (settings.loadedPatternAsh) {
      cells.fill(0);
      seedAshAroundPattern(cells, cols, rows, settings.seed + ':loaded:' + cols + 'x' + rows, visibleLoadedCells);
      visibleLoadedCells.forEach(function (cell) {
        cells[cell.y * cols + cell.x] = 1;
      });
    }
    render();
    setStatus(clipped
      ? 'Pattern loaded but clipped: ' + filename + ' (' + patternWidth + ' x ' + patternHeight + ')'
      : 'Loaded pattern: ' + filename + ' (' + patternWidth + ' x ' + patternHeight + ')');
  }

  // kok-scene:begin
  const kokSceneClearance = 2;
  const kokGalaxyRle = 'x = 9, y = 9, rule = B3/S23\n6o1b2o$6o1b2o$7b2o$2o5b2o$2o5b2o$2o5b2o$2o$2o1b6o$2o1b6o!';
  const kokSceneSideRle = 'x = 14, y = 18, rule = B3/S23\n2o12b$bo12b$bobo10b$2b2o10b$8bo5b$7b2o5b$8bo5b5$5bo8b$5b2o7b$5bo8b$10b\n2o2b$10bobob$12bo$12b2o!';
  const kokSceneMaxPeriod = 36;
  const kokSceneRows = 27;
  const kokSceneExtraRle = 'x = 8, y = 11, rule = B3/S23\n4bo$2b2obo$2o$bob2o$2bo2$5bo$3b2obo$6b2o$2bob2o$3bo!';

  function kokStepCells(live) {
    const counts = new Map();
    live.forEach(function (key) {
      const parts = key.split(',');
      const x = Number(parts[0]);
      const y = Number(parts[1]);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx || dy) {
            const neighbor = (x + dx) + ',' + (y + dy);
            counts.set(neighbor, (counts.get(neighbor) || 0) + 1);
          }
        }
      }
    });
    const next = new Set();
    counts.forEach(function (count, key) {
      if (count === 3 || (count === 2 && live.has(key))) next.add(key);
    });
    return next;
  }

  // Simulates one full period in isolation. The box is the union of every phase, so it is the
  // true extent the object occupies; non-repeating patterns return null.
  function kokDescribe(name, pattern, maxPeriod) {
    const start = new Set(pattern.map(function (cell) { return cell.x + ',' + cell.y; }));
    let live = start;
    let period = 0;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const seen = new Set();
    for (let generation = 1; generation <= maxPeriod; generation++) {
      live.forEach(function (key) {
        seen.add(key);
        const parts = key.split(',');
        minX = Math.min(minX, Number(parts[0]));
        maxX = Math.max(maxX, Number(parts[0]));
        minY = Math.min(minY, Number(parts[1]));
        maxY = Math.max(maxY, Number(parts[1]));
      });
      live = kokStepCells(live);
      if (live.size === start.size && Array.from(start).every(function (key) { return live.has(key); })) {
        period = generation;
        break;
      }
    }
    if (!period) return null;
    return {
      name: name,
      period: period,
      width: maxX - minX + 1,
      height: maxY - minY + 1,
      cells: pattern.map(function (cell) { return { x: cell.x - minX, y: cell.y - minY }; }),
      // Every cell the object occupies in any phase of its cycle.
      footprint: Array.from(seen).map(function (key) {
        const parts = key.split(',');
        return { x: Number(parts[0]) - minX, y: Number(parts[1]) - minY };
      }),
    };
  }

  function kokOrient(description, flipX, flipY, transpose) {
    const width = transpose ? description.height : description.width;
    const height = transpose ? description.width : description.height;
    function map(cell) {
      const x = transpose ? cell.y : cell.x;
      const y = transpose ? cell.x : cell.y;
      return { x: flipX ? width - 1 - x : x, y: flipY ? height - 1 - y : y };
    }
    return {
      name: description.name,
      period: description.period,
      width: width,
      height: height,
      cells: description.cells.map(map),
      footprint: description.footprint.map(map),
    };
  }

  // Lays out Kok's Galaxy in the centre with a mirrored 22P36 on each side and a mirrored pair of
  // 20P4 in the free space between them. Isolation is checked cell by cell against every phase of
  // every object: at least kokSceneClearance empty cells separate any two objects and the grid edge.
  function buildKokScene(columns, rowCount) {
    function insideSafeArea(box) {
      return box.left >= 0 && box.top >= 0 &&
        box.left + box.width <= columns &&
        box.top + box.height <= rowCount;
    }

    function isIsolated(piece, others) {
      const occupied = new Set();
      others.forEach(function (other) {
        other.footprint.forEach(function (cell) { occupied.add(cell.x + ',' + cell.y); });
      });
      return piece.footprint.every(function (cell) {
        for (let dy = -kokSceneClearance; dy <= kokSceneClearance; dy++) {
          for (let dx = -kokSceneClearance; dx <= kokSceneClearance; dx++) {
            if (occupied.has((cell.x + dx) + ',' + (cell.y + dy))) return false;
          }
        }
        return true;
      });
    }

    function acceptAll(pieces, base) {
      const accepted = base.slice();
      for (const piece of pieces) {
        if (!insideSafeArea(piece) || !isIsolated(piece, accepted)) return null;
        accepted.push(piece);
      }
      return accepted;
    }

    function place(description, left, top, flipX, flipY) {
      const oriented = kokOrient(description, flipX, flipY, false);
      function absolute(cell) { return { x: left + cell.x, y: top + cell.y }; }
      return {
        name: oriented.name,
        period: oriented.period,
        left: left,
        top: top,
        width: oriented.width,
        height: oriented.height,
        cells: oriented.cells.map(absolute),
        footprint: oriented.footprint.map(absolute),
      };
    }

    function findMirroredPair(description, base) {
      for (const transpose of [false, true]) {
        for (const flipY of [false, true]) {
          for (const flipX of [false, true]) {
            const oriented = kokOrient(description, flipX, flipY, transpose);
            for (let top = 0; top + oriented.height <= rowCount; top++) {
              for (let left = 0; left <= Math.floor(columns / 2); left++) {
                const accepted = acceptAll([
                  place(oriented, left, top, false, false),
                  place(oriented, columns - left - oriented.width, top, true, false),
                ], base);
                if (accepted) return accepted;
              }
            }
          }
        }
      }
      return null;
    }

    const galaxy = kokDescribe('kok-galaxy-p8', parsePatternText(kokGalaxyRle).pattern, kokSceneMaxPeriod);
    const side = kokDescribe('22p36', parsePatternText(kokSceneSideRle).pattern, kokSceneMaxPeriod);
    const extra = kokDescribe('20p4', parsePatternText(kokSceneExtraRle).pattern, kokSceneMaxPeriod);
    if (!galaxy || !side || !extra) return { cells: [], objects: [] };
    const galaxyLeft = Math.floor((columns - galaxy.width) / 2);
    const galaxyTop = Math.floor((rowCount - galaxy.height) / 2);
    // Flush to the left edge and, below, to the bottom edge. Cells beyond the grid are dead, so
    // touching the edge never changes how an object evolves.
    const sideLeft = 0;

    let objects = null;
    let fallback = null;
    for (let sideTop = rowCount - side.height; sideTop >= 0 && !objects; sideTop--) {
      const core = acceptAll([
        place(galaxy, galaxyLeft, galaxyTop, false, false),
        place(side, sideLeft, sideTop, false, false),
        place(side, columns - sideLeft - side.width, sideTop, true, false),
      ], []);
      if (!core) continue;
      if (!fallback) fallback = core;
      objects = findMirroredPair(extra, core);
    }
    objects = objects || fallback;
    if (!objects) return { cells: [], objects: [] };

    const cellList = [];
    objects.forEach(function (object) {
      object.cells.forEach(function (cell) { cellList.push(cell); });
    });
    return { cells: cellList, objects: objects };
  }
  // kok-scene:end

  function setVisibleRows(count) {
    if (settings.zoom === count) return;
    const zoomInput = document.getElementById('zoom');
    const zoomNumber = document.getElementById('zoom-number');
    updateSettings('zoom', count);
    if (zoomInput) {
      zoomInput.value = String(count);
      updateOutput(zoomInput);
    }
    if (zoomNumber) zoomNumber.value = String(count);
    setCanvasSize();
  }

  function loadKokWithAchimCorners() {
    // The scene is sized to fill a 48 x 27 (16:9) grid edge to edge, so switch the zoom to match.
    setVisibleRows(kokSceneRows);
    if (setRules('B3/S23')) syncHash();
    resetWorld();
    cells.fill(0);
    nextCells.fill(0);
    buildKokScene(cols, rows).cells.forEach(function (cell) {
      cells[cell.y * cols + cell.x] = 1;
    });
    render();
    setStatus('Loaded Kok\'s Galaxy with a mirrored 22P36 oscillator on each side.');
  }

  // Live cells relative to each pattern's starting bounding box (width x height).
  // Diehard's largest bounding box in any single generation is 14 x 14 (generation 92), which sets its rows.
  // Multum in parvo has no largest box (it keeps expanding), so its view starts at 16 rows and follows the live
  // pattern up to targetRows (a balanced composition, not the full lifetime extent). rows caps the grid size,
  // which is half of its 1905-row box at generation 3933.
  const startPatterns = {
    diehard: {
      label: 'Diehard',
      cells: [[6, 0], [0, 1], [1, 1], [1, 2], [5, 2], [6, 2], [7, 2]],
      width: 8,
      height: 3,
      rows: 14
    },
    multum: {
      label: 'Multum in parvo',
      cells: [[3, 0], [4, 0], [5, 0], [2, 1], [5, 1], [1, 2], [0, 3]],
      width: 6,
      height: 4,
      startRows: 7,
      rows: 100,
      rampCurves: true,
      targetRows: 40,
      startTps: 1,
      endTps: 80
    }
  };
  // Clears the grid and draws the starting pattern at startPlacement, kept inside the grid.
  function placeStartPattern() {
    const pattern = startPlacement.pattern;
    startPlacement.x = clamp(startPlacement.x, 0, Math.max(0, cols - pattern.width));
    startPlacement.y = clamp(startPlacement.y, 0, Math.max(0, rows - pattern.height));
    cells.fill(0);
    nextCells.fill(0);
    pattern.cells.forEach(function (cell) {
      const x = startPlacement.x + cell[0];
      const y = startPlacement.y + cell[1];
      if (x >= 0 && x < cols && y >= 0 && y < rows) cells[y * cols + x] = 1;
    });
    render();
  }

  function loadStartPattern(key) {
    const pattern = startPatterns[key];
    if (setRules('B3/S23')) syncHash();
    resetWorld();
    if (pattern.rampCurves) {
      // The grid stays at its final size and only the float view zooms out, so cells never shift.
      rowRamp = { pattern: pattern, time: 0 };
      smoothView = { rows: pattern.startRows };
      if (settings.zoom === pattern.rows) setCanvasSize();
    }
    setVisibleRows(pattern.rows);
    updateSettings('wrap', 'extend');
    document.getElementById('wrap').value = 'extend';
    startPlacement = {
      pattern: pattern,
      x: Math.floor((cols - pattern.width) / 2),
      y: Math.floor((rows - pattern.height) / 2)
    };
    placeStartPattern();
    setStatus('Loaded ' + pattern.label + ' (B3/S23). Arrows move it and Shift+Up/Down change rows until the first step.');
  }

  function resetScene() {
    rebuildScene();
    setStatus(messages.reset);
  }

  function togglePanel() {
    panel.hidden = !panel.hidden;
    panelToggle.setAttribute('aria-expanded', panel.hidden ? 'false' : 'true');
    panelToggle.textContent = panel.hidden ? messages.showSettings : messages.hideSettings;
  }

  function encodeCells(source) {
    const packed = new Uint8Array(Math.ceil(source.length / 8));
    for (let i = 0; i < source.length; i++) {
      if (source[i]) packed[i >> 3] |= 1 << (i & 7);
    }
    let binary = '';
    for (let i = 0; i < packed.length; i++) binary += String.fromCharCode(packed[i]);
    return btoa(binary);
  }

  function crc32(bytes) {
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) {
      crc ^= bytes[i];
      for (let bit = 0; bit < 8; bit++) {
        crc = (crc >>> 1) ^ ((crc & 1) ? 0xEDB88320 : 0);
      }
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  function makePngChunk(type, data) {
    const typeBytes = new TextEncoder().encode(type);
    const chunk = new Uint8Array(12 + data.length);
    const view = new DataView(chunk.buffer);
    view.setUint32(0, data.length);
    chunk.set(typeBytes, 4);
    chunk.set(data, 8);
    view.setUint32(8 + data.length, crc32(chunk.subarray(4, 8 + data.length)));
    return chunk;
  }

  function addPngMetadata(buffer, snapshot) {
    const png = new Uint8Array(buffer);
    const signature = [137, 80, 78, 71, 13, 10, 26, 10];
    if (signature.some(function (byte, index) { return png[index] !== byte; })) {
      throw new Error('Canvas did not produce a PNG.');
    }
    const view = new DataView(buffer);
    const headerLength = view.getUint32(8);
    if (String.fromCharCode.apply(null, png.subarray(12, 16)) !== 'IHDR' || headerLength !== 13) {
      throw new Error('PNG has no valid IHDR chunk.');
    }

    const prefix = new TextEncoder().encode('CGOL\0\0\0\0\0');
    const text = new TextEncoder().encode(JSON.stringify(snapshot));
    const data = new Uint8Array(prefix.length + text.length);
    data.set(prefix);
    data.set(text, prefix.length);
    const chunk = makePngChunk('iTXt', data);
    const insertionPoint = 8 + 12 + headerLength;
    return new Blob([png.subarray(0, insertionPoint), chunk, png.subarray(insertionPoint)], { type: 'image/png' });
  }

  function readPngMetadata(buffer) {
    const png = new Uint8Array(buffer);
    const signature = [137, 80, 78, 71, 13, 10, 26, 10];
    if (signature.some(function (byte, index) { return png[index] !== byte; })) return null;
    const view = new DataView(buffer);
    let offset = 8;
    while (offset + 12 <= png.length) {
      const length = view.getUint32(offset);
      if (length > png.length - offset - 12) return null;
      const type = String.fromCharCode.apply(null, png.subarray(offset + 4, offset + 8));
      if (type === 'iTXt') {
        const chunk = png.subarray(offset + 8, offset + 8 + length);
        const keywordEnd = chunk.indexOf(0);
        if (keywordEnd > 0 && String.fromCharCode.apply(null, chunk.subarray(0, keywordEnd)) === 'CGOL') {
          if (chunk[keywordEnd + 1] !== 0 || chunk[keywordEnd + 2] !== 0) return null;
          const languageEnd = chunk.indexOf(0, keywordEnd + 3);
          if (languageEnd < 0) return null;
          const translatedEnd = chunk.indexOf(0, languageEnd + 1);
          if (translatedEnd < 0) return null;
          const expectedCrc = view.getUint32(offset + 8 + length);
          if (crc32(png.subarray(offset + 4, offset + 8 + length)) !== expectedCrc) return null;
          return JSON.parse(new TextDecoder().decode(chunk.subarray(translatedEnd + 1)));
        }
      }
      offset += 12 + length;
      if (type === 'IEND') break;
    }
    return null;
  }

  // Returns a checked copy of a settings object, or null when a value is missing or out of range.
  function validateSettingValues(rawSettings) {
    if (!rawSettings || typeof rawSettings !== 'object' || Array.isArray(rawSettings)) return null;

    const savedSettings = {};
    for (const key of Object.keys(settings)) {
      const value = rawSettings[key];
      const current = settings[key];
      if (typeof current === 'number') {
        const input = document.getElementById(key);
        const number = Number(value);
        if (!Number.isFinite(number) || number < Number(input.min) || number > Number(input.max)) return null;
        savedSettings[key] = number;
      } else if (typeof current === 'boolean') {
        if (typeof value !== 'boolean') return null;
        savedSettings[key] = value;
      } else if (key === 'seed') {
        if (typeof value !== 'string' || value.length > 80) return null;
        savedSettings[key] = value;
      } else if (key === 'mask') {
        if (typeof value !== 'string' || !/^[01]{8}$/.test(value)) return null;
        savedSettings[key] = value;
      } else if (key === 'rule') {
        if (typeof value !== 'string' || !parseRule(value)) return null;
        savedSettings[key] = value.toUpperCase();
      } else if (key === 'bgColor' || key === 'cellColor') {
        if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) return null;
        savedSettings[key] = value;
      } else if (key === 'frameMode') {
        if (['fullscreen', 'preview'].indexOf(value) === -1) return null;
        savedSettings[key] = value;
      } else if (key === 'fitMode') {
        if (['contain', 'adopt-aspect'].indexOf(value) === -1) return null;
        savedSettings[key] = value;
      } else if (key === 'renderMode') {
        if (['pixels', 'blobs'].indexOf(value) === -1) return null;
        savedSettings[key] = value;
      }
    }

    return savedSettings;
  }

  function validateSnapshot(snapshot) {
    if (!snapshot || snapshot.format !== 'cgol' || snapshot.version !== 1) return null;
    if (!Number.isInteger(snapshot.rows) || !Number.isInteger(snapshot.cols)
      || snapshot.rows < 1 || snapshot.cols < 1 || snapshot.rows * snapshot.cols > 1000000) return null;
    const savedSettings = validateSettingValues(snapshot.settings);
    if (!savedSettings) return null;

    const cellCount = snapshot.rows * snapshot.cols;
    const packedLength = Math.ceil(cellCount / 8);
    if (typeof snapshot.cells !== 'string'
      || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(snapshot.cells)
      || snapshot.cells.length !== Math.ceil(packedLength / 3) * 4) return null;
    const binary = atob(snapshot.cells);
    if (binary.length !== packedLength) return null;
    const packed = Uint8Array.from(binary, function (character) { return character.charCodeAt(0); });
    const savedCells = new Uint8Array(cellCount);
    for (let i = 0; i < cellCount; i++) savedCells[i] = (packed[i >> 3] >> (i & 7)) & 1;
    return { settings: savedSettings, rows: snapshot.rows, cols: snapshot.cols, cells: savedCells };
  }

  // Applies checked settings to the controls and the stage.
  function applySettings(values) {
    Object.keys(settings).forEach(function (key) {
      settings[key] = values[key];
    });
    setControlValues();
    setRules(settings.rule);
    syncMask();
    updateStageColor();
    setCanvasSize();
  }

  function restoreSnapshot(snapshot) {
    applySettings(snapshot.settings);

    const sameSize = rows === snapshot.rows && cols === snapshot.cols;
    const restoredCells = new Uint8Array(cols * rows);
    const copyRows = Math.min(rows, snapshot.rows);
    const copyCols = Math.min(cols, snapshot.cols);
    for (let y = 0; y < copyRows; y++) {
      for (let x = 0; x < copyCols; x++) {
        restoredCells[y * cols + x] = snapshot.cells[y * snapshot.cols + x];
      }
    }
    cells = restoredCells;
    nextCells = new Uint8Array(cells.length);
    syncHash();
    render();
    setStatus(sameSize ? messages.restored : messages.restoredResized);
  }

  function filenamePart(value) {
    return String(value).normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32) || 'scene';
  }

  function pngFilename(savedSettings) {
    const now = new Date();
    const timestamp = [
      now.getUTCFullYear(),
      String(now.getUTCMonth() + 1).padStart(2, '0'),
      String(now.getUTCDate()).padStart(2, '0'),
      '-',
      String(now.getUTCHours()).padStart(2, '0'),
      String(now.getUTCMinutes()).padStart(2, '0'),
      String(now.getUTCSeconds()).padStart(2, '0'),
    ].join('');
    return [
      'cgol',
      filenamePart(savedSettings.seed),
      filenamePart(savedSettings.rule),
      savedSettings.zoom + 'rows',
      savedSettings.renderMode,
      timestamp,
    ].join('-') + '.png';
  }

  function savePng() {
    render();
    const snapshot = {
      format: 'cgol',
      version: 1,
      settings: Object.assign({}, settings),
      rows: rows,
      cols: cols,
      cells: encodeCells(cells),
    };
    canvas.toBlob(function (blob) {
      if (!blob) {
        setStatus(messages.saveFailed);
        return;
      }
      blob.arrayBuffer().then(function (buffer) {
        return addPngMetadata(buffer, snapshot);
      }).then(function (png) {
        const url = URL.createObjectURL(png);
        const link = document.createElement('a');
        link.href = url;
        link.download = pngFilename(snapshot.settings);
        link.click();
        window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        setStatus(messages.saved);
      }).catch(function (error) {
        console.error('Could not save CGOL PNG metadata.', error);
        setStatus(messages.saveFailed);
      });
    }, 'image/png');
  }

  function videoFilename(extension) {
    const now = new Date();
    const timestamp = [
      now.getUTCFullYear(),
      String(now.getUTCMonth() + 1).padStart(2, '0'),
      String(now.getUTCDate()).padStart(2, '0'),
      '-',
      String(now.getUTCHours()).padStart(2, '0'),
      String(now.getUTCMinutes()).padStart(2, '0'),
      String(now.getUTCSeconds()).padStart(2, '0'),
    ].join('');
    return 'cgol-' + filenamePart(settings.seed) + '-' + timestamp + '.' + extension;
  }

  function waitForVideoFrame(milliseconds) {
    return new Promise(function (resolve) {
      window.setTimeout(resolve, Math.max(0, milliseconds));
    });
  }

  async function exportVideo() {
    if (!canvas.captureStream || typeof window.MediaRecorder === 'undefined') {
      setStatus('Video export requires a browser with canvas recording support.');
      return;
    }

    const fpsInput = document.getElementById('exportFps');
    const durationInput = document.getElementById('exportDuration');
    const fps = Math.min(60, Math.max(1, Number(fpsInput.value) || 30));
    const duration = Math.min(3600, Math.max(1, Number(durationInput.value) || 10));
    const button = document.getElementById('export-video');

    // Records the canvas as it is rendered live, so the video matches what is on screen.
    const stream = canvas.captureStream(fps);
    const mimeTypes = [
      'video/mp4;codecs=avc1',
      'video/mp4',
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
    let mimeType = '';
    for (const candidate of mimeTypes) {
      if (window.MediaRecorder.isTypeSupported(candidate)) {
        mimeType = candidate;
        break;
      }
    }
    if (!mimeType) {
      stream.getTracks().forEach(function (track) { track.stop(); });
      setStatus('No supported MP4 or WebM video format is available.');
      return;
    }

    const chunks = [];
    const recorder = new window.MediaRecorder(stream, {
      mimeType: mimeType,
      videoBitsPerSecond: 20_000_000,
    });
    recorder.addEventListener('dataavailable', function (event) {
      if (event.data.size) chunks.push(event.data);
    });

    const stopped = new Promise(function (resolve) {
      recorder.addEventListener('stop', resolve, { once: true });
    });

    button.disabled = true;
    recorder.start(1000);
    const endTime = performance.now() + duration * 1000;

    try {
      while (performance.now() < endTime) {
        const remaining = Math.ceil((endTime - performance.now()) / 1000);
        setStatus('Recording video: ' + remaining + ' s left');
        await waitForVideoFrame(Math.min(1000, endTime - performance.now()));
      }
      recorder.stop();
      await stopped;

      const blob = new Blob(chunks, { type: mimeType });
      if (!blob.size) throw new Error('The encoder produced an empty video.');
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const extension = mimeType.indexOf('video/mp4') === 0 ? 'mp4' : 'webm';
      link.download = videoFilename(extension);
      link.click();
      window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      setStatus('Video exported');
    } catch (error) {
      console.error('Could not export CGOL video.', error);
      if (recorder.state !== 'inactive') recorder.stop();
      setStatus('Could not export the video.');
    } finally {
      stream.getTracks().forEach(function (track) { track.stop(); });
      button.disabled = false;
    }
  }

  // Everything that "Make current settings default" stores beyond settings: Multum ramp values, curves, and export.
  function extraDefaultsToSave() {
    const pattern = startPatterns.multum;
    return {
      startRows: pattern.startRows,
      targetRows: pattern.targetRows,
      startTps: pattern.startTps,
      endTps: pattern.endTps,
      zoom: Object.assign({}, rampCurves.zoom),
      speed: Object.assign({}, rampCurves.speed),
      exportFps: document.getElementById('exportFps').value,
      exportDuration: document.getElementById('exportDuration').value,
    };
  }

  // Sets Multum ramp values, ease curves and export options from a saved object. Values are clamped to their ranges.
  function applyExtras(saved) {
    if (!saved || typeof saved !== 'object') return;
    const pattern = startPatterns.multum;
    [['startRows', 4, 100], ['targetRows', 4, 100], ['startTps', 0.1, 240], ['endTps', 0.1, 240]].forEach(function (field) {
      const value = Number(saved[field[0]]);
      if (Number.isFinite(value)) pattern[field[0]] = clamp(value, field[1], field[2]);
    });
    const limits = { x1: [0, 1], x2: [0, 1], y1: [-0.3, 1.3], y2: [-0.3, 1.3], seconds: [0.5, 3600] };
    ['zoom', 'speed'].forEach(function (key) {
      if (!saved[key] || typeof saved[key] !== 'object') return;
      Object.keys(limits).forEach(function (field) {
        const value = Number(saved[key][field]);
        if (Number.isFinite(value)) rampCurves[key][field] = clamp(value, limits[field][0], limits[field][1]);
      });
    });
    ['exportFps', 'exportDuration'].forEach(function (id) {
      const value = Number(saved[id]);
      if (saved[id] !== undefined && Number.isFinite(value)) document.getElementById(id).value = String(value);
    });
  }

  function saveDefaults() {
    try {
      window.localStorage.setItem(DEFAULTS_STORAGE_KEY, JSON.stringify(Object.assign({}, settings, { extras: extraDefaultsToSave() })));
      setStatus(messages.defaultsSaved);
    } catch (error) {
      console.error('Could not save CGOL defaults.', error);
      setStatus(messages.defaultsSaveFailed);
    }
  }

  // The settings file holds the URL settings plus the Multum and export values. It is separate from PNG and MP4 files.
  function collectSettingsDocument() {
    return {
      format: 'cgol-settings',
      version: 1,
      settings: Object.assign({}, settings),
      extras: extraDefaultsToSave(),
    };
  }

  function saveSettingsFile() {
    const body = JSON.stringify(collectSettingsDocument(), null, 2) + '\n';
    const url = URL.createObjectURL(new Blob([body], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'cgol-settings-' + filenamePart(settings.seed) + '-' + filenamePart(settings.rule) + '.json';
    link.click();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    setStatus(messages.settingsSaved);
  }

  function loadSettingsText(text) {
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      parsed = null;
    }
    const values = parsed && parsed.format === 'cgol-settings' && parsed.version === 1
      ? validateSettingValues(parsed.settings)
      : null;
    if (!values) {
      setStatus(messages.settingsLoadFailed);
      return;
    }
    applySettings(values);
    applyExtras(parsed.extras);
    refreshRampUi();
    syncHash();
    resetScene();
    setStatus(messages.settingsLoaded);
  }

  // Draggable cubic-bezier editor. The handles move x in [0, 1] and y in [-0.3, 1.3] (a little overshoot is allowed).
  // SVG y runs downwards, so the value y is drawn as 1 - y.
  function createEaseEditor(container, curve) {
    const NS = 'http://www.w3.org/2000/svg';
    function el(tag, attrs) {
      const node = document.createElementNS(NS, tag);
      Object.keys(attrs).forEach(function (key) {
        node.setAttribute(key, attrs[key]);
      });
      return node;
    }
    const svg = el('svg', { viewBox: '-0.1 -0.4 1.2 1.8' });
    svg.style.width = '100%';
    svg.style.maxWidth = '200px';
    svg.style.height = 'auto';
    svg.style.display = 'block';
    svg.style.touchAction = 'none';
    svg.style.background = 'rgba(255, 255, 255, 0.04)';
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Easing curve editor, drag the two handles');
    const frame = el('rect', { x: 0, y: 0, width: 1, height: 1, fill: 'none', stroke: '#888', 'stroke-width': 0.01 });
    const guide = el('line', { x1: 0, y1: 1, x2: 1, y2: 0, stroke: '#888', 'stroke-width': 0.01, 'stroke-dasharray': '0.03 0.03' });
    const curvePath = el('path', { fill: 'none', stroke: '#e7f0e9', 'stroke-width': 0.03 });
    const line1 = el('line', { stroke: '#888', 'stroke-width': 0.01 });
    const line2 = el('line', { stroke: '#888', 'stroke-width': 0.01 });
    const handle1 = el('circle', { r: 0.05, fill: '#7fd1ae', cursor: 'grab' });
    const handle2 = el('circle', { r: 0.05, fill: '#7fd1ae', cursor: 'grab' });
    [frame, guide, line1, line2, curvePath, handle1, handle2].forEach(function (node) {
      svg.appendChild(node);
    });

    function draw() {
      const a = { x: curve.x1, y: 1 - curve.y1 };
      const b = { x: curve.x2, y: 1 - curve.y2 };
      curvePath.setAttribute('d', 'M0 1 C' + a.x + ' ' + a.y + ' ' + b.x + ' ' + b.y + ' 1 0');
      line1.setAttribute('x1', 0);
      line1.setAttribute('y1', 1);
      line1.setAttribute('x2', a.x);
      line1.setAttribute('y2', a.y);
      line2.setAttribute('x1', 1);
      line2.setAttribute('y1', 0);
      line2.setAttribute('x2', b.x);
      line2.setAttribute('y2', b.y);
      handle1.setAttribute('cx', a.x);
      handle1.setAttribute('cy', a.y);
      handle2.setAttribute('cx', b.x);
      handle2.setAttribute('cy', b.y);
    }

    let active = null;
    function startDrag(which, event) {
      event.preventDefault();
      active = which;
      svg.setPointerCapture(event.pointerId);
    }
    handle1.addEventListener('pointerdown', function (event) { startDrag('1', event); });
    handle2.addEventListener('pointerdown', function (event) { startDrag('2', event); });
    svg.addEventListener('pointermove', function (event) {
      if (!active) return;
      const point = svg.createSVGPoint();
      point.x = event.clientX;
      point.y = event.clientY;
      const local = point.matrixTransform(svg.getScreenCTM().inverse());
      const x = clamp(local.x, 0, 1);
      const y = clamp(1 - local.y, -0.3, 1.3);
      if (active === '1') {
        curve.x1 = x;
        curve.y1 = y;
      } else {
        curve.x2 = x;
        curve.y2 = y;
      }
      draw();
    });
    function stopDrag() {
      active = null;
    }
    svg.addEventListener('pointerup', stopDrag);
    svg.addEventListener('pointercancel', stopDrag);

    draw();
    container.appendChild(svg);
    return draw;
  }

  // Number inputs for the Multum start/end rows and tps. They edit the pattern directly, so a reload uses them.
  const rampNumberFields = [
    { id: 'rampStartRows', key: 'startRows', min: 4, max: 100 },
    { id: 'rampEndRows', key: 'targetRows', min: 4, max: 100 },
    { id: 'rampStartTps', key: 'startTps', min: 0.1, max: 240 },
    { id: 'rampEndTps', key: 'endTps', min: 0.1, max: 240 }
  ];
  function syncRampNumbers() {
    const pattern = startPatterns.multum;
    rampNumberFields.forEach(function (field) {
      document.getElementById(field.id).value = String(pattern[field.key]);
    });
  }
  function bindRampNumbers() {
    const pattern = startPatterns.multum;
    rampNumberFields.forEach(function (field) {
      const input = document.getElementById(field.id);
      input.min = String(field.min);
      input.max = String(field.max);
      input.addEventListener('input', function () {
        const value = Number(input.value);
        if (input.value !== '' && Number.isFinite(value)) pattern[field.key] = clamp(value, field.min, field.max);
      });
      input.addEventListener('change', function () {
        input.value = String(pattern[field.key]);
      });
    });
    syncRampNumbers();
  }

  // Ease editors redraw from their curve. A loaded settings file calls these to refresh the visible editors.
  const easeRedraws = [];
  function refreshRampUi() {
    syncRampNumbers();
    easeRedraws.forEach(function (redraw) { redraw(); });
    document.getElementById('zoomSeconds').value = String(rampCurves.zoom.seconds);
    document.getElementById('speedSeconds').value = String(rampCurves.speed.seconds);
  }

  function bindRampEditors() {
    applyExtras(savedDefaults.extras);
    easeRedraws.push(createEaseEditor(document.getElementById('zoomEase'), rampCurves.zoom));
    easeRedraws.push(createEaseEditor(document.getElementById('speedEase'), rampCurves.speed));
    bindRampNumbers();
    [['zoomSeconds', rampCurves.zoom], ['speedSeconds', rampCurves.speed]].forEach(function (pair) {
      const input = document.getElementById(pair[0]);
      const curve = pair[1];
      input.value = String(curve.seconds);
      input.addEventListener('input', function () {
        const value = Number(input.value);
        if (Number.isFinite(value) && value > 0) curve.seconds = value;
      });
    });
  }

  function bindControls() {
    bindRampEditors();
    document.querySelectorAll('input[type="range"]').forEach(function (input) {
      input.addEventListener('input', function (event) {
        updateOutput(event);
        const value = Number(input.value);
        updateSettings(input.id, value);
        if (input.id === 'zoom') setCanvasSize();
      });
      const numberInput = document.getElementById(input.id + '-number');
      if (!numberInput) return;
      numberInput.addEventListener('input', function (event) {
        const value = Number(event.target.value);
        const min = Number(input.min);
        const max = Number(input.max);
        if (!Number.isFinite(value) || value < min || value > max) return;
        input.value = String(value);
        updateOutput(input);
        updateSettings(input.id, value);
        if (input.id === 'zoom') setCanvasSize();
      });
      numberInput.addEventListener('change', function () {
        const value = Number(numberInput.value);
        const min = Number(input.min);
        const max = Number(input.max);
        if (!Number.isFinite(value) || value < min || value > max) {
          numberInput.value = input.value;
        }
      });
    });

    ['frameMode', 'fitMode', 'wrap', 'renderMode'].forEach(function (key) {
      document.getElementById(key).addEventListener('change', function (event) {
        updateSettings(key, event.target.value);
        if (key === 'frameMode' || key === 'fitMode' || key === 'renderMode') updateFitMode();
        if (key === 'renderMode') canvas.classList.toggle('is-pixels', settings.renderMode === 'pixels');
      });
    });

    ['frameWidth', 'frameHeight'].forEach(function (key) {
      const input = document.getElementById(key);
      input.addEventListener('input', function (event) {
        const value = Number(event.target.value);
        const min = Number(event.target.min);
        const max = Number(event.target.max);
        if (!Number.isFinite(value) || value < min || value > max) return;
        updateSettings(key, value);
        setCanvasSize();
      });
    });

    ['bgColor', 'cellColor'].forEach(function (key) {
      document.getElementById(key).addEventListener('input', function (event) {
        updateSettings(key, event.target.value);
        const hexInput = document.getElementById(key + 'Hex');
        if (hexInput) hexInput.value = event.target.value.toUpperCase();
        updateStageColor();
      });
      const hexInput = document.getElementById(key + 'Hex');
      hexInput.addEventListener('change', function (event) {
        let value = event.target.value.trim();
        if (/^#[0-9a-f]{3}$/i.test(value)) {
          value = '#' + value[1] + value[1] + value[2] + value[2] + value[3] + value[3];
        }
        if (!/^#[0-9a-f]{6}$/i.test(value)) {
          event.target.value = settings[key].toUpperCase();
          return;
        }
        value = value.toUpperCase();
        event.target.value = value;
        document.getElementById(key).value = value;
        updateSettings(key, value);
        updateStageColor();
      });
    });
    document.getElementById('invert').addEventListener('change', function (event) {
      updateSettings('invert', event.target.checked);
      updateStageColor();
    });
    document.getElementById('brushEnabled').addEventListener('change', function (event) {
      updateSettings('brushEnabled', event.target.checked);
    });
    document.getElementById('loadedPatternAsh').addEventListener('change', function (event) {
      updateSettings('loadedPatternAsh', event.target.checked);
    });

    document.getElementById('seed').addEventListener('change', function (event) {
      settings.seed = event.target.value || 'genesis';
      event.target.value = settings.seed;
      rebuildScene();
      syncHash();
    });
    document.getElementById('ashDensity').addEventListener('change', function () {
      rebuildScene();
    });
    document.getElementById('fill').addEventListener('change', function (event) {
      updateSettings('fill', event.target.value);
      rebuildScene();
    });
    document.getElementById('rule').addEventListener('change', function (event) {
      if (setRules(event.target.value)) syncHash();
      else event.target.value = settings.rule;
    });
    document.getElementById('rulePreset').addEventListener('change', function (event) {
      if (setRules(event.target.value)) syncHash();
    });

    document.querySelectorAll('.cgol-neighborhood input').forEach(function (input) {
      input.addEventListener('change', function () {
        syncMask();
        syncHash();
      });
    });

    document.getElementById('pause').addEventListener('click', function () {
      paused = !paused;
      this.textContent = paused ? messages.resumeLabel : messages.pauseLabel;
      setStatus(paused ? messages.paused : messages.running);
    });
    document.getElementById('step').addEventListener('click', function () {
      stepSimulation();
      render();
    });
    document.getElementById('reset-scene').addEventListener('click', resetScene);
    document.getElementById('reseed').addEventListener('click', reseed);
    document.getElementById('clear').addEventListener('click', clearScene);
    document.getElementById('make-defaults').addEventListener('click', saveDefaults);
    document.getElementById('save-png').addEventListener('click', savePng);
    document.getElementById('save-settings').addEventListener('click', saveSettingsFile);
    document.getElementById('export-video').addEventListener('click', exportVideo);
    document.getElementById('load-kok-corners').addEventListener('click', loadKokWithAchimCorners);
    document.getElementById('load-diehard').addEventListener('click', function () { loadStartPattern('diehard'); });
    document.getElementById('load-multum').addEventListener('click', function () { loadStartPattern('multum'); });
    const patternFile = document.getElementById('pattern-file');
    document.getElementById('load-pattern').addEventListener('click', function () {
      patternFile.click();
    });
    patternFile.addEventListener('change', function () {
      const file = patternFile.files && patternFile.files[0];
      if (!file) return;
      file.text().then(function (text) {
        loadPatternText(text, file.name);
      }).catch(function (error) {
        console.error('Could not load CGOL pattern.', error);
        setStatus(error.message && /^Unsupported|^RLE|^Pattern/.test(error.message)
          ? error.message
          : 'Could not load the pattern file.');
      });
      patternFile.value = '';
    });
    panelToggle.addEventListener('click', togglePanel);

    document.addEventListener('dragover', function (event) {
      if (event.dataTransfer && Array.prototype.indexOf.call(event.dataTransfer.types, 'Files') !== -1) {
        event.preventDefault();
      }
    });
    document.addEventListener('drop', function (event) {
      if (!event.dataTransfer || !event.dataTransfer.files.length) return;
      event.preventDefault();
      const file = event.dataTransfer.files[0];
      const extension = (file.name.split('.').pop() || '').toLowerCase();
      if (extension === 'json') {
        file.text().then(loadSettingsText).catch(function (error) {
          console.error('Could not load CGOL settings.', error);
          setStatus(messages.settingsLoadFailed);
        });
        return;
      }
      if (['cells', 'rle', 'lif', 'life', 'txt'].indexOf(extension) !== -1) {
        file.text().then(function (text) {
          loadPatternText(text, file.name);
        }).catch(function (error) {
          console.error('Could not load CGOL pattern.', error);
          setStatus(error.message || 'Could not load the pattern file.');
        });
        return;
      }
      file.arrayBuffer().then(function (buffer) {
        const snapshot = validateSnapshot(readPngMetadata(buffer));
        if (!snapshot) {
          setStatus(messages.restoreFailed);
          return;
        }
        restoreSnapshot(snapshot);
      }).catch(function (error) {
        console.error('Could not restore CGOL state from PNG.', error);
        setStatus(messages.restoreFailed);
      });
    });

    document.addEventListener('keydown', function (event) {
      if (event.key.toLowerCase() !== 'h' || event.altKey || event.ctrlKey || event.metaKey) return;
      const tagName = event.target && event.target.tagName ? event.target.tagName.toLowerCase() : '';
      if (tagName === 'input' || tagName === 'select' || tagName === 'textarea' || event.target.isContentEditable) return;
      togglePanel();
    });

    document.addEventListener('keydown', function (event) {
      if (!startPlacement || event.altKey || event.ctrlKey || event.metaKey) return;
      const tagName = event.target && event.target.tagName ? event.target.tagName.toLowerCase() : '';
      if (tagName === 'input' || tagName === 'select' || tagName === 'textarea' || event.target.isContentEditable) return;
      const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      const move = moves[event.key];
      if (!move) return;
      event.preventDefault();
      if (event.shiftKey) {
        if (move[0] !== 0) return;
        if (rowRamp) {
          const rowsNow = clamp(rowRamp.pattern.startRows + (move[1] < 0 ? 1 : -1), 4, rowRamp.pattern.rows);
          rowRamp.pattern.startRows = rowsNow;
          syncRampNumbers();
          smoothView.rows = rowsNow;
          render();
          return;
        }
        setVisibleRows(clamp(settings.zoom + (move[1] < 0 ? 1 : -1), 4, 1000));
        placeStartPattern();
        return;
      }
      startPlacement.x += move[0];
      startPlacement.y += move[1];
      placeStartPattern();
    });
  }

  const initialRule = parseRule(settings.rule);
  if (!initialRule) {
    settings.rule = 'B3/S23';
    birthRule = parseRule(settings.rule).birth;
    survivalRule = parseRule(settings.rule).survival;
  } else {
    birthRule = initialRule.birth;
    survivalRule = initialRule.survival;
  }
  setControlValues();
  syncMask();
  updateStageColor();
  webgl = createWebGlRenderer();
  setCanvasSize();
  if (defaultsLoadFailed) setStatus(messages.defaultsLoadFailed);
  else if (!webgl) setStatus(messages.webglFallback);
  else setStatus(messages.running);
  bindControls();
  syncHash();
  canvas.addEventListener('pointermove', handlePointer);
  canvas.addEventListener('pointerdown', function (event) {
    pointerDown = true;
    lastPointer = null;
    paintedCells.clear();
    if (event.pointerType !== 'mouse') canvas.setPointerCapture(event.pointerId);
    handlePointer(event);
  });
  canvas.addEventListener('pointerup', function () {
    pointerDown = false;
    lastPointer = null;
  });
  canvas.addEventListener('pointercancel', function () {
    pointerDown = false;
    lastPointer = null;
  });
  canvas.addEventListener('pointerleave', function () {
    lastPointer = null;
  });
  window.addEventListener('resize', scheduleResize);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      if (frameId) window.cancelAnimationFrame(frameId);
      frameId = 0;
      lastFrameTime = 0;
    } else if (!frameId) {
      lastFrameTime = 0;
      frameId = window.requestAnimationFrame(animationFrame);
    }
  });

  frameId = window.requestAnimationFrame(animationFrame);
})();
