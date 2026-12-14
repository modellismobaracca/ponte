# Installa o aggiorna il ponte di bo-next su questo PC, tutto in una volta.
# In PowerShell (anche non da amministratore: si chiede da solo i permessi):
#   irm https://raw.githubusercontent.com/modellismobaracca/ponte/main/installa.ps1 | iex
# Rilanciato su un PC che ha già il ponte, lo aggiorna (pull, npm install, riavvio del servizio).

$ErrorActionPreference = 'Stop'
$Indirizzo = 'https://raw.githubusercontent.com/modellismobaracca/ponte/main/installa.ps1'
$Repo = 'https://github.com/modellismobaracca/ponte.git'
$Cartella = 'C:\ponte'
$NomeServizio = 'Ponte bo-next'

function Passo($testo) { Write-Host "`n== $testo" -ForegroundColor Cyan }
function Fatto($testo) { Write-Host "   $testo" -ForegroundColor Green }
function Avviso($testo) { Write-Host "   $testo" -ForegroundColor Yellow }

# --- amministratore: se non lo è, si riapre da solo come amministratore ---
$principale = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principale.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Write-Host 'Servono i permessi di amministratore: si apre una nuova finestra (rispondi Sì).'
    Start-Process powershell.exe -Verb RunAs -ArgumentList "-NoExit -NoProfile -ExecutionPolicy Bypass -Command `"irm $Indirizzo | iex`""
    return
}

function Aggiorna-Path {
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}

function Installa-Programma($id, $nome, $comando) {
    if ($comando -and (Get-Command $comando -ErrorAction SilentlyContinue)) { Fatto "$nome c'è già"; return }
    winget list --id $id -e --accept-source-agreements *> $null
    if ($LASTEXITCODE -eq 0) { Fatto "$nome c'è già"; return }
    Write-Host "   installo $nome..."
    winget install --id $id -e --silent --accept-source-agreements --accept-package-agreements
    if ($LASTEXITCODE -ne 0) { throw "Installazione di $nome non riuscita (winget $LASTEXITCODE)." }
    Fatto "$nome installato"
}

try {
    # --- 1. programmi ---
    Passo 'Programmi (Node.js, Git, NAPS2 per lo scanner)'
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
        throw 'winget non c''è: installa "Programma di installazione app" (App Installer) dal Microsoft Store e rilancia.'
    }
    Installa-Programma 'OpenJS.NodeJS.LTS' 'Node.js' 'node'
    Installa-Programma 'Git.Git' 'Git' 'git'
    if (Test-Path 'C:\Program Files\NAPS2\NAPS2.Console.exe') { Fatto 'NAPS2 c''è già' } else { Installa-Programma 'Cyanfish.NAPS2' 'NAPS2' $null }
    Aggiorna-Path

    # --- 2. servizio vecchio: si ferma e si toglie (la cartella può essere diversa da C:\ponte) ---
    Passo 'Servizio'
    $vecchiaCartella = $null
    $servizio = Get-CimInstance Win32_Service | Where-Object { $_.DisplayName -eq $NomeServizio } | Select-Object -First 1
    if ($servizio) {
        $exe = ($servizio.PathName -replace '"', '').Trim()
        $vecchiaCartella = Split-Path (Split-Path (Split-Path $exe -Parent) -Parent) -Parent
        Stop-Service -Name $servizio.Name -Force -ErrorAction SilentlyContinue
        sc.exe delete $servizio.Name | Out-Null
        Start-Sleep -Seconds 2
        Fatto "servizio vecchio fermato e tolto ($vecchiaCartella)"
    } else {
        Fatto 'nessun servizio da togliere'
    }

    # --- 3. codice del ponte ---
    Passo "Ponte in $Cartella"
    if (Test-Path "$Cartella\.git") {
        git -C $Cartella pull --ff-only
        if ($LASTEXITCODE -ne 0) { throw 'git pull non riuscito: ci sono modifiche a mano in C:\ponte?' }
        Fatto 'aggiornato'
    } else {
        git clone $Repo $Cartella
        if ($LASTEXITCODE -ne 0) { throw 'Download del ponte non riuscito.' }
        Fatto 'scaricato'
    }
    # config.json di un'installazione in un'altra cartella: si porta qui
    if ($vecchiaCartella -and ($vecchiaCartella -ne $Cartella) -and (Test-Path "$vecchiaCartella\config.json") -and -not (Test-Path "$Cartella\config.json")) {
        Copy-Item "$vecchiaCartella\config.json" "$Cartella\config.json"
        Fatto "config.json copiato da $vecchiaCartella"
    }
    Push-Location $Cartella
    npm.cmd install --omit=dev --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'npm install non riuscito.' }
    # file del servizio tolto: se restano, node-windows crede che sia ancora installato (il .exe si libera dopo qualche secondo)
    foreach ($tentativo in 1..10) {
        Remove-Item "$Cartella\servizio\daemon" -Recurse -Force -ErrorAction SilentlyContinue
        if (-not (Test-Path "$Cartella\servizio\daemon")) { break }
        Start-Sleep -Seconds 2
    }
    if (Test-Path "$Cartella\servizio\daemon") { throw "Non riesco a cancellare $Cartella\servizio\daemon: riavvia il PC e rilancia." }

    # --- 4. config.json ---
    Passo 'Collegamento a bo-next'
    if (Test-Path "$Cartella\config.json") {
        Fatto 'config.json c''è già: lo tengo'
    } else {
        $indirizzoBo = (Read-Host '   Indirizzo di bo-next (es. https://...cloudwaysapps.com)').Trim().TrimEnd('/')
        $token = (Read-Host '   Token della postazione (bo-next: Impostazioni > Postazioni > Genera token)').Trim()
        if ($indirizzoBo -notmatch '^https?://') { throw 'L''indirizzo deve iniziare con https://' }
        if (-not $token.StartsWith('pst_')) { throw 'Il token inizia con pst_: copialo di nuovo da bo-next.' }
        $config = Get-Content "$Cartella\config.esempio.json" -Raw -Encoding UTF8 | ConvertFrom-Json
        $config.indirizzo = $indirizzoBo
        $config.token = $token
        # UTF-8 senza BOM
        [IO.File]::WriteAllText("$Cartella\config.json", ($config | ConvertTo-Json), (New-Object Text.UTF8Encoding($false)))
        Fatto 'config.json scritto'
    }

    # --- 5. servizio con l'utente del PC (gli scanner si vedono solo così) ---
    Passo 'Servizio di Windows'
    Write-Host '   Il ponte gira come servizio con l''utente di Windows di questo PC (serve per lo scanner).'
    Write-Host "   Utente: il nome della cartella in C:\Users (es. $env:USERNAME). Password: quella di accesso a Windows."
    $credenziali = Get-Credential -UserName $env:USERNAME -Message 'Utente e password di Windows per il servizio Ponte bo-next'
    $utente = $null; $password = $null; $dominio = $env:COMPUTERNAME
    if ($credenziali -and $credenziali.GetNetworkCredential().Password) {
        $utente = $credenziali.GetNetworkCredential().UserName
        $password = $credenziali.GetNetworkCredential().Password
        if ($credenziali.UserName -match '^(.+)\\(.+)$' -and $Matches[1] -ne '.') { $dominio = $Matches[1] }
    } else {
        Avviso 'Senza password il servizio gira come "Sistema": stampanti ok, lo scanner potrebbe non vedersi.'
        Avviso 'Un utente senza password non può far girare servizi: mettine una e rilancia l''installazione.'
    }
    $env:PONTE_UTENTE = $utente; $env:PONTE_PASSWORD = $password; $env:PONTE_DOMINIO = $dominio
    node servizio\installa.js
    $env:PONTE_PASSWORD = $null
    Start-Sleep -Seconds 8
    $stato = Get-Service | Where-Object { $_.DisplayName -eq $NomeServizio } | Select-Object -First 1
    if ($stato -and $stato.Status -eq 'Running') {
        Fatto 'servizio avviato'
    } else {
        Avviso 'Il servizio non risulta avviato: password sbagliata? Controlla in Servizi di Windows > Ponte bo-next > Connessione.'
    }

    # --- 6. cosa c'è su questo PC ---
    Passo 'Stampanti di Windows'
    node src\index.js stampanti
    Passo 'Scanner'
    node src\index.js scanner
    Pop-Location

    Write-Host "`nFatto. In bo-next, Impostazioni > Postazioni: questi nomi sono nella tendina degli apparecchi (entro 5 minuti)." -ForegroundColor Green
    Write-Host "Log del ponte: $Cartella\log\ponte.log"
} catch {
    Write-Host "`nERRORE: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host 'Correggi e rilancia la stessa riga: quello che è già fatto viene saltato.'
}
