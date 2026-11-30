"""Assignment 3: tanda tangan digital PDF (PAdES, RSA-2048 + SHA-256) dengan pyHanko.

Tanda tangan tertanam di PDF sebagai incremental update, sehingga bisa diverifikasi juga oleh
Adobe Acrobat dan PDF reader lain. Sertifikat X.509 self-signed dibuat dari pasangan kunci RSA user.
Semua proses di memori (BytesIO); tidak ada file sementara.
"""

import hashlib
import logging
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from io import BytesIO

from asn1crypto import keys as asn1_keys
from asn1crypto import x509 as asn1_x509
from Crypto.PublicKey.RSA import RsaKey
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID
from pyhanko.pdf_utils.incremental_writer import IncrementalPdfFileWriter
from pyhanko.pdf_utils.reader import PdfFileReader
from pyhanko.sign import fields, signers
from pyhanko.sign.validation import validate_pdf_signature
from pyhanko.sign.validation.status import ModificationLevel, SignatureCoverageLevel
from pyhanko_certvalidator import ValidationContext
from pyhanko_certvalidator.registry import SimpleCertificateStore

log = logging.getLogger("awan.pdfsign")

SIGNATURE_ALGORITHM = "RSA-2048 SHA-256 (PAdES)"
CERT_DAYS = 5 * 365
ORGANIZATION = "Awan Brankas Bukti Unboxing"


class SignError(Exception):
    """PDF tidak bisa dibaca/ditandatangani (rusak, terenkripsi password, dsb.)."""


def _cryptography_key(key: RsaKey):
    return serialization.load_der_private_key(key.export_key("DER", pkcs=8), password=None)


def make_certificate(key: RsaKey, username: str) -> bytes:
    """Sertifikat X.509 self-signed (DER) untuk public key user, CN = username."""
    priv = _cryptography_key(key)
    name = x509.Name([
        x509.NameAttribute(NameOID.COMMON_NAME, username),
        x509.NameAttribute(NameOID.ORGANIZATION_NAME, ORGANIZATION),
    ])
    now = datetime.now(timezone.utc)
    cert = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(priv.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(minutes=5))
        .not_valid_after(now + timedelta(days=CERT_DAYS))
        .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
        .add_extension(x509.KeyUsage(
            digital_signature=True, content_commitment=True, key_encipherment=False, data_encipherment=False,
            key_agreement=False, key_cert_sign=False, crl_sign=False, encipher_only=False, decipher_only=False,
        ), critical=True)
        .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.EMAIL_PROTECTION]), critical=False)
        .add_extension(x509.SubjectKeyIdentifier.from_public_key(priv.public_key()), critical=False)
        .sign(priv, hashes.SHA256())
    )
    return cert.public_bytes(serialization.Encoding.DER)


def cert_pem(cert_der: bytes) -> str:
    return x509.load_der_x509_certificate(cert_der).public_bytes(serialization.Encoding.PEM).decode()


def key_fingerprint_from_spki(spki_der: bytes) -> str:
    """Sama formatnya dengan rsa.fingerprint: SHA-256 SubjectPublicKeyInfo, hex berpasangan."""
    hx = hashlib.sha256(spki_der).hexdigest()
    return ":".join(hx[i : i + 2] for i in range(0, len(hx), 2))


def cert_key_fingerprint(cert_der: bytes) -> str:
    return key_fingerprint_from_spki(asn1_x509.Certificate.load(cert_der).public_key.dump())


def sign_pdf(data: bytes, key: RsaKey, cert_der: bytes, signer_name: str) -> bytes:
    """Kembalikan PDF baru dengan tanda tangan PAdES tertanam. Raise SignError kalau PDF tidak bisa diproses."""
    cert = asn1_x509.Certificate.load(cert_der)
    signer = signers.SimpleSigner(
        signing_cert=cert,
        signing_key=asn1_keys.PrivateKeyInfo.load(key.export_key("DER", pkcs=8)),
        cert_registry=SimpleCertificateStore.from_certs([cert]),
    )
    meta = signers.PdfSignatureMetadata(
        field_name=f"Awan_{uuid.uuid4().hex[:8]}",
        subfilter=fields.SigSeedSubFilter.PADES,
        md_algorithm="sha256",
        name=signer_name,
        reason="Ditandatangani pemilik dokumen di Awan",
        location="Awan: Brankas Bukti Unboxing",
    )
    try:
        writer = IncrementalPdfFileWriter(BytesIO(data), strict=False)
        if writer.prev.encrypted:
            raise SignError("PDF dilindungi password")
        out = signers.sign_pdf(writer, meta, signer=signer)
    except SignError:
        raise
    except Exception as exc:  # pyHanko melempar banyak jenis error untuk PDF rusak
        raise SignError(type(exc).__name__) from None
    return out.getvalue()


@dataclass
class SignatureInfo:
    field_name: str
    intact: bool
    trusted: bool
    signed_at: datetime | None
    whole_document: bool
    signer_common_name: str | None
    cert_der: bytes
    key_fingerprint: str


def read_signatures(data: bytes,
                    lookup: Callable[[set[str]], dict[str, bytes]] | None = None) -> list[SignatureInfo]:
    """Semua tanda tangan di PDF, urut seperti di dokumen.

    `lookup(fingerprints)` mengembalikan {key_fingerprint: cert_der} sertifikat yang dikenal aplikasi.
    Tanda tangan dianggap terpercaya hanya kalau public key-nya milik user terdaftar. Raise SignError
    kalau PDF tidak bisa dibaca.
    """
    try:
        reader = PdfFileReader(BytesIO(data), strict=False)
        if reader.encrypted:
            raise SignError("PDF dilindungi password")
        embedded = list(reader.embedded_signatures)
    except SignError:
        raise
    except Exception as exc:
        raise SignError(type(exc).__name__) from None

    certs = []
    for sig in embedded:
        try:
            cert = sig.signer_cert
            certs.append((sig, cert, key_fingerprint_from_spki(cert.public_key.dump())))
        except Exception:
            log.info("tanda tangan tanpa sertifikat terbaca field=%s", sig.field_name)
    known_certs = lookup({fp for _, _, fp in certs}) if lookup and certs else {}

    result: list[SignatureInfo] = []
    for sig, cert, fp in certs:
        cert_der = cert.dump()
        roots = []
        known = known_certs.get(fp)
        if known is not None:  # hanya sertifikat yang tersimpan di server yang dipercaya
            roots.append(asn1_x509.Certificate.load(known))
        vc = ValidationContext(trust_roots=roots, allow_fetching=False)
        try:
            st = validate_pdf_signature(sig, vc)
            intact, trusted = bool(st.intact and st.valid), bool(st.trusted)
            whole = (st.coverage == SignatureCoverageLevel.ENTIRE_FILE
                     and st.modification_level in (None, ModificationLevel.NONE))
            signed_at = st.signer_reported_dt
        except Exception as exc:
            log.info("validasi tanda tangan gagal field=%s err=%s", sig.field_name, type(exc).__name__)
            intact, trusted, whole, signed_at = False, False, False, None
        try:
            cn = cert.subject.native.get("common_name")
        except Exception:
            cn = None
        result.append(SignatureInfo(sig.field_name, intact, trusted, signed_at, whole, cn, cert_der, fp))
    return result
