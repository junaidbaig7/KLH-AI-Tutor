from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db
from ..models import Lesson, Quiz, User, now
from ..schemas import Ask, QuizAnswers, QuizIn, VivaAnswer
from ..services import ocr_service, progress_service, qa_service, quiz_service
from ..services import offline_service as off
from ..services.ai_service import Meta
from ..utils.security import current_user, readable_course
from .lessons import load

router = APIRouter(tags=["Q&A and practice"])


@router.post("/qa/ask")
def ask(body: Ask, user: User = Depends(current_user), db: Session = Depends(get_db)):
    c = readable_course(db, body.course_id, user)
    lesson: Lesson | None = None
    if body.lesson_id:
        lesson, _ = load(db, body.lesson_id, user)
        if lesson.course_id != c.id:
            raise HTTPException(422, "This lesson belongs to another course.")
    result, sources, meta = qa_service.ask(db, c, body.question, off.is_offline(db, user), lesson=lesson, slide=body.slide, allow_general=body.allow_general)
    if result["status"] != "off_topic":
        progress_service.add(db, user.id, c.id, "question", lesson.topic if lesson else "", detail=body.question)
    off.trace(user.id, c.id, "answer_question", meta)
    return off.envelope(c, "answer_question", body.modality, result, sources, meta)


# ---------- quiz and viva ----------
def own_quiz(db: Session, quiz_id: str, user: User, kind: str) -> Quiz:
    q = db.get(Quiz, quiz_id)
    if not q or q.user_id != user.id or q.kind != kind:
        raise HTTPException(404, "Quiz not found.")
    return q


@router.post("/quizzes/generate", status_code=201)
def generate(body: QuizIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    c = readable_course(db, body.course_id, user)
    meta, offline = Meta(), off.is_offline(db, user)
    if body.kind == "viva":
        items = quiz_service.viva_questions(db, c, body.topic, body.difficulty)
        meta.name = "questions from the course sources"
    else:
        items = quiz_service.make_mcq(db, c, body.topic, body.difficulty, body.count, offline, meta)
    if len(items) < 3:
        raise HTTPException(422, "The sources do not contain enough material on this topic for a quiz.")
    q = Quiz(user_id=user.id, course_id=c.id, topic=body.topic, difficulty=body.difficulty, kind=body.kind, data={"questions": items, "answers": []})
    db.add(q)
    db.commit()
    task = "viva" if body.kind == "viva" else "build_quiz"
    off.trace(user.id, c.id, task, meta)
    # The answer key stays on the server until the quiz is submitted
    shown = [{"question": i["question"], "options": i.get("options")} for i in items]
    return off.envelope(c, task, "text", {"quiz_id": q.id, "topic": q.topic, "difficulty": q.difficulty, "kind": q.kind, "questions": shown}, [], meta)


@router.post("/quizzes/{quiz_id}/submit")
def submit(quiz_id: str, body: QuizAnswers, user: User = Depends(current_user), db: Session = Depends(get_db)):
    q = own_quiz(db, quiz_id, user, "mcq")
    if q.submitted_at:
        raise HTTPException(409, "This quiz was already submitted.")
    qs = q.data["questions"]
    if len(body.answers) != len(qs):
        raise HTTPException(422, "Send one answer for each question.")
    rows = [{**x, "chosen": a, "is_correct": a == x["answer"]} for x, a in zip(qs, body.answers)]
    right = sum(r["is_correct"] for r in rows)
    pct = round(right * 100 / len(rows))
    q.data, q.score, q.submitted_at = {**q.data, "answers": body.answers}, pct, now()
    db.commit()
    progress_service.add(db, user.id, q.course_id, "quiz", q.topic, pct, f"{q.difficulty} quiz, {right} of {len(rows)} correct")
    c = readable_course(db, q.course_id, user)
    return off.envelope(c, "score_quiz", "text", {"score": pct, "correct": right, "total": len(rows), "questions": rows, "difficulty": q.difficulty,
                                                 "next_difficulty": quiz_service.next_difficulty(q.difficulty, pct)}, [r["source"] for r in rows if r["source"]], Meta(name="answer key"))


@router.post("/quizzes/{quiz_id}/viva-answer")
def viva_answer(quiz_id: str, body: VivaAnswer, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Each question gets one answer and one follow-up; the better of the two scores counts."""
    q = own_quiz(db, quiz_id, user, "viva")
    if q.submitted_at:
        raise HTTPException(409, "This viva is already finished.")
    c = readable_course(db, q.course_id, user)
    answers = [dict(a) for a in q.data["answers"]]
    pending = bool(answers) and answers[-1]["follow_up"] and not answers[-1]["done"]
    item = q.data["questions"][len(answers) - 1 if pending else len(answers)]
    meta = Meta()
    text = f"{answers[-1]['answer']} {body.answer}" if pending else body.answer
    r, src = quiz_service.score_answer(db, c, item["question"], text, off.is_offline(db, user), meta, item["chunk_ids"])
    if pending:
        a = answers[-1]
        a.update(score=max(a["score"], r["score"]), follow_up_answer=body.answer, done=True)
        r["score"], r["follow_up"] = a["score"], ""
    else:
        if r["score"] >= 9:
            r["follow_up"] = ""
        answers.append({"question": item["question"], "answer": body.answer, "score": r["score"], "follow_up": r["follow_up"], "done": not r["follow_up"]})
    q.data = {**q.data, "answers": answers}
    finished = answers[-1]["done"] and len(answers) == len(q.data["questions"])
    out = {**r, "asked": len(answers), "total": len(q.data["questions"]), "awaiting_follow_up": not answers[-1]["done"], "finished": finished}
    if finished:
        pct = round(sum(a["score"] for a in answers) * 10 / len(answers))
        q.score, q.submitted_at = pct, now()
        progress_service.add(db, user.id, c.id, "viva", q.topic, pct, f"{q.difficulty} viva")
        out |= {"final_score": pct, "answers": answers, "next_difficulty": quiz_service.next_difficulty(q.difficulty, pct)}
    db.commit()
    off.trace(user.id, c.id, "score_viva_answer", meta)
    return off.envelope(c, "score_viva_answer", "audio", out, src, meta)


# ---------- written, photographed or spoken answers ----------
def read_upload(image: UploadFile) -> bytes:
    limit = settings.max_upload_mb * 1024 * 1024
    data = image.file.read(limit + 1)
    if len(data) > limit:
        raise HTTPException(413, f"The image is larger than the {settings.max_upload_mb} MB limit.")
    try:
        return ocr_service.clean_image(data)
    except ValueError as e:
        raise HTTPException(415, str(e))


@router.post("/answers/read-image")
def read_image(course_id: str = Form(...), image: UploadFile = File(...), user: User = Depends(current_user), db: Session = Depends(get_db)):
    c = readable_course(db, course_id, user)
    meta = Meta()
    text, engine = ocr_service.read_image(read_upload(image), off.is_offline(db, user), meta)
    off.trace(user.id, c.id, "read_image", meta)
    note = ("Handwriting recognition can make mistakes. Check the text before you submit it." if text else
            "No text could be read from this image. Type your answer below instead.")
    return off.envelope(c, "read_image", "image", {"text": text, "engine": engine, "note": note}, [], meta)


@router.post("/answers/feedback")
def feedback(course_id: str = Form(...), question: str = Form(..., min_length=5, max_length=600), answer_text: str = Form("", max_length=6000), topic: str = Form("", max_length=160),
             modality: str = Form("text", pattern="^(text|image|audio)$"), image: UploadFile | None = File(None), user: User = Depends(current_user), db: Session = Depends(get_db)):
    c = readable_course(db, course_id, user)
    offline, meta, engine = off.is_offline(db, user), Meta(), None
    if image is not None and not answer_text.strip():
        answer_text, engine = ocr_service.read_image(read_upload(image), offline, meta)
        modality = "image"
    if not answer_text.strip():
        raise HTTPException(422, "Enter an answer, or upload an image with readable text.")
    r, src = quiz_service.score_answer(db, c, question, answer_text, offline, meta)
    if r["score"] is not None:
        if not topic:
            near = quiz_service.rag.nearest_topics(db, c, question, 1)
            topic = near[0] if near else ""
        progress_service.add(db, user.id, c.id, "answer", topic, r["score"] * 10, question)
    task = {"image": "check_image_answer", "audio": "score_spoken_answer"}.get(modality, "score_written_answer")
    off.trace(user.id, c.id, task, meta)
    return off.envelope(c, task, modality, {**r, "transcript": answer_text, "engine": engine}, src, meta)


@router.get("/progress")
def progress(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return progress_service.report(db, user)
