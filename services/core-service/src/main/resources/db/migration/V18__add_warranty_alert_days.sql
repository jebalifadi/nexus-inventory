ALTER TABLE business_settings ADD COLUMN warranty_alert_days INTEGER NOT NULL DEFAULT 14 CHECK (warranty_alert_days >= 1);
