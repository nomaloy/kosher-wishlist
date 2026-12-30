-- NoshScore v11: email the admin when a restaurant owner sends the "For restaurant owners" form.
-- business_inquiries only saved to the database, so an owner's message (The Kosher Nosh, Dec 23, 2026)
-- sat in the Admin page with no email. Same pattern as photo_upload_notice: add a note to
-- contact_messages, whose trigger already emails hello@noshscore.com through notify-contact.
create or replace function public.business_inquiry_notice() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.contact_messages (topic, name, email, message, user_id)
  values ('listing', left(new.contact_name, 80), new.email,
          left('Restaurant owner message: ' || coalesce(new.restaurant_name, '(no restaurant name)')
            || coalesce(' (' || new.restaurant_id || ')', '') || ', ' || coalesce(new.interest, 'no topic') || E'.\n'
            || new.contact_name || coalesce(', ' || new.role, '') || ', ' || new.email || coalesce(', ' || new.phone, '') || E'\n'
            || coalesce(new.message, '(no message)') || E'\nReview it at https://noshscore.com/#/admin', 4000),
          null);
  return new;
end $$;
drop trigger if exists business_inquiry_notice on public.business_inquiries;
create trigger business_inquiry_notice after insert on public.business_inquiries
  for each row execute function public.business_inquiry_notice();
