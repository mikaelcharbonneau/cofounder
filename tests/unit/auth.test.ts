import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isEmailAllowed } from "../../src/server/auth";

describe("isEmailAllowed", () => {
  test("an empty or missing list allows everyone", () => {
    assert.equal(isEmailAllowed("a@b.com", ""), true);
    assert.equal(isEmailAllowed("a@b.com", " , ,"), true);
    const saved = process.env.COFOUNDER_ALLOWED_EMAILS;
    delete process.env.COFOUNDER_ALLOWED_EMAILS;
    try {
      assert.equal(isEmailAllowed("a@b.com"), true);
    } finally {
      if (saved !== undefined) process.env.COFOUNDER_ALLOWED_EMAILS = saved;
    }
  });

  test("exact addresses", () => {
    const list = "ada@example.com, grace@navy.mil";
    assert.equal(isEmailAllowed("ada@example.com", list), true);
    assert.equal(isEmailAllowed("grace@navy.mil", list), true);
    assert.equal(isEmailAllowed("bob@example.com", list), false);
    assert.equal(isEmailAllowed("xada@example.com", list), false);
  });

  test("@domain entries match the whole domain only", () => {
    const list = "@example.com";
    assert.equal(isEmailAllowed("anyone@example.com", list), true);
    assert.equal(isEmailAllowed("anyone@sub.example.com", list), false);
    assert.equal(isEmailAllowed("anyone@notexample.com", list), false);
    assert.equal(isEmailAllowed("example.com@evil.com", list), false);
  });

  test("case and whitespace insensitive", () => {
    assert.equal(isEmailAllowed("  Ada@Example.COM ", "ADA@example.com"), true);
    assert.equal(isEmailAllowed("Bob@EXAMPLE.com", " @Example.Com "), true);
  });

  test("reads COFOUNDER_ALLOWED_EMAILS by default", () => {
    const saved = process.env.COFOUNDER_ALLOWED_EMAILS;
    process.env.COFOUNDER_ALLOWED_EMAILS = "@corp.io";
    try {
      assert.equal(isEmailAllowed("me@corp.io"), true);
      assert.equal(isEmailAllowed("me@gmail.com"), false);
    } finally {
      if (saved === undefined) delete process.env.COFOUNDER_ALLOWED_EMAILS;
      else process.env.COFOUNDER_ALLOWED_EMAILS = saved;
    }
  });
});
