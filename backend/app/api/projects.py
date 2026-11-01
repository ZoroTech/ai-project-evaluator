import datetime
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity
from sqlalchemy import or_
from sqlalchemy.orm import Session

from .. import models, schemas
from ..core.config import MAX_TEAM_SIZE, SEMESTER_WEEKS
from ..core.database import get_db
from ..core.deps import get_current_user, require_role
from ..services import ai as ai_service
from ..services import embeddings
from ..services import storage
from ..services.audit import log_event
from ..services.notify import notify_project_members, notify_users
from ..services.rules import validate_same_batch

router = APIRouter(prefix="/projects", tags=["projects"])


def _get_project_or_404(project_id: int, db: Session) -> models.Project:
    project = db.query(models.Project).filter(models.Project.id == project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    return project


# Proposals belong to groups: at most this many per group, and at most one
# approved per group. (The old per-student cap is gone; groups are the unit.)
MAX_PROPOSALS_PER_GROUP = 3
HIGH_SIMILARITY_THRESHOLD = 70.0


def validate_review_feedback(status, feedback):
    """Decline and reject require a reason: a declined leader needs to know
    what to fix before resubmitting, and a rejected proposal is permanently
    closed, so the reason must be on the record. Approve / under-review
    may carry feedback but don't require it. Returns the stripped feedback
    (or None when blank). Pure function, unit-tested in test_core.py."""
    text = (feedback or "").strip()
    if status in (models.ProjectStatus.declined, models.ProjectStatus.rejected) and not text:
        raise ValueError("Declining or rejecting a proposal requires feedback explaining why")
    return text or None


def _group_ids_with_year(db: Session, year: str):
    """IDs of groups that have at least one member whose year of study is
    `year`. Groups carry no year column — StudentProfile.year (FE/SE/TE/BE)
    is the only year-of-study field — so year filters always derive from
    members. A mixed-year group matches each of its members' years."""
    return (
        db.query(models.GroupMember.group_id)
        .join(models.StudentProfile, models.StudentProfile.id == models.GroupMember.student_id)
        .filter(models.StudentProfile.year == year)
        .subquery()
    )


def _live_group_of_student(db: Session, student_id: int) -> Optional[models.Group]:
    """The student's coordinator-created group (archived groups don't count).
    The coordinator enforces one live group per student, so at most one row
    matches; the newest wins if data ever disagrees."""
    return (
        db.query(models.Group)
        .join(models.GroupMember, models.GroupMember.group_id == models.Group.id)
        .filter(models.GroupMember.student_id == student_id,
                models.Group.status != models.GroupStatus.archived)
        .order_by(models.Group.created_at.desc())
        .first()
    )


def _is_group_leader(db: Session, group: models.Group, student_id: int) -> bool:
    member = next((m for m in group.members if m.student_id == student_id), None)
    return bool(member and member.is_leader)


def _tfidf_description_scores(source_text: str, candidates) -> List[float]:
    """Cosine similarity of one source text against candidate descriptions
    (TF-IDF, English stop words removed). Returns 0.0 scores when the corpus
    has no usable vocabulary instead of raising."""
    corpus = [source_text or ""] + [c.description or "" for c in candidates]
    try:
        vectorizer = TfidfVectorizer(stop_words="english")
        matrix = vectorizer.fit_transform(corpus)
        return cosine_similarity(matrix[0:1], matrix[1:]).flatten().tolist()
    except ValueError:
        return [0.0] * len(candidates)


def _code_text_for_upload(upload) -> str:
    if not upload:
        return ""
    try:
        zip_bytes = storage.download_bytes(upload.storage_path)
    except Exception:
        return ""
    return storage.extract_code_text_from_bytes(zip_bytes)


def _check_can_manage_team(user: models.User, project: models.Project, db: Session) -> bool:
    if user.role == models.UserRole.admin:
        return True
    # Coordinators own group assignments, so they can manage project teams.
    if user.role == models.UserRole.coordinator:
        return True
    if user.role == models.UserRole.teacher:
        teacher = db.query(models.TeacherProfile).filter(models.TeacherProfile.user_id == user.id).first()
        return bool(teacher and teacher.id == project.teacher_id)
    # Students can no longer manage teams: proposals belong to
    # coordinator-created groups, and only coordinators change membership.
    return False


@router.post("", response_model=schemas.ProjectOut, status_code=201)
def propose_project(
    payload: schemas.ProjectCreate,
    user: models.User = Depends(require_role(models.UserRole.student)),
    db: Session = Depends(get_db),
):
    """Group-based proposal submission. Only the assigned group leader can
    submit, on behalf of the whole coordinator-created group: every group
    member is attached automatically and the group's assigned mentor is
    attached automatically. Students choose their own topic — coordinators
    never choose topics — but they cannot choose a mentor or team members.
    Enforced here, not just in the UI: at most 3 proposals per group, and
    none once the group already has an approved proposal."""
    student = db.query(models.StudentProfile).filter(models.StudentProfile.user_id == user.id).first()
    if not student:
        raise HTTPException(status_code=404, detail="Student profile not found")

    group = _live_group_of_student(db, student.id)
    if not group:
        raise HTTPException(
            status_code=400,
            detail="You are not assigned to a group yet. The project coordinator creates groups and assigns mentors.")
    if not _is_group_leader(db, group, student.id):
        leader = next((m.student_name for m in group.members if m.is_leader), None)
        raise HTTPException(
            status_code=403,
            detail=f"Only the group leader can submit proposals for this group"
            + (f" (the leader is {leader})." if leader else "."))
    if group.mentor_id is None:
        raise HTTPException(
            status_code=400, detail="Your group has no assigned mentor yet. Ask the project coordinator to assign one.")
    approved = db.query(models.Project).filter(
        models.Project.group_id == group.id,
        models.Project.status == models.ProjectStatus.approved).first()
    if approved:
        raise HTTPException(
            status_code=400,
            detail=f"Your group already has an approved proposal ('{approved.title}'). No further submissions are allowed.")
    submitted = db.query(models.Project).filter(
        models.Project.group_id == group.id,
        models.Project.status != models.ProjectStatus.rejected).count()
    if submitted >= MAX_PROPOSALS_PER_GROUP:
        raise HTTPException(
            status_code=400,
            detail=f"Your group has already submitted the maximum of {MAX_PROPOSALS_PER_GROUP} proposals.")

    project = models.Project(
        title=payload.title, description=payload.description, domain=payload.domain,
        problem_statement=payload.problem_statement, proposed_solution=payload.proposed_solution,
        technologies=payload.technologies, expected_outcomes=payload.expected_outcomes,
        group_id=group.id, teacher_id=group.mentor_id, team_name=group.name,
        academic_year=group.academic_year, semester=group.semester,
        division=group.division, batch=group.batch,
    )
    db.add(project)
    db.flush()
    for m in group.members:
        db.add(models.ProjectMember(project_id=project.id, student_id=m.student_id, is_leader=m.is_leader))
    db.commit()
    db.refresh(project)
    mentor = db.query(models.TeacherProfile).filter(models.TeacherProfile.id == group.mentor_id).first()
    if mentor:
        notify_users(db, [mentor.user_id], "New proposal awaiting review",
                     f"Group '{group.name}' submitted '{project.title}'.", kind="review", project_id=project.id)
    log_event(user.id, "project_propose", "project", project.id, {"group_id": group.id})
    return project


@router.get("", response_model=List[schemas.ProjectOut])
def list_projects(
    status: Optional[models.ProjectStatus] = Query(default=None),
    domain: Optional[str] = Query(default=None),
    group_id: Optional[int] = Query(default=None),
    year_of_study: Optional[str] = Query(default=None),
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """List proposals visible to the caller (students: own group; mentors:
    assigned groups only; coordinators/admins: all). year_of_study filters
    by the proposal group's members' year of study — it is NOT the academic
    session (Group.academic_year, e.g. "2026-2027")."""
    query = db.query(models.Project)
    if user.role == models.UserRole.student:
        student = db.query(models.StudentProfile).filter(models.StudentProfile.user_id == user.id).first()
        if not student:
            raise HTTPException(status_code=404, detail="Student profile not found")
        # Group proposals are visible to every group member, whether or not
        # they have a member row (legacy rows predate group_id).
        group_ids = db.query(models.GroupMember.group_id).filter(
            models.GroupMember.student_id == student.id).subquery()
        query = query.outerjoin(models.ProjectMember).filter(or_(
            models.ProjectMember.student_id == student.id,
            models.Project.group_id.in_(group_ids)))
    elif user.role == models.UserRole.teacher:
        teacher = db.query(models.TeacherProfile).filter(models.TeacherProfile.user_id == user.id).first()
        query = query.filter(models.Project.teacher_id == teacher.id)
    if status is not None:
        query = query.filter(models.Project.status == status)
    if domain is not None:
        query = query.filter(models.Project.domain == domain)
    if group_id is not None:
        query = query.filter(models.Project.group_id == group_id)
    if year_of_study is not None:
        query = query.filter(models.Project.group_id.in_(_group_ids_with_year(db, year_of_study)))
    return query.order_by(models.Project.created_at.desc()).all()


@router.get("/gallery", response_model=List[schemas.ProjectOut])
def public_gallery(
    domain: Optional[str] = None,
    is_historical: Optional[bool] = None,
    db: Session = Depends(get_db),
):
    """Unauthenticated browse of approved projects only. The student
    Projects page passes is_historical=true so it never mixes current-year
    proposals with the past-year archive."""
    query = db.query(models.Project).filter(models.Project.status == models.ProjectStatus.approved)
    if domain:
        query = query.filter(models.Project.domain == domain)
    if is_historical is not None:
        query = query.filter(models.Project.is_historical == is_historical)
    return query.order_by(models.Project.created_at.desc()).all()


@router.post("/similarity-check", response_model=schemas.SimilarityCheckResponse)
def similarity_check(
    payload: schemas.SimilarityCheckRequest,
    user: models.User = Depends(require_role(models.UserRole.student)),
    db: Session = Depends(get_db),
):
    """Compare a DRAFT proposal against approved historical projects.
    Read-only by design: checking similarity never submits a proposal,
    never changes a status, and never rejects anything — the mentor
    evaluates. Scores are real TF-IDF cosine similarities, or pgvector
    embedding similarities when an embedding provider is configured."""
    historical = db.query(models.Project).filter(
        models.Project.status == models.ProjectStatus.approved,
        models.Project.is_historical == True).all()  # noqa: E712
    if not historical:
        return schemas.SimilarityCheckResponse(
            results=[], suggestions=["No approved historical projects exist yet to compare against."])

    draft_text = f"{payload.title} {payload.description}"
    scores = _tfidf_description_scores(draft_text, historical)
    vector_scores = {}
    if embeddings.provider_configured():
        try:
            vector = embeddings.embed_text(draft_text)
            embedded_ids = [p.id for p in historical if getattr(p, "embedding", None) is not None]
            if embedded_ids:
                rows = db.query(
                    models.Project,
                    models.Project.embedding.cosine_distance(vector).label("dist"),
                ).filter(models.Project.id.in_(embedded_ids)).all()
                for p_row, dist in rows:
                    vector_scores[p_row.id] = round((1.0 - float(dist)) * 100, 1)
        except Exception as e:
            print(f"[similarity-check] embedding path failed, keeping TF-IDF scores: {e}")

    ranked = sorted(
        (schemas.SimilarityCheckResult(
            project_id=p.id, title=p.title, domain=p.domain,
            academic_year=p.academic_year, semester=p.semester,
            description_similarity=vector_scores.get(p.id, round(scores[i] * 100, 1)),
            source="embedding" if p.id in vector_scores else "similarity")
         for i, p in enumerate(historical)),
        key=lambda r: r.description_similarity, reverse=True)
    results = [r for r in ranked if r.description_similarity > 0][:3]

    warning = None
    if results and results[0].description_similarity >= HIGH_SIMILARITY_THRESHOLD:
        warning = (
            f"High similarity ({results[0].description_similarity}%) with '{results[0].title}'. "
            "This does not reject your proposal — the mentor evaluates it — but consider "
            "narrowing the scope to a feature the existing project doesn't cover.")
    suggestions: List[str] = []
    suggestions_source = "rule"
    if ai_service.is_configured():
        try:
            suggestions = ai_service.get_proposal_suggestions(
                payload.title, payload.description, payload.domain,
                [r.title for r in results])
            if suggestions:
                suggestions_source = "ai"
        except Exception as e:
            print(f"[similarity-check] suggestion call failed, using rule-based tips: {e}")
    if not suggestions:
        if warning:
            suggestions.append(
                f"Your proposal is very close to '{results[0].title}' — narrow the scope to "
                "a feature it doesn't cover, or pick a different problem.")
        for r in results:
            suggestions.append(
                f"Related work: '{r.title}' ({r.domain}"
                + (f", {r.academic_year}" if r.academic_year else "")
                + ") — explain how your proposal differs from it.")
        if not results:
            suggestions.append("No close historical match found — your topic looks original against the archive.")
    return schemas.SimilarityCheckResponse(
        results=results, warning=warning,
        suggestions=suggestions[:3], suggestions_source=suggestions_source)


@router.get("/{project_id}", response_model=schemas.ProjectOut)
def get_project(project_id: int, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    project = _get_project_or_404(project_id, db)
    if not _can_access_project(user, project, db):
        raise HTTPException(status_code=403, detail="You cannot view this project")
    return project


@router.get("/{project_id}/reviews", response_model=List[schemas.ProposalReviewOut])
def list_proposal_reviews(project_id: int, db: Session = Depends(get_db),
                          user: models.User = Depends(get_current_user)):
    """Preserved review history for one proposal, oldest first. The project
    row keeps only the latest feedback (and resubmission clears it), so
    this is what the mentor detail and the student history views read.
    Same access rule as the project itself."""
    project = _get_project_or_404(project_id, db)
    if not _can_access_project(user, project, db):
        raise HTTPException(status_code=403, detail="You cannot view reviews for this project")
    return db.query(models.ProposalReview).filter(
        models.ProposalReview.project_id == project_id).order_by(
        models.ProposalReview.created_at.asc(), models.ProposalReview.id.asc()).all()


@router.post("/{project_id}/review", response_model=schemas.ProjectOut)
def review_project(
    project_id: int,
    payload: schemas.ProjectReview,
    user: models.User = Depends(require_role(models.UserRole.teacher, models.UserRole.admin)),
    db: Session = Depends(get_db),
):
    project = _get_project_or_404(project_id, db)
    if user.role == models.UserRole.teacher:
        teacher = db.query(models.TeacherProfile).filter(models.TeacherProfile.user_id == user.id).first()
        if not teacher or project.teacher_id != teacher.id:
            raise HTTPException(status_code=403, detail="You can only review projects assigned to you")

    # Terminal states: an approved / rejected / not-selected proposal is
    # decided and cannot be re-reviewed. Declined proposals come back via
    # resubmission (which returns them to pending), not via direct review.
    if project.status in (models.ProjectStatus.approved, models.ProjectStatus.rejected,
                          models.ProjectStatus.not_selected):
        raise HTTPException(
            status_code=400, detail=f"This proposal is already {project.status.value} and cannot be re-reviewed")
    if payload.status not in (models.ProjectStatus.under_review, models.ProjectStatus.approved,
                              models.ProjectStatus.declined, models.ProjectStatus.rejected):
        raise HTTPException(status_code=400, detail="A review must mark the proposal under review, approved, declined, or rejected")
    try:
        feedback = validate_review_feedback(payload.status, payload.feedback)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    cascaded = []
    if payload.status == models.ProjectStatus.approved and project.group_id is not None:
        # Serialize simultaneous approvals for the same group: lock the
        # group row, then check exclusivity and close the other proposals
        # in the same transaction, so two approvals can never both land.
        group = db.query(models.Group).filter(
            models.Group.id == project.group_id).with_for_update().first()
        if group is not None:
            existing = db.query(models.Project).filter(
                models.Project.group_id == group.id,
                models.Project.status == models.ProjectStatus.approved,
                models.Project.id != project.id).first()
            if existing:
                raise HTTPException(
                    status_code=400,
                    detail=f"Another proposal from this group ('{existing.title}') is already approved")
            cascaded = db.query(models.Project).filter(
                models.Project.group_id == group.id,
                models.Project.id != project.id,
                models.Project.status.in_(
                    [models.ProjectStatus.pending, models.ProjectStatus.under_review])).all()
            for other in cascaded:
                other.status = models.ProjectStatus.not_selected
                other.feedback = "Not selected — another proposal from your group was approved."
                other.reviewed_at = datetime.datetime.utcnow()
                db.add(models.ProposalReview(
                    project_id=other.id, reviewer_id=user.id,
                    status=models.ProjectStatus.not_selected.value,
                    feedback=other.feedback))

    project.status = payload.status
    project.feedback = feedback
    project.reviewed_at = datetime.datetime.utcnow()
    # The project row keeps only the latest feedback, so every decision is
    # appended to the preserved history before the row is overwritten.
    db.add(models.ProposalReview(
        project_id=project.id, reviewer_id=user.id,
        status=payload.status.value, feedback=feedback))

    if payload.status == models.ProjectStatus.approved and not project.milestones:
        for i, phase in enumerate(models.DEFAULT_MILESTONE_PHASES):
            db.add(models.Milestone(project_id=project.id, phase=phase, order_index=i))
    if payload.status == models.ProjectStatus.approved and not project.evaluations:
        for criterion in models.DEFAULT_RUBRIC:
            db.add(models.Evaluation(project_id=project.id, criterion=criterion["criterion"],
                                     max_marks=criterion["max_marks"]))
    db.commit()
    db.refresh(project)

    if payload.status == models.ProjectStatus.approved:
        try:
            project.embedding = embeddings.embed_project(project)
            db.commit()
            db.refresh(project)
        except Exception as e:
            print(f"[review] embedding failed, continuing without it: {e}")

    notify_project_members(
        db, project, f"Project '{project.title}' {payload.status.value}",
        payload.feedback or "Your project proposal was reviewed.", kind="review")
    for other in cascaded:
        notify_project_members(
            db, other, f"Project '{other.title}' not selected",
            "Another proposal from your group was approved, so this one is closed.", kind="review")
    log_event(user.id, "project_review", "project", project.id, {"status": payload.status.value})
    return project


@router.put("/{project_id}", response_model=schemas.ProjectOut)
def resubmit_project(
    project_id: int,
    payload: schemas.ProjectResubmit,
    user: models.User = Depends(require_role(models.UserRole.student)),
    db: Session = Depends(get_db),
):
    project = _get_project_or_404(project_id, db)
    student = db.query(models.StudentProfile).filter(models.StudentProfile.user_id == user.id).first()
    if not student or not any(m.student_id == student.id for m in project.members):
        raise HTTPException(status_code=403, detail="You can only edit your own team's projects")
    # Only the group leader edits proposals (legacy rows without a group
    # fall back to the project team's leader flag).
    if project.group_id is not None:
        group = db.query(models.Group).filter(models.Group.id == project.group_id).first()
        leader = group is not None and _is_group_leader(db, group, student.id)
    else:
        leader = any(m.student_id == student.id and m.is_leader for m in project.members)
    if not leader:
        raise HTTPException(status_code=403, detail="Only the group leader can edit proposals")
    if project.status != models.ProjectStatus.declined:
        raise HTTPException(
            status_code=400, detail="Only a project marked 'declined' (needs changes) can be resubmitted")
    if project.group_id is not None:
        approved = db.query(models.Project).filter(
            models.Project.group_id == project.group_id,
            models.Project.status == models.ProjectStatus.approved).first()
        if approved:
            raise HTTPException(
                status_code=400, detail="Your group already has an approved proposal; a declined one cannot be resubmitted")
    project.title = payload.title
    project.description = payload.description
    if payload.domain:
        project.domain = payload.domain
    # Detail fields are updated only when the client sent them, so older
    # clients that don't know about them can't wipe them on resubmit.
    for field in ("problem_statement", "proposed_solution", "technologies", "expected_outcomes"):
        if field in payload.model_fields_set:
            setattr(project, field, getattr(payload, field))
    # Resubmission clears the row's feedback — snapshot the declined
    # decision into the preserved history first, but only when no history
    # row already records it (the normal decline flow already appended one;
    # this branch covers proposals declined before history existed).
    if project.feedback:
        prior = db.query(models.ProposalReview).filter(
            models.ProposalReview.project_id == project.id,
            models.ProposalReview.status == models.ProjectStatus.declined.value,
            models.ProposalReview.feedback == project.feedback).first()
        if prior is None:
            db.add(models.ProposalReview(
                project_id=project.id, reviewer_id=None,
                status=models.ProjectStatus.declined.value, feedback=project.feedback))
    project.status = models.ProjectStatus.pending
    project.feedback = None
    project.reviewed_at = None
    db.commit()
    db.refresh(project)
    teacher = db.query(models.TeacherProfile).filter(models.TeacherProfile.id == project.teacher_id).first()
    if teacher:
        notify_users(db, [teacher.user_id], f"Project '{project.title}' resubmitted",
                     "A declined proposal was edited and resubmitted for review.", kind="review")
    log_event(user.id, "project_resubmit", "project", project.id, {})
    return project


@router.post("/{project_id}/members", response_model=schemas.ProjectOut)
def add_project_member(
    project_id: int,
    payload: schemas.AddMemberRequest,
    user: models.User = Depends(require_role(models.UserRole.coordinator, models.UserRole.admin)),
    db: Session = Depends(get_db),
):
    # Students cannot add team members: teams come from coordinator-created
    # groups. Only coordinators and admins manage project teams now.
    project = _get_project_or_404(project_id, db)
    if any(m.student_id == payload.student_id for m in project.members):
        raise HTTPException(status_code=400, detail="That student is already on this team")
    if len(project.members) >= MAX_TEAM_SIZE:
        raise HTTPException(status_code=400, detail=f"A team can have at most {MAX_TEAM_SIZE} members")
    new_member = db.query(models.StudentProfile).filter(
        models.StudentProfile.id == payload.student_id).first()
    if not new_member:
        raise HTTPException(status_code=404, detail="Student not found")
    existing_profiles = [
        db.query(models.StudentProfile).filter(models.StudentProfile.id == m.student_id).first()
        for m in project.members
    ]
    try:
        validate_same_batch(existing_profiles + [new_member])
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    db.add(models.ProjectMember(project_id=project.id, student_id=payload.student_id, is_leader=False))
    db.commit()
    db.refresh(project)
    return project


@router.delete("/{project_id}/members/{student_id}", response_model=schemas.ProjectOut)
def remove_project_member(
    project_id: int,
    student_id: int,
    user: models.User = Depends(require_role(models.UserRole.coordinator, models.UserRole.admin)),
    db: Session = Depends(get_db),
):
    # Students cannot remove team members: teams come from
    # coordinator-created groups.
    project = _get_project_or_404(project_id, db)
    member = next((m for m in project.members if m.student_id == student_id), None)
    if not member:
        raise HTTPException(status_code=404, detail="That student is not on this team")
    db.delete(member)
    db.commit()
    db.refresh(project)
    return project


@router.post("/{project_id}/members/{student_id}/move", response_model=schemas.ProjectOut)
def move_project_member(
    project_id: int,
    student_id: int,
    payload: schemas.MoveMemberRequest,
    user: models.User = Depends(require_role(models.UserRole.admin, models.UserRole.coordinator)),
    db: Session = Depends(get_db),
):
    source = _get_project_or_404(project_id, db)
    target = _get_project_or_404(payload.to_project_id, db)
    if not (_check_can_manage_team(user, source, db) and _check_can_manage_team(user, target, db)):
        raise HTTPException(status_code=403, detail="You don't have permission to manage both groups")
    member = next((m for m in source.members if m.student_id == student_id), None)
    if not member:
        raise HTTPException(status_code=404, detail="That student is not on the source group")
    if any(m.student_id == student_id for m in target.members):
        raise HTTPException(status_code=400, detail="That student is already on the destination group")
    if len(target.members) >= MAX_TEAM_SIZE:
        raise HTTPException(status_code=400, detail=f"The destination group is already full (max {MAX_TEAM_SIZE})")
    moved_profile = db.query(models.StudentProfile).filter(models.StudentProfile.id == student_id).first()
    target_profiles = [
        db.query(models.StudentProfile).filter(models.StudentProfile.id == m.student_id).first()
        for m in target.members
    ]
    try:
        validate_same_batch(target_profiles + [moved_profile])
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    db.delete(member)
    db.flush()
    db.add(models.ProjectMember(project_id=target.id, student_id=student_id, is_leader=False))
    db.commit()
    db.refresh(source)
    return source


@router.put("/{project_id}/leader", response_model=schemas.ProjectOut)
def set_project_leader(
    project_id: int,
    payload: schemas.SetLeaderRequest,
    user: models.User = Depends(require_role(models.UserRole.admin, models.UserRole.coordinator)),
    db: Session = Depends(get_db),
):
    project = _get_project_or_404(project_id, db)
    target_member = next((m for m in project.members if m.student_id == payload.student_id), None)
    if not target_member:
        raise HTTPException(status_code=404, detail="That student is not on this team")
    for m in project.members:
        m.is_leader = (m.student_id == payload.student_id)
    db.commit()
    db.refresh(project)
    return project


@router.put("/{project_id}/team-name", response_model=schemas.ProjectOut)
def set_team_name(
    project_id: int,
    payload: schemas.TeamNameUpdate,
    user: models.User = Depends(require_role(models.UserRole.admin, models.UserRole.coordinator)),
    db: Session = Depends(get_db),
):
    project = _get_project_or_404(project_id, db)
    project.team_name = payload.team_name
    db.commit()
    db.refresh(project)
    return project


def _annotate_milestone(m, project, phase_count):
    current_week = models.current_semester_week(project.reviewed_at)
    unlocks = models.phase_unlock_week(m.order_index, phase_count, SEMESTER_WEEKS)
    return schemas.MilestoneOut(
        id=m.id, project_id=m.project_id, phase=m.phase, order_index=m.order_index,
        status=m.status, notes=m.notes, updated_at=m.updated_at,
        unlocks_at_week=unlocks, current_week=current_week,
    )


@router.get("/{project_id}/milestones", response_model=List[schemas.MilestoneOut])
def list_milestones(project_id: int, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    project = _get_project_or_404(project_id, db)
    if not _can_access_project(user, project, db):
        raise HTTPException(status_code=403, detail="You cannot view milestones for this project")
    rows = db.query(models.Milestone).filter(models.Milestone.project_id == project_id).order_by(
        models.Milestone.order_index).all()
    return [_annotate_milestone(m, project, len(rows)) for m in rows]


@router.post("/{project_id}/milestones", response_model=schemas.MilestoneOut, status_code=201)
def create_milestone(
    project_id: int,
    payload: schemas.MilestoneCreate,
    user: models.User = Depends(require_role(models.UserRole.student, models.UserRole.teacher, models.UserRole.admin)),
    db: Session = Depends(get_db),
):
    """Add a custom milestone/task to an APPROVED project. Previously
    milestones could only be updated, never created — the six seeded phases
    were the whole plan. Same access rule as updates; students stay subject
    to the week lock when they later update the row. Groups without an
    approved project have no milestones to manage, so this 400s there."""
    project = _get_project_or_404(project_id, db)
    if not _can_access_project(user, project, db):
        raise HTTPException(status_code=403, detail="You cannot add milestones for this project")
    if project.status != models.ProjectStatus.approved:
        raise HTTPException(
            status_code=400, detail="Milestones can only be managed once a proposal is approved")
    phase = payload.phase.strip()
    if not phase:
        raise HTTPException(status_code=400, detail="Milestone phase cannot be empty")
    max_index = db.query(models.Milestone.order_index).filter(
        models.Milestone.project_id == project_id).order_by(
        models.Milestone.order_index.desc()).first()
    milestone = models.Milestone(
        project_id=project.id, phase=phase,
        order_index=(max_index[0] + 1) if max_index else 0, notes=payload.notes)
    db.add(milestone)
    db.commit()
    db.refresh(milestone)
    phase_count = db.query(models.Milestone).filter(models.Milestone.project_id == project_id).count()
    recipients = set()
    for m in project.members:
        profile = db.query(models.StudentProfile).filter(
            models.StudentProfile.id == m.student_id).first()
        if profile and profile.user_id != user.id:
            recipients.add(profile.user_id)
    if project.teacher and project.teacher.user_id != user.id:
        recipients.add(project.teacher.user_id)
    if recipients:
        notify_users(db, sorted(recipients), f"New milestone '{milestone.phase}' added",
                     f"On '{project.title}'.", kind="milestone", project_id=project.id)
    return _annotate_milestone(milestone, project, phase_count)


def _can_access_project(user: models.User, project: models.Project, db: Session) -> bool:
    """Students see only their own group's projects; mentors only their
    assigned projects; coordinators and admins see everything."""
    if user.role in (models.UserRole.admin, models.UserRole.coordinator):
        return True
    if user.role == models.UserRole.teacher:
        teacher = db.query(models.TeacherProfile).filter(models.TeacherProfile.user_id == user.id).first()
        return bool(teacher and teacher.id == project.teacher_id)
    if user.role == models.UserRole.student:
        student = db.query(models.StudentProfile).filter(models.StudentProfile.user_id == user.id).first()
        if not student:
            return False
        if any(m.student_id == student.id for m in project.members):
            return True
        if project.group_id is not None:
            return db.query(models.GroupMember).filter(
                models.GroupMember.group_id == project.group_id,
                models.GroupMember.student_id == student.id).first() is not None
    return False


@router.put("/{project_id}/milestones/{milestone_id}", response_model=schemas.MilestoneOut)
def update_milestone(
    project_id: int,
    milestone_id: int,
    payload: schemas.MilestoneUpdate,
    user: models.User = Depends(require_role(models.UserRole.student, models.UserRole.teacher, models.UserRole.admin)),
    db: Session = Depends(get_db),
):
    project = _get_project_or_404(project_id, db)
    if not _can_access_project(user, project, db):
        raise HTTPException(status_code=403, detail="You cannot update milestones for this project")
    milestone = db.query(models.Milestone).filter(
        models.Milestone.id == milestone_id, models.Milestone.project_id == project_id).first()
    if not milestone:
        raise HTTPException(status_code=404, detail="Milestone not found")
    phase_count = db.query(models.Milestone).filter(models.Milestone.project_id == project_id).count()
    if user.role == models.UserRole.student:
        current_week = models.current_semester_week(project.reviewed_at)
        unlocks_at_week = models.phase_unlock_week(milestone.order_index, phase_count, SEMESTER_WEEKS)
        if current_week < unlocks_at_week:
            raise HTTPException(
                status_code=400,
                detail=f"This phase unlocks in week {unlocks_at_week} of the semester (you're in week {current_week})",
            )
    milestone.status = payload.status
    milestone.notes = payload.notes
    db.commit()
    db.refresh(milestone)
    # Milestone updates surface as notifications for the rest of the team
    # (and the mentor), so the dashboard's notification feed stays live.
    recipients = set()
    for m in project.members:
        profile = db.query(models.StudentProfile).filter(
            models.StudentProfile.id == m.student_id).first()
        if profile and profile.user_id != user.id:
            recipients.add(profile.user_id)
    if project.teacher and project.teacher.user_id != user.id:
        recipients.add(project.teacher.user_id)
    if recipients:
        notify_users(db, sorted(recipients),
                     f"Milestone '{milestone.phase}' is now {payload.status.value}",
                     f"On '{project.title}'." + (f" Note: {payload.notes}" if payload.notes else ""),
                     kind="milestone", project_id=project.id)
    return _annotate_milestone(milestone, project, phase_count)


@router.get("/{project_id}/progress")
def get_progress(project_id: int, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    milestones = db.query(models.Milestone).filter(models.Milestone.project_id == project_id).all()
    if not milestones:
        return {"project_id": project_id, "progress_percent": 0, "total_milestones": 0, "completed": 0}
    completed = sum(1 for m in milestones if m.status == models.MilestoneStatus.completed)
    return {"project_id": project_id, "progress_percent": round(100 * completed / len(milestones), 1),
            "total_milestones": len(milestones), "completed": completed}


def _heuristic_project_review(project, progress_percent, milestones):
    strengths, improvements = [], []
    if len(project.description) > 300:
        strengths.append("Description is detailed in length")
    else:
        improvements.append("Description could use more technical detail")
    if progress_percent >= 50:
        strengths.append("On track with more than half of milestones complete")
    elif progress_percent > 0:
        improvements.append("Progress is early - prioritize the next milestone")
    else:
        improvements.append("No milestones completed yet")
    if not milestones:
        improvements.append("No roadmap yet - this appears before approval seeds it")
    if not strengths:
        strengths.append("Project has been proposed and is in the pipeline")
    if not improvements:
        improvements.append("Keep milestone updates current as work continues")
    return {
        "summary": f"\"{project.title}\" is {progress_percent}% through its milestones. "
                   f"This is an automated summary based on tracked progress and proposal "
                   f"completeness only - no code has been analyzed.",
        "strengths": strengths[:3], "improvements": improvements[:3],
        "health_score": round(min(100, progress_percent), 1),
    }


@router.get("/{project_id}/ai-review", response_model=schemas.AIReviewOut)
def get_ai_review(project_id: int, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    project = _get_project_or_404(project_id, db)
    milestones = db.query(models.Milestone).filter(models.Milestone.project_id == project_id).all()
    progress_percent = 0.0
    if milestones:
        completed = sum(1 for m in milestones if m.status == models.MilestoneStatus.completed)
        progress_percent = round(100 * completed / len(milestones), 1)
    milestone_summary = ", ".join(f"{m.phase}: {m.status.value}" for m in milestones) or "no milestones yet"
    if ai_service.is_configured():
        try:
            result = ai_service.get_ai_project_review(
                title=project.title, description=project.description, domain=project.domain,
                progress_percent=progress_percent, milestone_summary=milestone_summary)
            return schemas.AIReviewOut(summary=result["summary"], strengths=result.get("strengths", []),
                                       improvements=result.get("improvements", []),
                                       health_score=float(result["health_score"]), source="ai")
        except Exception as e:
            print(f"[ai-review] LLM call failed, falling back to heuristic: {e}")
    fallback = _heuristic_project_review(project, progress_percent, milestones)
    return schemas.AIReviewOut(**fallback, source="heuristic")


@router.get("/{project_id}/similar", response_model=List[schemas.SimilarProjectOut])
def get_similar_projects(
    project_id: int,
    limit: int = 5,
    historical_only: bool = False,
    db: Session = Depends(get_db),
    user: models.User = Depends(get_current_user),
):
    """Two signals: description similarity (TF-IDF, or pgvector embeddings
    when available) and code similarity (only when both sides uploaded
    code). A score is a signal to investigate, never a plagiarism verdict.

    Mentor redesign fixes: this endpoint previously had NO access check,
    ignored its limit, and returned every approved project unsorted and
    unfiltered — including 0% matches. Now it enforces the same access
    rule as the project itself, returns only matches above 0%, ranked
    highest first, capped at `limit`, and carries the year, semester,
    description and historical flag the mentor detail needs. The mentor
    detail calls it with limit=4&historical_only=true."""
    project = _get_project_or_404(project_id, db)
    if not _can_access_project(user, project, db):
        raise HTTPException(status_code=403, detail="You cannot view similar projects for this project")
    query = db.query(models.Project).filter(
        models.Project.status == models.ProjectStatus.approved,
        models.Project.id != project_id)
    if historical_only:
        query = query.filter(models.Project.is_historical == True)  # noqa: E712
    others = query.all()
    if not others:
        return []

    desc_scores = _tfidf_description_scores(project.description or "", others)

    vector_scores = {}
    if getattr(project, "embedding", None) is not None:
        try:
            embedded_ids = [p.id for p in others if getattr(p, "embedding", None) is not None]
            if embedded_ids:
                scored = db.query(
                    models.Project,
                    models.Project.embedding.cosine_distance(project.embedding).label("dist"),
                ).filter(models.Project.id.in_(embedded_ids)).all()
                for p_row, dist in scored:
                    vector_scores[p_row.id] = round((1.0 - float(dist)) * 100, 1)
        except Exception as e:
            print(f"[similar] pgvector query failed, keeping TF-IDF scores: {e}")

    def _latest_upload(pid):
        return db.query(models.ProjectUpload).filter(
            models.ProjectUpload.project_id == pid).order_by(
            models.ProjectUpload.version_number.desc()).first()

    my_code_text = _code_text_for_upload(_latest_upload(project_id))
    code_scores = [None] * len(others)
    if my_code_text.strip():
        other_texts, comparable_indices = [], []
        for i, p in enumerate(others):
            text = _code_text_for_upload(_latest_upload(p.id))
            if text.strip():
                other_texts.append(text)
                comparable_indices.append(i)
        if other_texts:
            try:
                code_vectorizer = TfidfVectorizer(stop_words="english")
                code_matrix = code_vectorizer.fit_transform([my_code_text] + other_texts)
                sims = cosine_similarity(code_matrix[0:1], code_matrix[1:]).flatten()
                for idx, sim in zip(comparable_indices, sims):
                    code_scores[idx] = float(sim)
            except ValueError:
                pass

    ranked = []
    for i, p in enumerate(others):
        score = vector_scores.get(p.id, round(desc_scores[i] * 100, 1))
        if score <= 0:
            continue
        ranked.append(schemas.SimilarProjectOut(
            project_id=p.id, title=p.title, domain=p.domain,
            description_similarity=score,
            code_similarity=round(code_scores[i] * 100, 1) if code_scores[i] is not None else None,
            source="embedding" if p.id in vector_scores else "similarity",
            academic_year=p.academic_year, semester=p.semester,
            description=p.description, is_historical=p.is_historical,
        ))
    ranked.sort(key=lambda r: r.description_similarity, reverse=True)
    return ranked[:max(limit, 0)]


def _heuristic_flowchart(manifest) -> dict:
    from collections import defaultdict
    groups = defaultdict(list)
    for f in manifest:
        parts = f["name"].split("/")
        top = parts[0] if len(parts) > 1 else "(root)"
        groups[top].append(parts[-1])
    lines = ["flowchart TD", '    ROOT["Project files"]']
    for i, (folder, files) in enumerate(sorted(groups.items())[:12]):
        label = f"{folder} ({len(files)} file{'s' if len(files) != 1 else ''})"
        lines.append(f'    ROOT --> F{i}["{label}"]')
    return {
        "mermaid": "\n".join(lines),
        "note": "File/folder structure only - no AI configured, so this isn't a real program-flow analysis.",
    }


@router.get("/{project_id}/flowchart")
def get_flowchart(
    project_id: int,
    db: Session = Depends(get_db),
    user: models.User = Depends(require_role(models.UserRole.student, models.UserRole.admin)),
):
    """Best-effort flowchart of the latest uploaded code. Student-only
    (plus admin) by design — teachers review the actual code, not an AI's
    best-effort reading of its structure."""
    project = _get_project_or_404(project_id, db)
    latest_upload = db.query(models.ProjectUpload).filter(
        models.ProjectUpload.project_id == project_id).order_by(
        models.ProjectUpload.version_number.desc()).first()
    if not latest_upload:
        raise HTTPException(status_code=404, detail="No code has been uploaded for this project yet")
    if ai_service.is_configured():
        code_text = _code_text_for_upload(latest_upload)
        if code_text.strip():
            try:
                result = ai_service.get_flowchart_definition(project.title, code_text)
                return {"mermaid": result["mermaid"], "note": result.get("note", ""), "source": "ai"}
            except Exception as e:
                print(f"[flowchart] LLM call failed, falling back to heuristic: {e}")
    fallback = _heuristic_flowchart(latest_upload.file_manifest or [])
    return {**fallback, "source": "heuristic"}


@router.get("/{project_id}/viva")
def get_viva_preparation(
    project_id: int,
    db: Session = Depends(get_db),
    user: models.User = Depends(get_current_user),
):
    """Viva questions grounded in the student's own project data. With AI
    configured, questions are generated; otherwise they are built from the
    project's real milestones and evaluation — labeled honestly either way."""
    project = _get_project_or_404(project_id, db)
    milestones = db.query(models.Milestone).filter(models.Milestone.project_id == project_id).all()
    progress_percent = 0.0
    if milestones:
        completed = sum(1 for m in milestones if m.status == models.MilestoneStatus.completed)
        progress_percent = round(100 * completed / len(milestones), 1)
    milestone_summary = ", ".join(f"{m.phase}: {m.status.value}" for m in milestones) or "no milestones yet"
    evaluations = db.query(models.Evaluation).filter(models.Evaluation.project_id == project_id).all()
    evaluation_summary = ", ".join(
        f"{e.criterion}: teacher {e.teacher_score}/{e.max_marks}" if e.teacher_score is not None
        else f"{e.criterion}: unscored" for e in evaluations) or "no evaluations yet"

    if ai_service.is_configured():
        try:
            result = ai_service.get_viva_questions(
                project.title, project.description, project.domain,
                progress_percent, milestone_summary, evaluation_summary)
            return {"questions": result.get("questions", []), "tips": result.get("tips", []),
                    "source": "ai", "project_id": project.id, "project_title": project.title}
        except Exception as e:
            print(f"[viva] LLM call failed, falling back to template: {e}")

    questions = [
        f"What problem does \"{project.title}\" solve, and who benefits from it?",
        f"Why did you choose the {project.domain} domain for this project?",
        "Walk through your system design: what are the main components and how do they interact?",
        "What was the hardest technical challenge you faced, and how did you solve it?",
        "How did you test your implementation, and what did the tests show?",
    ]
    for m in milestones:
        if m.status == models.MilestoneStatus.completed:
            questions.append(f"For the '{m.phase}' phase, what did you actually deliver?")
    tips = [
        "Answer from what you actually built — examiners probe claims, not slides.",
        "Be ready to open the code for any feature you describe.",
        "If you don't know something, say so and explain how you'd find out.",
    ]
    return {"questions": questions, "tips": tips, "source": "template",
            "project_id": project.id, "project_title": project.title}
