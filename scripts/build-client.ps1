param(
	[ValidateSet('h5', 'app')] [string]$Platform = 'h5',
	[string]$Root = '',
	[string]$HBuilderX = ''
)
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent $PSScriptRoot
if (-not $Root) {
	$Root = Join-Path $RepoRoot 'apps\client'
}

# Resolve HBuilderX root: explicit param -> env HBUILDERX_PATH -> common local paths
$candidates = @()
if ($HBuilderX) { $candidates += $HBuilderX }
if ($env:HBUILDERX_PATH) { $candidates += $env:HBUILDERX_PATH }
$candidates += @(
	'A:\work\APP1\HBuilderX',
	'C:\HBuilderX',
	'D:\HBuilderX',
	(Join-Path $env:LOCALAPPDATA 'Programs\HBuilderX')
)

$HX = $null
foreach ($dir in $candidates) {
	if ($dir -and (Test-Path -LiteralPath (Join-Path $dir 'plugins\uniapp-cli-vite\node_modules\vite\bin\vite.js'))) {
		$HX = $dir
		break
	}
}

if (-not $HX) {
	Write-Error "未找到 HBuilderX 内置 uniapp-cli-vite 编译器。请设置环境变量 HBUILDERX_PATH（例如 `$env:HBUILDERX_PATH='D:\HBuilderX'`）或传参 -HBuilderX <目录>，也可直接用 HBuilderX 打开 apps/client/ 编译。"
	exit 1
}

$out = Join-Path $Root ("unpackage\dist\build\" + $(if ($Platform -eq 'app') { 'app-plus' } else { 'h5' }))
$env:HX_APP_ROOT = $HX
$env:UNI_HBUILDERX_PLUGINS = Join-Path $HX 'plugins'
$env:UNI_PLATFORM = $Platform
$env:UNI_INPUT_DIR = $Root
$env:UNI_OUTPUT_DIR = $out
$env:NODE_ENV = 'production'
$env:NODE_PATH = Join-Path $HX 'plugins\uniapp-cli-vite\node_modules'

$vite = Join-Path $HX 'plugins\uniapp-cli-vite\node_modules\vite\bin\vite.js'
$userCfg = Join-Path $Root 'vite.config.js'
$cfg = if (Test-Path -LiteralPath $userCfg) { $userCfg } else { Join-Path $HX 'plugins\uniapp-cli-vite\vite.config.js' }

& node $vite build --config $cfg --outDir $out 2>&1 | Select-Object -Last 20
$code = $LASTEXITCODE
Write-Host "EXIT=$code OUT=$out"
exit $code
