(() => {
  function answer(question, context) {
    const text = String(question || '').trim().toLocaleLowerCase('ru-RU');
    const selected = context.selectedExercise || null;

    if (/боль|болит|больно/i.test(text)) {
      return 'Если во время движения появилась боль, прекрати этот подход и не продолжай нагрузку через боль. Отдохни; если боль сохраняется или усиливается, обратись к квалифицированному специалисту. Я не ставлю диагнозы.';
    }
    if (/сильн\w*\s+устал|очень\s+устал|выжат|нет\s+сил/i.test(text)) {
      return 'При сильной усталости лучше остановить тренировку и отдохнуть. Не нужно выполнять дополнительную нагрузку ради плана или рекорда. Если такое состояние регулярно повторяется, обсуди его со специалистом.';
    }
    if (/rpe|сложност|запас|повтор\w*\s+в\s+запасе/i.test(text)) {
      return 'RPE — субъективная оценка сложности подхода от 1 до 10. Примерно 5 — умеренно, 7 — тяжело, но контролируемо, 10 — предельное усилие. Оценка необязательна; стремиться к 10 не нужно.';
    }
    if (/(альтернатив|замен|вместо)/i.test(text) && selected) {
      const alternatives = selected.alternatives
        .map(id => context.library.findById(id, context.customExercises))
        .filter(Boolean)
        .map(item => item.nameRu);
      return alternatives.length
        ? `Для «${selected.nameRu}» в справочнике есть альтернативы: ${alternatives.join(', ')}. Выбирай только комфортный вариант с доступным оборудованием.`
        : 'Для этого упражнения пока нет записанных альтернатив. Можно найти похожее движение в библиотеке по мышечной группе или оборудованию.';
    }
    if (selected && /(техник|как\s+делать|выполня|ошибк)/i.test(text)) {
      const mistakes = selected.mistakes.length ? ` Частые ошибки: ${selected.mistakes.join('; ')}.` : '';
      return `${selected.nameRu}: ${selected.instructions}${mistakes}`;
    }
    if (/(отдых|восстанов|перерыв|сон)/i.test(text)) {
      return 'Отдых помогает восстановиться между подходами и тренировками. Подбирай паузу по самочувствию; пропуск или перенос тренировки допустимы. Не нужно компенсировать отдых дополнительной нагрузкой.';
    }
    if (/(статистик|истори|прогресс|результат|тренировк)/i.test(text)) {
      const workouts = context.workouts;
      const completed = workouts.reduce((sum, workout) => sum + workout.exercises.reduce((count, exercise) =>
        count + exercise.sets.filter(set => set.completed).length, 0), 0);
      const rpe = workouts.flatMap(workout => workout.exercises.flatMap(exercise =>
        exercise.sets.filter(set => set.completed && set.rpe).map(set => set.rpe)));
      const average = rpe.length ? (rpe.reduce((sum, value) => sum + value, 0) / rpe.length).toFixed(1) : 'не отмечен';
      return `В дневнике ${workouts.length} тренировок и ${completed} выполненных подходов. Средний указанный RPE: ${average}. Это описательная сводка, не оценка качества и не требование улучшать каждый результат.`;
    }
    if (/(запис|организ|замет|шаблон)/i.test(text)) {
      return 'Для удобства используй шаблоны для повторяющихся тренировок, заметки к упражнению — для техники, а заметки к тренировке — для контекста и самочувствия. Записывай только те поля, которые полезны тебе.';
    }
    if (selected) {
      return `${selected.nameRu} задействует: ${selected.primaryMuscles.map(id => context.library.muscles[id]).filter(Boolean).join(', ') || 'группы не указаны'}. Оборудование: ${selected.equipment.join(', ') || 'не указано'}. Могу также объяснить технику или найти альтернативы.`;
    }
    return 'Я могу объяснить технику упражнения, RPE и отдых, кратко описать историю записей или подсказать альтернативу. Напиши вопрос или выбери упражнение. Это локальный помощник на правилах, не полноценная языковая модель.';
  }

  window.FitTrackAssistant = Object.freeze({ answer });
})();
