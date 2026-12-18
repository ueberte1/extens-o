/**
 * sidepanel/sidepanel.js
 * Controlador da interface do Side Panel (Revisar Hoje, Todas, Estatísticas, Backup).
 * Usa globalThis.TecSRS.{SRS, Storage} carregados via tags <script> no index.html.
 */
const { SRS, Storage } = globalThis.TecSRS;
const { h } = globalThis.TecSRS.DOM;
const ext = globalThis.browser ?? globalThis.chrome;
const TEC_ORIGINS = ['*://*.tecconcursos.com.br/*'];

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
    const tabs = await ext.tabs.query({ url: '*://*.tecconcursos.com.br/*' });
    const exact = tabs.find((t) => t.url && t.url.startsWith(url));
    if (exact) {
      await ext.tabs.update(exact.id, { active: true });
      if (exact.windowId) {
        await ext.windows.update(exact.windowId, { focused: true });
      }
      return;
    }
    await ext.tabs.create({ url });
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

function qMetaLines(q, withMeta) {
  return [
    h('div', { class: 'q-disc', text: q.disciplina }),
    h('div', { class: 'q-assunto', text: q.assunto }),
    q.motivoErro ? h('div', { class: 'q-motivo', text: q.motivoErro }) : null,
    withMeta
      ? h('div', { class: 'q-meta', text: `Próx.: ${q.nextReview} • Rep.: ${q.repetitions} • EF: ${Number(q.easeFactor).toFixed(2)}` })
      : null
  ];
}

function qTop(q, badge) {
  return h('div', { class: 'q-top' },
    h('span', { class: 'q-id', text: `#${q.id}` }),
    h('span', { class: `badge ${badge.cls}`, text: badge.text }));
}

function openBtn(q) {
  return h('button', { class: 'btn btn-secondary btn-sm', text: 'Abrir no TEC', data: { action: 'open', url: q.url } });
}

function emptyState(...lines) {
  return h('div', { class: 'empty-state' }, lines);
}

function renderReviewTab(data) {
  const todayStr = SRS.formatLocalDate(new Date());
  const due = Object.values(data.questions)
    .filter((q) => SRS.isDue(q.nextReview, todayStr))
    .sort((a, b) => a.nextReview.localeCompare(b.nextReview));

  els.duePill.textContent = `${due.length} hoje`;
  els.duePill.classList.toggle('has-due', due.length > 0);

  if (due.length === 0) {
    els.reviewList.replaceChildren(emptyState(
      'Nenhuma questão pendente para revisão hoje.',
      h('br'),
      'Continue resolvendo questões no TEC Concursos!'));
    return;
  }

  const rate = (cls, label, q, previews) => h('button',
    { class: `btn btn-sm2 ${cls}`, data: { action: 'rate', q } },
    h('span', { text: label }),
    h('small', { text: SRS.formatIntervalLabel(previews[q]) }));

  els.reviewList.replaceChildren(...due.map((q) => {
    const badge = getDueBadge(q.nextReview, todayStr);
    const previews = SRS.previewIntervals(q, todayStr);
    return h('article', { class: 'q-card', data: { id: q.id } },
      qTop(q, badge),
      qMetaLines(q, false),
      h('div', { class: 'q-actions-top' }, openBtn(q)),
      h('div', { class: 'sm2-grid' },
        rate('btn-again', 'Errei', 0, previews),
        rate('btn-hard', 'Difícil', 3, previews),
        rate('btn-good', 'Bom', 4, previews),
        rate('btn-easy', 'Fácil', 5, previews)));
  }));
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
    els.allList.replaceChildren(emptyState('Nenhuma questão encontrada.'));
    return;
  }

  els.allList.replaceChildren(...list.map((q) => {
    const badge = getDueBadge(q.nextReview, todayStr);
    return h('article', { class: 'q-card', data: { id: q.id } },
      qTop(q, badge),
      qMetaLines(q, true),
      h('div', { class: 'q-actions-top' },
        openBtn(q),
        h('button', { class: 'btn btn-danger btn-sm', text: 'Remover', data: { action: 'remove' } })));
  }));
}

function statBox(label, value, sub, valueStyle) {
  return h('div', { class: 'stat-box' },
    h('div', { class: 'stat-label', text: label }),
    h('div', { class: 'stat-value', text: value, style: valueStyle }),
    h('div', { class: 'stat-sub', text: sub }));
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
      if (!byDisciplina[disc]) byDisciplina[disc] = { acertos: 0, erros: 0 };
      byDisciplina[disc].acertos += counts.acertos || 0;
      byDisciplina[disc].erros += counts.erros || 0;
    }
  }

  const grandTotal = totalAcertos + totalErros;
  const grandRate = grandTotal > 0 ? Math.round((totalAcertos / grandTotal) * 100) : 0;

  const g = data.gamification || { points: 0, streak: 0, bestStreak: 0, lives: 5, maxLives: 5 };
  const maxLives = g.maxLives || 5;
  const hearts = '♥'.repeat(g.lives || 0) + '♡'.repeat(Math.max(0, maxLives - (g.lives || 0)));
  const resting = g.restUntil && g.restUntil > Date.now();

  els.statsSummary.replaceChildren(
    statBox(`Hoje (${todayStr})`, String(todayTotal), `${todayEntry.acertos} acertos • ${todayEntry.erros} erros (${todayRate}%)`),
    statBox('Acumulado Geral', `${grandRate}%`, `${totalAcertos} acertos • ${totalErros} erros (${grandTotal} total)`),
    statBox('Pontos & Streak', `★ ${g.points || 0}`, `🔥 ${g.streak || 0} atual • Recorde: ${g.bestStreak || 0}`),
    statBox('Vidas', hearts, resting ? 'Em pausa de 5 min' : `${g.lives || 0} de ${maxLives} disponíveis`, 'color:#e11d48;letter-spacing:2px;')
  );

  const rows = Object.entries(byDisciplina)
    .map(([disc, counts]) => {
      const total = counts.acertos + counts.erros;
      const rate = total > 0 ? (counts.acertos / total) * 100 : 0;
      return { disc, acertos: counts.acertos, erros: counts.erros, total, rate };
    })
    .filter((r) => r.total > 0)
    .sort((a, b) => a.rate - b.rate || b.erros - a.erros);

  if (rows.length === 0) {
    els.statsDisciplinaBody.replaceChildren(
      h('tr', null,
        h('td', { colspan: '4', style: 'text-align:center;color:var(--muted);padding:16px;', text: 'Sem estatísticas registradas ainda.' })));
    return;
  }

  els.statsDisciplinaBody.replaceChildren(...rows.map((r) => {
    const rateRounded = Math.round(r.rate);
    const rateClass = rateRounded < 60 ? 'rate-low' : rateRounded < 80 ? 'rate-mid' : 'rate-high';
    return h('tr', null,
      h('td', { text: r.disc }),
      h('td', { class: 'num', text: String(r.acertos) }),
      h('td', { class: 'num', text: String(r.erros) }),
      h('td', { class: `num ${rateClass}`, text: `${rateRounded}%` }));
  }));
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

// Banner de permissão de host (Firefox MV3 pode iniciar com permissões de site desativadas)
async function checkHostPermission() {
  const banner = document.getElementById('perm-banner');
  const btn = document.getElementById('btn-grant');
  try {
    const ok = await ext.permissions.contains({ origins: TEC_ORIGINS });
    banner.hidden = ok;
  } catch (err) {
    banner.hidden = true;
  }
  btn.onclick = async () => {
    try {
      await ext.permissions.request({ origins: TEC_ORIGINS });
    } finally {
      checkHostPermission();
    }
  };
}
checkHostPermission();
  } else if (action === 'remove' && id) {
    if (confirm(`Remover a questão #${id} da fila de revisão?`)) {
      await Storage.removeQuestion(id);
      await renderAll();

// Banner de permissão de host (Firefox MV3 pode iniciar com permissões de site desativadas)
async function checkHostPermission() {
  const banner = document.getElementById('perm-banner');
  const btn = document.getElementById('btn-grant');
  try {
    const ok = await ext.permissions.contains({ origins: TEC_ORIGINS });
    banner.hidden = ok;
  } catch (err) {
    banner.hidden = true;
  }
  btn.onclick = async () => {
    try {
      await ext.permissions.request({ origins: TEC_ORIGINS });
    } finally {
      checkHostPermission();
    }
  };
}
checkHostPermission();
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

// Banner de permissão de host (Firefox MV3 pode iniciar com permissões de site desativadas)
async function checkHostPermission() {
  const banner = document.getElementById('perm-banner');
  const btn = document.getElementById('btn-grant');
  try {
    const ok = await ext.permissions.contains({ origins: TEC_ORIGINS });
    banner.hidden = ok;
  } catch (err) {
    banner.hidden = true;
  }
  btn.onclick = async () => {
    try {
      await ext.permissions.request({ origins: TEC_ORIGINS });
    } finally {
      checkHostPermission();
    }
  };
}
checkHostPermission();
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

// Banner de permissão de host (Firefox MV3 pode iniciar com permissões de site desativadas)
async function checkHostPermission() {
  const banner = document.getElementById('perm-banner');
  const btn = document.getElementById('btn-grant');
  try {
    const ok = await ext.permissions.contains({ origins: TEC_ORIGINS });
    banner.hidden = ok;
  } catch (err) {
    banner.hidden = true;
  }
  btn.onclick = async () => {
    try {
      await ext.permissions.request({ origins: TEC_ORIGINS });
    } finally {
      checkHostPermission();
    }
  };
}
checkHostPermission();
  showBackupFeedback('Todos os dados foram limpos.');
});

// Atualiza automaticamente se o content script gravar novos dados
ext.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local') {
    renderAll();

// Banner de permissão de host (Firefox MV3 pode iniciar com permissões de site desativadas)
async function checkHostPermission() {
  const banner = document.getElementById('perm-banner');
  const btn = document.getElementById('btn-grant');
  try {
    const ok = await ext.permissions.contains({ origins: TEC_ORIGINS });
    banner.hidden = ok;
  } catch (err) {
    banner.hidden = true;
  }
  btn.onclick = async () => {
    try {
      await ext.permissions.request({ origins: TEC_ORIGINS });
    } finally {
      checkHostPermission();
    }
  };
}
checkHostPermission();
  }
});

renderAll();

// Banner de permissão de host (Firefox MV3 pode iniciar com permissões de site desativadas)
async function checkHostPermission() {
  const banner = document.getElementById('perm-banner');
  const btn = document.getElementById('btn-grant');
  try {
    const ok = await ext.permissions.contains({ origins: TEC_ORIGINS });
    banner.hidden = ok;
  } catch (err) {
    banner.hidden = true;
  }
  btn.onclick = async () => {
    try {
      await ext.permissions.request({ origins: TEC_ORIGINS });
    } finally {
      checkHostPermission();
    }
  };
}
checkHostPermission();
