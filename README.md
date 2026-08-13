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
4. **Route** — The query is sent to your LLM of choice:
   - **ChatGPT** — answered in-panel via API
   - **Claude / Gemini / Perplexity** — prefilled handoff to the respective platform

A `MutationObserver` keeps track of dynamic page content, and a rolling context window (last *N* turns) keeps prompts relevant without ballooning in size.

---

## Tech Stack

- **Extension:** Chrome Extension APIs, JavaScript
- **Context Extraction:** DOM Parsing, MutationObserver
- **Integration:** Multi-provider LLM routing (ChatGPT, Claude, Gemini, Perplexity)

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
cd ask-ai
```

1. Open `chrome://extensions` in Chrome
2. Enable **Developer mode**
3. Click **Load unpacked** and select the `ask-ai` folder
4. Copy `config.example.js` to `config.js` and add your API key(s)

---

## License

This project is licensed under the MIT License. See [LICENSE](./LICENSE) for details.
