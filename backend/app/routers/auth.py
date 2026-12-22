import hmac

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db
from ..models import User
from ..schemas import DemoLogin, Login, Refresh, Register
from ..seed import DEMO
from ..utils.security import current_user, hash_password, make_token, read_token, verify_password

router = APIRouter(prefix="/auth", tags=["Authentication"])
DUMMY = hash_password("not-a-real-password")


def user_out(u: User) -> dict:
    return {"id": u.id, "name": u.name, "email": u.email, "role": u.role, "offline_mode": u.offline_mode}


def session(u: User) -> dict:
    return {"access_token": make_token(u, "access"), "refresh_token": make_token(u, "refresh"), "token_type": "bearer", "user": user_out(u)}


@router.get("/options")
def options():
    return {"demo": settings.demo_mode, "faculty_code_required": bool(settings.faculty_signup_code)}


@router.post("/register", status_code=201)
def register(body: Register, db: Session = Depends(get_db)):
    if body.role == "faculty" and settings.faculty_signup_code and not hmac.compare_digest(body.faculty_code.encode(), settings.faculty_signup_code.encode()):
        raise HTTPException(403, "The faculty access code is not correct.")
    if db.scalar(select(User).where(User.email == body.email)):
        raise HTTPException(409, "An account with this email already exists.")
    u = User(name=body.name.strip(), email=body.email, role=body.role, password_hash=hash_password(body.password))
    db.add(u)
    db.commit()
    return session(u)


@router.post("/login")
def login(body: Login, db: Session = Depends(get_db)):
    u = db.scalar(select(User).where(User.email == body.email.strip().lower()))
    if not verify_password(body.password, u.password_hash if u else DUMMY) or not u:
        raise HTTPException(401, "The email or password is not correct.")
    return session(u)


@router.post("/demo")
def demo(body: DemoLogin, db: Session = Depends(get_db)):
    u = db.scalar(select(User).where(User.email == DEMO[body.role][1])) if settings.demo_mode else None
    if not u:
        raise HTTPException(403, "Demo access is switched off.")
    return session(u)


@router.post("/refresh")
def refresh(body: Refresh, db: Session = Depends(get_db)):
    u = db.get(User, read_token(body.refresh_token, "refresh"))
    if not u:
        raise HTTPException(401, "This account no longer exists.")
    return session(u)


@router.get("/me")
def me(u: User = Depends(current_user)):
    return user_out(u)
