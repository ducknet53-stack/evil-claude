// Preview / Kod / Publish çalışma alanı (kullanıcı: sadece görür, admin: yazar)
import { db, auth } from "./firebase.js";
import {
  doc, setDoc, collection, onSnapshot, serverTimestamp, deleteDoc
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function initWorkspace({ isAdmin, getChatId, getEmail }) {
  const nav = document.createElement("nav");
  nav.className = "ws-nav";
  nav.hidden = true;
  nav.innerHTML = `
    <button data-view="chat" class="active" title="sohbet"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg><span>Sohbet</span></button>
    <button data-view="preview" title="preview"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg><span>Preview</span></button>
    <button data-view="code" title="kod"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/></svg><span>Kod</span></button>
    <button data-view="publish" title="publish"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/><path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"/></svg><span>Publish</span></button>`;
  document.body.appendChild(nav);

  const panel = document.createElement("div");
  panel.className = "ws-panel";
  panel.hidden = true;
  panel.innerHTML = `
    <header class="ws-head">
      <strong id="wsTitle">Preview</strong>
      <span id="wsActivityHead" class="ws-activity-head"></span>
      ${isAdmin ? '<button id="wsDoneBtn" class="logout-btn">✓ işlemi bitir</button>' : ""}
      <button id="wsClose" class="icon-top-btn" title="kapat">✕</button>
    </header>
    <div id="wsBody" class="ws-body"></div>`;
  document.body.appendChild(panel);
  const body = panel.querySelector("#wsBody");
  const title = panel.querySelector("#wsTitle");

  const activity = document.createElement("div");
  activity.id = "wsActivity";
  activity.className = "ws-activity";
  activity.hidden = true;
  const messagesEl = document.getElementById("messages");
  if (messagesEl) messagesEl.appendChild(activity);

  let chatId = null, chat = {}, files = [], view = "chat", openFile = null;
  let publishing = false, publishMsg = "";
  let unsubChat = null, unsubFiles = null;

  const setActivity = async (text, status = "working") => {
    if (!chatId) return;
    await setDoc(doc(db, "chats", chatId),
      { previewActivity: text, previewStatus: status, previewUpdatedAt: serverTimestamp() },
      { merge: true }).catch(() => {});
  };

  function assemble() {
    const byName = Object.fromEntries(files.map((f) => [f.name, f.content || ""]));
    let html = byName["index.html"] || "<p style='font-family:sans-serif;padding:2rem'>Henüz index.html yok.</p>";
    for (const [name, content] of Object.entries(byName)) {
      if (name.endsWith(".css")) {
        html = html.replace(new RegExp(`<link[^>]*href=["']${name}["'][^>]*>`, "i"), `<style>${content}</style>`);
      }
      if (name.endsWith(".js")) {
        html = html.replace(new RegExp(`<script[^>]*src=["']${name}["'][^>]*>\\s*</script>`, "i"), `<script>${content}<\/script>`);
      }
    }
    // srcdoc içinde # linki bile ana sayfayı yükler; tıklamayı yakalayıp elle kaydır
    const guard = "<script>document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a');if(!a)return;e.preventDefault();var h=a.getAttribute('href')||'';if(h.length>1&&h[0]==='#'){var t=document.getElementById(h.slice(1));if(t)t.scrollIntoView({behavior:'smooth'});}},true);<\/script>";
    return html.includes("</body>") ? html.replace("</body>", guard + "</body>") : html + guard;
  }

  function render() {
    if (messagesEl && !activity.isConnected) messagesEl.appendChild(activity);
    const on = !!chat.previewOn;
    nav.hidden = !on;
    document.body.classList.toggle("ws-on", on);
    if (!on) { panel.hidden = true; view = "chat"; }
    nav.querySelectorAll("button").forEach((b) =>
      b.classList.toggle("active", b.dataset.view === view));
    // aktivite satırı (sohbette, shimmer)
    if (on && chat.previewActivity) {
      activity.hidden = false;
      const done = chat.previewStatus === "done" && chat.status !== "waiting";
      activity.innerHTML = done
        ? `<div class="ws-done-card">
             <span class="ws-done-check"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg></span>
             <div class="ws-done-text"><strong>${esc(chat.previewActivity)}</strong><small>Site hazır, preview'dan bakabilirsin.</small></div>
             <button class="ws-done-open" type="button">Preview'ı aç</button>
           </div>`
        : `<img src="https://i.imgur.com/fokpTZI.png" alt="" /><span class="shimmer-text">${esc(chat.previewActivity)}</span>`;
      const openBtn = activity.querySelector(".ws-done-open");
      if (openBtn) openBtn.onclick = () => { view = "preview"; panel.hidden = false; render(); };
      if (messagesEl && activity.dataset.text !== chat.previewActivity) {
        activity.dataset.text = chat.previewActivity;
        messagesEl.scrollTop = messagesEl.scrollHeight;
      }
    } else activity.hidden = true;
    if (on && chat.previewStatus === "working") {
      document.getElementById("wakingIndicator")?.classList.add("hidden");
      document.getElementById("adminTyping")?.classList.add("hidden");
    }
    const doneBtnEl = panel.querySelector("#wsDoneBtn");
    if (doneBtnEl) {
      const isDone = chat.previewStatus === "done";
      doneBtnEl.disabled = isDone;
      doneBtnEl.textContent = isDone ? "✓ işlem bitti" : "✓ işlemi bitir";
      doneBtnEl.style.opacity = isDone ? "0.45" : "";
    }
    const head = panel.querySelector("#wsActivityHead");
    if (head) head.textContent = chat.previewActivity || "";
    if (panel.hidden) return;
    if (body.contains(document.activeElement) &&
        ["TEXTAREA", "INPUT", "SELECT"].includes(document.activeElement.tagName)) return;

    if (view === "preview") {
      title.textContent = "Preview";
      body.innerHTML = `<iframe class="ws-frame" sandbox="allow-scripts" title="preview"></iframe>`;
      body.querySelector("iframe").srcdoc = assemble();
    } else if (view === "code") {
      title.textContent = "Kod";
      if (!openFile && files.length) openFile = files[0].name;
      const cur = files.find((f) => f.name === openFile);
      body.innerHTML = `
        <div class="ws-files">
          ${files.map((f) => `<button class="ws-file ${f.name === openFile ? "active" : ""}" data-name="${esc(f.name)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg> ${esc(f.name)}</button>`).join("") || "<p class='ws-empty'>Henüz dosya yok.</p>"}
          ${isAdmin ? '<button id="wsNewFile" class="ws-file new">＋ yeni dosya</button>' : ""}
        </div>
        <div class="ws-editor">
          ${cur ? (isAdmin
            ? `<textarea id="wsCode" spellcheck="false">${esc(cur.content)}</textarea>
               <div class="ws-editor-bar"><span>${esc(cur.name)}</span>
               <button id="wsDeleteFile" class="logout-btn">sil</button>
               <button id="wsSaveFile" class="logout-btn">kaydet</button></div>`
            : `<pre class="ws-code">${esc(cur.content)}</pre>`)
          : "<p class='ws-empty'>Dosya seç.</p>"}
        </div>`;
      body.querySelectorAll(".ws-file[data-name]").forEach((b) => b.onclick = () => {
        openFile = b.dataset.name;
        if (isAdmin) setActivity(`${openFile} açılıyor`);
        render();
      });
      if (isAdmin) {
        const nf = body.querySelector("#wsNewFile");
        if (nf) nf.onclick = async () => {
          const name = (prompt("Dosya adı (örn. index.html, style.css, script.js)") || "").trim();
          if (!name || !chatId) return;
          await setDoc(doc(db, "chats", chatId, "files", name),
            { name, content: "", updatedAt: serverTimestamp() }).catch(() => {});
          openFile = name;
          setActivity(`${name} oluşturuldu`);
        };
        const codeBox = body.querySelector("#wsCode");
        if (codeBox) {
          let typingTimer = null;
          codeBox.addEventListener("input", () => {
            clearTimeout(typingTimer);
            typingTimer = setTimeout(() => setActivity(`${openFile} yazılıyor`), 600);
          });
        }
        const save = body.querySelector("#wsSaveFile");
        if (save) save.onclick = async () => {
          const content = body.querySelector("#wsCode").value;
          await setDoc(doc(db, "chats", chatId, "files", openFile),
            { name: openFile, content, updatedAt: serverTimestamp() }).catch(() => {});
          setActivity(`${openFile} kaydedildi`);
          save.textContent = "kaydedildi ✓";
          setTimeout(() => { save.textContent = "kaydet"; }, 1500);
        };
        const del = body.querySelector("#wsDeleteFile");
        if (del) del.onclick = async () => {
          if (!confirm(`${openFile} silinsin mi?`)) return;
          await deleteDoc(doc(db, "chats", chatId, "files", openFile)).catch(() => {});
          openFile = null;
        };
      }
    } else if (view === "publish") {
      title.textContent = "Publish";
      const req = chat.publishRequest;
      if (isAdmin) {
        body.innerHTML = req
          ? `<div class="ws-publish-card">
               <p><strong>Mail:</strong> ${esc(req.email)}</p>
               <p><strong>Site adı:</strong> ${esc(req.siteName)}</p>
               <p><strong>Nerede yayınlansın:</strong> ${esc(req.where)}</p>
               <p><strong>Açıklama:</strong> ${esc(req.note || "-")}</p>
               <p><strong>Durum:</strong> ${esc(req.status || "bekliyor")}</p>
               ${req.url ? `<p><strong>Link:</strong> <a href="${esc(req.url)}" target="_blank" rel="noopener">${esc(req.url)}</a></p>` : ""}
               <button id="wsPublishNow" class="ws-publish-btn" type="button">Hemen yayınla (Vercel)</button>
               <p class="ws-empty" id="wsPublishMsg">${publishing ? '<span class="shimmer-text">Site yayınlanıyor</span>' : esc(publishMsg)}</p>
               <label>veya linki elle yapıştır<input id="wsPublishUrl" placeholder="https://..." value="${esc(req.url || "")}" /></label>
               <button id="wsPublishDone" class="logout-btn">✓ linkle yayınlandı işaretle</button>
             </div>`
          : "<p class='ws-empty'>Bu sohbette publish isteği yok.</p>";
        const doneBtn = body.querySelector("#wsPublishDone");
        if (doneBtn) doneBtn.onclick = () => {
          const url = body.querySelector("#wsPublishUrl").value.trim();
          if (!url) { body.querySelector("#wsPublishMsg").textContent = "Önce linki yapıştır."; return; }
          setDoc(doc(db, "chats", chatId),
            { publishRequest: { ...req, status: "yayınlandı", url } }, { merge: true }).catch(() => {});
        };
        const nowBtn = body.querySelector("#wsPublishNow");
        if (nowBtn) nowBtn.onclick = async () => {
          const msg = body.querySelector("#wsPublishMsg");
          publishing = true; publishMsg = ""; nowBtn.disabled = true; msg.innerHTML = '<span class="shimmer-text">Site yayınlanıyor</span>'; setActivity("Site yayınlanıyor");
          try {
            const idToken = await auth.currentUser.getIdToken();
            const r = await fetch("/api/publish", {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: "Bearer " + idToken },
              body: JSON.stringify({ siteName: req.siteName, files })
            });
            const data = await r.json();
            if (data.ok) {
              await setDoc(doc(db, "chats", chatId),
                { publishRequest: { ...req, status: "yayınlandı", url: data.url } }, { merge: true });
              publishMsg = "Yayınlandı: " + data.url; setActivity("Site yayınlandı", "done");
            } else { publishMsg = "Yayınlanamadı: " + (data.reason || data.error || "bilinmeyen hata"); setActivity("Yayınlanamadı"); }
          } catch (e) { publishMsg = "Yayınlanamadı: " + e.message; setActivity("Yayınlanamadı"); }
          publishing = false; render();
        };
      } else {
        body.innerHTML = `
          <form id="wsPublishForm" class="ws-publish-form">
            <label>Site adı<input id="wsSiteName" required placeholder="örn. Benim Sitem" value="${esc(req?.siteName || "")}" /></label>
            <label>Nerede yayınlansın?
              <select id="wsWhere">
                ${["Fark etmez", "Vercel", "Netlify", "GitHub Pages"].map((o) =>
                  `<option ${req?.where === o ? "selected" : ""}>${o}</option>`).join("")}
              </select></label>
            <label>Not (isteğe bağlı)<textarea id="wsNote" rows="3" placeholder="örn. alan adım olsun">${esc(req?.note || "")}</textarea></label>
            <button class="ws-publish-btn" type="submit">Yayın isteği gönder</button>
            ${req ? `<p class="ws-empty">İsteğin gönderildi · durum: ${esc(req.status || "bekliyor")}</p>` : ""}
            ${req?.url ? `<p class="ws-empty">Siten yayında: <a href="${esc(req.url)}" target="_blank" rel="noopener">${esc(req.url)}</a></p>` : ""}
          </form>`;
        body.querySelector("#wsPublishForm").onsubmit = async (e) => {
          e.preventDefault();
          await setDoc(doc(db, "chats", chatId), {
            publishRequest: {
              email: getEmail() || "",
              siteName: body.querySelector("#wsSiteName").value.trim(),
              where: body.querySelector("#wsWhere").value,
              note: body.querySelector("#wsNote").value.trim(),
              status: "bekliyor",
              at: new Date().toISOString()
            }
          }, { merge: true }).catch(() => {});
        };
      }
    }
  }

  nav.querySelectorAll("button").forEach((b) => b.onclick = () => {
    document.activeElement?.blur();
    view = b.dataset.view;
    panel.hidden = view === "chat";
    render();
  });
  panel.querySelector("#wsClose").onclick = () => { view = "chat"; panel.hidden = true; render(); };
  const doneBtn = panel.querySelector("#wsDoneBtn");
  if (doneBtn) doneBtn.onclick = () => setActivity("İşlem bitti", "done");
  if (!isAdmin) {
    document.getElementById("inputForm")?.addEventListener("submit", () => {
      if (chat.previewOn) setTimeout(() => setActivity("Düşünüyorum"), 600);
    });
  }
  // admin mesaj gönderince işlem otomatik bitti sayılır
  if (isAdmin) {
    document.getElementById("inputForm")?.addEventListener("submit", () => {
      if (chat.previewOn && chat.previewStatus === "working") {
        setTimeout(() => setActivity("İşlem bitti", "done"), 800);
      }
    });
  }

  // admin: preview aç/kapat düğmesi (limit satırına)
  let toggleBtn = null;
  if (isAdmin) {
    toggleBtn = document.createElement("button");
    toggleBtn.className = "logout-btn";
    toggleBtn.textContent = "preview: kapalı";
    document.querySelector(".limit-bar")?.appendChild(toggleBtn);
    toggleBtn.onclick = async () => {
      if (!chatId) return;
      const on = !chat.previewOn;
      await setDoc(doc(db, "chats", chatId),
        { previewOn: on, previewStatus: on ? "working" : chat.previewStatus || "done",
          previewActivity: on ? "Çalışma alanı açıldı" : chat.previewActivity || "" },
        { merge: true }).catch(() => {});
    };
  }

  setInterval(() => {
    const id = getChatId();
    if (id === chatId) return;
    chatId = id; chat = {}; files = []; openFile = null; view = "chat"; panel.hidden = true;
    unsubChat?.(); unsubFiles?.();
    if (!chatId) { render(); return; }
    unsubChat = onSnapshot(doc(db, "chats", chatId), (snap) => {
      chat = snap.exists() ? snap.data() : {};
      if (toggleBtn) toggleBtn.textContent = chat.previewOn ? "preview: AÇIK" : "preview: kapalı";
      render();
    }, () => {});
    unsubFiles = onSnapshot(collection(db, "chats", chatId, "files"), (snap) => {
      files = snap.docs.map((d) => d.data()).sort((a, b) => a.name.localeCompare(b.name));
      if (!panel.hidden && view !== "publish") render();
    }, () => {});
    render();
  }, 500);
}
