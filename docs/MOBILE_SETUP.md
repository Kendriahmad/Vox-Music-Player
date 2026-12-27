# VOX Mobile Setup Guide (Android-First + iOS-Ready)

VOX menggunakan **Tauri v2 Mobile** sehingga seluruh UI React 19 (10 tema, 5-band Web Audio EQ, visualizer, synced lyrics) dan backend Rust (`lofty 0.26`, `rayon`, streaming Range-206 `voxmedia`, dan penyimpanan atomik `library_v2.json`) dipakai bersama dalam satu monorepo.

---

## Opsi 1: Build APK Cepat Tanpa SDK Lokal (GitHub Actions)

Repository sudah menyertakan workflow [`.github/workflows/mobile-build.yml`](../.github/workflows/mobile-build.yml):

1. Push perubahan ke branch `main` (atau buka tab **Actions** → **VOX Mobile Build** → **Run workflow**).
2. Job `android-build` (`ubuntu-latest`) otomatis menginstal JDK 17, Android SDK 35, NDK r27, dan Rust Android targets, lalu mem-build APK debug.
3. Unduh hasil APK dari bagian **Artifacts** di run tersebut.
4. *(Opsional)* Trigger `workflow_dispatch` juga menjalankan job `ios-readiness` (`macos-latest`) untuk memverifikasi `cargo check --target aarch64-apple-ios-sim`.

---

## Opsi 2: Setup Build & Debug Android Lokal di Windows

### 1. Instal Prasyarat
- **JDK 17** (Eclipse Temurin 17 atau JBR bawaan Android Studio)
- **Android Studio** → buka *SDK Manager*, instal:
  - Android SDK Platform **35**
  - Android SDK Build-Tools **35.0.0**
  - Android SDK Platform-Tools (`adb`)
  - **NDK (Side by side)** versi **27.x** (mis. `27.2.12479018`)

### 2. Set Environment Variables (PowerShell)
```powershell
[Environment]::SetEnvironmentVariable("JAVA_HOME", "C:\Program Files\Android\Android Studio\jbr", "User")
[Environment]::SetEnvironmentVariable("ANDROID_HOME", "$env:LOCALAPPDATA\Android\Sdk", "User")
[Environment]::SetEnvironmentVariable("NDK_HOME", "$env:LOCALAPPDATA\Android\Sdk\ndk\27.2.12479018", "User")
```
Tutup dan buka ulang terminal setelah menambahkan variabel di atas.

### 3. Tambahkan Rust Android Targets
```powershell
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android
```

### 4. Inisialisasi Proyek Android & Patch Manifest
Aktifkan `fnm` lalu jalankan:
```powershell
fnm env --shell power-shell | Out-String | Invoke-Expression
fnm use lts-latest
npm.cmd run android:init
```
Setelah `src-tauri/gen/android/` terbentuk:
1. Tambahkan di `src-tauri/gen/android/app/src/main/AndroidManifest.xml` (di atas `<application>`):
   ```xml
   <uses-permission android:name="android.permission.READ_MEDIA_AUDIO" />
   <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />
   ```
   dan tambahkan atribut `android:networkSecurityConfig="@xml/network_security_config"` pada tag `<application>`.
2. Buat `src-tauri/gen/android/app/src/main/res/xml/network_security_config.xml`:
   ```xml
   <?xml version="1.0" encoding="utf-8"?>
   <network-security-config>
     <domain-config cleartextTrafficPermitted="true">
       <domain includeSubdomains="false">voxmedia.localhost</domain>
       <domain includeSubdomains="false">tauri.localhost</domain>
       <domain includeSubdomains="false">localhost</domain>
       <domain includeSubdomains="false">127.0.0.1</domain>
     </domain-config>
   </network-security-config>
   ```
   *(Diperlukan karena Tauri v2 memetakan protokol streaming audio kustom `voxmedia` ke `http://voxmedia.localhost` di Android dan Windows.)*

### 5. Jalankan di Emulator / HP Fisik & Build APK
```powershell
# Live dev ke HP/emulator terhubung via adb
npm.cmd run android:dev

# Build APK
npm.cmd run android:build:apk
```

---

## Catatan Arsitektur Mobile (Fase 1 vs Fase 2)

### Fase 1 (MVP — Sudah Diimplementasikan)
- **Audio & EQ:** WebView `<audio>` + 5-band `BiquadFilterNode` EQ + FFT/waveform visualizer + `playsinline`.
- **Media Session:** Metadata, artwork, action handlers (`play`/`pause`/`next`/`prev`/`seekto`/`seekforward`/`seekbackward`), dan `setPositionState` yang di-throttle.
- **Storage & Streaming:** `voxmedia` mendukung `MediaSource::LocalPath` (POSIX) dan `MediaSource::ContentUri` (`content://` via `tauri-plugin-fs` dengan HTTP `206 Partial Content`).
- **Auto-Scan:** Command Rust `scan_device_music` memindai folder musik perangkat Android (`/storage/emulated/0/Music`, `Download`, `Audiobooks`, `Podcasts`).
- **Responsive Mobile Shell (`<= 768px`):** Header ringkas, safe-area insets (`viewport-fit=cover` + `100dvh`), pointer-capture scrubbing waveform, persistent **Mini-Player Dock**, **Bottom Navigation Bar** 4 tab, full-screen **Now Playing Sheet** (Focus Mode), dan tombol Back Android (`popstate`).

### Fase 2 (Roadmap — Native Background Playback & Lock-Screen Controls)
Untuk pemutaran layar-mati tahan *Doze mode* tanpa bergantung pada siklus hidup WebView:
1. **Android (`src-tauri/plugins/vox-media-service`, Kotlin):**
   - Implementasikan `androidx.media3.session.MediaSessionService` + izin `FOREGROUND_SERVICE_MEDIA_PLAYBACK` & `POST_NOTIFICATIONS`.
   - Tangani `AudioManager.OnAudioFocusChangeListener` (auto-pause saat telepon masuk) dan `ACTION_AUDIO_BECOMING_NOISY` (auto-pause saat headset dicabut).
   - Kirim event kontrol (`play`/`pause`/`next`/`prev`/`seek`) kembali ke `PlaylistStore` + `LyricsService`.
2. **iOS (Swift):**
   - Aktifkan `AVAudioSession.sharedInstance().setCategory(.playback)` + `UIBackgroundModes: ["audio"]` di `Info.plist`.
   - Integrasikan `MPNowPlayingInfoCenter` dan `MPRemoteCommandCenter`.
