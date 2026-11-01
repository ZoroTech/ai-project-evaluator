"""Seeds the 80 verified historical projects into Supabase PostgreSQL.

Idempotent (skips existing titles). Historical records are created as
approved projects supervised by a login-disabled system teacher
("Project Archive"), because the schema requires a teacher FK. Original
mentor names were not in the source extract and are never invented.
Run: python -m app.seed (from backend/)
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from app.core.database import SessionLocal  # noqa: E402
from app import models  # noqa: E402

ARCHIVE_TEACHER_EMAIL = "project.archive@pvppcoe.ac.in"


def main():
    data_path = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                             "data", "historical_projects.json")
    with open(data_path, encoding="utf-8") as f:
        records = json.load(f)

    db = SessionLocal()
    try:
        archive_user = db.query(models.User).filter(
            models.User.email == ARCHIVE_TEACHER_EMAIL).first()
        if not archive_user:
            archive_user = models.User(
                email=ARCHIVE_TEACHER_EMAIL, hashed_password=None,
                full_name="Project Archive", role=models.UserRole.teacher,
                auth_provider="system", email_verified=True, is_active=False)
            db.add(archive_user)
            db.flush()
        archive_teacher = db.query(models.TeacherProfile).filter(
            models.TeacherProfile.user_id == archive_user.id).first()
        if not archive_teacher:
            archive_teacher = models.TeacherProfile(user_id=archive_user.id, department="Archive")
            db.add(archive_teacher)
            db.flush()

        inserted = skipped = 0
        for record in records:
            title = (record.get("title") or "").strip()
            if not title:
                continue
            existing = db.query(models.Project).filter(models.Project.title == title).first()
            if existing:
                skipped += 1
                continue
            db.add(models.Project(
                title=title,
                description=(record.get("description") or "").strip(),
                domain=record.get("domain") or "General",
                status=models.ProjectStatus.approved,
                teacher_id=archive_teacher.id,
                academic_year=record.get("academic_year"),
                source="historical_workbook",
                is_historical=True,
            ))
            inserted += 1
        db.commit()
        print(f"Historical seed complete: inserted={inserted} skipped={skipped} total={len(records)}")
    finally:
        db.close()


if __name__ == "__main__":
    main()
