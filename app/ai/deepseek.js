const fs = require("fs");
const path = require("path");

const DEFAULT_MODEL = "deepseek-v4-pro";
const DEFAULT_BASE_URL = "https://api.deepseek.com";

function readConfigFile() {
  const configPath = path.resolve(__dirname, "..", "..", "config", "deepseek.json");
  let raw;

  try {
    raw = fs.readFileSync(configPath, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") {
      throw new Error("Missing config/deepseek.json. Copy config/deepseek.example.json and fill in apiKey.");
    }
    throw err;
  }

  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error(`Invalid config/deepseek.json: ${err.message}`);
  }
}

function requireConfig() {
  const config = readConfigFile();
  const apiKey = String(config.apiKey || "").trim();

  if (!apiKey || apiKey === "replace-with-your-deepseek-api-key") {
    throw new Error("Missing DeepSeek apiKey in config/deepseek.json.");
  }

  return {
    apiKey,
    baseUrl: config.baseUrl || DEFAULT_BASE_URL,
    model: config.model || DEFAULT_MODEL,
    thinking: config.thinking || { type: "enabled" },
    reasoningEffort: config.reasoningEffort || "high"
  };
}

function parseSse(buffer) {
  const events = [];
  const parts = buffer.split(/\r?\n\r?\n/);
  const rest = parts.pop() || "";

  for (const part of parts) {
    const dataLines = part.split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim());
    if (dataLines.length) events.push(dataLines.join("\n"));
  }

  return { events, rest };
}

async function callDeepSeek(messages, emit = () => {}) {
  const config = requireConfig();
  emit({ type: "status", text: `调用 DeepSeek 模型：${config.model}` });
  emit({
    type: "ai_request",
    model: config.model,
    messages
  });

  const response = await fetch(`${config.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${config.apiKey}`
    },
    body: JSON.stringify({
      model: config.model,
      messages,
      stream: true,
      thinking: config.thinking,
      reasoning_effort: config.reasoningEffort
    })
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`DeepSeek API error ${response.status}: ${body.slice(0, 500)}`);
  }

  let content = "";
  let reasoning = "";
  let buffer = "";
  const decoder = new TextDecoder();

  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    const parsed = parseSse(buffer);
    buffer = parsed.rest;

    for (const event of parsed.events) {
      if (event === "[DONE]") continue;
      const data = JSON.parse(event);
      const delta = data.choices?.[0]?.delta || {};

      if (delta.reasoning_content) {
        reasoning += delta.reasoning_content;
        emit({ type: "reasoning_delta", text: delta.reasoning_content });
      }

      if (delta.content) {
        content += delta.content;
        emit({ type: "content_delta", text: delta.content });
      }
    }
  }

  emit({
    type: "ai_response",
    model: config.model,
    content,
    reasoning
  });
  emit({ type: "status", text: "DeepSeek 输出已结束，开始本地解析和写入处理" });

  return { content, reasoning, model: config.model };
}

module.exports = {
  callDeepSeek
};
