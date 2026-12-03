import { checkServerIdentity, connect } from 'node:tls';
import { secret } from './app.js';

async function siriHealth() {
  const identity = process.env.PACKSTATION_PUBLIC_IP;
  if (!identity) throw new Error('Public address is missing');
  const certificate = await new Promise<ReturnType<ReturnType<typeof connect>['getPeerCertificate']>>((resolve, reject) => {
    const socket = connect({
      host: 'proxy', port: 443, rejectUnauthorized: true,
      checkServerIdentity: (_, certificate) => checkServerIdentity(identity, certificate),
    }, () => {
      resolve(socket.getPeerCertificate());
      socket.end();
    });
    socket.setTimeout(3000, () => socket.destroy(new Error('Caddy TLS timeout')));
    socket.once('error', reject);
  });
  const hours = (Date.parse(certificate.valid_to) - Date.now()) / 3600000;
  if (!Number.isFinite(hours) || hours < 36) throw new Error(`Caddy certificate expires in ${hours.toFixed(1)} hours`);
  const response = await fetch('http://127.0.0.1:8080/api/packstation', { signal: AbortSignal.timeout(3000) });
  await response.body?.cancel();
  if (response.status !== 401 || !secret('DHL_API_KEY')) throw new Error('Siri API is not ready');
  console.log(`Caddy certificate is valid for another ${hours.toFixed(1)} hours`);
}

if (process.argv[2] === 'web') {
  const response = await fetch('http://127.0.0.1:8090/healthz', { signal: AbortSignal.timeout(3000) });
  await response.body?.cancel();
  if (response.status !== 200) throw new Error('Browser service is not ready');
} else {
  await siriHealth();
}
