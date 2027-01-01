const admin = require("firebase-admin");
if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)),
  });
}
const ref = () => admin.firestore().collection("config").doc("poll");
module.exports = async (req, res) => {
  try {
    if (req.method === "GET") {
      const snap = await ref().get();
      const d = snap.exists ? snap.data() : {};
      return res.status(200).json({ open: d.open || 0, closed: d.closed || 0 });
    }
    if (req.method === "POST") {
      const choice = req.body && req.body.choice;
      if (choice !== "open" && choice !== "closed") return res.status(400).json({ error: "choice" });
      const result = await admin.firestore().runTransaction(async (tx) => {
        const snap = await tx.get(ref());
        const d = snap.exists ? snap.data() : {};
        const next = { open: d.open || 0, closed: d.closed || 0 };
        next[choice] += 1;
        tx.set(ref(), next, { merge: true });
        return next;
      });
      return res.status(200).json(result);
    }
    return res.status(405).json({ error: "method" });
  } catch (e) {
    return res.status(500).json({ error: String(e.message || e) });
  }
};
