-- The first default settings carried English labels ("Date Format"); the settings page is French.
-- Only labels still equal to the original English text are replaced.
UPDATE settings SET label = v.fr, description = v.dfr
FROM (VALUES
    ('app_name',        'Application Name',        'Nom de l''application',            'Nom affiché de l''application'),
    ('app_version',     'Application Version',     'Version de l''application',        'Version installée'),
    ('currency',        'Currency',                'Devise',                           'Devise par défaut'),
    ('decimal_places',  'Decimal Places',          'Décimales',                        'Précision des prix'),
    ('date_format',     'Date Format',             'Format de date',                   'ISO ou jj/MM/aaaa'),
    ('enable_audit',    'Enable Audit Log',        'Journal d''audit',                 'Tracer toutes les actions des utilisateurs'),
    ('enable_snapshots','Enable Price Snapshots',  'Figer les prix',                   'Conserver les prix d''origine pour l''historique'),
    ('maintenance_mode','Maintenance Mode',        'Mode maintenance',                 'Bloquer l''accès des utilisateurs pendant la maintenance'),
    ('max_upload_size', 'Max Upload Size (bytes)', 'Taille maximale d''un fichier (octets)', 'Taille maximale d''un fichier envoyé'),
    ('default_timezone','Default Timezone',        'Fuseau horaire',                   'Fuseau horaire du serveur')
) AS v(cle, en, fr, dfr)
WHERE settings.cle = v.cle AND settings.label = v.en;
