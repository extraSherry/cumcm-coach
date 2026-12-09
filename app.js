'use strict';

const storageKey = 'cumcm-coach-training-v1';
const defaultProfile = { role: '均衡训练', level: '有建模基础', days: 28, hours: 6 };
const actionLabels = { start: '开始训练', hint: '给我一个提示', review: '提交方案', explain: '查看参考讲解', ask: '向教练提问' };
const pageNames = { training: '训练台', records: '训练记录', resources: '官方资料' };
const screen = document.querySelector('#screen');
const notice = document.querySelector('#notice');
const useAIInput = document.querySelector('#use-ai');
const profileDialog = document.querySelector('#profile-dialog');
const profileForm = document.querySelector('#profile-form');
const modelDialog = document.querySelector('#model-dialog');
const modelForm = document.querySelector('#model-form');
const providerSelect = document.querySelector('#model-provider');
const modelInput = document.querySelector('#model-id');
const apiKeyInput = document.querySelector('#model-key');
const modelTest = document.querySelector('#model-test');
const modelSave = document.querySelector('#model-save');
const modelClearKey = document.querySelector('#model-clear-key');

function readState() {
  try { return JSON.parse(localStorage.getItem(storageKey)) || {}; }
  catch { return {}; }
}

const saved = readState();
const state = {
  profile: { ...defaultProfile, ...saved.profile },
  caseId: saved.caseId || '',
  stages: saved.stages || {},
  exercises: saved.exercises || {},
  timers: saved.timers || {},
  page: 'training',
  cases: [],
  sources: [],
  requests: new Set(),
  problemState: new Map(),
  aiAvailable: false,
  provider: '',
  modelSettings: null,
  providers: [],
  useAI: false,
};
let providerStatusRequest;
let modelBusy = false;

function persist() {
  try {
    const { profile, caseId, stages, exercises, timers } = state;
    localStorage.setItem(storageKey, JSON.stringify({ profile, caseId, stages, exercises, timers }));
  } catch {
    showNotice('当前浏览器无法保存本地训练记录。可以在训练记录页导出。');
  }
}

function showNotice(message = '') {
  notice.textContent = message;
  notice.hidden = !message;
}

function element(tag, className = '', text) {
  const item = document.createElement(tag);
  item.className = className;
  if (text !== undefined) item.textContent = text;
  return item;
}

function button(label, className, onClick) {
  const item = element('button', className, label);
  item.type = 'button';
  item.addEventListener('click', onClick);
  return item;
}

function card(title, className = '') {
  const item = element('section', `card ${className}`.trim());
  item.append(element('h2', '', title));
  return item;
}

function activeCase() {
  return state.cases.find((entry) => entry.id === state.caseId) || state.cases[0];
}

function stageIndex(entry) {
  const value = Number(state.stages[entry.id] || 0);
  return Number.isInteger(value) ? Math.min(Math.max(0, value), entry.phases.length - 1) : 0;
}

function exercise(entry, index) {
  state.exercises[entry.id] ||= {};
  state.exercises[entry.id][index] ||= { draft: '', question: '', turns: [], reviews: 0, passed: false, checked: false };
  return state.exercises[entry.id][index];
}

function completion(entry, index) {
  return state.exercises[entry.id]?.[index] || {};
}

function passedCount(entry) {
  return entry.phases.reduce((count, _, index) => count + Number(Boolean(completion(entry, index).passed)), 0);
}

function completedCount(entry) {
  return entry.phases.reduce((count, _, index) => count + Number(Boolean(completion(entry, index).selfChecked)), 0);
}

function go(page, id, index) {
  state.page = page;
  if (id !== undefined) state.caseId = id;
  if (index !== undefined) state.stages[state.caseId] = index;
  showNotice();
  persist();
  render();
  window.scrollTo({ top: 0 });
  screen.querySelector('h1')?.focus({ preventScroll: true });
}

function renderSidebar() {
  document.querySelectorAll('[data-page]').forEach((item) => {
    if (item.dataset.page === state.page) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  });
  const nav = document.querySelector('#case-nav');
  nav.replaceChildren();
  for (const entry of state.cases) {
    const item = button(entry.title, 'case-button', () => go('training', entry.id));
    item.append(element('span', 'case-count', `${completedCount(entry)}/${entry.phases.length}`));
    if (state.page === 'training' && state.caseId === entry.id) item.setAttribute('aria-current', 'true');
    nav.append(item);
  }
  document.querySelector('#profile-summary').textContent = `${state.profile.role} · 每周 ${state.profile.hours} 小时`;
  document.querySelector('#location').textContent = pageNames[state.page];
}

function updateStatus() {
  const status = document.querySelector('#connection-status');
  status.classList.toggle('live', state.useAI);
  status.lastElementChild.textContent = state.useAI ? (state.provider || '在线训练') : '本地训练';
  status.title = state.aiAvailable ? `已配置：${state.provider} · ${state.modelSettings.model}` : '';
  useAIInput.disabled = !state.aiAvailable;
  useAIInput.checked = state.useAI;
  useAIInput.parentElement.title = !state.aiAvailable
    ? '可在模型设置中配置服务，本地题库、提示和核验可直接使用。'
    : '启用后，发送反馈请求时会把当前题目、答题内容和近期对话提供给已配置的模型。';
}

function remaining(timer) {
  if (timer.end !== null) return Math.max(0, Math.ceil((timer.end - Date.now()) / 1000));
  return timer.seconds;
}

function liveTimer(entry) {
  state.timers[entry.id] ||= { seconds: (entry.minutes || 20) * 60, end: null };
  return state.timers[entry.id];
}

function updateTimer() {
  const value = screen.querySelector('#time-left');
  if (!value) return;
  const timer = liveTimer(activeCase());
  const seconds = remaining(timer);
  if (timer.end !== null && seconds === 0) {
    timer.end = null;
    timer.seconds = 0;
    persist();
  }
  const mins = `${Math.floor(seconds / 60)}`.padStart(2, '0');
  value.textContent = `${mins}:${`${seconds % 60}`.padStart(2, '0')}`;
  value.classList.toggle('elapsed', seconds === 0);
  const trigger = screen.querySelector('#timer-trigger');
  trigger.textContent = timer.end === null ? '计时' : '暂停';
  trigger.disabled = seconds === 0;
}

function toggleTimer(entry) {
  const timer = liveTimer(entry);
  if (timer.end !== null) {
    timer.seconds = remaining(timer);
    timer.end = null;
  } else if (timer.seconds > 0) {
    timer.end = Date.now() + timer.seconds * 1000;
  }
  persist();
  updateTimer();
}

function renderHero(entry) {
  const hero = element('header', 'mission-hero');
  const copy = element('div', 'hero-copy');
  const meta = element('div', 'meta');
  for (const value of [entry.category, entry.difficulty, `${entry.minutes} 分钟建议用时`]) {
    if (value) meta.append(element('span', 'pill', value));
  }
  const heading = element('h1', '', entry.title);
  heading.tabIndex = -1;
  copy.append(meta, heading, element('p', 'hero-sub', entry.summary));
  const timer = element('div', 'timer');
  const time = element('span', 'timer-time', '--:--');
  time.id = 'time-left';
  time.setAttribute('aria-label', '剩余训练时间');
  const controls = element('div', 'timer-actions');
  const trigger = button('计时', 'small-button', () => toggleTimer(entry));
  trigger.id = 'timer-trigger';
  const reset = button('重置', 'small-button', () => {
    state.timers[entry.id] = { seconds: (entry.minutes || 20) * 60, end: null };
    persist();
    updateTimer();
  });
  controls.append(trigger, reset);
  timer.append(element('span', 'timer-label', '限时训练'), time, controls);
  hero.append(copy, timer);
  return hero;
}

function renderTask(entry, index) {
  const phase = entry.phases[index];
  const task = card(phase.title);
  task.append(element('p', 'task-main', phase.task));
  const deliverable = element('p', 'deliverable');
  deliverable.append(element('strong', '', '本轮交付'), document.createTextNode(phase.deliverable));
  const details = element('details', 'problem');
  const key = `${entry.id}:${index}`;
  details.open = state.problemState.get(key) ?? index === 0;
  details.addEventListener('toggle', () => state.problemState.set(key, details.open));
  const body = element('div', 'problem-body');
  body.append(element('p', 'problem-text', entry.problem));
  details.append(element('summary', '', '完整题面与数据'), body);
  task.append(deliverable, details);
  return task;
}

function renderSubmission(entry, index, current, busy) {
  const panel = card('提交练习', 'controls-card');
  const form = element('form');
  const label = element('label', 'form-label', '建模方案或本轮结果');
  label.htmlFor = 'submission';
  const input = element('textarea');
  input.id = 'submission';
  input.maxLength = 12000;
  input.required = true;
  input.placeholder = '写下你当前的方案。可以粘贴公式、计算步骤、代码片段或验证结果。';
  input.value = current.draft;
  input.addEventListener('input', () => {
    current.draft = input.value;
    persist();
    updateSelfCheckButton(current, entry.phases[index].checks.length);
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    send('review', input.value.trim());
  });
  const controls = element('div', 'submission-controls');
  const review = element('button', 'primary', busy ? '教练正在处理…' : '提交方案');
  review.type = 'submit';
  review.disabled = busy;
  const hint = button('给我一个提示', 'secondary', () => send('hint', input.value.trim()));
  hint.disabled = busy;
  controls.append(review, hint);
  form.append(label, input, controls);
  panel.append(form);
  const note = current.passed ? '本阶段的数字核验已通过。推导、验证和结论解释由检查项另行记录。' : '草稿随输入自动保存。提交后可在教练反馈区查看依据。';
  panel.append(element('p', 'section-note', note));
  return panel;
}

function renderTranscript(entry, index, current, busy) {
  const panel = card('教练反馈');
  panel.id = 'coach-feedback';
  panel.setAttribute('aria-busy', String(busy));
  if (current.turns.length === 0) {
    panel.append(element('p', 'empty', '先写下你的思路，也可以索要一条提示。'));
  } else {
    const transcript = element('ul', 'coach-transcript');
    transcript.setAttribute('aria-label', '本轮反馈记录');
    for (const turn of current.turns) {
      const item = element('li', `coach-turn ${turn.role}`);
      const name = turn.role === 'user' ? '我的提交' : turn.source === 'ai' ? 'AI 教练' : '本地教练';
      item.append(element('strong', 'turn-label', name), element('div', 'turn-text', turn.text));
      transcript.append(item);
    }
    panel.append(transcript);
  }
  const actions = element('div', 'transcript-controls');
  const explain = button('查看参考讲解', 'text-button', () => send('explain', ''));
  explain.disabled = busy;
  actions.append(explain);
  if (busy) {
    const progress = element('span', 'empty', '正在生成本轮反馈…');
    progress.setAttribute('role', 'status');
    actions.append(progress);
  }
  panel.append(actions);
  const question = element('form', 'coach-question');
  const label = element('label', '', '向教练追问');
  label.htmlFor = 'question';
  const input = element('textarea');
  input.id = 'question';
  input.placeholder = '例如：这个假设如何验证？';
  input.required = true;
  input.maxLength = 4000;
  input.value = current.question;
  input.addEventListener('input', () => {
    current.question = input.value;
    persist();
  });
  question.addEventListener('submit', (event) => {
    event.preventDefault();
    send('ask', input.value.trim());
  });
  const control = element('div', 'transcript-controls');
  const submit = element('button', 'secondary', '发送问题');
  submit.type = 'submit';
  submit.disabled = busy;
  control.append(submit);
  question.append(label, input, control);
  panel.append(question);
  return panel;
}

function updateSelfCheckButton(current, count) {
  const control = screen.querySelector('#self-check-button');
  if (!control) return;
  const selected = current.selfChecks || [];
  control.disabled = !current.selfChecked && (!current.draft.trim() || selected.length < count);
}

function renderCriteria(entry, index, current) {
  const panel = card('本轮检查项', 'criteria-card');
  const list = element('ul', 'checks checklist');
  const checks = entry.phases[index].checks;
  checks.forEach((check, position) => {
    const item = element('li');
    const label = element('label');
    const box = element('input');
    box.type = 'checkbox';
    box.checked = Boolean(current.selfChecks?.includes(position));
    box.disabled = Boolean(current.selfChecked);
    box.addEventListener('change', () => {
      const selected = new Set(current.selfChecks || []);
      if (box.checked) selected.add(position);
      else selected.delete(position);
      current.selfChecks = [...selected];
      persist();
      updateSelfCheckButton(current, checks.length);
    });
    label.append(box, document.createTextNode(check));
    item.append(label);
    list.append(item);
  });
  const control = button(current.selfChecked ? '撤销自检记录' : '记录自检完成', 'secondary', () => {
    current.selfChecked = !current.selfChecked;
    persist();
    render();
    screen.querySelector('#self-check-button')?.focus({ preventScroll: true });
  });
  control.id = 'self-check-button';
  control.disabled = !current.selfChecked && (!current.draft.trim() || (current.selfChecks || []).length < checks.length);
  panel.append(list, element('p', 'section-note', current.selfChecked ? '阶段已按你的检查结果留档。' : '填写方案并逐项核对后，可以记录自检完成。'), control);
  return panel;
}

function renderProgress(entry, index) {
  const panel = card('题目进度');
  const count = completedCount(entry);
  const verified = passedCount(entry);
  panel.append(element('p', 'progress-note', `已完成 ${count} / ${entry.phases.length} 个阶段`));
  const progress = element('progress', 'progress-bar');
  progress.setAttribute('aria-label', '题目进度');
  progress.max = entry.phases.length;
  progress.value = count;
  panel.append(progress, element('p', 'section-note', `数字核验通过 ${verified} 个 · 自检完成 ${count} 个`));
  const actions = element('div', 'progress-actions');
  if (index + 1 < entry.phases.length) actions.append(button('进入下一阶段 ›', 'secondary', () => go('training', entry.id, index + 1)));
  else actions.append(button('查看训练记录 ›', 'secondary', () => go('records')));
  panel.append(actions);
  return panel;
}

function renderPlan() {
  const { days, hours, role, level } = state.profile;
  const panel = card('本周备赛安排');
  const roleTask = {
    '均衡训练': '完成一次拆题、求解、写作交接。',
    '建模为主': '写出基线、改进模型与选择依据。',
    '编程为主': '交付可重跑脚本和一组边界测试。',
    '写作为主': '交付摘要、结果图和一页证据索引。',
  }[role] || '完成一次拆题、求解、写作交接。';
  const budget = Math.round(Math.min(hours, Math.max(1, hours * Math.min(days, 7) / 7)) * 10) / 10;
  const first = Math.round(budget * 3) / 10;
  const second = Math.round(budget * 5) / 10;
  const third = Math.round((budget - first - second) * 10) / 10;
  const items = [
    [`拆题 · ${first} 小时`, level === '入门' ? '完成一题的变量、单位、目标和约束。' : '限时写出基线和优先验证的假设。'],
    [`专项 · ${second} 小时`, roleTask],
    [`复盘 · ${third} 小时`, days <= 7 ? '按交付清单做最后一次短模拟。' : '在训练记录里复查一个未通过阶段。'],
  ];
  panel.append(element('p', 'progress-note', `距目标 ${days} 天 · 本周建议 ${budget} 小时`));
  const list = element('ul', 'plan-list');
  for (const [name, task] of items) {
    const item = element('li');
    item.append(element('strong', '', name), document.createTextNode(task));
    list.append(item);
  }
  panel.append(list, button('调整安排', 'text-button', openProfile));
  return panel;
}

function renderTraining() {
  const entry = activeCase();
  if (!entry) return;
  const index = stageIndex(entry);
  const current = exercise(entry, index);
  const busy = state.requests.has(`${entry.id}:${index}`);
  const stages = element('nav', 'stages');
  stages.setAttribute('aria-label', '训练阶段');
  entry.phases.forEach((phase, number) => {
    const { passed, selfChecked } = completion(entry, number);
    const item = button('', 'stage-button', () => go('training', entry.id, number));
    if (number === index) item.setAttribute('aria-current', 'step');
    item.dataset.verified = String(Boolean(passed));
    item.dataset.selfChecked = String(Boolean(selfChecked));
    const marker = element('span', 'stage-number', selfChecked ? '✓' : number + 1);
    marker.setAttribute('aria-hidden', 'true');
    item.append(marker, element('span', '', phase.title));
    if (passed || selfChecked) item.setAttribute('aria-label', [phase.title, passed && '数字核验通过', selfChecked && '学员已自检'].filter(Boolean).join('，'));
    stages.append(item);
  });
  const layout = element('div', 'training-grid');
  const main = element('div', 'training-primary');
  main.append(renderTask(entry, index), renderSubmission(entry, index, current, busy), renderTranscript(entry, index, current, busy));
  const aside = element('aside', 'training-aside');
  aside.setAttribute('aria-label', '本轮检查项和备赛安排');
  aside.append(renderCriteria(entry, index, current), renderProgress(entry, index), renderPlan());
  layout.append(main, aside);
  screen.append(renderHero(entry), stages, layout);
  updateTimer();
}

function renderPageHeading(title, subtitle) {
  const panel = element('header', 'page-heading');
  const heading = element('h1', '', title);
  heading.tabIndex = -1;
  panel.append(heading, element('p', 'hero-sub', subtitle));
  return panel;
}

function renderRecords() {
  screen.append(renderPageHeading('训练记录', '查看各题的提交、反馈和通过状态。'));
  const list = element('div', 'records-list');
  const tools = element('div', 'record-row');
  const total = state.cases.reduce((count, entry) => count + passedCount(entry), 0);
  const completed = state.cases.reduce((count, entry) => count + completedCount(entry), 0);
  tools.append(element('p', 'progress-note', `数字核验通过 ${total} 个 · 学员自检 ${completed} 个`), button('导出训练记录', 'secondary', exportRecords));
  list.append(tools);
  for (const entry of state.cases) {
    const panel = card(entry.title);
    entry.phases.forEach((phase, index) => {
      const value = completion(entry, index);
      const row = element('div', 'record-row');
      const copy = element('div', 'record-main');
      const status = recordStatus(value);
      copy.append(element('h3', 'record-title', phase.title), element('p', 'record-status', status));
      row.append(copy, button(value.reviews ? '继续复盘 ›' : '进入阶段 ›', 'text-button', () => go('training', entry.id, index)));
      panel.append(row);
    });
    list.append(panel);
  }
  screen.append(list);
}

function recordStatus(value) {
  const markers = [value.passed && '数字核验通过', value.selfChecked && '学员已自检'].filter(Boolean);
  if (markers.length) return markers.join(' · ');
  if (value.reviews) return `已提交 ${value.reviews} 次`;
  return value.draft ? '已有草稿' : '未提交';
}

function exportRecords() {
  const text = ['# 国赛建模训练记录', '', `队伍分工：${state.profile.role}。每周 ${state.profile.hours} 小时。`, ''];
  for (const entry of state.cases) {
    text.push(`## ${entry.title}`, '');
    entry.phases.forEach((phase, index) => {
      const value = completion(entry, index);
      text.push(`### ${phase.title}`, '', recordStatus(value), '');
      if (value.draft) text.push('草稿', '', value.draft, '');
      for (const turn of value.turns || []) text.push(turn.role === 'user' ? '学员' : turn.source === 'ai' ? 'AI 教练' : '本地教练', '', turn.text, '');
    });
  }
  const url = URL.createObjectURL(new Blob([text.join('\n')], { type: 'text/markdown;charset=utf-8' }));
  const link = element('a');
  link.href = url;
  link.download = '国赛建模训练记录.md';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderResources() {
  screen.append(renderPageHeading('官方资料', '查找历年赛题、历届讲评和参赛要求。'));
  const list = element('div', 'sources-list');
  for (const source of state.sources) {
    if (!/^https?:\/\//i.test(source.url)) continue;
    const panel = element('article', 'card');
    const link = element('a', 'source-link', `${source.title} ↗`);
    link.href = source.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    panel.append(link, element('p', 'section-note', source.description));
    list.append(panel);
  }
  if (!list.children.length) list.append(element('p', 'empty', '暂时没有可用的资料链接。'));
  screen.append(list);
}

function render() {
  screen.replaceChildren();
  renderSidebar();
  if (state.page === 'records') renderRecords();
  else if (state.page === 'resources') renderResources();
  else renderTraining();
}

async function send(action, message) {
  if ((action === 'review' || action === 'ask') && !message) {
    showNotice(action === 'review' ? '请先填写本轮方案。' : '请先填写要追问的问题。');
    return;
  }
  const entry = activeCase();
  const index = stageIndex(entry);
  const key = `${entry.id}:${index}`;
  if (state.requests.has(key)) return;
  const current = exercise(entry, index);
  const stillVisible = () => state.page === 'training' && state.caseId === entry.id && stageIndex(entry) === index;
  const outgoing = action === 'review' || action === 'ask' ? message : actionLabels[action];
  state.requests.add(key);
  showNotice();
  render();
  try {
    const response = await fetch('/api/coach', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        caseId: entry.id, stage: index, action, message,
        history: current.turns.slice(-30).map(({ role, text }) => ({ role, text: text.slice(0, 1000) })),
        profile: state.profile, useAI: state.useAI,
        providerId: state.modelSettings?.providerId, providerModel: state.modelSettings?.model,
      }),
    });
    const result = await response.json();
    if (!response.ok || typeof result.reply !== 'string') throw new Error(result.error || '服务未返回有效反馈。');
    current.turns.push({ role: 'user', text: outgoing }, { role: 'assistant', text: result.reply, source: result.source });
    current.turns = current.turns.slice(-32);
    if (action === 'review') {
      current.reviews += 1;
      current.checked = Boolean(result.verified);
      current.passed ||= result.passed === true && result.verified === true;
    }
    if (action === 'ask' && message === current.question.trim()) current.question = '';
    persist();
  } catch (error) {
    if (stillVisible()) showNotice(`本轮反馈未完成。${error.message || '请重试。'}`);
  } finally {
    state.requests.delete(key);
    if (stillVisible()) {
      render();
      if (notice.hidden) screen.querySelector('#coach-feedback')?.scrollIntoView({ block: 'nearest' });
    } else if (state.page === 'records') render();
    else renderSidebar();
  }
}

function openProfile() {
  for (const [key, value] of Object.entries(state.profile)) {
    if (profileForm.elements.namedItem(key)) profileForm.elements.namedItem(key).value = value;
  }
  profileDialog.showModal();
}

function showModelMessage(message = '', isError = false) {
  const area = document.querySelector('#model-message');
  area.textContent = message;
  area.hidden = !message;
  area.classList.toggle('error', isError);
}

async function modelRequest(path, payload) {
  const options = payload === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  };
  const response = await fetch(path, options);
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error || result?.message || '本地服务未返回有效结果。');
  return result;
}

function acceptModelStatus(status, resetOnline = false) {
  if (!status.settings || !Array.isArray(status.providers)) throw new Error('本地服务未返回模型设置。');
  const savedSettings = state.modelSettings;
  if (resetOnline || !status.aiAvailable || savedSettings?.providerId !== status.settings.providerId
      || savedSettings?.model !== status.settings.model) state.useAI = false;
  state.aiAvailable = status.aiAvailable === true;
  state.provider = status.provider || '';
  state.modelSettings = status.settings;
  state.providers = status.providers;
  updateStatus();
}

function refreshModelStatus() {
  providerStatusRequest ||= modelRequest('/api/status').then(acceptModelStatus).finally(() => {
    providerStatusRequest = undefined;
  });
  return providerStatusRequest;
}

function selectedProvider() {
  return state.providers.find(({ id }) => id === providerSelect.value);
}

function refreshModelFields(resetDraft = false) {
  const provider = selectedProvider();
  const current = state.modelSettings;
  const isCurrent = provider?.id === current?.providerId;
  const online = Boolean(provider && provider.id !== 'off');
  const keySource = isCurrent ? current?.keySource : '';
  document.querySelector('#model-service-config').hidden = !online;
  modelInput.placeholder = provider?.defaultModel || '填写服务商上的模型或接入点 ID';
  document.querySelector('#model-id-hint').textContent = provider?.modelHint || '';
  document.querySelector('#model-key-state').textContent = {
    memory: '当前使用会话密钥。留空则继续使用已配置的密钥。',
    env: '当前使用系统环境变量中的密钥。网页输入可为本次运行覆盖它。',
  }[keySource] || (isCurrent ? '当前未配置密钥。' : '填入密钥，或使用该服务商已配置的系统环境变量。');
  const keyLink = document.querySelector('#model-key-link');
  keyLink.hidden = !online || !/^https:\/\//i.test(provider?.keyUrl || '');
  if (keyLink.hidden) keyLink.removeAttribute('href');
  else keyLink.href = provider.keyUrl;
  if (resetDraft) {
    apiKeyInput.value = '';
    modelInput.value = isCurrent ? (current?.model || '') : (provider?.defaultModel || '');
  }
  providerSelect.disabled = modelBusy || !state.providers.length;
  modelInput.disabled = modelBusy;
  apiKeyInput.disabled = modelBusy;
  modelSave.disabled = modelBusy || !provider;
  modelTest.disabled = modelBusy || !online;
  modelClearKey.hidden = keySource !== 'memory';
  modelClearKey.disabled = modelBusy;
}

async function openModels() {
  showModelMessage();
  modelDialog.showModal();
  if (!state.providers.length) {
    modelBusy = true;
    refreshModelFields();
    showModelMessage('正在读取模型设置…');
    try {
      await refreshModelStatus();
      showModelMessage();
    } catch (error) {
      showModelMessage(error.message, true);
    } finally {
      modelBusy = false;
    }
  }
  providerSelect.replaceChildren(...state.providers.map(({ id, name }) => {
    const option = element('option', '', name);
    option.value = id;
    return option;
  }));
  providerSelect.value = state.modelSettings?.providerId || 'off';
  refreshModelFields(true);
}

async function saveModelSettings(action) {
  const provider = selectedProvider();
  if (modelBusy || !provider) return;
  const model = provider.id === 'off' ? '' : (modelInput.value.trim() || provider.defaultModel || '');
  const apiKey = apiKeyInput.value.trim();
  const previous = state.modelSettings;
  const clearKey = action === 'clear';
  const changed = clearKey || Boolean(apiKey) || provider.id !== previous?.providerId || model !== previous?.model;
  modelBusy = true;
  refreshModelFields();
  showModelMessage(action === 'test' ? '正在测试连接…' : '正在保存设置…');
  try {
    if (changed) {
      const payload = { providerId: provider.id, model };
      if (clearKey) payload.clearKey = true;
      else if (apiKey && provider.id !== 'off') payload.apiKey = apiKey;
      const status = await modelRequest('/api/settings', payload);
      acceptModelStatus(status, true);
      providerSelect.value = state.modelSettings.providerId;
      refreshModelFields(true);
    }
    if (action === 'test') {
      if (!state.aiAvailable) throw new Error('请先填入有效的 API 密钥，或确认已配置系统环境变量。');
      const result = await modelRequest('/api/test-provider', {});
      showModelMessage(result.message || result.error || (result.ok ? '测试连接成功。' : '测试连接失败。'), !result.ok);
    } else if (clearKey) {
      showModelMessage('会话密钥已清除。');
    } else {
      showModelMessage(state.aiAvailable ? '已保存。回到训练台后，可按需要开启 AI 教练。' : '已保存。当前可继续使用本地训练。');
    }
  } catch (error) {
    showModelMessage(error.message, true);
  } finally {
    modelBusy = false;
    refreshModelFields();
  }
}

profileForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const values = new FormData(profileForm);
  state.profile = { role: values.get('role'), level: values.get('level'), days: Number(values.get('days')), hours: Number(values.get('hours')) };
  profileDialog.close();
  persist();
  render();
});
document.querySelector('#profile-button').addEventListener('click', openProfile);
document.querySelector('#profile-close').addEventListener('click', () => profileDialog.close());
document.querySelector('#model-settings-button').addEventListener('click', openModels);
document.querySelector('#model-close').addEventListener('click', () => modelDialog.close());
modelDialog.addEventListener('close', () => { apiKeyInput.value = ''; });
providerSelect.addEventListener('change', () => {
  refreshModelFields(true);
  showModelMessage();
});
modelForm.addEventListener('submit', (event) => {
  event.preventDefault();
  saveModelSettings('save');
});
modelTest.addEventListener('click', () => saveModelSettings('test'));
modelClearKey.addEventListener('click', () => saveModelSettings('clear'));
document.querySelectorAll('[data-page]').forEach((item) => item.addEventListener('click', () => go(item.dataset.page)));
useAIInput.addEventListener('change', () => {
  state.useAI = state.aiAvailable && useAIInput.checked;
  updateStatus();
  showNotice(state.useAI ? 'AI 教练已启用。后续教练请求会使用已配置的 AI 模型。' : '已切回本地训练。');
});
setInterval(updateTimer, 500);

async function load() {
  try {
    const response = await fetch('/cases.json');
    if (!response.ok) throw new Error('题库不可读取');
    const loaded = await response.json();
    state.cases = (loaded.cases || []).filter((entry) => entry.phases?.length);
    state.sources = loaded.sources || [];
    if (!state.cases.length) throw new Error('没有可用的训练题');
    state.caseId = activeCase().id;
    render();
  } catch (error) {
    screen.replaceChildren(element('h1', '', '训练台暂时无法加载'), element('p', 'loading', `${error.message}。请从应用启动入口打开训练台。`));
  } finally {
    screen.setAttribute('aria-busy', 'false');
  }
  try {
    await refreshModelStatus();
  } catch {
    updateStatus();
  }
}

load();
