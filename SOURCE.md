# Shad Class Assistant

Windows 11 x64 and Android 8+ packages share the scheduling UI and Shad Web adapter in `ui/`. The applications keep a separate local browser profile. The Windows host uses .NET Framework 4.8 and the Microsoft Edge WebView2 SDK. The Android host uses a native `Activity` and Android WebView. Both API clients use the user's configured HTTPS service.

The Windows build uses a C# compiler, .NET Framework, and x64 WebView2 SDK files. Run `windows/Build-Windows.ps1`. Pass `-Compiler`, `-WebViewCore` and `-WebViewLoader` if the files are outside the default Visual Studio locations. The output folder under `build/Windows` is portable as a unit.

The Android build uses JDK 17 or later, SDK Platform 33, aapt2, D8, and the Android `apksig` library. Run `android/Build-Android.ps1` and pass `-AndroidJar`, `-Aapt`, `-D8Jar`, and `-ApkSigJar`. A new local certificate is created if `-SigningStore` is omitted. Back up that certificate and its password to publish an Android update from your own build.

Run `node tests/core.test.cjs` to verify the schedule and Persian matching. For the Windows fixture, put `tests/fixture.html` and `tests/fixture.js` in a writable temporary directory and run the built `ShadAssistant.exe --self-test` with that directory as its argument. Results are written to `result.txt` in that directory. The fixture uses sample conversations and a generated audio file.

The attached `shad-bot` project by Omid Mamadi motivated the attendance workflow. This implementation reuses no files from that archive. The Microsoft WebView2 SDK redistributable files in the built Windows package are by Microsoft. The Android package needs no Gradle dependencies at runtime.
