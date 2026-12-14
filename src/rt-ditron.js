'use strict';

const tls = require('node:tls');
const { constants } = require('node:crypto');

/**
 * RT Ditron in rete, collegamento diretto come Easyfatt ("DITRON (Ethernet diretto)"):
 * POST https://<ip>/cmd/wec, HTTP/1.0, corpo = comandi WEC uno per riga + "wecfine".
 * L'RT risponde una riga per comando: "OK." oppure "ERRORE 4/203 : ...".
 * Protocollo in bo-next/docs/stampanti-rt.md ("Protocollo Ditron").
 *
 * L'RT ha un HTTPS vecchio (certificato autofirmato, TLS 1.2 con AES128-SHA, rinegoziazione non sicura):
 * senza queste opzioni Node rifiuta il collegamento.
 */
const OPZIONI_TLS = {
  rejectUnauthorized: false,
  minVersion: 'TLSv1',
  maxVersion: 'TLSv1.2',
  ciphers: 'DEFAULT:AES128-SHA:@SECLEVEL=0',
  secureOptions: constants.SSL_OP_LEGACY_SERVER_CONNECT | constants.SSL_OP_ALLOW_UNSAFE_LEGACY_RENEGOTIATION,
};

const FINE = 'wecfine';

/** Errore con "inviato": true se i comandi sono partiti (l'RT potrebbe averli eseguiti) */
function erroreRt(messaggio, inviato) {
  const errore = new Error(messaggio);
  errore.inviato = inviato;

  return errore;
}

/** Le righe le prepara bo-next: qui solo i controlli che eviterebbero di confondere l'RT */
function controllaRighe(righe) {
  if (!Array.isArray(righe) || righe.length === 0) {
    return 'Nessun comando da mandare all\'RT.';
  }
  for (const [i, riga] of righe.entries()) {
    if (typeof riga !== 'string' || riga.trim() === '') {
      return `Riga ${i + 1} vuota o non di testo.`;
    }
    if (/[\r\n]/.test(riga)) {
      return `Riga ${i + 1} con un a capo: "${riga}".`;
    }
    if (riga.trim().toLowerCase() === FINE) {
      return `Riga ${i + 1}: "${FINE}" lo aggiunge il ponte.`;
    }
    if ((riga.match(/'/g) ?? []).length % 2 !== 0) {
      return `Riga ${i + 1} con un apice non chiuso: "${riga}".`;
    }
  }

  return null;
}

/** "OK." → { ok: true }; "ERRORE 4/203 : testo" → { ok: false, codice: '4/203', messaggio } */
function leggiRiga(testo) {
  const riga = testo.trim();
  if (/^OK\b/i.test(riga)) {
    return { ok: true, risposta: riga };
  }
  const errore = riga.match(/^ERRORE\s+(\d+\/\d+)\s*:?\s*(.*)$/i);

  return { ok: false, risposta: riga, codice: errore?.[1] ?? null, messaggio: (errore?.[2] ?? riga).replace(/\s*:\s*$/, '') };
}

/**
 * Manda i comandi all'RT e restituisce una risposta per comando: [{ comando, ok, risposta, codice?, messaggio? }].
 * Lancia un errore con `inviato` = false se non è partito niente (si può riprovare), true se la risposta
 * non è arrivata completa (l'RT potrebbe aver stampato: da verificare, mai rimandare da solo).
 *
 * @param {string} indirizzo IP dell'RT, eventualmente con la porta ("192.168.1.201" o "192.168.1.201:443")
 */
function inviaComandi(indirizzo, righe, { secondi = 30, connetti = tls.connect } = {}) {
  const problema = controllaRighe(righe);
  if (problema) {
    return Promise.reject(erroreRt(problema, false));
  }
  const [host, porta = '443'] = String(indirizzo).trim().split(':');
  const corpo = Buffer.from(`${[...righe, FINE].join('\r\n')}\r\n`, 'latin1');
  const richiesta = Buffer.concat([
    Buffer.from(
      `POST /cmd/wec HTTP/1.0\r\nHost: ${host}\r\nContent-Type: text/plain\r\nContent-Length: ${corpo.length}\r\n\r\n`,
      'latin1',
    ),
    corpo,
  ]);

  return new Promise((risolvi, rifiuta) => {
    let inviato = false;
    let finito = false;
    const ricevuti = [];
    const socket = connetti({ ...OPZIONI_TLS, host, port: Number(porta) });

    const chiudi = (errore, risultato) => {
      if (finito) {
        return;
      }
      finito = true;
      clearTimeout(scadenza);
      socket.destroy();
      errore ? rifiuta(errore) : risolvi(risultato);
    };
    const scadenza = setTimeout(
      () => chiudi(erroreRt(inviato ? `L'RT non ha risposto entro ${secondi} s.` : `RT ${host} non raggiungibile (${secondi} s).`, inviato)),
      secondi * 1000,
    );

    socket.once('secureConnect', () => {
      socket.write(richiesta, () => {
        inviato = true;
      });
    });
    socket.on('data', (pezzo) => ricevuti.push(pezzo));
    socket.once('error', (e) => chiudi(erroreRt(`RT ${host}: ${e.message}`, inviato)));
    socket.once('end', () => {
      try {
        chiudi(null, leggiRisposta(Buffer.concat(ricevuti).toString('latin1'), righe));
      } catch (e) {
        chiudi(e);
      }
    });
  });
}

function leggiRisposta(testo, righe) {
  const separatore = testo.indexOf('\r\n\r\n');
  if (separatore < 0) {
    throw erroreRt('Risposta dell\'RT interrotta.', true);
  }
  const stato = Number(testo.slice(0, testo.indexOf('\r\n')).split(' ')[1]);
  if (stato !== 200) {
    // 4xx: l'RT ha rifiutato la richiesta prima di eseguirla; altro: non si sa
    throw erroreRt(`L'RT ha risposto HTTP ${stato}.`, !(stato >= 400 && stato < 500));
  }
  const linee = testo.slice(separatore + 4).split(/\r?\n/);
  while (linee.length && linee[linee.length - 1].trim() === '') {
    linee.pop();
  }
  if (linee.length < righe.length) {
    throw erroreRt(`Risposta dell'RT incompleta: ${linee.length} righe su ${righe.length}.`, true);
  }

  return righe.map((comando, i) => ({ comando, ...leggiRiga(linee[i]) }));
}

module.exports = { inviaComandi, controllaRighe, leggiRiga, OPZIONI_TLS };
