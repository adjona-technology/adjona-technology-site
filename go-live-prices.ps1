# Adjona: publish the prices page
# 1. Copies prices.html and the redirecting picker-test.html into the site
# 2. Adds a "Prices" link after "Solution Packages" in the navigation of every other page
# 3. Adds prices.html to sitemap.xml if there is one
# Nothing is committed. Check git status and the pages, then commit and push yourself.

$zip  = "$env:USERPROFILE\Downloads\adjona-prices-go-live.zip"
$repo = "C:\Projects\adjona-technology-site"

Expand-Archive -Path $zip -DestinationPath $repo -Force

$link = '<li><a href="prices.html">Prices</a></li>'
$pattern = '(<li><a href="packages\.html"[^>]*>Solution Packages</a></li>)'
$changed = @()

Get-ChildItem $repo -Filter *.html | Where-Object { $_.Name -notin @('prices.html','picker-test.html') } | ForEach-Object {
    $text = [System.IO.File]::ReadAllText($_.FullName)
    if ($text -match $pattern -and $text -notmatch 'href="prices\.html"') {
        $new = [regex]::Replace($text, $pattern, "`$1`r`n    $link", 1)
        [System.IO.File]::WriteAllText($_.FullName, $new, (New-Object System.Text.UTF8Encoding($false)))
        $changed += $_.Name
    }
}
"Navigation updated in $($changed.Count) pages:"
$changed

$sitemap = Join-Path $repo 'sitemap.xml'
if (Test-Path $sitemap) {
    $sm = [System.IO.File]::ReadAllText($sitemap)
    if ($sm -notmatch 'prices\.html') {
        $entry = "  <url><loc>https://adjona.com/prices.html</loc><lastmod>$(Get-Date -Format yyyy-MM-dd)</lastmod></url>`r`n</urlset>"
        $sm = $sm -replace '</urlset>', $entry
        [System.IO.File]::WriteAllText($sitemap, $sm, (New-Object System.Text.UTF8Encoding($false)))
        "sitemap.xml: prices.html added"
    }
} else { "No sitemap.xml found" }

Set-Location $repo
git status --short
