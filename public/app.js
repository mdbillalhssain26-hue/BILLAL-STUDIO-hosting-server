let sb, session, recovering = location.search.includes('reset=1'), timer;
const $ = s => document.querySelector(s), app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const say = t => { $('#msg').textContent = t; clearTimeout(timer); timer = setTimeout(() => $('#msg').textContent = '', 5000); };
const day = d => new Date(d).toLocaleDateString();
async function api(path, method = 'GET', body) {
  const r = await fetch('/api/' + path, { method, body: body && JSON.stringify(body),
    headers: { authorization: 'Bearer ' + session.access_token, 'content-type': 'application/json' } });
  const d = await r.json(); if (!r.ok) throw new Error(d.error); return d;
}
const field = (n, label, type = 'text', val = '') =>
  `<label>${label}<input name="${n}" type="${type}" value="${esc(val)}" ${type === 'password' ? 'minlength="8"' : ''} required></label>`;
function form(fields, button, fn) {
  app.insertAdjacentHTML('beforeend', `<form class="card">${fields}<button class="main">${button}</button></form>`);
  const f = app.lastElementChild;
  f.onsubmit = async e => {
    e.preventDefault(); const b = f.querySelector('button'); b.disabled = true;
    try { await fn(Object.fromEntries(new FormData(f)), f); } catch (x) { say(x.message); }
    b.disabled = false;
  };
}
const check = ({ error }) => { if (error) throw error; };
const card = p => `<div class="card"><h3>${esc(p.name)}</h3><a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.url)}</a>
<p><small>${p.status}, created ${day(p.created_at)}</small></p>
<a class="btn main" href="${esc(p.url)}" target="_blank" rel="noopener">Visit website</a><a class="btn" href="#site/${p.id}">Edit project</a>
<a class="btn" href="#update/${p.id}">Update website</a><button data-do="projects/${p.id}" data-m="DELETE">Delete website</button></div>`;
const recent = a => '<h2>Recent activity</h2><div class="card">' + (a.map(x => `<p>${esc(x.action)} <small>${day(x.at)}</small></p>`).join('') || 'No activity yet.') + '</div>';

function upload(id, lim) {
  app.innerHTML = `<h1>${id ? 'Update website' : 'Upload project'}</h1><p><small>One ZIP, or separate files, with index.html. Up to ${lim.max_upload_mb} MB and 40 files. An update replaces all files.</small></p>`;
  form((id ? '' : field('name', 'Project name')) + '<input name="files" type="file" multiple required accept=".zip,.html,.htm,.css,.js,.json,.png,.jpg,.jpeg,.gif,.webp,.svg,.ico,.txt,.woff,.woff2"><progress max="100" value="0"></progress>',
    id ? 'Update website' : 'Publish website', (_, f) => new Promise((ok, no) => {
      const x = new XMLHttpRequest();
      x.open('POST', '/api/projects' + (id ? `/${id}/files` : ''));
      x.setRequestHeader('authorization', 'Bearer ' + session.access_token);
      x.upload.onprogress = e => f.querySelector('progress').value = e.loaded / e.total * 100;
      x.onerror = () => no(new Error('Network error. Try again.'));
      x.onload = () => { let d = {}; try { d = JSON.parse(x.responseText); } catch {}
        if (x.status !== 200) return no(new Error(d.error || 'Upload failed'));
        say(id ? 'Updated' : 'Published'); location.hash = 'site/' + d.id; ok(); };
      x.send(new FormData(f));
    }));
}

async function render() {
  const [page = '', id] = location.hash.slice(1).split('/');
  $('#nav').innerHTML = session ? '<a href="#dashboard">Dashboard</a><a href="#upload">Upload</a><a href="#sites">My websites</a><a href="#account">Account</a><a href="#admin">Admin</a><a href="#logout">Log out</a>'
    : '<a href="#login">Log in</a><a href="#signup">Sign up</a>';
  app.innerHTML = '';
  if (recovering && session) {
    app.innerHTML = '<h1>Set a new password</h1>';
    return form(field('password', 'New password', 'password'), 'Save password', async v => {
      check(await sb.auth.updateUser(v)); recovering = false; history.replaceState(0, '', '/#dashboard'); say('Password saved'); render(); });
  }
  if (!session) {
    if (page === 'signup') {
      app.innerHTML = '<h1>Create your account</h1>';
      return form(field('name', 'Name') + field('email', 'Email', 'email') + field('password', 'Password', 'password'), 'Sign up', async v => {
        check(await sb.auth.signUp({ email: v.email, password: v.password, options: { data: { name: v.name }, emailRedirectTo: location.origin } }));
        say('Account created. Check your email if confirmation is on.'); });
    }
    if (['login', 'admin-login', 'admin'].includes(page)) {
      const admin = page !== 'login';
      app.innerHTML = `<h1>${admin ? 'Admin log in' : 'Log in'}</h1>`;
      form(field('email', 'Email', 'email') + field('password', 'Password', 'password'), 'Log in', async v => {
        check(await sb.auth.signInWithPassword(v)); location.hash = admin ? 'admin' : 'dashboard'; });
      app.insertAdjacentHTML('beforeend', '<h2>Forgot your password?</h2>');
      return form(field('email', 'Email', 'email'), 'Send reset link', async v => {
        check(await sb.auth.resetPasswordForEmail(v.email, { redirectTo: location.origin + '/?reset=1' })); say('If that account exists, a link was sent.'); });
    }
    app.innerHTML = '<h1>Put your HTML project online.</h1><p>Upload a ZIP or your files and get a public link you can share.</p><a class="btn main" href="#signup">Create account</a><a class="btn" href="#login">Log in</a>';
    return;
  }
  if (page === 'logout') { await sb.auth.signOut(); location.hash = ''; return; }
  app.textContent = 'Loading…';
  if (page === 'admin' || page === 'admin-login') {
    const d = await api('admin'), s = d.settings;
    app.innerHTML = `<h1>Admin dashboard</h1><div class="stats"><div class="card"><b>${d.users.length}</b>users</div><div class="card"><b>${d.projects.length}</b>projects</div><div class="card"><b>${(d.projects.reduce((a, p) => a + p.size, 0) / 1048576).toFixed(1)}</b>MB used</div></div>
<p>${d.projects.filter(p => p.status === 'published').length} published</p><h2>Users</h2>` + d.users.map(u => `<div class="card">${esc(u.name)} ${esc(u.email)} <small>${u.role}${u.suspended ? ', suspended' : ''}</small><br><button data-do="admin/users/${u.id}" data-m="PATCH" data-b='{"suspended":${!u.suspended}}'>${u.suspended ? 'Activate' : 'Suspend'}</button><button data-do="admin/users/${u.id}" data-m="DELETE">Delete user</button></div>`).join('')
      + '<h2>Projects</h2>' + d.projects.map(p => `<div class="card">${esc(p.name)} <small>${p.status}</small><br><a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.url)}</a><br><button data-do="admin/projects/${p.id}" data-m="DELETE">Remove project</button></div>`).join('') + recent(d.activity) + '<h2>Limits per user</h2>';
    return form(field('max_upload_mb', 'Upload MB', 'number', s.max_upload_mb) + field('max_projects', 'Websites', 'number', s.max_projects) + field('max_total_mb', 'Total storage MB', 'number', s.max_total_mb), 'Save limits', async v => { await api('admin/settings', 'PUT', v); say('Limits saved'); });
  }
  const d = await api('me');
  if (page === 'upload') return upload(null, d.limits);
  if (page === 'update') return upload(id, d.limits);
  if (page === 'account') {
    app.innerHTML = `<h1>Account settings</h1><p>${esc(d.me.email)}</p>`;
    form(field('name', 'Name', 'text', d.me.name), 'Save name', async v => { await api('me', 'PATCH', v); say('Saved'); });
    return form(field('password', 'New password', 'password'), 'Change password', async (v, f) => { check(await sb.auth.updateUser(v)); f.reset(); say('Password changed'); });
  }
  if (page === 'site') {
    const p = d.projects.find(p => p.id === id); if (!p) return app.textContent = 'Website not found.';
    const on = p.status === 'published';
    app.innerHTML = `<h1>Website details</h1>${card(p)}<p>${p.files.length} files, ${(p.size / 1024).toFixed(0)} KB, updated ${day(p.updated_at)}</p>
<button data-do="projects/${p.id}" data-m="PATCH" data-b='{"status":"${on ? 'unpublished' : 'published'}"}'>${on ? 'Unpublish' : 'Publish'}</button>${on ? `<iframe title="Live preview" loading="lazy" sandbox="allow-scripts" src="${esc(p.url)}"></iframe>` : ''}`;
    return form(field('name', 'Project name', 'text', p.name), 'Rename', async v => { await api('projects/' + id, 'PATCH', v); render(); });
  }
  if (page === 'sites') return app.innerHTML = '<h1>My websites</h1>' + (d.projects.map(card).join('') || '<p>No websites yet. <a href="#upload">Upload your first project</a>.</p>');
  app.innerHTML = `<h1>Dashboard</h1><div class="stats"><div class="card"><b>${d.projects.length}</b>hosted</div><div class="card"><b>${d.projects.filter(p => p.status === 'published').length}</b>published</div><div class="card"><b>${d.projects.filter(p => p.status !== 'published').length}</b>offline</div></div><a class="btn main" href="#upload">Upload project</a>${recent(d.activity)}`;
}
const show = () => render().catch(e => { app.textContent = e.message; });
app.addEventListener('click', async e => {
  const b = e.target.closest('[data-do]'); if (!b) return;
  // two taps to delete
  if (b.dataset.m === 'DELETE' && !b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Tap again to delete'; return; }
  b.disabled = true;
  try { await api(b.dataset.do, b.dataset.m, b.dataset.b && JSON.parse(b.dataset.b)); await render(); }
  catch (x) { say(x.message); b.disabled = false; }
});
(async () => {
  const c = await (await fetch('/api/config')).json();
  sb = supabase.createClient(c.url, c.key, { auth: { flowType: 'pkce' } });
  session = (await sb.auth.getSession()).data.session;
  sb.auth.onAuthStateChange((ev, s) => {
    const changed = session?.user.id !== s?.user.id; session = s;
    if (ev === 'PASSWORD_RECOVERY') recovering = true;
    if (changed || ev === 'PASSWORD_RECOVERY') setTimeout(show);
  });
  addEventListener('hashchange', show); show();
})();
