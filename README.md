# Ponte bo-next

Programma per i PC del negozio (cassa, soppalco, portatile). Ogni 2 secondi chiede a bo-next i lavori
degli apparecchi collegati a quel PC, scarica il PDF e lo stampa sulla stampante di Windows giusta. Non
si apre nessuna finestra. Poi comunica a bo-next com'è andata.

Oggi stampa etichette e documenti A4. Lo scontrino sull'RT e lo scanner arriveranno più avanti
(`docs/stampanti-rt.md` in bo-next).

## Installazione (una volta per PC)

1. Installa Node.js 20 o successivo da nodejs.org.
2. Scarica il repository in una cartella, per esempio `C:\ponte`, e lancia `npm install`.
3. Copia `config.esempio.json` in `config.json` e completa due campi:
   - `indirizzo`: l'indirizzo di bo-next;
   - `token`: si crea in bo-next da **Impostazioni → Postazioni → Genera token**.
4. Lancia `npm run stampanti` per vedere i nomi esatti delle stampanti di Windows. In bo-next, negli
   apparecchi della postazione, scrivi questo nome nel campo dell'indirizzo.
   - **Stampante di etichette QL**: in Windows, Proprietà stampante → Avanzate → **Impostazioni
     predefinite** (valgono per tutti gli utenti, anche per il servizio) → Formato carta `62mm`,
     Lunghezza `22` mm. Il ponte chiede il formato `62mm` (`cartaEtichette` in `config.json`), ma la
     lunghezza la decide il driver (di partenza 90 mm).
5. Prova a mano con `npm start` e stampa qualcosa da bo-next. Per fermarlo premi Ctrl+C.
6. Installa il servizio, da un prompt aperto come amministratore: `npm run installa-servizio`.
   Il ponte partirà da solo a ogni accensione del PC.

Il log si trova in `log\ponte.log`.

## Aggiornare

Per aggiornare il ponte, nella sua cartella:

1. `git pull`;
2. `npm install`;
3. da Servizi di Windows, riavvia **Ponte bo-next**.

## Sviluppo

- `npm test` lancia i test (`node --test`).
- I lavori stampati, gli errori e gli esiti da reinviare sono in `src/lavori.js`.
- Le chiamate a bo-next sono in `src/api.js` (le API sono in `routes/api.php` di bo-next, prefisso `/api/v1/ponte`).
