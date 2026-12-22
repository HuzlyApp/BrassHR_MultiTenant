-- Manual staging rollback. These exact definitions were verified before removal.
CREATE INDEX idx_support_ticket_messages_ticket ON public.support_ticket_messages(ticket_id,created_at);
CREATE INDEX idx_support_tickets_tenant_status ON public.support_tickets(tenant_id,status,created_at DESC);
CREATE INDEX idx_tenant_onboarding_steps_config_sort ON public.tenant_onboarding_steps(onboarding_config_id,sort_order);
CREATE INDEX idx_users_tenant ON public.users(tenant_id);
CREATE INDEX idx_worker_tenant ON public.worker(tenant_id);
CREATE INDEX idx_worker_tenant_status ON public.worker(tenant_id,worker_status);
DROP INDEX public.onboarding_flow_steps_parent_step_id_idx;
