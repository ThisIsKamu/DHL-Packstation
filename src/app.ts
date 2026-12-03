import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse, type OutgoingHttpHeaders } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Live, Station } from './contracts.js';
export type { Live } from './contracts.js';

const DHL = 'https://api.dhl.com/location-finder/v1';
const POSTFINDER = 'https://www.dhl.de/int-postfinder/webservice/rest/v1/locationByPrimaryKeyPF/';
export const COMPARTMENTS = { S: 'S', M: 'M', L: 'L', XL: 'Xl' } as const;
const APP_LANGUAGE = process.env.APP_LANGUAGE ?? 'de';
if (APP_LANGUAGE !== 'de' && APP_LANGUAGE !== 'en') throw new Error('APP_LANGUAGE must be de or en.');

export function tr(german: string, english: string) {
  return APP_LANGUAGE === 'en' ? english : german;
}

export function renderPage(template: string, language = APP_LANGUAGE) {
  const english = language === 'en';
  const page = template.replace(/(<([a-z][a-z0-9]*)(?: [^<>\n]*?)?) data-en="([^"]*)"\s*>([^<]*)<\/\2>/g,
    (_, tag, name, translation, original) => `${tag}>${english ? translation : original}</${name}>`)
    .replace(/ (aria-label|placeholder|data-session-action)="([^"]*)" data-en-\1="([^"]*)"/g,
      (_, name, original, translation) => ` ${name}="${english ? translation : original}"`);
  return english ? page.replace('<html lang="de">', '<html lang="en">') : page;
}

const asset = (name: string) => new URL(`../src/${name}`, import.meta.url);

export function readAsset(name: string) { return readFileSync(asset(name), 'utf8'); }

export function withBrowserScripts(template: string) {
  return template.replace(/<!-- script:([a-z-]+) -->/g,
    (_, name) => '<script>' + readFileSync(new URL(`${name}.js`, import.meta.url), 'utf8')
      .replace(/<\/script/gi, '<\\/script') + '</script>');
}

function page() {
  return renderPage(withBrowserScripts(readAsset('index.html')));
}
export const PAGE = Buffer.from(page());
export const HERO_IMAGES = new Map(
  ['packstation-hero.webp', 'packstation-hero-light.webp'].map(name => ['/' + name, readFileSync(asset(name))]),
);
const MAX_UPSTREAM_BYTES = 1_048_576;
export const MAX_CITY_STATIONS = 15;
export const PROVIDER_BUDGET_SECONDS = 15;
export const PROVIDER_DEADLINE = new AsyncLocalStorage<number>();

export function secret(name: string) {
  const file = process.env[name + '_FILE'];
  return file ? readFileSync(file, 'utf8').trim() : process.env[name] ?? '';
}
export function errorBody(message: string) { return JSON.stringify({ error: message }); }
export function reply(res: ServerResponse, status: number, body: Buffer | string, type = 'application/json', headers: OutgoingHttpHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': type === 'application/json' || type === 'text/html' ? type + '; charset=utf-8' : type,
    'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', ...headers,
  });
  res.end(body);
}
export function isMain(url: string) { return Boolean(process.argv[1] && resolve(process.argv[1]) === fileURLToPath(url)); }
export function requestUrl(req: IncomingMessage) {
  const target = req.url ?? '';
  if (!target.startsWith('/') || target.startsWith('//') || target.includes('\\')) throw new TypeError('Invalid request target');
  return new URL('http://localhost' + target);
}

export class ProviderError extends Error {
  constructor(public readonly status: number) { super(`Provider HTTP ${status}`); }
}
class ProviderConnectionError extends Error {
  constructor(cause: unknown) {
    super('Provider connection failed', { cause });
    this.name = 'ProviderConnectionError';
  }
}
function connectionFailed(cause: unknown): never {
  throw new ProviderConnectionError(cause);
}
async function provider(url: string, timeout: number, key?: string): Promise<unknown> {
  const deadline = PROVIDER_DEADLINE.getStore() ?? Infinity;
  const remaining = Math.min(timeout, deadline - performance.now());
  if (remaining <= 0) throw new DOMException('Provider budget exhausted', 'TimeoutError');
  const response = await fetch(url, {
    redirect: 'manual', signal: AbortSignal.timeout(Math.ceil(remaining)),
    headers: key ? { Accept: 'application/json', 'DHL-API-Key': key } : { Accept: 'application/json' },
  }).catch(connectionFailed);
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new ProviderError(response.status);
  }
  if (!response.body) return null;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read().catch(connectionFailed);
      if (done) break;
      size += value.byteLength;
      if (size > MAX_UPSTREAM_BYTES) throw new RangeError('Provider response too large');
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

function obj(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function str(value: unknown) { return typeof value === 'string' ? value : ''; }
function fold(value: string) { return value.normalize('NFC').trim().toLowerCase().replaceAll('ß', 'ss').replaceAll('ς', 'σ'); }
export function normalizeCity(value: string) {
  const city = value.normalize('NFC').trim();
  return [...city].length <= 64 && /^\p{L}[\p{L} .’'()-]+$/u.test(city) ? city : null;
}
function cityPrefix(city: string) {
  return '^' + [...city].map(c => {
    const lower = c.toLowerCase(), upper = c.toUpperCase();
    if ('ßẞ'.includes(c)) return '[ßẞ]';
    if (lower.length === 1 && upper.length === 1 && lower !== upper) return `[${lower}${upper}]`;
    return '.()'.includes(c) ? `[${c}]` : c;
  }).join('');
}
async function localities(params: Record<string, string>) {
  const query = new URLSearchParams({ ...params, pageSize: '50' });
  const result = await provider(`https://openplzapi.org/de/Localities?${query}`, 8000);
  if (!Array.isArray(result)) throw new TypeError('Invalid OpenPLZ result');
  return result.map(obj);
}

function cached<T>(lookup: (key: string) => Promise<T>) {
  const values = new Map<string, T>();
  return async (key: string) => {
    if (values.has(key)) {
      const value = values.get(key)!;
      values.delete(key);
      values.set(key, value);
      return value;
    }
    const value = await lookup(key);
    values.set(key, value);
    if (values.size > 128) values.delete(values.keys().next().value!);
    return value;
  };
}
const postalChoices = cached(async (prefix: string) => {
  const pattern = `^${prefix}[0-9]{${5 - prefix.length}}$`;
  const choices = new Map<string, [string, string]>();
  for (const entry of await localities({ postalCode: pattern })) {
    const code = str(entry.postalCode);
    const municipality = obj(entry.municipality);
    const name = str(municipality.name);
    if (new RegExp(pattern).test(code) && municipality.key && name) choices.set(JSON.stringify([code, name]), [code, name]);
  }
  return [...choices.values()].sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1])).slice(0, 12);
});
const cityChoices = cached(async (prefix: string) => {
  const choices = new Map<string, string>();
  for (let page = 1; page <= 3; page++) {
    const rows = await localities({ name: cityPrefix(prefix), page: String(page) });
    for (const row of rows) {
      const city = normalizeCity(str(row.name));
      if (city && fold(city).startsWith(fold(prefix)) && !choices.has(fold(city))) choices.set(fold(city), city);
    }
    if (rows.length < 50 || choices.size >= 50) break;
  }
  return [...choices.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, city]) => city).slice(0, 50);
});

export async function freeCompartments(postal: string, number: string): Promise<Live | null> {
  const id = `1-${Number(postal)}${number}`;
  let station: Record<string, unknown>;
  try { station = obj(await provider(POSTFINDER + id, 5000)); }
  catch (error) {
    if (error instanceof ProviderError && error.status === 404) return null;
    throw error;
  }
  if (station.primaryKeyPF !== id || station.locationType !== 'PACKSTATION') return null;
  const status = obj(station.liveStatus);
  const counts: Live['counts'] = {};
  for (const size of Object.keys(COMPARTMENTS) as Array<keyof typeof COMPARTMENTS>) {
    const count = status['freeCompartments' + COMPARTMENTS[size]];
    if (typeof count === 'number' && Number.isSafeInteger(count) && count >= 0) counts[size] = count;
  }
  const timestamp = str(status.sourceTimestamp);
  return Object.keys(counts).length ? { counts, timestamp: timestamp && timestamp.length <= 40 ? timestamp : null } : null;
}

async function matchingStations(postal: string | null, number: string, key: string, city?: string) {
  const params = new URLSearchParams({ countryCode: 'DE' });
  if (postal !== null) params.set('postalCode', postal);
  if (city) params.set('addressLocality', city);
  const endpoint = number ? 'find-by-keyword-id' : 'find-by-address';
  const filters = number ? { keyword: 'Packstation', keywordId: number } :
    { locationType: 'locker', providerType: 'parcel', serviceType: 'parcel:pick-up-registered', limit: '50' };
  for (const [k, v] of Object.entries(filters)) if (v !== undefined) params.set(k, v);
  const response = await provider(`${DHL}/${endpoint}?${params}`, 8000, key);
  const data = obj(response);
  const rows: unknown[] = Array.isArray(response) ? response : Array.isArray(data.locations) ? data.locations :
    ('location' in data && 'place' in data ? [data] : []);
  if (!Array.isArray(response) && !Array.isArray(data.locations) && !rows.length) throw new TypeError('Invalid DHL result');
  const stations = [];
  for (const row of rows) {
    const item = obj(row);
    const place = obj(item.place), address = obj(place.address), location = obj(item.location);
    const { countryCode = 'DE' } = address;
    const code = str(address.postalCode);
    const id = typeof location.keywordId === 'number' ? String(location.keywordId) : str(location.keywordId);
    if (!/^[0-9]{5}$/.test(code) || (postal !== null && code !== postal) ||
        countryCode !== 'DE' || location.type !== 'locker' ||
        location.dfLocker || item.dfLocker || !/^[0-9]{3}$/.test(id) || (number && id !== number)) continue;
    const city = str(address.addressLocality);
    const station: Station = { number: id, city, address: [str(address.streetAddress), `${code} ${city}`.trim()].filter(Boolean).join(' · ') };
    stations.push({ item, location, place, address, station, code });
  }
  return stations;
}

export async function cityStations(city: string, key = secret('DHL_API_KEY')) {
  const codes = new Map<string, Set<string>>();
  const target = fold(city);
  for (const row of await localities({ name: cityPrefix(city) + '$' })) {
    const code = str(row.postalCode);
    const names = [str(row.name), str(obj(row.municipality).name)].map(fold).filter(Boolean);
    if (!/^[0-9]{5}$/.test(code) || !names.includes(target)) continue;
    const previous = codes.get(code) ?? new Set<string>();
    for (const name of names) previous.add(name);
    codes.set(code, previous);
  }
  if (!codes.size) return [];
  if (!key) throw new Error('Missing DHL API key');
  const unique = new Map<string, { street: string; station: Station & { postalCode: string } }>();
  for (const row of await matchingStations(codes.size === 1 ? codes.keys().next().value! : null, '', key, city)) {
    const city = fold(row.station.city);
    const id = row.code + '-' + row.station.number;
    if ((city !== target && !codes.get(row.code)?.has(city)) || unique.has(id)) continue;
    unique.set(id, { street: str(row.address.streetAddress), station: { ...row.station, postalCode: row.code } });
    if (unique.size >= MAX_CITY_STATIONS) break;
  }
  return [...unique.values()];
}

async function lookup(postal: string, number: string, key: string) {
  const row = (await matchingStations(postal, number, key))[0];
  if (!row) return null;
  const { item, place, location, station } = row;
  let capacity = item.availableCapacity ?? location.availableCapacity ?? null;
  let weekly = item.averageCapacityDayOfWeek ?? null;
  let path = str(item.url);
  const allowed = /^\/locations\/[0-9]+-[0-9]+$/;
  if (!allowed.test(path) && Array.isArray(location.ids)) {
    const id = location.ids.map(obj).find(entry => entry.provider === 'parcel');
    path = '/locations/' + str(id?.locationId);
  }
  if ((!weekly || (Array.isArray(weekly) && !weekly.length)) && allowed.test(path)) {
    try {
      const detail = obj(await provider(DHL + path, 8000, key));
      weekly = detail.averageCapacityDayOfWeek ?? null;
      capacity ??= detail.availableCapacity ?? null;
    } catch (error) { logProvider('DHL-Standortdetails', error); }
  }
  const { latitude, longitude } = obj(place.geo);
  const coordinates = typeof latitude === 'number' && typeof longitude === 'number' &&
    latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180 ? { latitude, longitude } : undefined;
  return { address: station.address, capacity, weekly, coordinates };
}

export function logProvider(label: string, error: unknown) {
  console.warn(label, error instanceof ProviderError ? `HTTP ${error.status}` : error instanceof Error ? error.name : 'Error');
}

export async function routes(req: IncomingMessage, res: ServerResponse) {
  let url: URL;
  try { url = requestUrl(req); } catch { return reply(res, 400, '{}'); }
  const { pathname, searchParams: params } = url;
  if (req.method !== 'GET') return reply(res, 405, '{}', undefined, { Allow: 'GET' });
  if (pathname === '/') return reply(res, 200, PAGE, 'text/html');
  const image = HERO_IMAGES.get(pathname);
  if (image) return reply(res, 200, image, 'image/webp');
  if (pathname === '/api/plz') {
    const prefixes = params.getAll('prefix');
    if (prefixes.length !== 1 || !/^[0-9]{1,5}$/.test(prefixes[0])) return reply(res, 400, '[]');
    try { return reply(res, 200, JSON.stringify(await postalChoices(prefixes[0]))); }
    catch { return reply(res, 502, '[]'); }
  }
  const suggestions = pathname === '/api/standorte';
  const citySearch = pathname === '/api/orte';
  if (!suggestions && !citySearch && pathname !== '/api/packstation') return reply(res, 404, '{}');
  if (new Set(params.keys()).size !== [...params.keys()].length) return reply(res, 400, errorBody(tr('Doppelte Parameter', 'Duplicate parameters')));
  if (citySearch && params.size === 1 && params.has('prefix')) {
    const prefix = normalizeCity(params.get('prefix') ?? '');
    if (!prefix) return reply(res, 400, '[]');
    try { return reply(res, 200, JSON.stringify(await cityChoices(prefix.toLowerCase()))); }
    catch { return reply(res, 502, '[]'); }
  }
  const postal = params.get('plz') ?? '', number = params.get('nummer') ?? '';
  const city = normalizeCity(params.get('ort') ?? '');
  if (citySearch && (!city || params.size !== 1)) return reply(res, 400, errorBody(tr('Bitte gib einen gültigen Ortsnamen ein.', 'Enter a valid city name.')));
  if (!citySearch && (!/^[0-9]{5}$/.test(postal) || ((number || !suggestions) && !/^[0-9]{3}$/.test(number)))) {
    return reply(res, 400, errorBody(tr('Bitte gib eine fünfstellige PLZ und eine dreistellige Stationsnummer ein.', 'Enter a five-digit postal code and a three-digit station number.')));
  }
  let key = '';
  try { key = secret('DHL_API_KEY'); } catch (error) { logProvider('DHL-API-Schlüssel', error); }
  if (!key) return reply(res, 503, errorBody(tr('Auf dem Server fehlt der DHL-API-Schlüssel.', 'The server is missing the DHL API key.')));
  const notFound = tr('Für diese PLZ wurde keine passende Packstation gefunden.', 'No matching Packstation was found for this postal code.');
  try {
    if (citySearch && city) return reply(res, 200, JSON.stringify((await cityStations(city, key)).map(row => row.station)));
    if (suggestions) {
      const rows = await matchingStations(postal, number, key);
      return reply(res, 200, JSON.stringify([...new Map(rows.map(({ station }) => [station.number, station])).values()]));
    }
    const result = await lookup(postal, number, key);
    if (!result) return reply(res, 404, errorBody(notFound));
    try { return reply(res, 200, JSON.stringify({ ...result, live: await freeCompartments(postal, number) })); }
    catch (error) {
      logProvider('DHL-Postfinder', error);
      return reply(res, 200, JSON.stringify({ ...result, live: null, liveError: true }));
    }
  } catch (error) {
    logProvider('DHL', error);
    if (error instanceof ProviderError) {
      const code = error.status;
      if (code === 404) return reply(res, citySearch ? 200 : 404, citySearch ? '[]' : errorBody(notFound));
      if (code === 429) return reply(res, 503, errorBody(tr('Das DHL-Abfragelimit ist erreicht. Versuch es später erneut.', 'The DHL request limit has been reached. Try again later.')));
      if (code === 401 || code === 403) return reply(res, 502, errorBody(tr(`DHL hat den API-Zugriff abgelehnt (HTTP ${code}). Prüfe, ob der Schlüssel für Location Finder – Unified freigeschaltet ist.`, `DHL denied API access (HTTP ${code}). Check whether the key is enabled for Location Finder – Unified.`)));
      return reply(res, 502, errorBody(tr(`DHL hat auf die Anfrage mit HTTP ${code} geantwortet.`, `DHL responded with HTTP ${code}.`)));
    }
    const message = error instanceof ProviderConnectionError || (error instanceof Error && error.name === 'TimeoutError')
      ? tr('Verbindung zu DHL fehlgeschlagen.', 'Could not connect to DHL.')
      : tr('Die DHL-Antwort hat ein unerwartetes Format.', 'The DHL response has an unexpected format.');
    return reply(res, 502, errorBody(message));
  }
}

if (isMain(import.meta.url)) {
  const host = process.env.PACKSTATION_BIND_HOST ?? '127.0.0.1';
  const port = Number(process.env.PORT ?? 8090);
  const previewPath = '/packstation';
  if (host !== '127.0.0.1') throw new Error(tr('Die lokale Vorschau muss an 127.0.0.1 gebunden sein.', 'The local preview must bind to 127.0.0.1.'));
  const server = createServer({ headersTimeout: 5000, requestTimeout: 5000, maxHeaderSize: 8192 }, (req, res) => {
    const address = server.address();
    const boundPort = typeof address === 'object' && address !== null ? address.port : port;
    const hosts = req.headersDistinct.host;
    if (hosts?.length !== 1 || ![`127.0.0.1:${boundPort}`, `localhost:${boundPort}`].includes(hosts[0].toLowerCase())) return reply(res, 400, errorBody(tr('Unzulässiger Host.', 'Invalid host.')));
    const site = req.headers['sec-fetch-site'];
    try {
      const { pathname, search } = requestUrl(req);
      if (pathname === previewPath) return reply(res, 308, '', 'text/html', { Location: previewPath + '/' + search });
      const path = pathname.startsWith(previewPath + '/') ? pathname.slice(previewPath.length) : pathname;
      if (path.startsWith('/api/') && site !== undefined && site !== 'none' && site !== 'same-origin') return reply(res, 403, '{}');
      if (path !== pathname) req.url = path + search;
    } catch { return reply(res, 400, '{}'); }
    void PROVIDER_DEADLINE.run(performance.now() + PROVIDER_BUDGET_SECONDS * 1000, () => routes(req, res))
      .catch(() => { if (!res.headersSent) reply(res, 500, '{}'); else res.destroy(); });
  });
  server.listen(port, host, () => {
    const address = server.address();
    console.log(`http://${host}:${typeof address === 'object' && address ? address.port : port}${previewPath}/`);
  });
}
