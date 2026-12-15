param(
    [Parameter(Mandatory)]
    [ValidateSet('world_bank','eia')]
    [string]$Provider
)

# Run in a dedicated PowerShell process under the Windows account that encrypted the secrets.
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
try {
    $workerFile = '.env.world-bank.local'
    $secret = Get-Content -LiteralPath $workerFile | ConvertTo-SecureString
    $credential = [pscredential]::new('sfi_wdi_worker.hwvzpsgusxnbdgcffgcw', $secret)
    $ca = [uri]::EscapeDataString((Resolve-Path -LiteralPath '../../.env.supabase-ca.pem').Path)
    $password = [uri]::EscapeDataString($credential.GetNetworkCredential().Password)
    $env:COLLECTOR_DATABASE_URL = "postgresql://$($credential.UserName):$password@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=verify-full&sslrootcert=$ca"
    $env:PYTHONPATH = Join-Path $PSScriptRoot 'src'
    $env:EIA_API_KEY = $null
    if ($Provider -eq 'eia') {
        $key = Get-Content -LiteralPath '.env.eia.local' | ConvertTo-SecureString
        $env:EIA_API_KEY = ([pscredential]::new('eia',$key)).GetNetworkCredential().Password.Trim()
        $env:SFI_EIA_ENABLED = '1'
    } else {
        $env:SFI_WORLD_BANK_ENABLED = '1'
    }
    & .\.venv\Scripts\sfi-collect.exe $Provider --trigger scheduled
    exit $LASTEXITCODE
} catch {
    [Console]::Error.WriteLine("Scheduled $Provider refresh failed. Check local credentials and connectivity.")
    exit 1
} finally {
    $env:COLLECTOR_DATABASE_URL = $null
    $env:EIA_API_KEY = $null
}
