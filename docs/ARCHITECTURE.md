# Architecture

## Runtime outline

1. The user clicks the extension toolbar icon while the current tab is a ChatGPT conversation. Chrome opens the extension popup, granting temporary active-tab access.
2. The popup checks the active-tab host and conversation URL, then injects one locally bundled adapter using \`chrome.scripting.executeScript\`.
3. The adapter discovers the visible conversation root and scroll container, saves the original scroll position and a stable anchor, then moves to the latest end.
4. A state-based loop waits for DOM and resize stability, captures the rendered messages, verifies overlap with the previous batch, and scrolls upward by a portion of the viewport.
5. Each newly captured older batch is sent locally to the popup; the popup prepends it to maintain chronological ordering.
6. The collector independently checks roles, identities, visual order, loading/generation state, both scroll boundaries, adjacent-batch overlap, resource bounds and scroll restoration.
7. The popup independently verifies message identities, order and counts, builds a document definition and generates the PDF using the locally bundled PDFMake browser build.
8. A Blob URL and temporary download anchor start the browser's normal download. The extension does not call the Chrome Downloads API.

## Modules

- \`src/content/chatgpt-adapter.js\`: replaceable adapter for ChatGPT DOM markers, scroll discovery, structured content capture, status checks and restoration.
- \`src/core/identity.js\`: identity-based overlapping-batch merge; repeated text is not a deduplication key.
- \`src/core/traversal.js\`: cancellation, state-based traversal, resource limits, batch streaming and cleanup.
- \`src/core/integrity.js\`: independent completeness and ordering checks.
- \`src/pdf/document.js\`: pure PDFMake document definition and an independent PDF-generation gate.
- \`src/content/agent-entry.js\`: injected page-side coordinator.
- \`extension/popup.js\`: one-click workflow, progress, cancellation, rendering and download.
- \`scripts/build.mjs\`: bundles both JavaScript entry points and copies PDFMake plus its font VFS into \`dist/\`.
- \`tests/unit/\` and \`tests/browser/\`: deterministic logic and virtualized-DOM tests.

## Message model

A normalized message contains its role, stable source identity when available, measured bottom-relative visual position, timestamp when present, structured content blocks, estimated byte count and a content signature. For pages without a stable source ID, role plus measured position is used. The collector rejects unstable identity or position evidence.

## Virtualized history strategy

The adapter uses MutationObserver and ResizeObserver to watch changes, measures the scroll container, waits for a stable state, captures all rendered/overscanned message nodes, and scrolls upward with a substantial overlap. It requires adjacent batch overlap and strictly descending bottom-relative message positions. A changed content signature under the same source identity is treated as a page mutation and fails the export.

The beginning and end checks use observable scroll boundaries, not hidden backend records. This is not an authoritative server-side expected-message count. If the UI does not render the entire history as a traversable scroll sequence, or if it omits earlier content without exposing a loading/error signal, the extension cannot prove completeness. A passing fixture run therefore does not prove live ChatGPT compatibility.

## Resource safeguards

Default ceilings are 50,000 messages, 64 MiB of estimated in-memory normalized content, 10,000 batches and 20 minutes. These values are safety ceilings rather than a promise that every transcript below them is exportable. Browser memory and complex media can impose lower practical limits. Exceeding any bound prevents PDF generation.

## PDF formatting

PDFMake 0.3.16 is pinned and bundled locally. It provides line wrapping, tables with repeated headers, lists, images, links, headers/footers and page numbers. Mathematical notation is preserved as source notation rather than typeset TeX. Unsupported media and unsafe/unavailable images receive explicit notices. Images are rasterized from already-loaded page images; cross-origin or otherwise inaccessible images receive placeholders.

## Compatibility boundary

The adapter uses semantic attributes observed in recent ChatGPT markup and older role markers as fallbacks. These site attributes are undocumented and may change. The browser fixture suite tests the adapter contract, not the live ChatGPT site. An authorized real-session smoke test remains necessary before claiming live compatibility.