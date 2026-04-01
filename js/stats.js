/* ============================================================
   STATS — Stats computation + heatmap render + chart
   ============================================================ */

import { AppState } from './state.js';

let _chartInstance = null;

export const StatsManager = {
  async init(supabase) {
    this._supabase = supabase;
    AppState.on('state:todayStats', () => this._updateKPIs());
    AppState.on('state:currentView', v => { if (v === 'stats') this.render(); });
  },

  async render() {
    this._updateKPIs();
    await this._renderHeatmap();
    await this._renderWeeklyTable();
    this._renderChart();
  },

  _updateKPIs() {
    const stats = AppState.get('todayStats');
    const settings = AppState.get('settings');
    const focusSecs = stats.total_focus_seconds || 0;
    const h = Math.floor(focusSecs / 3600);
    const m = Math.floor((focusSecs % 3600) / 60);
    const focusStr = h > 0 ? `${h}h ${m}m` : `${m}m`;

    this._animateValue('kpi-focus-time', focusStr);
    this._animateValue('kpi-pomodoros', `${stats.pomodoros_completed || 0} / ${settings.daily_goal || 8}`);
    this._animateValue('kpi-streak', `${stats.longest_streak || 0} days`);
  },

  _animateValue(id, value) {
    const el = document.getElementById(id);
    if (!el) return;
    if (el.textContent === value) return;
    el.style.transition = 'opacity 200ms ease';
    el.style.opacity = '0';
    setTimeout(() => {
      el.textContent = value;
      el.style.opacity = '1';
    }, 200);
  },

  async _renderHeatmap() {
    const grid = document.getElementById('heatmap-grid');
    if (!grid) return;

    // Build 52 weeks of data
    const today = new Date();
    const startDate = new Date(today);
    startDate.setDate(startDate.getDate() - 364);

    let allStats = {};
    if (this._supabase) {
      const { data } = await this._supabase
        .from('daily_stats')
        .select('date, pomodoros_completed')
        .gte('date', startDate.toISOString().slice(0, 10));
      (data || []).forEach(r => { allStats[r.date] = r.pomodoros_completed; });
    }

    // Also include today from AppState
    const todayKey = today.toISOString().slice(0, 10);
    allStats[todayKey] = AppState.get('todayStats').pomodoros_completed || 0;

    const MAX = 8;
    const weeks = [];
    let current = new Date(startDate);
    // Align to Sunday
    current.setDate(current.getDate() - current.getDay());

    while (current <= today) {
      const week = [];
      for (let d = 0; d < 7; d++) {
        const date = new Date(current);
        date.setDate(current.getDate() + d);
        const key = date.toISOString().slice(0, 10);
        const count = allStats[key] || 0;
        const level = date > today ? -1 : Math.min(5, Math.ceil((count / MAX) * 5));
        week.push({ date: key, count, level: Math.max(0, level), future: date > today });
      }
      weeks.push(week);
      current.setDate(current.getDate() + 7);
    }

    grid.innerHTML = weeks.map(week =>
      `<div class="heatmap-week">${
        week.map(cell =>
          cell.future
            ? `<div class="heatmap-cell" data-level="0"></div>`
            : `<div class="heatmap-cell" data-level="${cell.level}" title="${cell.date}: ${cell.count} pomodoros"></div>`
        ).join('')
      }</div>`
    ).join('');
  },

  async _renderWeeklyTable() {
    const tbody = document.getElementById('weekly-tbody');
    if (!tbody) return;

    const today = new Date();
    const rows = [];
    const todayKey = today.toISOString().slice(0, 10);

    let weekStats = {};
    if (this._supabase) {
      const sevenDaysAgo = new Date(today);
      sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
      const { data } = await this._supabase
        .from('daily_stats')
        .select('*')
        .gte('date', sevenDaysAgo.toISOString().slice(0, 10));
      (data || []).forEach(r => { weekStats[r.date] = r; });
    }

    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      const stat = key === todayKey ? AppState.get('todayStats') : (weekStats[key] || {});
      const focusSecs = stat.total_focus_seconds || 0;
      const h = Math.floor(focusSecs / 3600);
      const m = Math.floor((focusSecs % 3600) / 60);
      const focusStr = h > 0 ? `${h}h ${m}m` : `${m}m`;
      const isToday = key === todayKey;
      const dayName = d.toLocaleDateString('en', { weekday: 'short' });
      const dateStr = d.toLocaleDateString('en', { month: 'short', day: 'numeric' });

      rows.push(`<tr class="${isToday ? 'today-row' : ''}">
        <td>${dayName} ${dateStr}${isToday ? ' <span style="color:var(--color-text-faint);font-size:var(--text-xs)">today</span>' : ''}</td>
        <td>${stat.pomodoros_completed || 0}</td>
        <td>${focusStr}</td>
        <td>${stat.tasks_completed || 0}</td>
        <td>${stat.longest_streak || 0}</td>
      </tr>`);
    }

    tbody.innerHTML = rows.join('');
  },

  _renderChart() {
    const canvas = document.getElementById('weekly-chart');
    if (!canvas || !window.Chart) return;

    if (_chartInstance) { _chartInstance.destroy(); _chartInstance = null; }

    const today = new Date();
    const labels = [];
    const data = [];

    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      labels.push(d.toLocaleDateString('en', { weekday: 'short' }));
      data.push(0); // Will be populated from stats in a real session
    }

    // Pull today's real data
    const todayStats = AppState.get('todayStats');
    data[6] = parseFloat((todayStats.total_focus_seconds / 3600).toFixed(2));

    const primary = getComputedStyle(document.documentElement).getPropertyValue('--color-primary').trim() || '#c44b1b';

    _chartInstance = new Chart(canvas, {
      type: 'bar',
      data: {
        labels,
        datasets: [{
          data,
          backgroundColor: data.map((_, i) => i === 6 ? primary : `${primary}99`),
          hoverBackgroundColor: primary,
          borderWidth: 0,
          borderRadius: 0,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: {
          backgroundColor: 'var(--color-surface-2)',
          borderColor: 'var(--color-border)',
          borderWidth: 1,
          titleColor: 'var(--color-text)',
          bodyColor: 'var(--color-text-muted)',
          padding: 10,
          callbacks: {
            label: ctx => `${ctx.parsed.y.toFixed(1)}h focused`,
          },
        }},
        scales: {
          x: {
            grid: { display: false },
            border: { display: false },
            ticks: { color: 'var(--color-text-faint)', font: { family: 'JetBrains Mono', size: 11 } },
          },
          y: {
            grid: { display: false },
            border: { display: false },
            ticks: {
              color: 'var(--color-text-faint)',
              font: { family: 'JetBrains Mono', size: 11 },
              callback: v => `${v}h`,
              maxTicksLimit: 4,
            },
            beginAtZero: true,
          },
        },
      },
    });
  },
};
