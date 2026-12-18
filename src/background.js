/**
 * src/background.js
 * Event Page (Firefox MV3, type: module).
 * - Clique no ícone: abre/fecha a sidebar (desktop) ou abre o painel em aba (Android).
 * - Alarme periódico (60 min) + atualização ao salvar dados -> badge com pendentes.
 */
import './srs.js';
import './storage.js';

const ext = globalThis.browser ?? globalThis.chrome;
const ALARM_NAME = 'tec-srs-refresh-badge';
const PANEL_PATH = 'sidepanel/index.html';
const { Storage } = globalThis.TecSRS;

// IMPORTANTE: sem await antes de sidebarAction.toggle() para preservar o user gesture.
ext.action.onClicked.addListener(() => {
  if (ext.sidebarAction && typeof ext.sidebarAction.toggle === 'function') {
    ext.sidebarAction.toggle();
    return;
  }
  openPanelInTab();
});

async function openPanelInTab() {
  const url = ext.runtime.getURL(PANEL_PATH);
  const tabs = await ext.tabs.query({ url });
  if (tabs.length > 0) {
    await ext.tabs.update(tabs[0].id, { active: true });
  } else {
    await ext.tabs.create({ url });
  }
}

async function updateBadge() {
  try {
    if (!ext.action || !ext.action.setBadgeText) return;
    const dueCount = await Storage.countDueQuestions();
    const text = dueCount > 0 ? (dueCount > 99 ? '99+' : String(dueCount)) : '';
    await ext.action.setBadgeText({ text });
    if (ext.action.setBadgeBackgroundColor) {
      await ext.action.setBadgeBackgroundColor({
        color: dueCount > 0 ? '#d93848' : '#1e9e54'
      });
    }
  } catch (err) {
    console.error('[TEC-SRS][background] Erro ao atualizar badge:', err);
  }
}

async function setupExtension() {
  await ext.alarms.create(ALARM_NAME, { periodInMinutes: 60 });
  await updateBadge();
}

ext.runtime.onInstalled.addListener(setupExtension);
ext.runtime.onStartup.addListener(setupExtension);

ext.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) updateBadge();
});

ext.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && changes.questions) updateBadge();
});

updateBadge();
