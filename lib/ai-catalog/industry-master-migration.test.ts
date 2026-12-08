import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { INDUSTRY_CATALOG } from "./industry-catalog";

const migration = readFileSync(resolve("supabase/migrations/20261203171504_seed_dec2_industry_profession_masters.sql"), "utf8");
const recordedSeed = readFileSync(resolve("supabase/migrations/20261203171640_seed_dec2_industry_profession_masters.sql"), "utf8");
const schemaFile = (name: string) => readFileSync(resolve("supabase/migrations", name), "utf8");
const tableDefinition = (sql: string, table: string) => {
  const definition = sql.match(new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table} \\([\\s\\S]*?\\n\\);`))?.[0];
  if (!definition) throw new Error(`Missing schema for ${table}`);
  return definition;
};

describe("industry and profession master migration", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE TABLE public.ai_vertical (key text PRIMARY KEY);
      CREATE TABLE public.tenants (id uuid PRIMARY KEY);
      ${tableDefinition(schemaFile("20260910134437_ai_prompt_catalog.sql"), "industry_catalog")}
      ${tableDefinition(schemaFile("20261014013000_profession_workflow_document_catalog.sql"), "profession_catalog")}
      ${tableDefinition(schemaFile("20261014013000_profession_workflow_document_catalog.sql"), "tenant_professions")}
    `);
    for (const pack of new Set(INDUSTRY_CATALOG.map(row => row.aiPackKey))) {
      await db.query("INSERT INTO public.ai_vertical (key) VALUES ($1)", [pack]);
    }
    for (const row of INDUSTRY_CATALOG.filter(row => !["home_services", "manufacturing"].includes(row.key))) {
      await db.query("INSERT INTO public.industry_catalog (key,label,ai_vertical_key,sort_order) VALUES ($1,$2,$3,$4)",
        [row.key, `Previous ${row.key}`, row.aiPackKey, row.sortOrder]);
    }
    await db.exec(`
      INSERT INTO public.profession_catalog (key,industry_key,name) VALUES
        ('office_admin','healthcare','Office Admin'),
        ('software_developer','technology','Software Developer');
      INSERT INTO public.tenants VALUES ('10000000-0000-4000-8000-000000000001');
      INSERT INTO public.tenant_professions (id,tenant_id,industry_key,catalog_key,name)
        VALUES ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','healthcare','office_admin','Custom office role');
    `);
    await db.exec(migration);
  }, 30_000);
  afterAll(async () => { await db?.close(); });

  it("persists every supported industry's AI pack and the new industry labels", async () => {
    const { rows } = await db.query<{ key: string; ai_vertical_key: string }>("SELECT key, ai_vertical_key FROM public.industry_catalog");
    expect(Object.fromEntries(rows.map(row => [row.key, row.ai_vertical_key])))
      .toEqual(Object.fromEntries(INDUSTRY_CATALOG.map(row => [row.key, row.aiPackKey])));
    const { rows: added } = await db.query("SELECT key,label FROM public.industry_catalog WHERE key IN ('home_services','manufacturing') ORDER BY key");
    expect(added).toEqual([{ key: "home_services", label: "Home & Field Services" }, { key: "manufacturing", label: "Manufacturing" }]);
  });

  it("adds profession metadata while preserving old keys and tenant copies", async () => {
    const { rows } = await db.query("SELECT industry_key,license_requirement,example_titles FROM public.profession_catalog WHERE key = 'office_admin'");
    expect(rows[0]).toMatchObject({ industry_key: "professional", license_requirement: "No", example_titles: ["Receptionist", "Admin Assistant", "Coordinator"] });
    expect((await db.query("SELECT name FROM public.profession_catalog WHERE key = 'software_developer'")).rows)
      .toEqual([{ name: "Software Developer" }]);
    expect((await db.query("SELECT id,industry_key,catalog_key,name FROM public.tenant_professions")).rows)
      .toEqual([{ id: "20000000-0000-4000-8000-000000000001", industry_key: "healthcare", catalog_key: "office_admin", name: "Custom office role" }]);
    expect((await db.query("SELECT count(*)::integer AS total FROM public.profession_catalog WHERE license_requirement IS NOT NULL AND workflow_notes IS NOT NULL AND cardinality(example_titles) > 0")).rows)
      .toEqual([{ total: 23 }]);
  });

  it("can be reapplied without duplicate entries or changing existing tenant records", async () => {
    const before = (await db.query("SELECT * FROM public.tenant_professions")).rows;
    expect(recordedSeed.replace(/\r\n/g, "\n").trim()).toBe(migration.replace(/\r\n/g, "\n").trim());
    await db.exec(recordedSeed);
    expect((await db.query("SELECT count(*)::integer AS total FROM public.profession_catalog")).rows).toEqual([{ total: 24 }]);
    expect((await db.query("SELECT * FROM public.tenant_professions")).rows).toEqual(before);
  });
});
