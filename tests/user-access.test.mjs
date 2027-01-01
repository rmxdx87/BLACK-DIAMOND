import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { runInNewContext } from "node:vm"
import ts from "typescript"

test("normal User Access Codes remain separate from Admin Access Codes", () => {
  const source = readFileSync(new URL("../lib/user-access.ts", import.meta.url), "utf8")
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
  })
  const moduleRecord = { exports: {} }
  const values = new Map([
    ["jalwa_users", JSON.stringify([
      {
        id: "local-user-1",
        name: "Local user",
        accessCode: "AB12CD34",
        status: "active",
        createdAt: "2026-01-01T00:00:00.000Z",
        loginCount: 0,
        isOnline: false,
      },
      {
        id: "local-user-2",
        name: "Restricted user",
        accessCode: "EF56GH78",
        status: "restricted",
        createdAt: "2026-01-01T00:00:00.000Z",
        loginCount: 0,
        isOnline: false,
      },
      {
        id: "local-user-3",
        name: "Expired user",
        accessCode: "JK12LM34",
        status: "active",
        createdAt: "2026-01-01T00:00:00.000Z",
        expiresAt: Date.now() - 1,
        loginCount: 0,
        isOnline: false,
      },
      {
        id: "local-user-4",
        name: "Future-expiry user",
        accessCode: "NO56PQ78",
        status: "active",
        createdAt: "2026-01-01T00:00:00.000Z",
        expiresAt: Date.now() + 60_000,
        loginCount: 0,
        isOnline: false,
      },
    ])],
  ])
  const context = {
    module: moduleRecord,
    exports: moduleRecord.exports,
    window: { dispatchEvent() {} },
    CustomEvent: function CustomEvent() {},
    localStorage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
    },
    require: (specifier) => {
      if (specifier === "./firebase") return { database: undefined }
      if (specifier === "./firebase-client-sync") {
        return { isFirebaseClientDataSyncEnabled: () => false }
      }
      if (specifier === "./subscription-manager") {
        return { SubscriptionManager: { createSubscription() {} } }
      }
      if (specifier === "firebase/database") {
        return { onValue() {}, ref() {}, set() {} }
      }
      throw new Error(`Unexpected dependency: ${specifier}`)
    },
  }
  runInNewContext(compiled.outputText, context)

  const { UserAccessManager } = moduleRecord.exports
  assert.equal(UserAccessManager.validateAccessCode("ab12cd34")?.id, "local-user-1")
  assert.equal(UserAccessManager.validateAccessCode("EF56GH78"), null)
  assert.equal(UserAccessManager.validateAccessCode("JK12LM34"), null)
  assert.equal(UserAccessManager.validateAccessCode("NO56PQ78")?.id, "local-user-4")
  const expiry = Date.now() + 60_000
  const newUser = UserAccessManager.addUser("ADARSH GIRI", "QR12ST34", expiry)
  assert.equal(newUser.expiresAt, expiry)
  assert.equal(UserAccessManager.validateAccessCode("QR12ST34")?.id, newUser.id)
  assert.throws(
    () => UserAccessManager.addUser("Past expiry", "UV56WX78", Date.now() - 1),
    /future expiry date/,
  )
  values.set("jalwa_user_session", JSON.stringify({
    userId: "local-user-3",
    accessCode: "JK12LM34",
  }))
  assert.equal(UserAccessManager.getCurrentSession(), null)
  assert.equal(values.has("jalwa_user_session"), false)
  assert.equal(
    UserAccessManager.validateAccessCode("BDADM-0123456789ABCDEF0123456789ABCDEF"),
    null,
  )
})
