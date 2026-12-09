import assert from 'node:assert/strict';
import test from 'node:test';
import {
  base64ToBytes,
  bytesToBase64,
  generatePairingCode,
  hashPassword,
  sha256Hex,
  timingSafeEqualStr,
  verifyPassword,
} from '../src/crypto.ts';
import {
  renderUnixInstallScript,
  renderWindowsInstallScript,
  renderWindowsSetupCmd,
} from '../src/install_scripts.ts';

test('PBKDF2-SHA256 password hashing & verification isolates per-user credentials', async () => {
  const h1 = await hashPassword('NekoHub-MultiUser-2026!');
  const h2 = await hashPassword('NekoHub-MultiUser-2026!');
  assert.notEqual(h1, h2, 'each user password must use a unique random salt');
  assert.equal(await verifyPassword('NekoHub-MultiUser-2026!', h1), true);
  assert.equal(await verifyPassword('wrong-password', h1), false);
  assert.equal(await verifyPassword('NekoHub-MultiUser-2026!', 'invalid$format'), false);
});

test('crypto helpers maintain timing-safe equality, pairing code shape, and base64 round-trip', async () => {
  assert.equal(timingSafeEqualStr('abc123', 'abc123'), true);
  assert.equal(timingSafeEqualStr('abc123', 'abc124'), false);
  assert.equal(timingSafeEqualStr('abc', 'abcd'), false);

  const code = generatePairingCode();
  assert.match(code, /^NEKO-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/);

  const hash = await sha256Hex('nekohub-token');
  assert.equal(hash.length, 64);

  const raw = new Uint8Array([0, 1, 2, 127, 128, 255]);
  const b64 = bytesToBase64(raw);
  assert.deepEqual(base64ToBytes(b64), raw);
});

test('Windows installer script uses ~/.nekohub, zero VBScript, native supervisor, and strips shell injection', () => {
  const script = renderWindowsInstallScript(
    'https://nekohub.holilihu.online" ; calc.exe',
    'deadbeef; rm -rf /'
  );
  assert.ok(script.includes('".nekohub"'), 'must install under ~/.nekohub');
  assert.ok(script.includes('nekohub-service.exe'), 'must install native zero-console supervisor');
  assert.ok(script.includes('--supervise'), 'Scheduled Task must invoke --supervise');
  assert.ok(!script.toLowerCase().includes('.vbs'), 'must never generate VBScript files');
  assert.ok(!script.toLowerCase().includes('wscript.exe'), 'must never invoke wscript.exe');
  assert.ok(!script.includes('calc.exe'), 'must sanitize origin injection');
  assert.ok(script.includes('--key "deadbeef"'), 'must restrict setup key to hex characters');
});

test('Unix installer script & setup.cmd target ~/.nekohub and sanitize untrusted params', () => {
  const sh = renderUnixInstallScript('https://nekohub.holilihu.online', 'cafe1234$(whoami)');
  assert.ok(sh.includes('HUB_ROOT="${HOME}/.nekohub"'));
  assert.ok(sh.includes('--key "cafe1234"'));
  assert.ok(!sh.includes('whoami'));

  const cmd = renderWindowsSetupCmd('https://nekohub.holilihu.online', 'abcd9999&calc');
  assert.ok(cmd.includes('chcp 65001'));
  assert.ok(cmd.includes('install.ps1?key=abcd9999'));
  assert.ok(!cmd.includes('calc'));
});
