const fs = require("fs");
const path = require("path");

const QUESTIONNAIRE = {
  version: 1,
  title: "学习定位问卷",
  description: "用于把你的学习目的转成后续课程必须遵守的教学策略。",
  questions: [
    {
      id: "purpose",
      type: "textarea",
      label: "如果只能用一句话描述你真正想学会的能力，那是什么？",
      required: true,
      placeholder: "例如：我想能看懂加息、美元流动性和股债变化之间的关系。"
    },
    {
      id: "background",
      type: "single",
      label: "你现在对这个主题的熟悉程度？",
      required: true,
      options: [
        "基本没接触",
        "听过一些词，但说不清机制",
        "能解释部分概念，但不会串起来",
        "已经能看懂普通分析文章"
      ]
    },
    {
      id: "useCases",
      type: "multiple",
      label: "你主要想在哪些场景使用这些知识？",
      required: true,
      options: [
        "看懂新闻和评论",
        "理解市场或业务变化",
        "工作中做判断或沟通",
        "建立系统知识框架",
        "判断一段分析有没有道理"
      ]
    },
    {
      id: "confusions",
      type: "textarea",
      label: "你最困惑或最容易混淆的概念是什么？",
      required: false,
      placeholder: "例如：美元潮汐、M1/M2、债券收益率、流动性。"
    },
    {
      id: "depth",
      type: "single",
      label: "你希望课程讲到什么深度？",
      required: true,
      options: [
        "能听懂别人怎么说",
        "能解释主要机制",
        "能自己做简单判断",
        "能读懂专业文章或报告"
      ]
    },
    {
      id: "teachingPreferences",
      type: "multiple",
      label: "你更容易接受哪种讲法？",
      required: true,
      options: [
        "多打比方",
        "多用真实或现实案例",
        "多画因果链",
        "多做判断题",
        "多做错误诊断",
        "先结论后解释"
      ]
    },
    {
      id: "pace",
      type: "single",
      label: "你希望每课大概多长？",
      required: true,
      options: [
        "5 分钟，越短越好",
        "10 分钟，适中推进",
        "15 分钟，可以讲深一点",
        "不限制，重要的是讲透"
      ]
    },
    {
      id: "avoid",
      type: "multiple",
      label: "哪些内容你暂时不想学？",
      required: false,
      options: [
        "数学公式",
        "交易策略",
        "历史长篇背景",
        "政策条文细节",
        "过多术语",
        "暂时没有"
      ]
    },
    {
      id: "targetOutput",
      type: "single",
      label: "学完之后，你希望自己能产出什么？",
      required: true,
      options: [
        "一张理解框架图",
        "能解释一个真实现象",
        "能判断一篇分析有没有道理",
        "能写一段自己的理解",
        "能指导工作中的沟通和判断"
      ]
    },
    {
      id: "extra",
      type: "textarea",
      label: "还有什么背景、偏好或限制需要系统知道？",
      required: false,
      placeholder: "例如：我有技术背景，但金融基础较弱；我不想看公式。"
    }
  ]
};

function answerPath(root) {
  return path.join(root, "learner-data", "questionnaire-answer.json");
}

function readQuestionnaireAnswer(root) {
  const filePath = answerPath(root);
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function normalizeDynamicQuestions(value) {
  if (!Array.isArray(value)) return [];
  return value.map((question, index) => {
    const type = ["single", "multiple", "textarea"].includes(question.type) ? question.type : "single";
    const id = String(question.id || `followup_${index + 1}`)
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 60) || `followup_${index + 1}`;
    const normalized = {
      id,
      type,
      label: String(question.label || "").trim().slice(0, 240),
      required: question.required !== false,
      dynamic: true
    };

    if (type === "textarea") {
      normalized.placeholder = String(question.placeholder || "").trim().slice(0, 240);
    } else {
      normalized.options = Array.isArray(question.options)
        ? question.options.map(String).filter(Boolean).slice(0, 8)
        : [];
    }
    return normalized;
  }).filter((question) => question.id && question.label);
}

function normalizeAnswerForQuestion(question, value) {
  if (question.type === "multiple") {
    return Array.isArray(value) ? value.map(String).filter(Boolean).slice(0, 12) : [];
  }
  return typeof value === "string" ? value.trim().slice(0, 4000) : "";
}

function hasAnswer(value) {
  return Array.isArray(value) ? value.length > 0 : Boolean(value);
}

function sanitizeAnswers(payload) {
  if (!payload || typeof payload !== "object") throw new Error("Missing questionnaire answers.");
  const answers = payload.answers && typeof payload.answers === "object" ? payload.answers : {};
  const dynamicQuestions = normalizeDynamicQuestions(payload.dynamicQuestions);
  const dynamicPayload = payload.dynamicAnswers && typeof payload.dynamicAnswers === "object" ? payload.dynamicAnswers : {};
  const normalized = {};
  const dynamicAnswers = {};

  for (const question of QUESTIONNAIRE.questions) {
    const value = answers[question.id];
    normalized[question.id] = normalizeAnswerForQuestion(question, value);
    if (question.required && !hasAnswer(normalized[question.id])) {
      throw new Error(`Missing answer: ${question.label}`);
    }
  }

  for (const question of dynamicQuestions) {
    const value = dynamicPayload[question.id] !== undefined ? dynamicPayload[question.id] : answers[question.id];
    dynamicAnswers[question.id] = normalizeAnswerForQuestion(question, value);
    if (question.required && !hasAnswer(dynamicAnswers[question.id])) {
      throw new Error(`Missing answer: ${question.label}`);
    }
  }

  return {
    version: QUESTIONNAIRE.version,
    topic: String(payload.topic || "").trim().slice(0, 300),
    answers: normalized,
    dynamicQuestions,
    dynamicAnswers,
    savedAt: new Date().toISOString()
  };
}

function writeQuestionnaireAnswer(root, payload) {
  const record = sanitizeAnswers(payload);
  fs.mkdirSync(path.dirname(answerPath(root)), { recursive: true });
  fs.writeFileSync(answerPath(root), `${JSON.stringify(record, null, 2)}\n`, "utf8");
  return record;
}

module.exports = {
  QUESTIONNAIRE,
  readQuestionnaireAnswer,
  writeQuestionnaireAnswer
};
