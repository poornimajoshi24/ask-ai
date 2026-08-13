let selectedText = "";

window.addEventListener("message", (event) => {
    console.log("Panel received message:", event.data);

    if (event.data.type === "ASK_AI") {

        selectedText = event.data.text;

        document.getElementById("question").innerText =
            "Selected text:\n" + selectedText;

        document.getElementById("prompt").value =
            "Explain this:\n" + selectedText;
    }

});

document.getElementById("ask").onclick = () => {

    const prompt = document.getElementById("prompt").value;

    document.getElementById("response").innerText =
        "AI response would appear here.\n\nPrompt sent:\n" + prompt;

    console.log("Prompt sent:", prompt);
};