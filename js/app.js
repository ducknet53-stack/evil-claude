import { auth, db } from "./firebase.js";
import { uploadImage } from "./upload.js";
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
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import {
  doc, setDoc, collection, query, orderBy, onSnapshot,
  serverTimestamp, updateDoc
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

const $ = (id) => document.getElementById(id);
let currentChatId = null;
let pendingFile = null;
let unsubscribeMessages = null;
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
        status: "waiting",
        userTyping: false,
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
  if (user) {
    currentChatId = user.uid;
    $("authScreen").classList.add("hidden");
    $("appScreen").classList.remove("hidden");
    setGreeting(user.email);
    loadMessages();
  } else {
    $("authScreen").classList.remove("hidden");
    $("appScreen").classList.add("hidden");
    if (unsubscribeMessages) unsubscribeMessages();
  }
});

function setGreeting(email) {
  const name = email.split("@")[0];
  $("greeting").textContent = `Mutlu yıllar, ${name}`;
}

$("openSidebar")?.addEventListener("click", () => {
  $("sidebar").classList.add("open");
  $("sidebarOverlay").classList.remove("hidden");
});
$("closeSidebar")?.addEventListener("click", () => {
  $("sidebar").classList.remove("open");
  $("sidebarOverlay").classList.add("hidden");
});
$("sidebarOverlay")?.addEventListener("click", () => {
  $("sidebar").classList.remove("open");
  $("sidebarOverlay").classList.add("hidden");
});
$("newChatBtn")?.addEventListener("click", () => {
  $("sidebar").classList.remove("open");
  $("sidebarOverlay").classList.add("hidden");
  $("messages").classList.add("hidden");
  $("welcome").classList.remove("hidden");
  $("wakingIndicator").classList.add("hidden");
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
    if (last && last.sender === "user") {
      $("wakingIndicator").classList.remove("hidden");
    } else {
      $("wakingIndicator").classList.add("hidden");
    }
  }, (error) => {
    console.error("mesajlar yüklenemedi", error);
  });
}

async function renderMessages(list) {
  const { renderMarkdown, attachCopyButtons } = await loadFormat();
  const box = $("messages");
  box.innerHTML = "";
  for (const m of list) {
    const div = document.createElement("div");
    div.className = `msg ${m.sender === "user" ? "user" : "ai"}`;
    if (m.imageUrl) {
      const img = document.createElement("img");
      img.src = m.imageUrl;
      img.className = "msg-image";
      div.appendChild(img);
    }
    if (m.text) {
      const p = document.createElement("div");
      p.className = "msg-text";
      p.innerHTML = await renderMarkdown(m.text);
      div.appendChild(p);
    }
    box.appendChild(div);
  }
  attachCopyButtons(box);
  box.scrollTop = box.scrollHeight;
}

$("inputForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = $("messageInput").value.trim();
  if (!text && !pendingFile) return;

  const msgRef = doc(collection(db, "chats", currentChatId, "messages"));
  let imageUrl = null;
  if (pendingFile) imageUrl = await uploadImage(pendingFile);

  await setDoc(msgRef, {
    sender: "user",
    text: text || "",
    imageUrl: imageUrl || null,
    createdAt: serverTimestamp()
  });

  await setDoc(doc(db, "chats", currentChatId), {
    lastMessageAt: serverTimestamp(),
    status: "waiting",
    userTyping: false
  }, { merge: true });

  isTyping = false;
  $("messageInput").value = "";
  pendingFile = null;
  $("preview").innerHTML = "";
  $("fileInput").value = "";
});
