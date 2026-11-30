"""Assignment 3: sertifikat penanda tangan dan verifikasi PDF yang diunggah langsung."""

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_user
from app.models import User
from app.schemas import CertificateOut, SignatureOut
from app.services import signatures as service

router = APIRouter(prefix="/signatures", tags=["signatures"])

VERIFY_DOC = {"requestBody": {"required": True, "content": {"application/pdf": {
    "schema": {"type": "string", "format": "binary"}}}}}


@router.get("/certificate", response_model=CertificateOut,
            summary="Sertifikat X.509 milikku (dibuat kalau belum ada)")
def my_certificate(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.certificate_out(db, user)


@router.get("/certificate.cer", summary="Unduh sertifikat (.cer) untuk diimpor ke Adobe sebagai trusted")
def download_certificate(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = service.get_certificate(db, user)
    return Response(row.cert_der, media_type="application/pkix-cert", headers={
        "Content-Disposition": f'attachment; filename="awan-{user.username}.cer"',
        "Cache-Control": "no-store",
    })


@router.post("/verify", response_model=SignatureOut, openapi_extra=VERIFY_DOC,
             summary="Verifikasi PDF yang diunggah (body = isi PDF mentah, bukan multipart)")
async def verify_upload(request: Request, _user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    # Dibaca langsung ke memori (bukan UploadFile yang bisa menulis file temporary ke disk).
    length = request.headers.get("content-length")
    if length and length.isdigit() and int(length) > service.MAX_VERIFY_BYTES:
        raise HTTPException(413, "Ukuran PDF maksimal 20 MB")
    buf = bytearray()
    async for chunk in request.stream():
        buf += chunk
        if len(buf) > service.MAX_VERIFY_BYTES:
            raise HTTPException(413, "Ukuran PDF maksimal 20 MB")
    data = bytes(buf)
    if not data.startswith(b"%PDF-"):
        raise HTTPException(400, "File bukan PDF yang bisa dibaca")
    try:
        return await run_in_threadpool(service.verify_bytes, db, data)
    except service.SignatureError as exc:
        raise HTTPException(exc.status, exc.detail) from None
