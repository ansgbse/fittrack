const STORAGE_KEY = 'fittrack-data-v3';
const PREVIOUS_STORAGE_KEY = 'fittrack-data-v2';
const LEGACY_STORAGE_KEY = 'fittrack-data-v1';
const DEFAULT_SETTINGS = {
  weeklyGoal: 3,
  weeklySetGoal: 45,
  restSeconds: 90,
  dailyMealsGoal: 3,
  unit: 'kg',
  theme: 'green',
  showNutritionValues: true,
  soundsEnabled: false,
  animationsEnabled: true,
  schedule: [1, 3, 5],
  recoverySchedule: [0, 2],
  workoutReminder: false,
  workoutReminderTime: '18:00',
  recoveryReminder: false,
  recoveryReminderTime: '21:00',
  lastWorkoutReminderDate: '',
  lastRecoveryReminderDate: ''
};
const DEFAULT_DATA = () => ({
  version: 3,
  profile: { name: '', bodyWeight: null, height: null },
  settings: { ...DEFAULT_SETTINGS },
  timerState: null,
  workouts: [],
  meals: [],
  templates: [],
  favorites: []
});
const localDateKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const today = () => localDateKey(new Date());
const makeId = () => `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];

let data = loadData();
let toastTimer;
let deferredInstallPrompt;
let timerInterval = null;
let timerRemaining = data.settings.restSeconds;
let timerDeadline = 0;
let foodSearchController = null;
let foodItemsByKey = new Map();
let calendarDate = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let selectedCalendarDate = today();
let scannerSession = 0;
let scannerStream = null;
let scannerFrame = 0;
let scannerControls = null;
let zxingLoadPromise = null;
let reminderInterval = null;

function normalizeExercise(exercise, legacy = false) {
  const sourceSets = Array.isArray(exercise.sets)
    ? exercise.sets
    : Array.from({ length: Math.max(1, Math.min(Number(exercise.sets) || 1, 100)) }, () => ({
      weight: exercise.weight,
      reps: exercise.reps,
      completed: true
    }));
  return {
    id: exercise.id || makeId(),
    name: String(exercise.name || ''),
    note: String(exercise.note || ''),
    restSeconds: Number(exercise.restSeconds) > 0
      ? Math.min(3600, Number(exercise.restSeconds))
      : null,
    sets: sourceSets.map(set => ({
      id: set.id || makeId(),
      weight: Math.max(0, Number(set.weight) || 0),
      reps: Math.max(0, Number(set.reps) || 0),
      completed: legacy || Boolean(set.completed),
      completedAt: set.completedAt || null
    }))
  };
}

function normalizeData(source, legacy = false) {
  const clean = DEFAULT_DATA();
  clean.profile = { ...clean.profile, ...(source.profile || {}) };
  clean.settings = { ...clean.settings, ...(source.settings || {}) };
  clean.settings.weeklyGoal = Math.max(0, Math.min(14, Number(clean.settings.weeklyGoal) || 0));
  clean.settings.weeklySetGoal = Math.max(0, Math.min(500, Number(clean.settings.weeklySetGoal) || 0));
  clean.settings.schedule = Array.isArray(clean.settings.schedule)
    ? [...new Set(clean.settings.schedule.map(Number).filter(day => Number.isInteger(day) && day >= 0 && day <= 6))]
    : [...DEFAULT_SETTINGS.schedule];
  clean.settings.recoverySchedule = Array.isArray(clean.settings.recoverySchedule)
    ? [...new Set(clean.settings.recoverySchedule.map(Number).filter(day => Number.isInteger(day) && day >= 0 && day <= 6))]
    : [...DEFAULT_SETTINGS.recoverySchedule];
  clean.settings.restSeconds = Math.max(5, Math.min(3600, Number(clean.settings.restSeconds) || 90));
  clean.settings.dailyMealsGoal = Math.max(0, Math.min(12, Number(clean.settings.dailyMealsGoal) || 0));
  clean.settings.unit = clean.settings.unit === 'lb' ? 'lb' : 'kg';
  clean.settings.theme = ['green', 'lime', 'violet'].includes(clean.settings.theme) ? clean.settings.theme : 'green';
  clean.settings.showNutritionValues = clean.settings.showNutritionValues !== false;
  clean.settings.soundsEnabled = Boolean(clean.settings.soundsEnabled);
  clean.settings.animationsEnabled = clean.settings.animationsEnabled !== false;
  const timer = source.timerState;
  clean.timerState = timer && typeof timer === 'object' ? {
    remainingSeconds: Math.max(0, Math.min(3600, Number(timer.remainingSeconds) || 0)),
    endsAt: Math.max(0, Number(timer.endsAt) || 0),
    running: Boolean(timer.running)
  } : null;
  clean.workouts = (Array.isArray(source.workouts) ? source.workouts : []).map(workout => ({
    id: workout.id || makeId(),
    name: String(workout.name || 'Тренировка'),
    date: /^\d{4}-\d{2}-\d{2}$/.test(workout.date || '') ? workout.date : today(),
    createdAt: Number(workout.createdAt) || Date.now(),
    exercises: (Array.isArray(workout.exercises) ? workout.exercises : []).map(exercise => {
      const item = exercise || {};
      return normalizeExercise(item, legacy || !Array.isArray(item.sets));
    })
  }));
  clean.meals = (Array.isArray(source.meals) ? source.meals : []).map(meal => ({
    id: meal.id || makeId(),
    name: String(meal.name || 'Продукт'),
    calories: Math.max(0, Number(meal.calories) || 0),
    protein: Math.max(0, Number(meal.protein) || 0),
    fat: Math.max(0, Number(meal.fat) || 0),
    carbs: Math.max(0, Number(meal.carbs) || 0),
    ingredients: String(meal.ingredients || ''),
    foodCode: meal.foodCode || null,
    grams: Math.max(0, Number(meal.grams) || 0),
    date: /^\d{4}-\d{2}-\d{2}$/.test(meal.date || '') ? meal.date : today(),
    createdAt: Number(meal.createdAt) || Date.now()
  }));
  clean.templates = (Array.isArray(source.templates) ? source.templates : []).map(template => ({
    id: template.id || makeId(),
    name: String(template.name || 'Шаблон'),
    exercises: (Array.isArray(template.exercises) ? template.exercises : []).map(exercise => normalizeExercise(exercise || {}))
  }));
  clean.favorites = (Array.isArray(source.favorites) ? source.favorites : []).map(food => ({
    code: food.code || null,
    name: String(food.name || 'Продукт'),
    brand: String(food.brand || ''),
    calories: Math.max(0, Number(food.calories) || 0),
    protein: Math.max(0, Number(food.protein) || 0),
    fat: Math.max(0, Number(food.fat) || 0),
    carbs: Math.max(0, Number(food.carbs) || 0),
    ingredients: String(food.ingredients || ''),
    image: safeImageUrl(food.image || '')
  }));
  return clean;
}

function loadData() {
  try {
    const current = localStorage.getItem(STORAGE_KEY);
    if (current) return normalizeData(JSON.parse(current));
    const previous = localStorage.getItem(PREVIOUS_STORAGE_KEY);
    const legacy = previous ? null : localStorage.getItem(LEGACY_STORAGE_KEY);
    const stored = previous || legacy;
    if (stored) {
      const migrated = normalizeData(JSON.parse(stored), Boolean(legacy));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
      return migrated;
    }
    return DEFAULT_DATA();
  } catch (error) {
    console.error('Не удалось загрузить сохранённые данные FitTrack:', error);
    return DEFAULT_DATA();
  }
}

function saveData() {
  try {
    data.version = 3;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch (error) {
    console.error('Не удалось сохранить данные FitTrack:', error);
    showToast('Не удалось сохранить данные. Проверьте свободное место браузера.');
    return false;
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

function safeImageUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

function formatNumber(number) {
  return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(Number(number) || 0);
}

function fromKg(weight) {
  return data.settings.unit === 'lb' ? weight / 0.45359237 : weight;
}

function toKg(weight) {
  return data.settings.unit === 'lb' ? weight * 0.45359237 : weight;
}

function weightLabel(weight) {
  return `${formatNumber(fromKg(weight))} ${data.settings.unit === 'lb' ? 'фунт.' : 'кг'}`;
}

function formatDate(dateString, includeYear = false) {
  const date = new Date(`${dateString}T12:00:00`);
  return new Intl.DateTimeFormat('ru-RU', includeYear
    ? { day: 'numeric', month: 'long', year: 'numeric' }
    : { day: 'numeric', month: 'long' }).format(date);
}

function plural(count, one, few, many) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

function showToast(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove('show'), 2800);
}

function showPage(name) {
  $$('.page').forEach(page => page.classList.toggle('active', page.id === `page-${name}`));
  $$('.nav-item').forEach(item => item.classList.toggle('active', item.dataset.page === name));
  $('#app-main').focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: motionEnabled() ? 'smooth' : 'instant' });
}

function emptyMessage(message) {
  return `<div class="empty-state">${message}</div>`;
}

function applyTheme() {
  document.documentElement.dataset.theme = data.settings.theme;
  document.documentElement.dataset.animations = data.settings.animationsEnabled ? 'on' : 'off';
  $$('.unit-label').forEach(label => {
    label.textContent = data.settings.unit === 'lb' ? 'фунты' : 'кг';
  });
  const name = data.profile.name.trim();
  $('#profile-button').textContent = name ? name.slice(0, 2).toLocaleUpperCase('ru-RU') : 'FT';
}

function getDailyMeals(date = today()) {
  return data.meals.filter(meal => meal.date === date);
}

function totalMeals(meals) {
  return meals.reduce((total, meal) => ({
    calories: total.calories + meal.calories,
    protein: total.protein + meal.protein,
    fat: total.fat + meal.fat,
    carbs: total.carbs + meal.carbs
  }), { calories: 0, protein: 0, fat: 0, carbs: 0 });
}

function nutritionValue(value, unit = '') {
  return data.settings.showNutritionValues ? `${formatNumber(value)}${unit}` : 'Скрыто';
}

function daysAgo(dateString) {
  const date = new Date(`${dateString}T12:00:00`);
  const current = new Date(`${today()}T12:00:00`);
  return Math.floor((current - date) / 86400000);
}

function renderWorkoutCard(workout) {
  const sets = workout.exercises.reduce((total, exercise) => total + exercise.sets.length, 0);
  const completed = workout.exercises.reduce((total, exercise) => total + exercise.sets.filter(set => set.completed).length, 0);
  const names = workout.exercises.map(exercise => escapeHtml(exercise.name)).join(', ') || 'Без упражнений';
  return `<article class="entry-card workout-entry">
    <span class="entry-icon">↗</span>
    <div class="entry-content"><strong>${escapeHtml(workout.name)}</strong><span>${formatDate(workout.date)} · ${workout.exercises.length} упр. · ${completed}/${sets} подходов</span><span class="workout-exercise-names">${names}</span></div>
    <div class="entry-actions"><button type="button" class="small-action" data-workout-action="edit" data-id="${escapeHtml(workout.id)}">Изменить</button><button type="button" class="small-action" data-workout-action="template" data-id="${escapeHtml(workout.id)}">Шаблон</button><button type="button" class="small-action danger-text" data-workout-action="delete" data-id="${escapeHtml(workout.id)}">Удалить</button></div>
  </article>`;
}

function renderWorkouts() {
  const all = [...data.workouts].sort((a, b) => b.createdAt - a.createdAt);
  $('#workout-history').innerHTML = all.length
    ? all.map(renderWorkoutCard).join('')
    : emptyMessage('Пока нет тренировок. Добавь первую — и она появится здесь.');
  $('#recent-workouts').innerHTML = all.length
    ? all.slice(0, 2).map(renderWorkoutCard).join('')
    : emptyMessage('Твоя первая тренировка ещё впереди.');
  $('#history-count').textContent = `${all.length} ${plural(all.length, 'запись', 'записи', 'записей')}`;
  $('#streak-count').textContent = all.length;
  $('#progress-total').textContent = all.length;
  const weekWorkouts = all.filter(item => daysAgo(item.date) >= 0 && daysAgo(item.date) < 7).length;
  const weekSets = all.reduce((sum, workout) => daysAgo(workout.date) >= 0 && daysAgo(workout.date) < 7
    ? sum + workout.exercises.reduce((exerciseSum, exercise) => exerciseSum + exercise.sets.filter(set => set.completed).length, 0)
    : sum, 0);
  $('#week-workouts').textContent = weekWorkouts;
  $('#weekly-goal-summary').innerHTML = `<span>Цель на неделю</span><strong>${weekWorkouts} / ${data.settings.weeklyGoal} тренировок</strong><div class="macro-track"><i style="width:${data.settings.weeklyGoal ? Math.min(weekWorkouts / data.settings.weeklyGoal * 100, 100) : 0}%"></i></div><small>${weekSets} / ${data.settings.weeklySetGoal} подходов</small>`;
  const volume = data.workouts.reduce((sum, workout) => sum + workout.exercises.reduce((exerciseSum, exercise) =>
    exerciseSum + exercise.sets.filter(set => set.completed).reduce((setSum, set) => setSum + set.weight * set.reps, 0), 0), 0);
  $('#progress-volume').innerHTML = `${formatNumber(fromKg(volume))} <small>${data.settings.unit === 'lb' ? 'фунт.' : 'кг'} × повторы</small>`;
  renderWeeklyChart();
}

function renderMeals() {
  const mealsToday = getDailyMeals();
  const totals = totalMeals(mealsToday);
  $('#today-calories').innerHTML = `${nutritionValue(totals.calories)} <small>ккал</small>`;
  $('#nutrition-calories').textContent = nutritionValue(totals.calories);
  $('#nutrition-protein').textContent = nutritionValue(totals.protein, ' г');
  $('#nutrition-fat').textContent = nutritionValue(totals.fat, ' г');
  $('#nutrition-carbs').textContent = nutritionValue(totals.carbs, ' г');
  $('#meal-regularity').textContent = data.settings.dailyMealsGoal
    ? `Записано приёмов пищи: ${mealsToday.length} / ${data.settings.dailyMealsGoal} · ориентир на день`
    : `Записано приёмов пищи: ${mealsToday.length}`;
  $('#meal-today-count').textContent = `${mealsToday.length} ${plural(mealsToday.length, 'приём пищи', 'приёма пищи', 'приёмов пищи')}`;
  const sorted = [...mealsToday].sort((a, b) => b.createdAt - a.createdAt);
  $('#meal-history').innerHTML = sorted.length ? sorted.map(meal =>
    `<article class="entry-card"><span class="entry-icon">◉</span><div class="entry-content"><strong>${escapeHtml(meal.name)}</strong><span>Б ${nutritionValue(meal.protein, ' г')} · Ж ${nutritionValue(meal.fat, ' г')} · У ${nutritionValue(meal.carbs, ' г')}</span>${meal.ingredients ? `<span>${escapeHtml(meal.ingredients)}</span>` : ''}</div><div class="entry-side"><strong>${nutritionValue(meal.calories, ' ккал')}</strong><span>${new Date(meal.createdAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</span><button class="small-action danger-text" data-meal-delete="${escapeHtml(meal.id)}" type="button">Удалить</button></div></article>`
  ).join('') : emptyMessage('Сегодня записей пока нет. Добавь первый приём пищи.');
  $('#meal-count').textContent = `${mealsToday.length} ${plural(mealsToday.length, 'запись', 'записи', 'записей')}`;
  $('#progress-meals').textContent = data.meals.length;
}

function renderWeeklyChart() {
  const days = [];
  for (let offset = 6; offset >= 0; offset--) {
    const date = new Date();
    date.setDate(date.getDate() - offset);
    const key = localDateKey(date);
    const count = data.workouts.filter(workout => workout.date === key).length;
    days.push({ label: new Intl.DateTimeFormat('ru-RU', { weekday: 'short' }).format(date).replace('.', ''), count });
  }
  $('#weekly-chart').innerHTML = days.map(day =>
    `<div class="chart-day"><div class="chart-bar-track"><i class="chart-bar${day.count ? ' has-workout' : ''}" style="height:${day.count ? Math.min(24 + day.count * 30, 100) : 5}%"></i></div><span>${day.label}</span></div>`
  ).join('');
}

function reindexSets(list) {
  list.querySelectorAll('.set-swipe:not(.set-removing) .set-row').forEach((row, index) => {
    row.querySelector('.set-index').textContent = String(index + 1).padStart(2, '0');
  });
}

function addSetRow(list, set = {}, animate = false) {
  const fragment = $('#set-template').content.cloneNode(true);
  const row = fragment.querySelector('.set-row');
  row.dataset.setId = set.id || makeId();
  row.querySelector('.set-weight').value = set.weight === undefined ? '' : formatNumber(fromKg(set.weight)).replace(/\s/g, '').replace(',', '.');
  row.querySelector('.set-reps').value = set.reps || '';
  row.querySelector('.set-complete').checked = Boolean(set.completed);
  if (animate) fragment.querySelector('.set-swipe').classList.add('set-added');
  list.appendChild(fragment);
  reindexSets(list);
}

function addExercise(exercise = null) {
  const fragment = $('#exercise-template').content.cloneNode(true);
  const card = fragment.querySelector('.exercise-card');
  card.dataset.exerciseId = exercise?.id || makeId();
  card.querySelector('.exercise-name').value = exercise?.name || '';
  card.querySelector('.exercise-note').value = exercise?.note || '';
  card.querySelector('.exercise-rest').value = exercise?.restSeconds || '';
  const setList = card.querySelector('.set-list');
  const sets = exercise?.sets?.length ? exercise.sets : [{}];
  sets.forEach(set => addSetRow(setList, set));
  if (!exercise) card.classList.add('exercise-added');
  $('#exercise-list').appendChild(fragment);
  updateExerciseCount();
  if (!exercise) card.querySelector('.exercise-name').focus();
}

function updateExerciseCount() {
  const count = $$('.exercise-card').length;
  $('#exercise-count').textContent = `${count} ${plural(count, 'упражнение', 'упражнения', 'упражнений')}`;
}

function readFormExercises() {
  return $$('.exercise-card').map(card => ({
    id: card.dataset.exerciseId || makeId(),
    name: card.querySelector('.exercise-name').value.trim(),
    note: card.querySelector('.exercise-note').value.trim(),
    restSeconds: Number(card.querySelector('.exercise-rest').value) || null,
    sets: [...card.querySelectorAll('.set-swipe:not(.set-removing) .set-row')].map(row => ({
      id: row.dataset.setId || makeId(),
      weight: Math.max(0, toKg(Number(row.querySelector('.set-weight').value) || 0)),
      reps: Math.max(0, Number(row.querySelector('.set-reps').value) || 0),
      completed: row.querySelector('.set-complete').checked,
      completedAt: row.querySelector('.set-complete').checked ? new Date().toISOString() : null
    }))
  }));
}

function resetWorkoutForm() {
  $('#workout-form').reset();
  $('#exercise-list').innerHTML = '';
  $('#workout-form').dataset.editingId = '';
  $('#workout-form-title').textContent = 'Новая тренировка';
  $('#save-workout').innerHTML = 'Сохранить тренировку <span>↗</span>';
  $('#cancel-workout-edit').classList.add('hidden');
  updateExerciseCount();
}

function editWorkout(workout) {
  $('#workout-form').reset();
  $('#workout-form').dataset.editingId = workout.id;
  $('#workout-name').value = workout.name;
  $('#exercise-list').innerHTML = '';
  workout.exercises.forEach(exercise => addExercise(exercise));
  $('#workout-form-title').textContent = 'Изменить тренировку';
  $('#save-workout').textContent = 'Сохранить изменения';
  $('#cancel-workout-edit').classList.remove('hidden');
  showPage('training');
  $('#workout-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function findExerciseHistory(name) {
  const normalized = name.trim().toLocaleLowerCase('ru-RU');
  return data.workouts.flatMap(workout => workout.exercises
    .filter(exercise => exercise.name.trim().toLocaleLowerCase('ru-RU') === normalized)
    .map(exercise => ({ workout, exercise })))
    .sort((a, b) => b.workout.createdAt - a.workout.createdAt);
}

function renderExerciseHistory(name) {
  const records = findExerciseHistory(name);
  if (!records.length) return emptyMessage('Истории пока нет. Сохрани упражнение в тренировке.');
  return records.slice(0, 8).map(({ workout, exercise }) => {
    const completed = exercise.sets.filter(set => set.completed);
    const best = completed.reduce((top, set) => !top || set.weight > top.weight ? set : top, null);
    const description = best
      ? `${completed.length} подходов · лучший ${weightLabel(best.weight)} × ${best.reps}`
      : `${exercise.sets.length} подходов · ещё не отмечены выполненными`;
    return `<div class="timeline-entry"><strong>${formatDate(workout.date, true)} · ${escapeHtml(workout.name)}</strong><span>${description}</span>${exercise.note ? `<small>${escapeHtml(exercise.note)}</small>` : ''}</div>`;
  }).join('');
}

function refreshTemplateSelect() {
  const select = $('#template-select');
  const selected = select.value;
  select.innerHTML = '<option value="">Выбери шаблон</option>' + data.templates.map(template =>
    `<option value="${escapeHtml(template.id)}">${escapeHtml(template.name)}</option>`
  ).join('');
  if (data.templates.some(template => template.id === selected)) select.value = selected;
}

function saveTemplate(exercises = readFormExercises(), suggestedName = '') {
  if (!exercises.length || exercises.some(exercise => !exercise.name)) {
    showToast('Добавь упражнение и укажи его название.');
    return;
  }
  const name = window.prompt('Название шаблона:', suggestedName || $('#workout-name').value.trim() || 'Моя тренировка');
  if (name === null) return;
  if (!name.trim()) {
    showToast('Название шаблона не может быть пустым.');
    return;
  }
  data.templates.push({
    id: makeId(),
    name: name.trim(),
    exercises: exercises.map(exercise => ({
      ...exercise,
      id: makeId(),
      sets: exercise.sets.map(set => ({ ...set, id: makeId(), completed: false, completedAt: null }))
    }))
  });
  if (!saveData()) return;
  refreshTemplateSelect();
  showToast('Шаблон сохранён.');
}

function applyTemplate() {
  const template = data.templates.find(item => item.id === $('#template-select').value);
  if (!template) {
    showToast('Сначала выбери шаблон.');
    return;
  }
  const hasInput = $('#workout-name').value.trim() || $$('.exercise-card').length;
  if (hasInput && !window.confirm('Заменить текущую форму шаблоном?')) return;
  $('#exercise-list').innerHTML = '';
  $('#workout-name').value = template.name;
  template.exercises.forEach(exercise => addExercise({
    ...exercise,
    id: makeId(),
    sets: exercise.sets.map(set => ({ ...set, id: makeId(), completed: false, completedAt: null }))
  }));
  updateExerciseCount();
}

function renderTemplates() {
  refreshTemplateSelect();
}

function formatTimer(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
}

function renderTimer() {
  $('#timer-display').textContent = formatTimer(timerRemaining);
  $('#timer-toggle').textContent = timerInterval ? 'Пауза' : timerRemaining > 0 && data.timerState ? 'Продолжить' : 'Старт';
  $('#floating-timer-display').textContent = formatTimer(timerRemaining);
  $('#floating-timer').classList.toggle('hidden', !(timerInterval || (data.timerState && timerRemaining > 0)));
}

async function sendNotification(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.ready;
      await registration.showNotification(title, { body, icon: './icon-192.png' });
    } else {
      new Notification(title, { body });
    }
  } catch (error) {
    console.error('Не удалось показать уведомление FitTrack:', error);
    showToast('Браузер не смог показать уведомление.');
  }
}

function setTimerReady(status = 'Таймер готов') {
  window.clearInterval(timerInterval);
  timerInterval = null;
  timerDeadline = 0;
  timerRemaining = data.settings.restSeconds;
  data.timerState = null;
  saveData();
  $('#timer-status').textContent = status;
  renderTimer();
}

function finishTimer() {
  setTimerReady('Отдых завершён · таймер готов');
  showToast('Пора к следующему подходу.');
  if (data.settings.soundsEnabled) playTimerSignal();
  if (document.hidden) sendNotification('FitTrack', 'Время отдыха завершено. Можно продолжать тренировку.');
}

async function playTimerSignal() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) {
    showToast('Звуковой сигнал не поддерживается этим браузером.');
    return;
  }
  let context;
  try {
    context = new AudioContextClass();
    await context.resume();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = 880;
    gain.gain.value = 0.08;
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.22);
    oscillator.addEventListener('ended', () => {
      context.close().catch(error => console.error('Не удалось закрыть аудиоконтекст таймера:', error));
    }, { once: true });
  } catch (error) {
    console.error('Не удалось воспроизвести сигнал таймера:', error);
    if (context && context.state !== 'closed') {
      context.close().catch(closeError => console.error('Не удалось закрыть аудиоконтекст таймера:', closeError));
    }
    showToast('Не удалось воспроизвести звуковой сигнал.');
  }
}

function saveTimerState() {
  data.timerState = timerInterval
    ? { remainingSeconds: timerRemaining, endsAt: timerDeadline, running: true }
    : timerRemaining > 0
      ? { remainingSeconds: timerRemaining, endsAt: 0, running: false }
      : null;
  saveData();
}

function startTimer(seconds, status = 'Идёт отдых') {
  window.clearInterval(timerInterval);
  timerRemaining = Math.max(0, Math.min(3600, Math.ceil(seconds)));
  if (!timerRemaining) {
    finishTimer();
    return;
  }
  timerDeadline = Date.now() + timerRemaining * 1000;
  $('#timer-status').textContent = status;
  timerInterval = window.setInterval(() => {
    timerRemaining = Math.max(0, Math.ceil((timerDeadline - Date.now()) / 1000));
    if (timerRemaining <= 0) finishTimer();
    else renderTimer();
  }, 1000);
  saveTimerState();
  renderTimer();
}

function toggleTimer() {
  if (timerInterval) {
    timerRemaining = Math.max(0, Math.ceil((timerDeadline - Date.now()) / 1000));
    if (!timerRemaining) {
      finishTimer();
      return;
    }
    window.clearInterval(timerInterval);
    timerInterval = null;
    timerDeadline = 0;
    $('#timer-status').textContent = 'Таймер на паузе';
    saveTimerState();
    renderTimer();
    return;
  }
  startTimer(timerRemaining > 0 ? timerRemaining : data.settings.restSeconds);
}

function adjustTimer(seconds) {
  const current = timerInterval ? Math.max(0, Math.ceil((timerDeadline - Date.now()) / 1000)) : timerRemaining;
  if (!current && seconds < 0) return;
  const adjusted = Math.max(0, Math.min(3600, current + seconds));
  if (!adjusted) {
    finishTimer();
    return;
  }
  timerRemaining = adjusted;
  if (timerInterval) {
    timerDeadline = Date.now() + adjusted * 1000;
    saveTimerState();
    renderTimer();
  } else {
    $('#timer-status').textContent = 'Таймер на паузе';
    saveTimerState();
    renderTimer();
  }
}

function skipTimer() {
  setTimerReady('Отдых пропущен · таймер готов');
}

function resetTimer() {
  setTimerReady();
}

function restoreTimer() {
  const saved = data.timerState;
  if (!saved) {
    timerRemaining = data.settings.restSeconds;
    renderTimer();
    return;
  }
  timerRemaining = saved.running
    ? Math.max(0, Math.ceil((saved.endsAt - Date.now()) / 1000))
    : saved.remainingSeconds;
  if (!timerRemaining) {
    setTimerReady('Отдых завершён · таймер готов');
    return;
  }
  if (saved.running) {
    timerDeadline = saved.endsAt;
    $('#timer-status').textContent = 'Идёт отдых';
    timerInterval = window.setInterval(() => {
      timerRemaining = Math.max(0, Math.ceil((timerDeadline - Date.now()) / 1000));
      if (timerRemaining <= 0) finishTimer();
      else renderTimer();
    }, 1000);
  } else {
    $('#timer-status').textContent = 'Таймер на паузе';
  }
  renderTimer();
}

function renderMealsAndProgress() {
  renderMeals();
  renderProgress();
}

function mealFromFood(food, grams) {
  const factor = grams / 100;
  return {
    id: makeId(),
    name: food.name,
    calories: Math.round(food.calories * factor * 10) / 10,
    protein: Math.round(food.protein * factor * 10) / 10,
    fat: Math.round(food.fat * factor * 10) / 10,
    carbs: Math.round(food.carbs * factor * 10) / 10,
    ingredients: food.ingredients,
    foodCode: food.code,
    grams,
    date: today(),
    createdAt: Date.now()
  };
}

function foodKey(food) {
  return food.code ? `code:${food.code}` : `name:${food.name.toLocaleLowerCase('ru-RU')}`;
}

function renderFoodCard(food, index, favoriteView = false) {
  const key = `food-${index}`;
  foodItemsByKey.set(key, food);
  const favorite = data.favorites.some(item => foodKey(item) === foodKey(food));
  const hasNutrition = food.calories || food.protein || food.fat || food.carbs;
  const image = safeImageUrl(food.image);
  const macros = `Белки ${nutritionValue(food.protein, ' г')} · Жиры ${nutritionValue(food.fat, ' г')} · Углеводы ${nutritionValue(food.carbs, ' г')}`;
  return `<article class="food-card">
    ${image ? `<img src="${escapeHtml(image)}" alt="" loading="lazy">` : '<span class="food-icon">◉</span>'}
    <div class="food-card-content"><strong>${escapeHtml(food.name)}</strong>${food.brand ? `<span>${escapeHtml(food.brand)}</span>` : ''}
      <p>${hasNutrition ? `${nutritionValue(food.calories, ' ккал')} / 100 г` : 'Пищевая ценность не указана'}</p>
      <small>${macros}</small>
      ${food.ingredients ? `<details><summary>Состав продукта</summary><p>${escapeHtml(food.ingredients)}</p></details>` : '<small>Состав не указан в каталоге.</small>'}
      <div class="food-add-controls"><label><span>Порция, г</span><input class="food-portion" type="number" min="1" max="5000" value="100" inputmode="decimal"></label><button class="button button-primary" type="button" data-food-action="add" data-food-key="${key}">В дневник</button></div>
      <button class="text-button favorite-toggle" type="button" data-food-action="favorite" data-food-key="${key}">${favorite ? '★ Убрать из избранного' : '☆ В избранное'}</button>
    </div>
  </article>`;
}

function renderFoodLists() {
  foodItemsByKey = new Map();
  const results = [...currentFoodResults];
  $('#food-results').innerHTML = results.length
    ? results.map((food, index) => renderFoodCard(food, index)).join('')
    : '';
  const offset = results.length;
  $('#favorite-count').textContent = data.favorites.length;
  $('#favorite-foods').innerHTML = data.favorites.length
    ? data.favorites.map((food, index) => renderFoodCard(food, offset + index, true)).join('')
    : emptyMessage('Сохраняй любимые продукты для быстрого добавления.');
}

let currentFoodResults = [];

function productFromApi(product) {
  const nutrients = product.nutriments || {};
  const calories = Number(nutrients['energy-kcal_100g']) ||
    (Number(nutrients.energy_100g) ? Number(nutrients.energy_100g) / 4.184 : 0);
  return {
    code: product.code ? String(product.code) : null,
    name: String(product.product_name_ru || product.product_name || product.abbreviated_product_name || 'Продукт без названия').trim(),
    brand: String(product.brands || ''),
    calories: Math.max(0, calories),
    protein: Math.max(0, Number(nutrients.proteins_100g) || 0),
    fat: Math.max(0, Number(nutrients.fat_100g) || 0),
    carbs: Math.max(0, Number(nutrients.carbohydrates_100g) || 0),
    ingredients: String(product.ingredients_text_ru || product.ingredients_text || product.ingredients_text_en || ''),
    image: safeImageUrl(product.image_front_small_url || product.image_url || '')
  };
}

function setFoodStatus(message, state = '') {
  const status = $('#food-search-status');
  status.textContent = message;
  status.dataset.state = state;
}

async function fetchFoodJson(url, signal) {
  const response = await fetch(url, { signal, headers: { Accept: 'application/json' }, credentials: 'omit' });
  if (!response.ok) throw new Error(`Ошибка каталога: ${response.status}`);
  return response.json();
}

async function searchFood(query, barcode = false) {
  const value = query.trim();
  if (!value) {
    setFoodStatus(barcode ? 'Введи номер штрихкода.' : 'Введи название продукта.');
    return;
  }
  if (foodSearchController) foodSearchController.abort();
  const controller = new AbortController();
  foodSearchController = controller;
  const timeout = window.setTimeout(() => controller.abort(), 12000);
  currentFoodResults = [];
  renderFoodLists();
  setFoodStatus('Ищем в Open Food Facts…', 'loading');
  const searchButton = $('#food-search-form button[type="submit"]');
  searchButton.disabled = true;
  try {
    let foods;
    if (barcode) {
      if (!/^\d{8,14}$/.test(value)) {
        setFoodStatus('Штрихкод должен содержать от 8 до 14 цифр.', 'error');
        return;
      }
      const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(value)}.json?fields=code,product_name,product_name_ru,brands,nutriments,ingredients_text,ingredients_text_ru,ingredients_text_en,image_front_small_url,image_url`;
      const response = await fetchFoodJson(url, controller.signal);
      foods = response.product && Object.keys(response.product).length
        ? [productFromApi({ ...response.product, code: response.code || value })]
        : [];
    } else {
      const params = new URLSearchParams({
        search_terms: value,
        search_simple: '1',
        action: 'process',
        json: '1',
        page_size: '12',
        fields: 'code,product_name,product_name_ru,brands,nutriments,ingredients_text,ingredients_text_ru,ingredients_text_en,image_front_small_url,image_url'
      });
      const response = await fetchFoodJson(`https://world.openfoodfacts.org/cgi/search.pl?${params}`, controller.signal);
      foods = (Array.isArray(response.products) ? response.products : [])
        .filter(product => product.product_name || product.product_name_ru)
        .map(productFromApi);
    }
    if (foodSearchController !== controller) return;
    currentFoodResults = foods;
    renderFoodLists();
    setFoodStatus(
      foods.length ? `Найдено продуктов: ${foods.length}` : barcode
        ? 'Продукт с таким штрихкодом не найден. Проверь номер или добавь запись вручную.'
        : 'Ничего не найдено. Проверь название или добавь запись вручную.',
      foods.length ? 'success' : 'empty'
    );
  } catch (error) {
    if (error.name === 'AbortError' && foodSearchController !== controller) return;
    if (error.name === 'AbortError') setFoodStatus('Поиск занял слишком много времени. Проверь интернет и попробуй ещё раз.', 'error');
    else {
      console.error('Ошибка поиска Open Food Facts:', error);
      setFoodStatus('Каталог недоступен. Проверь подключение к интернету или добавь продукт вручную.', 'error');
    }
  } finally {
    window.clearTimeout(timeout);
    if (foodSearchController === controller) {
      foodSearchController = null;
      searchButton.disabled = false;
    }
  }
}

function toggleFavorite(food) {
  const key = foodKey(food);
  const index = data.favorites.findIndex(item => foodKey(item) === key);
  if (index >= 0) data.favorites.splice(index, 1);
  else data.favorites.push({ ...food });
  if (!saveData()) return;
  renderFoodLists();
  showToast(index >= 0 ? 'Удалено из избранного.' : 'Добавлено в избранное.');
}

function addFoodToDiary(food, grams) {
  if (!Number.isFinite(grams) || grams <= 0) {
    showToast('Укажи порцию больше нуля граммов.');
    return;
  }
  data.meals.push(mealFromFood(food, grams));
  if (!saveData()) return;
  renderMealsAndProgress();
  showToast('Продукт добавлен в дневник.');
}

async function startScanner() {
  const dialog = $('#scanner-dialog');
  const status = $('#scanner-status');
  if (dialog.open) return;
  dialog.showModal();
  const session = ++scannerSession;
  const isCurrent = () => session === scannerSession && dialog.open;
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    status.textContent = 'Камера доступна только на защищённом сайте или localhost. Можно ввести штрихкод вручную.';
    return;
  }
  status.textContent = 'Запрашиваем доступ к камере…';
  const previousVideo = $('#scanner-video');
  const video = previousVideo.cloneNode(false);
  previousVideo.replaceWith(video);
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    if (!isCurrent()) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    scannerStream = stream;
    video.srcObject = scannerStream;
    await video.play();
    if (!isCurrent()) return;
    if (typeof window.BarcodeDetector === 'function') {
      const supported = typeof BarcodeDetector.getSupportedFormats === 'function'
        ? await BarcodeDetector.getSupportedFormats()
        : ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'];
      if (!isCurrent()) return;
      const formats = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'itf', 'code_128'].filter(format => supported.includes(format));
      if (!formats.length) throw new Error('В браузере нет подходящего формата штрихкода.');
      const detector = new BarcodeDetector({ formats });
      status.textContent = 'Наведи камеру на штрихкод продукта.';
      const scan = async () => {
        if (!isCurrent()) return;
        try {
          const codes = await detector.detect(video);
          if (!isCurrent()) return;
          if (codes.length && codes[0].rawValue) {
            handleScannedBarcode(codes[0].rawValue);
            return;
          }
        } catch (error) {
          if (!isCurrent()) return;
          console.error('Ошибка сканирования штрихкода:', error);
          status.textContent = 'Не удалось прочитать код. Попробуй ввести его вручную.';
          stopScanner();
          return;
        }
        scannerFrame = window.setTimeout(scan, 250);
      };
      scan();
      return;
    }

    status.textContent = 'Загружаем сканер для Safari…';
    await loadZXing();
    if (!isCurrent()) return;
    const reader = new window.ZXingBrowser.BrowserMultiFormatReader();
    status.textContent = 'Наведи заднюю камеру на штрихкод продукта.';
    const controls = await reader.decodeFromStream(stream, video, result => {
      if (result && isCurrent()) handleScannedBarcode(result.getText());
    });
    if (isCurrent()) scannerControls = controls;
    else controls.stop();
  } catch (error) {
    if (!isCurrent()) return;
    console.error('Не удалось открыть камеру:', error);
    const denied = error.name === 'NotAllowedError' || error.name === 'SecurityError';
    status.textContent = denied
      ? 'Нет доступа к камере. Разреши доступ в настройках Safari или введи штрихкод ниже.'
      : String(error.message || '').includes('ZXing')
        ? 'Сканер недоступен. Проверь интернет для первой загрузки или введи штрихкод ниже.'
        : 'Камера недоступна. Введи штрихкод ниже.';
    stopScanner();
  }
}

function loadZXing() {
  if (window.ZXingBrowser) return Promise.resolve(window.ZXingBrowser);
  if (zxingLoadPromise) return zxingLoadPromise;
  zxingLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = './zxing-browser.min.js';
    script.onload = () => window.ZXingBrowser
      ? resolve(window.ZXingBrowser)
      : reject(new Error('ZXing не загрузился.'));
    script.onerror = () => reject(new Error('Не удалось загрузить ZXing для камеры.'));
    document.head.appendChild(script);
  }).catch(error => {
    zxingLoadPromise = null;
    throw error;
  });
  return zxingLoadPromise;
}

function handleScannedBarcode(code) {
  stopScanner();
  const dialog = $('#scanner-dialog');
  if (dialog.open) dialog.close();
  $('#barcode-query').value = code;
  searchFood(code, true);
}

function stopScanner() {
  ++scannerSession;
  window.clearTimeout(scannerFrame);
  if (scannerControls) {
    scannerControls.stop();
    scannerControls = null;
  }
  if (scannerStream) {
    scannerStream.getTracks().forEach(track => track.stop());
    scannerStream = null;
  }
  $('#scanner-video').srcObject = null;
}

function renderSettings() {
  const profile = $('#profile-form');
  profile.elements.name.value = data.profile.name || '';
  profile.elements.bodyWeight.value = data.profile.bodyWeight === null ? '' : formatNumber(fromKg(data.profile.bodyWeight)).replace(/\s/g, '').replace(',', '.');
  profile.elements.height.value = data.profile.height ?? '';
  const preferences = $('#preferences-form');
  Object.entries({
    weeklyGoal: data.settings.weeklyGoal,
    weeklySetGoal: data.settings.weeklySetGoal,
    restSeconds: data.settings.restSeconds,
    dailyMealsGoal: data.settings.dailyMealsGoal,
    unit: data.settings.unit,
    theme: data.settings.theme,
    workoutReminderTime: data.settings.workoutReminderTime,
    recoveryReminderTime: data.settings.recoveryReminderTime
  }).forEach(([name, value]) => { preferences.elements[name].value = value; });
  preferences.elements.workoutReminder.checked = Boolean(data.settings.workoutReminder);
  preferences.elements.recoveryReminder.checked = Boolean(data.settings.recoveryReminder);
  preferences.querySelectorAll('input[name="schedule"]').forEach(input => {
    input.checked = data.settings.schedule.includes(Number(input.value));
  });
  preferences.querySelectorAll('input[name="recoverySchedule"]').forEach(input => {
    input.checked = data.settings.recoverySchedule.includes(Number(input.value));
  });
  const recoveryDays = data.settings.recoverySchedule.length;
  $('#recovery-goal-summary').textContent = recoveryDays
    ? `План: ${recoveryDays} ${plural(recoveryDays, 'день', 'дня', 'дней')} восстановления в неделю. Это гибкий ориентир.`
    : 'Дни восстановления не выбраны. Ты можешь изменить этот ориентир в любой момент.';
  preferences.elements.showNutritionValues.checked = data.settings.showNutritionValues;
  preferences.elements.soundsEnabled.checked = data.settings.soundsEnabled;
  preferences.elements.animationsEnabled.checked = data.settings.animationsEnabled;
  applyTheme();
}

function requestReminderPermission() {
  if (!('Notification' in window)) {
    showToast('Этот браузер не поддерживает уведомления.');
    return Promise.resolve('denied');
  }
  if (Notification.permission === 'default') return Notification.requestPermission();
  return Promise.resolve(Notification.permission);
}

function checkReminders() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const now = new Date();
  const minute = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const date = today();
  const isScheduledDay = data.settings.schedule.includes(now.getDay());
  if (isScheduledDay && data.settings.workoutReminder && minute === data.settings.workoutReminderTime && data.settings.lastWorkoutReminderDate !== date) {
    data.settings.lastWorkoutReminderDate = date;
    saveData();
    sendNotification('FitTrack — время тренировки', `${data.profile.name ? `${data.profile.name}, пора` : 'Пора'} выделить время на движение.`);
  }
  if (data.settings.recoverySchedule.includes(now.getDay()) && data.settings.recoveryReminder && minute === data.settings.recoveryReminderTime && data.settings.lastRecoveryReminderDate !== date) {
    data.settings.lastRecoveryReminderDate = date;
    saveData();
    sendNotification('FitTrack — время восстановления', 'Небольшой отдых и забота о себе тоже часть прогресса.');
  }
}

function renderChart(container, points, field, title, unit = '') {
  if (!points.length) {
    container.innerHTML = emptyMessage('Для этого упражнения пока нет выполненных подходов.');
    return;
  }
  const width = 640;
  const height = 190;
  const padX = 34;
  const padY = 24;
  const values = points.map(point => point[field]);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const spread = max - min || Math.max(1, max * 0.15);
  const coordinates = points.map((point, index) => {
    const x = points.length === 1 ? width / 2 : padX + index * (width - padX * 2) / (points.length - 1);
    const y = height - padY - ((point[field] - min) / spread) * (height - padY * 2);
    return { x, y, point };
  });
  const path = coordinates.map(({ x, y }) => `${x},${y}`).join(' ');
  const circles = coordinates.map(({ x, y, point }) =>
    `<circle cx="${x}" cy="${y}" r="5" fill="var(--green)"><title>${escapeHtml(point.dateLabel)}: ${formatNumber(point[field])} ${unit}</title></circle>`
  ).join('');
  const labels = coordinates.filter((_, index) => index === 0 || index === coordinates.length - 1 || index === Math.floor(coordinates.length / 2)).map(({ x, point }) =>
    `<text x="${x}" y="${height - 3}" text-anchor="middle" fill="var(--muted)" font-size="12">${escapeHtml(point.shortDate)}</text>`
  ).join('');
  container.innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(title)}"><line x1="${padX}" y1="${padY}" x2="${width - padX}" y2="${padY}" stroke="var(--line)"/><line x1="${padX}" y1="${height / 2}" x2="${width - padX}" y2="${height / 2}" stroke="var(--line)"/><polyline points="${path}" fill="none" stroke="var(--green)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>${circles}${labels}</svg><p class="chart-latest">Последнее значение: <strong>${formatNumber(points[points.length - 1][field])} ${unit}</strong></p>`;
}

function exerciseNames() {
  const names = new Map();
  data.workouts.forEach(workout => workout.exercises.forEach(exercise => {
    if (exercise.name.trim()) names.set(exercise.name.trim().toLocaleLowerCase('ru-RU'), exercise.name.trim());
  }));
  return [...names.values()].sort((a, b) => a.localeCompare(b, 'ru'));
}

function renderProgressCharts() {
  const select = $('#progress-exercise');
  const oldValue = select.value;
  const names = exerciseNames();
  select.innerHTML = names.length
    ? names.map(name => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('')
    : '<option value="">Добавь тренировку, чтобы увидеть график</option>';
  if (names.includes(oldValue)) select.value = oldValue;
  const selected = select.value;
  if (!selected) {
    $('#weight-chart').innerHTML = emptyMessage('Сохрани упражнение, чтобы увидеть динамику рабочего веса.');
    $('#reps-chart').innerHTML = emptyMessage('Сохрани упражнение, чтобы увидеть динамику повторений.');
    return;
  }
  const points = data.workouts
    .flatMap(workout => workout.exercises.filter(exercise => exercise.name.toLocaleLowerCase('ru-RU') === selected.toLocaleLowerCase('ru-RU'))
      .flatMap(exercise => exercise.sets.filter(set => set.completed).map(set => ({
        weight: fromKg(set.weight),
        reps: set.reps,
        date: workout.date,
        dateLabel: formatDate(workout.date, true),
        shortDate: new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' }).format(new Date(`${workout.date}T12:00:00`)).replace('.', '')
      }))))
    .sort((a, b) => a.date.localeCompare(b.date));
  const limited = points.slice(-12);
  renderChart($('#weight-chart'), limited, 'weight', 'Изменение рабочего веса', data.settings.unit === 'lb' ? 'фунт.' : 'кг');
  renderChart($('#reps-chart'), limited, 'reps', 'Изменение повторений', 'повт.');
}

function renderPersonalRecords() {
  const records = new Map();
  data.workouts.forEach(workout => workout.exercises.forEach(exercise => {
    const key = exercise.name.trim().toLocaleLowerCase('ru-RU');
    if (!key) return;
    if (!records.has(key)) records.set(key, { name: exercise.name, maxWeight: null, maxReps: null });
    const record = records.get(key);
    exercise.sets.filter(set => set.completed).forEach(set => {
      if (!record.maxWeight || set.weight > record.maxWeight.weight) record.maxWeight = { ...set, date: workout.date };
      if (!record.maxReps || set.reps > record.maxReps.reps) record.maxReps = { ...set, date: workout.date };
    });
  }));
  const rows = [...records.values()].filter(item => item.maxWeight || item.maxReps);
  $('#personal-records').innerHTML = rows.length ? rows.map(record =>
    `<article class="entry-card"><span class="entry-icon">★</span><div class="entry-content"><strong>${escapeHtml(record.name)}</strong><span>Лучший вес: ${record.maxWeight ? `${weightLabel(record.maxWeight.weight)} · ${record.maxWeight.reps} повт.` : '—'}</span><span>Больше повторений: ${record.maxReps ? `${record.maxReps.reps} · ${weightLabel(record.maxReps.weight)}` : '—'}</span></div></article>`
  ).join('') : emptyMessage('Отметь выполненные подходы — здесь появятся личные рекорды.');
}

function renderCalendar() {
  const year = calendarDate.getFullYear();
  const month = calendarDate.getMonth();
  $('#calendar-label').textContent = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' }).format(calendarDate);
  const firstDay = (new Date(year, month, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const workoutDays = new Map();
  data.workouts.forEach(workout => workoutDays.set(workout.date, (workoutDays.get(workout.date) || 0) + 1));
  const cells = Array.from({ length: firstDay }, () => '<span class="calendar-blank"></span>');
  for (let day = 1; day <= daysInMonth; day++) {
    const date = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const count = workoutDays.get(date) || 0;
    cells.push(`<button type="button" class="calendar-day${count ? ' has-workout' : ''}${date === today() ? ' is-today' : ''}${date === selectedCalendarDate ? ' selected' : ''}" data-calendar-date="${date}">${day}${count ? `<i>${count}</i>` : ''}</button>`);
  }
  $('#calendar-days').innerHTML = cells.join('');
  const workouts = data.workouts.filter(workout => workout.date === selectedCalendarDate).sort((a, b) => a.createdAt - b.createdAt);
  $('#calendar-day-workouts').innerHTML = workouts.length
    ? `<p class="muted">${formatDate(selectedCalendarDate, true)}</p>${workouts.map(renderWorkoutCard).join('')}`
    : `<div class="empty-state">${formatDate(selectedCalendarDate, true)} · тренировок нет</div>`;
}

function renderProgress() {
  renderProgressCharts();
  renderPersonalRecords();
  renderCalendar();
  $('.unit-label') && applyTheme();
}

function renderAll() {
  renderWorkouts();
  renderMeals();
  renderTemplates();
  renderSettings();
  renderProgressCharts();
  renderPersonalRecords();
  renderCalendar();
}

function exportData() {
  const content = JSON.stringify({ ...data, version: 3 }, null, 2);
  const blob = new Blob([content], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `fittrack-backup-${today()}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('Резервная копия JSON скачана.');
}

async function importData(file) {
  if (!file) return;
  if (file.size > 10 * 1024 * 1024) {
    showToast('Файл слишком большой. Максимальный размер — 10 МБ.');
    return;
  }
  try {
    const parsed = JSON.parse(await file.text());
    if (!parsed || !Array.isArray(parsed.workouts) || !Array.isArray(parsed.meals)) {
      throw new Error('В файле нет списка тренировок или питания.');
    }
    if (!window.confirm('Импорт заменит текущие данные FitTrack. Продолжить?')) return;
    window.clearInterval(timerInterval);
    timerInterval = null;
    timerDeadline = 0;
    data = normalizeData(parsed, Number(parsed.version || 1) < 2);
    if (!saveData()) return;
    resetWorkoutForm();
    renderAll();
    restoreTimer();
    showToast('Данные импортированы.');
  } catch (error) {
    console.error('Не удалось импортировать резервную копию:', error);
    showToast('Не удалось прочитать JSON. Проверь файл и попробуй ещё раз.');
  } finally {
    $('#import-file').value = '';
  }
}

function initNavigation() {
  $$('.nav-item').forEach(button => button.addEventListener('click', () => showPage(button.dataset.page)));
  $$('[data-go]').forEach(button => button.addEventListener('click', () => showPage(button.dataset.go)));
  $('.brand').addEventListener('click', event => { event.preventDefault(); showPage('home'); });
  $('#profile-button').addEventListener('click', () => showPage('settings'));
}

function motionEnabled() {
  return data.settings.animationsEnabled && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function removeSet(shell, keepFocus = false) {
  if (!shell || shell.classList.contains('set-removing')) return;
  const list = shell.parentElement;
  const sets = [...list.querySelectorAll('.set-swipe:not(.set-removing)')];
  if (sets.length < 2) {
    showToast('В упражнении должен остаться хотя бы один подход.');
    return;
  }
  const neighbor = sets[sets.indexOf(shell) + 1] || sets[sets.indexOf(shell) - 1];
  if (motionEnabled()) {
    shell.style.setProperty('--set-height', `${shell.offsetHeight}px`);
    shell.classList.add('set-removing');
    shell.querySelectorAll('input, button').forEach(control => { control.disabled = true; });
    window.setTimeout(() => shell.remove(), 220);
  } else {
    shell.remove();
  }
  reindexSets(list);
  if (keepFocus) neighbor?.querySelector('.remove-set')?.focus({ preventScroll: true });
}

function initSetSwipes(list) {
  const revealWidth = 86;
  let open = null;
  let gesture = null;
  let blockClick = false;

  function reveal(shell, visible) {
    shell.classList.toggle('set-open', visible);
    shell.querySelector('.swipe-remove-set').tabIndex = visible ? 0 : -1;
    shell.style.removeProperty('--set-offset');
    open = visible ? shell : open === shell ? null : open;
  }

  function endGesture(event, cancelled = false) {
    if (!gesture || event.pointerId !== gesture.id) return;
    const { shell, startX, startY, wasOpen, dragging } = gesture;
    gesture = null;
    shell.classList.remove('set-dragging');
    if (!dragging) return;
    const dx = event.clientX - startX;
    const dy = event.clientY - startY;
    if (cancelled) reveal(shell, wasOpen);
    else reveal(shell, wasOpen ? dx < 30 : dx <= -38 && Math.abs(dx) > Math.abs(dy));
    if (shell.hasPointerCapture(event.pointerId)) shell.releasePointerCapture(event.pointerId);
  }

  list.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    blockClick = false;
    const shell = event.target.closest('.set-swipe:not(.set-removing)');
    if (open && open !== shell) reveal(open, false);
    if (!shell || event.pointerType !== 'touch' || event.target.closest('.swipe-remove-set')) return;
    gesture = { shell, id: event.pointerId, startX: event.clientX, startY: event.clientY, wasOpen: open === shell, dragging: false };
  });
  list.addEventListener('pointermove', event => {
    if (!gesture || event.pointerId !== gesture.id) return;
    const { shell, startX, startY, wasOpen } = gesture;
    const dx = event.clientX - startX;
    const dy = event.clientY - startY;
    if (!gesture.dragging) {
      if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) { gesture = null; return; }
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.25 || (!wasOpen && dx > 0)) return;
      gesture.dragging = true;
      blockClick = true;
      shell.classList.add('set-dragging');
      shell.setPointerCapture(event.pointerId);
    }
    const offset = Math.max(-revealWidth, Math.min(0, (wasOpen ? -revealWidth : 0) + dx));
    shell.style.setProperty('--set-offset', `${offset}px`);
  });
  list.addEventListener('pointerup', event => endGesture(event));
  list.addEventListener('pointercancel', event => endGesture(event, true));
  list.addEventListener('lostpointercapture', event => endGesture(event, true));
  list.addEventListener('click', event => {
    if (!blockClick || event.detail === 0) return;
    blockClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  document.addEventListener('pointerdown', event => {
    if (open && !open.contains(event.target)) reveal(open, false);
  });
  list.addEventListener('keydown', event => {
    if (event.key === 'Escape' && open) {
      const row = open;
      reveal(row, false);
      row.querySelector('.remove-set').focus({ preventScroll: true });
    }
  });
}

function initWorkoutEvents() {
  initSetSwipes($('#exercise-list'));
  $('#add-exercise').addEventListener('click', () => addExercise());
  $('#apply-template').addEventListener('click', applyTemplate);
  $('#save-template').addEventListener('click', () => saveTemplate());
  $('#cancel-workout-edit').addEventListener('click', resetWorkoutForm);
  $('#exercise-list').addEventListener('click', event => {
    const card = event.target.closest('.exercise-card');
    if (!card) return;
    if (event.target.closest('.remove-exercise')) {
      card.remove();
      updateExerciseCount();
    } else if (event.target.closest('.add-set')) {
      addSetRow(card.querySelector('.set-list'), {}, true);
    } else if (event.target.closest('.remove-set, .swipe-remove-set')) {
      removeSet(event.target.closest('.set-swipe'), event.detail === 0);
    } else if (event.target.closest('.exercise-history-button')) {
      const timeline = card.querySelector('.exercise-timeline');
      const name = card.querySelector('.exercise-name').value.trim();
      timeline.innerHTML = name ? renderExerciseHistory(name) : emptyMessage('Сначала укажи название упражнения.');
      timeline.classList.toggle('hidden');
    }
  });
  $('#exercise-list').addEventListener('change', event => {
    if (event.target.matches('.set-complete') && event.target.checked) {
      const card = event.target.closest('.exercise-card');
      const restSeconds = Number(card.querySelector('.exercise-rest').value) || data.settings.restSeconds;
      startTimer(restSeconds, 'Отдых после подхода');
    }
  });
  $('#workout-form').addEventListener('submit', event => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const exercises = readFormExercises();
    if (!exercises.length) {
      showToast('Добавь хотя бы одно упражнение.');
      return;
    }
    const editingId = form.dataset.editingId;
    const existing = data.workouts.find(workout => workout.id === editingId);
    const workout = {
      id: existing?.id || makeId(),
      name: form.elements.name.value.trim(),
      date: existing?.date || today(),
      createdAt: existing?.createdAt || Date.now(),
      exercises
    };
    if (existing) data.workouts[data.workouts.indexOf(existing)] = workout;
    else data.workouts.push(workout);
    if (!saveData()) return;
    resetWorkoutForm();
    renderAll();
    showToast(existing ? 'Изменения тренировки сохранены.' : 'Тренировка сохранена.');
  });
  $('#workout-history').addEventListener('click', handleWorkoutAction);
  $('#recent-workouts').addEventListener('click', handleWorkoutAction);
  $('#calendar-day-workouts').addEventListener('click', handleWorkoutAction);
}

function handleWorkoutAction(event) {
  const button = event.target.closest('[data-workout-action]');
  if (!button) return;
  const workout = data.workouts.find(item => item.id === button.dataset.id);
  if (!workout) return;
  if (button.dataset.workoutAction === 'edit') editWorkout(workout);
  if (button.dataset.workoutAction === 'template') saveTemplate(workout.exercises, workout.name);
  if (button.dataset.workoutAction === 'delete' && window.confirm(`Удалить тренировку «${workout.name}»?`)) {
    data.workouts = data.workouts.filter(item => item.id !== workout.id);
    if (saveData()) {
      renderAll();
      showToast('Тренировка удалена.');
    }
  }
}

function initMealEvents() {
  $('#food-search-form').addEventListener('submit', event => {
    event.preventDefault();
    searchFood($('#food-query').value);
  });
  $('#barcode-search').addEventListener('click', () => searchFood($('#barcode-query').value, true));
  $('#scan-barcode').addEventListener('click', startScanner);
  $('#close-scanner').addEventListener('click', () => { stopScanner(); $('#scanner-dialog').close(); });
  $('#stop-scanner').addEventListener('click', () => { stopScanner(); $('#scanner-dialog').close(); });
  $('#scanner-dialog').addEventListener('close', event => {
    if (!event.currentTarget.open) stopScanner();
  });
  window.addEventListener('pagehide', () => {
    const dialog = $('#scanner-dialog');
    if (dialog.open) dialog.close();
    stopScanner();
  });
  $('#scanner-manual-form').addEventListener('submit', event => {
    event.preventDefault();
    const code = $('#scanner-manual-code').value.trim();
    if (!/^\d{8,14}$/.test(code)) {
      $('#scanner-status').textContent = 'Штрихкод должен содержать от 8 до 14 цифр.';
      return;
    }
    $('#barcode-query').value = code;
    stopScanner();
    $('#scanner-dialog').close();
    searchFood(code, true);
  });
  $('#food-results').addEventListener('click', handleFoodAction);
  $('#favorite-foods').addEventListener('click', handleFoodAction);
  $('#meal-history').addEventListener('click', event => {
    const button = event.target.closest('[data-meal-delete]');
    if (!button || !window.confirm('Удалить эту запись из дневника?')) return;
    data.meals = data.meals.filter(meal => meal.id !== button.dataset.mealDelete);
    if (saveData()) {
      renderMealsAndProgress();
      showToast('Запись удалена.');
    }
  });
  $('#meal-form').addEventListener('submit', event => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    data.meals.push({
      id: makeId(),
      name: form.elements.name.value.trim(),
      calories: Number(form.elements.calories.value),
      protein: Number(form.elements.protein.value),
      fat: Number(form.elements.fat.value),
      carbs: Number(form.elements.carbs.value),
      ingredients: form.elements.ingredients.value.trim(),
      foodCode: null,
      grams: 0,
      date: today(),
      createdAt: Date.now()
    });
    if (!saveData()) return;
    form.reset();
    renderMealsAndProgress();
    showToast('Запись добавлена в дневник.');
  });
}

function handleFoodAction(event) {
  const button = event.target.closest('[data-food-action]');
  if (!button) return;
  const food = foodItemsByKey.get(button.dataset.foodKey);
  if (!food) return;
  if (button.dataset.foodAction === 'favorite') {
    toggleFavorite(food);
    return;
  }
  const grams = Number(button.closest('.food-card').querySelector('.food-portion').value);
  addFoodToDiary(food, grams);
}

function initSettingsEvents() {
  $('#profile-form').addEventListener('submit', event => {
    event.preventDefault();
    const form = event.currentTarget;
    data.profile = {
      name: form.elements.name.value.trim(),
      bodyWeight: form.elements.bodyWeight.value ? toKg(Number(form.elements.bodyWeight.value)) : null,
      height: form.elements.height.value ? Number(form.elements.height.value) : null
    };
    if (saveData()) {
      applyTheme();
      showToast('Профиль сохранён.');
    }
  });
  $('#preferences-form').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const previousRestSeconds = data.settings.restSeconds;
    const schedule = [...form.querySelectorAll('input[name="schedule"]:checked')].map(input => Number(input.value));
    const recoverySchedule = [...form.querySelectorAll('input[name="recoverySchedule"]:checked')].map(input => Number(input.value));
    data.settings = {
      ...data.settings,
      weeklyGoal: Number(form.elements.weeklyGoal.value),
      weeklySetGoal: Number(form.elements.weeklySetGoal.value),
      restSeconds: Number(form.elements.restSeconds.value),
      dailyMealsGoal: Number(form.elements.dailyMealsGoal.value),
      unit: form.elements.unit.value,
      theme: form.elements.theme.value,
      schedule,
      recoverySchedule,
      workoutReminder: form.elements.workoutReminder.checked,
      workoutReminderTime: form.elements.workoutReminderTime.value || '18:00',
      recoveryReminder: form.elements.recoveryReminder.checked,
      recoveryReminderTime: form.elements.recoveryReminderTime.value || '21:00',
      showNutritionValues: form.elements.showNutritionValues.checked,
      soundsEnabled: form.elements.soundsEnabled.checked,
      animationsEnabled: form.elements.animationsEnabled.checked
    };
    if (data.settings.workoutReminder || data.settings.recoveryReminder) {
      const permission = await requestReminderPermission();
      if (permission !== 'granted') showToast('Уведомления не разрешены. Настройки сохранены, но напоминания не появятся.');
    }
    if (saveData()) {
      if (!timerInterval && !data.timerState && timerRemaining === previousRestSeconds) {
        timerRemaining = data.settings.restSeconds;
      }
      renderAll();
      renderTimer();
      showToast('Настройки сохранены.');
    }
  });
  $('#export-data').addEventListener('click', exportData);
  $('#import-data').addEventListener('click', () => $('#import-file').click());
  $('#import-file').addEventListener('change', event => importData(event.target.files[0]));
  $('#delete-data').addEventListener('click', () => {
    if (!window.confirm('Удалить все тренировки, питание, шаблоны, избранное и настройки? Это действие нельзя отменить.')) return;
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(PREVIOUS_STORAGE_KEY);
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch (error) {
      console.error('Не удалось удалить сохранённые данные FitTrack:', error);
      showToast('Не удалось удалить данные. Проверь разрешения браузера.');
      return;
    }
    data = DEFAULT_DATA();
    window.clearInterval(timerInterval);
    timerInterval = null;
    timerDeadline = 0;
    timerRemaining = data.settings.restSeconds;
    resetWorkoutForm();
    currentFoodResults = [];
    setFoodStatus('');
    $('#timer-status').textContent = 'Таймер готов';
    renderTimer();
    renderFoodLists();
    renderAll();
    showToast('Данные удалены.');
  });
}

function initProgressEvents() {
  $('#progress-exercise').addEventListener('change', renderProgressCharts);
  $('#calendar-prev').addEventListener('click', () => {
    calendarDate = new Date(calendarDate.getFullYear(), calendarDate.getMonth() - 1, 1);
    renderCalendar();
  });
  $('#calendar-next').addEventListener('click', () => {
    calendarDate = new Date(calendarDate.getFullYear(), calendarDate.getMonth() + 1, 1);
    renderCalendar();
  });
  $('#calendar-days').addEventListener('click', event => {
    const button = event.target.closest('[data-calendar-date]');
    if (!button) return;
    selectedCalendarDate = button.dataset.calendarDate;
    renderCalendar();
  });
}

function init() {
  initNavigation();
  initWorkoutEvents();
  initMealEvents();
  initSettingsEvents();
  initProgressEvents();
  $('#timer-toggle').addEventListener('click', toggleTimer);
  $('#timer-reset').addEventListener('click', resetTimer);
  $('#timer-minus').addEventListener('click', () => adjustTimer(-15));
  $('#timer-plus').addEventListener('click', () => adjustTimer(15));
  $('#timer-skip').addEventListener('click', skipTimer);
  $('#floating-timer').addEventListener('click', () => showPage('training'));
  function syncTimerOnReturn() {
    if (document.hidden || !timerInterval) return;
    timerRemaining = Math.max(0, Math.ceil((timerDeadline - Date.now()) / 1000));
    if (timerRemaining <= 0) finishTimer();
    else renderTimer();
  }
  document.addEventListener('visibilitychange', syncTimerOnReturn);
  window.addEventListener('pageshow', syncTimerOnReturn);
  $('#today-label').textContent = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()).toLocaleUpperCase('ru-RU');
  renderAll();
  restoreTimer();
  reminderInterval = window.setInterval(checkReminders, 30000);

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferredInstallPrompt = event;
    $('#install-button').classList.remove('hidden');
  });
  $('#install-button').addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    $('#install-button').classList.add('hidden');
  });

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./service-worker.js').catch(error => {
        console.error('Не удалось запустить офлайн-режим:', error);
        showToast('Не удалось включить офлайн-режим.');
      });
    });
  }
}

init();
