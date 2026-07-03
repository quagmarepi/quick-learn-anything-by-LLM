const { callDeepSeek } = require("./deepseek");
const { extractJson } = require("./json-utils");

const ALLOWED_TYPES = new Set(["single", "multiple", "textarea"]);

function normalizeFollowupQuestion(question, index) {
  const type = ALLOWED_TYPES.has(question.type) ? question.type : "single";
  const id = String(question.id || `followup_${index + 1}`)
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .slice(0, 60) || `followup_${index + 1}`;
  const label = String(question.label || "").trim().slice(0, 240);
  if (!label) return null;

  const normalized = {
    id: id.startsWith("followup_") ? id : `followup_${id}`,
    type,
    label,
    required: question.required !== false,
    dynamic: true
  };

  if (type === "textarea") {
    normalized.placeholder = String(question.placeholder || "").trim().slice(0, 240);
    return normalized;
  }

  const options = Array.isArray(question.options)
    ? question.options.map((option) => String(option || "").trim()).filter(Boolean).slice(0, 6)
    : [];

  if (options.length < 2) return null;
  normalized.options = options;
  return normalized;
}

function normalizeFollowups(raw) {
  const questions = Array.isArray(raw.questions) ? raw.questions : [];
  return questions
    .map(normalizeFollowupQuestion)
    .filter(Boolean)
    .slice(0, 4);
}

function buildMessages(topic) {
  return [
    {
      role: "system",
      content: [
        "You create adaptive follow-up questionnaire items for a local learning app.",
        "Return only valid JSON. Do not wrap it in Markdown.",
        "The questions must help decide course scope, examples, depth, ordering, and omissions.",
        "Create 2 to 4 questions. Prefer single or multiple choice. Use textarea only when a free-form answer is truly useful.",
        "All labels and options must be concise Chinese.",
        "Do not ask for data already covered by a generic learning questionnaire unless the topic needs a more specific version.",
        "Do not include hidden reasoning."
      ].join("\n")
    },
    {
      role: "user",
      content: [
        `Learner topic: ${topic}`,
        "",
        "Return exactly this JSON shape:",
        JSON.stringify({
          questions: [
            {
              id: "followup_focus",
              type: "single",
              label: "这个主题里你最想优先解决哪类判断？",
              required: true,
              options: ["理解概念", "看懂现实事件", "辅助工作判断", "建立完整框架"]
            }
          ]
        }, null, 2)
      ].join("\n")
    }
  ];
}

async function generateQuestionnaireFollowups(topic, emit = () => {}) {
  const cleanTopic = String(topic || "").trim().replace(/\s+/g, " ").slice(0, 300);
  if (cleanTopic.length < 2) throw new Error("Topic is too short.");

  emit({ type: "status", text: "根据学习目标生成动态追问" });
  const response = await callDeepSeek(buildMessages(cleanTopic), emit);
  const raw = extractJson(response.content);
  const questions = normalizeFollowups(raw);
  emit({ type: "questionnaire_followups_ready", questions });
  return questions;
}

module.exports = {
  generateQuestionnaireFollowups,
  normalizeFollowups
};
