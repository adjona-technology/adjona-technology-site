param([string]$Zip)

$repo = "C:\Projects\adjona-technology-site"

if (-not $Zip) {
    $Zip = (Get-ChildItem "$HOME\Downloads\adjona-*.zip" |
            Sort-Object LastWriteTime -Descending |
            Select-Object -First 1).FullName
}
if (-not $Zip) { Write-Host "No adjona zip found in Downloads."; exit 1 }

Write-Host "Using: $Zip"
Set-Location $repo
git pull --rebase
Expand-Archive $Zip -DestinationPath $repo -Force

git status --short
git diff --stat
$msg = Read-Host "Commit message (leave blank to cancel)"
if (-not $msg) { Write-Host "Cancelled. Nothing committed."; exit 0 }

git add -A
git commit -m $msg
git push
Write-Host "Pushed. Wait for the green tick in GitHub Actions, then purge Cloudflare."
