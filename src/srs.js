/**
 * src/srs.js
 * Motor puro de Revisão Espaçada (algoritmo SM-2).
 * Sem dependência de DOM ou APIs chrome.*.
 * Compatível com Content Scripts (window.TecSRS.SRS), ES Modules (globalThis.TecSRS.SRS) e Node.js (module.exports).
 */
(function (root) {
  'use strict';

  const MIN_EASE_FACTOR = 1.3;
  const DEFAULT_EASE_FACTOR = 2.5;

  /**
   * Formata um objeto Date para 'YYYY-MM-DD' no fuso horário LOCAL.
   * @param {Date} [date=new Date()]
   * @returns {string}
   */
  function formatLocalDate(date) {
    const d = date instanceof Date ? date : new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  /**
   * Converte uma string 'YYYY-MM-DD' em um objeto Date no início do dia local (00:00:00).
   * @param {string} dateStr
   * @returns {Date}
   */
  function parseLocalDate(dateStr) {
    if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      throw new Error(`Data inválida (esperado YYYY-MM-DD): ${dateStr}`);
    }
    const [year, month, day] = dateStr.split('-').map(Number);
    return new Date(year, month - 1, day, 0, 0, 0, 0);
  }

  /**
   * Soma N dias a uma data (Date ou 'YYYY-MM-DD') e retorna 'YYYY-MM-DD' local.
   * @param {Date|string} baseDate
   * @param {number} days
   * @returns {string}
   */
  function addDays(baseDate, days) {
    const d = typeof baseDate === 'string'
      ? parseLocalDate(baseDate)
      : new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate());
    d.setDate(d.getDate() + Math.round(days));
    return formatLocalDate(d);
  }

  /**
   * Calcula a diferença em dias inteiros entre duas datas locais (dateB - dateA).
   * @param {string|Date} dateA
   * @param {string|Date} dateB
   * @returns {number}
   */
  function diffDays(dateA, dateB) {
    const a = typeof dateA === 'string' ? parseLocalDate(dateA) : parseLocalDate(formatLocalDate(dateA));
    const b = typeof dateB === 'string' ? parseLocalDate(dateB) : parseLocalDate(formatLocalDate(dateB));
    const MS_PER_DAY = 24 * 60 * 60 * 1000;
    return Math.round((b.getTime() - a.getTime()) / MS_PER_DAY);
  }

  /**
   * Verifica se uma questão está vencida (nextReview <= today).
   * @param {string} nextReview 'YYYY-MM-DD'
   * @param {string|Date} [today=new Date()]
   * @returns {boolean}
   */
  function isDue(nextReview, today) {
    if (!nextReview) return false;
    const todayStr = typeof today === 'string' ? today : formatLocalDate(today || new Date());
    return nextReview <= todayStr;
  }

  /**
   * Cria o estado inicial de uma questão recém-adicionada à fila de revisão.
   * Por padrão, agenda a primeira revisão para amanhã (+1 dia).
   * @param {Date|string} [now=new Date()]
   * @returns {{ intervalDays: number, repetitions: number, easeFactor: number, nextReview: string }}
   */
  function createInitialState(now) {
    const base = now || new Date();
    return {
      intervalDays: 1,
      repetitions: 0,
      easeFactor: DEFAULT_EASE_FACTOR,
      nextReview: addDays(base, 1)
    };
  }

  /**
   * Calcula o próximo estado SM-2 dado o estado atual e a qualidade da resposta.
   *
   * Qualidades aceitas:
   * - 0 (Errei): reseta repetitions = 0, intervalDays = 1, reduz easeFactor (mín. 1.3)
   * - 3 (Difícil), 4 (Bom), 5 (Fácil):
   *   - 1ª repetição bem-sucedida: 1 dia
   *   - 2ª repetição bem-sucedida: 6 dias
   *   - 3ª em diante: Math.round(intervalDays * easeFactor * multiplier)
   *     onde multiplier = 0.8 (Difícil), 1.0 (Bom), 1.3 (Fácil)
   *
   * @param {{ intervalDays?: number, repetitions?: number, easeFactor?: number }} state
   * @param {0|3|4|5} quality
   * @param {Date|string} [today=new Date()]
   * @returns {{ intervalDays: number, repetitions: number, easeFactor: number, nextReview: string }}
   */
  function calculateNextReview(state, quality, today) {
    const validQualities = [0, 3, 4, 5];
    if (!validQualities.includes(quality)) {
      throw new Error(`Qualidade SM-2 inválida: ${quality}. Use 0, 3, 4 ou 5.`);
    }

    const prevInterval = typeof state?.intervalDays === 'number' && state.intervalDays > 0
      ? state.intervalDays
      : 1;
    const prevRepetitions = typeof state?.repetitions === 'number' && state.repetitions >= 0
      ? state.repetitions
      : 0;
    const prevEase = typeof state?.easeFactor === 'number' && state.easeFactor >= MIN_EASE_FACTOR
      ? state.easeFactor
      : DEFAULT_EASE_FACTOR;

    // Fórmula padrão do fator de facilidade (EF) do SM-2
    let newEase = prevEase + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
    if (newEase < MIN_EASE_FACTOR) {
      newEase = MIN_EASE_FACTOR;
    }
    newEase = Math.round(newEase * 100) / 100;

    let newRepetitions;
    let newInterval;

    if (quality === 0) {
      newRepetitions = 0;
      newInterval = 1;
    } else {
      newRepetitions = prevRepetitions + 1;
      if (newRepetitions === 1) {
        newInterval = 1;
      } else if (newRepetitions === 2) {
        newInterval = 6;
      } else {
        const multiplier = quality === 3 ? 0.8 : quality === 5 ? 1.3 : 1.0;
        newInterval = Math.max(1, Math.round(prevInterval * newEase * multiplier));
      }
    }

    const baseDate = today || new Date();
    const nextReview = addDays(baseDate, newInterval);

    return {
      intervalDays: newInterval,
      repetitions: newRepetitions,
      easeFactor: newEase,
      nextReview
    };
  }

  /**
   * Retorna uma prévia dos intervalos (em dias) para os 4 botões de avaliação.
   * @param {{ intervalDays?: number, repetitions?: number, easeFactor?: number }} state
   * @param {Date|string} [today=new Date()]
   * @returns {{ 0: number, 3: number, 4: number, 5: number }}
   */
  function previewIntervals(state, today) {
    return {
      0: calculateNextReview(state, 0, today).intervalDays,
      3: calculateNextReview(state, 3, today).intervalDays,
      4: calculateNextReview(state, 4, today).intervalDays,
      5: calculateNextReview(state, 5, today).intervalDays
    };
  }

  /**
   * Formata o intervalo em dias para exibição curta nos botões (ex: "1d", "6d", "1m").
   * @param {number} days
   * @returns {string}
   */
  function formatIntervalLabel(days) {
    if (days <= 1) return '1 dia';
    if (days < 30) return `${days} dias`;
    const months = Math.round((days / 30) * 10) / 10;
    if (months < 12) return `${months}m`;
    const years = Math.round((days / 365) * 10) / 10;
    return `${years}a`;
  }

  const SRS = {
    MIN_EASE_FACTOR,
    DEFAULT_EASE_FACTOR,
    formatLocalDate,
    parseLocalDate,
    addDays,
    diffDays,
    isDue,
    createInitialState,
    calculateNextReview,
    previewIntervals,
    formatIntervalLabel
  };

  root.TecSRS = root.TecSRS || {};
  root.TecSRS.SRS = SRS;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = SRS;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
