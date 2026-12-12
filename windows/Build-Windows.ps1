param(
    [string]$Output = (Join-Path $PSScriptRoot '../build/Windows'),
    [string]$Compiler = (Join-Path $env:ProgramFiles 'Microsoft Visual Studio/18/Community/MSBuild/Current/Bin/Roslyn/csc.exe'),
    [string]$WebViewCore = (Join-Path $env:ProgramFiles 'Microsoft Visual Studio/18/Community/Common7/IDE/PrivateAssemblies/Microsoft.Web.WebView2.Core.dll'),
    [string]$WebViewLoader = (Join-Path $env:ProgramFiles 'Microsoft Visual Studio/18/Community/Common7/IDE/PrivateAssemblies/WebView2Loader.dll')
)
$ErrorActionPreference = 'Stop'
$Output = [IO.Path]::GetFullPath($Output)
$framework = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319'
New-Item -Force -ItemType Directory $Output, (Join-Path $Output 'ui') | Out-Null
$sources = @('Program.cs', 'AiClient.cs', 'SelfTest.cs') | ForEach-Object { Join-Path $PSScriptRoot $_ }
$exe = Join-Path $Output 'ShadAssistant.exe'
$arguments = @('/nologo', '/target:winexe', '/platform:x64', '/codepage:65001', '/utf8output', '/optimize+',
    "/out:$exe", "/reference:$WebViewCore", "/reference:$framework/System.dll",
    "/reference:$framework/System.Core.dll", "/reference:$framework/System.Drawing.dll",
    "/reference:$framework/System.Windows.Forms.dll", "/reference:$framework/System.Security.dll",
    "/reference:$framework/System.Net.Http.dll", "/reference:$framework/System.Web.Extensions.dll")
& $Compiler @arguments @sources
if ($LASTEXITCODE -ne 0) { throw 'Windows compilation failed.' }
Copy-Item -LiteralPath $WebViewCore,$WebViewLoader,(Join-Path $PSScriptRoot 'ShadAssistant.exe.config') -Destination $Output -Force
$ui = Join-Path $PSScriptRoot '../ui'
Copy-Item -Path (Join-Path $ui '*') -Destination (Join-Path $Output 'ui') -Force
Write-Output $exe
