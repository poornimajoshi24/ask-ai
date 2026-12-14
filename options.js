// Ask AI — settings page. Saves to chrome.storage.local, which only this extension can read.
const fields = ["apiKey", "model", "baseUrl", "showImages", "aiImages"];
const $ = (id) => document.getElementById(id);

function setStatus(text, tone = "") {
    const el = $("status");
    el.textContent = text;
    el.className = tone;
}

function describeKey(key) {
    const k = key.trim();
    if (!k) return { text: "No key yet. Groq keys are free at console.groq.com.", good: false };
    if (k.startsWith("gsk_")) return { text: "Groq key detected. Default model: openai/gpt-oss-120b.", good: true };
    if (k.startsWith("sk-")) return { text: "OpenAI key detected. Default model: gpt-4o-mini.", good: true };
    return { text: "Unknown key type. It will be sent to OpenAI unless you set a custom endpoint.", good: false };
}

function readForm() {
    return {
        apiKey: $("apiKey").value.trim(),
        model: $("model").value.trim(),
        baseUrl: $("baseUrl").value.trim(),
        showImages: $("showImages").checked,
        aiImages: $("aiImages").checked
    };
}

function refreshHints() {
    const custom = $("baseUrl").value.trim();
    const info = custom
        ? { text: `Custom endpoint: requests go to ${custom}.`, good: true }
        : describeKey($("apiKey").value);
    const hint = $("detected");
    hint.textContent = info.text;
    hint.className = info.good ? "hint good" : "hint";
    const isOpenAI = $("apiKey").value.trim().startsWith("sk-") && !$("baseUrl").value.trim();
    $("aiImages").disabled = !isOpenAI || !$("showImages").checked;
    if ($("aiImages").disabled) $("aiImages").checked = false;
}

async function load() {
    const saved = await chrome.storage.local.get(fields);
    $("apiKey").value = saved.apiKey || "";
    $("model").value = saved.model || "";
    $("baseUrl").value = saved.baseUrl || "";
    $("showImages").checked = !!saved.showImages;
    $("aiImages").checked = !!saved.aiImages;
    if (saved.baseUrl) document.querySelector("details").open = true;
    refreshHints();
}

$("apiKey").addEventListener("input", refreshHints);
$("baseUrl").addEventListener("input", refreshHints);
$("showImages").addEventListener("change", refreshHints);

$("toggleKey").addEventListener("click", () => {
    const input = $("apiKey");
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    $("toggleKey").textContent = show ? "Hide" : "Show";
});

$("settings").addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = readForm();
    if (values.baseUrl) {
        // A custom endpoint needs permission to be called from the extension.
        let origin;
        try {
            origin = new URL(values.baseUrl).origin;
        } catch {
            setStatus("The custom endpoint is not a valid URL.", "bad");
            return;
        }
        const granted = await chrome.permissions.request({ origins: [`${origin}/*`] });
        if (!granted) {
            setStatus("Permission for the custom endpoint was not granted, so it can't be used.", "bad");
            return;
        }
    }
    await chrome.storage.local.set(values);
    setStatus("Saved. Reload open tabs to use the new settings.", "good");
});

$("test").addEventListener("click", async () => {
    const button = $("test");
    button.disabled = true;
    setStatus("Testing…");
    try {
        const response = await chrome.runtime.sendMessage({ type: "TEST_CONNECTION", settings: readForm() });
        if (response?.ok) setStatus(`Connected to ${response.providerName} (${response.model}).`, "good");
        else setStatus(response?.error || "Test failed.", "bad");
    } catch (error) {
        setStatus(error.message, "bad");
    } finally {
        button.disabled = false;
    }
});

load();
