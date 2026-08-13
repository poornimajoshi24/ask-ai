export default async function handler(req, res) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");

    if (req.method === "OPTIONS") {
        return res.status(200).end();
    }

    if (req.method !== "POST") {
        return res.status(405).json({ error: "Method not allowed" });
    }

    const { prompt, history = [] } = req.body;

    if (!prompt) {
        return res.status(400).json({ error: "Prompt is required" });
    }

    const apiKey = process.env.OPENAI_API_KEY || process.env.GROQ_API_KEY;
    if (!apiKey) {
        return res.status(500).json({ error: "API key not configured on server" });
    }

    const explicitBaseUrl = process.env.OPENAI_BASE_URL || process.env.GROQ_BASE_URL;
    const explicitModel = process.env.OPENAI_MODEL || process.env.GROQ_MODEL;

    const endpoint = explicitBaseUrl || (apiKey.startsWith("gsk_")
        ? "https://api.groq.com/openai/v1/chat/completions"
        : "https://api.openai.com/v1/chat/completions");

    const model = explicitModel || (apiKey.startsWith("gsk_")
        ? "llama-3.3-70b-versatile"
        : "gpt-4o-mini");

    const messages = [
        {
            role: "system",
            content: "You are a teaching assistant inside a browser extension. The user asks doubts about selected web content, often from learning videos and articles. Use provided context to infer what is being taught. Give detailed and easy-to-understand explanations by default in simple language. Prefer this flow: 1) Quick meaning, 2) Detailed explanation in plain words, 3) Key points as bullets, 4) Practical example when useful. If user explicitly asks for brief output, keep it short. Always prioritize accuracy and clarity."
        },
        ...history.slice(-10),
        { role: "user", content: prompt }
    ];

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 35000);

    let response;
    try {
        response = await fetch(endpoint, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${apiKey}`
            },
            body: JSON.stringify({
                model,
                messages,
                temperature: 0.35,
                max_tokens: 900
            }),
            signal: controller.signal
        });
    } catch (error) {
        if (error && error.name === "AbortError") {
            return res.status(504).json({ error: "Request timed out after 35s. Try a smaller prompt." });
        }
        throw error;
    } finally {
        clearTimeout(timeoutId);
    }

    if (!response.ok) {
        const errorText = await response.text();
        return res.status(response.status).json({ error: errorText });
    }

    const data = await response.json();
    const answer = data.choices?.[0]?.message?.content?.trim() || "No response returned.";

    return res.status(200).json({ answer });
}
