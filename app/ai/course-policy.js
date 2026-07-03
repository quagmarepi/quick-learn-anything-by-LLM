const fs = require("fs");
const path = require("path");
const { callDeepSeek } = require("./deepseek");
const { extractJson } = require("./json-utils");
const { readQuestionnaireAnswer } = require("./questionnaire");

function policyPath(root) {
  return path.join(root, "learner-data", "course-policy.json");
}

function readText(filePath, fallback = "") {
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return fallback;
    throw err;
  }
}

function readCoursePolicy(root) {
  const filePath = policyPath(root);
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function writeCoursePolicy(root, policy) {
  const filePath = policyPath(root);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(policy, null, 2)}\n`, "utf8");
}

function normalizeStringList(value, fallback = []) {
  if (!Array.isArray(value)) return fallback;
  return value.map(String).filter(Boolean).slice(0, 12);
}

function dynamicAnswerSummary(questionnaireAnswer) {
  if (!questionnaireAnswer) return [];
  const questions = Array.isArray(questionnaireAnswer.dynamicQuestions) ? questionnaireAnswer.dynamicQuestions : [];
  const answers = questionnaireAnswer.dynamicAnswers && typeof questionnaireAnswer.dynamicAnswers === "object"
    ? questionnaireAnswer.dynamicAnswers
    : {};

  return questions.map((question) => {
    const answer = answers[question.id];
    return {
      question: String(question.label || question.id || ""),
      answer: Array.isArray(answer) ? answer.join("; ") : String(answer || "")
    };
  }).filter((item) => item.question && item.answer).slice(0, 8);
}

function normalizePolicy(raw, questionnaireAnswer) {
  const answers = questionnaireAnswer ? questionnaireAnswer.answers || {} : {};
  return {
    version: 1,
    source: questionnaireAnswer ? "questionnaire" : "default",
    courseGoal: String(raw.courseGoal || answers.purpose || questionnaireAnswer?.topic || "建立可应用的理解框架"),
    targetMinutes: Number(raw.targetMinutes || 10),
    depth: String(raw.depth || answers.depth || "能解释主要机制"),
    tone: String(raw.tone || "plain-language"),
    teachingMethods: normalizeStringList(raw.teachingMethods, ["analogy", "causal-chain", "scenario-practice"]),
    exampleDomains: normalizeStringList(raw.exampleDomains, Array.isArray(answers.useCases) ? answers.useCases : []),
    knownConfusions: normalizeStringList(raw.knownConfusions, String(answers.confusions || "").split(/[，,、\n]/).map((item) => item.trim()).filter(Boolean)),
    avoid: normalizeStringList(raw.avoid, Array.isArray(answers.avoid) ? answers.avoid : []),
    targetOutput: String(raw.targetOutput || answers.targetOutput || ""),
    topicSpecificAnswers: Array.isArray(raw.topicSpecificAnswers)
      ? raw.topicSpecificAnswers
      : dynamicAnswerSummary(questionnaireAnswer),
    requiredPerLesson: normalizeStringList(raw.requiredPerLesson, [
      "5 个即时反馈题",
      "1 个迁移型保存简答题",
      "至少 1 个类比或具体例子",
      "至少 1 条因果链",
      "题目必须检验迁移应用而不是复述"
    ]),
    pacingRule: String(raw.pacingRule || answers.pace || "每课只推进一个核心判断框架"),
    updatedAt: new Date().toISOString()
  };
}

function buildMessages(root, questionnaireAnswer) {
  const mission = readText(path.join(root, "MISSION.md"));
  const resources = readText(path.join(root, "RESOURCES.md"));

  return [
    {
      role: "system",
      content: [
        "You convert a learner questionnaire into a strict course policy for a local adaptive learning app.",
        "Return only valid JSON. Do not wrap it in Markdown.",
        "All user-facing fields must be clear Chinese.",
        "The policy must be executable: every field should constrain future lessons.",
        "Translate preferences like pace, teaching style, avoided content, and target output into concrete generation rules.",
        "Do not include hidden reasoning."
      ].join("\n")
    },
    {
      role: "user",
      content: [
        "Mission:",
        mission,
        "",
        "Resources:",
        resources,
        "",
        "Questionnaire answer JSON:",
        JSON.stringify(questionnaireAnswer, null, 2),
        "",
        "Return exactly this JSON shape:",
        JSON.stringify({
          courseGoal: "学习者最终要具备的能力",
          targetMinutes: 10,
          depth: "practical-judgment",
          tone: "plain-language",
          teachingMethods: ["analogy", "causal-chain", "scenario-practice"],
          exampleDomains: ["财经新闻", "股债汇率"],
          knownConfusions: ["容易混淆的概念"],
          avoid: ["math-heavy", "trading-advice"],
          targetOutput: "学完后能产出的东西",
          topicSpecificAnswers: [
            {
              question: "topic-specific follow-up question",
              answer: "learner answer that must influence scope and examples"
            }
          ],
          pacingRule: "每课节奏规则",
          requiredPerLesson: [
            "5 个即时反馈题",
            "1 个迁移型保存简答题",
            "至少 1 个类比",
            "至少 1 条因果链"
          ]
        }, null, 2)
      ].join("\n")
    }
  ];
}

async function createCoursePolicy(root, emit) {
  const questionnaireAnswer = readQuestionnaireAnswer(root);
  if (!questionnaireAnswer) {
    const fallback = normalizePolicy({}, null);
    writeCoursePolicy(root, fallback);
    emit({ type: "file_written", path: "learner-data/course-policy.json" });
    return fallback;
  }

  emit({ type: "status", text: "根据问卷答案生成课程执行策略" });
  const response = await callDeepSeek(buildMessages(root, questionnaireAnswer), emit);
  const raw = extractJson(response.content);
  const policy = normalizePolicy(raw, questionnaireAnswer);
  writeCoursePolicy(root, policy);
  emit({ type: "file_written", path: "learner-data/course-policy.json" });
  emit({ type: "course_policy_updated", policy });
  return policy;
}

async function ensureCoursePolicy(root, emit) {
  const existing = readCoursePolicy(root);
  if (existing) {
    emit({ type: "status", text: "读取已有课程执行策略" });
    return existing;
  }
  return createCoursePolicy(root, emit);
}

module.exports = {
  createCoursePolicy,
  ensureCoursePolicy,
  readCoursePolicy
};
