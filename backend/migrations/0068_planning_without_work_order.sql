-- rollback: none needed (dropping NOT NULL only allows more rows; the previous release reads them fine)
-- A planning slot is not always a work order: maintenance, deliveries, purchases and quality slots have none,
-- and the screen and the API both leave it optional. The baseline column refused every such slot.
ALTER TABLE planning_production ALTER COLUMN of_id DROP NOT NULL;
