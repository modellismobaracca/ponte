'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { CARTELLA } = require('./config');

const CARTELLA_LOG = path.join(CARTELLA, 'log');
const FILE = path.join(CARTELLA_LOG, 'ponte.log');
const MASSIMO = 2 * 1024 * 1024; // oltre 2 MB il file diventa ponte.log.1 (uno solo di scorta)

/** Riga nel log (log/ponte.log) e sulla console: "2026-12-10 18:30:00 [info] testo" */
function scrivi(livello, testo) {
  const ora = new Date().toLocaleString('sv-SE');
  const riga = `${ora} [${livello}] ${testo}`;
  (livello === 'errore' ? console.error : console.log)(riga);
  try {
    fs.mkdirSync(CARTELLA_LOG, { recursive: true });
    if (fs.existsSync(FILE) && fs.statSync(FILE).size > MASSIMO) {
      fs.renameSync(FILE, `${FILE}.1`);
    }
    fs.appendFileSync(FILE, `${riga}\n`);
  } catch {
    // il log non deve mai fermare le stampe
  }
}

module.exports = {
  info: (testo) => scrivi('info', testo),
  errore: (testo) => scrivi('errore', testo),
};
