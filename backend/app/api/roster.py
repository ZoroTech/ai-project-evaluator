import csv
import io
from typing import List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy.orm import Session

from .. import models, schemas
from ..core.database import get_db
from ..core.deps import require_role
from ..services.audit import log_event

router = APIRouter(prefix="/roster", tags=["roster"])

# Roster import never creates user accounts — accounts are created when a
# rostered person signs in. This keeps bulk import from provisioning
# accounts nobody asked for.
_ROSTER_ROLES = {"student": models.UserRole.student, "teacher": models.UserRole.teacher}


def _parse_csv_rows(raw: bytes) -> List[dict]:
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise HTTPException(status_code=400, detail="CSV file must be UTF-8 encoded")
    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames or "email" not in [f.strip().lower() for f in reader.fieldnames]:
        raise HTTPException(status_code=400, detail="CSV must have an 'email' column")
    rows = []
    for row in reader:
        rows.append({(k.strip().lower() if k else ""): (v.strip() if isinstance(v, str) else v)
                     for k, v in row.items()})
    return rows


def _parse_xlsx_rows(raw: bytes) -> List[dict]:
    try:
        import openpyxl
    except ImportError:
        raise HTTPException(
            status_code=400, detail="XLSX import needs the 'openpyxl' package; upload a CSV instead")
    wb = openpyxl.load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
    ws = wb.active
    rows = list(ws.iter_rows(values_only=True))
    if not rows:
        raise HTTPException(status_code=400, detail="Spreadsheet is empty")
    headers = [(str(c).strip().lower() if c is not None else "") for c in rows[0]]
    if "email" not in headers:
        raise HTTPException(status_code=400, detail="Spreadsheet must have an 'email' column")
    out = []
    for values in rows[1:]:
        row = {}
        for header, value in zip(headers, values):
            row[header] = str(value).strip() if value is not None else ""
        out.append(row)
    return out


@router.post("/import", response_model=schemas.RosterImportResult)
async def import_roster(
    file: UploadFile = File(...),
    user: models.User = Depends(require_role(models.UserRole.admin)),
    db: Session = Depends(get_db),
):
    raw = await file.read()
    name = (file.filename or "").lower()
    if name.endswith(".csv"):
        rows = _parse_csv_rows(raw)
    elif name.endswith((".xlsx", ".xls")):
        rows = _parse_xlsx_rows(raw)
    else:
        raise HTTPException(status_code=400, detail="Upload a .csv or .xlsx roster file")

    inserted = updated = skipped = 0
    errors: List[str] = []
    for i, row in enumerate(rows, start=2):
        email = (row.get("email") or "").lower()
        if not email or "@" not in email:
            skipped += 1
            errors.append(f"Row {i}: missing or invalid email")
            continue
        role_raw = (row.get("role") or "student").lower()
        if role_raw not in _ROSTER_ROLES:
            skipped += 1
            errors.append(f"Row {i} ({email}): role must be 'student' or 'teacher'")
            continue
        existing = db.query(models.RosterEntry).filter(models.RosterEntry.email == email).first()
        data = {
            "full_name": row.get("full_name") or None,
            "role": _ROSTER_ROLES[role_raw],
            "year": row.get("year") or None,
            "branch": row.get("branch") or None,
            "division": row.get("division") or None,
            "batch": row.get("batch") or None,
            "imported_from": file.filename,
        }
        if existing:
            for k, v in data.items():
                setattr(existing, k, v)
            updated += 1
        else:
            db.add(models.RosterEntry(email=email, **data))
            inserted += 1
    db.commit()
    log_event(user.id, "roster_import", "roster", None,
              {"file": file.filename, "inserted": inserted, "updated": updated, "skipped": skipped})
    return schemas.RosterImportResult(inserted=inserted, updated=updated, skipped=skipped, errors=errors[:50])


@router.get("", response_model=List[schemas.RosterEntryOut])
def list_roster(
    role: Optional[str] = None,
    batch: Optional[str] = None,
    year: Optional[str] = None,
    user: models.User = Depends(require_role(models.UserRole.admin, models.UserRole.coordinator)),
    db: Session = Depends(get_db),
):
    q = db.query(models.RosterEntry)
    if role:
        q = q.filter(models.RosterEntry.role == role)
    if batch:
        q = q.filter(models.RosterEntry.batch == batch)
    if year:
        q = q.filter(models.RosterEntry.year == year)
    return q.order_by(models.RosterEntry.email).all()


@router.delete("/{entry_id}")
def delete_roster_entry(
    entry_id: int,
    user: models.User = Depends(require_role(models.UserRole.admin)),
    db: Session = Depends(get_db),
):
    entry = db.query(models.RosterEntry).filter(models.RosterEntry.id == entry_id).first()
    if not entry:
        raise HTTPException(status_code=404, detail="Roster entry not found")
    db.delete(entry)
    db.commit()
    log_event(user.id, "roster_delete", "roster", entry_id, {"email": entry.email})
    return {"detail": "Roster entry deleted"}
