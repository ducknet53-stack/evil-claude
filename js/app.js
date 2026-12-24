import { auth, db } from "./firebase.js";
import { uploadImage } from "./upload.js";
import { enablePush, sendPush } from "./push.js";
// format.js (marked) bilerek statik import edilmiyor: markdown tarafında
// bir hata olursa giriş/kayıt butonları bir daha ölmesin diye tembel yükleniyor.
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
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import {
  doc, setDoc, collection, query, orderBy, onSnapshot,
  serverTimestamp, updateDoc, where
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

const $ = (id) => document.getElementById(id);
let currentChatId = null;
let currentUser = null;
let myChats = [];
let adminTyping = false;
let lastSender = null;
let hasAdminReply = false;
let prevMsgCount = null;
let pendingFile = null;
let unsubscribeMessages = null;
let unsubscribeChats = null;
let unsubscribeChatDoc = null;
let unsubscribeUserDoc = null;
const DAILY_LIMIT = 20;
let maintenanceOn = false;
let todayCount = 0;
let typingTimeout = null;
let isTyping = false;

function showAuthError(msg) {
  const el = $("authError");
  if (el) el.textContent = msg;
}

function setAuthBusy(busy) {
  $("loginBtn").disabled = busy;
  $("registerBtn").disabled = busy;
}

for (const id of ["email", "password"]) {
  $(id).addEventListener("keydown", (e) => {
    if (e.key === "Enter") $("loginBtn").click();
  });
}

$("termsLink")?.addEventListener("click", (e) => {
  e.preventDefault();
  $("termsModal").classList.remove("hidden");
});
$("termsClose")?.addEventListener("click", () => {
  $("termsModal").classList.add("hidden");
});
$("termsModal")?.addEventListener("click", (e) => {
  if (e.target === $("termsModal")) $("termsModal").classList.add("hidden");
});

$("loginBtn").addEventListener("click", async () => {
  const email = $("email").value.trim();
  const pass = $("password").value;
  if (!email || !pass) return showAuthError("mail ve şifre yaz");
  showAuthError("");
  setAuthBusy(true);
  try {
    await signInWithEmailAndPassword(auth, email, pass);
  } catch (e) {
    showAuthError(
      e.code === "auth/invalid-credential" || e.code === "auth/wrong-password"
        ? "mail veya şifre yanlış"
        : e.code === "auth/operation-not-allowed"
        ? "email/şifre girişi firebase'de kapalı"
        : e.message
    );
  } finally {
    setAuthBusy(false);
  }
});

$("registerBtn").addEventListener("click", async () => {
  const email = $("email").value.trim();
  const pass = $("password").value;
  if (!email || !pass) return showAuthError("mail ve şifre yaz");
  if (pass.length < 6) return showAuthError("şifre en az 6 karakter olmalı");
  if (!$("termsCheck").checked) {
    return showAuthError("kayıt için Güvenlik Kuralları ve Hizmet Şartları'nı kabul etmelisin");
  }
  showAuthError("");
  setAuthBusy(true);
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, pass);
    const uid = cred.user.uid;
    // Hesap oluştu; profil/sohbet dokümanı yazılamazsa kayıt başarısız
    // sayılmasın, kullanıcı zaten giriş yapmış durumda.
    try {
      await setDoc(doc(db, "users", uid), {
        email: cred.user.email,
        termsAcceptedAt: serverTimestamp(),
        termsVersion: "2026-12-23",
        createdAt: serverTimestamp()
      });
      await setDoc(doc(db, "chats", uid), {
        userId: uid,
        userEmail: cred.user.email,
        title: "Yeni sohbet",
        status: "waiting",
        userTyping: false,
        adminTyping: false,
        lastMessageAt: serverTimestamp(),
        createdAt: serverTimestamp()
      });
    } catch (docError) {
      console.error("profil/sohbet dokümanı yazılamadı", docError);
    }
  } catch (e) {
    showAuthError(
      e.code === "auth/email-already-in-use"
        ? "bu mail zaten kayıtlı"
        : e.code === "auth/invalid-email"
        ? "mail geçersiz"
        : e.code === "auth/operation-not-allowed"
        ? "email/şifre kaydı firebase'de kapalı"
        : e.message
    );
  } finally {
    setAuthBusy(false);
  }
});

onAuthStateChanged(auth, (user) => {
  $("loadingScreen")?.classList.add("hidden");
  if (user) {
    currentUser = user;
    $("authScreen").classList.add("hidden");
    $("appScreen").classList.remove("hidden");
    setGreeting(user.email);
    watchLimit(user);
    loadMyChats();
  } else {
    currentUser = null;
    currentChatId = null;
    $("authScreen").classList.remove("hidden");
    $("appScreen").classList.add("hidden");
    if (unsubscribeMessages) unsubscribeMessages();
    if (unsubscribeChats) unsubscribeChats();
    if (unsubscribeChatDoc) unsubscribeChatDoc();
    if (unsubscribeUserDoc) unsubscribeUserDoc();
  }
});


function todayStr() {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

function watchLimit(user) {
  if (unsubscribeUserDoc) unsubscribeUserDoc();
  unsubscribeUserDoc = onSnapshot(doc(db, "users", user.uid), (d) => {
    const data = d.exists() ? d.data() : {};
    todayCount = data.msgDate === todayStr() ? (data.msgCount || 0) : 0;
    updateLimitUI();
  }, () => {});
}

function updateLimitUI() {
  const left = Math.max(0, DAILY_LIMIT - todayCount);
  const el = $("limitInfo");
  if (!el) return;
  if (left <= 0) {
    el.textContent = "";
    el.classList.remove("full");
    $("messageInput").disabled = true;
    $("inputForm").hidden = true;
    $("limitCard").hidden = maintenanceOn;
  } else {
    el.textContent = `bugün kalan mesaj: ${left}/${DAILY_LIMIT}`;
    el.classList.remove("full");
    $("messageInput").disabled = false;
    $("inputForm").hidden = maintenanceOn;
    $("limitCard").hidden = true;
    $("messageInput").placeholder = "Evil Claude'a yaz";
  }
}

function setGreeting(email) {
  const name = email.split("@")[0];
  $("greeting").textContent = `Mutlu yıllar, ${name}`;
}

$("logoutBtn")?.addEventListener("click", () => signOut(auth));

function formatTime(ts) {
  const d = ts?.toDate?.();
  if (!d) return "";
  return d.toLocaleString("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function loadMyChats() {
  const q = query(collection(db, "chats"), where("userId", "==", currentUser.uid));
  unsubscribeChats = onSnapshot(q, (snap) => {
    myChats = [];
    snap.forEach((d) => myChats.push({ id: d.id, ...d.data() }));
    myChats.sort((a, b) =>
      (b.lastMessageAt?.toMillis?.() || 0) - (a.lastMessageAt?.toMillis?.() || 0));
    renderMyChats();
    if (!currentChatId) {
      // En son sohbeti aç; hiç yoksa eski tek-sohbet dokümanına düş.
      selectChat(myChats[0]?.id || currentUser.uid);
    }
  }, (error) => {
    console.error("sohbetler yüklenemedi", error);
    if (!currentChatId) selectChat(currentUser.uid);
  });
}

function renderMyChats() {
  const el = $("myChatList");
  el.innerHTML = "";
  if (myChats.length === 0) {
    el.textContent = "henüz sohbet yok";
    return;
  }
  for (const c of myChats) {
    const btn = document.createElement("button");
    btn.className = "my-chat-item" + (c.id === currentChatId ? " active" : "");
    const title = document.createElement("div");
    title.className = "my-chat-title";
    title.textContent = c.title || c.lastMessageText || "Sohbet";
    const meta = document.createElement("div");
    meta.className = "my-chat-meta" + (c.status === "waiting" ? " waiting" : "");
    meta.textContent =
      (c.status === "waiting" ? "● cevap bekleniyor · " : "") + formatTime(c.lastMessageAt);
    btn.append(title, meta);
    btn.onclick = () => {
      selectChat(c.id);
      $("chatDrawer").classList.add("hidden");
    };
    el.appendChild(btn);
  }
}

function selectChat(chatId) {
  currentChatId = chatId;
  adminTyping = false;
  lastSender = null;
  hasAdminReply = false;
  prevMsgCount = null;
  renderMyChats();
  if (unsubscribeChatDoc) unsubscribeChatDoc();
  unsubscribeChatDoc = onSnapshot(doc(db, "chats", chatId), (d) => {
    adminTyping = !!(d.exists() && d.data().adminTyping);
    updateIndicators();
  }, () => {});
  loadMessages();
}

function updateIndicators() {
  // Admin yazıyorsa logo + turuncu noktalar; "uyandırılıyor" o sırada gizli.
  // Admin cevap verince ikisi de gider.
  $("adminTyping").classList.toggle("hidden", !adminTyping);
  $("wakingIndicator").classList.toggle(
    "hidden", adminTyping || lastSender !== "user");
  // İlk cevap öncesi "uyandırılıyor", sohbet başladıktan sonra "düşünüyor"
  const scroller = $("messages");
  scroller.scrollTop = scroller.scrollHeight;
  $("wakingText").textContent = hasAdminReply
    ? "Düşünüyorum"
    : "Evil Claude uyandırılıyor...";
}

async function newChat() {
  $("sendError").textContent = "";
  try {
    const ref = doc(collection(db, "chats"));
    await setDoc(ref, {
      userId: currentUser.uid,
      userEmail: currentUser.email,
      title: "Yeni sohbet",
      status: "active",
      userTyping: false,
      adminTyping: false,
      lastMessageAt: serverTimestamp(),
      createdAt: serverTimestamp()
    });
    selectChat(ref.id);
    $("chatDrawer").classList.add("hidden");
    $("messageInput").focus();
  } catch (error) {
    console.error("yeni sohbet açılamadı", error);
    $("sendError").textContent =
      "yeni sohbet açılamadı (Firestore kurallarının güncellenmesi gerekebilir)";
  }
}

$("newChatBtn")?.addEventListener("click", newChat);
$("newChatBtn2")?.addEventListener("click", newChat);
$("openChatsBtn")?.addEventListener("click", () =>
  $("chatDrawer").classList.remove("hidden"));
$("closeChatsBtn")?.addEventListener("click", () =>
  $("chatDrawer").classList.add("hidden"));
$("chatDrawer")?.addEventListener("click", (e) => {
  if (e.target === $("chatDrawer")) $("chatDrawer").classList.add("hidden");
});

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

$("messageInput")?.addEventListener("input", () => {
  if (!currentChatId) return;
  const hasText = $("messageInput").value.length > 0;
  if (hasText && !isTyping) {
    isTyping = true;
    updateDoc(doc(db, "chats", currentChatId), { userTyping: true }).catch(() => {});
  }
  clearTimeout(typingTimeout);
  typingTimeout = setTimeout(() => {
    if (isTyping) {
      isTyping = false;
      updateDoc(doc(db, "chats", currentChatId), { userTyping: false }).catch(() => {});
    }
  }, 2000);
});

function loadMessages() {
  if (unsubscribeMessages) unsubscribeMessages();
  const q = query(
    collection(db, "chats", currentChatId, "messages"),
    orderBy("createdAt")
  );
  unsubscribeMessages = onSnapshot(q, async (snap) => {
    const list = [];
    snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
    await renderMessages(list);

    if (list.length === 0) {
      $("welcome").classList.remove("hidden");
      $("messages").classList.add("hidden");
    } else {
      $("welcome").classList.add("hidden");
      $("messages").classList.remove("hidden");
    }

    const last = list[list.length - 1];
    lastSender = last ? last.sender : null;
    // Yeni admin cevabı bildirimi (ilk yükleme hariç, sayfa arka plandayken)
    if (prevMsgCount !== null && list.length > prevMsgCount &&
        last && last.sender !== "user" && document.hidden) notifyNewMessage();
    prevMsgCount = list.length;
    hasAdminReply = list.some((m) => m.sender !== "user");
    updateIndicators();
  }, (error) => {
    console.error("mesajlar yüklenemedi", error);
  });
}

async function renderMessages(list) {
  const { renderMarkdown, attachCopyButtons } = await loadFormat();
  const box = $("messageList");
  box.innerHTML = "";
  for (const m of list) {
    const div = document.createElement("div");
    div.className = `msg ${m.sender === "user" ? "user" : "ai"}`;
    const content = document.createElement("div");
    content.className = "msg-content";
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
  const scroller = $("messages");
  scroller.scrollTop = scroller.scrollHeight;
}

$("inputForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = $("messageInput").value.trim();
  if (!text && !pendingFile) return;
  if (todayCount >= DAILY_LIMIT) {
    $("sendError").textContent = "Günlük mesaj limitin doldu. Yarın tekrar gel 😴";
    return;
  }
  $("sendError").textContent = "";
  $("messageInput").value = "";
  autoGrow();

  try {
    const msgRef = doc(collection(db, "chats", currentChatId, "messages"));
    let imageUrl = null;
    if (pendingFile) imageUrl = await uploadImage(pendingFile);

    await setDoc(msgRef, {
      sender: "user",
      text: text || "",
      imageUrl: imageUrl || null,
      createdAt: serverTimestamp()
    });

    const current = myChats.find((c) => c.id === currentChatId);
    const patch = {
      lastMessageAt: serverTimestamp(),
      lastMessageText: text || "📷 görsel",
      status: "waiting",
      userTyping: false
    };
    if (!current?.title || current.title === "Yeni sohbet") {
      patch.title = (text || "Görsel").slice(0, 40);
    }
    await setDoc(doc(db, "chats", currentChatId), patch, { merge: true });
    todayCount += 1;
    updateLimitUI();
    setDoc(doc(db, "users", currentUser.uid),
      { msgDate: todayStr(), msgCount: todayCount }, { merge: true }).catch(() => {});
    sendPush({ toAdmin: true, title: "Evil Claude · yeni mesaj",
      body: (currentUser.email || "kullanıcı") + ": " + (text || "📷 görsel").slice(0, 80),
      url: "/admin.html" });
  } catch (error) {
    console.error("mesaj gönderilemedi", error);
    $("sendError").textContent = "mesaj gönderilemedi, tekrar dene";
    $("messageInput").value = text;
    autoGrow();
    return;
  }

  isTyping = false;
  pendingFile = null;
  $("preview").innerHTML = "";
  $("fileInput").value = "";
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

// Bakım modu: config/site dokümanını dinle
onSnapshot(doc(db, "config", "site"), (snap) => {
  maintenanceOn = !!(snap.exists() && snap.data().maintenance);
  const card = $("maintenanceCard");
  if (card) card.hidden = !maintenanceOn;
  updateLimitUI();
}, () => {});

import("./workspace.js?v=20261224-17").then((m) => m.initWorkspace({ isAdmin: false, getChatId: () => currentChatId, getEmail: () => (currentUser && currentUser.email) })).catch(() => {});
