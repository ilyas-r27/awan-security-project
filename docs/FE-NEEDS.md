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


## Assignment 2: endpoint yang dibutuhkan FE


Implementasikan semua ini di mock dengan bentuk JSON **persis** seperti di bawah, lalu salin bagian ini ke `docs/FE-NEEDS.md` dengan judul "Assignment 2: endpoint yang dibutuhkan FE". Hanya role `buyer` yang memakai fitur ini; akun `store` tidak melihat menunya.

| Method | Path                                                  | Body                     | Response                                                                                                                                           |
| ------ | ----------------------------------------------------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/users?q=`                                           | –                        | `{items:[{id, username, has_keypair, fingerprint}]}` (tanpa diri sendiri, tanpa data pribadi)                                                      |
| POST   | `/access-requests`                                    | `{owner_user_id, note?}` | `{id, status:"menunggu"}`                                                                                                                          |
| GET    | `/access-requests?box=incoming\|outgoing`             | –                        | `{items:[AccessRequest]}`                                                                                                                          |
| GET    | `/access-requests/{id}`                               | –                        | `AccessRequest`                                                                                                                                    |
| POST   | `/access-requests/{id}/approve`                       | –                        | `{id, status:"disetujui", key_blob, key_fingerprint, signed}` **key_blob hanya dikembalikan sekali**                                               |
| POST   | `/access-requests/{id}/reject`                        | `{reason?}`              | `{id, status:"ditolak"}`                                                                                                                           |
| POST   | `/access-requests/{id}/redeem`                        | `{key_blob}`             | `{id, status:"terbuka"}` atau error (lihat kode di bawah)                                                                                          |
| POST   | `/access-requests/{id}/revoke`                        | –                        | `{id, status:"dicabut"}` (oleh B)                                                                                                                  |
| GET    | `/access-requests/{id}/data?alg=aes`                  | –                        | `{owner:{id, username}, profile:{...sama seperti GET /profile}, id_card_file_id, files:[...sama seperti GET /files]}` hanya kalau status `terbuka` |
| GET    | `/access-requests/{id}/files/{file_id}/download?alg=` | –                        | file biner (media/unduhan)                                                                                                                         |
| GET    | `/access-requests/{id}/events`                        | –                        | `{items:[AccessEvent]}` urut waktu                                                                                                                 |

```jsonc
// AccessRequest
{
  "id": "a3f9c2",                       // string pendek
  "requester": {"id": 1, "username": "dzaky", "fingerprint": "91:c0:..."},
  "owner":     {"id": 2, "username": "yae",   "fingerprint": "4b:e2:..."},
  "status": "menunggu",                 // menunggu | disetujui | ditolak | terbuka | dicabut
  "note": "Untuk verifikasi klaim bersama",
  "signed": true,                       // apakah key blob ditandatangani B
  "key_fingerprint": "7f:3a:...:e1",    // SHA-256 dari K, BUKAN K-nya; null sebelum disetujui
  "created_at": "2026-11-13T14:02:11+07:00",
  "approved_at": null, "opened_at": null
}

// AccessEvent (dipakai halaman log)
{
  "at": "2026-11-13T14:05:40.121+07:00",
  "phase": "Generate K",                // Request | Approve | Generate K | Encrypt | Sign | Kirim (WA) | Verify | Decrypt | Open
  "actor": "server",                    // A | B | server | -
  "op": "generate_key",                 // request_access | approve | reject | generate_key | encrypt_data | store_key | encrypt_key | sign | export_blob | out_of_band | verify_signature | decrypt_key | key_hygiene | open_data | done | abort | revoke
  "message": "kunci sesi dibuat  AES-256",
  "detail": {"alg": "AES-256", "fp": "7f:3a:...:e1"},   // bebas, hanya data tidak rahasia
  "duration_ms": 0.4,                   // null kalau tidak relevan
  "result": null                        // null | valid | match | ok | invalid
}
```

Error `redeem` memakai `{"detail": "...", "code": "..."}` dengan status 400:

- `bad_format` "Teks kunci tidak dikenali. Pastikan disalin utuh."
- `bad_signature` "Tanda tangan tidak valid. Teks diubah atau bukan dari pemilik data." (hanya kalau `signed`)
- `wrong_recipient` "Kunci ini dibungkus untuk akun lain."
- `tampered` "Teks kunci rusak atau sudah diubah." (dekripsi RSA-OAEP gagal)

Format `key_blob` diperlakukan FE sebagai string buram. Di mock gunakan bentuk `AWAN1.<base64url(json)>.<base64url(sig)>` supaya terlihat realistis dan bisa "dirusak" untuk demo.


Aturan otorisasi: hanya buyer; daftar sesuai sesi; detail/log hanya peserta; approve/reject/revoke hanya pemilik; redeem/data/media hanya peminta. Data/media membutuhkan status terbuka, dan pencabutan harus memblokir permintaan berikutnya. Error menggunakan code pada level teratas bersama detail. Media diambil dengan credentials same-origin; 401 tetap mengarahkan ke /masuk. Jangan kirim key_blob pada GET detail/log; approve hanya sekali.
