const LOCAL_ORIGIN_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"])

export const LOCAL_FIRST_ADMIN_ENROLLMENT_ORIGIN = "http://localhost:3001"

export function getLocalFirstAdminOriginConfigurationError(
  origin: string,
  rpId: string,
): string | null {
  let parsed: URL
  try {
    parsed = new URL(origin)
  } catch {
    return "The enrollment origin must be a valid local URL."
  }

  if (
    parsed.origin !== origin ||
    !["http:", "https:"].includes(parsed.protocol) ||
    !LOCAL_ORIGIN_HOSTS.has(parsed.hostname) ||
    parsed.username ||
    parsed.password
  ) {
    return "The enrollment origin must use an exact localhost or loopback origin."
  }
  if (rpId !== parsed.hostname) {
    return "The WebAuthn RP ID must match the local enrollment hostname exactly."
  }
  return null
}
