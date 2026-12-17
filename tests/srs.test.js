'use strict';

const assert = require('node:assert/strict');
const SRS = require('../src/srs.js');

let passed = 0;

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

test('formatLocalDate formata data local corretamente sem deslocamento UTC', () => {
  const d = new Date(2026, 11, 17, 23, 55, 0); // 17/12/2026 23:55 local
  assert.equal(SRS.formatLocalDate(d), '2026-12-17');
});

test('addDays lida corretamente com virada de mês e ano', () => {
  assert.equal(SRS.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(SRS.addDays('2024-02-28', 1), '2024-02-29'); // ano bissexto
  assert.equal(SRS.addDays('2026-02-28', 1), '2026-03-01');
});

test('diffDays calcula atraso e adiantamento em dias inteiros', () => {
  assert.equal(SRS.diffDays('2026-12-15', '2026-12-17'), 2);
  assert.equal(SRS.diffDays('2026-12-17', '2026-12-17'), 0);
  assert.equal(SRS.diffDays('2026-12-20', '2026-12-17'), -3);
});

test('isDue identifica questões vencidas e futuras', () => {
  assert.equal(SRS.isDue('2026-12-16', '2026-12-17'), true);
  assert.equal(SRS.isDue('2026-12-17', '2026-12-17'), true);
  assert.equal(SRS.isDue('2026-12-18', '2026-12-17'), false);
});

test('createInitialState agenda para +1 dia com valores padrão SM-2', () => {
  const init = SRS.createInitialState('2026-12-17');
  assert.deepEqual(init, {
    intervalDays: 1,
    repetitions: 0,
    easeFactor: 2.5,
    nextReview: '2026-12-18'
  });
});

test('SM-2: progressão Bom (4) na 1ª, 2ª e 3ª repetição', () => {
  const s0 = SRS.createInitialState('2026-12-17');

  // 1ª repetição bem-sucedida -> 1 dia
  const s1 = SRS.calculateNextReview(s0, 4, '2026-12-18');
  assert.equal(s1.repetitions, 1);
  assert.equal(s1.intervalDays, 1);
  assert.equal(s1.nextReview, '2026-12-19');
  assert.equal(s1.easeFactor, 2.5);

  // 2ª repetição bem-sucedida -> 6 dias
  const s2 = SRS.calculateNextReview(s1, 4, '2026-12-19');
  assert.equal(s2.repetitions, 2);
  assert.equal(s2.intervalDays, 6);
  assert.equal(s2.nextReview, '2026-12-25');

  // 3ª repetição bem-sucedida -> Math.round(6 * 2.5) = 15 dias
  const s3 = SRS.calculateNextReview(s2, 4, '2026-12-25');
  assert.equal(s3.repetitions, 3);
  assert.equal(s3.intervalDays, 15);
  assert.equal(s3.nextReview, '2027-01-09');
});

test('SM-2: multiplicadores Difícil (3) e Fácil (5) a partir da 3ª repetição', () => {
  const base = { intervalDays: 6, repetitions: 2, easeFactor: 2.5 };

  const hard = SRS.calculateNextReview(base, 3, '2026-12-17');
  const good = SRS.calculateNextReview(base, 4, '2026-12-17');
  const easy = SRS.calculateNextReview(base, 5, '2026-12-17');

  assert.ok(hard.intervalDays < good.intervalDays, 'Difícil deve gerar intervalo menor que Bom');
  assert.ok(easy.intervalDays > good.intervalDays, 'Fácil deve gerar intervalo maior que Bom');
  assert.ok(hard.easeFactor < base.easeFactor, 'Difícil deve reduzir easeFactor');
  assert.ok(easy.easeFactor > base.easeFactor, 'Fácil deve aumentar easeFactor');
});

test('SM-2: Errei (0) reseta repetitions para 0, intervalDays para 1 e respeita piso de easeFactor (1.3)', () => {
  const state = { intervalDays: 15, repetitions: 4, easeFactor: 1.4 };
  const afterFail = SRS.calculateNextReview(state, 0, '2026-12-17');

  assert.equal(afterFail.repetitions, 0);
  assert.equal(afterFail.intervalDays, 1);
  assert.equal(afterFail.easeFactor, 1.3);
  assert.equal(afterFail.nextReview, '2026-12-18');
});

test('SM-2: rejeita qualidade inválida', () => {
  assert.throws(() => SRS.calculateNextReview({}, 2, '2026-12-17'), /Qualidade SM-2 inválida/);
});

test('previewIntervals retorna prévia para 0, 3, 4 e 5', () => {
  const previews = SRS.previewIntervals({ intervalDays: 6, repetitions: 2, easeFactor: 2.5 }, '2026-12-17');
  assert.equal(previews[0], 1);
  assert.ok(previews[3] < previews[4]);
  assert.ok(previews[4] < previews[5]);
});

if (!process.exitCode) {
  console.log(`\nTodos os ${passed} testes passaram com sucesso!`);
}
