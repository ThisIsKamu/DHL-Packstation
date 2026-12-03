import { timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import {
  COMPARTMENTS, MAX_CITY_STATIONS, PROVIDER_BUDGET_SECONDS, PROVIDER_DEADLINE,
  ProviderError, cityStations, errorBody, freeCompartments, isMain, logProvider,
  normalizeCity, reply, requestUrl, secret, tr, type Live,
} from './app.js';

const STATION_CODE = /^[0-9]{5}-[0-9]{3}$/;
const formatTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
function reportTime(value: string | null) {
  if (!value || !/^\d{4}-\d{2}-\d{2}[T ](?:[01]\d|2[0-3]):\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return null;
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  const local = new Date(value.slice(0, 10));
  if (!year || local.getUTCFullYear() !== year || local.getUTCMonth() + 1 !== month || local.getUTCDate() !== day) return null;
  const time = Date.parse(value);
  const utcYear = new Date(time).getUTCFullYear();
  return utcYear >= 1 && utcYear <= 9999 ? time : null;
}
function timestamp(value: string | null) {
  const time = reportTime(value);
  if (time === null) return tr('keine Angabe', 'not reported');
  const date = Object.fromEntries(formatTime.formatToParts(time).map(({ type, value }) => [type, value]));
  if (date.year.length > 4) return tr('keine Angabe', 'not reported');
  const year = date.year.padStart(4, '0');
  return tr(`${date.day}.${date.month}.${year}, ${date.hour}:${date.minute} Uhr`,
    `${year}-${date.month}-${date.day}, ${date.hour}:${date.minute} (Berlin time)`);
}
function relativeTime(time: number, now: number) {
  const minutes = Math.floor((now - time) / 60000);
  if (!minutes) return tr('Gerade gemeldet', 'Just reported');
  const value = minutes < 60 ? minutes : Math.floor(minutes / (minutes < 1440 ? 60 : 1440));
  const [de, en] = minutes < 60 ? ['Minute', 'minute'] : minutes < 1440 ? ['Stunde', 'hour'] : ['Tag', 'day'];
  return tr(`Vor ${value} ${de}${value === 1 ? '' : de === 'Tag' ? 'en' : 'n'} gemeldet`,
    `Reported ${value} ${en}${value === 1 ? '' : 's'} ago`);
}

async function cityResponse(raw: string) {
  const city = normalizeCity(raw);
  if (!city) return { optionen: [], stationscodes: {}, ansage: tr('Bitte gib einen gültigen Ortsnamen ein.', 'Enter a valid city name.') };
  let speech = tr('Für diesen Ort wurden keine Packstationen gefunden. Überprüfe den Ortsnamen und versuch es erneut.',
    'No Packstations were found for this city. Check the city name and try again.');
  const choices: Array<{ label: string; key: string; postal: string; number: string }> = [];
  try {
    for (const { street, station } of await cityStations(city)) {
      const prefix = street.trim().replace(/\s+/gu, ' ').slice(0, 100);
      const label = (prefix ? prefix + ' · ' : '') + 'Packstation ' + station.number;
      choices.push({ label, key: label.replaceAll('.', '․'), postal: station.postalCode, number: station.number });
    }
  } catch (error) {
    logProvider('Siri-Ortssuche', error);
    if (!(error instanceof ProviderError) || error.status !== 404) {
      speech = tr('Die Ortssuche ist gerade nicht verfügbar. Versuch es später erneut.', 'City search is currently unavailable. Try again later.');
    }
  }
  const occurrences = new Map<string, number>();
  for (const { key } of choices) occurrences.set(key, (occurrences.get(key) ?? 0) + 1);
  const optionen: string[] = [];
  const stationscodes: Record<string, string> = {};
  for (const { label, key, postal, number } of choices) {
    // Shortcuts interprets ASCII dots in dictionary keys as path separators.
    const suffix = (occurrences.get(key) ?? 0) > 1 ? ' · ' + postal : '';
    optionen.push(label + suffix);
    stationscodes[key + suffix] = postal + '-' + number;
  }
  return choices.length ? { optionen, stationscodes } : { optionen, stationscodes, ansage: speech };
}

async function compartmentDetails(code: string): Promise<{ speech: string; live: Live | null }> {
  const [postal, number] = code.split('-');
  let live: Live | null = null;
  let speech: string;
  try {
    live = await freeCompartments(postal, number);
    speech = live
      ? (Object.keys(COMPARTMENTS) as Array<keyof typeof COMPARTMENTS>).map(size => `${size}: ${live!.counts[size] ?? tr('keine Angabe', 'not reported')}`).join(' ')
      : tr('DHL meldet für diese Packstation keine freien Fachzahlen.', 'DHL did not report available lockers for this Packstation.');
  } catch (error) {
    logProvider('DHL-Postfinder', error);
    speech = tr('Die freien Fächer konnten gerade nicht abgefragt werden.', 'Could not check available lockers right now.');
  }
  return { speech: `Packstation ${number}: ${speech}`, live };
}
async function overviewResponse(codes: string[]) {
  const deadline = PROVIDER_DEADLINE.getStore()!;
  const rows: Awaited<ReturnType<typeof compartmentDetails>>[] = [];
  let index = 0;
  await Promise.all(Array.from({ length: Math.min(4, codes.length) }, async () => {
    while (index < codes.length) {
      const position = index++;
      const code = codes[position];
      rows[position] = performance.now() < deadline ? await compartmentDetails(code) : {
        speech: `Packstation ${code.slice(-3)}: ` + tr('Die Abfragezeit ist abgelaufen.', 'The search time limit was reached.'), live: null,
      };
    }
  }));
  const now = Date.now();
  const reports = rows.map(row => reportTime(row.live?.timestamp ?? null)).filter((time): time is number => time !== null && time <= now);
  const summary = reports.length ? relativeTime(Math.min(...reports), now) + '.' : tr('Meldezeit unbekannt.', 'Report time unknown.');
  return { ansage: [...rows.map(row => row.speech), summary].join('\n') };
}

export function createSiriServer() {
  let token = '';
  try { token = secret('SHORTCUT_TOKEN'); } catch { /* Missing or unreadable token denies service. */ }
  const expected = /^[A-Za-z0-9_-]{43,128}$/.test(token) ? Buffer.from('Bearer ' + token) : null;
  let busy = false, windowEnd = 0, requestCount = 0;
  const server = createServer({ headersTimeout: 5000, requestTimeout: 5000, connectionsCheckingInterval: 1000, maxHeaderSize: 8192 }, (req, res) => {
    const started = performance.now();
    res.once('finish', () => {
      if (res.statusCode === 401 && req.socket.remoteAddress === '127.0.0.1' && !req.headers.authorization) return;
      console.info(`Siri API HTTP ${res.statusCode} in ${Math.round(performance.now() - started)} ms`);
    });
    void application(req, res).catch(error => {
      logProvider('Siri API', error);
      if (!res.headersSent) reply(res, 500, '{}'); else res.destroy();
    });
  });
  server.maxConnections = 32;
  server.maxHeadersCount = 24;
  async function application(req: IncomingMessage, res: ServerResponse) {
    let url: URL;
    try { url = requestUrl(req); } catch { return reply(res, 400, '{}'); }
    if (url.pathname !== '/api/packstation') return reply(res, 404, errorBody(tr('Endpunkt nicht gefunden.', 'Endpoint not found.')));
    if (req.method !== 'GET') return reply(res, 405, errorBody(tr('Nur GET ist erlaubt.', 'Only GET is allowed.')), undefined, { Allow: 'GET' });
    if (!expected) return reply(res, 503, errorBody(tr('Dienst nicht konfiguriert.', 'Service is not configured.')));
    const supplied = Buffer.from(req.headers.authorization ?? '');
    if (req.headersDistinct.authorization?.length !== 1 || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      return reply(res, 401, errorBody(tr('Schluessel fehlt oder ist ungueltig.', 'The key is missing or invalid.')), undefined, { 'WWW-Authenticate': 'Bearer' });
    }
    const query = url.searchParams;
    if (url.search.length > 601 || req.headers['transfer-encoding'] !== undefined ||
        ![undefined, '0', ''].includes(req.headers['content-length'])) {
      return reply(res, 400, errorBody(tr('Ungueltige Anfrage.', 'Invalid request.')));
    }
    const view = query.get('ansicht');
    const station = query.get('station');
    const city = query.get('ort');
    const cityMode = query.size === 2 && view === 'orte' && city !== null;
    let run: () => Promise<object>;
    if (cityMode) run = () => cityResponse(city);
    else if (query.size === 2 && station !== null && view === 'zeile') {
      if (!STATION_CODE.test(station)) return reply(res, 400, errorBody(tr('Stationscode muss das Format NNNNN-NNN haben.', 'The station code must use the format NNNNN-NNN.')));
      run = async () => {
        const { speech, live } = await compartmentDetails(station);
        if (!live) return { ansage: speech };
        const time = timestamp(live.timestamp);
        return { ansage: speech + tr(` · Stand: ${time}`, ` · Reported at: ${time}`) };
      };
    } else if (query.size === 2 && station !== null && view === 'uebersicht') {
      const codes = station.split(',');
      if (codes.length > MAX_CITY_STATIONS || codes.some(code => !STATION_CODE.test(code))) return reply(res, 400, errorBody(tr('Bis zu 15 Stationscodes im Format NNNNN-NNN angeben.', 'Enter up to 15 station codes in the format NNNNN-NNN.')));
      run = () => overviewResponse([...new Set(codes)]);
    } else return reply(res, 400, errorBody(tr('Ortssuche oder Stationscode erforderlich.', 'A city search or station code is required.')));
    const now = performance.now();
    if (now >= windowEnd) {
      windowEnd = now + 60000;
      requestCount = 0;
    }
    if (busy || requestCount >= 30) {
      const ansage = tr('Die Siri-Suche ist gerade ausgelastet. Versuch es gleich erneut.', 'Siri search is busy. Try again shortly.');
      return reply(res, 200, JSON.stringify(cityMode ? { optionen: [], stationscodes: {}, ansage } : { ansage }));
    }
    busy = true;
    requestCount++;
    try {
      const result = await PROVIDER_DEADLINE.run(now + PROVIDER_BUDGET_SECONDS * 1000, run);
      reply(res, 200, JSON.stringify(result));
    } finally { busy = false; }
  }
  return server;
}
if (isMain(import.meta.url)) createSiriServer().listen(Number(process.env.PORT ?? 8080), '0.0.0.0');
