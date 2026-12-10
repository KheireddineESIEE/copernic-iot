INSERT INTO building (code, name) VALUES ('COP', 'Copernic'), ('PER', 'Perrault'), ('LAV', 'Lavoisier');
INSERT INTO floor (building_id, code, level_number, label) VALUES
  (1, '0B', 0, 'Rez-de-chaussée'), (1, '1B', 1, '1er étage'), (1, '2B', 2, '2e étage');
INSERT INTO room (floor_id, room_code, name) VALUES
  (1, 'HALL', 'Hall d''entrée'), (1, 'AMPHI', 'Amphithéâtre'), (1, '0B240', 'Salle informatique'),
  (2, '1B110', NULL),
  (3, '2B210', NULL);
INSERT INTO sensor_type (code, label, unit) VALUES
  ('TEMP','Température','degC'),('HUM','Humidité','%'),('PRESENCE','Présence',NULL),
  ('SMOKE','Fumée',NULL),('CO2','CO2','ppm'),('ENV','Multi-mesures',NULL);
INSERT INTO company (name, contact_email) VALUES
  ('Entreprise A (fictive)', 'contact@entreprise-a.example'),
  ('Entreprise B (fictive)', 'contact@entreprise-b.example');
INSERT INTO sensor (external_id, name, type_id, room_id, company_id, installed_at)
SELECT s.external_id, s.name, t.id, r.id, c.id, DATE '2026-11-01'
FROM (VALUES
  (1, 'COP-TEMP-001', 'Température 0B240 (simulé)',        'TEMP',     '0B240', 'Entreprise A (fictive)'),
  (2, 'COP-HUM-001',  'Humidité 1B110 (simulé)',           'HUM',      '1B110', 'Entreprise A (fictive)'),
  (3, 'COP-PRES-001', 'Présence hall (simulé)',            'PRESENCE', 'HALL',  'Entreprise B (fictive)'),
  (4, 'COP-SMK-001',  'Fumée salle informatique (simulé)', 'SMOKE',    '0B240', 'Entreprise B (fictive)'),
  (5, 'COP-ENV-001',  'Multi-mesures 2B210 (simulé)',      'ENV',      '2B210', 'Entreprise A (fictive)')
) AS s(ordre, external_id, name, type_code, room_code, company)
JOIN sensor_type t ON t.code = s.type_code
JOIN room r ON r.room_code = s.room_code
JOIN company c ON c.name = s.company
ORDER BY s.ordre;
INSERT INTO sensor_threshold (sensor_id, metric, min_value, max_value)
SELECT id, 'temperature', 16, 28 FROM sensor WHERE external_id = 'COP-TEMP-001'
UNION ALL
SELECT id, 'co2', NULL, 1000 FROM sensor WHERE external_id = 'COP-ENV-001';
