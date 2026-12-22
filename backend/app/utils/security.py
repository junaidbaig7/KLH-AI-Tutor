from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from ..config import jwt_secret, settings
from ..database import get_db
from ..models import Course, User

SECRET = jwt_secret()
bearer = HTTPBearer(auto_error=False)


def hash_password(pw: str) -> str:
    return bcrypt.hashpw(pw.encode()[:72], bcrypt.gensalt()).decode()


def verify_password(pw: str, hashed: str) -> bool:
    return bcrypt.checkpw(pw.encode()[:72], hashed.encode())


def make_token(user: User, kind: str) -> str:
    life = timedelta(minutes=settings.access_token_minutes) if kind == "access" else timedelta(days=settings.refresh_token_days)
    now = datetime.now(timezone.utc)
    return jwt.encode({"sub": user.id, "role": user.role, "type": kind, "iat": now, "exp": now + life}, SECRET, "HS256")


def read_token(token: str, kind: str) -> str:
    try:
        claims = jwt.decode(token, SECRET, ["HS256"], options={"require": ["exp", "sub"]})
    except jwt.ExpiredSignatureError:
        raise HTTPException(401, "Your session has expired. Please sign in again.")
    except jwt.InvalidTokenError:
        raise HTTPException(401, "Invalid sign-in token.")
    if claims.get("type") != kind:
        raise HTTPException(401, "Invalid sign-in token.")
    return claims["sub"]


def current_user(cred: HTTPAuthorizationCredentials | None = Depends(bearer), db: Session = Depends(get_db)) -> User:
    if not cred:
        raise HTTPException(401, "Please sign in to continue.")
    user = db.get(User, read_token(cred.credentials, "access"))
    if not user:
        raise HTTPException(401, "This account no longer exists.")
    return user


def faculty_user(user: User = Depends(current_user)) -> User:
    if user.role not in ("faculty", "admin"):
        raise HTTPException(403, "This page is for faculty only.")
    return user


def admin_user(user: User = Depends(current_user)) -> User:
    if user.role != "admin":
        raise HTTPException(403, "This page is for administrators only.")
    return user


def owns(user: User, course: Course) -> bool:
    return user.role == "admin" or (user.role == "faculty" and course.owner_id == user.id)


def readable_course(db: Session, course_id: str, user: User) -> Course:
    """One shared check used by every course-scoped endpoint."""
    course = db.get(Course, course_id)
    if not course:
        raise HTTPException(404, "Course not found.")
    if course.status != "published" and not owns(user, course):
        raise HTTPException(403, "This course is not published yet.")
    return course


def owned_course(db: Session, course_id: str, user: User) -> Course:
    course = db.get(Course, course_id)
    if not course:
        raise HTTPException(404, "Course not found.")
    if not owns(user, course):
        raise HTTPException(403, "You can only manage your own courses.")
    return course
