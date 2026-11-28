-- =====================================================================
-- Migration 23: CLA fee uploads go live right away (John, 11/28: "I don't need to approve" -> "Remove approval step").
-- New file; migrations 1-22 untouched. Safe to run twice. One plain transaction.
--
-- WHAT CHANGES
--   An admin's upload (admin_submit_cla_fee_batch) is approved the moment its rows are saved, by the person who uploaded it:
--   the states in the file replace their live CLA fees at once. The super admin approve / reject step is no longer needed
--   (the functions stay, for any batch that is still pending). Withdraw / reject only apply to a pending batch, so they
--   no longer come up for new uploads. Every change is still audited ('cla_fees_changed', op 'approve').
--   Uploads that were waiting for approval when this runs are put live too (Janine's PA, WV and MI files of 11/25).
--
-- HOW
--   A statement trigger on cla_fee_batch_rows (the submit function inserts the batch, then its rows, in one statement)
--   calls private.cla_fee_decide(batch, 'approved', ...) for each pending batch it just filled. auth.uid() is the uploader.
-- =====================================================================

create or replace function private.cla_fee_auto_approve() returns trigger
language plpgsql volatile security definer set search_path = '' as $$
declare b uuid;
begin
  for b in select distinct n.batch_id from new_rows n loop
    if exists (select 1 from public.cla_fee_batches x where x.id = b and x.status = 'pending') then
      perform private.cla_fee_decide(b, 'approved', 'Live on upload (no approval step since 11/28).');
    end if;
  end loop;
  return null;
end $$;
revoke execute on function private.cla_fee_auto_approve() from public, anon, authenticated;

drop trigger if exists cla_fee_batch_rows_auto_approve on public.cla_fee_batch_rows;
create trigger cla_fee_batch_rows_auto_approve
  after insert on public.cla_fee_batch_rows
  referencing new table as new_rows
  for each statement execute function private.cla_fee_auto_approve();

comment on function public.admin_submit_cla_fee_batch(text, jsonb, text) is
  'Admin / super admin only. Validates an uploaded CLA_Fees file (at most 500 rows) and puts it live at once (migration 23): each state in the file replaces its CLA fees.';

-- uploads still waiting when this runs go live now (oldest first, so a newer file for the same state wins)
do $$ declare b uuid; begin
  for b in select id from public.cla_fee_batches where status = 'pending' order by created_at loop
    perform private.cla_fee_decide(b, 'approved', 'Put live by migration 23 (John, 11/28: no approval step).');
  end loop;
end $$;

