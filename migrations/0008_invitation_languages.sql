-- Existing queued mail keeps its English ticket and browser-selected landing page.
ALTER TABLE invitations ADD COLUMN language TEXT CHECK(language IN ('en','es'));
ALTER TABLE text_template ADD COLUMN body_es TEXT NOT NULL
  DEFAULT '¡Todos a bordo! Ven a celebrar los dos años de EO en Balboa Park. No se necesitan ni se esperan regalos. Consulta los detalles y confirma tu asistencia con tu correo electrónico:'
  CHECK(length(body_es) BETWEEN 1 AND 500);
