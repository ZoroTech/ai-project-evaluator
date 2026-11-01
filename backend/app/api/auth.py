import datetime
import hashlib
import secrets
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import RedirectResponse
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.orm import Session

from .. import models, schemas
from ..core.config import (
    ADMIN_EMAILS, COORDINATOR_EMAILS, FRONTEND_BASE_URL, INSTITUTIONAL_EMAIL_DOMAIN,
)
from ..core.database import get_db
from ..core.security import (
    GoogleAuthError, GoogleNotConfigured, build_google_authorization_url,
    create_access_token, exchange_google_code, hash_password, verify_google_state,
    verify_password,
)
from ..services import email as email_service
from ..services.audit import log_event

router = APIRouter(prefix="/auth", tags=["auth"])

RESET_TOKEN_EXPIRE_MINUTES = 30
VERIFY_TOKEN_EXPIRE_HOURS = 24


def _privileged_role(email: str):
    """Allowlist pattern: privileged roles come only from configuration,
    never from a self-asserted request field."""
    if email in ADMIN_EMAILS:
        return models.UserRole.admin
    if email in COORDINATOR_EMAILS:
        return models.UserRole.coordinator
    return None


def _issue_verification_email(user, db):
    raw = secrets.token_urlsafe(32)
    db.add(models.EmailVerificationToken(
        user_id=user.id,
        token_hash=hashlib.sha256(raw.encode()).hexdigest(),
        expires_at=datetime.datetime.utcnow() + datetime.timedelta(hours=VERIFY_TOKEN_EXPIRE_HOURS),
    ))
    db.commit()
    try:
        email_service.send_verification_email(user.email, raw)
    except Exception as e:
        print(f"[verify-email] send failed: {e}")


@router.post("/register", response_model=schemas.Token, status_code=status.HTTP_201_CREATED)
def register(payload: schemas.UserRegister, db: Session = Depends(get_db)):
    email = payload.email.lower()
    if db.query(models.User).filter(models.User.email == email).first():
        raise HTTPException(status_code=400, detail="An account with this email already exists")
    if email not in ADMIN_EMAILS and email not in COORDINATOR_EMAILS \
            and not email.endswith(INSTITUTIONAL_EMAIL_DOMAIN):
        raise HTTPException(
            status_code=400,
            detail=f"Email must use the institutional domain ({INSTITUTIONAL_EMAIL_DOMAIN})",
        )

    # Student self-registration is disabled: the admin creates student
    # accounts (via /admin/users or bulk import + provisioning), and
    # students log in with the credentials the college provides. Password
    # reset still works for those accounts.
    if payload.role == models.UserRole.student:
        raise HTTPException(
            status_code=400,
            detail="Student accounts are created by the admin. Use the credentials provided by your college.")
    privileged = _privileged_role(email)
    if privileged is not None:
        role = privileged
    elif payload.role == models.UserRole.coordinator:
        role = models.UserRole.student  # coordinator comes from the allowlist only
    else:
        role = payload.role

    if role == models.UserRole.coordinator:
        # Exactly one coordinator: the allowlist cannot mint a second one.
        existing = db.query(models.User).filter(
            models.User.role == models.UserRole.coordinator,
            models.User.is_active == True).first()  # noqa: E712
        if existing:
            raise HTTPException(
                status_code=400,
                detail="A coordinator is already appointed. Ask the admin to replace the coordinator.")

    user = models.User(
        email=email, hashed_password=hash_password(payload.password),
        full_name=payload.full_name, role=role, auth_provider="password",
        email_verified=False,
    )
    db.add(user)
    db.flush()
    if role == models.UserRole.student:
        db.add(models.StudentProfile(
            user_id=user.id, roll_number=payload.roll_number, branch=payload.branch,
            year=payload.year, division=payload.division, batch=payload.batch,
            skills=[], interests=[],
        ))
    elif role == models.UserRole.teacher:
        db.add(models.TeacherProfile(user_id=user.id, department=payload.department))
    db.commit()
    db.refresh(user)
    _issue_verification_email(user, db)
    log_event(user.id, "register", "user", user.id, {"role": role.value, "provider": "password"})
    return schemas.Token(access_token=create_access_token({"sub": str(user.id)}),
                         role=user.role, user_id=user.id, full_name=user.full_name)


@router.post("/login", response_model=schemas.Token)
def login(form_data: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    email = form_data.username.lower()
    user = db.query(models.User).filter(models.User.email == email).first()
    if not user or not verify_password(form_data.password, user.hashed_password):
        raise HTTPException(status_code=401, detail="Incorrect email or password")
    if not user.is_active:
        raise HTTPException(status_code=403, detail="This account has been deactivated")
    log_event(user.id, "login", "user", user.id, {"provider": "password"})
    return schemas.Token(access_token=create_access_token({"sub": str(user.id)}),
                         role=user.role, user_id=user.id, full_name=user.full_name)


@router.post("/forgot-password", status_code=status.HTTP_202_ACCEPTED)
def forgot_password(payload: schemas.ForgotPasswordRequest, db: Session = Depends(get_db)):
    """Same generic response whether or not the email exists."""
    email = payload.email.lower()
    user = db.query(models.User).filter(models.User.email == email).first()
    if user:
        raw_token = secrets.token_urlsafe(32)
        db.add(models.PasswordResetToken(
            user_id=user.id,
            token_hash=hashlib.sha256(raw_token.encode()).hexdigest(),
            expires_at=datetime.datetime.utcnow() + datetime.timedelta(minutes=RESET_TOKEN_EXPIRE_MINUTES),
        ))
        db.commit()
        try:
            email_service.send_password_reset_email(user.email, raw_token)
        except Exception as e:
            print(f"[forgot-password] send failed: {e}")
    return {"detail": "If that email is registered, a password reset link has been sent."}


@router.post("/reset-password", status_code=status.HTTP_200_OK)
def reset_password(payload: schemas.ResetPasswordRequest, db: Session = Depends(get_db)):
    token_hash = hashlib.sha256(payload.token.encode()).hexdigest()
    reset_token = db.query(models.PasswordResetToken).filter(
        models.PasswordResetToken.token_hash == token_hash).first()
    if not reset_token:
        raise HTTPException(status_code=400, detail="This reset link is invalid.")
    if reset_token.used:
        raise HTTPException(status_code=400, detail="This reset link has already been used.")
    if reset_token.expires_at < datetime.datetime.utcnow():
        raise HTTPException(status_code=400, detail="This reset link has expired. Request a new one.")
    user = db.query(models.User).filter(models.User.id == reset_token.user_id).first()
    if not user:
        raise HTTPException(status_code=400, detail="This reset link is invalid.")
    user.hashed_password = hash_password(payload.new_password)
    reset_token.used = True
    db.commit()
    return {"detail": "Password updated. You can now log in with your new password."}


@router.post("/request-verification", status_code=status.HTTP_202_ACCEPTED)
def request_verification(payload: schemas.ForgotPasswordRequest, db: Session = Depends(get_db)):
    user = db.query(models.User).filter(models.User.email == payload.email.lower()).first()
    if user and not user.email_verified:
        _issue_verification_email(user, db)
    return {"detail": "If that email is registered and unverified, a verification link has been sent."}


@router.post("/verify-email")
def verify_email(payload: schemas.VerifyEmailRequest, db: Session = Depends(get_db)):
    token_hash = hashlib.sha256(payload.token.encode()).hexdigest()
    token = db.query(models.EmailVerificationToken).filter(
        models.EmailVerificationToken.token_hash == token_hash).first()
    if not token:
        raise HTTPException(status_code=400, detail="This verification link is invalid.")
    if token.used:
        raise HTTPException(status_code=400, detail="This verification link has already been used.")
    if token.expires_at < datetime.datetime.utcnow():
        raise HTTPException(status_code=400, detail="This verification link has expired.")
    user = db.query(models.User).filter(models.User.id == token.user_id).first()
    if not user:
        raise HTTPException(status_code=400, detail="This verification link is invalid.")
    user.email_verified = True
    token.used = True
    db.commit()
    return {"detail": "Email verified. You can now use all features of your account."}


@router.get("/google/login")
def google_login():
    try:
        return RedirectResponse(build_google_authorization_url(next_url="/"))
    except GoogleNotConfigured as e:
        raise HTTPException(status_code=503, detail=str(e))


@router.get("/google/callback")
def google_callback(code: str = "", state: str = "", db: Session = Depends(get_db)):
    def _fail(reason: str):
        return RedirectResponse(f"{FRONTEND_BASE_URL}/login?google_error={reason}")

    if not code:
        return _fail("missing_code")
    try:
        verify_google_state(state)
        claims = exchange_google_code(code)
    except (GoogleNotConfigured, GoogleAuthError):
        return _fail("google_failed")

    email = claims["email"].lower()
    full_name = claims.get("name") or email.split("@")[0]
    if email not in ADMIN_EMAILS and email not in COORDINATOR_EMAILS \
            and not email.endswith(INSTITUTIONAL_EMAIL_DOMAIN):
        return _fail("domain_not_allowed")

    user = db.query(models.User).filter(models.User.email == email).first()
    if user is None:
        if email in ADMIN_EMAILS:
            role, roster = models.UserRole.admin, None
        elif email in COORDINATOR_EMAILS:
            existing = db.query(models.User).filter(
                models.User.role == models.UserRole.coordinator,
                models.User.is_active == True).first()  # noqa: E712
            if existing:
                return _fail("coordinator_exists")
            role, roster = models.UserRole.coordinator, None
        else:
            roster = db.query(models.RosterEntry).filter(models.RosterEntry.email == email).first()
            if roster is None:
                return _fail("not_on_roster")
            if roster.role == models.UserRole.teacher:
                return _fail("teacher_not_provisioned")
            # No Google-based student account creation either: a rostered
            # student with no account yet must get credentials from the
            # admin instead of minting an account by signing in.
            return _fail("no_account")
        user = models.User(email=email, hashed_password=None, full_name=full_name,
                           role=role, auth_provider="google", email_verified=True)
        db.add(user)
        db.flush()
        if role == models.UserRole.student:
            db.add(models.StudentProfile(
                user_id=user.id, year=roster.year if roster else None,
                branch=roster.branch if roster else None,
                division=roster.division if roster else None,
                batch=roster.batch if roster else None, skills=[], interests=[],
            ))
        db.commit()
        db.refresh(user)
        log_event(user.id, "register", "user", user.id, {"role": role.value, "provider": "google"})
    if not user.is_active:
        return _fail("account_deactivated")

    token = create_access_token({"sub": str(user.id)})
    log_event(user.id, "login", "user", user.id, {"provider": "google"})
    params = urlencode({"token": token, "role": user.role.value,
                        "user_id": user.id, "full_name": user.full_name})
    return RedirectResponse(f"{FRONTEND_BASE_URL}/login?{params}")
