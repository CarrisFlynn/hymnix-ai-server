/**
 * A conversation as a Markdown file.
 *
 * The old export was a .txt download of the bubbles; it lost the title, the model,
 * the times and the folded-context card, and it could only leave the app through a
 * browser download. This builds one document that can be kept, diffed or handed to
 * another tool — and it stays honest: a folded card is labelled as a fold, and an
 * error is written down instead of being dropped.
 */

function stamp(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const pad = (number) => String(number).padStart(2, "0");
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) + " " + pad(date.getHours()) + ":" + pad(date.getMinutes());
}

/**
 * The whole conversation, in order. Content is written as it stands: replies are
 * already Markdown, and rewriting them would change what the model said.
 */
export function sessionToMarkdown(session, options = {}) {
  const rows = session && Array.isArray(session.messages) ? session.messages : [];
  const labels = {
    user: "You",
    assistant: "Hymnix Orbit",
    folded: "Folded context",
    exported: "Exported",
    model: "Model",
    messages: "Messages",
    created: "Started",
    updated: "Updated",
    error: "Error",
    activity: "Tool activity",
    ...(options.labels || {}),
  };
  const title = String((session && session.name) || "").trim() || labels.user;
  const lines = ["# " + title, ""];
  const meta = [];
  if (session && session.model) meta.push(labels.model + ": " + session.model);
  meta.push(labels.messages + ": " + rows.length);
  if (session && session.createdAt) meta.push(labels.created + ": " + stamp(session.createdAt));
  if (session && session.updatedAt) meta.push(labels.updated + ": " + stamp(session.updatedAt));
  meta.push(labels.exported + ": " + stamp(options.now || new Date()));
  lines.push("_" + meta.join(" · ") + "_", "");
  rows.forEach((message, index) => {
    const folded = Boolean(message && message.folded);
    const who = folded ? labels.folded + " (" + (message.foldedCount || 0) + ")" : message && message.role === "user" ? labels.user : labels.assistant;
    const time = message && message.at ? " — " + stamp(message.at) : "";
    const body = String((message && message.content) || "").trim();
    lines.push("## " + who + time, "");
    lines.push(body || "_(" + labels.error + ": " + String(message && message.error || "") + ")_", "");
    if (message && message.error && body) lines.push("> " + labels.error + ": " + message.error, "");
    if (index < rows.length - 1) lines.push("---", "");
  });
  // What the agent did, not only what it said: a shared transcript that lists the tool
  // runs carries the reasoning behind the answer instead of a wall of prose.
  const activity = Array.isArray(options.activity) ? options.activity : [];
  if (activity.length) {
    lines.push("---", "", "## " + (labels.activity || "Tool activity"), "");
    for (const row of activity) {
      const detail = String((row && row.detail) || "").trim();
      // A missing duration is not "0 ms": only a real number gets a time.
      const took = row && row.durationMs != null ? Number(row.durationMs) : Number.NaN;
      const status = String((row && row.status) || "").trim();
      lines.push("- `" + String((row && row.title) || "tool") + "`" + (detail ? " — " + detail.slice(0, 200) : "") + (Number.isFinite(took) ? " (" + Math.round(took) + " ms)" : "") + (status && status !== "ok" ? " [" + status + "]" : ""));
    }
    lines.push("");
  }
  return lines.join("\n").replace(/\n{4,}/g, "\n\n\n").trimEnd() + "\n";
}
