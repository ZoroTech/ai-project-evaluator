import datetime
import io
from typing import List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from .. import models, schemas
from ..core.database import get_db
from ..core.deps import get_current_user, require_role
from ..services import ai as ai_service
from ..services import storage
from ..services.notify import notify_users

router = APIRouter(prefix="/projects/{project_id}/uploads", tags=["uploads"])


def _get_project_or_404(project_id: int, db: Session) -> models.Project:
    project = db.query(models.Project).filter(models.Project.id == project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    return project


def _get_student_profile(user: models.User, db: Session) -> Optional[models.StudentProfile]:
    return db.query(models.StudentProfile).filter(models.StudentProfile.user_id == user.id).first()


def _can_access_project(user: models.User, project: models.Project, db: Session) -> bool:
    """Mentor redesign: teachers see ONLY their assigned groups' documents.
    The old rule also let any teacher list/download uploads of ANY approved
    project, which broke mentor scoping. Coordinators now match the
    projects router (they see everything); students see only their own
    team's uploads, as before."""
    if user.role in (models.UserRole.admin, models.UserRole.coordinator):
        return True
    if user.role == models.UserRole.teacher:
        teacher = db.query(models.TeacherProfile).filter(models.TeacherProfile.user_id == user.id).first()
        return bool(teacher and teacher.id == project.teacher_id)
    if user.role == models.UserRole.student:
        student = _get_student_profile(user, db)
        if not student:
            return False
        if any(m.student_id == student.id for m in project.members):
            return True
        # Group proposals are visible to every group member, whether or not
        # they have a member row (same rule as the projects router).
        if project.group_id is not None:
            return db.query(models.GroupMember).filter(
                models.GroupMember.group_id == project.group_id,
                models.GroupMember.student_id == student.id).first() is not None
        return False
    return False


def _heuristic_progress_assessment(files_added, files_modified, files_removed, is_first_upload):
    total_changes = len(files_added) + len(files_modified) + len(files_removed)
    counts = f"{len(files_added)} added, {len(files_modified)} modified, {len(files_removed)} removed"
    if is_first_upload:
        level = "high" if files_added else "none"
        summary = f"Initial upload with {len(files_added)} file(s)."
    elif total_changes == 0:
        level, summary = "none", "No files changed since the last upload - no progress detected."
    elif total_changes >= 10:
        level, summary = "high", f"Substantial activity this increment: {counts}."
    elif total_changes >= 3:
        level, summary = "moderate", f"Some activity this increment: {counts}."
    else:
        level, summary = "low", f"Minimal activity this increment: {counts}."
    return {"summary": summary, "activity_level": level}


@router.post("", response_model=schemas.ProjectUploadOut, status_code=201)
async def upload_increment(
    project_id: int,
    file: UploadFile = File(...),
    notes: str = Form(default=""),
    user: models.User = Depends(require_role(models.UserRole.student)),
    db: Session = Depends(get_db),
):
    project = _get_project_or_404(project_id, db)
    student = _get_student_profile(user, db)
    if not student or not any(m.student_id == student.id for m in project.members):
        raise HTTPException(status_code=403, detail="Only members of this project's team can upload files")
    if not file.filename.lower().endswith(".zip"):
        raise HTTPException(status_code=400, detail="Please upload a .zip file of your project folder")

    zip_bytes = await file.read()
    try:
        manifest = storage.validate_and_read_manifest(zip_bytes)
    except storage.UploadRejected as e:
        raise HTTPException(status_code=400, detail=str(e))

    previous = db.query(models.ProjectUpload).filter(
        models.ProjectUpload.project_id == project_id).order_by(
        models.ProjectUpload.version_number.desc()).first()
    version_number = (previous.version_number + 1) if previous else 1
    is_first_upload = previous is None
    added, modified, removed = storage.compute_diff(
        previous.file_manifest if previous else [], manifest)

    try:
        storage_path = storage.upload_zip(f"projects/{project_id}/v{version_number}.zip", zip_bytes)
    except storage.StorageNotConfigured as e:
        raise HTTPException(status_code=503, detail=str(e))

    days_since_last = (datetime.datetime.utcnow() - previous.uploaded_at).days if previous else 0
    if ai_service.is_configured():
        try:
            assessment = ai_service.get_progress_assessment(
                project_title=project.title, notes=notes, days_since_last_upload=days_since_last,
                files_added=added, files_modified=modified, files_removed=removed,
                is_first_upload=is_first_upload)
            progress_source = "ai"
        except Exception as e:
            print(f"[uploads] AI progress assessment failed, falling back: {e}")
            assessment = _heuristic_progress_assessment(added, modified, removed, is_first_upload)
            progress_source = "heuristic"
    else:
        assessment = _heuristic_progress_assessment(added, modified, removed, is_first_upload)
        progress_source = "heuristic"

    upload = models.ProjectUpload(
        project_id=project_id, version_number=version_number, uploaded_by_id=student.id,
        original_filename=file.filename, storage_path=storage_path,
        file_count=len(manifest), total_size_bytes=sum(f["size"] for f in manifest),
        file_manifest=manifest, notes=notes or None,
        files_added=added, files_modified=modified, files_removed=removed,
        ai_progress_summary=assessment["summary"], ai_progress_source=progress_source,
        ai_activity_level=assessment.get("activity_level"),
    )
    db.add(upload)
    db.commit()
    db.refresh(upload)
    # Mentors are notified of document uploads on their assigned projects.
    if project.teacher:
        notify_users(db, [project.teacher.user_id],
                     f"New document uploaded for '{project.title}'",
                     f"Version {version_number} ({file.filename}) was uploaded by the team.",
                     kind="upload", project_id=project.id)
    return upload


@router.get("", response_model=List[schemas.ProjectUploadOut])
def list_uploads(
    project_id: int,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = _get_project_or_404(project_id, db)
    if not _can_access_project(user, project, db):
        raise HTTPException(status_code=403, detail="You don't have access to this project's files")
    return db.query(models.ProjectUpload).filter(
        models.ProjectUpload.project_id == project_id).order_by(
        models.ProjectUpload.version_number.desc()).all()


@router.get("/{upload_id}/download")
def download_upload(
    project_id: int,
    upload_id: int,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = _get_project_or_404(project_id, db)
    if not _can_access_project(user, project, db):
        raise HTTPException(status_code=403, detail="You don't have access to this project's files")
    upload = db.query(models.ProjectUpload).filter(
        models.ProjectUpload.id == upload_id,
        models.ProjectUpload.project_id == project_id).first()
    if not upload:
        raise HTTPException(status_code=404, detail="Upload not found")
    safe_title = "".join(c for c in project.title if c.isalnum() or c in " _-").strip() or "project"
    download_name = f"{safe_title}_v{upload.version_number}.zip"
    try:
        zip_bytes = storage.download_bytes(upload.storage_path)
    except storage.StorageNotConfigured as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception:
        raise HTTPException(status_code=404, detail="Stored file is no longer available")
    return StreamingResponse(
        io.BytesIO(zip_bytes), media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{download_name}"'},
    )
