-- Expand expense departments without changing roles, access flags, claims or balances.
begin;
alter table public.expense_members drop constraint if exists expense_members_department_check;
alter table public.expense_members add constraint expense_members_department_check
 check (department in ('Accounts','Developer','Digital Marketing','Sales','Field Manager','HR','Marketing','Other'));
-- Confirmed existing Digital Marketing member; preserve the active/inactive flag.
update public.expense_members set department='Digital Marketing'
 where profile_id='6c8a3147-8494-43e6-adc5-9a2cd73c5629' and department='Marketing';
commit;
