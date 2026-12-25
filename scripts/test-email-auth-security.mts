import assert from "node:assert/strict";
import { findUserByEmail, literalEmailPattern, hashPassword, checkPassword, isHashedPassword, normalizeEmail, safeUser, newVerificationCode, verificationDigest, equalString } from "../src/lib/email-auth-security.ts";

const password = "test-only-long-password";
const one = await hashPassword(password);
const two = await hashPassword(password);
assert.notEqual(one, two, "random salt");
assert(!one.includes(password));
assert(isHashedPassword(one));
assert(await checkPassword(password, one));
assert(!(await checkPassword("wrong", one)));
assert(await checkPassword(password, password), "legacy login compatibility");
assert(!(await checkPassword("wrong", password)));
assert(!(await checkPassword(password, "scrypt-v1$bad$bad")));
assert.equal(normalizeEmail(" QA@Example.Com "), "qa@example.com");
process.env.JWT_SECRET = "test-only-secret";
const code = newVerificationCode();
assert.match(code, /^\d{8}$/);
assert.equal(verificationDigest("qa@example.com", code), verificationDigest("qa@example.com", code));
assert.notEqual(verificationDigest("different@example.com", code), verificationDigest("qa@example.com", code));
assert(!equalString("short", "longer"));
assert.deepEqual(safeUser({ name: "QA", password: one, id: "123" }), { name: "QA", id: "123" });
console.log("Email signup security assertions passed");

const alias = "qa+onboarding@example.com";
const literal = new RegExp(literalEmailPattern(alias), "i");
assert(literal.test(alias));
assert(literal.test("QA+Onboarding@EXAMPLE.COM"));
assert(!literal.test("qaaonboarding@example.com"));
assert(!literal.test("qa+onboarding@exampleXcom"));
const exactAccount = { id: "new", email: alias };
let rawCalls = 0;
const exactDb = { user: {
  findUnique: async ({ where }) => where.email === alias ? exactAccount : null,
  findRaw: async () => { rawCalls++; return []; },
} } as Parameters<typeof findUserByEmail>[0];
assert.equal(await findUserByEmail(exactDb, alias.toUpperCase()), exactAccount);
assert.equal(rawCalls, 0);
const legacy = { id: "legacy", email: "QA+Onboarding@Example.com" };
const legacyDb = { user: {
  findUnique: async ({ where }) => where.email === legacy.email ? legacy : null,
  findRaw: async ({ filter }) => {
    assert.deepEqual(filter, { email: { $regex: literalEmailPattern(alias), $options: "i" } });
    return [{ email: legacy.email }];
  },
} } as Parameters<typeof findUserByEmail>[0];
assert.equal(await findUserByEmail(legacyDb, alias), legacy);
const wrongDb = { user: {
  findUnique: async () => null,
  findRaw: async () => [{ email: "qaaonboarding@example.com" }],
} } as Parameters<typeof findUserByEmail>[0];
assert.equal(await findUserByEmail(wrongDb, alias), null);
const ambiguousDb = { user: {
  findUnique: async () => null,
  findRaw: async () => [{ email: "QA+Onboarding@example.com" }, { email: "qa+onboarding@EXAMPLE.COM" }],
} } as Parameters<typeof findUserByEmail>[0];
await assert.rejects(findUserByEmail(ambiguousDb, alias), /Ambiguous legacy email/);
console.log("Exact email alias lookup, escaped legacy fallback, isolation and ambiguity assertions passed.");
