importScripts("config.js");

chrome.runtime.onInstalled.addListener(() => {
    console.log("Ask AI extension installed");
});

function getAIConfig(apiKey) {
    const explicitBaseUrl = typeof OPENAI_BASE_URL !== "undefined" ? OPENAI_BASE_URL : "";
    const explicitModel = typeof OPENAI_MODEL !== "undefined" ? OPENAI_MODEL : "";

    if (explicitBaseUrl && explicitModel) {
        return {
            providerName: "custom",
            endpoint: explicitBaseUrl,
            model: explicitModel
        };
    }

    if (apiKey && apiKey.startsWith("gsk_")) {
        return {
            providerName: "Groq",
            endpoint: "https://api.groq.com/openai/v1/chat/completions",
            model: explicitModel || "llama-3.3-70b-versatile"
        };
    }

    return {
        providerName: "OpenAI",
        endpoint: explicitBaseUrl || "https://api.openai.com/v1/chat/completions",
        model: explicitModel || "gpt-4o-mini"
    };
}

async function callAI(apiKey, messages) {
    const config = getAIConfig(apiKey);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 35000);

    let response;
    try {
        response = await fetch(config.endpoint, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${apiKey}`
            },
            body: JSON.stringify({
                model: config.model,
                messages,
                temperature: 0.35,
                max_tokens: 900
            }),
            signal: controller.signal
        });
    } catch (error) {
        if (error && error.name === "AbortError") {
            throw new Error("Request timed out after 35s. Try a shorter question or smaller selection.");
        }
        throw error;
    } finally {
        clearTimeout(timeoutId);
    }

    if (!response.ok) {
        const err = await response.text();
        throw new Error(`${config.providerName} error ${response.status}: ${err}`);
    }

    const data = await response.json();
    return data.choices?.[0]?.message?.content?.trim() || "No response.";
}

async function generateAIImageDataUrl(apiKey, prompt) {
    if (!apiKey || apiKey === "your-key-here") {
        throw new Error("API key not set. Paste your key in config.js.");
    }

    if (apiKey.startsWith("gsk_")) {
        throw new Error("Image generation is not available with the current Groq key.");
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 45000);

    let response;
    try {
        response = await fetch("https://api.openai.com/v1/images/generations", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${apiKey}`
            },
            body: JSON.stringify({
                model: "gpt-image-1",
                prompt,
                size: "1024x1024"
            }),
            signal: controller.signal
        });
    } catch (error) {
        if (error && error.name === "AbortError") {
            throw new Error("Image generation timed out after 45s.");
        }
        throw error;
    } finally {
        clearTimeout(timeoutId);
    }

    if (!response.ok) {
        const err = await response.text();
        throw new Error(`Image API error ${response.status}: ${err}`);
    }

    const data = await response.json();
    const base64Image = data?.data?.[0]?.b64_json;
    if (!base64Image) {
        throw new Error("Image API returned no image.");
    }

    return `data:image/png;base64,${base64Image}`;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    (async () => {
        try {
            if (message.type === "ASK_AI") {
                const apiKey = OPENAI_API_KEY;
                if (!apiKey || apiKey === "your-key-here") {
                    sendResponse({ ok: false, error: "API key not set. Paste your key in config.js." });
                    return;
                }
                const messages = [
                    {
                        role: "system",
                        content: "You are a teaching assistant inside a browser extension. The user asks doubts about selected web content, often from learning videos and articles. Use provided context to infer what is being taught. Give detailed and easy-to-understand explanations by default in simple language. Prefer this flow: 1) Quick meaning, 2) Detailed explanation in plain words, 3) Key points as bullets, 4) Practical example when useful. If user explicitly asks for brief output, keep it short. Always prioritize accuracy and clarity."
                    },
                    ...(message.history || []).slice(-10),
                    { role: "user", content: message.prompt }
                ];
                const answer = await callAI(apiKey, messages);
                sendResponse({ ok: true, answer });
            } else if (message.type === "GET_AI_PROVIDER_INFO") {
                const apiKey = OPENAI_API_KEY;
                if (!apiKey || apiKey === "your-key-here") {
                    sendResponse({ ok: true, providerName: "unknown", supportsNativeImages: false });
                    return;
                }

                const config = getAIConfig(apiKey);
                sendResponse({
                    ok: true,
                    providerName: config.providerName,
                    supportsNativeImages: !apiKey.startsWith("gsk_")
                });
            } else if (message.type === "GENERATE_AI_IMAGE") {
                const apiKey = OPENAI_API_KEY;
                const imagePrompt = (message.prompt || "").trim();

                if (!imagePrompt) {
                    sendResponse({ ok: false, error: "Image prompt missing." });
                    return;
                }

                const imageDataUrl = await generateAIImageDataUrl(apiKey, imagePrompt);
                sendResponse({ ok: true, imageDataUrl });
            } else {
                sendResponse({ ok: false, error: "Unknown message type." });
            }
        } catch (error) {
            sendResponse({ ok: false, error: error.message || "Unexpected error." });
        }
    })();
    return true;
});
