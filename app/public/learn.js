const list = document.querySelector("#lesson-list");
const refresh = document.querySelector("#refresh");
const generate = document.querySelector("#generate");
const clearCourses = document.querySelector("#clear-courses");
const resetProject = document.querySelector("#reset-project");
const eventLog = document.querySelector("#event-log");
const jobStatus = document.querySelector("#job-status");
const starterPanel = document.querySelector("#starter-panel");
const topicInput = document.querySelector("#topic-input");
const showQuestionnaire = document.querySelector("#show-questionnaire");
const questionnaireForm = document.querySelector("#questionnaire-form");
const topicStatus = document.querySelector("#topic-status");
const coursePlanPanel = document.querySelector("#course-plan-panel");
const coursePlanGoal = document.querySelector("#course-plan-goal");
const coursePlanNode = document.querySelector("#course-plan");

const streamState = new Map();
let aiTurn = 0;
let baseQuestionnaire = null;
let questionnaire = null;
let questionnaireStep = 0;
let renderedQuestionnaireTopic = "";

async function loadHome() {
  await Promise.all([loadLessons(), loadCoursePlan(), loadQuestionnaire()]);
}

async function loadQuestionnaire() {
  const response = await fetch("/api/questionnaire");
  const data = await readJsonResponse(response);
  baseQuestionnaire = data.questionnaire;
  questionnaire = data.questionnaire;
  if (data.answer && data.answer.topic && !topicInput.value.trim()) {
    topicInput.value = data.answer.topic;
  }
}

async function loadLessons() {
  list.innerHTML = '<p class="muted">正在读取课程...</p>';
  const response = await fetch("/api/lessons");
  const data = await readJsonResponse(response);

  starterPanel.hidden = data.lessons.length > 0;
  generate.disabled = data.lessons.length === 0;

  if (!data.lessons.length) {
    list.innerHTML = '<p class="muted">还没有课程。先填写学习定位问卷，系统会生成课程策略、整体框架和第一课。</p>';
    return;
  }

  list.innerHTML = data.lessons.map((lesson) => `
    <article class="lesson-row">
      <div>
        <h2>${escapeHtml(lesson.title)}</h2>
        <p>${escapeHtml(lesson.file)}</p>
      </div>
      <a href="/lessons/${encodeURIComponent(lesson.file)}">打开</a>
    </article>
  `).join("");
}

async function loadCoursePlan() {
  const response = await fetch("/api/course-plan");
  const data = await readJsonResponse(response);
  renderCoursePlan(data.plan);
}

function renderCoursePlan(plan) {
  if (!plan || !Array.isArray(plan.stages) || !plan.stages.length) {
    coursePlanPanel.hidden = true;
    coursePlanGoal.textContent = "";
    coursePlanNode.innerHTML = "";
    return;
  }

  coursePlanPanel.hidden = false;
  coursePlanGoal.textContent = plan.goal || plan.topic || "";
  coursePlanNode.innerHTML = plan.stages.map((stage, index) => {
    const lessons = Array.isArray(stage.lessons) ? stage.lessons : [];
    const done = lessons.filter((lesson) => lesson.status === "done").length;
    const total = lessons.length;
    const currentLesson = lessons.find((lesson) => lesson.status === "next" || lesson.status === "current") ||
      lessons.find((lesson) => lesson.status !== "done");
    const status = stage.status || (done === total ? "done" : "upcoming");
    const symbol = status === "done" ? "✓" : status === "current" ? "→" : "○";
    const statusText = status === "done" ? "已完成" : status === "current" ? "进行中" : "未开始";
    const nextLine = currentLesson && status !== "done"
      ? `<p class="plan-next">当前/下一课：${escapeHtml(currentLesson.title)}</p>`
      : "";

    return `
      <article class="plan-stage plan-stage-${escapeHtml(status)}">
        <div class="plan-marker" aria-hidden="true">${symbol}</div>
        <div class="plan-body">
          <div class="plan-title-row">
            <h3>${index + 1}. ${escapeHtml(stage.title)}</h3>
            <span>${escapeHtml(statusText)}</span>
          </div>
          <p class="muted">${done} / ${total} 已完成${stage.purpose ? ` · ${escapeHtml(stage.purpose)}` : ""}</p>
          <div class="stage-progress" aria-label="阶段进度">
            <span style="width: ${total ? Math.round((done / total) * 100) : 0}%"></span>
          </div>
          ${nextLine}
        </div>
      </article>
    `;
  }).join("");
}

async function toggleQuestionnaire() {
  const topic = topicInput.value.trim();
  if (!questionnaireForm.hidden) {
    questionnaireForm.hidden = true;
    showQuestionnaire.textContent = "填写学习定位问卷";
    topicStatus.textContent = "";
    return;
  }

  if (questionnaireForm.innerHTML.trim() && renderedQuestionnaireTopic === topic) {
    questionnaireForm.hidden = false;
    showQuestionnaire.textContent = "收起学习定位问卷";
    topicStatus.textContent = "";
    return;
  }

  await renderQuestionnaire();
}

async function loadFollowupQuestions(topic) {
  const response = await fetch("/api/questionnaire-followups/jobs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ topic })
  });
  const job = await readJsonResponse(response);
  if (!response.ok) throw new Error(job.error || "动态追问任务创建失败");

  return new Promise((resolve, reject) => {
    const events = new EventSource(`/api/generation-events/${encodeURIComponent(job.id)}`);

    events.onmessage = (message) => {
      const event = JSON.parse(message.data);
      appendEvent(event);

      if (event.type === "done") {
        events.close();
        resolve(Array.isArray(event.result?.questions) ? event.result.questions : []);
      }

      if (event.type === "error") {
        events.close();
        reject(new Error(event.text || "动态追问生成失败"));
      }
    };

    events.onerror = () => {
      events.close();
      reject(new Error("动态追问事件连接中断"));
    };
  });
}

async function renderQuestionnaire() {
  const topic = topicInput.value.trim();
  if (!topic) {
    topicStatus.textContent = "请先输入核心学习目的。";
    return;
  }
  if (!baseQuestionnaire) {
    topicStatus.textContent = "问卷还没有加载完成，请稍后再试。";
    return;
  }

  let followupQuestions = [];
  let followupNotice = "";

  showQuestionnaire.disabled = true;
  resetEvents();
  setStatus("生成动态追问中", "running");
  appendEvent({ type: "status", text: "创建动态追问任务" });
  topicStatus.textContent = "正在根据学习目标生成动态追问...";
  try {
    followupQuestions = await loadFollowupQuestions(topic);
    setStatus("动态追问已生成", "done");
  } catch (err) {
    followupNotice = `动态追问未生成，先使用固定问卷继续。原因：${err.message}`;
    appendEvent({ type: "error", text: followupNotice });
    setStatus("动态追问未生成", "failed");
  } finally {
    showQuestionnaire.disabled = false;
  }

  questionnaire = {
    ...baseQuestionnaire,
    questions: [
      ...(baseQuestionnaire.questions || []),
      ...followupQuestions.map((question) => ({ ...question, dynamic: true }))
    ]
  };
  renderedQuestionnaireTopic = topic;
  topicStatus.textContent = "";
  questionnaireForm.hidden = false;
  showQuestionnaire.textContent = "收起学习定位问卷";
  questionnaireStep = 0;
  questionnaireForm.innerHTML = `
    <div class="questionnaire-head">
      <div>
        <h3>${escapeHtml(questionnaire.title)}</h3>
        <p class="muted">${escapeHtml(questionnaire.description || "")}</p>
        ${followupQuestions.length ? `<p class="muted">已根据当前学习目标补充 ${followupQuestions.length} 道动态追问题。</p>` : ""}
        ${followupNotice ? `<p class="muted">${escapeHtml(followupNotice)}</p>` : ""}
      </div>
      <span class="questionnaire-count" data-questionnaire-count></span>
    </div>
    <div class="questionnaire-progress" aria-hidden="true"><span data-questionnaire-progress></span></div>
    ${questionnaire.questions.map((question, index) => renderQuestion(question, index)).join("")}
    <div class="form-actions questionnaire-actions">
      <button type="button" class="subtle" data-questionnaire-prev>上一题</button>
      <button type="button" data-questionnaire-next>下一题</button>
      <button type="submit" data-questionnaire-submit>提交问卷并生成课程</button>
      <p class="muted" data-questionnaire-status aria-live="polite"></p>
    </div>
  `;
  updateQuestionnaireStep();
}

function renderQuestion(question, index) {
  if (question.type === "textarea") {
    return `
      <fieldset class="question-block" data-question-id="${escapeHtml(question.id)}" data-question-type="${escapeHtml(question.type)}" data-question-step="${index}">
        <legend>${escapeHtml(question.label)}${question.required ? " *" : ""}</legend>
        <textarea rows="3" placeholder="${escapeHtml(question.placeholder || "")}"></textarea>
      </fieldset>
    `;
  }

  const inputType = question.type === "multiple" ? "checkbox" : "radio";
  return `
    <fieldset class="question-block" data-question-id="${escapeHtml(question.id)}" data-question-type="${escapeHtml(question.type)}" data-question-step="${index}">
      <legend>${escapeHtml(question.label)}${question.required ? " *" : ""}</legend>
      <div class="question-options">
        ${(question.options || []).map((option, index) => `
          <label>
            <input type="${inputType}" name="${escapeHtml(question.id)}" value="${escapeHtml(option)}">
            <span>${escapeHtml(option)}</span>
          </label>
        `).join("")}
      </div>
    </fieldset>
  `;
}

function updateQuestionnaireStep() {
  if (!questionnaire || !questionnaire.questions.length) return;

  const total = questionnaire.questions.length;
  questionnaireStep = Math.max(0, Math.min(questionnaireStep, total - 1));

  questionnaireForm.querySelectorAll("[data-question-step]").forEach((block) => {
    block.hidden = Number(block.dataset.questionStep) !== questionnaireStep;
  });

  const count = questionnaireForm.querySelector("[data-questionnaire-count]");
  const progress = questionnaireForm.querySelector("[data-questionnaire-progress]");
  const prev = questionnaireForm.querySelector("[data-questionnaire-prev]");
  const next = questionnaireForm.querySelector("[data-questionnaire-next]");
  const submit = questionnaireForm.querySelector("[data-questionnaire-submit]");

  if (count) count.textContent = `${questionnaireStep + 1} / ${total}`;
  if (progress) progress.style.width = `${Math.round(((questionnaireStep + 1) / total) * 100)}%`;
  if (prev) prev.disabled = questionnaireStep === 0;
  if (next) next.hidden = questionnaireStep === total - 1;
  if (submit) submit.hidden = questionnaireStep !== total - 1;
}

function getQuestionAnswer(question) {
  const block = questionnaireForm.querySelector(`[data-question-id="${CSS.escape(question.id)}"]`);
  if (!block) return question.type === "multiple" ? [] : "";

  if (question.type === "textarea") return block.querySelector("textarea").value.trim();
  if (question.type === "multiple") return Array.from(block.querySelectorAll("input:checked")).map((input) => input.value);

  const selected = block.querySelector("input:checked");
  return selected ? selected.value : "";
}

function validateQuestion(question) {
  const status = questionnaireForm.querySelector("[data-questionnaire-status]");
  if (!question || !question.required) {
    if (status) status.textContent = "";
    return true;
  }

  const answer = getQuestionAnswer(question);
  const answered = Array.isArray(answer) ? answer.length > 0 : Boolean(answer);
  if (!answered) {
    if (status) status.textContent = "这道题是必填项，填完后再继续。";
    return false;
  }

  if (status) status.textContent = "";
  return true;
}

function validateAllRequiredQuestions() {
  for (let index = 0; index < questionnaire.questions.length; index += 1) {
    const question = questionnaire.questions[index];
    if (!validateQuestion(question)) {
      questionnaireStep = index;
      updateQuestionnaireStep();
      return false;
    }
  }
  return true;
}

function handleQuestionnaireNav(event) {
  const prev = event.target.closest("[data-questionnaire-prev]");
  const next = event.target.closest("[data-questionnaire-next]");
  if (!prev && !next) return;

  if (prev) {
    questionnaireStep -= 1;
    updateQuestionnaireStep();
    return;
  }

  const currentQuestion = questionnaire.questions[questionnaireStep];
  if (!validateQuestion(currentQuestion)) return;
  questionnaireStep += 1;
  updateQuestionnaireStep();
}

function collectQuestionnaireAnswers() {
  const answers = {};
  for (const question of questionnaire.questions.filter((item) => !item.dynamic)) {
    answers[question.id] = getQuestionAnswer(question);
  }
  return answers;
}

function collectDynamicQuestionnaireAnswers() {
  const dynamicAnswers = {};
  const dynamicQuestions = questionnaire.questions.filter((item) => item.dynamic);
  for (const question of dynamicQuestions) {
    dynamicAnswers[question.id] = getQuestionAnswer(question);
  }
  return { dynamicQuestions, dynamicAnswers };
}

async function saveQuestionnaireAndGenerate(event) {
  event.preventDefault();
  const status = questionnaireForm.querySelector("[data-questionnaire-status]");
  const submit = questionnaireForm.querySelector('button[type="submit"]');
  const topic = topicInput.value.trim();

  if (!validateAllRequiredQuestions()) return;

  submit.disabled = true;
  status.textContent = "正在保存问卷...";

  try {
    const topicResponse = await fetch("/api/learning-topic", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic })
    });
    const topicResult = await readJsonResponse(topicResponse);
    if (!topicResponse.ok || !topicResult.ok) throw new Error(topicResult.error || "学习主题保存失败");

    const answerResponse = await fetch("/api/questionnaire-answers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        topic,
        answers: collectQuestionnaireAnswers(),
        ...collectDynamicQuestionnaireAnswers()
      })
    });
    const answerResult = await readJsonResponse(answerResponse);
    if (!answerResponse.ok || !answerResult.ok) throw new Error(answerResult.error || "问卷保存失败");

    status.textContent = "问卷已保存，正在生成课程策略、课程框架和第一课。";
    await generateNextLesson({ allowEmptyCourse: true });
  } catch (err) {
    status.textContent = err.message;
  } finally {
    submit.disabled = false;
  }
}

function setStatus(text, state = "idle") {
  jobStatus.textContent = text;
  jobStatus.dataset.state = state;
}

function resetEvents() {
  streamState.clear();
  aiTurn = 0;
  eventLog.innerHTML = "";
}

function scrollEvents() {
  eventLog.scrollTop = eventLog.scrollHeight;
}

function removePlaceholder() {
  if (eventLog.querySelector(".muted")) eventLog.innerHTML = "";
}

function appendEvent(event) {
  removePlaceholder();

  if (event.type === "content_delta" || event.type === "reasoning_delta") {
    appendStreamDelta(event.type, event.text || "");
    return;
  }

  if (event.type === "ai_request") {
    aiTurn += 1;
    streamState.clear();
    appendPayloadEvent(`AI 输入 ${aiTurn}`, formatAiRequest(event), "ai-request", true);
    return;
  }

  if (event.type === "ai_response") {
    appendPayloadEvent(`AI 完整输出 ${aiTurn || ""}`.trim(), formatAiResponse(event), "ai-response", false);
    return;
  }

  if (event.type === "course_plan_updated") {
    renderCoursePlan(event.plan);
    appendTextEvent("课程框架", "已更新阶段进度", "course-plan");
    return;
  }

  if (event.type === "course_policy_updated") {
    appendTextEvent("课程策略", "已根据问卷生成课程执行策略", "course-policy");
    return;
  }

  if (event.type === "questionnaire_followups_ready") {
    const count = Array.isArray(event.questions) ? event.questions.length : 0;
    appendTextEvent("动态追问", `已生成 ${count} 道追问题`, "questionnaire-followups");
    return;
  }

  const label = {
    status: "步骤",
    visible_thinking: "教学判断",
    file_written: "写入文件",
    done: "完成",
    error: "错误"
  }[event.type] || "事件";

  const text = event.text || event.path || (event.result ? "生成完成" : "");
  appendTextEvent(label, text, event.type || "status");
}

function appendTextEvent(label, text, type) {
  const item = document.createElement("article");
  item.className = `event event-${type}`;
  item.innerHTML = `
    <strong>${escapeHtml(label)}</strong>
    <p>${escapeHtml(text)}</p>
  `;
  eventLog.appendChild(item);
  scrollEvents();
}

function appendPayloadEvent(label, text, type, open) {
  const item = document.createElement("article");
  item.className = `event event-payload event-${type}`;
  item.innerHTML = `
    <details ${open ? "open" : ""}>
      <summary>${escapeHtml(label)}</summary>
      <pre></pre>
    </details>
  `;
  item.querySelector("pre").textContent = text;
  eventLog.appendChild(item);
  scrollEvents();
}

function appendStreamDelta(type, text) {
  const turn = aiTurn || 1;
  const id = `${turn}:${type === "reasoning_delta" ? "reasoning" : "content"}`;
  const title = type === "reasoning_delta" ? `AI 流式思考 ${turn}` : `AI 流式输出 ${turn}`;
  let state = streamState.get(id);

  if (!state) {
    const item = document.createElement("article");
    item.className = `event event-stream event-${type}`;
    item.innerHTML = `
      <strong>${title}</strong>
      <pre></pre>
    `;
    eventLog.appendChild(item);
    state = { text: "", node: item.querySelector("pre") };
    streamState.set(id, state);
  }

  state.text += text;
  state.node.textContent = state.text;
  scrollEvents();
}

function formatAiRequest(event) {
  return JSON.stringify({
    model: event.model,
    messages: event.messages
  }, null, 2);
}

function formatAiResponse(event) {
  return JSON.stringify({
    model: event.model,
    reasoning: event.reasoning || "",
    content: event.content || ""
  }, null, 2);
}

async function generateNextLesson(options = {}) {
  if (!options.allowEmptyCourse && generate.disabled) return;

  generate.disabled = true;
  showQuestionnaire.disabled = true;
  resetEvents();
  setStatus("启动中", "running");
  appendEvent({ type: "status", text: "创建生成任务" });

  try {
    const response = await fetch("/api/generate-next", { method: "POST" });
    const job = await readJsonResponse(response);
    if (!response.ok) throw new Error(job.error || "生成任务创建失败");

    setStatus("生成中", "running");
    const events = new EventSource(`/api/generation-events/${encodeURIComponent(job.id)}`);

    events.onmessage = async (message) => {
      const event = JSON.parse(message.data);
      appendEvent(event);

      if (event.type === "done") {
        setStatus("完成", "done");
        events.close();
        generate.disabled = false;
        showQuestionnaire.disabled = false;
        topicStatus.textContent = "";
        questionnaireForm.hidden = true;
        showQuestionnaire.textContent = "填写学习定位问卷";
        await loadHome();
      }

      if (event.type === "error") {
        setStatus("失败", "failed");
        events.close();
        generate.disabled = false;
        showQuestionnaire.disabled = false;
      }
    };

    events.onerror = () => {
      appendEvent({ type: "error", text: "生成事件连接中断，请查看后端日志或任务状态。" });
      setStatus("连接中断", "failed");
      events.close();
      generate.disabled = false;
      showQuestionnaire.disabled = false;
    };
  } catch (err) {
    appendEvent({ type: "error", text: err.message });
    setStatus("失败", "failed");
    generate.disabled = false;
    showQuestionnaire.disabled = false;
  }
}

async function clearAllCourses() {
  const ok = window.confirm("确定清空所有课程、参考页、学习记录、课程策略、课程框架、问卷答案和已保存答案吗？DeepSeek 配置会保留。");
  if (!ok) return;

  clearCourses.disabled = true;
  try {
    const response = await fetch("/api/clear-courses", { method: "POST" });
    const result = await readJsonResponse(response);
    if (!response.ok || !result.ok) throw new Error(result.error || "清空课程失败");
    resetEvents();
    setStatus("空闲", "idle");
    topicStatus.textContent = "";
    questionnaireForm.hidden = true;
    questionnaireForm.innerHTML = "";
    showQuestionnaire.textContent = "填写学习定位问卷";
    topicInput.value = "";
    await loadHome();
  } catch (err) {
    appendEvent({ type: "error", text: err.message });
  } finally {
    clearCourses.disabled = false;
  }
}

async function resetAllProject() {
  const ok = window.confirm("确定重置整个学习项目吗？这会删除课程、参考页、学习记录、课程策略、课程框架、问卷答案、已保存答案，以及 MISSION.md、NOTES.md、RESOURCES.md。DeepSeek 配置会保留。");
  if (!ok) return;

  resetProject.disabled = true;
  try {
    const response = await fetch("/api/reset-project", { method: "POST" });
    const result = await readJsonResponse(response);
    if (!response.ok || !result.ok) throw new Error(result.error || "重置项目失败");
    resetEvents();
    setStatus("空闲", "idle");
    topicInput.value = "";
    topicStatus.textContent = "";
    questionnaireForm.hidden = true;
    questionnaireForm.innerHTML = "";
    showQuestionnaire.textContent = "填写学习定位问卷";
    await loadHome();
  } catch (err) {
    appendEvent({ type: "error", text: err.message });
  } finally {
    resetProject.disabled = false;
  }
}

async function readJsonResponse(response) {
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new Error(text || `HTTP ${response.status}`);
  }
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

refresh.addEventListener("click", loadHome);
generate.addEventListener("click", () => generateNextLesson());
clearCourses.addEventListener("click", clearAllCourses);
resetProject.addEventListener("click", resetAllProject);
showQuestionnaire.addEventListener("click", toggleQuestionnaire);
questionnaireForm.addEventListener("click", handleQuestionnaireNav);
questionnaireForm.addEventListener("submit", saveQuestionnaireAndGenerate);
loadHome().catch((err) => {
  list.innerHTML = `<p class="error">${escapeHtml(err.message)}</p>`;
});
