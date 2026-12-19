-- Maintenance by machine hours: running-hours counter + hour-based service plan per machine.
ALTER TABLE machines ADD COLUMN IF NOT EXISTS compteur_heures NUMERIC(12,1) NOT NULL DEFAULT 0;
ALTER TABLE machines ADD COLUMN IF NOT EXISTS intervalle_heures NUMERIC(10,1);          -- service every N hours (NULL/0 = no hour plan)
ALTER TABLE machines ADD COLUMN IF NOT EXISTS dernier_entretien_heures NUMERIC(12,1) NOT NULL DEFAULT 0;  -- counter value at the last service
