from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Course, Lesson, User
from ..schemas import CourseIn, LessonEdit
from ..services import course_service, progress_service
from ..utils.security import faculty_user, owned_course, owns
from . import courses, lessons

router = APIRouter(prefix="/faculty", tags=["Faculty"])


@router.get("/courses")
def my_courses(user: User = Depends(faculty_user), db: Session = Depends(get_db)):
    return [{**courses.course_out(db, c, user), "report": progress_service.class_report(db, c)} for c in db.scalars(select(Course).order_by(Course.created_at)) if owns(user, c)]


@router.post("/courses", status_code=201)
def create(body: CourseIn, user: User = Depends(faculty_user), db: Session = Depends(get_db)):
    return courses.create_course(body, user, db)


@router.post("/courses/scan")
def scan(user: User = Depends(faculty_user), db: Session = Depends(get_db)):
    """Pick up new folders in courses/ without a restart."""
    return course_service.scan_packs(db, user)


@router.get("/courses/{course_id}")
def course(course_id: str, user: User = Depends(faculty_user), db: Session = Depends(get_db)):
    c = owned_course(db, course_id, user)
    ls = db.scalars(select(Lesson).where(Lesson.course_id == c.id, Lesson.status != "failed").order_by(Lesson.created_at.desc()))
    return {**courses.course_out(db, c, user), "report": progress_service.class_report(db, c), "lessons": [courses.lesson_card(l, user) for l in ls]}


@router.put("/lessons/{lesson_id}")
def edit(lesson_id: str, body: LessonEdit, user: User = Depends(faculty_user), db: Session = Depends(get_db)):
    return lessons.save_edit(lesson_id, body, user, db)
