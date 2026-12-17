/**
 * sidepanel/sidepanel.js
 * Controlador da interface do Side Panel (Revisar Hoje, Todas, Estatísticas, Backup).
 * Usa globalThis.TecSRS.{SRS, Storage} carregados via tags <script> no index.html.
 */
const { SRS, Storage } = globalThis.TecSRS;

const els = {
  duePill: document.getElementById('due-pill'),
  tabs: document.querySelectorAll('.tab'),
  panels: {
    review: document.getElementById('tab-review'),
    all: document.getElementById('tab-all'),
    stats: document.getElementById('tab-stats'),
    backup: document.getElementById('tab-backup')
  },
  reviewList: document.getElementById('review-list'),
  allList: document.getElementById('all-list'),
  searchInput: document.getElementById('search-input'),
  filterStatus: document.getElementById('filter-status'),
  statsSummary: document.getElementById('stats-summary'),
  statsDisciplinaBody: document.getElementById('stats-disciplina-body'),
  toggleAutoAdd: document.getElementById('toggle-auto-add'),
  btnExport: document.getElementById('btn-export'),
  inputImport: document.getElementById('input-import'),
  backupFeedback: document.getElementById('backup-feedback'),
  btnClear: document.getElementById('btn-clear')
};

let currentData = null;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Abre a URL da questão em uma aba do Chrome ou foca se já estiver aberta.
 */
async function openInTec(url) {
  try {
    const tabs = await chrome.tabs.query({ url: '*://*.tecconcursos.com.br/*' });
    const exact = tabs.find((t) => t.url && t.url.startsWith(url));
    if (exact) {
      await chrome.tabs.update(exact.id, { active: true });
      if (exact.windowId) {
        await chrome.windows.update(exact.windowId, { focused: true });
      }
      return;
    }
    await chrome.tabs.create({ url });
  } catch (err) {
    console.error('[TEC-SRS][sidepanel] Erro ao abrir aba:', err);
  }
}

function getDueBadge(nextReview, todayStr) {
  const diff = SRS.diffDays(nextReview, todayStr); // positivo = atrasada
  if (diff > 0) {
    return {
      cls: 'badge-overdue',
      text: diff === 1 ? '1 dia atrasada' : `${diff} dias atrasada`
    };
  }
  if (diff === 0) {
    return { cls: 'badge-today', text: 'Vence hoje' };
  }
  const ahead = Math.abs(diff);
  return {
    cls: 'badge-future',
    text: ahead === 1 ? 'Em 1 dia' : `Em ${ahead} dias`
  };
}

function renderReviewTab(data) {
  const todayStr = SRS.formatLocalDate(new Date());
  const due = Object.values(data.questions)
    .filter((q) => SRS.isDue(q.nextReview, todayStr))
    .sort((a, b) => a.nextReview.localeCompare(b.nextReview));

  els.duePill.textContent = `${due.length} hoje`;
  els.duePill.classList.toggle('has-due', due.length > 0);

  if (due.length === 0) {
    els.reviewList.innerHTML = `
      <div class="empty-state">
        Nenhuma questão pendente para revisão hoje.<br />
        Continue resolvendo questões no TEC Concursos!
      </div>
    `;
    return;
  }

  els.reviewList.innerHTML = due.map((q) => {
    const badge = getDueBadge(q.nextReview, todayStr);
    const previews = SRS.previewIntervals(q, todayStr);

    return `
      <article class="q-card" data-id="${escapeHtml(q.id)}">
        <div class="q-top">
          <span class="q-id">#${escapeHtml(q.id)}</span>
          <span class="badge ${badge.cls}">${badge.text}</span>
        </div>
        <div class="q-disc">${escapeHtml(q.disciplina)}</div>
        <div class="q-assunto">${escapeHtml(q.assunto)}</div>
        ${q.motivoErro ? `<div class="q-motivo">${escapeHtml(q.motivoErro)}</div>` : ''}
        <div class="q-actions-top">
          <button class="btn btn-secondary btn-sm" data-action="open" data-url="${escapeHtml(q.url)}">Abrir no TEC</button>
        </div>
        <div class="sm2-grid">
          <button class="btn btn-sm2 btn-again" data-action="rate" data-q="0">
            <span>Errei</span>
            <small>${SRS.formatIntervalLabel(previews[0])}</small>
          </button>
          <button class="btn btn-sm2 btn-hard" data-action="rate" data-q="3">
            <span>Difícil</span>
            <small>${SRS.formatIntervalLabel(previews[3])}</small>
          </button>
          <button class="btn btn-sm2 btn-good" data-action="rate" data-q="4">
            <span>Bom</span>
            <small>${SRS.formatIntervalLabel(previews[4])}</small>
          </button>
          <button class="btn btn-sm2 btn-easy" data-action="rate" data-q="5">
            <span>Fácil</span>
            <small>${SRS.formatIntervalLabel(previews[5])}</small>
          </button>
        </div>
      </article>
    `;
  }).join('');
}

function renderAllTab(data) {
  const todayStr = SRS.formatLocalDate(new Date());
  const query = (els.searchInput.value || '').trim().toLowerCase();
  const statusFilter = els.filterStatus.value;

  const list = Object.values(data.questions)
    .filter((q) => {
      const due = SRS.isDue(q.nextReview, todayStr);
      if (statusFilter === 'due' && !due) return false;
      if (statusFilter === 'scheduled' && due) return false;
      if (!query) return true;
      return (
        q.id.toLowerCase().includes(query) ||
        q.disciplina.toLowerCase().includes(query) ||
        q.assunto.toLowerCase().includes(query) ||
        (q.motivoErro || '').toLowerCase().includes(query)
      );
    })
    .sort((a, b) => a.nextReview.localeCompare(b.nextReview));

  if (list.length === 0) {
    els.allList.innerHTML = `<div class="empty-state">Nenhuma questão encontrada.</div>`;
    return;
  }

  els.allList.innerHTML = list.map((q) => {
    const badge = getDueBadge(q.nextReview, todayStr);
    return `
      <article class="q-card" data-id="${escapeHtml(q.id)}">
        <div class="q-top">
          <span class="q-id">#${escapeHtml(q.id)}</span>
          <span class="badge ${badge.cls}">${badge.text}</span>
        </div>
        <div class="q-disc">${escapeHtml(q.disciplina)}</div>
        <div class="q-assunto">${escapeHtml(q.assunto)}</div>
        ${q.motivoErro ? `<div class="q-motivo">${escapeHtml(q.motivoErro)}</div>` : ''}
        <div class="q-meta">
          Próx.: ${escapeHtml(q.nextReview)} • Rep.: ${q.repetitions} • EF: ${Number(q.easeFactor).toFixed(2)}
        </div>
        <div class="q-actions-top">
          <button class="btn btn-secondary btn-sm" data-action="open" data-url="${escapeHtml(q.url)}">Abrir no TEC</button>
          <button class="btn btn-danger btn-sm" data-action="remove">Remover</button>
        </div>
      </article>
    `;
  }).join('');
}

function renderStatsTab(data) {
  const todayStr = SRS.formatLocalDate(new Date());
  const todayEntry = data.stats[todayStr] || { acertos: 0, erros: 0, byDisciplina: {} };
  const todayTotal = todayEntry.acertos + todayEntry.erros;
  const todayRate = todayTotal > 0 ? Math.round((todayEntry.acertos / todayTotal) * 100) : 0;

  let totalAcertos = 0;
  let totalErros = 0;
  const byDisciplina = {};

  for (const day of Object.values(data.stats)) {
    totalAcertos += day.acertos || 0;
    totalErros += day.erros || 0;
    for (const [disc, counts] of Object.entries(day.byDisciplina || {})) {
      if (!byDisciplina[disc]) {
        byDisciplina[disc] = { acertos: 0, erros: 0 };
      }
      byDisciplina[disc].acertos += counts.acertos || 0;
      byDisciplina[disc].erros += counts.erros || 0;
    }
  }

  const grandTotal = totalAcertos + totalErros;
  const grandRate = grandTotal > 0 ? Math.round((totalAcertos / grandTotal) * 100) : 0;

  const g = data.gamification || { points: 0, streak: 0, bestStreak: 0, lives: 5, maxLives: 5 };
  const hearts = '♥'.repeat(g.lives || 0) + '♡'.repeat(Math.max(0, (g.maxLives || 5) - (g.lives || 0)));

  els.statsSummary.innerHTML = `
    <div class="stat-box">
      <div class="stat-label">Hoje (${todayStr})</div>
      <div class="stat-value">${todayTotal}</div>
      <div class="stat-sub">${todayEntry.acertos} acertos • ${todayEntry.erros} erros (${todayRate}%)</div>
    </div>
    <div class="stat-box">
      <div class="stat-label">Acumulado Geral</div>
      <div class="stat-value">${grandRate}%</div>
      <div class="stat-sub">${totalAcertos} acertos • ${totalErros} erros (${grandTotal} total)</div>
    </div>
    <div class="stat-box">
      <div class="stat-label">Pontos &amp; Streak</div>
      <div class="stat-value">★ ${g.points || 0}</div>
      <div class="stat-sub">🔥 ${g.streak || 0} atual • Recorde: ${g.bestStreak || 0}</div>
    </div>
    <div class="stat-box">
      <div class="stat-label">Vidas</div>
      <div class="stat-value" style="color:#e11d48;letter-spacing:2px;">${hearts}</div>
      <div class="stat-sub">${g.restUntil && g.restUntil > Date.now() ? 'Em pausa de 5 min' : `${g.lives || 0} de ${g.maxLives || 5} disponíveis`}</div>
    </div>
  `;

  const rows = Object.entries(byDisciplina)
    .map(([disc, counts]) => {
      const total = counts.acertos + counts.erros;
      const rate = total > 0 ? (counts.acertos / total) * 100 : 0;
      return { disc, acertos: counts.acertos, erros: counts.erros, total, rate };
    })
    .filter((r) => r.total > 0)
    .sort((a, b) => a.rate - b.rate || b.erros - a.erros); // Pior taxa primeiro

  if (rows.length === 0) {
    els.statsDisciplinaBody.innerHTML = `
      <tr><td colspan="4" style="text-align:center;color:var(--muted);padding:16px;">Sem estatísticas registradas ainda.</td></tr>
    `;
    return;
  }

  els.statsDisciplinaBody.innerHTML = rows.map((r) => {
    const rateRounded = Math.round(r.rate);
    const rateClass = rateRounded < 60 ? 'rate-low' : rateRounded < 80 ? 'rate-mid' : 'rate-high';
    return `
      <tr>
        <td>${escapeHtml(r.disc)}</td>
        <td class="num">${r.acertos}</td>
        <td class="num">${r.erros}</td>
        <td class="num ${rateClass}">${rateRounded}%</td>
      </tr>
    `;
  }).join('');
}

function renderBackupTab(data) {
  els.toggleAutoAdd.checked = Boolean(data.settings.autoAddOnError);
}

async function renderAll() {
  currentData = await Storage.getAll();
  renderReviewTab(currentData);
  renderAllTab(currentData);
  renderStatsTab(currentData);
  renderBackupTab(currentData);
}

function showBackupFeedback(message, isError = false) {
  els.backupFeedback.textContent = message;
  els.backupFeedback.className = `feedback ${isError ? 'err' : 'ok'}`;
  els.backupFeedback.hidden = false;
}

// Navegação entre abas
els.tabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    const target = tab.dataset.tab;
    els.tabs.forEach((t) => {
      const active = t.dataset.tab === target;
      t.classList.toggle('active', active);
      t.setAttribute('aria-selected', String(active));
    });
    Object.entries(els.panels).forEach(([key, panel]) => {
      panel.classList.toggle('active', key === target);
    });
  });
});

// Delegação de eventos nas listas de questões
document.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;

  const action = btn.dataset.action;
  const card = btn.closest('.q-card');
  const id = card && card.dataset.id;

  if (action === 'open') {
    const url = btn.dataset.url;
    if (url) await openInTec(url);
  } else if (action === 'rate' && id) {
    const quality = Number(btn.dataset.q);
    await Storage.reviewQuestion(id, quality);
    await renderAll();
  } else if (action === 'remove' && id) {
    if (confirm(`Remover a questão #${id} da fila de revisão?`)) {
      await Storage.removeQuestion(id);
      await renderAll();
    }
  }
});

// Filtros da aba Todas
els.searchInput.addEventListener('input', () => {
  if (currentData) renderAllTab(currentData);
});
els.filterStatus.addEventListener('change', () => {
  if (currentData) renderAllTab(currentData);
});

// Configurações e Backup
els.toggleAutoAdd.addEventListener('change', async () => {
  await Storage.updateSettings({ autoAddOnError: els.toggleAutoAdd.checked });
});

els.btnExport.addEventListener('click', async () => {
  try {
    const json = await Storage.exportJSON();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tec-srs-backup-${SRS.formatLocalDate(new Date())}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showBackupFeedback('Backup exportado com sucesso!');
  } catch (err) {
    showBackupFeedback(`Erro ao exportar: ${err.message}`, true);
  }
});

els.inputImport.addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    await Storage.importJSON(text);
    await renderAll();
    showBackupFeedback('Backup importado com sucesso!');
  } catch (err) {
    showBackupFeedback(`Falha na importação: ${err.message}`, true);
  } finally {
    els.inputImport.value = '';
  }
});

els.btnClear.addEventListener('click', async () => {
  if (!confirm('Tem certeza que deseja apagar TODAS as questões e estatísticas? Esta ação não pode ser desfeita.')) {
    return;
  }
  await Storage.clearAll();
  await renderAll();
  showBackupFeedback('Todos os dados foram limpos.');
});

// Atualiza automaticamente se o content script gravar novos dados
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local') {
    renderAll();
  }
});

renderAll();
