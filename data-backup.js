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

  window.FitTrackBackup = Object.freeze({ create, get, isValidPayload, read, remove });
})();
