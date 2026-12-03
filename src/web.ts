import { createHash, createHmac, randomBytes } from 'node:crypto';
import { open } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse, type OutgoingHttpHeaders } from 'node:http';
import { isIP } from 'node:net';
import bcrypt from 'bcrypt';
import {
  HERO_IMAGES, PAGE, PROVIDER_BUDGET_SECONDS, PROVIDER_DEADLINE, errorBody, isMain, readAsset,
  renderPage, reply, requestUrl, routes, secret, tr, withBrowserScripts,
} from './app.js';

const SESSION_SECONDS = 12 * 60 * 60;
const MAX_SESSIONS = 128;
const MAX_SESSIONS_PER_ACCOUNT = 8;
const BCRYPT_HASH = /^\$2[aby]\$1[0-4]\$[./A-Za-z0-9]{53}$/;
const PROVIDER_PATHS = new Set(['/api/plz', '/api/orte', '/api/standorte', '/api/packstation']);
const COOKIE = '__Secure-packstation_session';
const WEB_ROOT = '/packstation/';
const COOKIE_SCOPE = `Path=${WEB_ROOT}; Secure; HttpOnly; SameSite=Strict`;
const LOGIN_LIMIT = 3;
const LOGIN_WINDOW = 300000;
const REQUEST_WINDOW = 60000;
const LOGIN_BURST = 20;
const LOGIN_REFILL_MS = 3000;

function sessionMotion(html: string) {
  return withBrowserScripts(html.replace('</style>', readAsset('session-motion.html') + '</style>')
    .replace('</html>', '<!-- script:browser-session -->\n</html>'));
}
const LOGIN_PAGE = sessionMotion(renderPage(readAsset('login.html')));
const WEB_PAGE = sessionMotion(PAGE.toString().replace('<!-- browser-session -->',
  `<form class="logout" method="post" action="${WEB_ROOT}logout" data-session-action="${tr('Abmeldung läuft …', 'Signing out …')}">`
  + `<button type="submit">${tr('Abmelden', 'Sign out')}</button><p class="session-progress" role="status"></p></form>`));
function hashes(tag: 'script' | 'style') {
  const values = new Set<string>();
  const pattern = new RegExp(`<${tag}>(.*?)</${tag}>`, 'gs');
  for (const page of [LOGIN_PAGE, WEB_PAGE]) {
    for (const [, body] of page.replace(/\r\n?/g, '\n').matchAll(pattern)) {
      values.add("'sha256-" + createHash('sha256').update(body).digest('base64') + "'");
    }
  }
  return [...values].join(' ');
}
const headers = {
  'Content-Security-Policy': "default-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; "
    + "connect-src 'self'; img-src 'self'; frame-src https://www.openstreetmap.org/export/embed.html; "
    + `script-src ${hashes('script')}; style-src ${hashes('style')}`,
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

type Session = { username: string; hash: string; expires: number; count: number; windowEnd: number };
type LoginAttempt = { count: number; expires: number };

function loginSource(req: IncomingMessage, seed: Buffer) {
  const addresses = req.headersDistinct['x-packstation-client-ip'];
  if (addresses?.length !== 1 || addresses[0].includes('%')) return null;
  let ip = addresses[0];
  const version = isIP(ip);
  if (!version) return null;
  let prefix: string;
  if (version === 6) {
    ip = new URL('http://[' + ip + ']/').hostname.slice(1, -1);
    const [left, right] = ip.split('::');
    const words = left ? left.split(':') : [];
    if (right !== undefined) {
      const ending = right ? right.split(':') : [];
      words.push(...Array(8 - words.length - ending.length).fill('0'), ...ending);
    }
    const numbers = words.map(word => Number.parseInt(word, 16));
    if (numbers.slice(0, 5).every(n => n === 0) && numbers[5] === 65535) {
      ip = [numbers[6] >> 8, numbers[6] & 255, numbers[7] >> 8, numbers[7] & 255].join('.');
      prefix = ip.split('.').slice(0, 3).join('.');
    } else prefix = numbers.slice(0, 4).join(':');
  } else prefix = ip.split('.').slice(0, 3).join('.');
  // shortcut: the bounded table admits collisions, use a per-IP store if they disrupt logins.
  return { prefix, bucket: createHmac('sha256', seed).update(ip).digest().readUInt16BE() % 16384 };
}

function sessionToken(req: IncomingMessage) {
  const values = (req.headers.cookie ?? '').split(';').map(value => value.trim())
    .filter(value => value.startsWith(COOKIE + '='));
  const token = values.length === 1 ? values[0].slice(COOKIE.length + 1) : '';
  return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : '';
}

async function accountHashes(file: string, shared: string) {
  if (!file) return new Map(shared ? [['packstation', shared]] : []);
  const handle = await open(file, 'r');
  const bytes = Buffer.alloc(32769);
  let length = 0;
  try {
    while (length < bytes.length) {
      const { bytesRead } = await handle.read(bytes, length, bytes.length - length, length);
      if (!bytesRead) break;
      length += bytesRead;
    }
  } finally { await handle.close(); }
  if (length > 32768) throw new RangeError('Account file too large');
  const entries: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)));
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) throw new TypeError('Invalid account list');
  const accounts = Object.entries(entries);
  if (accounts.length > MAX_SESSIONS || accounts.some(([name, hash]) =>
    !/^[A-Za-z0-9_.-]{1,64}$/.test(name) || typeof hash !== 'string' || !BCRYPT_HASH.test(hash))) {
    throw new TypeError('Invalid account entry');
  }
  const hashes = accounts as [string, string][];
  if (new Set(hashes.map(([, hash]) => hash.slice(4, 6))).size > 1) {
    throw new TypeError('Named account hashes must use the same bcrypt cost');
  }
  return new Map(hashes);
}

function replyWeb(res: ServerResponse, status: number, body: Buffer | string, contentType?: string, extra?: OutgoingHttpHeaders) {
  reply(res, status, body, contentType, { ...headers, ...extra });
}
function loginPage(res: ServerResponse, status = 200, message = '', extra?: OutgoingHttpHeaders, role = 'alert') {
  const notice = message ? `<p role="${role}">${message}</p>` : '';
  replyWeb(res, status, LOGIN_PAGE.replace('<!-- login-message -->', () => notice), 'text/html', extra);
}
function redirected(res: ServerResponse, value?: string) {
  replyWeb(res, 303, '', 'text/html', {
    Location: WEB_ROOT,
    ...(value === undefined ? {} : { 'Set-Cookie': `${COOKIE}=${value}; ${COOKIE_SCOPE}` }),
  });
}
function attemptsRemaining(count: number) {
  const left = LOGIN_LIMIT - count;
  return left === 1 ? tr('Noch ein Anmeldeversuch übrig.', 'One sign-in attempt remaining.')
    : tr(`Noch ${left} Anmeldeversuche übrig.`, `${left} sign-in attempts remaining.`);
}
function loginBlocked(res: ServerResponse, seconds: number, status = 429) {
  const minute = String(Math.floor(seconds / 60)).padStart(2, '0');
  const second = String(seconds % 60).padStart(2, '0');
  const message = tr('Keine Anmeldeversuche mehr übrig. Warte noch ', 'No sign-in attempts remaining. Wait ')
    + `<span role="timer" aria-live="off" data-login-lock="${seconds}">${minute}:${second}</span>.`;
  loginPage(res, status, message, status === 429 ? { 'Retry-After': String(seconds) } : {}, 'status');
}

async function formFields(req: IncomingMessage) {
  const size = req.headers['content-length'] ?? '';
  if (!/^\d{1,4}$/.test(size) || Number(size) < 1 || Number(size) > 1024 ||
      req.headers['transfer-encoding'] !== undefined ||
      req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/x-www-form-urlencoded') return null;
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    length += chunk.length;
    if (length > 1024) return null;
    chunks.push(chunk);
  }
  if (length !== Number(size)) return null;
  const fields = new URLSearchParams(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  return fields.size <= 2 && fields.getAll('username').length <= 1 && fields.getAll('password').length <= 1 ? fields : null;
}

type WebOptions = { origin: string; sharedHash: string; accountsFile?: string };
export function createWebServer({ origin, sharedHash, accountsFile = '' }: WebOptions) {
  const sessions = new Map<string, Session>();
  const loginAttempts = new Map<number, LoginAttempt>();
  const inFlight = new Map<number, string>();
  const key = randomBytes(32);
  let loginBudget = LOGIN_BURST, loginBudgetUpdated = performance.now();
  let active = 0, providers = 0, serviceCount = 0, serviceWindow = 0;
  const accounts = () => accountHashes(accountsFile, sharedHash);
  const unavailable = () => tr('Der Browser-Login ist nicht verfügbar.', 'Browser sign-in is unavailable.');
  const invalidSession = () => errorBody(tr('Bitte melde dich erneut an.', 'Please sign in again.'));
  const server = createServer({ headersTimeout: 5000, requestTimeout: 5000, connectionsCheckingInterval: 1000, maxHeaderSize: 8192 }, (req, res) => {
    if (active >= 16) return replyWeb(res, 503, '{}', undefined, { Connection: 'close' });
    active++;
    void handle(req, res).catch(error => {
      console.warn('Browser request failed', error instanceof Error ? error.name : 'Error');
      if (!res.headersSent) replyWeb(res, 500, '{}'); else res.destroy();
    }).finally(() => { active--; });
  });
  server.maxConnections = 32;
  server.setTimeout(5000, socket => socket.destroy());
  async function handle(req: IncomingMessage, res: ServerResponse) {
    let path: string;
    try { path = requestUrl(req).pathname; } catch { return replyWeb(res, 400, '{}'); }
    const token = sessionToken(req);
    if (req.method === 'POST') {
      return post(req, res, path, token);
    }
    if (req.method !== 'GET') return replyWeb(res, 405, '{}', undefined, { Allow: 'GET, POST' });
    const hero = HERO_IMAGES.get(path);
    if (hero) return replyWeb(res, 200, hero, 'image/webp');
    if (path === '/healthz' && ['127.0.0.1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')) {
      let ready = false;
      try { ready = Boolean(secret('DHL_API_KEY') && ((await accounts()).size || accountsFile)); } catch {}
      return replyWeb(res, ready ? 200 : 503, '{}');
    }
    if (path === '/login') return redirected(res);
    const session = sessions.get(token);
    let signedIn = false;
    if (session && session.expires > performance.now()) {
      try {
        const list = await accounts();
        signedIn = sessions.get(token) === session && session.expires > performance.now() && list.get(session.username) === session.hash;
      } catch { return replyWeb(res, 503, errorBody(unavailable())); }
    }
    if (session && !signedIn) sessions.delete(token);
    const now = performance.now();
    if (path === '/') {
      if (session && signedIn) {
        const page = accountsFile
          ? WEB_PAGE.replace('<main>', '<main data-favorites-scope="' + createHash('sha256').update(session.username).digest('hex') + '">')
          : WEB_PAGE;
        return replyWeb(res, 200, page, 'text/html');
      }
      const source = loginSource(req, key);
      const attempt = source ? loginAttempts.get(source.bucket) : undefined;
      if (!attempt || attempt.expires <= now) return loginPage(res);
      if (attempt.count >= LOGIN_LIMIT) return loginBlocked(res, Math.ceil((attempt.expires - now) / 1000), 200);
      return loginPage(res, 200, attemptsRemaining(attempt.count), {}, 'status');
    }
    if (!session || !signedIn) return replyWeb(res, 401, invalidSession());
    for (const [k, value] of Object.entries(headers)) res.setHeader(k, value);
    if (!PROVIDER_PATHS.has(path)) return routes(req, res);
    if (providers >= 8) return replyWeb(res, 503, errorBody(tr('Die Suche ist gerade ausgelastet.', 'Search is busy right now.')), undefined, { 'Retry-After': '1' });
    if (session.windowEnd <= now) {
      session.windowEnd = now + REQUEST_WINDOW;
      session.count = 0;
    }
    if (serviceWindow <= now) {
      serviceWindow = now + REQUEST_WINDOW;
      serviceCount = 0;
    }
    const retry = session.count >= 60 ? session.windowEnd : serviceCount >= 120 ? serviceWindow : 0;
    if (retry) return replyWeb(res, 429, errorBody(tr('Zu viele Suchanfragen. Versuch es später erneut.', 'Too many searches. Try again later.')),
      undefined, { 'Retry-After': String(Math.ceil((retry - now) / 1000)) });
    session.count++;
    serviceCount++;
    providers++;
    // The provider deadline governs an authenticated search; the short request timeout is for inbound data.
    req.socket.setTimeout(0);
    try { return await PROVIDER_DEADLINE.run(now + PROVIDER_BUDGET_SECONDS * 1000, () => routes(req, res)); }
    finally { providers--; if (!req.socket.destroyed) req.socket.setTimeout(5000); }
  }
  async function post(req: IncomingMessage, res: ServerResponse, path: string, token: string) {
    if (req.url !== path || (path !== '/login' && path !== '/logout')) return replyWeb(res, 404, '{}');
    if (req.headersDistinct.origin?.length !== 1 || req.headers.origin !== origin) {
      return path === '/login'
        ? loginPage(res, 403, tr('Öffne die Anmeldeseite erneut und versuch es noch einmal.', 'Open the sign-in page again and try again.'))
        : replyWeb(res, 403, '{}');
    }
    if (path === '/logout') {
      if (sessions.delete(token)) console.info('packstation_auth event=logout');
      return redirected(res, '; Max-Age=0');
    }
    const source = loginSource(req, key);
    if (!source) return replyWeb(res, 403, '{}');
    let fields: URLSearchParams | null;
    try { fields = await formFields(req); } catch { return replyWeb(res, 400, '{}'); }
    if (!fields) return replyWeb(res, 400, '{}');
    const username = fields.get('username') ?? '';
    const password = fields.get('password') ?? '';
    const now = performance.now();
    const previous = loginAttempts.get(source.bucket);
    const attempt = previous && previous.expires > now ? previous : { count: 0, expires: now + LOGIN_WINDOW };
    if (attempt.count >= LOGIN_LIMIT) return loginBlocked(res, Math.ceil((attempt.expires - now) / 1000));
    if (inFlight.size >= 2 || inFlight.has(source.bucket) || [...inFlight.values()].includes(source.prefix)) {
      return loginPage(res, 429, tr('Bitte versuche es gleich erneut.', 'Try again in a moment.'), { 'Retry-After': '1' });
    }
    loginBudget = Math.min(LOGIN_BURST, loginBudget + (now - loginBudgetUpdated) / LOGIN_REFILL_MS);
    loginBudgetUpdated = now;
    if (loginBudget < 1) {
      return loginPage(res, 429, tr('Die Anmeldung ist gerade ausgelastet. Versuch es gleich erneut.', 'Sign-in is busy. Try again shortly.'),
        { 'Retry-After': String(Math.ceil((1 - loginBudget) * LOGIN_REFILL_MS / 1000)) });
    }
    loginBudget--;
    inFlight.set(source.bucket, source.prefix);
    try {
      let list = await accounts();
      if (!list.size) return loginPage(res, 503, tr('Der Browser-Login ist noch nicht eingerichtet.', 'Browser sign-in has not been configured.'));
      const hash = list.get(username);
      const candidate = hash ?? list.values().next().value!;
      const valid = password && Buffer.byteLength(password) <= 72 &&
        await bcrypt.compare(password, candidate.replace(/^\$2y\$/, '$$2b$'));
      if (!valid || hash === undefined) {
        attempt.count++;
        if (attempt.count === LOGIN_LIMIT) attempt.expires = performance.now() + LOGIN_WINDOW;
        loginAttempts.set(source.bucket, attempt);
        console.info('packstation_auth event=login_failed');
        if (attempt.count === LOGIN_LIMIT) {
          console.warn('packstation_auth event=login_locked');
          return loginBlocked(res, LOGIN_WINDOW / 1000);
        }
        return loginPage(res, 401, tr(`Benutzername oder Passwort ist falsch. ${attemptsRemaining(attempt.count)}`,
          `The username or password is incorrect. ${attemptsRemaining(attempt.count)}`));
      }
      loginAttempts.delete(source.bucket);
      if (accountsFile) {
        list = await accounts();
        if (list.get(username) !== hash) return loginPage(res, 401, tr('Anmeldung fehlgeschlagen. Versuch es erneut.', 'Sign-in failed. Try again.'));
      }
      sessions.delete(token);
      const issued = performance.now();
      const ownSessions: string[] = [];
      for (const [id, session] of sessions) {
        if (session.expires <= issued || list.get(session.username) !== session.hash) sessions.delete(id);
        else if (accountsFile && session.username === username) ownSessions.push(id);
      }
      if (ownSessions.length >= MAX_SESSIONS_PER_ACCOUNT) sessions.delete(ownSessions[0]);
      if (sessions.size >= MAX_SESSIONS) return loginPage(res, 503, tr('Alle Browser-Sitzungsplätze sind belegt. Versuche es später erneut.', 'All browser sessions are in use. Try again later.'));
      const id = randomBytes(32).toString('base64url');
      sessions.set(id, { username, hash, expires: issued + SESSION_SECONDS * 1000, windowEnd: 0, count: 0 });
      console.info('packstation_auth event=login_succeeded');
      redirected(res, `${id}; Max-Age=${SESSION_SECONDS}`);
    } catch { return loginPage(res, 503, unavailable()); }
    finally { inFlight.delete(source.bucket); }
  }
  return server;
}

if (isMain(import.meta.url)) {
  const accountsFile = process.env.PACKSTATION_WEB_ACCOUNTS_FILE ?? '';
  const sharedHash = accountsFile ? '' : secret('PACKSTATION_WEB_PASSWORD_HASH');
  if (accountsFile) await accountHashes(accountsFile, '');
  else if (!BCRYPT_HASH.test(sharedHash)) throw new Error('Browser sign-in requires a bcrypt password hash with cost 10 through 14.');
  createWebServer({ origin: 'https://' + (process.env.PACKSTATION_PUBLIC_IP ?? ''), sharedHash, accountsFile })
    .listen(Number(process.env.PORT ?? 8090), process.env.PACKSTATION_BIND_HOST ?? '127.0.0.1');
}
