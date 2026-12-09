-- New products typed on a quote or a sales order (a name that is not in the catalogue yet).
--
-- devis_lignes / commande_client_lignes.nouveau_produit: the user typed the name in the article
-- picker and chose "create". Such a line becomes a catalogue product automatically once the
-- customer's agreement exists (quote converted into an order, or an order entered directly).
-- A line with only a typed description (transport, service…) keeps FALSE and stays plain text.
--
-- produits.a_completer: a product created automatically from such a line, with only a name, a unit
-- and a price. It is listed as "to complete" (menu badge, product list) until a manager saves its
-- sheet (family, stock article, VAT, bill of materials…).
ALTER TABLE produits ADD COLUMN IF NOT EXISTS a_completer BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE devis_lignes ADD COLUMN IF NOT EXISTS nouveau_produit BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE commande_client_lignes ADD COLUMN IF NOT EXISTS nouveau_produit BOOLEAN NOT NULL DEFAULT FALSE;
