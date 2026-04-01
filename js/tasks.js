/* ============================================================
   TASKS — Task CRUD + drag-to-reorder
   ============================================================ */

import { AppState } from './state.js';
import { SyncManager } from './sync.js';

export const TaskManager = {
  _dragSrcId: null,

  init() {
    this._bindAddTask();
    AppState.on('state:tasks', () => this.render());
  },

  render() {
    const tasks = AppState.get('tasks');
    const activeId = AppState.get('activeTaskId');
    const timerStatus = AppState.get('timer').status;
    const timerType = AppState.get('timer').sessionType;

    // Render to both sidebar and mobile drawer
    ['task-list', 'mobile-task-list'].forEach(listId => {
      const list = document.getElementById(listId);
      if (!list) return;
      this._renderToList(list, tasks, activeId, timerStatus, timerType);
    });
  },

  _renderToList(list, tasks, activeId, timerStatus, timerType) {

    const active = tasks.filter(t => t.status === 'active' || t.id === activeId);
    const pending = tasks.filter(t => t.status === 'pending' && t.id !== activeId);
    const done = tasks.filter(t => t.status === 'done');
    const sorted = [...active, ...pending.sort((a, b) => b.priority - a.priority || new Date(a.created_at) - new Date(b.created_at)), ...done];

    const isWorkRunning = timerStatus === 'running' && timerType === 'work';

    const pendingItems = sorted.filter(t => t.status !== 'done');
    const doneItems = sorted.filter(t => t.status === 'done');

    let html = pendingItems.map(t => this._taskCard(t, activeId, isWorkRunning)).join('');

    if (doneItems.length) {
      html += `<div class="completed-divider">
        <span>Completed</span>
        <button class="clear-completed-btn" data-action="clear-completed">Clear</button>
      </div>`;
      html += doneItems.map(t => this._taskCard(t, activeId, false)).join('');
    }

    if (!sorted.length) {
      html = `<div style="padding:0.75rem 0.375rem;font-size:var(--text-xs);color:var(--color-text-faint);">No tasks yet.</div>`;
    }

    list.innerHTML = html;
    this._bindTaskEvents(list);
    this._bindDragEvents(list);
  },

  _taskCard(task, activeId, isWorkRunning) {
    const isActive = task.id === activeId;
    const isDone = task.status === 'done';
    const filled = task.completed_pomodoros || 0;
    const total = task.estimated_pomodoros || 1;
    const pips = Array.from({ length: Math.min(total, 8) }, (_, i) =>
      `<span class="task-pip${i < filled ? ' filled' : ''}"></span>`
    ).join('');

    const classes = ['task-card'];
    if (isActive) classes.push('selected');
    if (isActive && isWorkRunning) classes.push('active-work');
    if (isDone) classes.push('done');

    const recurrenceIcon = task.recurrence && task.recurrence !== 'none'
      ? `<span class="task-recurrence" title="${task.recurrence === 'daily' ? 'Repeats daily' : 'Repeats weekdays'}">↺</span>`
      : '';

    return `<div class="${classes.join(' ')}" data-task-id="${task.id}" draggable="true">
      <div class="task-checkbox${isDone ? ' checked' : ''}" data-action="toggle" data-task-id="${task.id}" title="Complete task"></div>
      <div class="task-body">
        <div class="task-title">${this._esc(task.title)}</div>
        <div class="task-meta">
          ${task.project ? `<span class="task-project">${this._esc(task.project)}</span>` : ''}
          <span class="task-pips">${pips}</span>
          ${task.priority ? '<span class="task-priority-badge" title="High priority"></span>' : ''}
          ${recurrenceIcon}
        </div>
      </div>
      <span class="task-drag" title="Drag to reorder">⠿</span>
    </div>`;
  },

  _bindTaskEvents(list) {
    list.addEventListener('click', e => {
      const action = e.target.closest('[data-action]')?.dataset.action;
      const taskId = e.target.closest('[data-task-id]')?.dataset.taskId;

      if (action === 'toggle' && taskId) {
        e.stopPropagation();
        this.toggleComplete(taskId);
        return;
      }
      if (action === 'clear-completed') {
        e.stopPropagation();
        this.clearCompleted();
        return;
      }
      if (taskId) {
        const card = e.target.closest('.task-card');
        if (!card?.classList.contains('done')) this.setActive(taskId);
      }
    });
  },

  _bindDragEvents(list) {
    let dragOver = null;
    list.addEventListener('dragstart', e => {
      const card = e.target.closest('.task-card');
      if (!card) return;
      this._dragSrcId = card.dataset.taskId;
      card.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
    });
    list.addEventListener('dragend', e => {
      const card = e.target.closest('.task-card');
      if (card) card.classList.remove('dragging');
      list.querySelectorAll('.task-drop-indicator').forEach(el => el.remove());
    });
    list.addEventListener('dragover', e => {
      e.preventDefault();
      const card = e.target.closest('.task-card');
      if (!card || card.dataset.taskId === this._dragSrcId) return;
      list.querySelectorAll('.task-drop-indicator').forEach(el => el.remove());
      const indicator = document.createElement('div');
      indicator.className = 'task-drop-indicator';
      card.before(indicator);
      dragOver = card.dataset.taskId;
    });
    list.addEventListener('drop', e => {
      e.preventDefault();
      if (!this._dragSrcId || !dragOver) return;
      this._reorder(this._dragSrcId, dragOver);
      this._dragSrcId = null;
      dragOver = null;
    });
  },

  _reorder(srcId, beforeId) {
    const tasks = [...AppState.get('tasks')];
    const srcIdx = tasks.findIndex(t => t.id === srcId);
    const tgtIdx = tasks.findIndex(t => t.id === beforeId);
    if (srcIdx === -1 || tgtIdx === -1) return;
    const [removed] = tasks.splice(srcIdx, 1);
    tasks.splice(tgtIdx, 0, removed);
    AppState.set('tasks', tasks);
  },

  // Called on app load — resurface recurring tasks for today
  resurface() {
    const today = new Date().toISOString().slice(0, 10);
    const todayDay = new Date().getDay(); // 0=Sun, 6=Sat
    const isWeekday = todayDay >= 1 && todayDay <= 5;
    const tasks = AppState.get('tasks');
    let changed = false;

    const updated = tasks.map(t => {
      if (t.status !== 'done') return t;
      if (t.recurrence === 'none' || !t.recurrence) return t;
      if (t.recurrence === 'weekdays' && !isWeekday) return t;
      // Resurface if completed_at was before today
      const completedDay = t.completed_at?.slice(0, 10);
      if (completedDay && completedDay < today) {
        changed = true;
        const resurfaced = { ...t, status: 'pending', completed_at: null, completed_pomodoros: 0, updated_at: new Date().toISOString() };
        SyncManager.persistTask(resurfaced);
        return resurfaced;
      }
      return t;
    });

    if (changed) AppState.set('tasks', updated);
  },

  _bindAddTask() {
    const btn = document.getElementById('add-task-btn');
    const form = document.getElementById('add-task-form');
    const input = document.getElementById('new-task-input');
    const estimateWrap = document.getElementById('estimate-selector');

    let selectedEstimate = 1;

    let selectedRecurrence = 'none';

    if (btn) btn.addEventListener('click', () => {
      btn.style.display = 'none';
      form.classList.add('visible');
      setTimeout(() => input?.focus(), 50);
    });

    // Build estimate buttons 1–8
    if (estimateWrap) {
      estimateWrap.innerHTML = `<span class="estimate-label">Pomodoros:</span>` +
        Array.from({ length: 8 }, (_, i) => i + 1).map(n =>
          `<button class="estimate-btn${n === 1 ? ' selected' : ''}" data-n="${n}" type="button"></button>`
        ).join('');
      estimateWrap.addEventListener('click', e => {
        const eb = e.target.closest('.estimate-btn');
        if (!eb) return;
        selectedEstimate = parseInt(eb.dataset.n);
        estimateWrap.querySelectorAll('.estimate-btn').forEach((b, i) =>
          b.classList.toggle('selected', i < selectedEstimate));
      });
    }

    // Recurrence selector
    const recurrenceSelect = document.getElementById('new-task-recurrence');
    recurrenceSelect?.addEventListener('change', () => { selectedRecurrence = recurrenceSelect.value; });

    if (input) {
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); this._submitAdd(input, form, btn, () => { selectedEstimate = 1; selectedRecurrence = 'none'; if (recurrenceSelect) recurrenceSelect.value = 'none'; }, selectedEstimate, selectedRecurrence); }
        if (e.key === 'Escape') { this._cancelAdd(input, form, btn); selectedEstimate = 1; selectedRecurrence = 'none'; }
      });
    }

    document.getElementById('add-task-save')?.addEventListener('click', () =>
      this._submitAdd(input, form, btn, () => { selectedEstimate = 1; selectedRecurrence = 'none'; if (recurrenceSelect) recurrenceSelect.value = 'none'; }, selectedEstimate, selectedRecurrence));

    document.getElementById('add-task-cancel')?.addEventListener('click', () => {
      this._cancelAdd(input, form, btn); selectedEstimate = 1; selectedRecurrence = 'none';
    });
  },

  _submitAdd(input, form, btn, reset, estimate, recurrence) {
    const title = input?.value.trim();
    if (!title) return;
    this.add({ title, estimated_pomodoros: estimate, recurrence: recurrence || 'none' });
    input.value = '';
    reset?.();
    this._cancelAdd(input, form, btn);
  },

  _cancelAdd(input, form, btn) {
    form?.classList.remove('visible');
    if (btn) btn.style.display = '';
    if (input) input.value = '';
    const estimateWrap = document.getElementById('estimate-selector');
    if (estimateWrap) estimateWrap.querySelectorAll('.estimate-btn').forEach((b, i) =>
      b.classList.toggle('selected', i === 0));
  },

  add(data) {
    const task = {
      id: crypto.randomUUID(),
      title: data.title,
      description: data.description || null,
      project: data.project || null,
      estimated_pomodoros: data.estimated_pomodoros || 1,
      completed_pomodoros: 0,
      status: 'pending',
      priority: data.priority || 0,
      recurrence: data.recurrence || 'none',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const tasks = [...AppState.get('tasks'), task];
    AppState.set('tasks', tasks);
    SyncManager.persistTask(task);
    return task;
  },

  setActive(taskId) {
    AppState.set('activeTaskId', taskId);
    this.render();
  },

  toggleComplete(taskId) {
    const tasks = AppState.get('tasks').map(t => {
      if (t.id !== taskId) return t;
      const isDone = t.status === 'done';
      const updated = {
        ...t,
        status: isDone ? 'pending' : 'done',
        completed_at: isDone ? null : new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      SyncManager.persistTask(updated);
      return updated;
    });
    AppState.set('tasks', tasks);
    if (AppState.get('activeTaskId') === taskId) {
      AppState.set('activeTaskId', null);
    }
  },

  clearCompleted() {
    const tasks = AppState.get('tasks').map(t => {
      if (t.status !== 'done') return t;
      const archived = { ...t, status: 'archived', updated_at: new Date().toISOString() };
      SyncManager.persistTask(archived);
      return archived;
    }).filter(t => t.status !== 'archived');
    AppState.set('tasks', tasks);
  },

  incrementCompleted(taskId) {
    if (!taskId) return;
    const tasks = AppState.get('tasks').map(t => {
      if (t.id !== taskId) return t;
      const updated = { ...t, completed_pomodoros: (t.completed_pomodoros || 0) + 1, updated_at: new Date().toISOString() };
      SyncManager.persistTask(updated);
      return updated;
    });
    AppState.set('tasks', tasks);
  },

  focusAddInput() {
    const form = document.getElementById('add-task-form');
    const btn = document.getElementById('add-task-btn');
    const input = document.getElementById('new-task-input');
    if (!form?.classList.contains('visible')) {
      btn.style.display = 'none';
      form.classList.add('visible');
    }
    setTimeout(() => input?.focus(), 50);
  },

  _esc(str) {
    return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  },
};
