param(
    [string]$Work,
    [string]$Jdk = (Join-Path $env:ProgramFiles 'Android/Android Studio/jbr'),
    [string]$AndroidJar,
    [string]$PlatformZip,
    [Parameter(Mandatory)][string]$Aapt,
    [Parameter(Mandatory)][string]$D8Jar,
    [Parameter(Mandatory)][string]$ApkSigJar,
    [string]$SigningStore
)
$ErrorActionPreference = 'Stop'
if (!$Work) { $Work = Join-Path $PSScriptRoot '../build/Android' }
$Work = [IO.Path]::GetFullPath($Work)
$classes = Join-Path $Work 'java-classes'
$dex = Join-Path $Work 'dex'
$signerClasses = Join-Path $Work 'signer'
New-Item -Force -ItemType Directory $Work,$classes,$dex,$signerClasses | Out-Null
function Assert-Exit([string]$operation) {
    if ($LASTEXITCODE -ne 0) { throw "$operation failed with exit code $LASTEXITCODE." }
}
if (!$AndroidJar) {
    if (!$PlatformZip) { throw 'Pass -AndroidJar or -PlatformZip for Android SDK Platform 33.' }
    & tar.exe -xf $PlatformZip -C $Work 'android-13/android.jar'
    Assert-Exit 'SDK platform extraction'
    $AndroidJar = Join-Path $Work 'android-13/android.jar'
}
$java = Join-Path $Jdk 'bin/java.exe'
$javac = Join-Path $Jdk 'bin/javac.exe'
$jar = Join-Path $Jdk 'bin/jar.exe'
$keytool = Join-Path $Jdk 'bin/keytool.exe'
$resources = Join-Path $Work 'compiled-resources.zip'
$unsigned = Join-Path $Work 'resources-only.apk'
$assembled = Join-Path $Work 'unsigned.apk'
$signed = Join-Path $Work 'ShadAssistant-Android.apk'
$classArchive = Join-Path $Work 'classes.jar'
$source = Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'src') -Recurse -File -Filter '*.java' |
    ForEach-Object FullName
& $Aapt compile --dir (Join-Path $PSScriptRoot 'res') -o $resources
Assert-Exit 'Android resource compilation'
& $Aapt link -I $AndroidJar --manifest (Join-Path $PSScriptRoot 'AndroidManifest.xml') -A (Join-Path $PSScriptRoot '../ui') -R $resources -o $unsigned
Assert-Exit 'Android resource linking'
& $javac -encoding UTF-8 -Xlint:-options --release 8 -classpath $AndroidJar -d $classes $source
Assert-Exit 'Android Java compilation'
& $jar --create --file $classArchive -C $classes .
Assert-Exit 'Java class packaging'
& $java -cp $D8Jar com.android.tools.r8.D8 --min-api 26 --lib $AndroidJar --output $dex $classArchive
Assert-Exit 'Android DEX compilation'
Copy-Item -LiteralPath $unsigned -Destination $assembled -Force
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::Open($assembled, 'Update')
try {
    foreach ($item in (Get-ChildItem -LiteralPath $dex -File -Filter 'classes*.dex')) {
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $item.FullName, $item.Name) | Out-Null
    }
} finally { $zip.Dispose() }

if (!$SigningStore) {
    $SigningStore = Join-Path $Work 'signing.p12'
    $passwordFile = Join-Path $Work 'signing-password.txt'
    if (Test-Path -LiteralPath $passwordFile) {
        $env:SHAD_SIGNING_PASSWORD = [IO.File]::ReadAllText($passwordFile)
    } else {
        if (Test-Path -LiteralPath $SigningStore) { throw 'Existing keystore requires its signing password.' }
        $bytes = New-Object byte[] 24
        $random = [Security.Cryptography.RandomNumberGenerator]::Create()
        try { $random.GetBytes($bytes) } finally { $random.Dispose() }
        $env:SHAD_SIGNING_PASSWORD = [Convert]::ToBase64String($bytes)
        [IO.File]::WriteAllText($passwordFile, $env:SHAD_SIGNING_PASSWORD)
    }
}
if (!$env:SHAD_SIGNING_PASSWORD) { throw 'Set SHAD_SIGNING_PASSWORD for the supplied keystore.' }
if (!(Test-Path -LiteralPath $SigningStore)) {
    $keygenArgs = @('-genkeypair', '-alias', 'shad-assistant', '-keyalg', 'RSA', '-keysize', '3072',
        '-storetype', 'PKCS12', '-dname', 'CN=Shad Class Assistant', '-validity', '7300',
        '-keystore', $SigningStore, '-storepass:env', 'SHAD_SIGNING_PASSWORD', '-keypass:env', 'SHAD_SIGNING_PASSWORD')
    & $keytool @keygenArgs
    Assert-Exit 'Android signing certificate generation'
}
try {
    & $javac -encoding UTF-8 -cp $ApkSigJar -d $signerClasses (Join-Path $PSScriptRoot 'SignApk.java')
    Assert-Exit 'APK signer compilation'
    & $java -cp "$signerClasses;$ApkSigJar" SignApk $SigningStore $assembled $signed
    Assert-Exit 'APK signing'
} finally {
    Remove-Item Env:SHAD_SIGNING_PASSWORD -ErrorAction SilentlyContinue
}
& $Aapt dump xmltree --file AndroidManifest.xml $signed | Select-String -Pattern 'minSdkVersion|targetSdkVersion|MainActivity'
Assert-Exit 'APK manifest verification'
Write-Output $signed
