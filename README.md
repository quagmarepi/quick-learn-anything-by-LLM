# quick learn anything by LLM（AI 速学技能）

[English README](README_EN.md)

> 本项目基于 mattpocock 的 [Skills](https://github.com/mattpocock/skills) 项目中的 teach skill 改造而来，并做了本地化、课程生成和学习记录相关的定制。

如果这个项目对你有帮助，欢迎给个 Star 支持一下。

## 项目说明

这是一个面向本地学习场景的 AI 课程生成项目。它会根据学习者的目标、基础、答题表现和学习记录，动态生成更适合当前状态的课程内容，并在学习过程中持续追踪进度、纠正偏差、插入补救课程，帮助学习者形成更稳定、更个性化的学习路径。

## 项目亮点

1. 开课前先用学习定位问卷校准方向

  系统不会只依赖一句自然语言学习目标直接开课，而是先通过问卷确认学习目的、已有基础、应用场景、偏好的讲解方式和学习节奏，再据此生成课程策略和整体框架，减少一开始方向跑偏的问题。

  ![项目亮点 1](images/highlight-1.png)

2. 基于 LLM 的进度追踪个性化课程 AI 私教

  系统会结合学习记录、答题表现和课程计划，动态决定下一课讲什么，让课程尽量贴合当前学习状态，而不是固定顺序往下推。

  ![项目亮点 2](images/highlight-2.png)

3. 出现理解偏差时可自动纠偏

  当系统发现你之前的理解判断有偏差，或者答题结果暴露出薄弱点时，会先复核已有答案，再调整后续教学重点，避免错误理解一直被延续下去。

  ![项目亮点 3](images/highlight-3.png)

4. 支持插入更基础的补救课程

  如果某个知识点明显没有吃透，系统可以临时插入更步骤化、更适合补基础的课程内容，然后再回到原本的学习路线。

  ![项目亮点 4](images/highlight-4.png)

5. 简答题强调迁移而不是背诵

  题目会尽量要求把概念用到新场景里，而不是照着原文复述，这样更容易看出真实理解程度，也更适合做进度追踪。

  ![项目亮点 5](images/highlight-5.png)

6. 学习过程会持续积累和演化

  每一课、每一次答题、每一次复核都会沉淀为后续生成课程的依据，形成连续的学习轨迹，而不是一次性内容。

  ![项目亮点 6](images/highlight-6.png)

7. 课程中随时划线提问

  学习过程中可以直接对课程内容划线并提出疑问，系统会调用 LLM 针对当前选中的内容进行解释，回答完成后会把原文高亮保存，之后点击高亮区域即可再次查看这次问答，不打断原有课程推进流程。

  ![项目亮点 7](images/highlight-7.png)

## 基础环境

本项目面向 Windows 本机或 Windows Server 运行，基础要求如下：

1. Windows 10 / 11，或 Windows Server 2019 / 2022。
2. Node.js 18+，推荐使用本仓库里已下载的离线安装包。
3. PowerShell 5.1+，用于运行 `.ps1` 启动脚本。
4. 允许本机访问 `http://127.0.0.1:1234/learn`。
5. 如果要生成课程内容，还需要可以访问 DeepSeek API 的外网环境和有效 API Key。

## 安装 Node.js

如果你已经下载了离线安装包，可以直接从 `_downloads` 目录安装：

```text
_downloads/node-v24.18.0-x64.msi
```

安装步骤：

1. 双击上面的 `.msi` 文件。
2. 按安装向导完成安装，保持默认选项即可。
3. 安装完成后，在新的终端里执行 `node -v` 和 `npm -v` 确认可用。

如果需要手动重新下载，优先使用官方 Windows x64 LTS 离线安装包。

## 配置 DeepSeek

DeepSeek 现在改为在前端界面中配置，不需要再手动编辑后端的 `config/deepseek.json`。

首次使用时，请打开应用页面，在前端配置区域填写 API Key 和相关参数。

如果你要调整模型、baseUrl 或 reasoning 相关选项，也请直接在前端完成配置。

## 启动应用

在当前目录下运行：

```powershell
.\start-learning-app.ps1
```

如果 PowerShell 阻止执行本地脚本，可以改用：

```powershell
.\start-learning-app.cmd
```

然后打开：

```text
http://127.0.0.1:1234/learn
```

应用会列出 `./lessons/` 目录下的所有 HTML 文件。

如果应用已经在运行，启动脚本会输出占用 1234 端口的进程 ID，而不是抛出 Node 堆栈错误。

停止应用：

```powershell
.\stop-learning-app.ps1
```

或者：

```powershell
.\stop-learning-app.cmd
```

代码改动后重启应用：

```powershell
.\restart-learning-app.ps1
```

或者：

```powershell
.\restart-learning-app.cmd
```

## 生成下一课

打开 `/learn`，然后点击 `继续生成下一课`。

如果还没有课程，`/learn` 会显示一个主题输入框。输入你想学习的内容并点击 `开始学习`，应用会写入初始任务并请求 DeepSeek 生成第一课。

使用 `清空课程` 可以删除已生成的课程、参考页、学习记录和已保存答案，同时保留 `MISSION.md`、`NOTES.md` 和 `RESOURCES.md`。

使用 `重置项目` 可以删除已生成的课程、参考页、学习记录、已保存答案、`MISSION.md`、`NOTES.md` 和 `RESOURCES.md`，DeepSeek 配置会被保留。

应用在运行时生成课程，不依赖 Codex：

1. Node 服务会读取本地学习上下文，包括 `MISSION.md`、`RESOURCES.md`、`COURSE-FORMAT.md`、`LEARNER-DATA-FORMAT.md`、`.agents/skills/teach/SKILL.md`、`learning-records/`、`learner-data/answers.jsonl` 和最近的课程内容。
2. 服务调用 DeepSeek Chat Completions API。
3. 在生成下一课之前，服务会先复核已保存答案，把复核结果写入 `learner-data/answer-reviews.jsonl`，并把复核块注入原始课程内容。
4. 页面会展示生成步骤、DeepSeek 返回的 reasoning 增量、面向用户的教学决策，以及文件写入事件。
5. 服务会把生成出来的课程、参考页和学习记录写入本地文件。

## 已保存答案

符合 `COURSE-FORMAT.md` 的简答题会通过应用保存到：

```text
learner-data/answers.jsonl
```

当学习者点击 `继续生成下一课` 时，本地服务会把这些答案连同教学规则和课程格式一起传给 DeepSeek。

每个加载了 `/assets/lesson-runtime.js` 的课程页都会自动获得一个 `返回主页` 链接。

## 课程变体

每个课程还会提供一个 `太复杂，细化一下` 按钮。应用会请求 DeepSeek 生成一个更步骤化的课程版本，同时保持题目和题目 ID 不变。变体文件保存在：

```text
lesson-variants/<lesson-id>/simple-001.html
```

课程页会显示 `原版`、`细化版 1` 之类的版本链接。
