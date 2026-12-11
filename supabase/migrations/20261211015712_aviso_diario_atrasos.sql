-- Revisa todos los días a las 9:00 a. m. (hora de Lima = 14:00 UTC) si hay encargos o compras atrasadas.
create extension if not exists pg_cron;
select cron.schedule('emtri-revisar-atrasos', '0 14 * * *', $$select private.revisar_atrasos();$$);
