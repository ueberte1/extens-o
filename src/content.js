/**
 * src/content.js
 * Monitora passivamente a resolução de questões no TEC Concursos (SPA),
 * aplica deduplicação, registra estatísticas e gamificação:
 *  - HUD flutuante (sobreposição) no canto da tela com 5 vidas (corações), streak, pontos, acertos/erros
 *  - Contador de 5 minutos de descanso ao zerar as 5 vidas
 *  - Sons dopaminérgicos ao acertar e som negativo ao errar (Web Audio API)
 *  - Widgets contextuais de erro / revisão vencida
 * Tudo isolado em Shadow DOM com paleta do TEC Concursos e bordas arredondadas.
 */
(function () {
  'use strict';

  const { Selectors, SRS, Storage } = window.TecSRS || {};
  if (!Selectors || !SRS || !Storage) {
    console.error('[TEC-SRS] Dependências não carregadas corretamente.');
    return;
  }

  const HOST_ID = 'tec-srs-shadow-host';
  const DEBOUNCE_MS = 350;
  const URL_POLL_MS = 1000;

  let currentUrl = window.location.href;
  let lastHandledKey = null;
  let debounceTimer = null;
  let shadowRoot = null;
  let hideTimer = null;
  let restInterval = null;
  let audioCtx = null;

  function log(...args) {
    if (Selectors.DEBUG) {
      console.log('[TEC-SRS][content]', ...args);
    }
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // =========================================================================
  // Engine de Sons (Web Audio API — zero arquivos externos)
  // =========================================================================
  function getAudioContext() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    if (!audioCtx) {
      audioCtx = new AudioContextClass();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(ctx, freq, startTime, duration, type = 'sine', peakGain = 0.16) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(peakGain, startTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  /**
   * Som gratificante e dopaminérgico ao acertar.
   * O pitch sobe levemente com o streak; a cada 5 acertos seguidos toca um acorde brilhante extra!
   */
  function playCorrectSound(streak = 1) {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const pitchBoost = Math.pow(1.03, Math.min(streak - 1, 10));

    // Arpejo cristalino ascendente (C5 -> E5 -> G5 -> C6)
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const f = freq * pitchBoost;
      const t = now + i * 0.055;
      playTone(ctx, f, t, 0.22, 'triangle', 0.15);
      playTone(ctx, f * 2, t, 0.14, 'sine', 0.05); // harmônico brilhante
    });

    // Bônus de combo a cada 5 acertos seguidos
    if (streak > 0 && streak % 5 === 0) {
      const tBonus = now + 0.24;
      playTone(ctx, 1318.5 * pitchBoost, tBonus, 0.35, 'sine', 0.12);
      playTone(ctx, 1567.98 * pitchBoost, tBonus + 0.04, 0.4, 'triangle', 0.12);
    }
  }

  /**
   * Som ruim / negativo ao errar (descendente curto e seco).
   */
  function playErrorSound() {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(115, now + 0.28);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.32);

    // Segundo tom dissonante curto
    playTone(ctx, 145, now + 0.08, 0.22, 'square', 0.06);
  }

  /**
   * Som ao zerar as 5 vidas (início do descanso de 5 minutos).
   */
  function playRestStartSound() {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [330, 293.66, 261.63, 196];
    notes.forEach((f, i) => {
      playTone(ctx, f, now + i * 0.12, 0.24, 'sawtooth', 0.09);
    });
  }

  /**
   * Som suave quando os 5 minutos de descanso terminam e as vidas são restauradas.
   */
  function playRestEndSound() {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((f, i) => {
      playTone(ctx, f, now + i * 0.09, 0.3, 'sine', 0.14);
    });
  }

  // =========================================================================
  // Shadow DOM & Estilos (Paleta TEC Concursos + formato arredondado)
  // =========================================================================
  const SHADOW_STYLES = `
    <style>
      :host {
        all: initial;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      * {
        box-sizing: border-box;
      }
      .stack {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 10px;
      }

      /* Sobreposição fixa (HUD) */
      .hud-pill {
        display: inline-flex;
        align-items: center;
        gap: 10px;
        background: rgba(255, 255, 255, 0.96);
        color: #1e293b;
        border: 1px solid #d5e2f0;
        border-radius: 999px;
        padding: 7px 14px;
        box-shadow: 0 8px 24px rgba(14, 79, 138, 0.16);
        backdrop-filter: blur(8px);
        font-size: 12px;
        font-weight: 600;
        user-select: none;
        transition: transform 0.15s ease, box-shadow 0.15s ease;
      }
      .hud-pill:hover {
        transform: translateY(-1px);
        box-shadow: 0 10px 28px rgba(14, 79, 138, 0.22);
      }
      .hud-sep {
        width: 1px;
        height: 14px;
        background: #dce6f2;
      }
      .hearts {
        display: inline-flex;
        align-items: center;
        gap: 2px;
        font-size: 14px;
        line-height: 1;
      }
      .heart-full { color: #e11d48; }
      .heart-empty { color: #cbd5e1; }
      .hud-streak {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        color: #ea580c;
        font-weight: 800;
      }
      .hud-pts {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        color: #1668b2;
        font-weight: 800;
      }
      .hud-stat {
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }
      .hud-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        display: inline-block;
      }
      .hud-dot-ok { background: #1e9e54; }
      .hud-dot-err { background: #d93848; }
      .hud-ok { color: #15803d; }
      .hud-err { color: #be123c; }
      .hud-rate {
        background: #eaf3fc;
        color: #0e4f8a;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 700;
      }
      .hud-rest {
        background: #fdecef;
        color: #be123c;
        border: 1px solid #f8b4be;
        padding: 2px 9px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 800;
        font-variant-numeric: tabular-nums;
      }
      .sound-btn {
        background: #f1f5f9;
        border: none;
        border-radius: 999px;
        width: 24px;
        height: 24px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        font-size: 12px;
        padding: 0;
        transition: background 0.15s;
      }
      .sound-btn:hover {
        background: #e2e8f0;
      }

      /* Toast flutuante de +pontos */
      .pts-toast {
        background: linear-gradient(135deg, #1e9e54, #16a34a);
        color: #ffffff;
        padding: 5px 12px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 800;
        box-shadow: 0 6px 18px rgba(30, 158, 84, 0.35);
        animation: popUp 0.25s ease-out;
      }
      @keyframes popUp {
        from { opacity: 0; transform: translateY(8px) scale(0.9); }
        to { opacity: 1; transform: translateY(0) scale(1); }
      }

      /* Card contextual (erro / revisão vencida / descanso) */
      .card {
        width: 332px;
        max-width: calc(100vw - 32px);
        background: #ffffff;
        color: #1e293b;
        border: 1px solid #d5e2f0;
        border-radius: 20px;
        box-shadow: 0 14px 36px rgba(14, 79, 138, 0.18);
        padding: 16px 18px;
        font-size: 13px;
        line-height: 1.45;
        animation: slideIn 0.22s ease-out;
      }
      .card-rest {
        border-color: #f8b4be;
        background: linear-gradient(180deg, #fff5f7 0%, #ffffff 100%);
      }
      @keyframes slideIn {
        from { opacity: 0; transform: translateY(10px) scale(0.98); }
        to { opacity: 1; transform: translateY(0) scale(1); }
      }
      .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 6px;
      }
      .title {
        font-weight: 700;
        font-size: 13px;
        color: #0f172a;
        display: flex;
        align-items: center;
        gap: 7px;
      }
      .close-btn {
        background: #f1f5f9;
        border: none;
        color: #64748b;
        cursor: pointer;
        font-size: 15px;
        line-height: 1;
        width: 24px;
        height: 24px;
        border-radius: 999px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .close-btn:hover {
        background: #e2e8f0;
        color: #0f172a;
      }
      .meta {
        font-size: 11.5px;
        color: #64748b;
        margin-bottom: 11px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .rest-timer-big {
        font-size: 26px;
        font-weight: 800;
        color: #be123c;
        text-align: center;
        margin: 6px 0 4px 0;
        font-variant-numeric: tabular-nums;
      }
      .rest-desc {
        font-size: 12px;
        color: #64748b;
        text-align: center;
        margin: 0;
      }
      .input {
        width: 100%;
        background: #f4f7fb;
        border: 1px solid #d5e2f0;
        border-radius: 14px;
        color: #1e293b;
        padding: 9px 12px;
        font-size: 12px;
        margin-bottom: 10px;
        outline: none;
        font-family: inherit;
      }
      .input:focus {
        border-color: #1668b2;
        background: #ffffff;
      }
      .actions {
        display: flex;
        gap: 7px;
        flex-wrap: wrap;
      }
      .btn {
        flex: 1;
        border: none;
        border-radius: 999px;
        padding: 8px 12px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        transition: opacity 0.15s, transform 0.1s;
        font-family: inherit;
      }
      .btn:hover { opacity: 0.92; }
      .btn:active { transform: scale(0.98); }
      .btn-primary { background: #1668b2; color: #ffffff; }
      .btn-hard { background: #fef3c7; color: #b45309; border: 1px solid #fde68a; }
      .btn-good { background: #dcfce7; color: #15803d; border: 1px solid #bbf7d0; }
      .btn-easy { background: #e0f2fe; color: #0369a1; border: 1px solid #bae6fd; }
      .status-msg {
        font-size: 12px;
        font-weight: 600;
        color: #15803d;
        margin-top: 8px;
        text-align: center;
      }
    </style>
  `;

  function ensureShadowRoot() {
    let host = document.getElementById(HOST_ID);
    if (!host) {
      host = document.createElement('div');
      host.id = HOST_ID;
      host.style.all = 'initial';
      host.style.position = 'fixed';
      host.style.bottom = '18px';
      host.style.right = '18px';
      host.style.zIndex = '2147483647';
      host.style.fontFamily = 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
      document.documentElement.appendChild(host);
      shadowRoot = host.attachShadow({ mode: 'open' });
      shadowRoot.innerHTML = `
        ${SHADOW_STYLES}
        <div class="stack">
          <div id="toast-slot"></div>
          <div id="widget-slot"></div>
          <div id="hud-slot"></div>
        </div>
      `;
    } else if (!shadowRoot) {
      shadowRoot = host.shadowRoot;
    }
    return shadowRoot;
  }

  function formatCountdown(msRemaining) {
    const totalSec = Math.max(0, Math.ceil(msRemaining / 1000));
    const min = String(Math.floor(totalSec / 60)).padStart(2, '0');
    const sec = String(totalSec % 60).padStart(2, '0');
    return `${min}:${sec}`;
  }

  function showPointsToast(pointsEarned, streak) {
    const root = ensureShadowRoot();
    const slot = root.getElementById('toast-slot');
    if (!slot) return;
    const streakLabel = streak >= 2 ? ` • 🔥 ${streak}x` : '';
    slot.innerHTML = `<div class="pts-toast">+${pointsEarned} pts${streakLabel}</div>`;
    setTimeout(() => {
      if (slot) slot.innerHTML = '';
    }, 1700);
  }

  function renderHeartsHtml(lives, maxLives = 5) {
    let html = '';
    for (let i = 0; i < maxLives; i++) {
      html += i < lives
        ? '<span class="heart-full">♥</span>'
        : '<span class="heart-empty">♡</span>';
    }
    return html;
  }

  function stopRestTicker() {
    if (restInterval) {
      clearInterval(restInterval);
      restInterval = null;
    }
  }

  function startRestTicker() {
    if (restInterval) return;
    restInterval = setInterval(async () => {
      const { restored, gamification } = await Storage.checkAndRestoreRest();
      if (restored) {
        stopRestTicker();
        if (gamification.soundEnabled) playRestEndSound();
        clearWidget();
        updateHudOverlay();
      } else {
        updateHudOverlay();
      }
    }, 1000);
  }

  function showRestWidget(restUntil) {
    const root = ensureShadowRoot();
    const slot = root.getElementById('widget-slot');
    if (!slot) return;
    if (hideTimer) clearTimeout(hideTimer);

    const remaining = formatCountdown(restUntil - Date.now());
    slot.innerHTML = `
      <div class="card card-rest" role="dialog" aria-label="Pausa de descanso">
        <div class="header">
          <div class="title">
            <span>💔</span>
            <span>Suas 5 vidas acabaram!</span>
          </div>
          <button class="close-btn" id="close-btn" title="Fechar">&times;</button>
        </div>
        <div class="rest-timer-big" id="rest-big-timer">${remaining}</div>
        <p class="rest-desc">Faça uma pausa de 5 minutos para descansar a mente. Suas 5 vidas voltam automaticamente!</p>
      </div>
    `;
    slot.querySelector('#close-btn').addEventListener('click', clearWidget);
  }

  async function updateHudOverlay() {
    try {
      const root = ensureShadowRoot();
      const hudSlot = root.getElementById('hud-slot');
      if (!hudSlot) return;

      const { gamification: g } = await Storage.checkAndRestoreRest();
      const data = await Storage.getAll();
      const todayStr = SRS.formatLocalDate(new Date());
      const today = data.stats[todayStr] || { acertos: 0, erros: 0 };
      const acertos = today.acertos || 0;
      const erros = today.erros || 0;
      const total = acertos + erros;
      const rate = total > 0 ? Math.round((acertos / total) * 100) : 0;

      const isResting = Boolean(g.restUntil && g.restUntil > Date.now());
      if (isResting) {
        startRestTicker();
        const bigTimer = root.getElementById('rest-big-timer');
        if (bigTimer) {
          bigTimer.textContent = formatCountdown(g.restUntil - Date.now());
        }
      } else {
        stopRestTicker();
      }

      const restHtml = isResting
        ? `<span class="hud-rest" title="Tempo de descanso">⏸ ${formatCountdown(g.restUntil - Date.now())}</span>`
        : `<span class="hearts" title="${g.lives}/${g.maxLives || 5} vidas">${renderHeartsHtml(g.lives, g.maxLives || 5)}</span>`;

      hudSlot.innerHTML = `
        <div class="hud-pill" title="TEC SRS — Vidas, Streak, Pontos e Estatísticas de Hoje">
          ${restHtml}
          <span class="hud-sep"></span>
          <span class="hud-streak" title="Streak atual">🔥 ${g.streak || 0}</span>
          <span class="hud-pts" title="Pontos acumulados">★ ${g.points || 0}</span>
          <span class="hud-sep"></span>
          <span class="hud-stat hud-ok" title="Acertos hoje">
            <span class="hud-dot hud-dot-ok"></span>
            <span>${acertos}</span>
          </span>
          <span class="hud-stat hud-err" title="Erros hoje">
            <span class="hud-dot hud-dot-err"></span>
            <span>${erros}</span>
          </span>
          <span class="hud-rate">${rate}%</span>
          <button class="sound-btn" id="toggle-sound-btn" title="${g.soundEnabled ? 'Silenciar sons' : 'Ativar sons'}">
            ${g.soundEnabled ? '🔊' : '🔇'}
          </button>
        </div>
      `;

      const soundBtn = hudSlot.querySelector('#toggle-sound-btn');
      if (soundBtn) {
        soundBtn.addEventListener('click', async () => {
          await Storage.toggleSound();
          updateHudOverlay();
        });
      }
    } catch (err) {
      log('Erro ao atualizar HUD:', err);
    }
  }

  function clearWidget() {
    if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
    const root = ensureShadowRoot();
    const slot = root.getElementById('widget-slot');
    if (slot) slot.innerHTML = '';
  }

  function showErrorWidget(question, autoSaved) {
    const root = ensureShadowRoot();
    const slot = root.getElementById('widget-slot');
    if (!slot) return;
    if (hideTimer) clearTimeout(hideTimer);

    const titleText = autoSaved
      ? 'Erro salvo na revisão'
      : 'Questão errada detectada';

    const buttonLabel = autoSaved ? 'Salvar motivo' : '+ Adicionar à Revisão';

    slot.innerHTML = `
      <div class="card" role="dialog" aria-label="TEC SRS">
        <div class="header">
          <div class="title">
            <span class="hud-dot hud-dot-err"></span>
            <span>${titleText}</span>
          </div>
          <button class="close-btn" id="close-btn" title="Fechar">&times;</button>
        </div>
        <div class="meta">#${escapeHtml(question.id)} • ${escapeHtml(question.disciplina)}</div>
        <input
          type="text"
          id="motivo-input"
          class="input"
          placeholder="Motivo do erro (opcional)..."
          maxlength="240"
        />
        <div class="actions">
          <button class="btn btn-primary" id="save-btn">${buttonLabel}</button>
        </div>
        <div class="status-msg" id="status-msg" style="display:none;"></div>
      </div>
    `;

    const closeBtn = slot.querySelector('#close-btn');
    const saveBtn = slot.querySelector('#save-btn');
    const input = slot.querySelector('#motivo-input');
    const statusMsg = slot.querySelector('#status-msg');

    closeBtn.addEventListener('click', clearWidget);

    const handleSave = async () => {
      const motivoErro = input.value.trim();
      try {
        if (autoSaved) {
          await Storage.updateMotivoErro(question.id, motivoErro);
          statusMsg.textContent = 'Motivo atualizado!';
        } else {
          await Storage.upsertQuestion({ ...question, motivoErro });
          statusMsg.textContent = 'Adicionada à fila de revisão!';
        }
        statusMsg.style.display = 'block';
        saveBtn.disabled = true;
        saveBtn.textContent = 'Salvo';
        hideTimer = setTimeout(clearWidget, 1800);
      } catch (err) {
        log('Erro ao salvar questão:', err);
      }
    };

    saveBtn.addEventListener('click', handleSave);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') handleSave();
    });
  }

  function showDueReviewWidget(existingQuestion) {
    const root = ensureShadowRoot();
    const slot = root.getElementById('widget-slot');
    if (!slot) return;
    if (hideTimer) clearTimeout(hideTimer);

    const previews = SRS.previewIntervals(existingQuestion);

    slot.innerHTML = `
      <div class="card" role="dialog" aria-label="Avançar revisão SM-2">
        <div class="header">
          <div class="title">
            <span class="hud-dot hud-dot-ok"></span>
            <span>Revisão vencida acertada!</span>
          </div>
          <button class="close-btn" id="close-btn" title="Fechar">&times;</button>
        </div>
        <div class="meta">Avançar o ciclo SM-2 da questão #${escapeHtml(existingQuestion.id)}?</div>
        <div class="actions">
          <button class="btn btn-hard" data-q="3">Difícil (${SRS.formatIntervalLabel(previews[3])})</button>
          <button class="btn btn-good" data-q="4">Bom (${SRS.formatIntervalLabel(previews[4])})</button>
          <button class="btn btn-easy" data-q="5">Fácil (${SRS.formatIntervalLabel(previews[5])})</button>
        </div>
        <div class="status-msg" id="status-msg" style="display:none;"></div>
      </div>
    `;

    slot.querySelector('#close-btn').addEventListener('click', clearWidget);
    const statusMsg = slot.querySelector('#status-msg');

    slot.querySelectorAll('button[data-q]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const quality = Number(btn.getAttribute('data-q'));
        try {
          const updated = await Storage.reviewQuestion(existingQuestion.id, quality);
          statusMsg.textContent = `Próxima revisão: ${updated.nextReview}`;
          statusMsg.style.display = 'block';
          hideTimer = setTimeout(clearWidget, 1800);
        } catch (err) {
          log('Erro ao avançar revisão:', err);
        }
      });
    });
  }

  async function handleDetection() {
    const detected = Selectors.detectAnsweredQuestion();

    if (!detected) {
      const currentId = Selectors.extractQuestionId();
      if (lastHandledKey && (!currentId || !lastHandledKey.startsWith(`${currentId}:`))) {
        lastHandledKey = null;
        clearWidget();
      }
      return;
    }

    const dedupeKey = `${detected.id}:${detected.resultado}`;
    if (dedupeKey === lastHandledKey) {
      return;
    }
    lastHandledKey = dedupeKey;

    log('Contabilizando nova resposta:', detected);

    try {
      await Storage.recordStat(detected.disciplina, detected.resultado);
      const { gamification, pointsEarned, enteredRest } = await Storage.applyGamificationResult(detected.resultado);
      await updateHudOverlay();

      if (detected.resultado === 'acerto') {
        if (gamification.soundEnabled) {
          playCorrectSound(gamification.streak);
        }
        showPointsToast(pointsEarned, gamification.streak);

        const existing = await Storage.getQuestion(detected.id);
        if (existing && SRS.isDue(existing.nextReview)) {
          showDueReviewWidget(existing);
        }
      } else if (detected.resultado === 'erro') {
        if (gamification.soundEnabled) {
          if (enteredRest) {
            playRestStartSound();
          } else {
            playErrorSound();
          }
        }

        const data = await Storage.getAll();
        if (data.settings.autoAddOnError) {
          await Storage.upsertQuestion(detected);
        }

        if (enteredRest) {
          showRestWidget(gamification.restUntil);
        } else {
          showErrorWidget(detected, Boolean(data.settings.autoAddOnError));
        }
      }
    } catch (err) {
      console.error('[TEC-SRS] Erro ao processar resposta:', err);
    }
  }

  function scheduleCheck() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(handleDetection, DEBOUNCE_MS);
  }

  function onUrlChange() {
    if (window.location.href !== currentUrl) {
      log('URL alterada:', currentUrl, '->', window.location.href);
      currentUrl = window.location.href;
      lastHandledKey = null;
      clearWidget();
      scheduleCheck();
    }
  }

  function startObservers() {
    const observer = new MutationObserver(() => {
      scheduleCheck();
    });

    if (document.body) {
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'style']
      });
    }

    window.addEventListener('popstate', onUrlChange);
    window.addEventListener('hashchange', onUrlChange);
    setInterval(onUrlChange, URL_POLL_MS);

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'local' && (changes.stats || changes.gamification)) {
        updateHudOverlay();
      }
    });

    updateHudOverlay();
    scheduleCheck();
    log('Content script inicializado com Gamificação (streaks, vidas, descanso e sons).');
  }

  startObservers();
})();
