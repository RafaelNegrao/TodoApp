import test from "node:test";
import assert from "node:assert/strict";
import { normalizeTaskStatus } from "../src/js/utils/taskStatus.js";

test("normalizeTaskStatus accepts the supported task statuses", () => {
  assert.equal(normalizeTaskStatus("todo"), "todo");
  assert.equal(normalizeTaskStatus("ongoing"), "ongoing");
  assert.equal(normalizeTaskStatus("complete"), "complete");
});

test("normalizeTaskStatus migrates stopped tasks and defaults unknown statuses to TODO", () => {
  assert.equal(normalizeTaskStatus("stopped"), "todo");
  assert.equal(normalizeTaskStatus("invalid"), "todo");
  assert.equal(normalizeTaskStatus(undefined), "todo");
});
