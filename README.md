# KLH-AI Tutor: One Tutor, Every Course

A web tutor that builds a slide lesson from a course's own notes, teaches it aloud, stops for questions, and checks what the student learned. A new course needs only documents, not code.

It runs on a Mac with no Docker, no paid API and no internet after setup.

## Start

You need Python 3.11 to 3.13 and Node.js 20.19 or newer.

```bash
./scripts/setup.sh
```

```bash
./scripts/start.sh
```

Open http://localhost:5173. The API is at http://localhost:8000 and its docs are at http://localhost:8000/docs. Press Ctrl+C to stop both. Use `./scripts/start.sh --lan` to let other laptops on the same network open the app. Browsers allow the microphone only on `localhost` or HTTPS, so those laptops type their questions.

The login page has one-click demo accounts for student, faculty and admin. Their password is `DEMO_PASSWORD` in `backend/.env`. Set `DEMO_MODE=false` for real use, and set `FACULTY_SIGNUP_CODE` so that not everyone can register as faculty.

## Online and offline AI

| Order | Provider | Used for | Needs |
|---|---|---|---|
| 1 | Gemini | Lessons, answers, quizzes, scoring, reading handwriting | `GEMINI_API_KEY` in `backend/.env`, internet |
| 2 | Ollama, if it is already installed | Lesson text and answers | A local model such as `qwen2.5:3b` |
| 3 | Built-in tutor | Everything above, using sentences from the sources | Nothing |

If one fails, the next one takes over during the same request. The app starts without any of them. The status badge always says which mode is in use, and it never reports a cloud model as offline. A student can switch cloud AI off in Settings. An admin can switch it off for everyone.

To turn Gemini on, put the key in `backend/.env` and restart. The key stays on the backend: it is never stored in the database, sent to the browser or written to logs.

## Demo script

1. Open the student demo, then **Courses**, **Artificial Intelligence**, **Search Algorithms**, **Build my lesson**.
2. Press play. The spoken point is highlighted. Download the PowerPoint file.
3. Press **Raise hand** (or H) and ask "Why is A* search optimal?". Open the retrieved passages. Press **Resume lesson**: it continues from the same line.
4. Finish the three-question check, then take the quiz and open **Progress**.
5. Open **Answer feedback** and upload a photo of a handwritten answer.
6. Ask Digital Electronics "What is Bayes' theorem?". It says that the course does not cover it.
7. Sign out and open the faculty demo. **New course**, upload a file, **Publish**, build a lesson from it.
8. **Edit** the lesson, change a title, **Save**, **Publish**, **Preview as student**.
9. Turn Wi-Fi off and repeat step 1.

On a MacBook, plug in the charger and turn off Low Power Mode first. In Low Power Mode a local-model lesson took 25 to 45 seconds here. The browser voice and the recorded voice both work offline; browser speech *input* can need internet, so typing is always available.

### Access checks

```bash
curl -i http://localhost:8000/api/courses
```

This returns 401. The next one signs in as a student, opens a faculty page and returns 403:

```bash
curl -i http://localhost:8000/api/faculty/courses -H "Authorization: Bearer $(curl -s http://localhost:8000/api/auth/demo -H 'content-type: application/json' -d '{"role":"student"}' | python3 -c 'import json,sys; print(json.load(sys.stdin)["access_token"])')"
```

## Add a course

**In the app:** Course packs, New course, upload PDF, TXT, MD, CSV, JSON or HTML files, then Publish. If you give no topics, the headings in the documents become the topics.

**As a folder:** put this in `courses/`, then press **Load from folder** or restart.

```
courses/my-course/
  course.yaml            title, cluster, topics, licence of each source
  sources/               the documents
  eval/questions.jsonl   optional: {"question", "file", "page"} test questions
  quiz.yaml              optional: checked quiz questions
```

Copy `courses/digital-electronics/course.yaml` as a starting point.

## How it works

```
React + TypeScript + Tailwind  ->  FastAPI  ->  SQLite (users, courses, lessons, scores, traces)
                                      |-> documents: PyMuPDF and parsers -> passages with file, page and heading
                                      |-> retrieval: FAISS vectors + BM25, one index for each course
                                      |-> tutor: Gemini -> Ollama -> built-in
                                      |-> python-pptx, macOS voice, Apple Vision text recognition
```

- **Grounding.** Every slide point keeps its file and page. Text from a small local model is rejected when it has numbers or formulas that are not in the source. When retrieval finds nothing relevant, the tutor says so and does not guess.
- **Isolation.** Each course has its own index, so an answer cannot come from another course.
- **Uploads are data.** Sentences that try to instruct the AI are removed from documents and reported to faculty.
- **Highlighting** follows the line being spoken, so it stays correct at any speed and after an interruption.

| Choice | Why |
|---|---|
| `gemini-flash-latest` | Fast, reads images, returns structured JSON |
| `qwen2.5:3b` | Fits a 16 GB laptop and follows a JSON schema. Offline quizzes use a checked question bank instead, because small models write weak wrong options |
| `bge-small-en-v1.5` | 64 MB, runs on the CPU |
| Browser voice, or macOS voice "Rishi" (Indian English) recorded for each line | No download. A line is recorded again only when its text changes |

## Search quality

Measured with 12 test questions for each course (Course packs, Search quality). The questions were written by the same author as the notes, so expect lower scores on real textbooks.

| Course | Hit Rate@5 | MRR |
|---|---|---|
| Artificial Intelligence | 1.00 | 0.92 |
| Digital Electronics | 1.00 | 0.90 |
| Probability and Statistics | 1.00 | 0.96 |

## Sources

All demo material was written for this project and is licensed CC BY 4.0.

| Course | File | Size |
|---|---|---|
| Artificial Intelligence | ai_learning_notes.pdf | 10 pages |
| | ai_search_evaluation_notes.pdf | 10 pages |
| | ai_glossary.csv | 10 records |
| Digital Electronics | logic_and_combinational_notes.pdf | 10 pages |
| | kmap_and_sequential_notes.pdf | 10 pages |
| | digital_glossary.csv | 10 records |
| Probability and Statistics | probability_notes.pdf | 10 pages |
| | statistics_notes.pdf | 10 pages |
| | statistics_glossary.csv | 10 records |

## Settings

All settings are in `backend/.env`. `backend/.env.example` explains each one.

## Tests

```bash
cd backend && .venv/bin/python -m pytest -q -n 4
```

```bash
cd frontend && npm run typecheck && npm run build
```

To reset all users, lessons and scores, stop the app and delete `data/database/klh_tutor.db`. The demo accounts and course packs come back at the next start. Courses made in the app are deleted.

## Known limits

- Offline scoring compares meaning and key terms with the notes. It is practice feedback, not a mark.
- Handwriting recognition offline needs macOS. Elsewhere, students type the text.
- Scanned PDFs without a text layer are refused with a message.
- Any signed-in student can open every published course. There is no enrolment.

## Hosting on Vercel

`vercel.json` runs the React app and the FastAPI backend in one Vercel project. It needs a Postgres database, because files on Vercel are temporary: connect one (for example Neon) so that `DATABASE_URL` is set. Tables and course packs are created on the first start.

Differences from running it on a Mac:

- No local model, so set `GEMINI_API_KEY` for AI-written lessons. Without it the built-in source-based tutor is used.
- No recorded macOS voice or Apple handwriting recognition. The browser voice still works; reading photos needs Gemini.
- Uploads are limited to 4 MB.
- Only the student demo account is offered. Set `DEMO_ROLES` (and your own `DEMO_PASSWORD`) to change that.
- Faculty registration is closed until `FACULTY_SIGNUP_CODE` is set.
