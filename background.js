// Ask AI — background service worker.
// Talks to the AI provider so the API key never reaches web pages.
// Settings (API key, model, image options) live in chrome.storage.local and are edited on the options page.

const DEFAULT_SETTINGS = {
    apiKey: "",
    baseUrl: "",
    model: "",
    showImages: false,
    aiImages: false
};

const PROVIDERS = {
    groq: {
        name: "Groq",
        endpoint: "https://api.groq.com/openai/v1/chat/completions",
        model: "openai/gpt-oss-120b"
    },
    openai: {
        name: "OpenAI",
        endpoint: "https://api.openai.com/v1/chat/completions",
        model: "gpt-4o-mini"
    }
};

const SYSTEM_PROMPT = "You are a teaching assistant inside a browser extension. The user asks doubts about selected web content, often from learning videos and articles. Use provided context to infer what is being taught. Give detailed and easy-to-understand explanations by default in simple language. Prefer this flow: 1) Quick meaning, 2) Detailed explanation in plain words, 3) Key points as bullets, 4) Practical example when useful. If user explicitly asks for brief output, keep it short. Always prioritize accuracy and clarity. Format the answer in Markdown.";

async function getSettings() {
    const stored = await chrome.storage.local.get(DEFAULT_SETTINGS);
    return { ...DEFAULT_SETTINGS, ...stored };
}

/** Works out where to send requests: a custom endpoint, Groq (keys start with gsk_) or OpenAI. */
function getAIConfig(settings) {
    const key = (settings.apiKey || "").trim();
    const isGroq = key.startsWith("gsk_");
    const base = isGroq ? PROVIDERS.groq : PROVIDERS.openai;

    if (settings.baseUrl) {
        return { providerName: "Custom", endpoint: settings.baseUrl, model: settings.model || base.model, isGroq };
    }
    return { providerName: base.name, endpoint: base.endpoint, model: settings.model || base.model, isGroq };
}

/** Turns provider errors into sentences a user can act on. */
function describeHttpError(status, body, config) {
    const text = String(body || "");
    if (status === 401 || status === 403) {
        return `${config.providerName} rejected the API key. Check it in Ask AI settings.`;
    }
    if (status === 404 || /model_not_found|does not exist|decommissioned/i.test(text)) {
        return `The model "${config.model}" isn't available for this key. Pick another model in Ask AI settings.`;
    }
    if (status === 429) {
        const seconds = text.match(/try again in ([\d.]+)s/i)?.[1];
        return `${config.providerName} rate limit reached.${seconds ? ` Try again in about ${Math.ceil(Number(seconds))} seconds.` : " Wait a moment and try again."}`;
    }
    return `${config.providerName} error ${status}: ${text.slice(0, 300)}`;
}

async function postJson(url, apiKey, body, timeoutMs, timeoutMessage) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
            body: JSON.stringify(body),
            signal: controller.signal
        });
    } catch (error) {
        if (error && error.name === "AbortError") {
            throw new Error(timeoutMessage);
        }
        throw new Error("Could not reach the AI provider. Check your internet connection.");
    } finally {
        clearTimeout(timeoutId);
    }
}

async function callAI(settings, messages) {
    const config = getAIConfig(settings);
    const isReasoningModel = /gpt-oss/i.test(config.model);
    const body = {
        model: config.model,
        messages,
        temperature: 0.35,
        // Reasoning models spend part of the budget thinking, so they get more room.
        max_tokens: isReasoningModel ? 2500 : 1200,
        ...(isReasoningModel ? { reasoning_effort: "low" } : {})
    };

    const response = await postJson(config.endpoint, settings.apiKey.trim(), body, 45000, "The AI took longer than 45 seconds. Try a shorter question or a smaller selection.");
    if (!response.ok) {
        throw new Error(describeHttpError(response.status, await response.text(), config));
    }

    const data = await response.json();
    return { answer: data.choices?.[0]?.message?.content?.trim() || "No response.", model: config.model, providerName: config.providerName };
}

async function generateAIImageDataUrl(settings, prompt) {
    const config = getAIConfig(settings);
    if (config.isGroq || config.providerName === "Custom") {
        throw new Error("AI images need an OpenAI key.");
    }

    const response = await postJson(
        "https://api.openai.com/v1/images/generations",
        settings.apiKey.trim(),
        { model: "gpt-image-1", prompt, size: "1024x1024" },
        60000,
        "Image generation timed out."
    );
    if (!response.ok) {
        throw new Error(describeHttpError(response.status, await response.text(), { ...config, model: "gpt-image-1" }));
    }

    const data = await response.json();
    const base64Image = data?.data?.[0]?.b64_json;
    if (!base64Image) {
        throw new Error("The image API returned no image.");
    }
    return `data:image/png;base64,${base64Image}`;
}

const missingKey = { ok: false, needsSetup: true, error: "Add your API key in Ask AI settings first." };

async function handleMessage(message) {
    const settings = await getSettings();
    const hasKey = !!settings.apiKey.trim();

    switch (message.type) {
        case "ASK_AI": {
            if (!hasKey) return missingKey;
            const messages = [
                { role: "system", content: SYSTEM_PROMPT },
                ...(message.history || []).slice(-10),
                { role: "user", content: message.prompt }
            ];
            const result = await callAI(settings, messages);
            return { ok: true, ...result };
        }
        case "GET_STATUS": {
            const config = getAIConfig(settings);
            return {
                ok: true,
                hasKey,
                providerName: hasKey ? config.providerName : "",
                model: hasKey ? config.model : "",
                showImages: settings.showImages,
                aiImages: settings.aiImages && hasKey && !config.isGroq && config.providerName === "OpenAI"
            };
        }
        case "GENERATE_AI_IMAGE": {
            if (!hasKey) return missingKey;
            if (!settings.aiImages) return { ok: false, error: "AI images are turned off in settings." };
            const prompt = (message.prompt || "").trim();
            if (!prompt) return { ok: false, error: "Image prompt missing." };
            return { ok: true, imageDataUrl: await generateAIImageDataUrl(settings, prompt) };
        }
        case "TEST_CONNECTION": {
            const testSettings = { ...settings, ...(message.settings || {}) };
            if (!testSettings.apiKey.trim()) return missingKey;
            const result = await callAI(testSettings, [{ role: "user", content: "Reply with the single word: ready" }]);
            return { ok: true, providerName: result.providerName, model: result.model };
        }
        case "OPEN_SETTINGS":
            await chrome.runtime.openOptionsPage();
            return { ok: true };
        default:
            return { ok: false, error: "Unknown message type." };
    }
}

if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
        handleMessage(message)
            .then(sendResponse)
            .catch((error) => sendResponse({ ok: false, error: error.message || "Unexpected error." }));
        return true; // keep the channel open for the async reply
    });

    // Clicking the toolbar icon opens settings.
    chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

    // First install: open settings so the user can add a key.
    chrome.runtime.onInstalled.addListener(async (details) => {
        if (details.reason === "install") {
            const settings = await getSettings();
            if (!settings.apiKey) chrome.runtime.openOptionsPage();
        }
    });
}

// For unit tests (ignored by Chrome).
if (typeof module !== "undefined") {
    module.exports = { getAIConfig, describeHttpError, PROVIDERS, DEFAULT_SETTINGS };
}
