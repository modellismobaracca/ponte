'use strict';

// Installa il ponte come servizio di Windows ("Ponte bo-next"): parte all'accensione del PC e si riavvia da solo.
// Da lanciare una volta, da un prompt aperto come amministratore: npm run installa-servizio
const path = require('node:path');
const { Service } = require('node-windows');
const { leggiConfigurazione } = require('../src/config');

leggiConfigurazione(); // prima di installare: config.json deve esserci ed essere giusto

const servizio = new Service({
  name: 'Ponte bo-next',
  description: 'Stampa etichette e documenti di bo-next sulle stampanti di questo PC.',
  script: path.join(__dirname, '..', 'src', 'index.js'),
  workingDirectory: path.join(__dirname, '..'),
  wait: 5,
  grow: 0.5,
  maxRestarts: 100,
});

servizio.on('install', () => {
  servizio.start();
  console.log('Servizio "Ponte bo-next" installato e avviato. Log in log\\ponte.log');
});
servizio.on('alreadyinstalled', () => console.log('Il servizio c\'è già: per aggiornarlo npm run disinstalla-servizio e poi di nuovo installa.'));
servizio.on('error', (e) => console.error(e));
servizio.install();
