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

function escapeHtml(value) {
  return String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function renderInline(escaped) {
  return escaped
    .replace(/\x60([^\x60\n]+)\x60/g, "<code>$1</code>")
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .replace(/~~([^~\n]+)~~/g, "<del>$1</del>")
    .replace(/\*([^*\n]+)\*/g, "<em>$1</em>")
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" rel="noopener noreferrer" target="_blank">$1</a>');
}
function htmlLines(chunk) {
  const lines = String(chunk || "").split("\n");
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      out.push("<hr>");
    } else if (line.startsWith("### ")) {
      out.push("<h4>" + renderInline(escapeHtml(line.slice(4))) + "</h4>");
    } else if (line.startsWith("## ")) {
      out.push("<h3>" + renderInline(escapeHtml(line.slice(3))) + "</h3>");
    } else if (/^\s{0,3}[-*] /.test(line)) {
      const items = [];
      while (i < lines.length && /^\s{0,3}[-*] /.test(lines[i])) {
        const raw = lines[i].replace(/^\s{0,3}[-*] /, "");
        const task = raw.match(/^\[([ xX])\]\s+(.*)$/);
        if (task) items.push('<li class="task"><input type="checkbox" disabled' + (task[1].toLowerCase() === "x" ? " checked" : "") + "> " + renderInline(escapeHtml(task[2])) + "</li>");
        else items.push("<li>" + renderInline(escapeHtml(raw)) + "</li>");
        i++;
      }
      i--;
      out.push("<ul>" + items.join("") + "</ul>");
    } else if (/^\s{0,3}\d+[.)] /.test(line)) {
      const items = [];
      while (i < lines.length && /^\s{0,3}\d+[.)] /.test(lines[i])) {
        items.push(renderInline(escapeHtml(lines[i].replace(/^\s{0,3}\d+[.)] /, ""))));
        i++;
      }
      i--;
      out.push("<ol>" + items.map((item) => "<li>" + item + "</li>").join("") + "</ol>");
    } else if (line.startsWith("> ")) {
      const quotes = [];
      while (i < lines.length && lines[i].startsWith("> ")) {
        quotes.push(renderInline(escapeHtml(lines[i].slice(2))));
        i++;
      }
      i--;
      out.push("<blockquote>" + quotes.join("<br>") + "</blockquote>");
    } else {
      out.push(renderInline(escapeHtml(line)));
    }
  }
  return out.join("<br>");
}

function htmlBody(text) {
  const fenceRe = new RegExp("(\\x60{3}[^\\n]*\\n[\\s\\S]*?\\x60{3})", "g");
  const fenceAt = new RegExp("^\\x60{3}[^\\n]*\\n([\\s\\S]*?)\\x60{3}$");
  const chunks = String(text || "").split(fenceRe);
  return chunks.map((chunk) => {
    const fence = chunk.match(fenceAt);
    if (fence) return "<pre><code>" + escapeHtml(fence[1]) + "</code></pre>";
    return htmlLines(chunk);
  }).join("");
}

/**
 * The same conversation as one self-contained HTML page. Everything is escaped;
 * code fences become pre/code and the page needs no external assets to open.
 */
export function sessionToHtml(session, options = {}) {
  const rows = session && Array.isArray(session.messages) ? session.messages : [];
  const labels = {
    user: "You", assistant: "Hymnix Orbit", folded: "Folded context", exported: "Exported", model: "Model", messages: "Messages",
    created: "Started", updated: "Updated", error: "Error", activity: "Tool activity", ...(options.labels || {}),
  };
  const title = String((session && session.name) || "").trim() || labels.user;
  const meta = [];
  if (session && session.model) meta.push(labels.model + ": " + session.model);
  meta.push(labels.messages + ": " + rows.length);
  if (session && session.createdAt) meta.push(labels.created + ": " + stamp(session.createdAt));
  if (session && session.updatedAt) meta.push(labels.updated + ": " + stamp(session.updatedAt));
  meta.push(labels.exported + ": " + stamp(options.now || new Date()));
  const parts = [];
  parts.push("<!doctype html>", '<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">');
  parts.push("<title>" + escapeHtml(title) + "</title>");
  parts.push('<style>body{margin:0;background:#f6f7f9;color:#1d2433;font:15px/1.65 system-ui,Segoe UI,sans-serif}main{max-width:860px;margin:0 auto;padding:32px 20px 56px}header h1{margin:0 0 6px;font-size:26px}header .meta{margin:0 0 24px;color:#5b6475;font-size:13px}article{background:#fff;border:1px solid #e1e5ec;border-radius:10px;padding:14px 18px;margin:0 0 12px}article h2{margin:0 0 8px;font-size:14px;letter-spacing:.02em;color:#444d60}article.user{border-left:3px solid #3f6ad8}article.assistant{border-left:3px solid #2e9f72}article.folded{border-left:3px solid #b5813a}.time{font-weight:400;color:#7a8394}.body{white-space:normal}.body pre{background:#f4f6fa;border:1px solid #e1e5ec;border-radius:6px;padding:10px;overflow:auto}.body h3{margin:14px 0 6px;font-size:18px}.body h4{margin:12px 0 6px;font-size:16px}.body blockquote{margin:8px 0;padding:6px 12px;border-left:3px solid #c9d2e0;color:#4a5364}.body ul,.body ol{margin:8px 0;padding-left:22px}.body li{margin:2px 0}.body li.task{list-style:none}.body hr{border:0;border-top:1px solid #e1e5ec;margin:12px 0}.body em{font-style:italic}.body del{text-decoration:line-through}.error{margin:8px 0 0;color:#a33a3a;font-size:13px}section.activity{margin-top:22px}section.activity h2{font-size:15px}section.activity li{font-size:13px;color:#4a5364}</style></head><body><main>');
  parts.push("<header><h1>" + escapeHtml(title) + "</h1><p class=\"meta\">" + escapeHtml(meta.join(" · ")) + "</p></header>");
  rows.forEach((message) => {
    const folded = Boolean(message && message.folded);
    const who = folded ? labels.folded + " (" + (message.foldedCount || 0) + ")" : message && message.role === "user" ? labels.user : labels.assistant;
    const time = message && message.at ? "<span class=\"time\"> — " + escapeHtml(stamp(message.at)) + "</span>" : "";
    const cls = folded ? "folded" : message && message.role === "user" ? "user" : "assistant";
    const body = String((message && message.content) || "").trim();
    parts.push('<article class="msg ' + cls + '"><h2>' + escapeHtml(who) + time + "</h2>");
    if (body) parts.push('<div class="body">' + htmlBody(body) + "</div>");
    if (message && message.error) parts.push('<p class="error">' + escapeHtml(labels.error + ": " + message.error) + "</p>");
    if (!body && !(message && message.error)) parts.push('<div class="body"></div>');
    parts.push("</article>");
  });
  const activity = Array.isArray(options.activity) ? options.activity : [];
  if (activity.length) {
    parts.push('<section class="activity"><h2>' + escapeHtml(labels.activity) + "</h2><ul>");
    for (const row of activity) {
      const detail = String((row && row.detail) || "").trim();
      const took = row && row.durationMs != null ? Number(row.durationMs) : Number.NaN;
      const status = String((row && row.status) || "").trim();
      parts.push("<li><code>" + escapeHtml((row && row.title) || "tool") + "</code>" + (detail ? " — " + escapeHtml(detail.slice(0, 200)) : "") + (Number.isFinite(took) ? " (" + Math.round(took) + " ms)" : "") + (status && status !== "ok" ? " [" + escapeHtml(status) + "]" : "") + "</li>");
    }
    parts.push("</ul></section>");
  }
  parts.push("</main></body></html>", "");
  return parts.join("\n");
}

/** Serialize one conversation as a versioned, machine-readable JSON document. */
export function sessionToJson(session, options = {}) {
  const s = session && typeof session === "object" ? session : {};
  const rawNow = options.now === undefined ? new Date() : (options.now instanceof Date ? options.now : new Date(options.now));
  const now = rawNow instanceof Date && !Number.isNaN(rawNow.getTime()) ? rawNow : new Date();
  const messages = (Array.isArray(s.messages) ? s.messages : []).map((message) => {
    const out = { role: String(message?.role || ""), content: String(message?.content || "") };
    if (message?.at) out.at = String(message.at);
    if (message?.folded) {
      out.folded = true;
      out.foldedCount = Number.isFinite(message.foldedCount) ? Math.max(0, Math.trunc(message.foldedCount)) : 0;
    }
    if (message?.error) out.error = String(message.error);
    return out;
  });
  const payload = { format: "hymnix-session", version: 1, exportedAt: now.toISOString() };
  if (s.name) payload.name = String(s.name);
  if (s.model) payload.model = String(s.model);
  if (s.createdAt) payload.createdAt = String(s.createdAt);
  if (s.updatedAt) payload.updatedAt = String(s.updatedAt);
  payload.messages = messages;
  if (Array.isArray(options.activity) && options.activity.length) {
    payload.activity = options.activity.map((row) => {
      const item = { title: String(row?.title || ""), status: String(row?.status || "") };
      if (row?.detail) item.detail = String(row.detail);
      if (typeof row?.durationMs === "number" && Number.isFinite(row.durationMs)) item.durationMs = Math.max(0, Math.trunc(row.durationMs));
      return item;
    });
  }
  return JSON.stringify(payload, null, 2);
}
