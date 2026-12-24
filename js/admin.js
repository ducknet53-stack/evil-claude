import { auth, db } from "./firebase.js";
import { uploadImage } from "./upload.js";
import { enablePush, sendPush } from "./push.js";
// format.js (marked) tembel yükleniyor: markdown hatası admin girişini öldürmesin.
let formatModule = null;
async function loadFormat() {
  if (!formatModule) {
    try {
      formatModule = await import("./format.js");
    } catch {
      formatModule = {
        renderMarkdown: (text) =>
          text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"),
        attachCopyButtons: () => {}
      };
    }
  }
  return formatModule;
}
import {
  signInWithEmailAndPassword,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import {
  collection, query, orderBy, onSnapshot, doc,
  setDoc, updateDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

const ADMIN_EMAIL = "liveinbox1@outlook.com";
const $ = (id) => document.getElementById(id);
let currentChatId = null;
let pendingFile = null;
let unsubMessages = null;
let unsubChats = null;
let unsubChatDoc = null;
let allChats = [];
let prevChatTimes = null;
let currentEmail = "";
let currentUserId = "";
let unsubUserDoc = null;
let adminTypingTimeout = null;
let isAdminTyping = false;

$("loginBtn").addEventListener("click", async () => {
  const email = $("email").value.trim();
  const pass = $("password").value;
  if (!email || !pass) {
    $("authError").textContent = "mail ve şifre yaz";
    return;
  }
  $("loginBtn").disabled = true;
  $("authError").textContent = "";
  try {
    await signInWithEmailAndPassword(auth, email, pass);
  } catch (e) {
    $("authError").textContent =
      e.code === "auth/invalid-credential" || e.code === "auth/wrong-password"
        ? "mail veya şifre yanlış"
        : e.message;
  } finally {
    $("loginBtn").disabled = false;
  }
});

$("logoutBtn").addEventListener("click", () => {
  document.body.classList.remove("chat-open");
  signOut(auth);
});

$("backBtn").addEventListener("click", () => {
  document.body.classList.remove("chat-open");
});

for (const id of ["email", "password"]) {
  $(id).addEventListener("keydown", (e) => {
    if (e.key === "Enter") $("loginBtn").click();
  });
}

function showPanelError(msg) {
  const el = $("chatList");
  el.innerHTML = "";
  const div = document.createElement("div");
  div.className = "chat-item";
  div.textContent = msg;
  el.appendChild(div);
}

onAuthStateChanged(auth, (user) => {
  $("loadingScreen")?.classList.add("hidden");
  if (user && user.email === ADMIN_EMAIL) {
    $("authScreen").classList.add("hidden");
    $("adminScreen").classList.remove("hidden");
    loadChats();
  } else if (user) {
    $("authError").textContent = "bu hesap admin değil.";
    signOut(auth);
  } else {
    $("authScreen").classList.remove("hidden");
    $("adminScreen").classList.add("hidden");
    if (unsubMessages) unsubMessages();
    if (unsubChats) unsubChats();
    if (unsubChatDoc) unsubChatDoc();
  }
});

function loadChats() {
  // orderBy kullanılmıyor: lastMessageAt alanı olmayan sohbetler listeden düşerdi.
  // Sıralama istemcide yapılıyor.
  unsubChats = onSnapshot(collection(db, "chats"), (snap) => {
    const list = [];
    snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
    list.sort((a, b) =>
      (b.lastMessageAt?.toMillis?.() || 0) - (a.lastMessageAt?.toMillis?.() || 0));
    // Yeni kullanıcı mesajı bildirimi (ilk yükleme hariç)
    if (prevChatTimes) {
      const fresh = list.some((c) => c.status === "waiting" &&
        (c.lastMessageAt?.toMillis?.() || 0) > (prevChatTimes[c.id] || 0) &&
        (document.hidden || c.id !== currentChatId));
      if (fresh) notifyNewMessage();
    }
    prevChatTimes = {};
    for (const c of list) prevChatTimes[c.id] = c.lastMessageAt?.toMillis?.() || 0;
    allChats = list;
    const waiting = list.filter((c) => c.status === "waiting").length;
    $("chatsHeading").textContent =
      "Sohbetler" + (waiting ? ` (${waiting} bekleyen)` : "");
    if (list.length === 0) {
      showPanelError("henüz sohbet yok");
      return;
    }
    renderChatList(list);
  }, (error) => {
    console.error("sohbetler yüklenemedi", error);
    showPanelError(
      error.code === "permission-denied"
        ? "Firestore izni yok: kurallarda admin mailine chats okuma izni verilmeli (repo'daki firestore.rules dosyasına bak)"
        : "sohbetler yüklenemedi: " + error.message
    );
  });
}

function formatTime(ts) {
  const d = ts?.toDate?.();
  if (!d) return "";
  return d.toLocaleString("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

$("chatSearch")?.addEventListener("input", () => {
  const q = $("chatSearch").value.trim().toLowerCase();
  renderChatList(!q ? allChats : allChats.filter((c) =>
    (c.userEmail || "").toLowerCase().includes(q) ||
    (c.title || "").toLowerCase().includes(q)));
});

function renderChatList(list) {
  const el = $("chatList");
  el.innerHTML = "";
  if (list.length === 0) {
    showPanelError("sonuç yok");
    return;
  }
  for (const c of list) {
    const div = document.createElement("div");
    const isNew = c.status === "waiting" && c.id !== currentChatId;
    div.className = "chat-item" + (c.id === currentChatId ? " active" : "") + (isNew ? " new-msg" : "");
    const statusText = c.userTyping
      ? "✎ yazıyor..."
      : (c.status === "waiting" ? "● bekliyor" : "cevaplandı");
    const emailDiv = document.createElement("div");
    emailDiv.className = "chat-email";
    emailDiv.textContent = c.userEmail || c.id;
    const titleDiv = document.createElement("div");
    titleDiv.className = "chat-title";
    titleDiv.textContent = c.title || c.lastMessageText || "Sohbet";
    const statusDiv = document.createElement("div");
    statusDiv.className = "chat-status " + (c.status || "");
    statusDiv.textContent = statusText + " · " + formatTime(c.lastMessageAt);
    div.append(emailDiv, titleDiv, statusDiv);
    if (c.lastMessageText && c.lastMessageText !== c.title) {
      const previewDiv = document.createElement("div");
      previewDiv.className = "chat-preview";
      previewDiv.textContent = c.lastMessageText;
      div.appendChild(previewDiv);
    }
    div.dataset.chatId = c.id;
    div.onclick = () => selectChat(c.id, c.userEmail, c.title, c.userId);
    el.appendChild(div);
  }
}

function selectChat(chatId, email, title, userId) {
  setAdminTyping(false);
  currentChatId = chatId;
  currentEmail = email || "";
  currentUserId = userId || "";
  watchUserLimit(userId || chatId);
  $("currentEmail").textContent = email;
  $("currentTitle").textContent = title || "";
  $("adminError").textContent = "";
  document.body.classList.add("chat-open");
  document.querySelectorAll(".chat-item").forEach((el) =>
    el.classList.toggle("active", el.dataset.chatId === chatId));
  if (unsubMessages) unsubMessages();
  if (unsubChatDoc) unsubChatDoc();

  unsubChatDoc = onSnapshot(doc(db, "chats", chatId), (d) => {
    if (!d.exists()) return;
    const data = d.data();
    if (data.userTyping) {
      $("typingIndicator").classList.remove("hidden");
      $("messages").scrollTop = $("messages").scrollHeight;
    } else {
      $("typingIndicator").classList.add("hidden");
    }
  }, (error) => console.error("sohbet durumu yüklenemedi", error));

  const q = query(
    collection(db, "chats", chatId, "messages"),
    orderBy("createdAt")
  );
  unsubMessages = onSnapshot(q, async (snap) => {
    const list = [];
    snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
    await renderMessages(list);
  }, (error) => {
    console.error("mesajlar yüklenemedi", error);
    $("messages").textContent = "mesajlar yüklenemedi: " + error.message;
  });
}

async function renderMessages(list) {
  const { renderMarkdown, attachCopyButtons } = await loadFormat();
  const box = $("messages");
  box.innerHTML = "";
  for (const m of list) {
    const div = document.createElement("div");
    div.className = `msg ${m.sender === "user" ? "user" : "ai"}`;
    const label = document.createElement("div");
    label.className = "msg-label";
    label.textContent =
      (m.sender === "user" ? (currentEmail || "kullanıcı") : "Evil Claude (sen)") +
      " · " + formatTime(m.createdAt);
    const content = document.createElement("div");
    content.className = "msg-content";
    content.appendChild(label);
    if (m.sender !== "user") {
      const avatar = document.createElement("img");
      avatar.src = "https://i.imgur.com/fokpTZI.png";
      avatar.alt = "Evil Claude";
      avatar.className = "msg-avatar";
      div.appendChild(avatar);
    }
    if (m.imageUrl) {
      const img = document.createElement("img");
      img.src = m.imageUrl;
      img.className = "msg-image";
      content.appendChild(img);
    }
    if (m.text) {
      const p = document.createElement("div");
      p.className = "msg-text";
      p.innerHTML = await renderMarkdown(m.text);
      content.appendChild(p);
    }
    div.appendChild(content);
    box.appendChild(div);
  }
  attachCopyButtons(box);
  box.scrollTop = box.scrollHeight;
}

$("fileInput")?.addEventListener("change", (e) => {
  pendingFile = e.target.files[0];
  const preview = $("preview");
  preview.innerHTML = "";
  if (pendingFile) {
    const img = document.createElement("img");
    img.src = URL.createObjectURL(pendingFile);
    img.className = "preview-img";
    preview.appendChild(img);
    const remove = document.createElement("button");
    remove.textContent = "×";
    remove.className = "preview-remove";
    remove.onclick = () => {
      pendingFile = null;
      preview.innerHTML = "";
      $("fileInput").value = "";
    };
    preview.appendChild(remove);
  }
});

function setAdminTyping(value) {
  if (!currentChatId || isAdminTyping === value) return;
  isAdminTyping = value;
  updateDoc(doc(db, "chats", currentChatId), { adminTyping: value }).catch(() => {});
}

$("messageInput")?.addEventListener("input", () => {
  if (!currentChatId) return;
  if ($("messageInput").value.length > 0) setAdminTyping(true);
  clearTimeout(adminTypingTimeout);
  adminTypingTimeout = setTimeout(() => setAdminTyping(false), 2000);
});

$("inputForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentChatId) {
    $("adminError").textContent = "önce bir sohbet seç";
    return;
  }
  const text = $("messageInput").value.trim();
  if (!text && !pendingFile) return;
  $("adminError").textContent = "";
  $("sendBtn").disabled = true;
  $("messageInput").value = "";
  autoGrow();

  try {
    const msgRef = doc(collection(db, "chats", currentChatId, "messages"));
    let imageUrl = null;
    if (pendingFile) imageUrl = await uploadImage(pendingFile);

    await setDoc(msgRef, {
      sender: "evilclaude",
      text: text || "",
      imageUrl: imageUrl || null,
      createdAt: serverTimestamp()
    });

    await setDoc(doc(db, "chats", currentChatId), {
      lastMessageAt: serverTimestamp(),
      lastMessageText: text || "📷 görsel",
      status: "active",
      adminTyping: false
    }, { merge: true });
    sendPush({ toUid: currentUserId || currentChatId, title: "Evil Claude",
      body: (text || "📷 görsel").slice(0, 80), url: "/" });
    isAdminTyping = false;
  } catch (error) {
    console.error("cevap gönderilemedi", error);
    $("adminError").textContent =
      error.code === "permission-denied"
        ? "gönderilemedi: Firestore izni yok, kuralları yayınladın mı?"
        : "gönderilemedi: " + error.message;
    $("messageInput").value = text;
    autoGrow();
    return;
  } finally {
    $("sendBtn").disabled = false;
  }

  pendingFile = null;
  $("preview").innerHTML = "";
  $("fileInput").value = "";
  $("messageInput").focus();
});

// Çok satırlı yazı: otomatik büyür, Enter gönderir (telefonda Enter alt satır, gönder butonu gönderir)
const messageBox = $("messageInput");
function autoGrow() {
  messageBox.style.height = "auto";
  messageBox.style.height = Math.min(messageBox.scrollHeight, 140) + "px";
}
messageBox?.addEventListener("input", autoGrow);
messageBox?.addEventListener("keydown", (e) => {
  const isTouch = window.matchMedia("(pointer: coarse)").matches;
  if (e.key === "Enter" && !e.shiftKey && !isTouch) {
    e.preventDefault();
    $("inputForm").requestSubmit();
  }
});

// Kullanıcının günlük limitini sıfırla
$("resetLimitBtn")?.addEventListener("click", async () => {
  if (!currentChatId) { $("adminError").textContent = "önce bir sohbet seç"; return; }
  const uid = currentUserId || currentChatId;
  try {
    await setDoc(doc(db, "users", uid), { msgCount: 0 }, { merge: true });
    $("adminError").textContent = "limit sıfırlandı ✅";
  } catch (e) {
    console.error(e);
    $("adminError").textContent = "limit sıfırlanamadı";
  }
});

// Seçili kullanıcının kalan hakkını göster
function watchUserLimit(uid) {
  if (unsubUserDoc) unsubUserDoc();
  const el = $("userLimitInfo");
  if (el) el.textContent = "";
  unsubUserDoc = onSnapshot(doc(db, "users", uid), (d) => {
    const data = d.exists() ? d.data() : {};
    const now = new Date();
    const today = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0");
    const used = data.msgDate === today ? (data.msgCount || 0) : 0;
    if (el) el.textContent = `kullanıcının kalan hakkı: ${Math.max(0, 20 - used)}/20`;
  }, () => { if (el) el.textContent = "kalan hak okunamadı (kurallar?)"; });
}

// Bildirim: ses + titreşim + sekme başlığı (sayfa açıkken)
let audioCtx = null;
document.addEventListener("click", () => {
  if (!audioCtx) { try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch {} }
  if (audioCtx?.state === "suspended") audioCtx.resume();
}, { passive: true });
const baseTitle = document.title;
function notifyNewMessage() {
  try { navigator.vibrate?.([120, 60, 120]); } catch {}
  if (audioCtx) {
    try {
      const t = audioCtx.currentTime;
      [880, 1174].forEach((f, i) => {
        const o = audioCtx.createOscillator(), g = audioCtx.createGain();
        o.frequency.value = f; o.type = "sine";
        g.gain.setValueAtTime(0.0001, t + i * 0.15);
        g.gain.exponentialRampToValueAtTime(0.18, t + i * 0.15 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.15 + 0.28);
        o.connect(g).connect(audioCtx.destination);
        o.start(t + i * 0.15); o.stop(t + i * 0.15 + 0.3);
      });
    } catch {}
  }
  if (document.hidden) document.title = "(1) yeni mesaj · " + baseTitle;
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) document.title = baseTitle;
});

$("pushBtn")?.addEventListener("click", async () => {
  const r = await enablePush().catch(() => "hata");
  $("pushBtn").classList.toggle("on", r.includes("✅"));
  $("pushBtn").title = r;
});

// Bakım modu aç/kapat
let maintenanceOn = false;
onSnapshot(doc(db, "config", "site"), (snap) => {
  maintenanceOn = !!(snap.exists() && snap.data().maintenance);
  const b = $("maintenanceBtn");
  if (b) b.textContent = maintenanceOn ? "bakım: AÇIK" : "bakım: kapalı";
}, () => {});
$("maintenanceBtn")?.addEventListener("click", async () => {
  try {
    await setDoc(doc(db, "config", "site"), { maintenance: !maintenanceOn }, { merge: true });
  } catch (e) {
    const el = $("adminError");
    if (el) el.textContent = "bakım modu değiştirilemedi (Firestore kurallarını güncelle)";
  }
});

import("./workspace.js?v=20261224-14").then((m) => m.initWorkspace({ isAdmin: true, getChatId: () => currentChatId, getEmail: () => currentEmail })).catch(() => {});
