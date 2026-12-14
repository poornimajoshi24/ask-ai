// Ask AI — a small, safe Markdown renderer for AI answers.
// Everything is HTML-escaped first, so text from the model can never inject markup or scripts.
// Supports headings, bold, italic, inline code, fenced code blocks, bullet and numbered lists,
// block quotes and http(s) links.
(function (global) {
    function escapeHtml(text) {
        return String(text)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function inline(text) {
        // Pull inline code out first so its contents are not formatted.
        const codes = [];
        let out = escapeHtml(text).replace(/`([^`]+)`/g, (_m, code) => {
            codes.push(code);
            return `\u0000${codes.length - 1}\u0000`;
        });
        out = out
            .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
            .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, "$1<em>$2</em>")
            .replace(/(^|[^_\w])_([^_\n]+)_(?!\w)/g, "$1<em>$2</em>")
            .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
        return out.replace(/\u0000(\d+)\u0000/g, (_m, i) => `<code>${codes[Number(i)]}</code>`);
    }

    function render(markdown) {
        const lines = String(markdown || "").replace(/\r\n?/g, "\n").split("\n");
        const html = [];
        let list = null; // "ul" | "ol"
        let paragraph = [];

        const flushParagraph = () => {
            if (paragraph.length) {
                html.push(`<p>${paragraph.map(inline).join("<br>")}</p>`);
                paragraph = [];
            }
        };
        const closeList = () => {
            if (list) {
                html.push(`</${list}>`);
                list = null;
            }
        };

        for (let i = 0; i < lines.length; i += 1) {
            const line = lines[i];

            const fence = line.match(/^\s*```/);
            if (fence) {
                flushParagraph();
                closeList();
                const code = [];
                i += 1;
                while (i < lines.length && !/^\s*```/.test(lines[i])) {
                    code.push(lines[i]);
                    i += 1;
                }
                html.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`);
                continue;
            }

            const heading = line.match(/^\s*(#{1,6})\s+(.*)$/);
            if (heading) {
                flushParagraph();
                closeList();
                const level = Math.min(heading[1].length + 2, 6); // keep headings small inside the panel
                html.push(`<h${level}>${inline(heading[2])}</h${level}>`);
                continue;
            }

            const bullet = line.match(/^\s*[-*+]\s+(.*)$/);
            const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
            if (bullet || numbered) {
                flushParagraph();
                const type = bullet ? "ul" : "ol";
                if (list !== type) {
                    closeList();
                    html.push(`<${type}>`);
                    list = type;
                }
                html.push(`<li>${inline((bullet || numbered)[1])}</li>`);
                continue;
            }

            const quote = line.match(/^\s*>\s?(.*)$/);
            if (quote) {
                flushParagraph();
                closeList();
                html.push(`<blockquote>${inline(quote[1])}</blockquote>`);
                continue;
            }

            if (!line.trim()) {
                flushParagraph();
                closeList();
                continue;
            }

            closeList();
            paragraph.push(line.trim());
        }
        flushParagraph();
        closeList();
        return html.join("");
    }

    const api = { render, escapeHtml };
    global.AskAIMarkdown = api;
    if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
