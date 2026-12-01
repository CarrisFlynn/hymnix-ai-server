/**
 * The sentence a local tool failure carries to the model.
 *
 * Tools answer with a stable code ("find_not_unique"), not prose. The gateway has
 * always sent {code, message}; local tools sent the bare code, and the renderer only
 * knew how to read {message} — so every local failure reached the model as the four
 * words "Tool failed", with no way to tell a stale path from a non-unique edit.
 * This module is the one place that turns a code into something the model can act on.
 */

export type ToolFailureInfo = { code: string; message: string; hint?: string };

/** Codes are lower_snake_case; anything else is already a human-readable message. */
export function isToolFailureCode(value: string): boolean {
  return /^[a-z][a-z0-9_]*$/.test(value);
}

const MESSAGES: Record<string, string> = {
  path_required: "This tool needs a path.",
  out_of_scope: "That path is outside the workspace, so nothing was touched.",
  not_a_file: "That path is not a file.",
  not_a_directory: "That path is not a folder.",
  not_found: "No such file or folder.",
  access_denied: "The operating system denied access to that path.",
  disk_full: "The disk is full, so nothing was written.",
  content_required: "fs.write needs \"content\".",
  content_too_large: "The content is larger than the 256 KB write limit; nothing was written.",
  file_too_large: "That file is larger than this tool opens.",
  not_text: "That file is not UTF-8 text (it looks binary or uses another encoding), so nothing was returned.",
  mcp_not_configured: "No mcp.json path was configured, so there is nothing to reload.",
  find_required: "\"find\" must be a non-empty string.",
  fs_not_observed: "That file has not been read in this session, so it was not overwritten.",
  fs_stale_version: "The file changed after you read it, so nothing was written.",
  find_not_present: "The text to replace is not in the file, so nothing changed.",
  find_not_unique: "The text to replace appears more than once, so nothing changed.",
  edits_required: "patch.apply needs at least one edit.",
  too_many_edits: "patch.apply accepts at most 20 edits in one call.",
  duplicate_path: "Two edits in the patch target the same file.",
  invalid_edit: "One edit is missing a path, a find string or a replacement.",
  write_failed: "A write failed; the edits already applied were rolled back.",
  command_required: "shell.run needs a command.",
  command_too_long: "The command is longer than the 4,000 character limit.",
  no_session: "That terminal session no longer exists.",
  too_many_sessions: "Too many terminal sessions are open; close one first.",
  no_test_script: "This project has no test script to run.",
  query_required: "A search query is required.",
  access_reason_required: "access.request needs a reason the user can read.",
  access_paths_required: "access.request needs at least one folder.",
  access_paths_limit: "access.request accepts at most 5 folders in one call.",
  access_path_required: "One of the paths is empty.",
  access_path_absolute: "access.request needs absolute folder paths.",
  invalid_url: "That URL is not an absolute http or https URL.",
  host_not_allowed: "That host is not on this deployment\u2019s allow list.",
  private_destination: "That address is on a private network, so the fetch was refused.",
  resolve_failed: "That host name could not be resolved.",
  redirect_invalid: "The server sent a redirect without a usable Location header.",
  too_many_redirects: "The request was redirected too many times.",
  regex_invalid: "That regular expression could not be parsed, so nothing was searched.",
  regex_unsupported: "That regular expression uses a construct this search refuses to run.",
  regex_too_complex: "That regular expression is larger than one search will run.",
  pattern_required: "\"pattern\" must be a non-empty glob.",
  pattern_negated: "repo.glob takes one positive pattern; \"!\" exclusions are not supported.",
  pattern_list: "repo.glob takes a single pattern, not a comma-separated list.",
  include_negated: "repo.search takes one positive glob; \"!\" exclusions are not supported.",
  include_list: "repo.search takes a single glob, not a comma-separated list.",
  include_whitespace: "The include glob is empty or only whitespace.",
  tool_not_found: "No tool with that name exists.",
  tool_timeout: "The tool did not answer in time; it may still be running in the background.",
  new_name_required: "A rename needs a new name.",
  destination_exists: "A file already exists at the destination, so nothing was moved.",
  same_path: "The source and destination are the same path, so nothing was moved.",
  schedule_unavailable: "The scheduler is not available in this build.",
};

const HINTS: Record<string, string> = {
  out_of_scope: "Paths are relative to the workspace root. If the task really needs another folder, call access.request with its absolute path and a reason; the user decides.",
  access_path_absolute: "A folder outside the workspace has no meaning relative to it; pass the full path, such as C:\\Projects\\Other.",
  access_reason_required: "Say what needs the folder and why, in one sentence.",
  not_found: "Check the path with fs.list, or create the file with fs.write.",
  access_denied: "Another program may be holding the file open.",
  disk_full: "Free some space, then retry the write.",
  content_too_large: "One call carries at most 256 KB. Write the first chunk, then send the rest with append: true.",
  not_text: "fs.stat still reports its size; open it with the app that owns it, or run a tool that understands the format through shell.run.",
  fs_not_observed: "Read it with fs.read, then apply the change to the text you just read.",
  fs_stale_version: "Read the file again and apply the change to its current text; something else edited it after your read.",
  find_not_present: "Read the file again and copy the exact text, including indentation and line endings.",
  find_not_unique: "Add surrounding lines so the match is unique, or pass all: true to replace every occurrence.",
  edits_required: "Each edit is { path, find, replace }.",
  duplicate_path: "Combine the edits for one file into a single entry.",
  write_failed: "Nothing needs undoing; the files that had already been written were restored.",
  regex_invalid: "Check the parentheses, brackets and quantifiers; the engine reads the pattern left to right.",
  regex_unsupported: "Backreferences, lookaround, named groups and \\p{...} need backtracking: rewrite with alternation, classes, ^ $ or \\b, or search the literal text without regex.",
  regex_too_complex: "Narrow the quantifier bounds, or split the search into simpler patterns.",
  pattern_negated: "Ask for what you want (*.ts), not what you do not want.",
  pattern_list: "Run the glob again for the next pattern, or use one broader glob.",
  include_negated: "Pass one positive glob such as \"*.ts\" or \"src/**/*.md\".",
  include_list: "Pass one glob; run the search again for the next pattern.",
  not_a_file: "Use fs.list or repo.tree to see what is at that path.",
  destination_exists: "Read the destination with fs.read, then pass overwrite: true to replace it — or move to another name.",
  private_destination: "Only public addresses are fetched unless the host is named in HX_HTTP_ALLOW.",
  tool_not_found: "Available tools are listed in the request, or call repo.tree to inspect the workspace.",
};

/**
 * A model-facing failure. An unknown code keeps the code in the message rather than
 * inventing a meaning; a raw message (an OS error, a thrown exception) passes through.
 */
export function describeToolFailure(codeOrMessage: string, hint?: string): ToolFailureInfo {
  const raw = String(codeOrMessage || "").trim() || "tool_failed";
  if (!isToolFailureCode(raw)) {
    const extra = String(hint || "").trim();
    return { code: "tool_failed", message: raw, ...(extra ? { hint: extra } : {}) };
  }
  const message = MESSAGES[raw] || "The tool failed with code \"" + raw + "\".";
  const extra = String(hint || "").trim() || HINTS[raw];
  return { code: raw, message, ...(extra ? { hint: extra } : {}) };
}
