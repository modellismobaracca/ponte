# Ponte bo-next

Programma per i PC del negozio a cui sono collegati stampanti, scanner o RT. Ogni 2 secondi chiede a bo-next
i lavori degli apparecchi di quel PC, scarica il PDF e lo stampa sulla stampante di Windows giusta (o acquisisce
dallo scanner). Non si apre nessuna finestra. Poi comunica a bo-next com'è andata.

Stampa etichette e documenti A4, acquisisce dallo scanner e manda gli scontrini all'RT Ditron in rete
(protocollo in `docs/stampanti-rt.md` di bo-next).

**Un PC senza apparecchi (es. il portatile) non ha bisogno del ponte**: in bo-next basta una postazione di tipo
"Tablet / solo cassa", che stampa sugli apparecchi degli altri PC.

## Installazione e aggiornamento (una riga per PC)

1. In bo-next, **Impostazioni → Postazioni**: crea la postazione del PC (es. "PC cassa") e **Genera token**.
2. Sul PC apri PowerShell (non serve come amministratore: i permessi li chiede da solo) e incolla:

   ```
   irm https://raw.githubusercontent.com/modellismobaracca/ponte/main/installa.ps1 | iex
   ```

   Lo script installa Node.js, Git e NAPS2 (se mancano), scarica il ponte in `C:\ponte`, chiede indirizzo di
   bo-next e token (solo la prima volta), installa il servizio **Ponte bo-next** con l'utente di Windows del PC
   (chiede la password: serve per lo scanner) e mostra stampanti e scanner trovati.
3. In bo-next, nella postazione, aggiungi gli apparecchi: nella colonna "Stampante Windows / IP" c'è la
   **tendina con le stampanti e gli scanner del PC** (il ponte li manda all'avvio e ogni 5 minuti, se cambiano).
   RT: indirizzo IP scritto a mano.

**Aggiornare** il ponte: rilancia la stessa riga. Quello che c'è già viene saltato; `config.json` resta.

A mano restano solo i driver delle stampanti:

- **Brother** (QL, DCP, HL): driver dal sito Brother (support.brother.com), prima di lanciare la riga.
- **Stampante di etichette QL**: in Windows, Proprietà stampante → Avanzate → **Impostazioni predefinite**
  (valgono per tutti gli utenti, anche per il servizio) → Formato carta `62mm`, Lunghezza `22` mm. Il ponte
  chiede il formato `62mm` (`cartaEtichette` in `config.json`), ma la lunghezza la decide il driver.

Il log si trova in `C:\ponte\log\ponte.log`.

## Scanner

- Il ponte usa NAPS2 (installato dallo script in `C:\Program Files\NAPS2`; altrove: percorso di
  `NAPS2.Console.exe` in `config.json`, chiave `naps2`).
- Se lo scanner non compare nella tendina, prova il driver TWAIN: `"driverScanner": "twain"` in `config.json`,
  poi rilancia la riga di installazione.
- Da una scheda movimento: Documenti → **Scansiona** → Scansiona una pagina. Il ponte acquisisce dal vetro
  (A4, 300 dpi, foglio raddrizzato) e manda la pagina a bo-next; per più pagine si ripete. Il PDF lo crea bo-next.
- Lo scanner si vede solo se il servizio gira con l'utente del PC (Servizi di Windows → **Ponte bo-next** →
  Proprietà → Connessione). Lo script lo imposta già; un utente senza password non può far girare servizi.

## RT (scontrino)

- Collegamento diretto in rete, come Easyfatt: niente driver da installare. Nella postazione l'apparecchio di tipo
  RT ha come indirizzo l'IP della cassa (es. `192.168.1.201`; altra porta: `192.168.1.201:443`).
- Prova del collegamento: `npm run rt 192.168.1.201`. Manda solo `CLEAR`, quindi non stampa niente di fiscale; deve
  rispondere `CLEAR → OK.`
- I comandi dello scontrino li prepara bo-next: il ponte li manda all'RT e riporta la risposta riga per riga. Uno
  scontrino non si manda mai due volte: se i comandi sono partiti e la risposta non arriva, in bo-next resta
  **da verificare** e lo controlla chi è in cassa.
- I manuali Ditron (WinEcrCom, concessi ai rivenditori) restano in `docs/ditron/` solo sul PC: la cartella è esclusa
  da git perché il repo è pubblico.

## Installazione a mano (se lo script non si può usare)

1. Node.js 20 o successivo da nodejs.org; il repository in `C:\ponte`; `npm install`.
2. Copia `config.esempio.json` in `config.json`: `indirizzo` (bo-next) e `token` (Impostazioni → Postazioni).
3. `npm run stampanti` e `npm run scanner` mostrano i nomi; `npm start` per una prova (Ctrl+C per fermarlo).
4. Da un prompt come amministratore: `npm run installa-servizio`.

## Sviluppo

- `npm test` lancia i test (`node --test`).
- I lavori stampati, gli errori e gli esiti da reinviare sono in `src/lavori.js`; stampanti e scanner mandati a
  bo-next in `src/dispositivi.js`.
- Le chiamate a bo-next sono in `src/api.js` (le API sono in `routes/api.php` di bo-next, prefisso `/api/v1/ponte`).
