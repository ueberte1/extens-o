/**
 * src/content.js
 * Monitora passivamente a resoluÃ§Ã£o de questÃµes no TEC Concursos (SPA),
 * aplica deduplicaÃ§Ã£o, registra estatÃ­sticas e gamificaÃ§Ã£o:
 *  - HUD flutuante (sobreposiÃ§Ã£o) no canto da tela com 5 vidas (coraÃ§Ãµes), streak, pontos, acertos/erros
 *  - Contador de 5 minutos de descanso ao zerar as 5 vidas
 *  - Sons dopaminÃ©rgicos ao acertar e som negativo ao errar (Web Audio API)
 *  - Widgets contextuais de erro / revisÃ£o vencida
 * Tudo isolado em Shadow DOM com paleta do TEC Concursos e bordas arredondadas.
 */
(function () {
  'use strict';

  const { Selectors, SRS, Storage } = globalThis.TecSRS || {};
  if (!Selectors || !SRS || !Storage) {
    console.error('[TEC-SRS] DependÃªncias nÃ£o carregadas corretamente.');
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
  // Engine de Sons (Web Audio API â€” zero arquivos externos)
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
   * Som gratificante e dopaminÃ©rgico ao acertar.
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
      playTone(ctx, f * 2, t, 0.14, 'sine', 0.05); // harmÃ´nico brilhante
    });

    // BÃ´nus de combo a cada 5 acertos seguidos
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
   * Som ao zerar as 5 vidas (inÃ­cio do descanso de 5 minutos).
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
   * Som suave quando os 5 minutos de descanso terminam e as vidas sÃ£o restauradas.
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

      /* SobreposiÃ§Ã£o fixa (HUD) */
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

      /* Card contextual (erro / revisÃ£o vencida / descanso) */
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

  const h = globalThis.TecSRS.DOM.h;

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
      const style = document.createElement('style');
      style.textContent = SHADOW_STYLES.replace(/<\/?style>/g, '');
      shadowRoot.append(
        style,
        h('div', { class: 'stack' },
          h('div', { id: 'toast-slot' }),
          h('div', { id: 'widget-slot' }),
          h('div', { id: 'hud-slot' }))
      );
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
    const slot = ensureShadowRoot().getElementById('toast-slot');
    if (!slot) return;
    const streakLabel = streak >= 2 ? ` â€¢ ðŸ”¥ ${streak}x` : '';
    slot.replaceChildren(h('div', { class: 'pts-toast', text: `+${pointsEarned} pts${streakLabel}` }));
    setTimeout(() => slot.replaceChildren(), 1700);
  }

  function renderHearts(lives, maxLives = 5) {
    const out = [];
    for (let i = 0; i < maxLives; i++) {
      out.push(i < lives
        ? h('span', { class: 'heart-full', text: 'â™¥' })
        : h('span', { class: 'heart-empty', text: 'â™¡' }));
    }
    return out;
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
      }
      updateHudOverlay();
    }, 1000);
  }

  function showRestWidget(restUntil) {
    const slot = ensureShadowRoot().getElementById('widget-slot');
    if (!slot) return;
    if (hideTimer) clearTimeout(hideTimer);

    slot.replaceChildren(
      h('div', { class: 'card card-rest', role: 'dialog', 'aria-label': 'Pausa de descanso' },
        h('div', { class: 'header' },
          h('div', { class: 'title' },
            h('span', { text: 'ðŸ’”' }),
            h('span', { text: 'Suas 5 vidas acabaram!' })),
          h('button', { class: 'close-btn', title: 'Fechar', text: 'Ã—', on: { click: clearWidget } })),
        h('div', { class: 'rest-timer-big', id: 'rest-big-timer', text: formatCountdown(restUntil - Date.now()) }),
        h('p', { class: 'rest-desc', text: 'FaÃ§a uma pausa de 5 minutos para descansar a mente. Suas 5 vidas voltam automaticamente!' }))
    );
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
      const maxLives = g.maxLives || 5;

      const isResting = Boolean(g.restUntil && g.restUntil > Date.now());
      if (isResting) {
        startRestTicker();
        const bigTimer = root.getElementById('rest-big-timer');
        if (bigTimer) bigTimer.textContent = formatCountdown(g.restUntil - Date.now());
      } else {
        stopRestTicker();
      }

      const livesEl = isResting
        ? h('span', { class: 'hud-rest', title: 'Tempo de descanso', text: `â¸ ${formatCountdown(g.restUntil - Date.now())}` })
        : h('span', { class: 'hearts', title: `${g.lives}/${maxLives} vidas` }, renderHearts(g.lives, maxLives));

      hudSlot.replaceChildren(
        h('div', { class: 'hud-pill', title: 'TEC SRS â€” Vidas, Streak, Pontos e EstatÃ­sticas de Hoje' },
          livesEl,
          h('span', { class: 'hud-sep' }),
          h('span', { class: 'hud-streak', title: 'Streak atual', text: `ðŸ”¥ ${g.streak || 0}` }),
          h('span', { class: 'hud-pts', title: 'Pontos acumulados', text: `â˜… ${g.points || 0}` }),
          h('span', { class: 'hud-sep' }),
          h('span', { class: 'hud-stat hud-ok', title: 'Acertos hoje' },
            h('span', { class: 'hud-dot hud-dot-ok' }),
            h('span', { text: String(acertos) })),
          h('span', { class: 'hud-stat hud-err', title: 'Erros hoje' },
            h('span', { class: 'hud-dot hud-dot-err' }),
            h('span', { text: String(erros) })),
          h('span', { class: 'hud-rate', text: `${rate}%` }),
          h('button', {
            class: 'sound-btn',
            title: g.soundEnabled ? 'Silenciar sons' : 'Ativar sons',
            text: g.soundEnabled ? 'ðŸ”Š' : 'ðŸ”‡',
            on: {
              click: async () => {
                await Storage.toggleSound();
                updateHudOverlay();
              }
            }
          }))
      );
    } catch (err) {
      log('Erro ao atualizar HUD:', err);
    }
  }

  function clearWidget() {
    if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
    const slot = ensureShadowRoot().getElementById('widget-slot');
    if (slot) slot.replaceChildren();
  }

  function showErrorWidget(question, autoSaved) {
    const slot = ensureShadowRoot().getElementById('widget-slot');
    if (!slot) return;
    if (hideTimer) clearTimeout(hideTimer);

    const titleText = autoSaved ? 'Erro salvo na revisÃ£o' : 'QuestÃ£o errada detectada';
    const buttonLabel = autoSaved ? 'Salvar motivo' : '+ Adicionar Ã  RevisÃ£o';

    const input = h('input', {
      type: 'text',
      class: 'input',
      placeholder: 'Motivo do erro (opcional)...',
      maxlength: '240'
    });
    const statusMsg = h('div', { class: 'status-msg', style: 'display:none;' });
    const saveBtn = h('button', { class: 'btn btn-primary', text: buttonLabel });

    const handleSave = async () => {
      const motivoErro = input.value.trim();
      try {
        if (autoSaved) {
          await Storage.updateMotivoErro(question.id, motivoErro);
          statusMsg.textContent = 'Motivo atualizado!';
        } else {
          await Storage.upsertQuestion({ ...question, motivoErro });
          statusMsg.textContent = 'Adicionada Ã  fila de revisÃ£o!';
        }
        statusMsg.style.display = 'block';
        saveBtn.disabled = true;
        saveBtn.textContent = 'Salvo';
        hideTimer = setTimeout(clearWidget, 1800);
      } catch (err) {
        log('Erro ao salvar questÃ£o:', err);
      }
    };

    saveBtn.addEventListener('click', handleSave);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') handleSave();
    });

    slot.replaceChildren(
      h('div', { class: 'card', role: 'dialog', 'aria-label': 'TEC SRS' },
        h('div', { class: 'header' },
          h('div', { class: 'title' },
            h('span', { class: 'hud-dot hud-dot-err' }),
            h('span', { text: titleText })),
          h('button', { class: 'close-btn', title: 'Fechar', text: 'Ã—', on: { click: clearWidget } })),
        h('div', { class: 'meta', text: `#${question.id} â€¢ ${question.disciplina}` }),
        input,
        h('div', { class: 'actions' }, saveBtn),
        statusMsg)
    );
  }

  function showDueReviewWidget(existingQuestion) {
    const slot = ensureShadowRoot().getElementById('widget-slot');
    if (!slot) return;
    if (hideTimer) clearTimeout(hideTimer);

    const previews = SRS.previewIntervals(existingQuestion);
    const statusMsg = h('div', { class: 'status-msg', style: 'display:none;' });

    const rateBtn = (cls, label, q) => h('button', {
      class: `btn ${cls}`,
      text: `${label} (${SRS.formatIntervalLabel(previews[q])})`,
      on: {
        click: async () => {
          try {
            const updated = await Storage.reviewQuestion(existingQuestion.id, q);
            statusMsg.textContent = `PrÃ³xima revisÃ£o: ${updated.nextReview}`;
            statusMsg.style.display = 'block';
            hideTimer = setTimeout(clearWidget, 1800);
          } catch (err) {
            log('Erro ao avanÃ§ar revisÃ£o:', err);
          }
        }
      }
    });

    slot.replaceChildren(
      h('div', { class: 'card', role: 'dialog', 'aria-label': 'AvanÃ§ar revisÃ£o SM-2' },
        h('div', { class: 'header' },
          h('div', { class: 'title' },
            h('span', { class: 'hud-dot hud-dot-ok' }),
            h('span', { text: 'RevisÃ£o vencida acertada!' })),
          h('button', { class: 'close-btn', title: 'Fechar', text: 'Ã—', on: { click: clearWidget } })),
        h('div', { class: 'meta', text: `AvanÃ§ar o ciclo SM-2 da questÃ£o #${existingQuestion.id}?` }),
        h('div', { class: 'actions' },
          rateBtn('btn-hard', 'DifÃ­cil', 3),
          rateBtn('btn-good', 'Bom', 4),
          rateBtn('btn-easy', 'FÃ¡cil', 5)),
        statusMsg)
    );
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

    (globalThis.browser ?? globalThis.chrome).storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'local' && (changes.stats || changes.gamification)) {
        updateHudOverlay();
      }
    });

    updateHudOverlay();
    scheduleCheck();
    log('Content script inicializado com GamificaÃ§Ã£o (streaks, vidas, descanso e sons).');
  }

  startObservers();
})();
