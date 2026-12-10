"""Resume library and cover letters (upload, list, rename, download, delete)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_session
from app.models import Application, CoverLetter, Resume
from app.schemas import ApplicationOut, DocumentOut, DocumentUpdate
from app.services import storage


def make_router(model, prefix: str, label: str, fk_attr: str) -> APIRouter:
    router = APIRouter(prefix=f"/{prefix}", tags=["documents"])
    fk = getattr(Application, fk_attr)

    def out(db: Session, doc) -> DocumentOut:
        o = DocumentOut.model_validate(doc)
        o.application_count = db.scalar(select(func.count()).select_from(Application).where(fk == doc.id)) or 0
        return o

    def get(db: Session, doc_id: int):
        doc = db.get(model, doc_id)
        if not doc:
            raise HTTPException(404, f"{label} not found")
        return doc

    @router.get("", response_model=list[DocumentOut], summary=f"List {label.lower()}s")
    def list_docs(db: Session = Depends(get_session)):
        return [out(db, d) for d in db.scalars(select(model).order_by(model.created_at.desc())).all()]

    @router.post("", response_model=DocumentOut, status_code=201, summary=f"Upload a {label.lower()} (PDF or DOCX)")
    async def upload(file: UploadFile = File(...), name: str | None = Form(None), notes: str | None = Form(None),
                     db: Session = Depends(get_session)):
        data = await file.read()
        try:
            ext, ctype = storage.validate_upload(file.filename or "", data)
            backend, path = storage.save_file(prefix, ext, data, ctype)
        except storage.StorageError as exc:
            raise HTTPException(422, str(exc)) from exc
        display = (name or "").strip() or (file.filename or "Untitled").rsplit(".", 1)[0]
        doc = model(name=display[:255], notes=notes, original_filename=(file.filename or f"file{ext}")[:255],
                    storage_backend=backend, storage_path=path, content_type=ctype, size_bytes=len(data))
        db.add(doc)
        db.commit()
        return out(db, doc)

    @router.patch("/{doc_id}", response_model=DocumentOut)
    def update(doc_id: int, body: DocumentUpdate, db: Session = Depends(get_session)):
        doc = get(db, doc_id)
        for k, v in body.model_dump(exclude_unset=True).items():
            if k == "name" and not v:
                continue
            setattr(doc, k, v)
        db.commit()
        return out(db, doc)

    @router.get("/{doc_id}/download", summary=f"Download a {label.lower()}")
    def download(doc_id: int, inline: bool = False, db: Session = Depends(get_session)):
        doc = get(db, doc_id)
        try:
            data = storage.read_file(doc.storage_backend, doc.storage_path)
        except storage.StorageError as exc:
            raise HTTPException(404, str(exc)) from exc
        disp = "inline" if inline else "attachment"
        safe = doc.original_filename.replace('"', "")
        return Response(data, media_type=doc.content_type, headers={"Content-Disposition": f'{disp}; filename="{safe}"'})

    @router.get("/{doc_id}/applications", response_model=list[ApplicationOut])
    def used_by(doc_id: int, db: Session = Depends(get_session)):
        from app.api.applications import app_out

        get(db, doc_id)
        return [app_out(a) for a in db.scalars(select(Application).where(fk == doc_id)).all()]

    @router.delete("/{doc_id}", status_code=204)
    def delete(doc_id: int, db: Session = Depends(get_session)):
        doc = get(db, doc_id)
        backend, path = doc.storage_backend, doc.storage_path
        db.delete(doc)
        db.commit()
        storage.delete_file(backend, path)

    return router


resumes_router = make_router(Resume, "resumes", "Resume", "resume_id")
cover_letters_router = make_router(CoverLetter, "cover-letters", "Cover letter", "cover_letter_id")
