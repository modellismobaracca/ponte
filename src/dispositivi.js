'use strict';

/**
 * Stampanti di Windows e scanner di questo PC, mandati a bo-next: diventano la tendina degli apparecchi della
 * postazione (Impostazioni → Postazioni). Si mandano solo quando cambiano; un elenco che non si legge (es. NAPS2
 * non installato) vale come vuoto e non ferma il ponte.
 */
function creaInvioDispositivi({ api, elencoStampanti, elencoScanner, registro }) {
  let ultimoInviato = null;

  async function leggi(funzione, nome) {
    try {
      return await funzione();
    } catch (e) {
      registro.info(`Elenco ${nome} non disponibile: ${e.message}`);

      return [];
    }
  }

  return {
    /** true se l'elenco è cambiato ed è stato mandato */
    async invia() {
      const dispositivi = {
        stampanti: await leggi(elencoStampanti, 'stampanti'),
        scanner: await leggi(elencoScanner, 'scanner'),
      };
      const firma = JSON.stringify(dispositivi);
      if (firma === ultimoInviato) {
        return false;
      }
      await api.dispositivi(dispositivi);
      ultimoInviato = firma;
      registro.info(`Mandati a bo-next: ${dispositivi.stampanti.length} stampanti, ${dispositivi.scanner.length} scanner`);

      return true;
    },
  };
}

module.exports = { creaInvioDispositivi };
