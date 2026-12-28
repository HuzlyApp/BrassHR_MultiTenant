param([int]$Start = 0, [int]$Count = 1000, [ValidateRange(1, 10)][int]$BatchSize = 4, [ValidateRange(0, 60000)][int]$ContentTimeoutMs = 0, [string]$RouteFile = '', [string]$OutputFile = 'docs/performance-audit/runtime-admin-routes.jsonl')
$ErrorActionPreference = 'Stop'
$auditRoot = (Get-Location).Path
$inventory = Get-Content -LiteralPath (Join-Path $auditRoot 'docs/performance-audit/current-route-source-evidence.json') -Raw | ConvertFrom-Json
$routeList = @(if ($RouteFile) { @(Get-Content -LiteralPath (Join-Path $auditRoot $RouteFile) -Raw | ConvertFrom-Json) } else { @($inventory.routes | Where-Object { $_.kind -eq 'page' -and $_.route.StartsWith('/admin_recruiter/') -and !$_.route.Contains('[') } | ForEach-Object { $_.route } | Sort-Object -Unique) })
$outputPath = Join-Path $auditRoot $OutputFile
for ($index = $Start; $index -lt [Math]::Min($routeList.Count, $Start + $Count); $index += $BatchSize) {
  $batchEnd = [Math]::Min($routeList.Count, [Math]::Min($Start + $Count, $index + $BatchSize))
  $routesLiteral = ConvertTo-Json -InputObject @($routeList[$index..($batchEnd - 1)]) -Compress
  $browserCode = @"
async (page) => {
  const routes = $routesLiteral;
  async function probe(route) {
  const started = Date.now();
  const pending = new Map();
  const requests = [];
  const errors = [];
  const pathOf = request => {
    const url = new URL(request.url());
    return {path:url.pathname,view:url.searchParams.get('view'),tab:url.searchParams.get('tab')};
  };
  const onRequest = request => { if (new URL(request.url()).pathname.startsWith('/api/')) pending.set(request,Date.now()); };
  const onFinished = async request => {
    const began = pending.get(request);
    if (began === undefined) return;
    pending.delete(request);
    const response = await request.response().catch(()=>null);
    requests.push({...pathOf(request),status:response?.status() ?? null,ms:Date.now()-began,failed:request.failure()?.errorText ?? null});
  };
  const onError = error => errors.push(error.message.slice(0,180));
  page.on('request',onRequest);
  page.on('requestfinished',onFinished);
  page.on('requestfailed',onFinished);
  page.on('pageerror',onError);
  try {
    const response = await page.goto('https://brasshr-devmode.vercel.app' + route, {waitUntil:'domcontentloaded',timeout:25000});
    await page.getByRole('heading').first().waitFor({state:'visible',timeout:8000}).catch(()=>{});
    const mainVisible = await page.locator('main').first().isVisible().catch(()=>false);
    const observedNetworkIdle = await page.waitForLoadState('networkidle',{timeout:1500}).then(()=>true).catch(()=>false);
    const contentWaitComplete = $ContentTimeoutMs > 0
      ? await page.getByText(/^(Loading|Fetching|Please wait)[. \u2026]*(.*)?$/i).filter({visible:true}).first().waitFor({state:'hidden',timeout:$ContentTimeoutMs}).then(()=>true).catch(()=>false)
      : null;
    const headings = await page.getByRole('heading').allTextContents();
    const login = await page.getByRole('heading',{name:/Welcome to Zippy Corp/}).count();
    const loading = await page.getByText(/^(Loading|Fetching|Please wait)[. \u2026]*(.*)?$/i).allTextContents();
    return {route,status:response?.status(),finalPath:new URL(page.url()).pathname,observedMs:Date.now()-started,
      mainVisible,observedNetworkIdle,contentWaitComplete,login,headings,loading,
      deniedOrMissing:headings.some(text=>/not found|access denied|unauthorized|forbidden/i.test(text)),
      requests,pending:[...pending.keys()].map(pathOf),errors,
      links:await page.locator('a[href]').evaluateAll(es=>[...new Set(es.map(e=>e.getAttribute('href')))].filter(x=>x?.startsWith('/')))};
  } catch (error) { return {route,error:error.message.slice(0,180),requests,pending:[...pending.keys()].map(pathOf),errors}; }
  finally {
    page.off('request',onRequest); page.off('requestfinished',onFinished); page.off('requestfailed',onFinished); page.off('pageerror',onError);
  }
  }
  const results = [];
  for (const route of routes) results.push(await probe(route));
  return results;
}
"@
  [System.IO.File]::WriteAllText((Join-Path $auditRoot 'output/playwright/route-probe.js'), $browserCode)
  & node --check (Join-Path $auditRoot 'output/playwright/route-probe.js')
  if ($LASTEXITCODE -ne 0) { throw 'Invalid browser probe source' }
  $rawResult = (& npx --package @playwright/cli playwright-cli -s=brass-perf run-code --filename output/playwright/route-probe.js 2>&1 | Out-String).Replace("`r`n", "`n")
  if ($rawResult.Contains("### Result`n")) {
    $json = $rawResult.Split(@("### Result`n"),[StringSplitOptions]::None)[1].Split(@("`n###"),[StringSplitOptions]::None)[0].Trim()
    foreach ($result in @($json | ConvertFrom-Json)) {
      Add-Content -LiteralPath $outputPath -Value ($result | ConvertTo-Json -Depth 12 -Compress) -Encoding UTF8
      Write-Output $result.route
    }
  } else {
    foreach ($route in @($routeList[$index..($batchEnd - 1)])) {
      $failed = @{route=$route;error='Browser harness did not return a result';detail=$rawResult.Substring(0,[Math]::Min(300,$rawResult.Length))} | ConvertTo-Json -Compress
      Add-Content -LiteralPath $outputPath -Value $failed -Encoding UTF8
    }
  }
}
