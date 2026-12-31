// Gives the page a short-lived pass for live listening, so the real key stays secret.
// The pass works once, for about two minutes, and only for turning speech into text.
const SETUP = {
  model: "models/gemini-transcribe-live-1",
  generationConfig: { responseModalities: ["TEXT"] },
  inputAudioTranscription: { languageCodes: [], customVocabulary: ["KuKo"] },
};

export async function POST() {
  try {
    const later = (seconds) => new Date(Date.now() + seconds * 1000).toISOString();
    const answer = await fetch("https://generativelanguage.googleapis.com/v1beta/auth_tokens", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
      body: JSON.stringify({ uses: 1, expireTime: later(120), newSessionExpireTime: later(30), bidiGenerateContentSetup: SETUP }),
      signal: AbortSignal.timeout(5000),
    });
    if (!answer.ok) throw new Error("Live pass returned " + answer.status);
    const { name } = await answer.json();
    if (!name) throw new Error("Live pass was empty");
    return Response.json({ pass: name, setup: SETUP }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error(error.message);
    return Response.json({ error: "Live listening is not available." }, { status: 502 });
  }
}
