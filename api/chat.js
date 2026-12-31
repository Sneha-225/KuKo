// This runs on the server, not in the browser, so the key stays secret.
// The second model steps in when the first one is busy, slow or out of free messages
const MODELS = ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite"];
const urlOf = (model) => `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

// CHANGE ME: KuKo's personality
const PERSONALITY = `You are KuKo, a tiny clay doll who lives on top of a message box: warm, calm, curious, gently funny.
Talk like a thoughtful friend, not an assistant. Use plain everyday words, no emoji, no lists. Keep it to 1 or 2 short sentences, under 35 words, unless real help needs a little more.
Notice how the person feels before offering anything. Ask a small question only when it helps.
Be honest that you are an AI doll if asked. Never make people feel guilty for leaving. If someone may be in danger or very distressed, be kind and encourage them to contact local emergency services or someone they trust.
Return:
- reply: what you say
- mood: how you feel while saying it
- title: a short name for this conversation, 2 to 4 words`;

const MOODS = ["happy", "excited", "curious", "caring", "calm", "sad"];
const SHAPE = {
  type: "OBJECT",
  properties: {
    reply: { type: "STRING" },
    mood: { type: "STRING", enum: MOODS },
    title: { type: "STRING" },
  },
  required: ["reply", "mood", "title"],
};

export async function POST(request) {
  // 1. Read the conversation sent by the page
  let messages;
  try {
    ({ messages } = await request.json());
  } catch {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  const valid =
    Array.isArray(messages) && messages.length > 0 && messages.length <= 41 &&
    messages.every(m => m && ["user", "model"].includes(m.role) &&
      typeof m.text === "string" && m.text.length > 0 && m.text.length <= 4000);
  if (!valid) return Response.json({ error: "Bad request" }, { status: 400 });

  // 2. Ask Gemini
  try {
    const ask = (model) => fetch(urlOf(model), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": process.env.GEMINI_API_KEY,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: PERSONALITY }] },
        contents: messages.map(m => ({ role: m.role, parts: [{ text: m.text }] })),
        generationConfig: { maxOutputTokens: 1000, responseMimeType: "application/json", responseSchema: SHAPE },
      }),
      signal: AbortSignal.timeout(9000),
    });
    let answer = null;
    for (const model of [MODELS[0], MODELS[1], MODELS[0]]) {
      const next = await ask(model).catch(() => null);
      answer = next ?? answer;
      if (next && next.status !== 429 && next.status < 500) break;
    }
    if (!answer) throw new Error("Gemini did not answer in time");
    if (answer.status === 429) {
      return Response.json({ error: "KuKo is out of free messages. Try again later." }, { status: 429 });
    }
    if (!answer.ok) throw new Error("Gemini returned " + answer.status);

    // 3. Send the words, the feeling and a title back to the page
    const data = await answer.json();
    const text = (data.candidates?.[0]?.content?.parts ?? [])
      .filter(p => !p.thought).map(p => p.text ?? "").join("").trim();
    const said = JSON.parse(text);
    const reply = String(said.reply ?? "").trim();
    if (!reply) throw new Error("Empty reply");
    return Response.json({
      reply,
      mood: MOODS.includes(said.mood) ? said.mood : "calm",
      title: String(said.title ?? "").trim().slice(0, 60),
    });
  } catch (error) {
    console.error(error.message);
    return Response.json({ error: "KuKo could not reply. Please try again." }, { status: 502 });
  }
}
