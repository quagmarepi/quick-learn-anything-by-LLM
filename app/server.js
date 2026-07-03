const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { URL } = require("url");
const { generateNextLesson } = require("./ai/generator");
const { listLessonVariants, simplifyLesson } = require("./ai/lesson-simplifier");
const { readCoursePlan } = require("./ai/course-planner");
const { readCoursePolicy } = require("./ai/course-policy");
const { QUESTIONNAIRE, readQuestionnaireAnswer, writeQuestionnaireAnswer } = require("./ai/questionnaire");
const { generateQuestionnaireFollowups } = require("./ai/questionnaire-followups");
const { answerHighlightQuestion, listLessonAnnotations } = require("./ai/highlight-question");

const ROOT = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(__dirname, "public");
const LESSONS_DIR = path.join(ROOT, "lessons");
const ASSETS_DIR = path.join(ROOT, "assets");
const REFERENCE_DIR = path.join(ROOT, "reference");
const RECORDS_DIR = path.join(ROOT, "learning-records");
const VARIANTS_DIR = path.join(ROOT, "lesson-variants");
const DATA_DIR = path.join(ROOT, "learner-data");
const ANSWERS_FILE = path.join(DATA_DIR, "answers.jsonl");
const ANNOTATIONS_FILE = path.join(DATA_DIR, "lesson-annotations.jsonl");
const CONFIG_DIR = path.join(ROOT, "config");
const DEEPSEEK_CONFIG_FILE = path.join(CONFIG_DIR, "deepseek.json");
const PORT = Number(process.env.PORT || 1234);
const jobs = new Map();

const MIME = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml; charset=utf-8",
  ".webp": "image/webp"
};

function ensureWorkspace() {
  fs.mkdirSync(LESSONS_DIR, { recursive: true });
  fs.mkdirSync(ASSETS_DIR, { recursive: true });
  fs.mkdirSync(REFERENCE_DIR, { recursive: true });
  fs.mkdirSync(RECORDS_DIR, { recursive: true });
  fs.mkdirSync(VARIANTS_DIR, { recursive: true });
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  if (!fs.existsSync(ANSWERS_FILE)) fs.writeFileSync(ANSWERS_FILE, "", "utf8");
  if (!fs.existsSync(ANNOTATIONS_FILE)) fs.writeFileSync(ANNOTATIONS_FILE, "", "utf8");
}

function send(res, status, body, contentType = "text/plain; charset=utf-8") {
  res.writeHead(status, {
    "Content-Type": contentType,
    "Cache-Control": "no-store"
  });
  res.end(body);
}

function sendJson(res, status, payload) {
  send(res, status, JSON.stringify(payload), "application/json; charset=utf-8");
}

function defaultDeepSeekConfig() {
  return {
    apiKey: "",
    baseUrl: "https://api.deepseek.com",
    model: "deepseek-v4-pro",
    thinking: { type: "enabled" },
    reasoningEffort: "high"
  };
}

function readDeepSeekConfig() {
  try {
    return { ...defaultDeepSeekConfig(), ...JSON.parse(fs.readFileSync(DEEPSEEK_CONFIG_FILE, "utf8")) };
  } catch (err) {
    if (err.code === "ENOENT") return defaultDeepSeekConfig();
    throw err;
  }
}

function maskApiKey(apiKey) {
  const value = String(apiKey || "").trim();
  if (!value || value === "replace-with-your-deepseek-api-key") return "";
  if (value.length <= 10) return `${value.slice(0, 3)}...`;
  return `${value.slice(0, 6)}...${value.slice(-4)}`;
}

function publicDeepSeekConfig() {
  const config = readDeepSeekConfig();
  return {
    configured: Boolean(maskApiKey(config.apiKey)),
    apiKeyMasked: maskApiKey(config.apiKey),
    baseUrl: config.baseUrl,
    model: config.model,
    thinking: config.thinking,
    reasoningEffort: config.reasoningEffort
  };
}

function sanitizeDeepSeekConfigPayload(payload) {
  const current = readDeepSeekConfig();
  const next = { ...current };
  const apiKey = String(payload.apiKey || "").trim();
  if (apiKey) {
    if (apiKey.length < 12) throw new Error("API Key is too short.");
    next.apiKey = apiKey;
  } else if (!maskApiKey(current.apiKey)) {
    throw new Error("Missing apiKey.");
  }

  if (typeof payload.baseUrl === "string" && payload.baseUrl.trim()) {
    next.baseUrl = payload.baseUrl.trim().replace(/\/+$/, "");
  }
  if (typeof payload.model === "string" && payload.model.trim()) {
    next.model = payload.model.trim();
  }
  return next;
}

function writeDeepSeekConfig(config) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.writeFileSync(DEEPSEEK_CONFIG_FILE, `${JSON.stringify(config, null, 2)}\n`, "utf8");
}

function createJob() {
  const id = crypto.randomUUID();
  const job = {
    id,
    status: "queued",
    events: [],
    clients: new Set(),
    result: null,
    error: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  jobs.set(id, job);
  return job;
}

function emitJob(job, event) {
  const payload = {
    at: new Date().toISOString(),
    ...event
  };
  job.events.push(payload);
  job.updatedAt = payload.at;

  for (const client of job.clients) {
    client.write(`data: ${JSON.stringify(payload)}\n\n`);
  }
}

function publicJob(job) {
  return {
    id: job.id,
    status: job.status,
    result: job.result,
    error: job.error,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt
  };
}

function startGenerationJob(job) {
  setImmediate(async () => {
    job.status = "running";
    emitJob(job, { type: "status", text: "开始生成下一课" });
    try {
      job.result = await generateNextLesson(ROOT, (event) => emitJob(job, event));
      job.status = "done";
      emitJob(job, { type: "done", result: job.result });
    } catch (err) {
      job.status = "failed";
      job.error = err.message;
      emitJob(job, { type: "error", text: err.message });
    }
  });
}

function startSimplifyJob(job, lessonId) {
  setImmediate(async () => {
    job.status = "running";
    emitJob(job, { type: "status", text: "开始细化当前课程" });
    try {
      const variant = await simplifyLesson(ROOT, lessonId, (event) => emitJob(job, event));
      job.result = { variant };
      job.status = "done";
      emitJob(job, { type: "done", result: job.result });
    } catch (err) {
      job.status = "failed";
      job.error = err.message;
      emitJob(job, { type: "error", text: err.message });
    }
  });
}

function startQuestionnaireFollowupJob(job, topic) {
  setImmediate(async () => {
    job.status = "running";
    emitJob(job, { type: "status", text: "开始生成动态追问" });
    try {
      const questions = await generateQuestionnaireFollowups(topic, (event) => emitJob(job, event));
      job.result = { questions };
      job.status = "done";
      emitJob(job, { type: "done", result: job.result });
    } catch (err) {
      job.status = "failed";
      job.error = err.message;
      emitJob(job, { type: "error", text: err.message });
    }
  });
}

function startHighlightQuestionJob(job, payload) {
  setImmediate(async () => {
    job.status = "running";
    emitJob(job, { type: "status", text: "开始处理划线提问" });
    try {
      const annotation = await answerHighlightQuestion(ROOT, payload, (event) => emitJob(job, event));
      job.result = { annotation };
      job.status = "done";
      emitJob(job, { type: "done", result: job.result });
    } catch (err) {
      job.status = "failed";
      job.error = err.message;
      emitJob(job, { type: "error", text: err.message });
    }
  });
}

function streamJob(req, res, job) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-store",
    "Connection": "keep-alive"
  });

  for (const event of job.events) {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  }

  job.clients.add(res);
  req.on("close", () => {
    job.clients.delete(res);
  });
}

function safeJoin(baseDir, requestPath) {
  const decoded = decodeURIComponent(requestPath);
  const fullPath = path.resolve(baseDir, decoded.replace(/^\/+/, ""));
  if (!fullPath.startsWith(baseDir)) return null;
  return fullPath;
}

function serveFile(res, filePath) {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      send(res, err.code === "ENOENT" ? 404 : 500, err.code === "ENOENT" ? "Not found" : "Server error");
      return;
    }
    send(res, 200, data, MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream");
  });
}

function listLessons() {
  if (!fs.existsSync(LESSONS_DIR)) return [];
  return fs.readdirSync(LESSONS_DIR)
    .filter((file) => file.toLowerCase().endsWith(".html"))
    .sort()
    .map((file) => {
      const fullPath = path.join(LESSONS_DIR, file);
      const html = fs.readFileSync(fullPath, "utf8");
      const titleMatch = html.match(/<title>(.*?)<\/title>/i) || html.match(/<h1[^>]*>(.*?)<\/h1>/i);
      const title = titleMatch ? titleMatch[1].replace(/<[^>]+>/g, "").trim() : file.replace(/\.html$/i, "");
      return {
        id: file.replace(/\.html$/i, ""),
        file,
        title,
        updatedAt: fs.statSync(fullPath).mtime.toISOString()
      };
    });
}

function removeMatchingFiles(dirPath, ext) {
  fs.mkdirSync(dirPath, { recursive: true });
  let removed = 0;
  for (const file of fs.readdirSync(dirPath)) {
    if (!file.toLowerCase().endsWith(ext)) continue;
    fs.unlinkSync(path.join(dirPath, file));
    removed += 1;
  }
  return removed;
}

function clearCourseData() {
  const removed = {
    lessons: removeMatchingFiles(LESSONS_DIR, ".html"),
    reference: removeMatchingFiles(REFERENCE_DIR, ".html"),
    learningRecords: removeMatchingFiles(RECORDS_DIR, ".md")
  };
  fs.rmSync(VARIANTS_DIR, { recursive: true, force: true });
  fs.mkdirSync(VARIANTS_DIR, { recursive: true });
  removed.lessonVariants = 1;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(ANSWERS_FILE, "", "utf8");
  fs.writeFileSync(path.join(DATA_DIR, "answer-reviews.jsonl"), "", "utf8");
  fs.writeFileSync(ANNOTATIONS_FILE, "", "utf8");
  for (const [key, file] of [
    ["coursePlan", "course-plan.json"],
    ["coursePolicy", "course-policy.json"],
    ["questionnaireAnswer", "questionnaire-answer.json"]
  ]) {
    const fullPath = path.join(DATA_DIR, file);
    if (fs.existsSync(fullPath)) {
      fs.unlinkSync(fullPath);
      removed[key] = 1;
    } else {
      removed[key] = 0;
    }
  }
  return removed;
}

function resetLearningProject() {
  const removed = clearCourseData();
  for (const file of ["MISSION.md", "NOTES.md", "RESOURCES.md"]) {
    const fullPath = path.join(ROOT, file);
    if (fs.existsSync(fullPath)) {
      fs.unlinkSync(fullPath);
      removed[file] = 1;
    } else {
      removed[file] = 0;
    }
  }
  return removed;
}

function sanitizeTopic(value) {
  if (typeof value !== "string") throw new Error("Missing topic");
  const topic = value.trim().replace(/\s+/g, " ");
  if (topic.length < 2) throw new Error("Topic is too short");
  if (topic.length > 300) throw new Error("Topic is too long");
  return topic;
}

function writeInitialTopic(topic) {
  const now = new Date().toISOString();
  for (const file of ["course-plan.json", "course-policy.json", "questionnaire-answer.json"]) {
    const fullPath = path.join(DATA_DIR, file);
    if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  }

  fs.writeFileSync(path.join(ROOT, "MISSION.md"), `# Mission: ${topic}

## Why
The learner wants to build practical understanding of ${topic}. Lessons should turn the topic into usable judgment patterns, not a pile of isolated terms.

## Success looks like
- Explain the core ideas in plain language.
- Apply the ideas to realistic scenarios.
- Answer short reflection questions that reveal understanding.
- Continue learning through small lessons generated from saved answers.

## Constraints
- Lessons should be short, visual, and scenario-based.
- Each lesson should teach one usable judgment pattern.
- Avoid pretending to know the learner's background before they answer questions.

## Out of scope
- Personalized professional advice unless the learner explicitly asks and the system has reliable sources.
`, "utf8");

  fs.writeFileSync(path.join(ROOT, "NOTES.md"), `# Notes

- Initial topic entered from the local learning app: ${topic}
- Created at: ${now}
`, "utf8");

  fs.writeFileSync(path.join(ROOT, "RESOURCES.md"), `# ${topic} Resources

## Knowledge

- Add high-trust sources before making strong claims. Prefer official documentation, textbooks, primary sources, peer-reviewed material, or recognized institutional sources.

## Wisdom (Communities)

- Add communities only when they are relevant and high-signal.

## Gaps

- The first generated lesson should identify what sources are needed next.
`, "utf8");
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1024 * 1024) {
        reject(new Error("Request body too large"));
        req.destroy();
      }
    });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

function sanitizeAnswerPayload(payload) {
  const required = ["lessonId", "questionId", "prompt", "answer"];
  for (const key of required) {
    if (typeof payload[key] !== "string") throw new Error(`Missing ${key}`);
  }
  return {
    lessonId: payload.lessonId.slice(0, 160),
    questionId: payload.questionId.slice(0, 160),
    prompt: payload.prompt.slice(0, 4000),
    answer: payload.answer.slice(0, 20000),
    savedAt: new Date().toISOString(),
    source: "local-learn-app"
  };
}

async function handleApi(req, res, pathname) {
  if (req.method === "GET" && pathname === "/api/lessons") {
    sendJson(res, 200, { lessons: listLessons() });
    return true;
  }

  if (req.method === "GET" && pathname === "/api/course-plan") {
    sendJson(res, 200, { plan: readCoursePlan(ROOT) });
    return true;
  }

  if (req.method === "GET" && pathname === "/api/course-policy") {
    sendJson(res, 200, { policy: readCoursePolicy(ROOT) });
    return true;
  }

  if (req.method === "GET" && pathname === "/api/questionnaire") {
    sendJson(res, 200, { questionnaire: QUESTIONNAIRE, answer: readQuestionnaireAnswer(ROOT) });
    return true;
  }

  if (req.method === "POST" && pathname === "/api/questionnaire-followups") {
    try {
      const raw = await readBody(req);
      const payload = JSON.parse(raw || "{}");
      const topic = sanitizeTopic(payload.topic);
      const questions = await generateQuestionnaireFollowups(topic);
      sendJson(res, 200, { ok: true, questions });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message, questions: [] });
    }
    return true;
  }

  if (req.method === "POST" && pathname === "/api/questionnaire-followups/jobs") {
    try {
      const raw = await readBody(req);
      const payload = JSON.parse(raw || "{}");
      const topic = sanitizeTopic(payload.topic);
      const job = createJob();
      startQuestionnaireFollowupJob(job, topic);
      sendJson(res, 202, publicJob(job));
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return true;
  }

  if (req.method === "POST" && pathname === "/api/questionnaire-answers") {
    try {
      const raw = await readBody(req);
      const answer = writeQuestionnaireAnswer(ROOT, JSON.parse(raw || "{}"));
      sendJson(res, 200, { ok: true, answer });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return true;
  }

  if (req.method === "GET" && pathname === "/api/deepseek-config") {
    try {
      sendJson(res, 200, publicDeepSeekConfig());
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return true;
  }

  if (req.method === "POST" && pathname === "/api/deepseek-config") {
    try {
      const raw = await readBody(req);
      const config = sanitizeDeepSeekConfigPayload(JSON.parse(raw || "{}"));
      writeDeepSeekConfig(config);
      sendJson(res, 200, { ok: true, config: publicDeepSeekConfig() });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return true;
  }

  if (req.method === "POST" && pathname === "/api/clear-courses") {
    try {
      const removed = clearCourseData();
      sendJson(res, 200, { ok: true, removed });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return true;
  }

  if (req.method === "POST" && pathname === "/api/reset-project") {
    try {
      const removed = resetLearningProject();
      sendJson(res, 200, { ok: true, removed });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return true;
  }

  if (req.method === "POST" && pathname === "/api/learning-topic") {
    try {
      const raw = await readBody(req);
      const payload = JSON.parse(raw || "{}");
      const topic = sanitizeTopic(payload.topic);
      writeInitialTopic(topic);
      sendJson(res, 200, { ok: true, topic });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return true;
  }

  if (req.method === "POST" && pathname === "/api/generate-next") {
    const job = createJob();
    startGenerationJob(job);
    sendJson(res, 202, publicJob(job));
    return true;
  }

  if (req.method === "GET" && pathname === "/api/lesson-variants") {
    const url = new URL(req.url, `http://${req.headers.host}`);
    try {
      sendJson(res, 200, { variants: listLessonVariants(ROOT, url.searchParams.get("lessonId")) });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return true;
  }

  if (req.method === "GET" && pathname === "/api/lesson-annotations") {
    const url = new URL(req.url, `http://${req.headers.host}`);
    try {
      sendJson(res, 200, { annotations: listLessonAnnotations(ROOT, url.searchParams.get("lessonId")) });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return true;
  }

  if (req.method === "POST" && pathname === "/api/lesson-annotations/jobs") {
    try {
      const raw = await readBody(req);
      const payload = JSON.parse(raw || "{}");
      const job = createJob();
      startHighlightQuestionJob(job, payload);
      sendJson(res, 202, publicJob(job));
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return true;
  }

  if (req.method === "POST" && pathname === "/api/lesson-variants") {
    try {
      const raw = await readBody(req);
      const payload = JSON.parse(raw || "{}");
      const result = await simplifyLesson(ROOT, payload.lessonId, () => {});
      sendJson(res, 201, { ok: true, variant: result });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return true;
  }

  if (req.method === "POST" && pathname === "/api/lesson-variants/jobs") {
    try {
      const raw = await readBody(req);
      const payload = JSON.parse(raw || "{}");
      const job = createJob();
      startSimplifyJob(job, payload.lessonId);
      sendJson(res, 202, publicJob(job));
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return true;
  }

  if (req.method === "GET" && pathname.startsWith("/api/generation-events/")) {
    const id = pathname.replace(/^\/api\/generation-events\//, "");
    const job = jobs.get(id);
    if (!job) sendJson(res, 404, { ok: false, error: "Generation job not found" });
    else streamJob(req, res, job);
    return true;
  }

  if (req.method === "GET" && pathname.startsWith("/api/generation-jobs/")) {
    const id = pathname.replace(/^\/api\/generation-jobs\//, "");
    const job = jobs.get(id);
    sendJson(res, job ? 200 : 404, job ? publicJob(job) : { ok: false, error: "Generation job not found" });
    return true;
  }

  if (req.method === "POST" && pathname === "/api/answers") {
    try {
      const raw = await readBody(req);
      const payload = sanitizeAnswerPayload(JSON.parse(raw || "{}"));
      fs.appendFileSync(ANSWERS_FILE, `${JSON.stringify(payload)}\n`, "utf8");
      sendJson(res, 201, { ok: true, savedAt: payload.savedAt });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
    return true;
  }

  return false;
}

async function handle(req, res) {
  ensureWorkspace();
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = url.pathname;

  if (await handleApi(req, res, pathname)) return;

  if (req.method !== "GET" && req.method !== "HEAD") {
    send(res, 405, "Method not allowed");
    return;
  }

  if (pathname === "/" || pathname === "/learn") {
    serveFile(res, path.join(PUBLIC_DIR, "learn.html"));
    return;
  }

  if (pathname === "/api-config") {
    serveFile(res, path.join(PUBLIC_DIR, "api-config.html"));
    return;
  }

  if (pathname.startsWith("/public/")) {
    const filePath = safeJoin(PUBLIC_DIR, pathname.replace(/^\/public\//, ""));
    if (!filePath) return send(res, 403, "Forbidden");
    serveFile(res, filePath);
    return;
  }

  if (pathname.startsWith("/assets/")) {
    const filePath = safeJoin(ASSETS_DIR, pathname.replace(/^\/assets\//, ""));
    if (!filePath) return send(res, 403, "Forbidden");
    serveFile(res, filePath);
    return;
  }

  if (pathname.startsWith("/lessons/")) {
    const filePath = safeJoin(LESSONS_DIR, pathname.replace(/^\/lessons\//, ""));
    if (!filePath) return send(res, 403, "Forbidden");
    serveFile(res, filePath);
    return;
  }

  if (pathname.startsWith("/reference/")) {
    const filePath = safeJoin(REFERENCE_DIR, pathname.replace(/^\/reference\//, ""));
    if (!filePath) return send(res, 403, "Forbidden");
    serveFile(res, filePath);
    return;
  }

  if (pathname.startsWith("/lesson-variants/")) {
    const filePath = safeJoin(VARIANTS_DIR, pathname.replace(/^\/lesson-variants\//, ""));
    if (!filePath) return send(res, 403, "Forbidden");
    serveFile(res, filePath);
    return;
  }

  send(res, 404, "Not found");
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => sendJson(res, 500, { ok: false, error: err.message }));
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error(`Port ${PORT} is already in use. Run .\\stop-learning-app.ps1 or choose another port.`);
    process.exit(1);
  }
  throw err;
});

server.listen(PORT, "127.0.0.1", () => {
  ensureWorkspace();
  console.log(`Learning app running at http://127.0.0.1:${PORT}/learn`);
});
