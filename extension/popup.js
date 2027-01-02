import { buildDocumentDefinition, makePdfFilename, verifyMessagesForPdf } from "../src/pdf/document.js";

const statusElement = document.getElementById("status");
const detailElement = document.getElementById("detail");
const progressElement = document.getElementById("progress");
const cancelButton = document.getElementById("cancel");

const jobId = crypto.randomUUID();
let tabId = null;
let finished = false;
let cancelling = false;
let generatingPdf = false;
let messages = [];
let receivedBatches = 0;
let integrityReport = null;
let metadata = {};
let objectUrl = null;

function setStatus(status, detail = "", progress = null) {
  statusElement.textContent = status;
  detailElement.textContent = detail;
  if (progress === null) {
    progressElement.hidden = true;
  } else {
    progressElement.hidden = false;
    progressElement.max = Math.max(1, Number(progress.max || 1));
    progressElement.value = Math.min(progressElement.max, Number(progress.value || 0));
  }
}

function clearConversation() {
  for (const message of messages) {
    if (message && Array.isArray(message.blocks)) {
      for (const block of message.blocks) {
        if (block && typeof block.data === "string" && block.data.startsWith("data:image/")) block.data = "";
      }
      message.blocks.length = 0;
    }
  }
  messages.length = 0;
  messages = [];
  integrityReport = null;
  metadata = {};
}

function fail(message) {
  finished = true;
  generatingPdf = false;
  cancelButton.disabled = true;
  setStatus("Export failed", message);
  clearConversation();
}

function cancelCompleted() {
  finished = true;
  generatingPdf = false;
  cancelButton.disabled = true;
  setStatus("Export cancelled", "No PDF was created. The page adapter has restored the original conversation position.");
  clearConversation();
}

async function cancelExport() {
  if (finished || generatingPdf || cancelling) return;
  cancelling = true;
  cancelButton.disabled = true;
  setStatus("Cancelling export…", "Restoring the conversation's original scroll position.");
  if (tabId !== null) {
    try {
      await chrome.tabs.sendMessage(tabId, { type: "CGE_CANCEL", jobId });
    } catch { /* The page script may already have stopped. */ }
  }
}

function supportedChatGPTTab(tab) {
  try {
    const url = new URL(tab.url || "");
    if (url.protocol !== "https:" || !["chatgpt.com", "chat.openai.com"].includes(url.hostname)) return false;
    return /\/(c|g)\//.test(url.pathname) || url.pathname.includes("/share/");
  } catch { return false; }
}

async function startExport() {
  try {
    setStatus("Detecting conversation", "Checking the active ChatGPT tab…");
    const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const tab = tabs[0];
    if (!tab || !Number.isInteger(tab.id)) {
      fail("The active browser tab could not be accessed.");
      return;
    }
    if (!supportedChatGPTTab(tab)) {
      fail("Open a conversation on chatgpt.com or chat.openai.com, then click the extension icon.");
      return;
    }
    tabId = tab.id;

    setStatus("Preparing extraction", "Injecting the local page adapter…");
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content/agent.js"]
    });
    await chrome.tabs.sendMessage(tabId, { type: "CGE_START", jobId });
    setStatus("Loading conversation history", "The page adapter is checking the newest messages and loading state.");
  } catch {
    fail("Chrome could not start the export. Check that the active tab is a supported ChatGPT conversation.");
  }
}

async function generatePdf(report, suppliedMetadata) {
  generatingPdf = true;
  cancelButton.disabled = true;
  integrityReport = report;
  metadata = suppliedMetadata || {};

  const verification = verifyMessagesForPdf(messages, integrityReport);
  if (!verification.ok) {
    fail("The independent PDF gate rejected this transcript: " + verification.errors.join(", ") + ". No PDF was created.");
    return;
  }

  try {
    setStatus("Generating PDF", "Formatting " + verification.messageCount + " messages locally…");
    const definition = buildDocumentDefinition(messages, {
      title: metadata.title || "ChatGPT Conversation",
      integrity: integrityReport
    }, new Date());
    const blob = await window.pdfMake.createPdf(definition).getBlob();
    if (cancelling || finished) {
      cancelCompleted();
      return;
    }
    if (!(blob instanceof Blob) || blob.size < 100) {
      fail("The PDF renderer returned an empty or invalid document.");
      return;
    }

    objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = makePdfFilename(metadata.title || "ChatGPT Conversation");
    link.rel = "noopener";
    link.style.display = "none";
    document.body.append(link);
    link.click();
    link.remove();

    finished = true;
    setStatus("Export completed", verification.messageCount + " messages verified. Chrome's download should now contain one PDF.");
    cancelButton.textContent = "Close";
    cancelButton.disabled = false;
    clearConversation();
    window.setTimeout(() => {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        objectUrl = null;
      }
    }, 60000);
  } catch {
    fail("The local PDF renderer failed. No completed export is available.");
  } finally {
    generatingPdf = false;
  }
}

chrome.runtime.onMessage.addListener((message, sender) => {
  if (!message || message.jobId !== jobId || sender.tab?.id !== tabId) return;
  if (message.type === "CGE_PROGRESS") {
    const phases = {
      detecting: "Detecting conversation",
      "loading-history": "Loading conversation history",
      extracting: "Extracting messages",
      verified: "Verifying completeness"
    };
    const users = Number(message.users || 0);
    const assistants = Number(message.assistants || 0);
    setStatus(phases[message.phase] || "Processing conversation",
      (users + assistants) + " messages captured · " + Number(message.batches || 0) + " batches processed");
  } else if (message.type === "CGE_BATCH") {
    if (!Array.isArray(message.messages) || message.messages.some((item) => !item || typeof item !== "object")) {
      fail("The page adapter returned an invalid message batch.");
      return;
    }
    messages = message.messages.concat(messages);
    receivedBatches += 1;
    const users = messages.filter((item) => item.role === "user").length;
    const assistants = messages.length - users;
    setStatus("Extracting messages",
      messages.length + " messages captured (" + users + " user · " + assistants + " assistant) across " + receivedBatches + " batches");
  } else if (message.type === "CGE_COMPLETE") {
    if (finished || cancelling) return;
    void generatePdf(message.integrity || {}, message.metadata || {});
  } else if (message.type === "CGE_ERROR") {
    if (message.code === "CANCELLED" || cancelling) cancelCompleted();
    else fail(message.message || "The extraction adapter reported an error. No PDF was created.");
  }
});

cancelButton.addEventListener("click", () => {
  if (finished) {
    window.close();
    return;
  }
  void cancelExport();
});

window.addEventListener("pagehide", () => {
  if (!finished && tabId !== null) {
    try { void chrome.tabs.sendMessage(tabId, { type: "CGE_CANCEL", jobId }); }
    catch { /* Closing the popup must not block the browser. */ }
  }
  clearConversation();
  if (objectUrl) URL.revokeObjectURL(objectUrl);
});

void startExport();