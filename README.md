# LocalGravity IDE

AI-ориентированная десктопная IDE в стиле Google Antigravity, построенная на **Tauri v2 (Rust)** + **React / TypeScript / Tailwind CSS / Monaco Editor / xterm.js** и полностью адаптированная под работу с локальными языковыми моделями (**GGUF / llama.cpp**, **Ollama**, **LM Studio**, **vLLM**) без облачных API.

Подробная архитектура и диаграммы: [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md).

## Реализованные модули (Этапы 1–4)

### 1. Концепция Antigravity UX и Редактор
- **Editor View + Mission Control (`Ctrl+Shift+A`)**: классический редактор на базе Monaco Editor + автономное рабочее пространство агента с отдельной доской Артефактов.
- **Горячие клавиши**: `Ctrl+K` (инлайн-правка выделенного кода), `Ctrl+L` (фокус на чат с контекстом файла), `Ctrl+Shift+A` (Mission Control), `Ctrl+\`` (встроенный PTY-терминал), `Ctrl+S` (сохранение).
- **Система Артефактов (Human-in-the-loop Gate)**: карточки `Implementation Plan`, цветной `Diff Preview` (Unified Diff), `Command Approval` и `Terminal Output` с кнопками `Approve & Apply / Run` и `Reject / Revise` (с передачей комментария обратно агенту).

### 2. Движок локальных нейросетей и Model Hub
- **Direct GGUF (`llama-server` sidecar)** и **Local Endpoints** (пресеты Ollama, LM Studio, vLLM, Custom) с автообнаружением моделей и потоковым SSE-стримингом через Tauri `Channel` + live `tok/s`.
- **Потоковый парсер `<think>...</think>` и `reasoning_content`** (`src/lib/thinkParser.ts`) для Qwen 3/4, QwQ и DeepSeek-R1 + сворачиваемый `ThinkBlock`.
- **Model Hub (Hugging Face)** (`src-tauri/src/hub/mod.rs`): поиск GGUF-моделей, выбор квантования (`Q4_K_M`, `Q5_K_M`, `Q8_0`) с оценкой VRAM и скачивание с паузой/докачкой по `HTTP Range`.
- **Мониторинг железа** (`src-tauri/src/hardware/mod.rs`): RAM, CPU и NVIDIA VRAM (`nvidia-smi`), настройка `Context Length` (4K–128K), `GPU Offload Layers`, `Flash Attention`, `KV-cache` (`f16` / `q8_0` / `q4_0`).

### 3. ReAct Agent Loop, PTY-терминал, Local Code RAG и Роутинг
- **Встроенный PTY-терминал** (`portable-pty` + `@xterm/xterm`) с кнопкой `Send Output to Agent`.
- **ReAct-агент** (`src-tauri/src/agent/`) с инструментами `list_files`, `read_file`, `search_code`, `semantic_search`, `propose_file_edit` (Unified Diff Gate) и `run_terminal_command` (захват `stdout/stderr/exit_code`), включая fallback-парсер `<tool_call>`.
- **Локальный Code RAG** (`src-tauri/src/rag/mod.rs`): локальная векторизация кодовой базы через `/v1/embeddings` (или лексический fallback) с сохранением кеша в `.localgravity/rag_index.json`.
- **Мульти-модельный роутер + FIM**: отдельные модели для ролей **Planner** (DeepSeek-R1), **Coder / Ctrl+K** (Qwen Coder), **FIM Autocomplete** (inline ghost-text в Monaco) и **Embeddings**.

### 4. MCP и Кастомные Темы
- **MCP (Model Context Protocol) клиент** (`src-tauri/src/mcp/mod.rs`): подключение локальных stdio JSON-RPC 2.0 MCP-серверов (Git, SQLite, Filesystem и др.) с автоматическим пробросом их инструментов (`mcp__*`) в ReAct Agent Loop.
- **Менеджер тем** (`src/lib/themeEngine.ts`): 4 встроенные тёмные темы (`Antigravity Obsidian`, `Tokyo Night Storm`, `Catppuccin Mocha`, `Gruvbox Dark Hard`), импорт тем **VS Code `.json`** (с синхронизацией подсветки Monaco) и live-редактор кастомного CSS.

## Требования и запуск на Windows

1. Установите **Node.js LTS** и **Rust (rustup + MSVC Build Tools)**:
   ```powershell
   winget install OpenJS.NodeJS.LTS
   winget install Rustlang.Rustup
   ```
2. Установите зависимости и запустите десктопное приложение:
   ```powershell
   npm install
   npm run tauri dev
   ```
   *(Для предпросмотра UI в браузере с Demo-режимом: `npm run dev`.)*
3. *(Опционально)* Для режима **Direct GGUF** поместите `llama-server.exe` из [llama.cpp releases](https://github.com/ggml-org/llama.cpp/releases) в `PATH` или укажите путь к нему в настройках **GGUF**.
