# Kebutuhan FE dari BE

Hal yang dibutuhkan halaman FE tapi belum tertulis jelas di kontrak PRD. Usulan di bawah sudah dipakai mock; kalau BE memilih bentuk lain, kabari supaya mock dan kontrak di PRD ikut diubah.

## Respons yang belum ada di kontrak

| Endpoint | Yang dipakai FE | Usulan |
| --- | --- | --- |
| `POST /packages` | Hanya `id` (untuk upload file lalu pindah ke `/paket/{id}`) | 201, bentuk sama dengan `GET /packages/{id}` (`files: []`, `claim: null`) |
| `POST /auth/register` | Tidak dipakai; FE langsung memanggil `POST /auth/login` setelahnya | 201 dengan bentuk `/auth/me`. Boleh juga langsung memasang cookie. |
| `POST /claims/{id}/replies` | Tidak dipakai; FE memuat ulang `GET /claims/{id}` | 201 dengan objek balasan `{id, author_role, author_name, body, created_at}` |
| `DELETE /files/{id}` | Hanya status 2xx | 204 tanpa body |
| `PUT /profile` | `updated_at` | Bentuk sama dengan `GET /profile` |
| `POST /auth/logout` | Hanya status 2xx | 200 atau 204 |

## Perilaku yang diharapkan

- **`GET /profile` untuk user baru**: 200 dengan semua field `data` bernilai `null`, `id_card_file_id: null`, dan `updated_at: null`, bukan 404. Halaman Profil langsung dibuka setelah daftar.
- **Status 401 hanya untuk "belum masuk / sesi habis"**: FE selalu mengarahkan 401 ke `/masuk`, kecuali di `/auth/login` dan `/auth/register`. Login gagal boleh 401 atau 400; FE selalu menampilkan "Username atau password salah." Peran yang salah (mis. pembeli memanggil `PATCH /claims/{id}`) sebaiknya 403 atau 404, bukan 401.
- **Format error**: `{"detail": "pesan untuk user"}` dalam bahasa Indonesia. FE menampilkan `detail` apa adanya. Error validasi FastAPI (422, `detail` berupa array) juga terbaca, tapi pesannya kurang ramah.
- **Download** (`/files/{id}/download?alg=`):
  - dipakai langsung sebagai `<video src>`, `<img src>`, dan link unduh, jadi auth harus lewat cookie, bukan header;
  - `Content-Type` sesuai `mime_type` asli;
  - `Content-Disposition: attachment; filename="<nama asli>"` untuk dokumen, `inline` untuk video dan gambar;
  - dukung header `Range` supaya video bisa di-seek.
- **`PATCH /claims/{id}`**: field `reply` bisa berupa string kosong saat toko memilih "Terima" tanpa pesan. BE sebaiknya tidak membuat balasan kosong.
- **`POST /files` dengan `category=id_card`**: FE menganggap foto baru menggantikan yang lama dan memperbarui `id_card_file_id` di profil. Tanpa `package_id`.
- **Batas ukuran dan jenis**: FE sudah memvalidasi di klien (video ≤ 100 MB MP4/MKV/MOV, dokumen ≤ 20 MB PDF/DOC/DOCX/XLS/XLSX, KTP ≤ 5 MB JPG/PNG). BE tetap perlu menolak dengan 413/400 dan `detail`.
- **`GET /claims` untuk pembeli** dipakai Brankas untuk badge status per paket (lewat `package_id`).
- **`GET /claims/{id}`** perlu `files[].category` supaya FE bisa memilih video untuk pemutar.
- **`GET /stats`**: FE menggambar kombinasi kategori × algoritma apa pun yang ada di `per_category`. Kalau BE hanya mengisi sebagian, grafiknya tetap jalan.

## Di `app/main.py` (kerangka dari FE)

- Ada exception handler: request `GET` 404 dengan header `Accept: text/html` (browser membuka URL) di-render sebagai halaman "Data tidak ditemukan". Panggilan `fetch` dari FE memakai `Accept: application/json`, jadi tetap menerima `{"detail": ...}`. Kalau handler ini mengganggu, silakan disesuaikan.
- Tempat include router API sudah ditandai `# BE: include router API di sini (auth, profile, packages, files, claims, stats)`.
- Router halaman memakai path `/masuk`, `/daftar`, `/brankas`, `/unboxing/baru`, `/paket/{id}`, `/paket/{id}/klaim`, `/profil`, `/statistik`, `/toko`, `/toko/klaim/{id}`, `/tidak-ditemukan`. Jangan sampai bentrok dengan path API.


## Assignment 2: kontrak aktif dan kebutuhan log admin

Frontend mengikuti **docs/api-contract.md**, bagian “Assignment 2: permintaan akses data”. Tidak ada usulan endpoint pembeli tambahan. ID permintaan integer; pembuatan memakai username dan cakupan; persetujuan memakai valid_days; kode akses dapat diambil ulang pemilik; penebusan memakai access_code; akses terbuka ditentukan oleh status disetujui dan redeemed. Error ditampilkan dari detail server apa adanya.

### Kebutuhan backend berikutnya (belum diimplementasikan)

- Role `admin` untuk pihak yang memeriksa lalu lintas berbagi data, dengan otorisasi terpisah dari pembeli/toko. Jangan memberikan akses plaintext atau material kunci kepada admin.
- `GET /admin/access-requests`: daftar semua permintaan dengan metadata peserta, cakupan, status, waktu keputusan, masa berlaku, dan status penebusan. Usulan respons `{items: [AccessRequest]}` mengikuti objek permintaan kontrak aktif, dengan pagination bila diperlukan.
- `GET /admin/access-requests/{id}/events`: usulan respons `{items: [AccessEvent]}`, urut waktu. Setiap event memiliki bentuk berikut:

```json
{
  "at": "2026-11-30T10:05:40.121+07:00",
  "phase": "Generate K",
  "actor": "server",
  "op": "generate_key",
  "message": "Kunci berbagi dibuat · AES-256",
  "detail": {"alg": "AES-256", "fingerprint": "sha256 fingerprint saja"},
  "duration_ms": 0.4,
  "result": null
}
```

Fase: `Request`, `Approve`, `Generate K`, `Encrypt`, `Kirim (WA)`, `Decrypt`, `Open`. `result` boleh null atau penanda hasil (misalnya `match`, `ok`, `invalid`). Durasi null jika tidak tersedia. `at` adalah waktu kejadian sebenarnya; FE tidak akan mengarang waktu penebusan/pencabutan yang tidak disediakan API.

`detail` **hanya metadata tidak rahasia**, misalnya algoritma, fingerprint, jumlah/ukuran item. Jangan sertakan nilai kunci berbagi, private key, password, plaintext profil/dokumen, atau access_code. Event/daftar admin juga tidak boleh membocorkan metadata kepada peran lain. Pengiriman WA/email terjadi di luar aplikasi, sehingga event kirim hanya dapat menunjukkan ekspor/aksi yang benar-benar diamati server.

Saat ini komponen `components/access_log.html` + `js/access-log.js` memakai timeline ringkasan dari respons permintaan. Keduanya dapat digunakan ulang pada halaman admin ketika role dan endpoint tersedia. FE tidak membuat role admin dan tidak memanggil endpoint admin/event yang belum tersedia.

### Batas metadata yang tersedia

API permintaan tidak menyediakan timestamp penebusan/pencabutan, fingerprint kunci berbagi, atau durasi operasi kripto. Timeline saat ini menandai waktu yang tidak diketahui dengan “–” dan tidak menampilkan durasi. Fingerprint peminta diperoleh secara resmi melalui respons approve/code dan ditampilkan pada dialog kode akses.

### Catatan integrasi backend

Hasil pengujian integrasi dan hambatan yang benar-benar ditemukan dicatat di FE-NOTES.md. Tidak ada perubahan backend yang dilakukan frontend.

## Assignment 3: integrasi PDF dan kebutuhan demo

Frontend memakai kontrak Assignment 3 yang sudah ada pada docs/api-contract.md: status/sign file, signature access-scoped, verifikasi body PDF mentah, metadata sertifikat, dan unduhan .cer. Tidak membutuhkan perubahan bentuk JSON atau endpoint tambahan untuk fitur yang dikerjakan. Message/detail server dipertahankan apa adanya; validitas tidak dihitung ulang oleh FE.

Tidak ada backend blocker pada pengujian yang dicatat di FE-NOTES.md. Satu kebutuhan persiapan demo: `seed_akses.py` membuat PDF sebagai dokumen tanpa package_id dan tidak menyiapkan paket unboxing. Untuk langsung membuka PDF contoh pada Detail paket, tim BE dapat menambahkan fixture paket yang berisi PDF, termasuk satu PDF legacy unsigned jika ingin mendemokan POST sign. Alternatif yang sudah tersedia adalah membuat paket dan mengupload PDF melalui UI. FE tidak mengaitkan ulang dokumen ke paket secara otomatis dan tidak mengubah script seed.

Impor sertifikat di Adobe merupakan langkah pada perangkat pengguna; FE menyediakan public certificate .cer dan petunjuk, tanpa mengubah trust store atau mengirim private key.
