/* ============================================================
   APP — Entry point, module orchestrator
   ============================================================ */

import { AppState } from './state.js';
import { SyncManager } from './sync.js';
import { PomodoroTimer } from './timer.js';
import { TaskManager } from './tasks.js';
import { StatsManager } from './stats.js';
import { AuthManager } from './auth.js';
import { SettingsManager } from './settings.js';
import { SoundEngine } from './sounds.js';

// Export supabase for settings.js export
export let supabase = null;

async function boot() {
  // Init Supabase
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
  supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  SyncManager.init(supabase);
  AuthManager.init(supabase);
  await StatsManager.init(supabase);

  // Check auth
  const user = await AuthManager.checkSession();
  if (!user) {
    AuthManager.showScreen();
    return;
  }

  AuthManager.hideScreen();
  await initApp();
}

async function initApp() {
  // Load all data from Supabase
  const remote = await SyncManager.loadAll();

  if (remote?.settings) {
    AppState.set('settings', remote.settings);
    localStorage.setItem('fr_settings_id', remote.settings.id);
  }
  if (remote?.tasks) {
    AppState.set('tasks', remote.tasks);
  }
  if (remote?.stats) {
    AppState.set('todayStats', {
      pomodoros_completed: remote.stats.pomodoros_completed || 0,
      total_focus_seconds: remote.stats.total_focus_seconds || 0,
      tasks_completed: remote.stats.tasks_completed || 0,
      longest_streak: remote.stats.longest_streak || 0,
    });
  }
  if (remote?.todaySessions) {
    AppState.set('todaySessions', remote.todaySessions);
  }

  const settings = AppState.get('settings');
  SoundEngine.init(settings.ambient_sound, settings.volume || 40);
  SettingsManager.init(supabase);
  SettingsManager._applyTheme(settings.theme || 'system');

  // Check onboarding
  const onboarded = SyncManager.isOnboarded() || !!remote?.settings;
  if (!onboarded) {
    showOnboarding();
    return;
  }

  startMainApp(remote?.timerState);
}

function startMainApp(timerState) {
  const timer = new PomodoroTimer();
  window._timer = timer;

  TaskManager.init();
  TaskManager.resurface(); // Bring back recurring tasks for today
  TaskManager.render();
  renderSessionLog();
  renderSessionPips();

  // Check for resumable timer state
  if (timerState) {
    const resume = SyncManager.resolveTimerResume(timerState);
    if (resume?.remaining) {
      AppState.set('timer', {
        sessionType: timerState.session_type,
        sessionNumber: timerState.session_number || 1,
        secondsRemaining: resume.remaining,
        totalSeconds: timer.getDuration(timerState.session_type),
        status: 'paused',
      });
      timer.pausedRemaining = resume.remaining;
      document.documentElement.setAttribute('data-session', timerState.session_type);
      showToast(`Session paused — ${fmtTime(resume.remaining)} remaining`);
    } else if (resume?.interrupted) {
      showToast('Your last session was interrupted. Starting fresh.');
    }
  }

  bindTimerUI(timer);
  bindNavigation();
  bindKeyboard(timer);
  bindSessionLogEvents();

  AppState.on('state:todaySessions', () => renderSessionLog());

  // Focus mode: Cmd+Shift+F
  document.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === 'f' || e.key === 'F')) {
      e.preventDefault();
      document.body.classList.toggle('focus-mode');
      const on = document.body.classList.contains('focus-mode');
      announce(on ? 'Focus mode on' : 'Focus mode off');
    }
  });

  // Wire auth events
  AppState.on('auth:signout', () => AuthManager.signOut());
  AppState.on('auth:change', ({ user }) => {
    if (!user) { AuthManager.showScreen(); }
  });

  // Render initial timer state
  renderTimerDisplay();
  updateSessionBadge();
  document.documentElement.setAttribute('data-session', AppState.get('timer').sessionType);
}

// ---- Timer UI ----

function bindTimerUI(timer) {
  const startBtn   = document.getElementById('timer-start');
  const resetBtn   = document.getElementById('timer-reset');
  const skipBtn    = document.getElementById('timer-skip');
  const breakCta   = document.getElementById('break-cta');

  startBtn?.addEventListener('click', () => toggleTimer(timer));
  resetBtn?.addEventListener('click', () => { timer.reset(); renderTimerDisplay(); updateSessionBadge(); });
  skipBtn?.addEventListener('click',  () => { timer.skip(); renderTimerDisplay(); updateSessionBadge(); });
  breakCta?.addEventListener('click', () => {
    breakCta.classList.remove('visible');
    timer._advance(true);
  });

  // Mode buttons in sidebar
  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.mode;
      document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      timer.switchMode(mode);
      renderTimerDisplay();
      updateSessionBadge();
    });
  });

  // Timer tick
  AppState.on('timer:tick', ({ remaining, total }) => {
    const timerEl = document.getElementById('timer-display');
    const bar = document.getElementById('timer-progress-bar');
    if (timerEl) timerEl.textContent = fmtTime(remaining);
    if (bar) {
      const pct = total > 0 ? Math.min(100, ((total - remaining) / total) * 100) : 0;
      bar.style.width = `${pct}%`;
    }
  });

  // Timer status changes
  AppState.on('state:timer', t => {
    const timerEl = document.getElementById('timer-display');
    const bar = document.getElementById('timer-progress-bar');
    const startBtn = document.getElementById('timer-start');
    const badge = document.getElementById('session-badge');

    if (timerEl) {
      timerEl.classList.toggle('running', t.status === 'running');
      timerEl.classList.toggle('paused', t.status === 'paused');
      timerEl.classList.toggle('complete', t.status === 'complete');
    }
    if (bar) {
      bar.classList.toggle('visible', t.status !== 'idle');
      if (t.status === 'complete') bar.style.width = '100%';
    }
    if (startBtn) {
      startBtn.textContent = t.status === 'running' ? 'Pause' : t.status === 'paused' ? 'Resume' : 'Start';
    }
    updateSessionBadge();
    renderSessionPips();
  });

  // Timer status changes announcement
  AppState.on('state:timer', t => {
    if (t.status === 'paused') announce('Timer paused');
    if (t.status === 'idle' && t.secondsRemaining === t.totalSeconds) announce('Timer reset');
  });

  // Timer complete
  AppState.on('timer:complete', ({ sessionType }) => {
    const bar = document.getElementById('timer-progress-bar');
    if (bar && sessionType === 'work') {
      setTimeout(() => { bar.style.background = 'var(--color-complete)'; }, 300);
    }

    const settings = AppState.get('settings');
    const breakCta = document.getElementById('break-cta');
    if (sessionType === 'work' && !settings.auto_start_breaks && breakCta) {
      breakCta.classList.add('visible');
      const nextType = AppState.get('timer').sessionNumber >= settings.sessions_before_long_break ? 'Long break' : 'Short break';
      breakCta.querySelector('.break-cta-label').textContent = `${nextType} ready`;
    }

    if (sessionType === 'work') {
      TaskManager.incrementCompleted(AppState.get('activeTaskId'));
    }
    renderSessionLog();
  });
}

function toggleTimer(timer) {
  const status = AppState.get('timer').status;
  if (status === 'running') {
    timer.pause();
  } else if (status === 'paused') {
    timer.resume();
    announce('Timer resumed');
  } else {
    const bar = document.getElementById('timer-progress-bar');
    if (bar) { bar.style.width = '0%'; bar.style.background = ''; }
    document.getElementById('break-cta')?.classList.remove('visible');
    timer.start(timer.getDuration(timer.sessionType));
    const t = AppState.get('timer');
    const labels = { work: 'Work session started', short_break: 'Short break started', long_break: 'Long break started' };
    announce(labels[t.sessionType] || 'Timer started');
  }
}

function renderTimerDisplay() {
  const t = AppState.get('timer');
  const timerEl = document.getElementById('timer-display');
  const bar = document.getElementById('timer-progress-bar');
  const startBtn = document.getElementById('timer-start');
  if (timerEl) timerEl.textContent = fmtTime(t.secondsRemaining);
  if (bar) { bar.classList.toggle('visible', t.status !== 'idle'); bar.style.width = '0%'; }
  if (startBtn) startBtn.textContent = t.status === 'paused' ? 'Resume' : 'Start';
  updateSessionBadge();
}

function updateSessionBadge() {
  const t = AppState.get('timer');
  const badge = document.getElementById('session-badge');
  const s = AppState.get('settings');
  if (!badge) return;
  const labels = { work: 'WORK', short_break: 'SHORT BREAK', long_break: 'LONG BREAK' };
  const label = labels[t.sessionType] || 'WORK';
  if (t.sessionType === 'work') {
    badge.textContent = `${label} · ${t.sessionNumber} of ${s.sessions_before_long_break}`;
  } else {
    badge.textContent = label;
  }
  badge.classList.toggle('visible', t.status !== 'idle');
}

function renderSessionPips() {
  const t = AppState.get('timer');
  const s = AppState.get('settings');
  const container = document.getElementById('session-pips');
  if (!container) return;
  const total = s.sessions_before_long_break || 4;
  let html = '';
  for (let i = 1; i <= total; i++) {
    let cls = 'session-pip';
    if (i < t.sessionNumber) cls += ' complete';
    else if (i === t.sessionNumber) cls += ' current';
    html += `<span class="${cls}"></span>`;
  }
  container.innerHTML = html;
}

// ---- Session Log ----

function renderSessionLog() {
  const list = document.getElementById('session-log-list');
  if (!list) return;
  const sessions = AppState.get('todaySessions');
  if (!sessions.length) {
    list.innerHTML = `<div class="empty-log">No sessions recorded today.</div>`;
    return;
  }
  const recent = sessions.slice(-8);
  list.innerHTML = recent.map((s, idx) => {
    const startTime = new Date(s.started_at).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit', hour12: false });
    const endTime = s.ended_at ? new Date(s.ended_at).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit', hour12: false }) : '—';
    const task = s.task_id ? (AppState.get('tasks').find(t => t.id === s.task_id)?.title || '—') : (s.type !== 'work' ? '— break —' : '—');
    const dur = fmtDuration(s.actual_duration_seconds);
    const isInterrupted = !s.completed && s.type === 'work';
    const statusIcon = isInterrupted ? '<span class="log-status interrupted">⚡</span>' : '<span class="log-status complete">✓</span>';
    const noteHtml = s.notes
      ? `<div class="log-note-area" style="display:block"><span class="log-note-text">${esc(s.notes)}</span></div>`
      : `<div class="log-note-area"></div>`;
    return `<div class="log-entry" data-session-id="${s.id}">
      <span class="log-dot ${s.type}"></span>
      <div class="log-info">
        <div class="log-time">${startTime} → ${endTime}</div>
        <div class="log-task">${esc(task)}</div>
        ${noteHtml}
      </div>
      <span class="log-duration">${dur}</span>
      ${statusIcon}
      <button class="log-note-trigger" data-idx="${idx}" title="Add note">+ note</button>
    </div>`;
  }).join('');
}

function bindSessionLogEvents() {
  document.getElementById('session-log-list')?.addEventListener('click', e => {
    const trigger = e.target.closest('.log-note-trigger');
    if (!trigger) return;
    const entry = trigger.closest('.log-entry');
    const noteArea = entry?.querySelector('.log-note-area');
    if (!noteArea) return;
    const sessionId = entry.dataset.sessionId;
    const existingNote = AppState.get('todaySessions').find(s => s.id === sessionId)?.notes;
    noteArea.style.display = 'block';
    noteArea.innerHTML = `<input class="log-note-input" type="text" placeholder="Add a note…" value="${existingNote || ''}" autofocus>`;
    const input = noteArea.querySelector('input');
    input?.focus();
    input?.addEventListener('keydown', async e => {
      if (e.key === 'Enter') {
        const note = input.value.trim();
        noteArea.innerHTML = `<span class="log-note-text">${esc(note)}</span>`;
        trigger.textContent = '+ note';
        // Update in state and sync
        const sessions = AppState.get('todaySessions').map(s =>
          s.id === sessionId ? { ...s, notes: note } : s
        );
        AppState.set('todaySessions', sessions);
        SyncManager.persistSession({ id: sessionId, notes: note });
      }
      if (e.key === 'Escape') {
        noteArea.innerHTML = existingNote ? `<span class="log-note-text">${esc(existingNote)}</span>` : '';
        if (!existingNote) noteArea.style.display = 'none';
      }
    });
  });

  document.getElementById('show-all-sessions')?.addEventListener('click', e => {
    const list = document.getElementById('session-log-list');
    const btn = e.target;
    const sessions = AppState.get('todaySessions');
    if (sessions.length <= 8) return;
    // Toggle full view
    const isExpanded = btn.dataset.expanded === 'true';
    btn.dataset.expanded = !isExpanded;
    btn.textContent = isExpanded ? 'Show all today →' : '← Show less';
    if (!isExpanded) {
      // Render all
      const allSessions = sessions;
      list.innerHTML = allSessions.map((s, idx) => {
        const startTime = new Date(s.started_at).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit', hour12: false });
        const endTime = s.ended_at ? new Date(s.ended_at).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit', hour12: false }) : '—';
        const task = AppState.get('tasks').find(t => t.id === s.task_id)?.title || (s.type !== 'work' ? '— break —' : '—');
        const dur = fmtDuration(s.actual_duration_seconds);
        const isInterrupted = !s.completed && s.type === 'work';
        const statusIcon = isInterrupted ? '<span class="log-status interrupted">⚡</span>' : '<span class="log-status complete">✓</span>';
        return `<div class="log-entry" data-session-id="${s.id}">
          <span class="log-dot ${s.type}"></span>
          <div class="log-info">
            <div class="log-time">${startTime} → ${endTime}</div>
            <div class="log-task">${esc(task)}</div>
            <div class="log-note-area">${s.notes ? `<span class="log-note-text">${esc(s.notes)}</span>` : ''}</div>
          </div>
          <span class="log-duration">${dur}</span>
          ${statusIcon}
          <button class="log-note-trigger" data-idx="${idx}" title="Add note">+ note</button>
        </div>`;
      }).join('');
    } else {
      renderSessionLog();
    }
  });
}

// ---- Navigation ----

function bindNavigation() {
  const navItems = document.querySelectorAll('[data-view]');
  navItems.forEach(btn => {
    btn.addEventListener('click', () => {
      const view = btn.dataset.view;
      setView(view);
    });
  });
}

function setView(view) {
  AppState.set('currentView', view);
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById(`view-${view}`)?.classList.add('active');
  document.querySelectorAll('[data-view]').forEach(b => {
    b.classList.toggle('active', b.dataset.view === view);
  });
  if (view === 'stats') StatsManager.render();
}

// ---- Keyboard shortcuts ----

function bindKeyboard(timer) {
  document.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

    if (e.key === '?' && !e.metaKey && !e.ctrlKey) {
      toggleShortcutOverlay();
      return;
    }

    // Cmd/Ctrl+, settings
    if ((e.metaKey || e.ctrlKey) && e.key === ',') {
      e.preventDefault();
      SettingsManager.open();
      return;
    }

    switch (e.key) {
      case ' ':
        e.preventDefault();
        toggleTimer(timer);
        break;
      case 's': case 'S':
        timer.skip();
        renderTimerDisplay();
        updateSessionBadge();
        break;
      case 'r': case 'R':
        timer.reset();
        renderTimerDisplay();
        break;
      case 't': case 'T':
        TaskManager.focusAddInput();
        break;
      case '1':
        switchModeKey('work', timer);
        break;
      case '2':
        switchModeKey('short_break', timer);
        break;
      case '3':
        switchModeKey('long_break', timer);
        break;
      case 'Escape':
        SettingsManager.close();
        closeShortcutOverlay();
        break;
    }
  });
}

function switchModeKey(mode, timer) {
  document.querySelectorAll('.mode-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
  timer.switchMode(mode);
  renderTimerDisplay();
  updateSessionBadge();
}

function toggleShortcutOverlay() {
  const el = document.getElementById('shortcut-overlay');
  el?.classList.toggle('open');
}
function closeShortcutOverlay() {
  document.getElementById('shortcut-overlay')?.classList.remove('open');
}

// ---- Onboarding ----

function showOnboarding() {
  document.getElementById('view-timer')?.classList.remove('active');
  const ob = document.getElementById('onboarding-screen');
  if (ob) ob.classList.add('active');

  let step = 1;
  const state = {
    work_duration: 25,
    sessions_before_long_break: 4,
    daily_goal: 8,
  };

  const renderStep = () => {
    const counter = document.getElementById('ob-step-counter');
    if (counter) counter.textContent = `Step ${step} of 3`;

    document.querySelectorAll('.ob-step').forEach(s => {
      s.style.display = parseInt(s.dataset.step) === step ? '' : 'none';
    });
  };

  renderStep();

  // Step 1: work duration slider
  const durationSlider = document.getElementById('ob-duration-slider');
  const durationVal = document.getElementById('ob-duration-val');
  durationSlider?.addEventListener('input', () => {
    state.work_duration = parseInt(durationSlider.value);
    if (durationVal) durationVal.textContent = `${state.work_duration} min`;
  });

  // Step 2: sessions
  document.querySelectorAll('#ob-sessions-options .onboarding-option-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#ob-sessions-options .onboarding-option-btn').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      state.sessions_before_long_break = parseInt(btn.dataset.val);
    });
  });

  // Step 3: daily goal
  document.querySelectorAll('#ob-goal-options .onboarding-option-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#ob-goal-options .onboarding-option-btn').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      state.daily_goal = parseInt(btn.dataset.val);
    });
  });

  document.getElementById('ob-next-btn')?.addEventListener('click', async () => {
    if (step < 3) {
      step++;
      renderStep();
    } else {
      // Save and proceed
      AppState.set('settings', state);
      SyncManager.persistSettings(AppState.get('settings'));
      SyncManager.setOnboarded();
      ob.classList.remove('active');
      document.getElementById('view-timer')?.classList.add('active');
      startMainApp(null);
    }
  });
}

// ---- Helpers ----

function fmtTime(seconds) {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60).toString().padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}`;
}

function fmtDuration(seconds) {
  if (!seconds) return '—';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function esc(str) {
  return String(str || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function announce(msg) {
  const el = document.getElementById('timer-announcer');
  if (!el) return;
  el.textContent = '';
  setTimeout(() => { el.textContent = msg; }, 50);
}

window.announce = announce;

function showToast(msg, duration = 3500) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = msg;
  container.appendChild(toast);
  setTimeout(() => {
    toast.classList.add('leaving');
    setTimeout(() => toast.remove(), 300);
  }, duration);
}

window.showToast = showToast;

boot().catch(console.error);
