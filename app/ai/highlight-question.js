const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { callDeepSeek } = require("./deepseek");
const { readCoursePolicy } = require("./course-policy");

function safeLessonId(value) {
  const lessonId = String(value || "").replace(/\.html$/i, "");
  if (!/^\d{4}-[a-z0-9][a-z0-9-]*$/.test(lessonId)) {
    throw new Error("Invalid lessonId.");
  }
  return lessonId;
}

function annotationsPath(root) {
  return path.join(root, "learner-data", "lesson-annotations.jsonl");
}

function readText(filePath, fallback = "") {
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return fallback;
    throw err;
  }
}

function stripHtml(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function sanitizePayload(payload) {
  const lessonId = safeLessonId(payload.lessonId);
  const selectedText = String(payload.selectedText || "").trim().replace(/\s+/g, " ").slice(0, 2000);
  const surroundingText = String(payload.surroundingText || "").trim().replace(/\s+/g, " ").slice(0, 4000);
  const question = String(payload.question || "").trim().slice(0, 2000);

  if (selectedText.length < 2) throw new Error("Selected text is too short.");
  if (question.length < 2) throw new Error("Question is too short.");

  return { lessonId, selectedText, surroundingText, question };
}

function buildMessages(root, payload) {
  const lessonHtml = readText(path.join(root, "lessons", `${payload.lessonId}.html`));
  const lessonText = stripHtml(lessonHtml).slice(0, 18000);
  const coursePolicy = readCoursePolicy(root);

  return [
    {
      role: "system",
      content: [
        "You answer a learner's local highlight question inside one lesson.",
        "Use clear Chinese.",
        "Only answer the selected content and the learner's question.",
        "Do not modify the lesson, do not generate a new lesson, and do not decide future course progress.",
        "Prefer analogies, concrete examples, and short cause-effect chains.",
        "If the learner's question reveals a misunderstanding, name the misunderstanding gently and correct it.",
        "Keep the answer practical and concise.",
        "Do not include hidden reasoning."
      ].join("\n")
    },
    {
      role: "user",
      content: [
        `Lesson id: ${payload.lessonId}`,
        "",
        "Course policy:",
        JSON.stringify(coursePolicy, null, 2),
        "",
        "Lesson text:",
        lessonText,
        "",
        "Selected text:",
        payload.selectedText,
        "",
        "Surrounding text:",
        payload.surroundingText,
        "",
        "Learner question:",
        payload.question,
        "",
        "Answer format:",
        "1. 先直接回答问题。",
        "2. 再用一个比喻或现实例子解释。",
        "3. 最后给一句'你可以这样记'。"
      ].join("\n")
    }
  ];
}

function writeAnnotation(root, record) {
  fs.mkdirSync(path.dirname(annotationsPath(root)), { recursive: true });
  fs.appendFileSync(annotationsPath(root), `${JSON.stringify(record)}\n`, "utf8");
}

function listLessonAnnotations(root, lessonId) {
  const safeId = safeLessonId(lessonId);
  const raw = readText(annotationsPath(root));
  const records = [];

  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const item = JSON.parse(line);
      if (item.lessonId === safeId) records.push(item);
    } catch {
      // Ignore malformed historical lines.
    }
  }

  return records.slice(-80);
}

async function answerHighlightQuestion(root, payload, emit) {
  const clean = sanitizePayload(payload);
  emit({ type: "status", text: "开始回答划线问题" });
  emit({ type: "visible_thinking", text: "这次回答只解释当前划线内容，不会影响后续课程生成。" });

  const response = await callDeepSeek(buildMessages(root, clean), emit);
  const record = {
    id: crypto.randomUUID(),
    ...clean,
    answer: response.content.trim(),
    model: response.model,
    createdAt: new Date().toISOString(),
    source: "lesson-highlight-question"
  };
  writeAnnotation(root, record);
  emit({ type: "file_written", path: "learner-data/lesson-annotations.jsonl" });
  return record;
}

module.exports = {
  answerHighlightQuestion,
  listLessonAnnotations
};
