import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { readFile } from "node:fs/promises";

const ROOT = path.resolve(__dirname, "../../..");

const SCAN_DIRS = ["app", "lib"];

function walk(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const name = entry.name;
    if (name === "node_modules" || name.endsWith(".test.ts") || name.endsWith(".test.tsx")) continue;
    const full = path.join(dir, name);
    const st = entry.isSymbolicLink() ? statSync(full) : entry;
    if (st.isDirectory()) walk(full, files);
    else if (/\.(ts|tsx)$/.test(name)) files.push(full);
  }
  return files;
}

type Hit = { file: string; line: number; snippet: string };

async function scanUnsafeWorkerLimit(): Promise<Hit[]> {
  const files = SCAN_DIRS.flatMap((dir) => walk(path.join(ROOT, dir)))
    .map((file) => ({ file, rel: path.relative(ROOT, file).replace(/\\/g, "/") }))
    .filter(({ rel }) => /job|application|worker|match-analysis|interview|note|resume/i.test(rel));
  const results: Hit[][] = new Array(files.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(8, files.length) }, async () => {
    while (next < files.length) {
      const index = next++;
      const { file, rel } = files[index];
      const hits: Hit[] = [];
      const lines = (await readFile(file, "utf8")).split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? "";
        if (!/\.eq\(\s*["']worker_id["']/.test(line)) continue;
        const window = lines.slice(i, Math.min(lines.length, i + 12)).join("\n");
        const hasLimit1 = /\.limit\(\s*1\s*\)/.test(window);
        const hasSingle = /\.(maybeSingle|single)\(\s*\)/.test(window);
        const hasApplication = /application_id|job_application_id|applicationId|jobApplicationId/.test(
          window
        );
        if ((hasLimit1 || hasSingle) && !hasApplication) {
          hits.push({
            file: rel,
            line: i + 1,
            snippet: line.trim().slice(0, 160),
          });
        }
      }
      results[index] = hits;
    }
  }));
  return results.flat();
}

describe("unsafe worker_id + limit(1) resolvers", () => {
  it("application-scoped recruiting reads prefer application_id over worker_id limit 1", () => {
    const resumeText = readFileSync(
      path.join(ROOT, "app/api/admin/job-applications/[id]/resume-text/route.ts"),
      "utf8"
    );
    expect(resumeText).toContain("job_application_id");
    expect(resumeText).toMatch(/pickResumeForApplication|job_application_id\.eq/);

    const workspace = readFileSync(
      path.join(ROOT, "lib/jobs/match-analysis/load-workspace.ts"),
      "utf8"
    );
    expect(workspace).toContain("job_application_id");
  });

  it("lists remaining worker_id limit(1) resolvers without application context for review", async () => {
    const hits = await scanUnsafeWorkerLimit();
    const recruitingHits = hits.filter(
      (hit) =>
        /lib\/jobs\/match-analysis\/|app\/api\/admin\/job-applications\//.test(hit.file) &&
        !hit.file.endsWith("extract-resume-text.ts")
    );
    expect(recruitingHits, JSON.stringify(recruitingHits, null, 2)).toEqual([]);
  }, 60_000);
});
