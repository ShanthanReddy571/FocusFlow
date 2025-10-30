// Options page for FocusFlow

const $ = (id) => document.getElementById(id);
const blocklistEl = $('blocklist');
const modeEl = $('mode');
const saveBtn = $('saveBtn');
const saveStatus = $('saveStatus');
const sessionsEl = $('sessions');
const minutesEl = $('minutes');
const focusDefaultEl = $('focusDefault');
const shortBreakEl = $('shortBreak');
const longBreakEl = $('longBreak');
const cyclesLongEl = $('cyclesLong');
const autoBreakEl = $('autoBreak');
const saveSettingsBtn = $('saveSettings');
const saveSettingsStatus = $('saveSettingsStatus');

async function loadState() {
  // Load blocklist directly from storage for reliability
  const data = await new Promise((resolve) => chrome.storage.sync.get(['ff_blocklist', 'ff_stats', 'ff_mode', 'ff_settings'], resolve));
  const list = Array.isArray(data.ff_blocklist) ? data.ff_blocklist : [];
  blocklistEl.value = list.join('\n');
  modeEl.value = data.ff_mode || 'block';

  const stats = data.ff_stats || { sessions: 0, minutes: 0 };
  sessionsEl.textContent = String(stats.sessions || 0);
  minutesEl.textContent = String(stats.minutes || 0);

  const s = data.ff_settings || { focusDefault: 25, shortBreak: 5, longBreak: 15, cyclesUntilLongBreak: 4, autoStartBreak: true };
  focusDefaultEl.value = s.focusDefault;
  shortBreakEl.value = s.shortBreak;
  longBreakEl.value = s.longBreak;
  cyclesLongEl.value = s.cyclesUntilLongBreak;
  autoBreakEl.checked = !!s.autoStartBreak;

  // Also request current running state in case we want to reflect anything later
  try {
    await chrome.runtime.sendMessage({ cmd: 'ff_get_state' });
  } catch (_) {}
}

function parseBlocklist(text) {
  return text
    .split(/\r?\n/)
    .map(s => s.trim())
    .filter(Boolean);
}

async function saveBlocklist() {
  const list = parseBlocklist(blocklistEl.value);
  if (list.length === 0) {
    saveStatus.textContent = 'Please enter at least one host.';
    return;
  }
  await new Promise((resolve) => chrome.storage.sync.set({ ff_blocklist: list, ff_mode: modeEl.value }, resolve));
  saveStatus.textContent = 'Saved.';
  setTimeout(() => (saveStatus.textContent = ''), 1500);
}

async function saveSettings() {
  const settings = {
    focusDefault: Math.max(1, Number(focusDefaultEl.value || 25)),
    shortBreak: Math.max(1, Number(shortBreakEl.value || 5)),
    longBreak: Math.max(1, Number(longBreakEl.value || 15)),
    cyclesUntilLongBreak: Math.max(1, Number(cyclesLongEl.value || 4)),
    autoStartBreak: !!autoBreakEl.checked
  };
  await new Promise((resolve) => chrome.storage.sync.set({ ff_settings: settings }, resolve));
  saveSettingsStatus.textContent = 'Saved.';
  setTimeout(() => (saveSettingsStatus.textContent = ''), 1500);
}

saveBtn.addEventListener('click', saveBlocklist);
saveSettingsBtn.addEventListener('click', saveSettings);
document.addEventListener('DOMContentLoaded', loadState);
