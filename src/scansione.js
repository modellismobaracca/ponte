'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const NAPS2 = 'C:\\Program Files\\NAPS2\\NAPS2.Console.exe';

/**
 * Opzioni di NAPS2.Console (https://www.naps2.com/doc/command-line): una pagina dal vetro, area A4, 300 dpi,
 * grigio o colori, foglio raddrizzato (--deskew), JPG. NAPS2 non toglie i bordi: si ritaglia in bo-next.
 * dispositivo = nome dello scanner (anche solo una parte), scritto nell'apparecchio in bo-next.
 */
function argomentiNaps2({ file, dispositivo, colore = 'gray', driver = 'wia' }) {
  return [
    '-o', file, '-f', '--noprofile',
    '--driver', driver, '--device', dispositivo,
    '--source', 'glass', '--pagesize', 'a4', '--dpi', '300',
    '--bitdepth', colore === 'color' ? 'color' : 'gray',
    '--deskew', '--jpegquality', '85',
  ];
}

function lancia(programma, argomenti, secondi) {
  return new Promise((fatto, errore) => {
    execFile(programma, argomenti, { windowsHide: true, timeout: secondi * 1000 }, (e, uscita, uscitaErrori) => {
      if (e) {
        const dettaglio = String(uscitaErrori || uscita || '').trim().split(/\r?\n/).pop();
        errore(new Error(e.code === 'ENOENT' ? `NAPS2 non trovato in ${programma}: installalo da naps2.com` : `NAPS2: ${dettaglio || e.message}`));

        return;
      }
      fatto(String(uscita));
    });
  });
}

/** Acquisisce una pagina e la restituisce come Buffer JPG (il file temporaneo si cancella sempre) */
async function scansiona({ dispositivo, colore, naps2 = NAPS2, driver = 'wia', esegui = lancia }) {
  const file = path.join(os.tmpdir(), `ponte-scansione-${process.pid}-${Date.now()}.jpg`);
  try {
    await esegui(naps2, argomentiNaps2({ file, dispositivo, colore, driver }), 90);
    if (!fs.existsSync(file)) {
      throw new Error('NAPS2 non ha prodotto la pagina: lo scanner è collegato e acceso?');
    }

    return fs.readFileSync(file);
  } finally {
    fs.rmSync(file, { force: true });
  }
}

/** "npm run scanner": i nomi degli scanner da scrivere nell'apparecchio in bo-next */
async function elencoScanner({ naps2 = NAPS2, driver = 'wia' } = {}) {
  const uscita = await lancia(naps2, ['--listdevices', '--driver', driver], 30);

  return uscita.split(/\r?\n/).map((r) => r.trim()).filter(Boolean);
}

module.exports = { scansiona, elencoScanner, argomentiNaps2, NAPS2 };
