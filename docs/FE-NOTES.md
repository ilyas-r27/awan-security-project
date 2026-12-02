# Catatan Frontend

Ringkasan untuk tim: cara menjalankan FE tanpa backend, daftar halaman, dan apa yang perlu dicek bersama saat FE disambung ke API.

## Menjalankan

```
pip install -r requirements.txt
uvicorn app.main:app --reload
```

Buka http://localhost:8000/masuk?mock=1.

## Mode mock

| Aksi | Caranya |
| --- | --- |
| Nyalakan | Tambahkan `?mock=1` ke URL mana saja. Pilihan disimpan di `localStorage.awanMock`, jadi tetap aktif saat pindah halaman. |
| Matikan | Klik **Matikan mock** di banner kuning, buka URL dengan `?mock=0`, atau jalankan `api.disableMock()` di console. |
| Pindah peran | `?role=store` (akun Toko Elektra) atau `?role=buyer` (dzaky). Bisa juga lewat tombol di banner. |
| Reset data contoh | `?mock=0` lalu `?mock=1` lagi, atau `api.resetMock()` di console. |

Selama mock menyala, banner "Mode mock aktif" tampil di atas setiap halaman.

Perilaku mock:
- Data awal dibaca dari `app/static/mock/*.json` (bentuknya persis kontrak di PRD), dengan jeda 300 ms per panggilan.
- Perubahan (paket baru, upload, hapus file, klaim, keputusan toko, balasan, profil) disimpan di `sessionStorage`, jadi hilang kalau tab ditutup.
- Upload menyimulasikan progress. File yang baru diupload bisa dipratinjau di halaman yang sama; setelah pindah halaman, media diganti `sample.mp4` / `ktp-contoh.png` / dokumen contoh.
- Masuk: username yang mengandung `elektra` atau `toko` masuk sebagai toko, selain itu sebagai pembeli. Password `salah` memunculkan error login.
- Daftar: username `dzaky` sudah dipakai; password kurang dari 8 karakter ditolak.

Semua panggilan lewat `app/static/js/api.js`. Saat backend siap, cukup matikan mock; kode halaman tidak perlu diubah.

## Halaman

| Route | Halaman | Peran | Endpoint yang dipanggil |
| --- | --- | --- | --- |
| `/masuk` | Masuk | publik | `POST /auth/login` |
| `/daftar` | Daftar | publik | `POST /auth/register`, lalu `POST /auth/login` |
| `/brankas` | Brankas saya | pembeli | `GET /packages`, `GET /claims` |
| `/unboxing/baru` | Simpan unboxing | pembeli | `POST /packages`, `POST /files` (video, lalu tiap dokumen) |
| `/paket/{id}` | Detail paket | pembeli | `GET /packages/{id}`, `GET /claims/{id}`, `POST /claims/{id}/replies`, `DELETE /files/{id}`, `/files/{id}/download?alg=` |
| `/paket/{id}/klaim` | Ajukan klaim | pembeli | `GET /packages/{id}`, `GET /stores`, `POST /claims` |
| `/profil` | Profil & KTP | pembeli | `GET /profile?alg=`, `PUT /profile`, `POST /files` (`id_card`) |
| `/statistik` | Statistik enkripsi | pembeli | `GET /stats` |
| `/toko` | Klaim masuk | toko | `GET /claims` |
| `/toko/klaim/{id}` | Tinjau klaim | toko | `GET /claims/{id}`, `PATCH /claims/{id}`, `POST /claims/{id}/replies` |

Semua halaman pembeli dan toko memanggil `GET /auth/me` lebih dulu. Kalau belum masuk, halaman pindah ke `/masuk?next=…`. Kalau perannya salah, halaman pindah ke beranda peran itu (`/brankas` atau `/toko`).

## Struktur FE

```
app/main.py                 kerangka: static, templates, router pages, handler 404 HTML
app/routes/pages.py         route GET yang hanya me-render template
app/templates/base.html     font, app.css, Lucide, api.js, app.js
app/templates/layouts/      buyer (top bar + rail), store (top bar + tab), focus (tanpa rail), auth
app/templates/components/   macro Jinja: button, input, select, textarea, badge, panel, form_row, stat_tile,
                            nav_rail, top_bar, empty_state, toast, dialog, file_row, skeleton
app/templates/pages/        satu template per halaman + not_found.html
app/static/css/app.css      token warna/font dan semua gaya komponen
app/static/js/api.js        semua panggilan API + mode mock
app/static/js/app.js        toast, dialog konfirmasi, guard login, menu akun, banner mock, format angka/tanggal
app/static/js/pages/*.js    logika per halaman
app/static/mock/            JSON kontrak, sample.mp4, ktp-contoh.png (placeholder, bukan KTP asli), dokumen contoh
```

## Dicek bersama Yae saat sambung

1. `GET /auth/me` sudah ada dan mengembalikan 401 kalau belum masuk.
2. Matikan mock, lalu jalankan alurnya: daftar → profil → simpan unboxing (video + 2 dokumen) → detail paket → ajukan klaim → masuk sebagai toko → tinjau → terima.
3. Video bisa di-seek di `<video>`. Butuh dukungan `Range` / `206 Partial Content` di endpoint download.
4. Tombol Unduh menghasilkan nama file asli (`Content-Disposition`).
5. Mode demo di Detail paket dan Profil: ganti AES/RC4/DES, lalu pastikan file dan `decrypt_ms` berubah sesuai algoritma.
6. Pesan error dari BE (`detail`) terbaca wajar di UI. FE menampilkannya apa adanya.
7. Upload lebih dari batas (video > 100 MB, dokumen > 20 MB, KTP > 5 MB) ditolak BE dengan 413 dan `detail`.
8. Akun toko tidak bisa membuka file paket yang tidak diklaim (404).

Daftar kebutuhan FE yang lebih rinci ada di [`FE-NEEDS.md`](FE-NEEDS.md).

## Catatan desain

- Struktur mengikuti dashboard Supabase di Figma (Project home untuk Brankas, Organization Settings untuk form, Organizations untuk kartu klaim), dengan tema terang dan token warna langit dari `app.css`.
- Warna grafik mengikuti brief: AES `--brand-600`, RC4 `--brand-400`, DES `--brand-200`. `--brand-200` kontrasnya rendah terhadap latar putih (1,8:1), jadi batang diberi border tipis, nilai ditulis langsung di atas batang, dan ada tabel angka di bawah grafik.
- Assignment 1 awal mengecualikan mobile. Halaman Assignment 2 mendukung lebar 375 px; dark mode tetap di luar scope.

## Assignment 2 · integrasi backend asli (30 November 2026)

Frontend sekarang mengikuti **[docs/api-contract.md](api-contract.md#assignment-2-permintaan-akses-data-access-requests)** dan schema `Access*` backend yang sudah ada di main. Usulan FE lama sudah diganti. Implementasi ini hanya mengubah aset/template frontend, route render `pages.py`, dan dokumen FE. Backend, script seed, dan test backend tidak diubah. Semua commit lokal memakai konfigurasi author git yang ada, tanpa trailer atribusi; tidak dipush.

### Menjalankan aplikasi dan demo nyata

Gunakan konfigurasi `.env` backend yang biasa, lalu:

```sh
python scripts/seed.py --password demo12345
python scripts/seed_akses.py --password demo12345
uvicorn app.main:app --reload
```

Buka `/masuk?mock=0` sekali untuk membersihkan pilihan mock yang mungkin tersimpan dari demo sebelumnya. Setelah itu navigasi tanpa parameter mock memakai API nyata. Masuk sebagai `budi`, `citra`, atau `dzaky` dengan password demo. Akun yang sudah ada tidak diubah password-nya oleh seed.

- **budi**: Keluar → permintaan ke dzaky berlabel Menunggu kode. Tempel kode dari output `seed_akses.py`, atau dari dialog Salin ulang kode milik dzaky. Spasi/baris baru diterima server. Sukses menghasilkan label Terbuka; status API tetap `disetujui`, dengan `redeemed:true`.
- **citra**: Keluar → permintaan Kedaluwarsa, tanpa tombol tempel atau lihat data.
- **dzaky**: Masuk → Setujui/Tolak untuk permintaan menunggu; Salin ulang kode/Cabut untuk akses `disetujui`, baik sebelum maupun sesudah penebusan. Setujui menampilkan cakupan dan pilihan 1, 3, 7, 14, atau 30 hari (default 7).
- **Minta akses**: masukkan username pembeli dan centang minimal satu dari Profil, Foto KTP, Dokumen. Tidak ada pencarian pengguna, catatan, atau syarat keypair di UI; backend membuat keypair peminta otomatis.
- **Viewer**: banner pemilik dan masa berlaku, profil baca saja bila disertakan, KTP dengan pratinjau/unduh, dokumen dengan unduh. Algoritma AES/RC4/DES hanya diterapkan pada endpoint file. Snapshot profil/daftar file dimuat dari `/data` tanpa parameter algoritma. Video tidak termasuk.

Jangan menghapus database/storage kerja yang berisi data penting untuk mengulang demo. Verifikasi sesi ini menggunakan database dan direktori storage baru di `/tmp`, konfigurasi rahasia sementara, serta kedua script seed asli. Tidak menyentuh `awan.db` atau `storage/` yang sudah ada di workspace.

### Mock dan player

Mock tetap opsional melalui `?mock=1`. Fixture memakai ID integer serta bentuk permintaan/respons/pesan error yang sama dengan backend. Seed mengikuti `seed_akses.py`: budi → dzaky disetujui tetapi belum ditempel, citra → dzaky kedaluwarsa, ditambah ari → dzaky menunggu dan bisma → dzaky ditolak. Waktu seed disesuaikan relatif terhadap awal sesi mock supaya demonstrasi aktif tetap dapat dipakai setelah tanggal fixture berlalu.

| Tujuan | URL |
| --- | --- |
| Pemilik mock | `/akses?mock=1&as=dzaky` |
| Peminta mock | `/akses?mock=1&as=budi` |
| Kedaluwarsa mock | `/akses?mock=1&as=citra` |
| Pembeli mock lain | `/akses?mock=1&as=ari` atau `&as=bisma` |
| Normal | `/akses/1?mock=1&as=budi&scenario=happy-path` |
| Kode salah | `/akses/1?mock=1&as=budi&scenario=wrong-code` |
| Dicabut setelah terbuka | `/akses/1?mock=1&as=budi&scenario=revoked` |
| Kedaluwarsa | `/akses/1?mock=1&as=budi&scenario=expired` |
| Toko mock | `/toko?mock=1&role=store` |

Pergantian `as` dan perubahan permintaan mock berlaku pada tab yang sama. Untuk A → B → A, gunakan satu tab dan pilih identitas secara eksplisit. `role=buyer` hanya mengganti peran. Reset melalui `api.resetMock()` lalu muat ulang halaman, atau `?mock=0` kemudian `?mock=1`. Migrasi sesi lama hanya mereset data Assignment 2 dan membersihkan metadata lama, sambil mempertahankan data mock Assignment 1.

Player berjalan terpisah dari izin API. Berhasilnya skenario tidak membuka viewer permintaan yang belum ditebus. Mode Cepat mempercepat eksekusi ×4; timestamp mempertahankan offset skenario dan menambahkan jeda manual 4,2 detik. Mengubah kode contoh saat langkah manual menghasilkan “Kode akses tidak valid”. Reset membatalkan timer. Kode contoh hanya berada pada langkah manual selama player menunggu, lalu dibersihkan.

### Log dan batas metadata

Komponen log dapat digunakan ulang: `components/access_log.html` dan `js/access-log.js`. Halaman detail hanya menghubungkan permintaan/player ke renderer. Tujuh fase: Request, Approve, Generate K, Encrypt, Kirim (WA), Decrypt, Open.

Mode asli memakai `created_at`, `decided_at`, `redeemed`, `expires_at`, dan status akhir untuk menyusun **timeline ringkasan**, bukan audit operasi kripto. Generate K/Encrypt diturunkan dari waktu keputusan dan perilaku persetujuan yang didokumentasikan backend. Waktu pengiriman di luar aplikasi, penebusan, dan pencabutan tidak disediakan, sehingga ditampilkan “–”; tidak dikarang. Durasi operasi dan total durasi disembunyikan. Catatan “Rincian langkah kripto menunggu endpoint event dari backend” selalu tampil pada mode ini. Tidak ada panggilan `/users`, endpoint event pembeli, atau endpoint admin.

Kartu metadata menampilkan peserta, AES-256, RSA-2048 OAEP-SHA256, dan pembungkus AES-256-GCM. Fingerprint kunci berbagi belum disediakan API, sehingga tidak dibuat-buat. Fingerprint publik peminta resmi ditampilkan dalam dialog hasil approve/code dengan versi pendek delapan byte dan tombol salin versi lengkap. Tidak ada role admin yang dibuat; kebutuhan berikutnya tercatat di [FE-NEEDS.md](FE-NEEDS.md#assignment-2-kontrak-aktif-dan-kebutuhan-log-admin).

### Kebersihan data browser

- Tidak ada kriptografi aplikasi atau material kunci yang dibuat di browser. Kode asli adalah ciphertext base64 dari server, diperlakukan sebagai string buram.
- Kode hanya ditampilkan pada dialog hasil approve/Salin ulang kode, form tempel, atau langkah manual simulasi. Dialog dibersihkan saat ditutup; input tempel dibersihkan setelah aksi dan saat meninggalkan Ringkasan. Kode tidak dimasukkan ke URL halaman, toast, log, localStorage, atau sessionStorage.
- Mock menghasilkan string base64 344 karakter secara **pseudorandom dari metadata publik** permintaan dan fingerprint contoh. Ini ciphertext palsu untuk simulasi, bukan enkripsi. Kode stabil saat navigasi/Salin ulang, dapat dibandingkan setelah spasi dibuang, dan tidak perlu disimpan di storage. Fingerprint contoh juga hanya metadata, bukan material kunci.
- Data bersama hanya berada dalam viewer aktif. DOM dan object URL media dibersihkan saat berpindah tab/halaman atau terdeteksi pencabutan/kedaluwarsa. Tidak ada salinan profil bersama di storage/log. Object URL unduhan/pratinjau dibatasi pada masa hidup viewer.
- Permintaan menunggu/disetujui dipolling tiap 2 detik dan diperbarui ketika halaman kembali terlihat. Respons lama diserialkan dengan aksi yang baru selesai. Hilangnya akses ketika viewer terbuka membersihkan data yang sedang tampil. Unduhan baru tetap divalidasi server.
- Error server ditampilkan dari `detail` tanpa kode error tambahan. 401 API/media mengikuti redirect sesi aplikasi; 403/404 dan 400 izin/masa berlaku tetap mengikuti respons backend.

### Hasil checklist backend nyata

Dijalankan 30 November 2026 dengan `uvicorn app.main:app --reload`, database SQLite/storage sementara, script seed asli, dan Chromium headless melalui Playwright. Dependensi yang sudah ditentukan `requirements.txt` dipasang pada virtualenv sementara; tidak menambah dependency aplikasi/CDN.

| No. | Pemeriksaan | Hasil |
| --- | --- | --- |
| 1 | Login UI sebagai budi; Keluar menampilkan Menunggu kode; tempel kode dari seed dengan spasi/baris baru; menjadi Terbuka; profil, KTP, dokumen dan banner masa berlaku tampil | Lulus di backend nyata |
| 1 | Unduh KTP dan dokumen melalui UI dengan AES, RC4, DES; bandingkan SHA-256 hasil unduhan | Lulus; byte identik pada ketiga algoritma untuk masing-masing file |
| 2 | Ubah satu karakter kode dan tempel teks asal | Lulus; server 400, UI menampilkan “Kode akses tidak valid” apa adanya |
| 3 | Login UI sebagai citra; permintaan Kedaluwarsa tanpa tombol tempel | Lulus |
| 4 | Login UI sebagai dzaky; Salin ulang kode budi memuat kode seed yang sama dan clipboard bekerja; Cabut mengubah status menjadi Dicabut | Lulus |
| 4 | Viewer budi sedang terbuka ketika dzaky mencabut; polling membersihkan viewer; akses data/file berikutnya ditolak | Lulus; keduanya HTTP 400 sesuai backend |
| 5 | Akun pembeli baru ari meminta hanya Dokumen; dzaky menyetujui 3 hari; verifikasi selisih expires_at/decided_at, kode base64, fingerprint dan tombol salin | Lulus; masa berlaku tepat 3 hari |
| 5 | Tombol WhatsApp membuka tab wa.me dengan kode, cakupan, dan link permintaan yang benar; email memiliki isi yang benar | Lulus; navigasi wa.me diintersep dalam browser uji, tidak mengirim pesan/email |
| 5 | Ari menebus kode dan viewer hanya menampilkan Dokumen, tanpa seksinya Profil/KTP | Lulus |
| 6 | Minta data sendiri, username tidak ada, cakupan kosong, serta permintaan aktif ganda | Lulus; UI memakai pesan kontrak. Cakupan kosong divalidasi juga langsung ke backend (400) |
| 7 | Login UI sebagai elektra lalu buka /akses; guard mengarah ke /toko; menu akses tidak ada; endpoint akses menghasilkan 403 | Lulus |
| 8 | Mock: Salin ulang, kode salah, redeem dengan whitespace, viewer, cakupan sebagian, masa berlaku 3 hari, ID integer | Lulus |
| 8 | Keempat skenario selesai: happy-path semua fase selesai; wrong-code gagal di Decrypt/Open dilewati; revoked gagal pada fase Open setelah akses sempat terbuka; expired gagal di Decrypt/Open dilewati | Lulus |
| 8 | Fokus dipindahkan ke langkah manual, pause/resume, reset timer, prefers-reduced-motion, unduh .log dan salin log | Lulus |
| 9 | Tidak ada private key/kunci berbagi di DOM/storage/log; kode tidak ada dalam log dan storage nyata; plaintext bersama dibersihkan ketika berpindah tab | Lulus |
| Tambahan | Migrasi sesi mock lama mempertahankan paket Assignment 1, membersihkan field lama, memperbarui masa berlaku seed, dan tidak menyimpan kode yang diambil melalui API | Lulus |
| Tambahan | Tidak ada panggilan endpoint yang belum tersedia dan tidak ada error JavaScript browser | Lulus pada backend nyata dan mock |
| Tambahan | Daftar, log, dan viewer pada 375 × 812; desktop 1280 × 900 | Lulus; diperiksa ukuran halaman dan screenshot |

Tidak ditemukan perilaku backend yang menghalangi checklist integrasi ini. Batas yang tersisa adalah metadata event/admin yang memang belum disediakan; kebutuhan tersebut dicatat untuk tim BE tanpa mengubah backend.

## Assignment 3 · tanda tangan digital PDF (1 Desember 2026)

Branch `fe-assignment-3` dibuat dari `fe-assignment-2` dan direbase ke `origin/main` yang sudah memuat backend Assignment 3 (`e8babe5`, merge PR backend #2). Main belum memuat FE Assignment 2 ketika pekerjaan ini dimulai, sehingga halaman akses tetap diwarisi. Nama branch menggunakan tanda hubung sesuai prompt. Commit lokal tidak memakai trailer atribusi; tidak dipush.

Kontrak tunggal: bagian **Assignment 3: tanda tangan digital PDF** pada [api-contract.md](api-contract.md#assignment-3-tanda-tangan-digital-pdf). Tidak mengubah model, service/crypto, router API, requirements, script seed, atau test backend. Dependensi baru yang sudah tercantum pada requirements backend dipasang ke virtualenv untuk verifikasi lokal.

### Fitur dan file utama

| Bagian | Implementasi |
| --- | --- |
| Komponen PDF | `app/static/js/signature-ui.js`, IIFE `window.SignatureUI` |
| Badge pemilik | Detail paket, `pages/paket.js`, `GET /files/{id}/signature`; PDF unsigned memiliki aksi `POST /files/{id}/sign` |
| Badge toko | Detail klaim, `pages/toko_klaim.js`, endpoint signature file yang sama; tanpa aksi sign |
| Badge data bersama | `pages/akses_detail.js`, `GET /access-requests/{id}/files/{file_id}/signature`; tanpa aksi sign |
| Verifikasi eksternal | `/verifikasi`, template netral untuk pembeli/toko, `pages/verifikasi.js`; file input/drop dan hasil detail |
| POST PDF mentah | `api.postRaw(path, blob, contentType)`, fetch same-origin, Accept JSON, Content-Type application/pdf; penanganan error/401 sama dengan modul API |
| Sertifikat | Panel Tanda tangan digital di `/profil`, metadata `GET /signatures/certificate`, unduh langsung `/signatures/certificate.cer` |
| Navigasi | Item Verifikasi PDF pada rail pembeli dan navigasi toko; halaman netral menautkan Beranda sesuai peran |

Badge hanya dibuat untuk MIME **persis** `application/pdf`. Non-PDF tidak memiliki placeholder atau request signature. Placeholder kecil dimuat ketika mendekati viewport dengan IntersectionObserver; fallback browser tanpa observer langsung memuatnya. Panggilan tiap PDF berjalan independen/paralel dan tidak ditunggu oleh render daftar. Unmount pada rerender/pembersihan viewer melepaskan observer; respons untuk slot yang sudah dilepas diabaikan.

Label valid/unsigned/invalid mengikuti field respons. Pesan utama dialog/hasil selalu memakai `message` server; FE tidak menghitung ulang validitas dari intact/trusted. Detail menampilkan algoritma, signer, waktu, fingerprint pendek delapan byte + salin penuh, covers_whole_file, intact, dan trusted untuk **semua** entri signatures sesuai urutan server. Error status menghasilkan badge netral “Tidak bisa diverifikasi” dengan detail pada tooltip, tanpa toast per file. Error aksi/verifikasi memakai detail server.

Halaman verifikasi mengirim isi File/Blob mentah, bukan JSON atau multipart. Nama/MIME dan batas 20 × 1024 × 1024 byte divalidasi di klien; integritas dan parsing PDF tetap diputuskan server. File teks yang diganti nama menjadi `.pdf` ditolak oleh backend. Form menonaktifkan penggantian file selama request; perubahan pilihan/reset menghapus hasil lama. Hasil berada pada aria-live polite. File pilihan dan hasil tidak disimpan di storage dan dibersihkan saat meninggalkan halaman.

Panel sertifikat hanya ditambahkan pada Profil pembeli, karena aplikasi belum memiliki Profil/Pengaturan toko. Tidak menampilkan certificate_pem; hanya username, algoritma, fingerprint, dan tautan .cer. Panduan impor Adobe mengikuti prompt. GET sertifikat memicu pembuatan keypair/sertifikat oleh backend bila belum tersedia; tidak ada pembuatan atau upload private key di browser.

### Mock

Seed `signatures.json` menyediakan PDF valid (`13`), unsigned (`18`, laporan-lama.pdf), dan invalid (`19`, invoice-ubah.pdf). Ketiganya dapat dilihat pada `/paket/3?mock=1&as=dzaky`. DOCX (`14`) tetap tanpa badge. File contoh tambahan juga dimasukkan ke detail klaim dan data bersama agar komponen bisa didemokan pada semua konteks.

Route signature/sign/certificate/verify tetap berada pada tabel routes `api.js`. Sign mock memperbarui status unsigned menjadi valid hanya untuk pemilik. Pembeli lain/toko tidak diberikan aksi sign. Shared signature memeriksa peserta, status/expiry, redeemed, cakupan dan ID file melalui mekanisme akses mock yang sama. Upload PDF mock otomatis mendapat metadata signature valid.

Verifikasi mentah mock memeriksa ukuran dan awalan `%PDF-`; nama file yang mengandung `ubah` menghasilkan invalid, nama PDF lain menghasilkan valid sesuai prompt. Ini simulasi metadata, tidak menjalankan PAdES atau pembuktian kriptografi dalam browser.

`certificates.json` dan `mock/certificates/*.cer` adalah sertifikat publik contoh untuk akun demo dzaky/budi/citra/ari/bisma/elektra. Private key pembuat fixture hanya ada sementara dalam memori proses pembuat fixture dan tidak ditulis ke repo. Sertifikat contoh ini tidak mewakili identitas/kunci pada backend nyata. `api.certificateUrl()` mengarah ke aset .cer contoh saat mock dan ke endpoint sertifikat langsung saat nyata; UI profil tidak memiliki cabang mock/nyata. Metadata signature/sertifikat publik pada mock boleh disimpan dalam state mock; tidak ada private key atau isi PDF pilihan user yang disimpan di storage.

Pilihan mode mock dan pergantian peran tetap mengikuti aplikasi sebelumnya. Karena `/verifikasi` netral terhadap role, label/tombol pergantian peran pada banner sekarang mengikuti sesi yang sudah dimuat, termasuk ketika toko membuka halaman verifikasi.

### Menjalankan dan menyiapkan demo

```sh
source .venv/bin/activate
pip install -r requirements.txt
python scripts/seed.py --password demo12345
python scripts/seed_akses.py --password demo12345
uvicorn app.main:app --reload
```

Gunakan konfigurasi `.env` yang sesuai data lokal; buka `/masuk?mock=0` untuk mode asli. Jangan menghapus database/storage kerja hanya untuk mengulang demo. Pengujian sesi ini memakai database dan storage terpisah di `/tmp`, secret sementara, dan Uvicorn port 8013.

Catatan seed: `seed_akses.py` membuat slip-gaji-contoh.pdf sebagai dokumen pemilik yang belum dikaitkan ke paket. Script tersebut tidak membuat paket unboxing. Untuk demo melalui Detail paket pada database biasa, gunakan **Simpan unboxing** untuk membuat paket dengan PDF, atau minta tim backend menambah fixture paket. PDF pada database lama yang diunggah sebelum Assignment 3 tidak otomatis menjadi signed hanya karena FE diperbarui; aksi Tandatangani tersedia pada PDF unsigned di Detail paket.

Untuk checklist awal, data fixture sementara mengaitkan PDF hasil seed ke sebuah paket demo di database pengujian. Satu PDF legacy tambahan dibuat melalui helper upload terenkripsi dengan auto-sign dinonaktifkan **hanya selama pembuatan fixture dalam proses seed uji**, lalu dikembalikan sebelum server dijalankan. Ini untuk merepresentasikan dokumen lama, tidak mengubah file backend atau perilaku server yang diuji. Fixture eksternal unsigned dan PDF dengan tanda tangan pihak lain juga berupa data dummy.

Tautan demo mock:
- `/paket/3?mock=1&as=dzaky`: tiga status PDF dan aksi sign pemilik.
- `/toko/klaim/5?mock=1&role=store`: badge baca saja.
- `/verifikasi?mock=1&as=dzaky` atau `?mock=1&role=store`: pilih PDF; nama berisi “ubah” → invalid.
- `/profil?mock=1&as=dzaky#tanda-tangan`: metadata dan unduhan sertifikat contoh.
- Data bersama: dzaky mengambil kode budi pada `/akses?mock=1&as=dzaky`, lalu di tab yang sama pindah ke `as=budi`, redeem dan buka Data bersama. Scroll ke Dokumen untuk memicu pemuatan badge lazy.

### Hasil pengujian

Diuji dengan Chromium headless/Playwright terhadap backend FastAPI asli (tanpa mock), lalu ulang pada mock. Script QA disimpan sementara di `/tmp`; tidak menambahkan/mengubah test backend. Pemeriksaan sintaks JS dan `git diff --check` juga dijalankan.

| No. | Pemeriksaan | Hasil |
| --- | --- | --- |
| 1 | Login dzaky, Detail paket berisi PDF seed; badge hijau, message server, algoritma, waktu, covers_whole_file, dan salin fingerprint lengkap | Lulus backend nyata |
| Tambahan | PDF legacy unsigned menampilkan Tandatangani; POST sign nyata berhasil dan badge berubah hijau; daftar dimuat ulang untuk ukuran file terbaru | Lulus |
| 2 | Upload PDF baru melalui Simpan unboxing bersama video contoh | Lulus; otomatis bertanda tangan dan hijau |
| 3 | Upload DOCX pada alur yang sama | Lulus; tanpa badge dan tanpa request signature untuk ID non-PDF |
| 4 | Unduh PDF signed; ubah satu byte pada isi teks; verifikasi asli dan salinannya melalui UI | Lulus; asli hijau, yang diubah merah, message sama dengan respons server |
| 5 | PDF eksternal unsigned; teks biasa dinamai .pdf | Lulus; unsigned kuning, teks ditolak dengan “File bukan PDF yang bisa dibaca” |
| Tambahan | File >20 MB | Lulus; pesan “Ukuran PDF maksimal 20 MB”, submit nonaktif, tidak dikirim ke endpoint |
| Tambahan | Request verifikasi diperiksa di browser | Lulus; Content-Type application/pdf dan isi mentah, bukan multipart |
| Tambahan | PDF yang sudah ditandatangani pihak lain lalu diupload ke Awan | Lulus; dialog menampilkan dua signature berurutan, termasuk common_name pihak luar; hasil utama memakai message backend |
| 6 | Profil: username/algoritma/fingerprint, salin penuh, unduhan .cer | Lulus; href endpoint asli dan nama awan-dzaky.cer |
| Tambahan | User baru belum mempunyai keypair membuka panel sertifikat | Lulus; keys/me berubah dari has_keypair false ke true melalui backend |
| 7 | Login budi, redeem seed, scroll Dokumen pada Data bersama | Lulus; badge Ditandatangani dzaky, endpoint access-scoped, tanpa aksi sign |
| 8 | Klaim baru ke Elektra berisi PDF; login toko dan buka detail klaim | Lulus; badge pemilik, tanpa aksi sign |
| 9 | /verifikasi untuk pembeli/toko dan tanpa sesi | Lulus; kedua role dapat memverifikasi; tanpa sesi diarahkan ke /masuk |
| Tambahan | Sesi hilang setelah halaman dibuka, lalu raw verify dikirim | Lulus; 401 mengikuti redirect /masuk dengan sesi=habis |
| 10 | Mock: tiga status, dialog, sign, verifikasi valid/ubah, drag-drop, sertifikat, store/shared read-only | Lulus |
| Tambahan | Kegagalan status signature disimulasikan | Lulus; badge netral + tooltip detail, tidak ada toast error per file |
| Tambahan | Respons signature diperlambat dalam browser uji | Lulus; daftar/skeleton sudah dirender dan dua request PDF dimulai paralel sebelum respons selesai |
| 11 | Detail paket, profil, shared viewer, detail klaim toko, dan verifikasi pada 375 × 812 | Lulus tanpa overflow horizontal; diperiksa screenshot dan ukuran halaman |
| 11 | Error JavaScript browser | Tidak ditemukan pada alur pengujian nyata dan mock |
| Tambahan | DOM/storage diperiksa untuk private key | Tidak ditemukan; komponen tidak meminta/menampilkan/menyimpan private key |

Impor interaktif di Adobe Acrobat **belum diuji** pada lingkungan ini. Pengujian memverifikasi hasil backend, metadata, PDF yang berubah, dan unduhan sertifikat; tidak mengklaim Adobe langsung menampilkan trusted tanpa impor sertifikat pada reader pengguna. Tidak ada backend blocker pada alur yang diuji. Persiapan paket untuk dokumen seed merupakan kebutuhan fixture demo yang dijelaskan di atas.
