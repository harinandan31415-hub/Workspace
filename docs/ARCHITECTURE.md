# Architecture

## Runtime outline

1. The user opens a ChatGPT conversation and clicks the extension toolbar icon. Chrome opens the extension popup, granting the temporary active-tab access associated with the user gesture.
2. The popup verifies the active tab host and conversation URL, then injects one bundled adapter with \`chrome.scripting.executeScript\`.
3. The adapter identifies the visible conversation root and its scroll container, records the original position and an anchor, then moves to the newest end.
4. A state-based loop waits for DOM stability, captures the currently rendered messages, checks overlap with the previous batch, and moves upward with a deliberate overlap. It does not rely on a single DOM snapshot or an arbitrary fixed sleep.
5. Each newly captured older batch is streamed to the popup. The popup prepends it, retaining chronological order.
6. The collector independently checks role, identity, visual order, loading/generation state, both scroll boundaries, batch overlap, resource bounds and successful scroll restoration.
7. Only after the collector reports a valid integrity result does the popup independently re-check message identities, order and counts, build the document definition and generate the PDF with the bundled PDFMake browser build.
8. A Blob URL plus a temporary download anchor starts the normal browser download. The extension does not call the Chrome Downloads API.

## Modules

- \`src/content/chatgpt-adapter.js\`: replaceable adapter for current ChatGPT DOM markers, scroll discovery, formatting capture, status checks and restoration.
- \`src/core/identity.js\`: identity-based overlap merge; identical text is not a deduplication key.
- \`src/core/traversal.js\`: cancellation, state-based traversal, resource limits, streaming batches and cleanup.
- \`src/core/integrity.js\`: independent completeness and ordering checks.
- \`src/pdf/document.js\`: pure PDFMake document definition and a second PDF-generation integrity gate.
- \`src/content/agent-entry.js\`: injected content-side coordinator.
- \`extension/popup.js\`: one-click workflow, progress, cancellation, PDF generation and download.
- \`scripts/build.mjs\`: bundles the adapter and copies the locally installed PDFMake browser runtime and fonts into \`dist/\`.
- \`tests/unit/\` and \`tests/browser/\`: deterministic logic and virtualized-DOM tests.

## Message model

Every normalized message includes role, stable source identity when available, measured bottom-relative visual position, timestamp where present, structured content blocks, an estimated byte count and a content signature. For legacy pages without stable IDs, a role plus measured position is used. The collector rejects unstable identity or position evidence.

## Virtualized history strategy

The adapter observes DOM mutations and resize events, measures the scroll container, waits for a stable state, captures every visible/overscanned message, and scrolls upward by a fraction of viewport height to preserve batch overlap. It requires adjacent batch overlap and strictly descending bottom-relative message positions. Repeated text is retained when its identity differs. A changed signature under the same identity is treated as a page mutation and causes a fail-closed error.

The first and last boundary checks are observable scroll-position checks. They do not grant access to hidden messages or backend history. If the site's visible UI does not expose the full transcript through scrollable rendered history, the extension cannot prove completeness and must fail.

## Resource safeguards

Default guardrails are 50,000 messages, 64 MiB of estimated in-memory normalized content, 10,000 batches and 20 minutes. These are safety ceilings, not a guarantee that every conversation up to those figures is exportable. If any limit is crossed, no PDF is generated. Browser memory and the complexity of a page's rendered content can impose lower practical limits.

## PDF formatting

PDFMake 0.3.16 is pinned and bundled locally. It supports page layouts, line wrapping, links, images, lists, tables with repeating headers, headers/footers and page numbering. Math is included as source notation rather than rendered TeX; unsupported media and unsafe or unavailable images receive explicit notices. Image content is rasterized from the already-loaded visible image via a canvas; a cross-origin or otherwise inaccessible image is represented by a placeholder.

## Compatibility boundary

The adapter uses semantic attributes observed in current ChatGPT markup and older role markers as fallbacks. Those page attributes are undocumented and can change at any time. The browser fixture tests verify the adapter's defined contract, not the live ChatGPT site. A real authorized ChatGPT smoke test is still required before live compatibility can be claimed.