# Security and Privacy

## Data access

- The extension never enumerates account history or other conversations.
- It injects into the active tab only after the user invokes the toolbar action.
- The adapter reads the visible DOM of the currently open conversation.
- It does not inspect cookies, authentication tokens, hidden application state, browser databases or undocumented authenticated endpoints.

## Permissions

The manifest requests only:
- \`activeTab\`: temporary access to the tab selected by the user interaction.
- \`scripting\`: inject the bundled adapter after the action is invoked.

There are no host permissions, \`<all_urls>\`, \`downloads\`, \`cookies\`, \`history\`, \`webRequest\`, \`debugger\` or \`nativeMessaging\` permissions. The PDF is handed to Chrome through a Blob URL and a temporary anchor rather than \`chrome.downloads\`.

## Local processing

- No analytics, telemetry, tracking, advertising, cloud processing or external conversation requests are implemented.
- No remote fonts, runtime CDN dependencies or remote executable code are used.
- The PDF renderer and font files are copied from the locally installed pinned package into the unpacked extension build.
- Message batches use Chrome's local extension messaging channel.
- Images are embedded only from data URLs generated from images already loaded in the visible page. Original image URLs are not passed to PDFMake.
- Clickable hyperlinks may be written into the PDF, but the exporter does not visit or fetch them.

## Persistence and logs

Conversation messages, image data and generated PDF bytes stay in memory during the export. The extension does not write them to localStorage, sessionStorage, IndexedDB, chrome.storage, analytics, or logs. Closing the popup requests cancellation; the content-side collector restores the previous scroll position and discards its operation state.

Chrome's own download manager receives the PDF as the selected output. The extension does not keep a second stored copy.

## Rendering safety

Conversation markup is converted into plain strings and structured PDFMake definitions. The popup uses \`textContent\` for status and does not insert conversation-derived HTML. Hyperlinks are restricted to HTTP, HTTPS and mailto schemes. Images must be rasterized locally from a loaded DOM image or receive a visible omission notice.

## Dependency review

- Direct production dependency: \`pdfmake@0.3.16\`, MIT license.
- PDFMake was selected for its semantic document model and support for line wrapping, lists, tables, images, links, headers/footers and page numbering.
- The browser runtime and default font virtual filesystem are copied into the unpacked build; runtime CDN loading is not used.
- Transitive dependency lockfile review and npm audit remain release gates. A source audit is a regression check, not a formal security proof.

## Limitations

A no-network design reduces exposure but does not make software absolutely secure. The bundled library, browser runtime and ChatGPT page remain trust boundaries. ChatGPT DOM selectors are undocumented. The live download flow, real-page DOM and full packaged bundle have not yet been validated in an authenticated Chrome session.