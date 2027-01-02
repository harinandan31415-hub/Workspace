# Security and Privacy

## Data access

- The extension does not inspect the user's account history or enumerate conversations.
- It only injects into the active tab after the user invokes the toolbar action.
- The adapter reads user-visible DOM content in the currently open conversation.
- It does not read cookies, authentication tokens, hidden application state, browser databases or undocumented authenticated endpoints.

## Permissions

The manifest requests only:
- \`activeTab\`: temporary access to the tab selected by the user interaction.
- \`scripting\`: inject the adapter bundle after the action is invoked.

It does not declare host permissions, \`<all_urls>\`, \`downloads\`, \`cookies\`, \`history\`, \`webRequest\`, \`debugger\` or \`nativeMessaging\`. The PDF download uses a Blob URL and an anchor in the extension popup rather than \`chrome.downloads\`.

## Local processing

- No analytics, telemetry, tracking, advertising, cloud processing or external conversation requests are implemented.
- No remote fonts, runtime CDN dependencies or remote executable code are used.
- The PDF renderer and font files are copied from the locally installed pinned package into the unpacked build.
- Message batches move from the page-side adapter to the extension popup through Chrome's local extension messaging.
- PDF images are embedded only as data URLs created from images already loaded and visible in the page. Their original URLs are not inserted into the PDF renderer.
- Clickable hyperlinks may be present in the PDF, but the exporter does not visit or fetch them.

## Persistence and logs

Conversation messages, image data and generated PDF bytes are held in memory during the export. The extension does not write them to localStorage, sessionStorage, IndexedDB, chrome.storage, files, analytics or logs. Closing the popup requests cancellation; the content-side collector restores the prior scroll position and drops its operation state.

Chrome's own download manager receives the PDF as the user-selected output. The extension does not keep a second stored copy.

## Rendering safety

Message content is transformed into plain strings and structured PDFMake definitions. The popup uses \`textContent\` for user-facing status and never inserts conversation-derived HTML. Hyperlinks are restricted to HTTP, HTTPS and mailto schemes. Images must be successfully rasterized from an already loaded DOM image or receive a visible omission notice.

## Dependency review

- Production dependency: \`pdfmake@0.3.16\`, MIT license.
- PDFMake is selected for its semantic document model and support for line wrapping, lists, tables, images, links, headers/footers and page numbering.
- It is bundled locally; no runtime network loader is used.
- A full transitive dependency audit, lockfile review and packaged-bundle scan are still required before release. The build currently pins the top-level PDFMake version and uses npm's resolved dependency tree.

## Limitations

A no-network design reduces exposure but does not make code absolutely secure. The bundled library, Chrome runtime, ChatGPT page and browser environment remain trust boundaries. ChatGPT's DOM selectors are undocumented. The source audit is a useful regression check, not a formal security proof. Real-browser review and a dependency audit remain required before completion.