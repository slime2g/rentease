-- Let signed-in tenants read agreement records and files for their own tenancy.
grant select on public.agreements to authenticated;

create policy "tenant reads own agreements" on public.agreements
  for select to authenticated
  using (
    exists (
      select 1
      from public.tenancies t
      where t.id = agreements.tenancy_id
        and t.tenant_id = (select public.current_tenant_id())
    )
  );

create policy "tenants read own agreement files" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'agreements'
    and exists (
      select 1
      from public.agreements a
      join public.tenancies t on t.id = a.tenancy_id
      where a.file_path = storage.objects.name
        and t.tenant_id = (select public.current_tenant_id())
    )
  );
