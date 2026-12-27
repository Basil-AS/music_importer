import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const documents = ['README.md', 'CHANGELOG.md'].map((name) => join(root, name));
function walk(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) walk(path);
    else if (entry.isFile() && entry.name.endsWith('.md')) documents.push(path);
  }
}
walk(join(root, 'docs'));

const checks = [
  ['local filesystem path', /(?:^|[`"'\s])(?:\/Users\/|\/home\/|\/workspace\/|[A-Za-z]:\\Users\\)[^\s`"']+/],
  ['credential-like value', /(?:Bearer [a-z0-9._-]{30,}|(?:access_token|refresh_token|client_secret|password)\s*[:=]\s*["'][a-z0-9._-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[A-Z0-9]{16})/i],
  ['personal session diary', /(?:пользовательском Chrome|пользовательская Chrome-вкладка|existing Chrome profile|existing browser profile|already-authenticated|Chrome DevTools|browser-cookie3|Cookie DB|music_importer-mvp|terminal replay)/i],
  ['numeric account identifier', /(?:\b(?:uid|account_id|user_id)\s*[:=]\s*[0-9]{5,}|\/users\/[0-9]{5,}\/)/i],
];

function isExampleAddress(address) {
  return address.startsWith('127.') || address === '0.0.0.0' || address === '255.255.255.255'
    || /^(192\.0\.2|198\.51\.100|203\.0\.113)\./.test(address);
}

const findings = [];
for (const path of documents) {
  for (const [index, line] of readFileSync(path, 'utf8').split(/\r?\n/).entries()) {
    for (const [label, pattern] of checks) {
      if (pattern.test(line)) findings.push([path, index + 1, label]);
    }
    const addresses = line.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) || [];
    if (addresses.some((address) => address.split('.').every((part) => +part <= 255) && !isExampleAddress(address))) {
      findings.push([path, index + 1, 'non-example IPv4 address']);
    }
  }
}

for (const [path, number, label] of findings) {
  // Never print matching data: CI logs are public.
  console.error(`${relative(root, path)}:${number}: ${label}`);
}
if (findings.length) process.exitCode = 1;
else console.log(`Public documentation check passed (${documents.length} files).`);
