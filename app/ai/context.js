const fs = require("fs");
const path = require("path");

function readText(filePath, fallback = "") {
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return fallback;
    throw err;
  }
}

function listFiles(dirPath, ext) {
  try {
    return fs.readdirSync(dirPath)
      .filter((file) => file.toLowerCase().endsWith(ext))
      .sort();
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
}

function readNamedFiles(root, dirName, ext, limit = 6) {
  const dirPath = path.join(root, dirName);
  const files = listFiles(dirPath, ext).slice(-limit);
  return files.map((file) => ({
    file,
    content: readText(path.join(dirPath, file))
  }));
}

function latestAnswers(root) {
  const raw = readText(path.join(root, "learner-data", "answers.jsonl"));
  const byQuestion = new Map();
  const history = [];

  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const item = JSON.parse(line);
      history.push(item);
      byQuestion.set(`${item.lessonId}:${item.questionId}`, item);
    } catch {
      history.push({ parseError: true, raw: line });
    }
  }

  return {
    latest: Array.from(byQuestion.values()),
    history: history.slice(-20)
  };
}

function latestAnswerReviews(root) {
  const raw = readText(path.join(root, "learner-data", "answer-reviews.jsonl"));
  const reviews = [];

  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      reviews.push(JSON.parse(line));
    } catch {
      reviews.push({ parseError: true, raw: line });
    }
  }

  return reviews.slice(-20);
}

function coursePlan(root) {
  const raw = readText(path.join(root, "learner-data", "course-plan.json"));
  if (!raw.trim()) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return { parseError: true, raw };
  }
}

function readJsonFile(root, file) {
  const raw = readText(path.join(root, "learner-data", file));
  if (!raw.trim()) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return { parseError: true, raw };
  }
}

function nextNumber(root, dirName, ext) {
  const files = listFiles(path.join(root, dirName), ext);
  const max = files.reduce((highest, file) => {
    const match = file.match(/^(\d{4})-/);
    return match ? Math.max(highest, Number(match[1])) : highest;
  }, 0);
  return String(max + 1).padStart(4, "0");
}

function loadLearningContext(root) {
  return {
    generatedAt: new Date().toISOString(),
    mission: readText(path.join(root, "MISSION.md")),
    resources: readText(path.join(root, "RESOURCES.md")),
    notes: readText(path.join(root, "NOTES.md")),
    courseFormat: readText(path.join(root, "COURSE-FORMAT.md")),
    learnerDataFormat: readText(path.join(root, "LEARNER-DATA-FORMAT.md")),
    teachingSkill: readText(path.join(root, ".agents", "skills", "teach", "SKILL.md")),
    coursePlan: coursePlan(root),
    coursePolicy: readJsonFile(root, "course-policy.json"),
    questionnaireAnswer: readJsonFile(root, "questionnaire-answer.json"),
    answers: latestAnswers(root),
    answerReviews: latestAnswerReviews(root),
    learningRecords: readNamedFiles(root, "learning-records", ".md", 8),
    recentLessons: readNamedFiles(root, "lessons", ".html", 4),
    recentReferences: readNamedFiles(root, "reference", ".html", 4),
    nextLessonNumber: nextNumber(root, "lessons", ".html"),
    nextReferenceNumber: nextNumber(root, "reference", ".html"),
    nextRecordNumber: nextNumber(root, "learning-records", ".md")
  };
}

module.exports = {
  loadLearningContext
};
