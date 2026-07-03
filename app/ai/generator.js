const fs = require("fs");
const path = require("path");
const { loadLearningContext } = require("./context");
const { callDeepSeek } = require("./deepseek");
const { reviewPendingAnswers } = require("./answer-reviewer");
const { ensureCoursePolicy } = require("./course-policy");
const { ensureCoursePlan, updateCoursePlanAfterLesson } = require("./course-planner");
const { extractJson } = require("./json-utils");

function buildMessages(context) {
  const compactContext = {
    generatedAt: context.generatedAt,
    nextLessonNumber: context.nextLessonNumber,
    nextReferenceNumber: context.nextReferenceNumber,
    nextRecordNumber: context.nextRecordNumber,
    mission: context.mission,
    resources: context.resources,
    notes: context.notes,
    questionnaireAnswer: context.questionnaireAnswer,
    coursePolicy: context.coursePolicy,
    coursePlan: context.coursePlan,
    courseFormat: context.courseFormat,
    learnerDataFormat: context.learnerDataFormat,
    latestAnswers: context.answers.latest,
    answerHistory: context.answers.history,
    answerReviews: context.answerReviews,
    learningRecords: context.learningRecords,
    recentLessonTitles: context.recentLessons.map((item) => ({
      file: item.file,
      title: (item.content.match(/<title>(.*?)<\/title>/i) || [null, item.file])[1]
    })),
    recentReferences: context.recentReferences.map((item) => item.file)
  };

  const system = [
    "You are the course-generation engine for a local adaptive learning website.",
    "Follow the teaching strategy, course roadmap, course policy, and HTML contracts exactly.",
    "Treat coursePolicy as the teaching contract for pace, style, examples, depth, avoided content, target output, and per-lesson requirements.",
    "Generate concise Chinese lessons for the learner.",
    "Do not provide investment advice. Teach concepts and judgment frameworks only.",
    "Return only valid JSON. Do not wrap it in Markdown.",
    "All user-facing fields must be written in clear Chinese.",
    "Use user-facing visibleThinking, not hidden private chain-of-thought.",
    "Do not discuss implementation details, JSON formatting, or file-writing mechanics in visibleThinking.",
    "Every lesson must include /assets/lesson.css and /assets/lesson-runtime.js.",
    "Every lesson with a short-answer question must include the required data attributes.",
    "Each lesson must include exactly 5 instant-feedback exercises plus exactly 1 saved short-answer question unless the user explicitly asks otherwise.",
    "Instant-feedback exercises must be answered on the page, show immediate feedback, and must not require backend persistence.",
    "Prefer the .instant-feedback markup with data-feedback-choice, data-correct, data-feedback, and data-feedback-result so /assets/lesson-runtime.js can handle feedback.",
    "The 5 instant-feedback exercises must use at least three different types among quick judgment, scenario transfer, misconception diagnosis, causal-chain ordering, comparison judgment, and boundary-condition judgment.",
    "Short-answer questions must test transfer, not recall. Do not ask questions whose answers can be copied from the lesson text.",
    "Each short-answer question must require at least one of: applying the concept to a new scenario, counterfactual reasoning, misconception diagnosis, comparison judgment, or explaining a causal chain.",
    "A shallow summary of the lesson must be visibly insufficient for a good short-answer response.",
    "Use answerReviews as feedback evidence when deciding the next lesson."
  ].join("\n");

  const user = [
    "Course policy rule:",
    "Apply coursePolicy visibly. If it asks for analogies, causal chains, specific example domains, avoided content, target length, target output practice, or teaching preferences, the generated lesson must reflect those constraints.",
    "",
    "Course roadmap rule:",
    "Use coursePlan as the main route. Generate the next lesson that matches the current stage and next lesson unless answerReviews show the learner needs a short inserted remediation lesson. If you insert remediation, explain why in visibleThinking and return to the roadmap afterward.",
    "",
    "Assessment depth rule:",
    "The lesson must include at least one short-answer prompt that cannot be answered by quoting or paraphrasing the lesson. Make the learner transfer the concept into a fresh scenario, compare similar mechanisms, diagnose a flawed explanation, predict what changes under a changed condition, or explain a causal chain in their own words.",
    "",
    "Exercise count rule:",
    "Generate exactly 6 learner exercises in the lesson: 5 instant-feedback exercises and 1 saved short-answer question. The instant-feedback exercises should be varied and interactive on the page using the preferred data-feedback-choice markup from COURSE-FORMAT.md. The saved short-answer question must use the required .short-answer markup and is the only exercise saved to the backend.",
    "",
    "Teaching skill rules:",
    context.teachingSkill.slice(0, 18000),
    "",
    "Workspace context JSON:",
    JSON.stringify(compactContext, null, 2),
    "",
    "Generate the next course step. Return exactly this JSON shape:",
    JSON.stringify({
      visibleThinking: [
        "根据上一课答案判断学习者已经掌握了什么。",
        "说明下一课为什么选择这个教学重点，以及如何遵守 coursePolicy。"
      ],
      learningRecord: {
        filename: `${context.nextRecordNumber}-short-slug.md`,
        markdown: "# Short title\n\nOne paragraph learning record."
      },
      lesson: {
        filename: `${context.nextLessonNumber}-short-slug.html`,
        html: "<!doctype html>..."
      },
      reference: {
        filename: `${context.nextReferenceNumber}-short-slug.html`,
        html: "<!doctype html>..."
      }
    }, null, 2)
  ].join("\n");

  return [
    { role: "system", content: system },
    { role: "user", content: user }
  ];
}

function safeGeneratedFilename(file, prefix, ext) {
  if (typeof file !== "string") throw new Error(`Missing ${prefix} filename.`);
  if (!file.startsWith(`${prefix}-`)) throw new Error(`Filename must start with ${prefix}-.`);
  if (!file.endsWith(ext)) throw new Error(`Filename must end with ${ext}.`);
  if (!/^\d{4}-[a-z0-9][a-z0-9-]*\.(html|md)$/.test(file)) {
    throw new Error(`Unsafe generated filename: ${file}`);
  }
  return file;
}

function validateHtml(name, html, expectLesson) {
  if (typeof html !== "string" || !/<!doctype html>/i.test(html)) {
    throw new Error(`${name} must be a complete HTML document.`);
  }
  if (expectLesson && !html.includes("data-lesson-id=")) {
    throw new Error("Lesson HTML must include data-lesson-id.");
  }
  if (expectLesson && !html.includes("/assets/lesson.css")) {
    throw new Error("Lesson HTML must load /assets/lesson.css.");
  }
  if (expectLesson && !html.includes("/assets/lesson-runtime.js")) {
    throw new Error("Lesson HTML must load /assets/lesson-runtime.js.");
  }
}

function validateResult(result, context) {
  if (!Array.isArray(result.visibleThinking)) throw new Error("visibleThinking must be an array.");
  if (!result.learningRecord || !result.lesson || !result.reference) {
    throw new Error("Missing learningRecord, lesson, or reference.");
  }

  const lessonFile = safeGeneratedFilename(result.lesson.filename, context.nextLessonNumber, ".html");
  const referenceFile = safeGeneratedFilename(result.reference.filename, context.nextReferenceNumber, ".html");
  const recordFile = safeGeneratedFilename(result.learningRecord.filename, context.nextRecordNumber, ".md");

  validateHtml("lesson.html", result.lesson.html, true);
  validateHtml("reference.html", result.reference.html, false);
  if (typeof result.learningRecord.markdown !== "string" || !result.learningRecord.markdown.startsWith("# ")) {
    throw new Error("Learning record markdown must start with a heading.");
  }

  return { lessonFile, referenceFile, recordFile };
}

function writeGeneratedFiles(root, result, files, emit) {
  const targets = [
    ["lessons", files.lessonFile, result.lesson.html],
    ["reference", files.referenceFile, result.reference.html],
    ["learning-records", files.recordFile, result.learningRecord.markdown]
  ];

  for (const [dir, file, content] of targets) {
    const dirPath = path.join(root, dir);
    fs.mkdirSync(dirPath, { recursive: true });
    const fullPath = path.join(dirPath, file);
    if (fs.existsSync(fullPath)) throw new Error(`Refusing to overwrite existing file: ${dir}/${file}`);
    fs.writeFileSync(fullPath, content, "utf8");
    emit({ type: "file_written", path: `${dir}/${file}` });
  }
}

function lessonTitle(html, fallback) {
  const match = String(html || "").match(/<h1[^>]*>(.*?)<\/h1>/i) ||
    String(html || "").match(/<title>(.*?)<\/title>/i);
  return match ? match[1].replace(/<[^>]+>/g, "").trim() : fallback;
}

async function generateNextLesson(root, emit) {
  emit({ type: "status", text: "先评价已保存答案" });
  await reviewPendingAnswers(root, emit);

  await ensureCoursePolicy(root, emit);
  await ensureCoursePlan(root, emit);

  emit({ type: "status", text: "课程策略和课程框架已准备，开始生成第一课/下一课" });

  emit({ type: "status", text: "读取本地学习上下文" });
  const context = loadLearningContext(root);

  emit({ type: "status", text: "组装教学规则、课程策略、课程框架、用户答案和答案评价" });
  const messages = buildMessages(context);

  const response = await callDeepSeek(messages, emit);
  emit({ type: "status", text: "解析 DeepSeek 结构化输出" });

  const result = extractJson(response.content);
  for (const item of result.visibleThinking || []) {
    emit({ type: "visible_thinking", text: String(item) });
  }

  emit({ type: "status", text: "校验课程、参考页和学习记录" });
  const files = validateResult(result, context);

  emit({ type: "status", text: "写入生成文件" });
  writeGeneratedFiles(root, result, files, emit);

  const updatedPlan = updateCoursePlanAfterLesson(root, files.lessonFile, lessonTitle(result.lesson.html, files.lessonFile));
  if (updatedPlan) {
    emit({ type: "file_written", path: "learner-data/course-plan.json" });
    emit({ type: "course_plan_updated", plan: updatedPlan });
  }

  return {
    model: response.model,
    lesson: `/lessons/${files.lessonFile}`,
    reference: `/reference/${files.referenceFile}`,
    learningRecord: `learning-records/${files.recordFile}`,
    coursePlan: updatedPlan,
    visibleThinking: result.visibleThinking
  };
}

module.exports = {
  generateNextLesson
};
