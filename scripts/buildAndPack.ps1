$ErrorActionPreference = "Stop"

# ===== CONFIG =====
# please put the location of your testing repo
$PACK_OUTPUT_DIR = "$HOME\Documents\rangeos-nx-rc5-migration"
# ==================

New-Item -ItemType Directory -Force -Path $PACK_OUTPUT_DIR | Out-Null

# $ErrorActionPreference does not stop on native exit codes in Windows PowerShell,
# so check each build explicitly; otherwise a failed build packs stale dist output.
foreach ($project in @("cmi5-build-common", "rapid-cmi5-ui", "rapid-cmi5-editor")) {
  npx nx build $project --skip-nx-cache
  if ($LASTEXITCODE -ne 0) { throw "nx build $project failed (exit $LASTEXITCODE)" }
}

Set-Location ./dist/packages

Set-Location common
$COMMON_TGZ = npm pack
Copy-Item $COMMON_TGZ $PACK_OUTPUT_DIR
Set-Location ..

Set-Location ui
$UI_TGZ = npm pack
Copy-Item $UI_TGZ $PACK_OUTPUT_DIR
Set-Location ..

Set-Location rapid-cmi5
$RAPID_TGZ = npm pack
Copy-Item $RAPID_TGZ $PACK_OUTPUT_DIR
Set-Location ..

Write-Host "✅ npm packs copied to: $PACK_OUTPUT_DIR"
