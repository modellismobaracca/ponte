'use strict';

/** Lavori che si stampano da un PDF scaricato da bo-next (App\Periferiche\PdfLavoro) */
const SCALA = { etichette: 'noscale', documento: 'shrink' };

/** Scansione di una pagina dallo scanner (App\Allegati\Scansioni): la pagina va a bo-next, che chiude il lavoro */
const ACQUISIZIONE = 'acquisizione';

/** Scontrino sull'RT: i comandi WEC li prepara bo-next (lavoro.dati.righe), il ponte li manda e basta */
const SCONTRINO = 'scontrino';

/**
 * Esegue i lavori presi dalla coda, uno dopo l'altro, e manda l'esito a bo-next.
 *
 * Se l'esito non arriva (rete giù) resta in "inSospeso" e si rimanda al giro dopo; se nel frattempo bo-next
 * ridà lo stesso lavoro (dopo 2 minuti lo rimette in coda) non si ristampa: si rimanda solo l'esito.
 * Lo stesso per le scansioni: la pagina già acquisita si rimanda, senza scansionare di nuovo.
 */
function creaEsecutore({ api, stampaPdf, scansiona, inviaRt, registro, cartaEtichette = '62mm' }) {
  const inSospeso = new Map(); // id → { stato, esito } oppure { pagina }

  async function mandaEsito(id, stato, esito) {
    try {
      await api.esito(id, stato, esito);
      inSospeso.delete(id);
    } catch (e) {
      inSospeso.set(id, { stato, esito });
      registro.errore(`Lavoro ${id}: esito "${stato}" non inviato (${e.message}), riprovo.`);
    }
  }

  async function mandaPagina(id, pagina) {
    try {
      await api.pagina(id, pagina);
      inSospeso.delete(id);
      registro.info(`Lavoro ${id}: pagina scansionata inviata (${Math.round(pagina.length / 1024)} KB).`);
    } catch (e) {
      // bo-next ha rifiutato la pagina (4xx): inutile riprovare
      if (e.stato >= 400 && e.stato < 500) {
        inSospeso.delete(id);
        registro.errore(`Lavoro ${id}: pagina rifiutata (${e.message}).`);
        await mandaEsito(id, 'errore', { messaggio: e.message });

        return;
      }
      inSospeso.set(id, { pagina });
      registro.errore(`Lavoro ${id}: pagina non inviata (${e.message}), riprovo.`);
    }
  }

  async function acquisisci(lavoro) {
    const dispositivo = lavoro.apparecchio?.indirizzo;
    if (!dispositivo) {
      await mandaEsito(lavoro.id, 'errore', { messaggio: `Scanner "${lavoro.apparecchio?.nome}" senza nome del dispositivo (npm run scanner).` });

      return;
    }
    let pagina;
    try {
      pagina = await scansiona({ dispositivo, colore: lavoro.dati?.colore });
    } catch (e) {
      registro.errore(`Lavoro ${lavoro.id} (scansione) su ${dispositivo}: ${e.message}`);
      await mandaEsito(lavoro.id, 'errore', { messaggio: e.message });

      return;
    }
    await mandaPagina(lavoro.id, pagina);
  }

  /**
   * Scontrino: mai mandato due volte. Se i comandi sono partiti e la risposta non è arrivata completa
   * l'esito è "da_verificare" (lo controlla l'operatore sull'RT); "errore" solo se l'RT non ha ricevuto
   * niente o ha rifiutato un comando (scontrino non chiuso).
   */
  async function scontrino(lavoro) {
    const ip = lavoro.apparecchio?.indirizzo;
    if (!ip) {
      await mandaEsito(lavoro.id, 'errore', { messaggio: `RT "${lavoro.apparecchio?.nome}" senza indirizzo IP.` });

      return;
    }
    let risposte;
    try {
      risposte = await inviaRt(ip, lavoro.dati?.righe);
    } catch (e) {
      const stato = e.inviato ? 'da_verificare' : 'errore';
      registro.errore(`Lavoro ${lavoro.id} (scontrino) su ${ip}: ${e.message} → ${stato}`);
      await mandaEsito(lavoro.id, stato, { messaggio: e.message });

      return;
    }
    const sbagliata = risposte.findIndex((r) => !r.ok);
    const esito = { risposte: risposte.map((r) => r.risposta) };
    if (sbagliata >= 0) {
      const r = risposte[sbagliata];
      const messaggio = `Riga ${sbagliata + 1} "${r.comando}": ${r.risposta}. Controlla l'RT: lo scontrino può essere rimasto aperto.`;
      registro.errore(`Lavoro ${lavoro.id} (scontrino) su ${ip}: ${messaggio}`);
      await mandaEsito(lavoro.id, 'errore', { ...esito, messaggio, codice: r.codice });

      return;
    }
    registro.info(`Lavoro ${lavoro.id} (scontrino) stampato su ${ip}, ${risposte.length} comandi.`);
    await mandaEsito(lavoro.id, 'fatto', esito);
  }

  async function esegui(lavoro) {
    if (inSospeso.has(lavoro.id)) {
      const sospeso = inSospeso.get(lavoro.id);
      await (sospeso.pagina ? mandaPagina(lavoro.id, sospeso.pagina) : mandaEsito(lavoro.id, sospeso.stato, sospeso.esito));

      return;
    }
    if (lavoro.tipo === ACQUISIZIONE) {
      await acquisisci(lavoro);

      return;
    }
    if (lavoro.tipo === SCONTRINO) {
      await scontrino(lavoro);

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
    for (const [id, sospeso] of [...inSospeso]) {
      await (sospeso.pagina ? mandaPagina(id, sospeso.pagina) : mandaEsito(id, sospeso.stato, sospeso.esito));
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
