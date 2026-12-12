'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { NAPS2 } = require('./scansione');

const CARTELLA = path.resolve(__dirname, '..');

/**
 * Legge config.json accanto a package.json (copiato da config.esempio.json).
 * indirizzo = bo-next senza "/" finale, token = quello della postazione.
 */
function leggiConfigurazione(file = path.join(CARTELLA, 'config.json')) {
  if (!fs.existsSync(file)) {
    throw new Error(`Manca ${file}: copia config.esempio.json in config.json e scrivi indirizzo e token.`);
  }
  const dati = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!dati.indirizzo || !/^https?:\/\//.test(dati.indirizzo)) {
    throw new Error('config.json: "indirizzo" deve iniziare con https://');
  }
  if (!dati.token || !String(dati.token).startsWith('pst_')) {
    throw new Error('config.json: "token" mancante (Impostazioni → Postazioni → Genera token).');
  }

  return {
    indirizzo: dati.indirizzo.replace(/\/+$/, ''),
    token: String(dati.token),
    secondiLavori: Number(dati.secondiLavori) || 2,
    minutiConfigurazione: Number(dati.minutiConfigurazione) || 5,
    // formato carta del driver per le etichette (QL: "62mm" = rotolo continuo; o un formato su misura "62x22")
    cartaEtichette: dati.cartaEtichette || '62mm',
    // scanner: programma NAPS2 e driver di Windows (wia; twain se lo scanner non si vede con wia)
    naps2: dati.naps2 || NAPS2,
    driverScanner: dati.driverScanner || 'wia',
  };
}

module.exports = { leggiConfigurazione, CARTELLA };
