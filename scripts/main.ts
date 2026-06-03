import {
  CdpConnection,
  launchChrome,
  sleep,
  waitForChromeDebugPort,
} from "baoyu-chrome-cdp";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const DEFAULT_CDP_PORT = 9229;
const DEFAULT_TABBIT_EXE = "";
const DEFAULT_USER_DATA_DIR = "";

function autoDetectTabbitPaths(): { exe: string; userData: string } {
  const home = os.homedir();
  const localAppData = process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
  const exe = path.join(localAppData, "Tabbit", "Application", "Tabbit.exe");
  const userData = path.join(localAppData, "Tabbit", "User Data");
  return { exe, userData };
}
const STABILITY_POLLS = 3;
const POLL_INTERVAL_MS = 2000;
const MAX_WAIT_POLLS = 90;

const DEFAULT_MODEL = "Gemini-3.5-Flash";

const MODEL_NAMES = [
  "DefaultFree", "MiniMax-M3", "Claude-Opus-4.8", "Gemini-3.5-Flash",
  "GPT-5.5", "DeepSeek-V4-Pro", "DeepSeek-V4-Flash", "Claude-Opus-4.7",
  "Kimi-K2.6", "GLM-5.1", "GLM-5V-Turbo", "GPT-5.4", "GPT-5.2-Chat",
  "Gemini-3.1-Pro", "Claude-Sonnet-4.6", "Claude-Haiku-4.5", "MiniMax-M2.7",
  "DeepSeek-V3.2", "Kimi-K2.5", "Qwen3.5-Plus", "Doubao-Seed-1.8",
];

const MODEL_TIERS: Record<string, "free" | "pro"> = {
  DefaultFree: "free",
  "MiniMax-M3": "pro", "Claude-Opus-4.8": "pro", "Gemini-3.5-Flash": "pro",
  "GPT-5.5": "pro", "DeepSeek-V4-Pro": "pro", "DeepSeek-V4-Flash": "pro",
  "Claude-Opus-4.7": "pro", "Kimi-K2.6": "pro", "GLM-5.1": "pro",
  "GLM-5V-Turbo": "pro", "GPT-5.4": "pro", "GPT-5.2-Chat": "pro",
  "Gemini-3.1-Pro": "pro", "Claude-Sonnet-4.6": "pro", "Claude-Haiku-4.5": "pro",
  "MiniMax-M2.7": "pro", "DeepSeek-V3.2": "pro", "Kimi-K2.5": "pro",
  "Qwen3.5-Plus": "pro", "Doubao-Seed-1.8": "pro",
};

const UI_ARTIFACTS = [
  "展开", "思考中", "在页面划词，或截图提问", "复制", "重新生成",
  "描述任务，让 Tabbit 智能代理为你完成", "同时选择多个模型回复，并且支持对多模型回复进行对比和总结",
  "智能代理", "脚本", "多选模型", "至少 2 个",
  "上传本地文件", "选择本地文件夹",
  "所有已打开标签页", "全部对话", "收藏", "标签",
  "模型名称",
  ...MODEL_NAMES,
];

type SessionData = {
  sessionId: string;
  model: string;
  messages: { role: "user" | "assistant"; content: string }[];
  createdAt: string;
  updatedAt: string;
};

function parseArgs(argv: string[]) {
  const args: Record<string, string | boolean> = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--prompt" || a === "-p") {
      args.prompt = argv[++i];
    } else if (a === "--promptfiles") {
      args.promptfiles = argv[++i];
    } else if (a === "--model" || a === "-m") {
      args.model = argv[++i];
    } else if (a === "--image" || a === "--ref") {
      args.image = argv[++i];
    } else if (a === "--session-id") {
      args.sessionId = argv[++i];
    } else if (a === "--list-sessions") {
      args.listSessions = true;
    } else if (a === "--list-models") {
      args.listModels = true;
    } else if (a === "--json") {
      args.json = true;
    } else if (a === "--login") {
      args.login = true;
    } else if (a === "--cdp-port") {
      args.cdpPort = argv[++i];
    } else if (a === "--tabbit-exe") {
      args.tabbitExe = argv[++i];
    } else if (a === "--user-data-dir") {
      args.userDataDir = argv[++i];
    }
  }
  return args;
}

function getDataDir(): string {
  const dir = path.join(os.homedir(), ".tabbit-chat-sessions");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getSessionPath(sessionId: string): string {
  return path.join(getDataDir(), `${sessionId}.json`);
}

function loadSession(sessionId: string): SessionData | null {
  const p = getSessionPath(sessionId);
  if (!fs.existsSync(p)) return null;
  return JSON.parse(fs.readFileSync(p, "utf-8"));
}

function saveSession(session: SessionData): void {
  session.updatedAt = new Date().toISOString();
  fs.writeFileSync(getSessionPath(session.sessionId), JSON.stringify(session, null, 2), "utf-8");
}

function listSessions(): SessionData[] {
  const dir = getDataDir();
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json"));
  return files.map((f) => {
    const data = JSON.parse(fs.readFileSync(path.join(dir, f), "utf-8"));
    return data as SessionData;
  });
}

function readPromptFromFiles(filespec: string): string {
  const files = filespec.split(",").map((f) => f.trim());
  const parts: string[] = [];
  for (const f of files) {
    if (!fs.existsSync(f)) {
      console.error(`Prompt file not found: ${f}`);
      process.exit(1);
    }
    parts.push(fs.readFileSync(f, "utf-8"));
  }
  return parts.join("\n\n");
}

function cleanResponseText(raw: string, promptText: string): string {
  let text = raw;

  const promptIdx = text.indexOf(promptText);
  if (promptIdx >= 0) {
    text = text.substring(promptIdx + promptText.length);
  }

  for (const artifact of UI_ARTIFACTS) {
    const re = new RegExp(`^${escapeRegExp(artifact)}$`, "gm");
    text = text.replace(re, "");
  }

  const modelPartPattern = /^(Default|Free|Pro|Flash|Turbo|Plus|Chat|Mini|Max|data|标签)$/gm;
  text = text.replace(modelPartPattern, "");

  const sidebarPattern = /^[-–]\s*标签$/gm;
  text = text.replace(sidebarPattern, "");

  text = text
    .split("\n")
    .filter((line) => {
      const trimmed = line.trim();
      if (trimmed.length === 0) return false;
      for (const name of MODEL_NAMES) {
        if (trimmed === name) return false;
      }
      for (const artifact of UI_ARTIFACTS) {
        if (trimmed === artifact) return false;
      }
      return true;
    })
    .join("\n")
    .trim();

  return text;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function ensureCdpConnection(
  cdpPort: number,
  tabbitExe: string,
  userDataDir: string
): Promise<{ cdp: CdpConnection; launched: boolean }> {
  try {
    const wsUrl = await waitForChromeDebugPort(cdpPort, 3_000);
    const cdp = await CdpConnection.connect(wsUrl, 10_000);
    return { cdp, launched: false };
  } catch {}

  console.error("[tabbit] Launching Tabbit with CDP...");
  const child = launchChrome({
    chromePath: tabbitExe,
    profileDir: userDataDir,
    port: cdpPort,
    extraArgs: [],
  });

  const wsUrl = await waitForChromeDebugPort(cdpPort, 30_000);
  const cdp = await CdpConnection.connect(wsUrl, 10_000);

  child.unref?.();
  return { cdp, launched: true };
}

async function findTabbitTarget(
  cdp: CdpConnection
): Promise<{ targetId: string; sessionId: string }> {
  const { targetInfos } = await cdp.send<{
    targetInfos: { targetId: string; title: string; url: string; type: string }[];
  }>("Target.getTargets", {}, { timeoutMs: 5_000 });

  const chatTarget = targetInfos.find(
    (t) =>
      t.title === "Tabbit AI" ||
      t.url.includes("tabbitbrowser.com/panel")
  );

  if (!chatTarget) {
    throw new Error(
      "Tabbit AI target not found. Make sure Tabbit AI panel is open."
    );
  }

  const { sessionId } = await cdp.send<{ sessionId: string }>(
    "Target.attachToTarget",
    { targetId: chatTarget.targetId, flatten: true },
    { timeoutMs: 10_000 }
  );

  return { targetId: chatTarget.targetId, sessionId };
}

async function getCurrentModel(
  cdp: CdpConnection,
  sessionId: string
): Promise<string> {
  const { result } = await cdp.send(
    "Runtime.evaluate",
    {
      expression: `
        (function() {
          const toolbar = document.querySelector('[class*="theme-input-toolbar"]');
          if (!toolbar) return '';
          const rightDiv = toolbar.querySelector('[class*="justify-end"]');
          if (!rightDiv) return '';
          const btn = rightDiv.querySelector('button[aria-haspopup="dialog"]');
          return btn?.textContent?.trim() || '';
        })()
      `,
      returnByValue: true,
    },
    { sessionId, timeoutMs: 5_000 }
  );
  return result.value || "unknown";
}

async function changeModel(
  cdp: CdpConnection,
  sessionId: string,
  modelName: string
): Promise<void> {
  console.error(`[tabbit] Changing model to: ${modelName}`);

  await cdp.send(
    "Runtime.evaluate",
    {
      expression: `
        (function() {
          const toolbar = document.querySelector('[class*="theme-input-toolbar"]');
          if (!toolbar) return 'no toolbar';
          const rightDiv = toolbar.querySelector('[class*="justify-end"]');
          if (!rightDiv) return 'no right div';
          const btn = rightDiv.querySelector('button[aria-haspopup="dialog"]');
          if (!btn) return 'no model button';
          btn.click();
          return 'clicked model button: ' + btn.textContent?.trim();
        })()
      `,
      returnByValue: true,
    },
    { sessionId, timeoutMs: 5_000 }
  );

  await sleep(800);

  const { result: selectResult } = await cdp.send(
    "Runtime.evaluate",
    {
      expression: `
        (function() {
          const opts = document.querySelectorAll('[role="option"]');
          for (const opt of opts) {
            if (opt.textContent?.trim() === ${JSON.stringify(modelName)}) {
              opt.click();
              return 'selected: ' + opt.textContent.trim();
            }
          }
          const available = Array.from(opts).map(o => o.textContent?.trim()).filter(Boolean);
          return 'not found. Available: ' + available.join(', ');
        })()
      `,
      returnByValue: true,
    },
    { sessionId, timeoutMs: 5_000 }
  );

  console.error(`[tabbit] ${selectResult.value}`);
  await sleep(500);
}

async function uploadImage(
  cdp: CdpConnection,
  sessionId: string,
  imagePath: string
): Promise<void> {
  const absolutePath = path.resolve(imagePath);
  if (!fs.existsSync(absolutePath)) {
    throw new Error(`Image file not found: ${absolutePath}`);
  }

  console.error(`[tabbit] Uploading image: ${absolutePath}`);

  await cdp.send(
    "Runtime.evaluate",
    {
      expression: `
        (function() {
          const btns = document.querySelectorAll('button');
          for (const btn of btns) {
            if (btn.getAttribute('aria-haspopup') === 'dialog') {
              const svg = btn.querySelector('svg');
              if (svg && svg.classList.contains('lucide-at-sign')) {
                btn.click();
                return 'clicked @ button';
              }
            }
          }
          return 'no @ button found';
        })()
      `,
      returnByValue: true,
    },
    { sessionId, timeoutMs: 5_000 }
  );

  await sleep(1000);

  const { result: dialogResult } = await cdp.send(
    "Runtime.evaluate",
    {
      expression: `
        (function() {
          const dialog = document.querySelector('[role="dialog"]');
          if (!dialog) return 'no dialog';
          const uploadBtn = Array.from(dialog.querySelectorAll('button, [class*="cursor-pointer"], div'))
            .find(el => el.textContent?.includes('上传本地文件'));
          if (uploadBtn) {
            uploadBtn.click();
            return 'clicked upload button';
          }
          return 'no upload button in dialog. Content: ' + dialog.textContent?.substring(0, 200);
        })()
      `,
      returnByValue: true,
    },
    { sessionId, timeoutMs: 5_000 }
  );

  console.error(`[tabbit] ${dialogResult.value}`);

  await sleep(500);

  const fileInput = await cdp.send(
    "DOM.getDocument",
    { depth: 0 },
    { sessionId, timeoutMs: 5_000 }
  );

  const { result: inputResult } = await cdp.send(
    "Runtime.evaluate",
    {
      expression: `
        (function() {
          const inputs = document.querySelectorAll('input[type="file"]');
          return JSON.stringify(Array.from(inputs).map(i => ({
            id: i.id,
            accept: i.accept,
            multiple: i.multiple,
          })));
        })()
      `,
      returnByValue: true,
    },
    { sessionId, timeoutMs: 5_000 }
  );

  const fileInputs = JSON.parse(inputResult.value || "[]");
  if (fileInputs.length > 0) {
    const inputId = fileInputs[0].id;
    const { nodeId } = await cdp.send(
      "DOM.querySelector",
      { nodeId: fileInput.root.nodeId, selector: 'input[type="file"]' },
      { sessionId, timeoutMs: 5_000 }
    );

    if (nodeId) {
      await cdp.send(
        "DOM.setFileInputFiles",
        { nodeId, files: [absolutePath] },
        { sessionId, timeoutMs: 10_000 }
      );
      console.error(`[tabbit] Image file set via CDP`);
    }
  }

  await sleep(1000);

  await cdp.send(
    "Runtime.evaluate",
    {
      expression: `document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', code:'Escape', keyCode:27, bubbles:true}))`,
      returnByValue: true,
    },
    { sessionId, timeoutMs: 5_000 }
  );

  await sleep(500);
}

async function sendPrompt(
  cdp: CdpConnection,
  sessionId: string,
  promptText: string
): Promise<void> {
  console.error(`[tabbit] Sending prompt (${promptText.length} chars)...`);

  await cdp.send(
    "Runtime.evaluate",
    {
      expression: `
        (function() {
          const input = document.querySelector('[role="textbox"]');
          if (!input) return 'no textbox';
          input.focus();
          document.execCommand('selectAll', false, null);
          document.execCommand('delete', false, null);
          return 'cleared';
        })()
      `,
      returnByValue: true,
    },
    { sessionId, timeoutMs: 5_000 }
  );

  await sleep(200);

  await cdp.send(
    "Runtime.evaluate",
    {
      expression: `
        (function() {
          const input = document.querySelector('[role="textbox"]');
          if (!input) return 'no textbox';
          input.focus();
          document.execCommand('insertText', false, ${JSON.stringify(promptText)});
          return input.textContent;
        })()
      `,
      returnByValue: true,
    },
    { sessionId, timeoutMs: 5_000 }
  );

  await sleep(300);

  const { result: verify } = await cdp.send(
    "Runtime.evaluate",
    {
      expression: `document.querySelector('[role="textbox"]')?.textContent?.substring(0, 80) || 'empty'`,
      returnByValue: true,
    },
    { sessionId, timeoutMs: 5_000 }
  );
  console.error(`[tabbit] Textbox content: "${verify.value}"`);

  await cdp.send(
    "Runtime.evaluate",
    {
      expression: `
        (function() {
          const input = document.querySelector('[role="textbox"]');
          if (!input) return 'no textbox';
          input.focus();
          const enterEvent = new KeyboardEvent('keydown', {
            key: 'Enter',
            code: 'Enter',
            keyCode: 13,
            which: 13,
            bubbles: true,
            cancelable: true,
          });
          input.dispatchEvent(enterEvent);
          return 'Enter dispatched';
        })()
      `,
      returnByValue: true,
    },
    { sessionId, timeoutMs: 5_000 }
  );

  await sleep(1000);

  const { result: afterSend } = await cdp.send(
    "Runtime.evaluate",
    {
      expression: `document.querySelector('[role="textbox"]')?.textContent || 'empty'`,
      returnByValue: true,
    },
    { sessionId, timeoutMs: 5_000 }
  );

  if (afterSend.value && afterSend.value.length > 5) {
    console.error("[tabbit] Text still in input, trying send button click...");
    const { result: btnResult } = await cdp.send(
      "Runtime.evaluate",
      {
        expression: `
          (function() {
            const toolbar = document.querySelector('[class*="theme-input-toolbar"]');
            if (!toolbar) return 'no toolbar';
            const btns = toolbar.querySelectorAll('button');
            for (const btn of btns) {
              const svg = btn.querySelector('svg.lucide-arrow-up');
              if (svg && !btn.disabled) {
                btn.click();
                return 'clicked arrow-up button';
              }
            }
            const sendBtns = Array.from(btns).filter(btn => {
              const svg = btn.querySelector('svg');
              return svg && !btn.textContent.trim() && !btn.disabled;
            });
            if (sendBtns.length > 0) {
              sendBtns[sendBtns.length - 1].click();
              return 'clicked last svg button';
            }
            return 'no button';
          })()
        `,
        returnByValue: true,
      },
      { sessionId, timeoutMs: 5_000 }
    );
    console.error(`[tabbit] ${btnResult.value}`);
  }
}

async function waitForResponse(
  cdp: CdpConnection,
  sessionId: string,
  promptText: string
): Promise<string> {
  console.error("[tabbit] Waiting for AI response...");
  let lastText = "";
  let stableCount = 0;

  for (let i = 0; i < MAX_WAIT_POLLS; i++) {
    await sleep(POLL_INTERVAL_MS);

    try {
      const { result } = await cdp.send(
        "Runtime.evaluate",
        {
          expression: `
            (function() {
              const markdownEls = document.querySelectorAll('[class*="markdown"], [class*="prose"], [class*="message-content"], [class*="chat-message"]');
              if (markdownEls.length > 0) {
                const last = markdownEls[markdownEls.length - 1];
                const text = last.innerText || '';
                if (text.length > 5) return text;
              }
              const msgContainers = document.querySelectorAll('[class*="assistant"], [class*="response"], [class*="answer"], [data-role="assistant"]');
              if (msgContainers.length > 0) {
                const last = msgContainers[msgContainers.length - 1];
                const text = last.innerText || '';
                if (text.length > 5) return text;
              }
              const body = document.body.innerText;
              const idx = body.indexOf(${JSON.stringify(promptText)});
              if (idx >= 0) {
                const after = body.substring(idx + ${JSON.stringify(promptText)}.length).trim();
                return after.substring(0, 8000);
              }
              return '';
            })()
          `,
          returnByValue: true,
        },
        { sessionId, timeoutMs: 5_000 }
      );

      const text = result.value || "";
      if (text && text !== lastText && text.length > 10) {
        lastText = text;
        stableCount = 0;
        console.error(
          `[tabbit] Partial (${text.length} chars): ${text.substring(0, 60)}...`
        );
      } else if (text && text === lastText && text.length > 10) {
        stableCount++;
        if (stableCount >= STABILITY_POLLS) {
          return lastText;
        }
      }
    } catch {}

    if (i === MAX_WAIT_POLLS - 1) {
      console.error("[tabbit] Response wait timed out");
    }
  }

  return lastText;
}

async function checkLoginStatus(
  cdp: CdpConnection,
  sessionId: string
): Promise<{ loggedIn: boolean; isPro: boolean; userName: string }> {
  const { result } = await cdp.send(
    "Runtime.evaluate",
    {
      expression: `
        (function() {
          const body = document.body.innerText || '';
          const hasLogin = !body.includes('登录') || body.includes('会员');
          const isPro = body.includes('Pro') || body.includes('会员') || body.includes('VIP');
          const avatarBtn = document.querySelector('[class*="avatar"], [class*="user-info"], [data-testid="user"]');
          const userName = avatarBtn?.textContent?.trim() || '';
          return JSON.stringify({ loggedIn: hasLogin, isPro, userName });
        })()
      `,
      returnByValue: true,
    },
    { sessionId, timeoutMs: 5_000 }
  );

  try {
    return JSON.parse(result.value);
  } catch {
    return { loggedIn: false, isPro: false, userName: "" };
  }
}

async function main() {
  const args = parseArgs(process.argv);

  if (args.listModels) {
    console.log("Available models:");
    for (const m of MODEL_NAMES) {
      console.log(`  ${m}`);
    }
    return;
  }

  if (args.listSessions) {
    const sessions = listSessions();
    if (args.json) {
      console.log(JSON.stringify(sessions, null, 2));
    } else {
      for (const s of sessions) {
        console.log(
          `${s.sessionId} | model=${s.model} | msgs=${s.messages.length} | updated=${s.updatedAt}`
        );
      }
    }
    return;
  }

  const cdpPort = args.cdpPort ? parseInt(args.cdpPort as string, 10) : DEFAULT_CDP_PORT;
  const detected = autoDetectTabbitPaths();
  const tabbitExe = (args.tabbitExe as string) || DEFAULT_TABBIT_EXE || detected.exe;
  const userDataDir = (args.userDataDir as string) || DEFAULT_USER_DATA_DIR || detected.userData;

  const { cdp, launched } = await ensureCdpConnection(cdpPort, tabbitExe, userDataDir);

  try {
    if (args.login) {
      console.error("[tabbit] Tabbit launched and CDP ready. --login mode, exiting.");
      console.log(JSON.stringify({ status: "ready", cdpPort }));
      return;
    }

    let promptText = "";
    if (args.prompt) {
      promptText = args.prompt as string;
    } else if (args.promptfiles) {
      promptText = readPromptFromFiles(args.promptfiles as string);
    } else {
      console.error("Error: --prompt or --promptfiles is required");
      process.exit(1);
    }

    const { sessionId: cdpSessionId } = await findTabbitTarget(cdp);

    const loginStatus = await checkLoginStatus(cdp, cdpSessionId);
    if (!loginStatus.loggedIn) {
      console.error("[tabbit] Not logged in! Please log in to Tabbit first:");
      console.error("  1. Run with --login flag to open Tabbit");
      console.error("  2. Log in with your account in the browser");
      console.error("  3. Then run your prompt again");
      if (args.json) {
        console.log(JSON.stringify({ error: "not_logged_in", hint: "Run with --login to open Tabbit and log in" }));
      }
      process.exit(1);
    }
    if (!loginStatus.isPro) {
      console.error("[tabbit] Warning: Not a Pro member. Some models may be unavailable.");
    }
    console.error(`[tabbit] Logged in${loginStatus.isPro ? " (Pro)" : ""}${loginStatus.userName ? ` as ${loginStatus.userName}` : ""}`);

    const currentModel = await getCurrentModel(cdp, cdpSessionId);
    console.error(`[tabbit] Current model: ${currentModel}`);

    const targetModel = (args.model as string) || DEFAULT_MODEL;
    if (targetModel !== currentModel) {
      await changeModel(cdp, cdpSessionId, targetModel);
    }

    if (args.image) {
      await uploadImage(cdp, cdpSessionId, args.image as string);
    }

    let session: SessionData | null = null;
    if (args.sessionId) {
      session = loadSession(args.sessionId as string);
    }

    await sendPrompt(cdp, cdpSessionId, promptText);

    const rawResponse = await waitForResponse(cdp, cdpSessionId, promptText);
    const cleanedResponse = cleanResponseText(rawResponse, promptText);

    if (args.sessionId) {
      if (!session) {
        session = {
          sessionId: args.sessionId as string,
          model: targetModel,
          messages: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
      }
      session.messages.push({ role: "user", content: promptText });
      session.messages.push({ role: "assistant", content: cleanedResponse });
      saveSession(session);
    }

    if (args.json) {
      console.log(
        JSON.stringify(
          {
            response: cleanedResponse,
            model: targetModel,
            sessionId: (args.sessionId as string) || null,
            rawLength: rawResponse.length,
            cleanedLength: cleanedResponse.length,
          },
          null,
          2
        )
      );
    } else {
      console.log(cleanedResponse);
    }
  } finally {
    if (!launched) {
      cdp.close();
    }
  }
}

main().catch((e) => {
  console.error("Error:", e);
  process.exit(1);
});
