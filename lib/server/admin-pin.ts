import { timingSafeEqual } from "node:crypto"

const ADMIN_PIN_PATTERN = /^\d{6}$/

export function isValidAdminPinConfiguration(value: string | undefined): value is string {
  return typeof value === "string" && ADMIN_PIN_PATTERN.test(value)
}

export function verifyAdminPin(
  providedPin: string,
  configuredPin: string,
): boolean {
  if (
    !ADMIN_PIN_PATTERN.test(providedPin) ||
    !ADMIN_PIN_PATTERN.test(configuredPin)
  ) {
    return false
  }
  return timingSafeEqual(Buffer.from(providedPin), Buffer.from(configuredPin))
}
