-- Payroll: IRPP and CSS computed from the annual scale (family situation of the employee),
-- employer taxes on salaries (work accident, TFP, FOPROLOS) kept per slip for the monthly return.
ALTER TABLE employes ADD COLUMN IF NOT EXISTS chef_famille BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE employes ADD COLUMN IF NOT EXISTS nb_enfants INTEGER NOT NULL DEFAULT 0;
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS css NUMERIC(15,3) NOT NULL DEFAULT 0;
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS irpp_manuel BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS accident_travail NUMERIC(15,3) NOT NULL DEFAULT 0;
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS tfp NUMERIC(15,3) NOT NULL DEFAULT 0;
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS foprolos NUMERIC(15,3) NOT NULL DEFAULT 0;
