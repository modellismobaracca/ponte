'use strict';

/** Lavori che si stampano da un PDF scaricato da bo-next (App\Periferiche\PdfLavoro) */
const SCALA = { etichette: 'noscale', documento: 'shrink' };

/**
 * Esegue i lavori presi dalla coda, uno dopo l'altro, e manda l'esito a bo-next.
 *
 * Se l'esito non arriva (rete giù) resta in "inSospeso" e si rimanda al giro dopo; se nel frattempo bo-next
 * ridà lo stesso lavoro (dopo 2 minuti lo rimette in coda) non si ristampa: si rimanda solo l'esito.
 */
function creaEsecutore({ api, stampaPdf, registro, cartaEtichette = '62mm' }) {
  const inSospeso = new Map(); // id → { stato, esito }

  async function mandaEsito(id, stato, esito) {
    try {
      await api.esito(id, stato, esito);
      inSospeso.delete(id);
    } catch (e) {
      inSospeso.set(id, { stato, esito });
      registro.errore(`Lavoro ${id}: esito "${stato}" non inviato (${e.message}), riprovo.`);
    }
  }

  async function esegui(lavoro) {
    if (inSospeso.has(lavoro.id)) {
      const { stato, esito } = inSospeso.get(lavoro.id);
      await mandaEsito(lavoro.id, stato, esito);

      return;
    }
    const stampante = lavoro.apparecchio?.indirizzo;
    if (!(lavoro.tipo in SCALA)) {
      await mandaEsito(lavoro.id, 'errore', { messaggio: `Il ponte non sa ancora fare i lavori "${lavoro.tipo}".` });

      return;
    }
    if (!stampante) {
      await mandaEsito(lavoro.id, 'errore', { messaggio: `Apparecchio "${lavoro.apparecchio?.nome}" senza nome della stampante di Windows.` });

      return;
    }
    const copie = Number(lavoro.dati?.copie) || 1;
    try {
      const pdf = await api.pdf(lavoro.id);
      await stampaPdf(pdf, { stampante, copie, scala: SCALA[lavoro.tipo], carta: lavoro.tipo === 'etichette' ? cartaEtichette : null });
    } catch (e) {
      registro.errore(`Lavoro ${lavoro.id} (${lavoro.tipo}) su ${stampante}: ${e.message}`);
      await mandaEsito(lavoro.id, 'errore', { messaggio: e.message });

      return;
    }
    registro.info(`Lavoro ${lavoro.id} (${lavoro.tipo}) stampato su ${stampante}, copie ${copie}.`);
    await mandaEsito(lavoro.id, 'fatto', { copie });
  }

  /** Un giro: prima gli esiti rimasti indietro, poi i lavori nuovi */
  async function giro() {
    for (const [id, { stato, esito }] of [...inSospeso]) {
      await mandaEsito(id, stato, esito);
    }
    const lavori = await api.lavori();
    for (const lavoro of lavori) {
      await esegui(lavoro);
    }

    return lavori.length;
  }

  return { esegui, giro, inSospeso };
}

module.exports = { creaEsecutore };
