param([switch]$ValidateOnly)

$ErrorActionPreference = 'Stop'
$pluginName = 'report-harness'
$sourceRoot = $PSScriptRoot
$profileRoot = [Environment]::GetFolderPath('UserProfile')
if (-not $profileRoot) { throw '사용자 홈 폴더를 확인할 수 없습니다. 일반 PowerShell에서 실행하세요.' }
$pluginDestination = Join-Path $profileRoot "plugins/$pluginName"
$marketplaceFile = Join-Path $profileRoot '.agents/plugins/marketplace.json'
$bundledPython = Join-Path $profileRoot '.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe'
$pythonExecutable = if (Test-Path -LiteralPath $bundledPython) { $bundledPython } else { (Get-Command python -ErrorAction Stop).Source }
$codexCommand = Get-Command codex -ErrorAction SilentlyContinue
if ($codexCommand) {
  $codexExecutable = $codexCommand.Source
} else {
  $codexBin = Join-Path $profileRoot 'AppData/Local/OpenAI/Codex/bin'
  $codexExecutable = Get-ChildItem -LiteralPath $codexBin -Filter codex.exe -Recurse -File | Sort-Object LastWriteTime -Descending | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $codexExecutable) { throw 'Codex CLI를 찾을 수 없습니다. Codex를 설치하세요.' }
$manifest = Get-Content -LiteralPath (Join-Path $sourceRoot '.codex-plugin/plugin.json') -Raw | ConvertFrom-Json
if ($manifest.name -ne $pluginName) { throw '플러그인 이름이 일치하지 않습니다.' }
foreach ($relativePath in @('skills/internal-report/SKILL.md', 'src/cli.ts', 'src/harness.ts')) {
  if (-not (Test-Path -LiteralPath (Join-Path $sourceRoot $relativePath))) { throw "필수 파일 없음: $relativePath" }
}
& $pythonExecutable --version
if ($LASTEXITCODE -ne 0) { throw 'Python을 실행할 수 없습니다.' }
& $codexExecutable --version
if ($LASTEXITCODE -ne 0) { throw 'Codex CLI를 실행할 수 없습니다.' }
if ($ValidateOnly) { Write-Output '설치 사전 검사 통과. 파일과 설정은 변경하지 않았습니다.'; return }

# 기존 동명 플러그인은 별도 업데이트 절차로 처리합니다.
if (Test-Path -LiteralPath $pluginDestination) { throw "이미 설치 원본이 있습니다: $pluginDestination. 업데이트를 요청하세요." }
& $pythonExecutable (Join-Path $sourceRoot 'installer/create_basic_plugin.py') $pluginName --with-skills --with-marketplace
if ($LASTEXITCODE -ne 0) { throw '개인 마켓플레이스 등록 실패' }
foreach ($relativePath in @('.codex-plugin', 'skills', 'src', 'examples', 'tests', 'package.json', 'README.md', 'VALIDATION.md')) {
  Copy-Item -LiteralPath (Join-Path $sourceRoot $relativePath) -Destination $pluginDestination -Recurse -Force
}
$marketplaceName = & $pythonExecutable (Join-Path $sourceRoot 'installer/read_marketplace_name.py') --marketplace-path $marketplaceFile
if ($LASTEXITCODE -ne 0) { throw '마켓플레이스 이름 검증 실패' }
& $codexExecutable plugin add "$pluginName@$marketplaceName" --json
if ($LASTEXITCODE -ne 0) {
  throw "등록은 완료했지만 설치에 실패했습니다. 다시 실행할 명령: codex plugin add $pluginName@$marketplaceName"
}
Write-Output '설치 완료. Codex의 새 대화에서 멀티에이전트 업무 보고서 플러그인을 사용하세요.'
