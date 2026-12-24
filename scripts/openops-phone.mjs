#!/usr/bin/env node
// Local HTTPS preview for phone testing. Certificates stay in .certs/ and are git-ignored.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const certDir = path.join(repoRoot, '.certs');
const caKey = path.join(certDir, 'ca-key.pem');
const caCert = path.join(certDir, 'ca.pem');
const keyFile = path.join(certDir, 'key.pem');
const certFile = path.join(certDir, 'cert.pem');
const confFile = path.join(certDir, 'openssl.cnf');

function lanAddresses() {
  const found = new Set(['127.0.0.1']);
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family === 'IPv4' && !entry.internal) found.add(entry.address);
    }
  }
  return [...found];
}

function run(command, args) {
  const result = spawnSync(command, args, { cwd: repoRoot, encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || `${command} failed`);
  }
}

function ensureCerts() {
  fs.mkdirSync(certDir, { recursive: true });
  const addresses = lanAddresses();
  const alt = ['DNS.1 = localhost', 'IP.1 = 127.0.0.1', ...addresses.filter((ip) => ip !== '127.0.0.1').map((ip, index) => `IP.${index + 2} = ${ip}`)];
  fs.writeFileSync(confFile, `
[req]
distinguished_name = req_distinguished_name
x509_extensions = v3_ca
prompt = no
[req_distinguished_name]
CN = OpenOps Local CA
[v3_ca]
basicConstraints = critical, CA:TRUE
keyUsage = critical, keyCertSign, cRLSign
subjectKeyIdentifier = hash
[v3_server]
basicConstraints = CA:FALSE
keyUsage = digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = @alt_names
[alt_names]
${alt.join('\n')}
`);
  if (!fs.existsSync(caKey) || !fs.existsSync(caCert)) {
    run('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-sha256', '-days', '825', '-nodes', '-keyout', caKey, '-out', caCert, '-config', confFile]);
  }
  run('openssl', ['req', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyFile, '-out', path.join(certDir, 'server.csr'), '-subj', '/CN=OpenOps Local']);
  run('openssl', ['x509', '-req', '-in', path.join(certDir, 'server.csr'), '-CA', caCert, '-CAkey', caKey, '-CAcreateserial', '-out', certFile, '-days', '825', '-sha256', '-extfile', confFile, '-extensions', 'v3_server']);
  return addresses;
}

const addresses = ensureCerts();
console.log('OpenOps phone preview');
console.log('Trust .certs/ca.pem on the phone, then open one of:');
for (const address of addresses) console.log(`  https://${address}:4173/`);
console.log('Admin on this computer: https://127.0.0.1:4173/?admin=1');
console.log('CA download after the server starts: /openops-ca.pem');

const child = spawn('npx', ['vite', '--config', 'preview/vite.config.ts'], {
  cwd: repoRoot,
  stdio: 'inherit',
  env: { ...process.env, OPENOPS_PHONE: '1' },
});
child.on('exit', (code) => process.exit(code ?? 1));
