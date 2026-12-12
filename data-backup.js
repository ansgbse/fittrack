(() => {
  const HISTORY_KEY = 'fittrack-local-backups-v1';
  const MAX_BACKUPS = 8;

  function isValidPayload(value) {
    return Boolean(
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Array.isArray(value.workouts) &&
      Array.isArray(value.meals) &&
      value.workouts.every(workout => workout && typeof workout === 'object' && !Array.isArray(workout)) &&
      value.meals.every(meal => meal && typeof meal === 'object' && !Array.isArray(meal))
    );
  }

  function read() {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const entries = JSON.parse(raw);
    if (!Array.isArray(entries)) throw new Error('История резервных копий повреждена.');
    return entries.filter(entry =>
      entry &&
      typeof entry.id === 'string' &&
      typeof entry.createdAt === 'string' &&
      typeof entry.data === 'string'
    );
  }

  function write(entries) {
    const bounded = entries.slice(0, MAX_BACKUPS);
    while (bounded.length) {
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(bounded));
        return;
      } catch (error) {
        if (error.name !== 'QuotaExceededError' && error.name !== 'NS_ERROR_DOM_QUOTA_REACHED') throw error;
        if (bounded.length === 1) throw error;
        bounded.pop();
      }
    }
    localStorage.removeItem(HISTORY_KEY);
  }

  function create(serialized, reason, force = false) {
    const parsed = JSON.parse(serialized);
    if (!isValidPayload(parsed)) throw new Error('Нельзя создать копию: данные не прошли проверку.');
    const entries = read();
    const today = new Date().toLocaleDateString('sv-SE');
    if (!force && entries.some(entry =>
      new Date(entry.createdAt).toLocaleDateString('sv-SE') === today
    )) return null;

    const entry = {
      id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      createdAt: new Date().toISOString(),
      reason: String(reason || 'Автоматическая копия'),
      data: serialized
    };
    write([entry, ...entries]);
    return entry;
  }

  function get(id) {
    return read().find(entry => entry.id === id) || null;
  }

  function remove(id) {
    write(read().filter(entry => entry.id !== id));
  }

  const PHOTO_DATA_URL = /^data:(image\/(?:avif|bmp|gif|heic|heif|jpe?g|png|tiff|webp));base64,([A-Za-z0-9+/]+={0,2})$/i;

  const PHOTO_ID_LISTS = ['photoIds', 'equipmentPhotoIds'];

  function photoRecords(state) {
    const records = [];
    const add = items => {
      if (Array.isArray(items)) {
        for (const item of items) if (item && typeof item === 'object' && !Array.isArray(item)) records.push(item);
      }
    };
    add(state.equipment);
    add(state.cardio);
    const sessions = [
      ...(Array.isArray(state.workouts) ? state.workouts : []),
      ...(Array.isArray(state.templates) ? state.templates : []),
      ...(state.activeWorkout ? [state.activeWorkout] : [])
    ].filter(Boolean);
    for (const session of sessions) {
      records.push(session);
      add(session.exercises);
      if (Array.isArray(session.cardio)) add(session.cardio);
      else if (session.cardio && typeof session.cardio === 'object') {
        add(session.cardio.entries);
        if (session.cardio.live) records.push(session.cardio.live);
      }
    }
    return records;
  }

  function collectPhotoIds(state) {
    const ids = new Set();
    for (const record of photoRecords(state)) {
      if (typeof record.photoId === 'string' && record.photoId) ids.add(record.photoId);
      for (const key of PHOTO_ID_LISTS) {
        if (Array.isArray(record[key])) for (const id of record[key]) if (typeof id === 'string' && id) ids.add(id);
      }
    }
    return [...ids];
  }

  function preparePhotoImport(parsed, makeId) {
    if (!isValidPayload(parsed)) throw new Error('В файле нет списка тренировок или питания.');
    const { photoBackup, ...state } = parsed;
    if (photoBackup == null) return { payload: state, photos: [] };
    if (!Array.isArray(photoBackup)) throw new Error('Список фотографий в резервной копии повреждён.');

    const payload = JSON.parse(JSON.stringify(state));
    const known = new Set(collectPhotoIds(payload));
    const imported = new Map();
    const staged = [];
    for (const entry of photoBackup) {
      if (!entry || typeof entry.id !== 'string' || typeof entry.base64 !== 'string') {
        throw new Error('Фотография в резервной копии повреждена.');
      }
      if (!known.has(entry.id)) continue;
      if (imported.has(entry.id)) throw new Error('В резервной копии повторяется идентификатор фотографии.');
      const match = PHOTO_DATA_URL.exec(entry.base64);
      if (!match) throw new Error('Резервная копия содержит неподдерживаемый формат фотографии.');
      let binary;
      try {
        binary = atob(match[2]);
      } catch {
        throw new Error('Не удалось прочитать фотографию из резервной копии.');
      }
      if (!binary.length) throw new Error('Пустая фотография в резервной копии.');
      const mime = match[1].toLowerCase().replace(/^image\/jpg$/, 'image/jpeg');
      const id = 'restored-photo-' + makeId();
      if (known.has(id)) throw new Error('Не удалось создать уникальную запись фотографии.');
      known.add(id);
      imported.set(entry.id, id);
      staged.push({ id, blob: new Blob([Uint8Array.from(binary, byte => byte.charCodeAt(0))], { type: mime }) });
    }

    // Fresh IDs prevent a failed import from overwriting photos that a live
    // diary or older same-device backup still references.
    for (const record of photoRecords(payload)) {
      if (typeof record.photoId === 'string' && imported.has(record.photoId)) {
        record.photoId = imported.get(record.photoId);
      }
      for (const key of PHOTO_ID_LISTS) {
        if (Array.isArray(record[key])) record[key] = record[key].map(id => imported.get(id) || id);
      }
    }
    return { payload, photos: staged };
  }

  window.FitTrackBackup = Object.freeze({
    create, get, isValidPayload, read, remove, collectPhotoIds, preparePhotoImport
  });
})();
