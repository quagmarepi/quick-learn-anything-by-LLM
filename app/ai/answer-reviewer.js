const fs = require("fs");
const path = require("path");
const { callDeepSeek } = require("./deepseek");
const { escapeHtml, extractJson } = require("./json-utils");

function readText(filePath, fallback = "") {
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return fallback;
    throw err;
  }
}

function readJsonl(filePath) {
  return readText(filePath)
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
}

function answerKey(answer) {
  return `${answer.lessonId}:${answer.questionId}:${answer.savedAt}`;
}

function latestAnswers(root) {
  const answersFile = path.join(root, "learner-data", "answers.jsonl");
  const byQuestion = new Map();
  for (const answer of readJsonl(answersFile)) {
    byQuestion.set(`${answer.lessonId}:${answer.questionId}`, answer);
  }
  return Array.from(byQuestion.values());
}

function existingReviews(root) {
  const reviewsFile = path.join(root, "learner-data", "answer-reviews.jsonl");
  const reviewed = new Set();
  for (const review of readJsonl(reviewsFile)) {
    reviewed.add(`${review.lessonId}:${review.questionId}:${review.answerSavedAt}`);
  }
  return reviewed;
}

function pendingAnswers(root) {
  const reviewed = existingReviews(root);
  return latestAnswers(root).filter((answer) => {
    return !reviewed.has(`${answer.lessonId}:${answer.questionId}:${answer.savedAt}`);
  });
}

function buildMessages(root, answers) {
  const context = {
    mission: readText(path.join(root, "MISSION.md")),
    notes: readText(path.join(root, "NOTES.md")),
    resources: readText(path.join(root, "RESOURCES.md")),
    teachingRules: readText(path.join(root, ".agents", "skills", "teach", "SKILL.md")).slice(0, 12000),
    answers
  };

  return [
    {
      role: "system",
      content: [
        "You review learner short-answer responses for a local adaptive learning app.",
        "Use concise Chinese feedback. Be specific, kind, and diagnostic.",
        "Do not reveal hidden chain-of-thought. Return only valid JSON.",
        "All user-facing fields must be written in clear Chinese.",
        "Evaluate depth of understanding, not keyword matching.",
        "Do not give a high understanding level for copied definitions or shallow paraphrases.",
        "Look for transfer: applying the concept to the question's scenario, explaining causal links, naming boundary conditions, distinguishing similar mechanisms, and noticing changed assumptions.",
        "If the learner only repeats lesson wording, say that the answer is recall-level and identify what application step is missing."
      ].join("\n")
    },
    {
      role: "user",
      content: [
        "Context JSON:",
        JSON.stringify(context, null, 2),
        "",
        "Return exactly this JSON shape:",
        JSON.stringify({
          reviews: [
            {
              lessonId: "lesson-id",
              questionId: "q1",
              answerSavedAt: "answer savedAt value",
              level: "能迁移到新场景，但边界条件还不清楚",
              strengths: ["能解释关键因果链"],
              gaps: ["没有说明条件变化后结论何时不成立"],
              suggestion: "下一步用一个相反场景再判断一次"
            }
          ]
        }, null, 2)
      ].join("\n")
    }
  ];
}

function renderReviewHtml(review) {
  const strengths = (review.strengths || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  const gaps = (review.gaps || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("");

  return `
    <section class="answer-review" data-review-for="${escapeHtml(review.questionId)}" data-answer-saved-at="${escapeHtml(review.answerSavedAt)}">
      <h3>答案评价</h3>
      <details class="saved-answer" open>
        <summary>你的原始回答</summary>
        <p>${escapeHtml(review.answer || "未记录原始回答。")}</p>
      </details>
      <p><strong>理解程度：</strong>${escapeHtml(review.level)}</p>
      <div class="review-grid">
        <div>
          <h4>答得好的地方</h4>
          <ul>${strengths || "<li>暂未发现明确优点。</li>"}</ul>
        </div>
        <div>
          <h4>还需要补的地方</h4>
          <ul>${gaps || "<li>暂未发现明显缺口。</li>"}</ul>
        </div>
      </div>
      <p><strong>下一步建议：</strong>${escapeHtml(review.suggestion)}</p>
    </section>`;
}

function injectReviewIntoLesson(root, review) {
  const lessonPath = path.join(root, "lessons", `${review.lessonId}.html`);
  let html = readText(lessonPath);
  if (!html) return false;

  if (html.includes(`data-answer-saved-at="${escapeHtml(review.answerSavedAt)}"`)) {
    return false;
  }

  const marker = `data-question-id="${review.questionId}"`;
  const markerIndex = html.indexOf(marker);
  if (markerIndex < 0) return false;

  const sectionStart = html.lastIndexOf("<section", markerIndex);
  const sectionEnd = html.indexOf("</section>", markerIndex);
  if (sectionStart < 0 || sectionEnd < 0) return false;

  const insertAt = sectionEnd + "</section>".length;
  html = `${html.slice(0, insertAt)}\n${renderReviewHtml(review)}${html.slice(insertAt)}`;
  fs.writeFileSync(lessonPath, html, "utf8");
  return true;
}

async function reviewPendingAnswers(root, emit) {
  const answers = pendingAnswers(root);
  if (!answers.length) {
    emit({ type: "status", text: "没有需要新增评价的答案" });
    return [];
  }

  emit({ type: "status", text: `评价 ${answers.length} 条最新答案` });
  const response = await callDeepSeek(buildMessages(root, answers), emit);
  const parsed = extractJson(response.content);
  const reviews = Array.isArray(parsed.reviews) ? parsed.reviews : [];
  const answerByKey = new Map(answers.map((answer) => [answerKey(answer), answer]));

  const reviewsFile = path.join(root, "learner-data", "answer-reviews.jsonl");
  fs.mkdirSync(path.dirname(reviewsFile), { recursive: true });

  for (const review of reviews) {
    const sourceAnswer = answerByKey.get(`${review.lessonId}:${review.questionId}:${review.answerSavedAt}`) || {};
    const record = {
      lessonId: String(review.lessonId || ""),
      questionId: String(review.questionId || ""),
      answerSavedAt: String(review.answerSavedAt || ""),
      answer: String(sourceAnswer.answer || ""),
      level: String(review.level || ""),
      strengths: Array.isArray(review.strengths) ? review.strengths.map(String) : [],
      gaps: Array.isArray(review.gaps) ? review.gaps.map(String) : [],
      suggestion: String(review.suggestion || ""),
      reviewedAt: new Date().toISOString(),
      source: "deepseek"
    };

    fs.appendFileSync(reviewsFile, `${JSON.stringify(record)}\n`, "utf8");
    if (injectReviewIntoLesson(root, record)) {
      emit({ type: "file_written", path: `lessons/${record.lessonId}.html` });
    }
    emit({ type: "visible_thinking", text: `已评价 ${record.lessonId} / ${record.questionId}：${record.level}` });
  }

  return reviews;
}

module.exports = {
  reviewPendingAnswers
};
