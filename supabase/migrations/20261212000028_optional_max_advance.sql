-- La antelación máxima de reserva pasa a ser opcional: vacío = sin límite.
-- (En create_booking, «now() + interval null» da null y la comprobación no salta.)
alter table public.booking_settings alter column max_advance_days drop not null;
