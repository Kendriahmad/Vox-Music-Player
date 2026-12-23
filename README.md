# VOX — Beta (Standalone HTML)

> **Status: BETA (`v0.2.0-beta`)**
> Versi ini masih dalam tahap **beta** dan dapat mengalami perubahan fitur maupun bug di berbagai browser.

Pemutar musik minimalis bergaya *vinyl deck* dalam **satu file HTML mandiri (`index.html`)** — mudah dibagikan, bisa dibuka langsung di browser tanpa instalasi, atau dijalankan melalui GitHub Pages.

## Cara Menggunakan

1. **Langsung di browser (lokal):** Download file [`index.html`](./index.html) lalu klik dua kali untuk membukanya di Chrome, Edge, Firefox, atau Safari modern.
2. **Online (GitHub Pages):** Setelah repo di-publish dengan GitHub Pages (branch `main`, folder `/ (root)`), buka URL GitHub Pages repo ini.
3. **Impor lagu lokal:** Klik tombol import atau drag & drop file / folder `.mp3`, `.wav`, atau `.flac` ke jendela player.

## Fitur Utama

- **12 palet warna** (6 Light & 6 Dark) dengan transisi ink-spill:
  - Light: Warm light, Matcha paper, Espresso cream, Glacier slate, Rosewood studio, Brutalist
  - Dark: Matte dark, Cobalt blue, Forest vinyl, Oxblood nocturne, Amber tape, Graphite lime
- **Visualisasi media & audio:** Vinyl sleeve, Turntable disc, Pulse halo, Minimal frame + Precision bars, Sine ribbon, Spectrum, Oscilloscope
- **Playlist & library lokal:** Buat/rename/hapus playlist, cover kustom, favorit, antrean (*Up Next*), pencarian, filter, pengurutan
- **Audio Engine:** EQ 5-band dengan preset, kecepatan putar, sleep timer, shuffle seimbang, repeat
- **Lirik tersinkronisasi & info artis** (memerlukan koneksi internet saat pertama kali diambil, lalu disimpan di cache offline)
- **Simpan offline:** Opsi *Save library, info & lyrics* di Settings menyimpan playlist, cover kustom, lagu lokal, dan cache info/lirik ke penyimpanan browser (`IndexedDB` + `localStorage`)

## Catatan & Batasan Beta

- **Belum stabil penuh (Beta):** Penyimpanan `IndexedDB`/`localStorage` pada protokol `file://` dapat berbeda antar browser atau mode penyamaran (*incognito*). Untuk penyimpanan lokal paling konsisten, gunakan lewat `https://` (mis. GitHub Pages) atau localhost.
- **Kontrol jendela desktop:** Tombol minimize dan close hanya berfungsi pada versi desktop (Tauri). Tombol maximize bekerja sebagai fullscreen di browser.
- **Font eksternal:** `Inter`, `Instrument Serif`, dan `JetBrains Mono` dimuat dari Google Fonts saat online; saat offline otomatis memakai font sistem tanpa merusak tampilan.
- **Kode sumber terpisah:** Folder [`source/`](./source/) berisi source React + TypeScript + Vite untuk mem-build ulang `index.html`:
  ```bash
  cd source
  npm install
  npm run build
  ```
  Hasil build satu file berada di `source/dist/index.html`.
