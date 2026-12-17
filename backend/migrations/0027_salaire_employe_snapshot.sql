-- A validated payslip keeps the employee's identity as it was (name, job, CIN, CNSS number):
-- the PDF of a validated or paid slip never changes when the employee record is edited later.
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS emp_nom VARCHAR(250);
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS emp_matricule VARCHAR(30);
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS emp_poste VARCHAR(120);
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS emp_cin VARCHAR(20);
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS emp_cnss VARCHAR(30);
ALTER TABLE salaires ADD COLUMN IF NOT EXISTS emp_date_embauche DATE;
