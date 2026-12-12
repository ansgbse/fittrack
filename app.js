const STORAGE_KEY = 'fittrack-data-v5';
const PREVIOUS_STORAGE_KEY = 'fittrack-data-v4';
const THIRD_STORAGE_KEY = 'fittrack-data-v3';
const OLDER_STORAGE_KEY = 'fittrack-data-v2';
const LEGACY_STORAGE_KEY = 'fittrack-data-v1';
const LAST_SAVED_KEY = 'fittrack-last-saved-v4';
const DEFAULT_SETTINGS = {
  weeklyGoal: 0,
  weeklySetGoal: 0,
  restSeconds: 90,
  dailyMealsGoal: 3,
  unit: 'kg',
  theme: 'winter',
  customAccent: '',
  glassOpacity: 78,
  glassBlur: 24,
  glowIntensity: 55,
  snowEnabled: true,
  snowIntensity: 55,
  decorationsEnabled: true,
  soundChoice: 'tone',
  soundVolume: 18,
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
  version: 5,
  profile: { name: '', bodyWeight: null, height: null },
  settings: { ...DEFAULT_SETTINGS },
  timerState: null,
  workouts: [],
  meals: [],
  templates: [],
  favorites: [],
  exerciseFavorites: [],
  customExercises: [],
  restDays: [],
  cardio: [],
  activeWorkout: null,
  equipment: [],
  treadmillIntervals: [],
  nutritionNotes: []
});
const localDateKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const today = () => localDateKey(new Date());
const makeId = () => `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];

let dataStorageSource = null;
let dataLoadWarning = '';
let dataWritesBlocked = false;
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
let activeWorkoutStartedAt = 0;
let timerAudioContext = null;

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
    equipmentId: typeof exercise.equipmentId === 'string' ? exercise.equipmentId : '',
    equipmentName: String(exercise.equipmentName || '').slice(0,100),
    equipmentPhotoIds: Array.isArray(exercise.equipmentPhotoIds) ? exercise.equipmentPhotoIds.filter(id=>typeof id==='string') : [],
    exerciseType: ['strength','bodyweight','cardio'].includes(exercise.exerciseType) ? exercise.exerciseType : 'strength',
    durationSeconds: Math.max(0, Number(exercise.durationSeconds) || 0),
    distanceKm: Math.max(0, Number(exercise.distanceKm) || 0),
    exerciseId: typeof exercise.exerciseId === 'string' ? exercise.exerciseId : null,
    muscleGroups: Array.isArray(exercise.muscleGroups) ? [...new Set(exercise.muscleGroups.filter(group => typeof group === 'string'))] : [],
    note: String(exercise.note || ''),
    restSeconds: Number(exercise.restSeconds) > 0
      ? Math.min(3600, Number(exercise.restSeconds))
      : null,
    photoIds: Array.isArray(exercise.photoIds) ? exercise.photoIds.filter(id=>typeof id==='string') : [],
    sets: sourceSets.map(set => ({
      id: set.id || makeId(),
      weight: Math.max(0, Number(set.weight) || 0),
      reps: Math.max(0, Number(set.reps) || 0),
      durationSeconds: Math.max(0, Number(set.durationSeconds) || 0),
      rpe: Number.isInteger(Number(set.rpe)) && Number(set.rpe) >= 1 && Number(set.rpe) <= 10
        ? Number(set.rpe)
        : null,
      completed: legacy || Boolean(set.completed),
      completedAt: set.completedAt || null
    }))
  };
}

function normalizeWellbeing(value) {
  const source = value && typeof value === 'object' ? value : {};
  const keys = ['energy', 'sleep', 'fatigue', 'mood', 'discomfort', 'overallBefore', 'overallAfter'];
  return Object.fromEntries(keys.map(key => {
    const number = Number(source[key]);
    return [key, Number.isInteger(number) && number >= 1 && number <= 5 ? number : null];
  }));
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
  clean.settings.theme = ['winter','arctic-ice','polar-night','northern-lights','christmas','snow-white','frozen-purple','neon-green','ocean-blue','cyber-purple','crimson-red','sunset-orange','ice-cyan','rose-pink','monochrome','amoled-black','light-mode','green','lime','violet'].includes(clean.settings.theme) ? clean.settings.theme : 'winter';
  clean.settings.customAccent = /^#[0-9a-f]{6}$/i.test(clean.settings.customAccent || '') ? clean.settings.customAccent : '';
  clean.settings.glassOpacity = Math.max(20, Math.min(100, Number.isFinite(Number(clean.settings.glassOpacity)) ? Number(clean.settings.glassOpacity) : 78));
  clean.settings.glassBlur = Math.max(0, Math.min(40, Number.isFinite(Number(clean.settings.glassBlur)) ? Number(clean.settings.glassBlur) : 24));
  clean.settings.glowIntensity = Math.max(0, Math.min(100, Number.isFinite(Number(clean.settings.glowIntensity)) ? Number(clean.settings.glowIntensity) : 55));
  clean.settings.snowEnabled = clean.settings.snowEnabled !== false;
  clean.settings.snowIntensity = Math.max(0, Math.min(100, Number.isFinite(Number(clean.settings.snowIntensity)) ? Number(clean.settings.snowIntensity) : 55));
  clean.settings.decorationsEnabled = clean.settings.decorationsEnabled !== false;
  clean.settings.soundChoice = ['tone','chime','beep'].includes(clean.settings.soundChoice) ? clean.settings.soundChoice : 'tone';
  clean.settings.soundVolume = Math.max(0, Math.min(100, Number.isFinite(Number(clean.settings.soundVolume)) ? Number(clean.settings.soundVolume) : 18));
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
    startedAt: Number(workout.startedAt) || null,
    finishedAt: Number(workout.finishedAt) || null,
    durationSeconds: Math.max(0, Number(workout.durationSeconds) || 0),
    notes: String(workout.notes || '').slice(0, 1000),
    wellbeing: normalizeWellbeing(workout.wellbeing),
    cardio: (Array.isArray(workout.cardio) ? workout.cardio : []).map(item => window.FitTrackCardio.normalizeEntry(item, workout.date)).filter(Boolean),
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
    estimated: meal.estimated === true,
    grams: Math.max(0, Number(meal.grams) || 0),
    date: /^\d{4}-\d{2}-\d{2}$/.test(meal.date || '') ? meal.date : today(),
    createdAt: Number(meal.createdAt) || Date.now()
  }));
  clean.templates = (Array.isArray(source.templates) ? source.templates : []).map(template => ({
    id: template.id || makeId(),
    name: String(template.name || 'Шаблон'),
    category: String(template.category || 'Пользовательские').slice(0, 40),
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
  clean.exerciseFavorites = Array.isArray(source.exerciseFavorites)
    ? [...new Set(source.exerciseFavorites.filter(id => typeof id === 'string'))]
    : [];
  clean.customExercises = window.FitTrackExerciseLibrary.normalizeCustomList(source.customExercises);
  const equipmentCategories = ['Силовые тренажёры','Блочные тренажёры','Свободные веса','Беговые дорожки','Велотренажёры','Эллиптические тренажёры','Гребные тренажёры','Другие'];
  clean.equipment = (Array.isArray(source.equipment) ? source.equipment : []).map(item => ({
    id: item.id || makeId(),
    name: String(item.name || '').trim().slice(0, 100),
    category: equipmentCategories.includes(item.category) ? item.category : 'Другие',
    muscleGroups: Array.isArray(item.muscleGroups) ? item.muscleGroups.filter(value => typeof value === 'string').slice(0, 20) : [],
    description: String(item.description || '').slice(0, 1000),
    metric: ['strength','bodyweight','treadmill','bike','elliptical','rower','cardio'].includes(item.metric) ? item.metric : undefined,
    notes: String(item.notes || '').slice(0, 1000),
    measureType: ['weight-reps','reps-duration','cardio'].includes(item.measureType) ? item.measureType : 'weight-reps',
    photoIds: Array.isArray(item.photoIds) ? item.photoIds.filter(id => typeof id === 'string') : [],
    favorite: Boolean(item.favorite),
    createdAt: Number(item.createdAt) || Date.now()
  })).filter(item => item.name);
  clean.treadmillIntervals = (Array.isArray(source.treadmillIntervals) ? source.treadmillIntervals : []).map(item => ({
    id: item.id || makeId(),
    seconds: Math.max(0, Number(item.seconds) || 0),
    speed: Math.max(0, Number(item.speed) || 0),
    incline: Math.max(0, Number(item.incline) || 0)
  }));
  clean.restDays = Array.isArray(source.restDays)
    ? [...new Set(source.restDays.filter(date => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)))]
    : [];
  clean.cardio = (Array.isArray(source.cardio) ? source.cardio : []).map(item => ({
    id: item.id || makeId(), name: String(item.name || 'Кардио'), type: String(item.type || 'Другие'),
    date: /^\d{4}-\d{2}-\d{2}$/.test(item.date || '') ? item.date : today(),
    durationSeconds: Math.max(0, Number(item.durationSeconds) || 0),
    distanceKm: Math.max(0, Number(item.distanceKm) || 0),
    avgSpeed: Math.max(0, Number(item.avgSpeed) || 0),
    pace: item.pace == null ? '' : String(item.pace).slice(0, 20),
    incline: Math.max(0, Number(item.incline) || 0),
    approximate: Boolean(item.approximate),
    equipmentId: typeof item.equipmentId === 'string' ? item.equipmentId : '',
    intervals: Array.isArray(item.intervals) ? item.intervals.map(interval => ({
      seconds: Math.max(0, Number(interval.seconds) || 0),
      speed: Math.max(0, Number(interval.speed) || 0),
      incline: Math.max(0, Number(interval.incline) || 0)
    })) : [],
    notes: String(item.notes || '').slice(0, 1000),
    createdAt: Number(item.createdAt) || Date.now()
  }));
  clean.nutritionNotes = (Array.isArray(source.nutritionNotes) ? source.nutritionNotes : []).map(note => ({
    id: note.id || makeId(), date: /^\d{4}-\d{2}-\d{2}$/.test(note.date || '') ? note.date : today(),
    wellbeing: String(note.wellbeing || '').slice(0, 1000),
    recovery: String(note.recovery || '').slice(0, 1000),
    createdAt: Number(note.createdAt) || Date.now()
  }));
  clean.activeWorkout = source.activeWorkout && typeof source.activeWorkout === 'object'
    ? {
      id: source.activeWorkout.id || makeId(), name: String(source.activeWorkout.name || 'Активная тренировка'),
      startedAt: Number(source.activeWorkout.startedAt) || Date.now(),
      pausedAt: Number(source.activeWorkout.pausedAt) || 0,
      pausedMilliseconds: Math.max(0, Number(source.activeWorkout.pausedMilliseconds) || 0),
      exercises: (Array.isArray(source.activeWorkout.exercises) ? source.activeWorkout.exercises : []).map(exercise => normalizeExercise(exercise)),
      notes: String(source.activeWorkout.notes || '').slice(0, 1000),
      wellbeing: normalizeWellbeing(source.activeWorkout.wellbeing),
      cardio: window.FitTrackCardio.normalizeState(source.activeWorkout.cardio)
    } : null;
  return clean;
}

function validStoredData(parsed) {
  return window.FitTrackBackup.isValidPayload(parsed);
}

function getCurrentDataSnapshot() {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored) {
    try {
      if (validStoredData(JSON.parse(stored))) return stored;
    } catch (error) {}
  }
  return dataStorageSource || JSON.stringify(data);
}

function loadData() {
  try {
    const current = localStorage.getItem(STORAGE_KEY);
    if (current) {
      const parsed = JSON.parse(current);
      if (!validStoredData(parsed)) throw new Error('Текущая копия данных имеет неверный формат.');
      dataStorageSource = current;
      return normalizeData(parsed);
    }
    const sources = [
      { key: PREVIOUS_STORAGE_KEY, legacy: false },
      { key: THIRD_STORAGE_KEY, legacy: false },
      { key: OLDER_STORAGE_KEY, legacy: false },
      { key: LEGACY_STORAGE_KEY, legacy: true }
    ];
    for (const source of sources) {
      const stored = localStorage.getItem(source.key);
      if (!stored) continue;
      const parsed = JSON.parse(stored);
      if (!validStoredData(parsed)) throw new Error(`Сохранённые данные ${source.key} имеют неверный формат.`);
      window.FitTrackBackup.create(stored, 'Перед обновлением FitTrack 5.2', true);
      const migrated = normalizeData(parsed, source.legacy);
      migrated.version = 5;
      const serialized = JSON.stringify(migrated);
      localStorage.setItem(STORAGE_KEY, serialized);
      dataStorageSource = serialized;
      try {
        localStorage.setItem(LAST_SAVED_KEY, new Date().toISOString());
      } catch (metadataError) {
        console.error('Не удалось обновить дату миграции FitTrack:', metadataError);
      }
      return migrated;
    }
    return DEFAULT_DATA();
  } catch (error) {
    console.error('Не удалось загрузить сохранённые данные FitTrack:', error);
    try {
      const backup = window.FitTrackBackup.read().find(entry => {
        try {
          return validStoredData(JSON.parse(entry.data));
        } catch (error) {
          return false;
        }
      });
      if (backup) {
        dataLoadWarning = 'Основные данные повреждены. Загружена последняя исправная локальная копия.';
        dataStorageSource = backup.data;
        return normalizeData(JSON.parse(backup.data));
      }
    } catch (backupError) {
      console.error('Не удалось прочитать историю локальных копий:', backupError);
    }
    dataWritesBlocked = true;
    dataLoadWarning = 'Данные не удалось прочитать. Новые записи временно защищены от перезаписи; импортируй исправную копию или подтверди удаление.';
    return DEFAULT_DATA();
  }
}

function saveData(allowRecovery = false, snapshot = true) {
  if (dataWritesBlocked && !allowRecovery) {
    showToast('Сохранение заблокировано, чтобы не перезаписать повреждённые данные. Импортируй копию или подтверди удаление.');
    return false;
  }
  try {
    const current = getCurrentDataSnapshot();
    if (current && snapshot) {
      try {
        window.FitTrackBackup.create(current, 'Автоматическая локальная копия');
      } catch (error) {
        console.error('Не удалось создать автоматическую копию FitTrack:', error);
        showToast('Автокопию создать не удалось. Освободи место в браузере или экспортируй JSON.');
      }
    }
    data.version = 5;
    const serialized = JSON.stringify(data);
    localStorage.setItem(STORAGE_KEY, serialized);
    dataStorageSource = serialized;
    dataWritesBlocked = false;
    try {
      localStorage.setItem(LAST_SAVED_KEY, new Date().toISOString());
    } catch (error) {
      console.error('Не удалось обновить дату сохранения FitTrack:', error);
    }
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
  } catch (error) {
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
  if (name !== 'active' && $('#page-active').classList.contains('active')) updateLiveForm(true);
  $$('.page').forEach(page => page.classList.toggle('active', page.id === `page-${name}`));
  syncWorkoutChrome();
  const navPage = ['library','cardio','workout-editor'].includes(name) ? 'training' : name === 'assistant' ? 'progress' : name;
  $$('.nav-item').forEach(item => item.classList.toggle('active', item.dataset.page === navPage));
  $('#app-main').focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: motionEnabled() ? 'smooth' : 'instant' });
}

function emptyMessage(message) {
  return `<div class="empty-state">${message}</div>`;
}

function applyTheme() {
  document.documentElement.dataset.theme = data.settings.theme;
  document.documentElement.dataset.animations = data.settings.animationsEnabled ? 'on' : 'off';
  document.documentElement.dataset.decorations = data.settings.decorationsEnabled ? 'on' : 'off';
  document.documentElement.dataset.snow = data.settings.snowEnabled ? 'on' : 'off';
  if (/^#[0-9a-f]{6}$/i.test(data.settings.customAccent || '')) {
    document.documentElement.style.setProperty('--green', data.settings.customAccent);
  } else {
    document.documentElement.style.removeProperty('--green');
  }
  document.documentElement.style.setProperty('--glass-opacity', `${data.settings.glassOpacity / 100}`);
  document.documentElement.style.setProperty('--glass-blur', `${data.settings.glassBlur}px`);
  document.documentElement.style.setProperty('--glow-intensity', `${data.settings.glowIntensity / 100}`);
  document.documentElement.style.setProperty('--snow-intensity', String(data.settings.snowIntensity / 100));
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    const themeColors = {
      winter:'#091629', 'arctic-ice':'#79bcd4', 'polar-night':'#07132c',
      'northern-lights':'#071d24', christmas:'#7a1218', 'snow-white':'#edf4f7',
      'frozen-purple':'#24163f', 'neon-green':'#090b09', 'ocean-blue':'#07131e',
      'cyber-purple':'#120b1b', 'crimson-red':'#1b090a', 'sunset-orange':'#1b1109',
      'ice-cyan':'#091719', 'rose-pink':'#1a0c12', monochrome:'#111311',
      'amoled-black':'#000000', 'light-mode':'#eef1eb'
    };
    metaTheme.setAttribute('content', themeColors[data.settings.theme] || '#091629');
  }
  syncSnow();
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
  const names = [...workout.exercises, ...(workout.cardio || [])].map(exercise => escapeHtml(exercise.name)).join(', ') || 'Без упражнений';
  return `<article class="entry-card workout-entry">
    <span class="entry-icon">↗</span>
    <div class="entry-content"><strong>${escapeHtml(workout.name)}</strong><span>${formatDate(workout.date)} · ${workout.exercises.length} упр. · ${completed}/${sets} подходов${workout.cardio?.length ? ' · кардио: ' + workout.cardio.length : ''}${workout.durationSeconds ? ` · ${formatDuration(workout.durationSeconds)}` : ''}</span><span class="workout-exercise-names">${names}</span></div>
    <div class="entry-actions"><button type="button" class="small-action" data-workout-action="summary" data-id="${escapeHtml(workout.id)}">Итоги</button><button type="button" class="small-action" data-workout-action="edit" data-id="${escapeHtml(workout.id)}">Изменить</button><button type="button" class="small-action" data-workout-action="template" data-id="${escapeHtml(workout.id)}">Шаблон</button><button type="button" class="small-action danger-text" data-workout-action="delete" data-id="${escapeHtml(workout.id)}">Удалить</button></div>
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
  const hasOptionalGoal = data.settings.weeklyGoal || data.settings.weeklySetGoal;
  $('#weekly-goal-summary').innerHTML = hasOptionalGoal
    ? `<span>Твой необязательный ориентир</span><strong>${weekWorkouts} / ${data.settings.weeklyGoal} тренировок · ${weekSets} / ${data.settings.weeklySetGoal} подходов</strong><div class="macro-track"><i style="width:${data.settings.weeklyGoal ? Math.min(weekWorkouts / data.settings.weeklyGoal * 100, 100) : 0}%"></i></div><small>Отдых и гибкий график — это нормально.</small>`
    : `<span>Без обязательного расписания</span><strong>${weekWorkouts} тренировок за 7 дней</strong><small>Отдых — часть восстановления; выбирай свой ритм.</small>`;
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
    `<article class="entry-card"><span class="entry-icon">◉</span><div class="entry-content"><strong>${escapeHtml(meal.name)}</strong>${meal.estimated ? '<span>≈ Приблизительная оценка</span>' : ''}<span>Б ${nutritionValue(meal.protein, ' г')} · Ж ${nutritionValue(meal.fat, ' г')} · У ${nutritionValue(meal.carbs, ' г')}</span>${meal.ingredients ? `<span>${escapeHtml(meal.ingredients)}</span>` : ''}</div><div class="entry-side"><strong>${nutritionValue(meal.calories, ' ккал')}</strong><span>${new Date(meal.createdAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</span><button class="small-action danger-text" data-meal-delete="${escapeHtml(meal.id)}" type="button">Удалить</button></div></article>`
  ).join('') : emptyMessage('Сегодня записей пока нет. Добавь первый приём пищи.');
  $('#meal-count').textContent = `${mealsToday.length} ${plural(mealsToday.length, 'запись', 'записи', 'записей')}`;
  $('#progress-meals').textContent = data.meals.length;
}

function renderNutritionHistory() {
  const from = $('#meal-history-from')?.value || '';
  const to = $('#meal-history-to')?.value || '';
  const filtered = data.meals.filter(meal =>
    (!from || meal.date >= from) && (!to || meal.date <= to)
  ).sort((a,b) => b.createdAt - a.createdAt);
  $('#nutrition-history').innerHTML = filtered.length
    ? filtered.map(meal => `<article class="entry-card"><span class="entry-icon">◉</span><div class="entry-content"><strong>${escapeHtml(meal.name)}</strong><span>${formatDate(meal.date, true)} · ${meal.estimated ? '≈ ' : ''}${nutritionValue(meal.calories, ' ккал')}</span></div></article>`).join('')
    : emptyMessage('Нет записей питания за выбранный период.');
  const foods = new Map();
  filtered.forEach(meal => foods.set(meal.name, (foods.get(meal.name) || 0) + 1));
  $('#nutrition-history-foods').innerHTML = foods.size
    ? [...foods].sort((a,b) => b[1]-a[1]).map(([name,count]) => `<article class="entry-card"><div class="entry-content"><strong>${escapeHtml(name)}</strong><span>${count} ${plural(count,'запись','записи','записей')} в выбранном периоде</span></div></article>`).join('')
    : emptyMessage('История продуктов и блюд пуста.');
  const dates = new Set(filtered.map(meal => meal.date));
  const monthBase = selectedCalendarDate ? new Date(`${selectedCalendarDate}T12:00:00`) : new Date();
  monthBase.setDate(1);
  const year = monthBase.getFullYear(), month = monthBase.getMonth();
  const firstDay = (new Date(year,month,1).getDay()+6)%7;
  const days = new Date(year,month+1,0).getDate();
  let html = '';
  for(let i=0;i<firstDay;i++) html += '<button type="button" disabled></button>';
  for(let day=1;day<=days;day++){const key=localDateKey(new Date(year,month,day));html+=`<button type="button" data-meal-calendar-date="${key}" class="${dates.has(key)?'has-meals':''}">${day}</button>`;}
  $('#meal-calendar').innerHTML = html;
  $('#nutrition-notes-history').innerHTML = data.nutritionNotes.length
    ? [...data.nutritionNotes].sort((a,b)=>b.createdAt-a.createdAt).map(note=>`<article class="entry-card"><div class="entry-content"><strong>${formatDate(note.date,true)}</strong>${note.wellbeing?`<span>Самочувствие: ${escapeHtml(note.wellbeing)}</span>`:''}${note.recovery?`<span>Восстановление: ${escapeHtml(note.recovery)}</span>`:''}</div></article>`).join('')
    : emptyMessage('Заметки о самочувствии пока не добавлены.');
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

function addSetRow(list, set = {}, animate = false, previousSet = null) {
  const fragment = $('#set-template').content.cloneNode(true);
  const row = fragment.querySelector('.set-row');
  row.dataset.setId = set.id || makeId();
  row.querySelector('.set-weight').value = set.weight === undefined ? '' : String(Math.round(fromKg(set.weight)*100)/100);
  row.querySelector('.set-reps').value = set.reps || '';
  row.querySelector('.set-duration').value = set.durationSeconds || '';
  row.dataset.completedAt = set.completedAt || '';
  row.querySelector('.set-rpe').value = set.rpe || '';
  row.querySelector('.set-complete').checked = Boolean(set.completed);
  const previous = fragment.querySelector('.previous-set-info');
  previous.textContent = previousSet
    ? `Предыдущий: ${weightLabel(previousSet.weight)} × ${previousSet.reps || 0}${previousSet.rpe ? ` · RPE ${previousSet.rpe}` : ''}`
    : '';
  if (animate) fragment.querySelector('.set-swipe').classList.add('set-added');
  list.appendChild(fragment);
  reindexSets(list);
  syncExerciseType(list.closest('.exercise-card'));
}

function syncExerciseType(card) {
  const bw = card.dataset.exerciseType === 'bodyweight';
  const legacyCardio = card.dataset.exerciseType === 'cardio';
  const optionalDuration = bw || legacyCardio;
  for (const node of card.querySelectorAll('.set-weight,.set-rpe,.set-heading-weight,.set-heading-rpe,.exercise-rest-setting,.rpe-note')) node.hidden = optionalDuration;
  for (const node of card.querySelectorAll('.set-duration,.set-heading-duration')) node.hidden = !optionalDuration;
  for (const field of card.querySelectorAll('.set-weight,.set-reps,.set-rpe')) field.required = !optionalDuration && !field.matches('.set-rpe');
}

function addExercise(exercise = null) {
  const fragment = $('#exercise-template').content.cloneNode(true);
  const card = fragment.querySelector('.exercise-card');
  card.dataset.exerciseId = exercise?.id || makeId();
  card.dataset.catalogId = exercise?.exerciseId || '';
  card.dataset.exerciseType = exercise?.exerciseType || 'strength';
  card.dataset.equipmentId = exercise?.equipmentId || '';
  card.dataset.equipmentName = exercise?.equipmentName || '';
  card.dataset.equipmentPhotoIds = JSON.stringify(exercise?.equipmentPhotoIds || []);
  card.dataset.legacyDuration = exercise?.durationSeconds || 0;
  card.dataset.legacyDistance = exercise?.distanceKm || 0;
  const type = card.querySelector('.fit52-type-select');
  type.value = card.dataset.exerciseType;
  type.closest('label').hidden = Boolean(exercise?.equipmentId || exercise?.exerciseType === 'cardio');
  card.dataset.muscleGroups = Array.isArray(exercise?.muscleGroups) ? exercise.muscleGroups.join(',') : '';
  card.dataset.photoIds=JSON.stringify(Array.isArray(exercise?.photoIds)?exercise.photoIds:[]);
  card.querySelector('.exercise-name').value = exercise?.name || '';
  card.querySelector('.exercise-note').value = exercise?.note || '';
  card.querySelector('.exercise-rest').value = exercise?.restSeconds || '';
  const setList = card.querySelector('.set-list');
  const unitLabel=card.querySelector('.unit-label');
  if (unitLabel) unitLabel.textContent=data.settings.unit==='lb'?'фунты':'кг';
  const previous = exercise?.name ? findExerciseHistory(exercise.name, $('#workout-form').dataset.editingId)[0]?.exercise : null;
  const sets = exercise?.sets?.length ? exercise.sets : [{}];
  sets.forEach((set, index) => addSetRow(setList, set, false, previous?.sets[index]));
  card.dataset.previousWorkoutId = previous?.id || '';
  card.querySelector('.copy-previous-sets').classList.toggle('hidden', !previous);
  card.querySelector('.exercise-name').addEventListener('input', () => updatePreviousSetPreviews(card));
  if (!exercise) card.classList.add('exercise-added');
  $('#exercise-list').appendChild(fragment);
  updateExerciseCount();
  syncExerciseType(card);
  renderExercisePhotos(card).catch(()=>{});
  if (card.dataset.equipmentId || card.dataset.equipmentName) {
    const preview=card.querySelector('.fit52-machine-preview');
    preview.hidden=false;
    const equipment=data.equipment.find(item=>item.id===card.dataset.equipmentId);
    preview.querySelector('span').textContent=card.dataset.equipmentName || equipment?.name || 'Тренажёр';
    const img=preview.querySelector('img');
    const id=exercise?.equipmentPhotoIds?.[0] || equipment?.photoIds?.[0];
    if (id) getPhoto(id).then(blob=>{
      if (!blob || !img.isConnected) return;
      const url=URL.createObjectURL(blob);
      img.addEventListener('load',()=>URL.revokeObjectURL(url),{once:true});
      img.addEventListener('error',()=>URL.revokeObjectURL(url),{once:true});
      img.src=url; img.hidden=false;
    }).catch(()=>{});
  }
  if (!exercise) card.querySelector('.exercise-name').focus();
}

function updateExerciseCount() {
  const count = $$('.exercise-card').length;
  $('#exercise-count').textContent = `${count} ${plural(count, 'упражнение', 'упражнения', 'упражнений')}`;
}

function readFormExercises() {
  return [...$('#exercise-list').querySelectorAll('.exercise-card')].map(card => {
    const name = card.querySelector('.exercise-name').value.trim();
    const match = window.FitTrackExerciseLibrary.findByName(name, data.customExercises);
    return {
      id: card.dataset.exerciseId || makeId(),
      exerciseId: card.dataset.catalogId || match?.id || null,
      equipmentId: card.dataset.equipmentId || '',
      equipmentName: card.dataset.equipmentName || '',
      equipmentPhotoIds: JSON.parse(card.dataset.equipmentPhotoIds || '[]'),
      exerciseType: card.dataset.exerciseType || 'strength',
      durationSeconds: Number(card.dataset.legacyDuration) || 0,
      distanceKm: Number(card.dataset.legacyDistance) || 0,
      name,
      muscleGroups: card.dataset.muscleGroups
        ? card.dataset.muscleGroups.split(',')
        : match ? [...match.primaryMuscles, ...match.secondaryMuscles] : [],
      note: card.querySelector('.exercise-note').value.trim(),
      restSeconds: Number(card.querySelector('.exercise-rest').value) || null,
      photoIds: JSON.parse(card.dataset.photoIds || '[]'),
      sets: [...card.querySelectorAll('.set-swipe:not(.set-removing) .set-row')].map(row => ({
        id: row.dataset.setId || makeId(),
        weight: Math.max(0, toKg(Number(row.querySelector('.set-weight').value) || 0)),
        reps: Math.max(0, Number(row.querySelector('.set-reps').value) || 0),
        durationSeconds: Math.max(0, Number(row.querySelector('.set-duration').value) || 0),
        rpe: row.querySelector('.set-rpe').value ? Number(row.querySelector('.set-rpe').value) : null,
        completed: row.querySelector('.set-complete').checked,
        completedAt: row.querySelector('.set-complete').checked ? row.dataset.completedAt || null : null
      }))
    };
  });
}

function resetWorkoutForm() {
  $('#workout-form').reset();
  $('#exercise-list').innerHTML = '';
  $('#workout-form').dataset.editingId = '';
  $('#workout-form').dataset.editingTemplateId = '';
  activeWorkoutStartedAt = 0;
  $('#workout-started-status').textContent = 'Время не запущено';
  $('#workout-form-title').textContent = 'Новая тренировка';
  $('#save-workout').innerHTML = 'Сохранить тренировку <span>↗</span>';
  $('#save-workout').disabled = false;
  $('#save-template').textContent = 'Сохранить шаблон';
  $('#cancel-workout-edit').classList.add('hidden');
  $('#cancel-workout-edit').textContent = 'Отменить редактирование';
  updateExerciseCount();
}

function editWorkout(workout) {
  detachLiveForm();
  $('#workout-form').reset();
  $('#workout-form').dataset.editingId = workout.id;
  $('#workout-form').dataset.editingTemplateId = '';
  $('#workout-name').value = workout.name;
  activeWorkoutStartedAt = workout.startedAt || 0;
  $('#workout-started-status').textContent = workout.startedAt
    ? `Начало: ${new Date(activeWorkoutStartedAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`
    : 'Время прошлой тренировки не записано';
  $('#save-workout').disabled = false;
  $('#save-template').textContent = 'Сохранить шаблон';
  fillWellbeing(workout.wellbeing);
  $('#workout-notes').value = workout.notes || '';
  $('#exercise-list').innerHTML = '';
  workout.exercises.forEach(exercise => addExercise(exercise));
  $('#workout-form-title').textContent = 'Изменить тренировку';
  $('#save-workout').textContent = 'Сохранить изменения';
  $('#cancel-workout-edit').classList.remove('hidden');
  showPage('workout-editor');
  $('#workout-form').scrollIntoView({ behavior: motionEnabled() ? 'smooth' : 'auto', block: 'start' });
}

function findExerciseHistory(name, excludeWorkoutId = '') {
  const normalized = name.trim().toLocaleLowerCase('ru-RU');
  return data.workouts.flatMap(workout => workout.exercises
    .filter(exercise => exercise.name.trim().toLocaleLowerCase('ru-RU') === normalized)
    .map(exercise => ({ workout, exercise, id: workout.id })))
    .filter(record => record.workout.id !== excludeWorkoutId)
    .sort((a, b) => b.workout.createdAt - a.workout.createdAt);
}

function updatePreviousSetPreviews(card) {
  const name = card.querySelector('.exercise-name').value.trim();
  const previous = name
    ? findExerciseHistory(name, $('#workout-form').dataset.editingId)[0]?.exercise
    : null;
  card.dataset.previousWorkoutId = previous?.id || '';
  card.querySelector('.copy-previous-sets').classList.toggle('hidden', !previous);
  card.querySelectorAll('.set-swipe').forEach((shell, index) => {
    const set = previous?.sets[index];
    shell.querySelector('.previous-set-info').textContent = set
      ? `Предыдущий: ${weightLabel(set.weight)} × ${set.reps || 0}${set.rpe ? ` · RPE ${set.rpe}` : ''}`
      : '';
  });
}

function copyPreviousSets(card) {
  const name = card.querySelector('.exercise-name').value.trim();
  const previous = findExerciseHistory(name, $('#workout-form').dataset.editingId)[0]?.exercise;
  if (!previous) {
    showToast('Для этого упражнения пока нет предыдущих подходов.');
    return;
  }
  const hasValues = [...card.querySelectorAll('.set-weight,.set-reps,.set-rpe')].some(input => input.value);
  if (hasValues && !window.confirm('Заменить текущие подходы результатами прошлой тренировки?')) return;
  const list = card.querySelector('.set-list');
  list.innerHTML = '';
  previous.sets.forEach((set, index) => addSetRow(list, {
    weight: set.weight,
    reps: set.reps,
    rpe: set.rpe,
    completed: false
  }, false, set));
  updatePreviousSetPreviews(card);
}

function readFormWellbeing() {
  const form = $('#workout-form');
  return normalizeWellbeing(Object.fromEntries(
    ['energy', 'sleep', 'fatigue', 'mood', 'discomfort', 'overallBefore', 'overallAfter']
      .map(key => [key, form.elements[key].value])
  ));
}

function fillWellbeing(wellbeing = {}) {
  const form = $('#workout-form');
  ['energy', 'sleep', 'fatigue', 'mood', 'discomfort', 'overallBefore', 'overallAfter'].forEach(key => {
    if (form.elements[key]) form.elements[key].value = wellbeing[key] || '';
  });
}

function formatDuration(seconds) {
  const totalSeconds = Math.max(0, Math.round(seconds));
  if (totalSeconds < 60) return `${totalSeconds} сек`;
  const minutes = Math.round(totalSeconds / 60);
  if (minutes < 60) return `${minutes} мин`;
  return `${Math.floor(minutes / 60)} ч ${minutes % 60} мин`;
}

function wellbeingLabel(wellbeing, key, label) {
  const value = wellbeing?.[key];
  return value ? `${label}: ${value}/5` : '';
}

function showWorkoutResults(workout) {
  const dialog = $('#workout-results-dialog');
  dialog.dataset.workoutId = workout.id;
  const completedSets = workout.exercises.flatMap(exercise => exercise.sets.filter(set => set.completed));
  const rpeValues = completedSets.map(set => set.rpe).filter(Boolean);
  const averageRpe = rpeValues.length
    ? formatNumber(rpeValues.reduce((sum, value) => sum + value, 0) / rpeValues.length)
    : 'Не указано';
  const muscleGroups = [...new Set(workout.exercises.flatMap(exercise => {
    if (exercise.muscleGroups?.length) return exercise.muscleGroups;
    const item = window.FitTrackExerciseLibrary?.findByName(exercise.name, data.customExercises);
    return item?.primaryMuscles || [];
  }))];
  const wellbeing = workout.wellbeing || {};
  const wellbeingSummary = [
    wellbeingLabel(wellbeing, 'energy', 'Энергия'),
    wellbeingLabel(wellbeing, 'sleep', 'Сон'),
    wellbeingLabel(wellbeing, 'fatigue', 'Усталость'),
    wellbeingLabel(wellbeing, 'mood', 'Настроение'),
    wellbeingLabel(wellbeing, 'discomfort', 'Дискомфорт'),
    wellbeingLabel(wellbeing, 'overallBefore', 'До'),
    wellbeingLabel(wellbeing, 'overallAfter', 'После')
  ].filter(Boolean);
  const exerciseSummary = workout.exercises.map(exercise => {
    const completed = exercise.sets.filter(set => set.completed);
    const sets = completed.length
      ? completed.map(set => exercise.exerciseType === 'bodyweight'
        ? [set.reps ? `${set.reps} повт.` : '', set.durationSeconds ? formatDuration(set.durationSeconds) : ''].filter(Boolean).join(' · ')
        : `${weightLabel(set.weight)} × ${set.reps}${set.rpe ? ` · RPE ${set.rpe}` : ''}`).join(' · ')
      : 'Нет отмеченных подходов';
    return `<div class="results-exercise"><strong>${escapeHtml(exercise.name)}</strong><span>${sets}</span></div>`;
  }).join('');
  $('#workout-results-content').innerHTML = `<h3 class="results-title">${escapeHtml(workout.name)}</h3>
    <p class="muted">${formatDate(workout.date, true)}</p>
    <div class="results-summary-grid">
      <div class="results-summary-item"><span>Продолжительность</span><strong>${workout.durationSeconds ? formatDuration(workout.durationSeconds) : 'Не записана'}</strong></div>
      <div class="results-summary-item"><span>Упражнения</span><strong>${workout.exercises.length}</strong></div>
      <div class="results-summary-item"><span>Выполненные подходы</span><strong>${completedSets.length}</strong></div>
      <div class="results-summary-item"><span>Средний RPE</span><strong>${averageRpe}</strong></div>
    </div>${exerciseSummary}
    ${(workout.cardio || []).map(item => `<div class="results-exercise"><strong>${escapeHtml(item.name)}</strong><span>Кардио · ${formatDuration(item.durationMs/1000)}${item.distanceKm != null ? ` · ${item.distanceSource === 'estimated' ? '≈ ' : ''}${formatNumber(item.distanceKm)} км` : ''}</span>${item.notes ? '<small>' + escapeHtml(item.notes) + '</small>' : ''}</div>`).join('')}
    <p class="results-note"><strong>Мышцы:</strong> ${muscleGroups.length ? muscleGroups.map(id => escapeHtml(window.FitTrackExerciseLibrary.muscles[id] || id)).join(', ') : 'Не определены'}</p>
    ${wellbeingSummary.length ? `<p class="results-note"><strong>Самочувствие:</strong> ${wellbeingSummary.map(escapeHtml).join(' · ')}</p>` : ''}
    ${workout.notes ? `<p class="results-note"><strong>Заметки:</strong> ${escapeHtml(workout.notes)}</p>` : ''}`;
  dialog.showModal();
}

function exportWorkoutSummaryImage(workout) {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = Math.min(1800, 420 + workout.exercises.length * 100);
  const context = canvas.getContext('2d');
  if (!context) {
    showToast('Не удалось создать изображение на этом устройстве.');
    return;
  }
  context.fillStyle = '#090b09';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#c4ff35';
  context.font = 'bold 30px sans-serif';
  context.fillText('FITTRACK 5.1', 64, 74);
  context.fillStyle = '#f2f4ef';
  context.font = 'bold 46px sans-serif';
  context.fillText(workout.name.slice(0, 34), 64, 145);
  context.font = '24px sans-serif';
  context.fillStyle = '#858b83';
  context.fillText(`${formatDate(workout.date, true)} · ${formatDuration(workout.durationSeconds || 0)}`, 64, 195);
  let y = 270;
  workout.exercises.forEach(exercise => {
    context.fillStyle = '#c4ff35';
    context.font = 'bold 26px sans-serif';
    context.fillText(exercise.name.slice(0, 45), 64, y);
    context.fillStyle = '#f2f4ef';
    context.font = '20px sans-serif';
    const sets = exercise.sets.filter(set => set.completed).map(set =>
      `${weightLabel(set.weight)} × ${set.reps}${set.rpe ? ` · RPE ${set.rpe}` : ''}`
    );
    context.fillText((sets.join('  |  ') || 'Нет выполненных подходов').slice(0, 75), 64, y + 38);
    y += 100;
  });
  canvas.toBlob(blob => {
    if (!blob) {
      showToast('Не удалось подготовить изображение сводки.');
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `fittrack-summary-${workout.date}.png`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, 'image/png');
}

function handleWorkoutResultAction(event) {
  const button = event.target.closest('[data-result-action]');
  if (!button) return;
  const dialog = $('#workout-results-dialog');
  const workout = data.workouts.find(item => item.id === dialog.dataset.workoutId);
  if (button.dataset.resultAction === 'close') {
    dialog.close();
  } else if (workout && button.dataset.resultAction === 'edit') {
    dialog.close();
    editWorkout(workout);
  } else if (workout && button.dataset.resultAction === 'template') {
    saveTemplate(workout.exercises, workout.name);
  } else if (workout && button.dataset.resultAction === 'image') {
    exportWorkoutSummaryImage(workout);
  }
}

function renderExerciseHistory(name) {
  const records = findExerciseHistory(name);
  if (!records.length) return emptyMessage('Истории пока нет. Сохрани упражнение в тренировке.');
  return records.slice(0, 8).map(({ workout, exercise }) => {
    const completed = exercise.sets.filter(set => set.completed);
    const best = completed.reduce((top, set) => !top || set.weight > top.weight ? set : top, null);
    const description = best
      ? `${completed.length} подходов · лучший ${weightLabel(best.weight)} × ${best.reps}${best.rpe ? ` · RPE ${best.rpe}` : ''}`
      : `${exercise.sets.length} подходов · ещё не отмечены выполненными`;
    const rpe = completed.filter(set => set.rpe).map(set => set.rpe);
    const averageRpe = rpe.length ? ` · средний RPE ${formatNumber(rpe.reduce((sum, value) => sum + value, 0) / rpe.length)}` : '';
    return `<div class="timeline-entry"><strong>${formatDate(workout.date, true)} · ${escapeHtml(workout.name)}</strong><span>${description}${averageRpe}</span>${exercise.note ? `<small>${escapeHtml(exercise.note)}</small>` : ''}</div>`;
  }).join('');
}

function refreshTemplateSelect() {
  const select = $('#template-select');
  const selected = select.value;
  select.innerHTML = '<option value="">Выбери шаблон</option>' + data.templates.map(template =>
    `<option value="${escapeHtml(template.id)}">${escapeHtml(template.category)} · ${escapeHtml(template.name)}</option>`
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
  const form = $('#workout-form');
  const editing = data.templates.find(template => template.id === form.dataset.editingTemplateId);
  const category = window.prompt('Категория (Push, Pull, Legs, Upper Body, Lower Body, Full Body или своя):', editing?.category || 'Пользовательские');
  if (category === null) return;
  const cleanCategory = category.trim().slice(0, 40) || 'Пользовательские';
  const template = {
    id: editing?.id || makeId(),
    name: name.trim(),
    category: cleanCategory,
    exercises: exercises.map(exercise => ({
      ...exercise,
      id: makeId(),
      sets: exercise.sets.map(set => ({ ...set, id: makeId(), completed: false, completedAt: null }))
    }))
  };
  const previous=data.templates;
  data.templates=editing ? previous.map(item=>item===editing ? template : item) : [...previous,template];
  if (!saveData()) { data.templates=previous; return; }
  form.dataset.editingTemplateId = '';
  if (editing) {
    $('#workout-form-title').textContent = 'Новая тренировка';
    $('#save-workout').disabled = true;
    $('#workout-started-status').textContent = 'Редактор шаблонов';
  }
  $('#save-template').textContent = 'Сохранить шаблон';
  refreshTemplateSelect();
  renderTemplates();
  showToast(editing ? 'Шаблон обновлён.' : 'Шаблон сохранён.');
}

function loadTemplateIntoForm(template, editing = false) {
  if (!editing) return startActiveWorkout(template);
  detachLiveForm();
  const form = $('#workout-form');
  form.reset();
  form.dataset.editingId = '';
  $('#exercise-list').innerHTML = '';
  $('#workout-name').value = template.name;
  form.dataset.editingTemplateId = editing ? template.id : '';
  activeWorkoutStartedAt = 0;
  $('#workout-started-status').textContent = editing ? 'Редактируется шаблон' : 'Время не запущено';
  $('#save-workout').disabled = editing;
  $('#save-template').textContent = editing ? 'Сохранить изменения шаблона' : 'Сохранить шаблон';
  $('#workout-form-title').textContent = editing ? 'Изменить шаблон' : 'Новая тренировка';
  $('#cancel-workout-edit').textContent = editing ? 'Отменить изменение шаблона' : 'Очистить форму';
  $('#cancel-workout-edit').classList.remove('hidden');
  template.exercises.forEach(exercise => addExercise({
    ...exercise,
    id: makeId(),
    sets: exercise.sets.map(set => ({ ...set, id: makeId(), completed: false, completedAt: null }))
  }));
  updateExerciseCount();
  showPage('workout-editor');
  return true;
}

function applyTemplate() {
  const template = data.templates.find(item => item.id === $('#template-select').value);
  if (!template) { showToast('Сначала выбери шаблон.'); return; }
  if (liveForm) { startActiveWorkout(template); return; }
  if (!confirm('Добавить упражнения из шаблона в открытую форму? Уже введённые данные останутся.')) return;
  for (const exercise of template.exercises) {
    addExercise({...exercise,id:makeId(),sets:exercise.sets.map(set=>({
      ...set,id:makeId(),completed:false,completedAt:null,rpe:null
    }))});
  }
}

function renderTemplates() {
  refreshTemplateSelect();
  const filter = $('#template-category-filter');
  const selectedCategory = filter.value;
  const categories = [...new Set([
    'Push', 'Pull', 'Legs', 'Upper Body', 'Lower Body', 'Full Body', 'Пользовательские',
    ...data.templates.map(template => template.category || 'Пользовательские')
  ])];
  filter.innerHTML = '<option value="">Все категории</option>' + categories.map(category =>
    `<option value="${escapeHtml(category)}">${escapeHtml(category)}</option>`
  ).join('');
  if (categories.includes(selectedCategory)) filter.value = selectedCategory;
  const templates = data.templates.filter(template => !filter.value || template.category === filter.value);
  $('#template-list').innerHTML = templates.length
    ? templates.map((template, index) => `<article class="entry-card template-card">
        <div class="entry-content"><span class="template-category">${escapeHtml(template.category || 'Пользовательские')}</span><strong>${escapeHtml(template.name)}</strong><span>${template.exercises.length} упр. · ${template.exercises.reduce((sum, exercise) => sum + exercise.sets.length, 0)} подходов</span></div>
        <div class="entry-actions"><button class="small-action" type="button" data-template-action="start" data-id="${escapeHtml(template.id)}">Начать</button><button class="small-action" type="button" data-template-action="edit" data-id="${escapeHtml(template.id)}">Изменить</button><button class="small-action" type="button" data-template-action="copy" data-id="${escapeHtml(template.id)}">Копировать</button><button class="small-action danger-text" type="button" data-template-action="delete" data-id="${escapeHtml(template.id)}">Удалить</button><span class="template-order"><button class="small-action" type="button" data-template-action="up" data-id="${escapeHtml(template.id)}" aria-label="Переместить шаблон выше" ${index === 0 ? 'disabled' : ''}>↑</button><button class="small-action" type="button" data-template-action="down" data-id="${escapeHtml(template.id)}" aria-label="Переместить шаблон ниже" ${index === templates.length - 1 ? 'disabled' : ''}>↓</button></span></div>
      </article>`).join('')
    : emptyMessage('Сохрани тренировку как шаблон для быстрого запуска.');
}

function handleTemplateAction(event) {
  const button = event.target.closest('[data-template-action]');
  if (!button) return;
  const index = data.templates.findIndex(template => template.id === button.dataset.id);
  if (index < 0) return;
  const template = data.templates[index];
  switch (button.dataset.templateAction) {
    case 'start':
      loadTemplateIntoForm(template);
      break;
    case 'edit':
      loadTemplateIntoForm(template, true);
      break;
    case 'copy': {
      const name = window.prompt('Название копии шаблона:', `${template.name} — копия`);
      if (name === null || !name.trim()) return;
      const copy = { ...template, id: makeId(), name: name.trim(), exercises: template.exercises.map(exercise => ({
        ...exercise,
        id: makeId(),
        sets: exercise.sets.map(set => ({ ...set, id: makeId(), completed: false, completedAt: null }))
      })) };
      data.templates.splice(index + 1, 0, copy);
      if (saveData()) { renderTemplates(); showToast('Копия шаблона создана.'); }
      break;
    }
    case 'delete':
      if (!window.confirm(`Удалить шаблон «${template.name}»?`)) return;
      data.templates.splice(index, 1);
      if (saveData()) { renderTemplates(); showToast('Шаблон удалён.'); }
      break;
    case 'up':
    case 'down': {
      const visible = data.templates.filter(item => !$('#template-category-filter').value || item.category === $('#template-category-filter').value);
      const visibleIndex = visible.findIndex(item => item.id === template.id);
      const neighbor = visible[visibleIndex + (button.dataset.templateAction === 'up' ? -1 : 1)];
      if (!neighbor) return;
      const neighborIndex = data.templates.findIndex(item => item.id === neighbor.id);
      [data.templates[index], data.templates[neighborIndex]] = [data.templates[neighborIndex], data.templates[index]];
      if (saveData()) renderTemplates();
      break;
    }
  }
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

let restAnnouncementTimeout;
function showRestComplete() {
  const visual = $('#fit52-rest-announcement');
  visual.classList.remove('hidden');
  clearTimeout(restAnnouncementTimeout);
  restAnnouncementTimeout=setTimeout(()=>visual.classList.add('hidden'),12000);
}

function finishTimer() {
  setTimerReady('Отдых завершён · таймер готов');
  showRestComplete();
  showToast('Пора к следующему подходу.');
  if (data.settings.soundsEnabled && !document.hidden) playTimerSignal();
  if (document.hidden) sendNotification('FitTrack', 'Время отдыха завершено. Можно продолжать тренировку.');
}

function requestAudioResume() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return Promise.resolve(null);
  try {
    if (!timerAudioContext || timerAudioContext.state === 'closed') timerAudioContext = new AudioContextClass();
    const context = timerAudioContext;
    if (context.state === 'running') return Promise.resolve(context);
    // Call resume synchronously inside a click/tap; Safari can also report interrupted.
    let timeout;
    return Promise.race([
      Promise.resolve(context.resume()).then(()=>context.state === 'running' ? context : null).catch(()=>null),
      new Promise(resolve=>{timeout=setTimeout(()=>resolve(null),750);})
    ]).finally(()=>clearTimeout(timeout));
  } catch { return Promise.resolve(null); }
}

async function playTimerSignal(test = false) {
  const context = await requestAudioResume();
  if (!context) {
    if (test) showToast('Safari не разрешил звук. Оставь приложение открытым и нажми «Проверить звук» ещё раз.');
    return false;
  }
  try {
    const choice = data.settings.soundChoice || 'tone';
    const volume = Math.max(0, Math.min(1, (data.settings.soundVolume ?? 18) / 100)) * 0.3;
    if (!volume) {
      if (test) showToast('Громкость FitTrack установлена на 0%.');
      return false;
    }
    const patterns = choice === 'chime' ? [659.25, 783.99] : choice === 'beep' ? [880] : [880, 660];
    const startTime = context.currentTime + 0.025;
    patterns.forEach((frequency,index) => {
      const oscillator=context.createOscillator(), gain=context.createGain();
      oscillator.type=choice === 'chime' ? 'sine' : 'triangle';
      oscillator.frequency.value=frequency;
      const start=startTime+index*0.19;
      gain.gain.setValueAtTime(0.0001,start);
      gain.gain.exponentialRampToValueAtTime(volume,start+0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001,start+0.17);
      oscillator.connect(gain); gain.connect(context.destination);
      oscillator.onended=()=>{oscillator.disconnect();gain.disconnect();};
      oscillator.start(start); oscillator.stop(start+0.19);
    });
    if (test) showToast('Тестовый сигнал отправлен. Если его не слышно, проверь громкость iPhone.');
    return true;
  } catch (error) {
    console.error('Не удалось воспроизвести сигнал таймера:',error);
    if (test) showToast('Не удалось воспроизвести звуковой сигнал.');
    return false;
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
  if (data.settings.soundsEnabled) requestAudioResume();
  $('#fit52-rest-announcement').classList.add('hidden');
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

let cardioInterval = null;
let cardioStartedAt = 0;
let cardioPausedAt = 0;
let cardioPausedMilliseconds = 0;

function getCardioElapsedSeconds() {
  if (!cardioStartedAt) return 0;
  const end = cardioPausedAt || Date.now();
  return Math.floor((end - cardioStartedAt - cardioPausedMilliseconds) / 1000);
}

function renderCardio() {
  window.FitTrackCardio.renderHistory($('#fit52-cardio-history'),data.workouts,data.cardio);
}

function formatClock(seconds) {
  const s=Math.max(0,Math.floor(seconds));
  return `${String(Math.floor(s/3600)).padStart(2,'0')}:${String(Math.floor(s%3600/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`;
}

function updateCardioClock() {
  $('#cardio-clock-display').textContent = formatClock(getCardioElapsedSeconds());
}

function startCardioClock() {
  if (!cardioStartedAt) cardioStartedAt=Date.now();
  if (cardioPausedAt) {cardioPausedMilliseconds += Date.now()-cardioPausedAt; cardioPausedAt=0;}
  $('#cardio-pause').textContent='Пауза';
  clearInterval(cardioInterval);
  cardioInterval=setInterval(updateCardioClock,1000);
  updateCardioClock();
}

function toggleCardioClock() {
  if (!cardioStartedAt) {startCardioClock(); return;}
  if (cardioPausedAt) {startCardioClock(); return;}
  cardioPausedAt=Date.now(); clearInterval(cardioInterval); $('#cardio-pause').textContent='Продолжить'; updateCardioClock();
}

function finishCardioClock() {
  const seconds=getCardioElapsedSeconds();
  clearInterval(cardioInterval); cardioStartedAt=0; cardioPausedAt=0; cardioPausedMilliseconds=0;
  $('#cardio-clock-display').textContent='00:00:00';
  const form=$('#cardio-form');
  form.elements.duration.value=seconds;
  showToast(seconds ? `Секундомер остановлен: ${formatClock(seconds)}. Введи расстояние и сохраните запись.` : 'Секундомер не был запущен.');
}

let activeWorkoutInterval = null;
let draftSaveTimeout = null;
let draftDirty = false;
let liveForm = false;
let cardioController = null;
let equipmentController = null;
let libraryReturn = 'training';
let activeReturn = 'training';

function activeElapsedSeconds(now = Date.now()) {
  const state = data.activeWorkout;
  if (!state) return 0;
  return Math.max(0, Math.floor(((state.pausedAt || now) - state.startedAt - state.pausedMilliseconds) / 1000));
}

function syncWorkoutChrome() {
  const state = data.activeWorkout;
  const open = $('#page-active').classList.contains('active');
  document.body.classList.toggle('fit52-live', open && Boolean(state));
  document.body.classList.toggle('fit52-has-draft', Boolean(state));
  $('#floating-active-workout').classList.toggle('hidden', !state || open);
  const title = state?.name.trim() || 'Активная тренировка';
  $('#active-title').textContent = title;
  $('#active-pause-status').textContent = state?.pausedAt ? 'На паузе' : 'Идёт';
  $('#active-pause').textContent = state?.pausedAt ? 'Продолжить' : 'Пауза';
  const display = formatClock(activeElapsedSeconds());
  $('#active-duration').textContent = display;
  $('#floating-active-duration').textContent = display;
  $('#floating-active-workout').querySelector('span:nth-child(2)').textContent = state?.pausedAt ? 'Пауза · вернуться' : 'Активная тренировка';
  for (const selector of ['#home-start-workout','#training-start-workout']) {
    $(selector).textContent = state ? 'Продолжить тренировку' : 'Начать тренировку';
  }
  const station = open ? $('#fit52-rest-active') : $('#rest-timer-home');
  const rest = $('#rest-timer');
  if (rest.parentElement !== station) station.prepend(rest);
}

function saveActiveWorkout(immediate = false) {
  if (!data.activeWorkout) return false;
  draftDirty = true;
  clearTimeout(draftSaveTimeout);
  if (!immediate) {
    draftSaveTimeout = setTimeout(() => saveActiveWorkout(true), 250);
    return true;
  }
  draftSaveTimeout = null;
  if (saveData(false, false)) { draftDirty = false; return true; }
  return false;
}

function readLiveForm() {
  if (!liveForm || !data.activeWorkout) return;
  data.activeWorkout.name = $('#workout-name').value;
  data.activeWorkout.notes = $('#workout-notes').value;
  data.activeWorkout.wellbeing = readFormWellbeing();
  data.activeWorkout.exercises = readFormExercises();
}

function updateLiveForm(immediate = false) {
  if (!liveForm || !data.activeWorkout) return;
  readLiveForm();
  saveActiveWorkout(immediate);
}

function detachLiveForm() {
  if (liveForm) updateLiveForm(true);
  liveForm = false;
  $('#fit52-editor-form').append($('#workout-form'));
}

function renderActiveWorkout() {
  const state = data.activeWorkout;
  if (!state) return;
  if (!liveForm) {
    const form = $('#workout-form');
    if ($('#page-workout-editor').classList.contains('active')
      && (form.dataset.editingId || form.dataset.editingTemplateId || $('#exercise-list').children.length)
      && !confirm('Закрыть редактор без сохранения и вернуться к активной тренировке?')) return false;
    resetWorkoutForm();
    liveForm = true;
    $('#fit52-live-form').append(form);
    $('#workout-form-title').textContent = 'Упражнения и заметки';
    $('#workout-started-status').textContent = '';
    $('#workout-name').value = state.name;
    $('#workout-notes').value = state.notes || '';
    fillWellbeing(state.wellbeing);
    state.exercises.forEach(addExercise);
    refreshTemplateSelect();
  }
  cardioController?.render();
  syncWorkoutChrome();
  return true;
}

function startActiveWorkout(template = null) {
  const state = data.activeWorkout;
  if (state && template) {
    if (!confirm('Добавить упражнения из шаблона к текущей тренировке, не удаляя её записи?')) return false;
  }
  const fresh = template?.exercises.map(exercise => ({
    ...exercise, id:makeId(),
    sets:exercise.sets.map(set => ({ ...set, id:makeId(), completed:false, completedAt:null, rpe:null }))
  })) || [];
  if (!state) {
    data.activeWorkout = {
      id: makeId(), name: template?.name || 'Тренировка', startedAt:Date.now(), pausedAt:0, pausedMilliseconds:0,
      exercises:fresh, notes:'', wellbeing:normalizeWellbeing({}), cardio:{ entries:[], live:null }
    };
    if (!saveData()) { data.activeWorkout = null; return false; }
  }
  if (!renderActiveWorkout()) return false;
  if (state && fresh.length) {
    fresh.forEach(addExercise);
    updateLiveForm(true);
  }
  showPage('active');
  restoreActiveWorkout();
  return true;
}

function toggleActivePause() {
  const state = data.activeWorkout;
  if (!state) return;
  const now = Date.now();
  if (state.pausedAt) {
    state.pausedMilliseconds += Math.max(0, now - state.pausedAt);
    state.pausedAt = 0;
  } else {
    state.pausedAt = now;
    cardioController?.pauseLive?.();
  }
  updateLiveForm(true);
  syncWorkoutChrome();
}

function finishActiveWorkout() {
  const state = data.activeWorkout;
  if (!state) return;
  readLiveForm();
  const exercises = state.exercises.filter(exercise => exercise.name);
  if (state.exercises.some(exercise => !exercise.name)) {
    showToast('Укажи название пустого упражнения или удали его.');
    $('#exercise-list .exercise-name:invalid')?.focus();
    return;
  }
  if (exercises.some(exercise => exercise.sets.some(set =>
    set.completed && (set.reps < 1 && !(exercise.exerciseType === 'bodyweight' && set.durationSeconds > 0))))) {
    showToast('Укажи повторы или время у отмеченных подходов.');
    return;
  }
  if (state.cardio?.live && !cardioController?.finishLive()) return;
  const cardio = state.cardio?.entries || [];
  if (!exercises.length && !cardio.length) { showToast('Добавь упражнение или запиши кардио.'); return; }
  const now = Date.now();
  const workout = {
    id: data.workouts.some(item=>item.id===state.id) ? makeId() : state.id, name: state.name.trim() || 'Тренировка', date: localDateKey(new Date(state.startedAt)),
    createdAt:now, startedAt:state.startedAt, finishedAt:now, durationSeconds:activeElapsedSeconds(now),
    notes:state.notes, wellbeing:state.wellbeing, exercises, cardio
  };
  const old = data.workouts;
  data.workouts = [...old, workout];
  data.activeWorkout = null;
  if (!saveData()) { data.workouts = old; data.activeWorkout = state; return; }
  clearTimeout(draftSaveTimeout); draftDirty = false;
  detachLiveForm(); resetWorkoutForm();
  cardioController?.render();
  restoreActiveWorkout(); renderAll(); showPage('training');
  showWorkoutResults(workout);
}

function discardActiveWorkout() {
  const current = data.activeWorkout;
  if (!current || !confirm('Удалить незавершённую тренировку? Сохранённая история не изменится.')) return;
  data.activeWorkout = null;
  if (!saveData()) { data.activeWorkout = current; return; }
  clearTimeout(draftSaveTimeout); draftDirty = false;
  detachLiveForm(); resetWorkoutForm(); cardioController?.render(); restoreActiveWorkout(); showPage('training');
}

function restoreActiveWorkout() {
  clearInterval(activeWorkoutInterval);
  activeWorkoutInterval = data.activeWorkout ? setInterval(syncWorkoutChrome, 1000) : null;
  syncWorkoutChrome();
}

function useEquipment(item) {
  if (!data.activeWorkout) {
    showToast('Сначала нажми «Начать тренировку», затем выбери тренажёр.');
    return;
  }
  if (!renderActiveWorkout()) return;
  if (['strength','bodyweight'].includes(item.metric)) {
    addExercise({
      name:item.name.slice(0,100), equipmentId:item.id, equipmentName:item.name,
      equipmentPhotoIds:item.photoIds || [], muscleGroups:item.muscleGroups || [],
      exerciseType:item.metric, sets:[{}]
    });
    updateLiveForm(true);
    $('#exercise-list').lastElementChild?.scrollIntoView({block:'center'});
  } else {
    cardioController.addEquipment(item);
  }
  showPage('active');
  if (!['strength','bodyweight'].includes(item.metric)) $('#fit52-active-cardio').scrollIntoView({block:'start'});
}

function renderEquipmentPicker() {
  const term = $('#active-equipment-search').value.trim().toLocaleLowerCase('ru-RU');
  const items = (window.FitTrackEquipment.list() || []).filter(item =>
    [item.name,item.category,(item.muscleGroups || []).join(' ')].join(' ').toLocaleLowerCase('ru-RU').includes(term));
  const list = $('#active-equipment-list');
  list.replaceChildren();
  if (!items.length) { list.innerHTML = emptyMessage('Нет подходящих тренажёров. Можно добавить свой в каталоге.'); return; }
  for (const item of items) {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'button button-outline';
    button.textContent = item.favorite ? '★ ' + item.name : item.name;
    button.addEventListener('click', () => { $('#active-equipment-dialog').close(); useEquipment(item); });
    list.append(button);
  }
}

function restoreTimer() {
  clearInterval(timerInterval); timerInterval=null; timerDeadline=0;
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
    if (saved.running) showRestComplete();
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

const THEME_PREVIEW = [
  ['winter','Winter Edition','#091629','#9ddcff',['#091629','#5faee5','#d9f3ff']],
  ['arctic-ice','Arctic Ice','#a8d8e8','#3b91ad',['#d8eef5','#82bdd1','#eefcff']],
  ['polar-night','Polar Night','#07132c','#70a7ff',['#07132c','#13275a','#91b9ff']],
  ['northern-lights','Northern Lights','#081d20','#73f2c0',['#071d24','#55a9a5','#b36cff']],
  ['christmas','Christmas','#7a1218','#d8b85a',['#7a1218','#1f6a3a','#d8b85a']],
  ['snow-white','Snow White','#edf4f7','#7baeca',['#edf4f7','#b9d8e6','#ffffff']],
  ['frozen-purple','Frozen Purple','#24163f','#b99cff',['#24163f','#5c3e94','#c9bcff']],
  ['neon-green','Neon Green','#090b09','#c4ff35',['#090b09','#1f2917','#c4ff35']],
  ['ocean-blue','Ocean Blue','#07131e','#55b7ff',['#07131e','#17364d','#55b7ff']],
  ['cyber-purple','Cyber Purple','#120b1b','#b58cff',['#120b1b','#382454','#b58cff']],
  ['crimson-red','Crimson Red','#1b090a','#ff5b67',['#1b090a','#55151b','#ff5b67']],
  ['sunset-orange','Sunset Orange','#1b1109','#ffad55',['#1b1109','#5a3917','#ffad55']],
  ['ice-cyan','Ice Cyan','#091719','#66e8ef',['#091719','#18484b','#66e8ef']],
  ['rose-pink','Rose Pink','#1a0c12','#ff87b7',['#1a0c12','#542038','#ff87b7']],
  ['monochrome','Monochrome','#111311','#d5d8d2',['#111311','#383d38','#d5d8d2']],
  ['amoled-black','AMOLED Black','#000000','#d5d8d2',['#000000','#171717','#d5d8d2']],
  ['light-mode','Light Mode','#eef1eb','#6d8f45',['#eef1eb','#dce4d4','#171b16']]
];

function renderThemeGrid() {
  const grid = $('#theme-grid');
  if (!grid) return;
  grid.innerHTML = THEME_PREVIEW.map(([id,name,, , colors]) => `
    <button class="theme-card" type="button" data-theme-choice="${id}" role="radio" aria-label="${name}" aria-checked="${data.settings.theme === id}">
      <span class="theme-preview" style="--preview-bg:${colors[0]};--preview-mid:${colors[1]};--preview-accent:${colors[2]}">
        <i></i><i></i><i></i>
        <span class="preview-nav"></span>
      </span>
      <span class="theme-card-name">${name}</span>
    </button>`).join('');
}

function buildSnowfall() {
  const layer = $('#snowfall');
  if (!layer) return;
  const count = Math.round(12 + data.settings.snowIntensity * 0.68);
  let html = '';
  for (let i = 0; i < count; i++) {
    const left = (i * 37.7 + 8) % 100;
    const delay = -((i * 1.31) % 18);
    const duration = 8 + (i * 5.3 % 10);
    const size = 3 + (i * 7 % 7);
    html += `<i style="--snow-left:${left}%;--snow-delay:${delay}s;--snow-duration:${duration}s;--snow-size:${size}px"></i>`;
  }
  layer.innerHTML = html;
}

function syncSnow() {
  const layer = $('#snowfall');
  if (!layer) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const enabled = data.settings.snowEnabled && data.settings.snowIntensity > 0 && data.settings.decorationsEnabled && !reduced && !document.hidden;
  layer.classList.toggle('active', enabled);
  if (enabled && layer.children.length === 0) buildSnowfall();
  if (enabled) buildSnowfall();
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
    recoveryReminderTime: data.settings.recoveryReminderTime,
    customAccent: data.settings.customAccent,
    glassOpacity: data.settings.glassOpacity,
    glassBlur: data.settings.glassBlur,
    glowIntensity: data.settings.glowIntensity,
    snowIntensity: data.settings.snowIntensity,
    soundChoice: data.settings.soundChoice,
    soundVolume: data.settings.soundVolume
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
  preferences.elements.snowEnabled.checked = data.settings.snowEnabled;
  preferences.elements.decorationsEnabled.checked = data.settings.decorationsEnabled;
  if (!data.settings.customAccent) {
    const preview = THEME_PREVIEW.find(([id]) => id === data.settings.theme);
    preferences.elements.customAccent.value = preview ? preview[3] : '#9ddcff';
  }
  $('[data-snow-value]').textContent = `${data.settings.snowIntensity}%`;
  $('[data-glass-value]').textContent = `${data.settings.glassOpacity}%`;
  $('[data-glow-value]').textContent = `${data.settings.glowIntensity}%`;
  renderThemeGrid();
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

function periodStartDate() {
  const period = $('#analytics-period')?.value || 'all';
  const start = new Date();
  if (period === 'week') start.setDate(start.getDate() - 6);
  else if (period === 'month') start.setMonth(start.getMonth() - 1);
  else if (period === 'quarter') start.setMonth(start.getMonth() - 3);
  else if (period === 'half-year') start.setMonth(start.getMonth() - 6);
  else if (period === 'year') start.setFullYear(start.getFullYear() - 1);
  else return null;
  return localDateKey(start);
}

function workoutsForPeriod() {
  const start = periodStartDate();
  return data.workouts.filter(workout => !start || (workout.date >= start && workout.date <= today()));
}

function chartPoint(date, value) {
  return {
    date,
    value,
    dateLabel: formatDate(date, true),
    shortDate: new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' })
      .format(new Date(`${date}T12:00:00`)).replace('.', '')
  };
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
    $('#rpe-chart').innerHTML = emptyMessage('Добавь RPE к выполненным подходам, чтобы увидеть динамику.');
    $('#comparison-workout-a').innerHTML = '';
    $('#comparison-workout-b').innerHTML = '';
    $('#exercise-comparison').innerHTML = '';
    return;
  }
  const selectedWorkouts = workoutsForPeriod();
  const points = selectedWorkouts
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
  const rpePoints = selectedWorkouts.flatMap(workout => workout.exercises
    .filter(exercise => exercise.name.toLocaleLowerCase('ru-RU') === selected.toLocaleLowerCase('ru-RU'))
    .flatMap(exercise => exercise.sets.filter(set => set.completed && set.rpe)
      .map(set => ({ ...chartPoint(workout.date, set.rpe), rpe: set.rpe }))))
    .sort((a, b) => a.date.localeCompare(b.date));
  renderChart($('#rpe-chart'), rpePoints.slice(-12), 'rpe', 'Субъективная сложность подходов', 'RPE');
  renderExerciseComparison(selected, selectedWorkouts);
}

function renderPersonalRecords() {
  const records = new Map();
  workoutsForPeriod().forEach(workout => workout.exercises.forEach(exercise => {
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

function exerciseMuscleIds(exercise) {
  if (exercise.muscleGroups?.length) return exercise.muscleGroups;
  const library = window.FitTrackExerciseLibrary;
  const item = (exercise.exerciseId && library.findById(exercise.exerciseId, data.customExercises)) ||
    library.findByName(exercise.name, data.customExercises);
  return item ? [...item.primaryMuscles, ...item.secondaryMuscles] : [];
}

function renderMuscleExposure() {
  const counts = new Map();
  workoutsForPeriod().forEach(workout => workout.exercises.forEach(exercise => {
    const completed = exercise.sets.filter(set => set.completed).length;
    if (!completed) return;
    exerciseMuscleIds(exercise).forEach(id => {
      counts.set(id, (counts.get(id) || 0) + completed);
    });
  }));
  const rows = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const max = rows.length ? rows[0][1] : 0;
  $('#muscle-exposure').innerHTML = rows.length
    ? rows.map(([id, count]) => {
      const label = window.FitTrackExerciseLibrary.muscles[id] || id;
      return `<div class="muscle-exposure-row"><span>${escapeHtml(label)}</span><div class="macro-track"><i style="width:${Math.round(count / max * 100)}%"></i></div><strong>${count}</strong></div>`;
    }).join('')
    : emptyMessage('В этом периоде пока нет выполненных упражнений с указанными мышечными группами.');
}

function renderWellbeingStatistics() {
  const workouts = workoutsForPeriod();
  const ratings = key => workouts.map(workout => workout.wellbeing?.[key]).filter(Number.isFinite);
  const average = values => values.length
    ? `${formatNumber(values.reduce((sum, value) => sum + value, 0) / values.length)} / 5`
    : 'Не отмечено';
  const rpe = workouts.flatMap(workout => workout.exercises.flatMap(exercise =>
    exercise.sets.filter(set => set.completed && set.rpe).map(set => set.rpe)));
  const avgRpe = rpe.length
    ? formatNumber(rpe.reduce((sum, value) => sum + value, 0) / rpe.length)
    : 'Не отмечено';
  $('#wellbeing-statistics').innerHTML = `<div class="wellbeing-stat-grid">
      <div><span>Средний RPE</span><strong>${avgRpe}</strong></div>
      <div><span>Энергия</span><strong>${average(ratings('energy'))}</strong></div>
      <div><span>Сон</span><strong>${average(ratings('sleep'))}</strong></div>
      <div><span>Усталость</span><strong>${average(ratings('fatigue'))}</strong></div>
      <div><span>Настроение</span><strong>${average(ratings('mood'))}</strong></div>
      <div><span>Дискомфорт</span><strong>${average(ratings('discomfort'))}</strong></div>
    </div><p class="api-note">Это добровольные личные отметки для наблюдения за собой, не медицинская оценка.</p>`;
}

function renderDurationChart() {
  const points = workoutsForPeriod().filter(workout => workout.durationSeconds > 0)
    .sort((a, b) => a.createdAt - b.createdAt)
    .map(workout => ({ ...chartPoint(workout.date, workout.durationSeconds / 60), minutes: workout.durationSeconds / 60 }));
  renderChart($('#duration-chart'), points.slice(-12), 'minutes', 'Продолжительность тренировки', 'мин');
}

function renderExerciseComparison(name, workouts = workoutsForPeriod()) {
  const selectA = $('#comparison-workout-a');
  const selectB = $('#comparison-workout-b');
  const records = workouts.flatMap(workout => workout.exercises
    .filter(exercise => exercise.name.toLocaleLowerCase('ru-RU') === name.toLocaleLowerCase('ru-RU'))
    .map(exercise => ({ workout, exercise })))
    .sort((a, b) => b.workout.createdAt - a.workout.createdAt);
  if (records.length < 2) {
    selectA.innerHTML = '';
    selectB.innerHTML = '';
    $('#exercise-comparison').innerHTML = emptyMessage('Нужны минимум две тренировки с этим упражнением для сравнения.');
    return;
  }
  const options = records.map(record =>
    `<option value="${escapeHtml(record.workout.id)}">${formatDate(record.workout.date, true)} · ${escapeHtml(record.workout.name)}</option>`
  ).join('');
  const oldA = selectA.value;
  const oldB = selectB.value;
  selectA.innerHTML = options;
  selectB.innerHTML = options;
  selectA.value = records.some(record => record.workout.id === oldA) ? oldA : records[1].workout.id;
  selectB.value = records.some(record => record.workout.id === oldB) ? oldB : records[0].workout.id;
  const first = records.find(record => record.workout.id === selectA.value);
  const second = records.find(record => record.workout.id === selectB.value);
  if (!first || !second || first.workout.id === second.workout.id) {
    $('#exercise-comparison').innerHTML = emptyMessage('Выбери две разные тренировки.');
    return;
  }
  const summarize = exercise => exercise.sets.filter(set => set.completed).map((set, index) =>
    `${index + 1}. ${weightLabel(set.weight)} × ${set.reps}${set.rpe ? ` · RPE ${set.rpe}` : ''}`
  ).join('<br>') || 'Нет выполненных подходов';
  $('#exercise-comparison').innerHTML = `<div class="comparison-result"><div><strong>${escapeHtml(first.workout.name)}</strong><span>${summarize(first.exercise)}</span></div><div><strong>${escapeHtml(second.workout.name)}</strong><span>${summarize(second.exercise)}</span></div></div>`;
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
    const rest = data.restDays.includes(date);
    cells.push(`<button type="button" class="calendar-day${count ? ' has-workout' : ''}${rest ? ' is-rest-day' : ''}${date === today() ? ' is-today' : ''}${date === selectedCalendarDate ? ' selected' : ''}" data-calendar-date="${date}">${day}${count ? `<i>${count}</i>` : ''}${rest ? '<b aria-label="День отдыха">·</b>' : ''}</button>`);
  }
  $('#calendar-days').innerHTML = cells.join('');
  const workouts = data.workouts.filter(workout => workout.date === selectedCalendarDate).sort((a, b) => a.createdAt - b.createdAt);
  const isRestDay = data.restDays.includes(selectedCalendarDate);
  $('#calendar-rest-status').textContent = isRestDay ? 'Этот день отмечен как день отдыха.' : '';
  $('#calendar-mark-rest').textContent = isRestDay ? 'Убрать отметку об отдыхе' : 'Отметить день отдыха';
  $('#calendar-day-workouts').innerHTML = workouts.length
    ? `<p class="muted">${formatDate(selectedCalendarDate, true)}</p>${workouts.map(renderWorkoutCard).join('')}`
    : `<div class="empty-state">${formatDate(selectedCalendarDate, true)} · тренировок нет</div>`;
}

function renderExerciseLibrary() {
  const library = window.FitTrackExerciseLibrary;
  const items = library.all(data.customExercises);
  const muscleFilter = $('#exercise-muscle-filter');
  const equipmentFilter = $('#exercise-equipment-filter');
  const selectedMuscle = muscleFilter.value;
  const selectedEquipment = equipmentFilter.value;
  muscleFilter.innerHTML = '<option value="">Все группы</option>' + Object.entries(library.muscles)
    .map(([id, label]) => `<option value="${id}">${escapeHtml(label)}</option>`).join('');
  equipmentFilter.innerHTML = '<option value="">Любое</option>' + [...new Set(items.flatMap(item => item.equipment))]
    .sort((a, b) => a.localeCompare(b, 'ru'))
    .map(item => `<option value="${escapeHtml(item)}">${escapeHtml(item)}</option>`).join('');
  if ([...muscleFilter.options].some(option => option.value === selectedMuscle)) muscleFilter.value = selectedMuscle;
  if ([...equipmentFilter.options].some(option => option.value === selectedEquipment)) equipmentFilter.value = selectedEquipment;

  const query = $('#exercise-search').value.trim().toLocaleLowerCase('ru-RU');
  const visible = items.filter(item => {
    const muscles = [...item.primaryMuscles, ...item.secondaryMuscles];
    const searchable = [item.nameRu, item.nameEn, ...item.equipment, item.instructions].join(' ').toLocaleLowerCase('ru-RU');
    return (!query || searchable.includes(query)) &&
      (!muscleFilter.value || muscles.includes(muscleFilter.value)) &&
      (!equipmentFilter.value || item.equipment.includes(equipmentFilter.value));
  });
  $('#library-count').textContent = `${visible.length} из ${items.length}`;
  $('#exercise-library-results').innerHTML = visible.length
    ? visible.map(item => {
      const primary = item.primaryMuscles.map(id => library.muscles[id]).filter(Boolean).join(', ');
      const secondary = item.secondaryMuscles.map(id => library.muscles[id]).filter(Boolean).join(', ');
      const alternatives = item.alternatives.map(id => library.findById(id, data.customExercises)?.nameRu || id).join(', ');
      const favorite = data.exerciseFavorites.includes(item.id);
      return `<article class="library-exercise entry-card">
        <div class="entry-content"><strong>${escapeHtml(item.nameRu)}${item.nameEn ? ` · ${escapeHtml(item.nameEn)}` : ''}</strong>
          <span>Основные: ${escapeHtml(primary || 'не указаны')}${secondary ? ` · Дополнительные: ${escapeHtml(secondary)}` : ''}</span>
          <span>Оборудование: ${escapeHtml(item.equipment.join(', ') || 'не указано')}</span>
          <details><summary>Техника, ошибки и альтернативы</summary><p>${escapeHtml(item.instructions || 'Описание не добавлено.')}</p>
            ${item.mistakes.length ? `<p><strong>Ошибки:</strong> ${item.mistakes.map(escapeHtml).join('; ')}</p>` : ''}
            ${alternatives ? `<p><strong>Альтернативы:</strong> ${escapeHtml(alternatives)}</p>` : ''}
          </details>
          <div class="library-actions"><button class="small-action" type="button" data-exercise-action="add" data-id="${escapeHtml(item.id)}">Добавить в тренировку</button><button class="small-action" type="button" data-exercise-action="favorite" data-id="${escapeHtml(item.id)}">${favorite ? '★ В избранном' : '☆ В избранное'}</button></div>
        </div>
      </article>`;
    }).join('')
    : emptyMessage('Подходящих упражнений нет. Измени фильтры или добавь своё упражнение.');
}

function renderAssistantExerciseOptions() {
  const select = $('#assistant-exercise');
  const selected = select.value;
  select.innerHTML = '<option value="">Не выбрано</option>' + window.FitTrackExerciseLibrary.all(data.customExercises)
    .map(item => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.nameRu)}</option>`).join('');
  if ([...select.options].some(option => option.value === selected)) select.value = selected;
}

function handleLibraryAction(event) {
  const button = event.target.closest('[data-exercise-action]');
  if (!button) return;
  const item = window.FitTrackExerciseLibrary.findById(button.dataset.id, data.customExercises);
  if (!item) return;
  if (button.dataset.exerciseAction === 'favorite') {
    const index = data.exerciseFavorites.indexOf(item.id);
    if (index >= 0) data.exerciseFavorites.splice(index, 1);
    else data.exerciseFavorites.push(item.id);
    if (saveData()) renderExerciseLibrary();
    return;
  }
  if (button.dataset.exerciseAction === 'add') {
    if (!data.activeWorkout && libraryReturn !== 'workout-editor') {
      showToast('Сначала нажми «Начать тренировку», затем выбери упражнение.');
      return;
    }
    if (libraryReturn !== 'workout-editor' || liveForm) {
      renderActiveWorkout(); showPage('active');
    } else showPage('workout-editor');
    addExercise({
      exerciseId: item.id,
      muscleGroups: [...item.primaryMuscles, ...item.secondaryMuscles],
      name: item.nameRu
    });
    updateLiveForm();
    $('#exercise-list').lastElementChild?.scrollIntoView({ behavior: motionEnabled() ? 'smooth' : 'auto', block: 'center' });
  }
}

function addAssistantMessage(text, kind) {
  const message = document.createElement('div');
  message.className = `assistant-message ${kind}`;
  message.textContent = text;
  $('#assistant-messages').appendChild(message);
  message.scrollIntoView({ behavior: motionEnabled() ? 'smooth' : 'auto', block: 'nearest' });
}

function initExerciseLibrary() {
  const library = window.FitTrackExerciseLibrary;
  const primary = $('#custom-exercise-primary');
  primary.innerHTML = Object.entries(library.muscles)
    .map(([id, label]) => `<option value="${id}">${escapeHtml(label)}</option>`).join('');
  $('#custom-muscle-options').innerHTML = Object.entries(library.muscles)
    .map(([id, label]) => `<label><input type="checkbox" value="${id}" data-custom-muscle><span>${escapeHtml(label)}</span></label>`).join('');
  $('#exercise-search').addEventListener('input', renderExerciseLibrary);
  $('#exercise-muscle-filter').addEventListener('change', renderExerciseLibrary);
  $('#exercise-equipment-filter').addEventListener('change', renderExerciseLibrary);
  $('#exercise-library-results').addEventListener('click', handleLibraryAction);
  $('#muscle-map-view').addEventListener('click', event => {
    const region = event.target.closest('[data-muscle]');
    if (!region) return;
    $('#exercise-muscle-filter').value = region.dataset.muscle;
    $('#muscle-selection-label').textContent = `${library.muscles[region.dataset.muscle] || region.dataset.muscle}: упражнения ниже.`;
    renderExerciseLibrary();
  });
  $('#muscle-map-view').addEventListener('keydown', event => {
    if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('[data-muscle]')) {
      event.preventDefault();
      event.target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }
  });
  $$('[data-map-view]').forEach(button => button.addEventListener('click', () => {
    const view = button.dataset.mapView;
    $$('.muscle-map-svg').forEach(svg => svg.classList.toggle('hidden', svg.dataset.anatomy !== view));
    $$('[data-map-view]').forEach(item => item.classList.toggle('active', item === button));
  }));
  $('#custom-exercise-form').addEventListener('submit', event => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const primaryMuscle = form.elements.primaryMuscle.value;
    const secondaryMuscles = [...form.querySelectorAll('[data-custom-muscle]:checked')]
      .map(input => input.value).filter(id => id !== primaryMuscle);
    const item = library.normalizeCustom({
      id: `custom-${makeId()}`,
      nameRu: form.elements.nameRu.value,
      nameEn: form.elements.nameEn.value,
      primaryMuscles: [primaryMuscle],
      secondaryMuscles,
      equipment: form.elements.equipment.value.split(',').map(value => value.trim()).filter(Boolean),
      instructions: form.elements.instructions.value,
      mistakes: form.elements.mistakes.value.split(',').map(value => value.trim()).filter(Boolean),
      alternatives: form.elements.alternatives.value.split(',').map(value => value.trim()).filter(Boolean)
    });
    if (data.customExercises.some(existing => existing.nameRu.toLocaleLowerCase('ru-RU') === item.nameRu.toLocaleLowerCase('ru-RU'))) {
      showToast('Упражнение с таким русским названием уже есть в вашей библиотеке.');
      return;
    }
    data.customExercises.push(item);
    if (!saveData()) return;
    form.reset();
    renderExerciseLibrary();
    renderAssistantExerciseOptions();
    showToast('Своё упражнение добавлено.');
  });
  $('#assistant-form').addEventListener('submit', event => {
    event.preventDefault();
    const question = $('#assistant-question').value.trim();
    if (!question) return;
    addAssistantMessage(question, 'assistant-question-message');
    const selected = library.findById($('#assistant-exercise').value, data.customExercises);
    const reply = window.FitTrackAssistant.answer(question, {
      selectedExercise: selected,
      library,
      customExercises: data.customExercises,
      workouts: data.workouts
    });
    addAssistantMessage(reply, 'assistant-reply');
    $('#assistant-question').value = '';
  });
  renderExerciseLibrary();
  renderAssistantExerciseOptions();
}

function renderProgress() {
  renderProgressCharts();
  renderPersonalRecords();
  renderCalendar();
  renderMuscleExposure();
  renderWellbeingStatistics();
  renderDurationChart();
  $('.unit-label') && applyTheme();
}

function renderAll() {
  renderWorkouts();
  renderMeals();
  renderNutritionHistory();
  renderCardio();
  renderTemplates();
  renderSettings();
  renderProgress();
  renderBackupHistory();
  renderExerciseLibrary();
  renderAssistantExerciseOptions();
  equipmentController?.render();
}

const MAX_EXTERNAL_BACKUP = 64 * 1024 * 1024;
function readPhotoDataUrl(blob) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(reader.error || new Error('Не удалось прочитать фото.'));
    reader.onabort=()=>reject(new Error('Чтение фото прервано.'));
    reader.readAsDataURL(blob);
  });
}

async function exportData() {
  if (liveForm) readLiveForm();
  const snapshot = JSON.parse(JSON.stringify(data));
  try {
    const ids=window.FitTrackBackup.collectPhotoIds(snapshot);
    const photoBackup=[];
    let missing=0, size=0;
    for (const id of ids) {
      const photo=await getPhoto(id);
      if (!photo) { missing++; continue; }
      size+=photo.size * 4/3;
      if (size>MAX_EXTERNAL_BACKUP) throw new Error('Лимит одной копии: 64 МБ. Уменьши число крупных фотографий.');
      photoBackup.push({id,base64:await readPhotoDataUrl(photo)});
    }
    const blob = new Blob([JSON.stringify({ ...snapshot, version: 5, photoBackup })], {type:'application/json'});
    if (blob.size>MAX_EXTERNAL_BACKUP) throw new Error('Копия больше 64 МБ.');
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    link.href=url; link.download=`fittrack-backup-${today()}.json`;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),4000);
    showToast(missing ? `Копия скачана. Недоступные фотографии: ${missing}.` : 'Резервная копия с фото скачана.');
  } catch (error) { showToast(`Не удалось экспортировать копию: ${error.message}`); }
}

function afterDataReplacement() {
  clearTimeout(draftSaveTimeout); draftDirty=false; liveForm=false;
  $('#fit52-editor-form').append($('#workout-form'));
  resetWorkoutForm();
  renderAll(); cardioController?.render(); restoreTimer(); restoreActiveWorkout();
  if ($('#page-active').classList.contains('active') || $('#page-workout-editor').classList.contains('active')) showPage('training');
}

async function importData(file) {
  if (!file) return;
  try {
    if (file.size>MAX_EXTERNAL_BACKUP) throw new Error('Максимальный размер — 64 МБ.');
    const parsed=JSON.parse(await file.text());
    if (!validStoredData(parsed)) throw new Error('В файле нет списка тренировок или питания.');
    if (!window.confirm('Импорт заменит текущие данные FitTrack. Продолжить?')) return;
    const staged=window.FitTrackBackup.preparePhotoImport(parsed,makeId);
    const incoming=normalizeData(staged.payload,Number(parsed.version || 1)<2);
    // Each imported blob gets a fresh ID. Existing photos are never overwritten.
    if (staged.photos.length) await writePhotoBatch(staged.photos);
    const previous=data;
    data=incoming;
    if (!saveData(true)) { data=previous; return; }
    afterDataReplacement();
    showToast('Данные и включённые в копию фотографии импортированы.');
  } catch (error) {
    console.error('Не удалось импортировать резервную копию:',error);
    showToast(`Не удалось импортировать JSON: ${error.message || 'проверь файл и попробуй ещё раз.'}`);
  } finally { $('#import-file').value=''; }
}

function renderBackupHistory() {
  const history = $('#backup-history');
  const status = $('#backup-status');
  if (!history || !status) return;
  let lastSaved;
  try {
    lastSaved = localStorage.getItem(LAST_SAVED_KEY);
  } catch (error) {
    console.error('Не удалось прочитать дату сохранения FitTrack:', error);
    status.textContent = 'Хранилище браузера недоступно. Экспорт и локальные копии могут не работать.';
    history.innerHTML = emptyMessage('Не удалось прочитать локальное хранилище.');
    return;
  }
  status.textContent = lastSaved
    ? `Последнее сохранение: ${new Date(lastSaved).toLocaleString('ru-RU')}. Копии хранятся только на этом устройстве.`
    : 'Дата предыдущего сохранения неизвестна. Первая копия появится при следующем сохранении.';
  if (dataLoadWarning) status.textContent = `${dataLoadWarning} ${status.textContent}`;
  try {
    const entries = window.FitTrackBackup.read();
    history.innerHTML = entries.length
      ? entries.map(entry => `<article class="entry-card backup-entry">
          <div class="entry-content"><strong>${new Date(entry.createdAt).toLocaleString('ru-RU')}</strong><span>${escapeHtml(entry.reason)}</span></div>
          <div class="entry-actions"><button class="small-action" type="button" data-backup-action="restore" data-id="${escapeHtml(entry.id)}">Восстановить</button><button class="small-action danger-text" type="button" data-backup-action="delete" data-id="${escapeHtml(entry.id)}">Удалить</button></div>
        </article>`).join('')
      : emptyMessage('Локальных копий пока нет.');
  } catch (error) {
    console.error('Не удалось показать локальные копии:', error);
    history.innerHTML = emptyMessage('Не удалось прочитать историю копий.');
  }
}

function createManualBackup() {
  try {
    const source = getCurrentDataSnapshot();
    window.FitTrackBackup.create(source, 'Ручная локальная копия', true);
    renderBackupHistory();
    showToast('Локальная копия создана на этом устройстве.');
  } catch (error) {
    console.error('Не удалось создать локальную копию:', error);
    showToast('Не удалось создать копию. Проверь свободное место браузера.');
  }
}

function handleBackupAction(event) {
  const button = event.target.closest('[data-backup-action]');
  if (!button) return;
  const backup = window.FitTrackBackup.get(button.dataset.id);
  if (!backup) {
    showToast('Эта резервная копия больше недоступна.');
    renderBackupHistory();
    return;
  }
  if (button.dataset.backupAction === 'delete') {
    if (!window.confirm('Удалить эту локальную резервную копию?')) return;
    try {
      window.FitTrackBackup.remove(backup.id);
      renderBackupHistory();
      showToast('Резервная копия удалена.');
    } catch (error) {
      console.error('Не удалось удалить локальную копию:', error);
      showToast('Не удалось удалить резервную копию.');
    }
    return;
  }
  if (button.dataset.backupAction !== 'restore') return;
  if (!window.confirm('Восстановить эту копию? Текущие данные сначала сохранятся в историю резервных копий.')) return;
  try {
    const current = getCurrentDataSnapshot();
    window.FitTrackBackup.create(current, 'Перед восстановлением резервной копии', true);
    const parsed = JSON.parse(backup.data);
    if (!validStoredData(parsed)) throw new Error('Копия повреждена или имеет неверный формат.');
    const previous=data;
    data = normalizeData(parsed, Number(parsed.version || 1) < 2);
    if (!saveData(true)) { data=previous; return; }
    afterDataReplacement();
    showToast('Локальная копия восстановлена.');
  } catch (error) {
    console.error('Не удалось восстановить локальную копию:', error);
    showToast(`Не удалось восстановить копию: ${error.message}`);
  }
}

function initNavigation() {
  $$('.nav-item').forEach(button => button.addEventListener('click', () => showPage(button.dataset.page)));
  $$('[data-go]').forEach(button => button.addEventListener('click', () => showPage(button.dataset.go)));
  $('.brand').addEventListener('click', event => { event.preventDefault(); showPage('home'); });
  $('#profile-button').addEventListener('click', () => showPage('settings'));
  $('#settings-button').addEventListener('click', () => showPage('settings'));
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
  updateLiveForm();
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

function initActiveWorkoutEvents() {
  const open = () => {
    if (!data.activeWorkout) activeReturn = $('#page-home').classList.contains('active') ? 'home' : 'training';
    startActiveWorkout();
  };
  for (const id of ['#home-start-workout','#training-start-workout','#floating-active-workout']) $(id).addEventListener('click',open);
  $('#active-pause').addEventListener('click',toggleActivePause);
  $('#active-finish').addEventListener('click',finishActiveWorkout);
  $('#fit52-discard').addEventListener('click',discardActiveWorkout);
  $('#active-back').addEventListener('click',()=>showPage(activeReturn));
  $('#active-add-exercise').addEventListener('click',()=>{
    $('#active-equipment-search').value = '';
    renderEquipmentPicker();
    $('#active-equipment-dialog').showModal();
  });
  $('#active-equipment-search').addEventListener('input',renderEquipmentPicker);
  $('#fit52-open-equipment').addEventListener('click',()=>{
    $('#active-equipment-dialog').close();
    showPage('equipment');
  });
  $('#fit52-treadmill').addEventListener('click',()=>useEquipment({id:'',name:'Беговая дорожка',metric:'treadmill',category:'Беговые дорожки'}));
  $('#fit52-choose-library').addEventListener('click',()=>{
    libraryReturn = liveForm ? 'active' : 'workout-editor';
    showPage('library');
  });
  $('#workout-form').addEventListener('input',()=>{ if (liveForm) updateLiveForm(); });
  $('#workout-form').addEventListener('change',()=>{ if (liveForm) updateLiveForm(); });
  $('#new-workout-template').addEventListener('click',()=>{
    detachLiveForm(); resetWorkoutForm();
    $('#workout-form-title').textContent = 'Новый шаблон';
    $('#save-workout').disabled = true;
    showPage('workout-editor');
  });
  $('#fit52-close-editor').addEventListener('click',()=>showPage('training'));
  $('[data-close-dialog="active-equipment-dialog"]').addEventListener('click',()=>$('#active-equipment-dialog').close());
  cardioController = window.FitTrackCardio.mount($('#fit52-active-cardio'),{
    getState:()=>data.activeWorkout?.cardio,
    canStart:()=>Boolean(data.activeWorkout && !data.activeWorkout.pausedAt),
    update:next=>{
      if (!data.activeWorkout) return false;
      const previous=data.activeWorkout.cardio;
      data.activeWorkout.cardio=next;
      if (saveActiveWorkout(true)) return true;
      data.activeWorkout.cardio=previous;
      return false;
    },
    notify:showToast
  });
  equipmentController = window.FitTrackEquipment.mount($('#page-equipment'),{
    getItems:()=>data.equipment,
    setItems:next=>{
      const previous=data.equipment;
      data.equipment=next;
      if (saveData()) return true;
      data.equipment=previous;
      return false;
    },
    onUse:useEquipment, onError:showToast
  });
  const flushDraft = () => { if (draftDirty && data.activeWorkout) saveActiveWorkout(true); };
  document.addEventListener('visibilitychange',()=>{ if (document.hidden) flushDraft(); });
  window.addEventListener('pagehide',flushDraft);
}

const PHOTO_DB='fittrack-photos-v5',PHOTO_STORE='photos';
function openPhotoDb() {
  return new Promise((resolve,reject)=>{
    if(!('indexedDB' in window))return reject(new Error('IndexedDB недоступен.'));
    const request=indexedDB.open(PHOTO_DB,1);
    request.onupgradeneeded=()=>request.result.createObjectStore(PHOTO_STORE,{keyPath:'id'});
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
  });
}
async function writePhotoBatch(photos) {
  const db=await openPhotoDb();
  try {
    await new Promise((resolve,reject)=>{
      const tx=db.transaction(PHOTO_STORE,'readwrite');
      tx.oncomplete=resolve;
      tx.onabort=tx.onerror=()=>reject(tx.error || new Error('Фотографии не сохранились.'));
      try {
        for (const {id,blob} of photos) tx.objectStore(PHOTO_STORE).add({id,blob,createdAt:Date.now()});
      } catch (error) { tx.abort(); reject(error); }
    });
  } finally { db.close(); }
}

async function putPhoto(blob) {
  const id=makeId(); await writePhotoBatch([{id,blob}]); return id;
}

async function getPhoto(id) {
  return window.FitTrackEquipment.photo(id);
}

async function compressImage(file) {
  const bitmap=typeof createImageBitmap==='function' ? await createImageBitmap(file).catch(()=>null) : null;
  if(!bitmap)return file.type.startsWith('image/')?file:new Blob([file],{type:'image/jpeg'});
  const scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
  return await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.82));
}
async function renderExercisePhotos(card) {
  const list=card.querySelector('.exercise-photo-list');const ids=JSON.parse(card.dataset.photoIds||'[]');
  list.innerHTML='';
  for(const id of ids){const blob=await getPhoto(id);if(!blob)continue;const url=URL.createObjectURL(blob);list.insertAdjacentHTML('beforeend',`<div class="exercise-photo-thumb"><button type="button" data-photo-delete="${escapeHtml(id)}" aria-label="Удалить фото">×</button><img src="${url}" data-photo-view="${url}" alt="Фото упражнения"></div>`);}
}
function initWorkoutEvents() {
  initSetSwipes($('#exercise-list'));
  $('#exercise-list').addEventListener('click',async event=>{
    const card=event.target.closest('.exercise-card');if(!card)return;
    if(event.target.closest('.exercise-photo-add'))card.querySelector('.exercise-photo-input').click();
    const deleteButton=event.target.closest('[data-photo-delete]');
    if(deleteButton){
      const id=deleteButton.dataset.photoDelete;
      card.dataset.photoIds=JSON.stringify(JSON.parse(card.dataset.photoIds||'[]').filter(value=>value!==id));renderExercisePhotos(card).catch(()=>{});updateLiveForm();
    }
    const thumb=event.target.closest('[data-photo-view]');
    if(thumb)window.open(thumb.dataset.photoView,'_blank','noopener,noreferrer');
  });
  $('#exercise-list').addEventListener('change',async event=>{
    if(!event.target.matches('.exercise-photo-input'))return;
    const card=event.target.closest('.exercise-card');const files=[...event.target.files].slice(0,10);
    const ids=JSON.parse(card.dataset.photoIds||'[]');
    for(const file of files){try{const compressed=await compressImage(file);const id=await putPhoto(compressed);ids.push(id);}catch(error){console.error('Не удалось сохранить фото упражнения:',error);showToast('Не удалось обработать одно из фотографий.');}}
    card.dataset.photoIds=JSON.stringify(ids);renderExercisePhotos(card).catch(()=>{});updateLiveForm();event.target.value='';
  });
  $('#workout-results-dialog').addEventListener('click', handleWorkoutResultAction);
  $('#add-exercise').addEventListener('click', () => { addExercise(); updateLiveForm(); });
  $('#apply-template').addEventListener('click', applyTemplate);
  $('#save-template').addEventListener('click', () => saveTemplate());
  $('#cancel-workout-edit').addEventListener('click', () => { resetWorkoutForm(); showPage('training'); });
  $('#template-list').addEventListener('click', handleTemplateAction);
  $('#template-category-filter').addEventListener('change', renderTemplates);
  $('#exercise-list').addEventListener('click', event => {
    const card = event.target.closest('.exercise-card');
    if (!card) return;
    if (event.target.closest('.move-exercise-up') && card.previousElementSibling) {
      card.parentElement.insertBefore(card, card.previousElementSibling);
    } else if (event.target.closest('.move-exercise-down') && card.nextElementSibling) {
      card.parentElement.insertBefore(card.nextElementSibling, card);
    } else if (event.target.closest('.remove-exercise')) {
      card.remove();
      updateExerciseCount();
    } else if (event.target.closest('.add-set')) {
      const previous = findExerciseHistory(card.querySelector('.exercise-name').value, $('#workout-form').dataset.editingId)[0]?.exercise;
      const index = card.querySelectorAll('.set-swipe').length;
      addSetRow(card.querySelector('.set-list'), {}, true, previous?.sets[index]);
    } else if (event.target.closest('.copy-previous-sets')) {
      copyPreviousSets(card);
    } else if (event.target.closest('.remove-set, .swipe-remove-set')) {
      removeSet(event.target.closest('.set-swipe'), event.detail === 0);
    } else if (event.target.closest('.exercise-history-button')) {
      const timeline = card.querySelector('.exercise-timeline');
      const name = card.querySelector('.exercise-name').value.trim();
      timeline.innerHTML = name ? renderExerciseHistory(name) : emptyMessage('Сначала укажи название упражнения.');
      timeline.classList.toggle('hidden');
    }
    updateLiveForm();
  });
  $('#exercise-list').addEventListener('change', event => {
    if (event.target.matches('.fit52-type-select')) {
      const card=event.target.closest('.exercise-card');
      card.dataset.exerciseType=event.target.value; syncExerciseType(card); updateLiveForm();
      return;
    }
    if (!event.target.matches('.set-complete')) return;
    const card = event.target.closest('.exercise-card');
    event.target.closest('.set-row').dataset.completedAt = event.target.checked ? new Date().toISOString() : '';
    if (liveForm && event.target.checked && card.dataset.exerciseType === 'strength') {
      const restSeconds = Number(card.querySelector('.exercise-rest').value) || data.settings.restSeconds;
      startTimer(restSeconds, 'Отдых после подхода');
    }
  });
  $('#workout-form').addEventListener('change', event => {
    if (['fatigue', 'discomfort'].includes(event.target.name) && Number(event.target.value) >= 4) {
      showToast('Ты отметил(а) сильную усталость или дискомфорт. Останови нагрузку и отдохни.');
    }
  });
  $('#workout-form').addEventListener('submit', event => {
    event.preventDefault();
    const form = event.currentTarget;
    if (liveForm) return;
    if (!form.reportValidity()) return;
    const exercises = readFormExercises();
    if (!exercises.length && !data.workouts.find(item=>item.id===form.dataset.editingId)?.cardio?.length) {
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
      startedAt: existing ? existing.startedAt : activeWorkoutStartedAt || null,
      finishedAt: existing ? existing.finishedAt : (activeWorkoutStartedAt ? Date.now() : null),
      durationSeconds: existing ? existing.durationSeconds : (activeWorkoutStartedAt
        ? Math.max(0, Math.round((Date.now() - activeWorkoutStartedAt) / 1000))
        : 0),
      notes: form.elements.notes.value.trim(),
      wellbeing: readFormWellbeing(),
      cardio: existing?.cardio || [],
      exercises
    };
    const existingIndex = existing ? data.workouts.indexOf(existing) : -1;
    if (existingIndex >= 0) data.workouts[existingIndex] = workout;
    else data.workouts.push(workout);
    if (!saveData()) {
      if (existingIndex >= 0) data.workouts[existingIndex] = existing;
      else data.workouts = data.workouts.filter(item => item.id !== workout.id);
      return;
    }
    resetWorkoutForm();
    renderAll();
    showPage('training');
    showWorkoutResults(workout);
    if (!existing) showToast('Тренировка сохранена.');
    else showToast('Изменения тренировки сохранены.');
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
  if (button.dataset.workoutAction === 'summary') showWorkoutResults(workout);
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

function initCardioEvents() {
  $('#cardio-form').elements.date.value=today();
  $('#cardio-clock-toggle').addEventListener('click',()=>{
    if(!cardioStartedAt){startCardioClock();$('#cardio-clock-toggle').textContent='Секундомер запущен';}
  });
  $('#cardio-pause').addEventListener('click',toggleCardioClock);
  $('#cardio-finish').addEventListener('click',finishCardioClock);
  $('#cardio-form').addEventListener('submit',event=>{
    event.preventDefault();const form=event.currentTarget;
    const duration=Number(form.elements.duration.value)||0,distance=Number(form.elements.distance.value)||0;
    if(!duration){showToast('Укажи продолжительность или завершите секундомер.');return;}
    const avgSpeed=duration>0?distance/(duration/3600):0;
    const pace=distance>0?`${Math.floor((duration/60)/distance)}:${String(Math.round((((duration/60)/distance)%1)*60)).padStart(2,'0')}`:'';
    data.cardio.push({id:makeId(),name:form.elements.type.value,date:form.elements.date.value||today(),type:form.elements.type.value,durationSeconds:duration,distanceKm:distance,avgSpeed,pace,notes:form.elements.notes.value.trim(),createdAt:Date.now()});
    if(saveData()){if(cardioStartedAt)finishCardioClock();form.reset();form.elements.date.value=today();$('#cardio-clock-toggle').textContent='Запустить секундомер';renderCardio();showToast('Кардио-запись сохранена.');}
  });
}

function saveEstimatedMeals(entries) {
  const prior=data.meals;
  data.meals=[...prior,...entries.map(entry=>({
    ...entry,id:makeId(),ingredients:'',foodCode:null,date:today(),createdAt:Date.now()
  }))];
  if (!saveData()) { data.meals=prior; return false; }
  renderMealsAndProgress();
  renderNutritionHistory();
  return true;
}

function initMealEvents() {
  window.FitTrackPortionAssistant.mount($('#portion-assistant'),{save:saveEstimatedMeals,notify:showToast});
  $('#nutrition-note-date').value=today();
  $('#nutrition-note-form').addEventListener('submit',event=>{
    event.preventDefault();
    data.nutritionNotes.push({id:makeId(),date:$('#nutrition-note-date').value||today(),wellbeing:$('#nutrition-wellbeing').value.trim(),recovery:$('#nutrition-recovery').value.trim(),createdAt:Date.now()});
    if(saveData()){event.currentTarget.reset();$('#nutrition-note-date').value=today();renderNutritionHistory();showToast('Заметка сохранена.');}
  });
  ['#meal-history-from','#meal-history-to'].forEach(selector=>$(selector).addEventListener('change',renderNutritionHistory));
  $('#meal-history-reset').addEventListener('click',()=>{$('#meal-history-from').value='';$('#meal-history-to').value='';renderNutritionHistory();});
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
  const form = $('#preferences-form');
  $('#theme-grid').addEventListener('click', event => {
    const card = event.target.closest('[data-theme-choice]');
    if (!card) return;
    data.settings.theme = card.dataset.themeChoice;
    form.elements.theme.value = data.settings.theme;
    applyTheme();
    saveData();
    renderThemeGrid();
  });
  form.elements.theme.addEventListener('change', () => {
    data.settings.theme = form.elements.theme.value;
    applyTheme();
    saveData();
    renderThemeGrid();
  });
  form.elements.customAccent.addEventListener('input', () => {
    data.settings.customAccent = /^#[0-9a-f]{6}$/i.test(form.elements.customAccent.value) ? form.elements.customAccent.value : '';
    applyTheme();
    saveData();
  });
  $('#reset-accent').addEventListener('click', () => {
    data.settings.customAccent = '';
    form.elements.customAccent.value = '#9ddcff';
    applyTheme();
    saveData();
  });
  ['snowIntensity','glassOpacity','glassBlur','glowIntensity'].forEach(name => {
    form.elements[name].addEventListener('input', () => {
      data.settings[name] = Number(form.elements[name].value);
      $('[data-snow-value]').textContent = `${data.settings.snowIntensity}%`;
      $('[data-glass-value]').textContent = `${data.settings.glassOpacity}%`;
      $('[data-glow-value]').textContent = `${data.settings.glowIntensity}%`;
      applyTheme();
      saveData();
    });
  });
  ['snowEnabled','decorationsEnabled','animationsEnabled'].forEach(name => {
    form.elements[name].addEventListener('change', () => {
      data.settings[name] = form.elements[name].checked;
      applyTheme();
      saveData();
    });
  });
  $('#test-timer-sound').addEventListener('click',()=>{
    data.settings.soundChoice=$('#preferences-form').elements.soundChoice.value;
    data.settings.soundVolume=Number($('#preferences-form').elements.soundVolume.value);
    playTimerSignal(true);
  });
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
      customAccent: /^#[0-9a-f]{6}$/i.test(form.elements.customAccent.value.trim()) ? form.elements.customAccent.value.trim() : '',
      glassOpacity: Number(form.elements.glassOpacity.value),
      glassBlur: Number(form.elements.glassBlur.value),
      glowIntensity: Number(form.elements.glowIntensity.value),
      soundChoice: form.elements.soundChoice.value,
      soundVolume: Number(form.elements.soundVolume.value),
      schedule,
      recoverySchedule,
      workoutReminder: form.elements.workoutReminder.checked,
      workoutReminderTime: form.elements.workoutReminderTime.value || '18:00',
      recoveryReminder: form.elements.recoveryReminder.checked,
      recoveryReminderTime: form.elements.recoveryReminderTime.value || '21:00',
      showNutritionValues: form.elements.showNutritionValues.checked,
      soundsEnabled: form.elements.soundsEnabled.checked,
      animationsEnabled: form.elements.animationsEnabled.checked,
      snowEnabled: form.elements.snowEnabled.checked,
      snowIntensity: Number(form.elements.snowIntensity.value),
      decorationsEnabled: form.elements.decorationsEnabled.checked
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
  $('#create-backup').addEventListener('click', createManualBackup);
  $('#backup-history').addEventListener('click', handleBackupAction);
  $('#delete-data').addEventListener('click', () => {
    if (!window.confirm('Удалить все тренировки, питание, шаблоны, избранное и настройки? Это действие нельзя отменить.')) return;
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(PREVIOUS_STORAGE_KEY);
      localStorage.removeItem(THIRD_STORAGE_KEY);
      localStorage.removeItem(OLDER_STORAGE_KEY);
      localStorage.removeItem(LEGACY_STORAGE_KEY);
      localStorage.removeItem(LAST_SAVED_KEY);
      localStorage.removeItem('fittrack-local-backups-v1');
    } catch (error) {
      console.error('Не удалось удалить сохранённые данные FitTrack:', error);
      showToast('Не удалось удалить данные. Проверь разрешения браузера.');
      return;
    }
    data = DEFAULT_DATA();
    dataStorageSource = null;
    dataWritesBlocked = false;
    dataLoadWarning = '';
    window.clearInterval(timerInterval);
    timerInterval = null;
    timerDeadline = 0;
    timerRemaining = data.settings.restSeconds;
    afterDataReplacement();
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
  $('#analytics-period').addEventListener('change', renderProgress);
  ['#comparison-workout-a', '#comparison-workout-b'].forEach(selector => {
    $(selector).addEventListener('change', () => renderExerciseComparison($('#progress-exercise').value));
  });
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
  $('#calendar-mark-rest').addEventListener('click', () => {
    const index = data.restDays.indexOf(selectedCalendarDate);
    if (index >= 0) data.restDays.splice(index, 1);
    else data.restDays.push(selectedCalendarDate);
    if (saveData()) renderCalendar();
  });
}

function init() {
  initNavigation();
  const prepareAudioOnGesture=()=>{
    if (data.settings.soundsEnabled && timerAudioContext?.state !== 'running') requestAudioResume();
  };
  document.addEventListener('click',prepareAudioOnGesture,{capture:true});
  document.addEventListener('touchend',prepareAudioOnGesture,{capture:true,passive:true});
  initExerciseLibrary();
  initWorkoutEvents();
  initActiveWorkoutEvents();
  initCardioEvents();
  initMealEvents();
  initSettingsEvents();
  initProgressEvents();
  $('#timer-toggle').addEventListener('click', toggleTimer);
  $('#timer-reset').addEventListener('click', resetTimer);
  $('#timer-minus').addEventListener('click', () => adjustTimer(-15));
  $('#timer-plus').addEventListener('click', () => adjustTimer(15));
  $('#fit52-test-rest-sound').addEventListener('click',()=>playTimerSignal(true));
  $('#timer-skip').addEventListener('click', skipTimer);
  $('#floating-timer').addEventListener('click', () => data.activeWorkout ? startActiveWorkout() : showPage('training'));
  function syncTimerOnReturn() {
    syncSnow();
    if (document.hidden || !timerInterval) return;
    if (data.settings.soundsEnabled && timerAudioContext && timerAudioContext.state !== 'running') requestAudioResume();
    timerRemaining = Math.max(0, Math.ceil((timerDeadline - Date.now()) / 1000));
    if (timerRemaining <= 0) finishTimer();
    else renderTimer();
  }
  document.addEventListener('visibilitychange', syncTimerOnReturn);
  window.addEventListener('pageshow', syncTimerOnReturn);
  $('#today-label').textContent = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()).toLocaleUpperCase('ru-RU');
  renderAll();
  restoreTimer();
  restoreActiveWorkout();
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
      navigator.serviceWorker.register('./service-worker.js',{ updateViaCache:'none' }).catch(error => {
        console.error('Не удалось запустить офлайн-режим:', error);
        showToast('Не удалось включить офлайн-режим.');
      });
    });
  }
}

init();
