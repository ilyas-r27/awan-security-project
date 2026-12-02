"""Assignment 3: tanda tangan digital PDF (PAdES) dengan private key pemilik."""

import pytest
from asn1crypto import x509 as asn1_x509
from Crypto.PublicKey import RSA
from pyhanko.pdf_utils.reader import PdfFileReader

from app.config import get_settings
from app.crypto import pdfsign, rsa
from app.services import signatures as sig_service
from scripts.seed_akses import pdf_contoh
from tests.conftest import create_user, login_client
from tests.test_files import content, me, upload

PENANDA = "SlipGajiRahasia7781"
ALL = {"profile": False, "id_card": False, "documents": True}


def real_pdf(text: str = PENANDA) -> bytes:
    return pdf_contoh(text)


def download(client, file_id, alg="aes"):
    r = client.get(f"/files/{file_id}/download?alg={alg}")
    assert r.status_code == 200, r.text
    return r.content


def verify_raw(client, data: bytes):
    return client.post("/signatures/verify", content=data, headers={"Content-Type": "application/pdf"})


def flip(data: bytes, needle: bytes) -> bytes:
    i = data.index(needle)
    return data[:i] + bytes([data[i] ^ 0x01]) + data[i + 1:]


@pytest.fixture
def owner():
    user = create_user("buyer")
    c = login_client(user)
    c.user = user
    yield c
    c.__exit__(None, None, None)


@pytest.fixture
def signed_pdf(owner):
    original = real_pdf()
    body = upload(owner, "document", "slip-gaji.pdf", original).json()
    return original, body


# --- Tanda tangan saat upload ---

def test_pdf_upload_langsung_ditandatangani_dan_tertanam(owner, signed_pdf):
    original, body = signed_pdf
    data = download(owner, body["id"])
    assert data != original and data.startswith(original)  # incremental update: isi asli tetap
    assert body["size_bytes"] == len(data)
    sigs = PdfFileReader(__import__("io").BytesIO(data)).embedded_signatures
    assert len(sigs) == 1
    assert sigs[0].sig_object["/SubFilter"] == "/ETSI.CAdES.detached"  # PAdES, terbaca Adobe


def test_ketiga_algoritma_mengembalikan_pdf_bertanda_tangan_yang_sama(owner, signed_pdf):
    _, body = signed_pdf
    assert download(owner, body["id"], "aes") == download(owner, body["id"], "rc4") == download(owner, body["id"], "des")


def test_verifikasi_valid_dengan_penanda_tangan_pemilik(owner, signed_pdf):
    _, body = signed_pdf
    r = owner.get(f"/files/{body['id']}/signature")
    assert r.status_code == 200, r.text
    v = r.json()
    assert v["signed"] is True and v["valid"] is True
    assert v["signer"]["username"] == owner.user.username and v["signer"]["user_id"] == owner.user.id
    assert v["signed_at"].endswith("+07:00")
    assert v["algorithm"] == "RSA-2048 SHA-256 (PAdES)"
    assert v["signatures"][0]["intact"] and v["signatures"][0]["trusted"] and v["signatures"][0]["covers_whole_file"]
    assert "valid" in v["message"].lower()


def test_tanda_tangan_memakai_kunci_rsa_pemilik(owner, signed_pdf):
    _, body = signed_pdf
    pem = owner.get("/keys/me").json()["public_key_pem"]
    v = owner.get(f"/files/{body['id']}/signature").json()
    assert v["signatures"][0]["certificate_fingerprint"] == rsa.fingerprint(pem)
    cert = owner.get("/signatures/certificate").json()
    assert cert["fingerprint"] == rsa.fingerprint(pem)
    assert cert["certificate_pem"].startswith("-----BEGIN CERTIFICATE-----")


def test_pdf_hasil_unduh_bisa_diverifikasi_ulang(owner, signed_pdf):
    _, body = signed_pdf
    r = verify_raw(owner, download(owner, body["id"], "des"))
    assert r.status_code == 200 and r.json()["valid"] is True and r.json()["file_id"] is None


def test_pdf_diubah_satu_byte_tidak_valid(owner, signed_pdf):
    _, body = signed_pdf
    data = download(owner, body["id"])
    r = verify_raw(owner, flip(data, PENANDA.encode()))
    assert r.status_code == 200, r.text
    v = r.json()
    assert v["signed"] is True and v["valid"] is False
    assert v["signatures"][0]["intact"] is False
    assert "diubah" in v["message"]


def _cms_hex(data: bytes) -> tuple[int, int]:
    """Posisi awal dan akhir (tanpa padding nol) blob CMS hex di /Contents."""
    start = data.index(b"/Contents <") + len(b"/Contents <")
    end = data.index(b">", start)
    return start, len(data[start:end].rstrip(b"0")) + start


def _flip_hex(data: bytes, pos: int) -> bytes:
    return data[:pos] + (b"1" if data[pos:pos + 1] != b"1" else b"2") + data[pos + 1:]


def test_nilai_tanda_tangan_diubah_tidak_valid(owner, signed_pdf):
    _, body = signed_pdf
    data = download(owner, body["id"])
    _, end = _cms_hex(data)
    v = verify_raw(owner, _flip_hex(data, end - 20)).json()  # di dalam nilai tanda tangan RSA
    assert v["valid"] is False and v["signatures"][0]["intact"] is False


def test_penyerang_mengaku_sebagai_pemilik_tidak_dipercaya(owner, signed_pdf):
    """Kunci lain dengan sertifikat ber-CN username pemilik: isi utuh tapi tidak terpercaya."""
    key = RSA.generate(2048)
    palsu = pdfsign.make_certificate(key, owner.user.username)
    data = pdfsign.sign_pdf(real_pdf(), key, palsu, owner.user.username)
    v = verify_raw(owner, data).json()
    assert v["valid"] is False and v["signer"]["username"] is None
    assert v["signer"]["common_name"] == owner.user.username


def test_tambahan_setelah_ditandatangani_terdeteksi(owner, signed_pdf):
    _, body = signed_pdf
    data = download(owner, body["id"]) + b"\n% tambahan\n"
    v = verify_raw(owner, data).json()
    assert v["valid"] is False and v["signatures"][0]["covers_whole_file"] is False


def test_penanda_tangan_tidak_dikenal(owner):
    key = RSA.generate(2048)
    data = pdfsign.sign_pdf(real_pdf(), key, pdfsign.make_certificate(key, "orang_luar"), "orang_luar")
    v = verify_raw(owner, data).json()
    assert v["signed"] is True and v["valid"] is False
    assert v["signer"]["username"] is None and v["signer"]["common_name"] == "orang_luar"
    assert v["signatures"][0]["intact"] is True and "tidak dikenal" in v["message"]


def test_verifikasi_pdf_tanpa_tanda_tangan(owner):
    v = verify_raw(owner, real_pdf()).json()
    assert v["signed"] is False and v["valid"] is False and v["signatures"] == []


def test_verifikasi_bukan_pdf_400(owner):
    assert verify_raw(owner, b"MZ\x90\x00bukan pdf").status_code == 400
    assert verify_raw(owner, b"%PDF-1.4\nrusak tanpa xref").status_code == 400


def test_verifikasi_tanpa_login_401(client):
    assert verify_raw(client, real_pdf()).status_code == 401
    assert client.get("/signatures/certificate").status_code == 401


# --- File non-PDF dan PDF yang tidak bisa dibaca ---

def test_file_non_pdf_tidak_ditandatangani(owner):
    png = content("png", 2048)
    f = upload(owner, "id_card", "ktp.png", png).json()
    assert download(owner, f["id"]) == png
    assert owner.get(f"/files/{f['id']}/signature").status_code == 400
    assert owner.post(f"/files/{f['id']}/sign").status_code == 400
    docx = upload(owner, "document", "a.docx", content("docx", 2048)).json()
    assert owner.get(f"/files/{docx['id']}/signature").status_code == 400


def test_pdf_rusak_tetap_tersimpan_tanpa_tanda_tangan(owner):
    rusak = content("pdf", 4096)
    f = upload(owner, "document", "rusak.pdf", rusak)
    assert f.status_code == 201
    assert download(owner, f.json()["id"]) == rusak
    v = owner.get(f"/files/{f.json()['id']}/signature").json()
    assert v["signed"] is False and "tidak bisa dibaca" in v["message"]
    r = owner.post(f"/files/{f.json()['id']}/sign")
    assert r.status_code == 400 and "tidak bisa ditandatangani" in r.json()["detail"]


# --- Tanda tangani PDF lama ---

def test_tandatangani_pdf_lama(owner, monkeypatch):
    monkeypatch.setattr(sig_service, "sign_for_upload", lambda db, user, data: None)
    original = real_pdf("PDF lama sebelum Assignment 3")
    f = upload(owner, "document", "lama.pdf", original).json()
    monkeypatch.undo()
    assert download(owner, f["id"]) == original
    assert owner.get(f"/files/{f['id']}/signature").json()["signed"] is False

    root = get_settings().storage_dir
    before = {p for p in root.rglob("*") if p.is_file()}
    r = owner.post(f"/files/{f['id']}/sign")
    assert r.status_code == 200, r.text
    assert r.json()["valid"] is True and r.json()["file_id"] == f["id"]
    after = {p for p in root.rglob("*") if p.is_file()}
    assert len(after) == len(before) and after != before  # 3 ciphertext lama diganti 3 baru

    datas = [download(owner, f["id"], alg) for alg in ("aes", "rc4", "des")]
    assert datas[0] == datas[1] == datas[2] and datas[0].startswith(original)
    listed = next(x for x in owner.get("/files?category=document").json()["items"] if x["id"] == f["id"])
    assert listed["size_bytes"] == len(datas[0])
    assert owner.get(f"/files/{f['id']}/signature").json()["valid"] is True


def test_tidak_bisa_tandatangani_dua_kali(owner, signed_pdf):
    _, body = signed_pdf
    r = owner.post(f"/files/{body['id']}/sign")
    assert r.status_code == 400 and r.json()["detail"] == "PDF ini sudah kamu tandatangani"


def test_pdf_bertanda_tangan_pihak_lain_ditandatangani_ulang_pemilik(owner):
    key = RSA.generate(2048)
    luar = pdfsign.sign_pdf(real_pdf(), key, pdfsign.make_certificate(key, "notaris"), "notaris")
    f = upload(owner, "document", "dari-notaris.pdf", luar).json()
    v = owner.get(f"/files/{f['id']}/signature").json()
    assert len(v["signatures"]) == 2
    assert v["signatures"][0]["signer"]["common_name"] == "notaris"
    assert v["signer"]["username"] == owner.user.username and v["valid"] is True


# --- Hak akses ---

def test_orang_lain_404(owner, signed_pdf, buyer, store):
    _, body = signed_pdf
    assert buyer.get(f"/files/{body['id']}/signature").status_code == 404
    assert buyer.post(f"/files/{body['id']}/sign").status_code == 404
    assert store.get(f"/files/{body['id']}/signature").status_code == 404
    assert store.post(f"/files/{body['id']}/sign").status_code == 403


def test_toko_lewat_klaim_bisa_verifikasi(owner):
    toko_user = create_user("store", store_name="Toko Elektra")
    toko = login_client(toko_user)
    try:
        pkg = owner.post("/packages", json={"item_name": "Monitor", "store": "Toko Elektra",
                                            "order_no": "INV/1"}).json()
        f = upload(owner, "document", "invoice.pdf", real_pdf("Invoice Elektra"), package_id=pkg["id"]).json()
        assert toko.get(f"/files/{f['id']}/signature").status_code == 404
        r = owner.post("/claims", json={"package_id": pkg["id"], "store_user_id": toko_user.id, "message": "Rusak"})
        assert r.status_code == 201, r.text
        v = toko.get(f"/files/{f['id']}/signature")
        assert v.status_code == 200 and v.json()["valid"] is True
        assert v.json()["signer"]["username"] == owner.user.username
    finally:
        toko.__exit__(None, None, None)


def test_toko_tetap_bisa_unduh_setelah_pdf_lama_ditandatangani(owner, monkeypatch):
    toko_user = create_user("store", store_name="Toko Gadgetin")
    toko = login_client(toko_user)
    try:
        pkg = owner.post("/packages", json={"item_name": "HP", "store": "Toko Gadgetin", "order_no": "INV/2"}).json()
        monkeypatch.setattr(sig_service, "sign_for_upload", lambda db, user, data: None)
        f = upload(owner, "document", "nota.pdf", real_pdf("Nota"), package_id=pkg["id"]).json()
        monkeypatch.undo()
        owner.post("/claims", json={"package_id": pkg["id"], "store_user_id": toko_user.id, "message": "Mati"})
        assert owner.post(f"/files/{f['id']}/sign").status_code == 200
        for alg in ("aes", "rc4", "des"):
            assert toko.get(f"/files/{f['id']}/download?alg={alg}").content == download(owner, f["id"], alg)
        assert toko.get(f"/files/{f['id']}/signature").json()["valid"] is True
    finally:
        toko.__exit__(None, None, None)


def test_peminta_assignment2_bisa_verifikasi(owner, signed_pdf, buyer):
    _, body = signed_pdf
    req = buyer.post("/access-requests", json={"username": owner.user.username, "scope": ALL}).json()
    url = f"/access-requests/{req['id']}/files/{body['id']}/signature"
    code = owner.post(f"/access-requests/{req['id']}/approve", json={"valid_days": 7}).json()["access_code"]
    assert buyer.get(url).status_code == 400  # kode belum ditempel
    assert buyer.post(f"/access-requests/{req['id']}/redeem", json={"access_code": code}).status_code == 200
    r = buyer.get(url)
    assert r.status_code == 200, r.text
    assert r.json()["valid"] is True and r.json()["signer"]["username"] == owner.user.username
    assert owner.get(url).status_code == 404  # pemilik bukan peminta


# --- Keamanan penyimpanan ---

def test_plaintext_pdf_dan_private_key_tidak_tersimpan(owner, signed_pdf, tmp_root):
    _, body = signed_pdf
    marker = PENANDA.encode()
    root = get_settings().storage_dir
    for p in root.rglob("*"):
        if p.is_file():
            assert marker not in p.read_bytes()
    db_bytes = (tmp_root / "test.db").read_bytes()
    assert marker not in db_bytes
    from app.db import SessionLocal
    from app.models import User
    from app.services import keypairs
    with SessionLocal() as db:
        priv = keypairs.load_private_key(db, db.get(User, owner.user.id))
    assert priv.export_key("DER", pkcs=8) not in db_bytes


def test_unduh_sertifikat_cer(owner):
    r = owner.get("/signatures/certificate.cer")
    assert r.status_code == 200 and r.headers["content-type"] == "application/pkix-cert"
    cert = asn1_x509.Certificate.load(r.content)
    assert cert.subject.native["common_name"] == owner.user.username
    assert cert.self_signed == "maybe"
    assert me(owner) == owner.user.id


# --- Logika sendiri vs. verifikator pihak ketiga ---

def _pyhanko_sign(data: bytes, key, cert_der: bytes) -> bytes:
    """Tanda tangan buatan library lain (pyHanko), hanya untuk menguji interoperabilitas di test."""
    from io import BytesIO

    from asn1crypto import keys as asn1_keys
    from pyhanko.pdf_utils.incremental_writer import IncrementalPdfFileWriter
    from pyhanko.sign import fields, signers
    from pyhanko_certvalidator.registry import SimpleCertificateStore

    cert = asn1_x509.Certificate.load(cert_der)
    signer = signers.SimpleSigner(signing_cert=cert,
                                  signing_key=asn1_keys.PrivateKeyInfo.load(key.export_key("DER", pkcs=8)),
                                  cert_registry=SimpleCertificateStore.from_certs([cert]))
    meta = signers.PdfSignatureMetadata(field_name="Luar", subfilter=fields.SigSeedSubFilter.PADES,
                                        md_algorithm="sha256")
    return signers.sign_pdf(IncrementalPdfFileWriter(BytesIO(data)), meta, signer=signer).getvalue()


def test_tanda_tangan_kita_diterima_verifikator_pihak_ketiga(owner, signed_pdf):
    """Pengganti Adobe di test: validator pyHanko membaca tanda tangan buatan kita sebagai PAdES sah."""
    from io import BytesIO

    from pyhanko.sign.validation import validate_pdf_signature
    from pyhanko.sign.validation.status import SignatureCoverageLevel
    from pyhanko_certvalidator import ValidationContext

    _, body = signed_pdf
    data = download(owner, body["id"])
    cert = asn1_x509.Certificate.load(owner.get("/signatures/certificate.cer").content)
    sig = PdfFileReader(BytesIO(data)).embedded_signatures[0]
    st = validate_pdf_signature(sig, ValidationContext(trust_roots=[cert], allow_fetching=False))
    assert st.intact and st.valid and st.trusted and st.bottom_line
    assert st.coverage == SignatureCoverageLevel.ENTIRE_FILE
    assert st.signing_cert.subject.native["common_name"] == owner.user.username


def test_verifikasi_kita_membaca_tanda_tangan_pihak_ketiga(owner):
    key = RSA.generate(2048)
    data = _pyhanko_sign(real_pdf(), key, pdfsign.make_certificate(key, "notaris"))
    v = verify_raw(owner, data).json()
    assert v["signed"] is True and v["signatures"][0]["intact"] is True
    assert v["signer"]["common_name"] == "notaris" and v["valid"] is False  # utuh, tapi bukan user Awan


def test_byterange_dimanipulasi_tidak_valid(owner, signed_pdf):
    """Celah ByteRange digeser supaya sebagian isi PDF tidak ikut di-hash."""
    _, body = signed_pdf
    data = download(owner, body["id"])
    i = data.index(b"/ByteRange [0 ")
    j = data.index(b"]", i) + 1
    a, b, c = (int(x) for x in data[i + len(b"/ByteRange [0 "):j - 1].split())
    fake = f"/ByteRange [0 {a - 50} {b} {c}]".encode().ljust(j - i)
    v = verify_raw(owner, data[:i] + fake + data[j:]).json()
    assert v["valid"] is False and v["signatures"][0]["intact"] is False


def test_tanda_tangan_dipindah_ke_pdf_lain_tidak_valid(owner, signed_pdf):
    _, body = signed_pdf
    asli = download(owner, body["id"])
    lain = owner.post("/files", data={"category": "document"},
                      files={"file": ("lain.pdf", real_pdf("Dokumen lain"), "application/pdf")}).json()
    target = download(owner, lain["id"])
    s1, e1 = asli.index(b"/Contents <") + 10, asli.index(b">", asli.index(b"/Contents <")) + 1
    s2, e2 = target.index(b"/Contents <") + 10, target.index(b">", target.index(b"/Contents <")) + 1
    swapped = target[:s2] + asli[s1:e1] + target[e2:]
    assert verify_raw(owner, swapped).json()["valid"] is False


def test_logika_tanda_tangan_tidak_memakai_signer_validator_library():
    """Aturan tugas: library hanya untuk baca/tulis PDF, hash, dan RSA. Sign/verify ditulis sendiri."""
    import inspect

    src = inspect.getsource(pdfsign)
    for forbidden in ("pyhanko.sign.signers", "pyhanko.sign.validation", "validate_pdf_signature",
                      "sign_pdf(writer", "pyhanko_certvalidator"):
        assert forbidden not in src
