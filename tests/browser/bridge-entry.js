import { collectConversation } from "../../src/core/traversal.js";
import { createChatGPTAdapter } from "../../src/content/chatgpt-adapter.js";

window.__CGE_TEST__ = {
  createChatGPTAdapter,
  collectConversation
};