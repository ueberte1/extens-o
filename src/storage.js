/**
 * src/storage.js
 * Wrapper sobre (globalThis.browser ?? globalThis.chrome).storage.local + validaÃ§Ã£o e Export/Import JSON.
 * Depende de globalThis.TecSRS.SRS (carregado antes).
 */
(function (root) {
  'use strict';

  const DEFAULT_GAMIFICATION = {
    points: 0,
    streak: 0,
    bestStreak: 0,
    lives: 5,
    maxLives: 5,
    restUntil: null,
    soundEnabled: true
  };

  const DEFAULT_DATA = {
    settings: {
      autoAddOnError: false
    },
    questions: {},
    stats: {},
    gamification: { ...DEFAULT_GAMIFICATION }
  };

  function getSRS() {
    return root.TecSRS && root.TecSRS.SRS;
  }

  /**
   * LÃª todos os dados persistidos garantindo a estrutura padrÃ£o.
   */
  async function getAll() {
    const raw = await (globalThis.browser ?? globalThis.chrome).storage.local.get(['settings', 'questions', 'stats', 'gamification']);
    return {
      settings: {
        ...DEFAULT_DATA.settings,
        ...(raw.settings || {})
      },
      questions: raw.questions && typeof raw.questions === 'object' ? raw.questions : {},
      stats: raw.stats && typeof raw.stats === 'object' ? raw.stats : {},
      gamification: {
        ...DEFAULT_GAMIFICATION,
        ...(raw.gamification || {})
      }
    };
  }

  /**
   * Atualiza configuraÃ§Ãµes parciais.
   */
  async function updateSettings(partial) {
    const data = await getAll();
    const nextSettings = { ...data.settings, ...partial };
    await (globalThis.browser ?? globalThis.chrome).storage.local.set({ settings: nextSettings });
    return nextSettings;
  }

  /**
   * Registra um acerto ou erro nas estatÃ­sticas do dia e da disciplina.
   * @param {string} disciplina
   * @param {'acerto'|'erro'} resultado
   * @param {string} [dateStr] YYYY-MM-DD local
   */
  async function recordStat(disciplina, resultado, dateStr) {
    const SRS = getSRS();
    const today = dateStr || (SRS ? SRS.formatLocalDate(new Date()) : new Date().toISOString().slice(0, 10));
    const discName = (disciplina || 'Sem Disciplina').trim() || 'Sem Disciplina';

    const data = await getAll();
    const stats = { ...data.stats };

    if (!stats[today]) {
      stats[today] = { acertos: 0, erros: 0, byDisciplina: {} };
    }
    const dayEntry = {
      acertos: stats[today].acertos || 0,
      erros: stats[today].erros || 0,
      byDisciplina: { ...(stats[today].byDisciplina || {}) }
    };

    if (!dayEntry.byDisciplina[discName]) {
      dayEntry.byDisciplina[discName] = { acertos: 0, erros: 0 };
    } else {
      dayEntry.byDisciplina[discName] = { ...dayEntry.byDisciplina[discName] };
    }

    if (resultado === 'acerto') {
      dayEntry.acertos += 1;
      dayEntry.byDisciplina[discName].acertos += 1;
    } else if (resultado === 'erro') {
      dayEntry.erros += 1;
      dayEntry.byDisciplina[discName].erros += 1;
    }

    stats[today] = dayEntry;
    await (globalThis.browser ?? globalThis.chrome).storage.local.set({ stats });
    return stats[today];
  }

  /**
   * Retorna uma questÃ£o da fila de revisÃ£o pelo ID (ou null).
   */
  async function getQuestion(id) {
    const data = await getAll();
    return data.questions[String(id)] || null;
  }

  /**
   * Adiciona ou atualiza uma questÃ£o na fila de revisÃ£o espaÃ§ada.
   * Se a questÃ£o jÃ¡ existir, preserva o histÃ³rico SM-2 a menos que resetSRS = true.
   */
  async function upsertQuestion(questionInput, options = {}) {
    const SRS = getSRS();
    const data = await getAll();
    const id = String(questionInput.id);
    const existing = data.questions[id];
    const now = new Date();

    const baseSRS = existing && !options.resetSRS
      ? {
          nextReview: existing.nextReview,
          intervalDays: existing.intervalDays,
          repetitions: existing.repetitions,
          easeFactor: existing.easeFactor
        }
      : SRS.createInitialState(now);

    const record = {
      id,
      url: questionInput.url || (existing && existing.url) || `https://www.tecconcursos.com.br/questoes/${id}`,
      disciplina: questionInput.disciplina || (existing && existing.disciplina) || 'Sem Disciplina',
      assunto: questionInput.assunto || (existing && existing.assunto) || 'Geral',
      motivoErro: typeof questionInput.motivoErro === 'string'
        ? questionInput.motivoErro.trim()
        : (existing ? existing.motivoErro : ''),
      createdAt: (existing && existing.createdAt) || now.toISOString(),
      ...baseSRS
    };

    const questions = { ...data.questions, [id]: record };
    await (globalThis.browser ?? globalThis.chrome).storage.local.set({ questions });
    return record;
  }

  /**
   * Aplica uma avaliaÃ§Ã£o SM-2 (0, 3, 4 ou 5) a uma questÃ£o existente na fila.
   */
  async function reviewQuestion(id, quality) {
    const SRS = getSRS();
    const data = await getAll();
    const key = String(id);
    const existing = data.questions[key];
    if (!existing) {
      throw new Error(`QuestÃ£o ${key} nÃ£o encontrada na fila de revisÃ£o.`);
    }

    const next = SRS.calculateNextReview(existing, quality, new Date());
    const updated = {
      ...existing,
      ...next
    };

    const questions = { ...data.questions, [key]: updated };
    await (globalThis.browser ?? globalThis.chrome).storage.local.set({ questions });
    return updated;
  }

  /**
   * Atualiza apenas o motivoErro de uma questÃ£o existente.
   */
  async function updateMotivoErro(id, motivoErro) {
    const data = await getAll();
    const key = String(id);
    if (!data.questions[key]) return null;
    const updated = { ...data.questions[key], motivoErro: String(motivoErro || '').trim() };
    const questions = { ...data.questions, [key]: updated };
    await (globalThis.browser ?? globalThis.chrome).storage.local.set({ questions });
    return updated;
  }

  /**
   * Remove uma questÃ£o da fila de revisÃ£o.
   */
  async function removeQuestion(id) {
    const data = await getAll();
    const key = String(id);
    if (!data.questions[key]) return false;
    const questions = { ...data.questions };
    delete questions[key];
    await (globalThis.browser ?? globalThis.chrome).storage.local.set({ questions });
    return true;
  }

  /**
   * Conta quantas questÃµes estÃ£o vencidas hoje (nextReview <= hoje).
   */
  async function countDueQuestions(today) {
    const SRS = getSRS();
    const data = await getAll();
    const todayStr = today || SRS.formatLocalDate(new Date());
    return Object.values(data.questions).filter((q) => SRS.isDue(q.nextReview, todayStr)).length;
  }

  /**
   * Valida o schema de um JSON importado.
   * @returns {{ valid: boolean, error?: string, normalized?: object }}
   */
  function validateBackupSchema(parsed) {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { valid: false, error: 'O arquivo JSON deve conter um objeto raiz.' };
    }

    // settings
    const settings = { autoAddOnError: false };
    if (parsed.settings !== undefined) {
      if (typeof parsed.settings !== 'object' || parsed.settings === null || Array.isArray(parsed.settings)) {
        return { valid: false, error: 'Campo "settings" invÃ¡lido.' };
      }
      settings.autoAddOnError = Boolean(parsed.settings.autoAddOnError);
    }

    // questions
    if (parsed.questions !== undefined && (typeof parsed.questions !== 'object' || parsed.questions === null || Array.isArray(parsed.questions))) {
      return { valid: false, error: 'Campo "questions" deve ser um objeto mapeado por ID.' };
    }

    const normalizedQuestions = {};
    const rawQuestions = parsed.questions || {};
    for (const [key, q] of Object.entries(rawQuestions)) {
      if (!q || typeof q !== 'object') {
        return { valid: false, error: `QuestÃ£o "${key}" invÃ¡lida.` };
      }
      if (!q.id || !q.nextReview || !/^\d{4}-\d{2}-\d{2}$/.test(q.nextReview)) {
        return { valid: false, error: `QuestÃ£o "${key}" sem "id" ou "nextReview" vÃ¡lido (YYYY-MM-DD).` };
      }
      normalizedQuestions[String(q.id)] = {
        id: String(q.id),
        url: typeof q.url === 'string' ? q.url : `https://www.tecconcursos.com.br/questoes/${q.id}`,
        disciplina: typeof q.disciplina === 'string' ? q.disciplina : 'Sem Disciplina',
        assunto: typeof q.assunto === 'string' ? q.assunto : 'Geral',
        motivoErro: typeof q.motivoErro === 'string' ? q.motivoErro : '',
        createdAt: typeof q.createdAt === 'string' ? q.createdAt : new Date().toISOString(),
        nextReview: q.nextReview,
        intervalDays: typeof q.intervalDays === 'number' && q.intervalDays > 0 ? q.intervalDays : 1,
        repetitions: typeof q.repetitions === 'number' && q.repetitions >= 0 ? q.repetitions : 0,
        easeFactor: typeof q.easeFactor === 'number' && q.easeFactor >= 1.3 ? q.easeFactor : 2.5
      };
    }

    // stats
    if (parsed.stats !== undefined && (typeof parsed.stats !== 'object' || parsed.stats === null || Array.isArray(parsed.stats))) {
      return { valid: false, error: 'Campo "stats" deve ser um objeto mapeado por data (YYYY-MM-DD).' };
    }

    const normalizedStats = {};
    const rawStats = parsed.stats || {};
    for (const [dateKey, entry] of Object.entries(rawStats)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !entry || typeof entry !== 'object') {
        return { valid: false, error: `Entrada de estatÃ­stica invÃ¡lida para a data "${dateKey}".` };
      }
      const byDisciplina = {};
      if (entry.byDisciplina && typeof entry.byDisciplina === 'object') {
        for (const [disc, counts] of Object.entries(entry.byDisciplina)) {
          byDisciplina[disc] = {
            acertos: Number(counts?.acertos) || 0,
            erros: Number(counts?.erros) || 0
          };
        }
      }
      normalizedStats[dateKey] = {
        acertos: Number(entry.acertos) || 0,
        erros: Number(entry.erros) || 0,
        byDisciplina
      };
    }

    return {
      valid: true,
      normalized: {
        settings,
        questions: normalizedQuestions,
        stats: normalizedStats
      }
    };
  }

  /**
   * Exporta todos os dados como string JSON formatada.
   */
  async function exportJSON() {
    const data = await getAll();
    return JSON.stringify(data, null, 2);
  }

  /**
   * Importa um JSON validado substituindo os dados atuais.
   */
  async function importJSON(jsonText) {
    let parsed;
    try {
      parsed = JSON.parse(jsonText);
    } catch (err) {
      throw new Error('JSON malformado: ' + err.message);
    }

    const check = validateBackupSchema(parsed);
    if (!check.valid) {
      throw new Error(check.error);
    }

    await (globalThis.browser ?? globalThis.chrome).storage.local.set(check.normalized);
    return check.normalized;
  }

  /**
   * Limpa todos os dados da extensÃ£o restaurando o padrÃ£o.
   */
  async function clearAll() {
    await (globalThis.browser ?? globalThis.chrome).storage.local.set({
      settings: { ...DEFAULT_DATA.settings },
      questions: {},
      stats: {},
      gamification: { ...DEFAULT_GAMIFICATION }
    });
  }

  /**
   * Verifica se o tempo de descanso de 5 minutos terminou e restaura as 5 vidas.
   */
  async function checkAndRestoreRest() {
    const data = await getAll();
    const g = { ...data.gamification };
    if (g.restUntil && Date.now() >= g.restUntil) {
      g.lives = g.maxLives || 5;
      g.restUntil = null;
      await (globalThis.browser ?? globalThis.chrome).storage.local.set({ gamification: g });
      return { restored: true, gamification: g };
    }
    return { restored: false, gamification: g };
  }

  /**
   * Atualiza pontos, streak, vidas e descanso de 5 min conforme o resultado.
   * @param {'acerto'|'erro'} resultado
   */
  async function applyGamificationResult(resultado) {
    const { gamification: current } = await checkAndRestoreRest();
    const g = { ...current };
    let pointsEarned = 0;
    let enteredRest = false;

    if (resultado === 'acerto') {
      g.streak = (g.streak || 0) + 1;
      if (g.streak > (g.bestStreak || 0)) {
        g.bestStreak = g.streak;
      }
      // 10 pontos base + bÃ´nus crescente de streak (atÃ© +50 por questÃ£o)
      pointsEarned = 10 + Math.min(g.streak - 1, 10) * 5;
      g.points = (g.points || 0) + pointsEarned;
    } else if (resultado === 'erro') {
      g.streak = 0;
      if (!g.restUntil) {
        g.lives = Math.max(0, (typeof g.lives === 'number' ? g.lives : 5) - 1);
        if (g.lives === 0) {
          g.restUntil = Date.now() + 5 * 60 * 1000; // 5 minutos de descanso
          enteredRest = true;
        }
      }
    }

    await (globalThis.browser ?? globalThis.chrome).storage.local.set({ gamification: g });
    return { gamification: g, pointsEarned, enteredRest };
  }

  /**
   * Alterna som ligado/desligado.
   */
  async function toggleSound() {
    const data = await getAll();
    const g = { ...data.gamification, soundEnabled: !data.gamification.soundEnabled };
    await (globalThis.browser ?? globalThis.chrome).storage.local.set({ gamification: g });
    return g;
  }

  root.TecSRS = root.TecSRS || {};
  root.TecSRS.Storage = {
    DEFAULT_DATA,
    DEFAULT_GAMIFICATION,
    getAll,
    updateSettings,
    recordStat,
    getQuestion,
    upsertQuestion,
    reviewQuestion,
    updateMotivoErro,
    removeQuestion,
    countDueQuestions,
    validateBackupSchema,
    exportJSON,
    importJSON,
    clearAll,
    checkAndRestoreRest,
    applyGamificationResult,
    toggleSound
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
