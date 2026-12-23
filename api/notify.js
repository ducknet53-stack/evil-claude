const admin = require("firebase-admin");

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)),
  });
}

const ADMIN_EMAIL = "liveinbox1@outlook.com";

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "method" });
  try {
    const idToken = (req.headers.authorization || "").replace("Bearer ", "");
    const decoded = await admin.auth().verifyIdToken(idToken);
    const { toAdmin, toUid, title, body, url } = req.body || {};
    const db = admin.firestore();
    let token = null;
    if (toAdmin) {
      const snap = await db.collection("users").where("email", "==", ADMIN_EMAIL).limit(1).get();
      token = snap.empty ? null : snap.docs[0].data().fcmToken;
    } else if (toUid) {
      if (decoded.email !== ADMIN_EMAIL) return res.status(403).json({ error: "only admin" });
      const d = await db.collection("users").doc(toUid).get();
      token = d.exists ? d.data().fcmToken : null;
    }
    if (!token) return res.status(200).json({ ok: false, reason: "no token" });
    await admin.messaging().send({
      token,
      notification: { title: title || "Evil Claude", body: body || "Yeni mesajın var" },
      data: { url: url || "/" },
      webpush: { fcmOptions: { link: url || "/" } },
    });
    return res.status(200).json({ ok: true });
  } catch (e) {
    return res.status(500).json({ error: String(e.message || e) });
  }
};
