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
- Tampilan mobile dan dark mode di luar scope.

## Assignment 2 · akses data dan simulasi

Implementasi dikerjakan di `fe/assignment-2`, dari `origin/main` terbaru saat mulai (`8bfdb0b`). Perubahan hanya pada template, aset frontend, route render halaman, dan dokumen FE. Tidak mengubah API backend, model, service, kriptografi, atau test backend. Tidak dipush.

### Membuka demo

Jalankan aplikasi dengan konfigurasi `.env` backend yang biasa, lalu:

```sh
uvicorn app.main:app --reload
```

| Tujuan | URL |
| --- | --- |
| Permintaan sebagai A | `/akses?mock=1&as=dzaky` |
| Permintaan sebagai B | `/akses?mock=1&as=yae` |
| Akun pembeli lainnya | `/akses?mock=1&as=bisma` atau `&as=ari` |
| Log normal | `/akses/a3f9c2?mock=1&as=dzaky&scenario=happy-path` |
| Teks diubah | `/akses/a3f9c2?mock=1&as=dzaky&scenario=tampered` |
| Tanda tangan palsu | `/akses/a3f9c2?mock=1&as=dzaky&scenario=forged` |
| Kunci untuk akun lain | `/akses/a3f9c2?mock=1&as=dzaky&scenario=wrong-key` |
| Tanpa tanda tangan | `/akses/a3f9c2?mock=1&as=dzaky&scenario=unsigned-happy` |
| Viewer contoh yang sudah terbuka | `/akses/d9f103/data?mock=1&as=dzaky` |
| Akun toko | `/toko?mock=1&role=store` |
| Sambung ke backend | `/akses?mock=0` |

Pergantian `as` dan perubahan permintaan disimpan dalam `sessionStorage` tab yang sama. Untuk demo A → B → A, gunakan **tab yang sama**: buat permintaan, pindah ke `as=yae`, setujui, salin blob, lalu pindah ke `as=dzaky` dan tempel di detail permintaan tersebut. Tab browser terpisah punya sesi mock masing-masing. `role=buyer` hanya mengganti peran; gunakan `as=dzaky` untuk memilih identitas A secara eksplisit.

Seed memuat dzaky, yae, bisma, serta ari (tanpa keypair), dua permintaan masuk menunggu, permintaan keluar menunggu/disetujui/terbuka, dan satu ditolak. Sesi mock Assignment 1 lama mendapat seed tambahan otomatis. Reset dengan `api.resetMock()` lalu muat ulang halaman, atau matikan dan nyalakan mock.

### Keputusan implementasi

- Referensi yang diberikan di akar repo disalin ke [`reference/akses-log-reference.html`](reference/akses-log-reference.html). Struktur kartu detail kunci, sembilan fase, log bertimestamp, dan langkah manual mengikuti referensi; CSS produksi memakai token `app.css`.
- Player tidak mengubah status atau izin permintaan. Hasil skenario berhasil hanya membuka simulasi; tab Data bersama tetap bergantung pada status API sebenarnya. Kontrol player tersedia hanya jika mock aktif dan URL memuat `scenario`.
- Mode Cepat mempercepat jeda eksekusi ×4; timestamp tetap memakai offset skenario asli. Setelah langkah manual, timestamp berikutnya ditambah 4,2 detik. Jam log memakai Asia/Jakarta.
- Blob mock adalah string `AWAN1.<base64url JSON metadata demo>.<base64url signature demo>`. Tidak ada K, private key, atau kriptografi browser yang dibuat. Blob terakhir disimpan di `accessBlobs` khusus untuk validasi mock, sesuai pengecualian dalam prompt; tidak dikembalikan oleh GET detail atau GET events dan tidak ditampilkan ulang.
- Blob dari approve hanya ada di dialog sampai ditutup. Tombol Selesai membutuhkan checkbox pengiriman; Escape juga menutup dan membersihkan dialog. Jika blob hilang, pemilik dapat mencabut permintaan yang disetujui agar peminta membuat permintaan baru. Mock mengizinkan beberapa permintaan untuk pasangan akun yang sama karena kontrak tidak menentukan larangan duplikat.
- Data bersama dibaca saat viewer dibuka dan tidak ditulis ke storage. Field `sharedData` dikecualikan dari serialisasi sesi mock. Meninggalkan tab Data bersama, berpindah halaman, atau terdeteksinya pencabutan membersihkan DOM dan object URL media. Nama, alamat, KTP, dan dokumen seed semuanya contoh.
- `api.sharedFile(requestId, file, alg)` menangani endpoint media bersama melalui fetch dengan sesi yang sama, termasuk 401. Halaman tidak memiliki percabangan untuk URL media mock/nyata. Di mock, route download yang sama memeriksa peminta, status, algoritma, dan ID file sebelum mengembalikan biner contoh.
- Log dipolling tiap 2 detik selama menunggu/disetujui. Viewer yang sedang terbuka juga memeriksa pencabutan tiap 2 detik dan ketika halaman kembali terlihat. Status terminal pada tab lain tidak dipolling terus-menerus. Pembacaan status saat aksi berlangsung diserialkan agar hasil approve/redeem/revoke tidak tertimpa respons lama.
- UI menampilkan field profil yang sama dengan halaman Profil, dengan markup baris label/kontrol baca saja. Foto KTP dan semua dokumen menggunakan endpoint akses bersama. AES/RC4/DES mengikuti kontrak dan tidak menjalankan dekripsi di browser.
- Error `code` dipertahankan oleh `ApiError` baik pada mock maupun fetch nyata. Blob yang gagal ditebus dibersihkan dari textarea; pengguna mendapat pesan sesuai kontrak serta saran meminta teks yang utuh untuk akunnya.

### Hasil checklist · 13 November 2026

Diuji dengan Uvicorn `app.main:app --reload`, Chromium headless melalui Playwright, desktop 1280 × 900 dan mobile 375 × 812. Dependensi Python yang sudah ditentukan repo dipasang di virtualenv sementara `/tmp`; konfigurasi server uji, database, dan storage memakai data sementara. Tidak menambah dependensi aplikasi atau CDN.

| No. | Pemeriksaan | Hasil |
| --- | --- | --- |
| 1 | A mencari yae, menulis catatan, mengirim permintaan, dan melihatnya di Keluar dengan status menunggu | Lulus |
| 2 | Pindah ke B, setujui, blob tampil sekali; Salin bekerja; checkbox mengaktifkan Selesai; dialog dibersihkan; approve kedua ditolak 409 | Lulus |
| 2 | Tombol WhatsApp membuka tab `wa.me`, pesan berisi blob utuh dan `/akses/{id}`; tautan email memiliki subjek dan isi yang benar | Lulus; navigasi WhatsApp diintersep oleh browser uji, tidak mengirim pesan |
| 3 | Kembali ke A, redeem blob utuh, akses terbuka, banner pemilik/waktu, foto KTP, dua dokumen, unduhan, dan pilihan AES/RC4/DES | Lulus |
| 4 | Teks asal → bad_format; satu karakter blob diubah → bad_signature; blob request lain → wrong_recipient; pesan dan saran tampil di form | Lulus |
| 5 | happy-path dan unsigned-happy berhasil; unsigned melewati Sign/Verify; tampered/forged gagal di Verify; wrong-key melewati Verify lalu gagal di Decrypt; fase lanjutan dilewati | Lulus untuk kelima skenario |
| 5 | Langkah manual menghentikan player, menampilkan textarea berisi contoh, memindahkan fokus, lalu melanjutkan setelah Buka akses | Lulus |
| 6 | Salin log menghasilkan teks polos; Unduh log menghasilkan `.log`; log tidak mengandung blob atau private key; implementasi mock tidak pernah menghasilkan nilai K/private key | Lulus |
| 6 | Data profil bersama tidak tersimpan di sessionStorage dan DOM viewer kosong setelah pindah ke Ringkasan; foto/dokumen memakai media bersama | Lulus |
| 7 | `role=store` diarahkan dari `/akses` ke `/toko` dan tidak mempunyai menu Akses data | Lulus |
| Tambahan | Daftar, log, dan viewer tidak meluap secara horizontal pada 375 px; tabel menjadi kartu, fase dapat digulir dalam wadahnya | Lulus; diperiksa juga lewat screenshot |
| Tambahan | Cabut akses memblokir viewer dan endpoint file berikutnya; status layar diperbarui setelah aksi | Lulus |
| Tambahan | Tidak ada error JavaScript browser sepanjang checklist; pemeriksaan sintaks semua JS yang diubah serta `git diff --check` | Lulus |

Mode **mock mati** juga diuji melalui intersepsi respons API di browser sesuai kontrak: blob buram diteruskan tanpa parsing oleh halaman, error.code tetap tampil, media diambil melalui fetch nyata ke endpoint bersama, ketiga algoritma dikirim ke server, kontrol skenario tersembunyi, pencabutan saat viewer terbuka membersihkan data melalui polling, dan 401 media mengarahkan ke `/masuk?...&sesi=habis`.

Backend Assignment 2 belum diimplementasikan dalam pekerjaan ini. Pengujian mock mati di atas memverifikasi perilaku FE terhadap respons kontrak, **bukan integrasi dengan implementasi BE Assignment 2 yang sesungguhnya**. Setelah BE siap, matikan mock dan ulangi checklist dengan dua akun nyata, termasuk validasi kriptografi server, persistensi kunci terbungkus, otorisasi, dan pencabutan akses. Kontrak lengkap ada di [`FE-NEEDS.md`](FE-NEEDS.md#assignment-2-endpoint-yang-dibutuhkan-fe).
