(function () {
  function ready(fn) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", fn);
    } else {
      fn();
    }
  }

  function lessonId() {
    return document.body.dataset.lessonId ||
      document.documentElement.dataset.lessonId ||
      location.pathname.split("/").pop().replace(/\.html$/i, "");
  }

  function ensureMain() {
    const existing = document.querySelector("main");
    if (existing) return existing;

    const main = document.createElement("main");
    main.className = "lesson-shell";
    const children = Array.from(document.body.children).filter((child) => {
      return !["SCRIPT", "STYLE"].includes(child.tagName);
    });

    if (children.length) {
      document.body.insertBefore(main, children[0]);
      children.forEach((child) => main.appendChild(child));
    } else {
      document.body.insertBefore(main, document.body.firstChild);
    }

    return main;
  }

  function promptFor(section) {
    const prompt = section.querySelector("[data-question-prompt]");
    return prompt ? prompt.textContent.trim() : "";
  }

  async function readJson(response) {
    const text = await response.text();
    try {
      return text ? JSON.parse(text) : {};
    } catch {
      throw new Error(text || `HTTP ${response.status}`);
    }
  }

  async function saveAnswer(section) {
    const input = section.querySelector("[data-answer-box]");
    const status = section.querySelector("[data-save-status]");
    const button = section.querySelector("[data-save-answer]");
    const payload = {
      lessonId: lessonId(),
      questionId: section.dataset.questionId || "",
      prompt: promptFor(section),
      answer: input ? input.value.trim() : ""
    };

    if (!payload.questionId || !payload.answer) {
      if (status) status.textContent = "请先填写答案。";
      return;
    }

    if (button) button.disabled = true;
    if (status) status.textContent = "正在保存...";

    try {
      const response = await fetch("/api/answers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || "保存失败");
      if (status) status.textContent = "已保存。回到主页点击继续时，系统会先评价这次答案，再生成下一课。";
    } catch (err) {
      if (status) status.textContent = err.message;
    } finally {
      if (button) button.disabled = false;
    }
  }

  function handleInstantFeedback(button) {
    const section = button.closest(".instant-feedback");
    if (!section) return;

    const result = section.querySelector("[data-feedback-result]");
    const isCorrect = button.dataset.correct === "true";
    const feedback = button.dataset.feedback || (isCorrect ? "判断正确。" : "再想想这个机制。");

    section.querySelectorAll("[data-feedback-choice]").forEach((choice) => {
      choice.dataset.state = "idle";
      choice.setAttribute("aria-pressed", "false");
    });

    button.dataset.state = isCorrect ? "correct" : "wrong";
    button.setAttribute("aria-pressed", "true");

    if (result) {
      result.dataset.state = isCorrect ? "correct" : "wrong";
      result.textContent = feedback;
    }
  }

  function variantNumber(file) {
    const match = String(file || "").match(/(\d{3})/);
    return match ? Number(match[1]) : 0;
  }

  async function loadVariants(controls) {
    const id = lessonId();
    const response = await fetch(`/api/lesson-variants?lessonId=${encodeURIComponent(id)}`);
    const data = await readJson(response);
    const list = controls.querySelector("[data-variant-list]");
    const current = location.pathname;

    const original = document.createElement("a");
    original.href = `/lessons/${encodeURIComponent(id)}.html`;
    original.textContent = "原版";
    if (current === original.getAttribute("href")) original.className = "active";
    list.appendChild(original);

    for (const variant of data.variants || []) {
      const link = document.createElement("a");
      link.href = variant.url;
      link.textContent = variant.label || `细化版 ${variantNumber(variant.file)}`;
      if (current === variant.url) link.className = "active";
      list.appendChild(link);
    }
  }

  function appendProcessLine(processBox, text) {
    if (!processBox || !text) return;
    const line = document.createElement("p");
    line.textContent = text;
    processBox.appendChild(line);
    processBox.scrollTop = processBox.scrollHeight;
  }

  function appendPayload(processBox, label, text, open) {
    const details = document.createElement("details");
    details.className = "process-payload";
    details.open = Boolean(open);

    const summary = document.createElement("summary");
    summary.textContent = label;
    const pre = document.createElement("pre");
    pre.textContent = text;

    details.appendChild(summary);
    details.appendChild(pre);
    processBox.appendChild(details);
    processBox.scrollTop = processBox.scrollHeight;
  }

  function updateStream(processBox, streams, type, text) {
    const turn = streams.turn || 1;
    const id = `${turn}:${type === "reasoning_delta" ? "reasoning" : "content"}`;
    let stream = streams.get(id);

    if (!stream) {
      const block = document.createElement("div");
      block.className = "process-stream";

      const title = document.createElement("strong");
      title.textContent = type === "reasoning_delta" ? `AI 流式思考 ${turn}` : `AI 流式输出 ${turn}`;
      const pre = document.createElement("pre");

      block.appendChild(title);
      block.appendChild(pre);
      processBox.appendChild(block);
      stream = { text: "", node: pre };
      streams.set(id, stream);
    }

    stream.text += text;
    stream.node.textContent = stream.text;
    processBox.scrollTop = processBox.scrollHeight;
  }

  function beginAiTurn(processBox, streams, event) {
    streams.turn = (streams.turn || 0) + 1;
    streams.clear();
    appendPayload(processBox, `AI 输入 ${streams.turn}`, formatAiRequest(event), true);
  }

  function finishAiTurn(processBox, streams, event) {
    appendPayload(processBox, `AI 完整输出 ${streams.turn || ""}`.trim(), formatAiResponse(event), false);
  }

  function renderVisibleThinking(processBox, value) {
    if (Array.isArray(value)) {
      value.forEach((item) => appendProcessLine(processBox, item));
      return;
    }
    appendProcessLine(processBox, value);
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

  function selectionText() {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
    const text = selection.toString().trim().replace(/\s+/g, " ");
    if (!text || text.length < 2) return null;
    const range = selection.getRangeAt(0).cloneRange();
    const startElement = range.startContainer.nodeType === Node.TEXT_NODE
      ? range.startContainer.parentElement
      : range.startContainer;
    if (!startElement || !ensureMain().contains(startElement)) return null;
    if (startElement.closest(".lesson-variant-controls, .annotation-dialog, .annotation-panel, textarea, button, a")) return null;
    return { selection, text, range };
  }

  function surroundingText(range) {
    const container = range.commonAncestorContainer.nodeType === Node.TEXT_NODE
      ? range.commonAncestorContainer.parentElement
      : range.commonAncestorContainer;
    const text = container && container.textContent ? container.textContent.trim().replace(/\s+/g, " ") : "";
    return text.slice(0, 1200);
  }

  function openAnnotationPanel(annotation) {
    const existing = document.querySelector(`[data-annotation-panel="${annotation.id}"]`);
    if (existing) {
      existing.hidden = !existing.hidden;
      return;
    }

    const panel = document.createElement("aside");
    panel.className = "annotation-panel";
    panel.dataset.annotationPanel = annotation.id;
    panel.innerHTML = `
      <button type="button" class="annotation-close" data-close-annotation>关闭</button>
      <strong>划线提问</strong>
      <blockquote></blockquote>
      <p class="annotation-question"></p>
      <div class="annotation-answer"></div>
    `;
    panel.querySelector("blockquote").textContent = annotation.selectedText || "";
    panel.querySelector(".annotation-question").textContent = annotation.question ? `问题：${annotation.question}` : "";
    panel.querySelector(".annotation-answer").textContent = annotation.answer || "";
    document.body.appendChild(panel);
  }

  function highlightText(annotation) {
    if (!annotation || !annotation.selectedText) return false;
    if (document.querySelector(`[data-annotation-id="${annotation.id}"]`)) return true;

    const main = ensureMain();
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.includes(annotation.selectedText)) return NodeFilter.FILTER_REJECT;
        if (node.parentElement && node.parentElement.closest("script, style, textarea, button, a, mark")) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    const node = walker.nextNode();
    if (!node) return false;

    const index = node.nodeValue.indexOf(annotation.selectedText);
    const range = document.createRange();
    range.setStart(node, index);
    range.setEnd(node, index + annotation.selectedText.length);

    const mark = document.createElement("mark");
    mark.className = "lesson-annotation";
    mark.dataset.annotationId = annotation.id;
    mark.title = "点击查看划线提问";
    try {
      range.surroundContents(mark);
    } catch {
      return false;
    }
    return true;
  }

  function registerAnnotation(annotation) {
    if (!annotation || !annotation.id) return;
    if (highlightText(annotation)) {
      const mark = document.querySelector(`[data-annotation-id="${annotation.id}"]`);
      if (mark) mark.addEventListener("click", function () {
        openAnnotationPanel(annotation);
      });
    }
  }

  async function loadAnnotations() {
    try {
      const response = await fetch(`/api/lesson-annotations?lessonId=${encodeURIComponent(lessonId())}`);
      const data = await readJson(response);
      (data.annotations || []).forEach(registerAnnotation);
    } catch {
      // Existing lessons should keep working even if annotations are unavailable.
    }
  }

  function ensureAnnotationToolbar() {
    let toolbar = document.querySelector("[data-annotation-toolbar]");
    if (toolbar) return toolbar;

    toolbar = document.createElement("div");
    toolbar.className = "annotation-toolbar";
    toolbar.dataset.annotationToolbar = "true";
    toolbar.hidden = true;
    toolbar.innerHTML = `<button type="button" data-ask-selection>提问</button>`;
    document.body.appendChild(toolbar);
    return toolbar;
  }

  function ensureAnnotationDialog() {
    let dialog = document.querySelector("[data-annotation-dialog]");
    if (dialog) return dialog;

    dialog = document.createElement("section");
    dialog.className = "annotation-dialog";
    dialog.dataset.annotationDialog = "true";
    dialog.hidden = true;
    dialog.innerHTML = `
      <div class="annotation-dialog-head">
        <strong>对划线内容提问</strong>
        <button type="button" class="annotation-close" data-close-dialog>关闭</button>
      </div>
      <blockquote data-selected-text></blockquote>
      <textarea rows="3" data-annotation-question placeholder="写下你的疑问"></textarea>
      <div class="annotation-dialog-actions">
        <button type="button" data-submit-annotation>发送</button>
        <span data-annotation-status aria-live="polite"></span>
      </div>
      <div class="annotation-process" data-annotation-process hidden></div>
    `;
    document.body.appendChild(dialog);
    return dialog;
  }

  let pendingSelection = null;
  let activeAnnotationDraft = null;

  function showSelectionToolbar() {
    const current = selectionText();
    const toolbar = ensureAnnotationToolbar();
    if (!current) {
      toolbar.hidden = true;
      if (ensureAnnotationDialog().hidden) pendingSelection = null;
      return;
    }

    pendingSelection = current;
    const rect = current.range.getBoundingClientRect();
    toolbar.style.left = `${Math.max(12, rect.left + window.scrollX)}px`;
    toolbar.style.top = `${Math.max(12, rect.bottom + window.scrollY + 8)}px`;
    toolbar.hidden = false;
  }

  function openAskDialog() {
    if (!pendingSelection) return;
    const dialog = ensureAnnotationDialog();
    activeAnnotationDraft = {
      text: pendingSelection.text,
      surroundingText: surroundingText(pendingSelection.range)
    };
    dialog.querySelector("[data-selected-text]").textContent = pendingSelection.text;
    dialog.querySelector("[data-annotation-question]").value = "";
    dialog.querySelector("[data-annotation-status]").textContent = "";
    dialog.querySelector("[data-annotation-process]").hidden = true;
    dialog.querySelector("[data-annotation-process]").innerHTML = "";
    dialog.hidden = false;
    ensureAnnotationToolbar().hidden = true;
    dialog.querySelector("[data-annotation-question]").focus();
  }

  function appendAnnotationLine(processBox, text) {
    appendProcessLine(processBox, text);
  }

  async function startAnnotationJob(payload) {
    const response = await fetch("/api/lesson-annotations/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await readJson(response);
    if (!response.ok || data.error) throw new Error(data.error || "划线提问任务创建失败");
    return data;
  }

  async function submitAnnotationQuestion() {
    const dialog = ensureAnnotationDialog();
    const button = dialog.querySelector("[data-submit-annotation]");
    const status = dialog.querySelector("[data-annotation-status]");
    const processBox = dialog.querySelector("[data-annotation-process]");
    const question = dialog.querySelector("[data-annotation-question]").value.trim();
    const streams = new Map();

    const selectedText = activeAnnotationDraft?.text || dialog.querySelector("[data-selected-text]").textContent.trim();
    const selectedSurroundingText = activeAnnotationDraft?.surroundingText || "";

    if (!selectedText || !question) {
      status.textContent = "请先划线并填写问题。";
      return;
    }

    button.disabled = true;
    status.textContent = "正在创建划线提问任务...";
    processBox.hidden = false;
    processBox.innerHTML = "";

    try {
      const job = await startAnnotationJob({
        lessonId: lessonId(),
        selectedText,
        surroundingText: selectedSurroundingText,
        question
      });
      status.textContent = "正在回答...";
      const events = new EventSource(`/api/generation-events/${encodeURIComponent(job.id)}`);

      events.onmessage = function (message) {
        const event = JSON.parse(message.data);
        if (event.type === "status") appendAnnotationLine(processBox, event.text);
        if (event.type === "visible_thinking") renderVisibleThinking(processBox, event.text);
        if (event.type === "ai_request") beginAiTurn(processBox, streams, event);
        if (event.type === "ai_response") finishAiTurn(processBox, streams, event);
        if (event.type === "reasoning_delta" || event.type === "content_delta") updateStream(processBox, streams, event.type, event.text || "");
        if (event.type === "file_written") appendAnnotationLine(processBox, `已写入 ${event.path}`);
        if (event.type === "done") {
          events.close();
          const annotation = event.result && event.result.annotation;
          if (annotation) {
            registerAnnotation(annotation);
            openAnnotationPanel(annotation);
          }
          status.textContent = "已保存，点击高亮内容可再次查看。";
          button.disabled = false;
        }
        if (event.type === "error") {
          events.close();
          status.textContent = event.text || "划线提问失败";
          button.disabled = false;
        }
      };

      events.onerror = function () {
        events.close();
        status.textContent = "划线提问连接中断，请稍后重试。";
        button.disabled = false;
      };
    } catch (err) {
      status.textContent = err.message;
      appendAnnotationLine(processBox, err.message);
      button.disabled = false;
    }
  }

  function addAnnotationControls() {
    ensureAnnotationToolbar();
    ensureAnnotationDialog();

    document.addEventListener("mouseup", function () {
      window.setTimeout(showSelectionToolbar, 0);
    });

    document.addEventListener("click", function (event) {
      if (event.target.closest("[data-ask-selection]")) {
        openAskDialog();
        return;
      }
      if (event.target.closest("[data-submit-annotation]")) {
        submitAnnotationQuestion();
        return;
      }
      if (event.target.closest("[data-close-dialog]")) {
        ensureAnnotationDialog().hidden = true;
        activeAnnotationDraft = null;
        pendingSelection = null;
        return;
      }
      if (event.target.closest("[data-close-annotation]")) {
        const panel = event.target.closest("[data-annotation-panel]");
        if (panel) panel.hidden = true;
      }
    });

    loadAnnotations();
  }

  async function startSimplifyJob() {
    const response = await fetch("/api/lesson-variants/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lessonId: lessonId(), reason: "too_complex" })
    });
    const data = await readJson(response);
    if (!response.ok || data.error) throw new Error(data.error || "细化失败");
    return data;
  }

  async function simplifyLesson(button, status, processBox) {
    const streams = new Map();
    button.disabled = true;
    status.textContent = "正在创建细化任务...";
    processBox.hidden = false;
    processBox.innerHTML = "";
    appendProcessLine(processBox, "开始把当前课程改写成更容易理解的版本。");

    try {
      const job = await startSimplifyJob();
      status.textContent = "正在生成细化版...";
      const events = new EventSource(`/api/generation-events/${encodeURIComponent(job.id)}`);

      events.onmessage = function (message) {
        const event = JSON.parse(message.data);
        if (event.type === "status") appendProcessLine(processBox, event.text);
        if (event.type === "ai_request") beginAiTurn(processBox, streams, event);
        if (event.type === "ai_response") finishAiTurn(processBox, streams, event);
        if (event.type === "reasoning_delta" || event.type === "content_delta") updateStream(processBox, streams, event.type, event.text || "");
        if (event.type === "visible_thinking") renderVisibleThinking(processBox, event.text);
        if (event.type === "file_written") appendProcessLine(processBox, `已写入 ${event.path}`);
        if (event.type === "done") {
          events.close();
          status.textContent = "细化版已生成，正在打开...";
          const variant = event.result && event.result.variant ? event.result.variant : event.result;
          if (variant && variant.visibleThinking) renderVisibleThinking(processBox, variant.visibleThinking);
          location.href = variant.url;
        }
        if (event.type === "error") {
          events.close();
          status.textContent = event.text || "细化失败";
          appendProcessLine(processBox, status.textContent);
          button.disabled = false;
        }
      };

      events.onerror = function () {
        events.close();
        status.textContent = "连接生成过程失败，请稍后重试。";
        button.disabled = false;
      };
    } catch (err) {
      status.textContent = err.message;
      appendProcessLine(processBox, err.message);
      button.disabled = false;
    }
  }

  function addVariantControls() {
    if (document.querySelector("[data-variant-controls]")) return;

    const controls = document.createElement("section");
    controls.className = "lesson-variant-controls";
    controls.dataset.variantControls = "true";
    controls.innerHTML = `
      <div class="variant-main">
        <strong>课程版本</strong>
        <nav data-variant-list></nav>
      </div>
      <div class="variant-actions">
        <a href="/learn" class="lesson-home-link" data-home-link>返回主页</a>
        <button type="button" data-simplify-lesson>太复杂，细化一下</button>
        <span data-simplify-status aria-live="polite"></span>
      </div>
      <div class="simplify-process" data-simplify-process hidden aria-live="polite"></div>
    `;

    const main = ensureMain();
    main.insertBefore(controls, main.firstChild);

    loadVariants(controls).catch((err) => {
      controls.querySelector("[data-variant-list]").textContent = err.message;
    });

    const button = controls.querySelector("[data-simplify-lesson]");
    const status = controls.querySelector("[data-simplify-status]");
    const processBox = controls.querySelector("[data-simplify-process]");
    button.addEventListener("click", function () {
      simplifyLesson(button, status, processBox);
    });
  }

  ready(function () {
    ensureMain();
    addVariantControls();
    addAnnotationControls();

    document.querySelectorAll(".short-answer[data-question-id]").forEach(function (section) {
      const button = section.querySelector("[data-save-answer]");
      if (button) button.addEventListener("click", function () {
        saveAnswer(section);
      });
    });

    document.querySelectorAll("[data-feedback-choice]").forEach(function (button) {
      button.addEventListener("click", function () {
        handleInstantFeedback(button);
      });
    });
  });
})();
