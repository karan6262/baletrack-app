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

    const prompt = `Extract all line items from this textile/wholesale invoice page.
Return ONLY valid JSON with this exact structure:
{
  "invoiceNumber": "",
  "invoiceDate": "",
  "supplier": "",
  "items": [
    { "baleNumber": "", "description": "", "quantity": "" }
  ]
}

STRICT RULES FOR "baleNumber":
- Invoices use different column headers for Bale Number. Look for ANY of these exact or abbreviated labels:
  "Bale No", "Bale Number", "B/No", "Challan No", "Challan Number", "Ch. No", "Chl No", "Case No", "Case Number", "C/No", "Pkg No", "Parcel No", "Bundle No", "Box No".
- Put that value into "baleNumber". Do NOT confuse the main header Invoice/Bill Number with the item's Bale/Challan/Case Number.
- If multiple item rows belong to the same Bale/Case/Challan and the number is only printed on the first row (blank below it), repeat that same baleNumber on those following rows.
- Extract EVERY item row on this page. Combine quality/shade/fabric columns clearly into "description".
- Return pure JSON only, no markdown or extra text.`;

    const combined = {
      invoiceNumber: "",
      invoiceDate: "",
      supplier: "",
      items: []
    };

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
