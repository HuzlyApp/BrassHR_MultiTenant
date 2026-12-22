param([int]$Start = 0, [int]$Count = 1000, [string]$RouteFile = '', [string]$OutputFile = 'docs/performance-audit/runtime-admin-routes.jsonl')
$ErrorActionPreference = 'Stop'
$auditRoot = (Get-Location).Path
$inventory = Get-Content -LiteralPath (Join-Path $auditRoot 'docs/performance-audit/current-route-source-evidence.json') -Raw | ConvertFrom-Json
$routeList = if ($RouteFile) { @(Get-Content -LiteralPath (Join-Path $auditRoot $RouteFile) -Raw | ConvertFrom-Json) } else { @($inventory.routes | Where-Object { $_.kind -eq 'page' -and $_.route.StartsWith('/admin_recruiter/') -and !$_.route.Contains('[') } | ForEach-Object { $_.route } | Sort-Object -Unique) }
$outputPath = Join-Path $auditRoot $OutputFile
for ($index = $Start; $index -lt [Math]::Min($routeList.Count, $Start + $Count); $index++) {
  $routeLiteral = $routeList[$index]
  $browserCode = @"
async (page) => {
  const route = '$routeLiteral';
  const started = Date.now();
  try {
    const response = await page.goto('https://brasshr-devmode.vercel.app' + route, {waitUntil:'domcontentloaded',timeout:20000});
    await page.waitForLoadState('networkidle',{timeout:2500}).catch(()=>{});
    return {route,status:response.status(),finalPath:new URL(page.url()).pathname,settledMs:Date.now()-started,
      login:await page.getByRole('heading',{name:/Welcome to Zippy Corp/}).count(),
      resources:await page.evaluate(()=>performance.getEntriesByType('resource').filter(x=>x.name.includes('/api/')).map(x=>({path:new URL(x.name).pathname,status:x.responseStatus,ms:Math.round(x.duration),bytes:x.transferSize}))),
      links:await page.locator('a[href]').evaluateAll(es=>[...new Set(es.map(e=>e.getAttribute('href')))].filter(x=>x?.startsWith('/')))};
  } catch (error) { return {route,error:error.message.slice(0,180)}; }
}
"@
  [System.IO.File]::WriteAllText((Join-Path $auditRoot 'output/playwright/route-probe.js'), $browserCode)
  & node --check (Join-Path $auditRoot 'output/playwright/route-probe.js')
  if ($LASTEXITCODE -ne 0) { throw 'Invalid browser probe source' }
  $rawResult = (& npx --package @playwright/cli playwright-cli -s=brass-perf run-code --filename output/playwright/route-probe.js 2>&1 | Out-String).Replace("`r`n", "`n")
  if ($rawResult.Contains("### Result`n")) {
    $json = $rawResult.Split(@("### Result`n"),[StringSplitOptions]::None)[1].Split(@("`n###"),[StringSplitOptions]::None)[0].Trim()
    Add-Content -LiteralPath $outputPath -Value $json -Encoding UTF8
    Write-Output ("{0}/{1}: {2}" -f ($index+1), $routeList.Count, $routeList[$index])
  } else {
    $failed = @{route=$routeList[$index];error='Browser harness did not return a result';detail=$rawResult.Substring(0,[Math]::Min(300,$rawResult.Length))} | ConvertTo-Json -Compress
    Add-Content -LiteralPath $outputPath -Value $failed -Encoding UTF8
  }
}
