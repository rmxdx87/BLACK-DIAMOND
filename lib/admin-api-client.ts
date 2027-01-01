"use client"

function getRequestErrorMessage(status: number, message?: string): string {
  if (status === 401) return "Your admin session has ended. Sign in with an active access code."
  if (status === 403) return "You're not permitted as an admin to make this change."
  if (status === 404) return "We couldn't find that item. Refresh the page and try again."
  if (status === 429) return "Too many attempts. Please wait a few minutes before trying again."
  if (status >= 500) return "We couldn't complete that action right now. Please try again shortly."

  if (!message) return "We couldn't complete that action. Please review the details and try again."
  if (
    /\b(firebase|http(?:\/|\s*\d)|json|token|credential|endpoint|stack trace|internal server)\b|auth\/[a-z-]+/i.test(
      message,
    )
  ) {
    return "We couldn't complete that action. Please review the details and try again."
  }
  return message
}

export async function adminApiFetch<T>(
  input: RequestInfo | URL,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json")
  }

  let response: Response
  try {
    response = await fetch(input, {
      ...init,
      headers,
      credentials: "same-origin",
      cache: "no-store",
    })
  } catch {
    throw new Error("We couldn't connect to the service. Check your connection and try again.")
  }
  if (response.status === 204) return undefined as T

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new Error("We couldn't process the response. Please try again.")
  }

  if (!response.ok) {
    const message =
      payload &&
      typeof payload === "object" &&
      "error" in payload &&
      typeof payload.error === "string"
        ? payload.error
        : undefined
    throw new Error(getRequestErrorMessage(response.status, message))
  }

  return payload as T
}
