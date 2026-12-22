-- Remember which workers a draft schedule change affects so Review & publish
-- can notify the right people after an assign, unassign, or removal.

ALTER TABLE public.schedule_changes
  ADD COLUMN IF NOT EXISTS worker_id uuid REFERENCES public.workers (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS previous_worker_id uuid REFERENCES public.workers (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS schedule_changes_worker_id_idx
  ON public.schedule_changes (tenant_id, worker_id)
  WHERE worker_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS schedule_changes_previous_worker_id_idx
  ON public.schedule_changes (tenant_id, previous_worker_id)
  WHERE previous_worker_id IS NOT NULL;

COMMENT ON COLUMN public.schedule_changes.worker_id IS
  'Worker assigned by this change, or the worker who should be told about an edit.';
COMMENT ON COLUMN public.schedule_changes.previous_worker_id IS
  'Worker who lost the shift on unassign, reassignment, call-out, or removal.';

NOTIFY pgrst, 'reload schema';
