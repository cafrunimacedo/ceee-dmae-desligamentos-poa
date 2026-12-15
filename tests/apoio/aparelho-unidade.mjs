// Checagens de web/aparelho.js (rodam no Node).
import assert from 'node:assert/strict';
import { ehIOS, descricaoAparelho, base64UrlParaBytes, idDaInscricao, situacaoDosAvisos } from '../../web/aparelho.js';

export async function aparelho() {
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
  const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
  const SAMSUNG = 'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0 Mobile Safari/537.36';
  assert.equal(ehIOS(IPHONE), true);
  assert.equal(ehIOS('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 5), true); // iPad "de mesa"
  assert.equal(ehIOS(ANDROID), false);
  assert.equal(descricaoAparelho(IPHONE), 'iPhone · Safari');
  assert.equal(descricaoAparelho(ANDROID), 'Android · Chrome');
  assert.equal(descricaoAparelho(SAMSUNG), 'Android · Samsung Internet');

  const bytes = base64UrlParaBytes(Buffer.from([4, 250, 251, 252]).toString('base64url'));
  assert.deepEqual([...bytes], [4, 250, 251, 252]);

  const id = await idDaInscricao('https://fcm.googleapis.com/fcm/send/abc');
  assert.match(id, /^[0-9a-f]{32}$/);
  assert.equal(id, await idDaInscricao('https://fcm.googleapis.com/fcm/send/abc'));

  const s = (o) => situacaoDosAvisos({ ios: false, instalado: false, suporte: true, permissao: 'default', inscrito: false, ...o });
  assert.equal(s({ ios: true }), 'instalar');
  assert.equal(s({ ios: true, instalado: true }), 'desligado');
  assert.equal(s({ suporte: false }), 'sem-suporte');
  assert.equal(s({ permissao: 'denied' }), 'bloqueado');
  assert.equal(s({ permissao: 'granted', inscrito: true }), 'ativo');
  assert.equal(s({ permissao: 'default', inscrito: true }), 'desligado'); // permissão retirada depois
}
