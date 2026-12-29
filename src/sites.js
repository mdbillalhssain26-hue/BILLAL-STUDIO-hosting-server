import { createClient } from '@supabase/supabase-js';
const TYPES = { html:'text/html; charset=utf-8', htm:'text/html; charset=utf-8', css:'text/css', js:'text/javascript',
  json:'application/json', png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', gif:'image/gif', webp:'image/webp',
  svg:'image/svg+xml', ico:'image/x-icon', txt:'text/plain', woff:'font/woff', woff2:'font/woff2' };
const nf = () => new Response('Website not found', { status: 404 });
export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    let slug, rest;
    if (env.SITE_DOMAIN && u.hostname.endsWith('.' + env.SITE_DOMAIN)) {
      slug = u.hostname.split('.')[0]; rest = u.pathname.slice(1);
    } else {
      const p = u.pathname.split('/'); slug = p[1];
      if (slug && p.length === 2) return Response.redirect(u.origin + '/' + slug + '/', 301);
      rest = p.slice(2).join('/');
    }
    if (!slug) return nf();
    try { rest = decodeURIComponent(rest); } catch { return nf(); }
    if (!rest || rest.endsWith('/')) rest += 'index.html';
    const db = createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
    const { data: p } = await db.from('projects').select('id,version,files,status,profiles(suspended)').eq('slug', slug).maybeSingle();
    if (!p || p.status !== 'published' || p.profiles.suspended || !p.files.includes(rest)) return nf();
    const { data } = await db.storage.from('sites').download(`${p.id}/${p.version}/${rest}`);
    if (!data) return nf();
    return new Response(data.stream(), { headers: {
      'content-type': TYPES[rest.split('.').pop().toLowerCase()] || 'application/octet-stream',
      'x-content-type-options': 'nosniff',
      'access-control-allow-origin': '*',
      // opaque origin: hosted pages cannot read each other's cookies or storage
      'content-security-policy': 'sandbox allow-scripts allow-forms allow-popups allow-modals',
      'cache-control': 'no-cache'
    } });
  }
};
