const express = require("express");
const crypto = require("crypto");
const { authenticate, authorize } = require("../middleware/auth");
const { sendWhatsApp, testWhatsApp } = require("../services/notifier/whatsapp");

const router = express.Router();
const canSend = [authenticate, authorize("super_admin", "admin:tehama")];

// Webhook: public, because Meta can't log in
router.get("/webhook", (req, res) => {
  const token = process.env.WEBHOOK_VERIFY_TOKEN;
  if (token && req.query["hub.verify_token"] === token) {
    return res.send(req.query["hub.challenge"]);
  }
  res.sendStatus(403);
});

router.post("/webhook", (req, res) => {
  // Accept only requests signed by Meta
  const secret = process.env.META_APP_SECRET;
  if (!secret || !req.rawBody) return res.sendStatus(403);

  const expected = "sha256=" +
    crypto.createHmac("sha256", secret).update(req.rawBody).digest("hex");
  const a = Buffer.from(req.get("x-hub-signature-256") || "");
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.sendStatus(403);
  }

  for (const entry of req.body.entry || []) {
    for (const change of entry.changes || []) {
      for (const s of change.value?.statuses || []) {
        console.log("[WhatsApp status]", s.status, s.recipient_id,
          s.errors ? JSON.stringify(s.errors) : "");
      }
    }
  }
  res.sendStatus(200);
});

// Sending: protected
router.post("/send", canSend, async (req, res) => {
  try {
    const { type, stream } = req.body || {};
    if (type === "test") await testWhatsApp();
    else await sendWhatsApp("", stream);
    res.json({ ok: true, message: "Accepted by WhatsApp" });
  } catch (err) {
    console.error("[/api/whatsapp/send]", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post("/test", canSend, async (req, res) => {
  try {
    await testWhatsApp();
    res.json({ ok: true, message: "Test accepted by WhatsApp" });
  } catch (err) {
    console.error("[/api/whatsapp/test]", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

module.exports = router;