-- Allow EOR as a workflow-mapping employment type (MSP Recruit & EOR workflows).
ALTER TABLE public.workflow_mappings
  DROP CONSTRAINT IF EXISTS workflow_mappings_employment_type_chk;

ALTER TABLE public.workflow_mappings
  ADD CONSTRAINT workflow_mappings_employment_type_chk
  CHECK (employment_type IN ('W2', '1099', 'Contract', 'EOR'));