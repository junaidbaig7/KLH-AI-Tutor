"""Progress numbers. Everything is computed from stored activity, nothing is hard-coded."""
from collections import defaultdict

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Activity, Course, Lesson, LessonProgress, User

SCORED = ("quiz", "viva", "answer", "check")


def add(db: Session, user_id: str, course_id: str, kind: str, topic="", score: float | None = None, detail=""):
    db.add(Activity(user_id=user_id, course_id=course_id, kind=kind, topic=topic, score=score, detail=detail[:300]))
    db.commit()


def iso(d):
    return d.isoformat() + "Z"


def mastery(rows: list[Activity]) -> list[dict]:
    by = defaultdict(list)
    for a in rows:
        if a.kind in SCORED and a.score is not None and a.topic:
            by[(a.course_id, a.topic)].append(a.score)
    return [{"course_id": c, "topic": t, "score": round(sum(v[-3:]) / len(v[-3:])), "attempts": len(v)} for (c, t), v in by.items()]


def report(db: Session, user: User) -> dict:
    rows = list(db.scalars(select(Activity).where(Activity.user_id == user.id).order_by(Activity.created_at, Activity.id)))
    courses = {c.id: c for c in db.scalars(select(Course))}
    rows = [a for a in rows if a.course_id in courses]
    done = db.execute(select(Lesson.course_id, Lesson.topic, LessonProgress.completed).join(Lesson, Lesson.id == LessonProgress.lesson_id)
                      .where(LessonProgress.user_id == user.id)).all()
    m = mastery(rows)
    per = []
    for cid in dict.fromkeys(a.course_id for a in reversed(rows)):
        c = courses[cid]
        mine = [a for a in rows if a.course_id == cid]
        scores = [a.score for a in mine if a.kind in SCORED and a.score is not None]
        finished = {t for x, t, ok in done if x == cid and ok}
        cm = sorted((x for x in m if x["course_id"] == cid), key=lambda x: -x["score"])
        weak = [x["topic"] for x in reversed(cm) if x["score"] < 60]
        topics = c.topics or []
        covered = {t.lower() for t in finished} | {x["topic"].lower() for x in cm}
        new = [t for t in topics if t.lower() not in covered]
        steps = [{"topic": t, "reason": "Your recent score here is below 60%."} for t in weak]
        steps += [{"topic": t, "reason": "You have not studied this topic yet."} for t in new]
        steps += [{"topic": x["topic"], "reason": "Revise it at a higher level."} for x in cm if x["topic"] not in weak]
        steps += [{"topic": t, "reason": "Go over it once more."} for t in topics if t not in {s["topic"] for s in steps}]
        per.append({"course_id": cid, "course": c.title, "color": c.color, "icon": c.icon, "topics_total": len(topics),
                    "topics_studied": len([t for t in topics if t.lower() in covered]), "progress": course_progress(topics, finished, cm),
                    "lessons_completed": sum(1 for x, _, ok in done if x == cid and ok), "average_score": round(sum(scores) / len(scores)) if scores else None,
                    "score_trend": [{"at": iso(a.created_at), "score": round(a.score), "topic": a.topic, "kind": a.kind} for a in mine if a.kind in SCORED and a.score is not None][-20:],
                    "strong_topics": [x["topic"] for x in cm if x["score"] >= 75], "weak_topics": weak, "next_steps": steps[:3]})
    quiz = [a.score for a in rows if a.kind == "quiz" and a.score is not None]
    return {"courses": per, "mastery": [{**x, "course": courses[x["course_id"]].title} for x in m],
            "totals": {"courses_studied": len(per), "lessons_completed": sum(1 for *_, ok in done if ok), "quizzes_taken": len(quiz),
                       "average_quiz": round(sum(quiz) / len(quiz)) if quiz else None, "questions_asked": sum(a.kind == "question" for a in rows)},
            "history": [{"at": iso(a.created_at), "kind": a.kind, "course_id": a.course_id, "course": courses[a.course_id].title, "topic": a.topic,
                         "score": None if a.score is None else round(a.score), "detail": a.detail} for a in reversed(rows)][:40]}


def course_progress(topics, finished, cm) -> int:
    """Per topic: half for finishing a lesson, half for the practice score."""
    if not topics:
        return 0
    fin = {t.lower() for t in finished}
    sc = {x["topic"].lower(): x["score"] for x in cm}
    return round(sum(50 * (t.lower() in fin) + sc.get(t.lower(), 0) / 2 for t in topics) / len(topics))


def class_report(db: Session, course: Course) -> dict:
    rows = list(db.scalars(select(Activity).join(User, User.id == Activity.user_id).where(Activity.course_id == course.id, User.role == "student").order_by(Activity.created_at)))
    scores = [a.score for a in rows if a.kind in SCORED and a.score is not None]
    by = defaultdict(list)
    for a in rows:
        if a.kind in SCORED and a.score is not None and a.topic:
            by[a.topic].append(a.score)
    avg = sorted(({"topic": t, "score": round(sum(v) / len(v)), "attempts": len(v)} for t, v in by.items()), key=lambda x: x["score"])
    return {"students": len({a.user_id for a in rows}), "lessons_watched": sum(a.kind == "lesson_completed" for a in rows), "attempts": len(scores),
            "average_score": round(sum(scores) / len(scores)) if scores else None, "weakest_topics": avg[:3], "topics": avg}
