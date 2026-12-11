-- La función "usuarios" (clave de servicio) necesita leer y escribir miembros
-- para comprobar que quien llama es administrador y para dar acceso.
grant select, insert, update on public.miembros to service_role;
