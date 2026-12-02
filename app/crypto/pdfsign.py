"""Assignment 3: tanda tangan digital PDF (PAdES, RSA-2048 + SHA-256).

Pembagian kerja dengan library (sesuai aturan tugas):
- pyHanko HANYA dipakai untuk membaca dan menulis struktur PDF (field tanda tangan, incremental update).
- hashlib untuk SHA-256, PyCryptodome untuk RSA (PKCS#1 v1.5), asn1crypto untuk encode/decode DER.
- Logika tanda tangan dan verifikasi ditulis di sini: placeholder /Contents dan /ByteRange, hash atas
  ByteRange, susunan CMS (signed attributes), tanda tangan RSA, penanaman ke PDF, dan seluruh
  pemeriksaan saat verifikasi.

Format mengikuti PAdES (/SubFilter /ETSI.CAdES.detached) supaya juga terbaca Adobe Acrobat.
Semua proses di memori (BytesIO); tidak ada file sementara.
"""

import hashlib
import logging
import re
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from io import BytesIO

from asn1crypto import algos, cms, tsp  # noqa: F401  (tsp mendaftarkan atribut signing_certificate_v2)
from asn1crypto import x509 as asn1_x509
from Crypto.Hash import SHA256
from Crypto.PublicKey import RSA
from Crypto.PublicKey.RSA import RsaKey
from Crypto.Signature import pkcs1_15
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID
from pyhanko.pdf_utils import generic
from pyhanko.pdf_utils.incremental_writer import IncrementalPdfFileWriter
from pyhanko.pdf_utils.reader import PdfFileReader
from pyhanko.sign.fields import SigFieldSpec, append_signature_field

log = logging.getLogger("awan.pdfsign")

SIGNATURE_ALGORITHM = "RSA-2048 SHA-256 (PAdES)"
CERT_DAYS = 5 * 365
ORGANIZATION = "Awan Brankas Bukti Unboxing"
WIB = timezone(timedelta(hours=7))

# Ruang yang dipesan untuk CMS di /Contents (byte). CMS kita sekitar 1,3 KB.
CONTENTS_BYTES = 4096
# Placeholder /ByteRange: lebar tetap supaya bisa ditimpa tanpa menggeser isi file.
BYTERANGE_PLACEHOLDER = b"[0 9999999999 9999999999 9999999999]"


class SignError(Exception):
    """PDF tidak bisa dibaca/ditandatangani (rusak, terenkripsi password, dsb.)."""


# --- Sertifikat ---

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


# --- Tanda tangan ---

class _Raw(generic.PdfObject):
    """Objek PDF yang ditulis apa adanya (dipakai untuk placeholder /ByteRange)."""

    def __init__(self, raw: bytes):
        self.raw = raw

    def write_to_stream(self, stream, handler=None, container_ref=None):
        stream.write(self.raw)


def _pdf_date(dt: datetime) -> str:
    return dt.astimezone(WIB).strftime("D:%Y%m%d%H%M%S+07'00'")


def _parse_pdf_date(value) -> datetime | None:
    m = re.match(r"D:(\d{14})([+-])(\d{2})'?(\d{2})", str(value or ""))
    if not m:
        return None
    sign = 1 if m.group(2) == "+" else -1
    tz = timezone(sign * timedelta(hours=int(m.group(3)), minutes=int(m.group(4))))
    return datetime.strptime(m.group(1), "%Y%m%d%H%M%S").replace(tzinfo=tz)


def _with_placeholder(data: bytes, signer_name: str, signed_at: datetime) -> bytes:
    """Langkah 1: tambahkan field tanda tangan dengan /Contents kosong (incremental update).

    Library PDF hanya dipakai di sini untuk menulis objeknya; isinya kita tentukan sendiri.
    """
    writer = IncrementalPdfFileWriter(BytesIO(data), strict=False)
    if writer.prev.encrypted:
        raise SignError("PDF dilindungi password")
    field_name = f"Awan_{uuid.uuid4().hex[:8]}"
    append_signature_field(writer, SigFieldSpec(sig_field_name=field_name))

    sig = generic.DictionaryObject({
        generic.NameObject("/Type"): generic.NameObject("/Sig"),
        generic.NameObject("/Filter"): generic.NameObject("/Adobe.PPKLite"),
        generic.NameObject("/SubFilter"): generic.NameObject("/ETSI.CAdES.detached"),
        generic.NameObject("/ByteRange"): _Raw(BYTERANGE_PLACEHOLDER),
        generic.NameObject("/Contents"): generic.ByteStringObject(bytes(CONTENTS_BYTES)),
        generic.NameObject("/M"): generic.TextStringObject(_pdf_date(signed_at)),
        generic.NameObject("/Name"): generic.TextStringObject(signer_name),
        generic.NameObject("/Reason"): generic.TextStringObject("Ditandatangani pemilik dokumen di Awan"),
        generic.NameObject("/Location"): generic.TextStringObject("Awan: Brankas Bukti Unboxing"),
    })
    field = next(f.get_object() for f in writer.root["/AcroForm"]["/Fields"]
                 if f.get_object().get("/T") == field_name)
    field[generic.NameObject("/V")] = writer.add_object(sig)
    writer.update_container(field)

    out = BytesIO()
    writer.write(out)
    return out.getvalue()


def _signed_attributes(digest: bytes, cert: asn1_x509.Certificate) -> cms.CMSAttributes:
    """Atribut yang ikut ditandatangani: jenis isi, hash dokumen, dan hash sertifikat penanda tangan.

    signing-certificate-v2 mengikat sertifikat ke tanda tangan (wajib di PAdES), jadi sertifikat
    tidak bisa ditukar tanpa merusak tanda tangan. Waktu tanda tangan ada di /M (ikut ter-hash).
    """
    ess = tsp.SigningCertificateV2({"certs": [tsp.ESSCertIDv2({
        "hash_algorithm": algos.DigestAlgorithm({"algorithm": "sha256"}),
        "cert_hash": hashlib.sha256(cert.dump()).digest(),
    })]})
    return cms.CMSAttributes([
        cms.CMSAttribute({"type": "content_type", "values": ["data"]}),
        cms.CMSAttribute({"type": "message_digest", "values": [digest]}),
        cms.CMSAttribute({"type": "signing_certificate_v2", "values": [ess]}),
    ])


def _build_cms(digest: bytes, key: RsaKey, cert: asn1_x509.Certificate) -> bytes:
    """Langkah 3: susun CMS SignedData dan tandatangani signed attributes dengan RSA."""
    attrs = _signed_attributes(digest, cert)
    signature = pkcs1_15.new(key).sign(SHA256.new(attrs.dump()))
    signer = cms.SignerInfo({
        "version": "v1",
        "sid": cms.SignerIdentifier({"issuer_and_serial_number": cms.IssuerAndSerialNumber({
            "issuer": cert.issuer, "serial_number": cert.serial_number,
        })}),
        "digest_algorithm": algos.DigestAlgorithm({"algorithm": "sha256"}),
        "signed_attrs": attrs,
        "signature_algorithm": algos.SignedDigestAlgorithm({"algorithm": "sha256_rsa"}),
        "signature": signature,
    })
    signed_data = cms.SignedData({
        "version": "v1",
        "digest_algorithms": [algos.DigestAlgorithm({"algorithm": "sha256"})],
        "encap_content_info": {"content_type": "data"},
        "certificates": [cert],
        "signer_infos": [signer],
    })
    return cms.ContentInfo({"content_type": "signed_data", "content": signed_data}).dump()


def sign_pdf(data: bytes, key: RsaKey, cert_der: bytes, signer_name: str) -> bytes:
    """Kembalikan PDF baru dengan tanda tangan PAdES tertanam. Raise SignError kalau PDF tidak bisa diproses."""
    try:
        pdf = _with_placeholder(data, signer_name, datetime.now(timezone.utc))
    except SignError:
        raise
    except Exception as exc:  # PDF rusak: pyHanko melempar banyak jenis error
        raise SignError(type(exc).__name__) from None

    # Langkah 2: hitung ByteRange = seluruh file kecuali isi <...> di /Contents, lalu hash.
    hole = b"<" + b"0" * (2 * CONTENTS_BYTES) + b">"
    start = pdf.rfind(hole)
    br_pos = pdf.rfind(BYTERANGE_PLACEHOLDER)
    if start < 0 or br_pos < 0:
        raise SignError("placeholder tidak ditemukan")
    end = start + len(hole)
    byte_range = f"[0 {start} {end} {len(pdf) - end}]".encode().ljust(len(BYTERANGE_PLACEHOLDER))
    pdf = pdf[:br_pos] + byte_range + pdf[br_pos + len(BYTERANGE_PLACEHOLDER):]
    digest = hashlib.sha256(pdf[:start] + pdf[end:]).digest()

    # Langkah 3-4: tandatangani, lalu tanam CMS (hex) ke lubang /Contents tanpa mengubah panjang file.
    cms_der = _build_cms(digest, key, asn1_x509.Certificate.load(cert_der))
    if len(cms_der) > CONTENTS_BYTES:
        raise SignError("ruang tanda tangan tidak cukup")
    contents = b"<" + cms_der.hex().upper().encode().ljust(2 * CONTENTS_BYTES, b"0") + b">"
    return pdf[:start] + contents + pdf[end:]


# --- Verifikasi ---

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


def _sig_dicts(reader: PdfFileReader) -> list[tuple[str, generic.DictionaryObject]]:
    """Semua field tanda tangan yang sudah terisi (/FT /Sig dengan /V), termasuk di dalam /Kids."""
    acro = reader.root.get("/AcroForm")
    if acro is None:
        return []
    found, stack = [], list(acro.get_object().get("/Fields", []))
    while stack:
        field = stack.pop().get_object()
        stack.extend(field.get("/Kids", []))
        value = field.get("/V")
        if field.get("/FT") == "/Sig" and value is not None:
            found.append((str(field.get("/T", "")), value.get_object()))
    return found


def _check_byte_range(data: bytes, br: list[int], contents: bytes) -> bool:
    """ByteRange harus [0, a, b, c] dan celah a..b tepat berisi <hex /Contents>."""
    if len(br) != 4 or br[0] != 0 or not (0 < br[1] < br[2]) or br[3] < 0 or br[2] + br[3] > len(data):
        return False
    hole = data[br[1]:br[2]]
    if hole[:1] != b"<" or hole[-1:] != b">":
        return False
    try:
        return bytes.fromhex(hole[1:-1].decode("ascii")) == contents
    except ValueError:
        return False


def _signer_cert(signed_data: cms.SignedData, signer: cms.SignerInfo) -> asn1_x509.Certificate | None:
    sid = signer["sid"]
    if sid.name != "issuer_and_serial_number":
        return None
    want = sid.chosen
    for c in signed_data["certificates"] or []:
        cert = c.chosen
        if cert.issuer == want["issuer"] and cert.serial_number == want["serial_number"].native:
            return cert
    return None


def _attr(attrs: cms.CMSAttributes, name: str):
    for a in attrs:
        if a["type"].native == name:
            return a["values"][0]
    return None


def _verify_one(data: bytes, field_name: str, sig: generic.DictionaryObject,
                lookup: Callable[[set[str]], dict[str, bytes]] | None) -> SignatureInfo | None:
    try:
        br = [int(x) for x in sig["/ByteRange"]]
        contents = bytes(sig["/Contents"])
        info = cms.ContentInfo.load(contents)  # sisa nol (padding) di ujung diabaikan
        signed_data = info["content"]
        signer = signed_data["signer_infos"][0]
        cert = _signer_cert(signed_data, signer)
    except Exception as exc:
        log.info("tanda tangan tidak terbaca field=%s err=%s", field_name, type(exc).__name__)
        return None
    if cert is None:
        log.info("sertifikat penanda tangan tidak ada field=%s", field_name)
        return None

    fp = key_fingerprint_from_spki(cert.public_key.dump())
    known = (lookup({fp}) if lookup else {}).get(fp)
    signed_at = _parse_pdf_date(sig.get("/M"))
    try:
        cn = cert.subject.native.get("common_name")
    except Exception:
        cn = None
    whole = _check_byte_range(data, br, contents) and br[2] + br[3] == len(data)
    result = SignatureInfo(field_name, False, False, signed_at, whole, cn, cert.dump(), fp)

    # 1) Struktur: ByteRange sah dan algoritma yang kita dukung.
    if not _check_byte_range(data, br, contents):
        return result
    if (info["content_type"].native != "signed_data"
            or signer["digest_algorithm"]["algorithm"].native != "sha256"
            or signer["signature_algorithm"].signature_algo != "rsassa_pkcs1v15"):
        return result
    attrs = signer["signed_attrs"]
    if not attrs:
        return result

    # 2) Hash dokumen sekarang harus sama dengan hash yang tercatat saat ditandatangani.
    digest = hashlib.sha256(data[:br[1]] + data[br[2]:br[2] + br[3]]).digest()
    recorded = _attr(attrs, "message_digest")
    if recorded is None or recorded.native != digest or _attr(attrs, "content_type").native != "data":
        return result

    # 3) Tanda tangan RSA atas signed attributes. Kunci diambil dari sertifikat yang tersimpan di server
    #    kalau penanda tangan dikenal; kalau tidak, dari sertifikat yang tertanam (hasilnya tidak dipercaya).
    key_spki = asn1_x509.Certificate.load(known).public_key.dump() if known else cert.public_key.dump()
    to_verify = b"\x31" + attrs.dump()[1:]  # [0] IMPLICIT -> SET, seperti yang ditandatangani
    try:
        pkcs1_15.new(RSA.import_key(key_spki)).verify(SHA256.new(to_verify), signer["signature"].native)
    except (ValueError, TypeError):
        return result
    result.intact = True

    # 4) Sertifikat harus sama dengan yang diikat signing-certificate-v2, dan milik user Awan.
    ess = _attr(attrs, "signing_certificate_v2")
    cert_bound = ess is not None and any(
        c["cert_hash"].native == hashlib.sha256(cert.dump()).digest() for c in ess["certs"]
    )
    result.trusted = bool(known) and cert_bound
    return result


def read_signatures(data: bytes,
                    lookup: Callable[[set[str]], dict[str, bytes]] | None = None) -> list[SignatureInfo]:
    """Verifikasi semua tanda tangan di PDF, urut dari yang pertama dibuat.

    `lookup(fingerprints)` mengembalikan {key_fingerprint: cert_der} sertifikat yang dikenal aplikasi.
    Tanda tangan dianggap terpercaya hanya kalau public key-nya milik user terdaftar. Raise SignError
    kalau PDF tidak bisa dibaca.
    """
    try:
        reader = PdfFileReader(BytesIO(data), strict=False)
        if reader.encrypted:
            raise SignError("PDF dilindungi password")
        sigs = _sig_dicts(reader)
    except SignError:
        raise
    except Exception as exc:
        raise SignError(type(exc).__name__) from None

    def end_of(sig) -> int:
        try:
            br = [int(x) for x in sig["/ByteRange"]]
            return br[2] + br[3]
        except Exception:
            return 0

    result = []
    for name, sig in sorted(sigs, key=lambda item: end_of(item[1])):
        info = _verify_one(data, name, sig, lookup)
        if info is not None:
            result.append(info)
    return result
