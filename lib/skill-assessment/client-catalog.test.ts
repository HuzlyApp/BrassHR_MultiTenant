import { afterEach, expect, it, vi } from "vitest";
import { loadApplicantQuizCatalog } from "./client-catalog";
import { createDefaultSkillAssessmentCatalog } from "./defaults";
import { activeSkillCategories } from "./catalog";
afterEach(()=>vi.unstubAllGlobals());
it("retains the exact job token for both quiz load and completion navigation (BUG-568)",async()=>{
 const catalog=createDefaultSkillAssessmentCatalog();catalog.categories=catalog.categories.slice(0,1);
 const fetcher=vi.fn(async()=>Response.json({catalog,enabled:true}));vi.stubGlobal("fetch",fetcher);
 const first=await loadApplicantQuizCatalog("tenant-a","?job_token=job-one&applicationId=application-one");
 const completed=await loadApplicantQuizCatalog("tenant-a","?job_token=job-one&applicationId=application-one");
 expect(activeSkillCategories(first.catalog).map(c=>c.slug)).toEqual(activeSkillCategories(completed.catalog).map(c=>c.slug));
 for(const [url,init] of fetcher.mock.calls){expect(String(url)).toContain("slug=tenant-a");expect(String(url)).toContain("job_token=job-one");expect(init).toMatchObject({cache:"no-store"});}
});
it("does not introduce default categories when a scoped catalog request fails",async()=>{
 vi.stubGlobal("fetch",vi.fn(async()=>Response.json({error:"Job not found."},{status:404})));
 await expect(loadApplicantQuizCatalog("tenant-a","?job_token=missing")).rejects.toThrow("Job not found.");
});
it("rejects a missing catalog instead of navigating to invented defaults",async()=>{
 vi.stubGlobal("fetch",vi.fn(async()=>Response.json({})));
 await expect(loadApplicantQuizCatalog("tenant-a","")).rejects.toThrow("Failed to load assessment");
});
