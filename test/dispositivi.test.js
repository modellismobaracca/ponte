'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { creaInvioDispositivi } = require('../src/dispositivi');
const { leggiConfigurazione } = require('../src/config');

const registro = { info() {}, errore() {} };

test('stampanti e scanner vanno a bo-next solo quando cambiano', async () => {
  const inviati = [];
  let stampanti = [{ nome: 'Brother QL-700', predefinita: false }];
  const invio = creaInvioDispositivi({
    api: { dispositivi: async (d) => inviati.push(d) },
    elencoStampanti: async () => stampanti,
    elencoScanner: async () => ['WIA-CanoScan LiDE 400'],
    registro,
  });

  assert.equal(await invio.invia(), true);
  assert.equal(await invio.invia(), false);
  stampanti = [...stampanti, { nome: 'Brother HL-1210W series', predefinita: true }];
  assert.equal(await invio.invia(), true);

  assert.equal(inviati.length, 2);
  assert.deepEqual(inviati[1].scanner, ['WIA-CanoScan LiDE 400']);
});

test('senza NAPS2 lo scanner vale come elenco vuoto e le stampanti partono lo stesso', async () => {
  const inviati = [];
  const invio = creaInvioDispositivi({
    api: { dispositivi: async (d) => inviati.push(d) },
    elencoStampanti: async () => [{ nome: 'Brother QL-700', predefinita: true }],
    elencoScanner: async () => {
      throw new Error('NAPS2 non trovato');
    },
    registro,
  });

  await invio.invia();

  assert.deepEqual(inviati, [{ stampanti: [{ nome: 'Brother QL-700', predefinita: true }], scanner: [] }]);
});

test('invio non riuscito: si riprova al giro dopo', async () => {
  let rotto = true;
  const invio = creaInvioDispositivi({
    api: { dispositivi: async () => { if (rotto) throw new Error('HTTP 500'); } },
    elencoStampanti: async () => [],
    elencoScanner: async () => [],
    registro,
  });

  await assert.rejects(invio.invia());
  rotto = false;
  assert.equal(await invio.invia(), true);
});

test('config.json: spazi intorno a token e indirizzo e BOM di Blocco note si tolgono', () => {
  const file = path.join(os.tmpdir(), `ponte-config-${process.pid}.json`);
  fs.writeFileSync(file, '﻿' + JSON.stringify({ indirizzo: ' https://bo.example/ ', token: 'pst_abc123 ' }));
  try {
    const config = leggiConfigurazione(file);
    assert.equal(config.token, 'pst_abc123');
    assert.equal(config.indirizzo, 'https://bo.example');
  } finally {
    fs.rmSync(file, { force: true });
  }
});

test('NAPS2: quello di config.json se c\'è, altrimenti la prima cartella di installazione che esiste', () => {
  const { trovaNaps2 } = require('../src/config');
  const x86 = 'C:\\Program Files (x86)\\NAPS2\\NAPS2.Console.exe';

  assert.equal(trovaNaps2('D:\\NAPS2\\NAPS2.Console.exe', (f) => f.startsWith('D:')), 'D:\\NAPS2\\NAPS2.Console.exe');
  assert.equal(trovaNaps2('D:\\sbagliato.exe', (f) => f === x86), x86);
  assert.equal(trovaNaps2(undefined, () => false), 'C:\\Program Files\\NAPS2\\NAPS2.Console.exe');
});
