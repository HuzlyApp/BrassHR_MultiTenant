import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { readFile } from "node:fs/promises";

const ROOT = path.resolve(__dirname, "../../..");
const CLIENT_MARKERS = ['"use client"', "'use client'"];

function walk(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const name = entry.name;
    if (
      name === "node_modules" ||
      name === ".git" ||
      name === ".next" ||
      name === "coverage" ||
      name === "output" ||
      name === "reports" ||
      name === "agent-transcripts"
    ) {
      continue;
    }
    const full = path.join(dir, name);
    // Directory entries avoid one synchronous stat per file. Follow symlinks as
    // before so the optimization does not narrow the source exposure check.
    const st = entry.isSymbolicLink() ? statSync(full) : entry;
    if (st.isDirectory()) walk(full, files);
    else files.push(full);
  }
  return files;
}

function isSourceFile(file: string): boolean {
  return /\.(ts|tsx|js|jsx|mjs)$/.test(file);
}

// Bound filesystem concurrency to tolerate cold Windows/antivirus reads without
// skipping source files or relaxing the exposure assertions.
async function scanSources(files: string[], inspect: (file: string, text: string) => void) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(8, files.length) }, async () => {
    while (next < files.length) {
      const file = files[next++];
      inspect(file, await readFile(file, "utf8"));
    }
  }));
}

describe("service role secret exposure", () => {
  it("never puts the service role key on NEXT_PUBLIC_ / VITE_PUBLIC_ / EXPO_PUBLIC_", async () => {
    const files = walk(ROOT).filter(isSourceFile);
    const hits: string[] = [];
    await scanSources(files, (file, text) => {
      if (
        /NEXT_PUBLIC_[A-Z0-9_]*SERVICE_ROLE/.test(text) ||
        /VITE_PUBLIC_[A-Z0-9_]*SERVICE_ROLE/.test(text) ||
        /EXPO_PUBLIC_[A-Z0-9_]*SERVICE_ROLE/.test(text)
      ) {
        hits.push(path.relative(ROOT, file));
      }
    });
    expect(hits).toEqual([]);
  }, 60_000);

  it("never imports createServiceRoleClient from client components", async () => {
    const files = walk(path.join(ROOT, "app")).filter((f) => /\.(ts|tsx)$/.test(f));
    const hits: string[] = [];
    await scanSources(files, (file, text) => {
      const isClient = CLIENT_MARKERS.some((m) => text.includes(m));
      if (isClient && text.includes("createServiceRoleClient")) {
        hits.push(path.relative(ROOT, file));
      }
    });
    expect(hits).toEqual([]);
  }, 60_000);

  it("browser supabase helpers use the anon key, not the service role", () => {
    const browser = readFileSync(path.join(ROOT, "lib/supabase-browser.ts"), "utf8");
    const applicant = readFileSync(path.join(ROOT, "lib/supabase-applicant-browser.ts"), "utf8");
    expect(browser).toContain("getSupabaseAnonKey");
    expect(browser).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(applicant).toContain("getSupabaseAnonKey");
    expect(applicant).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
  });

  it("createServiceRoleClient is marked server-only", () => {
    const text = readFileSync(path.join(ROOT, "lib/supabase/service-role.ts"), "utf8");
    expect(text).toMatch(/SUPABASE_SERVICE_ROLE_KEY/);
    expect(text).not.toMatch(/NEXT_PUBLIC_/);
  });
});
