import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, writeFile, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import bcrypt from 'bcrypt';
import { createWebServer } from '../dist/web.js';

const origin = 'https://203.0.113.10';
const password = 'local-test-password';
const hash = await bcrypt.hash(password, 10);

async function fixture(options, action) {
  const server = createWebServer({ origin, sharedHash: hash, ...options });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try { await action('http://127.0.0.1:' + server.address().port); }
  finally { await new Promise(resolve => server.close(resolve)); }
}
function login(base, username = 'packstation', pass = password, source = '192.0.2.10', requestOrigin = origin) {
  return fetch(base + '/login', {
    method: 'POST', redirect: 'manual',
    headers: { Origin: requestOrigin, 'X-Packstation-Client-IP': source },
    body: new URLSearchParams({ username, password: pass }),
  });
}
function assertCSP(page, html) {
  const csp = page.headers.get('content-security-policy');
  assert.match(csp, /default-src 'none'/);
  for (const [, tag, value] of html.matchAll(/<(script|style)>([\s\S]*?)<\/\1>/g)) {
    const digest = createHash('sha256').update(value.replace(/\r\n?/g, '\n')).digest('base64');
    const policy = csp.split(';').map(value => value.trim()).find(value => value.startsWith(tag + '-src'));
    assert.ok(policy.split(' ').includes("'sha256-" + digest + "'"));
  }
}

test('browser gate, Caddy bcrypt compatibility, login, CSP and logout', async () => {
  await fixture({ sharedHash: hash.replace('$2b$', '$2y$') }, async base => {
    const loginPage = await fetch(base + '/');
    const page = await loginPage.text();
    assert.match(page, /Packstation anmelden/);
    assert.match(page, /action="\/packstation\/login"/);
    assertCSP(loginPage, page);
    for (const asset of ['packstation-hero-light.webp', 'packstation-hero.webp']) {
      assert.ok(page.includes('./' + asset));
      const image = await fetch(base + '/' + asset);
      assert.equal(image.status, 200);
      assert.equal(image.headers.get('content-type'), 'image/webp');
      assert.equal(Buffer.from(await image.arrayBuffer()).toString('ascii', 8, 12), 'WEBP');
    }
    assert.equal((await fetch(base + '/api/orte?prefix=Be')).status, 401);
    assert.equal((await login(base, 'packstation', password, '192.0.2.10', 'https://wrong.invalid')).status, 403);
    const signedIn = await login(base);
    assert.equal(signedIn.status, 303);
    assert.equal(signedIn.headers.get('location'), '/packstation/');
    const cookie = signedIn.headers.get('set-cookie');
    assert.match(cookie, /^__Secure-packstation_session=[A-Za-z0-9_-]{43}; Max-Age=43200; Path=\/packstation\/; Secure; HttpOnly; SameSite=Strict$/);
    const headers = { Cookie: cookie.split(';')[0] };
    const authenticated = await fetch(base + '/', { headers });
    const main = await authenticated.text();
    assert.match(main, /Packstation prüfen/);
    assert.match(main, /action="\/packstation\/logout"/);
    assert.doesNotMatch(main, /data-favorites-scope/);
    assertCSP(authenticated, main);
    const logout = await fetch(base + '/logout', { method: 'POST', redirect: 'manual', headers: { ...headers, Origin: origin } });
    assert.equal(logout.status, 303);
    assert.equal(logout.headers.get('location'), '/packstation/');
    assert.match(logout.headers.get('set-cookie'), /Max-Age=0; Path=\/packstation\/; Secure; HttpOnly; SameSite=Strict$/);
    assert.equal((await fetch(base + '/api/orte?prefix=Be', { headers })).status, 401);
  });
});

test('named-account revocation does not invalidate other sessions', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'packstation-accounts-'));
  const accountsFile = join(dir, 'accounts.json');
  try {
    await writeFile(accountsFile, JSON.stringify({ alice: hash, bob: hash }));
    await fixture({ accountsFile }, async base => {
      const sessionFor = async (name, source) => {
        const response = await login(base, name, password, source);
        assert.equal(response.status, 303);
        return { Cookie: response.headers.get('set-cookie').split(';')[0] };
      };
      const alice = await sessionFor('alice', '192.0.2.11');
      const bob = await sessionFor('bob', '192.0.2.12');
      const readScope = async headers => (await (await fetch(base + '/', { headers })).text())
        .match(/data-favorites-scope="([a-f0-9]{64})"/)?.[1];
      const aliceScope = await readScope(alice);
      const bobScope = await readScope(bob);
      assert.ok(aliceScope && bobScope);
      assert.notEqual(aliceScope, bobScope);
      await writeFile(accountsFile + '.new', JSON.stringify({ bob: hash }));
      await rename(accountsFile + '.new', accountsFile);
      assert.equal((await fetch(base + '/api/orte?prefix=Be', { headers: alice })).status, 401);
      const response = await fetch(base + '/', { headers: bob });
      assert.match(await response.text(), /Abmelden/);
      await writeFile(accountsFile, 'invalid');
      assert.equal((await fetch(base + '/', { headers: bob })).status, 503);
      assert.equal((await fetch(base + '/api/orte?prefix=Be', { headers: alice })).status, 401);
      const malformed = await fetch(base + '/login', {
        method: 'POST',
        headers: { Origin: origin, 'X-Packstation-Client-IP': '192.0.2.12', 'Content-Type': 'text/plain' },
        body: 'invalid',
      });
      assert.equal(malformed.status, 400);
    });
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('named accounts reject mixed bcrypt costs', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'packstation-accounts-'));
  const accountsFile = join(dir, 'accounts.json');
  try {
    await writeFile(accountsFile, JSON.stringify({ alice: hash, bob: await bcrypt.hash(password, 11) }));
    await fixture({ accountsFile }, async base => {
      assert.equal((await login(base, 'alice')).status, 503);
    });
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('named accounts replace their own oldest session at the session limit', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'packstation-accounts-'));
  const accountsFile = join(dir, 'accounts.json');
  try {
    await writeFile(accountsFile, JSON.stringify({ alice: hash, bob: hash }));
    await fixture({ accountsFile }, async base => {
      const sessionFor = async name => {
        const response = await login(base, name);
        assert.equal(response.status, 303);
        return { Cookie: response.headers.get('set-cookie').split(';')[0] };
      };
      const bob = await sessionFor('bob');
      const alice = [];
      for (let i = 0; i < 9; i++) alice.push(await sessionFor('alice'));
      assert.equal((await fetch(base + '/api/orte?prefix=Be', { headers: alice[0] })).status, 401);
      for (const headers of [alice[1], alice[8], bob]) {
        const response = await fetch(base + '/', { headers });
        assert.match(await response.text(), /Abmelden/);
      }
    });
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('shared sign-in compares a password for an unrecognized account', async t => {
  const compare = t.mock.method(bcrypt, 'compare');
  await fixture({}, async base => {
    const response = await login(base, 'unknown');
    assert.equal(response.status, 401);
    assert.equal(response.headers.get('set-cookie'), null);
    assert.deepEqual(compare.mock.calls.map(call => call.arguments), [[password, hash]]);
  });
});

test('three bad passwords trigger an IP-specific cooldown', async () => {
  await fixture({}, async base => {
    for (const status of [401, 401, 429]) assert.equal((await login(base, 'packstation', 'incorrect')).status, status);
    const blocked = await login(base);
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('retry-after')) > 0);
    assert.equal((await login(base, 'packstation', password, '198.51.100.10')).status, 303);
  });
});

test('the browser login budget is shared and refills independently of client IP', async t => {
  let time = 0;
  t.mock.method(performance, 'now', () => time);
  const compare = t.mock.method(bcrypt, 'compare', async () => true);
  await fixture({}, async base => {
    for (let i = 0; i < 20; i++) {
      assert.equal((await login(base, 'packstation', password, '192.0.2.10')).status, 303);
    }
    const queued = await login(base, 'packstation', password, '198.51.100.10');
    assert.equal(queued.status, 429);
    assert.equal(queued.headers.get('retry-after'), '3');
    assert.equal(compare.mock.callCount(), 20);
    time = 3000;
    assert.equal((await login(base, 'packstation', password, '198.51.100.10')).status, 303);
  });
});
