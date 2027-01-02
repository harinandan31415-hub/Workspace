const ALLOWED_LINK_PROTOCOLS = new Set(["https:", "http:", "mailto:"]);

function safeLink(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return ALLOWED_LINK_PROTOCOLS.has(url.protocol) ? url.href : null;
  } catch { return null; }
}

function inlineContent(runs) {
  return (Array.isArray(runs) ? runs : []).map((run) => {
    const node = { text: String(run.text || "") };
    if (run.bold) node.bold = true;
    if (run.italic) node.italics = true;
    if (run.code) {
      node.font = "Roboto";
      node.color = "#8b3d12";
      node.background = "#f1f3f5";
    }
    const link = safeLink(run.link);
    if (link) {
      node.link = link;
      node.color = "#0969da";
      node.underline = true;
    }
    return node;
  });
}

function paragraphNode(runs) {
  return { text: inlineContent(runs), style: "body", margin: [0, 0, 0, 7] };
}

function listItemContent(itemBlocks) {
  const nodes = blocksToContent(itemBlocks);
  if (nodes.length === 1) return nodes[0];
  return { stack: nodes, margin: [0, 0, 0, 4] };
}

function blocksToContent(blocks) {
  const result = [];
  for (const block of Array.isArray(blocks) ? blocks : []) {
    if (!block || typeof block !== "object") {
      result.push({ text: "[Unsupported content block]", style: "notice" });
      continue;
    }
    switch (block.type) {
      case "paragraph":
        result.push(paragraphNode(block.runs));
        break;
      case "heading": {
        const level = Math.max(1, Math.min(6, Number(block.level) || 2));
        result.push({
          text: inlineContent(block.runs),
          style: level <= 2 ? "heading1" : "heading2",
          margin: [0, 10, 0, 5]
        });
        break;
      }
      case "code":
        result.push({
          stack: [
            ...(block.language ? [{ text: String(block.language).slice(0, 32), style: "codeLanguage" }] : []),
            {
              text: String(block.text || ""),
              style: "codeBlock",
              preserveLeadingSpaces: true,
              margin: [8, 7, 8, 7]
            }
          ],
          margin: [0, 3, 0, 9]
        });
        break;
      case "table": {
        const rows = Array.isArray(block.rows) ? block.rows : [];
        const body = rows.map((row, rowIndex) => row.map((cell) => ({
          text: inlineContent(cell),
          bold: rowIndex === 0,
          fontSize: 8,
          margin: [4, 4, 4, 4]
        })));
        if (body.length) {
          const columnCount = Math.max(1, ...body.map((row) => row.length));
          result.push({
            table: {
              headerRows: 1,
              widths: Array.from({ length: columnCount }, () => "*"),
              body: body.map((row) => row.length === columnCount
                ? row
                : row.concat(Array.from({ length: columnCount - row.length }, () => ({ text: "" }))))
            },
            layout: "lightHorizontalLines",
            dontBreakRows: false,
            margin: [0, 4, 0, 10]
          });
        }
        break;
      }
      case "list": {
        const items = (block.items || []).map(listItemContent);
        if (items.length) {
          result.push({
            [block.ordered ? "ol" : "ul"]: items,
            margin: [0, 2, 0, 9],
            markerColor: "#57606a"
          });
        }
        break;
      }
      case "quote":
        result.push({
          stack: blocksToContent(block.blocks),
          margin: [12, 4, 4, 9],
          color: "#57606a",
          italics: true
        });
        break;
      case "math":
        result.push({
          text: "Equation (source notation): " + String(block.tex || ""),
          style: "mathNotice"
        });
        break;
      case "image":
        if (typeof block.data === "string" && block.data.startsWith("data:image/")) {
          result.push({
            image: block.data,
            fit: [460, 320],
            alignment: "center",
            margin: [0, 5, 0, 9]
          });
          if (block.alt) result.push({ text: String(block.alt), style: "caption" });
        } else {
          result.push({ text: "[Image could not be embedded safely.]", style: "notice" });
        }
        break;
      case "notice":
        result.push({ text: String(block.text || "[Content unavailable]"), style: "notice" });
        break;
      case "divider":
        result.push({
          canvas: [{ type: "line", x1: 0, y1: 2, x2: 470, y2: 2, lineWidth: 0.5, lineColor: "#d0d7de" }],
          margin: [0, 5, 0, 9]
        });
        break;
      default:
        result.push({ text: "[Unsupported message content: " + String(block.type || "unknown") + "]", style: "notice" });
    }
  }
  return result;
}

export function verifyMessagesForPdf(messages, expectedIntegrity) {
  const errors = [];
  if (!Array.isArray(messages) || !messages.length) errors.push("NO_MESSAGES");
  const ids = new Set();
  let previous = Infinity;
  let users = 0;
  let assistants = 0;

  for (const message of Array.isArray(messages) ? messages : []) {
    if (!message || !["user", "assistant"].includes(message.role)) errors.push("UNKNOWN_ROLE");
    else if (message.role === "user") users += 1;
    else assistants += 1;

    if (!message.identity || ids.has(message.identity)) errors.push("DUPLICATE_OR_MISSING_IDENTITY");
    ids.add(message.identity);

    const position = message && typeof message.positionFromBottom === "number"
      ? message.positionFromBottom : NaN;
    if (!Number.isFinite(position) || position >= previous) errors.push("ORDER_INVALID");
    previous = position;

    if (!Array.isArray(message.blocks) || !message.blocks.length) errors.push("MESSAGE_BLOCKS_MISSING");
  }

  if (expectedIntegrity) {
    if (expectedIntegrity.ok !== true) errors.push("EXTRACTION_INTEGRITY_FAILED");
    if (expectedIntegrity.messageCount !== messages.length) errors.push("MESSAGE_COUNT_MISMATCH");
    if (expectedIntegrity.userMessages !== users) errors.push("USER_COUNT_MISMATCH");
    if (expectedIntegrity.assistantMessages !== assistants) errors.push("ASSISTANT_COUNT_MISMATCH");
    if (!expectedIntegrity.reachedBeginning || !expectedIntegrity.reachedEnd) errors.push("BOUNDARY_CHECK_FAILED");
    if (!expectedIntegrity.loadingResolved || expectedIntegrity.generationInProgress) errors.push("LOADING_CHECK_FAILED");
    if (!expectedIntegrity.scrollRestored) errors.push("SCROLL_RESTORE_CHECK_FAILED");
  }
  return { ok: errors.length === 0, errors: [...new Set(errors)], messageCount: messages?.length || 0, users, assistants };
}

export function buildDocumentDefinition(messages, metadata = {}, exportedAt = new Date()) {
  const integrity = verifyMessagesForPdf(messages, metadata.integrity);
  if (!integrity.ok) throw new Error("PDF generation blocked: " + integrity.errors.join(", "));

  const title = String(metadata.title || "ChatGPT Conversation").replace(/[\u0000-\u001f]/g, " ").slice(0, 180);
  const exportDate = exportedAt instanceof Date ? exportedAt : new Date(exportedAt);
  const dateText = Number.isNaN(exportDate.getTime()) ? new Date().toISOString() : exportDate.toISOString();
  const content = [
    { text: title, style: "documentTitle" },
    { text: "Exported " + dateText + " · " + integrity.messageCount + " messages", style: "documentMeta" },
    { text: " " }
  ];

  for (const message of messages) {
    content.push({
      text: message.role === "user" ? "You" : "ChatGPT",
      style: message.role === "user" ? "userLabel" : "assistantLabel",
      margin: [0, 11, 0, 5],
      keepWithNext: true
    });
    if (message.timestamp) content.push({ text: String(message.timestamp), style: "timestamp", margin: [0, 0, 0, 4] });
    content.push(...blocksToContent(message.blocks));
  }

  return {
    info: {
      title,
      author: "ChatGPT Conversation PDF Exporter",
      subject: "Conversation transcript",
      keywords: "ChatGPT, conversation, transcript"
    },
    pageSize: "A4",
    pageMargins: [42, 50, 42, 48],
    defaultStyle: { font: "Roboto", fontSize: 9, color: "#24292f", lineHeight: 1.28 },
    styles: {
      documentTitle: { fontSize: 20, bold: true, color: "#1f2328", margin: [0, 0, 0, 5] },
      documentMeta: { fontSize: 8, color: "#656d76", margin: [0, 0, 0, 13] },
      userLabel: { fontSize: 10, bold: true, color: "#0969da" },
      assistantLabel: { fontSize: 10, bold: true, color: "#1a7f37" },
      timestamp: { fontSize: 7, color: "#8c959f" },
      body: { fontSize: 9, lineHeight: 1.3 },
      heading1: { fontSize: 14, bold: true, color: "#1f2328" },
      heading2: { fontSize: 11, bold: true, color: "#24292f" },
      codeLanguage: { fontSize: 7, color: "#656d76", margin: [0, 0, 0, 3] },
      codeBlock: { fontSize: 7.4, color: "#24292f", fillColor: "#f6f8fa", lineHeight: 1.2 },
      caption: { fontSize: 7, italics: true, color: "#656d76", alignment: "center" },
      mathNotice: { fontSize: 8, color: "#57606a", italics: true, margin: [0, 4, 0, 8] },
      notice: { fontSize: 8, color: "#9a6700", italics: true, margin: [0, 3, 0, 7] }
    },
    header: () => ({
      text: "ChatGPT conversation transcript",
      alignment: "right",
      fontSize: 7,
      color: "#8c959f",
      margin: [42, 18, 42, 0]
    }),
    footer: (currentPage, pageCount) => ({
      columns: [
        { text: "Exported locally · " + dateText, fontSize: 7, color: "#8c959f" },
        { text: "Page " + currentPage + " of " + pageCount, alignment: "right", fontSize: 7, color: "#8c959f" }
      ],
      margin: [42, 0, 42, 18]
    }),
    content
  };
}

export function makePdfFilename(title, date = new Date()) {
  const safe = String(title || "ChatGPT Conversation")
    .normalize("NFKC")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
    .replace(/(?:^|\s)\.+(?=\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80) || "ChatGPT Conversation";
  const stamp = (date instanceof Date ? date : new Date(date)).toISOString().slice(0, 10);
  return safe + " - " + stamp + ".pdf";
}