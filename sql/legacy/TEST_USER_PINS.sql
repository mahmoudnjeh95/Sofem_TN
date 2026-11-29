-- SOFEM Test User PIN Setup
-- Generated with bcrypt (12 rounds) for secure authentication
-- These PINs are for TESTING ONLY and should never be used in production
--
-- PIN Reference Table:
-- ═══════════════════════════════════════════════════════════
-- Username       PIN         Role/Description
-- admin          1111        Administrator
-- manager        2222        Manager
-- supervisor     3333        Supervisor
-- operator1      4444        Operator 1
-- operator2      5555        Operator 2
-- operator3      6666        Operator 3
-- operator4      7777        Operator 4
-- quality        8888        Quality Control
-- purchase       9999        Purchase Manager
-- test_user      1234        Generic Test User
-- ═══════════════════════════════════════════════════════════


-- ═══════════════════════════════════════════════════════════
-- UPDATE COMMANDS (for existing users)
-- ═══════════════════════════════════════════════════════════

UPDATE users SET pin_hash = '$2b$12$RyBST/YxQPRck6nEFis53O7TMZ.xKh5MXG1mN5O3mwZihMlgt/VHu' WHERE username = 'admin';
UPDATE users SET pin_hash = '$2b$12$6ihd2Uj1CTLlKDrExkyCM.qzxsY45qoQm.CmeuWYDNLWGuAG1PfQi' WHERE username = 'manager';
UPDATE users SET pin_hash = '$2b$12$kLz1NwCT.La7Dyyv3Fw10OTJUqVjbBY0p2dGoxfT5gADLiEY.K09q' WHERE username = 'supervisor';
UPDATE users SET pin_hash = '$2b$12$5oLpMEFym2SjqgrVGM/BK.DXKAsPpWiXzzILlOIJSJkaZeguBV88e' WHERE username = 'operator1';
UPDATE users SET pin_hash = '$2b$12$zC1vCdQvaPgK4zCzBx/Kuuq/EnDkrz0iTRqqYAnyNx6PFlYXe5mAe' WHERE username = 'operator2';
UPDATE users SET pin_hash = '$2b$12$cNmX1Md14yC4HNE9Gndjwu8SViewscx4ikIOQ/Ruz.YmvsU/c70s.' WHERE username = 'operator3';
UPDATE users SET pin_hash = '$2b$12$Yr5iBMYqQR9kDvqAOrCOu.cMhzGqjRXV.6IIYSlu2HTtqaXwWhIZ.' WHERE username = 'operator4';
UPDATE users SET pin_hash = '$2b$12$0jI4GpoaseYZHCwfyuWFrus59uaTfqmOKH2wom32h3WRQ1nh4lHw2' WHERE username = 'quality';
UPDATE users SET pin_hash = '$2b$12$U5je3kgLzIHXn3YLBhei/O/XGCXk0NaXumhFksJUsRrrRD7d5/lg6' WHERE username = 'purchase';
UPDATE users SET pin_hash = '$2b$12$RoMgEe1G4VRfgMNO9RXNQOzwUTWAJEI76oOOrQdGl3cioojdVzUAS' WHERE username = 'test_user';


-- ═══════════════════════════════════════════════════════════
-- INSERT COMMANDS (for creating new test users if they don't exist)
-- ═══════════════════════════════════════════════════════════

-- Note: Uncomment and modify as needed with additional fields like email, role, etc.

-- INSERT INTO users (username, pin_hash, role) VALUES ('admin', '$2b$12$RyBST/YxQPRck6nEFis53O7TMZ.xKh5MXG1mN5O3mwZihMlgt/VHu', 'admin');
-- INSERT INTO users (username, pin_hash, role) VALUES ('manager', '$2b$12$6ihd2Uj1CTLlKDrExkyCM.qzxsY45qoQm.CmeuWYDNLWGuAG1PfQi', 'manager');
-- INSERT INTO users (username, pin_hash, role) VALUES ('supervisor', '$2b$12$kLz1NwCT.La7Dyyv3Fw10OTJUqVjbBY0p2dGoxfT5gADLiEY.K09q', 'supervisor');
-- INSERT INTO users (username, pin_hash, role) VALUES ('operator1', '$2b$12$5oLpMEFym2SjqgrVGM/BK.DXKAsPpWiXzzILlOIJSJkaZeguBV88e', 'operator');
-- INSERT INTO users (username, pin_hash, role) VALUES ('operator2', '$2b$12$zC1vCdQvaPgK4zCzBx/Kuuq/EnDkrz0iTRqqYAnyNx6PFlYXe5mAe', 'operator');
-- INSERT INTO users (username, pin_hash, role) VALUES ('operator3', '$2b$12$cNmX1Md14yC4HNE9Gndjwu8SViewscx4ikIOQ/Ruz.YmvsU/c70s.', 'operator');
-- INSERT INTO users (username, pin_hash, role) VALUES ('operator4', '$2b$12$Yr5iBMYqQR9kDvqAOrCOu.cMhzGqjRXV.6IIYSlu2HTtqaXwWhIZ.', 'operator');
-- INSERT INTO users (username, pin_hash, role) VALUES ('quality', '$2b$12$0jI4GpoaseYZHCwfyuWFrus59uaTfqmOKH2wom32h3WRQ1nh4lHw2', 'quality');
-- INSERT INTO users (username, pin_hash, role) VALUES ('purchase', '$2b$12$U5je3kgLzIHXn3YLBhei/O/XGCXk0NaXumhFksJUsRrrRD7d5/lg6', 'purchase');
-- INSERT INTO users (username, pin_hash, role) VALUES ('test_user', '$2b$12$RoMgEe1G4VRfgMNO9RXNQOzwUTWAJEI76oOOrQdGl3cioojdVzUAS', 'user');
