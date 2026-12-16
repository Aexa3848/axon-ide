# LocalGravity IDE — Архитектурный план

**LocalGravity** — десктопная AI-ориентированная IDE с агентным управлением в стиле Google Antigravity, построенная на **Tauri v2 (Rust)** + **React/TypeScript** и полностью ориентированная на локальный инференс (**GGUF / llama.cpp**, **Ollama**, **LM Studio**, **vLLM**).

---

## 1. Высокоуровневая архитектура

```mermaid
flowchart TB
    subgraph UI["Frontend (React + TypeScript + Tailwind + Monaco + xterm.js)"]
        EditorView["Editor View\n(Monaco + File Tree + Ctrl+K Inline)"]
        MissionControl["Mission Control\n(Agent Workspace + Artifacts UI)"]
        AgentPanel["Agent Sidebar\n(ThinkBlock Parser + Tool Trace)"]
        ModelHub["Local Model Hub & Hardware HUD"]
        Store["Zustand Store + Tauri IPC Bridge"]
    end

    subgraph Core["Native Core — Tauri v2 (Rust / Tokio)"]
        IPC["Tauri Commands & Streaming Channels"]
        Orchestrator["Agent Loop Orchestrator\n(Plan → Gate → Act → Verify)"]
        Router["Multi-Model Role Router\n(Planner / Coder / FIM / Embedder)"]
        Tools["Tool Runtime\n(FS, Ripgrep, AST, PTY Shell, MCP Client)"]
        RAG["Local Code RAG\n(Tree-sitter Chunking + Vector Index)"]
        LLMMgr["Local LLM Manager\n(SSE Client + llama-server Supervisor)"]
        HW["Hardware Monitor\n(RAM / NVML / ROCm / Metal)"]
    end

    subgraph Runtime["Local Inference Backends (100% Offline)"]
        LlamaCpp["Managed llama-server (GGUF)\nCUDA / Vulkan / Metal / ROCm"]
        External["External Local APIs\nOllama / LM Studio / vLLM"]
        MCPServers["Local MCP Servers\n(Git, SQLite, Docs — stdio/SSE)"]
    end

    EditorView & MissionControl & AgentPanel & ModelHub --> Store
    Store <-->|"invoke() & Channel<StreamEvent>"| IPC
    IPC --> Orchestrator & LLMMgr & Tools & HW
    Orchestrator --> Router
    Orchestrator --> Tools
    Orchestrator --> RAG
    Router --> LLMMgr
    Tools <--> MCPServers
    LLMMgr <-->|"HTTP/SSE (127.0.0.1)"| LlamaCpp
    LLMMgr <-->|"OpenAI-compatible /v1/*"| External
```

---

## 2. Цикл агента (Agent Loop) и Система Артефактов

```mermaid
sequenceDiagram
    actor User
    participant UI as Frontend (Mission Control)
    participant Loop as Rust Agent Loop
    participant LLM as Local LLM (Qwen / DeepSeek)
    participant Tools as Tool Sandbox (FS / PTY / MCP)

    User->>UI: Ставит задачу ("Добавь JWT-авторизацию")
    UI->>Loop: start_agent_task(goal, workspace_ctx)
    Loop->>LLM: Prompt + RAG Context + Tool Schemas (stream)
    loop Streaming Tokens
        LLM-->>Loop: delta.reasoning_content / <think>...</think>
        Loop-->>UI: Channel: ThinkDelta (Live Thinking UI)
        LLM-->>Loop: delta.content / tool_calls
        Loop-->>UI: Channel: ContentDelta / ToolCallProposal
    end
    Loop->>UI: Emit Artifact (ImplementationPlan / DiffPreview)
    Note over Loop,UI: Agent Loop приостановлен на oneshot::Receiver
    User->>UI: Нажимает "Approve" (или правит план)
    UI->>Loop: resolve_artifact(artifact_id, Approved)
    Loop->>Tools: apply_patch / run_terminal_command("npm test")
    Tools-->>Loop: stdout / stderr / exit_code
    alt Тесты упали (exit_code != 0)
        Loop->>LLM: Self-Correction Prompt + stderr
    else Успешно
        Loop-->>UI: Emit Verification Artifact + Task Complete
    end
```

---

## 3. Структура проекта

```text
localgravity/
├── docs/
│   └── ARCHITECTURE.md             # Архитектура, диаграммы и дорожная карта
├── src/                            # Frontend (React + TypeScript + Tailwind)
│   ├── components/
│   │   ├── layout/                 # TopBar, StatusBar, ThemeManager
│   │   ├── editor/                 # Monaco Editor, Tabs, FileExplorer, Ctrl+K Inline
│   │   ├── agent/                  # AgentSidebar, ThinkBlock, ArtifactPreviewCard
│   │   ├── workspace/              # MissionControlView (Agent Workspace)
│   │   └── llm/                    # LocalModelModal (Endpoint + GGUF llama.cpp)
│   ├── lib/
│   │   ├── thinkParser.ts          # Потоковый FSM-парсер <think> и reasoning_content
│   │   └── tauriBridge.ts          # Типизированный мост к Tauri IPC + Web fallback
│   ├── store/
│   │   └── useIdeStore.ts          # Zustand-состояние IDE, агента и LLM
│   ├── styles/
│   │   └── index.css               # CSS-переменные тем (VS Code compatible)
│   ├── types/
│   │   └── ide.ts                  # Общие TypeScript-интерфейсы
│   ├── App.tsx
│   └── main.tsx
├── src-tauri/                      # Native Desktop Core (Rust + Tauri v2)
│   ├── capabilities/
│   │   └── default.json            # Права доступа Tauri v2 ACL
│   ├── src/
│   │   ├── llm/
│   │   │   ├── mod.rs              # Типы конфигурации, Hardware & Stream events
│   │   │   ├── llama_process.rs    # Супервизор процесса llama-server (GGUF)
│   │   │   └── client.rs           # OpenAI-compatible SSE-клиент + tok/s метрики
│   │   ├── hardware/
│   │   │   └── mod.rs              # Телеметрия RAM / CPU / NVIDIA VRAM
│   │   ├── workspace/
│   │   │   └── mod.rs              # Безопасное чтение/запись дерева проекта
│   │   ├── lib.rs                  # Регистрация Tauri-команд и жизненного цикла
│   │   └── main.rs
│   ├── Cargo.toml
│   ├── build.rs
│   └── tauri.conf.json
├── package.json
├── tailwind.config.js
├── tsconfig.json
└── vite.config.ts
```

---

## 4. Поэтапный план реализации (Roadmap)

- **Этап 1 (MVP — текущий):** Каркас Tauri v2 + React + Monaco Editor, переключение `Editor View` / `Mission Control`, потоковый парсер `<think>...</think>`, подключение к локальным эндпоинтам (Ollama / LM Studio / vLLM) и запуск локальных `.gguf` через управляемый `llama-server`, базовый мониторинг RAM/VRAM и Tok/s, прототип Artifact-карточек и горячие клавиши (`Ctrl+K`, `Ctrl+L`, `Ctrl+Shift+A`).
- **Этап 2 (Agent Loop + PTY Terminal):** Встроенный терминал `xterm.js` + `portable-pty` в Rust, ReAct-движок с Tool Calling (Qwen/DeepSeek Jinja templates), реальное применение Unified Diff патчей через Artifact Gate и авто-исправление ошибок сборки/тестов.
- **Этап 3 (Local RAG + Multi-Model Router + Model Hub):** Индексация кодовой базы (Tree-sitter + локальные эмбеддинги), менеджер скачивания GGUF с Hugging Face с докачкой (HTTP Range) и роутинг ролей (DeepSeek-R1 Planner + Qwen Coder FIM).
- **Этап 4 (MCP + Custom Themes):** Клиент Model Context Protocol (stdio/SSE), импорт тем VS Code JSON, тонкая настройка KV-cache / GPU offloading.
