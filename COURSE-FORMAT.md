# Course Format

Lessons are self-contained HTML files saved in `./lessons/` with names like
`0001-topic-name.html`.

## Required lesson metadata

Each lesson must include a stable lesson id on the `body` element:

```html
<body data-lesson-id="0001-topic-name">
```

Each lesson should load shared runtime assets when it includes answer-saving
questions:

```html
<script src="/assets/lesson-runtime.js"></script>
```

When a lesson is opened directly from the filesystem this script may not save
answers. Answer saving is supported through the local app at `/learn`.

## Exercise mix

Each lesson must include exactly this learner exercise mix by default:

- 5 instant-feedback exercises that are answered on the page and do not need to
  be saved to the backend.
- 1 saved short-answer question using the markup in the next section.

The 5 instant-feedback exercises should be lightweight but varied. Use at least
three of these types in every lesson:

- Quick judgment: true/false or "which side is more likely?" with one-click
  feedback.
- Scenario transfer: choose the best interpretation in a fresh scenario.
- Misconception diagnosis: identify which part of a tempting explanation is
  wrong.
- Ordering / causal chain: choose the next step or arrange the mechanism.
- Compare and distinguish: pick which of two similar concepts, indicators, or
  states applies.
- Boundary condition: decide when the lesson's rule would stop working.

Instant-feedback exercises must show immediate feedback in the lesson page.
They can use buttons, small cards, radio choices, or scenario cards, but they
must not require backend persistence. Feedback should explain why the selected
answer is right or wrong in one or two sentences.

Preferred markup for instant-feedback exercises:

```html
<section class="instant-feedback" data-exercise-id="check-1">
  <h3>Quick judgment</h3>
  <p>Question prompt here.</p>
  <div class="choice-grid">
    <button type="button" data-feedback-choice data-correct="true" data-feedback="Why this is right.">Option A</button>
    <button type="button" data-feedback-choice data-correct="false" data-feedback="Why this is wrong.">Option B</button>
  </div>
  <p data-feedback-result aria-live="polite"></p>
</section>
```

Rules for this markup:

- `data-exercise-id` must be stable within the lesson.
- Each exercise should have 2 to 4 options.
- Exactly one option should use `data-correct="true"` unless the prompt clearly
  says there may be multiple correct answers.
- Every option must include `data-feedback`.
- These exercises are handled by `/assets/lesson-runtime.js` and are not saved
  to `learner-data/answers.jsonl`.

## Short-answer questions

Use this markup for every short-answer question that should be saved:

```html
<section class="short-answer" data-question-id="q1">
  <p data-question-prompt>Write the question prompt here.</p>
  <textarea data-answer-box rows="5"></textarea>
  <button type="button" data-save-answer>保存答案</button>
  <p data-save-status aria-live="polite"></p>
</section>
```

Rules:

- `data-question-id` must be stable within the lesson.
- `data-question-prompt` must contain the text the learner is answering.
- `data-answer-box` is the learner input field.
- `data-save-answer` triggers persistence through the local app.
- `data-save-status` shows save feedback.

Question quality rules:

- Each lesson should include exactly one saved short-answer question unless the
  user explicitly asks for more.
- Short-answer questions must test transfer, not recall. The learner should not
  be able to answer well by copying a sentence from the lesson.
- Each short-answer question must use at least one of these patterns:
  - Scenario transfer: apply the concept to a new situation that was not already
    solved in the lesson.
  - Counterfactual reasoning: ask what changes if one condition changes.
  - Misconception diagnosis: identify what is wrong or incomplete in a tempting
    explanation.
  - Comparison judgment: compare two similar mechanisms, indicators, or market
    states and explain the difference.
  - Causal chain: explain how A affects B through intermediate steps.
- Avoid direct definition prompts such as "What is M2?" or "Explain the concept
  introduced above." Prefer prompts such as "If credit expands but households
  refuse to borrow, what would you expect to happen, and why?"
- The prompt should make shallow repetition visibly insufficient. A good answer
  should reveal causal reasoning, boundary conditions, and the learner's own
  judgment.

## Links

Lessons should link to other local lessons with `/lessons/<file>.html` and to
reference documents with relative links when possible.
