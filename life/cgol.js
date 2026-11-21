(function () {
  'use strict';

  const canvas = document.getElementById('cgol-canvas');
  const stage = document.getElementById('cgol-stage');
  const frame = document.getElementById('cgol-frame');
  const panel = document.getElementById('settings-panel');
  const panelToggle = document.getElementById('panel-toggle');
  const status = document.getElementById('status');
  const messages = JSON.parse(document.getElementById('cgol-messages').textContent);
  const context = canvas.getContext('2d', { alpha: false });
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
    zoom: readNumber('zoom', 36, 4, 200),
    frameMode: readChoice('frameMode', 'fullscreen', ['fullscreen', 'preview']),
    frameWidth: readNumber('frameWidth', 600, 200, 1600),
    frameHeight: readNumber('frameHeight', 150, 80, 1000),
    fitMode: readChoice('fitMode', 'contain', ['contain', 'adopt-aspect']),
    wrap: readBoolean('wrap', true),
    seed: readString('seed', 'genesis'),
    ashDensity: readNumber('ashDensity', 0.06, 0.005, 0.12),
    rule: readString('rule', 'B3/S23'),
    mask: '11111111',
    ticksPerSecond: readNumber('ticksPerSecond', reducedMotion ? 2 : 8, 1, 30),
    brushRadius: readNumber('brushRadius', 2, 0.5, 8),
    brushDensity: readNumber('brushDensity', 0.8, 0.05, 1),
    brushShape: readChoice('brushShape', 'disc', ['disc', 'ellipse']),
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
      if (key === 'wrap') value = value ? 'wrap' : 'dead';
      else if (key === 'invert') value = value ? '1' : '0';
      params.set(key, String(value));
    });
    window.history.replaceState(null, '', window.location.pathname + window.location.search + '#' + params.toString());
  }

  function setControlValues() {
    Object.keys(settings).forEach(function (key) {
      const input = document.getElementById(key);
      if (!input) return;
      if (input.type === 'checkbox') input.checked = settings[key];
      else if (key === 'wrap') input.value = settings.wrap ? 'wrap' : 'dead';
      else input.value = String(settings[key]);
    });
    document.querySelectorAll('.cgol-neighborhood input').forEach(function (input, index) {
      input.checked = settings.mask[index] === '1';
    });
    document.querySelectorAll('input[type="range"]').forEach(updateOutput);
    document.getElementById('rulePreset').value = settings.rule;
  }

  function updateOutput(eventOrInput) {
    const input = eventOrInput.target || eventOrInput;
    const output = document.getElementById(input.id + '-output');
    if (output) output.value = input.value;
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

  function seedAsh(target, width, height, seed) {
    const random = seededRandom(hashString(seed));
    const occupied = new Uint8Array(width * height);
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

    rows = Math.max(1, Math.min(settings.zoom, Math.floor(height * dpr)));
    cols = Math.max(1, Math.round((width / height) * rows));
    let proposedCellPx = Math.max(1, Math.floor((height * dpr) / rows));
    // Rounding the column count can overshoot a narrow viewport by part of one cell.
    proposedCellPx = Math.min(proposedCellPx, Math.max(1, Math.floor((width * dpr) / cols)));
    cellPx = proposedCellPx;

    const pixelWidth = cols * cellPx;
    const pixelHeight = rows * cellPx;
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
      if (settings.wrap) {
        nx = (nx + cols) % cols;
        ny = (ny + rows) % rows;
      } else if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) {
        continue;
      }
      total += cells[ny * cols + nx];
    }
    return total;
  }

  function stepSimulation() {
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
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const index = y * cols + x;
        if (!cells[index]) continue;
        context.fillRect(x * cellPx, y * cellPx, cellPx, cellPx);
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
      '  vec2 position = v_uv * u_grid;',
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
      render: function (pixels) {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, cols, rows, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, pixels);
        gl.uniform2f(gl.getUniformLocation(program, 'u_grid'), cols, rows);
        gl.uniform1f(gl.getUniformLocation(program, 'u_wrap'), settings.wrap ? 1 : 0);
        gl.uniform1f(gl.getUniformLocation(program, 'u_radius'), settings.blobRadius);
        gl.uniform1f(gl.getUniformLocation(program, 'u_threshold'), settings.blobThreshold);
        gl.uniform1f(gl.getUniformLocation(program, 'u_softness'), settings.blobSoftness);
        gl.uniform1f(gl.getUniformLocation(program, 'u_cellPx'), cellPx);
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

  function sampleField(x, y) {
    const gridX = x / cellPx;
    const gridY = y / cellPx;
    const homeX = Math.floor(gridX);
    const homeY = Math.floor(gridY);
    let field = 0;
    const radius = Math.max(0.1, settings.blobRadius);
    for (let oy = -2; oy <= 2; oy++) {
      for (let ox = -2; ox <= 2; ox++) {
        let sourceX = homeX + ox;
        let sourceY = homeY + oy;
        if (settings.wrap) {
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
    const step = Math.max(1, Math.floor(cellPx / 3));
    const sampleCols = Math.ceil(canvas.width / step) + 1;
    const sampleRows = Math.ceil(canvas.height / step) + 1;
    const field = new Float32Array(sampleCols * sampleRows);
    for (let y = 0; y < sampleRows; y++) {
      for (let x = 0; x < sampleCols; x++) {
        field[y * sampleCols + x] = sampleField(x * step, y * step);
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
      const pixels = new Uint8Array(cells.length);
      for (let i = 0; i < cells.length; i++) pixels[i] = cells[i] ? 255 : 0;
      webgl.render(pixels);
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
      const interval = 1000 / settings.ticksPerSecond;
      let steps = 0;
      while (accumulator >= interval && steps < 5) {
        stepSimulation();
        accumulator -= interval;
        steps++;
      }
      if (steps === 5) accumulator = 0;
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
        const shiftedX = ox + (settings.brushShape === 'ellipse' ? oy * 0.35 : 0);
        const inside = settings.brushShape === 'ellipse'
          ? ((shiftedX * shiftedX) / (radius * radius) + (oy * oy) / (radius * radius * 0.45)) <= 1
          : (ox * ox + oy * oy) <= radius * radius;
        if (!inside || Math.random() > settings.brushDensity) continue;
        let cellX = x + ox;
        let cellY = y + oy;
        if (settings.wrap) {
          cellX = (cellX + cols) % cols;
          cellY = (cellY + rows) % rows;
        } else if (cellX < 0 || cellX >= cols || cellY < 0 || cellY >= rows) {
          continue;
        }
        cells[cellY * cols + cellX] = 1;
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
    const point = {
      x: ((event.clientX - rect.left) / rect.width) * cols,
      y: ((event.clientY - rect.top) / rect.height) * rows,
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
        if (character === 'o') {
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
      if (width > 0 && height > 0) {
        for (const cell of pattern) {
          if (cell.x >= width || cell.y >= height) throw new Error('RLE pattern exceeds its declared dimensions.');
        }
      }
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

    cells.fill(0);
    nextCells.fill(0);
    const offsetX = Math.floor((cols - patternWidth) / 2);
    const offsetY = Math.floor((rows - patternHeight) / 2);
    parsed.pattern.forEach(function (cell) {
      const x = offsetX + cell.x;
      const y = offsetY + cell.y;
      if (x >= 0 && x < cols && y >= 0 && y < rows) cells[y * cols + x] = 1;
    });
    render();
    setStatus(clipped
      ? 'Pattern loaded but clipped: ' + filename + ' (' + patternWidth + ' x ' + patternHeight + ')'
      : 'Loaded pattern: ' + filename + ' (' + patternWidth + ' x ' + patternHeight + ')');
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

  function validateSnapshot(snapshot) {
    if (!snapshot || snapshot.format !== 'cgol' || snapshot.version !== 1) return null;
    if (!Number.isInteger(snapshot.rows) || !Number.isInteger(snapshot.cols)
      || snapshot.rows < 1 || snapshot.cols < 1 || snapshot.rows * snapshot.cols > 1000000) return null;
    if (!snapshot.settings || typeof snapshot.settings !== 'object' || Array.isArray(snapshot.settings)) return null;

    const savedSettings = {};
    for (const key of Object.keys(settings)) {
      const value = snapshot.settings[key];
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
      } else if (key === 'brushShape') {
        if (['disc', 'ellipse'].indexOf(value) === -1) return null;
        savedSettings[key] = value;
      } else if (key === 'renderMode') {
        if (['pixels', 'blobs'].indexOf(value) === -1) return null;
        savedSettings[key] = value;
      }
    }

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

  function restoreSnapshot(snapshot) {
    Object.keys(settings).forEach(function (key) {
      settings[key] = snapshot.settings[key];
    });
    setControlValues();
    setRules(settings.rule);
    syncMask();
    updateStageColor();
    setCanvasSize();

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

  function saveDefaults() {
    try {
      window.localStorage.setItem(DEFAULTS_STORAGE_KEY, JSON.stringify(settings));
      setStatus(messages.defaultsSaved);
    } catch (error) {
      console.error('Could not save CGOL defaults.', error);
      setStatus(messages.defaultsSaveFailed);
    }
  }

  function bindControls() {
    document.querySelectorAll('input[type="range"]').forEach(function (input) {
      input.addEventListener('input', function (event) {
        updateOutput(event);
        const value = Number(input.value);
        updateSettings(input.id, value);
        if (input.id === 'zoom') setCanvasSize();
      });
    });

    ['frameMode', 'fitMode', 'wrap', 'brushShape', 'renderMode'].forEach(function (key) {
      document.getElementById(key).addEventListener('change', function (event) {
        updateSettings(key, key === 'wrap' ? event.target.value === 'wrap' : event.target.value);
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

    document.getElementById('seed').addEventListener('change', function (event) {
      settings.seed = event.target.value || 'genesis';
      event.target.value = settings.seed;
      rebuildScene();
      syncHash();
    });
    document.getElementById('ashDensity').addEventListener('change', function () {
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
