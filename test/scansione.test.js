'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { creaEsecutore } = require('../src/lavori');
const { scansiona, argomentiNaps2 } = require('../src/scansione');

function finti({ lavori = [], paginaRotta = null, scansioneRotta = false } = {}) {
  const chiamate = { pagine: [], esiti: [], scansioni: [] };
  const api = {
    lavori: async () => lavori,
    pagina: async (id, jpg) => {
      if (paginaRotta) {
        const e = new Error(paginaRotta.messaggio);
        e.stato = paginaRotta.stato;
        throw e;
      }
      chiamate.pagine.push({ id, jpg: jpg.toString() });
    },
    esito: async (id, stato, esito) => {
      chiamate.esiti.push({ id, stato, esito });
    },
  };
  const scansionaFinto = async (opzioni) => {
    chiamate.scansioni.push(opzioni);
    if (scansioneRotta) {
      throw new Error('NAPS2: No scanning device was found.');
    }

    return Buffer.from('JPG');
  };
  const registro = { info() {}, errore() {} };

  return { api, scansiona: scansionaFinto, stampaPdf: async () => {}, registro, chiamate };
}

const scansione = { id: 9, tipo: 'acquisizione', apparecchio: { nome: 'LiDE 400', indirizzo: 'CanoScan LiDE 400' }, dati: { colore: 'color' } };

test('scansione: acquisisce dallo scanner dell\'apparecchio e manda la pagina (bo-next chiude il lavoro)', async () => {
  const f = finti({ lavori: [scansione] });
  await creaEsecutore(f).giro();

  assert.deepEqual(f.chiamate.scansioni, [{ dispositivo: 'CanoScan LiDE 400', colore: 'color' }]);
  assert.deepEqual(f.chiamate.pagine, [{ id: 9, jpg: 'JPG' }]);
  assert.deepEqual(f.chiamate.esiti, []);
});

test('scanner che non risponde o senza nome: esito errore con il messaggio', async () => {
  const f = finti({ lavori: [scansione, { id: 10, tipo: 'acquisizione', apparecchio: { nome: 'LiDE' }, dati: {} }], scansioneRotta: true });
  await creaEsecutore(f).giro();

  assert.deepEqual(f.chiamate.esiti.map((e) => [e.id, e.stato]), [[9, 'errore'], [10, 'errore']]);
  assert.match(f.chiamate.esiti[0].esito.messaggio, /No scanning device/);
});

test('pagina non inviata per la rete: al giro dopo si rimanda la stessa, senza scansionare di nuovo', async () => {
  const f = finti({ lavori: [scansione], paginaRotta: { stato: undefined, messaggio: 'fetch failed' } });
  const esecutore = creaEsecutore(f);
  await esecutore.giro();
  f.api.pagina = async (id, jpg) => f.chiamate.pagine.push({ id, jpg: jpg.toString() });
  f.api.lavori = async () => []; // arrivata la pagina, bo-next ha chiuso il lavoro
  await esecutore.giro();

  assert.equal(f.chiamate.scansioni.length, 1);
  assert.deepEqual(f.chiamate.pagine, [{ id: 9, jpg: 'JPG' }]);
  assert.equal(esecutore.inSospeso.size, 0);
});

test('pagina rifiutata da bo-next (4xx): esito errore, non si riprova', async () => {
  const f = finti({ lavori: [scansione], paginaRotta: { stato: 422, messaggio: 'HTTP 422: file non valido' } });
  const esecutore = creaEsecutore(f);
  await esecutore.giro();

  assert.equal(esecutore.inSospeso.size, 0);
  assert.deepEqual(f.chiamate.esiti.map((e) => [e.id, e.stato]), [[9, 'errore']]);
});

test('NAPS2: vetro, A4, 300 dpi, grigio di partenza, raddrizza; file letto e poi cancellato', async () => {
  const args = argomentiNaps2({ file: 'C:\\tmp\\p.jpg', dispositivo: 'LiDE 400' });
  assert.deepEqual(args, ['-o', 'C:\\tmp\\p.jpg', '-f', '--noprofile', '--driver', 'wia', '--device', 'LiDE 400',
    '--source', 'glass', '--pagesize', 'a4', '--dpi', '300', '--bitdepth', 'gray', '--deskew', '--jpegquality', '85']);

  let scritto;
  const jpg = await scansiona({
    dispositivo: 'LiDE 400',
    colore: 'color',
    esegui: async (programma, argomenti) => {
      scritto = argomenti[1];
      assert.equal(argomenti[argomenti.indexOf('--bitdepth') + 1], 'color');
      fs.writeFileSync(scritto, 'JPG');
    },
  });
  assert.equal(jpg.toString(), 'JPG');
  assert.equal(fs.existsSync(scritto), false);
});
