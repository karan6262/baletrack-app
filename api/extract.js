module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "GROQ_API_KEY is not set in Vercel Environment Variables." });
  }

  try {
    const { images } = req.body;
    if (!images || !Array.isArray(images) || images.length === 0) {
      return res.status(400).json({ error: "No invoice images provided." });
    }

    const prompt = `Extract all bale items from this invoice page.
Return ONLY valid JSON with this exact structure:
{
  "invoiceNumber": "",
  "invoiceDate": "",
  "supplier": "",
  "items": [
    { "baleNumber": "", "description": "", "quantity": "" }
  ]
}
Extract EVERY row on this page. Combine multi-column details clearly into description if needed. Do not include markdown or extra text.`;

    const combined = {
      invoiceNumber: "",
      invoiceDate: "",
      supplier: "",
      items: []
    };

    // Scan each page one by one so Page 2 and Page 3 are never skipped
    for (let i = 0; i < images.length; i++) {
      const b64 = images[i];
      const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: "qwen/qwen3.8-27b",
          response_format: { type: "json_object" },
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: prompt },
                {
                  type: "image_url",
                  image_url: { url: `data:image/jpeg;base64,${b64}` }
                }
              ]
            }
          ]
        })
      });

      const data = await response.json();
      if (!response.ok) {
        return res.status(response.status).json({
          error: `Page ${i + 1} error: ${data.error?.message || "Groq API error"}`
        });
      }

      const rawText = data.choices?.[0]?.message?.content || "{}";
      const cleaned = rawText.replace(/```json|```/g, "").trim();
      const parsed = JSON.parse(cleaned);

      if (!combined.invoiceNumber && parsed.invoiceNumber) combined.invoiceNumber = parsed.invoiceNumber;
      if (!combined.invoiceDate && parsed.invoiceDate) combined.invoiceDate = parsed.invoiceDate;
      if (!combined.supplier && parsed.supplier) combined.supplier = parsed.supplier;

      if (Array.isArray(parsed.items)) {
        combined.items.push(...parsed.items);
      }
    }

    return res.status(200).json(combined);
  } catch (err) {
    return res.status(500).json({ error: err.message || "Failed to extract invoice data." });
  }
};
