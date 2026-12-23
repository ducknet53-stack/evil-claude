import { marked } from "https://cdn.jsdelivr.net/npm/marked@12.0.0/lib/marked.esm.js";

marked.use({
  tokenizer: {
    del() {
      const rule = /\*\*([^*]+)\*\*/;
      const match = rule.exec(this.src);
      if (match) return { type: "strong", raw: match[0], text: match[1] };
    },
    em() {
      const rule = /\*([^*]+)\*/;
      const match = rule.exec(this.src);
      if (match) return { type: "strong", raw: match[0], text: match[1] };
    }
  }
});

export function renderMarkdown(text) {
  if (!text) return "";
  return marked.parse(text);
}

export function attachCopyButtons(container) {
  const blocks = container.querySelectorAll("pre");
  blocks.forEach((pre) => {
    if (pre.querySelector(".copy-btn")) return;
    const btn = document.createElement("button");
    btn.className = "copy-btn";
    btn.textContent = "kopyala";

    btn.onclick = async () => {
      const code = pre.querySelector("code")?.innerText || pre.innerText;
      try {
        await navigator.clipboard.writeText(code);
        btn.textContent = "kopyalandı";
        setTimeout(() => { btn.textContent = "kopyala"; }, 1500);
      } catch {
        const ta = document.createElement("textarea");
        ta.value = code;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
        btn.textContent = "kopyalandı";
        setTimeout(() => { btn.textContent = "kopyala"; }, 1500);
      }
    };
    pre.style.position = "relative";
    pre.appendChild(btn);
  });
}
