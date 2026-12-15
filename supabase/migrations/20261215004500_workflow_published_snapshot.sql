-- R11 BUG-466: applicant execution must never read the builder's autosaved draft.
alter table public.onboarding_flows add column if not exists published_builder_draft jsonb;
update public.onboarding_flows
set published_builder_draft = builder_draft
where status = 'published' and published_builder_draft is null;
comment on column public.onboarding_flows.published_builder_draft is
  'Last explicitly published workflow. Autosave updates builder_draft only.';
