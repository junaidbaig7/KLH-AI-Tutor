import re
from typing import Literal

from pydantic import BaseModel, Field, field_validator

Level = Literal["beginner", "intermediate", "exam"]
LEVELS = ["beginner", "intermediate", "exam"]


# ---------- lessons ----------
class Source(BaseModel):
    file: str
    page: int | None = None
    heading: str = ""
    chunk_id: int | None = None
    course_id: str = ""


class Bullet(BaseModel):
    text: str = Field(min_length=2, max_length=300)
    narration: str = Field(min_length=2, max_length=1200)
    source: Source | None = None
    column: int | None = None


class CheckQuestion(BaseModel):
    question: str
    model_answer: str
    source: Source | None = None


class Slide(BaseModel):
    slide_number: int
    layout: Literal["objectives", "bullets", "compare", "diagram", "worked_example", "summary"] = "bullets"
    title: str = Field(min_length=1, max_length=160)
    bullets: list[Bullet] = Field(min_length=3, max_length=5)
    explanation: str = Field("", max_length=1500)
    example: str = Field("", max_length=1500)
    key_takeaway: str = Field("", max_length=600)
    columns: list[str] | None = None
    flow: list[str] | None = None
    citations: list[Source] = []


class LessonData(BaseModel):
    lesson_title: str
    course: str
    topic: str
    level: Level
    objectives: list[str]
    slides: list[Slide] = Field(min_length=6, max_length=8)
    check_questions: list[CheckQuestion] = Field(min_length=3, max_length=3)


class GenerateLesson(BaseModel):
    course_id: str
    topic: str = Field(min_length=2, max_length=160)
    level: Level = "beginner"
    duration: Literal[5, 10] = 5


class SlideEdit(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    explanation: str = Field("", max_length=1500)
    example: str = Field("", max_length=1500)
    key_takeaway: str = Field("", max_length=600)
    bullets: list[Bullet] = Field(min_length=3, max_length=5)


class LessonEdit(BaseModel):
    title: str = Field(min_length=2, max_length=200)
    slides: list[SlideEdit] = Field(min_length=6, max_length=8)


class Position(BaseModel):
    slide: int = Field(0, ge=0, le=20)
    segment: int = Field(0, ge=0, le=40)


class CheckAnswers(BaseModel):
    answers: list[str] = Field(min_length=3, max_length=3)


# ---------- auth ----------
class Register(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    email: str = Field(max_length=160)
    password: str = Field(min_length=8, max_length=72)
    role: Literal["student", "faculty"] = "student"
    faculty_code: str = ""

    @field_validator("email")
    @classmethod
    def _email(cls, v):
        v = v.strip().lower()
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]{2,}", v):
            raise ValueError("Enter a valid email address")
        return v


class Login(BaseModel):
    email: str
    password: str


class Refresh(BaseModel):
    refresh_token: str


class DemoLogin(BaseModel):
    role: Literal["student", "faculty", "admin"]


# ---------- courses ----------
class CourseIn(BaseModel):
    title: str = Field(min_length=3, max_length=120)
    cluster: str = Field(min_length=2, max_length=60)
    description: str = Field("", max_length=600)
    audience: str = Field("", max_length=160)
    notice: str = Field("", max_length=300)
    topics: list[str] = Field(default=[], max_length=30)

    @field_validator("topics")
    @classmethod
    def _topics(cls, v):
        return list(dict.fromkeys(t.strip()[:120] for t in v if t.strip()))


class EvalIn(BaseModel):
    question: str = Field(min_length=5, max_length=400)
    expected_file: str
    expected_page: int | None = Field(None, ge=1)


# ---------- qa / practice ----------
class Ask(BaseModel):
    course_id: str
    question: str = Field(min_length=2, max_length=600)
    lesson_id: str | None = None
    slide: int | None = Field(None, ge=0, le=20)
    allow_general: bool = False
    modality: Literal["text", "audio"] = "text"


class QuizIn(BaseModel):
    course_id: str
    topic: str = Field(min_length=2, max_length=160)
    difficulty: Level = "beginner"
    count: int = Field(5, ge=5, le=10)
    kind: Literal["mcq", "viva"] = "mcq"


class QuizAnswers(BaseModel):
    answers: list[int | None]


class VivaAnswer(BaseModel):
    answer: str = Field("", max_length=4000)


class OfflineToggle(BaseModel):
    enabled: bool
    scope: Literal["me", "everyone"] = "me"
