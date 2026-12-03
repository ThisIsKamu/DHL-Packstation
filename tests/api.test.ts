import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { PROVIDER_DEADLINE, normalizeCity, renderPage, routes } from '../dist/app.js';
import { createSiriServer } from '../dist/production.js';

const realFetch = globalThis.fetch;
const token = 'a'.repeat(43);
const station = (number, code, name, street = 'Beispielstraße Nr. 1') => ({
  location: { type: 'locker', keywordId: number },
  place: { address: { postalCode: code, addressLocality: name, streetAddress: street } },
});
async function withServer(server, run) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try { await run('http://127.0.0.1:' + server.address().port); }
  finally { await new Promise(resolve => server.close(resolve)); }
}

test('German city validation and English page copy', () => {
  assert.equal(normalizeCity('Gru\u0308nheim'), 'Grünheim');
  assert.equal(normalizeCity('x?'), null);
  assert.match(renderPage('<html lang="de"><p data-en="English">Deutsch</p>', 'en'), /lang="en"><p>English<\/p>/);
});

test('Siri authorization, public contract, station labels, deduplication and overview', async t => {
  const calls = [];
  const info = t.mock.method(console, 'info', () => {});
  delete process.env.SHORTCUT_TOKEN_FILE;
  process.env.SHORTCUT_TOKEN = token;
  process.env.DHL_API_KEY = 'fixture';
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const target = new URL(url);
    calls.push(target);
    assert.equal(init.redirect, 'manual');
    if (target.host === 'openplzapi.org') {
      assert.equal(init.headers['DHL-API-Key'], undefined);
      return Response.json([{ name: 'Berlin', postalCode: '10115' }, { name: 'Berlin', postalCode: '10117' }]);
    }
    if (target.host === 'api.dhl.com') {
      assert.equal(init.headers['DHL-API-Key'], 'fixture');
      const german = station('100', '10115', 'Berlin');
      german.place.address.countryCode = 'DE';
      const foreign = station('101', '10115', 'Berlin');
      foreign.place.address.countryCode = 'AT';
      const unknown = station('102', '10115', 'Berlin');
      unknown.place.address.countryCode = null;
      return Response.json([german, station('100', '10117', 'Berlin'), station('100', '10115', 'Berlin'),
        station('101', '14467', 'Potsdam'), foreign, unknown]);
    }
    assert.equal(init.headers['DHL-API-Key'], undefined);
    const id = target.pathname.split('/').pop();
    return Response.json({ primaryKeyPF: id, locationType: 'PACKSTATION', liveStatus: {
      freeCompartmentsS: 0, freeCompartmentsXl: 2, freeCompartmentsL: -1,
      sourceTimestamp: '2026-11-20T10:52:00Z',
    } });
  });
  const auth = { headers: { Authorization: 'Bearer ' + token } };
  const server = createSiriServer();
  assert.equal(server.maxConnections, 32);
  await withServer(server, async base => {
    assert.equal((await realFetch(base + '/')).status, 404);
    assert.equal((await realFetch(base + '/api/packstation', { method: 'POST' })).status, 405);
    const unauth = await realFetch(base + '/api/packstation?ansicht=orte&ort=Berlin');
    assert.equal(unauth.status, 401);
    assert.equal(unauth.headers.get('www-authenticate'), 'Bearer');
    assert.equal((await realFetch(base + '/api/packstation', { headers: { Authorization: 'Bearer invalid' } })).status, 401);
    assert.equal((await realFetch(base + '/api/packstation?ansicht=orte&ort=Berlin&ort=Bonn', auth)).status, 400);
    assert.equal(calls.length, 0);
    const result = await (await realFetch(base + '/api/packstation?ansicht=orte&ort=Berlin', auth)).json();
    assert.deepEqual(result, {
      optionen: ['Beispielstraße Nr. 1 · Packstation 100 · 10115', 'Beispielstraße Nr. 1 · Packstation 100 · 10117'],
      stationscodes: { 'Beispielstraße Nr․ 1 · Packstation 100 · 10115': '10115-100', 'Beispielstraße Nr․ 1 · Packstation 100 · 10117': '10117-100' },
    });
    const row = await (await realFetch(base + '/api/packstation?ansicht=zeile&station=10115-100', auth)).json();
    assert.match(row.ansage, /^Packstation 100: S: 0 M: keine Angabe L: keine Angabe XL: 2 · Stand: 20\.11\.2026, 11:52 Uhr$/);
    const overview = await (await realFetch(base + '/api/packstation?ansicht=uebersicht&station=10115-100,10117-100,10115-100', auth)).json();
    assert.equal(overview.ansage.split('\n').length, 3);
    assert.equal(calls.length, 5);
  });
  const messages = info.mock.calls.map(call => call.arguments[0]);
  assert.deepEqual(messages.map(message => message.match(/^Siri API HTTP (\d{3}) in \d+ ms$/)?.[1]),
    ['404', '405', '401', '400', '200', '200', '200']);
});

test('Siri reports only valid timestamps representable in Berlin time', async t => {
  delete process.env.SHORTCUT_TOKEN_FILE;
  process.env.SHORTCUT_TOKEN = token;
  let timestamp;
  t.mock.method(globalThis, 'fetch', async url => Response.json({
    primaryKeyPF: new URL(url).pathname.split('/').pop(), locationType: 'PACKSTATION',
    liveStatus: { freeCompartmentsS: 0, sourceTimestamp: timestamp },
  }));
  const auth = { headers: { Authorization: 'Bearer ' + token } };
  await withServer(createSiriServer(), async base => {
    for (const [value, expected] of [
      ['2026-07-14T22:05:45Z', '15.07.2026, 00:05 Uhr'],
      ['2026-07-14T22:05:45+03:00', '14.07.2026, 21:05 Uhr'],
      ['2026-07-14T22:05:45', 'keine Angabe'],
      ['2026-02-30T12:00:00Z', 'keine Angabe'],
      ['2026-07-14T24:00:00Z', 'keine Angabe'],
      ['0000-01-01T00:00:00Z', 'keine Angabe'],
      ['9999-12-31T23:59:59Z', 'keine Angabe'],
    ]) {
      timestamp = value;
      const { ansage } = await (await realFetch(base + '/api/packstation?ansicht=zeile&station=10115-100', auth)).json();
      assert.ok(ansage.endsWith(' · Stand: ' + expected), ansage);
    }
  });
});

test('Siri token changes take effect when the server is recreated', async () => {
  const previous = process.env.SHORTCUT_TOKEN;
  const next = 'b'.repeat(43);
  const probe = (base, value) => realFetch(base + '/api/packstation', {
    headers: { Authorization: 'Bearer ' + value },
  });
  try {
    process.env.SHORTCUT_TOKEN = token;
    await withServer(createSiriServer(), async base => {
      process.env.SHORTCUT_TOKEN = next;
      assert.equal((await probe(base, token)).status, 400);
      assert.equal((await probe(base, next)).status, 401);
    });
    await withServer(createSiriServer(), async base => {
      assert.equal((await probe(base, next)).status, 400);
      assert.equal((await probe(base, token)).status, 401);
    });
  } finally {
    if (previous === undefined) delete process.env.SHORTCUT_TOKEN;
    else process.env.SHORTCUT_TOKEN = previous;
  }
});

test('browser API accepts leading-zero PLZ, validates detail URLs, merges live and weekly results', async t => {
  delete process.env.DHL_API_KEY_FILE;
  process.env.DHL_API_KEY = 'fixture';
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const target = new URL(url);
    calls.push(target);
    if (target.host === 'openplzapi.org') return Response.json([
      { postalCode: '01067', municipality: { name: 'Dresden', key: '14612000' } }, { postalCode: '01068', name: 'Firma' },
    ]);
    if (target.pathname.endsWith('/find-by-keyword-id')) {
      const row = station('112', '01067', 'Dresden');
      row.place.geo = { latitude: 51, longitude: 13 };
      row.url = 'https://not-called.invalid/locations/1-2';
      row.location.ids = [{ provider: 'parcel', locationId: '4-5' }];
      return Response.json({ locations: [row] });
    }
    if (target.host === 'api.dhl.com') {
      assert.match(target.pathname, /\/locations\/4-5$/);
      assert.equal(init.headers['DHL-API-Key'], 'fixture');
      return Response.json({ averageCapacityDayOfWeek: [{ dayOfWeek: 'Monday', capacity: 'high' }] });
    }
    const id = target.pathname.split('/').pop();
    return Response.json({ primaryKeyPF: id, locationType: 'PACKSTATION', liveStatus: { freeCompartmentsS: 4 } });
  });
  const server = createServer((req, res) => void PROVIDER_DEADLINE.run(performance.now() + 15000, () => routes(req, res)));
  await withServer(server, async base => {
    assert.equal((await realFetch(base + '/api/packstation?plz=1&nummer=1')).status, 400);
    assert.equal(calls.length, 0);
    assert.deepEqual(await (await realFetch(base + '/api/plz?prefix=0')).json(), [['01067', 'Dresden']]);
    const result = await (await realFetch(base + '/api/packstation?plz=01067&nummer=112')).json();
    assert.deepEqual(result.coordinates, { latitude: 51, longitude: 13 });
    assert.equal(result.weekly[0].capacity, 'high');
    assert.deepEqual(result.live, { counts: { S: 4 }, timestamp: null });
    assert.equal(calls.at(-1).pathname.split('/').pop(), '1-1067112');
  });
});

test('Siri congestion preserves the response schema and quota resets', async t => {
  delete process.env.SHORTCUT_TOKEN_FILE;
  process.env.SHORTCUT_TOKEN = token;
  let time = 0;
  t.mock.method(performance, 'now', () => time);
  let release;
  let announce;
  const started = new Promise(resolve => { announce = resolve; });
  const blocked = new Promise(resolve => { release = resolve; });
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    if (++calls === 1) { announce(); await blocked; }
    return new Response(null, { status: 204 });
  });
  const auth = { headers: { Authorization: 'Bearer ' + token } };
  await withServer(createSiriServer(), async base => {
    const rowUrl = base + '/api/packstation?ansicht=zeile&station=10115-100';
    const pending = realFetch(rowUrl, auth);
    try {
      await started;
      const city = await (await realFetch(base + '/api/packstation?ansicht=orte&ort=Berlin', auth)).json();
      assert.deepEqual(city.optionen, []);
      assert.deepEqual(city.stationscodes, {});
      assert.match(city.ansage, /ausgelastet/);
    } finally { release(); }
    assert.match((await (await pending).json()).ansage, /keine freien Fachzahlen/);
    for (let i = 1; i < 30; i++) await (await realFetch(rowUrl, auth)).text();
    assert.match((await (await realFetch(rowUrl, auth)).json()).ansage, /ausgelastet/);
    assert.equal(calls, 30);
    time = 60001;
    assert.match((await (await realFetch(rowUrl, auth)).json()).ansage, /keine freien Fachzahlen/);
    assert.equal(calls, 31);
  });
});

test('browser lookup handles missing secrets, large bodies and partial DHL failures', async t => {
  delete process.env.DHL_API_KEY_FILE;
  delete process.env.DHL_API_KEY;
  const calls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    const target = new URL(url);
    calls.push(target);
    if (target.host === 'openplzapi.org') return new Response(' '.repeat(1_048_577));
    if (target.pathname.endsWith('/find-by-keyword-id')) {
      const row = station('112', '01067', 'Dresden');
      row.availableCapacity = { S: 3 };
      row.url = '/locations/1-2';
      return Response.json([row]);
    }
    return new Response(null, { status: 503 });
  });
  await withServer(createServer((req, res) => void routes(req, res)), async base => {
    const lookup = base + '/api/packstation?plz=01067&nummer=112';
    assert.equal((await realFetch(lookup)).status, 503);
    assert.equal(calls.length, 0);
    assert.equal((await realFetch(base + '/api/plz?prefix=17')).status, 502);
    process.env.DHL_API_KEY = 'fixture';
    const result = await (await realFetch(lookup)).json();
    assert.deepEqual(result.capacity, { S: 3 });
    assert.equal(result.live, null);
    assert.equal(result.liveError, true);
    assert.equal(calls.length, 4);
  });
});

test('browser lookup distinguishes DHL transport errors from invalid provider data', async t => {
  delete process.env.DHL_API_KEY_FILE;
  process.env.DHL_API_KEY = 'fixture';
  let fault = 'connect';
  t.mock.method(globalThis, 'fetch', async () => {
    if (fault === 'connect') throw new TypeError('fetch failed');
    if (fault === 'body') return new Response(new ReadableStream({
      start(controller) { controller.error(new TypeError('connection closed')); },
    }));
    return Response.json({ unexpected: 'shape' });
  });
  await withServer(createServer((req, res) => void routes(req, res)), async base => {
    const lookup = base + '/api/packstation?plz=01067&nummer=112';
    for (const [kind, message] of [
      ['connect', 'Verbindung zu DHL fehlgeschlagen.'],
      ['body', 'Verbindung zu DHL fehlgeschlagen.'],
      ['format', 'Die DHL-Antwort hat ein unerwartetes Format.'],
    ]) {
      fault = kind;
      const response = await realFetch(lookup);
      assert.equal(response.status, 502);
      assert.deepEqual(await response.json(), { error: message });
    }
  });
});
