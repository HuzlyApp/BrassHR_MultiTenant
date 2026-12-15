import { beforeEach, describe, expect, it, vi } from "vitest";

const resolveWorkerSessionContext = vi.hoisted(() => vi.fn());

vi.mock("@/lib/onboarding-worker-pk", () => ({
  resolveWorkerSessionContext,
  getWorkerPrimaryKey: vi.fn(),
  getWorkerSessionContext: vi.fn(),
  getSkillAssessmentWorkerKey: vi.fn(),
}));

import { upsertSkillAnswerRow } from "./skill-assessment-answer-rows";

type Call = { op: "select" | "update" | "insert" | "upsert"; payload?: unknown };

function mockAnswersClient(existing: Array<{ id: string }>) {
  const calls: Call[] = [];
  const client = {
    from: (table: string) => {
      if (table !== "applicant_skill_assessment_answers") {
        throw new Error(`unexpected table ${table}`);
      }
      const chain = {
        select: () => {
          calls.push({ op: "select" });
          return chain;
        },
        eq: () => chain,
        order: () => chain,
        limit: () => Promise.resolve({ data: existing, error: null }),
        update: (payload: unknown) => {
          calls.push({ op: "update", payload });
          return {
            eq: () => Promise.resolve({ error: null }),
          };
        },
        insert: (payload: unknown) => {
          calls.push({ op: "insert", payload });
          return Promise.resolve({ error: null });
        },
        upsert: () => {
          calls.push({ op: "upsert" });
          return Promise.resolve({
            error: {
              code: "42P10",
              message: "no unique or exclusion constraint matching the ON CONFLICT specification",
            },
          });
        },
      };
      return chain;
    },
  };
  return { client, calls };
}

beforeEach(() => {
  resolveWorkerSessionContext.mockReset();
  resolveWorkerSessionContext.mockResolvedValue({ id: "worker-1", tenantId: "tenant-1" });
});

describe("upsertSkillAnswerRow (BUG-555)", () => {
  it("updates an existing rating without ON CONFLICT upsert", async () => {
    const { client, calls } = mockAnswersClient([{ id: "answer-1" }]);
    const result = await upsertSkillAnswerRow(client as never, {
      categoryId: "cat-1",
      skillId: "skill-1",
      answerValue: 3,
    });
    expect(result).toEqual({ ok: true });
    expect(calls.map((call) => call.op)).toEqual(["select", "update"]);
    expect(calls.some((call) => call.op === "upsert")).toBe(false);
  });

  it("inserts a first rating without ON CONFLICT upsert", async () => {
    const { client, calls } = mockAnswersClient([]);
    const result = await upsertSkillAnswerRow(client as never, {
      categoryId: "cat-1",
      skillId: "skill-1",
      answerValue: 4,
    });
    expect(result).toEqual({ ok: true });
    expect(calls.map((call) => call.op)).toEqual(["select", "insert"]);
  });
});
