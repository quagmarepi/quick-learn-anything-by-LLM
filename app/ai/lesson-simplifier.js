const fs = require("fs");
const path = require("path");
const { callDeepSeek } = require("./deepseek");
const { extractJson } = require("./json-utils");
const { readCoursePolicy } = require("./course-policy");

function safeLessonId(value) {
  const lessonId = String(value || "").replace(/\.html$/i, "");
  if (!/^\d{4}-[a-z0-9][a-z0-9-]*$/.test(lessonId)) {
    throw new Error("Invalid lessonId.");
  }
  return lessonId;
}

function nextVariantFile(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
  const max = fs.readdirSync(dirPath).reduce((highest, file) => {
    const match = file.match(/^simple-(\d{3})\.html$/);
    return match ? Math.max(highest, Number(match[1])) : highest;
  }, 0);
  return `simple-${String(max + 1).padStart(3, "0")}.html`;
}

function buildMessages(root, lessonId, lessonHtml) {
  const courseFormat = fs.readFileSync(path.join(root, "COURSE-FORMAT.md"), "utf8");
  const teachingSkill = fs.readFileSync(path.join(root, ".agents", "skills", "teach", "SKILL.md"), "utf8").slice(0, 12000);
  const coursePolicy = readCoursePolicy(root);

  return [
    {
      role: "system",
      content: [
        "You simplify one existing HTML lesson for a local learning app.",
        "Return only valid JSON. Do not wrap it in Markdown.",
        "Use clear Chinese.",
        "Follow coursePolicy as the teaching contract for style, examples, pace, and avoided content.",
        "The learner clicked a button because the current wording is hard to understand.",
        "Do not merely add more detail. Reduce cognitive load with analogies, concrete examples, tiny scenarios, and plain-language restatements.",
        "Prefer everyday comparisons, concrete examples, and step-by-step cause-effect explanations.",
        "Keep the lesson short enough to read. Replace abstract paragraphs with easier examples where possible.",
        "Do not change any quiz, instant-feedback, or short-answer question text.",
        "Do not change lessonId, questionId, answer-saving markup, scripts, or CSS links.",
        "Keep /assets/lesson.css and /assets/lesson-runtime.js."
      ].join("\n")
    },
    {
      role: "user",
      content: [
        "Teaching rules:",
        teachingSkill,
        "",
        "Course format:",
        courseFormat,
        "",
        "Course policy:",
        JSON.stringify(coursePolicy, null, 2),
        "",
        `Lesson id: ${lessonId}`,
        "Original lesson HTML:",
        lessonHtml,
        "",
        "Return exactly:",
        JSON.stringify({
          visibleThinking: [
            "这次细化用用户偏好的讲法降低理解负担。",
            "保留所有题目，只改讲解方式。"
          ],
          html: "<!doctype html>..."
        }, null, 2)
      ].join("\n")
    }
  ];
}

function validateVariantHtml(html, lessonId) {
  if (typeof html !== "string" || !/<!doctype html>/i.test(html)) {
    throw new Error("Variant must be a complete HTML document.");
  }
  if (!html.includes(`data-lesson-id="${lessonId}"`)) {
    throw new Error("Variant must keep the original lesson id.");
  }
  if (!html.includes("/assets/lesson.css") || !html.includes("/assets/lesson-runtime.js")) {
    throw new Error("Variant must keep shared lesson assets.");
  }
}

function listLessonVariants(root, lessonId) {
  const safeId = safeLessonId(lessonId);
  const dirPath = path.join(root, "lesson-variants", safeId);
  if (!fs.existsSync(dirPath)) return [];
  return fs.readdirSync(dirPath)
    .filter((file) => /^simple-\d{3}\.html$/.test(file))
    .sort()
    .map((file) => ({
      file,
      label: `细化版 ${Number(file.match(/(\d{3})/)[1])}`,
      url: `/lesson-variants/${safeId}/${file}`
    }));
}

async function simplifyLesson(root, lessonId, emit) {
  const safeId = safeLessonId(lessonId);
  const lessonPath = path.join(root, "lessons", `${safeId}.html`);
  if (!fs.existsSync(lessonPath)) throw new Error("Lesson not found.");

  const originalHtml = fs.readFileSync(lessonPath, "utf8");
  emit({ type: "status", text: `细化课程 ${safeId}` });
  emit({ type: "visible_thinking", text: "目标不是把内容写得更长，而是按用户偏好的方式降低理解门槛。" });

  const response = await callDeepSeek(buildMessages(root, safeId, originalHtml), emit);
  const result = extractJson(response.content);
  validateVariantHtml(result.html, safeId);

  const variantDir = path.join(root, "lesson-variants", safeId);
  const file = nextVariantFile(variantDir);
  fs.writeFileSync(path.join(variantDir, file), result.html, "utf8");
  emit({ type: "file_written", path: `lesson-variants/${safeId}/${file}` });

  return {
    lessonId: safeId,
    file,
    label: `细化版 ${Number(file.match(/(\d{3})/)[1])}`,
    url: `/lesson-variants/${safeId}/${file}`,
    visibleThinking: result.visibleThinking || []
  };
}

module.exports = {
  listLessonVariants,
  simplifyLesson
};
