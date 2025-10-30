// FocusFlow Background Service Worker (MV3)
// - Manages Pomodoro timing via chrome.alarms
// - Applies/removes Declarative Net Request dynamic rules for blocking
// - Persists state and stats via chrome.storage.sync
// - Communicates with views via chrome.runtime.onMessage

const ALARM_TICK = 'ff_tick';
const ALARM_END = 'ff_end';
const BASE_RULE_ID = 2000; // deterministic base for dynamic rule IDs
const STORAGE_KEYS = {
  running: 'ff_running',
  endAt: 'ff_endAt',
  blocklist: 'ff_blocklist',
  stats: 'ff_stats',
  plannedMins: 'ff_plannedMins', // used for accurate stats on completion
  ruleIds: 'ff_ruleIds',
  mode: 'ff_mode', // 'block' | 'whitelist'
  settings: 'ff_settings', // defaults and behavior
  phase: 'ff_phase', // 'idle' | 'focus' | 'break'
  cycle: 'ff_cycle' // completed focus sessions in current cycle
};

const DEFAULT_BLOCKLIST = [
  'youtube.com',
  'reddit.com',
  'instagram.com',
  'x.com',
  'twitter.com'
];

const DEFAULT_SETTINGS = {
  focusDefault: 25,
  shortBreak: 5,
  longBreak: 15,
  cyclesUntilLongBreak: 4,
  autoStartBreak: true
};

// Utility: get subset from storage
function getStorage(keys) {
  return new Promise((resolve) => chrome.storage.sync.get(keys, resolve));
}

function setStorage(obj) {
  return new Promise((resolve) => chrome.storage.sync.set(obj, resolve));
}

// Safe message send that won't throw if no receivers exist (MV3 Promises)
function safeSendMessage(payload) {
  try {
    const maybe = chrome.runtime.sendMessage(payload);
    if (maybe && typeof maybe.then === 'function') {
      maybe.catch(() => {});
    }
  } catch (_) {
    // Ignore if messaging not available or no receivers
  }
}

// Broadcast current state to any active views (popup/options)
async function broadcastState() {
  const { [STORAGE_KEYS.running]: running = false, [STORAGE_KEYS.endAt]: endAt = 0, [STORAGE_KEYS.stats]: stats = { sessions: 0, minutes: 0 } } = await getStorage([STORAGE_KEYS.running, STORAGE_KEYS.endAt, STORAGE_KEYS.stats]);
  safeSendMessage({ type: 'ff_state', running, endAt, stats });
}

// Compute remaining whole minutes; return null if idle
async function computeRemainingMinutes() {
  const { [STORAGE_KEYS.running]: running = false, [STORAGE_KEYS.endAt]: endAt = 0 } = await getStorage([STORAGE_KEYS.running, STORAGE_KEYS.endAt]);
  if (!running || !endAt) return null;
  const ms = endAt - Date.now();
  const mins = Math.ceil(ms / 60000);
  return mins > 0 ? mins : null;
}

async function updateBadge() {
  const mins = await computeRemainingMinutes();
  if (mins && mins > 0) {
    await chrome.action.setBadgeText({ text: String(mins) });
  } else {
    await chrome.action.setBadgeText({ text: '' });
  }
}

// Build DNR rules from blocklist
function buildRulesFromBlocklist(blocklist) {
  return blocklist.map((host, idx) => {
    const safeHost = String(host).trim().replace(/\s+/g, '');
    // Use urlFilter with domain anchor to cover domain + subdomains
    const urlFilter = `||${safeHost}^`;
    return {
      id: BASE_RULE_ID + idx,
      priority: 1,
      action: { type: 'block' },
      condition: {
        urlFilter,
        resourceTypes: ['main_frame', 'sub_frame']
      }
    };
  });
}

// Build a single block-all rule that excludes allowed domains (whitelist mode)
function buildWhitelistRule(allowedList) {
  const excludedDomains = allowedList.map(h => String(h).trim()).filter(Boolean);
  return [{
    id: BASE_RULE_ID + 999,
    priority: 1,
    action: { type: 'block' },
    condition: {
      urlFilter: '*',
      resourceTypes: ['main_frame', 'sub_frame'],
      excludedDomains
    }
  }];
}

async function applyBlockRules(enable) {
  if (enable) {
    const { [STORAGE_KEYS.blocklist]: blocklist = DEFAULT_BLOCKLIST, [STORAGE_KEYS.mode]: mode = 'block' } = await getStorage([STORAGE_KEYS.blocklist, STORAGE_KEYS.mode]);
    const cleaned = (blocklist || []).map(h => String(h).trim()).filter(Boolean);
    const rules = mode === 'whitelist' ? buildWhitelistRule(cleaned) : buildRulesFromBlocklist(cleaned);
    const ids = rules.map(r => r.id);
    try {
      await chrome.declarativeNetRequest.updateDynamicRules({ addRules: rules, removeRuleIds: ids });
      console.log('[FocusFlow] Applied rules:', ids);
    } catch (e) {
      console.warn('[FocusFlow] Failed applying rules', e);
    }
    await setStorage({ [STORAGE_KEYS.ruleIds]: ids });
  } else {
    const { [STORAGE_KEYS.ruleIds]: idsStored = [] } = await getStorage([STORAGE_KEYS.ruleIds]);
    const removeRuleIds = Array.isArray(idsStored) && idsStored.length ? idsStored : [];
    if (removeRuleIds.length) {
      try {
        await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds });
        console.log('[FocusFlow] Removed rules:', removeRuleIds);
      } catch (e) {
        console.warn('[FocusFlow] Failed removing rules', e);
      }
    }
    await setStorage({ [STORAGE_KEYS.ruleIds]: [] });
  }
}

async function startFocus(minutes) {
  const mins = Math.max(1, Math.floor(Number(minutes) || 25));
  const endAt = Date.now() + mins * 60_000;

  await setStorage({
    [STORAGE_KEYS.running]: true,
    [STORAGE_KEYS.endAt]: endAt,
    [STORAGE_KEYS.plannedMins]: mins,
    [STORAGE_KEYS.phase]: 'focus'
  });

  await chrome.alarms.clearAll();
  await chrome.alarms.create(ALARM_TICK, { periodInMinutes: 1 });
  await chrome.alarms.create(ALARM_END, { when: endAt });

  await applyBlockRules(true);
  await updateBadge();
  await broadcastState();
}

async function stopFocus(completed = false) {
  const { [STORAGE_KEYS.stats]: stats = { sessions: 0, minutes: 0 }, [STORAGE_KEYS.plannedMins]: plannedMins = 0, [STORAGE_KEYS.phase]: phase = 'idle', [STORAGE_KEYS.cycle]: cycle = 0 } = await getStorage([STORAGE_KEYS.stats, STORAGE_KEYS.plannedMins, STORAGE_KEYS.phase, STORAGE_KEYS.cycle]);

  await chrome.alarms.clear(ALARM_TICK);
  await chrome.alarms.clear(ALARM_END);
  await applyBlockRules(false);
  await chrome.action.setBadgeText({ text: '' });

  const updates = {
    [STORAGE_KEYS.running]: false,
    [STORAGE_KEYS.endAt]: 0,
    [STORAGE_KEYS.plannedMins]: 0,
    [STORAGE_KEYS.ruleIds]: [],
    [STORAGE_KEYS.phase]: 'idle'
  };

  if (completed && phase === 'focus') {
    const incMins = Math.max(0, Math.floor(Number(plannedMins) || 0));
    const newStats = {
      sessions: (stats.sessions || 0) + 1,
      minutes: (stats.minutes || 0) + incMins
    };
    updates[STORAGE_KEYS.stats] = newStats;
    updates[STORAGE_KEYS.cycle] = (cycle || 0) + 1;
  }

  await setStorage(updates);
  await broadcastState();
}

async function startBreak() {
  const { [STORAGE_KEYS.settings]: settings = DEFAULT_SETTINGS, [STORAGE_KEYS.cycle]: cycle = 0 } = await getStorage([STORAGE_KEYS.settings, STORAGE_KEYS.cycle]);
  const cyclesUntilLong = settings?.cyclesUntilLongBreak || DEFAULT_SETTINGS.cyclesUntilLongBreak;
  const mins = ((cycle % cyclesUntilLong) === 0) && cycle > 0 ? (settings?.longBreak || DEFAULT_SETTINGS.longBreak) : (settings?.shortBreak || DEFAULT_SETTINGS.shortBreak);
  const endAt = Date.now() + Math.max(1, Math.floor(mins)) * 60_000;

  await setStorage({
    [STORAGE_KEYS.running]: true,
    [STORAGE_KEYS.endAt]: endAt,
    [STORAGE_KEYS.plannedMins]: mins,
    [STORAGE_KEYS.phase]: 'break'
  });

  await chrome.alarms.clearAll();
  await chrome.alarms.create(ALARM_TICK, { periodInMinutes: 1 });
  await chrome.alarms.create(ALARM_END, { when: endAt });

  // No blocking during breaks
  await applyBlockRules(false);
  await updateBadge();
  await broadcastState();
}

async function maybeNotifyCompletion() {
  try {
    const hasPermission = await chrome.permissions?.contains?.({ permissions: ['notifications'] })
      .catch(() => false) || false;
    if (!hasPermission) return;
    const iconUrl = chrome.runtime.getURL('icons/128.png');
    await chrome.notifications.create({
      type: 'basic',
      iconUrl,
      title: 'FocusFlow',
      message: 'Focus session completed. Great job!',
      priority: 1
    });
  } catch (_) {
    // Ignore notification errors silently
  }
}

// Alarm handling
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (!alarm || !alarm.name) return;
  if (alarm.name === ALARM_TICK) {
    await updateBadge();
  } else if (alarm.name === ALARM_END) {
    const { [STORAGE_KEYS.phase]: phase = 'idle', [STORAGE_KEYS.settings]: settings = DEFAULT_SETTINGS } = await getStorage([STORAGE_KEYS.phase, STORAGE_KEYS.settings]);
    if (phase === 'focus') {
      await stopFocus(true);
      await maybeNotifyCompletion();
      if (settings?.autoStartBreak) {
        await startBreak();
      }
    } else if (phase === 'break') {
      // End break
      await stopFocus(false);
    } else {
      await stopFocus(false);
    }
  }
});

// Messaging: popup/options -> background
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    try {
      if (!msg || !msg.cmd) return;
      console.log('[FocusFlow] onMessage', msg.cmd, msg);
      if (msg.cmd === 'ff_start') {
        await startFocus(msg.mins);
        sendResponse({ ok: true });
      } else if (msg.cmd === 'ff_stop') {
        await stopFocus(false);
        sendResponse({ ok: true });
      } else if (msg.cmd === 'ff_get_state') {
        const { [STORAGE_KEYS.running]: running = false, [STORAGE_KEYS.endAt]: endAt = 0, [STORAGE_KEYS.stats]: stats = { sessions: 0, minutes: 0 } } = await getStorage([STORAGE_KEYS.running, STORAGE_KEYS.endAt, STORAGE_KEYS.stats]);
        sendResponse({ ok: true, running, endAt, stats });
      }
    } catch (e) {
      console.error('[FocusFlow] onMessage error', e);
      sendResponse({ ok: false, error: String(e) });
    }
  })();
  return true; // keep the message channel open for async sendResponse
});

// Install/Startup
chrome.runtime.onInstalled.addListener(async () => {
  console.log('[FocusFlow] onInstalled');
  const current = await getStorage([STORAGE_KEYS.blocklist, STORAGE_KEYS.settings, STORAGE_KEYS.mode]);
  if (!Array.isArray(current[STORAGE_KEYS.blocklist])) {
    await setStorage({ [STORAGE_KEYS.blocklist]: DEFAULT_BLOCKLIST });
  }
  if (!current[STORAGE_KEYS.mode]) {
    await setStorage({ [STORAGE_KEYS.mode]: 'block' });
  }
  if (!current[STORAGE_KEYS.settings]) {
    await setStorage({ [STORAGE_KEYS.settings]: DEFAULT_SETTINGS });
  }
  await chrome.action.setBadgeBackgroundColor({ color: '#4CAF50' });
  await updateBadge();

  // Context menus
  try {
    await chrome.contextMenus.removeAll();
    chrome.contextMenus.create({ id: 'ff_start_default', title: 'Start Focus (default)', contexts: ['action'] });
    chrome.contextMenus.create({ id: 'ff_stop', title: 'Stop Focus/Break', contexts: ['action'] });
  } catch (_) {}
});

chrome.runtime.onStartup?.addListener(async () => {
  console.log('[FocusFlow] onStartup');
  await updateBadge();
});

// Context menu and commands
chrome.contextMenus?.onClicked.addListener(async (info) => {
  if (info.menuItemId === 'ff_start_default') {
    const { [STORAGE_KEYS.settings]: s = DEFAULT_SETTINGS } = await getStorage([STORAGE_KEYS.settings]);
    await startFocus(s?.focusDefault || DEFAULT_SETTINGS.focusDefault);
  } else if (info.menuItemId === 'ff_stop') {
    await stopFocus(false);
  }
});

chrome.commands?.onCommand.addListener(async (command) => {
  if (command === 'ff_start_default') {
    const { [STORAGE_KEYS.settings]: s = DEFAULT_SETTINGS } = await getStorage([STORAGE_KEYS.settings]);
    await startFocus(s?.focusDefault || DEFAULT_SETTINGS.focusDefault);
  } else if (command === 'ff_stop') {
    await stopFocus(false);
  }
});
