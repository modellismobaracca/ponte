'use strict';

// Toglie il servizio di Windows "Ponte bo-next" (prompt come amministratore): npm run disinstalla-servizio
const path = require('node:path');
const { Service } = require('node-windows');

const servizio = new Service({
  name: 'Ponte bo-next',
  script: path.join(__dirname, '..', 'src', 'index.js'),
});

servizio.on('uninstall', () => console.log('Servizio "Ponte bo-next" tolto.'));
servizio.on('error', (e) => console.error(e));
servizio.uninstall();
