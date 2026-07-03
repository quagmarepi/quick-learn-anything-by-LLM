const configSummary = document.querySelector("#deepseek-config-summary");
const configStatus = document.querySelector("#deepseek-config-status");
const apiKeyInput = document.querySelector("#deepseek-api-key");
const modelInput = document.querySelector("#deepseek-model");
const baseUrlInput = document.querySelector("#deepseek-base-url");
const saveConfig = document.querySelector("#save-deepseek-config");

async function loadDeepSeekConfig() {
  const response = await fetch("/api/deepseek-config");
  const data = await readJsonResponse(response);
  if (!response.ok) throw new Error(data.error || "读取 DeepSeek 配置失败");

  configSummary.textContent = data.configured
    ? `已配置：${data.apiKeyMasked} / ${data.model || "未设置模型"}`
    : "未配置 API Key。请先保存 DeepSeek API Key。";
  modelInput.value = data.model || "deepseek-v4-pro";
  baseUrlInput.value = data.baseUrl || "https://api.deepseek.com";
  apiKeyInput.value = "";
}

async function saveDeepSeekConfig() {
  saveConfig.disabled = true;
  configStatus.textContent = "正在保存配置...";

  try {
    const response = await fetch("/api/deepseek-config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        apiKey: apiKeyInput.value.trim(),
        model: modelInput.value.trim(),
        baseUrl: baseUrlInput.value.trim()
      })
    });
    const result = await readJsonResponse(response);
    if (!response.ok || !result.ok) throw new Error(result.error || "保存 DeepSeek 配置失败");
    configStatus.textContent = "配置已保存。";
    apiKeyInput.value = "";
    await loadDeepSeekConfig();
  } catch (err) {
    configStatus.textContent = err.message;
  } finally {
    saveConfig.disabled = false;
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

saveConfig.addEventListener("click", saveDeepSeekConfig);
loadDeepSeekConfig().catch((err) => {
  configSummary.textContent = err.message;
});
