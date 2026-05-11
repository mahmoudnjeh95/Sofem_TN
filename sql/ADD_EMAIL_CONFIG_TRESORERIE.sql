-- Add email configuration columns to tresorerie_config table
ALTER TABLE tresorerie_config 
ADD COLUMN email_principal VARCHAR(255) DEFAULT NULL,
ADD COLUMN notification_emails JSON DEFAULT '[]';

-- Update existing config with default values
UPDATE tresorerie_config 
SET email_principal = 'admin@sofem.com', 
    notification_emails = '["finance@sofem.com"]'
WHERE id = 1;
