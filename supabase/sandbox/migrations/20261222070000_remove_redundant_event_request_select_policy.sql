-- The broader policy already grants customers access to their own requests
-- and musicians access to requests assigned to them. This removes only the
-- redundant customer-only permissive policy; effective access is unchanged.
drop policy if exists "Customers read own requests" on public.event_requests;
