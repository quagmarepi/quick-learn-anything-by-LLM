# Learner Data Format

Learner-submitted short answers are stored in `./learner-data/answers.jsonl`.

Each line is one JSON object:

```json
{
  "lessonId": "0001-topic-name",
  "questionId": "q1",
  "prompt": "Question text",
  "answer": "Learner answer",
  "savedAt": "2026-07-02T00:00:00.000Z",
  "source": "local-learn-app"
}
```

The file is append-only. If a learner saves the same question multiple times,
the latest line for the same `lessonId` and `questionId` should be treated as
the current answer, while earlier lines remain useful history.

When continuing a course, read this file together with `MISSION.md`,
`learning-records/*.md`, `NOTES.md`, and recent lessons to infer the learner's
current understanding.

## learner-data/answer-reviews.jsonl

Answer reviews are generated when the learner returns to `/learn` and asks the
app to continue. They are stored in `./learner-data/answer-reviews.jsonl`.

Each line is one JSON object:

```json
{
  "lessonId": "0001-topic-name",
  "questionId": "q1",
  "answerSavedAt": "2026-07-02T00:00:00.000Z",
  "level": "Directionally correct, but mechanisms are mixed",
  "strengths": ["What the learner understood"],
  "gaps": ["What is still missing or confused"],
  "suggestion": "What to focus on next",
  "reviewedAt": "2026-07-02T00:00:10.000Z",
  "source": "deepseek"
}
```

The app also injects the review into the original lesson below the related
short-answer question, so the lesson becomes a reviewable learning artifact.
