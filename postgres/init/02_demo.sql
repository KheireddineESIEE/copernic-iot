INSERT INTO building (code, name) VALUES ('COP', 'Copernic');

INSERT INTO floor (building_id, code, level_number, label) VALUES
  (1, '0B', 0, 'Rez-de-chaussée'),
  (1, '1B', 1, '1er étage'),
  (1, '2B', 2, '2e étage');

INSERT INTO room (floor_id, room_code, name) VALUES
  (1, '0B240', 'Salle informatique'),
  (1, '0B010', 'Hall d''entrée'),
  (2, '1B110', 'Salle de cours'),
  (2, '1B150', 'Salle serveur'),
  (3, '2B210', 'Salle de TP'),
  (3, '2B230', 'Salle de réunion');

INSERT INTO sensor_type (code, label, unit) VALUES
  ('TEMP',     'Température',   'degC'),
  ('HUM',      'Humidité',      '%'),
  ('PRESENCE', 'Présence',      NULL),
  ('SMOKE',    'Fumée',         NULL),
  ('CO2',      'CO2',           'ppm'),
  ('ENV',      'Multi-mesures', NULL);

INSERT INTO company (name, contact_email) VALUES
  ('Entreprise A (fictive)', 'contact@entreprise-a.example'),
  ('Entreprise B (fictive)', 'contact@entreprise-b.example');

INSERT INTO sensor (external_id, name, type_id, room_id, company_id, installed_at) VALUES
  ('COP-TEMP-001', 'Température 0B240 (simulé)',   1, 1, 1, '2026-11-01'),
  ('COP-HUM-001',  'Humidité 1B110 (simulé)',      2, 3, 1, '2026-11-01'),
  ('COP-PRES-001', 'Présence hall (simulé)',       3, 2, 2, '2026-11-01'),
  ('COP-SMK-001',  'Fumée salle serveur (simulé)', 4, 4, 2, '2026-11-01'),
  ('COP-ENV-001',  'Multi-mesures 2B210 (simulé)', 6, 5, 1, '2026-11-01');

INSERT INTO sensor_threshold (sensor_id, metric, min_value, max_value) VALUES
  (1, 'temperature', 16, 28),
  (5, 'co2', NULL, 1000);
