/* ============================================================
   STATE — AppState singleton + event bus
   ============================================================ */

export const AppState = (() => {
  const _listeners = {};
  let _state = {
    user: null,
    settings: {
      work_duration: 25,
      short_break: 5,
      long_break: 20,
      sessions_before_long_break: 4,
      daily_goal: 8,
      ambient_sound: 'none',
      play_during_breaks: false,
      auto_start_breaks: false,
      auto_start_work: false,
      notifications_enabled: false,
      theme: 'system',
    },
    timer: {
      status: 'idle',        // idle | running | paused | complete
      sessionType: 'work',   // work | short_break | long_break
      sessionNumber: 1,
      secondsRemaining: 25 * 60,
      totalSeconds: 25 * 60,
    },
    activeTaskId: null,
    tasks: [],
    todaySessions: [],
    todayStats: { pomodoros_completed: 0, total_focus_seconds: 0, tasks_completed: 0 },
    currentView: 'timer',    // timer | stats
    onboarded: false,
  };

  return {
    get(key) {
      return key ? _state[key] : { ..._state };
    },

    set(key, value) {
      const prev = _state[key];
      if (typeof value === 'object' && !Array.isArray(value) && value !== null) {
        _state[key] = { ...prev, ...value };
      } else {
        _state[key] = value;
      }
      this.emit(`state:${key}`, _state[key]);
    },

    on(event, handler) {
      if (!_listeners[event]) _listeners[event] = [];
      _listeners[event].push(handler);
      return () => this.off(event, handler);
    },

    off(event, handler) {
      if (_listeners[event]) {
        _listeners[event] = _listeners[event].filter(h => h !== handler);
      }
    },

    emit(event, data) {
      (_listeners[event] || []).forEach(h => {
        try { h(data); } catch (e) { console.error(`Event handler error [${event}]:`, e); }
      });
    },
  };
})();
