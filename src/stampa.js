'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/**
 * Stampa di un PDF su una stampante di Windows, senza finestre (pdf-to-printer usa SumatraPDF).
 * Etichette: "noscale" (il PDF è già della misura dell'etichetta); documenti A4: "shrink" (riduce solo se serve).
 * carta: nome del formato del driver (QL: "62mm" = rotolo continuo 62 mm); senza, quello predefinito del driver.
 */
async function stampaPdf(contenuto, { stampante, copie = 1, scala = 'noscale', carta = null }) {
  const { print } = require('pdf-to-printer');
  const file = path.join(os.tmpdir(), `ponte-${process.pid}-${Date.now()}.pdf`);
  fs.writeFileSync(file, contenuto);
  try {
    const opzioni = { printer: stampante, copies: Math.max(1, Math.min(20, copie)), scale: scala };
    if (carta) {
      // etichette: formato del driver e niente rotazione automatica (la pagina 62 × 22 è più larga che alta e
      // SumatraPDF la girerebbe per farla stare sul rotolo "in verticale")
      opzioni.paperSize = carta;
      opzioni.orientation = 'portrait';
    }
    await print(file, opzioni);
  } finally {
    fs.rmSync(file, { force: true });
  }
}

/**
 * Nomi delle stampanti di Windows, da scrivere negli apparecchi della postazione in bo-next.
 * Chiesti a Windows (Win32_Printer): getPrinters() di pdf-to-printer si rompe su alcuni PC.
 */
async function elencoStampanti() {
  const { execFile } = require('node:child_process');
  const comando = '[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-CimInstance Win32_Printer | Select-Object Name, Default | ConvertTo-Json';
  const uscita = await new Promise((fatto, errore) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', comando], { windowsHide: true }, (e, testo) => (e ? errore(e) : fatto(testo)));
  });
  const elenco = uscita.trim() === '' ? [] : [].concat(JSON.parse(uscita));

  return elenco.map((s) => ({ nome: s.Name, predefinita: Boolean(s.Default) }));
}

module.exports = { stampaPdf, elencoStampanti };
