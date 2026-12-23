import { app, auth, db } from "./firebase.js";
import { getMessaging, getToken, onMessage } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging.js";
import { doc, setDoc } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

const VAPID_KEY = "BHOkJuJBxzGPHDt9WxcIG-0qLzhYzdvdsQfYvUW53_MiQqbdsCvf73OPc1Cy8Vdm1Y497ov4kUmkbgYJ00Pt2ZA";

// Bildirim izni iste, token'ı kullanıcının dokümanına kaydet
export async function enablePush() {
  const user = auth.currentUser;
  if (!user) return "önce giriş yap";
  if (!("Notification" in window) || !("serviceWorker" in navigator)) return "bu tarayıcı desteklemiyor";
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return "bildirim izni verilmedi";
  const reg = await navigator.serviceWorker.register("/firebase-messaging-sw.js");
  await reg.update().catch(() => {});
  const messaging = getMessaging(app);
  const token = await getToken(messaging, { vapidKey: VAPID_KEY, serviceWorkerRegistration: reg });
  if (!token) return "token alınamadı";
  await setDoc(doc(db, "users", user.uid), { email: user.email, fcmToken: token }, { merge: true });
  onMessage(messaging, () => {}); // sayfa açıkken ses/titreşim zaten var
  return "bildirimler açıldı ✅";
}

// Mesaj gönderince karşı tarafa push iste (hata olursa sessiz)
export async function sendPush(payload) {
  try {
    const user = auth.currentUser;
    if (!user) return;
    const idToken = await user.getIdToken();
    await fetch("/api/notify", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + idToken },
      body: JSON.stringify(payload),
    });
  } catch {}
}
