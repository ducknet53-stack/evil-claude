self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(clients.claim()));
importScripts("https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js");
firebase.initializeApp({
  apiKey: "AIzaSyA90cF0HLnIl1xgKIhO0DpiNCShTKN6SM4",
  authDomain: "evilclaude.firebaseapp.com",
  projectId: "evilclaude",
  storageBucket: "evilclaude.firebasestorage.app",
  messagingSenderId: "841659760521",
  appId: "1:841659760521:web:5c94e81fd27b7d29c1eb58"
});
const messaging = firebase.messaging();
messaging.onBackgroundMessage((payload) => {
  const title = payload.data?.title || payload.notification?.title || "Evil Claude";
  const body = payload.data?.body || payload.notification?.body || "Yeni mesajın var";
  self.registration.showNotification(title, {
    body,
    icon: "https://i.imgur.com/fokpTZI.png",
    data: { url: payload.data?.url || "/" },
  });
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(clients.openWindow(e.notification.data?.url || "/"));
});
