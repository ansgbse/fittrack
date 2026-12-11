(() => {
  const MUSCLES = Object.freeze({
    chest: 'Грудь',
    shoulders: 'Плечи',
    biceps: 'Бицепс',
    triceps: 'Трицепс',
    forearms: 'Предплечья',
    back: 'Широчайшие мышцы спины',
    traps: 'Трапеции',
    abs: 'Мышцы живота',
    quads: 'Квадрицепсы',
    hamstrings: 'Задняя поверхность бедра',
    glutes: 'Ягодицы',
    calves: 'Икры'
  });

  const EXERCISES = [
    { id: 'barbell-bench-press', nameRu: 'Жим штанги лёжа', nameEn: 'Barbell bench press', primaryMuscles: ['chest'], secondaryMuscles: ['shoulders', 'triceps'], equipment: ['Штанга', 'Скамья'], instructions: 'Ляг на скамью, сведи лопатки и устойчиво поставь стопы. Опускай гриф под контролем к середине груди и выжимай вверх.', mistakes: ['Отрыв таза от скамьи', 'Резкое отбивание грифа от груди', 'Слишком широко расставленные локти'], alternatives: ['dumbbell-bench-press', 'push-up'] },
    { id: 'dumbbell-bench-press', nameRu: 'Жим гантелей лёжа', nameEn: 'Dumbbell bench press', primaryMuscles: ['chest'], secondaryMuscles: ['shoulders', 'triceps'], equipment: ['Гантели', 'Скамья'], instructions: 'Удерживай гантели над грудью, опускай плавно до комфортной глубины и выжимай вверх без столкновения гантелей.', mistakes: ['Потеря контроля в нижней точке', 'Чрезмерный прогиб поясницы'], alternatives: ['barbell-bench-press', 'push-up'] },
    { id: 'incline-dumbbell-press', nameRu: 'Жим гантелей на наклонной скамье', nameEn: 'Incline dumbbell press', primaryMuscles: ['chest'], secondaryMuscles: ['shoulders', 'triceps'], equipment: ['Гантели', 'Скамья'], instructions: 'Настрой умеренный наклон скамьи. Опускай гантели по сторонам верхней части груди и выжимай по устойчивой траектории.', mistakes: ['Слишком вертикальный угол', 'Сильное сведение плеч вперёд'], alternatives: ['barbell-bench-press', 'push-up'] },
    { id: 'push-up', nameRu: 'Отжимания от пола', nameEn: 'Push-up', primaryMuscles: ['chest'], secondaryMuscles: ['shoulders', 'triceps', 'abs'], equipment: ['Собственный вес'], instructions: 'Держи тело ровной линией. Опускай грудь к полу, сгибая локти, затем оттолкнись без провисания таза.', mistakes: ['Провисание поясницы', 'Неполная амплитуда', 'Разведение локтей строго в стороны'], alternatives: ['barbell-bench-press', 'dumbbell-bench-press'] },
    { id: 'cable-fly', nameRu: 'Сведение рук в кроссовере', nameEn: 'Cable fly', primaryMuscles: ['chest'], secondaryMuscles: ['shoulders'], equipment: ['Тросовый тренажёр'], instructions: 'Сохраняй лёгкий сгиб локтей. Своди рукояти перед корпусом плавно, не превращая движение в жим.', mistakes: ['Слишком большой вес', 'Рывки корпусом'], alternatives: ['dumbbell-bench-press', 'push-up'] },
    { id: 'lat-pulldown', nameRu: 'Тяга верхнего блока', nameEn: 'Lat pulldown', primaryMuscles: ['back'], secondaryMuscles: ['biceps', 'traps'], equipment: ['Тренажёр'], instructions: 'Сядь устойчиво, направь локти вниз и тяни рукоять к верхней части груди, сохраняя контроль корпуса.', mistakes: ['Тяга за голову', 'Раскачивание корпусом', 'Сгибание запястий'], alternatives: ['assisted-pull-up', 'one-arm-dumbbell-row'] },
    { id: 'assisted-pull-up', nameRu: 'Подтягивания с поддержкой', nameEn: 'Assisted pull-up', primaryMuscles: ['back'], secondaryMuscles: ['biceps', 'traps'], equipment: ['Тренажёр'], instructions: 'Возьмись за рукояти, опусти плечи от ушей и подтянись, направляя локти вниз. Возвращайся плавно.', mistakes: ['Рывок ногами', 'Неполный контролируемый спуск'], alternatives: ['lat-pulldown', 'one-arm-dumbbell-row'] },
    { id: 'one-arm-dumbbell-row', nameRu: 'Тяга гантели одной рукой', nameEn: 'One-arm dumbbell row', primaryMuscles: ['back'], secondaryMuscles: ['biceps', 'traps'], equipment: ['Гантель', 'Скамья'], instructions: 'Упрись рукой в скамью, держи спину ровно. Подтяни гантель к тазу и плавно опусти.', mistakes: ['Поворот корпуса', 'Подъём плеча к уху'], alternatives: ['lat-pulldown', 'seated-cable-row'] },
    { id: 'seated-cable-row', nameRu: 'Горизонтальная тяга блока', nameEn: 'Seated cable row', primaryMuscles: ['back'], secondaryMuscles: ['biceps', 'traps'], equipment: ['Тросовый тренажёр'], instructions: 'Сохраняй нейтральную спину. Потяни рукоять к нижним рёбрам, сведи лопатки и вернись без округления спины.', mistakes: ['Сильное отклонение назад', 'Рывок в начале движения'], alternatives: ['one-arm-dumbbell-row', 'lat-pulldown'] },
    { id: 'face-pull', nameRu: 'Тяга каната к лицу', nameEn: 'Face pull', primaryMuscles: ['shoulders'], secondaryMuscles: ['traps', 'back'], equipment: ['Тросовый тренажёр'], instructions: 'Установи трос примерно на уровне лица. Тяни канат к вискам, разводя кисти, и медленно вернись.', mistakes: ['Слишком большой вес', 'Поднятые плечи'], alternatives: ['rear-delt-fly', 'lateral-raise'] },
    { id: 'overhead-press', nameRu: 'Жим гантелей над головой', nameEn: 'Dumbbell overhead press', primaryMuscles: ['shoulders'], secondaryMuscles: ['triceps', 'traps'], equipment: ['Гантели'], instructions: 'Напряги корпус и выжимай гантели над плечами. Не прогибай поясницу; опускай до комфортного уровня.', mistakes: ['Чрезмерный прогиб', 'Удары гантелями друг о друга'], alternatives: ['lateral-raise', 'push-up'] },
    { id: 'lateral-raise', nameRu: 'Подъёмы гантелей в стороны', nameEn: 'Lateral raise', primaryMuscles: ['shoulders'], secondaryMuscles: ['traps'], equipment: ['Гантели'], instructions: 'Поднимай слегка согнутые руки в стороны примерно до уровня плеч и опускай медленно.', mistakes: ['Раскачивание', 'Подъём плеч к ушам', 'Слишком тяжёлые гантели'], alternatives: ['face-pull', 'overhead-press'] },
    { id: 'rear-delt-fly', nameRu: 'Разведение гантелей в наклоне', nameEn: 'Bent-over reverse fly', primaryMuscles: ['shoulders'], secondaryMuscles: ['traps', 'back'], equipment: ['Гантели'], instructions: 'Наклонись с ровной спиной и разведи руки в стороны, удерживая движение плавным.', mistakes: ['Рывки корпусом', 'Сведение лопаток вместо движения плечом'], alternatives: ['face-pull', 'lateral-raise'] },
    { id: 'biceps-curl', nameRu: 'Сгибание рук с гантелями', nameEn: 'Dumbbell biceps curl', primaryMuscles: ['biceps'], secondaryMuscles: ['forearms'], equipment: ['Гантели'], instructions: 'Держи локти у корпуса и поднимай гантели сгибанием рук. Опускай до комфортного разгибания под контролем.', mistakes: ['Раскачивание корпуса', 'Смещение локтей вперёд'], alternatives: ['hammer-curl', 'cable-curl'] },
    { id: 'hammer-curl', nameRu: 'Молотковые сгибания', nameEn: 'Hammer curl', primaryMuscles: ['biceps'], secondaryMuscles: ['forearms'], equipment: ['Гантели'], instructions: 'Держи гантели нейтральным хватом ладонями друг к другу. Сгибай локти, не раскачивая корпус.', mistakes: ['Рывки', 'Заведение локтей вперёд'], alternatives: ['biceps-curl', 'cable-curl'] },
    { id: 'cable-curl', nameRu: 'Сгибание рук на блоке', nameEn: 'Cable curl', primaryMuscles: ['biceps'], secondaryMuscles: ['forearms'], equipment: ['Тросовый тренажёр'], instructions: 'Сохраняй локти у корпуса и плавно сгибай руки против сопротивления троса.', mistakes: ['Покачивание корпусом', 'Потеря контроля при возврате'], alternatives: ['biceps-curl', 'hammer-curl'] },
    { id: 'triceps-pushdown', nameRu: 'Разгибание рук на блоке', nameEn: 'Triceps pushdown', primaryMuscles: ['triceps'], secondaryMuscles: ['forearms'], equipment: ['Тросовый тренажёр'], instructions: 'Прижми локти к корпусу и выпрямляй руки вниз, затем возвращай рукоять без движения плеч.', mistakes: ['Разведение локтей', 'Наклон всем корпусом'], alternatives: ['overhead-triceps-extension', 'push-up'] },
    { id: 'overhead-triceps-extension', nameRu: 'Разгибание рук над головой', nameEn: 'Overhead triceps extension', primaryMuscles: ['triceps'], secondaryMuscles: ['shoulders'], equipment: ['Гантель', 'Тросовый тренажёр'], instructions: 'Удерживай плечи устойчиво и сгибай руки, опуская вес за голову в комфортной амплитуде.', mistakes: ['Разведение локтей в стороны', 'Чрезмерный прогиб спины'], alternatives: ['triceps-pushdown', 'push-up'] },
    { id: 'plank', nameRu: 'Планка', nameEn: 'Plank', primaryMuscles: ['abs'], secondaryMuscles: ['shoulders', 'glutes'], equipment: ['Собственный вес'], instructions: 'Опирайся на предплечья и носки, удерживай корпус ровным и дыши спокойно.', mistakes: ['Провисание поясницы', 'Задержка дыхания'], alternatives: ['dead-bug', 'crunch'] },
    { id: 'dead-bug', nameRu: '«Мёртвый жук»', nameEn: 'Dead bug', primaryMuscles: ['abs'], secondaryMuscles: ['glutes'], equipment: ['Собственный вес'], instructions: 'Лёжа на спине, медленно опускай противоположные руку и ногу, сохраняя поясницу в устойчивом положении.', mistakes: ['Слишком быстрые повторы', 'Отрыв поясницы от пола'], alternatives: ['plank', 'crunch'] },
    { id: 'crunch', nameRu: 'Скручивания', nameEn: 'Crunch', primaryMuscles: ['abs'], secondaryMuscles: [], equipment: ['Собственный вес'], instructions: 'Лёжа на спине, мягко приподними плечи усилием мышц живота и плавно опусти.', mistakes: ['Тяга за шею', 'Рывок корпусом'], alternatives: ['plank', 'dead-bug'] },
    { id: 'back-squat', nameRu: 'Приседания со штангой', nameEn: 'Barbell back squat', primaryMuscles: ['quads'], secondaryMuscles: ['glutes', 'hamstrings', 'abs'], equipment: ['Штанга', 'Стойка'], instructions: 'Поставь стопы устойчиво, удерживай корпус собранным и приседай в комфортную глубину, сохраняя опору всей стопой.', mistakes: ['Потеря равновесия', 'Колени резко сводятся внутрь', 'Округление спины'], alternatives: ['goblet-squat', 'split-squat'] },
    { id: 'goblet-squat', nameRu: 'Приседания с гантелью у груди', nameEn: 'Goblet squat', primaryMuscles: ['quads'], secondaryMuscles: ['glutes', 'abs'], equipment: ['Гантель', 'Гиря'], instructions: 'Удерживай вес у груди, опускайся между бёдер и поднимайся, сохраняя устойчивое положение стоп.', mistakes: ['Подъём пяток', 'Падение коленей внутрь'], alternatives: ['back-squat', 'split-squat'] },
    { id: 'split-squat', nameRu: 'Болгарские сплит-приседания', nameEn: 'Bulgarian split squat', primaryMuscles: ['quads'], secondaryMuscles: ['glutes', 'hamstrings'], equipment: ['Гантели', 'Скамья'], instructions: 'Поставь одну ногу на опору позади и опускайся вертикально в пределах комфортной амплитуды. Повтори на обе стороны.', mistakes: ['Слишком короткий шаг', 'Потеря равновесия', 'Рывок вверх'], alternatives: ['goblet-squat', 'back-squat'] },
    { id: 'leg-press', nameRu: 'Жим ногами', nameEn: 'Leg press', primaryMuscles: ['quads'], secondaryMuscles: ['glutes', 'hamstrings'], equipment: ['Тренажёр'], instructions: 'Упрись всей стопой в платформу. Опускай её до комфортной глубины без отрыва таза и плавно выжимай.', mistakes: ['Блокировка коленей', 'Слишком глубокое опускание с округлением таза'], alternatives: ['back-squat', 'goblet-squat'] },
    { id: 'leg-extension', nameRu: 'Разгибание ног в тренажёре', nameEn: 'Leg extension', primaryMuscles: ['quads'], secondaryMuscles: [], equipment: ['Тренажёр'], instructions: 'Настрой валик над голеностопом и плавно разгибай ноги, контролируя обратное движение.', mistakes: ['Рывок в верхней точке', 'Слишком тяжёлый вес'], alternatives: ['leg-press', 'goblet-squat'] },
    { id: 'romanian-deadlift', nameRu: 'Румынская тяга', nameEn: 'Romanian deadlift', primaryMuscles: ['hamstrings'], secondaryMuscles: ['glutes', 'back'], equipment: ['Штанга', 'Гантели'], instructions: 'Слегка согни колени и отводи таз назад, опуская вес вдоль ног с ровной спиной. Поднимись, выпрямляя таз.', mistakes: ['Округление спины', 'Присед вместо наклона', 'Отвод веса далеко от ног'], alternatives: ['leg-curl', 'glute-bridge'] },
    { id: 'leg-curl', nameRu: 'Сгибание ног в тренажёре', nameEn: 'Leg curl', primaryMuscles: ['hamstrings'], secondaryMuscles: ['calves'], equipment: ['Тренажёр'], instructions: 'Настрой валик и сгибай ноги плавно, не отрывая таз от опоры.', mistakes: ['Рывки', 'Слишком большой вес'], alternatives: ['romanian-deadlift', 'glute-bridge'] },
    { id: 'hip-thrust', nameRu: 'Ягодичный мост со штангой', nameEn: 'Barbell hip thrust', primaryMuscles: ['glutes'], secondaryMuscles: ['hamstrings', 'quads'], equipment: ['Штанга', 'Скамья'], instructions: 'Опираясь верхом спины на скамью, поднимай таз до прямой линии корпуса и бёдер без переразгибания поясницы.', mistakes: ['Переразгибание поясницы', 'Отталкивание носками'], alternatives: ['glute-bridge', 'romanian-deadlift'] },
    { id: 'glute-bridge', nameRu: 'Ягодичный мост', nameEn: 'Glute bridge', primaryMuscles: ['glutes'], secondaryMuscles: ['hamstrings', 'abs'], equipment: ['Собственный вес'], instructions: 'Лёжа на спине с согнутыми ногами, подними таз усилием ягодиц и плавно опусти.', mistakes: ['Сильный прогиб поясницы', 'Толчок шеей'], alternatives: ['hip-thrust', 'romanian-deadlift'] },
    { id: 'calf-raise', nameRu: 'Подъёмы на носки', nameEn: 'Calf raise', primaryMuscles: ['calves'], secondaryMuscles: [], equipment: ['Собственный вес', 'Гантели'], instructions: 'Поднимайся на носки и опускай пятки медленно, сохраняя равновесие.', mistakes: ['Пружинящие повторы', 'Слишком короткая амплитуда'], alternatives: ['leg-press', 'goblet-squat'] }
  ];

  function normalizeCustom(item, index = 0) {
    if (!item || typeof item !== 'object') return null;
    const validMuscles = list => [...new Set((Array.isArray(list) ? list : [])
      .filter(id => Object.prototype.hasOwnProperty.call(MUSCLES, id)))];
    const nameRu = String(item.nameRu || item.name || '').trim().slice(0, 80);
    if (!nameRu) return null;
    return {
      id: String(item.id || `custom-${index}-${nameRu.toLocaleLowerCase('ru-RU').replace(/[^a-zа-я0-9]+/gi, '-')}`).slice(0, 100),
      nameRu,
      nameEn: String(item.nameEn || '').trim().slice(0, 80),
      primaryMuscles: validMuscles(item.primaryMuscles),
      secondaryMuscles: validMuscles(item.secondaryMuscles),
      equipment: [...new Set((Array.isArray(item.equipment) ? item.equipment : []).map(value => String(value).trim()).filter(Boolean))].slice(0, 12),
      instructions: String(item.instructions || '').trim().slice(0, 1200),
      mistakes: (Array.isArray(item.mistakes) ? item.mistakes : []).map(value => String(value).trim()).filter(Boolean).slice(0, 12),
      alternatives: (Array.isArray(item.alternatives) ? item.alternatives : []).map(value => String(value).trim()).filter(Boolean).slice(0, 12),
      custom: true
    };
  }

  function normalizeCustomList(items) {
    return (Array.isArray(items) ? items : []).map(normalizeCustom).filter(Boolean);
  }

  function all(custom = []) {
    return [...EXERCISES, ...normalizeCustomList(custom)];
  }

  function findByName(name, custom = []) {
    const normalized = String(name || '').trim().toLocaleLowerCase('ru-RU');
    return all(custom).find(item =>
      item.nameRu.toLocaleLowerCase('ru-RU') === normalized ||
      item.nameEn.toLocaleLowerCase('ru-RU') === normalized
    ) || null;
  }

  function findById(id, custom = []) {
    return all(custom).find(item => item.id === id) || null;
  }

  window.FitTrackExerciseLibrary = Object.freeze({
    all,
    findById,
    findByName,
    muscles: MUSCLES,
    normalizeCustom,
    normalizeCustomList
  });
})();
