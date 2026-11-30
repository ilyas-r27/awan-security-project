"""Assignment 3: tanda tangan digital PDF dengan private key pemilik, dan verifikasinya.

- PDF yang diupload langsung ditandatangani (di memori) sebelum dienkripsi AES/RC4/DES.
- PDF lama (atau yang gagal ditandatangani saat upload) bisa ditandatangani lewat POST /files/{id}/sign.
- Verifikasi membaca tanda tangan yang tertanam di PDF. Penanda tangan dianggap terpercaya kalau
  public key di sertifikatnya milik user Awan (tabel user_certificates).
"""

import logging

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.crypto import pdfsign, rsa
from app.crypto.keys import derive_user_keys
from app.crypto.pdfsign import SIGNATURE_ALGORITHM, SignError, SignatureInfo
from app.crypto.vault import unwrap_key
from app.models import File, FileKey, User, UserCertificate
from app.services import keypairs
from app.services.files import read_plain, replace_content
from app.timeutil import to_wib_iso

log = logging.getLogger("awan.signatures")

PDF_MIME = "application/pdf"
MAX_VERIFY_BYTES = 20 * 1024 * 1024


class SignatureError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status = status
        self.detail = detail


# --- Sertifikat ---

def get_certificate(db: Session, user: User) -> UserCertificate:
    """Sertifikat self-signed user; dibuat (bersama pasangan kunci) kalau belum ada."""
    kp = keypairs.ensure_keypair(db, user)
    fp = rsa.fingerprint(kp.public_pem)
    row = db.scalar(select(UserCertificate).where(UserCertificate.user_id == user.id))
    if row is not None and row.key_fingerprint == fp:
        return row
    cert_der = pdfsign.make_certificate(keypairs.load_private_key(db, user), user.username)
    if row is None:
        row = UserCertificate(user_id=user.id, key_fingerprint=fp, cert_der=cert_der)
        db.add(row)
    else:
        row.key_fingerprint, row.cert_der = fp, cert_der
    try:
        db.commit()
    except IntegrityError:  # request lain membuatnya lebih dulu
        db.rollback()
        row = db.scalar(select(UserCertificate).where(UserCertificate.user_id == user.id))
    log.info("sertifikat user_id=%s siap", user.id)
    return row


def certificate_out(db: Session, user: User) -> dict:
    row = get_certificate(db, user)
    return {"username": user.username, "certificate_pem": pdfsign.cert_pem(row.cert_der),
            "fingerprint": row.key_fingerprint, "algorithm": SIGNATURE_ALGORITHM}


# --- Tanda tangan ---

def _sign_bytes(db: Session, user: User, data: bytes) -> bytes:
    cert = get_certificate(db, user)
    return pdfsign.sign_pdf(data, keypairs.load_private_key(db, user), cert.cert_der, user.username)


def sign_for_upload(db: Session, user: User, data: bytes) -> bytes | None:
    """PDF bertanda tangan, atau None kalau PDF tidak bisa diproses (tetap disimpan tanpa tanda tangan)."""
    try:
        return _sign_bytes(db, user, data)
    except SignError as exc:
        log.info("PDF upload tidak ditandatangani user_id=%s size=%d alasan=%s", user.id, len(data), exc)
        return None


def _owned_pdf(db: Session, owner: User, file_id: int) -> File:
    f = db.get(File, file_id)
    if f is None or f.user_id != owner.id:
        raise SignatureError(404, "File tidak ditemukan")
    if f.mime_type != PDF_MIME:
        raise SignatureError(400, "Hanya file PDF yang bisa ditandatangani")
    return f


def sign_file(db: Session, owner: User, file_id: int) -> dict:
    f = _owned_pdf(db, owner, file_id)
    keys = {k.algorithm: k for k in f.keys if k.user_id == owner.id}
    k = keys["aes"]
    data = read_plain(f, "aes", unwrap_key(derive_user_keys(owner.key_salt)["aes"], k.wrap_nonce, k.wrapped_key, k.wrap_tag))
    own_fp = get_certificate(db, owner).key_fingerprint
    try:
        current = pdfsign.read_signatures(data)
    except SignError:
        raise SignatureError(400, "PDF ini tidak bisa ditandatangani (rusak atau dilindungi password)") from None
    if current and current[-1].key_fingerprint == own_fp and current[-1].intact and current[-1].whole_document:
        raise SignatureError(400, "PDF ini sudah kamu tandatangani")
    try:
        signed = _sign_bytes(db, owner, data)
    except SignError:
        raise SignatureError(400, "PDF ini tidak bisa ditandatangani (rusak atau dilindungi password)") from None
    replace_content(db, f, owner, signed)
    log.info("tanda tangan file_id=%s user_id=%s size=%d", f.id, owner.id, len(signed))
    return verify_bytes(db, signed, f.id)


# --- Verifikasi ---

def _signer(db: Session, info: SignatureInfo) -> dict:
    row = db.scalar(select(UserCertificate).where(UserCertificate.key_fingerprint == info.key_fingerprint))
    user = db.get(User, row.user_id) if row else None
    return {"user_id": user.id if user else None, "username": user.username if user else None,
            "common_name": info.signer_common_name}


def _message(last: SignatureInfo, signer: dict) -> tuple[bool, str]:
    who = signer["username"] or signer["common_name"] or "penanda tangan"
    if not last.intact:
        return False, "Tanda tangan tidak valid: isi dokumen sudah diubah setelah ditandatangani"
    if not last.whole_document:
        return False, f"Tanda tangan {who} asli, tapi ada perubahan pada PDF setelah ditandatangani"
    if not last.trusted or signer["username"] is None:
        return False, "Isi dokumen utuh, tapi penanda tangan tidak dikenal di Awan"
    return True, f"Tanda tangan valid. Dokumen tidak berubah sejak ditandatangani {who}"


def verify_bytes(db: Session, data: bytes, file_id: int | None = None) -> dict:
    base = {"file_id": file_id, "algorithm": SIGNATURE_ALGORITHM}
    try:
        infos = pdfsign.read_signatures(data, lambda fps: {fp: der for fp, der in db.execute(
            select(UserCertificate.key_fingerprint, UserCertificate.cert_der)
            .where(UserCertificate.key_fingerprint.in_(fps))
        )})
    except SignError:
        if file_id is None:
            raise SignatureError(400, "File bukan PDF yang bisa dibaca") from None
        return {**base, "signed": False, "valid": False, "message": "PDF ini tidak bisa dibaca untuk diverifikasi",
                "signer": None, "signed_at": None, "signatures": []}

    if not infos:
        return {**base, "signed": False, "valid": False, "message": "PDF ini belum ditandatangani",
                "signer": None, "signed_at": None, "signatures": []}
    items = []
    for info in infos:
        signer = _signer(db, info)
        items.append({"signer": signer, "signed_at": to_wib_iso(info.signed_at), "intact": info.intact,
                      "trusted": info.trusted and signer["username"] is not None,
                      "covers_whole_file": info.whole_document, "certificate_fingerprint": info.key_fingerprint})
    last = infos[-1]
    valid, message = _message(last, items[-1]["signer"])
    log.info("verifikasi file_id=%s tanda_tangan=%d valid=%s", file_id, len(infos), valid)
    return {**base, "signed": True, "valid": valid, "message": message,
            "signer": items[-1]["signer"], "signed_at": items[-1]["signed_at"], "signatures": items}


def _check_pdf(f: File) -> None:
    if f.mime_type != PDF_MIME:
        raise SignatureError(400, "Hanya file PDF yang punya tanda tangan digital")


def file_signature(db: Session, user: User, file_id: int) -> dict:
    """Pemilik atau toko yang punya kunci file (lewat klaim). Selain itu 404."""
    fk = db.scalar(select(FileKey).where(
        FileKey.file_id == file_id, FileKey.user_id == user.id, FileKey.algorithm == "aes",
    ))
    f = db.get(File, file_id) if fk else None
    if f is None:
        raise SignatureError(404, "File tidak ditemukan")
    _check_pdf(f)
    key = unwrap_key(derive_user_keys(user.key_salt)["aes"], fk.wrap_nonce, fk.wrapped_key, fk.wrap_tag)
    return verify_bytes(db, read_plain(f, "aes", key), f.id)


def verify_shared(db: Session, f: File, file_key: bytes) -> dict:
    _check_pdf(f)
    return verify_bytes(db, read_plain(f, "aes", file_key), f.id)
