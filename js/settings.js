/* ============================================================
   SETTINGS — Settings panel + user_settings sync
   ============================================================ */

import { AppState } from './state.js';
import { SyncManager } from './sync.js';
import { SoundEngine } from './sounds.js';

let _supabaseRef = null;

let _debounceTimer = null;

export const SettingsManager = {
  init(supabaseClient) {
    if (supabaseClient) _supabaseRef = supabaseClient;
    this._bindOverlay();
    this._bindControls();
    AppState.on('state:settings', s => this._applyTheme(s.theme));
  },

  open() {
    const overlay = document.getElementById('settings-overlay');
    if (overlay) { overlay.classList.add('open'); this._populateAll(); }
  },

  close() {
    document.getElementById('settings-overlay')?.classList.remove('open');
  },

  _bindOverlay() {
    const overlay = document.getElementById('settings-overlay');
    const backdrop = overlay?.querySelector('.settings-backdrop');
    const closeBtn = document.getElementById('settings-close');
    backdrop?.addEventListener('click', () => this.close());
    closeBtn?.addEventListener('click', () => this.close());
  },

  _bindControls() {
    // Steppers
    document.querySelectorAll('[data-stepper]').forEach(wrap => {
      const key = wrap.dataset.stepper;
      const minVal = parseInt(wrap.dataset.min || 1);
      const maxVal = parseInt(wrap.dataset.max || 120);
      wrap.querySelector('[data-step="-1"]')?.addEventListener('click', () => this._step(key, -1, minVal, maxVal));
      wrap.querySelector('[data-step="1"]')?.addEventListener('click',  () => this._step(key,  1, minVal, maxVal));
    });

    // Segmented: sessions before long break
    document.querySelectorAll('[data-seg="sessions_before_long_break"] .segmented-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-seg="sessions_before_long_break"] .segmented-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this._update('sessions_before_long_break', parseInt(btn.dataset.val));
      });
    });

    // Theme segmented
    document.querySelectorAll('[data-seg="theme"] .segmented-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-seg="theme"] .segmented-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this._update('theme', btn.dataset.val);
      });
    });

    // Toggles
    ['play_during_breaks', 'auto_start_breaks', 'auto_start_work', 'notifications_enabled'].forEach(key => {
      document.getElementById(`toggle-${key}`)?.addEventListener('change', e => {
        if (key === 'notifications_enabled' && e.target.checked) {
          Notification.requestPermission().then(p => {
            if (p !== 'granted') { e.target.checked = false; return; }
            this._update(key, true);
          });
          return;
        }
        this._update(key, e.target.checked);
      });
    });

    // Sound select — also unlocks AudioContext on Safari (requires user gesture)
    document.getElementById('sound-select')?.addEventListener('change', e => {
      SoundEngine.unlock();
      this._update('ambient_sound', e.target.value);
      SoundEngine.setPreset(e.target.value);
    });

    // Volume
    document.getElementById('volume-slider')?.addEventListener('input', e => {
      SoundEngine.setVolume(parseInt(e.target.value));
      this._update('volume', parseInt(e.target.value));
    });

    // Export CSV
    document.getElementById('export-btn')?.addEventListener('click', () => this._exportData('csv'));
    // Export JSON
    document.getElementById('export-json-btn')?.addEventListener('click', () => this._exportData('json'));

    // Sign out
    document.getElementById('signout-btn')?.addEventListener('click', () => {
      AppState.emit('auth:signout');
    });
  },

  _step(key, delta, min, max) {
    const settings = AppState.get('settings');
    const val = Math.min(max, Math.max(min, (settings[key] || 0) + delta));
    const display = document.querySelector(`[data-stepper="${key}"] .stepper-value`);
    if (display) display.textContent = val;
    this._update(key, val);
  },

  _update(key, value) {
    AppState.set('settings', { [key]: value });
    clearTimeout(_debounceTimer);
    _debounceTimer = setTimeout(() => {
      SyncManager.persistSettings(AppState.get('settings'));
    }, 400);
    if (key === 'theme') this._applyTheme(value);
  },

  _applyTheme(theme) {
    const root = document.documentElement;
    if (theme === 'system') {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      root.setAttribute('data-theme', prefersDark ? 'dark' : 'light');
    } else {
      root.setAttribute('data-theme', theme);
    }
  },

  _populateAll() {
    const s = AppState.get('settings');
    const setStepperVal = (key, val) => {
      const el = document.querySelector(`[data-stepper="${key}"] .stepper-value`);
      if (el) el.textContent = val;
    };
    setStepperVal('work_duration', s.work_duration);
    setStepperVal('short_break', s.short_break);
    setStepperVal('long_break', s.long_break);
    setStepperVal('daily_goal', s.daily_goal);

    document.querySelectorAll('[data-seg="sessions_before_long_break"] .segmented-btn').forEach(btn => {
      btn.classList.toggle('active', parseInt(btn.dataset.val) === s.sessions_before_long_break);
    });

    document.querySelectorAll('[data-seg="theme"] .segmented-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.val === s.theme);
    });

    ['play_during_breaks','auto_start_breaks','auto_start_work','notifications_enabled'].forEach(key => {
      const el = document.getElementById(`toggle-${key}`);
      if (el) el.checked = !!s[key];
    });

    const soundSel = document.getElementById('sound-select');
    if (soundSel) soundSel.value = s.ambient_sound || 'none';
  },

  async _exportData(format = 'csv') {
    const csvBtn = document.getElementById('export-btn');
    const jsonBtn = document.getElementById('export-json-btn');
    const btn = format === 'json' ? jsonBtn : csvBtn;
    const origText = btn?.textContent;
    if (btn) btn.textContent = 'Exporting…';
    try {
      const supabase = _supabaseRef;
      if (!supabase) { if (btn) btn.textContent = origText; return; }
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { if (btn) btn.textContent = origText; return; }

      const [sessionsRes, tasksRes] = await Promise.all([
        supabase.from('sessions').select('*').eq('user_id', user.id).order('started_at'),
        supabase.from('tasks').select('*').eq('user_id', user.id).order('created_at'),
      ]);

      const dateStr = new Date().toISOString().slice(0, 10);

      if (format === 'json') {
        const payload = {
          exported_at: new Date().toISOString(),
          sessions: sessionsRes.data || [],
          tasks: tasksRes.data || [],
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = `focus-ritual-export-${dateStr}.json`;
        a.click(); URL.revokeObjectURL(url);
      } else {
        const sessions = sessionsRes.data || [];
        if (!sessions.length) { if (btn) { btn.textContent = 'No data yet'; setTimeout(() => { btn.textContent = origText; }, 2000); } return; }
        const headers = Object.keys(sessions[0]);
        const csv = [headers.join(','), ...sessions.map(row =>
          headers.map(h => JSON.stringify(row[h] ?? '')).join(',')
        )].join('\n');
        const blob = new Blob([csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = `focus-ritual-sessions-${dateStr}.csv`;
        a.click(); URL.revokeObjectURL(url);
      }

      if (btn) btn.textContent = origText;
    } catch {
      if (btn) { btn.textContent = 'Export failed'; setTimeout(() => { btn.textContent = origText; }, 2000); }
    }
  },
};
