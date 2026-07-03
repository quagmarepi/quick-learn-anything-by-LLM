# quick learn anything by LLM

> This project was adapted from mattpocock's [Skills](https://github.com/mattpocock/skills) repo, specifically the teach skill, and customized for local learning, course generation, and learning records.

If this project is helpful to you, please give it a Star.

## Project Description

This is an AI-powered course generation project for local learning. It adapts course content to the learner's goals, background, answer performance, and learning history, then continuously tracks progress, corrects misunderstandings, and inserts remedial lessons when needed. The result is a more personalized and adaptive learning path that evolves with the learner over time.

## Highlights

1. A learning-position questionnaire before each course

  The app does not start from a single natural-language goal alone. It first asks a questionnaire to confirm the learning objective, current background, usage scenario, preferred explanation style, and learning pace, then builds the course strategy and overall structure from that input.

  ![Highlight 1](images/highlight-1.png)

2. LLM-driven personalized courses with progress tracking

  The app combines learning records, answer performance, and the course plan to decide what to teach next, so the course stays aligned with the learner's current state instead of following a fixed linear path.

  ![Highlight 2](images/highlight-2.png)

3. Automatic correction when understanding drifts

  When the system detects that its earlier interpretation may be wrong, or that answers reveal weak understanding, it reviews the saved answers and adjusts the next teaching focus instead of continuing in the wrong direction.

  ![Highlight 3](images/highlight-3.png)

4. Support for inserting remedial lessons

  If a concept is not sufficiently understood, the system can temporarily insert a more step-by-step remedial lesson and then return to the original learning path.

  ![Highlight 4](images/highlight-4.png)

5. Short-answer questions focus on transfer, not memorization

  The questions are designed to ask the learner to apply the concept in a new scenario rather than repeat the text, which makes it easier to see whether the concept is truly understood.

  ![Highlight 5](images/highlight-5.png)

6. Continuous accumulation and evolution of the learning process

  Every lesson, answer, and review becomes part of the evidence used for the next round of generation, creating a continuous learning trajectory instead of one-off content.

  ![Highlight 6](images/highlight-6.png)

7. Ask questions directly from highlighted lesson text

  While reading a lesson, the learner can highlight a passage and ask a question about it. The app calls the LLM to explain the selected content, stores the answer locally, highlights the original passage, and lets the learner reopen the explanation by clicking the highlight without interrupting the main course flow.

  ![Highlight 7](images/highlight-7.png)



## Environment

This project is intended for Windows desktops or Windows Server, with the following baseline requirements:

1. Windows 10 / 11, or Windows Server 2019 / 2022.
2. Node.js 18+; the offline installer in this repository is recommended.
3. PowerShell 5.1+ for running the `.ps1` launcher scripts.
4. Local access to `http://127.0.0.1:1234/learn`.
5. For course generation, outbound network access to the DeepSeek API and a valid API key are required.

## Install Node.js

If you already downloaded the offline installer, install it from the `_downloads` folder:

```text
_downloads/node-v24.18.0-x64.msi
```

Installation steps:

1. Double-click the `.msi` file.
2. Follow the installer and keep the default options.
3. After installation, open a new terminal and run `node -v` and `npm -v` to verify the install.

If you need to download it again, use the official Windows x64 LTS offline installer.

## DeepSeek configuration

DeepSeek is now configured in the frontend, so there is no need to manually edit the backend `config/deepseek.json` file.

On first use, open the app and fill in the API key and related options in the frontend configuration area.

If you want to change the model, baseUrl, or reasoning-related options, do that in the frontend as well.

## Start the app

Run this from the current directory:

```powershell
.\start-learning-app.ps1
```

If PowerShell blocks local scripts, use:

```powershell
.\start-learning-app.cmd
```

Then open:

```text
http://127.0.0.1:1234/learn
```

The app lists every HTML file in `./lessons/`.

If the app is already running, the start script prints the process id that owns port `1234` instead of throwing a Node stack trace.

Stop the app:

```powershell
.\stop-learning-app.ps1
```

or:

```powershell
.\stop-learning-app.cmd
```

Restart the app after code changes:

```powershell
.\restart-learning-app.ps1
```

or:

```powershell
.\restart-learning-app.cmd
```

## Generate the next lesson

Open `/learn` and click `继续生成下一课`.

If there are no lessons yet, `/learn` shows a topic input. Enter what you want to learn and click `开始学习`; the app writes the initial mission and asks DeepSeek to generate the first lesson.

Use `清空课程` to remove generated lessons, reference pages, learning records, and saved answers while keeping `MISSION.md`, `NOTES.md`, and `RESOURCES.md`.

Use `重置项目` to remove generated lessons, reference pages, learning records, saved answers, `MISSION.md`, `NOTES.md`, and `RESOURCES.md`. DeepSeek configuration is preserved.

The app generates lessons without Codex at runtime:

1. The Node server reads local learning context from `MISSION.md`, `RESOURCES.md`, `COURSE-FORMAT.md`, `LEARNER-DATA-FORMAT.md`, `.agents/skills/teach/SKILL.md`, `learning-records/`, `learner-data/answers.jsonl`, and recent lessons.
2. The server calls the DeepSeek Chat Completions API.
3. Before generating the next lesson, the server reviews saved answers, stores those reviews in `learner-data/answer-reviews.jsonl`, and injects the review blocks into the original lesson.
4. The page displays generation steps, DeepSeek reasoning deltas when the API returns them, user-facing teaching decisions, and file-write events.
5. The server writes the generated lesson, reference page, and learning record to local files.

## Saved answers

Short-answer questions that follow `COURSE-FORMAT.md` are saved through the app to:

```text
learner-data/answers.jsonl
```

When the learner clicks `继续生成下一课`, the local server passes those answers to DeepSeek together with the teaching rules and course format.

Each lesson that loads `/assets/lesson-runtime.js` gets a `返回主页` link automatically.

## Lesson variants

Each lesson also gets a `太复杂，细化一下` button. The app asks DeepSeek to create a more step-by-step version of the lesson while keeping questions and question ids unchanged. Variants are stored under:

```text
lesson-variants/<lesson-id>/simple-001.html
```

The lesson page shows version links such as `原版` and `细化版 1`.
