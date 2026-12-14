# Ask AI — A Cross-Website Context Layer for LLMs

**Ask AI** is a Chrome extension that lets you ask context-aware questions on top of any website — without breaking your flow or losing your place in a long conversation.

---

## The Problem

Long conversations with LLMs come with a familiar tradeoff:

- **Ask a follow-up in the same chat** → the thread gets cluttered and hard to navigate.
- **Start a new chat** → you lose all the context you had built up.

This friction shows up constantly when studying with LLMs, reading long articles, or watching video content and wanting to ask a quick doubt without derailing your current context.

**Ask AI** is an attempt to solve this by making context portable — letting you highlight, ask, and get answers grounded in whatever you're currently looking at, on any site.

---

## How It Works

1. **Select** — Highlight any text on a webpage (an LLM chat, an article, a video transcript).
2. **Extract** — The extension pulls relevant context from the page using DOM parsing, with source-aware logic:
   - **LLM chats** → full conversation parsing
   - **YouTube** → timestamp + transcript cues
   - **Articles** → DOM blocks + heading inference
3. **Ask** — Your question, along with the extracted context, is structured into a clean, bounded prompt.
4. **Route** — Pick where the answer comes from:
   - **Answer here** — answered inside the panel with your own Groq or OpenAI API key, formatted as Markdown
   - **ChatGPT / Claude / Perplexity** — opens the site with your question and the page context already filled in
   - **Gemini** — opens Gemini with the prompt copied, ready to paste (Gemini doesn't accept a prefilled question)

The page is read again at the moment you ask, so the context includes the latest messages or content. The last 5 exchanges are remembered, and every prompt is capped (about 18,000 characters) so it stays relevant without ballooning in size.

### Privacy and safety

- Your API key is stored only in this browser (`chrome.storage.local`) and sent only to your AI provider; web pages never see it.
- The panel lives in a closed Shadow DOM, so websites can't restyle or read it, and the extension doesn't inject any CSS into the pages you visit.
- AI answers are HTML-escaped before Markdown formatting, so a response can't inject scripts or markup.
- Images are off by default. If you turn them on, a short search phrase goes to Wikipedia; AI-generated images are a separate opt-in (OpenAI keys only, paid per image).

---

## Tech Stack

- **Extension:** Chrome Extension Manifest V3 (service worker, content script, options page), JavaScript
- **Context Extraction:** DOM parsing with site-specific rules (LLM chats, YouTube, articles)
- **AI:** OpenAI-compatible chat API (Groq or OpenAI), plus handoff to ChatGPT, Claude, Gemini and Perplexity
- **UI isolation:** Shadow DOM
- **Tests:** Jest + jsdom, GitHub Actions CI

---

## Project Status

This is an active, evolving project — not a finished product.

**What works well:**
- Reliable context extraction from LLM chats, articles, and YouTube
- Clean prompt construction from extracted context
- Multi-provider routing across major LLMs

**What I'm still working on:**
- Context extraction can be noisy — more captured context doesn't always mean a better answer.
- Relevance *selection* (picking the right slice of context) is proving harder than the extraction itself.
- DOM-based approaches are inherently fragile across differently structured sites.

The current focus is on improving **context ranking and precision** rather than just collecting more of it.

---

## Backstory

This project actually started as a smaller, ChatGPT-only prototype: a floating assistant that read the current conversation via the DOM and simulated user input to ask follow-ups without breaking flow. It worked — right up until ChatGPT shipped a native "Ask ChatGPT" feature solving the same problem.

Rather than stop there, I reframed the idea more broadly: *what if this worked across the entire web, not just one chat interface?* That reframing became Ask AI. Partway through building it, Google shipped "Ask Gemini" — a similar idea, at platform scale.

Getting "scooped" twice was a good, humbling lesson: the underlying problem (context is the hardest part of working with LLMs) was real and worth solving, even if the specific UI-layer approach won't outcompete a native platform feature. The interesting work now is in the context-selection problem itself.

---

## Setup

```bash
git clone https://github.com/poornimajoshi24/ask-ai.git
```

1. Open `chrome://extensions` in Chrome.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the `ask-ai` folder.
4. The settings page opens. Paste an API key and click **Save**, then **Test connection**.
   - Groq keys (`gsk_...`) are free at [console.groq.com](https://console.groq.com/keys) and use `openai/gpt-oss-120b` by default.
   - OpenAI keys (`sk-...`) use `gpt-4o-mini` by default.
   - You can set another model, or any OpenAI-compatible endpoint, in the same page.
5. Reload any open tabs, highlight some text, and click **Ask AI**.

Clicking the toolbar icon opens the settings again. Without a key, you can still use the ChatGPT, Claude, Gemini and Perplexity handoffs.

## Development

```bash
npm install
npm test        # Jest: Markdown safety, provider routing, prompt limits, image cards, manifest
npm run zip     # packages the extension for the Chrome Web Store
```

| File | What it does |
| --- | --- |
| `content.js` | Runs on web pages: selection button, context extraction, the panel |
| `background.js` | Service worker: calls the AI provider with the key from settings |
| `markdown.js` | Small, escaping Markdown renderer for answers |
| `options.html` / `options.js` | Settings page |

---

## License

This project is licensed under the MIT License. See [LICENSE](./LICENSE) for details.
