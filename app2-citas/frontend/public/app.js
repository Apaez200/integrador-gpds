'use strict';
(() => {
  const C = window.APP_CONFIG;
  const L = C.labels;
  // The API lives next to the front under the same domain: /front-N/ -> /api-N/ (and /test/front-N/ -> /test/api-N/).
  const API = new URL(`../${C.api}/`, location.href).href;
  const KEY = `${C.api}:session`;

  const state = { token: null, user: null, view: 'dashboard', catalog: [] };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved) Object.assign(state, saved);
  } catch { /* ignore corrupted storage */ }

  // ---------- helpers ----------
  const h = (tag, props = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v === false || v == null) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) {
      if (c == null || c === false) continue;
      el.append(c.nodeType ? c : document.createTextNode(String(c)));
    }
    return el;
  };
  const $ = (sel) => document.querySelector(sel);
  const statusLabel = (v) => (C.statuses.find((s) => s.value === v) || { label: v }).label;
  const isAdmin = () => state.user && state.user.role === 'superadmin';
  const roleLabel = (r) => (r === 'superadmin' ? 'SuperAdmin' : C.userRoleLabel);

  function save() {
    localStorage.setItem(KEY, JSON.stringify({ token: state.token, user: state.user, view: state.view }));
  }

  function toast(msg, type = '') {
    const t = h('div', { class: `toast ${type}`, role: 'status' }, msg);
    $('#toasts').append(t);
    setTimeout(() => t.remove(), 3500);
  }

  async function api(path, { method = 'GET', body } = {}) {
    if (method !== 'GET' && !navigator.onLine) throw new Error('Sin conexión: no se puede guardar ahora');
    let res;
    try {
      res = await fetch(API + path, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(state.token ? { authorization: `Bearer ${state.token}` } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new Error('Sin conexión con el servidor');
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && state.token) { logout(true); throw new Error('Tu sesión expiró'); }
    if (!res.ok) {
      const detail = data.details ? ` (${data.details.map((d) => d.msg).join('; ')})` : '';
      throw new Error((data.error || 'Error inesperado') + detail);
    }
    return data;
  }

  function logout(silent) {
    state.token = null; state.user = null; state.view = 'dashboard';
    localStorage.removeItem(KEY);
    if (window.caches) caches.delete('api-v1'); // never keep another user's data cached
    render();
    if (!silent) toast('Sesión cerrada');
  }

  // ---------- offline indicator ----------
  function updateOnline() { $('#offline-banner').hidden = navigator.onLine; }
  addEventListener('online', updateOnline);
  addEventListener('offline', updateOnline);

  // ---------- modal form ----------
  function openForm({ title, fields, values = {}, submitLabel = 'Guardar', onSubmit }) {
    const inputs = {};
    const form = h('form', { novalidate: true });
    for (const f of fields) {
      let input;
      if (f.type === 'select') {
        input = h('select', { id: `f-${f.name}` }, f.options.map((o) => h('option', { value: o.value, selected: String(values[f.name]) === String(o.value) }, o.label)));
      } else if (f.type === 'textarea') {
        input = h('textarea', { id: `f-${f.name}`, maxlength: f.max }, values[f.name] || '');
      } else if (f.type === 'checkbox') {
        input = h('input', { type: 'checkbox', id: `f-${f.name}`, checked: values[f.name] !== undefined ? !!Number(values[f.name]) : true });
      } else {
        input = h('input', { type: f.type || 'text', id: `f-${f.name}`, value: values[f.name] ?? '', min: f.min, maxlength: f.max, required: f.required });
      }
      inputs[f.name] = input;
      form.append(f.type === 'checkbox'
        ? h('label', { class: 'checkbox' }, input, f.label)
        : h('div', {}, h('label', { for: `f-${f.name}` }, f.label), input));
    }
    const err = h('div', { class: 'field-error', role: 'alert' });
    const submit = h('button', { class: 'btn', type: 'submit' }, submitLabel);
    const close = () => overlay.remove();
    form.append(err, h('div', { class: 'foot' }, h('button', { class: 'btn ghost', type: 'button', onclick: close }, 'Cancelar'), submit));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.textContent = '';
      const data = {};
      for (const f of fields) data[f.name] = f.type === 'checkbox' ? inputs[f.name].checked : inputs[f.name].value;
      submit.disabled = true;
      try { await onSubmit(data); close(); } catch (ex) { err.textContent = ex.message; } finally { submit.disabled = false; }
    });
    const overlay = h('div', { class: 'overlay', onclick: (e) => { if (e.target === overlay) close(); } },
      h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('h3', {}, title), form));
    document.body.append(overlay);
    const first = form.querySelector('input,select,textarea');
    if (first) first.focus();
  }

  const confirmDelete = async (what, fn) => {
    if (!confirm(`¿Eliminar ${what}? Esta acción no se puede deshacer.`)) return;
    try { await fn(); toast('Eliminado', 'ok'); await show(); } catch (ex) { toast(ex.message, 'error'); }
  };

  // ---------- auth screen ----------
  function renderAuth() {
    let mode = 'login';
    const root = h('div', { class: 'auth-wrap' });
    const draw = () => {
      const err = h('div', { class: 'field-error', role: 'alert' });
      const name = h('input', { id: 'name', autocomplete: 'name', maxlength: 80 });
      const email = h('input', { id: 'email', type: 'email', autocomplete: 'email', required: true });
      const pass = h('input', { id: 'password', type: 'password', autocomplete: mode === 'login' ? 'current-password' : 'new-password', required: true });
      const submit = h('button', { class: 'btn block', type: 'submit' }, mode === 'login' ? 'Entrar' : 'Crear cuenta');
      const form = h('form', { novalidate: true },
        mode === 'register' && h('div', {}, h('label', { for: 'name' }, 'Nombre'), name),
        h('label', { for: 'email' }, 'Correo'), email,
        h('label', { for: 'password' }, 'Contraseña'), pass,
        mode === 'register' && h('div', { class: 'field-error', style: 'color:var(--muted)' }, 'Mínimo 8 caracteres con letras y números.'),
        err, submit);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        err.textContent = '';
        submit.disabled = true;
        try {
          const body = mode === 'login'
            ? { email: email.value, password: pass.value }
            : { name: name.value, email: email.value, password: pass.value };
          const data = await api(mode === 'login' ? 'auth/login' : 'auth/register', { method: 'POST', body });
          state.token = data.token; state.user = data.user; state.view = 'dashboard'; save();
          render();
        } catch (ex) { err.textContent = ex.message; } finally { submit.disabled = false; }
      });
      root.replaceChildren(h('div', { class: 'auth-card' },
        h('div', { class: 'logo', 'aria-hidden': 'true' }, C.name[0]),
        h('h1', {}, C.name), h('p', { class: 'tag' }, C.tagline),
        h('div', { class: 'tabs', role: 'tablist' },
          h('button', { class: mode === 'login' ? 'active' : '', type: 'button', onclick: () => { mode = 'login'; draw(); } }, 'Iniciar sesión'),
          h('button', { class: mode === 'register' ? 'active' : '', type: 'button', onclick: () => { mode = 'register'; draw(); } }, 'Registrarme')),
        form));
    };
    draw();
    return root;
  }

  // ---------- views ----------
  async function viewDashboard(box) {
    const s = await api('stats');
    const max = Math.max(1, ...s.byStatus.map((b) => b.total));
    box.append(
      h('div', { class: 'head' }, h('h2', {}, `Hola, ${state.user.name.split(' ')[0]}`)),
      h('div', { class: 'stats' },
        h('div', { class: 'stat' }, h('div', { class: 'n' }, s.records), h('div', { class: 'l' }, isAdmin() ? `${L.records} en total` : `Mis ${L.records.toLowerCase()}`)),
        h('div', { class: 'stat' }, h('div', { class: 'n' }, s.catalog), h('div', { class: 'l' }, `${L.catalog} activas`)),
        isAdmin() && h('div', { class: 'stat' }, h('div', { class: 'n' }, s.users), h('div', { class: 'l' }, 'Usuarios'))),
      h('div', { class: 'card' }, h('h3', { style: 'margin-bottom:.9rem' }, `${L.records} por estado`),
        s.byStatus.length
          ? h('div', { class: 'bars' }, s.byStatus.map((b) => h('div', { class: 'bar' },
            h('span', {}, statusLabel(b.status)),
            h('div', { class: 'track' }, h('div', { class: 'fill', style: `width:${(b.total / max) * 100}%` })),
            h('strong', {}, b.total))))
          : h('div', { class: 'empty' }, 'Aún no hay datos.')));
  }

  async function viewRecords(box) {
    const [catalog] = await Promise.all([api('catalog')]);
    state.catalog = catalog;
    const q = h('input', { type: 'search', placeholder: 'Buscar…', 'aria-label': 'Buscar' });
    const st = h('select', { 'aria-label': 'Filtrar por estado' }, h('option', { value: '' }, 'Todos los estados'),
      C.statuses.map((s) => h('option', { value: s.value }, s.label)));
    const body = h('div', { class: 'card' });
    const fields = () => [
      { name: 'title', label: L.title, required: true, max: 120 },
      { name: 'catalogId', label: L.catalogOne, type: 'select', options: state.catalog.filter((c) => c.active).map((c) => ({ value: c.id, label: c.name })) },
      { name: 'status', label: 'Estado', type: 'select', options: C.statuses.map((s) => ({ value: s.value, label: s.label })) },
      { name: 'amount', label: L.amount, type: 'number', min: 0 },
      { name: 'eventDate', label: L.date, type: 'date' },
      { name: 'detail', label: L.detail, type: 'textarea', max: 500 },
    ];
    const clean = (d) => ({ ...d, amount: d.amount === '' ? 0 : Number(d.amount), catalogId: Number(d.catalogId), eventDate: d.eventDate || null });
    const open = (rec) => openForm({
      title: rec ? `Editar ${L.recordOne.toLowerCase()}` : `Nuevo ${L.recordOne.toLowerCase()}`,
      fields: fields(), values: rec || { status: C.statuses[0].value },
      onSubmit: async (d) => {
        await api(rec ? `records/${rec.id}` : 'records', { method: rec ? 'PUT' : 'POST', body: clean(d) });
        toast('Guardado', 'ok'); await show();
      },
    });
    const load = async () => {
      const params = new URLSearchParams();
      if (q.value) params.set('q', q.value);
      if (st.value) params.set('status', st.value);
      const rows = await api(`records?${params}`);
      body.replaceChildren(rows.length ? h('table', {},
        h('thead', {}, h('tr', {}, [L.title, L.catalogOne, 'Estado', L.amount, L.date, isAdmin() && 'Autor', ''].map((t) => (t === false ? null : h('th', {}, t))))),
        h('tbody', {}, rows.map((r) => h('tr', {},
          h('td', { 'data-label': L.title }, h('strong', {}, r.title), r.detail && h('div', { style: 'color:var(--muted);font-size:.8rem' }, r.detail)),
          h('td', { 'data-label': L.catalogOne }, r.catalogName),
          h('td', { 'data-label': 'Estado' }, h('span', { class: 'badge' }, statusLabel(r.status))),
          h('td', { 'data-label': L.amount }, r.amount),
          h('td', { 'data-label': L.date }, r.eventDate || '—'),
          isAdmin() && h('td', { 'data-label': 'Autor' }, r.userName),
          h('td', { class: 'actions' },
            h('button', { class: 'btn ghost small', onclick: () => open(r) }, 'Editar'), ' ',
            h('button', { class: 'btn danger small', onclick: () => confirmDelete(`"${r.title}"`, () => api(`records/${r.id}`, { method: 'DELETE' })) }, 'Eliminar'))))))
        : h('div', { class: 'empty' }, `No hay ${L.records.toLowerCase()} todavía.`));
    };
    let timer;
    q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => load().catch((e) => toast(e.message, 'error')), 300); });
    st.addEventListener('change', () => load().catch((e) => toast(e.message, 'error')));
    box.append(
      h('div', { class: 'head' }, h('h2', {}, L.records),
        h('div', { class: 'tools' }, q, st, h('button', { class: 'btn', onclick: () => open() }, `+ ${L.recordOne}`))),
      body);
    await load();
  }

  async function viewCatalog(box) {
    const rows = await api('catalog');
    const open = (item) => openForm({
      title: item ? `Editar ${L.catalogOne.toLowerCase()}` : `Nueva ${L.catalogOne.toLowerCase()}`,
      fields: [
        { name: 'name', label: 'Nombre', required: true, max: 100 },
        { name: 'description', label: 'Descripción', type: 'textarea', max: 255 },
        { name: 'active', label: 'Activo', type: 'checkbox' },
      ],
      values: item,
      onSubmit: async (d) => {
        await api(item ? `catalog/${item.id}` : 'catalog', { method: item ? 'PUT' : 'POST', body: d });
        toast('Guardado', 'ok'); await show();
      },
    });
    box.append(
      h('div', { class: 'head' }, h('h2', {}, L.catalog), h('button', { class: 'btn', onclick: () => open() }, `+ ${L.catalogOne}`)),
      h('div', { class: 'card' }, rows.length ? h('table', {},
        h('thead', {}, h('tr', {}, ['Nombre', 'Descripción', 'Estado', ''].map((t) => h('th', {}, t)))),
        h('tbody', {}, rows.map((r) => h('tr', {},
          h('td', { 'data-label': 'Nombre' }, h('strong', {}, r.name)),
          h('td', { 'data-label': 'Descripción' }, r.description || '—'),
          h('td', { 'data-label': 'Estado' }, h('span', { class: `badge ${r.active ? '' : 'off'}` }, r.active ? 'Activo' : 'Inactivo')),
          h('td', { class: 'actions' },
            h('button', { class: 'btn ghost small', onclick: () => open(r) }, 'Editar'), ' ',
            h('button', { class: 'btn danger small', onclick: () => confirmDelete(`"${r.name}"`, () => api(`catalog/${r.id}`, { method: 'DELETE' })) }, 'Eliminar'))))))
        : h('div', { class: 'empty' }, 'Sin elementos.')));
  }

  async function viewUsers(box) {
    const rows = await api('users');
    const open = (u) => openForm({
      title: 'Editar usuario',
      fields: [
        { name: 'name', label: 'Nombre', required: true, max: 80 },
        { name: 'role', label: 'Rol', type: 'select', options: [{ value: 'user', label: C.userRoleLabel }, { value: 'superadmin', label: 'SuperAdmin' }] },
        { name: 'active', label: 'Cuenta activa', type: 'checkbox' },
      ],
      values: u,
      onSubmit: async (d) => { await api(`users/${u.id}`, { method: 'PUT', body: d }); toast('Guardado', 'ok'); await show(); },
    });
    box.append(
      h('div', { class: 'head' }, h('h2', {}, 'Usuarios')),
      h('div', { class: 'card' }, h('table', {},
        h('thead', {}, h('tr', {}, ['Nombre', 'Correo', 'Rol', 'Estado', ''].map((t) => h('th', {}, t)))),
        h('tbody', {}, rows.map((u) => h('tr', {},
          h('td', { 'data-label': 'Nombre' }, h('strong', {}, u.name)),
          h('td', { 'data-label': 'Correo' }, u.email),
          h('td', { 'data-label': 'Rol' }, h('span', { class: 'badge' }, roleLabel(u.role))),
          h('td', { 'data-label': 'Estado' }, h('span', { class: `badge ${u.active ? '' : 'off'}` }, u.active ? 'Activo' : 'Inactivo')),
          h('td', { class: 'actions' },
            h('button', { class: 'btn ghost small', onclick: () => open(u) }, 'Editar'), ' ',
            u.id !== state.user.id && h('button', { class: 'btn danger small', onclick: () => confirmDelete(`al usuario "${u.name}"`, () => api(`users/${u.id}`, { method: 'DELETE' })) }, 'Eliminar'))))))));
  }

  // ---------- shell ----------
  async function show() {
    const box = $('#view');
    if (!box) return;
    box.replaceChildren();
    try {
      await ({ dashboard: viewDashboard, records: viewRecords, catalog: viewCatalog, users: viewUsers }[state.view] || viewDashboard)(box);
    } catch (ex) {
      box.replaceChildren(h('div', { class: 'card empty' }, ex.message));
    }
  }

  function renderShell() {
    const tabs = [['dashboard', 'Resumen'], ['records', L.records], ...(isAdmin() ? [['catalog', L.catalog], ['users', 'Usuarios']] : [])];
    const nav = h('nav', { class: 'nav', 'aria-label': 'Principal' }, tabs.map(([id, label]) =>
      h('button', { class: state.view === id ? 'active' : '', onclick: () => { state.view = id; save(); renderShell(); } }, label)));
    $('#app').replaceChildren(
      h('header', { class: 'topbar' },
        h('div', { class: 'brand' }, h('div', { class: 'logo', 'aria-hidden': 'true' }, C.name[0]), C.name),
        h('div', { class: 'spacer' }),
        h('div', { class: 'userbox' }, h('span', { class: 'name' }, state.user.name), h('span', { class: 'pill' }, roleLabel(state.user.role)),
          h('button', { class: 'btn ghost small', onclick: () => logout() }, 'Salir'))),
      nav, h('main', { id: 'view' }));
    show();
  }

  function render() {
    document.title = C.name;
    document.documentElement.style.setProperty('--brand', C.color);
    $('#theme-color').setAttribute('content', C.color);
    if (state.token && state.user) renderShell();
    else $('#app').replaceChildren(renderAuth());
  }

  updateOnline();
  render();
  if ('serviceWorker' in navigator) {
    addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW failed', e)));
  }
})();
