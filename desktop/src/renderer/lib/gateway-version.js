/** Remote gateway version compatibility: only the major.minor pair has to match. */
export function gatewayCompatible(version, localVersion) {
  if (typeof version !== "string" || !version.trim()) return true;
  const remote = version.trim().split(".").slice(0, 2).join(".");
  const local = String(localVersion || "").split(".").slice(0, 2).join(".");
  return remote === local;
}
