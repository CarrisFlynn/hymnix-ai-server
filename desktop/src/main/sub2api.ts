/**
 * sub2api client for Hymnix AI Orbit (dependency-free, memory-only).
 * Mirrors the dsh-sub2api plugin endpoints:
 *   POST /api/v1/auth/login|register|refresh, GET /api/v1/user/profile,
 *   GET /api/v1/groups/available, GET|POST /api/v1/keys, DELETE /api/v1/keys/{id},
 *   GET /v1/models (Bearer API key; 403 INSUFFICIENT_BALANCE falls back),
 *   GET /api/v1/usage/stats | /api/v1/usage/dashboard/stats, POST /api/v1/redeem.
 * Passwords, tokens and API keys stay in memory, are never logged, and results
 * never carry raw secrets; state snapshots expose only a masked key.
 */

export const DEFAULT_BASE_URL = "https://sub.svpai.net";
export const DEFAULT_KEY_NAME = "dsh";
export const DEFAULT_TIMEOUT_MS = 30_000;
export const DEFAULT_MAX_RETRIES = 1;
export const DEFAULT_RETRY_DELAY_MS = 300;
export const DEFAULT_KEY_PAGE_SIZE = 100;

export type ErrorCategory = "config" | "auth" | "network" | "upstream" | "http" | "protocol";
export type Sub2apiErrorInfo = { category: ErrorCategory; code: string; message: string; status?: number };
export type Success<T> = { ok: true; data: T; error: null; attempts: number };
export type Failure = { ok: false; data: null; error: Sub2apiErrorInfo; attempts: number };
export type Result<T> = Success<T> | Failure;
export type FetchRequestInit = { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal };
export type FetchResponseLike = { ok?: boolean; status?: number; text: () => Promise<string> };
export type FetchLike = (url: string, init: FetchRequestInit) => Promise<FetchResponseLike>;
export type Sub2apiClientOptions = {
  baseUrl?: string; keyName?: string; keyGroup?: number | string; keyPageSize?: number;
  timeoutMs?: number; maxRetries?: number; retryDelayMs?: number;
  fetch?: FetchLike | typeof fetch; now?: () => number;
};
export type ModelRecord = { id: string; name: string; ownedBy?: string; contextWindow?: number; maxTokens?: number; vision?: boolean; builtin?: boolean };
export type GroupInfo = { id?: number; name?: string; platform?: string; status?: string; is_exclusive?: boolean; [key: string]: unknown };
export type KeyRecord = { id?: number; key?: string; name?: string; group_id?: number | null; status?: string; [key: string]: unknown };
export type AuthData = { mode: "login" | "register"; email: string; user: Record<string, unknown> | null; expiresAt: number };
export type KeyData = { reused: boolean; keyMasked: string; keyId: number | null; groupId: number | null; deletedOld?: boolean };
export type ModelsData = { models: ModelRecord[]; count: number; builtinFallback: boolean; needsRecharge: boolean; cached: boolean; upstreamError: { code: string; status: number; message: string } | null };
export type ProfileData = { profile: Record<string, unknown>; email: string | null; balance: number | null; allowedGroups: number[] };
export type BalanceData = { balance: number; currency: "CNY"; email: string | null };
export type UsageData = { usage: unknown; endpoint: string };
export type RedeemData = { redeemed: boolean; result: unknown; balance: number | null; profile: Record<string, unknown> | null };
export type ClientState = { baseUrl: string; loggedIn: boolean; email: string | null; hasApiKey: boolean; keyMasked: string; keyId: number | null; keyGroupId: number | null; modelsCount: number };
export type AuthOptions = { promoCode?: string; allowRegister?: boolean; signal?: AbortSignal };
export type KeyOptions = { force?: boolean; groupId?: number; signal?: AbortSignal };
export type ModelsOptions = { apiKey?: string; signal?: AbortSignal };
export type ControlOptions = { signal?: AbortSignal };
export type UsageOptions = ControlOptions & { dashboard?: boolean };

type Session = { accessToken: string; refreshToken?: string; expiresAt: number; user?: Record<string, unknown>; email?: string };
type AttemptCounter = { attempts: number };
type RedactSecret = string | null | undefined;
type RequestOptions = { body?: unknown; token?: string; apiKey?: string; signal?: AbortSignal; secrets?: RedactSecret[] };
type HttpMethod = "GET" | "POST" | "PUT" | "DELETE";

export const BUILTIN_MODEL: ModelRecord = { id: "deepseek-flash", name: "deepseek-flash", builtin: true };

class ClientError extends Error {
  category: ErrorCategory; code: string; status: number | undefined; retryable: boolean;
  constructor(category: ErrorCategory, code: string, message: string, options: { status?: number; retryable?: boolean } = {}) {
    super(message); this.name = "Sub2ApiError"; this.category = category; this.code = code;
    this.status = options.status; this.retryable = options.retryable === true;
  }
}
const ok = <T>(data: T, attempts: number): Success<T> => ({ ok: true, data, error: null, attempts });
const fail = (error: Sub2apiErrorInfo, attempts: number): Failure => ({ ok: false, data: null, error, attempts });
const asRecord = (value: unknown): Record<string, unknown> | null => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
function stringField(record: Record<string, unknown> | null, key: string): string | undefined {
  const value = record?.[key];
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}
function numberArray(value: unknown): number[] {
  return Array.isArray(value) ? value.filter((entry): entry is number => typeof entry === "number" && Number.isFinite(entry)) : [];
}
function numericBalance(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}
function errorText(error: unknown): string {
  if (error instanceof Error) return error.message || error.name;
  return typeof error === "string" ? error : String(error ?? "未知错误");
}
function redact(text: string, secrets: RedactSecret[]): string {
  let out = text;
  for (const secret of secrets) if (typeof secret === "string" && secret.length >= 3) out = out.split(secret).join("***");
  return out;
}
export function maskSecret(value: RedactSecret): string {
  if (typeof value !== "string" || value === "") return "";
  return value.length <= 12 ? "…" : value.slice(0, 6) + "…" + value.slice(-4);
}
export function normalizeBaseUrl(value: unknown): string {
  let text = String(value ?? "").trim();
  if (text === "") return "";
  text = text.replace(/\/{2,}/g, "/").replace(/^([a-z][a-z0-9+.-]*):\//i, "$1://");
  text = text.replace(/\/+$/, "").replace(/\/v1$/i, "");
  return text.replace(/\/+$/, "");
}
export function isLoopbackHost(hostname: string): boolean {
  const host = String(hostname ?? "").toLowerCase().replace(/^\[|\]$/g, "");
  return host === "localhost" || host === "::1" || host === "127.0.0.1" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);
}
function resolveBaseUrl(raw: string, requireSecure: boolean): string {
  const base = normalizeBaseUrl(raw) || normalizeBaseUrl(DEFAULT_BASE_URL);
  let parsed: URL;
  try { parsed = new URL(base); } catch { throw new ClientError("config", "invalid_base_url", "网关地址格式不正确，请填写 https:// 开头的完整地址。"); }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new ClientError("config", "invalid_base_url", "网关地址只支持 http:// 或 https://。");
  if (parsed.username !== "" || parsed.password !== "") throw new ClientError("config", "invalid_base_url", "网关地址里不要包含账号或密码。");
  if (requireSecure && parsed.protocol !== "https:" && !isLoopbackHost(parsed.hostname)) {
    throw new ClientError("config", "insecure_transport", "这个地址不是 HTTPS，密码和密钥不会以明文发送。请把网关地址改成 https:// 开头（本机地址除外）。");
  }
  return base;
}
function extractMessage(body: unknown, status: number, rawText: string): string {
  if (typeof body === "string") return body.trim().slice(0, 500);
  const record = asRecord(body);
  if (record) {
    const inner = record.error;
    const candidates = [record.message, typeof inner === "string" ? inner : undefined, stringField(asRecord(inner), "message"), stringField(asRecord(inner), "type"), record.detail, record.code !== 0 && record.code !== "0" && typeof record.code === "string" ? record.code : undefined];
    for (const candidate of candidates) if (typeof candidate === "string" && candidate.trim() !== "" && candidate !== "0") return candidate.trim().slice(0, 500);
  }
  const text = rawText.trim();
  return text !== "" && body === undefined ? text.slice(0, 300) : "HTTP " + status;
}
function bodyCode(body: unknown): string | undefined {
  const record = asRecord(body);
  if (!record) return undefined;
  if (typeof record.code === "string" && record.code.trim() !== "" && record.code !== "0") return record.code.trim();
  return stringField(asRecord(record.error), "code");
}
function isBalanceText(text: string): boolean {
  return /INSUFFICIENT_BALANCE|insufficient[\s._-]*(?:account[\s._-]*)?(?:balance|quota|credit|funds)|余额不足|额度不足/i.test(text);
}
function explainRaw(text: string): string {
  const said = text.trim();
  if (said === "") return "";
  if (isBalanceText(said)) return "账户余额不足，充值或使用兑换码后会自动恢复。";
  if (/invalid[_\s-]*api[_\s-]*key|api key is required|unauthorized|密钥无效/i.test(said)) return "API 密钥无效、已失效或未被网关接受。";
  if (/not assigned to any group/i.test(said)) return "API 密钥没有绑定任何分组，请重新创建密钥。";
  return said.length > 300 ? said.slice(0, 300) + "…" : said;
}
function parseEnvelope(status: number, httpOk: boolean, text: string, secrets: RedactSecret[]): unknown {
  let parsed: unknown;
  let parsedOk = false;
  const trimmed = text.trim();
  if (trimmed !== "") { try { parsed = JSON.parse(trimmed); parsedOk = true; } catch { parsedOk = false; } }
  const success = httpOk || (status >= 200 && status < 300);
  if (!success) {
    const raw = redact(extractMessage(parsed, status, trimmed), secrets);
    const code = bodyCode(parsed);
    const message = redact(explainRaw(raw) || "HTTP " + status, secrets);
    if ((code !== undefined && isBalanceText(code)) || isBalanceText(raw)) throw new ClientError("upstream", "INSUFFICIENT_BALANCE", message || "账户余额不足，充值或使用兑换码后会自动恢复。", { status });
    if (status === 401) throw new ClientError("auth", code ?? "unauthorized", message || "HTTP 401", { status });
    if (status === 429 || status >= 500) throw new ClientError("http", code ?? "http_" + status, message || "HTTP " + status, { status, retryable: true });
    throw new ClientError(status === 403 ? "upstream" : "http", code ?? "http_" + status, message || "HTTP " + status, { status });
  }
  if (!parsedOk) {
    if (trimmed === "") throw new ClientError("protocol", "empty_response", "站点返回了空响应，请检查网关地址是否正确。");
    throw new ClientError("protocol", "invalid_response", "站点返回了无法解析的内容，请检查网关地址是否正确。");
  }
  const record = asRecord(parsed);
  if (record && Object.prototype.hasOwnProperty.call(record, "code")) {
    const codeValue = record.code;
    if (codeValue === 0 || codeValue === "0") return record.data;
    const code = typeof codeValue === "string" && codeValue !== "" ? codeValue : "code_" + String(codeValue);
    const raw = redact(extractMessage(parsed, status, ""), secrets);
    const message = redact(explainRaw(raw), secrets);
    if (isBalanceText(code) || isBalanceText(raw)) throw new ClientError("upstream", "INSUFFICIENT_BALANCE", message || "账户余额不足，充值或使用兑换码后会自动恢复。", { status });
    throw new ClientError("upstream", code, message || "站点拒绝了请求（" + code + "）。", { status });
  }
  return parsed;
}
async function performFetch(fetchImpl: FetchLike, url: string, init: FetchRequestInit, timeoutMs: number, externalSignal: AbortSignal | undefined, secrets: RedactSecret[]): Promise<{ status: number; ok: boolean; text: string }> {
  if (externalSignal?.aborted) throw new ClientError("network", "aborted", "请求已取消。");
  const controller = new AbortController();
  let timedOut = false;
  let callerAborted = false;
  let rejectAbort: (reason: unknown) => void = () => undefined;
  const abortPromise = new Promise<never>((_, reject) => { rejectAbort = reject; });
  const timeoutError = () => new ClientError("network", "timeout", "等待站点响应超时，请检查网络或稍后重试。", { retryable: true });
  const abortedError = () => new ClientError("network", "aborted", "请求已取消。");
  const timer = setTimeout(() => { timedOut = true; controller.abort(); rejectAbort(timeoutError()); }, Math.max(1, timeoutMs));
  const onAbort = () => { callerAborted = true; controller.abort(); rejectAbort(abortedError()); };
  externalSignal?.addEventListener("abort", onAbort, { once: true });
  const work = (async () => {
    const response = await fetchImpl(url, { method: init.method, headers: init.headers, ...(init.body !== undefined ? { body: init.body } : {}), signal: controller.signal });
    const text = await response.text();
    const status = typeof response.status === "number" ? response.status : 0;
    return { status, ok: typeof response.ok === "boolean" ? response.ok : status >= 200 && status < 300, text };
  })();
  try {
    return await Promise.race<{ status: number; ok: boolean; text: string }>([work, abortPromise]);
  } catch (error) {
    if (error instanceof ClientError) throw error;
    if (callerAborted) throw abortedError();
    if (timedOut) throw timeoutError();
    throw new ClientError("network", "network", redact("网络请求失败：" + errorText(error), secrets).slice(0, 400), { retryable: true });
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onAbort);
  }
}
export function chooseGroup(input: { forced?: number; groups: GroupInfo[]; allowed?: number[]; preferred?: number | string }): number | undefined {
  if (typeof input.forced === "number" && Number.isFinite(input.forced)) return input.forced;
  const available = (Array.isArray(input.groups) ? input.groups : []).filter(
    (group): group is GroupInfo & { id: number } => Boolean(group) && typeof group.id === "number" && group.status !== "disabled",
  );
  if (available.length === 0) return undefined;
  const preferred = input.preferred;
  if (typeof preferred === "number" || (typeof preferred === "string" && preferred.trim() !== "")) {
    const wanted = typeof preferred === "number" ? preferred : preferred.trim();
    const hit = available.find((group) => (typeof wanted === "number" ? group.id === wanted : group.name === wanted));
    if (hit) return hit.id;
  }
  const allowed = input.allowed;
  if (Array.isArray(allowed) && allowed.length > 0) {
    const match = available.find((group) => allowed.includes(group.id));
    if (match) return match.id;
  }
  if (available.length === 1) return available[0].id;
  const sameProtocol = available.find((group) => String(group.platform ?? "").toLowerCase() === "openai");
  if (sameProtocol) return sameProtocol.id;
  const open = available.find((group) => group.is_exclusive !== true);
  return open ? open.id : available[0].id;
}
export function pickKey(items: KeyRecord[], keyName: string, prefer: { wantGroup?: number; managedId?: number | null } = {}): KeyRecord | undefined {
  const named = (Array.isArray(items) ? items : []).filter(
    (item) => Boolean(item) && item.name === keyName && item.status !== "inactive" && typeof item.key === "string" && item.key !== "",
  );
  if (named.length === 0) return undefined;
  if (named.length === 1) return named[0];
  if (prefer.managedId !== undefined && prefer.managedId !== null) {
    const recorded = named.find((item) => item.id === prefer.managedId);
    if (recorded) return recorded;
  }
  if (prefer.wantGroup !== undefined) {
    const grouped = named.find((item) => item.group_id === prefer.wantGroup);
    if (grouped) return grouped;
  }
  return named.find((item) => item.group_id !== null && item.group_id !== undefined) ?? named[0];
}
export function isDeepSeekModel(id: string): boolean {
  return /(^|\/)deepseek(?:[-.@/]|$)/i.test(String(id));
}
function firstNumber(...values: unknown[]): number | undefined {
  for (const value of values) {
    if (value === null || value === undefined || value === "") continue;
    const n = typeof value === "number" ? value : Number(value);
    if (Number.isFinite(n) && n > 0) return Math.trunc(n);
  }
  return undefined;
}
function declaresVision(capabilities: unknown): boolean {
  if (Array.isArray(capabilities)) return capabilities.some((entry) => String(entry).toLowerCase() === "image");
  const record = asRecord(capabilities);
  if (!record) return false;
  if (record.vision === true || record.image === true) return true;
  const inputs = record.input_modalities ?? record.inputs;
  return Array.isArray(inputs) && inputs.some((entry) => String(entry).toLowerCase() === "image");
}
function displayName(id: string): string {
  return id.includes("/") ? id.slice(id.lastIndexOf("/") + 1) || id : id;
}
export function normalizeModels(payload: unknown): ModelRecord[] {
  const record = asRecord(payload);
  const recordData = record?.data;
  const nested = asRecord(recordData);
  const nestedData = nested?.data;
  const list: unknown[] = Array.isArray(payload) ? payload
    : Array.isArray(recordData) ? recordData
      : Array.isArray(record?.models) ? (record?.models as unknown[])
        : Array.isArray(nestedData) ? (nestedData as unknown[]) : [];
  const seen = new Set<string>();
  const out: ModelRecord[] = [];
  for (const raw of list) {
    const item = asRecord(raw);
    const id = typeof raw === "string" ? raw.trim() : stringField(item, "id");
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const model: ModelRecord = { id, name: displayName(id), builtin: false };
    if (item) {
      const owner = stringField(item, "owned_by");
      if (owner) model.ownedBy = owner;
      const context = firstNumber(item.context_length, item.context_window, item.max_context_length, item.max_input_tokens, asRecord(item.limits)?.context_window);
      if (context !== undefined) model.contextWindow = context;
      const maxTokens = firstNumber(item.max_output_tokens, item.max_completion_tokens, item.max_tokens, asRecord(item.limits)?.max_output_tokens);
      if (maxTokens !== undefined) model.maxTokens = maxTokens;
      if (declaresVision(item.capabilities ?? item.features ?? item.modalities)) model.vision = true;
    }
    out.push(model);
  }
  out.sort((a, b) => Number(!isDeepSeekModel(a.id)) - Number(!isDeepSeekModel(b.id)) || a.id.localeCompare(b.id));
  return out;
}
export function isInsufficientBalanceError(error: { code?: string; message?: string; status?: number } | null | undefined): boolean {
  if (!error) return false;
  if (typeof error.code === "string" && /INSUFFICIENT_BALANCE/i.test(error.code)) return true;
  return typeof error.message === "string" && isBalanceText(error.message);
}
function bareGatewayError(payload: unknown): ClientError | null {
  const record = asRecord(payload);
  if (!record) return null;
  const inner = record.error;
  const message = typeof inner === "string" ? inner : (stringField(asRecord(inner), "message") ?? stringField(record, "message"));
  if (!message) return null;
  if (isBalanceText(message)) return new ClientError("upstream", "INSUFFICIENT_BALANCE", "账户余额不足，充值或使用兑换码后会自动恢复。", { status: 200 });
  if (/invalid[_\s-]*api[_\s-]*key|api key is required|unauthorized/i.test(message)) return new ClientError("auth", "invalid_api_key", "API 密钥无效、已失效或未被网关接受。", { status: 200 });
  if (/not assigned to any group/i.test(message)) return new ClientError("upstream", "key_ungrouped", "API 密钥没有绑定任何分组，请重新创建密钥。", { status: 200 });
  return new ClientError("upstream", "empty_catalog", "站点没有返回模型列表：" + message.slice(0, 120), { status: 200 });
}
function isCredentialRejection(error: ClientError): boolean {
  if (error.code === "INSUFFICIENT_BALANCE") return false;
  if (error.status === 401) return true;
  if (error.status !== 400 && error.status !== 403 && error.status !== 422) return false;
  return /invalid|incorrect|wrong|credential|password|email or password|密码|凭据|账号或密码/i.test(error.message);
}
function isEmailTaken(error: ClientError): boolean {
  return /exist|already|taken|registered|duplicate|已注册|已存在|重复/i.test(error.message);
}
function mentionsField(error: ClientError, field: string): boolean {
  return new RegExp(field, "i").test(error.message);
}
function translateFieldValidation(error: ClientError): ClientError | undefined {
  if (!/Field validation|Invalid request/i.test(error.message)) return undefined;
  if (/Password/i.test(error.message)) return new ClientError("auth", "invalid_password", "密码不符合站点要求：至少 6 位，且不能与邮箱相同。", { status: error.status });
  if (/Email/i.test(error.message)) return new ClientError("auth", "invalid_email", "邮箱地址不符合站点要求，换一个常用邮箱再试。", { status: error.status });
  return new ClientError("auth", "invalid_request", "站点拒绝了这个邮箱或密码，请检查后重试。", { status: error.status });
}
export function usernameFromEmail(email: string): string {
  const local = String(email).split("@")[0] ?? "";
  const cleaned = local.replace(/[^a-zA-Z0-9_.-]/g, "").slice(0, 24);
  return cleaned === "" ? "sub2api" + Date.now().toString(36) : cleaned;
}
const asGroup = (value: unknown): GroupInfo | null => { const r = asRecord(value); return r && typeof r.id === "number" ? r as GroupInfo : null; };
const asKeyRecord = (value: unknown): KeyRecord | null => { const r = asRecord(value); return r ? r as KeyRecord : null; };
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export class Sub2apiClient {
  baseUrl: string;
  keyName: string;
  keyGroup: number | string | undefined;
  keyPageSize: number;
  timeoutMs: number;
  maxRetries: number;
  retryDelayMs: number;
  fetchImpl: FetchLike;
  now: () => number;
  session: Session | null = null;
  apiKey: string | null = null;
  apiKeyId: number | null = null;
  apiKeyGroupId: number | null = null;
  models: ModelRecord[] | null = null;

  constructor(options: Sub2apiClientOptions = {}) {
    const base = String(options.baseUrl ?? "").trim();
    this.baseUrl = base === "" ? DEFAULT_BASE_URL : base;
    this.keyName = typeof options.keyName === "string" && options.keyName.trim() !== "" ? options.keyName.trim() : DEFAULT_KEY_NAME;
    this.keyGroup = options.keyGroup;
    this.keyPageSize = Number.isFinite(options.keyPageSize) ? Math.min(100, Math.max(1, Math.floor(Number(options.keyPageSize)))) : DEFAULT_KEY_PAGE_SIZE;
    this.timeoutMs = Number.isFinite(options.timeoutMs) && Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : DEFAULT_TIMEOUT_MS;
    this.maxRetries = Number.isFinite(options.maxRetries) ? Math.min(5, Math.max(0, Math.floor(Number(options.maxRetries)))) : DEFAULT_MAX_RETRIES;
    this.retryDelayMs = Number.isFinite(options.retryDelayMs) && Number(options.retryDelayMs) >= 0 ? Number(options.retryDelayMs) : DEFAULT_RETRY_DELAY_MS;
    this.fetchImpl = (options.fetch ?? globalThis.fetch) as unknown as FetchLike;
    this.now = typeof options.now === "function" ? options.now : () => Date.now();
  }

  setBaseUrl(value: string): void {
    const next = String(value ?? "").trim();
    if (normalizeBaseUrl(next) !== normalizeBaseUrl(this.baseUrl)) this.logout();
    this.baseUrl = next === "" ? DEFAULT_BASE_URL : next;
  }

  logout(): void {
    this.session = null; this.apiKey = null; this.apiKeyId = null; this.apiKeyGroupId = null; this.models = null;
  }

  getState(): ClientState {
    return {
      baseUrl: normalizeBaseUrl(this.baseUrl) || DEFAULT_BASE_URL,
      loggedIn: this.session !== null,
      email: this.session?.email ?? null,
      hasApiKey: this.apiKey !== null,
      keyMasked: maskSecret(this.apiKey),
      keyId: this.apiKeyId,
      keyGroupId: this.apiKeyGroupId,
      modelsCount: this.models?.length ?? 0,
    };
  }

  getApiKey(): string | null { return this.apiKey; }

  async loginOrRegister(emailInput: string, password: string, options: AuthOptions = {}): Promise<Result<AuthData>> {
    const counter: AttemptCounter = { attempts: 0 };
    const email = String(emailInput ?? "").trim();
    const pass = typeof password === "string" ? password : "";
    try {
      if (email === "" || pass === "") throw new ClientError("config", "invalid_input", "请输入邮箱和密码。");
      let auth: unknown;
      let mode: "login" | "register" = "login";
      try {
        auth = await this.http("POST", "/api/v1/auth/login", { body: { email, password: pass }, secrets: [pass], signal: options.signal }, counter);
      } catch (caught) {
        const error = this.asError(caught);
        const validation = translateFieldValidation(error);
        if (validation) throw validation;
        if (!isCredentialRejection(error)) throw error;
        if (options.allowRegister === false) throw new ClientError("auth", "wrong_password", "邮箱或密码不正确。", { status: error.status });
        mode = "register";
        try {
          let registered: unknown;
          try {
            registered = await this.registerRequest(email, pass, options, counter, false);
          } catch (firstRegister) {
            const registerError = this.asError(firstRegister);
            if (!mentionsField(registerError, "username")) throw registerError;
            registered = await this.registerRequest(email, pass, options, counter, true);
          }
          const record = asRecord(registered);
          if (!record || typeof record.access_token !== "string" || record.access_token === "") {
            throw new ClientError("auth", "email_verification_required", "注册成功，但这个站点要求邮箱验证：请先到邮箱点击确认链接，再回来用同一密码登录。");
          }
          auth = registered;
        } catch (registerFailure) {
          const registerError = this.asError(registerFailure);
          if (isEmailTaken(registerError)) throw new ClientError("auth", "wrong_password", "这个邮箱已注册，密码不正确。", { status: registerError.status });
          const registerValidation = translateFieldValidation(registerError);
          if (registerValidation) throw registerValidation;
          throw registerError;
        }
      }
      const record = asRecord(auth);
      if (!record || typeof record.access_token !== "string" || record.access_token === "") {
        throw new ClientError("protocol", "invalid_auth_response", "登录响应缺少访问令牌。");
      }
      const expiresIn = Number(record.expires_in);
      const next: Session = {
        accessToken: record.access_token,
        refreshToken: typeof record.refresh_token === "string" && record.refresh_token !== "" ? record.refresh_token : undefined,
        expiresAt: this.now() + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3600) * 1000,
        user: asRecord(record.user) ?? undefined,
        email,
      };
      this.session = next; this.apiKey = null; this.apiKeyId = null; this.apiKeyGroupId = null; this.models = null;
      return ok({ mode, email, expiresAt: next.expiresAt, user: next.user ?? null }, counter.attempts);
    } catch (caught) {
      return fail(this.toInfo(caught), counter.attempts);
    }
  }

  async registerRequest(email: string, password: string, options: AuthOptions, counter: AttemptCounter, withUsername: boolean): Promise<unknown> {
    const body: Record<string, unknown> = { email, password };
    if (withUsername) body.username = usernameFromEmail(email);
    if (typeof options.promoCode === "string" && options.promoCode.trim() !== "") body.promo_code = options.promoCode.trim();
    return this.http("POST", "/api/v1/auth/register", { body, secrets: [password], signal: options.signal }, counter);
  }

  async refreshSession(session: Session, counter: AttemptCounter, signal: AbortSignal | undefined): Promise<Session> {
    try {
      const payload = await this.http("POST", "/api/v1/auth/refresh", { body: { refresh_token: session.refreshToken }, secrets: [session.refreshToken], signal }, counter);
      const record = asRecord(payload);
      if (!record || typeof record.access_token !== "string" || record.access_token === "") {
        throw new ClientError("protocol", "invalid_auth_response", "刷新登录状态失败：响应缺少访问令牌。");
      }
      const expiresIn = Number(record.expires_in);
      const next: Session = {
        accessToken: record.access_token,
        refreshToken: typeof record.refresh_token === "string" && record.refresh_token !== "" ? record.refresh_token : session.refreshToken,
        expiresAt: this.now() + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3600) * 1000,
        user: asRecord(record.user) ?? session.user,
        email: session.email,
      };
      this.session = next;
      return next;
    } catch (caught) {
      const error = this.asError(caught);
      if (error.status === 401) this.session = null;
      throw error;
    }
  }

  async accessToken(counter: AttemptCounter, signal: AbortSignal | undefined): Promise<string> {
    const session = this.session;
    if (!session) throw new ClientError("auth", "not_logged_in", "尚未登录，请先输入邮箱和密码登录。");
    if (session.refreshToken && session.expiresAt <= this.now() + 60_000) return (await this.refreshSession(session, counter, signal)).accessToken;
    return session.accessToken;
  }

  async ensureApiKey(options: KeyOptions = {}): Promise<Result<KeyData>> {
    const counter: AttemptCounter = { attempts: 0 };
    try {
      if (options.force !== true && this.apiKey) {
        return ok({ reused: true, keyMasked: maskSecret(this.apiKey), keyId: this.apiKeyId, groupId: this.apiKeyGroupId }, 0);
      }
      const token = await this.accessToken(counter, options.signal);
      const forcedGroup = typeof options.groupId === "number" ? options.groupId : this.keyGroup;
      const previousId = this.apiKeyId;
      let groups: GroupInfo[] = [];
      try {
        const listedGroups = await this.http("GET", "/api/v1/groups/available", { token, signal: options.signal }, counter);
        if (Array.isArray(listedGroups)) groups = listedGroups.map((entry) => asGroup(entry)).filter((entry): entry is GroupInfo => entry !== null);
      } catch (caught) {
        const error = this.asError(caught);
        if (error.category === "config" || error.code === "aborted") throw error;
      }
      let allowed: number[] | undefined;
      try {
        const profile = await this.http("GET", "/api/v1/user/profile", { token, signal: options.signal }, counter);
        const rawAllowed = asRecord(profile)?.allowed_groups;
        if (Array.isArray(rawAllowed)) allowed = numberArray(rawAllowed);
      } catch (caught) {
        const error = this.asError(caught);
        if (error.category === "config" || error.code === "aborted") throw error;
      }
      const groupId = chooseGroup({ forced: typeof forcedGroup === "number" ? forcedGroup : undefined, groups, allowed, preferred: typeof forcedGroup === "string" ? forcedGroup : undefined });
      let items: KeyRecord[] = [];
      try {
        const listed = await this.http("GET", "/api/v1/keys?page=1&page_size=" + this.keyPageSize, { token, signal: options.signal }, counter);
        const record = asRecord(listed);
        if (record && Array.isArray(record.items)) items = (record.items as unknown[]).map((entry) => asKeyRecord(entry)).filter((entry): entry is KeyRecord => entry !== null);
      } catch (caught) {
        const error = this.asError(caught);
        if (error.category === "config" || error.code === "aborted") throw error;
      }
      const existing = pickKey(items, this.keyName, { wantGroup: groupId, managedId: previousId });
      const usable = existing !== undefined && typeof existing.key === "string" && existing.key !== ""
        && existing.status !== "inactive" && existing.group_id !== null && existing.group_id !== undefined;
      if (options.force !== true && existing !== undefined && usable) {
        this.apiKey = existing.key as string;
        this.apiKeyId = typeof existing.id === "number" ? existing.id : null;
        this.apiKeyGroupId = typeof existing.group_id === "number" ? existing.group_id : null;
        return ok({ reused: true, keyMasked: maskSecret(this.apiKey), keyId: this.apiKeyId, groupId: this.apiKeyGroupId }, counter.attempts);
      }
      const body: Record<string, unknown> = { name: this.keyName };
      if (groupId !== undefined) body.group_id = groupId;
      const createdRaw = await this.http("POST", "/api/v1/keys", { token, body, signal: options.signal }, counter);
      const created = asRecord(createdRaw);
      const createdKey = created?.key;
      const createdId = created?.id;
      const createdGroup = created?.group_id;
      const newKey = typeof createdKey === "string" ? createdKey : "";
      if (newKey === "") throw new ClientError("upstream", "key_missing", "创建成功但服务器没有返回密钥值。");
      this.apiKey = newKey;
      this.apiKeyId = typeof createdId === "number" ? createdId : null;
      this.apiKeyGroupId = typeof createdGroup === "number" ? createdGroup : (groupId ?? null);
      let deletedOld = false;
      const ours = previousId !== null && existing !== undefined && existing.id === previousId && existing.id !== this.apiKeyId;
      if (ours && (options.force === true || !usable)) {
        try { await this.http("DELETE", "/api/v1/keys/" + previousId, { token, signal: options.signal }, counter); deletedOld = true; } catch { /* keep the replacement */ }
      }
      return ok({ reused: false, keyMasked: maskSecret(newKey), keyId: this.apiKeyId, groupId: this.apiKeyGroupId, deletedOld }, counter.attempts);
    } catch (caught) {
      return fail(this.toInfo(caught), counter.attempts);
    }
  }

  async syncModels(options: ModelsOptions = {}): Promise<Result<ModelsData>> {
    const counter: AttemptCounter = { attempts: 0 };
    try {
      const key = typeof options.apiKey === "string" && options.apiKey.trim() !== "" ? options.apiKey.trim() : this.apiKey;
      if (!key) throw new ClientError("auth", "no_api_key", "还没有可用的 API Key，请先登录并创建密钥。");
      let payload: unknown;
      try {
        payload = await this.http("GET", "/v1/models", { apiKey: key, signal: options.signal }, counter);
      } catch (caught) {
        const error = this.asError(caught);
        if (isInsufficientBalanceError(error)) return this.modelsFallback(error, counter.attempts);
        throw error;
      }
      const models = normalizeModels(payload);
      if (models.length === 0) {
        const bare = bareGatewayError(payload);
        if (bare) {
          if (isInsufficientBalanceError(bare)) return this.modelsFallback(bare, counter.attempts);
          throw bare;
        }
        throw new ClientError("upstream", "empty_catalog", "上游没有返回任何模型。");
      }
      this.models = models;
      return ok({ models: models.map((model) => ({ ...model })), count: models.length, builtinFallback: false, needsRecharge: false, cached: false, upstreamError: null }, counter.attempts);
    } catch (caught) {
      return fail(this.toInfo(caught), counter.attempts);
    }
  }

  modelsFallback(error: ClientError, attempts: number): Success<ModelsData> {
    const cachedModels = this.models !== null && this.models.length > 0 ? this.models : null;
    const models: ModelRecord[] = cachedModels ? cachedModels.map((model) => ({ ...model })) : [{ ...BUILTIN_MODEL }];
    return ok({ models, count: models.length, builtinFallback: cachedModels === null, needsRecharge: true, cached: cachedModels !== null, upstreamError: { code: error.code, status: error.status ?? 403, message: error.message } }, attempts);
  }

  async getProfile(options: ControlOptions = {}): Promise<Result<ProfileData>> {
    const counter: AttemptCounter = { attempts: 0 };
    try {
      const token = await this.accessToken(counter, options.signal);
      const payload = await this.http("GET", "/api/v1/user/profile", { token, signal: options.signal }, counter);
      const profile = asRecord(payload);
      if (!profile) throw new ClientError("protocol", "invalid_profile", "站点返回了无法识别的账号信息。");
      return ok({ profile, email: stringField(profile, "email") ?? this.session?.email ?? null, balance: numericBalance(profile.balance), allowedGroups: numberArray(profile.allowed_groups) }, counter.attempts);
    } catch (caught) {
      return fail(this.toInfo(caught), counter.attempts);
    }
  }

  async getBalance(options: ControlOptions = {}): Promise<Result<BalanceData>> {
    const profile = await this.getProfile(options);
    if (!profile.ok) return profile;
    if (profile.data.balance === null) return fail({ category: "protocol", code: "invalid_profile", message: "账号信息里没有可用的余额。" }, profile.attempts);
    return ok({ balance: profile.data.balance, currency: "CNY", email: profile.data.email }, profile.attempts);
  }

  async getUsage(options: UsageOptions = {}): Promise<Result<UsageData>> {
    const counter: AttemptCounter = { attempts: 0 };
    try {
      const endpoint = options.dashboard === false ? "/api/v1/usage/stats" : "/api/v1/usage/dashboard/stats";
      const token = await this.accessToken(counter, options.signal);
      const usage = await this.http("GET", endpoint, { token, signal: options.signal }, counter);
      return ok({ usage, endpoint }, counter.attempts);
    } catch (caught) {
      return fail(this.toInfo(caught), counter.attempts);
    }
  }

  async redeemCode(codeInput: string, options: ControlOptions = {}): Promise<Result<RedeemData>> {
    const counter: AttemptCounter = { attempts: 0 };
    const code = String(codeInput ?? "").trim();
    try {
      if (code === "") throw new ClientError("config", "invalid_code", "请输入兑换码。");
      const token = await this.accessToken(counter, options.signal);
      let result: unknown;
      try {
        result = await this.http("POST", "/api/v1/redeem", { token, body: { code }, secrets: [code], signal: options.signal }, counter);
      } catch (caught) {
        const error = this.asError(caught);
        if (/not found|不存在|invalid|无效|expired|过期|used|已使用|已被使用/i.test(error.message)) {
          const message = /过期|expired/i.test(error.message) ? "这个兑换码已经过期了。"
            : /已使用|已被使用|used/i.test(error.message) ? "这个兑换码已经被用过了。" : "兑换码不正确，或者在这个站点上不存在；请核对后重试。";
          throw new ClientError("upstream", "invalid_code", message, { status: error.status });
        }
        throw error;
      }
      let balance: number | null = null;
      let profile: Record<string, unknown> | null = null;
      try {
        const record = asRecord(await this.http("GET", "/api/v1/user/profile", { token, signal: options.signal }, counter));
        if (record) { profile = record; balance = numericBalance(record.balance); }
      } catch { /* redeem succeeded; balance refresh is best effort */ }
      return ok({ redeemed: true, result, balance, profile }, counter.attempts);
    } catch (caught) {
      return fail(this.toInfo(caught), counter.attempts);
    }
  }

  async http(method: HttpMethod, path: string, options: RequestOptions, counter: AttemptCounter): Promise<unknown> {
    const base = resolveBaseUrl(this.baseUrl, true);
    const url = base + path;
    const headers: Record<string, string> = { Accept: "application/json" };
    const bearer = options.token ?? options.apiKey;
    if (bearer) headers.Authorization = "Bearer " + bearer;
    let bodyText: string | undefined;
    if (options.body !== undefined) { headers["Content-Type"] = "application/json"; bodyText = JSON.stringify(options.body); }
    const secrets: RedactSecret[] = [...(options.secrets ?? []), options.token, options.apiKey, this.session?.accessToken, this.session?.refreshToken, this.apiKey];
    const retries = method === "GET" ? this.maxRetries : 0;
    let lastError: ClientError | null = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
      counter.attempts += 1;
      try {
        const raw = await performFetch(this.fetchImpl, url, { method, headers, ...(bodyText !== undefined ? { body: bodyText } : {}) }, this.timeoutMs, options.signal, secrets);
        return parseEnvelope(raw.status, raw.ok, raw.text, secrets);
      } catch (caught) {
        const error = this.asError(caught);
        lastError = error;
        if (attempt >= retries || !error.retryable || options.signal?.aborted === true) throw error;
        if (this.retryDelayMs > 0) await sleep(this.retryDelayMs * Math.pow(2, attempt));
      }
    }
    throw lastError ?? new ClientError("network", "network", "网络请求失败。");
  }

  asError(caught: unknown): ClientError {
    if (caught instanceof ClientError) return caught;
    return new ClientError("network", "network", errorText(caught));
  }

  toInfo(caught: unknown): Sub2apiErrorInfo {
    const error = this.asError(caught);
    const info: Sub2apiErrorInfo = { category: error.category, code: error.code, message: redact(error.message, [this.apiKey, this.session?.accessToken, this.session?.refreshToken]) };
    if (typeof error.status === "number") info.status = error.status;
    return info;
  }
}

export function createSub2apiClient(options: Sub2apiClientOptions = {}): Sub2apiClient {
  return new Sub2apiClient(options);
}
