'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const tls = require('node:tls');
const { inviaComandi, controllaRighe, leggiRiga } = require('../src/rt-ditron');
const { creaEsecutore } = require('../src/lavori');

/**
 * RT finto: server TLS che legge la richiesta HTTP/1.0 e risponde con "risposta(corpo)".
 * Certificato autofirmato solo per i test (test/rt-finto).
 */
async function rtFinto(risposta) {
  const ricevute = [];
  const server = tls.createServer({
    key: fs.readFileSync(path.join(__dirname, 'rt-finto', 'chiave.pem')),
    cert: fs.readFileSync(path.join(__dirname, 'rt-finto', 'certificato.pem')),
  }, (socket) => {
    let testo = '';
    socket.on('data', (pezzo) => {
      testo += pezzo.toString('latin1');
      const separatore = testo.indexOf('\r\n\r\n');
      const lunghezza = Number(testo.match(/Content-Length: (\d+)/)?.[1] ?? -1);
      if (separatore < 0 || testo.length - separatore - 4 < lunghezza) {
        return;
      }
      ricevute.push(testo);
      risposta(testo.slice(separatore + 4), socket);
    });
    socket.on('error', () => {});
  });
  await new Promise((fatto) => server.listen(0, '127.0.0.1', fatto));

  return {
    indirizzo: `127.0.0.1:${server.address().port}`,
    ricevute,
    chiudi: () => new Promise((fatto) => server.close(fatto)),
  };
}

/** Risposta come l'RT: una riga per comando (non per "wecfine") */
const rispondi = (righe) => (corpo, socket) => {
  const comandi = corpo.split('\r\n').filter((r) => r !== '' && r !== 'wecfine');
  socket.end(`HTTP/1.0 200 OK\r\nContent-Type: text/plain\r\n\r\n${comandi.map((c, i) => righe(c, i)).join('\r\n')}\r\n`);
};

test('scontrino: manda POST /cmd/wec in HTTP/1.0 con wecfine e legge una risposta per comando', async () => {
  const rt = await rtFinto(rispondi(() => 'OK.'));
  try {
    const risposte = await inviaComandi(rt.indirizzo, ['CLEAR', "VEND REP=1,PREZZO=0.01,DES='PROVA'", 'CHIUS T=1']);

    assert.deepEqual(risposte.map((r) => [r.comando, r.ok]), [['CLEAR', true], ["VEND REP=1,PREZZO=0.01,DES='PROVA'", true], ['CHIUS T=1', true]]);
    assert.match(rt.ricevute[0], /^POST \/cmd\/wec HTTP\/1\.0\r\n/);
    assert.ok(rt.ricevute[0].endsWith("CLEAR\r\nVEND REP=1,PREZZO=0.01,DES='PROVA'\r\nCHIUS T=1\r\nwecfine\r\n"));
  } finally {
    await rt.chiudi();
  }
});

test('errore dell\'RT a metà: la riga dice codice e messaggio', async () => {
  const rt = await rtFinto(rispondi((c, i) => (i === 1 ? 'ERRORE 4/203 : ECR SIGNALS CRITICAL ERROR 203 : ' : 'OK.')));
  try {
    const risposte = await inviaComandi(rt.indirizzo, ['CLEAR', 'VEND REP=9,PREZZO=1', 'CHIUS T=1']);

    assert.deepEqual(risposte.map((r) => r.ok), [true, false, true]);
    assert.equal(risposte[1].codice, '4/203');
    assert.equal(risposte[1].messaggio, 'ECR SIGNALS CRITICAL ERROR 203');
  } finally {
    await rt.chiudi();
  }
});

test('nessuna risposta: errore con inviato = true (da verificare)', async () => {
  const rt = await rtFinto(() => {}); // riceve e tace
  try {
    await assert.rejects(inviaComandi(rt.indirizzo, ['CLEAR'], { secondi: 0.5 }), (e) => e.inviato === true);
  } finally {
    await rt.chiudi();
  }
});

test('risposta interrotta o incompleta: inviato = true', async () => {
  const rt = await rtFinto((corpo, socket) => socket.end('HTTP/1.0 200 OK\r\n\r\nOK.\r\n'));
  try {
    await assert.rejects(inviaComandi(rt.indirizzo, ['CLEAR', 'CHIUS T=1']), (e) => e.inviato === true && /incompleta/.test(e.message));
  } finally {
    await rt.chiudi();
  }
});

test('RT spento (porta chiusa): inviato = false, si può riprovare', async () => {
  const rt = await rtFinto(() => {});
  const { indirizzo } = rt;
  await rt.chiudi();

  await assert.rejects(inviaComandi(indirizzo, ['CLEAR'], { secondi: 2 }), (e) => e.inviato === false);
});

test('righe non valide: rifiutate prima di collegarsi', () => {
  assert.equal(controllaRighe(['CLEAR']), null);
  assert.match(controllaRighe([]), /Nessun comando/);
  assert.match(controllaRighe(['VEND DES=\'a\nb\'']), /a capo/);
  assert.match(controllaRighe(["VEND DES='dell'auto'"]), /apice/);
  assert.match(controllaRighe(['wecfine']), /lo aggiunge il ponte/);
  assert.deepEqual(leggiRiga('OK.'), { ok: true, risposta: 'OK.' });
});

function esecutoreFinto(inviaRt, lavori) {
  const esiti = [];
  const invii = [];
  const esecutore = creaEsecutore({
    api: { lavori: async () => lavori, esito: async (id, stato, esito) => esiti.push({ id, stato, esito }) },
    inviaRt: async (ip, righe) => {
      invii.push({ ip, righe });

      return inviaRt(ip, righe);
    },
    registro: { info() {}, errore() {} },
  });

  return { esecutore, esiti, invii };
}

const lavoroScontrino = { id: 9, tipo: 'scontrino', apparecchio: { nome: 'RT', indirizzo: '192.168.1.201' }, dati: { righe: ['CLEAR', 'CHIUS T=1'] } };

test('lavoro scontrino: tutto OK → fatto; comando rifiutato → errore; senza risposta → da_verificare', async () => {
  const ok = esecutoreFinto(async (ip, righe) => righe.map((comando) => ({ comando, ok: true, risposta: 'OK.' })), [lavoroScontrino]);
  await ok.esecutore.giro();
  assert.deepEqual(ok.esiti, [{ id: 9, stato: 'fatto', esito: { risposte: ['OK.', 'OK.'] } }]);
  assert.deepEqual(ok.invii, [{ ip: '192.168.1.201', righe: ['CLEAR', 'CHIUS T=1'] }]);

  const rifiutato = esecutoreFinto(async () => [
    { comando: 'CLEAR', ok: true, risposta: 'OK.' },
    { comando: 'CHIUS T=1', ok: false, risposta: 'ERRORE 4/203 : X', codice: '4/203' },
  ], [lavoroScontrino]);
  await rifiutato.esecutore.giro();
  assert.equal(rifiutato.esiti[0].stato, 'errore');
  assert.equal(rifiutato.esiti[0].esito.codice, '4/203');

  const muto = esecutoreFinto(async () => {
    throw Object.assign(new Error('L\'RT non ha risposto entro 30 s.'), { inviato: true });
  }, [lavoroScontrino]);
  await muto.esecutore.giro();
  assert.equal(muto.esiti[0].stato, 'da_verificare');

  const spento = esecutoreFinto(async () => {
    throw Object.assign(new Error('RT non raggiungibile'), { inviato: false });
  }, [lavoroScontrino]);
  await spento.esecutore.giro();
  assert.equal(spento.esiti[0].stato, 'errore');
});

test('scontrino da verificare con esito non arrivato: ridato dalla coda non si rimanda all\'RT', async () => {
  let rete = false;
  let invii = 0;
  const esiti = [];
  const esecutore = creaEsecutore({
    api: {
      lavori: async () => (esiti.length ? [] : [lavoroScontrino]), // bo-next lo ridà finché non ha l'esito
      esito: async (id, stato) => {
        if (!rete) {
          throw new Error('fetch failed');
        }
        esiti.push({ id, stato });
      },
    },
    inviaRt: async () => {
      invii++;
      throw Object.assign(new Error('timeout'), { inviato: true });
    },
    registro: { info() {}, errore() {} },
  });
  await esecutore.giro();
  await esecutore.giro();
  rete = true;
  await esecutore.giro();

  assert.equal(invii, 1);
  assert.equal(esecutore.inSospeso.size, 0);
  assert.equal(esiti[0].stato, 'da_verificare');
});
