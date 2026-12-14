'use strict';

const { version } = require('../package.json');

/**
 * Chiamate a bo-next (routes/api.php, prefisso /api/v1/ponte) con il token della postazione.
 * fetchFn si può sostituire nei test.
 */
function creaApi({ indirizzo, token }, fetchFn = fetch) {
  const base = `${indirizzo}/api/v1/ponte`;
  const intestazioni = {
    Authorization: `Bearer ${token}`,
    'X-Ponte-Versione': version,
    Accept: 'application/json',
  };

  async function chiama(metodo, percorso, corpo) {
    const risposta = await fetchFn(base + percorso, {
      method: metodo,
      // FormData (pagina scansionata): il Content-Type con il separatore lo mette fetch
      headers: corpo && !(corpo instanceof FormData) ? { ...intestazioni, 'Content-Type': 'application/json' } : intestazioni,
      body: corpo instanceof FormData ? corpo : corpo ? JSON.stringify(corpo) : undefined,
      signal: AbortSignal.timeout(30000),
    });
    if (!risposta.ok) {
      let messaggio = `HTTP ${risposta.status}`;
      try {
        messaggio += `: ${(await risposta.json()).errore ?? ''}`;
      } catch {
        // risposta non JSON
      }
      const errore = new Error(messaggio);
      errore.stato = risposta.status;
      throw errore;
    }

    return risposta;
  }

  return {
    async configurazione() {
      return (await chiama('GET', '/configurazione')).json();
    },
    /** Stampanti ([{nome, predefinita}]) e scanner ([nome]) trovati su questo PC */
    async dispositivi({ stampanti, scanner }) {
      return (await chiama('POST', '/dispositivi', { stampanti, scanner })).json();
    },
    async lavori() {
      return (await (await chiama('GET', '/lavori')).json()).lavori ?? [];
    },
    /** Il PDF del lavoro (etichette o documento) come Buffer */
    async pdf(id) {
      return Buffer.from(await (await chiama('GET', `/lavori/${id}/pdf`)).arrayBuffer());
    },
    /** Pagina scansionata (Buffer JPG): bo-next la tiene per la finestra "Scansione" e chiude il lavoro */
    async pagina(id, jpg) {
      const modulo = new FormData();
      modulo.append('file', new Blob([jpg], { type: 'image/jpeg' }), `scansione-${id}.jpg`);

      return (await chiama('POST', `/lavori/${id}/pagina`, modulo)).json();
    },
    async esito(id, stato, esito = {}) {
      return (await chiama('POST', `/lavori/${id}/esito`, { stato, esito })).json();
    },
  };
}

module.exports = { creaApi };
