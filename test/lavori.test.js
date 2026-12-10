'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { creaEsecutore } = require('../src/lavori');
const { creaApi } = require('../src/api');

function finti({ lavori = [], esitoRotto = false, pdfRotto = false } = {}) {
  const chiamate = { stampe: [], esiti: [] };
  const api = {
    lavori: async () => lavori,
    pdf: async (id) => {
      if (pdfRotto) {
        throw new Error('HTTP 422: Questo lavoro non ha un PDF.');
      }

      return Buffer.from(`%PDF ${id}`);
    },
    esito: async (id, stato, esito) => {
      if (esitoRotto) {
        throw new Error('fetch failed');
      }
      chiamate.esiti.push({ id, stato, esito });
    },
  };
  const stampaPdf = async (pdf, opzioni) => {
    chiamate.stampe.push({ pdf: pdf.toString(), ...opzioni });
  };
  const registro = { info() {}, errore() {} };

  return { api, stampaPdf, registro, chiamate };
}

const documento = { id: 7, tipo: 'documento', apparecchio: { nome: 'HL-1210W', indirizzo: 'Brother HL-1210W' }, dati: { copie: 2 } };

test('documento A4: scarica il PDF, stampa le copie, esito fatto', async () => {
  const f = finti({ lavori: [documento] });
  await creaEsecutore(f).giro();

  assert.deepEqual(f.chiamate.stampe, [{ pdf: '%PDF 7', stampante: 'Brother HL-1210W', copie: 2, scala: 'shrink', carta: null }]);
  assert.deepEqual(f.chiamate.esiti, [{ id: 7, stato: 'fatto', esito: { copie: 2 } }]);
});

test('etichette senza scala, tipo sconosciuto o senza stampante: errore senza stampare', async () => {
  const f = finti({
    lavori: [
      { id: 1, tipo: 'etichette', apparecchio: { nome: 'QL', indirizzo: 'Brother QL-700' }, dati: {} },
      { id: 2, tipo: 'scontrino', apparecchio: { nome: 'RT' }, dati: {} },
      { id: 3, tipo: 'documento', apparecchio: { nome: 'HL' }, dati: {} },
    ],
  });
  await creaEsecutore(f).giro();

  assert.deepEqual(f.chiamate.stampe.map((s) => [s.stampante, s.copie, s.scala, s.carta]), [['Brother QL-700', 1, 'noscale', '62mm']]);
  assert.deepEqual(f.chiamate.esiti.map((e) => [e.id, e.stato]), [[1, 'fatto'], [2, 'errore'], [3, 'errore']]);
});

test('PDF non scaricato: esito errore con il messaggio', async () => {
  const f = finti({ lavori: [documento], pdfRotto: true });
  await creaEsecutore(f).giro();

  assert.equal(f.chiamate.stampe.length, 0);
  assert.deepEqual(f.chiamate.esiti, [{ id: 7, stato: 'errore', esito: { messaggio: 'HTTP 422: Questo lavoro non ha un PDF.' } }]);
});

test('esito non arrivato: al giro dopo si rimanda, e lo stesso lavoro ridato non si ristampa', async () => {
  const f = finti({ lavori: [documento], esitoRotto: true });
  const esecutore = creaEsecutore(f);
  await esecutore.giro();
  assert.equal(esecutore.inSospeso.size, 1);
  // dopo 2 minuti bo-next lo ridà (non ha avuto l'esito): niente seconda stampa
  await esecutore.giro();
  assert.equal(f.chiamate.stampe.length, 1);

  // torna la rete: l'esito parte
  f.api.esito = async (id, stato, esito) => f.chiamate.esiti.push({ id, stato, esito });
  f.api.lavori = async () => [];
  await esecutore.giro();

  assert.equal(f.chiamate.stampe.length, 1);
  assert.equal(esecutore.inSospeso.size, 0);
  assert.deepEqual(f.chiamate.esiti[0], { id: 7, stato: 'fatto', esito: { copie: 2 } });
});

test('api: token Bearer, versione del ponte e messaggio di errore di bo-next', async () => {
  const richieste = [];
  const fetchFinto = async (url, opzioni) => {
    richieste.push({ url, opzioni });
    if (url.endsWith('/lavori')) {
      return new Response(JSON.stringify({ errore: 'Non autorizzato.' }), { status: 401 });
    }

    return new Response(JSON.stringify({ id: 7, stato: 'fatto' }), { status: 200 });
  };
  const api = creaApi({ indirizzo: 'https://bo.esempio', token: 'pst_abc' }, fetchFinto);

  await api.esito(7, 'fatto', { copie: 1 });
  await assert.rejects(api.lavori(), (e) => e.stato === 401 && e.message === 'HTTP 401: Non autorizzato.');

  assert.equal(richieste[0].url, 'https://bo.esempio/api/v1/ponte/lavori/7/esito');
  assert.equal(richieste[0].opzioni.headers.Authorization, 'Bearer pst_abc');
  assert.match(richieste[0].opzioni.headers['X-Ponte-Versione'], /^\d+\.\d+\.\d+$/);
  assert.deepEqual(JSON.parse(richieste[0].opzioni.body), { stato: 'fatto', esito: { copie: 1 } });
});
