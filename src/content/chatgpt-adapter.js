import { ExtractionError } from "../core/errors.js";
import { messageIdentity } from "../core/identity.js";

const ROLE_SELECTOR = [
  '[data-conversation-role="user"]',
  '[data-conversation-role="assistant"]',
  '[data-message-author-role="user"]',
  '[data-message-author-role="assistant"]',
  '[data-chatgpt-search-unit-key$=":user"]',
  '[data-chatgpt-search-unit-key$=":assistant"]'
].join(",");

const TURN_SELECTOR = '[data-turn-key], [data-testid^="conversation-turn-"]';

function safeQueryAll(root, selector) {
  try {
    return Array.from(root.querySelectorAll(selector));
  } catch {
    return [];
  }
}

function isDisplayed(element, win) {
  if (!element || element.nodeType !== 1 || element.getAttribute("aria-hidden") === "true") return false;
  const style = win.getComputedStyle(element);
  if (style.display === "none" || style.visibility === "hidden") return false;
  return true;
}

function roleOf(element) {
  const role = element.getAttribute("data-conversation-role")
    || element.getAttribute("data-message-author-role");
  if (role === "user" || role === "assistant") return role;
  const unitKey = element.getAttribute("data-chatgpt-search-unit-key") || "";
  const suffix = unitKey.match(/:(user|assistant)$/);
  return suffix ? suffix[1] : null;
}

function discoverRoot(doc) {
  const modern = doc.querySelector('[data-thread-find-target="conversation"]');
  if (modern) return modern;
  const main = doc.querySelector("main");
  if (main && main.querySelector(TURN_SELECTOR)) return main;
  if (main && main.querySelector(ROLE_SELECTOR)) return main;
  throw new ExtractionError("CONVERSATION_NOT_FOUND", "Open a ChatGPT conversation before using this extension.");
}

function findScroller(root, doc, win) {
  let current = root;
  while (current && current !== doc.body && current !== doc.documentElement) {
    const style = win.getComputedStyle(current);
    const scrollable = /(auto|scroll|overlay)/.test(style.overflowY)
      && current.scrollHeight > current.clientHeight + 2;
    if (scrollable) return current;
    current = current.parentElement;
  }
  const scrollingElement = doc.scrollingElement || doc.documentElement;
  if (scrollingElement && scrollingElement.scrollHeight > scrollingElement.clientHeight + 2) {
    return scrollingElement;
  }
  throw new ExtractionError("SCROLLER_NOT_FOUND", "The conversation scroll area could not be identified safely.");
}

function findTurn(element) {
  if (typeof element.closest !== "function") return null;
  return element.closest(TURN_SELECTOR);
}

function sourceIdentifier(element, turn, role, roleIndex) {
  const direct = element.getAttribute("data-message-id")
    || element.getAttribute("data-turn-id")
    || element.getAttribute("data-chatgpt-search-unit-key");
  const turnId = turn && (turn.getAttribute("data-turn-key") || turn.getAttribute("data-testid"));
  const raw = direct || turnId;
  return raw ? String(raw) + ":" + role + ":" + roleIndex : null;
}

function contentElement(element, role) {
  if (role === "user") {
    return element.querySelector('[data-user-message-bubble="true"]') || element;
  }
  return element.querySelector('[data-markdown-text-style="assistant-message"]')
    || element.querySelector(".markdown")
    || element;
}

function safeLink(href, doc) {
  if (!href) return null;
  try {
    const url = new URL(href, doc.location.href);
    return ["https:", "http:", "mailto:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function inlineRuns(node, inherited = {}, doc) {
  const runs = [];
  const visit = (child, marks) => {
    if (child.nodeType === 3) {
      const text = child.nodeValue.replace(/[\\t\\r\\n ]+/g, " ");
      if (text) runs.push({ text, ...marks });
      return;
    }
    if (child.nodeType !== 1) return;
    const element = child;
    const tag = element.tagName.toLowerCase();
    if (["button", "script", "style", "svg", "nav", "form", "textarea"].includes(tag)) return;
    if (element.getAttribute("aria-hidden") === "true") return;
    if (tag === "br") {
      runs.push({ text: "\\n", ...marks });
      return;
    }
    if (tag === "img") {
      const alt = element.getAttribute("alt") || "image";
      runs.push({ text: "[Image: " + alt + "]", ...marks, unsupported: true });
      return;
    }
    const next = { ...marks };
    if (tag === "strong" || tag === "b") next.bold = true;
    if (tag === "em" || tag === "i") next.italic = true;
    if (tag === "code") next.code = true;
    if (tag === "a") {
      const link = safeLink(element.getAttribute("href"), doc);
      if (link) next.link = link;
    }
    for (const grandchild of Array.from(element.childNodes)) visit(grandchild, next);
  };
  for (const child of Array.from(node.childNodes || [])) visit(child, inherited);
  return runs;
}

function plainRuns(runs) {
  return runs.map((run) => run.text).join("").trim();
}

function extractMath(element) {
  const annotation = element.querySelector('annotation[encoding="application/x-tex"], annotation[encoding="application/tex"]');
  if (annotation && annotation.textContent.trim()) return annotation.textContent.trim();
  const aria = element.getAttribute("aria-label");
  return aria && /math|equation|formula/i.test(aria) ? aria : null;
}

function captureImage(element, doc) {
  if (!element.complete || !element.naturalWidth || !element.naturalHeight) return null;
  const limit = 1800;
  const scale = Math.min(1, limit / Math.max(element.naturalWidth, element.naturalHeight));
  const canvas = doc.createElement("canvas");
  canvas.width = Math.max(1, Math.round(element.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(element.naturalHeight * scale));
  try {
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(element, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  } catch {
    return null;
  }
}

function extractBlocks(root, doc) {
  const blocks = [];
  let paragraph = [];

  const flushParagraph = () => {
    const meaningful = plainRuns(paragraph);
    if (meaningful) blocks.push({ type: "paragraph", runs: paragraph });
    paragraph = [];
  };

  const processBlock = (element) => {
    const tag = element.tagName.toLowerCase();
    if (["button", "script", "style", "svg", "nav", "form", "textarea", "input"].includes(tag)) return;
    if (element.getAttribute("aria-hidden") === "true") return;

    if (tag === "pre") {
      flushParagraph();
      const codeNode = element.querySelector("code");
      const className = (codeNode && codeNode.className) || element.className || "";
      const language = String(className).match(/language-([a-z0-9+#.-]+)/i);
      blocks.push({
        type: "code",
        language: language ? language[1] : null,
        text: (codeNode || element).textContent.replace(/\\r\\n?/g, "\\n")
      });
      return;
    }
    if (/^h[1-6]$/.test(tag)) {
      flushParagraph();
      blocks.push({ type: "heading", level: Number(tag.slice(1)), runs: inlineRuns(element, {}, doc) });
      return;
    }
    if (tag === "table") {
      flushParagraph();
      const rows = safeQueryAll(element, "tr").map((row) =>
        Array.from(row.children).filter((cell) => ["TD", "TH"].includes(cell.tagName)).map((cell) => inlineRuns(cell, {}, doc))
      ).filter((row) => row.length);
      if (rows.length) blocks.push({ type: "table", rows });
      return;
    }
    if (tag === "ul" || tag === "ol") {
      flushParagraph();
      const items = Array.from(element.children).filter((child) => child.tagName === "LI")
        .map((item) => extractBlocks(item, doc));
      blocks.push({ type: "list", ordered: tag === "ol", items });
      return;
    }
    if (tag === "blockquote") {
      flushParagraph();
      blocks.push({ type: "quote", blocks: extractBlocks(element, doc) });
      return;
    }
    if (tag === "img") {
      flushParagraph();
      const data = captureImage(element, doc);
      blocks.push(data
        ? { type: "image", data, alt: element.getAttribute("alt") || "" }
        : { type: "notice", text: "[Image could not be embedded from the content already loaded in this page.]" });
      return;
    }
    if (tag === "math" || element.classList.contains("katex-display") || element.querySelector("annotation[encoding='application/x-tex']")) {
      const tex = extractMath(element);
      if (tex) {
        flushParagraph();
        blocks.push({ type: "math", tex });
        return;
      }
    }
    if (tag === "hr") {
      flushParagraph();
      blocks.push({ type: "divider" });
      return;
    }

    const blockChildren = Array.from(element.children).some((child) =>
      /^(P|DIV|SECTION|ARTICLE|H[1-6]|PRE|TABLE|UL|OL|BLOCKQUOTE|FIGURE)$/.test(child.tagName)
    );
    if (blockChildren) {
      flushParagraph();
      for (const child of Array.from(element.childNodes)) {
        if (child.nodeType === 3 && child.nodeValue.trim()) paragraph.push({ text: child.nodeValue.replace(/[\\t\\r\\n ]+/g, " ") });
        else if (child.nodeType === 1) processBlock(child);
      }
      flushParagraph();
      return;
    }

    paragraph.push(...inlineRuns(element, {}, doc));
  };

  for (const child of Array.from(root.childNodes || [])) {
    if (child.nodeType === 3) {
      const text = child.nodeValue.replace(/[\\t\\r\\n ]+/g, " ");
      if (text.trim()) paragraph.push({ text });
    } else if (child.nodeType === 1) {
      processBlock(child);
    }
  }
  flushParagraph();
  return blocks;
}

function visibleMessageElements(root, win) {
  const wrappers = [];
  if (root.matches && root.matches(TURN_SELECTOR)) wrappers.push(root);
  wrappers.push(...safeQueryAll(root, TURN_SELECTOR));
  const results = [];
  const seen = new Set();
  const appendRoleChildren = (scope) => {
    const candidates = [];
    if (roleOf(scope)) candidates.push(scope);
    candidates.push(...safeQueryAll(scope, ROLE_SELECTOR));
    for (const candidate of candidates) {
      if (seen.has(candidate) || !isDisplayed(candidate, win)) continue;
      const nested = safeQueryAll(candidate, ROLE_SELECTOR).some((child) => child !== candidate && roleOf(child));
      if (nested) continue;
      if (!candidate.textContent.trim() && !candidate.querySelector("img,table,pre,math")) continue;
      seen.add(candidate);
      results.push(candidate);
    }
  };

  if (wrappers.length) {
    for (const wrapper of wrappers) appendRoleChildren(wrapper);
  } else {
    appendRoleChildren(root);
  }

  if (!results.length) {
    const fallbacks = [
      ['[data-user-message-bubble="true"]', "user"],
      ['[data-markdown-text-style="assistant-message"]', "assistant"]
    ];
    for (const [selector, role] of fallbacks) {
      for (const element of safeQueryAll(root, selector)) {
        const owner = element.closest(TURN_SELECTOR) || element;
        if (!seen.has(owner) && isDisplayed(element, win)) {
          seen.add(owner);
          results.push(owner);
        }
        owner.__cgeFallbackRole = role;
      }
    }
  }
  return results.sort((a, b) => {
    const relation = a.compareDocumentPosition(b);
    return relation & 2 ? 1 : relation & 4 ? -1 : 0;
  });
}

function timestampFor(element) {
  const time = element.querySelector("time[datetime]") || element.closest("time[datetime]");
  if (!time) return null;
  const value = time.getAttribute("datetime");
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : value;
}

function findAnchor(root, container, win) {
  const containerRect = container.getBoundingClientRect();
  const messages = visibleMessageElements(root, win);
  const anchor = messages.find((message) => {
    const rect = message.getBoundingClientRect();
    return rect.bottom >= containerRect.top && rect.top <= containerRect.bottom;
  });
  if (!anchor) return null;
  const turn = findTurn(anchor);
  const attribute = anchor.hasAttribute("data-message-id") ? "data-message-id"
    : anchor.hasAttribute("data-turn-key") ? "data-turn-key"
      : turn && turn.hasAttribute("data-turn-key") ? "data-turn-key" : null;
  const value = attribute ? (anchor.getAttribute(attribute) || (turn && turn.getAttribute(attribute))) : null;
  return value ? { attribute, value, top: anchor.getBoundingClientRect().top - containerRect.top } : null;
}

export function createChatGPTAdapter({ doc = document, win = window } = {}) {
  const root = discoverRoot(doc);
  const container = findScroller(root, doc, win);
  let observer = null;
  let resizeObserver = null;
  let lastChangeAt = Date.now();

  const noteChange = () => { lastChangeAt = Date.now(); };
  const ensureObservers = () => {
    if (observer) return;
    observer = new MutationObserver(noteChange);
    observer.observe(root, { childList: true, subtree: true, characterData: true, attributes: true });
    if (typeof ResizeObserver === "function") {
      resizeObserver = new ResizeObserver(noteChange);
      resizeObserver.observe(container);
      resizeObserver.observe(root);
    }
  };

  const position = () => {
    const top = Number(container.scrollTop || 0);
    const max = Math.max(0, Number(container.scrollHeight || 0) - Number(container.clientHeight || 0));
    return {
      top,
      max,
      clientHeight: Number(container.clientHeight || 0),
      atStart: top <= 3,
      atEnd: top >= max - 3
    };
  };

  const stopGeneration = () => {
    const buttons = safeQueryAll(doc, "button");
    return buttons.some((button) => {
      if (!isDisplayed(button, win)) return false;
      const label = (button.getAttribute("aria-label") || "") + " " + (button.getAttribute("data-testid") || "") + " " + button.textContent;
      return /stop[- ]?(generating|streaming|response)|stop response/i.test(label);
    });
  };

  const loadingState = () => {
    const selectors = [
      '[aria-busy="true"]',
      '[data-is-streaming="true"]',
      '[data-testid*="skeleton"]',
      '[data-testid*="loading-indicator"]'
    ];
    return selectors.some((selector) => Boolean(root.querySelector(selector)));
  };

  const capture = () => {
    const elements = visibleMessageElements(root, win);
    const roleCounts = new Map();
    const messages = [];
    const containerRect = container.getBoundingClientRect();
    const scrollHeight = Number(container.scrollHeight || 0);
    const scrollTop = Number(container.scrollTop || 0);

    for (const element of elements) {
      const fallback = element.__cgeFallbackRole;
      const role = roleOf(element) || fallback;
      if (role !== "user" && role !== "assistant") continue;
      const turn = findTurn(element);
      const roleIndexKey = (turn || root) + ":" + role;
      const roleIndex = roleCounts.get(roleIndexKey) || 0;
      roleCounts.set(roleIndexKey, roleIndex + 1);
      const content = contentElement(element, role);
      const blocks = extractBlocks(content, doc);
      if (!blocks.length) {
        const plain = content.textContent.trim();
        if (plain) blocks.push({ type: "paragraph", runs: [{ text: plain }] });
      }
      const rect = content.getBoundingClientRect();
      const topInContainer = rect.top - containerRect.top;
      const bottomDistance = scrollHeight - scrollTop - topInContainer;
      const sourceId = sourceIdentifier(element, turn, role, roleIndex);
      const message = {
        role,
        sourceId,
        positionFromBottom: Number.isFinite(bottomDistance) ? bottomDistance : null,
        timestamp: timestampFor(element),
        blocks,
        contentBlockCount: blocks.length,
        estimatedBytes: 0
      };
      message.text = blocks.map((block) => {
        if (block.type === "paragraph" || block.type === "heading") return plainRuns(block.runs || []);
        if (block.type === "code") return block.text;
        if (block.type === "math") return block.tex;
        if (block.type === "table") return block.rows.map((row) => row.map(plainRuns).join(" | ")).join("\\n");
        if (block.type === "list") return block.items.map((items) => items.map((item) => item.type === "paragraph" ? plainRuns(item.runs) : "").join(" ")).join("\\n");
        return block.text || block.alt || block.type;
      }).join("\\n");
      message.signature = role + "|" + JSON.stringify(blocks);
      message.estimatedBytes = JSON.stringify(message).length * 2;
      message.identity = messageIdentity(message);
      messages.push(message);
    }

    for (let index = 1; index < messages.length; index += 1) {
      const previous = Number(messages[index - 1].positionFromBottom);
      const current = Number(messages[index].positionFromBottom);
      if (Number.isFinite(previous) && Number.isFinite(current) && previous <= current + 1) {
        throw new ExtractionError("BATCH_ORDER_INVALID", "The page returned messages in an inconsistent visual order.");
      }
    }
    return { messages, loading: loadingState() };
  };

  return {
    async begin() {
      ensureObservers();
      const initial = {
        top: Number(container.scrollTop || 0),
        scrollHeight: Number(container.scrollHeight || 0),
        clientHeight: Number(container.clientHeight || 0),
        anchor: findAnchor(root, container, win)
      };
      return initial;
    },
    async moveToEnd() {
      container.scrollTop = Math.max(0, container.scrollHeight - container.clientHeight);
      noteChange();
    },
    async waitForStable({ signal, timeoutMs = 12000 } = {}) {
      ensureObservers();
      const started = Date.now();
      let previous = null;
      let stableSamples = 0;
      while (true) {
        if (signal && signal.aborted) throw new ExtractionError("CANCELLED", "Export cancelled.");
        const current = [
          container.scrollTop,
          container.scrollHeight,
          container.clientHeight,
          safeQueryAll(root, TURN_SELECTOR).length,
          safeQueryAll(root, ROLE_SELECTOR).length
        ].join(":");
        stableSamples = current === previous && Date.now() - lastChangeAt >= 350 ? stableSamples + 1 : 0;
        previous = current;
        if (stableSamples >= 3) return;
        if (Date.now() - started > timeoutMs) {
          throw new ExtractionError("LOAD_TIMEOUT", "ChatGPT did not finish loading a stable conversation section.");
        }
        await new Promise((resolve) => win.setTimeout(resolve, 45));
      }
    },
    async getPosition() {
      return position();
    },
    async getStatus() {
      const generating = stopGeneration();
      const loading = loadingState();
      return { generating, loading, unresolvedContent: false };
    },
    async captureBatch() {
      return capture();
    },
    async scrollOlder(distance) {
      const before = container.scrollTop;
      container.scrollTop = Math.max(0, before - distance);
      noteChange();
    },
    async restore(initial) {
      const heightDelta = Math.max(0, container.scrollHeight - initial.scrollHeight);
      const max = Math.max(0, container.scrollHeight - container.clientHeight);
      const target = Math.min(max, Math.max(0, initial.top + heightDelta));
      container.scrollTop = target;
      noteChange();
      await this.waitForStable({ timeoutMs: 6000 });

      if (initial.anchor) {
        const selector = "[" + initial.anchor.attribute + "]";
        const candidates = safeQueryAll(root, selector);
        const anchor = candidates.find((element) => element.getAttribute(initial.anchor.attribute) === initial.anchor.value);
        if (anchor) {
          const currentTop = anchor.getBoundingClientRect().top - container.getBoundingClientRect().top;
          container.scrollTop = Math.min(max, Math.max(0, container.scrollTop + currentTop - initial.anchor.top));
          noteChange();
          await this.waitForStable({ timeoutMs: 6000 });
          const restoredTop = anchor.getBoundingClientRect().top - container.getBoundingClientRect().top;
          return { ok: Math.abs(restoredTop - initial.anchor.top) <= 8, method: "anchor" };
        }
      }
      const actual = Number(container.scrollTop || 0);
      return { ok: Math.abs(actual - target) <= 4 || (actual === 0 && target === 0), method: "height-delta" };
    }
  };
}

export function isSupportedChatGPTUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return false;
    if (!["chatgpt.com", "chat.openai.com"].includes(url.hostname)) return false;
    return /\\/(c|g)\\//.test(url.pathname) || url.pathname.includes("/share/");
  } catch {
    return false;
  }
}