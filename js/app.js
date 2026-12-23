import { auth, db } from "./firebase.js";
import { uploadImage } from "./upload.js";
import { renderMarkdown, attachCopyButtons } from "./format.js";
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
let currentUser = null;
let currentChatId = null;
let pendingFile = null;
let unsubscribeMessages = null;
let typingTimeout = null;
let isTyping = false;

$("loginBtn").onclick = async () => {
  try {
    await signInWithEmailAndPassword(auth, $("email").value, $("password").value);
  } catch (e) { $("authError").textContent = e.message; }
};

$("registerBtn").onclick = async () => {
  try {
    const cred = await createUserWithEmailAndPassword(auth, $("email").value, $("password").value);
    const uid = cred.user.uid;
    await setDoc(doc(db, "users", uid), {
      email: cred.user.email,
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
  } catch (e) { $("authError").textContent = e.message; }
};

onAuthStateChanged(auth, (user) => {
  if (user) {
    currentUser = user;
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

$("openSidebar").onclick = () => {
  $("sidebar").classList.add("open");
  $("sidebarOverlay").classList.remove("hidden");
};
$("closeSidebar").onclick = () => {
  $("sidebar").classList.remove("open");
  $("sidebarOverlay").classList.add("hidden");
};
$("sidebarOverlay").onclick = () => {
  $("sidebar").classList.remove("open");
  $("sidebarOverlay").classList.add("hidden");
};
$("newChatBtn").onclick = () => {
  $("sidebar").classList.remove("open");
  $("sidebarOverlay").classList.add("hidden");
  $("messages").classList.add("hidden");
  $("welcome").classList.remove("hidden");
  $("wakingIndicator").classList.add("hidden");
};

$("fileInput").onchange = (e) => {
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
    remove.onclick = () => { pendingFile = null; preview.innerHTML = ""; $("fileInput").value = ""; };
    preview.appendChild(remove);
  }
};

// KULLANICI YAZARKEN → admin görsün diye firestore'a işaret koy
$("messageInput").oninput = () => {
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
};

function loadMessages() {
  const q = query(
    collection(db, "chats", currentChatId, "messages"),
    orderBy("createdAt")
  );
  unsubscribeMessages = onSnapshot(q, (snap) => {
    const list = [];
    snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
    renderMessages(list);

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
  });
}

function renderMessages(list) {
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
      p.innerHTML = renderMarkdown(m.text);
      div.appendChild(p);
    }
    box.appendChild(div);
  }
  attachCopyButtons(box);
  box.scrollTop = box.scrollHeight;
}

$("inputForm").onsubmit = async (e) => {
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

  await updateDoc(doc(db, "chats", currentChatId), {
    lastMessageAt: serverTimestamp(),
    status: "waiting",
    userTyping: false
  });

  isTyping = false;
  $("messageInput").value = "";
  pendingFile = null;
  $("preview").innerHTML = "";
  $("fileInput").value = "";
};
