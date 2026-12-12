(() => {
  'use strict';

  const STORAGE_KEY = 'timingg-v1';
  const DEFAULT_ALERT_MINUTES = 5;
  const $ = (selector) => document.querySelector(selector);
  const browserTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const els = {
    settingsToggle: $('#settings-toggle'),
    settingsFields: $('#event-fields'),
    editLock: $('#edit-lock-button'),
    name: $('#event-name'),
    date: $('#event-date'),
    start: $('#event-start'),
    timeZone: $('#event-timezone'),
    alertMinutes: $('#alert-minutes'),
    list: $('#block-list'),
    empty: $('#empty-state'),
    total: $('#total-duration'),
    currentTime: $('#current-time'),
    clockPanel: $('.clock-panel'),
    clockEventName: $('#clock-event-name'),
    clockDate: $('#clock-date'),
    phase: $('#phase-label'),
    livePill: $('.live-pill'),
    activeName: $('#active-block-name'),
    activeLabel: $('#clock-heading'),
    position: $('#block-position'),
    countdown: $('#countdown'),
    countdownWrap: $('#countdown-wrap'),
    countdownLabel: $('#countdown-label'),
    progress: $('#block-progress'),
    progressFill: $('#progress-fill'),
    progressPercent: $('#progress-percent'),
    progressTitle: $('#progress-title'),
    elapsed: $('#elapsed-time'),
    totalClock: $('#total-time-clock'),
    endTime: $('#end-time'),
    notesCount: $('#notes-count'),
    notesCurrent: $('#notes-current'),
    notesNext: $('#notes-next'),
    compactCurrentNote: $('#compact-current-note'),
    blocksView: $('#blocks-view'),
    calendar: $('#calendar-content'),
    calendarScroll: $('#calendar-scroll'),
    calendarDayLabel: $('#calendar-day-label'),
    calendarNowLine: $('#calendar-now-line'),
    calendarView: $('#calendar-view'),
    notesView: $('#notes-view'),
    keepAwake: $('#keep-awake'),
    vibration: $('#vibration'),
    fullscreenButton: $('#fullscreen-button'),
    textPanel: $('#text-panel'),
    text: $('#timing-text'),
    toast: $('#toast'),
    status: $('#save-status'),
  };
  const supportsWakeLock = window.isSecureContext && typeof navigator.wakeLock?.request === 'function';
  const supportsVibration = typeof navigator.vibrate === 'function';
  const supportsFullscreen = (document.fullscreenEnabled !== false && typeof els.clockPanel.requestFullscreen === 'function')
    || typeof els.clockPanel.webkitRequestFullscreen === 'function';

  els.keepAwake.disabled = !supportsWakeLock;
  els.keepAwake.closest('.toggle-control').classList.toggle('is-disabled', !supportsWakeLock);
  if (!supportsWakeLock) els.keepAwake.closest('.toggle-control').title = 'A képernyő ébren tartását ez a böngésző nem támogatja.';
  els.vibration.disabled = !supportsVibration;
  els.vibration.closest('.toggle-control').classList.toggle('is-disabled', !supportsVibration);
  if (!supportsVibration) els.vibration.closest('.toggle-control').title = 'A rezgést ez a böngésző nem támogatja.';
  els.fullscreenButton.setAttribute('aria-disabled', String(!supportsFullscreen));
  els.fullscreenButton.classList.toggle('is-disabled', !supportsFullscreen);

  const localDate = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const localTime = (date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  const freshState = () => {
    const now = new Date();
    return {
      name: '',
      date: localDate(now),
      start: localTime(now),
      timeZone: browserTimeZone,
      alertMinutes: DEFAULT_ALERT_MINUTES,
      vibration: false,
      keepAwake: true,
      blocks: [],
    };
  };

  let state = loadState();
  let currentIndex = -1;
  let editingUnlocked = false;
  let editingNoteId = null;
  let rightNoteEditor = null;
  let previousActive = null;
  let previousAlert = null;
  let wakeLock = null;
  let wakeLockErrorShown = false;
  let vibrationErrorShown = false;
  let calendarView = 'calendar';
  let calendarDrag = null;
  let calendarSelection = null;
  let selectedCalendarBlocks = new Set();
  let toastTimer;
  let draggedId = null;

  function loadState() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved) return freshState();
      return normalizeState(JSON.parse(saved));
    } catch (error) {
      console.error('A mentett timing betöltése nem sikerült.', error);
      return freshState();
    }

  }

  function replaceInputDigit(input, event, digit, separators = [], preventAtEnd = false) {
    let position = input.selectionStart;
    if (position !== input.selectionEnd) return;
    if (separators.includes(position)) position++;
    if (position >= input.value.length) {
      if (preventAtEnd) event.preventDefault();
      return;
    }
    event.preventDefault();
    input.value = `${input.value.slice(0, position)}${digit}${input.value.slice(position + 1)}`;
    input.setSelectionRange(position + 1, position + 1);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function commitInputOnBlur(input) {
    input.dataset.committedValue = input.value;
    input.addEventListener('blur', () => {
      if (input.value !== input.dataset.committedValue) {
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
  }

  function attachNumericInput(input) {
    commitInputOnBlur(input);
    input.addEventListener('click', () => {
      if (input.value && input.selectionStart === input.value.length && input.selectionEnd === input.value.length) {
        input.setSelectionRange(0, 0);
      }
    });
    input.addEventListener('keydown', (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey || !/^\d$/.test(event.key) || !/^\d*$/.test(input.value)) return;
      replaceInputDigit(input, event, event.key);
    });
    input.addEventListener('beforeinput', (event) => {
      if (event.inputType !== 'insertText' || !/^\d$/.test(event.data || '') || !/^\d*$/.test(input.value)) return;
      replaceInputDigit(input, event, event.data);
    });
    input.addEventListener('input', () => {
      const digits = input.value.replace(/\D/g, '').slice(0, 4);
      if (input.value !== digits) input.value = digits;
    });
  }

  function normalizeState(value) {
    const base = freshState();
    if (!value || typeof value !== 'object') return base;
    return {
      ...base,
      name: typeof value.name === 'string' ? value.name.slice(0, 80) : base.name,
      date: isValidDate(value.date) ? value.date : base.date,
      start: isValidTime(value.start) ? value.start : base.start,
      timeZone: isValidTimeZone(value.timeZone) ? value.timeZone : base.timeZone,
      alertMinutes: validMinutes(value.alertMinutes) ? value.alertMinutes : DEFAULT_ALERT_MINUTES,
      vibration: value.vibration === true,
      keepAwake: value.keepAwake !== false,
      blocks: Array.isArray(value.blocks) ? value.blocks.slice(0, 80).map(normalizeBlock).filter(Boolean) : [],
    };
  }

  function normalizeBlock(value) {
    if (!value || typeof value !== 'object') return null;
    return {
      id: typeof value.id === 'string' && value.id ? value.id : makeId(),
      name: typeof value.name === 'string' ? value.name.slice(0, 100) : 'Új blokk',
      duration: validMinutes(value.duration) ? Number(value.duration) : 30,
      startTime: isValidTime(value.startTime) ? value.startTime : '',
      startDayOffset: Number.isInteger(value.startDayOffset) && Math.abs(value.startDayOffset) <= 1000 ? value.startDayOffset : null,
      deadline: isValidTime(value.deadline) ? value.deadline : '',
      notes: typeof value.notes === 'string' ? value.notes.slice(0, 2000) : '',
    };
  }

  function isValidDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const [year, month, day] = value.split('-').map(Number);
    const parsed = new Date(Date.UTC(year, month - 1, day));
    return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
  }

  function attachDateInput(input) {
    commitInputOnBlur(input);
    input.addEventListener('click', () => {
      if (input.selectionStart === input.value.length && input.selectionEnd === input.value.length) {
        input.setSelectionRange(0, 0);
      }
    });
    input.addEventListener('keydown', (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey || !/^\d$/.test(event.key) || !/^\d{4}-\d{2}-\d{2}$/.test(input.value)) return;
      replaceInputDigit(input, event, event.key, [4, 7], true);
    });
    input.addEventListener('beforeinput', (event) => {
      if (event.inputType !== 'insertText' || !/^\d$/.test(event.data || '') || !/^\d{4}-\d{2}-\d{2}$/.test(input.value)) return;
      replaceInputDigit(input, event, event.data, [4, 7], true);
    });
    input.addEventListener('input', () => {
      const digits = input.value.replace(/\D/g, '').slice(0, 8);
      const formatted = digits.length > 6
        ? `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6)}`
        : digits.length > 4 ? `${digits.slice(0, 4)}-${digits.slice(4)}` : digits;
      if (input.value !== formatted) input.value = formatted;
    });
  }

  function isValidTime(value) {
    return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  }

  function attachTimeInput(input) {
    commitInputOnBlur(input);
    input.addEventListener('click', () => {
      if (input.selectionStart === input.value.length && input.selectionEnd === input.value.length) {
        input.setSelectionRange(0, 0);
      }
    });
    input.addEventListener('keydown', (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey || !/^\d$/.test(event.key) || !/^\d{2}:\d{2}$/.test(input.value)) return;
      replaceInputDigit(input, event, event.key, [2], true);
    });
    input.addEventListener('beforeinput', (event) => {
      if (event.inputType !== 'insertText' || !/^\d$/.test(event.data || '') || !/^\d{2}:\d{2}$/.test(input.value)) return;
      replaceInputDigit(input, event, event.data, [2], true);
    });
    input.addEventListener('input', () => {
      const digits = input.value.replace(/\D/g, '').slice(0, 4);
      const formatted = digits.length > 2
        ? `${digits.slice(0, 2)}:${digits.slice(2)}`
        : digits.length === 2 ? `${digits}:` : digits;
      if (input.value !== formatted) input.value = formatted;
    });
  }

  function validMinutes(value) {
    return Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 1440;
  }

  function isValidTimeZone(value) {
    if (typeof value !== 'string' || !value) return false;
    try {
      new Intl.DateTimeFormat('en', { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }

  function makeId() {
    return globalThis.crypto?.randomUUID?.() || `b-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      els.status.innerHTML = '<span class="status-dot"></span> Mentve ezen az eszközön';
    } catch (error) {
      console.error('A timing mentése nem sikerült.', error);
      els.status.innerHTML = '<span class="status-dot" style="background:var(--red)"></span> Nem sikerült menteni';
      showToast('A böngésző nem tudta elmenteni a timingot.');
    }
  }

  function showToast(message) {
    els.toast.textContent = message;
    els.toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('is-visible'), 2800);
  }

  function resizeNoteTextarea(textarea) {
    if (!textarea) return;
    textarea.style.height = 'auto';
    const maxHeight = Number.parseFloat(getComputedStyle(textarea).maxHeight);
    textarea.style.height = `${Math.min(textarea.scrollHeight, Number.isFinite(maxHeight) ? maxHeight : textarea.scrollHeight)}px`;
  }

  els.keepAwake.closest('.toggle-control').addEventListener('click', (event) => {
    if (supportsWakeLock) return;
    event.preventDefault();
    showToast('A képernyő ébren tartását ez a böngésző nem támogatja.');
  });
  els.vibration.closest('.toggle-control').addEventListener('click', (event) => {
    if (supportsVibration) return;
    event.preventDefault();
    showToast('A rezgést ez a böngésző nem támogatja.');
  });

  function render() {
    els.name.value = state.name;
    els.date.value = state.date;
    els.date.dataset.committedValue = state.date;
    els.start.value = state.start;
    els.start.dataset.committedValue = state.start;
    els.timeZone.value = state.timeZone;
    els.alertMinutes.value = state.alertMinutes;
    els.alertMinutes.dataset.committedValue = String(state.alertMinutes);
    els.keepAwake.checked = supportsWakeLock && state.keepAwake;
    els.vibration.checked = supportsVibration && state.vibration;
    updateEditLockButton();
    renderBlocks();
    renderCalendar();
    tick();
    updateNotes();
    updateWakeLock();
  }

  function updateEditLockButton() {
    const locked = !editingUnlocked;
    els.editLock.setAttribute('aria-label', locked ? 'Szerkesztés zárolva' : 'Szerkesztés engedélyezve');
    els.editLock.title = locked ? 'Szerkesztés feloldása' : 'Szerkesztés zárolása';
    els.editLock.setAttribute('aria-pressed', String(locked));
    els.editLock.classList.toggle('is-unlocked', editingUnlocked);
    els.editLock.innerHTML = locked
      ? '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4" y="9" width="12" height="9" rx="2"/><path d="M6.5 9V6a3.5 3.5 0 0 1 7 0v3"/></svg>'
      : '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4" y="9" width="12" height="9" rx="2"/><path d="M6.5 9V6a3.5 3.5 0 0 1 6-2.5M13 3.5v4"/></svg>';
    $('#add-block').disabled = !editingUnlocked;
    $('#add-block-wide').disabled = !editingUnlocked;
    $('#empty-add').disabled = !editingUnlocked;
  }

  function renderBlocks() {
    const schedule = getSchedule();
    els.list.replaceChildren();
    state.blocks.forEach((block, index) => {
      if (index > 0 && schedule[index].start > schedule[index - 1].end) {
        const gap = document.createElement('li');
        gap.className = 'block-gap';
        gap.setAttribute('aria-hidden', 'true');
        els.list.append(gap);
      }
      const item = document.createElement('li');
      item.className = 'block-card';
      item.dataset.id = block.id;
      item.dataset.index = String(index);
      item.draggable = editingUnlocked;
      item.classList.toggle('is-editable', editingUnlocked);
      const startTime = schedule[index] ? formatTime(schedule[index].start) : block.startTime;
      const endTime = schedule[index] ? formatTime(schedule[index].end) : block.deadline;
      const duration = schedule[index]
        ? formatBlockDuration((schedule[index].end - schedule[index].start) / 1000)
        : formatBlockDuration(block.duration * 60);
      const durationMinutes = schedule[index]
        ? Math.round((schedule[index].end - schedule[index].start) / 60_000)
        : block.duration;
      const name = editingUnlocked
        ? `<input class="block-name-input" type="text" maxlength="100" aria-label="Blokk neve" value="${escapeHtml(block.name)}" placeholder="Blokk neve">`
        : `<span class="block-name">${escapeHtml(block.name || 'Névtelen blokk')}</span>`;
      const noteButton = `<button class="note-edit-button${block.notes.trim() ? ' has-note' : ''}" type="button" aria-label="Jegyzet szerkesztése" title="Jegyzet szerkesztése">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4.5h12a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H9l-4.5 3v-3.1A1.5 1.5 0 0 1 3 13V6a1.5 1.5 0 0 1 1-1.5Z"/></svg>
      </button>`;
      const setlistMarkup = `
        <div class="block-time-column">
          <input class="text-input time-input block-start" type="text" inputmode="numeric" maxlength="5" pattern="(?:[01]\\d|2[0-3]):[0-5]\\d" placeholder="ÓÓ:PP" autocomplete="off" value="${escapeHtml(startTime || '')}" aria-label="Blokk kezdési ideje" ${editingUnlocked ? '' : 'readonly'}>
          <input class="text-input time-input block-deadline" type="text" inputmode="numeric" maxlength="5" pattern="(?:[01]\\d|2[0-3]):[0-5]\\d" placeholder="ÓÓ:PP" autocomplete="off" value="${escapeHtml(endTime || '')}" aria-label="Blokk végének időpontja" ${editingUnlocked ? '' : 'readonly'}>
        </div>
        <span class="block-accent" aria-hidden="true"></span>
        <div class="block-main">
          <div class="block-title-row">
            ${name}
            ${noteButton}
          </div>
          <div class="block-meta">
            <span class="block-duration">${duration}</span>
          </div>
          ${editingNoteId === block.id ? `<textarea class="block-note-input" maxlength="2000" rows="2" aria-label="Blokk jegyzete" placeholder="Jegyzet, színpadi instrukció...">${escapeHtml(block.notes)}</textarea>` : ''}
        </div>`;
      const editorMarkup = `
        <div class="block-card-top">
          <span class="drag-handle" aria-label="Húzd a blokk átrendezéséhez" title="Húzd az átrendezéshez">⠿</span>
          <input class="block-name-input" type="text" maxlength="100" aria-label="Blokk neve" value="${escapeHtml(block.name)}" placeholder="Blokk neve">
          ${noteButton}
          <div class="block-order">
            <button class="order-button move-up" type="button" aria-label="Mozgatás felfelé" title="Mozgatás felfelé" ${index === 0 ? 'disabled' : ''}>↑</button>
            <button class="order-button move-down" type="button" aria-label="Mozgatás lefelé" title="Mozgatás lefelé" ${index === state.blocks.length - 1 ? 'disabled' : ''}>↓</button>
            <button class="delete-button" type="button" aria-label="Blokk törlése" title="Blokk törlése">×</button>
          </div>
        </div>
        <div class="block-fields">
          <label class="block-field"><span>Kezdés</span>
            <input class="text-input time-input block-start" type="text" inputmode="numeric" maxlength="5" pattern="(?:[01]\\d|2[0-3]):[0-5]\\d" placeholder="ÓÓ:PP" autocomplete="off" value="${escapeHtml(startTime || '')}" aria-label="Blokk kezdési ideje">
          </label>
          <label class="block-field"><span>Vége</span>
            <input class="text-input time-input block-deadline" type="text" inputmode="numeric" maxlength="5" pattern="(?:[01]\\d|2[0-3]):[0-5]\\d" placeholder="ÓÓ:PP" autocomplete="off" value="${escapeHtml(endTime || '')}" aria-label="Blokk végének időpontja">
          </label>
          <label class="block-field"><span>Időtartam (perc)</span><input class="text-input block-duration-input" type="text" value="${durationMinutes}" aria-label="Számolt időtartam percben" readonly></label>
        </div>
        <textarea class="block-note-input" maxlength="2000" rows="3" aria-label="Blokk jegyzete" placeholder="Jegyzet, színpadi instrukció...">${escapeHtml(block.notes)}</textarea>
        <div class="block-schedule">${schedule[index] ? `${formatTime(schedule[index].start)} → ${formatTime(schedule[index].end)}` : 'Tervezett idő · —'}</div>`;
      item.classList.toggle('is-editor-card', editingUnlocked);
      item.innerHTML = editingUnlocked ? editorMarkup : setlistMarkup;
      item.querySelectorAll('.time-input').forEach(attachTimeInput);
      item.addEventListener('input', onBlockInput);
      item.addEventListener('change', onBlockInput);
      item.querySelector('.note-edit-button').addEventListener('click', () => {
        if (editingUnlocked) {
          item.querySelector('.block-note-input')?.focus();
          return;
        }
        editingNoteId = editingNoteId === block.id ? null : block.id;
        renderBlocks();
        if (editingNoteId) {
          [...els.list.querySelectorAll('.block-card')].find((card) => card.dataset.id === block.id)
            ?.querySelector('.block-note-input')?.focus();
        }
      });
      if (editingUnlocked) {
        item.querySelector('.delete-button').addEventListener('click', () => {
          freezeSchedule(getSchedule());
          state.blocks.splice(index, 1);
          if (editingNoteId === block.id) editingNoteId = null;
          persist();
          render();
        });
        item.querySelector('.move-up').addEventListener('click', () => moveBlock(index, index - 1));
        item.querySelector('.move-down').addEventListener('click', () => moveBlock(index, index + 1));
      }
      item.addEventListener('dragstart', (event) => {
        draggedId = block.id;
        item.classList.add('is-dragging');
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', block.id);
      });
      item.addEventListener('dragend', () => {
        draggedId = null;
        item.classList.remove('is-dragging');
        document.querySelectorAll('.block-card.drag-over').forEach((card) => card.classList.remove('drag-over'));
      });
      item.addEventListener('dragover', (event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        item.classList.add('drag-over');
      });
      item.addEventListener('dragleave', () => item.classList.remove('drag-over'));
      item.addEventListener('drop', (event) => {
        event.preventDefault();
        item.classList.remove('drag-over');
        const from = state.blocks.findIndex((entry) => entry.id === (draggedId || event.dataTransfer.getData('text/plain')));
        const to = state.blocks.findIndex((entry) => entry.id === block.id);
        if (from >= 0 && to >= 0 && from !== to) moveBlock(from, to);
      });
      els.list.append(item);
      resizeNoteTextarea(item.querySelector('.block-note-input'));
    });
    updateCardHighlights();
    els.empty.hidden = state.blocks.length > 0;
    $('#add-block-wide').hidden = state.blocks.length === 0;
    $('.list-hint').hidden = editingUnlocked && state.blocks.length < 2;
    $('.list-hint').textContent = editingUnlocked
      ? 'Húzd a blokkokat az átrendezéshez, vagy használd a nyilakat.'
      : 'Szerkesztéshez oldd fel a zárolást; a jegyzeteket külön szerkesztheted.';
    const firstStart = schedule.reduce((earliest, item) => !earliest || item.start < earliest ? item.start : earliest, null);
    const lastEnd = schedule.reduce((latest, item) => !latest || item.end > latest ? item.end : latest, null);
    const totalSeconds = firstStart && lastEnd ? Math.max(0, (lastEnd - firstStart) / 1000) : 0;
    els.total.textContent = `${Math.ceil(totalSeconds / 60)} perc`;
  }

  function onBlockInput(event) {
    const item = event.currentTarget;
    const block = state.blocks.find((entry) => entry.id === item.dataset.id);
    if (!block) return;
    if (event.target.matches('.block-start, .block-deadline') && event.type !== 'change') return;
    if (event.target.matches('.block-name-input')) block.name = event.target.value.slice(0, 100);
    if (event.target.matches('.block-start')) {
      if (!isValidTime(event.target.value)) {
        const index = state.blocks.indexOf(block);
        const current = getSchedule()[index];
        event.target.value = current ? formatTime(current.start) : block.startTime;
        event.target.dataset.committedValue = event.target.value;
        showToast('Adj meg érvényes időpontot ÓÓ:PP formátumban, például 14:30.');
        return;
      }
      const index = state.blocks.indexOf(block);
      const currentSchedule = getSchedule();
      const current = currentSchedule[index];
      freezeSchedule(currentSchedule);
      block.startTime = event.target.value;
      event.target.dataset.committedValue = event.target.value;
      if (current) {
        block.deadline = formatTime(current.end);
        const updated = getSchedule()[index];
        if (updated) block.duration = Math.round((updated.end - updated.start) / 60_000);
      }
    }
    if (event.target.matches('.block-deadline')) {
      const index = state.blocks.indexOf(block);
      const currentSchedule = getSchedule();
      const current = currentSchedule[index];
      if (event.target.value && !isValidTime(event.target.value)) {
        event.target.value = current ? formatTime(current.end) : block.deadline;
        event.target.dataset.committedValue = event.target.value;
        showToast('Adj meg érvényes időpontot ÓÓ:PP formátumban, például 15:30.');
        return;
      }
      freezeSchedule(currentSchedule);
      block.deadline = event.target.value;
      event.target.dataset.committedValue = event.target.value;
      if (current && isValidTime(block.deadline)) {
        const updated = getSchedule()[index];
        if (updated) block.duration = Math.round((updated.end - updated.start) / 60_000);
      }
    }
    if (event.target.matches('.block-note-input')) {
      resizeNoteTextarea(event.target);
      block.notes = event.target.value.slice(0, 2000);
      item.querySelector('.note-edit-button').classList.toggle('has-note', Boolean(block.notes.trim()));
    }
    persist();
    if (event.target.matches('.block-start, .block-deadline')) render();
    else {
      const index = state.blocks.indexOf(block);
      const heading = item.querySelector('.block-name-input');
      if (index === currentIndex && heading) els.activeName.textContent = heading.value || 'Névtelen blokk';
      updateNotes();
    }
  }

  function moveBlock(from, to) {
    if (to < 0 || to >= state.blocks.length) return;
    const [block] = state.blocks.splice(from, 1);
    state.blocks.splice(to, 0, block);
    persist();
    render();
  }

  function getSchedule() {
    if (!state.date || !state.start) return [];
    let cursor = zonedDateTime(state.date, state.start, state.timeZone);
    return state.blocks.map((block, index) => {
      let start = new Date(cursor);
      if (block.startTime && Number.isInteger(block.startDayOffset)) {
        start = zonedDateTime(addCalendarDays(state.date, block.startDayOffset), block.startTime, state.timeZone);
      } else if (block.startTime) {
        const cursorDate = dateInTimeZone(cursor, state.timeZone);
        start = zonedDateTime(cursorDate, block.startTime, state.timeZone);
        if (index > 0 && start < cursor && dateInTimeZone(start, state.timeZone) === cursorDate) {
          start = zonedDateTime(addCalendarDays(cursorDate, 1), block.startTime, state.timeZone);
        }
      }
      let end;
      if (block.deadline) {
        const startDate = dateInTimeZone(start, state.timeZone);
        end = zonedDateTime(startDate, block.deadline, state.timeZone);
        if (end <= start) end = zonedDateTime(addCalendarDays(startDate, 1), block.deadline, state.timeZone);
      } else {
        end = new Date(start.getTime() + block.duration * 60_000);
      }
      const scheduleBlock = { start, end };
      cursor = end;
      return scheduleBlock;
    });
  }

  function freezeSchedule(schedule) {
    state.blocks.forEach((block, index) => {
      const item = schedule[index];
      if (!item) return;
      setBlockTiming(block, item.start, item.end);
    });
  }

  function sortBlocksBySchedule() {
    const schedule = getSchedule();
    const starts = new Map(state.blocks.map((block, index) => [block.id, schedule[index].start]));
    state.blocks.sort((a, b) => starts.get(a.id) - starts.get(b.id));
  }

  function setBlockTiming(block, start, end) {
    block.startTime = formatTime(start);
    block.startDayOffset = calendarDayOffset(dateInTimeZone(start, state.timeZone), state.date);
    block.deadline = formatTime(end);
    block.duration = Math.round((end - start) / 60_000);
  }

  function tick() {
    const nowTime = new Date();
    els.currentTime.textContent = new Intl.DateTimeFormat('hu-HU', { timeZone: state.timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(nowTime);
    els.clockEventName.textContent = state.name;
    els.clockEventName.hidden = !state.name;
    els.clockDate.textContent = new Intl.DateTimeFormat('hu-HU', { timeZone: state.timeZone, weekday: 'short', month: 'short', day: 'numeric' }).format(nowTime).replace(/\.$/, '');
    const schedule = getSchedule();
    const start = schedule.reduce((earliest, block) => !earliest || block.start < earliest ? block.start : earliest, null);
    const end = schedule.reduce((latest, block) => !latest || block.end > latest ? block.end : latest, null);
    els.endTime.textContent = end ? formatDateTime(end) : '—';

    let active = -1;
    if (start && end && nowTime >= start && nowTime < end) {
      active = schedule.reduce((current, block, index) => nowTime >= block.start && nowTime < block.end ? index : current, -1);
    }
    const next = active < 0 ? schedule.findIndex((block) => nowTime < block.start) : -1;
    let progress = 0;
    let progressState = 'idle';

    if (active >= 0) {
      const block = state.blocks[active];
      const item = schedule[active];
      const durationSeconds = Math.max(0, (item.end - item.start) / 1000);
      const blockElapsed = Math.max(0, (nowTime - item.start) / 1000);
      const remaining = Math.max(0, Math.ceil((item.end - nowTime) / 1000));
      els.elapsed.textContent = formatDuration(blockElapsed);
      els.totalClock.textContent = formatDuration(durationSeconds);
      const alertSeconds = state.alertMinutes * 60;
      progress = Math.min(100, Math.max(0, (blockElapsed / durationSeconds) * 100));
      const colorState = remaining <= alertSeconds ? 'red' : progress >= (2 / 3) * 100 ? 'orange' : 'green';
      els.activeLabel.textContent = 'MOST FUTÓ BLOKK';
      els.activeName.textContent = block.name || 'Névtelen blokk';
      els.position.textContent = `BLOKK ${active + 1} / ${state.blocks.length}  ·  VÉGE ${formatTime(item.end)}`;
      els.countdown.textContent = formatClockCountdown(remaining);
      els.countdownLabel.textContent = 'HÁTRALÉVŐ IDŐ';
      els.countdownWrap.dataset.state = colorState;
      els.phase.textContent = 'ÉLŐ';
      els.livePill.classList.remove('is-waiting', 'is-ready', 'is-finished');
      els.livePill.classList.add('is-running');
      progressState = colorState;
      els.progressTitle.textContent = 'AKTUÁLIS BLOKK';
      checkAlerts(block.id, remaining, alertSeconds);
    } else if (next >= 0) {
      const waitStart = next > 0
        ? schedule[next - 1].end
        : zonedDateTime(state.date, state.start, state.timeZone);
      const waitDuration = Math.max(0, (schedule[next].start - waitStart) / 1000);
      const waitElapsed = Math.min(waitDuration, Math.max(0, (nowTime - waitStart) / 1000));
      const secondsUntilNext = Math.max(0, Math.ceil((schedule[next].start - nowTime) / 1000));
      els.elapsed.textContent = formatDuration(waitElapsed);
      els.totalClock.textContent = formatDuration(waitDuration);
      progress = waitDuration > 0 ? Math.min(100, (waitElapsed / waitDuration) * 100) : 0;
      progressState = secondsUntilNext <= state.alertMinutes * 60 ? 'red' : progress >= (2 / 3) * 100 ? 'orange' : 'waiting';
      els.progressTitle.textContent = 'KÖVETKEZŐ BLOKKIG';
      els.activeLabel.textContent = 'KÖVETKEZŐ BLOKK';
      els.activeName.textContent = state.blocks[next].name || 'Névtelen blokk';
      els.position.textContent = `${formatTime(schedule[next].start)}-kor kezdődik`;
      els.countdown.textContent = formatClockCountdown(secondsUntilNext);
      els.countdownLabel.textContent = 'KEZDÉSIG';
      els.countdownWrap.dataset.state = secondsUntilNext <= state.alertMinutes * 60 ? 'red' : 'waiting';
      els.phase.textContent = 'SZÜNET';
      els.livePill.classList.remove('is-running', 'is-ready', 'is-finished');
      els.livePill.classList.add('is-waiting');
      if (previousActive && previousActive !== 'finished' && state.vibration && supportsVibration) requestVibration([250, 100, 250]);
      previousAlert = null;
      previousActive = null;
    } else if (schedule.length && end && nowTime >= end) {
      const lastBlock = schedule.reduce((latest, block) => block.end > latest.end ? block : latest, schedule[0]);
      const lastDuration = Math.max(0, (lastBlock.end - lastBlock.start) / 1000);
      els.elapsed.textContent = formatDuration(lastDuration);
      els.totalClock.textContent = formatDuration(lastDuration);
      if (previousActive && previousActive !== 'finished' && state.vibration && supportsVibration) requestVibration([250, 100, 250]);
      els.activeLabel.textContent = 'A TIMING VÉGET ÉRT';
      els.activeName.textContent = state.name || 'Köszönjük!';
      els.position.textContent = 'Minden blokk lefutott';
      els.countdown.textContent = '00:00';
      els.countdownLabel.textContent = 'LEZÁRVA';
      els.countdownWrap.dataset.state = 'idle';
      els.phase.textContent = 'VÉGE';
      els.progressTitle.textContent = 'AKTUÁLIS BLOKK';
      els.livePill.classList.remove('is-running', 'is-waiting', 'is-ready');
      els.livePill.classList.add('is-finished');
      previousAlert = null;
      previousActive = 'finished';
    } else {
      els.elapsed.textContent = formatDuration(0);
      els.totalClock.textContent = formatDuration(0);
      els.activeLabel.textContent = 'KÖVETKEZŐ BLOKK';
      els.activeName.textContent = state.blocks.length ? 'Készen áll' : 'Állítsd össze a timingot';
      els.position.textContent = state.blocks.length ? `Kezdés · ${state.start} · ${state.date}` : 'A pontos idő alapján követi a menetrendet';
      els.countdown.textContent = '00:00';
      els.countdownLabel.textContent = 'HÁTRALÉVŐ IDŐ';
      els.countdownWrap.dataset.state = 'idle';
      els.phase.textContent = 'SZÜNET';
      els.livePill.classList.remove('is-running', 'is-waiting', 'is-finished');
      els.livePill.classList.add('is-ready');
      els.progressTitle.textContent = 'AKTUÁLIS BLOKK';
      previousAlert = null;
      previousActive = null;
    }

    els.progressFill.style.width = `${progress}%`;
    els.progressPercent.textContent = `${Math.floor(progress)}%`;
    els.progress.setAttribute('aria-valuenow', String(Math.floor(progress)));
    els.progress.setAttribute('aria-label', els.progressTitle.textContent === 'KÖVETKEZŐ BLOKKIG'
      ? 'A várakozás eltelt ideje'
      : 'Az aktuális blokk eltelt ideje');
    els.progress.dataset.state = progressState;
    els.countdownWrap.dataset.long = els.countdown.textContent.split(':').length === 3 ? 'true' : 'false';
    if (active !== currentIndex) {
      currentIndex = active;
      updateCardHighlights();
      updateNotes();
    } else if (!els.notesCurrent.childElementCount && els.notesNext.childElementCount === 0) {
      updateNotes();
    }
    if (!state.blocks.length) updateNotes();
    updateCalendarNowLine(nowTime);
  }

  function requestVibration(pattern) {
    const accepted = navigator.vibrate(pattern);
    if (accepted) {
      vibrationErrorShown = false;
    } else if (!vibrationErrorShown) {
      showToast('A böngésző nem engedélyezte a rezgést.');
      vibrationErrorShown = true;
    }
    return accepted;
  }

  function checkAlerts(blockId, remaining, alertSeconds) {
    if (previousActive && previousActive !== blockId && previousActive !== 'finished' && state.vibration && supportsVibration) requestVibration([250, 100, 250]);
    if (state.vibration && supportsVibration && alertSeconds > 0 && remaining <= alertSeconds && previousAlert !== blockId) {
      requestVibration(250);
      previousAlert = blockId;
    }
    previousActive = blockId;
    if (remaining > alertSeconds) previousAlert = null;
  }

  function updateCardHighlights() {
    const schedule = getSchedule();
    const nowTime = new Date();
    [...els.list.querySelectorAll('.block-card')].forEach((item) => {
      const index = Number(item.dataset.index);
      item.classList.toggle('is-current', index === currentIndex);
      item.classList.toggle('is-past', Boolean(schedule[index] && nowTime >= schedule[index].end));
    });
    [...els.calendar.querySelectorAll('.calendar-block')].forEach((item) => {
      item.classList.toggle('is-current', Number(item.dataset.index) === currentIndex);
    });
  }

  function updateNotes() {
    const schedule = getSchedule();
    const nowTime = new Date();
    const finishedIndex = currentIndex < 0
      ? schedule.reduce((last, block, index) => nowTime >= block.end && (last < 0 || block.end >= schedule[last].end) ? index : last, -1)
      : -1;
    const noteIndex = currentIndex >= 0 ? currentIndex : finishedIndex;
    const noteBlock = noteIndex >= 0 ? state.blocks[noteIndex] : null;
    const noteSchedule = noteIndex >= 0 ? schedule[noteIndex] : null;
    const nextIndex = currentIndex >= 0 ? currentIndex + 1 : schedule.findIndex((block) => nowTime < block.start);
    const nextBlock = nextIndex >= 0 ? state.blocks[nextIndex] : null;
    const nextSchedule = nextIndex >= 0 ? schedule[nextIndex] : null;
    const inPause = currentIndex < 0 && noteIndex >= 0 && nextIndex >= 0;
    const noteTag = currentIndex >= 0 ? 'JELENLEGI' : inPause ? 'SZÜNET' : 'LEFUTOTT';
    const compactBlock = inPause ? nextBlock : noteBlock;
    const compactSchedule = inPause ? nextSchedule : noteSchedule;
    const compactClass = inPause ? 'next-note' : 'current-note';
    const compactTag = inPause ? 'KÖVETKEZŐ' : noteTag;
    const editorBlock = rightNoteEditor?.location === 'notes-current'
      ? noteBlock
      : rightNoteEditor?.location === 'compact-current-note' ? compactBlock
      : rightNoteEditor?.location === 'notes-next' ? nextBlock : null;
    if (rightNoteEditor && editorBlock?.id !== rightNoteEditor.blockId) rightNoteEditor = null;
    els.notesCurrent.innerHTML = noteBlock
      ? noteCard(noteBlock, noteSchedule, `current-note${inPause ? ' is-paused' : ''}`, noteTag, 'notes-current')
      : '<p class="note-empty">Jelenleg nincs futó produkció.</p>';
    els.notesNext.innerHTML = nextBlock
      ? noteCard(nextBlock, nextSchedule, 'next-note', 'KÖVETKEZŐ', 'notes-next')
      : '<p class="note-empty">Nincs következő produkció.</p>';
    els.compactCurrentNote.innerHTML = compactBlock
      ? noteCard(compactBlock, compactSchedule, compactClass, compactTag, 'compact-current-note')
      : '';
    els.notesCount.textContent = String((noteBlock ? 1 : 0) + (nextBlock ? 1 : 0));
  }

  function noteCard(block, schedule, className, tag, location) {
    const isEditing = rightNoteEditor?.blockId === block.id && rightNoteEditor.location === location;
    const noteMarkup = isEditing
      ? `<textarea class="right-note-input" maxlength="2000" rows="3" aria-label="${escapeHtml(block.name || 'Blokk')} jegyzete" placeholder="Ehhez a blokkhoz még nincs jegyzet.">${escapeHtml(block.notes)}</textarea><button class="note-edit-done" type="button">Kész</button>`
      : `<p class="note-text">${block.notes ? escapeHtml(block.notes) : 'Ehhez a blokkhoz még nincs jegyzet.'}</p>`;
    return `<article class="note-card ${className}${isEditing ? ' is-editing' : ''}" data-block-id="${escapeHtml(block.id)}" title="Dupla kattintással szerkeszthető">
      <div class="note-card-heading">
        <div><div class="note-card-tag">${tag}</div><h3>${escapeHtml(block.name || 'Névtelen blokk')}</h3></div>
        <span class="note-time">${schedule ? `${formatTime(schedule.start)}–${formatTime(schedule.end)}` : ''}</span>
      </div>
      ${noteMarkup}
    </article>`;
  }

  [els.notesCurrent, els.notesNext, els.compactCurrentNote].forEach((container) => {
    container.addEventListener('dblclick', (event) => {
      const card = event.target.closest('.note-card');
      if (!card || event.target.closest('.right-note-input, .note-edit-done')) return;
      const blockId = card.dataset.blockId;
      rightNoteEditor = { blockId, location: container.id };
      updateNotes();
      const textarea = [...container.querySelectorAll('.note-card')].find((item) => item.dataset.blockId === blockId)
        ?.querySelector('.right-note-input');
      resizeNoteTextarea(textarea);
      textarea?.focus();
    });
    container.addEventListener('input', (event) => {
      if (!event.target.matches('.right-note-input')) return;
      const card = event.target.closest('.note-card');
      const block = state.blocks.find((item) => item.id === card.dataset.blockId);
      if (!block) return;
      resizeNoteTextarea(event.target);
      block.notes = event.target.value.slice(0, 2000);
      persist();
      const blockCard = [...els.list.querySelectorAll('.block-card')].find((item) => item.dataset.id === block.id);
      blockCard?.querySelector('.note-edit-button')?.classList.toggle('has-note', Boolean(block.notes.trim()));
    });
    container.addEventListener('click', (event) => {
      if (!event.target.closest('.note-edit-done')) return;
      rightNoteEditor = null;
      updateNotes();
    });
    container.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !event.target.matches('.right-note-input')) return;
      rightNoteEditor = null;
      updateNotes();
    });
  });

  function updateCalendarSelectionClasses() {
    els.calendar.querySelectorAll('.calendar-block').forEach((card) => {
      card.classList.toggle('is-selected', selectedCalendarBlocks.has(card.dataset.id));
    });
  }

  function updateCalendarMarquee(event) {
    if (!calendarSelection || calendarSelection.pointerId !== event.pointerId) return;
    const bounds = els.calendar.getBoundingClientRect();
    const endX = Math.max(0, Math.min(els.calendar.clientWidth, event.clientX - bounds.left));
    const endY = Math.max(0, Math.min(els.calendar.clientHeight, event.clientY - bounds.top));
    const left = Math.min(calendarSelection.startX, endX);
    const top = Math.min(calendarSelection.startY, endY);
    const width = Math.abs(endX - calendarSelection.startX);
    const height = Math.abs(endY - calendarSelection.startY);
    if (width + height < 6) return;
    calendarSelection.moved = true;
    if (!calendarSelection.box) {
      calendarSelection.box = document.createElement('div');
      calendarSelection.box.className = 'calendar-selection-box';
      calendarSelection.box.setAttribute('aria-hidden', 'true');
      els.calendar.append(calendarSelection.box);
    }
    calendarSelection.box.style.left = `${left}px`;
    calendarSelection.box.style.top = `${top}px`;
    calendarSelection.box.style.width = `${width}px`;
    calendarSelection.box.style.height = `${height}px`;
    const selected = new Set(calendarSelection.baseSelection);
    els.calendar.querySelectorAll('.calendar-block').forEach((card) => {
      const cardRight = card.offsetLeft + card.offsetWidth;
      const cardBottom = card.offsetTop + card.offsetHeight;
      if (card.offsetLeft < left + width && cardRight > left && card.offsetTop < top + height && cardBottom > top) {
        selected.add(card.dataset.id);
      }
    });
    selectedCalendarBlocks = selected;
    updateCalendarSelectionClasses();
  }

  els.calendar.addEventListener('pointerdown', (event) => {
    if (!editingUnlocked || event.button !== 0 || event.target.closest('.calendar-block')) return;
    const bounds = els.calendar.getBoundingClientRect();
    calendarSelection = {
      pointerId: event.pointerId,
      startX: Math.max(0, Math.min(els.calendar.clientWidth, event.clientX - bounds.left)),
      startY: Math.max(0, Math.min(els.calendar.clientHeight, event.clientY - bounds.top)),
      additive: event.shiftKey,
      baseSelection: event.shiftKey ? new Set(selectedCalendarBlocks) : new Set(),
      moved: false,
      box: null,
    };
    els.calendar.classList.add('is-selecting');
    event.preventDefault();
    els.calendar.setPointerCapture(event.pointerId);
  });
  els.calendar.addEventListener('pointermove', updateCalendarMarquee);
  els.calendar.addEventListener('pointerup', (event) => {
    if (!calendarSelection || calendarSelection.pointerId !== event.pointerId) return;
    if (!calendarSelection.moved && !calendarSelection.additive) selectedCalendarBlocks = new Set();
    calendarSelection.box?.remove();
    calendarSelection = null;
    els.calendar.classList.remove('is-selecting');
    updateCalendarSelectionClasses();
  });
  els.calendar.addEventListener('pointercancel', (event) => {
    if (!calendarSelection || calendarSelection.pointerId !== event.pointerId) return;
    selectedCalendarBlocks = calendarSelection.baseSelection;
    calendarSelection.box?.remove();
    calendarSelection = null;
    els.calendar.classList.remove('is-selecting');
    updateCalendarSelectionClasses();
  });

  function renderCalendar() {
    const schedule = getSchedule();
    const previousScrollTop = els.calendarScroll.scrollTop;
    const startOfDay = zonedDateTime(state.date, '00:00', state.timeZone);
    const lastEnd = schedule.reduce((latest, item) => item.end > latest ? item.end : latest, new Date(startOfDay.getTime() + 24 * 60 * 60_000));
    const hours = Math.max(24, Math.min(48, Math.ceil((lastEnd - startOfDay) / 3_600_000)));
    const blockIds = new Set(state.blocks.map((block) => block.id));
    selectedCalendarBlocks = new Set([...selectedCalendarBlocks].filter((id) => blockIds.has(id)));
    const dateLabel = new Intl.DateTimeFormat('hu-HU', { timeZone: state.timeZone, weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }).format(startOfDay);
    els.calendarDayLabel.textContent = dateLabel;
    $('.calendar-hint').textContent = editingUnlocked
      ? 'Üres területen húzva blokkokat jelölhetsz ki; húzd bármelyik kijelöltet a közös mozgatáshoz. A blokk széle az időtartamot állítja.'
      : 'Oldd fel a zárolást a blokkok áthelyezéséhez vagy az időpontok szerkesztéséhez.';
    els.calendar.replaceChildren();
    els.calendarNowLine = null;
    els.calendar.style.height = `${hours * 52}px`;

    for (let hour = 0; hour < hours; hour += 1) {
      const row = document.createElement('div');
      row.className = `calendar-hour${hour === 24 ? ' next-day' : ''}`;
      row.style.top = `${hour * 52}px`;
      const time = new Date(startOfDay.getTime() + hour * 3_600_000);
      row.innerHTML = `<span class="calendar-hour-label">${formatTime(time)}${hour === 24 ? '<small> +1 nap</small>' : ''}</span><span class="calendar-hour-line"></span>`;
      els.calendar.append(row);
    }

    schedule.forEach((item, index) => {
      const top = ((item.start - startOfDay) / 3_600_000) * 52;
      const height = Math.max(1, ((item.end - item.start) / 3_600_000) * 52);
      if (top >= hours * 52 || top + height <= 0) return;
      const block = state.blocks[index];
      const durationMinutes = (item.end - item.start) / 60_000;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `calendar-block${index === currentIndex ? ' is-current' : ''}${durationMinutes < 45 ? ' is-compact' : ''}${editingUnlocked ? ' is-editable' : ''}${selectedCalendarBlocks.has(block.id) ? ' is-selected' : ''}`;
      card.dataset.id = block.id;
      card.dataset.index = String(index);
      card.style.top = `${Math.max(0, top)}px`;
      card.style.height = `${Math.max(1, Math.min(height, hours * 52 - top))}px`;
      card.title = `${formatTime(item.start)}–${formatTime(item.end)} · Dupla kattintásra szerkesztés; húzd az áthelyezéshez, a széleit az időtartamhoz.`;
      card.setAttribute('aria-label', `${block.name}, ${formatTime(item.start)}–${formatTime(item.end)}. Húzd a blokkot áthelyezéshez, a felső vagy alsó szélét az időtartamhoz; dupla kattintással szerkesztheted az időpontokat.`);
      card.innerHTML = `
        <span class="calendar-resize-handle resize-start" data-edge="start" aria-hidden="true"></span>
        <strong>${escapeHtml(block.name || 'Névtelen blokk')}</strong>
        <span class="calendar-block-time">${formatTime(item.start)}–${formatTime(item.end)}</span>
        <span class="calendar-resize-handle resize-end" data-edge="end" aria-hidden="true"></span>`;
      card.addEventListener('dblclick', (event) => {
        event.preventDefault();
        calendarView = 'blocks';
        updateCalendarVisibility();
        if (!editingUnlocked) {
          showToast('Oldd fel a szerkesztés zárolását az időpontok módosításához.');
          return;
        }
        requestAnimationFrame(() => {
          const editor = [...els.list.children].find((entry) => entry.dataset.id === block.id);
          const startInput = editor?.querySelector('.block-start');
          editor?.scrollIntoView({ block: 'nearest' });
          if (!startInput) return;
          startInput.focus();
          startInput.setSelectionRange(0, 0);
        });
      });
      card.addEventListener('pointerdown', (event) => {
        if (!editingUnlocked || event.button !== 0) return;
        event.stopPropagation();
        const edge = event.target.closest('.calendar-resize-handle')?.dataset.edge || 'move';
        if (edge === 'move' && !selectedCalendarBlocks.has(block.id)) {
          if (event.shiftKey) selectedCalendarBlocks.add(block.id);
          else selectedCalendarBlocks = new Set([block.id]);
          updateCalendarSelectionClasses();
        }
        const dragIds = edge === 'move' ? [...selectedCalendarBlocks] : [block.id];
        const dragItems = dragIds.map((id) => {
          const index = state.blocks.findIndex((entry) => entry.id === id);
          const scheduled = schedule[index];
          const element = [...els.calendar.querySelectorAll('.calendar-block')].find((entry) => entry.dataset.id === id);
          return {
            id,
            index,
            top: ((scheduled.start - startOfDay) / 3_600_000) * 52,
            height: ((scheduled.end - scheduled.start) / 3_600_000) * 52,
            card: element,
          };
        }).filter((item) => item.card && item.index >= 0);
        calendarDrag = {
          id: block.id,
          pointerId: event.pointerId,
          startY: event.clientY,
          startTop: top,
          startHeight: height,
          minTop: Math.min(...dragItems.map((item) => item.top)),
          maxBottom: Math.max(...dragItems.map((item) => item.top + item.height)),
          duration: (item.end - item.start) / 60_000,
          delta: 0,
          edge,
          items: dragItems,
        };
        event.preventDefault();
        card.setPointerCapture(event.pointerId);
        dragItems.forEach((dragItem) => dragItem.card.classList.add('is-dragging'));
      });
      card.addEventListener('pointermove', (event) => {
        if (!calendarDrag || calendarDrag.id !== block.id || calendarDrag.pointerId !== event.pointerId) return;
        const movement = Math.round(((event.clientY - calendarDrag.startY) / 52) * 12) * 5;
        if (calendarDrag.edge === 'start') {
          const earliestDelta = Math.ceil((-calendarDrag.startTop / 52 * 60) / 5) * 5;
          calendarDrag.delta = Math.max(Math.max(calendarDrag.duration - 1440, earliestDelta), Math.min(calendarDrag.duration - 5, movement));
          card.style.top = `${Math.max(0, calendarDrag.startTop + (calendarDrag.delta / 60) * 52)}px`;
          card.style.height = `${Math.max(1, calendarDrag.startHeight - (calendarDrag.delta / 60) * 52)}px`;
        } else if (calendarDrag.edge === 'end') {
          const latestDelta = Math.floor(((hours * 52 - top - calendarDrag.startHeight) / 52 * 60) / 5) * 5;
          calendarDrag.delta = Math.max(5 - calendarDrag.duration, Math.min(Math.min(1440 - calendarDrag.duration, latestDelta), movement));
          card.style.height = `${Math.max(1, calendarDrag.startHeight + (calendarDrag.delta / 60) * 52)}px`;
        } else {
          const earliestDelta = Math.ceil((-calendarDrag.minTop / 52 * 60) / 5) * 5;
          const latestDelta = Math.floor(((hours * 52 - calendarDrag.maxBottom) / 52 * 60) / 5) * 5;
          calendarDrag.delta = Math.max(earliestDelta, Math.min(latestDelta, movement));
          calendarDrag.items.forEach((dragItem) => {
            dragItem.card.style.top = `${Math.max(0, dragItem.top + (calendarDrag.delta / 60) * 52)}px`;
          });
        }
      });
      card.addEventListener('pointerup', (event) => {
        if (!calendarDrag || calendarDrag.id !== block.id || calendarDrag.pointerId !== event.pointerId) return;
        const drag = calendarDrag;
        calendarDrag = null;
        drag.items.forEach((dragItem) => dragItem.card.classList.remove('is-dragging'));
        if (drag.delta) {
          freezeSchedule(schedule);
          if (drag.edge === 'move') {
            drag.items.forEach((dragItem) => {
              const movedBlock = state.blocks[dragItem.index];
              const scheduled = schedule[dragItem.index];
              const shift = drag.delta * 60_000;
              setBlockTiming(movedBlock, new Date(scheduled.start.getTime() + shift), new Date(scheduled.end.getTime() + shift));
            });
          } else {
            const startShift = drag.edge === 'start' ? drag.delta : 0;
            const endShift = drag.edge === 'end' ? drag.delta : 0;
            setBlockTiming(
              block,
              new Date(item.start.getTime() + startShift * 60_000),
              new Date(item.end.getTime() + endShift * 60_000),
            );
          }
          sortBlocksBySchedule();
          persist();
          render();
        }
      });
      card.addEventListener('pointercancel', () => {
        calendarDrag?.items.forEach((dragItem) => dragItem.card.classList.remove('is-dragging'));
        calendarDrag = null;
        renderCalendar();
      });
      els.calendar.append(card);
    });

    const nowTime = new Date();
    updateCalendarNowLine(nowTime);
    const dayMatches = dateInTimeZone(nowTime, state.timeZone) === state.date;
    if (previousScrollTop) {
      els.calendarScroll.scrollTop = previousScrollTop;
    } else {
      const initialTime = dayMatches ? nowTime : schedule[0]?.start || startOfDay;
      const top = ((initialTime - startOfDay) / 3_600_000) * 52;
      els.calendarScroll.scrollTop = Math.max(0, top - 80);
    }
    updateCalendarVisibility();
  }

  function updateCalendarNowLine(nowTime = new Date()) {
    if (dateInTimeZone(nowTime, state.timeZone) !== state.date) {
      els.calendarNowLine?.remove();
      els.calendarNowLine = null;
      return;
    }
    const startOfDay = zonedDateTime(state.date, '00:00', state.timeZone);
    const top = ((nowTime - startOfDay) / 3_600_000) * 52;
    if (top < 0 || top > Number.parseFloat(els.calendar.style.height || '0')) {
      els.calendarNowLine?.remove();
      els.calendarNowLine = null;
      return;
    }
    if (els.calendarNowLine) {
      els.calendarNowLine.style.top = `${top}px`;
      els.calendarNowLine.firstElementChild.textContent = formatTime(nowTime);
      return;
    }
    const line = document.createElement('div');
    line.className = 'calendar-now-line';
    line.id = 'calendar-now-line';
    line.style.top = `${top}px`;
    line.innerHTML = `<span>${formatTime(nowTime)}</span>`;
    els.calendar.append(line);
    els.calendarNowLine = line;
  }

  function updateCalendarVisibility() {
    els.blocksView.hidden = calendarView !== 'blocks';
    els.calendarView.hidden = calendarView !== 'calendar';
    $('#blocks-tab').classList.toggle('is-selected', calendarView === 'blocks');
    $('#blocks-tab').setAttribute('aria-selected', String(calendarView === 'blocks'));
    $('#calendar-tab').classList.toggle('is-selected', calendarView === 'calendar');
    $('#calendar-tab').setAttribute('aria-selected', String(calendarView === 'calendar'));
  }

  document.querySelectorAll('.schedule-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      calendarView = tab.dataset.view;
      updateCalendarVisibility();
    });
  });

  function formatTime(date) {
    return new Intl.DateTimeFormat('hu-HU', { timeZone: state.timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date);
  }

  function formatDateTime(date) {
    const targetDate = dateInTimeZone(date, state.timeZone);
    const dayOffset = Math.round((Date.parse(`${targetDate}T00:00:00Z`) - Date.parse(`${state.date}T00:00:00Z`)) / 86_400_000);
    return `${formatTime(date)}${dayOffset > 0 ? ` +${dayOffset} nap` : ''}`;
  }

  function dateInTimeZone(date, timeZone) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(date);
    const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    return `${values.year}-${values.month}-${values.day}`;
  }

  function zonedDateTime(date, time, timeZone) {
    const [year, month, day] = date.split('-').map(Number);
    const [hour, minute] = time.split(':').map(Number);
    const desiredUtc = Date.UTC(year, month - 1, day, hour, minute);
    let candidate = desiredUtc;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
      }).formatToParts(new Date(candidate));
      const values = Object.fromEntries(parts.map(({ type, value }) => [type, Number(value)]));
      const displayedUtc = Date.UTC(values.year, values.month - 1, values.day, values.hour, values.minute, values.second);
      candidate += desiredUtc - displayedUtc;
    }
    return new Date(candidate);
  }

  function addCalendarDays(date, days) {
    const [year, month, day] = date.split('-').map(Number);
    const result = new Date(Date.UTC(year, month - 1, day + days));
    return `${result.getUTCFullYear()}-${String(result.getUTCMonth() + 1).padStart(2, '0')}-${String(result.getUTCDate()).padStart(2, '0')}`;
  }

  function calendarDayOffset(date, baseDate) {
    const [year, month, day] = date.split('-').map(Number);
    const [baseYear, baseMonth, baseDay] = baseDate.split('-').map(Number);
    return Math.round((Date.UTC(year, month - 1, day) - Date.UTC(baseYear, baseMonth - 1, baseDay)) / 86_400_000);
  }

  function formatDuration(seconds) {
    const safeSeconds = Math.max(0, Math.floor(seconds));
    const hours = Math.floor(safeSeconds / 3600);
    const minutes = Math.floor((safeSeconds % 3600) / 60);
    const remaining = safeSeconds % 60;
    if (hours > 0) return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(remaining).padStart(2, '0')}`;
    return `${String(minutes).padStart(2, '0')}:${String(remaining).padStart(2, '0')}`;
  }

  function formatBlockDuration(seconds) {
    const minutes = Math.max(0, Math.round(seconds / 60));
    const hours = Math.floor(minutes / 60);
    const remainingMinutes = minutes % 60;
    if (hours && remainingMinutes) return `${hours} óra ${remainingMinutes} perc`;
    if (hours) return `${hours} óra`;
    return `${minutes} perc`;
  }

  function formatClockCountdown(seconds) {
    const safeSeconds = Math.max(0, seconds);
    const hours = Math.floor(safeSeconds / 3600);
    const minutes = Math.floor((safeSeconds % 3600) / 60);
    const remaining = safeSeconds % 60;
    return hours > 0
      ? `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(remaining).padStart(2, '0')}`
      : `${String(minutes).padStart(2, '0')}:${String(remaining).padStart(2, '0')}`;
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[character]);
  }

  function encodeBase64(value) {
    const bytes = new TextEncoder().encode(value);
    let binary = '';
    bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decodeBase64(value) {
    const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
    return new TextDecoder().decode(Uint8Array.from(binary, (character) => character.charCodeAt(0)));
  }

  function serialize() {
    const lines = [
      `Nap: ${state.name || 'Koncert timing'}`,
      `Dátum: ${state.date}`,
      `Kezdés: ${state.start}`,
      `Időzóna: ${state.timeZone}`,
      `Piros jelzés: ${state.alertMinutes} perc`,
      '',
      'Blokk | Kezdés | Vége | Jegyzet',
    ];
    const schedule = getSchedule();
    state.blocks.forEach((block, index) => {
      const start = schedule[index] ? formatTime(schedule[index].start) : block.startTime;
      const end = schedule[index] ? formatTime(schedule[index].end) : block.deadline;
      lines.push(`${block.name} | ${start} | ${end} | ${block.notes.replace(/\n/g, ' / ')}`);
    });
    return lines.join('\n');
  }

  function parseTiming(text) {
    const parsed = freshState();
    const blocks = [];
    let hasExplicitStart = false;
    let previousTimedBlock = null;
    const metadataKeys = new Set(['nap', 'esemeny', 'datum', 'kezdes', 'start', 'idozona', 'timezone', 'piros jelzes', 'alert']);
    const lines = text.split(/\r?\n/);

    function fail(lineNumber, message, line = '') {
      const excerpt = line ? ` („${line.slice(0, 80)}${line.length > 80 ? '…' : ''}”)` : '';
      throw new Error(`${lineNumber}. sor: ${message}${excerpt}`);
    }

    function readTime(value, lineNumber, label) {
      const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
      if (!match) return '';
      const time = `${match[1].padStart(2, '0')}:${match[2]}`;
      if (!isValidTime(time)) fail(lineNumber, `érvénytelen ${label}: ${value}.`);
      return time;
    }

    function readDuration(value, lineNumber) {
      const match = value.trim().match(/^(\d+(?:[.,]\d+)?)\s*(?:m|min(?:ute)?s?|perc(?:e|ben)?)?$/i);
      if (!match) return null;
      const minutes = Number(match[1].replace(',', '.'));
      if (!validMinutes(minutes) || minutes <= 0) fail(lineNumber, 'az időtartamnak 0-nál nagyobbnak és legfeljebb 1440 percnek kell lennie.');
      return minutes;
    }

    function readDurationSuffix(value, lineNumber) {
      const match = value.match(/^(.*?)(?:\s*\((\d+(?:[.,]\d+)?)\s*(?:m|min|perc)\)|\s*[-–—−,]\s*(\d+(?:[.,]\d+)?)\s*(?:m|min|perc))$/i);
      if (!match) return null;
      return { name: match[1].trim(), duration: readDuration(match[2] || match[3], lineNumber) };
    }

    function extractTrailingNote(value, preserveDuration = false) {
      let cleanText = value.trim();
      const notes = [];
      while (true) {
        const match = cleanText.match(/(\s*)\(([^()]*)\)\s*$/);
        if (!match || (preserveDuration && /^\d+(?:[.,]\d+)?\s*(?:m|min|perc)$/i.test(match[2].trim()))) break;
        cleanText = cleanText.slice(0, match.index).trim();
        if (match[2].trim()) notes.unshift(match[2].trim());
      }
      return { text: cleanText, note: notes.join('\n') };
    }

    function joinNotes(...values) {
      return values.map((value) => value.trim()).filter(Boolean).join('\n').slice(0, 2000);
    }

    function appendBlock(block, lineNumber, sourceLine) {
      if (!block.name.trim()) fail(lineNumber, 'hiányzik a blokk neve.', sourceLine);
      if (blocks.length >= 80) fail(lineNumber, 'legfeljebb 80 blokk importálható.', sourceLine);
      blocks.push({
        ...block,
        id: makeId(),
        name: block.name.trim().slice(0, 100),
        notes: block.notes.slice(0, 2000),
        lineNumber,
      });
      return blocks.length - 1;
    }

    function setFirstStart(time) {
      if (blocks.length === 1 && !hasExplicitStart) parsed.start = time;
    }

    function endPreviousAt(time, lineNumber, line) {
      if (!previousTimedBlock) return;
      const previous = blocks[previousTimedBlock.index];
      if (previous.deadline || previous.durationSpecified) return;
      if (previousTimedBlock.time === time) {
        fail(lineNumber, 'az előző blokk kezdése és vége azonos; adj meg végidőt vagy időtartamot.', line);
      }
      previous.deadline = time;
      previous.duration = minutesBetweenTimes(previousTimedBlock.time, time);
      previous.durationSpecified = true;
    }

    for (const [index, rawLine] of lines.entries()) {
      const lineNumber = index + 1;
      const line = rawLine.trim();
      if (!line) continue;

      const keyValue = line.match(/^([^:]+)\s*:\s*(.*)$/);
      const key = keyValue?.[1].trim().toLocaleLowerCase('hu-HU').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (keyValue && metadataKeys.has(key)) {
        const value = keyValue[2].trim();
        if (key === 'nap' || key === 'esemeny') {
          if (!value) fail(lineNumber, 'hiányzik az esemény neve.', line);
          parsed.name = value.slice(0, 80);
        } else if (key === 'datum') {
          if (!isValidDate(value)) fail(lineNumber, `érvénytelen dátum: ${value}.`, line);
          parsed.date = value;
        } else if (key === 'kezdes' || key === 'start') {
          parsed.start = readTime(value, lineNumber, 'kezdési idő');
          if (!parsed.start) fail(lineNumber, 'a kezdési idő formátuma ÓÓ:PP legyen.', line);
          hasExplicitStart = true;
        } else if (key === 'idozona' || key === 'timezone') {
          if (!isValidTimeZone(value)) fail(lineNumber, `érvénytelen időzóna: ${value}.`, line);
          parsed.timeZone = value;
        } else if (key === 'piros jelzes' || key === 'alert') {
          const alertValue = value.match(/^(\d+(?:[.,]\d+)?)\s*(?:perc(?:e|ben)?)?$/i);
          const minutes = alertValue ? Number(alertValue[1].replace(',', '.')) : Number.NaN;
          if (!validMinutes(minutes)) fail(lineNumber, 'a piros jelzéshez 0–1440 közötti percértéket adj meg.', line);
          parsed.alertMinutes = minutes;
        }
        continue;
      }
      if (/^(?:blokk(?:\s+(?:n[eé]v(?:e)?|name))?|block(?:\s+name)?|n[eé]v(?:e)?|name)\s*[|;]/i.test(line) || /^[-–—_=−\s]{3,}$/.test(line)) continue;

      const timeRange = line.match(/^(\d{1,2}:\d{2})\s*[-–—−]\s*(\d{1,2}:\d{2})(?:\s*:\s*|\s+)(.*)$/);
      if (timeRange) {
        const start = readTime(timeRange[1], lineNumber, 'kezdési idő');
        const end = readTime(timeRange[2], lineNumber, 'végidő');
        if (start === end) fail(lineNumber, 'a kezdés és a vég azonos; pontosítsd, hogy 0 vagy 24 órás a blokk.', line);
        const { text: name, note } = extractTrailingNote(timeRange[3].replace(/^[-–—−:]\s*/, ''));
        if (!name) fail(lineNumber, 'hiányzik az időintervallum utáni blokk neve.', line);
        endPreviousAt(start, lineNumber, line);
        const duration = minutesBetweenTimes(start, end);
        const blockIndex = appendBlock({ name, startTime: start, duration, deadline: end, notes: note, durationSpecified: true }, lineNumber, line);
        setFirstStart(start);
        previousTimedBlock = { index: blockIndex, time: start };
        continue;
      }

      if (/^\d{1,2}:\d{2}\s*[-–—−]\s*\d{1,2}:\d{2}\s*:?\s*$/.test(line)) {
        fail(lineNumber, 'felismertem az időintervallumot, de hiányzik a blokk neve.', line);
      }

      const fields = line.split(/\s*[|;]\s*/);
      if (fields.length > 1) {
        const { text: name, note: nameNote } = extractTrailingNote(fields[0]);
        if (!name) fail(lineNumber, 'hiányzik a blokk neve.', line);
        const firstValue = fields[1]?.trim() || '';
        const secondValue = fields[2]?.trim() || '';
        const start = readTime(firstValue, lineNumber, 'kezdési idő');
        const end = readTime(secondValue, lineNumber, 'végidő');
        const { text: explicitNotes, note: noteTail } = extractTrailingNote(fields.slice(3).join(' | '));
        const notes = joinNotes(nameNote, explicitNotes, noteTail);

        if (start && end) {
          if (start === end) fail(lineNumber, 'a kezdés és a vég azonos; pontosítsd, hogy 0 vagy 24 órás a blokk.', line);
          endPreviousAt(start, lineNumber, line);
          const blockIndex = appendBlock({
            name, startTime: start, duration: minutesBetweenTimes(start, end), deadline: end, notes, durationSpecified: true,
          }, lineNumber, line);
          setFirstStart(start);
          previousTimedBlock = { index: blockIndex, time: start };
          continue;
        }

        if (start) {
          let duration = 30;
          let durationSpecified = false;
          if (secondValue) {
            duration = readDuration(secondValue, lineNumber);
            if (duration === null) fail(lineNumber, 'a kezdés után adj meg végidőt vagy percben megadott időtartamot.', line);
            durationSpecified = true;
          }
          endPreviousAt(start, lineNumber, line);
          const blockIndex = appendBlock({
            name, startTime: start, duration, deadline: '', notes, durationSpecified,
          }, lineNumber, line);
          setFirstStart(start);
          previousTimedBlock = { index: blockIndex, time: start };
          continue;
        }

        const duration = readDuration(firstValue, lineNumber);
        if (duration === null) fail(lineNumber, 'a blokk mezői nem egyértelműek; adj meg kezdést és véget, vagy időtartamot.', line);
        const startTime = end && Number.isInteger(duration) ? subtractMinutes(end, duration) : '';
        if (end && !startTime) fail(lineNumber, 'a határidőből csak egész perces időtartammal számítható kezdés.', line);
        const blockIndex = appendBlock({
          name,
          startTime,
          duration,
          deadline: end,
          notes: joinNotes(notes, end ? '' : secondValue),
          durationSpecified: true,
        }, lineNumber, line);
        if (startTime) setFirstStart(startTime);
        previousTimedBlock = startTime ? { index: blockIndex, time: startTime } : null;
        continue;
      }

      const timeLine = line.match(/^(\d{1,2}:\d{2})(?:\s*[-–—−]\s*|\s*:\s*|\s+)(.+)$/);
      if (timeLine) {
        const start = readTime(timeLine[1], lineNumber, 'kezdési idő');
        let body = timeLine[2].trim();
        const extracted = extractTrailingNote(body, true);
        let durationInfo = readDurationSuffix(body, lineNumber) || readDurationSuffix(extracted.text, lineNumber);
        const cleanName = durationInfo ? extractTrailingNote(durationInfo.name).text : extracted.text;
        const extraNameNote = durationInfo ? extractTrailingNote(durationInfo.name).note : '';
        if (!cleanName) fail(lineNumber, 'hiányzik a blokk neve.', line);
        endPreviousAt(start, lineNumber, line);
        const durationSpecified = Boolean(durationInfo);
        const blockIndex = appendBlock({
          name: cleanName,
          startTime: start,
          duration: durationInfo ? durationInfo.duration : 30,
          deadline: '',
          notes: joinNotes(extracted.note, extraNameNote),
          durationSpecified,
        }, lineNumber, line);
        setFirstStart(start);
        previousTimedBlock = { index: blockIndex, time: start };
        continue;
      }

      const durationInfo = readDurationSuffix(line, lineNumber);
      if (durationInfo) {
        const { text: name, note } = extractTrailingNote(durationInfo.name);
        appendBlock({
          name,
          startTime: '',
          duration: durationInfo.duration,
          deadline: '',
          notes: note,
          durationSpecified: true,
        }, lineNumber, line);
        previousTimedBlock = null;
        continue;
      }

      fail(lineNumber, 'nem tudtam biztonságosan értelmezni ezt a sort. Használd például a „14:00 – 15:00: Zenekar” formátumot.', line);
    }

    const incompleteBlock = blocks.find((block) => block.startTime && !block.deadline && !block.durationSpecified);
    if (incompleteBlock) {
      fail(incompleteBlock.lineNumber, 'ehhez a kezdéshez nincs megadva végidő vagy időtartam; a program nem talál ki helyette értéket.', lines[incompleteBlock.lineNumber - 1].trim());
    }
    if (!blocks.length) throw new Error('Nem találtam blokkokat. Adj meg legalább egy időintervallumot és blokknevet.');
    parsed.blocks = blocks;
    return normalizeState(parsed);
  }

  function subtractMinutes(time, duration) {
    const [hour, minute] = time.split(':').map(Number);
    const total = (hour * 60 + minute - duration + 2880) % 1440;
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  }

  function minutesBetweenTimes(start, end) {
    const toMinutes = (time) => {
      const [hours, minutes] = time.split(':').map(Number);
      return hours * 60 + minutes;
    };
    const difference = (toMinutes(end) - toMinutes(start) + 1440) % 1440;
    return difference || 1440;
  }

  function consumeSharedLink() {
    const match = location.hash.match(/^#timing=([A-Za-z0-9_-]+)$/);
    if (!match) return false;
    try {
      state = normalizeState(JSON.parse(decodeBase64(match[1])));
      persist();
      history.replaceState(null, '', `${location.pathname}${location.search}`);
      showToast('A megosztott timing betöltve és elmentve.');
      return true;
    } catch (error) {
      console.error('A megosztott timing betöltése nem sikerült.', error);
      showToast('Ez a megosztási link sérült vagy nem érvényes.');
      history.replaceState(null, '', `${location.pathname}${location.search}`);
      return false;
    }
  }

  async function copyText(text) {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const temporary = document.createElement('textarea');
    temporary.value = text;
    temporary.style.position = 'fixed';
    temporary.style.opacity = '0';
    document.body.append(temporary);
    temporary.select();
    const copied = document.execCommand('copy');
    temporary.remove();
    if (!copied) throw new Error('A másolás nem támogatott ebben a böngészőben.');
  }

  async function updateWakeLock(notifyOnFailure = false) {
    if (!supportsWakeLock || !state.keepAwake || document.visibilityState !== 'visible') {
      if (wakeLock) {
        await wakeLock.release();
        wakeLock = null;
      }
      return;
    }
    if (wakeLock) return;
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLockErrorShown = false;
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } catch (error) {
      if (notifyOnFailure || !wakeLockErrorShown) {
        console.warn('A képernyő ébren tartása nem érhető el.', error);
        showToast('A képernyő ébren tartását a böngésző nem engedélyezte.');
        wakeLockErrorShown = true;
      }
      if (notifyOnFailure) {
        state.keepAwake = false;
        els.keepAwake.checked = false;
        persist();
      }
    }
  }

  function syncFullscreenButton() {
    const active = document.fullscreenElement === els.clockPanel || document.webkitFullscreenElement === els.clockPanel;
    const label = !supportsFullscreen
      ? 'A teljes képernyős mód nem támogatott ebben a böngészőben'
      : active ? 'Kilépés a teljes képernyőből' : 'A középső panel nagyítása';
    els.fullscreenButton.setAttribute('aria-label', label);
    els.fullscreenButton.title = label;
    els.fullscreenButton.setAttribute('aria-pressed', String(active));
  }

  function toggleTextPanel(force) {
    const open = typeof force === 'boolean' ? force : els.textPanel.hidden;
    els.textPanel.hidden = !open;
    $('#import-export-button').setAttribute('aria-expanded', String(open));
    if (open) els.text.value = serialize();
    if (open) els.text.focus();
  }

  $('#add-block').addEventListener('click', addBlock);
  $('#add-block-wide').addEventListener('click', addBlock);
  $('#empty-add').addEventListener('click', addBlock);
  els.editLock.addEventListener('click', () => {
    editingUnlocked = !editingUnlocked;
    updateEditLockButton();
    renderBlocks();
    renderCalendar();
  });
  els.settingsToggle.addEventListener('click', () => {
    const expanded = els.settingsToggle.getAttribute('aria-expanded') === 'true';
    els.settingsToggle.setAttribute('aria-expanded', String(!expanded));
    els.settingsFields.hidden = expanded;
  });
  $('#new-timing-button').addEventListener('click', () => {
    const confirmed = window.confirm('Biztosan új, üres timingot szeretnél kezdeni? A jelenlegi timing automatikusan mentve van ebben a böngészőben, de az üres timing lecseréli. Ha később is szükséged lehet rá, előbb másold ki szövegként vagy készíts róla megosztási linket. Folytatod?');
    if (!confirmed) return;
    state = freshState();
    persist();
    render();
    showToast('Új, üres timing létrehozva.');
  });
  function addBlock() {
    state.blocks.push({ id: makeId(), name: 'Új blokk', duration: 30, deadline: '', notes: '' });
    persist();
    render();
    els.list.lastElementChild?.querySelector('.block-name-input')?.focus();
  }

  els.name.addEventListener('input', () => { state.name = els.name.value.slice(0, 80); persist(); });
  attachDateInput(els.date);
  els.date.addEventListener('change', () => {
    if (!isValidDate(els.date.value)) {
      els.date.value = state.date;
      els.date.dataset.committedValue = state.date;
      showToast('Adj meg érvényes dátumot ÉÉÉÉ-HH-NN formátumban, például 2026-12-11.');
      return;
    }
    state.date = els.date.value;
    els.date.dataset.committedValue = state.date;
    persist();
    render();
  });
  attachTimeInput(els.start);
  attachNumericInput(els.alertMinutes);
  els.start.addEventListener('change', () => {
    if (!isValidTime(els.start.value)) {
      els.start.value = state.start;
      els.start.dataset.committedValue = state.start;
      showToast('Adj meg érvényes kezdési időt ÓÓ:PP formátumban, például 14:30.');
      return;
    }
    state.start = els.start.value;
    els.start.dataset.committedValue = state.start;
    persist();
    render();
  });
  els.timeZone.addEventListener('change', () => {
    if (!isValidTimeZone(els.timeZone.value.trim())) {
      els.timeZone.value = state.timeZone;
      showToast('Adj meg érvényes IANA időzónát, például Europe/Budapest.');
      return;
    }
    state.timeZone = els.timeZone.value.trim();
    persist();
    render();
  });
  els.alertMinutes.addEventListener('change', () => {
    const minutes = Number(els.alertMinutes.value);
    if (!/^\d{1,4}$/.test(els.alertMinutes.value) || !validMinutes(minutes)) {
      els.alertMinutes.value = state.alertMinutes;
      els.alertMinutes.dataset.committedValue = String(state.alertMinutes);
      showToast('A piros jelzés 0 és 1440 perc közötti érték lehet.');
      return;
    }
    state.alertMinutes = minutes;
    els.alertMinutes.dataset.committedValue = String(minutes);
    persist();
    tick();
  });
  els.keepAwake.addEventListener('change', () => {
    state.keepAwake = els.keepAwake.checked;
    persist();
    updateWakeLock(true);
  });
  els.vibration.addEventListener('change', () => {
    state.vibration = els.vibration.checked;
    if (state.vibration && !requestVibration(0)) {
      state.vibration = false;
      els.vibration.checked = false;
      persist();
      return;
    }
    persist();
  });
  $('#import-export-button').addEventListener('click', () => toggleTextPanel());
  $('#close-text-panel').addEventListener('click', () => toggleTextPanel(false));
  $('#import-text-button').addEventListener('click', () => {
    try {
      state = parseTiming(els.text.value);
      persist();
      render();
      toggleTextPanel(false);
      showToast(`${state.blocks.length} blokk betöltve.`);
    } catch (error) {
      showToast(error.message || 'A timing feldolgozása nem sikerült.');
    }
  });
  $('#copy-text-button').addEventListener('click', async () => {
    try {
      await copyText(serialize());
      showToast('A timing szövege a vágólapra került.');
    } catch (error) {
      showToast(error.message || 'Nem sikerült másolni a timingot.');
    }
  });
  $('#share-button').addEventListener('click', async () => {
    try {
      const url = `${location.origin}${location.pathname}${location.search}#timing=${encodeBase64(JSON.stringify(state))}`;
      await copyText(url);
      showToast('A timingot tartalmazó link a vágólapra került.');
    } catch (error) {
      showToast(error.message || 'Nem sikerült létrehozni a megosztási linket.');
    }
  });
  $('#fullscreen-button').addEventListener('click', async () => {
    if (!supportsFullscreen) {
      showToast('A teljes képernyős mód nem támogatott ebben a böngészőben.');
      return;
    }
    try {
      const active = document.fullscreenElement === els.clockPanel || document.webkitFullscreenElement === els.clockPanel;
      if (active) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
        return;
      }
      if (els.clockPanel.requestFullscreen) await els.clockPanel.requestFullscreen();
      else if (els.clockPanel.webkitRequestFullscreen) els.clockPanel.webkitRequestFullscreen();
      else showToast('A teljes képernyős mód nem támogatott ebben a böngészőben.');
    } catch (error) {
      console.warn('A teljes képernyős mód indítása nem sikerült.', error);
      showToast('A teljes képernyős módot a böngésző nem engedélyezte.');
    }
  });
  document.addEventListener('fullscreenchange', syncFullscreenButton);
  document.addEventListener('webkitfullscreenchange', syncFullscreenButton);
  syncFullscreenButton();
  document.addEventListener('visibilitychange', updateWakeLock);
  window.addEventListener('load', updateWakeLock);
  window.addEventListener('focus', updateWakeLock);
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY || !event.newValue) return;
    try {
      state = normalizeState(JSON.parse(event.newValue));
      render();
      showToast('A timing egy másik ablakban frissült.');
    } catch (error) {
      console.error('A másik ablakból érkező timing betöltése nem sikerült.', error);
    }
  });

  consumeSharedLink();
  render();
  window.setInterval(tick, 250);
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch((error) => console.warn('Az offline mód beállítása nem sikerült.', error));
    });
  }
})();
