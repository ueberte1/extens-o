/**
 * src/background.js
 * Service Worker (Manifest V3, type: module).
 * - Configura o Side Panel para abrir ao clicar no ícone da extensão.
 * - Mantém alarme periódico (60 min) + atualização na inicialização e ao salvar dados.
 * - Atualiza o badge do ícone com o total de questões vencidas (nextReview <= hoje).
 */
import './srs.js';
import './storage.js';

const ALARM_NAME = 'tec-srs-refresh-badge';
const { Storage } = globalThis.TecSRS;

async function updateBadge() {
  try {
    const dueCount = await Storage.countDueQuestions();
    const text = dueCount > 0 ? (dueCount > 99 ? '99+' : String(dueCount)) : '';
    await chrome.action.setBadgeText({ text });
    await chrome.action.setBadgeBackgroundColor({
      color: dueCount > 0 ? '#ef4444' : '#22c55e'
    });
  } catch (err) {
    console.error('[TEC-SRS][background] Erro ao atualizar badge:', err);
  }
}

// Firefox: clique no ícone abre/fecha a barra lateral (sem default_popup).
if (typeof browser !== 'undefined' && browser.sidebarAction) {
  chrome.action.onClicked.addListener(() => {
    browser.sidebarAction.toggle();
  });
}

async function setupExtension() {
  try {
    // Chrome (Side Panel). Ignorado no Firefox.
    if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
      await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
    }
  } catch (err) {
    console.error('[TEC-SRS][background] Erro ao configurar sidePanel:', err);
  }

  await chrome.alarms.create(ALARM_NAME, { periodInMinutes: 60 });
  await updateBadge();
}

chrome.runtime.onInstalled.addListener(() => {
  setupExtension();
});

chrome.runtime.onStartup.addListener(() => {
  setupExtension();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) {
    updateBadge();
  }
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && changes.questions) {
    updateBadge();
  }
});
