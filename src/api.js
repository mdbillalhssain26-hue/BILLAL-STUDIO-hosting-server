import { createClient } from '@supabase/supabase-js';
import { unzipSync } from 'fflate';

const OK = /\.(html?|css|js|json|png|jpe?g|gif|webp|svg|ico|txt|woff2?)$/i;
const MAX_FILES = 40; // Workers Free allows 50 subrequests per request
const json = (d, s = 200) => Response.json(d, { status: s, headers: { 'cache-control': 'no-store' } });
class Err extends Error { constructor(m, s = 400) { super(m); this.status = s; } }
const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };

async function readFiles(form, maxBytes) {
  const out = {}; let total = 0, count = 0;
  const count1 = size => {
    total += size;
    if (++count > MAX_FILES) throw new Err(`Maximum ${MAX_FILES} files`);
    if (total > maxBytes) throw new Err('Project is too large', 413);
  };
  for (const f of form.getAll('files')) {
    if (typeof f === 'string') continue;
    if (/\.zip$/i.test(f.name)) {
      if (f.size > maxBytes) throw new Err('ZIP is too large', 413);
      // filter runs before inflating, so ZIP bombs are rejected early
      Object.assign(out, unzipSync(new Uint8Array(await f.arrayBuffer()), { filter: e => {
        if (e.name.endsWith('/') || /(^|\/)(__MACOSX|\.)(?!\.)/.test(e.name)) return false;
        count1(e.originalSize); return true;
      } }));
    } else { count1(f.size); out[f.name] = new Uint8Array(await f.arrayBuffer()); }
  }
  let names = Object.keys(out);
  if (!names.length) throw new Err('No files received');
  for (const n of names)
    if (n.length > 180 || !/^[\w\- .()\/]+$/.test(n) || n.split('/').some(p => !p || p === '.' || p === '..') || !OK.test(n))
      throw new Err('File not allowed: ' + n.slice(0, 80));
  const root = names[0].includes('/') ? names[0].split('/')[0] + '/' : '';
  const cut = root && names.every(n => n.startsWith(root)) ? root.length : 0;
  const files = Object.fromEntries(names.map(n => [n.slice(cut), out[n]]));
  if (!files['index.html']) throw new Err('index.html was not found at the top level');
  return { files, size: total };
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), path = url.pathname, m = req.method;
    if (!path.startsWith('/api/')) return env.ASSETS.fetch(req);
    if (path === '/api/config') return json({ url: env.SUPABASE_URL, key: env.SUPABASE_PUBLISHABLE_KEY });
    try {
      if (!(await env.LIMITER.limit({ key: req.headers.get('cf-connecting-ip') || 'local' })).success)
        throw new Err('Too many requests. Wait a minute.', 429);
      const db = createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
      const token = (req.headers.get('authorization') || '').slice(7);
      const { data: auth } = await db.auth.getUser(token);
      if (!token || !auth?.user) throw new Err('Please log in', 401);
      const me = must(await db.from('profiles').select('*').eq('id', auth.user.id).single());
      if (me.suspended) throw new Err('Account suspended', 403);
      const log = action => db.from('activity').insert({ user_id: me.id, action });
      const view = p => ({ ...p, url: env.SITE_DOMAIN ? `https://${p.slug}.${env.SITE_DOMAIN}/` : `${env.SITES_URL}/${p.slug}/` });
      const wipe = async list => {
        const keys = list.flatMap(p => p.files.map(f => `${p.id}/${p.version}/${f}`));
        if (keys.length) must(await db.storage.from('sites').remove(keys));
      };
      const settings = async () => must(await db.from('settings').select('*').single());
      const body = () => req.json().catch(() => ({}));
      let x;

      if (path === '/api/me') {
        if (m === 'PATCH') {
          must(await db.from('profiles').update({ name: String((await body()).name || '').slice(0, 60) }).eq('id', me.id));
          return json({ ok: 1 });
        }
        const projects = must(await db.from('projects').select('*').eq('owner', me.id).order('created_at', { ascending: false }));
        const activity = must(await db.from('activity').select('action,at').eq('user_id', me.id).order('at', { ascending: false }).limit(8));
        return json({ me, projects: projects.map(view), activity, limits: await settings() });
      }

      x = path.match(/^\/api\/projects(?:\/([\w-]{36})(\/files)?)?$/);
      if (x) {
        const [, id, isFiles] = x;
        const old = id && (await db.from('projects').select('*').eq('id', id).eq('owner', me.id).maybeSingle()).data;
        if (id && !old) throw new Err('Website not found', 404);
        if (m === 'POST' && (!id || isFiles)) {
          const lim = await settings(), max = lim.max_upload_mb * 1048576;
          const len = +req.headers.get('content-length');
          if (!len || len > max + 100000) throw new Err('Upload is too large', 413);
          const mine = must(await db.from('projects').select('id,size').eq('owner', me.id));
          if (!id && mine.length >= lim.max_projects) throw new Err('Website limit reached');
          const form = await req.formData(), { files, size } = await readFiles(form, max);
          if (mine.filter(p => p.id !== id).reduce((a, p) => a + p.size, size) > lim.max_total_mb * 1048576)
            throw new Err('Storage limit reached');
          const pid = id || crypto.randomUUID(), version = Date.now().toString(36);
          const name = old?.name || String(form.get('name') || '').trim().slice(0, 60);
          if (!name) throw new Err('Enter a project name');
          const next = { id: pid, version, files: Object.keys(files) };
          try {
            for (const [f, data] of Object.entries(files))
              must(await db.storage.from('sites').upload(`${pid}/${version}/${f}`, data, { contentType: 'application/octet-stream' }));
            const row = { version, files: next.files, size, updated_at: new Date().toISOString() };
            if (old) must(await db.from('projects').update(row).eq('id', pid));
            else {
              const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'site';
              must(await db.from('projects').insert({ ...row, id: pid, owner: me.id, name, slug: `${base}-${pid.slice(0, 6)}` }));
            }
          } catch (e) { await wipe([next]).catch(() => {}); throw e; }
          if (old) await wipe([old]);
          await log(`${old ? 'Updated' : 'Published'} ${name}`);
          return json({ id: pid });
        }
        if (m === 'PATCH' && old) {
          const b = await body(), row = {};
          if (b.name?.trim()) row.name = String(b.name).trim().slice(0, 60);
          if (['published', 'unpublished'].includes(b.status)) row.status = b.status;
          must(await db.from('projects').update(row).eq('id', id));
          await log(`${row.status || 'renamed'}: ${row.name || old.name}`);
          return json({ ok: 1 });
        }
        if (m === 'DELETE' && old) {
          await wipe([old]);
          must(await db.from('projects').delete().eq('id', id));
          await log('Deleted ' + old.name);
          return json({ ok: 1 });
        }
      }

      if (path.startsWith('/api/admin')) {
        if (me.role !== 'admin') throw new Err('Administrators only', 403);
        if (path === '/api/admin' && m === 'GET') {
          const users = must(await db.from('profiles').select('*').order('created_at', { ascending: false }).limit(500));
          const projects = must(await db.from('projects').select('*').order('updated_at', { ascending: false }).limit(1000));
          const activity = must(await db.from('activity').select('action,at').order('at', { ascending: false }).limit(20));
          return json({ users, projects: projects.map(view), activity, settings: await settings() });
        }
        if (path === '/api/admin/settings' && m === 'PUT') {
          const b = await body(), row = {};
          for (const k of ['max_upload_mb', 'max_projects', 'max_total_mb'])
            row[k] = Math.max(1, Math.min(k === 'max_upload_mb' ? 10 : 500, parseInt(b[k]) || 1));
          must(await db.from('settings').update(row).eq('id', 1));
          return json({ ok: 1 });
        }
        x = path.match(/^\/api\/admin\/(users|projects)\/([\w-]{36})$/);
        if (x?.[1] === 'projects' && m === 'DELETE') {
          const p = must(await db.from('projects').select('*').eq('id', x[2]).single());
          await wipe([p]);
          must(await db.from('projects').delete().eq('id', p.id));
          await log('Admin removed ' + p.name);
          return json({ ok: 1 });
        }
        if (x?.[1] === 'users') {
          if (x[2] === me.id) throw new Err('You cannot change your own account here');
          if (m === 'PATCH') must(await db.from('profiles').update({ suspended: !!(await body()).suspended }).eq('id', x[2]));
          else if (m === 'DELETE') {
            await wipe(must(await db.from('projects').select('*').eq('owner', x[2])));
            must(await db.auth.admin.deleteUser(x[2]));
          } else throw new Err('Not found', 404);
          await log('Admin changed a user account');
          return json({ ok: 1 });
        }
      }
      throw new Err('Not found', 404);
    } catch (e) {
      if (!e.status) console.error(e);
      return json({ error: e.status ? e.message : 'Server error' }, e.status || 500);
    }
  }
};
