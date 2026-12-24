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
    if (decoded.email !== ADMIN_EMAIL) return res.status(403).json({ error: "only admin" });
    if (!process.env.VERCEL_TOKEN) return res.status(200).json({ ok: false, reason: "no vercel token" });
    const { siteName, files } = req.body || {};
    const name = String(siteName || "evil-claude-site").toLowerCase()
      .replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "evil-claude-site";
    const list = (files || []).filter((f) => f && f.name && typeof f.content === "string")
      .map((f) => ({ file: f.name, data: f.content }));
    if (!list.length) return res.status(200).json({ ok: false, reason: "no files" });
    let teamQuery = "";
    try {
      const tr = await fetch("https://api.vercel.com/v2/teams", {
        headers: { Authorization: `Bearer ${process.env.VERCEL_TOKEN}` },
      });
      const td = await tr.json().catch(() => ({}));
      const team = td.teams && td.teams[0];
      if (team) teamQuery = "?teamId=" + team.id;
    } catch {}
    const r = await fetch("https://api.vercel.com/v13/deployments" + teamQuery, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.VERCEL_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ name, files: list, projectSettings: { framework: null }, target: "production" }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return res.status(200).json({ ok: false, reason: data?.error?.message || "vercel error" });
    const alias = (data.alias && data.alias[0]) || data.url;
    return res.status(200).json({ ok: true, url: "https://" + alias });
  } catch (e) {
    return res.status(500).json({ error: String(e.message || e) });
  }
};
