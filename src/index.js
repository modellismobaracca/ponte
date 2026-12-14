'use strict';

const { leggiConfigurazione } = require('./config');
const { creaApi } = require('./api');
const { creaEsecutore } = require('./lavori');
const { creaInvioDispositivi } = require('./dispositivi');
const { stampaPdf, elencoStampanti } = require('./stampa');
const { scansiona, elencoScanner } = require('./scansione');
const { inviaComandi } = require('./rt-ditron');
const registro = require('./registro');
const { version } = require('../package.json');

const attendi = (ms) => new Promise((fatto) => setTimeout(fatto, ms));

/** "node src/index.js stampanti": i nomi da copiare in Impostazioni → Postazioni → apparecchi */
async function mostraStampanti() {
  for (const s of await elencoStampanti()) {
    console.log(`${s.nome}${s.predefinita ? '   (predefinita)' : ''}`);
  }
}

/**
 * Ciclo del ponte: configurazione all'avvio e ogni N minuti, lavori ogni N secondi.
 * Con bo-next irraggiungibile aspetta sempre di più (fino a 30 s) e riprova; non si ferma mai.
 */
/** "node src/index.js scanner": i nomi degli scanner da scrivere nell'apparecchio di tipo Scanner */
async function mostraScanner() {
  const { naps2, driverScanner } = leggiConfigurazione();
  for (const nome of await elencoScanner({ naps2, driver: driverScanner })) {
    console.log(nome);
  }
}

/** "node src/index.js rt 192.168.1.201": prova del collegamento con l'RT, manda solo CLEAR (niente di fiscale) */
async function provaRt() {
  const ip = process.argv[3];
  if (!ip) {
    throw new Error('Scrivi l\'IP dell\'RT: npm run rt 192.168.1.201');
  }
  for (const r of await inviaComandi(ip, ['CLEAR'])) {
    console.log(`${r.comando} → ${r.risposta}`);
  }
}

async function avvia() {
  const config = leggiConfigurazione();
  const api = creaApi(config);
  const esecutore = creaEsecutore({
    api,
    stampaPdf,
    scansiona: (opzioni) => scansiona({ ...opzioni, naps2: config.naps2, driver: config.driverScanner }),
    inviaRt: inviaComandi,
    registro,
    cartaEtichette: config.cartaEtichette,
  });
  const dispositivi = creaInvioDispositivi({
    api,
    elencoStampanti,
    elencoScanner: () => elencoScanner({ naps2: config.naps2, driver: config.driverScanner }),
    registro,
  });
  registro.info(`Ponte ${version} avviato verso ${config.indirizzo}`);

  let ultimaConfigurazione = 0;
  let errori = 0;
  for (;;) {
    try {
      if (Date.now() - ultimaConfigurazione > config.minutiConfigurazione * 60000) {
        const { postazione, apparecchi } = await api.configurazione();
        ultimaConfigurazione = Date.now();
        registro.info(`Postazione "${postazione.nome}": ${apparecchi.map((a) => `${a.nome} (${a.tipo}) → ${a.indirizzo ?? '?'}`).join(', ') || 'nessun apparecchio'}`);
        // stampanti e scanner del PC per la tendina di bo-next (solo se cambiati); un errore qui non ferma le stampe
        await dispositivi.invia().catch((e) => registro.errore(`Invio stampanti e scanner non riuscito: ${e.message}`));
      }
      await esecutore.giro();
      if (errori > 0) {
        registro.info('bo-next di nuovo raggiungibile.');
      }
      errori = 0;
      await attendi(config.secondiLavori * 1000);
    } catch (e) {
      errori++;
      if (e.stato === 401) {
        registro.errore('Token non valido: genera un token nuovo in Impostazioni → Postazioni e scrivilo in config.json.');
      } else if (errori === 1 || errori % 30 === 0) {
        registro.errore(`bo-next non risponde: ${e.message}`);
      }
      await attendi(Math.min(30000, 2000 * errori));
    }
  }
}

if (require.main === module) {
  const comando = process.argv[2];
  const azioni = { stampanti: mostraStampanti, scanner: mostraScanner, rt: provaRt };
  (azioni[comando] ?? avvia)().catch((e) => {
    registro.errore(e.message);
    process.exit(1);
  });
}

module.exports = { avvia };
