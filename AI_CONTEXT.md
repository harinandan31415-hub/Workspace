# AI Context — ChatGPT Complete Conversation Exporter

## Purpose
Build a privacy-first Chrome Manifest V3 extension that exports only the currently open ChatGPT conversation to one professionally formatted PDF, using local processing and a defensible completeness gate.

## Repository and branch invariants
- Repository: `harinandan31415-hub/Workspace`.
- Project branch: `feature/chatgpt-conversation-pdf-exporter`.
- The default branch (`main`) is a read-only starting point. Never write to it.
- Do not modify any pre-existing branch. Do not merge this branch or create a pull request unless the user explicitly authorizes it.
- Verify the feature branch and its latest commit before every write operation.

## Product and trust invariants
- Export the currently open conversation only; never enumerate account history.
- Prefer user-visible DOM content. Do not use undocumented authenticated endpoints, cookies, tokens, internal databases, hidden React state, or security bypasses.
- Do not send conversation text, metadata, extracted images, or derived content over the network.
- Do not persist conversation content in storage, caches, logs, telemetry, or analytics. Process in memory and clear references after completion/cancellation/failure.
- Never claim completeness unless independent boundary, traversal, ordering, stability, and integrity checks pass. Fail closed with a clear explanation on ambiguity.
- Restore the original scroll position and avoid sending messages or modifying conversation controls.
- Bundle all runtime code and dependencies locally. No runtime CDN, remote fonts, telemetry, or remote executable code.
- Permissions must be narrowly scoped and documented.

## Intended architecture
- Manifest V3 toolbar popup and background service worker.
- A narrowly injected page adapter for ChatGPT conversation DOM discovery and extraction.
- An extraction controller that traverses rendered history without requiring user scrolling, detects loading/stability, captures virtualized batches, and restores scroll state.
- A normalized message/content-block model, retaining source order and stable source identifiers when available.
- Independent integrity validation with explicit start/end reachability, loading completion, generation-state, count/batch, and ordering evidence.
- A local PDF renderer with controlled typography, pagination, code/table wrapping, links, and explicit placeholders for unsupported user-visible content.
- Deterministic fixtures plus unit, security, and browser integration tests.

## Engineering conventions
- Prefer small ES modules with clear contracts and no runtime build step unless a verified dependency bundling requirement justifies one.
- Keep vendor dependencies locally bundled and record exact versions, licenses, provenance, and audit decisions.
- Keep tests deterministic and avoid real account data in fixtures.
- Treat the live ChatGPT DOM as a changing adapter boundary; keep selectors and role detection isolated and versioned.
- Do not log message text, DOM snippets, filenames containing conversation titles, or user content.
- Keep documentation synchronized with the shipped implementation and actual test evidence.

## Key technical caveat
A browser extension cannot infer omitted or inaccessible history from a partial virtualized DOM. A safe exporter must prove that traversal reached both conversation boundaries and that each encountered segment was captured consistently. If the current ChatGPT UI does not expose enough observable evidence to establish this, the extension must stop and report an incomplete/unsupported extraction rather than manufacture a completeness claim.
