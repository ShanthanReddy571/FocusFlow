// Popup script for FocusFlow

const $ = (id) => document.getElementById(id);
const minutesInput = $('minutes');
const startBtn = $('startBtn');
const stopBtn = $('stopBtn');
const statusEl = $('status');
const phaseNote = $('phaseNote');

function fmtStatus(running, endAt, phase) {
  if (!running || !endAt) return '';
  const ms = endAt - Date.now();
  const mins = Math.ceil(ms / 60000);
  const approx = Math.max(mins, 0);
  const label = phase === 'break' ? 'Break' : 'Running';
  return `${label} • ends in ~${approx} min`;
}

function refreshUI(state) {
  const { running = false, endAt = 0, phase = 'idle' } = state || {};
  const text = fmtStatus(running, endAt, phase);
  statusEl.textContent = text;
  statusEl.style.display = text ? 'block' : 'none';
  minutesInput.disabled = running;
  startBtn.disabled = running;
  stopBtn.disabled = !running;
  if (running) {
    phaseNote.textContent = phase === 'break' ? 'No blocking during breaks.' : 'Blocking enabled.';
    phaseNote.style.display = 'block';
  } else {
    phaseNote.textContent = '';
    phaseNote.style.display = 'none';
  }
}

startBtn.addEventListener('click', async () => {
  const mins = Math.max(1, Math.floor(Number(minutesInput.value) || 25));
  try {
    const resp = await chrome.runtime.sendMessage({ cmd: 'ff_start', mins });
    if (resp && resp.ok) {
      const state = await chrome.runtime.sendMessage({ cmd: 'ff_get_state' });
      if (state && state.ok) refreshUI(state);
    }
  } catch (e) {
    console.warn('FocusFlow start error:', e);
  }
});

stopBtn.addEventListener('click', async () => {
  try {
    const resp = await chrome.runtime.sendMessage({ cmd: 'ff_stop' });
    if (resp && resp.ok) {
      const state = await chrome.runtime.sendMessage({ cmd: 'ff_get_state' });
      if (state && state.ok) refreshUI(state);
    }
  } catch (e) {
    console.warn('FocusFlow stop error:', e);
  }
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'ff_state') {
    refreshUI(msg);
  }
});

document.addEventListener('DOMContentLoaded', async () => {
  minutesInput.value = '25';
  try {
    const resp = await chrome.runtime.sendMessage({ cmd: 'ff_get_state' });
    if (resp && resp.ok) refreshUI(resp);
  } catch (_) {}
});
