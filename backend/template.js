require("dotenv").config({ path: require("path").join(__dirname, ".env") });
const WABA_ID = "1769393940687276";

(async () => {
  const res = await fetch(
    `https://graph.facebook.com/${WABA_ID}/message_templates?name=church_live_stream`,
    { headers: { Authorization: `Bearer ${process.env.META_ACCESS_TOKEN}` } }
  );
  console.log(JSON.stringify(await res.json(), null, 2));
})();