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

# NAPS2 classico (MSI da GitHub) in C:\Program Files\NAPS2: winget ha solo la versione app dello Store (MSIX), che
# finisce nella cartella protetta WindowsApps e che il servizio non riesce a lanciare
function Installa-Naps2 {
    $console = 'C:\Program Files\NAPS2\NAPS2.Console.exe'
    if (-not (Test-Path $console)) {
        Write-Host '   installo NAPS2...'
        $release = Invoke-RestMethod 'https://api.github.com/repos/cyanfish/naps2/releases/latest' -Headers @{ 'User-Agent' = 'ponte-installa' }
        $msi = $release.assets | Where-Object { $_.name -match '-win-x64\.msi$' } | Select-Object -First 1
        if (-not $msi) { throw 'Installatore MSI di NAPS2 non trovato su GitHub.' }
        $file = Join-Path $env:TEMP $msi.name
        Invoke-WebRequest $msi.browser_download_url -OutFile $file -UseBasicParsing
        $esito = Start-Process msiexec.exe -ArgumentList "/i `"$file`" /qn /norestart" -Wait -PassThru
        Remove-Item $file -Force -ErrorAction SilentlyContinue
        if (-not (Test-Path $console)) { throw "Installazione di NAPS2 non riuscita (msiexec $($esito.ExitCode))." }
        Fatto "NAPS2 $($release.tag_name) installato"
    } else {
        Fatto 'NAPS2 c''è già'
    }
    # la versione dello Store messa da una versione precedente di questo script: non serve più
    $store = Get-AppxPackage -AllUsers -Name '*NAPS2*' -ErrorAction SilentlyContinue
    if ($store) {
        $store | Remove-AppxPackage -AllUsers -ErrorAction SilentlyContinue
        Fatto 'tolta la versione di NAPS2 dello Store'
    }
}

# Utente e password giusti? Windows li prova prima di installare il servizio (accesso "di rete": il PIN non vale)
function Prova-Credenziali($utente, $dominio, $password) {
    if (-not ('PonteAccesso' -as [type])) {
        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class PonteAccesso {
    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool LogonUser(string u, string d, string p, int tipo, int provider, out IntPtr token);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    public static bool Prova(string u, string d, string p) {
        IntPtr t;
        if (!LogonUser(u, d, p, 3, 0, out t)) { return false; }
        CloseHandle(t);
        return true;
    }
}
'@
    }
    return [PonteAccesso]::Prova($utente, $dominio, $password)
}

try {
    # --- 1. programmi ---
    Passo 'Programmi (Node.js, Git, NAPS2 per lo scanner)'
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
        throw 'winget non c''è: installa "Programma di installazione app" (App Installer) dal Microsoft Store e rilancia.'
    }
    Installa-Programma 'OpenJS.NodeJS.LTS' 'Node.js' 'node'
    Installa-Programma 'Git.Git' 'Git' 'git'
    Installa-Naps2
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
    # (node-windows li mette in src\daemon, accanto a src\index.js)
    $daemon = "$Cartella\src\daemon"
    foreach ($tentativo in 1..10) {
        Remove-Item $daemon -Recurse -Force -ErrorAction SilentlyContinue
        if (-not (Test-Path $daemon)) { break }
        Start-Sleep -Seconds 2
    }
    if (Test-Path $daemon) { throw "Non riesco a cancellare $daemon`: riavvia il PC e rilancia." }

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
    Write-Host "   Utente: il nome della cartella in C:\Users (es. $env:USERNAME)."
    Write-Host '   Password: quella di Windows, NON il PIN. Se entri in Windows con un account Microsoft (email), la sua password.'
    $utente = $null; $password = $null; $dominio = $env:COMPUTERNAME
    foreach ($tentativo in 1..3) {
        $credenziali = Get-Credential -UserName $env:USERNAME -Message 'Utente e password di Windows per il servizio Ponte bo-next (non il PIN)'
        if (-not $credenziali -or -not $credenziali.GetNetworkCredential().Password) { break }
        $rete = $credenziali.GetNetworkCredential()
        $dominioScritto = if ($rete.Domain -and $rete.Domain -ne '.') { $rete.Domain } else { $env:COMPUTERNAME }
        if (Prova-Credenziali $rete.UserName $dominioScritto $rete.Password) {
            $utente = $rete.UserName; $password = $rete.Password; $dominio = $dominioScritto
            Fatto "utente e password giusti ($dominio\$utente)"
            break
        }
        Avviso "Windows non accetta utente o password (tentativo $tentativo di 3). Riprova: password di Windows, non il PIN."
    }
    if (-not $utente) {
        Avviso 'Servizio senza utente (gira come "Sistema"): le stampanti vanno, lo scanner potrebbe non vedersi.'
        Avviso 'Un utente senza password non può far girare servizi. Con la password giusta, rilancia la riga di installazione.'
    }
    $env:PONTE_UTENTE = $utente; $env:PONTE_PASSWORD = $password; $env:PONTE_DOMINIO = $dominio
    node servizio\installa.js
    $env:PONTE_PASSWORD = $null
    Start-Sleep -Seconds 8
    $stato = Get-Service | Where-Object { $_.DisplayName -eq $NomeServizio } | Select-Object -First 1
    if ($stato -and $stato.Status -eq 'Running') {
        Fatto 'servizio avviato'
    } else {
        $motivo = Get-WinEvent -LogName System -MaxEvents 30 -ErrorAction SilentlyContinue |
            Where-Object { $_.ProviderName -eq 'Service Control Manager' -and $_.Message -match 'ponte' } |
            Select-Object -First 1 -ExpandProperty Message
        Avviso 'Il servizio non risulta avviato. Windows dice:'
        if ($motivo) { Avviso "   $motivo" }
        Avviso 'Controlla in Servizi di Windows > Ponte bo-next > Proprietà > Connessione, poi Avvia.'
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
