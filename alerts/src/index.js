import { DurableObject } from 'cloudflare:workers';
const PUSH = /^([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;
const MAX_DEVICES = 5, MAX_JOBS = 200, LATE = 2 * 3600e3;
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const un64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const ok = (u, env) => { try { const x = new URL(u); return env.TEST_PUSH ? x.host === env.TEST_PUSH : x.protocol === 'https:' && !x.port && PUSH.test(x.hostname) } catch { return false } };

export default {
  async fetch(q, env) {
    const h = { 'access-control-allow-origin': env.APP, 'access-control-allow-methods': 'GET,PUT,DELETE', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400', vary: 'origin' };
    const say = (o, status = 200) => Response.json(o, { status, headers: h });
    if (q.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    const p = new URL(q.url).pathname, box = env.BOX.get(env.BOX.idFromName('main'));
    if (q.method === 'GET' && p === '/') return new Response('Planner alerts is running. Copy this page\'s address and send it to Claude.', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
    if (q.method === 'GET' && p === '/key') return say({ key: await box.key() });
    const id = p.match(/^\/d\/([A-Za-z0-9_-]{22,64})$/)?.[1];
    if (!id || !['PUT', 'DELETE'].includes(q.method)) return say({ error: 'not found' }, 404);
    if (q.method === 'DELETE') { await box.drop(id); return say({ ok: true }) }
    const t = await q.text(); if (t.length > 400000) return say({ error: 'too big' }, 413);
    let d; try { d = JSON.parse(t) } catch { return say({ error: 'bad json' }, 400) }
    if (!ok(d.to, env) || !Array.isArray(d.jobs) || d.jobs.length > MAX_JOBS || !d.jobs.every(j => Number.isFinite(j.at) && typeof j.body === 'string' && j.body.length < 4000 && /^[\w-]+$/.test(j.body))) return say({ error: 'bad request' }, 400);
    const r = await box.save(id, d.to, d.jobs.map(j => ({ at: j.at, body: j.body })));
    return say(r, r.ok ? 200 : 429);
  }
};

export class Box extends DurableObject {
  constructor(c, env) { super(c, env); this.db = c.storage.sql;
    this.db.exec('CREATE TABLE IF NOT EXISTS dev(id TEXT PRIMARY KEY, addr TEXT, seen INT); CREATE TABLE IF NOT EXISTS job(n INTEGER PRIMARY KEY, id TEXT, at INT, body TEXT, tries INT DEFAULT 0); CREATE INDEX IF NOT EXISTS job_at ON job(at)') }
  async keys() { let k = await this.ctx.storage.get('vapid'); if (!k) { const p = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']); k = { priv: await crypto.subtle.exportKey('jwk', p.privateKey), pub: b64(await crypto.subtle.exportKey('raw', p.publicKey)) }; await this.ctx.storage.put('vapid', k) } return k }
  async key() { return (await this.keys()).pub }
  next() { const a = this.db.exec('SELECT min(at) a FROM job').one().a; return a ? this.ctx.storage.setAlarm(Math.max(a, Date.now() + 500)) : this.ctx.storage.deleteAlarm() }
  async save(id, addr, jobs) { const now = Date.now();
    this.db.exec('DELETE FROM dev WHERE seen < ?', now - 60 * 864e5);
    /* the same phone after a reinstall has a new id but no use for the old one */
    for (const o of this.db.exec('SELECT id FROM dev WHERE addr = ? AND id != ?', addr, id).toArray()) this.wipe(o.id);
    const known = this.db.exec('SELECT 1 FROM dev WHERE id = ?', id).toArray().length;
    if (!known && this.db.exec('SELECT count(*) c FROM dev').one().c >= MAX_DEVICES) return { ok: false, error: 'too many devices' };
    this.db.exec('INSERT OR REPLACE INTO dev VALUES (?,?,?)', id, addr, now); this.db.exec('DELETE FROM job WHERE id = ?', id);
    for (const j of jobs) if (j.at > now - 60e3) this.db.exec('INSERT INTO job(id,at,body) VALUES (?,?,?)', id, j.at, j.body);
    await this.next(); return { ok: true, waiting: this.db.exec('SELECT count(*) c FROM job WHERE id = ?', id).one().c } }
  wipe(id) { this.db.exec('DELETE FROM job WHERE id = ?', id); this.db.exec('DELETE FROM dev WHERE id = ?', id) }
  async drop(id) { this.wipe(id); await this.next() }
  async alarm() { const now = Date.now();
    this.db.exec('DELETE FROM job WHERE at < ?', now - LATE);
    for (const j of this.db.exec('SELECT job.n, job.id, job.body, job.tries, dev.addr FROM job JOIN dev ON dev.id = job.id WHERE at <= ? ORDER BY at LIMIT 40', now + 1000).toArray()) {
      let s = 0; try { s = await this.send(j.addr, j.body) } catch { s = 0 }
      if (s === 404 || s === 410) this.wipe(j.id);
      else if ((s === 0 || s === 429 || s >= 500) && j.tries < 4) this.db.exec('UPDATE job SET tries = tries + 1, at = ? WHERE n = ?', Date.now() + 30e3 * 2 ** j.tries, j.n);
      else this.db.exec('DELETE FROM job WHERE n = ?', j.n);
    }
    await this.next() }
  async send(addr, body) { const k = await this.keys(), e = o => b64(new TextEncoder().encode(JSON.stringify(o)));
    const t = e({ typ: 'JWT', alg: 'ES256' }) + '.' + e({ aud: new URL(addr).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: this.env.APP + '/planner/' });
    const key = await crypto.subtle.importKey('jwk', k.priv, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const sig = b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(t)));
    const r = await fetch(addr, { method: 'POST', redirect: 'manual', headers: { authorization: `vapid t=${t}.${sig}, k=${k.pub}`, 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '3600', urgency: 'high' }, body: un64(body) });
    await r.body?.cancel(); return r.status }
}
