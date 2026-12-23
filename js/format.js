import { marked } from "https://cdn.jsdelivr.net/npm/marked@12.0.0/lib/marked.esm.js";

// Not: marked'in tokenizer'ında "em" diye bir metot yok; eskiden
// tokenizer.em tanımlamak marked.use() içinde hata fırlatıyordu,
// bu da format.js'yi import eden app.js/admin.js modüllerinin
// hiç çalışmamasına (giriş/kayıt butonlarının ölü olmasına) yol açıyordu.
// Standart markdown: **kalın**, *eğik* (marked varsayılanı yeterli).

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
    btn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
    btn.title = "kopyala";
    btn.setAttribute("aria-label", "kopyala");

    btn.onclick = async () => {
      const code = pre.querySelector("code")?.innerText || pre.innerText;
      try {
        await navigator.clipboard.writeText(code);
        btn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>`;
        setTimeout(() => { btn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
    btn.title = "kopyala";
    btn.setAttribute("aria-label", "kopyala"); }, 1500);
      } catch {
        const ta = document.createElement("textarea");
        ta.value = code;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
        btn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>`;
        setTimeout(() => { btn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
    btn.title = "kopyala";
    btn.setAttribute("aria-label", "kopyala"); }, 1500);
      }
    };
    pre.style.position = "relative";
    pre.appendChild(btn);
  });
}
