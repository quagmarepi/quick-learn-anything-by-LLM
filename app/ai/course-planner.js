const fs = require("fs");
const path = require("path");
const { callDeepSeek } = require("./deepseek");
const { extractJson } = require("./json-utils");
const { readCoursePolicy } = require("./course-policy");
const { readQuestionnaireAnswer } = require("./questionnaire");

function planPath(root) {
  return path.join(root, "learner-data", "course-plan.json");
}

function readText(filePath, fallback = "") {
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return fallback;
    throw err;
  }
}

function readCoursePlan(root) {
  const filePath = planPath(root);
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function writeCoursePlan(root, plan) {
  const filePath = planPath(root);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(plan, null, 2)}\n`, "utf8");
}

function normalizeLesson(lesson, index) {
  return {
    id: String(lesson.id || `lesson-${index + 1}`),
    title: String(lesson.title || `第 ${index + 1} 课`),
    status: ["done", "current", "next", "upcoming", "inserted"].includes(lesson.status) ? lesson.status : "upcoming",
    lessonId: lesson.lessonId ? String(lesson.lessonId) : "",
    reason: lesson.reason ? String(lesson.reason) : ""
  };
}

function normalizePlan(raw, topic) {
  const stages = Array.isArray(raw.stages) ? raw.stages : [];
  const normalizedStages = stages.slice(0, 8).map((stage, stageIndex) => {
    const lessons = Array.isArray(stage.lessons) ? stage.lessons : [];
    return {
      id: String(stage.id || `stage-${stageIndex + 1}`),
      title: String(stage.title || `阶段 ${stageIndex + 1}`),
      purpose: String(stage.purpose || ""),
      status: stageIndex === 0 ? "current" : "upcoming",
      lessons: lessons.slice(0, 8).map(normalizeLesson)
    };
  }).filter((stage) => stage.lessons.length);

  if (!normalizedStages.length) {
    throw new Error("Course plan must include at least one stage with lessons.");
  }

  normalizedStages.forEach((stage, stageIndex) => {
    stage.status = stageIndex === 0 ? "current" : "upcoming";
    stage.lessons.forEach((lesson, lessonIndex) => {
      lesson.status = stageIndex === 0 && lessonIndex === 0 ? "next" : "upcoming";
    });
  });

  return {
    topic: String(raw.topic || topic || "学习主题"),
    goal: String(raw.goal || ""),
    currentStageId: normalizedStages[0].id,
    stages: normalizedStages,
    rules: Array.isArray(raw.rules) ? raw.rules.map(String).slice(0, 8) : [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

function buildCreateMessages(root) {
  const mission = readText(path.join(root, "MISSION.md"));
  const notes = readText(path.join(root, "NOTES.md"));
  const resources = readText(path.join(root, "RESOURCES.md"));
  const teachingSkill = readText(path.join(root, ".agents", "skills", "teach", "SKILL.md")).slice(0, 12000);
  const coursePolicy = readCoursePolicy(root);
  const questionnaireAnswer = readQuestionnaireAnswer(root);

  return [
    {
      role: "system",
      content: [
        "You design a course roadmap for a local adaptive learning app.",
        "Return only valid JSON. Do not wrap it in Markdown.",
        "All user-facing fields must be in clear Chinese.",
        "The roadmap must follow coursePolicy exactly.",
        "The roadmap should prevent drifting, repetition, and slow progress.",
        "Create 4 to 6 stages. Each stage should have 3 to 5 compact lesson titles.",
        "Each lesson title must teach one usable judgment pattern, not a vague topic.",
        "Do not provide professional investment advice."
      ].join("\n")
    },
    {
      role: "user",
      content: [
        "Teaching rules:",
        teachingSkill,
        "",
        "Mission:",
        mission,
        "",
        "Notes:",
        notes,
        "",
        "Resources:",
        resources,
        "",
        "Questionnaire answer:",
        JSON.stringify(questionnaireAnswer, null, 2),
        "",
        "Course policy:",
        JSON.stringify(coursePolicy, null, 2),
        "",
        "Return exactly this JSON shape:",
        JSON.stringify({
          topic: "课程主题",
          goal: "课程完成后学习者能做到什么",
          stages: [
            {
              id: "stage-1",
              title: "阶段标题",
              purpose: "这个阶段解决什么问题",
              lessons: [
                {
                  id: "lesson-1",
                  title: "具体课程标题"
                }
              ]
            }
          ],
          rules: [
            "推进规则"
          ]
        }, null, 2)
      ].join("\n")
    }
  ];
}

async function createCoursePlan(root, emit) {
  emit({ type: "status", text: "生成课程整体框架" });
  const response = await callDeepSeek(buildCreateMessages(root), emit);
  const raw = extractJson(response.content);
  const plan = normalizePlan(raw, raw.topic);
  writeCoursePlan(root, plan);
  emit({ type: "file_written", path: "learner-data/course-plan.json" });
  emit({ type: "course_plan_updated", plan });
  return plan;
}

async function ensureCoursePlan(root, emit) {
  const existing = readCoursePlan(root);
  if (existing && Array.isArray(existing.stages) && existing.stages.length) {
    emit({ type: "status", text: "读取已有课程整体框架" });
    return existing;
  }
  return createCoursePlan(root, emit);
}

function findCurrentStageIndex(plan) {
  const explicit = plan.stages.findIndex((stage) => stage.status === "current");
  if (explicit >= 0) return explicit;
  const byId = plan.stages.findIndex((stage) => stage.id === plan.currentStageId);
  return byId >= 0 ? byId : 0;
}

function firstPendingLesson(stage) {
  return stage.lessons.find((lesson) => lesson.status === "next") ||
    stage.lessons.find((lesson) => !["done"].includes(lesson.status));
}

function stageDone(stage) {
  return stage.lessons.every((lesson) => lesson.status === "done");
}

function setStageStatuses(plan) {
  let currentIndex = plan.stages.findIndex((stage) => !stageDone(stage));
  if (currentIndex < 0) currentIndex = plan.stages.length - 1;

  plan.stages.forEach((stage, index) => {
    if (stageDone(stage)) stage.status = "done";
    else if (index === currentIndex) stage.status = "current";
    else stage.status = "upcoming";
  });

  const currentStage = plan.stages[currentIndex];
  plan.currentStageId = currentStage ? currentStage.id : "";
}

function updateCoursePlanAfterLesson(root, lessonFile, lessonTitle) {
  const plan = readCoursePlan(root);
  if (!plan || !Array.isArray(plan.stages)) return null;

  const lessonId = String(lessonFile || "").replace(/\.html$/i, "");
  const currentStage = plan.stages[findCurrentStageIndex(plan)];
  if (!currentStage) return null;

  let lesson = firstPendingLesson(currentStage);
  if (!lesson) {
    lesson = {
      id: `inserted-${Date.now()}`,
      title: String(lessonTitle || lessonId),
      status: "next",
      lessonId: "",
      reason: "生成课程时当前阶段没有待推进课程，自动补入。"
    };
    currentStage.lessons.push(lesson);
  }

  lesson.status = "done";
  lesson.lessonId = lessonId;
  if (!lesson.title && lessonTitle) lesson.title = lessonTitle;

  setStageStatuses(plan);
  const nextStage = plan.stages.find((stage) => stage.status === "current");
  if (nextStage) {
    const nextLesson = firstPendingLesson(nextStage);
    if (nextLesson && nextLesson.status !== "done") nextLesson.status = "next";
  }

  plan.updatedAt = new Date().toISOString();
  writeCoursePlan(root, plan);
  return plan;
}

module.exports = {
  createCoursePlan,
  ensureCoursePlan,
  readCoursePlan,
  updateCoursePlanAfterLesson
};
