// This runs on the server, not in the browser, so the key stays secret.
const MODEL = "gemini-3.1-flash-lite";
const URL = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

// CHANGE ME: KuKo's personality
const PERSONALITY =
  "You are KuKo, a warm and curious chat companion. Reply in plain text, in 1 to 3 short sentences.";

export async function POST(request) {
  // 1. Read the conversation sent by the page
  let messages;
  try {
    ({ messages } = await request.json());
  } catch {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  const valid =
    Array.isArray(messages) && messages.length > 0 && messages.length <= 21 &&
    messages.every(m => m && ["user", "model"].includes(m.role) &&
      typeof m.text === "string" && m.text.length > 0 && m.text.length <= 4000);
  if (!valid) return Response.json({ error: "Bad request" }, { status: 400 });

  // 2. Ask Gemini
  try {
    const answer = await fetch(URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": process.env.GEMINI_API_KEY,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: PERSONALITY }] },
        contents: messages.map(m => ({ role: m.role, parts: [{ text: m.text }] })),
        generationConfig: { maxOutputTokens: 800 },
      }),
      signal: AbortSignal.timeout(25000),
    });
    if (answer.status === 429) {
      return Response.json({ error: "KuKo is out of free messages. Try again later." }, { status: 429 });
    }
    if (!answer.ok) throw new Error("Gemini returned " + answer.status);

    // 3. Send only the words back to the page
    const data = await answer.json();
    const reply = (data.candidates?.[0]?.content?.parts ?? [])
      .filter(p => !p.thought).map(p => p.text ?? "").join("").trim();
    if (!reply) throw new Error("Empty reply");
    return Response.json({ reply });
  } catch (error) {
    console.error(error.message);
    return Response.json({ error: "KuKo could not reply. Please try again." }, { status: 502 });
  }
}
