let askButton;
let currentSelection = "";
let currentContext = "";
let selectedAnchorElement = null;
let activeProvider = "here";
let escapeHandlerAttached = false;
let conversationHistory = [];
let selectionUiGuardsAttached = false;

const MAX_BLOCK_CHARS = 900;
const MAX_NEARBY_CHARS = 800;
const MAX_PROMPT_SECTION_CHARS = 2500;
const MAX_LLM_TURN_CHARS = 1200;
const MAX_LLM_CHAT_CONTEXT_CHARS = 16000;
const MAX_FULL_PAGE_CONTEXT_CHARS = 12000;
const MAX_FINAL_PROMPT_CHARS = 18000;
const MAX_VIDEO_CONTEXT_CHARS = 5000;
const MAX_VISUAL_QUERY_CHARS = 120;
const VISUAL_AID_LIMIT = 3;
let extensionStatus = null; // { hasKey, providerName, model, showImages, aiImages } from the background

// All extension UI lives in a closed shadow root, so page CSS can't break it
// and page scripts can't read it.
let uiHost = null;
let uiRoot = null;

const UI_STYLES = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .answer { font-size: 14px; line-height: 1.55; color: #111827; }
    .answer h3, .answer h4, .answer h5, .answer h6 { margin: 14px 0 6px; font-size: 15px; line-height: 1.3; color: #0f172a; }
    .answer h3:first-child, .answer h4:first-child, .answer p:first-child { margin-top: 0; }
    .answer p { margin: 0 0 10px; }
    .answer ul, .answer ol { margin: 0 0 10px; padding-left: 20px; }
    .answer li { margin: 3px 0; }
    .answer code { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 12.5px; background: #eef2f7; padding: 1px 5px; border-radius: 6px; }
    .answer pre { background: #0f172a; color: #e2e8f0; padding: 12px; border-radius: 12px; overflow-x: auto; margin: 0 0 10px; }
    .answer pre code { background: none; color: inherit; padding: 0; }
    .answer blockquote { margin: 0 0 10px; padding-left: 10px; border-left: 3px solid #cbd5e1; color: #475569; }
    .answer a { color: #2563eb; }
    button:focus-visible, textarea:focus-visible, a:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }
`;

function getUiRoot() {
    if (uiRoot && uiHost && uiHost.isConnected) {
        return uiRoot;
    }
    uiHost = document.createElement("ask-ai-root");
    uiHost.style.cssText = "all: initial; position: fixed; top: 0; left: 0; width: 0; height: 0; z-index: 2147483647;";
    uiRoot = uiHost.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = UI_STYLES;
    uiRoot.appendChild(style);
    (document.body || document.documentElement).appendChild(uiHost);
    return uiRoot;
}

function getPanel() {
    return uiRoot ? uiRoot.getElementById("ask-ai-panel") : null;
}

function isExtensionRuntimeAvailable() {
    return typeof chrome !== "undefined" && !!chrome.runtime && typeof chrome.runtime.sendMessage === "function";
}

function getExtensionUnavailableMessage() {
    return "Extension connection lost. Reload this tab after reloading the extension in chrome://extensions.";
}

function sendRuntimeMessage(payload) {
    return new Promise((resolve) => {
        if (!isExtensionRuntimeAvailable()) {
            resolve({ ok: false, error: getExtensionUnavailableMessage() });
            return;
        }

        chrome.runtime.sendMessage(payload, (response) => {
            const runtimeError = chrome.runtime && chrome.runtime.lastError ? chrome.runtime.lastError.message : "";
            if (runtimeError) {
                resolve({ ok: false, error: runtimeError });
                return;
            }

            resolve(response || { ok: false, error: "Unknown extension response." });
        });
    });
}

const SITE_PROFILES = [
    { kind: "video", name: "YouTube Video", hosts: ["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"] },
    { kind: "llm-chat", name: "ChatGPT", hosts: ["chatgpt.com"] },
    { kind: "llm-chat", name: "Claude", hosts: ["claude.ai"] },
    { kind: "llm-chat", name: "Gemini", hosts: ["gemini.google.com"] },
    { kind: "llm-chat", name: "Perplexity", hosts: ["perplexity.ai", "www.perplexity.ai"] }
];

// "here" answers inside the panel with your API key; the others open that site with your question.
// queryUrl: the site accepts the prompt in the address (?q=). Gemini doesn't, so it relies on the clipboard.
const PROVIDERS = {
    here: { label: "Answer here", color: "#18181b" },
    chatgpt: { label: "ChatGPT", color: "#0f766e", siteUrl: "https://chatgpt.com", queryUrl: "https://chatgpt.com/?q=" },
    claude: { label: "Claude", color: "#b45309", siteUrl: "https://claude.ai/new", queryUrl: "https://claude.ai/new?q=" },
    gemini: { label: "Gemini", color: "#1d4ed8", siteUrl: "https://gemini.google.com/app" },
    perplexity: { label: "Perplexity", color: "#0f172a", siteUrl: "https://www.perplexity.ai", queryUrl: "https://www.perplexity.ai/search?q=" }
};

// Very long addresses get rejected by some sites, so long prompts go through the clipboard only.
const MAX_QUERY_URL_LENGTH = 6000;

document.addEventListener("mouseup", (event) => {
    if (isInsideExtensionUi(event.target)) {
        return;
    }

    const selectedText = window.getSelection().toString().trim();
    if (selectedText.length > 0) {
        currentSelection = selectedText;
        selectedAnchorElement = getSelectionAnchorElement();
        currentContext = extractContextBundle(selectedText);
        showAskButton();
    } else {
        removeAskButton();
    }
});

function ensureSelectionUiGuards() {
    if (selectionUiGuardsAttached) {
        return;
    }

    // If user scrolls after selecting text, the old anchor position becomes stale.
    window.addEventListener("scroll", () => {
        removeAskButton();
    }, true);

    window.addEventListener("resize", () => {
        removeAskButton();
    });

    selectionUiGuardsAttached = true;
}

ensureSelectionUiGuards();

function isInsideExtensionUi(target) {
    if (!target) {
        return false;
    }

    // Events from inside the shadow root are re-targeted to its host element.
    return !!(uiHost && (target === uiHost || uiHost.contains(target)));
}

function showAskButton() {
    removeAskButton();

    const selection = window.getSelection();
    if (!selection || !selection.rangeCount) {
        return;
    }

    const rect = selection.getRangeAt(0).getBoundingClientRect();

    askButton = document.createElement("button");
    askButton.type = "button";
    const star = document.createElement("span");
    star.style.fontSize = "14px";
    star.textContent = "✦";
    const label = document.createElement("span");
    label.textContent = "Ask AI";
    askButton.append(star, label);

    const buttonWidth = 126;
    const buttonHeight = 40;
    let top = rect.bottom + 6;
    if (top > window.innerHeight - buttonHeight - 10) {
        top = rect.top - buttonHeight - 6;
    }

    const desiredLeft = rect.left + Math.min(Math.max(rect.width - 24, 8), 72);
    const left = Math.min(Math.max(desiredLeft, 10), window.innerWidth - buttonWidth - 10);

    askButton.style.position = "fixed";
    askButton.style.zIndex = "2147483647";
    askButton.style.padding = "8px 14px";
    askButton.style.border = "1px solid rgba(15, 23, 42, 0.2)";
    askButton.style.borderRadius = "999px";
    askButton.style.background = "linear-gradient(135deg, #0f1115 0%, #3f3f46 100%)";
    askButton.style.color = "#ffffff";
    askButton.style.cursor = "pointer";
    askButton.style.fontSize = "13px";
    askButton.style.fontWeight = "600";
    askButton.style.letterSpacing = "0.2px";
    askButton.style.lineHeight = "1";
    askButton.style.boxShadow = "0 14px 30px rgba(15, 17, 21, 0.32)";
    askButton.style.minWidth = `${buttonWidth}px`;
    askButton.style.height = `${buttonHeight}px`;
    askButton.style.display = "flex";
    askButton.style.alignItems = "center";
    askButton.style.justifyContent = "center";
    askButton.style.gap = "8px";
    askButton.style.fontFamily = "Segoe UI, system-ui, sans-serif";

    askButton.style.top = `${top}px`;
    askButton.style.left = `${left}px`;

    askButton.addEventListener("mousedown", (event) => {
        event.preventDefault();
    });

    askButton.onclick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        openPanel();
    };

    getUiRoot().appendChild(askButton);
}

function removeAskButton() {
    if (askButton) {
        askButton.remove();
        askButton = null;
    }
}

function isVisibleElement(element) {
    if (!element || !(element instanceof Element)) {
        return false;
    }

    const style = window.getComputedStyle(element);
    return style.display !== "none" && style.visibility !== "hidden";
}

function normalizeText(text) {
    return (text || "").replace(/\s+/g, " ").trim();
}

function getSelectionAnchorElement() {
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount) {
        return null;
    }

    const node = selection.anchorNode;
    if (!node) {
        return null;
    }

    const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
    return element && element.closest ? element.closest("p, li, article, section, div") : null;
}

function truncateText(text, maxChars) {
    const normalized = normalizeText(text);
    if (normalized.length <= maxChars) {
        return normalized;
    }
    return normalized.slice(0, maxChars).trimEnd() + "...";
}

function isFullPageIntent(question) {
    const q = (question || "").toLowerCase();
    if (!q) {
        return false;
    }

    const patterns = [
        /\beverything\b.*\b(here|page|written)\b/,
        /\bwhole\b.*\bpage\b/,
        /\b(entire|complete|full)\b.*\b(page|article|content)\b/,
        /\bexplain\b.*\ball\b/,
        /\bsummar(y|ize)\b.*\b(entire|whole|full)\b/
    ];

    return patterns.some((regex) => regex.test(q));
}

function detectSiteProfile() {
    const host = window.location.hostname.toLowerCase();

    if ((host.includes("youtube.com") || host.includes("youtu.be")) && window.location.pathname === "/watch") {
        return { kind: "video", name: "YouTube Video", hosts: [] };
    }

    for (const profile of SITE_PROFILES) {
        if (profile.hosts.some((siteHost) => host === siteHost || host.endsWith(`.${siteHost}`))) {
            return profile;
        }
    }

    const articleLikeParagraphs = document.querySelectorAll("article p, main p").length;
    if (articleLikeParagraphs >= 6) {
        return { kind: "article", name: "Article", hosts: [] };
    }

    return { kind: "general", name: "Web Page", hosts: [] };
}

function collectLastTexts(selectors, maxItems, maxChars) {
    const root = document.querySelector("main") || document.body;
    const seen = new Set();
    const collected = [];

    for (const selector of selectors) {
        const elements = Array.from(root.querySelectorAll(selector)).slice(-120);

        for (let i = elements.length - 1; i >= 0; i -= 1) {
            const element = elements[i];
            if (!isVisibleElement(element)) {
                continue;
            }

            const text = normalizeText(element.innerText);
            if (text.length < 40 || text.length > maxChars || seen.has(text)) {
                continue;
            }

            seen.add(text);
            collected.unshift(text);

            if (collected.length >= maxItems) {
                return collected;
            }
        }
    }

    return collected;
}

function collectContextBlocks(selectors, options = {}) {
    const {
        maxItems = 6,
        minChars = 60,
        maxChars = MAX_BLOCK_CHARS,
        scanLimit = 160
    } = options;

    const root = document.querySelector("main") || document.body;
    const seen = new Set();
    const collected = [];

    for (const selector of selectors) {
        const nodes = Array.from(root.querySelectorAll(selector)).slice(-scanLimit);
        for (let i = nodes.length - 1; i >= 0; i -= 1) {
            const node = nodes[i];
            if (!isVisibleElement(node)) {
                continue;
            }

            const text = truncateText(node.innerText || "", maxChars);
            if (text.length < minChars || seen.has(text)) {
                continue;
            }

            seen.add(text);
            collected.unshift(text);

            if (collected.length >= maxItems) {
                return collected;
            }
        }
    }

    return collected;
}

function inferLLMRole(node, text) {
    const authorRole = (node.getAttribute("data-message-author-role") || "").toLowerCase();
    if (authorRole.includes("user") || authorRole.includes("human")) {
        return "User";
    }
    if (authorRole.includes("assistant") || authorRole.includes("model")) {
        return "Assistant";
    }

    const hint = `${
        node.getAttribute("data-testid") || ""
    } ${
        node.getAttribute("aria-label") || ""
    } ${
        node.className || ""
    }`.toLowerCase();

    if (hint.includes("user") || hint.includes("human")) {
        return "User";
    }
    if (hint.includes("assistant") || hint.includes("model") || hint.includes("bot") || hint.includes("response")) {
        return "Assistant";
    }

    const lowered = text.toLowerCase();
    if (lowered.startsWith("you said") || lowered.startsWith("user:")) {
        return "User";
    }

    return "Turn";
}

function compactConversationText(text, maxChars) {
    if (text.length <= maxChars) {
        return text;
    }

    const headSize = Math.floor(maxChars * 0.45);
    const tailSize = Math.floor(maxChars * 0.45);
    return [
        text.slice(0, headSize).trimEnd(),
        "\n\n[...middle of long conversation omitted for size...]\n\n",
        text.slice(text.length - tailSize).trimStart()
    ].join("");
}

function collectFullLLMConversation() {
    const root = document.querySelector("main") || document.body;
    const selectors = [
        "[data-message-author-role]",
        "[data-testid*='conversation']",
        "[data-testid*='message']",
        "main article",
        "main [role='listitem']",
        "main div[dir='auto']",
        "main p"
    ].join(",");

    const nodes = Array.from(root.querySelectorAll(selectors));
    const seen = new Set();
    const turns = [];

    for (const node of nodes) {
        if (!isVisibleElement(node)) {
            continue;
        }

        const raw = normalizeText(node.innerText || "");
        if (raw.length < 20) {
            continue;
        }

        const text = truncateText(raw, MAX_LLM_TURN_CHARS);
        const key = text.toLowerCase();
        if (seen.has(key)) {
            continue;
        }

        seen.add(key);
        const role = inferLLMRole(node, text);
        turns.push(`${role}: ${text}`);
    }

    if (turns.length === 0) {
        return "No visible conversation turns detected.";
    }

    return compactConversationText(turns.join("\n\n"), MAX_LLM_CHAT_CONTEXT_CHARS);
}

function getNearestHeading() {
    const anchor = selectedAnchorElement || getSelectionAnchorElement();
    if (!anchor) {
        return "";
    }

    const section = anchor.closest("section, article, main, div");
    if (!section) {
        return "";
    }

    let probe = anchor;
    while (probe) {
        let sibling = probe.previousElementSibling;
        while (sibling) {
            if (sibling.matches && sibling.matches("h1, h2, h3, h4")) {
                return truncateText(sibling.innerText, 200);
            }
            const nestedHeading = sibling.querySelector ? sibling.querySelector("h1, h2, h3, h4") : null;
            if (nestedHeading) {
                return truncateText(nestedHeading.innerText, 200);
            }
            sibling = sibling.previousElementSibling;
        }
        probe = probe.parentElement;
        if (probe && probe.matches && probe.matches("h1, h2, h3, h4")) {
            return truncateText(probe.innerText, 200);
        }
        if (probe === section.parentElement) {
            break;
        }
    }

    const heading = section.querySelector("h1, h2, h3, h4");
    return heading ? truncateText(heading.innerText, 200) : "";
}

function getMetaDescription() {
    const meta = document.querySelector("meta[name='description']");
    return meta ? truncateText(meta.getAttribute("content") || "", 260) : "";
}

function getSelectionWindowContext(maxItems = 6) {
    const anchor = selectedAnchorElement || getSelectionAnchorElement();
    if (!anchor || !anchor.parentElement) {
        return [];
    }

    const container = anchor.closest("article, section, main, div") || anchor.parentElement;
    const candidates = Array.from(container.querySelectorAll("p, li"));
    if (candidates.length === 0) {
        return [];
    }

    const anchorIndex = candidates.findIndex((node) => node === anchor || node.contains(anchor));
    if (anchorIndex === -1) {
        return [];
    }

    const start = Math.max(0, anchorIndex - 2);
    const end = Math.min(candidates.length, anchorIndex + 3);
    const blocks = [];

    for (let i = start; i < end; i += 1) {
        const txt = truncateText(candidates[i].innerText || "", 450);
        if (txt.length >= 30) {
            blocks.push(txt);
        }
        if (blocks.length >= maxItems) {
            break;
        }
    }

    return blocks;
}

function extractFullPageContext(siteType) {
    const container = document.querySelector("article") || document.querySelector("main") || document.body;
    const sectionNodes = Array.from(container.querySelectorAll("h1, h2, h3, p, li")).slice(0, 420);
    const blocks = [];
    let currentHeading = "";

    for (const node of sectionNodes) {
        if (!isVisibleElement(node)) {
            continue;
        }

        const text = truncateText(node.innerText || "", 500);
        if (text.length < 25) {
            continue;
        }

        if (node.matches("h1, h2, h3")) {
            currentHeading = text;
            continue;
        }

        if (node.matches("p, li")) {
            if (currentHeading) {
                blocks.push(`[${currentHeading}] ${text}`);
            } else {
                blocks.push(text);
            }
        }

        if (blocks.length >= (siteType === "article" ? 80 : 55)) {
            break;
        }
    }

    const joined = blocks.join("\n- ");
    return truncateText(joined, MAX_FULL_PAGE_CONTEXT_CHARS);
}

function extractLLMContext(selectedText) {
    const fullConversation = collectFullLLMConversation();

    const nearbySelectionContext = getNearbySelectionContext();
    return {
        siteType: "llm-chat",
        title: document.title || "Untitled Page",
        url: window.location.href,
        selectedHeading: getNearestHeading(),
        nearbySelectionContext,
        selectedTextPreview: truncateText(selectedText, 600),
        llmConversation: fullConversation,
        pageSummary: "",
        keyBullets: []
    };
}

function getYouTubeTimestamp() {
    const params = new URLSearchParams(window.location.search || "");
    const tParam = params.get("t") || "";
    if (tParam) {
        return tParam;
    }

    const player = document.querySelector("video");
    if (!player || typeof player.currentTime !== "number") {
        return "";
    }

    const totalSeconds = Math.floor(player.currentTime);
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = totalSeconds % 60;

    if (h > 0) {
        return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    }
    return `${m}:${String(s).padStart(2, "0")}`;
}

function extractVideoContext(selectedText) {
    const title = truncateText(
        document.querySelector("h1 yt-formatted-string")?.innerText
            || document.querySelector("meta[property='og:title']")?.getAttribute("content")
            || document.title
            || "Untitled video",
        220
    );

    const channel = truncateText(
        document.querySelector("#channel-name a")?.innerText
            || document.querySelector("ytd-channel-name a")?.innerText
            || "Unknown channel",
        140
    );

    const stats = truncateText(
        document.querySelector("#info-strings")?.innerText
            || document.querySelector("#count")?.innerText
            || "",
        220
    );

    const description = truncateText(
        document.querySelector("#description-inline-expander")?.innerText
            || document.querySelector("#description")?.innerText
            || document.querySelector("meta[name='description']")?.getAttribute("content")
            || "",
        1000
    );

    const thumbnail = document.querySelector("meta[property='og:image']")?.getAttribute("content") || "";

    const transcriptLines = collectContextBlocks(
        [
            "ytd-transcript-segment-renderer .segment-text",
            "ytd-transcript-search-panel-renderer .segment-text"
        ],
        { maxItems: 8, minChars: 8, maxChars: 180, scanLimit: 240 }
    );

    const comments = collectContextBlocks(
        [
            "ytd-comment-thread-renderer #content-text",
            "ytd-comment-view-model #content-text"
        ],
        { maxItems: 4, minChars: 25, maxChars: 240, scanLimit: 120 }
    );

    const keyBullets = [
        `Video title: ${title}`,
        `Channel: ${channel}`
    ];
    if (stats) {
        keyBullets.push(`Video stats: ${stats}`);
    }
    if (description) {
        keyBullets.push(`Description snippet: ${description}`);
    }

    const sectionList = [];
    if (transcriptLines.length) {
        sectionList.push(`Transcript cues:\n- ${transcriptLines.join("\n- ")}`);
    }
    if (comments.length) {
        sectionList.push(`Comment cues:\n- ${comments.join("\n- ")}`);
    }

    return {
        siteType: "video",
        title,
        url: window.location.href,
        selectedHeading: "",
        nearbySelectionContext: getNearbySelectionContext(),
        selectedTextPreview: truncateText(selectedText, 600),
        llmConversation: "",
        videoChannel: channel,
        videoStats: stats,
        videoTimestamp: getYouTubeTimestamp(),
        videoThumbnail: thumbnail,
        pageSummary: truncateText(sectionList.join("\n\n") || "No transcript/comments currently visible.", MAX_VIDEO_CONTEXT_CHARS),
        keyBullets
    };
}

function extractPageContext(selectedText, siteType) {
    const paragraphBlocks = collectContextBlocks(
        [
            "article p",
            "main p",
            "main li",
            "article li",
            "p"
        ],
        { maxItems: siteType === "article" ? 7 : 5, minChars: 70, maxChars: 650 }
    );

    const nearbySelectionContext = getNearbySelectionContext();
    const selectionWindow = getSelectionWindowContext();
    const selectedHeading = getNearestHeading();
    const metaDescription = getMetaDescription();

    const keyBullets = [];
    if (selectedHeading) {
        keyBullets.push(`Section heading: ${selectedHeading}`);
    }
    if (metaDescription) {
        keyBullets.push(`Meta description: ${metaDescription}`);
    }

    return {
        siteType,
        title: document.title || "Untitled Page",
        url: window.location.href,
        selectedHeading,
        nearbySelectionContext,
        selectionWindow,
        selectedTextPreview: truncateText(selectedText, 600),
        llmConversation: "",
        pageSummary: paragraphBlocks.join("\n- "),
        keyBullets
    };
}

function extractContextBundle(selectedText) {
    const profile = detectSiteProfile();

    if (profile.kind === "video") {
        return extractVideoContext(selectedText);
    }

    if (profile.kind === "llm-chat") {
        return extractLLMContext(selectedText);
    }

    return extractPageContext(selectedText, profile.kind);
}

function getNearbySelectionContext() {
    const anchor = selectedAnchorElement || getSelectionAnchorElement();
    if (!anchor || !anchor.closest) {
        return "";
    }

    const block = anchor.closest("p, li, article, section, div");
    if (!block) {
        return "";
    }

    return truncateText(block.innerText, MAX_NEARBY_CHARS);
}

// Builds the rich API prompt from user's question + selected text + page context
function buildApiPrompt(userQuestion, selectedText, contextBundle) {
    const contextType = contextBundle.siteType || "general";
    const fullPageMode = isFullPageIntent(userQuestion);
    const title = contextBundle.title || document.title || "Untitled Page";
    const url = contextBundle.url || window.location.href;
    const nearbyText = contextBundle.nearbySelectionContext || "N/A";
    const selectedPreview = contextBundle.selectedTextPreview || truncateText(selectedText, 600);

    if (contextType === "llm-chat") {
        const conversation = truncateText(
            contextBundle.llmConversation || "No conversation blocks detected.",
            MAX_LLM_CHAT_CONTEXT_CHARS
        );

        const llmPrompt = [
            "Context mode: LLM chat page",
            `User question: ${userQuestion}`,
            "",
            "Selected text:",
            selectedPreview,
            "",
            "Current chat context:",
            `Title: ${title}`,
            `URL: ${url}`,
            `Nearby selection block: ${nearbyText}`,
            "Full conversation context (oldest to latest):",
            conversation,
            "",
            "Task: Answer the user question using the selected text first, then use chat context to disambiguate intent.",
            "Output format:",
            "1) Quick meaning (1-2 lines)",
            "2) Deep explanation (simple language)",
            "3) Key takeaways (bullets)",
            "4) One practical example from this context"
        ].join("\n");

        return truncateText(llmPrompt, MAX_FINAL_PROMPT_CHARS);
    }

    if (contextType === "video") {
        const videoChannel = contextBundle.videoChannel || "Unknown channel";
        const videoStats = contextBundle.videoStats || "N/A";
        const videoTimestamp = contextBundle.videoTimestamp || "N/A";
        const cueSummary = truncateText(
            contextBundle.pageSummary || "No transcript/comments currently visible.",
            MAX_PROMPT_SECTION_CHARS
        );
        const bullets = (contextBundle.keyBullets || []).slice(0, 5).join("\n- ");

        const videoPrompt = [
            "Context mode: Video learning context (YouTube)",
            `User question: ${userQuestion}`,
            "",
            "Selected text:",
            selectedPreview,
            "",
            "Video context:",
            `Title: ${title}`,
            `Channel: ${videoChannel}`,
            `Stats: ${videoStats}`,
            `URL: ${url}`,
            `Current/linked timestamp: ${videoTimestamp}`,
            `Nearby text around selection: ${nearbyText}`,
            bullets ? `Key facts:\n- ${bullets}` : "Key facts: N/A",
            "Visible video cues (transcript/comments):",
            cueSummary,
            "",
            "Task: Understand what the instructor is explaining in this part of the video and answer the user question in that same teaching context.",
            "Style: Give a detailed but simple explanation by default.",
            "Output format:",
            "1) What the video is teaching here (2-3 lines)",
            "2) Detailed explanation in very simple words",
            "3) Key points as bullets",
            "4) One easy example/analogy",
            "If user explicitly asks for brief output, then shorten the answer."
        ].join("\n");

        return truncateText(videoPrompt, MAX_FINAL_PROMPT_CHARS);
    }

    const pageSummary = truncateText(
        contextBundle.pageSummary || "No strong page summary extracted.",
        MAX_PROMPT_SECTION_CHARS
    );
    const fullPageContext = fullPageMode ? extractFullPageContext(contextType) : "";
    const selectionWindowText = (contextBundle.selectionWindow || []).slice(0, 6).join("\n- ");
    const bullets = (contextBundle.keyBullets || []).slice(0, 4).join("\n- ");

    const parts = [
        `Context mode: ${contextType === "article" ? "Article-like web page" : "General web page"}`,
        `User question: ${userQuestion}`,
        "",
        "Selected text:",
        selectedPreview,
        "",
        "Page context:",
        `Title: ${title}`,
        `URL: ${url}`,
        fullPageMode ? "Scope request: User asked for full-page explanation." : "Scope request: Focus on selected area and nearby section.",
        `Nearby text: ${nearbyText}`,
        selectionWindowText ? `Selection neighborhood:\n- ${selectionWindowText}` : "Selection neighborhood: N/A",
        bullets ? `Key facts:\n- ${bullets}` : "Key facts: N/A",
        "Extracted page blocks:",
        `- ${pageSummary}`,
        fullPageMode ? `Full-page evidence blocks:\n- ${fullPageContext || "Could not extract enough full-page context."}` : "",
        "",
        fullPageMode
            ? "Task: Explain the entire page in a complete but simple way, section by section, based on provided page evidence."
            : "Task: Explain what the selected text means in this exact page context.",
        "Instruction: Give a direct explanation first; do not ask the user to clarify unless context is truly missing.",
        "Style: Default to detailed but simple explanations. If user asks for brief output, keep it short.",
        "Output format:",
        fullPageMode
            ? "1) One-paragraph overview of full page"
            : "1) Quick meaning (1-2 lines)",
        fullPageMode
            ? "2) Section-wise explanation (cover all major sections from evidence)"
            : "2) Deep explanation in easy words",
        fullPageMode
            ? "3) Key formulas/terms/facts list"
            : "3) Important points (bullets)",
        fullPageMode
            ? "4) Easy revision notes for this page"
            : "4) Simple real-world analogy/example"
    ];
    const pagePrompt = parts.filter(Boolean).join("\n");
    return truncateText(pagePrompt, MAX_FINAL_PROMPT_CHARS);
}

function buildVisualSearchQuery(userQuestion, selectedText, contextBundle) {
    const q = normalizeText(userQuestion || "");
    const selected = normalizeText(selectedText || "");
    const title = normalizeText(contextBundle?.title || "");
    const heading = normalizeText(contextBundle?.selectedHeading || "");

    const base = [q, selected, heading, title]
        .filter(Boolean)
        .join(" ")
        .replace(/[^a-zA-Z0-9\s\-]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    if (!base) {
        return "";
    }

    return truncateText(base, MAX_VISUAL_QUERY_CHARS);
}

async function fetchWikipediaVisualAids(query, maxItems = VISUAL_AID_LIMIT) {
    if (!query) {
        return [];
    }

    const endpoint = "https://en.wikipedia.org/w/api.php"
        + "?action=query"
        + "&generator=search"
        + `&gsrsearch=${encodeURIComponent(query)}`
        + `&gsrlimit=${Math.max(3, maxItems)}`
        + "&prop=pageimages|info"
        + "&piprop=thumbnail"
        + "&pithumbsize=520"
        + "&inprop=url"
        + "&format=json"
        + "&origin=*";

    const response = await fetch(endpoint);
    if (!response.ok) {
        throw new Error(`Wikipedia API error ${response.status}`);
    }

    const data = await response.json();
    const pages = Object.values(data?.query?.pages || {});

    return pages
        .filter((page) => page?.thumbnail?.source)
        .slice(0, maxItems)
        .map((page) => ({
            title: page.title || "Reference image",
            imageUrl: page.thumbnail.source,
            pageUrl: page.fullurl || "https://en.wikipedia.org",
            kind: "reference"
        }));
}

function buildAiVisualPrompt(query, answerText) {
    const answerSnippet = truncateText(normalizeText(answerText || ""), 120);
    const merged = [query, answerSnippet]
        .filter(Boolean)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();

    return truncateText(merged || query, 140);
}

async function requestBackgroundAIImage(conceptPrompt) {
    const response = await sendRuntimeMessage({ type: "GENERATE_AI_IMAGE", prompt: conceptPrompt });
    if (!response || !response.ok || !response.imageDataUrl) {
        return "";
    }

    return response.imageDataUrl;
}

async function getExtensionStatus(refresh = false) {
    if (extensionStatus && !refresh) {
        return extensionStatus;
    }

    const response = await sendRuntimeMessage({ type: "GET_STATUS" });
    extensionStatus = response && response.ok
        ? response
        : { hasKey: false, providerName: "", model: "", showImages: false, aiImages: false };
    return extensionStatus;
}

/** Only an OpenAI key with "AI images" turned on in settings generates an image (it costs money). */
async function buildAiGeneratedVisualAid(query, answerText) {
    const status = await getExtensionStatus();
    if (!status.aiImages) {
        return null;
    }

    const conceptPrompt = buildAiVisualPrompt(query, answerText);
    if (!conceptPrompt) {
        return null;
    }

    const imageUrl = await requestBackgroundAIImage(`Educational concept diagram, simple teaching style: ${conceptPrompt}`);
    return imageUrl
        ? { title: "AI-generated concept visual", imageUrl, pageUrl: "https://platform.openai.com/docs/guides/image-generation", kind: "ai-generated" }
        : null;
}

function isSafeImageUrl(url) {
    return /^https:\/\//i.test(url || "") || /^data:image\/(png|jpeg|webp);base64,/i.test(url || "");
}

function isSafePageUrl(url) {
    return /^https?:\/\//i.test(url || "");
}

/** Builds the image cards with DOM methods (no HTML strings), so titles and URLs can't inject markup. */
function renderVisualAids(panel, visualAids, query) {
    const wrap = panel.querySelector("#visual-aids");
    if (!wrap) {
        return;
    }

    wrap.replaceChildren();
    const items = (visualAids || []).filter((item) => isSafeImageUrl(item.imageUrl));
    if (items.length === 0) {
        wrap.style.display = "none";
        return;
    }

    const heading = document.createElement("div");
    heading.style.cssText = "font-size:12px; color:#64748b; margin:10px 0 8px;";
    heading.textContent = `Images for: ${query}`;

    const grid = document.createElement("div");
    grid.style.cssText = "display:grid; grid-template-columns:repeat(auto-fit, minmax(120px, 1fr)); gap:8px;";

    for (const item of items) {
        const card = document.createElement("div");
        card.style.cssText = "border:1px solid #e5e7eb; border-radius:8px; overflow:hidden; background:#fff;";

        const img = document.createElement("img");
        img.src = item.imageUrl;
        img.alt = item.title || "Reference image";
        img.loading = "lazy";
        img.referrerPolicy = "no-referrer";
        img.style.cssText = "width:100%; height:130px; object-fit:cover; display:block;";

        const body = document.createElement("div");
        body.style.cssText = "padding:8px;";
        const title = document.createElement("div");
        title.style.cssText = "font-size:12px; color:#111827; margin-bottom:6px; line-height:1.3;";
        title.textContent = item.title || "Reference image";

        const link = document.createElement("a");
        link.href = isSafePageUrl(item.pageUrl) ? item.pageUrl : "https://en.wikipedia.org";
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.style.cssText = "font-size:11px; color:#2563eb; text-decoration:none;";
        link.textContent = item.kind === "ai-generated" ? "AI generated (OpenAI)" : item.kind === "video-thumbnail" ? "Video thumbnail" : "Wikipedia";

        body.append(title, link);
        card.append(img, body);
        grid.appendChild(card);
    }

    wrap.append(heading, grid);
    wrap.style.display = "block";
}

async function updateVisualAids(panel, userQuestion, selectedText, contextBundle, answerText) {
    const wrap = panel.querySelector("#visual-aids");
    if (!wrap) {
        return;
    }

    // Images are off unless turned on in settings, because they send a search phrase to Wikipedia.
    const status = await getExtensionStatus();
    const query = buildVisualSearchQuery(userQuestion, selectedText, contextBundle);
    if (!status.showImages || !query) {
        wrap.replaceChildren();
        wrap.style.display = "none";
        return;
    }

    wrap.style.display = "block";
    const loading = document.createElement("div");
    loading.style.cssText = "font-size:12px; color:#64748b; margin-top:8px;";
    loading.textContent = "Finding helpful images...";
    wrap.replaceChildren(loading);

    try {
        const aids = [];

        const aiVisual = await buildAiGeneratedVisualAid(query, answerText);
        if (aiVisual) {
            aids.push(aiVisual);
        }

        if (contextBundle?.siteType === "video" && contextBundle.videoThumbnail) {
            aids.push({
                title: `${contextBundle.title || "Video"} thumbnail`,
                imageUrl: contextBundle.videoThumbnail,
                pageUrl: contextBundle.url || window.location.href,
                kind: "video-thumbnail"
            });
        }

        const wikiAids = await fetchWikipediaVisualAids(query, VISUAL_AID_LIMIT);
        for (const item of wikiAids) {
            if (aids.length >= VISUAL_AID_LIMIT) {
                break;
            }
            if (!aids.some((existing) => existing.imageUrl === item.imageUrl)) {
                aids.push(item);
            }
        }

        renderVisualAids(panel, aids, query);
    } catch (_error) {
        wrap.replaceChildren();
        wrap.style.display = "none";
    }
}

function buildPanelHtml() {
    return `
        <div style="display:flex; flex-direction:column; gap:14px; min-height:100%;">
            <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:10px; padding:4px 2px 10px;">
                <div>
                    <div style="display:inline-flex; align-items:center; gap:8px; padding:6px 10px; border-radius:999px; background:rgba(30, 41, 59, 0.06); color:#1e293b; font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; margin-bottom:10px;">✦ Smart Context</div>
                    <h2 style="margin:0; font-size:28px; color:#0f172a; letter-spacing:-0.4px; line-height:1;">Ask AI</h2>
                    <div id="context-mode" style="font-size:12px; color:#64748b; margin-top:8px;"></div>
                </div>
                <div style="display:flex; gap:8px;">
                    <button id="clear-history" title="Clear conversation history" style="border:1px solid rgba(148, 163, 184, 0.35); background:rgba(255,255,255,0.8); border-radius:999px; padding:8px 12px; cursor:pointer; font-size:12px; color:#475569;">Clear History</button>
                    <button id="ask-ai-close" style="border:1px solid rgba(148, 163, 184, 0.35); background:#ffffff; color:#111827; border-radius:999px; padding:8px 12px; cursor:pointer;">Close</button>
                </div>
            </div>

            <div style="padding:14px; border-radius:22px; background:linear-gradient(180deg, rgba(255,255,255,0.96) 0%, rgba(244,244,245,0.98) 100%); border:1px solid rgba(203,213,225,0.75); box-shadow:inset 0 1px 0 rgba(255,255,255,0.9);">
                <div style="font-size:12px; color:#64748b; margin-bottom:10px; font-weight:600;">Choose AI</div>
                <div id="provider-note" style="font-size:11.5px; color:#94a3b8; margin:-4px 0 10px;"></div>
                <div id="ask-ai-provider-row" style="display:flex; flex-wrap:wrap; gap:8px;"></div>
            </div>

            <div style="padding:14px; border-radius:22px; background:#ffffff; border:1px solid rgba(203,213,225,0.8); box-shadow:0 10px 28px rgba(15,23,42,0.06);">
                <div style="font-size:12px; color:#64748b; margin-bottom:8px; font-weight:600;">Selected Text</div>
                <div id="question" style="background:#f8fafc; color:#334155; border:1px solid #e2e8f0; padding:12px; border-radius:16px; white-space:pre-wrap; word-wrap:break-word; line-height:1.45; min-height:48px;"></div>
            </div>

            <div style="padding:14px; border-radius:22px; background:#ffffff; border:1px solid rgba(203,213,225,0.8); box-shadow:0 10px 28px rgba(15,23,42,0.06);">
                <div style="font-size:12px; color:#64748b; margin-bottom:8px; font-weight:600;">Ask Your Doubt</div>
                <textarea id="prompt" placeholder="Type your question or doubt here..." style="width:100%; min-height:110px; padding:14px; margin:0 0 12px; font-family:Segoe UI, sans-serif; font-size:14px; line-height:1.45; color:#111827; background:#f8fafc; border:1px solid #cbd5e1; border-radius:18px; box-sizing:border-box; resize:vertical;"></textarea>

                <div style="display:flex; gap:8px; margin-bottom:10px;">
                    <button id="ask" style="flex:1; padding:13px; background:linear-gradient(135deg, #09090b 0%, #3f3f46 100%); color:#fff; border:none; border-radius:16px; cursor:pointer; font-size:14px; font-weight:700; box-shadow:0 14px 26px rgba(9,9,11,0.24);">Ask AI</button>
                    <button id="copy" title="Copy your question with the page context" style="padding:11px 14px; background:#fff; color:#111827; border:1px solid #d1d5db; border-radius:16px; cursor:pointer; font-size:14px;">Copy prompt</button>
                </div>

                <div id="history-count" style="font-size:11px; color:#94a3b8;"></div>
            </div>

            <div style="padding:14px; border-radius:22px; background:#ffffff; border:1px solid rgba(203,213,225,0.8); box-shadow:0 10px 28px rgba(15,23,42,0.06); flex:1;">
                <div style="font-size:12px; color:#64748b; margin-bottom:8px; font-weight:600;">Answer</div>
                <div id="response" class="answer" aria-live="polite" style="padding:14px; background:#f8fafc; color:#111827; border:1px solid #dbe5f1; border-radius:18px; word-wrap:break-word; line-height:1.5; min-height:120px;"></div>
                <div id="visual-aids" style="display:none; margin-top:12px;"></div>
            </div>
        </div>
    `;
}

function updateHistoryCount(panel) {
    const exchanges = Math.floor(conversationHistory.length / 2);
    const el = panel.querySelector("#history-count");
    if (el) {
        el.innerText = exchanges > 0 ? `Context: ${exchanges} previous exchange${exchanges > 1 ? "s" : ""} remembered` : "";
    }
}

function updateContextMode(panel) {
    const el = panel.querySelector("#context-mode");
    if (!el || !currentContext) {
        return;
    }

    const modeMap = {
        "llm-chat": "Mode: LLM full-chat context",
        video: "Mode: YouTube/video context",
        article: "Mode: Article/deep-reading context",
        general: "Mode: General web context"
    };

    el.innerText = modeMap[currentContext.siteType] || "Mode: General web context";
}

function renderProviderButtons(panel) {
    const row = panel.querySelector("#ask-ai-provider-row");
    row.innerHTML = "";

    Object.keys(PROVIDERS).forEach((key) => {
        const provider = PROVIDERS[key];
        const button = document.createElement("button");
        button.type = "button";
        button.innerText = key === "here" && extensionStatus?.providerName ? `${provider.label} · ${extensionStatus.providerName}` : provider.label;
        button.setAttribute("aria-pressed", String(key === activeProvider));
        button.dataset.provider = key;
            button.style.padding = "9px 13px";
        button.style.borderRadius = "999px";
            button.style.border = key === activeProvider ? `1px solid ${provider.color}` : "1px solid #d1d5db";
            button.style.background = key === activeProvider ? "linear-gradient(135deg, #f4f4f5 0%, #ffffff 100%)" : "#ffffff";
            button.style.color = key === activeProvider ? "#111827" : "#111827";
        button.style.cursor = "pointer";
            button.style.fontWeight = key === activeProvider ? "700" : "500";
            button.style.boxShadow = key === activeProvider ? "0 8px 18px rgba(15,17,21,0.10)" : "none";

        button.onclick = () => {
            activeProvider = key;
            renderProviderButtons(panel);
        };
        button.style.fontFamily = "inherit";

        row.appendChild(button);
    });

    const note = panel.querySelector("#provider-note");
    if (note) {
        note.innerText = activeProvider === "here"
            ? (extensionStatus?.model ? `Answers in this panel using ${extensionStatus.model}.` : "Answers in this panel using your API key.")
            : `Opens ${PROVIDERS[activeProvider].label} in a new tab with your question and the page context.`;
    }
}

function panelWidth() {
    return window.innerWidth <= 768 ? "100vw" : "480px";
}

function applyPanelShellStyle(panel) {
    if (window.innerWidth <= 768) {
        panel.style.top = "0";
        panel.style.right = "0";
        panel.style.width = "100vw";
        panel.style.height = "100vh";
        panel.style.borderRadius = "0";
        panel.style.border = "none";
        panel.style.borderLeft = "1px solid #e5e7eb";
        panel.style.background = "#ffffff";
        panel.style.boxShadow = "-8px 0 24px rgba(0,0,0,0.12)";
        panel.style.backdropFilter = "none";
        return;
    }

    panel.style.top = "18px";
    panel.style.right = "18px";
    panel.style.width = panelWidth();
    panel.style.height = "calc(100vh - 36px)";
    panel.style.borderRadius = "34px";
    panel.style.border = "1px solid rgba(203, 213, 225, 0.8)";
    panel.style.borderLeft = "1px solid rgba(203, 213, 225, 0.8)";
    panel.style.background = "linear-gradient(180deg, rgba(255,255,255,0.84) 0%, rgba(244,244,245,0.94) 100%)";
    panel.style.boxShadow = "0 28px 80px rgba(15, 23, 42, 0.22)";
    panel.style.backdropFilter = "blur(18px)";
}

/** The address to open for a provider: with the prompt in it when the site supports that and it isn't too long. */
function buildProviderUrl(providerKey, prompt) {
    const provider = PROVIDERS[providerKey];
    if (provider.queryUrl) {
        const url = provider.queryUrl + encodeURIComponent(prompt);
        if (url.length <= MAX_QUERY_URL_LENGTH) {
            return { url, prefilled: true };
        }
    }
    return { url: provider.siteUrl, prefilled: false };
}

async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch (_error) {
        return false;
    }
}

/** Opens another AI site with the question. The prompt is also copied, so it can be pasted if the site ignores ?q=. */
async function openProviderSite(providerKey, prompt) {
    const { url, prefilled } = buildProviderUrl(providerKey, prompt);
    const copied = await copyText(prompt);
    window.open(url, "_blank", "noopener,noreferrer");

    const label = PROVIDERS[providerKey].label;
    if (prefilled) {
        return `Opened ${label} with your question.${copied ? " It's also copied, in case the box is empty." : ""}`;
    }
    return copied
        ? `Opened ${label}. Your question and the page context are copied, so paste them into the chat box (Ctrl+V or Cmd+V).`
        : `Opened ${label}. Copying didn't work here, so use "Copy prompt" and paste it there.`;
}

function showSetupMessage(responseBox, message) {
    responseBox.replaceChildren();
    const text = document.createElement("p");
    text.textContent = message;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Open settings";
    button.style.cssText = "margin-top:4px; padding:8px 14px; border-radius:12px; border:0; background:#18181b; color:#fff; cursor:pointer; font:inherit;";
    button.onclick = () => sendRuntimeMessage({ type: "OPEN_SETTINGS" });
    responseBox.append(text, button);
}

function askProvider(panel) {
    const responseBox = panel.querySelector("#response");
    const askButtonEl = panel.querySelector("#ask");
    const userQuestion = panel.querySelector("#prompt").value.trim();

    if (!userQuestion) {
        responseBox.innerText = "Please type your question first.";
        panel.querySelector("#prompt").focus();
        return;
    }

    if (!isExtensionRuntimeAvailable() && activeProvider === "here") {
        responseBox.innerText = getExtensionUnavailableMessage();
        return;
    }

    // Other AI sites: open them with the question and context.
    if (activeProvider !== "here") {
        const fullPrompt = buildApiPrompt(userQuestion, currentSelection, currentContext);
        openProviderSite(activeProvider, fullPrompt).then((message) => {
            responseBox.innerText = message;
        });
        return;
    }

    askButtonEl.disabled = true;
    askButtonEl.innerText = "Thinking...";
    responseBox.innerText = "";
    const visualAidsBox = panel.querySelector("#visual-aids");
    if (visualAidsBox) {
        visualAidsBox.replaceChildren();
        visualAidsBox.style.display = "none";
    }

    // Refresh context at ask-time to include the latest page/chat state.
    currentContext = extractContextBundle(currentSelection);
    updateContextMode(panel);

    const fullPrompt = buildApiPrompt(userQuestion, currentSelection, currentContext);

    sendRuntimeMessage({ type: "ASK_AI", prompt: fullPrompt, history: conversationHistory }).then((response) => {
        askButtonEl.disabled = false;
        askButtonEl.innerText = "Ask AI";

        if (!response || !response.ok) {
            const msg = (response && response.error) || "Unknown error";
            if (response && response.needsSetup) {
                showSetupMessage(responseBox, msg);
            } else {
                responseBox.innerText = `Error: ${msg}`;
            }
            return;
        }

        // The answer is Markdown; the renderer escapes everything before formatting it.
        responseBox.innerHTML = AskAIMarkdown.render(response.answer);
        responseBox.scrollIntoView({ behavior: "smooth", block: "start" });

        updateVisualAids(panel, userQuestion, currentSelection, currentContext, response.answer);

        conversationHistory.push({ role: "user", content: fullPrompt });
        conversationHistory.push({ role: "assistant", content: response.answer });
        if (conversationHistory.length > 10) {
            conversationHistory = conversationHistory.slice(-10);
        }
        updateHistoryCount(panel);
    });
}

function attachEscapeHandler() {
    if (escapeHandlerAttached) {
        return;
    }

    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            const panel = getPanel();
            if (panel) {
                panel.remove();
            }
        }
    });

    escapeHandlerAttached = true;
}

function openPanel() {
    let panel = getPanel();

    if (!panel) {
        panel = document.createElement("div");
        panel.id = "ask-ai-panel";

        panel.style.position = "fixed";
        panel.style.maxWidth = "100vw";
        panel.style.zIndex = "2147483647";
        panel.style.color = "#111827";
        panel.style.overflowY = "auto";
        panel.style.fontFamily = "Segoe UI, system-ui, -apple-system, sans-serif";
        panel.style.fontSize = "14px";
        panel.style.lineHeight = "1.45";
        panel.setAttribute("role", "dialog");
        panel.setAttribute("aria-label", "Ask AI");
        panel.style.padding = "16px";
        panel.style.boxSizing = "border-box";
        applyPanelShellStyle(panel);

        panel.innerHTML = buildPanelHtml();
        getUiRoot().appendChild(panel);

        panel.querySelector("#ask-ai-close").onclick = () => {
            panel.remove();
        };

        panel.querySelector("#clear-history").onclick = () => {
            conversationHistory = [];
            selectedAnchorElement = null;
            updateHistoryCount(panel);
            panel.querySelector("#response").innerText = "History cleared.";
        };

        panel.querySelector("#ask").onclick = () => {
            askProvider(panel);
        };

        panel.querySelector("#copy").onclick = async () => {
            const responseBox = panel.querySelector("#response");
            const userQuestion = panel.querySelector("#prompt").value.trim();
            const fullPrompt = userQuestion
                ? buildApiPrompt(userQuestion, currentSelection, currentContext)
                : buildApiPrompt("Explain this", currentSelection, currentContext);
            responseBox.innerText = (await copyText(fullPrompt)) ? "Prompt copied, with the page context." : "Could not copy automatically on this page.";
        };

        panel.querySelector("#prompt").addEventListener("keydown", (event) => {
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                askProvider(panel);
            }
        });

        window.addEventListener("resize", () => {
            const currentPanel = getPanel();
            if (currentPanel) {
                applyPanelShellStyle(currentPanel);
            }
        });

        updateHistoryCount(panel);
        attachEscapeHandler();
    }

    panel.querySelector("#question").innerText = currentSelection;
    panel.querySelector("#prompt").value = "";
    panel.querySelector("#prompt").focus();
    renderProviderButtons(panel);
    updateContextMode(panel);

    // Settings may have changed since the last time the panel opened.
    getExtensionStatus(true).then((status) => {
        renderProviderButtons(panel);
        if (!status.hasKey && activeProvider === "here") {
            showSetupMessage(panel.querySelector("#response"), "Add an API key in settings to get answers here, or pick ChatGPT, Claude, Gemini or Perplexity above to ask on their site.");
        }
    });

    removeAskButton();
}

// For unit tests (ignored by Chrome).
if (typeof module !== "undefined") {
    module.exports = {
        buildApiPrompt,
        buildProviderUrl,
        detectSiteProfile,
        isFullPageIntent,
        truncateText,
        normalizeText,
        renderVisualAids,
        isSafeImageUrl,
        PROVIDERS,
        MAX_FINAL_PROMPT_CHARS,
        MAX_QUERY_URL_LENGTH
    };
}
