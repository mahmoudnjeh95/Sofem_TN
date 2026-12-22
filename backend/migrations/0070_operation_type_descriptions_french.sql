-- The operation types shipped with English descriptions. Only untouched ones are translated.
-- rollback: UPDATE operation_types SET description = <English text of 0001_baseline.sql> WHERE nom IN (...); descriptions only, no structure change.
UPDATE operation_types t SET description = v.fr
FROM (VALUES
  ('Usinage', 'Machining operations (turning, milling, drilling)', 'Usinage (tournage, fraisage, perçage)'),
  ('Assemblage', 'Assembly of components together', 'Assemblage des composants'),
  ('Soudage', 'Welding operations', 'Opérations de soudage'),
  ('Peinture', 'Painting and coating', 'Peinture et revêtement'),
  ('Contrôle', 'Quality inspection and testing', 'Contrôle qualité et essais'),
  ('Emballage', 'Packaging operations', 'Opérations d''emballage'),
  ('Transport', 'Internal transport/logistics', 'Transport et manutention internes'),
  ('Maintenance', 'Machine maintenance and setup', 'Entretien et réglage des machines'),
  ('Programmation', 'CNC/Software programming (AutoCAD, CAM)', 'Programmation CNC et logiciels (AutoCAD, FAO)'),
  ('Découpe', 'Cutting operations', 'Opérations de découpe'),
  ('Calibrage', 'Calibration and measurement', 'Calibrage et mesure'),
  ('Gravure', 'Engraving/marking operations', 'Gravure et marquage')
) AS v(nom, en, fr)
WHERE t.nom = v.nom AND t.description = v.en;
