# Run interactively on the Windows account that will run the collector.
$ErrorActionPreference = 'Stop'
if ([Environment]::OSVersion.Platform -ne 'Win32NT') { throw 'This helper requires Windows DPAPI.' }
$file = Join-Path $PSScriptRoot '.env.fred.local'
if (Test-Path -LiteralPath $file) { throw 'FRED key file already exists. Nothing was replaced.' }
# Load the security module bundled with this host before asking for a key.
Import-Module (Join-Path $PSHOME 'Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1') -ErrorAction Stop
$probe = [Security.SecureString]::new()
try {
    $probe.AppendChar('x')
    $roundTrip = Microsoft.PowerShell.Security\ConvertTo-SecureString (Microsoft.PowerShell.Security\ConvertFrom-SecureString $probe)
    try { if ($roundTrip.Length -ne 1) { throw 'Encryption check failed.' } }
    finally { $roundTrip.Dispose() }
} finally { $probe.Dispose() }
$key = Read-Host 'SFI - Paste the FRED API key here and press Enter (hidden)' -AsSecureString
try {
    if ($key.Length -eq 0) { throw 'No key entered.' }
    if (([pscredential]::new('fred',$key)).GetNetworkCredential().Password -cnotmatch '\A[a-z0-9]{32}\z') {
        throw 'Expected a 32-character lowercase FRED API key. Nothing saved.'
    }
    $encrypted = Microsoft.PowerShell.Security\ConvertFrom-SecureString -SecureString $key
    $stream = [IO.File]::Open($file, 'CreateNew', 'Write', 'None')
    try {
        $bytes = [Text.Encoding]::ASCII.GetBytes($encrypted)
        $stream.Write($bytes,0,$bytes.Length)
    } finally { $stream.Dispose() }
    Write-Host 'Saved with Windows encryption for this account and computer.'
} finally { $key.Dispose() }
