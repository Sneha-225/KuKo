// Remembers every conversation, in this browser only (localStorage).
// One chat looks like: { id, title, updated, ideas: [], messages: [{ role: "user" | "model", text, mood }] }

const chats = (() => {
  const KEY = "kuko-chats";
  let memory = []; // used if the browser does not allow saving
  let canSave = true;

  function all() {
    if (!canSave) return memory;
    try {
      const list = JSON.parse(localStorage.getItem(KEY) ?? "[]");
      return (Array.isArray(list) ? list : []).filter((c) => c && c.id && Array.isArray(c.messages)).sort((a, b) => b.updated - a.updated);
    } catch { return memory; }
  }
  function write(list) {
    memory = list;
    try { localStorage.setItem(KEY, JSON.stringify(list)); canSave = true; return true; }
    catch { canSave = false; return false; }
  }
  return {
    all,
    get: (id) => all().find((c) => c.id === id),
    fresh: () => ({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), title: "", updated: Date.now(), ideas: [], messages: [] }),
    // Reads the newest list first, so two open tabs do not erase each other's chats
    save: (chat) => write([chat, ...all().filter((c) => c.id !== chat.id)].sort((a, b) => b.updated - a.updated)),
    remove: (id) => write(all().filter((c) => c.id !== id)),
    search: (words) => {
      const w = words.trim().toLowerCase();
      return w ? all().filter((c) => (c.title + " " + c.messages.map((m) => m.text).join(" ")).toLowerCase().includes(w)) : all();
    },
    onChange: (f) => addEventListener("storage", (e) => { if (e.key === KEY) f(); }),
    working: () => canSave
  };
})();
