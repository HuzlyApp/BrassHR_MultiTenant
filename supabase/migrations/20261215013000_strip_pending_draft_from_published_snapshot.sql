-- Existing published canvases may contain the legacy editor-only pending envelope.
-- Keep published nodes/edges and remove the unpublished nested draft from the snapshot.
UPDATE public.onboarding_flows
SET published_builder_draft = published_builder_draft - 'pending_builder_draft'
WHERE published_builder_draft ? 'pending_builder_draft';
