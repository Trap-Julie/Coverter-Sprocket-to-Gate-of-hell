param(
    [string]$Version = "0.59.10",
    [string]$NodeVersion = "24.17.0",
    [string]$DotNetVersion = "8.0.28"
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$distRoot = [System.IO.Path]::GetFullPath((Join-Path $projectRoot "dist"))
$buildRoot = [System.IO.Path]::GetFullPath((Join-Path $distRoot ".build"))
$packageName = "SprocketToGoH-$Version-win-x64"
$packageRoot = [System.IO.Path]::GetFullPath((Join-Path (Join-Path $distRoot "portable") $packageName))
$archivePath = [System.IO.Path]::GetFullPath((Join-Path $distRoot "$packageName.zip"))
$hashPath = [System.IO.Path]::GetFullPath((Join-Path $distRoot "$packageName.sha256"))
$nodeArchive = Join-Path $projectRoot "node-v$NodeVersion-win-x64.zip"
$dotnetArchive = Join-Path $projectRoot "dotnet-runtime-$DotNetVersion-win-x64.zip"

function Assert-ChildPath([string]$Parent, [string]$Candidate) {
    $parentFull = [System.IO.Path]::GetFullPath($Parent).TrimEnd('\') + '\'
    $candidateFull = [System.IO.Path]::GetFullPath($Candidate)
    if (-not $candidateFull.StartsWith($parentFull, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "Unsafe build path outside $Parent : $candidateFull"
    }
}

function Remove-BuildPath([string]$Candidate, [switch]$BestEffort) {
    Assert-ChildPath $distRoot $Candidate
    for ($attempt = 1; $attempt -le 8; $attempt++) {
        if (-not (Test-Path -LiteralPath $Candidate)) { return }
        try {
            Remove-Item -LiteralPath $Candidate -Recurse -Force -ErrorAction Stop
            return
        }
        catch {
            if ($attempt -eq 8) {
                if ($BestEffort) {
                    Write-Warning "Temporary build directory could not be removed: $Candidate"
                    return
                }
                throw
            }
            Start-Sleep -Milliseconds 400
        }
    }
}

if (-not (Test-Path -LiteralPath $nodeArchive -PathType Leaf)) { throw "Missing Node.js archive: $nodeArchive" }
if (-not (Test-Path -LiteralPath $dotnetArchive -PathType Leaf)) { throw "Missing .NET archive: $dotnetArchive" }
if (-not (Test-Path -LiteralPath (Join-Path $projectRoot "tools\assetstudio\bin\AssetStudio.CLI.exe") -PathType Leaf)) {
    throw "AssetStudio CLI build is missing."
}

New-Item -ItemType Directory -Path $distRoot -Force | Out-Null
Remove-BuildPath $buildRoot
Remove-BuildPath $packageRoot
if (Test-Path -LiteralPath $archivePath) { Remove-Item -LiteralPath $archivePath -Force }
if (Test-Path -LiteralPath $hashPath) { Remove-Item -LiteralPath $hashPath -Force }

$nodeExtract = Join-Path $buildRoot "node"
$dotnetExtract = Join-Path $buildRoot "dotnet"
New-Item -ItemType Directory -Path $nodeExtract, $dotnetExtract, $packageRoot -Force | Out-Null
Expand-Archive -LiteralPath $nodeArchive -DestinationPath $nodeExtract -Force
Expand-Archive -LiteralPath $dotnetArchive -DestinationPath $dotnetExtract -Force

$nodeRoot = Get-ChildItem -LiteralPath $nodeExtract -Directory | Where-Object {
    Test-Path -LiteralPath (Join-Path $_.FullName "node.exe") -PathType Leaf
} | Select-Object -First 1
if ($null -eq $nodeRoot) { throw "node.exe was not found in $nodeArchive" }

$appRoot = Join-Path $packageRoot "app"
$runtimeNode = Join-Path $packageRoot "runtime\node"
$runtimeDotnet = Join-Path $packageRoot "runtime\dotnet"
$licenseRoot = Join-Path $packageRoot "licenses"
$assetStudioTarget = Join-Path $appRoot "tools\assetstudio\bin"
New-Item -ItemType Directory -Path $appRoot, $runtimeNode, $runtimeDotnet, $licenseRoot, $assetStudioTarget -Force | Out-Null

Copy-Item -LiteralPath (Join-Path $projectRoot "src") -Destination $appRoot -Recurse -Force
if (Test-Path -LiteralPath (Join-Path $projectRoot "assets")) {
    Copy-Item -LiteralPath (Join-Path $projectRoot "assets") -Destination $appRoot -Recurse -Force
}
Copy-Item -LiteralPath (Join-Path $projectRoot "docs") -Destination $appRoot -Recurse -Force
Copy-Item -LiteralPath (Join-Path $projectRoot "package.json") -Destination $appRoot -Force
Copy-Item -LiteralPath (Join-Path $projectRoot "README.md") -Destination $appRoot -Force
Get-ChildItem -LiteralPath (Join-Path $projectRoot "tools\assetstudio\bin") -Force | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination $assetStudioTarget -Recurse -Force
}
Copy-Item -LiteralPath (Join-Path $nodeRoot.FullName "node.exe") -Destination $runtimeNode -Force
Copy-Item -LiteralPath (Join-Path $nodeRoot.FullName "LICENSE") -Destination (Join-Path $licenseRoot "NODEJS-LICENSE.txt") -Force
Get-ChildItem -LiteralPath $dotnetExtract -Force | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination $runtimeDotnet -Recurse -Force
}
Copy-Item -LiteralPath (Join-Path $projectRoot "licenses\ASSETSTUDIO-LICENSE.txt") -Destination $licenseRoot -Force
Copy-Item -LiteralPath (Join-Path $projectRoot "THIRD-PARTY-NOTICES.txt") -Destination $packageRoot -Force

$compiler = Join-Path $env:WINDIR "Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path -LiteralPath $compiler -PathType Leaf)) { throw "C# compiler not found: $compiler" }
$launcherSource = Join-Path $projectRoot "launcher\SprocketToGoHLauncher.cs"
$launcherExe = Join-Path $packageRoot "SprocketToGoH.exe"
$compilerArguments = @(
    "/nologo",
    "/target:winexe",
    "/optimize+",
    "/platform:x64",
    "/out:$launcherExe",
    "/reference:System.dll",
    "/reference:System.Drawing.dll",
    "/reference:System.Windows.Forms.dll",
    $launcherSource
)
& $compiler @compilerArguments
if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $launcherExe -PathType Leaf)) {
    throw "Launcher compilation failed with exit code $LASTEXITCODE."
}

$versionInfo = [ordered]@{
    converter = $Version
    node = $NodeVersion
    dotnet = $DotNetVersion
    architecture = "win-x64"
    builtAtUtc = [DateTime]::UtcNow.ToString("o")
}
$versionInfo | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $packageRoot "version.json") -Encoding UTF8

Compress-Archive -LiteralPath $packageRoot -DestinationPath $archivePath -CompressionLevel Optimal
$hash = (Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash.ToLowerInvariant()
"$hash  $packageName.zip" | Set-Content -LiteralPath $hashPath -Encoding ASCII

Remove-BuildPath $buildRoot -BestEffort

[ordered]@{
    package = $packageRoot
    archive = $archivePath
    sha256 = $hash
} | ConvertTo-Json
