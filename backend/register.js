require("dotenv").config({ path: require("path").join(__dirname, ".env") });

(async () => {
  const res = await fetch(
    `https://graph.facebook.com/${process.env.WHATSAPP_PHONE_NUMBER_ID}/register`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.META_ACCESS_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ messaging_product: "whatsapp", pin: "123456" }),
    }
  );
  console.log(await res.json());
})();