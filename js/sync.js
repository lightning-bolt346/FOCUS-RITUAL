/* ============================================================
   SYNC — Supabase sync + offline queue + heartbeat
   ============================================================ */

import { AppState } from './state.js';

const QUEUE_KEY = 'fr_sync_queue';
const TIMER_KEY = 'fr_timer_state';
const ONBOARDED_KEY = 'fr_onboarded';

let _supabase = null;

export const SyncManager = {
  init(supabaseClient) {
    _supabase = supabaseClient;
    window.addEventListener('online', () => this.flushQueue());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.flushQueue();
    });
  },

  // ---- Queue management ----

  _getQueue() {
    try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); } catch { return []; }
  },
  _setQueue(q) {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
  },

  async _enqueue(table, data, mode = 'upsert') {
    const queue = this._getQueue();
    // Deduplicate by id if present — keep latest
    if (data.id) {
      const idx = queue.findIndex(i => i.table === table && i.data.id === data.id);
      if (idx !== -1) queue.splice(idx, 1);
    }
    queue.push({ table, data, mode, timestamp: Date.now() });
    this._setQueue(queue);
    if (navigator.onLine) this.flushQueue();
  },

  async flushQueue() {
    if (!_supabase) return;
    const { data: { user } } = await _supabase.auth.getUser().catch(() => ({ data: { user: null } }));
    if (!user) return;

    const queue = this._getQueue();
    if (!queue.length) return;

    const failed = [];
    for (const item of queue) {
      try {
        const payload = { ...item.data, user_id: user.id };
        const { error } = await _supabase.from(item.table).upsert(payload, { onConflict: 'id' });
        if (error) failed.push(item);
      } catch {
        failed.push(item);
      }
    }
    this._setQueue(failed);
  },

  // ---- Persist helpers ----

  persistTimerState(data) {
    localStorage.setItem(TIMER_KEY, JSON.stringify({ ...data, updated_at: Date.now() }));
    this._enqueue('timer_state', { id: this._timerStateId(), ...data });
  },

  _timerStateId() {
    let id = localStorage.getItem('fr_timer_state_id');
    if (!id) { id = crypto.randomUUID(); localStorage.setItem('fr_timer_state_id', id); }
    return id;
  },

  persistSession(data) {
    this._enqueue('sessions', { started_at: new Date().toISOString(), ...data });
  },

  persistDailyStats(stats) {
    const today = new Date().toISOString().slice(0, 10);
    this._enqueue('daily_stats', {
      id: this._dailyStatsId(today),
      date: today,
      ...stats,
    });
  },

  _dailyStatsId(date) {
    const key = `fr_daily_stats_id_${date}`;
    let id = localStorage.getItem(key);
    if (!id) { id = crypto.randomUUID(); localStorage.setItem(key, id); }
    return id;
  },

  persistSettings(settings) {
    this._enqueue('user_settings', { id: this._settingsId(), ...settings });
  },

  _settingsId() {
    let id = localStorage.getItem('fr_settings_id');
    if (!id) { id = crypto.randomUUID(); localStorage.setItem('fr_settings_id', id); }
    return id;
  },

  persistTask(task) {
    this._enqueue('tasks', task);
  },

  // ---- Load on startup ----

  async loadAll() {
    if (!_supabase) return null;
    const { data: { user } } = await _supabase.auth.getUser().catch(() => ({ data: { user: null } }));
    if (!user) return null;

    const [settingsRes, tasksRes, statsRes, timerRes, sessionsRes] = await Promise.all([
      _supabase.from('user_settings').select('*').eq('user_id', user.id).single(),
      _supabase.from('tasks').select('*').eq('user_id', user.id).neq('status', 'archived').order('created_at', { ascending: true }),
      _supabase.from('daily_stats').select('*').eq('user_id', user.id).eq('date', new Date().toISOString().slice(0, 10)).single(),
      _supabase.from('timer_state').select('*').eq('user_id', user.id).single(),
      _supabase.from('sessions').select('*').eq('user_id', user.id)
        .gte('started_at', new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z')
        .order('started_at', { ascending: true }),
    ]);

    return {
      settings: settingsRes.data,
      tasks: tasksRes.data || [],
      stats: statsRes.data,
      timerState: timerRes.data,
      todaySessions: sessionsRes.data || [],
    };
  },

  isOnboarded() {
    return localStorage.getItem(ONBOARDED_KEY) === 'true';
  },

  setOnboarded() {
    localStorage.setItem(ONBOARDED_KEY, 'true');
  },

  // Resume timer state: checks last heartbeat to reconstruct state
  resolveTimerResume(timerState) {
    if (!timerState || !timerState.is_running) return null;
    const now = Date.now();
    const heartbeat = new Date(timerState.last_heartbeat).getTime();
    const elapsed = (now - heartbeat) / 1000;
    const remaining = timerState.seconds_remaining - elapsed;

    if (elapsed > timerState.seconds_remaining) {
      return { interrupted: true };
    }
    return { remaining: Math.max(0, remaining), sessionType: timerState.session_type, sessionNumber: timerState.session_number };
  },
};
