ALTER TABLE public.musician_schedule_blocks
  ADD CONSTRAINT musician_schedule_blocks_valid_range
  CHECK (ends_at > starts_at);

CREATE POLICY musician_schedule_blocks_select_own
ON public.musician_schedule_blocks
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.musicians m
    WHERE m.id = musician_schedule_blocks.musician_id
      AND m.user_id = (select auth.uid())
  )
);

CREATE POLICY musician_schedule_blocks_insert_own
ON public.musician_schedule_blocks
FOR INSERT
TO authenticated
WITH CHECK (
  starts_at > now()
  AND ends_at > starts_at
  AND EXISTS (
    SELECT 1
    FROM public.musicians m
    WHERE m.id = musician_schedule_blocks.musician_id
      AND m.user_id = (select auth.uid())
  )
);

CREATE POLICY musician_schedule_blocks_delete_own
ON public.musician_schedule_blocks
FOR DELETE
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.musicians m
    WHERE m.id = musician_schedule_blocks.musician_id
      AND m.user_id = (select auth.uid())
  )
);
