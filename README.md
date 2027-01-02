# ChatGPT Complete Conversation Exporter

A privacy-focused Chrome Manifest V3 extension for exporting the currently open ChatGPT conversation to one PDF.

## Current status

The project is under active development. The extraction engine, completeness gates, popup, and local PDF renderer are being developed separately. Mock browser tests are not proof of compatibility with the live ChatGPT site.

## Development

Requirements: Node.js 20.19+ and npm.

1. Install dependencies with npm install.
2. Build the unpacked extension with npm run build.
3. Open chrome://extensions in Chrome.
4. Enable Developer mode.
5. Select Load unpacked and choose the generated dist folder.
6. Open a ChatGPT conversation and click the extension toolbar icon. The popup starts the export automatically.

## Privacy design

The extension requests only activeTab and scripting. It injects its adapter after the user opens the toolbar popup. It reads the current conversation's visible DOM, processes message data in memory, and creates the PDF locally. It does not use account-history APIs, cookies, tokens, analytics, telemetry, external conversation processing, or persistent conversation storage.

The current download design uses a Blob URL and an anchor in the extension popup instead of chrome.downloads, avoiding the downloads permission. The popup must remain open while export is running. Closing it cancels the in-progress operation and asks the page adapter to restore the original scroll position.

## Safety behavior

A PDF is not created unless the extractor reaches both ends, waits for stable loading, confirms that generation has stopped, preserves order and identities, and restores the original scroll position. If the page structure is unknown or any integrity check fails, the operation reports an error rather than exporting a partial transcript.

See docs/ARCHITECTURE.md and docs/SECURITY.md for details.