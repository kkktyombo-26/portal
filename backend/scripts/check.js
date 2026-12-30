const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const t = process.env.META_ACCESS_TOKEN || "";
const id = process.env.WHATSAPP_PHONE_NUMBER_ID;

console.log("Length:", t.length, "| starts with EAA:", t.startsWith("EAA"),
  "| has spaces/quotes:", /[\s"']/.test(t));

(async () => {
  for (const path of ["me", id]) {
    const res = await fetch(`https://graph.facebook.com/${path}`, {
      headers: { Authorization: `Bearer ${t}` },
    });
    console.log(path, await res.json());
  }
})();