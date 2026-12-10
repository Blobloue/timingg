(() => {
  'use strict';

  const STORAGE_KEY = 'timingg-v1';
  const DEFAULT_ALERT_MINUTES = 5;
  const $ = (selector) => document.querySelector(selector);
  const browserTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const els = {
    name: $('#event-name'),
    date: $('#event-date'),
    start: $('#event-start'),
    timeZone: $('#event-timezone'),
    alertMinutes: $('#alert-minutes'),
    list: $('#block-list'),
    empty: $('#empty-state'),
    total: $('#total-duration'),
    currentTime: $('#current-time'),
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
    textPanel: $('#text-panel'),
    text: $('#timing-text'),
    toast: $('#toast'),
    status: $('#save-status'),
  };

  const now = new Date();
  const localDate = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const localTime = (date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  const freshState = () => ({
    name: '',
    date: localDate(now),
    start: localTime(now),
    timeZone: browserTimeZone,
    alertMinutes: DEFAULT_ALERT_MINUTES,
    vibration: false,
    keepAwake: true,
    blocks: [],
  });

  let state = loadState();
  let currentIndex = -1;
  let previousActive = null;
  let previousAlert = null;
  let wakeLock = null;
  let wakeLockErrorShown = false;
  let calendarView = 'calendar';
  let calendarDrag = null;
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

  function isValidTime(value) {
    return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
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

  function render() {
    els.name.value = state.name;
    els.date.value = state.date;
    els.start.value = state.start;
    els.timeZone.value = state.timeZone;
    els.alertMinutes.value = state.alertMinutes;
    els.keepAwake.checked = state.keepAwake;
    els.vibration.checked = state.vibration;
    renderBlocks();
    renderCalendar();
    tick();
    updateNotes();
    updateWakeLock();
  }

  function renderBlocks() {
    const schedule = getSchedule();
    els.list.replaceChildren();
    state.blocks.forEach((block, index) => {
      const item = document.createElement('li');
      item.className = 'block-card';
      item.dataset.id = block.id;
      item.draggable = true;
      item.innerHTML = `
        <div class="block-card-top">
          <span class="drag-handle" aria-label="Húzd a blokk átrendezéséhez" title="Húzd az átrendezéshez">⠿</span>
          <input class="block-name-input" type="text" maxlength="100" aria-label="Blokk neve" value="${escapeHtml(block.name)}" placeholder="Blokk neve">
          <div class="block-order">
            <button class="order-button move-up" type="button" aria-label="Mozgatás felfelé" title="Mozgatás felfelé" ${index === 0 ? 'disabled' : ''}>↑</button>
            <button class="order-button move-down" type="button" aria-label="Mozgatás lefelé" title="Mozgatás lefelé" ${index === state.blocks.length - 1 ? 'disabled' : ''}>↓</button>
          </div>
          <button class="delete-button" type="button" aria-label="Blokk törlése" title="Blokk törlése">×</button>
        </div>
        <div class="block-fields">
          <label class="block-field"><span>Kezdés</span><input class="text-input block-start" type="time" value="${schedule[index] ? formatTime(schedule[index].start) : escapeHtml(block.startTime)}" aria-label="Blokk kezdési ideje"></label>
          <label class="block-field"><span>Vége</span><input class="text-input block-deadline" type="time" value="${schedule[index] ? formatTime(schedule[index].end) : escapeHtml(block.deadline)}" aria-label="Blokk végének időpontja"></label>
          <label class="block-field"><span>Időtartam (perc)</span><input class="text-input block-duration" type="number" min="0" max="1440" step="1" value="${schedule[index] ? Math.round((schedule[index].end - schedule[index].start) / 60_000) : block.duration}" aria-label="Időtartam percben"></label>
        </div>
        <textarea class="block-note-input" maxlength="2000" rows="2" aria-label="Blokk jegyzete" placeholder="Jegyzet, színpadi instrukció...">${escapeHtml(block.notes)}</textarea>
        <div class="block-schedule">${schedule[index] ? `${formatTime(schedule[index].start)} → ${formatTime(schedule[index].end)}` : 'Tervezett idő · —'}</div>`;
      item.classList.toggle('is-current', index === currentIndex);
      item.classList.toggle('is-next', index === currentIndex + 1);
      item.addEventListener('input', onBlockInput);
      item.addEventListener('change', onBlockInput);
      item.querySelector('.delete-button').addEventListener('click', () => {
        state.blocks.splice(index, 1);
        persist();
        render();
      });
      item.querySelector('.move-up').addEventListener('click', () => moveBlock(index, index - 1));
      item.querySelector('.move-down').addEventListener('click', () => moveBlock(index, index + 1));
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
    });
    els.empty.hidden = state.blocks.length > 0;
    $('#add-block-wide').hidden = state.blocks.length === 0;
    $('.list-hint').hidden = state.blocks.length < 2;
    const totalSeconds = schedule.length ? Math.max(0, (schedule.at(-1).end - schedule[0].start) / 1000) : 0;
    els.total.textContent = `${Math.ceil(totalSeconds / 60)} perc`;
    els.totalClock.textContent = formatDuration(totalSeconds);
  }

  function onBlockInput(event) {
    const item = event.currentTarget;
    const block = state.blocks.find((entry) => entry.id === item.dataset.id);
    if (!block) return;
    if (event.target.matches('.block-start, .block-deadline') && event.type !== 'change') return;
    if (event.target.matches('.block-duration') && event.type !== 'change') return;
    if (event.target.matches('.block-name-input')) block.name = event.target.value.slice(0, 100);
    if (event.target.matches('.block-duration')) {
      const value = Number(event.target.value);
      if (!Number.isFinite(value) || value < 0 || value > 1440) return;
      block.duration = value;
      block.deadline = '';
    }
    if (event.target.matches('.block-start')) {
      if (!isValidTime(event.target.value)) return;
      block.startTime = event.target.value;
      block.deadline = '';
      const index = state.blocks.indexOf(block);
      const current = getSchedule()[index];
      if (current) block.deadline = formatTime(new Date(current.start.getTime() + block.duration * 60_000));
    }
    if (event.target.matches('.block-deadline')) {
      const index = state.blocks.indexOf(block);
      const current = getSchedule()[index];
      block.deadline = event.target.value;
      if (current && isValidTime(block.deadline)) block.duration = minutesBetweenTimes(formatTime(current.start), block.deadline);
    }
    if (event.target.matches('.block-note-input')) block.notes = event.target.value.slice(0, 2000);
    persist();
    if (event.target.matches('.block-duration, .block-start, .block-deadline')) render();
    else {
      const index = state.blocks.indexOf(block);
      const heading = item.querySelector('.block-name-input');
      if (index === currentIndex) els.activeName.textContent = heading.value || 'Névtelen blokk';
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
      if (block.startTime) {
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

  function tick() {
    const nowTime = new Date();
    els.currentTime.textContent = new Intl.DateTimeFormat('hu-HU', { timeZone: state.timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(nowTime);
    els.clockDate.textContent = new Intl.DateTimeFormat('hu-HU', { timeZone: state.timeZone, weekday: 'short', month: 'short', day: 'numeric' }).format(nowTime).replace(/\.$/, '');
    const schedule = getSchedule();
    const start = schedule[0]?.start;
    const end = schedule.at(-1)?.end;
    const plannedSeconds = start && end ? Math.max(0, (end - start) / 1000) : 0;
    els.endTime.textContent = end ? formatDateTime(end) : '—';
    els.totalClock.textContent = formatDuration(plannedSeconds);

    let active = -1;
    if (start && end && nowTime >= start && nowTime < end) {
      active = schedule.findIndex((block) => nowTime >= block.start && nowTime < block.end);
    }
    const next = active < 0 ? schedule.findIndex((block) => nowTime < block.start) : -1;
    const elapsed = start ? Math.max(0, Math.min(plannedSeconds, Math.floor((nowTime - start) / 1000))) : 0;
    els.elapsed.textContent = formatDuration(elapsed);

    if (active >= 0) {
      const block = state.blocks[active];
      const item = schedule[active];
      const durationSeconds = Math.max(0, (item.end - item.start) / 1000);
      const blockElapsed = Math.max(0, (nowTime - item.start) / 1000);
      const remaining = Math.max(0, Math.ceil((item.end - nowTime) / 1000));
      const alertSeconds = state.alertMinutes * 60;
      const progress = Math.min(100, Math.max(0, (blockElapsed / durationSeconds) * 100));
      const colorState = remaining <= alertSeconds ? 'red' : progress >= (2 / 3) * 100 ? 'orange' : 'green';
      els.activeLabel.textContent = 'MOST FUTÓ BLOKK';
      els.activeName.textContent = block.name || 'Névtelen blokk';
      els.position.textContent = `BLOKK ${active + 1} / ${state.blocks.length}  ·  VÉGE ${formatTime(item.end)}`;
      els.countdown.textContent = formatClockCountdown(remaining);
      els.countdownLabel.textContent = 'HÁTRALÉVŐ IDŐ';
      els.countdownWrap.dataset.state = colorState;
      els.phase.textContent = 'ÉLŐ';
      els.livePill.classList.add('is-running');
      els.livePill.classList.remove('is-waiting');
      els.progressFill.style.width = `${progress}%`;
      els.progressPercent.textContent = `${Math.floor(progress)}%`;
      els.progress.setAttribute('aria-valuenow', String(Math.floor(progress)));
      els.progress.dataset.state = colorState;
      checkAlerts(block.id, remaining, alertSeconds);
    } else if (next >= 0) {
      els.activeLabel.textContent = 'KÖVETKEZŐ BLOKK';
      els.activeName.textContent = state.blocks[next].name || 'Névtelen blokk';
      els.position.textContent = `${formatTime(schedule[next].start)}-kor kezdődik`;
      els.countdown.textContent = formatClockCountdown(Math.max(0, Math.ceil((schedule[next].start - nowTime) / 1000)));
      els.countdownLabel.textContent = 'KEZDÉSIG';
      els.countdownWrap.dataset.state = 'waiting';
      els.phase.textContent = 'KÉSZENLÉT';
      els.livePill.classList.remove('is-running');
      els.livePill.classList.add('is-waiting');
      if (previousActive && previousActive !== 'finished' && state.vibration && navigator.vibrate) navigator.vibrate([250, 100, 250]);
      previousAlert = null;
      previousActive = null;
    } else if (schedule.length && end && nowTime >= end) {
      if (previousActive && previousActive !== 'finished' && state.vibration && navigator.vibrate) navigator.vibrate([250, 100, 250]);
      els.activeLabel.textContent = 'A TIMING VÉGET ÉRT';
      els.activeName.textContent = state.name || 'Köszönjük!';
      els.position.textContent = 'Minden blokk lefutott';
      els.countdown.textContent = '00:00';
      els.countdownLabel.textContent = 'LEZÁRVA';
      els.countdownWrap.dataset.state = 'idle';
      els.phase.textContent = 'VÉGE';
      els.livePill.classList.remove('is-running', 'is-waiting');
      previousAlert = null;
      previousActive = 'finished';
    } else {
      els.activeLabel.textContent = 'KÖVETKEZŐ BLOKK';
      els.activeName.textContent = state.blocks.length ? 'Készen áll' : 'Állítsd össze a timingot';
      els.position.textContent = state.blocks.length ? `Kezdés · ${state.start} · ${state.date}` : 'A pontos idő alapján követi a menetrendet';
      els.countdown.textContent = '00:00';
      els.countdownLabel.textContent = 'HÁTRALÉVŐ IDŐ';
      els.countdownWrap.dataset.state = 'idle';
      els.phase.textContent = 'KÉSZENLÉT';
      els.livePill.classList.remove('is-running', 'is-waiting');
      previousAlert = null;
      previousActive = null;
    }

    if (active < 0) {
      els.progressFill.style.width = '0%';
      els.progressPercent.textContent = '0%';
      els.progress.setAttribute('aria-valuenow', '0');
      els.progress.dataset.state = 'idle';
    }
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

  function checkAlerts(blockId, remaining, alertSeconds) {
    if (previousActive && previousActive !== blockId && previousActive !== 'finished' && state.vibration && navigator.vibrate) navigator.vibrate([250, 100, 250]);
    if (state.vibration && navigator.vibrate && alertSeconds > 0 && remaining <= alertSeconds && previousAlert !== blockId) {
      navigator.vibrate(250);
      previousAlert = blockId;
    }
    previousActive = blockId;
    if (remaining > alertSeconds) previousAlert = null;
  }

  function updateCardHighlights() {
    [...els.list.children].forEach((item, index) => {
      item.classList.toggle('is-current', index === currentIndex);
      item.classList.toggle('is-next', index === currentIndex + 1);
    });
    [...els.calendar.querySelectorAll('.calendar-block')].forEach((item, index) => {
      item.classList.toggle('is-current', index === currentIndex);
    });
  }

  function updateNotes() {
    const schedule = getSchedule();
    const nowTime = new Date();
    const finishedIndex = currentIndex < 0
      ? schedule.reduce((last, block, index) => nowTime >= block.end ? index : last, -1)
      : -1;
    const noteIndex = currentIndex >= 0 ? currentIndex : finishedIndex;
    const noteBlock = noteIndex >= 0 ? state.blocks[noteIndex] : null;
    const noteSchedule = noteIndex >= 0 ? schedule[noteIndex] : null;
    const noteTag = currentIndex >= 0 ? 'MOST FUTÓ' : 'LEFUTOTT';
    const nextIndex = currentIndex >= 0 ? currentIndex + 1 : schedule.findIndex((block) => nowTime < block.start);
    const nextBlock = nextIndex >= 0 ? state.blocks[nextIndex] : null;
    const nextSchedule = nextIndex >= 0 ? schedule[nextIndex] : null;
    els.notesCurrent.innerHTML = noteBlock ? noteCard(noteBlock, noteSchedule, 'current-note', noteTag) : '<p class="note-empty">Jelenleg nincs futó produkció.</p>';
    els.notesNext.innerHTML = nextBlock ? noteCard(nextBlock, nextSchedule, 'next-note', 'KÖVETKEZŐ') : '<p class="note-empty">Nincs következő produkció.</p>';
    els.compactCurrentNote.innerHTML = noteBlock ? noteCard(noteBlock, noteSchedule, 'current-note', noteTag) : '';
    els.notesCount.textContent = String((noteBlock ? 1 : 0) + (nextBlock ? 1 : 0));
  }

  function noteCard(block, schedule, className, tag) {
    return `<article class="note-card ${className}">
      <div class="note-card-heading">
        <div><div class="note-card-tag">${tag}</div><h3>${escapeHtml(block.name || 'Névtelen blokk')}</h3></div>
        <span class="note-time">${schedule ? `${formatTime(schedule.start)}–${formatTime(schedule.end)}` : ''}</span>
      </div>
      <p class="note-text">${block.notes ? escapeHtml(block.notes) : 'Ehhez a blokkhoz még nincs jegyzet.'}</p>
    </article>`;
  }

  function renderCalendar() {
    const schedule = getSchedule();
    const previousScrollTop = els.calendarScroll.scrollTop;
    const startOfDay = zonedDateTime(state.date, '00:00', state.timeZone);
    const lastEnd = schedule.at(-1)?.end || new Date(startOfDay.getTime() + 24 * 60 * 60_000);
    const hours = Math.max(24, Math.min(48, Math.ceil((lastEnd - startOfDay) / 3_600_000)));
    const dateLabel = new Intl.DateTimeFormat('hu-HU', { timeZone: state.timeZone, weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }).format(startOfDay);
    els.calendarDayLabel.textContent = dateLabel;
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
      const height = Math.max(25, ((item.end - item.start) / 3_600_000) * 52);
      if (top >= hours * 52 || top + height <= 0) return;
      const block = state.blocks[index];
      const durationMinutes = (item.end - item.start) / 60_000;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `calendar-block${index === currentIndex ? ' is-current' : ''}${durationMinutes < 45 ? ' is-compact' : ''}`;
      card.dataset.id = block.id;
      card.style.top = `${Math.max(0, top)}px`;
      card.style.height = `${Math.max(25, Math.min(height, hours * 52 - top))}px`;
      card.title = `${formatTime(item.start)}–${formatTime(item.end)} · Húzd a blokkot az áthelyezéshez, a széleit az időtartamhoz.`;
      card.setAttribute('aria-label', `${block.name}, ${formatTime(item.start)}–${formatTime(item.end)}. Húzd a blokkot áthelyezéshez, a felső vagy alsó szélét az időtartamhoz.`);
      card.innerHTML = `
        <span class="calendar-resize-handle resize-start" data-edge="start" aria-hidden="true"></span>
        <strong>${escapeHtml(block.name || 'Névtelen blokk')}</strong>
        <span class="calendar-block-time">${formatTime(item.start)}–${formatTime(item.end)}</span>
        <span class="calendar-resize-handle resize-end" data-edge="end" aria-hidden="true"></span>`;
      card.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return;
        const edge = event.target.closest('.calendar-resize-handle')?.dataset.edge || 'move';
        calendarDrag = {
          id: block.id,
          pointerId: event.pointerId,
          startY: event.clientY,
          startTop: top,
          startHeight: height,
          duration: (item.end - item.start) / 60_000,
          delta: 0,
          edge,
          card,
        };
        event.preventDefault();
        card.setPointerCapture(event.pointerId);
        card.classList.add('is-dragging');
      });
      card.addEventListener('pointermove', (event) => {
        if (!calendarDrag || calendarDrag.id !== block.id || calendarDrag.pointerId !== event.pointerId) return;
        const movement = Math.round(((event.clientY - calendarDrag.startY) / 52) * 12) * 5;
        if (calendarDrag.edge === 'start') {
          const earliestDelta = Math.ceil((-calendarDrag.startTop / 52 * 60) / 5) * 5;
          calendarDrag.delta = Math.max(Math.max(calendarDrag.duration - 1440, earliestDelta), Math.min(calendarDrag.duration - 5, movement));
          card.style.top = `${Math.max(0, calendarDrag.startTop + (calendarDrag.delta / 60) * 52)}px`;
          card.style.height = `${Math.max(25, calendarDrag.startHeight - (calendarDrag.delta / 60) * 52)}px`;
        } else if (calendarDrag.edge === 'end') {
          const latestDelta = Math.floor(((hours * 52 - top - calendarDrag.startHeight) / 52 * 60) / 5) * 5;
          calendarDrag.delta = Math.max(5 - calendarDrag.duration, Math.min(Math.min(1440 - calendarDrag.duration, latestDelta), movement));
          card.style.height = `${Math.max(25, calendarDrag.startHeight + (calendarDrag.delta / 60) * 52)}px`;
        } else {
          const earliestDelta = Math.ceil((-top / 52 * 60) / 5) * 5;
          const latestDelta = Math.floor(((hours * 52 - top - height) / 52 * 60) / 5) * 5;
          calendarDrag.delta = Math.max(earliestDelta, Math.min(latestDelta, movement));
          card.style.top = `${Math.max(0, calendarDrag.startTop + (calendarDrag.delta / 60) * 52)}px`;
        }
      });
      card.addEventListener('pointerup', (event) => {
        if (!calendarDrag || calendarDrag.id !== block.id || calendarDrag.pointerId !== event.pointerId) return;
        const drag = calendarDrag;
        calendarDrag = null;
        card.classList.remove('is-dragging');
        if (drag.delta) {
          const shift = drag.edge === 'move' ? drag.delta : 0;
          const startShift = drag.edge === 'start' ? drag.delta : shift;
          const endShift = drag.edge === 'end' ? drag.delta : shift;
          const newStart = new Date(item.start.getTime() + startShift * 60_000);
          const newEnd = new Date(item.end.getTime() + endShift * 60_000);
          block.startTime = formatTime(newStart);
          block.duration = Math.max(0, Math.round((newEnd - newStart) / 60_000));
          block.deadline = formatTime(newEnd);
          persist();
          render();
        }
      });
      card.addEventListener('pointercancel', () => {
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

  function formatDuration(seconds) {
    const safeSeconds = Math.max(0, Math.floor(seconds));
    const hours = Math.floor(safeSeconds / 3600);
    const minutes = Math.floor((safeSeconds % 3600) / 60);
    const remaining = safeSeconds % 60;
    if (hours > 0) return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(remaining).padStart(2, '0')}`;
    return `${String(minutes).padStart(2, '0')}:${String(remaining).padStart(2, '0')}`;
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
    const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    for (const line of lines) {
      const keyValue = line.match(/^(nap|esem[eé]ny|d[aá]tum|kezd[eé]s|start|id[oő]z[oő]na|timezone|piros jelz[eé]s|alert)\s*:\s*(.*)$/i);
      if (keyValue) {
        const key = keyValue[1].toLocaleLowerCase('hu-HU');
        const value = keyValue[2].trim();
        if (key === 'nap' || key === 'esemény') parsed.name = value.slice(0, 80);
        else if (key === 'dátum' && isValidDate(value)) parsed.date = value;
        else if ((key === 'kezdés' || key === 'start') && isValidTime(value)) {
          parsed.start = value;
          hasExplicitStart = true;
        }
        else if ((key === 'időzóna' || key === 'timezone') && isValidTimeZone(value)) parsed.timeZone = value;
        else if (key === 'piros jelzés' || key === 'alert') {
          const minutes = Number(value.match(/\d+/)?.[0]);
          if (validMinutes(minutes)) parsed.alertMinutes = minutes;
        }
        continue;
      }
      if (/^(blokk(?:\s+n[eé]v(?:e)?)?|block(?:\s+name)?|n[eé]v(?:e)?|name)\s*[|;]/i.test(line) || /^[-–—_=]{3,}$/.test(line)) continue;
      const timeRange = line.match(/\b([01]?\d|2[0-3]):([0-5]\d)\s*[-–—]\s*([01]?\d|2[0-3]):([0-5]\d)\s+(.+)$/);
      if (timeRange) {
        const start = `${timeRange[1].padStart(2, '0')}:${timeRange[2]}`;
        const end = `${timeRange[3].padStart(2, '0')}:${timeRange[4]}`;
        const duration = minutesBetweenTimes(start, end);
        blocks.push({ id: makeId(), name: timeRange[5].trim().slice(0, 100), startTime: start, duration, deadline: end, notes: '' });
        if (blocks.length === 1 && !hasExplicitStart) parsed.start = start;
        continue;
      }
      let fields = line.split(/\s*[|;]\s*/);
      if (fields.length < 2) {
        const timeLine = line.match(/^(\d{1,2}:\d{2})\s*[-–—]\s*(.+)$/);
        const scheduledStart = timeLine && isValidTime(timeLine[1].length === 4 ? `0${timeLine[1]}` : timeLine[1])
          ? (timeLine[1].length === 4 ? `0${timeLine[1]}` : timeLine[1])
          : '';
        const content = timeLine ? timeLine[2] : line;
        const durationTail = content.match(/^(.*?)(?:\s*\((\d+(?:[.,]\d+)?)\s*(?:m|min|perc)\)|\s*[-–—,]\s*(\d+(?:[.,]\d+)?)\s*(?:m|min|perc))$/i);
        const name = (durationTail ? durationTail[1] : content).trim();
        const durationText = durationTail?.[2] || durationTail?.[3];
        if (!name || (!scheduledStart && !durationText)) continue;
        const duration = durationText ? Number(durationText.replace(',', '.')) : 30;
        if (scheduledStart) {
          if (!hasExplicitStart && !previousTimedBlock && blocks.length === 0) parsed.start = scheduledStart;
          if (previousTimedBlock) {
            const previous = blocks[previousTimedBlock.index];
            previous.deadline = scheduledStart;
            previous.duration = minutesBetweenTimes(previousTimedBlock.time, scheduledStart);
          }
        }
        blocks.push({ id: makeId(), name, duration, startTime: scheduledStart, deadline: '', notes: '' });
        if (scheduledStart) previousTimedBlock = { index: blocks.length - 1, time: scheduledStart };
        continue;
      }
      const [name, durationText = '', deadlineText = '', ...noteParts] = fields;
      if (!name || /^(név|name|produkció)$/i.test(name)) continue;
      const rowStart = isValidTime(fields[1]) ? fields[1] : '';
      const rowEnd = isValidTime(fields[2]) ? fields[2] : '';
      if (rowStart && rowEnd) {
        const duration = minutesBetweenTimes(rowStart, rowEnd);
        blocks.push({
          id: makeId(),
          name: name.slice(0, 100),
          duration,
          startTime: rowStart,
          deadline: rowEnd,
          notes: noteParts.join(' | ').slice(0, 2000),
        });
        if (blocks.length === 1 && !hasExplicitStart) parsed.start = rowStart;
        continue;
      }
      const durationMatch = durationText.match(/(\d+(?:[.,]\d+)?)/);
      const duration = durationMatch ? Number(durationMatch[1].replace(',', '.')) : 30;
      const deadlineMatch = deadlineText.match(/\b([01]?\d|2[0-3]):[0-5]\d\b/);
      blocks.push({
        id: makeId(),
        name: name.slice(0, 100),
        duration: validMinutes(duration) ? duration : 30,
        startTime: isValidTime(fields[1]) ? fields[1] : '',
        deadline: deadlineMatch ? `${deadlineMatch[1].padStart(2, '0')}:${deadlineMatch[0].slice(-2)}` : '',
        notes: noteParts.join(' | ').slice(0, 2000),
      });
    }
    if (!blocks.length) throw new Error('Nem találtam blokkokat. Használd a „Blokk neve | 30m | 19:00 | jegyzet” formátumot.');
    parsed.blocks = blocks.slice(0, 80);
    return normalizeState(parsed);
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

  async function updateWakeLock() {
    if (state.keepAwake && document.visibilityState === 'visible' && !('wakeLock' in navigator)) {
      if (!wakeLockErrorShown) {
        showToast('A képernyő ébren tartását ez a böngésző nem támogatja.');
        wakeLockErrorShown = true;
      }
      return;
    }
    if (!state.keepAwake || document.visibilityState !== 'visible') {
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
      if (!wakeLockErrorShown) {
        console.warn('A képernyő ébren tartása nem érhető el.', error);
        showToast('A képernyő ébren tartását a böngésző nem engedélyezte.');
        wakeLockErrorShown = true;
      }
    }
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
  function addBlock() {
    state.blocks.push({ id: makeId(), name: 'Új blokk', duration: 30, deadline: '', notes: '' });
    persist();
    render();
    els.list.lastElementChild?.querySelector('.block-name-input')?.focus();
  }

  els.name.addEventListener('input', () => { state.name = els.name.value.slice(0, 80); persist(); });
  els.date.addEventListener('change', () => { if (isValidDate(els.date.value)) state.date = els.date.value; persist(); render(); });
  els.start.addEventListener('change', () => { if (isValidTime(els.start.value)) state.start = els.start.value; persist(); render(); });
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
    if (!validMinutes(minutes)) {
      els.alertMinutes.value = state.alertMinutes;
      showToast('A piros jelzés 0 és 1440 perc közötti érték lehet.');
      return;
    }
    state.alertMinutes = minutes;
    persist();
    tick();
  });
  els.keepAwake.addEventListener('change', () => {
    state.keepAwake = els.keepAwake.checked;
    persist();
    updateWakeLock();
  });
  els.vibration.addEventListener('change', () => {
    state.vibration = els.vibration.checked;
    persist();
    if (state.vibration && !navigator.vibrate) showToast('A rezgést ez az eszköz vagy böngésző nem támogatja.');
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
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
      else if (document.documentElement.webkitRequestFullscreen) document.documentElement.webkitRequestFullscreen();
      else showToast('A teljes képernyős mód nem támogatott ebben a böngészőben.');
    } catch (error) {
      console.warn('A teljes képernyős mód indítása nem sikerült.', error);
      showToast('A teljes képernyős módot a böngésző nem engedélyezte.');
    }
  });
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
