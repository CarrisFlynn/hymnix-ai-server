/**
 * A content signature for a transcript.
 *
 * The history timestamp must move when the conversation changes, and a message count
 * is not that: regenerating a reply replaces its text without adding a bubble, and
 * deleting a turn removes one. Hashing the text covers both directions.
 */
export type FingerprintMessage = { role: string; content: string };

export function transcriptFingerprint(messages: FingerprintMessage[]): string {
  let hash = 5381;
  for (const message of messages) {
    const text = message.role + "\u0000" + message.content;
    for (let i = 0; i < text.length; i += 1) hash = ((hash * 33) ^ text.charCodeAt(i)) >>> 0;
    hash = ((hash * 33) ^ 31) >>> 0;
  }
  return messages.length + ":" + hash.toString(36);
}
