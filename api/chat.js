const ALLOWED_ORIGINS = new Set([
  "https://gotham28.github.io",
  "http://localhost:3000",
  "http://127.0.0.1:3000"
]);

function setCors(req, res) {
  const origin = req.headers.origin || "";
  if (ALLOWED_ORIGINS.has(origin) || origin.endsWith(".vercel.app")) {
    res.setHeader("Access-Control-Allow-Origin", origin);
  }
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

export default async function handler(req, res) {
  setCors(req, res);

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const openaiKey = (process.env.OPENAI_API_KEY || "").trim();
  const geminiKey = (process.env.GEMINI_API_KEY || "").trim();

  if (!openaiKey && !geminiKey) {
    return res.status(503).json({
      error: "No API key configured on Vercel yet. Add OPENAI_API_KEY or GEMINI_API_KEY in Vercel Environment Variables."
    });
  }

  const { system = "", messages = [] } = req.body || {};
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: "messages array is required" });
  }

  try {
    if (openaiKey) {
      const apiRes = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${openaiKey}`
        },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL || "gpt-4o-mini",
          messages: [
            ...(system ? [{ role: "system", content: String(system).slice(0, 4000) }] : []),
            ...messages.slice(-8).map(m => ({
              role: m.role === "assistant" || m.role === "model" ? "assistant" : "user",
              content: String(m.content || "").slice(0, 2000)
            }))
          ],
          max_tokens: 400,
          temperature: 0.65
        })
      });

      const data = await apiRes.json().catch(() => ({}));
      if (!apiRes.ok) {
        return res.status(apiRes.status).json({ error: data?.error?.message || `OpenAI HTTP ${apiRes.status}` });
      }
      const reply = data?.choices?.[0]?.message?.content || "";
      return res.status(200).json({ reply, provider: "openai" });
    }

    // Fallback to Gemini if only GEMINI_API_KEY is set
    const contents = messages.slice(-8).map(m => ({
      role: m.role === "assistant" || m.role === "model" ? "model" : "user",
      parts: [{ text: String(m.content || "").slice(0, 2000) }]
    }));

    const apiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${process.env.GEMINI_MODEL || "gemini-2.0-flash"}:generateContent?key=${encodeURIComponent(geminiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(system ? { system_instruction: { parts: [{ text: String(system).slice(0, 4000) }] } } : {}),
          contents,
          generationConfig: { maxOutputTokens: 400, temperature: 0.65 }
        })
      }
    );

    const data = await apiRes.json().catch(() => ({}));
    if (!apiRes.ok) {
      return res.status(apiRes.status).json({ error: data?.error?.message || `Gemini HTTP ${apiRes.status}` });
    }
    const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    return res.status(200).json({ reply, provider: "gemini" });
  } catch (err) {
    return res.status(502).json({ error: err?.message || "Upstream AI request failed" });
  }
}
