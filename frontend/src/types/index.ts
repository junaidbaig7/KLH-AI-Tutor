export type Role = 'student' | 'faculty' | 'admin'
export type Level = 'beginner' | 'intermediate' | 'exam'
export interface User { id: string; name: string; email: string; role: Role; offline_mode: boolean }
export interface Source { file: string; page: number | null; heading: string; chunk_id: number | null; course_id: string }
export interface LessonCard {
  id: string; title: string; topic: string; level: Level; duration: number; status: 'generating' | 'draft' | 'published' | 'failed'; course_id: string
  slides: number; mine: boolean; mode: string; audio_status: string; created_at: string
}
export interface MyLesson extends LessonCard { course: string; color: string; icon: string; slide: number; completed: boolean; check_score: number | null }
export interface Course {
  id: string; title: string; cluster: string; description: string; audience: string; notice: string; topics: string[]; icon: string; color: string
  status: 'draft' | 'published'; can_edit: boolean; documents: number; progress: number; started: boolean
}
export interface CourseDetail extends Course { lessons: LessonCard[]; sources: { filename: string; pages: number; licence: string }[] }
export interface Bullet { text: string; narration: string; source: Source | null; column: number | null }
export interface Segment { key: string; kind: 'intro' | 'bullet' | 'example' | 'takeaway'; bullet: number | null; text: string; speech: string; duration_s: number; audio: { url: string; duration_s: number } | null }
export interface Slide {
  slide_number: number; layout: 'objectives' | 'bullets' | 'compare' | 'diagram' | 'worked_example' | 'summary'; title: string; bullets: Bullet[]; explanation: string
  example: string; key_takeaway: string; columns: string[] | null; flow: string[] | null; citations: Source[]; segments: Segment[]
}
export interface ModelInfo { provider: string; name: string; mode: string }
export interface Lesson {
  lesson_id: string; course_id: string; course: string; topic: string; level: Level; duration: number; title: string; status: LessonCard['status']; progress: number; stage: string
  error: string | null; notice: string | null; model: ModelInfo; audio_status: 'none' | 'recording' | 'ready' | 'failed'; objectives: string[]; slides: Slide[]
  check_questions: { question: string; source: Source | null }[]; pptx_url: string; total_duration_s: number
  position: { slide: number; segment: number; completed: boolean; check_score: number | null } | null; can_edit?: boolean
}
export interface Envelope<T> { course_id: string; task: string; result: T; sources: Source[]; notice: string | null; model: ModelInfo; metrics: { latency_ms: number } }
export interface Answer {
  status: 'answered' | 'not_found' | 'off_topic' | 'general'; answer: string; example: string; suggested_topics: string[]; can_ask_general: boolean
  retrieved: (Source & { text: string; score: number })[]
}
export interface Score {
  status: string; score: number | null; covered_points: string[]; missing_points: string[]; feedback: string; improvements: string[]; follow_up: string
  transcript?: string; engine?: string | null
}
export interface NextStep { topic: string; reason: string }
export interface CourseReport {
  course_id: string; course: string; color: string; icon: string; topics_total: number; topics_studied: number; progress: number; lessons_completed: number; average_score: number | null
  score_trend: { at: string; score: number; topic: string; kind: string }[]; strong_topics: string[]; weak_topics: string[]; next_steps: NextStep[]
}
export interface Report {
  courses: CourseReport[]; mastery: { course_id: string; course: string; topic: string; score: number; attempts: number }[]
  totals: { courses_studied: number; lessons_completed: number; quizzes_taken: number; average_quiz: number | null; questions_asked: number }
  history: { at: string; kind: string; course_id: string; course: string; topic: string; score: number | null; detail: string }[]
}
export interface Status {
  state: 'online' | 'offline' | 'unavailable'; label: string; detail: string; gemini_configured: boolean; gemini_model: string; local_model: string | null
  offline_mode: boolean; kill_switch: boolean; retrieval: 'hybrid' | 'keyword'; recorded_voice: boolean; max_upload_mb?: number
}
export interface Doc { id: string; filename: string; size: number; pages: number; chunk_count: number; flagged: number; status: 'uploaded' | 'processing' | 'ready' | 'failed'; error: string; licence: string }
export interface ClassReport {
  students: number; lessons_watched: number; attempts: number; average_score: number | null
  weakest_topics: { topic: string; score: number; attempts: number }[]; topics: { topic: string; score: number; attempts: number }[]
}
export interface FacultyCourse extends Course { report: ClassReport; lessons?: LessonCard[] }
export interface Evaluation {
  count: number; hit_rate_at_5: number | null; mrr: number | null; retriever: string
  questions: { id: number; question: string; expected_file: string; expected_page: number | null; rank: number | null; top: Source | null }[]
}
