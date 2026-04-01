/* ============================================================
   TIMER — Pomodoro engine (tick, pause, reset, skip)
   ============================================================ */

import { AppState } from './state.js';
import { SyncManager } from './sync.js';
import { SoundEngine } from './sounds.js';

export class PomodoroTimer {
  constructor() {
    this.endTime = null;
    this.pausedRemaining = null;
    this.intervalId = null;
    this.sessionStartTime = null;
    this.heartbeatId = null;
    this._currentSessionDbId = null;
  }

  get sessionType() { return AppState.get('timer').sessionType; }
  get sessionNumber() { return AppState.get('timer').sessionNumber; }
  get status() { return AppState.get('timer').status; }

  getDuration(type) {
    const s = AppState.get('settings');
    const map = { work: s.work_duration, short_break: s.short_break, long_break: s.long_break };
    return (map[type] || 25) * 60;
  }

  start() {
    const duration = this.getDuration(this.sessionType);
    const remaining = this.pausedRemaining ?? duration;

    this.sessionStartTime = Date.now();
    this.endTime = Date.now() + (remaining * 1000);
    this.pausedRemaining = null;

    AppState.set('timer', {
      status: 'running',
      totalSeconds: duration,
      secondsRemaining: remaining,
    });

    this.intervalId = setInterval(() => this._tick(), 250);
    this._startHeartbeat();

    if (this.sessionType === 'work' || AppState.get('settings').play_during_breaks) {
      SoundEngine.start();
    }

    this._saveSessionStart();
    this._updateFaviconState('running');
    this._updateDocTitle();
  }

  pause() {
    if (this.status !== 'running') return;
    this.pausedRemaining = Math.max(0, (this.endTime - Date.now()) / 1000);
    clearInterval(this.intervalId);
    clearInterval(this.heartbeatId);
    this.intervalId = null;

    AppState.set('timer', { status: 'paused', secondsRemaining: this.pausedRemaining });
    SoundEngine.pause();
    this._saveTimerState();
    this._updateFaviconState('paused');
  }

  resume() {
    if (this.status !== 'paused') return;
    this.start();
  }

  reset() {
    this._clearIntervals();
    SoundEngine.stop();
    const duration = this.getDuration(this.sessionType);
    this.pausedRemaining = null;
    this.endTime = null;
    AppState.set('timer', { status: 'idle', secondsRemaining: duration, totalSeconds: duration });
    this._saveTimerState();
    this._updateFaviconState('idle');
    this._updateDocTitle();
  }

  skip() {
    const wasRunning = this.status === 'running';
    if (wasRunning) {
      this._recordInterrupted();
    }
    this._clearIntervals();
    SoundEngine.stop();
    this._advance(wasRunning);
  }

  switchMode(type) {
    this._clearIntervals();
    SoundEngine.stop();
    const duration = this.getDuration(type);
    this.pausedRemaining = null;
    this.endTime = null;
    AppState.set('timer', {
      status: 'idle',
      sessionType: type,
      secondsRemaining: duration,
      totalSeconds: duration,
    });
    this._saveTimerState();
    this._updateFaviconState('idle');
    this._updateDocTitle();
    document.documentElement.setAttribute('data-session', type);
  }

  _tick() {
    const remaining = Math.max(0, (this.endTime - Date.now()) / 1000);
    const total = this.getDuration(this.sessionType);
    AppState.set('timer', { secondsRemaining: remaining });
    AppState.emit('timer:tick', { remaining, total });
    this._updateDocTitle(remaining);
    if (remaining <= 0) this._complete();
  }

  _complete() {
    this._clearIntervals();
    SoundEngine.stop();
    AppState.set('timer', { status: 'complete', secondsRemaining: 0 });
    AppState.emit('timer:complete', { sessionType: this.sessionType });
    this._recordCompleted();
    this._updateFaviconState('complete');
    this._notify();

    const settings = AppState.get('settings');
    if (this.sessionType === 'work') {
      this._updateStats();
      if (settings.auto_start_breaks) {
        setTimeout(() => this._advance(true), 1500);
      }
    } else {
      if (settings.auto_start_work) {
        setTimeout(() => this._advance(true), 1500);
      }
    }
  }

  _advance(autoStart) {
    const timer = AppState.get('timer');
    const settings = AppState.get('settings');
    let nextType, nextNumber;

    if (timer.sessionType === 'work') {
      if (timer.sessionNumber >= settings.sessions_before_long_break) {
        nextType = 'long_break';
        nextNumber = timer.sessionNumber;
      } else {
        nextType = 'short_break';
        nextNumber = timer.sessionNumber;
      }
    } else {
      nextType = 'work';
      if (timer.sessionType === 'long_break') {
        nextNumber = 1;
      } else {
        nextNumber = timer.sessionNumber + 1;
      }
    }

    const duration = this.getDuration(nextType);
    this.pausedRemaining = null;
    this.endTime = null;
    AppState.set('timer', {
      status: 'idle',
      sessionType: nextType,
      sessionNumber: nextNumber,
      secondsRemaining: duration,
      totalSeconds: duration,
    });

    document.documentElement.setAttribute('data-session', nextType);
    this._saveTimerState();
    this._updateFaviconState('idle');
    this._updateDocTitle();

    if (autoStart) this.start();
  }

  _startHeartbeat() {
    this.heartbeatId = setInterval(() => {
      if (this.status === 'running') {
        this._saveTimerState();
      }
    }, 10000);
  }

  _clearIntervals() {
    clearInterval(this.intervalId);
    clearInterval(this.heartbeatId);
    this.intervalId = null;
    this.heartbeatId = null;
  }

  _saveTimerState() {
    const timer = AppState.get('timer');
    SyncManager.persistTimerState({
      session_type: timer.sessionType,
      seconds_remaining: Math.round(timer.secondsRemaining),
      is_running: timer.status === 'running',
      current_task_id: AppState.get('activeTaskId'),
      session_number: timer.sessionNumber,
    });
  }

  _saveSessionStart() {
    if (this.sessionType !== 'work') return;
    this._currentSessionDbId = crypto.randomUUID();
    const duration = this.getDuration(this.sessionType);
    SyncManager.persistSession({
      id: this._currentSessionDbId,
      task_id: AppState.get('activeTaskId'),
      type: this.sessionType,
      planned_duration_seconds: duration,
      actual_duration_seconds: 0,
      completed: false,
      started_at: new Date(this.sessionStartTime).toISOString(),
    });
  }

  _recordCompleted() {
    if (!this._currentSessionDbId) return;
    const actualSeconds = Math.round((Date.now() - this.sessionStartTime) / 1000);
    const sessionData = {
      id: this._currentSessionDbId,
      task_id: AppState.get('activeTaskId'),
      type: this.sessionType,
      planned_duration_seconds: this.getDuration(this.sessionType),
      actual_duration_seconds: actualSeconds,
      completed: true,
      started_at: new Date(this.sessionStartTime).toISOString(),
      ended_at: new Date().toISOString(),
    };
    SyncManager.persistSession(sessionData);
    // Update today's session list in state
    const sessions = [...AppState.get('todaySessions'), sessionData];
    AppState.set('todaySessions', sessions);
    this._currentSessionDbId = null;
  }

  _recordInterrupted() {
    if (!this._currentSessionDbId) return;
    const actualSeconds = Math.round((Date.now() - this.sessionStartTime) / 1000);
    const stoppedAt = Math.round((Date.now() - this.sessionStartTime) / 1000);
    const sessionData = {
      id: this._currentSessionDbId,
      task_id: AppState.get('activeTaskId'),
      type: this.sessionType,
      planned_duration_seconds: this.getDuration(this.sessionType),
      actual_duration_seconds: actualSeconds,
      completed: false,
      interrupted_at: stoppedAt,
      started_at: new Date(this.sessionStartTime).toISOString(),
      ended_at: new Date().toISOString(),
    };
    SyncManager.persistSession(sessionData);
    const sessions = [...AppState.get('todaySessions'), sessionData];
    AppState.set('todaySessions', sessions);
    this._currentSessionDbId = null;
  }

  _updateStats() {
    const stats = AppState.get('todayStats');
    const duration = this.getDuration('work');
    AppState.set('todayStats', {
      pomodoros_completed: stats.pomodoros_completed + 1,
      total_focus_seconds: stats.total_focus_seconds + duration,
    });
    SyncManager.persistDailyStats(AppState.get('todayStats'));

    const settings = AppState.get('settings');
    if (stats.pomodoros_completed + 1 >= settings.daily_goal) {
      this._notifyGoal();
    }
  }

  _notify() {
    if (Notification.permission !== 'granted') return;
    const isWork = this.sessionType === 'work';
    new Notification('focus.ritual', {
      body: isWork
        ? 'Focus session complete. Time for a break.'
        : 'Break over. Ready to focus?',
      silent: true,
    });
  }

  _notifyGoal() {
    if (Notification.permission !== 'granted') return;
    const goal = AppState.get('settings').daily_goal;
    new Notification('focus.ritual', {
      body: `Goal reached — ${goal} pomodoros today. 🌿`,
      silent: true,
    });
  }

  _updateFaviconState(state) {
    const link = document.querySelector('link[rel="icon"]');
    if (!link) return;
    const colors = { running: '#c44b1b', complete: '#4a7c59', paused: '#6b6760', idle: '#6b6760' };
    const c = colors[state] || '#6b6760';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none">
      <rect x="8" y="4" width="16" height="2" fill="${c}" rx="1"/>
      <rect x="8" y="26" width="16" height="2" fill="${c}" rx="1"/>
      <path d="M9 6 L16 15 L23 6Z" fill="${c}" opacity="0.6"/>
      <path d="M9 26 L16 17 L23 26Z" fill="${c}"/>
      <circle cx="16" cy="24" r="2" fill="#c44b1b"/>
    </svg>`;
    link.href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  }

  _updateDocTitle(remaining) {
    const timer = AppState.get('timer');
    if (timer.status === 'idle') {
      document.title = 'focus.ritual';
      return;
    }
    const secs = remaining ?? timer.secondsRemaining;
    const m = Math.floor(secs / 60).toString().padStart(2, '0');
    const s = Math.floor(secs % 60).toString().padStart(2, '0');
    const label = timer.sessionType === 'work' ? '●' : '○';
    document.title = `${label} ${m}:${s} — focus.ritual`;
  }
}
