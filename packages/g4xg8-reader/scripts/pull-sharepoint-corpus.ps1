<#
.SYNOPSIS
    Standalone SharePoint Online corpus harvester for G4xG8 Reader ML training
    (designed for managed Windows / D365 laptops using PnP.PowerShell).

.DESCRIPTION
    Authenticates interactively to SharePoint Online (no Chrome CDP relay, no Node.js,
    no Python required), searches across the target SharePoint site (plus the
    "G4xG8 Request Documents" and "G4xG8 ARI Receipts" lists, and any optional folders),
    filters out SOPs/manuals/templates, deduplicates by SHA-256, and downloads files
    directly into class-labeled folders ready for `npm run train` in packages/g4xg8-reader.

    Auth notes for managed D365 / Entra ID Windows laptops:
      - PowerShell 7+ (`pwsh`) + PnP.PowerShell v2/v3: requires an Entra ID `-ClientId`
        (Microsoft retired the legacy multi-tenant PnP Management Shell app in Sept 2024).
      - Windows PowerShell 5.1 (`powershell.exe`) + PnP.PowerShell 1.12.0: supports
        `-UseWebLogin`, which opens a normal Microsoft 365 browser sign-in window and
        needs NO custom Entra ID app registration (recommended when IT blocks app consent).

.EXAMPLE
    # 1. Dry-run audit first (lists libraries & hit counts, downloads nothing)
    powershell -ExecutionPolicy Bypass -File .\pull-sharepoint-corpus.ps1 -AuditOnly -UseWebLogin

.EXAMPLE
    # 2. Download all 11 classes using Windows PowerShell 5.1 WebLogin (no ClientId needed)
    powershell -ExecutionPolicy Bypass -File .\pull-sharepoint-corpus.ps1 -UseWebLogin -OutputDir C:\Temp\g4xg8-corpus

.EXAMPLE
    # 3. Target only the 5 currently thin classes, up to 40 files each
    powershell -ExecutionPolicy Bypass -File .\pull-sharepoint-corpus.ps1 -UseWebLogin `
        -Classes receipt,gas_receipt,dnd645,declaration,statement -MaxPerClass 40 -OutputDir C:\Temp\g4xg8-corpus

.EXAMPLE
    # 4. PowerShell 7+ with an Entra ID ClientId
    pwsh -File .\pull-sharepoint-corpus.ps1 -ClientId "<your-app-client-id>" -OutputDir C:\Temp\g4xg8-corpus

.EXAMPLE
    # 5. Also walk specific SharePoint folders directly (catches unscanned Scan_*.pdf / IMG_*.jpg)
    powershell -ExecutionPolicy Bypass -File .\pull-sharepoint-corpus.ps1 -UseWebLogin `
        -ExtraFolderPaths "/sites/ORG-03658-000-000/Shared Documents/Finance/Receipts" `
        -ExtraFolderTargetClass receipt -OutputDir C:\Temp\g4xg8-corpus
#>

[CmdletBinding()]
param(
    [string]$SiteUrl = "https://018gc.sharepoint.com/sites/ORG-03658-000-000",

    [string]$OutputDir = (Join-Path (Get-Location) "g4xg8-corpus"),

    [string]$ClientId = $env:PNP_CLIENT_ID,

    [switch]$UseWebLogin,

    [switch]$AuditOnly,

    [switch]$IncludeTest,

    [switch]$SkipRequestDocumentsList,

    [switch]$SkipSearch,

    [ValidateSet(
        "dnd645", "gc111", "cf942", "invoice", "quote",
        "receipt", "gas_receipt", "ari_sheet", "ari_invoice",
        "declaration", "statement"
    )]
    [string[]]$Classes = @(
        "dnd645", "gc111", "cf942", "invoice", "quote",
        "receipt", "gas_receipt", "ari_sheet", "ari_invoice",
        "declaration", "statement"
    ),

    [int]$MaxPerClass = 40,

    [int]$SearchCandidatesPerClass = 120,

    [int]$MaxFileSizeMB = 8,

    [bool]$IncludeImages = $true,

    [string[]]$ExtraFolderPaths = @(),

    [ValidateSet(
        "_unsorted", "dnd645", "gc111", "cf942", "invoice", "quote",
        "receipt", "gas_receipt", "ari_sheet", "ari_invoice",
        "declaration", "statement"
    )]
    [string]$ExtraFolderTargetClass = "_unsorted",

    [switch]$SkipModuleInstall
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

# Ensure TLS 1.2 for Windows PowerShell 5.1 (PSGallery + SharePoint Online)
try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
} catch {
    # Ignore on platforms where TLS 1.2+ is already managed by OS defaults
}

$SiteUrl = $SiteUrl.TrimEnd("/")
$SiteUri = [System.Uri]$SiteUrl
$SpOrigin = "$($SiteUri.Scheme)://$($SiteUri.Host)"
$MaxFileBytes = [int64]$MaxFileSizeMB * 1024 * 1024

$AllowedExts = if ($IncludeImages) {
    @(".pdf", ".jpg", ".jpeg", ".png", ".tif", ".tiff", ".webp")
} else {
    @(".pdf")
}

$ExcludePathRegex = '(?i)(handbook|directory|directive|threshold|note to file|policy|policies|sop\b|manual|guide|presentation|briefing|test mixed|test receipts|template|blank|worksheet|anx b|annex b|environmental|aircraft|salary|paystub|standing orders|sitrep|canteen|donovia|grenade|musical support|travel request|cftpo)'

# ---------------------------------------------------------------------------
# 1. Ensure PnP.PowerShell is available
# ---------------------------------------------------------------------------
function Ensure-PnPModule {
    $isPs5 = $PSVersionTable.PSVersion.Major -le 5
    $installed = Get-Module -ListAvailable -Name PnP.PowerShell | Sort-Object Version -Descending

    if (-not $installed) {
        if ($SkipModuleInstall) {
            throw "PnP.PowerShell module is not installed (and -SkipModuleInstall was set)."
        }
        Write-Host "Installing PnP.PowerShell for current user (no admin rights required)..." -ForegroundColor Cyan
        if ($isPs5) {
            # PnP.PowerShell 2.x+ requires PowerShell 7.2+; pin 1.12.0 on Windows PowerShell 5.1
            Install-Module -Name PnP.PowerShell -MaximumVersion 1.12.0 -Scope CurrentUser -Force -AllowClobber
        } else {
            Install-Module -Name PnP.PowerShell -Scope CurrentUser -Force -AllowClobber
        }
        $installed = Get-Module -ListAvailable -Name PnP.PowerShell | Sort-Object Version -Descending
    }

    if ($isPs5) {
        $compat = $installed | Where-Object { $_.Version.Major -eq 1 } | Select-Object -First 1
        if (-not $compat) {
            throw "Windows PowerShell 5.1 requires PnP.PowerShell 1.12.0. Run: Install-Module PnP.PowerShell -MaximumVersion 1.12.0 -Scope CurrentUser -Force"
        }
        Import-Module -Name PnP.PowerShell -MaximumVersion 1.99.99 -ErrorAction Stop
        return $compat.Version
    } else {
        Import-Module -Name PnP.PowerShell -ErrorAction Stop
        return ($installed | Select-Object -First 1).Version
    }
}

# ---------------------------------------------------------------------------
# 2. Connect interactively to SharePoint Online
# ---------------------------------------------------------------------------
function Connect-SharePointInteractive {
    param([version]$PnPVersion)

    $isPs5 = $PSVersionTable.PSVersion.Major -le 5
    Write-Host "Connecting to $SiteUrl (PnP.PowerShell $PnPVersion, PS $($PSVersionTable.PSVersion))..." -ForegroundColor Cyan

    if ($UseWebLogin) {
        if (-not $isPs5 -and $PnPVersion.Major -ge 2) {
            Write-Warning "-UseWebLogin is only supported on Windows PowerShell 5.1 with PnP.PowerShell 1.12.0."
            Write-Warning "Re-run with Windows PowerShell (powershell.exe) or pass -ClientId with PowerShell 7+."
        }
        Connect-PnPOnline -Url $SiteUrl -UseWebLogin
        return
    }

    if ($ClientId) {
        Connect-PnPOnline -Url $SiteUrl -ClientId $ClientId -Interactive
        return
    }

    if ($isPs5 -and $PnPVersion.Major -eq 1) {
        Write-Host "No -ClientId provided on Windows PowerShell 5.1 -> using -UseWebLogin (cookie browser sign-in)." -ForegroundColor Yellow
        Connect-PnPOnline -Url $SiteUrl -UseWebLogin
        return
    }

    Write-Warning "PnP.PowerShell $PnPVersion on PowerShell 7+ normally requires -ClientId (Entra ID app registration)."
    Write-Warning "If sign-in fails with AADSTS/ClientId error, either:"
    Write-Warning "  (a) Run this script in Windows PowerShell 5.1 with -UseWebLogin (no app registration needed), OR"
    Write-Warning "  (b) Pass -ClientId <app-id> (or set `$env:PNP_CLIENT_ID)."
    Connect-PnPOnline -Url $SiteUrl -Interactive
}

# ---------------------------------------------------------------------------
# 3. SharePoint REST helpers (compatible with PnP 1.x, 2.x, and 3.x)
# ---------------------------------------------------------------------------
function Get-Prop {
    param([object]$Obj, [string]$Name, $Default = $null)
    if ($null -eq $Obj) { return $Default }
    $p = $Obj.PSObject.Properties[$Name]
    if ($null -eq $p) { return $Default }
    return $p.Value
}

function Invoke-SpGetJson {
    param([Parameter(Mandatory = $true)][string]$Url)
    return Invoke-PnPSPRestMethod -Method Get -Url $Url
}

function Get-SpSearchCandidates {
    param(
        [Parameter(Mandatory = $true)][string]$QueryText,
        [int]$MaxRows = 120
    )

    $results = New-Object System.Collections.Generic.List[object]
    $startRow = 0
    $pageSize = 50
    $totalRows = 0

    while ($results.Count -lt $MaxRows) {
        $take = [Math]::Min($pageSize, $MaxRows - $results.Count)
        $safeQ = $QueryText.Replace("'", "''")
        $encodedQ = [System.Uri]::EscapeDataString("'$safeQ'")
        $searchUrl = "$SiteUrl/_api/search/query?querytext=$encodedQ&startrow=$startRow&rowlimit=$take&trimduplicates=false&selectproperties='Title,Path,Size,FileExtension,OriginalPath'"

        $resp = Invoke-SpGetJson -Url $searchUrl

        # Handle both odata=nometadata and odata=verbose shapes
        $primary = $null
        if ($resp.PSObject.Properties["PrimaryQueryResult"]) {
            $primary = $resp.PrimaryQueryResult
        } elseif ($resp.PSObject.Properties["d"] -and $resp.d.PSObject.Properties["query"]) {
            $primary = $resp.d.query.PrimaryQueryResult
        }
        if (-not $primary) { break }

        $rel = $primary.RelevantResults
        if (-not $rel) { break }
        $totalRows = [int]$rel.TotalRows

        $rowsObj = $rel.Table.Rows
        if ($rowsObj -and $rowsObj.PSObject.Properties["results"]) {
            $rows = @($rowsObj.results)
        } else {
            $rows = @($rowsObj)
        }
        if ($rows.Count -eq 0) { break }

        foreach ($row in $rows) {
            $cellsObj = $row.Cells
            $cells = if ($cellsObj -and $cellsObj.PSObject.Properties["results"]) { @($cellsObj.results) } else { @($cellsObj) }
            $map = @{}
            foreach ($c in $cells) {
                if ($c.Key) { $map[$c.Key] = $c.Value }
            }
            $filePath = if ($map["OriginalPath"]) { [string]$map["OriginalPath"] } else { [string]$map["Path"] }
            $sizeVal = 0L
            [void][int64]::TryParse([string]$map["Size"], [ref]$sizeVal)
            if ($filePath) {
                $results.Add([pscustomobject]@{
                    Path      = $filePath
                    Size      = $sizeVal
                    Title     = [string]$map["Title"]
                    Extension = [string]$map["FileExtension"]
                })
            }
        }

        $startRow += $rows.Count
        if ($startRow -ge $totalRows -or $rows.Count -lt $take) { break }
    }

    return [pscustomobject]@{
        TotalRows = $totalRows
        Items     = $results
    }
}

function Get-SpListItemsPaged {
    param(
        [Parameter(Mandatory = $true)][string]$ListTitle,
        [Parameter(Mandatory = $true)][string]$QueryString,
        [int]$MaxItems = 3000
    )

    $all = New-Object System.Collections.Generic.List[object]
    $escapedTitle = $ListTitle.Replace("'", "''")
    $nextUrl = "$SiteUrl/_api/web/lists/getbytitle('$escapedTitle')/items?$QueryString"

    while ($nextUrl -and $all.Count -lt $MaxItems) {
        $resp = Invoke-SpGetJson -Url $nextUrl
        $items = @()
        $nextLink = $null

        if ($resp.PSObject.Properties["value"]) {
            $items = @($resp.value)
            if ($resp.PSObject.Properties["odata.nextLink"]) { $nextLink = $resp."odata.nextLink" }
            elseif ($resp.PSObject.Properties["@odata.nextLink"]) { $nextLink = $resp."@odata.nextLink" }
        } elseif ($resp.PSObject.Properties["d"] -and $resp.d.PSObject.Properties["results"]) {
            $items = @($resp.d.results)
            if ($resp.d.PSObject.Properties["__next"]) { $nextLink = $resp.d.__next }
        }

        foreach ($it in $items) { $all.Add($it) }
        $nextUrl = $nextLink
    }

    return $all
}

function Get-FolderFilesRecursive {
    param(
        [Parameter(Mandatory = $true)][string]$FolderServerRelativeUrl,
        [int]$MaxFiles = 200
    )

    $collected = New-Object System.Collections.Generic.List[object]
    $queue = New-Object System.Collections.Generic.Queue[string]
    $queue.Enqueue($FolderServerRelativeUrl.TrimEnd("/"))

    while ($queue.Count -gt 0 -and $collected.Count -lt $MaxFiles) {
        $cur = $queue.Dequeue()
        $escaped = [System.Uri]::EscapeDataString($cur.Replace("'", "''"))

        # Files in folder
        try {
            $fResp = Invoke-SpGetJson -Url "$SiteUrl/_api/web/GetFolderByServerRelativePath(decodedurl='$escaped')/Files?`$select=Name,ServerRelativeUrl,Length"
            $files = if ($fResp.PSObject.Properties["value"]) { @($fResp.value) } elseif ($fResp.PSObject.Properties["d"]) { @($fResp.d.results) } else { @() }
            foreach ($f in $files) {
                if ($collected.Count -ge $MaxFiles) { break }
                $sizeVal = 0L
                [void][int64]::TryParse([string]$f.Length, [ref]$sizeVal)
                $collected.Add([pscustomobject]@{
                    Path = "$SpOrigin$($f.ServerRelativeUrl)"
                    Size = $sizeVal
                    Name = [string]$f.Name
                })
            }
        } catch {
            Write-Warning "Could not list files in '$cur': $($_.Exception.Message)"
        }

        # Subfolders
        try {
            $dResp = Invoke-SpGetJson -Url "$SiteUrl/_api/web/GetFolderByServerRelativePath(decodedurl='$escaped')/Folders?`$select=Name,ServerRelativeUrl"
            $dirs = if ($dResp.PSObject.Properties["value"]) { @($dResp.value) } elseif ($dResp.PSObject.Properties["d"]) { @($dResp.d.results) } else { @() }
            foreach ($d in $dirs) {
                if ($d.Name -and $d.Name -ne "Forms") {
                    $queue.Enqueue([string]$d.ServerRelativeUrl)
                }
            }
        } catch {
            # Ignore subfolder errors
        }
    }

    return $collected
}

function Map-RequestDocToClass {
    param(
        [object]$Row,
        [hashtable]$AriByDocId
    )

    $fileName = [string]$Row.FileLeafRef
    $docKind = if ($Row.PSObject.Properties["DocKind"]) { [string]$Row.DocKind } else { "" }
    $docType = if ($Row.PSObject.Properties["DocType"]) { [string]$Row.DocType } else { "" }
    $raw = "$docKind $docType $fileName".ToLowerInvariant()

    if (-not $IncludeTest -and $fileName -match '(?i)\btest\b' -and $fileName -notmatch '(?i)invoice|645|111|942') {
        return "_skip_test"
    }
    if ($fileName -match '(?i)\d{10,}\.\d{4}-\d{2}-\d{2}|bank.*statement|bmo|cfmws monthly recap') { return "statement" }
    if ($fileName -match '(?i)mbill|holman|ari\s*-\s*m\d+' -and ($fileName -match '(?i)mbill|invoice' -or $docType -match '(?i)ari invoice')) { return "ari_invoice" }
    if ($fileName -match '(?i)s34-sheet|4s23-national defence|pack-00-sheet' -or $docType -match '(?i)ari activity sheet') { return "ari_sheet" }
    if ($docType -match '(?i)ari invoice') { return "ari_invoice" }

    $rowId = [string]$Row.ID
    if ($AriByDocId.ContainsKey($rowId)) {
        $kinds = @($AriByDocId[$rowId] | ForEach-Object { ([string]$_.Kind).ToLowerInvariant() } | Where-Object { $_ } | Select-Object -Unique)
        if ($kinds.Count -eq 1 -and $kinds[0] -eq "sheet") { return "ari_sheet" }
        if ($kinds -contains "declaration" -and $kinds -notcontains "receipt") { return "declaration" }
        if ($kinds -contains "receipt" -and $kinds -notcontains "sheet") { return "gas_receipt" }
    }

    if ($raw -match 'dnd[\s_-]?645|\b645\b|\bmse\b') { return "dnd645" }
    if ($raw -match 'gc[\s_-]?111|\b111\b|\blpo\b|purchase[\s_-]?order') { return "gc111" }
    if ($raw -match '(?:cf|fc|pwgsc|tpsgc)[\s_-]?942|\b942\b|call[\s_-]?up|\bsoa\b|standing[\s_-]?offer') { return "cf942" }
    if ($raw -match 'ari[\s_-]?sheet|activity[\s_-]?sheet|service[\s_-]?card') { return "ari_sheet" }
    if ($raw -match 'ari[\s_-]?inv|mbill|holman') { return "ari_invoice" }
    if ($raw -match 'decl(?:aration)?|lost[\s_-]?receipt|stat[\s_-]?dec') { return "declaration" }
    if ($raw -match 'statement|bank|chequing|relev') { return "statement" }
    if ($raw -match 'gas[\s_-]?receipt|fuel[\s_-]?receipt|essence|esso|petro|shell|ultramar|irving|smpg') { return "gas_receipt" }
    if ($raw -match '\bquote\b|quotation|estimate|soumission|devis') { return "quote" }
    if ($raw -match '\binvoice\b|facture') { return "invoice" }
    if ($raw -match '\breceipt\b|recu') { return "receipt" }
    return "_review"
}

function Convert-UrlToServerRelative {
    param([string]$FullOrRelUrl)
    if ($FullOrRelUrl.StartsWith("/")) { return $FullOrRelUrl }
    $u = [System.Uri]$FullOrRelUrl
    return [System.Uri]::UnescapeDataString($u.AbsolutePath)
}

# ---------------------------------------------------------------------------
# 4. Search queries per ML class (PDFs + optional receipt/form images)
# ---------------------------------------------------------------------------
$pdfOnly = "filetype:pdf"
$pdfOrImg = if ($IncludeImages) { "(filetype:pdf OR filetype:jpg OR filetype:jpeg OR filetype:png)" } else { "filetype:pdf" }

$SearchQueries = [ordered]@{
    dnd645      = "path:`"$SiteUrl`" $pdfOrImg (`"DND 645`" OR `"DND645`" OR `"DND-645`" OR `"MDN 645`" OR Filename:645 OR Filename:d645 OR `"Mobile Support Equipment`")"
    gc111       = "path:`"$SiteUrl`" $pdfOnly (`"GC 111`" OR `"GC111`" OR `"GC-111`" OR `"Government of Canada Purchase Order`" OR `"Bon de commande`")"
    cf942       = "path:`"$SiteUrl`" $pdfOnly (`"942`" OR `"Call-Up Against a Standing Offer`" OR `"PWGSC-TPSGC 942`" OR (`"Call-Up`" `"Standing Offer`"))"
    invoice     = "path:`"$SiteUrl`" $pdfOnly (Title:Invoice OR Filename:Invoice OR Title:INV OR Filename:INV OR Title:Facture OR Filename:Facture) -MBILL -Holman"
    quote       = "path:`"$SiteUrl`" $pdfOnly (Title:Quote OR Filename:Quote OR Title:Quotation OR Filename:Quotation OR Title:Estimate OR Title:Soumission OR Title:Devis) -Threshold -Directive"
    receipt     = "path:`"$SiteUrl`" $pdfOrImg (receipt OR `"sales receipt`" OR `"customer copy`" OR `"transaction record`" OR `"receipts`" OR recu) -Declaration -Fuel -Esso -Petro -Shell -Gas -MBILL -Holman"
    gas_receipt = "path:`"$SiteUrl`" $pdfOrImg (SMPG OR Esso OR `"Petro-Canada`" OR Shell OR Ultramar OR Irving OR Pioneer OR `"Fuel Receipt`" OR `"Gas`" OR Holman) (receipt OR pump OR litre OR unleaded OR diesel OR fuel)"
    ari_sheet   = "path:`"$SiteUrl`" $pdfOnly (`"Service Card Activity Details`" OR `"4S23-NATIONAL DEFENCE`" OR `"S34-SHEET`")"
    ari_invoice = "path:`"$SiteUrl`" $pdfOnly (`"CAN MBILL`" OR `"ARI Financial Services`" OR (`"Holman`" `"Invoice`"))"
    declaration = "path:`"$SiteUrl`" $pdfOrImg (`"Statutory Declaration`" OR `"Lost Receipt`" OR `"In lieu of receipt`" OR `"Stat Dec`" OR `"solemnly declare`" OR `"Declaration solennelle`")"
    statement   = "path:`"$SiteUrl`" $pdfOnly (`"Banking Statement`" OR `"Account Statement`" OR `"Monthly Recap`" OR `"Opening balance`" OR `"Releve de compte`")"
}

# ---------------------------------------------------------------------------
# 5. Main execution
# ---------------------------------------------------------------------------
$pnpVersion = Ensure-PnPModule
Connect-SharePointInteractive -PnPVersion $pnpVersion

try {
    # Show visible document libraries on this site
    Write-Host "`n=== SharePoint Document Libraries on $SiteUrl ===" -ForegroundColor Cyan
    try {
        $listsResp = Invoke-SpGetJson -Url "$SiteUrl/_api/web/lists?`$filter=Hidden eq false and BaseTemplate eq 101&`$select=Title,ItemCount"
        $libs = if ($listsResp.PSObject.Properties["value"]) { @($listsResp.value) } elseif ($listsResp.PSObject.Properties["d"]) { @($listsResp.d.results) } else { @() }
        foreach ($lib in ($libs | Where-Object { [int]$_.ItemCount -gt 0 } | Sort-Object ItemCount -Descending)) {
            Write-Host ("  {0,-40} items={1}" -f $lib.Title, $lib.ItemCount)
        }
    } catch {
        Write-Warning "Could not enumerate document libraries: $($_.Exception.Message)"
    }

    # Candidate map: class -> List of candidate objects { Path, Size, Source }
    $candidatesByClass = [ordered]@{}
    foreach ($cls in $Classes) {
        $candidatesByClass[$cls] = New-Object System.Collections.Generic.List[object]
    }
    $candidatesByClass["_review"] = New-Object System.Collections.Generic.List[object]
    if ($ExtraFolderPaths.Count -gt 0 -and -not $candidatesByClass.Contains($ExtraFolderTargetClass)) {
        $candidatesByClass[$ExtraFolderTargetClass] = New-Object System.Collections.Generic.List[object]
    }

    # A. Pull labeled metadata from G4xG8 Request Documents + G4xG8 ARI Receipts
    if (-not $SkipRequestDocumentsList) {
        Write-Host "`n=== Checking 'G4xG8 Request Documents' & 'G4xG8 ARI Receipts' ===" -ForegroundColor Cyan
        $ariByDocId = @{}
        try {
            $ariRows = Get-SpListItemsPaged -ListTitle "G4xG8 ARI Receipts" -QueryString "`$select=ID,FileName,Kind,Status,DocId,IsTest&`$top=500"
            foreach ($ar in $ariRows) {
                $did = [string](Get-Prop $ar "DocId" "")
                if (-not $did) { continue }
                if (-not $ariByDocId.ContainsKey($did)) {
                    $ariByDocId[$did] = New-Object System.Collections.Generic.List[object]
                }
                $ariByDocId[$did].Add($ar)
            }
            Write-Host "  G4xG8 ARI Receipts:      $($ariRows.Count) rows"
        } catch {
            Write-Host "  G4xG8 ARI Receipts:      not found or inaccessible (skipping)" -ForegroundColor DarkGray
        }

        try {
            $reqDocs = Get-SpListItemsPaged -ListTitle "G4xG8 Request Documents" `
                -QueryString "`$select=ID,FileLeafRef,FileRef,DocType,DocKind,IsTest,File/Length&`$expand=File&`$top=500"
            $eligible = @($reqDocs | Where-Object {
                $fObj = Get-Prop $_ "File" $null
                $len = [int64](Get-Prop $fObj "Length" 0L)
                $isT = [bool](Get-Prop $_ "IsTest" $false)
                $len -gt 500 -and $len -le $MaxFileBytes -and ($IncludeTest -or -not $isT)
            })
            Write-Host "  G4xG8 Request Documents: $($reqDocs.Count) items ($($eligible.Count) eligible)"

            foreach ($doc in $eligible) {
                $leaf = [string](Get-Prop $doc "FileLeafRef" "")
                $ref = [string](Get-Prop $doc "FileRef" "")
                $fObj = Get-Prop $doc "File" $null
                $len = [int64](Get-Prop $fObj "Length" 0L)
                if (-not $leaf -or -not $ref) { continue }
                $ext = [System.IO.Path]::GetExtension($leaf).ToLowerInvariant()
                if ($AllowedExts -notcontains $ext) { continue }
                $cls = Map-RequestDocToClass -Row $doc -AriByDocId $ariByDocId
                if ($cls -eq "_skip_test") { continue }
                if ($candidatesByClass.Contains($cls)) {
                    $candidatesByClass[$cls].Add([pscustomobject]@{
                        Path   = "$SpOrigin$ref"
                        Size   = $len
                        Source = "sp-request-docs"
                    })
                }
            }
        } catch {
            Write-Host "  G4xG8 Request Documents: not found or inaccessible (skipping)" -ForegroundColor DarkGray
        }
    }

    # B. SharePoint Search per class
    if (-not $SkipSearch) {
        Write-Host "`n=== SharePoint Search Hit Counts (per class) ===" -ForegroundColor Cyan
        foreach ($cls in $Classes) {
            $q = $SearchQueries[$cls]
            try {
                $res = Get-SpSearchCandidates -QueryText $q -MaxRows $SearchCandidatesPerClass
                $kept = 0
                foreach ($item in $res.Items) {
                    $ext = [System.IO.Path]::GetExtension($item.Path).ToLowerInvariant()
                    if ($AllowedExts -notcontains $ext) { continue }
                    if ($item.Size -gt 0 -and ($item.Size -lt 500 -or $item.Size -gt $MaxFileBytes)) { continue }
                    $candidatesByClass[$cls].Add([pscustomobject]@{
                        Path   = $item.Path
                        Size   = $item.Size
                        Source = "sp-search"
                    })
                    $kept++
                }
                Write-Host ("  {0,-14} totalSearchHits={1,-5} fetched={2}" -f $cls, $res.TotalRows, $kept)
            } catch {
                Write-Warning "Search failed for class '$cls': $($_.Exception.Message)"
            }
        }
    }

    # C. Optional direct folder walk (for scanned PDFs / phone photos missed by Search)
    if ($ExtraFolderPaths.Count -gt 0) {
        Write-Host "`n=== Walking Extra SharePoint Folders -> '$ExtraFolderTargetClass' ===" -ForegroundColor Cyan
        foreach ($fp in $ExtraFolderPaths) {
            $relFolder = Convert-UrlToServerRelative -FullOrRelUrl $fp
            $folderFiles = Get-FolderFilesRecursive -FolderServerRelativeUrl $relFolder -MaxFiles ($MaxPerClass * 3)
            $kept = 0
            foreach ($ff in $folderFiles) {
                $ext = [System.IO.Path]::GetExtension($ff.Name).ToLowerInvariant()
                if ($AllowedExts -notcontains $ext) { continue }
                if ($ff.Size -gt 0 -and ($ff.Size -lt 500 -or $ff.Size -gt $MaxFileBytes)) { continue }
                $candidatesByClass[$ExtraFolderTargetClass].Add([pscustomobject]@{
                    Path   = $ff.Path
                    Size   = $ff.Size
                    Source = "sp-folder"
                })
                $kept++
            }
            Write-Host "  $relFolder -> $kept candidate files"
        }
    }

    if ($AuditOnly) {
        Write-Host "`n[AuditOnly] No files downloaded. Re-run without -AuditOnly to download into '$OutputDir'." -ForegroundColor Green
        return
    }

    # D. Download, deduplicate by SHA-256, and save into class folders
    Write-Host "`n=== Downloading into $OutputDir ===" -ForegroundColor Cyan
    New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null
    $tmpDir = Join-Path ([System.IO.Path]::GetTempPath()) ("g4xg8-sp-dl-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
    New-Item -ItemType Directory -Path $tmpDir -Force | Out-Null

    # Seed SHA-256 set with any files already in OutputDir so re-runs are incremental & idempotent
    $seenSha = New-Object "System.Collections.Generic.HashSet[string]"
    $existingFiles = Get-ChildItem -Path $OutputDir -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $AllowedExts -contains $_.Extension.ToLowerInvariant() }
    foreach ($ef in $existingFiles) {
        $h = (Get-FileHash -Path $ef.FullName -Algorithm SHA256).Hash.ToLowerInvariant().Substring(0, 16)
        [void]$seenSha.Add($h)
    }
    if ($seenSha.Count -gt 0) {
        Write-Host "  Indexed $($seenSha.Count) existing local files for incremental SHA-256 deduplication." -ForegroundColor DarkGray
    }

    $downloadedByClass = [ordered]@{}
    $skippedReasons = @{}
    $manifestDocs = New-Object System.Collections.Generic.List[object]

    function Add-Skip([string]$Reason) {
        if (-not $skippedReasons.ContainsKey($Reason)) { $skippedReasons[$Reason] = 0 }
        $skippedReasons[$Reason]++
    }

    try {
        foreach ($cls in $candidatesByClass.Keys) {
            $list = $candidatesByClass[$cls]
            if ($list.Count -eq 0) { continue }

            $clsDir = Join-Path $OutputDir $cls
            New-Item -ItemType Directory -Path $clsDir -Force | Out-Null

            $existingCount = @(Get-ChildItem -Path $clsDir -File -ErrorAction SilentlyContinue | Where-Object { $AllowedExts -contains $_.Extension.ToLowerInvariant() }).Count
            $savedNew = 0
            $seenUrls = New-Object "System.Collections.Generic.HashSet[string]"

            foreach ($cand in $list) {
                if (($existingCount + $savedNew) -ge $MaxPerClass) { break }

                $urlKey = $cand.Path.ToLowerInvariant()
                if (-not $seenUrls.Add($urlKey)) { continue }

                $serverRel = Convert-UrlToServerRelative -FullOrRelUrl $cand.Path
                $origName = [System.IO.Path]::GetFileName($serverRel)
                $ext = [System.IO.Path]::GetExtension($origName).ToLowerInvariant()

                if ($serverRel -match $ExcludePathRegex -and -not ($cls -eq "declaration" -and $origName -match '(?i)declaration|lost receipt')) {
                    Add-Skip "${cls}:excluded_path"
                    continue
                }

                $tmpName = ([guid]::NewGuid().ToString("N")) + $ext
                $tmpPath = Join-Path $tmpDir $tmpName
                try {
                    Get-PnPFile -Url $serverRel -Path $tmpDir -Filename $tmpName -AsFile -Force -ErrorAction Stop | Out-Null
                } catch {
                    Add-Skip "${cls}:download_err"
                    if (Test-Path $tmpPath) { Remove-Item -Path $tmpPath -Force -ErrorAction SilentlyContinue }
                    continue
                }

                if (-not (Test-Path $tmpPath)) {
                    Add-Skip "${cls}:empty_dl"
                    continue
                }

                $fInfo = Get-Item -Path $tmpPath
                if ($fInfo.Length -lt 500 -or $fInfo.Length -gt $MaxFileBytes) {
                    Remove-Item -Path $tmpPath -Force -ErrorAction SilentlyContinue
                    Add-Skip "${cls}:size_out_of_range"
                    continue
                }

                $sha16 = (Get-FileHash -Path $tmpPath -Algorithm SHA256).Hash.ToLowerInvariant().Substring(0, 16)
                if (-not $seenSha.Add($sha16)) {
                    Remove-Item -Path $tmpPath -Force -ErrorAction SilentlyContinue
                    Add-Skip "${cls}:dup_sha"
                    continue
                }

                $seq = $existingCount + $savedNew + 1
                $destName = "sp-{0}-{1:D3}-{2}{3}" -f $cls, $seq, $sha16, $ext
                $destPath = Join-Path $clsDir $destName
                Move-Item -Path $tmpPath -Destination $destPath -Force

                $savedNew++
                $manifestDocs.Add([pscustomobject]@{
                    id     = "sp-$cls-$sha16"
                    file   = "$cls/$destName"
                    label  = $cls
                    sha256 = $sha16
                    source = $cand.Source
                    bytes  = $fInfo.Length
                })
            }

            $downloadedByClass[$cls] = [pscustomobject]@{
                New   = $savedNew
                Total = $existingCount + $savedNew
            }
            Write-Host ("  {0,-14} +{1,-3} new (total in folder: {2})" -f $cls, $savedNew, ($existingCount + $savedNew)) -ForegroundColor Green
        }
    } finally {
        Remove-Item -Path $tmpDir -Recurse -Force -ErrorAction SilentlyContinue
    }

    # Write PII-free pull report (no original filenames or SharePoint paths saved)
    $reportPath = Join-Path $OutputDir "sp-pull-report.json"
    [pscustomobject]@{
        pulledAt  = (Get-Date).ToUniversalTime().ToString("o")
        newFiles  = $manifestDocs.Count
        byClass   = $downloadedByClass
        skipped   = $skippedReasons
        documents = $manifestDocs
    } | ConvertTo-Json -Depth 5 | Set-Content -Path $reportPath -Encoding UTF8

    Write-Host "`nDone! Downloaded $($manifestDocs.Count) new deduplicated files." -ForegroundColor Cyan
    Write-Host "Next steps:" -ForegroundColor Cyan
    Write-Host "  1. Quickly glance through '$OutputDir\receipt', 'gas_receipt', and '_review' to move/delete any misfiled docs."
    Write-Host "  2. Copy the class subfolders into your Mac repo's packages/g4xg8-reader/data/corpus/ (existing files are preserved)."
    Write-Host "  3. Run: npm run train:all && npm run build && npm test && npm run deploy:sp"
} finally {
    Disconnect-PnPOnline -ErrorAction SilentlyContinue
}
