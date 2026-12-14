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
  // BOM di Blocco note e spazi copiati per sbaglio con il token: si tolgono
  const dati = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  const indirizzo = String(dati.indirizzo ?? '').trim();
  const token = String(dati.token ?? '').trim();
  if (!/^https?:\/\//.test(indirizzo)) {
    throw new Error('config.json: "indirizzo" deve iniziare con https://');
  }
  if (!token.startsWith('pst_')) {
    throw new Error('config.json: "token" mancante (Impostazioni → Postazioni → Genera token).');
  }

  return {
    indirizzo: indirizzo.replace(/\/+$/, ''),
    token,
    secondiLavori: Number(dati.secondiLavori) || 2,
    minutiConfigurazione: Number(dati.minutiConfigurazione) || 5,
    // formato carta del driver per le etichette (QL: "62mm" = rotolo continuo; o un formato su misura "62x22")
    cartaEtichette: dati.cartaEtichette || '62mm',
    // scanner: programma NAPS2 e driver di Windows (wia; twain se lo scanner non si vede con wia)
    naps2: trovaNaps2(dati.naps2),
    driverScanner: dati.driverScanner || 'wia',
  };
}

/** NAPS2.Console.exe: quello scritto in config.json se c'è, altrimenti le cartelle di installazione solite */
function trovaNaps2(configurato, esiste = fs.existsSync) {
  const candidati = [
    configurato,
    NAPS2,
    'C:\\Program Files (x86)\\NAPS2\\NAPS2.Console.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'NAPS2', 'NAPS2.Console.exe'),
  ].filter(Boolean);

  return candidati.find((file) => esiste(file)) ?? configurato ?? NAPS2;
}

module.exports = { leggiConfigurazione, trovaNaps2, CARTELLA };
