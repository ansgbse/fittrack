/* FitTrack 5.2: local cardio drafts, split-speed stopwatch and saved history. */
(() => {
  'use strict';
  const HOUR = 3600000;
  const MAX_MS = 86400000;
  const MAX_SEGMENTS = 400;
  const METRICS = {
    treadmill: { title: 'Беговая дорожка', maxSpeed: 45, extras: { inclinePct: ['Наклон, %', -30, 45, 0.1] } },
    bike: { title: 'Велотренажёр', maxSpeed: 150, extras: { cadence: ['Каденс, об/мин', 0, 250, 1], resistance: ['Сопротивление', 0, 100, 0.1], watts: ['Мощность, Вт', 0, 3000, 1] } },
    elliptical: { title: 'Эллиптический тренажёр', maxSpeed: 90, extras: { cadence: ['Шагов в минуту', 0, 300, 1], resistance: ['Сопротивление', 0, 100, 0.1] } },
    rower: { title: 'Гребной тренажёр', maxSpeed: 70, extras: { strokeRate: ['Гребков в минуту', 0, 100, 1], watts: ['Мощность, Вт', 0, 3000, 1] } },
    cardio: { title: 'Другое кардио', maxSpeed: 150, extras: { resistance: ['Сопротивление', 0, 100, 0.1] } },
    running: { title: 'Бег', maxSpeed: 45, extras: {} },
    walking: { title: 'Ходьба', maxSpeed: 25, extras: {} }
  };
  const id = () => globalThis.crypto?.randomUUID?.() || `cardio-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const object = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const text = (value, max = 120) => typeof value === 'string' ? value.trim().slice(0, max) : '';
  const photoReferences = value => Array.isArray(value)
    ? [...new Set(value.filter(entry => typeof entry === 'string' && entry && entry.length <= 250))] : [];
  const optionalNumber = (raw, min = 0, max = Infinity) => {
    if ((typeof raw !== 'number' && typeof raw !== 'string') || String(raw).trim() === '') return null;
    const value = Number(raw);
    return Number.isFinite(value) && value >= min && value <= max ? value : null;
  };
  const boundedDuration = raw => Math.min(MAX_MS, Math.max(0, optionalNumber(raw) || 0));
  const rawTime = value => Number.isSafeInteger(value) && value >= 0 && value <= 8640000000000000 ? value : null;
  const nonempty = value => String(value ?? '').trim() !== '';
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  function localDay(ms = Date.now()) {
    const d = new Date(ms);
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(x => String(x).padStart(2, '0')).join('-');
  }
  function metricFor(record) {
    const r = object(record);
    if (typeof r.metric === 'string' && has(METRICS, r.metric)) return r.metric;
    const name = `${r.category || ''} ${r.type || ''} ${r.name || ''}`.toLowerCase();
    if (/бегов.+дорож|treadmill/.test(name)) return 'treadmill';
    if (/велосипед|велотренаж|\bbike\b|cycling/.test(name)) return 'bike';
    if (/эллипти|elliptical/.test(name)) return 'elliptical';
    if (/гребн|rower|rowing/.test(name)) return 'rower';
    if (/(^|\s)бег(?=\s|$)|running/.test(name)) return 'running';
    if (/ходьба|walking/.test(name)) return 'walking';
    return 'cardio';
  }
  function normalizeSegments(rows, type) {
    const limits = METRICS[type];
    return (Array.isArray(rows) ? rows : []).slice(-MAX_SEGMENTS).map(item => {
      const row = object(item);
      return {
        durationMs: boundedDuration(row.durationMs ?? (optionalNumber(row.seconds, 0, 86400) || 0) * 1000),
        speedKmh: optionalNumber(row.speedKmh ?? row.speed, 0, limits.maxSpeed),
        inclinePct: type === 'treadmill' ? optionalNumber(row.inclinePct ?? row.incline, -30, 45) : null
      };
    }).filter(row => row.durationMs > 0);
  }
  function normalizeExtras(source, type) {
    const raw = object(source);
    return Object.fromEntries(Object.entries(METRICS[type].extras).filter(([key]) => key !== 'inclinePct')
      .map(([key, [,min,max]]) => [key, optionalNumber(raw[key], min, max)]).filter(([,n]) => n !== null));
  }
  function normalizeEntry(source, fallbackDate = '') {
    if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
    const type = metricFor(source);
    const durationMs = boundedDuration(source.durationMs ?? (optionalNumber(source.durationSeconds, 0, 86400) || 0) * 1000);
    if (!durationMs) return null;
    const distanceKm = optionalNumber(source.distanceKm, 0, 3600);
    const distanceSource = distanceKm === null ? null : source.distanceSource === 'estimated' || source.approximate
      ? 'estimated' : 'manual';
    const speedKmh = optionalNumber(source.speedKmh, 0, METRICS[type].maxSpeed);
    const computedAverage = distanceKm === null ? null : distanceKm / (durationMs / HOUR);
    const averageSpeedKmh = optionalNumber(source.averageSpeedKmh ?? source.avgSpeed, 0, Infinity) ?? computedAverage;
    return {
      id: text(source.id) || id(),
      equipmentId: text(source.equipmentId),
      photoIds: photoReferences(source.photoIds),
      name: text(source.name, 100) || METRICS[type].title,
      metric: type,
      durationMs,
      distanceKm,
      distanceSource,
      speedKmh,
      averageSpeedKmh,
      paceMinKm: distanceKm > 0 ? durationMs / 60000 / distanceKm : null,
      inclinePct: type === 'treadmill' ? optionalNumber(source.inclinePct ?? source.incline, -30, 45) : null,
      parameters: normalizeExtras(source.parameters, type),
      segments: normalizeSegments(source.segments ?? source.intervals, type),
      notes: text(source.notes, 1000),
      date: datePattern.test(source.date || '') ? source.date : datePattern.test(fallbackDate || '') ? fallbackDate : localDay(),
      createdAt: rawTime(source.createdAt) ?? 0
    };
  }
  function blankLive(equipment, now = Date.now()) {
    const source = object(equipment);
    const metric = metricFor(source);
    return {
      id: id(), equipmentId: text(source.id), photoIds: photoReferences(source.photoIds), name: text(source.name, 100) || METRICS[metric].title,
      metric, createdAt: now, runningSince: null, segments: [], closedMs: 0, closedKm: 0, closedMissingMs: 0,
      speedKmh: null, inclinePct: null, speedInput: '', inclineInput: '',
      durationInput: '', distanceInput: '', averageInput: '', notes: '', parameterInput: {}
    };
  }
  function normalizeLive(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const metric = metricFor(raw);
    const { maxSpeed, extras } = METRICS[metric];
    const speedKmh = optionalNumber(raw.speedKmh, 0, maxSpeed);
    const inclinePct = metric === 'treadmill' ? optionalNumber(raw.inclinePct, -30, 45) : null;
    const field = (value, limit = 20) => typeof value === 'string' ? value.slice(0, limit) : typeof value === 'number' ? String(value).slice(0, limit) : '';
    const closedMs = boundedDuration(raw.closedMs);
    return {
      id: text(raw.id) || id(), equipmentId: text(raw.equipmentId), photoIds: photoReferences(raw.photoIds), name: text(raw.name, 100) || METRICS[metric].title, metric,
      createdAt: rawTime(raw.createdAt) ?? Date.now(),
      runningSince: rawTime(raw.runningSince),
      segments: normalizeSegments(raw.segments, metric),
      closedMs,
      closedKm: optionalNumber(raw.closedKm, 0, 3600) ?? 0,
      closedMissingMs: Math.min(closedMs, boundedDuration(raw.closedMissingMs)),
      speedKmh,
      inclinePct,
      speedInput: field(raw.speedInput ?? speedKmh),
      inclineInput: field(raw.inclineInput ?? inclinePct),
      durationInput: field(raw.durationInput),
      distanceInput: field(raw.distanceInput),
      averageInput: field(raw.averageInput),
      notes: typeof raw.notes === 'string' ? raw.notes.slice(0, 1000) : '',
      parameterInput: Object.fromEntries(Object.keys(extras).filter(key => key !== 'inclinePct').map(key => [key,field(object(raw.parameterInput)[key])]))
    };
  }
  function normalizeState(raw) {
    const source = object(raw);
    return { entries: (Array.isArray(source.entries) ? source.entries : []).map(entry => normalizeEntry(entry)).filter(Boolean), live: normalizeLive(source.live) };
  }
  function checkpointMs(live) {
    return Math.min(MAX_MS, live.closedMs + live.segments.reduce((sum, segment) => sum + segment.durationMs, 0));
  }
  function tailMs(live, now) {
    if (live.runningSince === null) return 0;
    return Math.max(0, Math.min(MAX_MS - checkpointMs(live), now - live.runningSince));
  }
  const kmFor = (ms, speed) => ms * speed / HOUR;
  function measure(live, now) {
    if (!live) return { durationMs:0, estimatedKm:null };
    let ms = Math.min(MAX_MS, live.closedMs);
    let knownKm = live.closedKm;
    let missingMs = live.closedMissingMs;
    for (const segment of [...live.segments, { durationMs: tailMs(live, now), speedKmh: live.speedKmh }]) {
      const length = Math.min(MAX_MS - ms, segment.durationMs);
      ms += length;
      if (segment.speedKmh === null) missingMs += length;
      else knownKm += kmFor(length, segment.speedKmh);
    }
    return { durationMs: ms, estimatedKm: ms > 0 && !missingMs ? knownKm : null };
  }
  function closeInterval(live, now, runningSince = null) {
    const durationMs = tailMs(live, now);
    if (!durationMs) return { ...live, runningSince };
    const newSegment = { durationMs, speedKmh: live.speedKmh, inclinePct: live.inclinePct };
    const segments = [...live.segments];
    const last = segments[segments.length - 1];
    if (last && last.speedKmh === newSegment.speedKmh && last.inclinePct === newSegment.inclinePct) {
      segments[segments.length - 1] = { ...last, durationMs: last.durationMs + durationMs };
    } else {
      segments.push(newSegment);
    }
    let { closedMs, closedKm, closedMissingMs } = live;
    while (segments.length > MAX_SEGMENTS) {
      const old = segments.shift();
      closedMs += old.durationMs;
      if (old.speedKmh === null) closedMissingMs += old.durationMs;
      else closedKm += kmFor(old.durationMs, old.speedKmh);
    }
    return { ...live, segments, closedMs, closedKm, closedMissingMs, runningSince };
  }
  function numericInputs(live) {
    const spec = METRICS[live.metric];
    return {
      duration: optionalNumber(live.durationInput, 1, 86400),
      distance: optionalNumber(live.distanceInput, 0, 3600),
      speed: optionalNumber(live.speedInput, 0, spec.maxSpeed),
      incline: optionalNumber(live.inclineInput, -30, 45),
      average: optionalNumber(live.averageInput, 0, spec.maxSpeed),
      extras: normalizeExtras(live.parameterInput, live.metric)
    };
  }
  function commitSpeed(live, now) {
    const { speed, incline } = numericInputs(live);
    if (speed === live.speedKmh && incline === live.inclinePct) return live;
    const next = live.runningSince === null ? live : closeInterval(live, now, now);
    return { ...next, speedKmh: speed, inclinePct: live.metric === 'treadmill' ? incline : null };
  }
  function computed(live, now) {
    const captured = measure(live, now);
    const n = numericInputs(live);
    const durationMs = n.duration === null ? captured.durationMs : Math.round(n.duration * 1000);
    let distance = n.distance, source = n.distance === null ? null : 'manual';
    if (distance === null) {
      if (captured.durationMs > 0) {
        distance = captured.estimatedKm;
      } else if (durationMs > 0 && n.speed !== null) {
        distance = kmFor(durationMs, n.speed);
      } else if (durationMs > 0 && n.average !== null) {
        distance = kmFor(durationMs, n.average);
      }
      if (distance !== null) source = 'estimated';
    }
    const average = n.average ?? (distance !== null && durationMs > 0 ? distance / (durationMs / HOUR) : null);
    return { ...n, durationMs, capturedMs: captured.durationMs, distance, source, average, pace: distance > 0 ? durationMs / 60000 / distance : null };
  }
  function complete(live, now) {
    const item = closeInterval(commitSpeed(normalizeLive(live), now), now);
    const n = computed(item, now);
    if (nonempty(item.durationInput) && n.duration === null) throw new RangeError('Продолжительность должна быть от 1 до 86 400 секунд.');
    if (nonempty(item.distanceInput) && numericInputs(item).distance === null) throw new RangeError('Проверь расстояние.');
    if (nonempty(item.speedInput) && n.speed === null) throw new RangeError('Проверь введённую скорость.');
    if (nonempty(item.inclineInput) && n.incline === null) throw new RangeError('Проверь наклон.');
    if (nonempty(item.averageInput) && numericInputs(item).average === null) throw new RangeError('Проверь среднюю скорость.');
    for (const [key, value] of Object.entries(item.parameterInput)) {
      if (nonempty(value) && !has(n.extras, key)) throw new RangeError(`Проверь поле «${METRICS[item.metric].extras[key][0]}».`);
    }
    if (n.durationMs < 1000) throw new RangeError('Запусти секундомер или введи не менее одной секунды с экрана тренажёра.');
    return normalizeEntry({
      id:item.id, equipmentId:item.equipmentId, photoIds:item.photoIds, name:item.name, metric:item.metric,
      durationMs:n.durationMs, distanceKm:n.distance, distanceSource:n.source,
      speedKmh:n.speed, averageSpeedKmh:n.average, inclinePct:n.incline, parameters:n.extras,
      segments:item.segments, notes:item.notes, createdAt:item.createdAt, date:localDay(item.createdAt)
    });
  }
  function el(tag, className = '', content = '') {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== '') node.textContent = content;
    return node;
  }
  function btn(label, onClick, primary = false) {
    const button = el('button', `button ${primary ? 'button-primary' : 'button-outline'}`, label);
    button.type = 'button';
    button.addEventListener('click', onClick);
    return button;
  }
  function field(label, key, value, { min, max, step = 0.1, placeholder = '', multiline = false } = {}) {
    const wrapper = el('label', 'ft52-cardio-field');
    wrapper.append(el('span', '', label));
    const input = el(multiline ? 'textarea' : 'input');
    input.dataset.cardioField = key;
    input.placeholder = placeholder;
    if (multiline) input.maxLength = 1000;
    else {
      input.type = 'number';
      input.inputMode = step === 1 ? 'numeric' : 'decimal';
      input.min = String(min ?? 0);
      if (max !== undefined) input.max = String(max);
      input.step = String(step);
    }
    input.value = value ?? '';
    wrapper.append(input);
    return wrapper;
  }
  const clock = ms => {
    const seconds = Math.floor(ms / 1000);
    return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
  };
  const number = (n, decimals = 2) => Number(n).toLocaleString('ru-RU', { maximumFractionDigits: decimals });
  const pace = minuteValue => {
    if (!Number.isFinite(minuteValue) || minuteValue < 0) return '—';
    const seconds = Math.round(minuteValue * 60);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} мин/км`;
  };
  function mount(container, options) {
    const {getState, update, notify = () => {}, canStart = () => true, onPreview = (live, parent) => {
      if (!globalThis.FitTrackEquipment?.thumbnail) return;
      const image = el('img','ft52-cardio-thumb');
      image.alt = '';
      image.hidden = true;
      parent.append(image);
      globalThis.FitTrackEquipment.thumbnail(live.photoIds.length ? live : live.equipmentId,image)
        .then(loaded => { if (loaded) image.hidden = false; })
        .catch(() => {});
    }, now = () => Date.now()} = options;
    let timer = null, clockNodes = null;
    const read = () => normalizeState(getState());
    function write(next, repaint = false) {
      const success = update(next);
      if (success === false) {
        notify('Не удалось записать черновик кардио. Проверь свободное место.');
        return false;
      }
      if (repaint) render();
      else refresh();
      return true;
    }
    function addEquipment(equipment) {
      const state = read();
      if (state.live) {
        notify('Сначала сохрани или убери открытую кардио-запись.');
        if (typeof container.scrollIntoView === 'function') container.scrollIntoView({ block:'nearest' });
        return false;
      }
      const written = write({ ...state, live:blankLive(equipment, now()) }, true);
      if (written && typeof container.scrollIntoView === 'function') container.scrollIntoView({ block:'nearest' });
      return written;
    }
    function pauseLive() {
      const state = read();
      if (!state.live || state.live.runningSince === null) return true;
      return write({ ...state, live:closeInterval(commitSpeed(state.live, now()), now()) }, true);
    }
    function finishLive() {
      const state = read();
      if (!state.live) return true;
      try {
        const entry = complete(state.live, now());
        if (!write({ entries:[...state.entries, entry], live:null }, true)) return false;
        notify('Кардио добавлено к тренировке.');
        return true;
      } catch (error) {
        notify(error instanceof RangeError ? error.message : 'Не удалось сохранить кардио-запись.');
        if (typeof container.scrollIntoView === 'function') container.scrollIntoView({ block:'nearest' });
        return false;
      }
    }
    function start() {
      const state = read();
      if (!state.live || state.live.runningSince !== null) return;
      if (!canStart()) { notify('Сначала продолжи общую тренировку.'); return; }
      const live = commitSpeed(state.live, now());
      if (checkpointMs(live) >= MAX_MS) {
        notify('Достигнут предел секундомера — 24 часа.');
        return;
      }
      write({ ...state, live:{...live, runningSince:now()} }, true);
    }
    function refresh() {
      if (!clockNodes) return;
      const {live} = read();
      if (!live) { clearInterval(timer); timer = null; return; }
      const m = computed(live, now());
      const setText = (node,value) => { if (node.textContent !== value) node.textContent = value; };
      setText(clockNodes.watch, clock(m.capturedMs));
      setText(clockNodes.distance, m.distance === null ? '—' : `${m.source === 'estimated' ? '≈ ' : ''}${number(m.distance, 3)} км`);
      setText(clockNodes.average, m.average === null ? '—' : `${number(m.average, 1)} км/ч`);
      setText(clockNodes.pace, pace(m.pace));
      if (live.metric === 'treadmill') {
        const info = m.source === 'manual' ? 'Расстояние взято с экрана тренажёра (введено вручную).'
          : m.source === 'estimated' ? (m.capturedMs ? 'Приблизительное расстояние по интервалам скорости. Это не показание дорожки.' : 'Приблизительное расстояние по введённым времени и скорости. Это не показание дорожки.')
          : 'Для оценки укажи скорость во всех интервалах или введи расстояние с экрана.';
        setText(clockNodes.explain, info);
        if (clockNodes.intervals) {
          const visible = live.segments.slice(-8);
          const signature = JSON.stringify([live.closedMs,live.segments.length,visible]);
          if (signature !== clockNodes.splitSignature) {
            clockNodes.splitSignature = signature;
            const list = clockNodes.intervals.querySelector('ol');
            const total = live.segments.length;
            clockNodes.intervals.hidden = !total;
            list.replaceChildren(...visible.map((row,index) => el('li','',
              `${total - visible.length + index + 1}. ${clock(row.durationMs)} · ${row.speedKmh === null ? 'скорость не указана' : number(row.speedKmh,1) + ' км/ч'}${row.inclinePct === null ? '' : ' · наклон ' + number(row.inclinePct,1) + '%'}`)));
          }
        }
      } else {
        setText(clockNodes.explain, m.source === 'estimated' ? 'Приблизительное расстояние. Для точной записи введи показание тренажёра.' : '');
      }
    }
    function render() {
      clearInterval(timer);
      timer = null;
      clockNodes = null;
      const state = read();
      const section = el('section', 'panel ft52-cardio');
      const heading = el('div', 'ft52-cardio-head');
      heading.append(el('h2', '', 'Кардио'));
      if (state.entries.length) heading.append(el('span','muted', `Добавлено: ${state.entries.length}`));
      section.append(heading);
      if (!state.live) {
        const starter = el('div', 'ft52-cardio-actions');
        const type = el('select', 'ft52-cardio-type');
        type.setAttribute('aria-label','Вид кардио');
        Object.entries(METRICS).forEach(([key,spec]) => {
          const option = el('option','',spec.title);
          option.value = key;
          type.append(option);
        });
        starter.append(type,btn('＋ Добавить кардио',() => addEquipment({ metric:type.value })));
        section.append(starter);
      }
      if (state.live) {
        const live = state.live;
        const spec = METRICS[live.metric];
        const liveWrap = el('div', 'ft52-cardio-live');
        const title = el('div', 'ft52-cardio-live-title');
        title.append(el('h3', '', live.name));
        if ((live.equipmentId || live.photoIds.length) && onPreview) onPreview(live, title);
        const running = live.runningSince !== null;
        const status = el('span','muted',running ? 'Идёт' : checkpointMs(live) > 0 ? 'Пауза' : 'Не запущен');
        const watch = el('time','ft52-cardio-watch','00:00:00');
        watch.setAttribute('aria-label','Секундомер кардио');
        const timing = el('div','ft52-cardio-timing');
        timing.append(watch,status);
        const primary = running ? btn('Пауза',pauseLive) : btn(checkpointMs(live) > 0 ? 'Продолжить' : 'Старт',start,true);
        const controls = el('div','ft52-cardio-actions');
        controls.append(primary,btn('Завершить кардио',finishLive));
        const grid = el('div', 'ft52-cardio-fields');
        grid.append(field('Скорость, км/ч','speedInput',live.speedInput,{ max:spec.maxSpeed }),
          field('Время по экрану, сек','durationInput',live.durationInput,{ min:1,max:86400,step:1,placeholder:'По секундомеру' }),
          field('Расстояние по экрану, км','distanceInput',live.distanceInput,{ max:3600,step:0.001,placeholder:'Необязательно' }),
          field('Средняя скорость по экрану, км/ч','averageInput',live.averageInput,{ max:spec.maxSpeed,placeholder:'Рассчитается' }));
        Object.entries(spec.extras).forEach(([key, [label,min,max,step]]) => {
          grid.append(field(label, key === 'inclinePct' ? 'inclineInput' : 'parameterInput.' + key,
            key === 'inclinePct' ? live.inclineInput : live.parameterInput[key], { min,max,step,placeholder:'Необязательно' }));
        });
        const results = el('dl', 'ft52-cardio-stats');
        const result = label => {
          const group = el('div');
          const val = el('dd','','—');
          group.append(el('dt','',label),val);
          results.append(group);
          return val;
        };
        const distance = result('Расстояние'), average = result('Средняя скорость'), rate = result('Темп');
        const explain = el('p','api-note');
        const speedHint = el('p','api-note','При изменении скорости выйди из поля: с этого момента начинается новый интервал. Время на паузе не считается.');
        const discard = btn('Убрать черновик кардио', () => {
          if (!globalThis.confirm('Убрать только текущую незавершённую кардио-запись?')) return;
          const current = read();
          write({ ...current,live:null },true);
        });
        const intervals = live.metric === 'treadmill' ? el('details','ft52-cardio-splits') : null;
        if (intervals) {
          intervals.hidden = true;
          intervals.append(el('summary','','Последние интервалы скорости'),el('ol'));
        }
        liveWrap.append(title,timing,controls,grid,results,explain,speedHint);
        if (intervals) liveWrap.append(intervals);
        liveWrap.append(field('Заметки','notes',live.notes,{multiline:true,placeholder:'Необязательно'}),discard);
        section.append(liveWrap);
        clockNodes = { watch,distance,average,pace:rate,explain,intervals };
        refresh();
        if (running) timer = setInterval(refresh,350);
      }
      if (state.entries.length) {
        const entries = el('ul','ft52-cardio-entries');
        for (const entry of state.entries) {
          const row = el('li');
          const summary = el('div');
          summary.append(el('strong','',entry.name),el('span','muted',entryLine(entry)));
          const remove = btn('Убрать', () => {
            if (!globalThis.confirm(`Убрать «${entry.name}» из этой тренировки?`)) return;
            const current = read();
            write({ ...current,entries:current.entries.filter(existing => existing.id !== entry.id) },true);
          });
          remove.setAttribute('aria-label',`Убрать ${entry.name} из тренировки`);
          row.append(summary,remove);
          entries.append(row);
        }
        section.append(entries);
      }
      container.replaceChildren(section);
    }
    function recordField(event) {
      const key = event.target?.dataset?.cardioField;
      if (!key || !container.contains(event.target)) return;
      const state = read();
      if (!state.live) return;
      const live = state.live;
      if (key.startsWith('parameterInput.')) {
        const param = key.slice(15);
        if (!has(METRICS[live.metric].extras,param) || param === 'inclinePct') return;
        live.parameterInput[param] = event.target.value;
      } else if (['speedInput','inclineInput','durationInput','distanceInput','averageInput','notes'].includes(key)) {
        live[key] = event.target.value;
      } else return;
      const next = event.type === 'change' && (key === 'speedInput' || key === 'inclineInput')
        ? commitSpeed(live, now()) : live;
      write({ ...state, live:next });
    }
    container.addEventListener('input',recordField);
    container.addEventListener('change',recordField);
    render();
    return {
      addEquipment, render, pauseLive, finishLive,
      destroy() {
        clearInterval(timer);
        timer = null;
        clockNodes = null;
        container.removeEventListener('input',recordField);
        container.removeEventListener('change',recordField);
        container.replaceChildren();
      }
    };
  }
  function entryLine(entry) {
    return [
      clock(entry.durationMs),
      entry.distanceKm === null ? null : `${entry.distanceSource === 'estimated' ? '≈ ' : ''}${number(entry.distanceKm)} км`,
      entry.paceMinKm === null ? null : pace(entry.paceMinKm)
    ].filter(Boolean).join(' · ');
  }
  function collectHistory(workouts, runs) {
    const all = new Map();
    const add = (raw, date) => {
      const entry = normalizeEntry(raw, date);
      if (entry && !all.has(entry.id)) all.set(entry.id, entry);
    };
    (Array.isArray(workouts) ? workouts : []).forEach(workout => {
      const item = object(workout);
      (Array.isArray(item.cardio) ? item.cardio : []).forEach(raw => add(raw,item.date));
    });
    (Array.isArray(runs) ? runs : []).forEach(raw => add(raw));
    return [...all.values()].sort((a,b) => b.date.localeCompare(a.date) || b.createdAt-a.createdAt || a.id.localeCompare(b.id));
  }
  function shortDate(value) {
    return `${value.slice(8,10)}.${value.slice(5,7)}`;
  }
  function chart(entries, spec) {
    const items = entries.filter(spec.valid).slice(0,12).reverse();
    const figure = el('figure','ft52-cardio-chart');
    figure.append(el('figcaption','',spec.title));
    if (!items.length) {
      figure.append(el('p','muted','Нет данных для графика.'));
      return figure;
    }
    const bars = el('ol','ft52-cardio-bars');
    const max = Math.max(...items.map(spec.value),1e-12);
    items.forEach(item => {
      const value = spec.value(item);
      const caption = spec.label(item);
      const row = el('li');
      const rail = el('span','ft52-cardio-rail');
      const bar = el('i');
      bar.style.setProperty('--ft52-cardio-bar', `${100*value/max}%`);
      rail.setAttribute('aria-hidden','true');
      rail.append(bar);
      row.append(el('time','',shortDate(item.date)),rail,el('strong','',caption));
      row.title = `${item.name}, ${item.date}: ${caption}`;
      bars.append(row);
    });
    figure.append(bars);
    return figure;
  }
  function renderHistory(container, workouts, runs) {
    if (!container) return;
    const all = collectHistory(workouts, runs);
    const prior = container.querySelector('[data-cardio-history-filter]')?.value || '';
    const section = el('section','panel ft52-cardio-history');
    section.append(el('h2','','История кардио'));
    if (!all.length) {
      section.append(el('p','muted','Кардио-записи и графики появятся после сохранения первой записи.'));
      container.replaceChildren(section);
      return;
    }
    const select = el('select');
    select.dataset.cardioHistoryFilter = '1';
    select.setAttribute('aria-label','Вид кардио в истории');
    const every = el('option','','Все виды кардио');
    every.value = '';
    select.append(every);
    for (const metric of Object.keys(METRICS).filter(metric => all.some(entry => entry.metric === metric))) {
      const option = el('option','',METRICS[metric].title);
      option.value = metric;
      select.append(option);
    }
    if ([...select.options].some(option => option.value === prior)) select.value = prior;
    const results = el('div','ft52-cardio-history-results');
    function show() {
      const filtered = select.value ? all.filter(entry => entry.metric === select.value) : all;
      const charts = el('div','ft52-cardio-charts');
      charts.append(
        chart(filtered,{ title:'Время',valid:entry => entry.durationMs > 0,value:entry => entry.durationMs,label:entry => clock(entry.durationMs) }),
        chart(filtered,{ title:'Расстояние',valid:entry => entry.distanceKm !== null,value:entry => entry.distanceKm,label:entry => `${entry.distanceSource === 'estimated' ? '≈ ' : ''}${number(entry.distanceKm)} км` }),
        chart(filtered,{ title:'Темп · мин/км',valid:entry => entry.paceMinKm !== null,value:entry => entry.paceMinKm,label:entry => pace(entry.paceMinKm).replace(' мин/км','') })
      );
      const entries = el('ol','ft52-cardio-entries ft52-cardio-history-list');
      for (const entry of filtered.slice(0,50)) {
        const row = el('li');
        const summary = el('div');
        const details = [];
        if (entry.averageSpeedKmh !== null) details.push(`Средняя скорость: ${number(entry.averageSpeedKmh,1)} км/ч`);
        if (entry.inclinePct !== null) details.push(`Наклон: ${number(entry.inclinePct,1)}%`);
        Object.entries(entry.parameters).forEach(([key,n]) => details.push(`${METRICS[entry.metric].extras[key][0]}: ${number(n,1)}`));
        summary.append(el('strong','',entry.name),el('span','muted',`${shortDate(entry.date)} · ${entryLine(entry)}`));
        if (details.length) summary.append(el('span','muted',details.join(' · ')));
        if (entry.notes) summary.append(el('span','muted',entry.notes));
        row.append(summary);
        entries.append(row);
      }
      results.replaceChildren(charts,el('p','api-note','На графиках до 12 последних записей. ≈ означает расчётное расстояние.'),entries);
    }
    select.addEventListener('change',show);
    section.append(select,results);
    show();
    container.replaceChildren(section);
  }
  const api = Object.freeze({ mount, renderHistory, normalizeEntry, normalizeState, metricFor, collectHistory,
    model:Object.freeze({ blankLive, normalizeLive, checkpointMs, measure, computed, complete, closeInterval, commitSpeed, clock, pace }) });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.FitTrackCardio = api;
})();
