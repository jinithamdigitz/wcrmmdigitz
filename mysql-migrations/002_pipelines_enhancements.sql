USE wcrm;

-- ============================================================
-- Pipeline enhancements
-- ============================================================

ALTER TABLE deals
    ADD COLUMN assigned_to CHAR(36) NULL AFTER conversation_id;

ALTER TABLE deals
    ADD CONSTRAINT fk_deals_assigned_to
    FOREIGN KEY (assigned_to)
    REFERENCES profiles(id)
    ON DELETE SET NULL;

CREATE INDEX idx_deals_assigned_to
    ON deals(assigned_to);

-- Normalize existing status
UPDATE deals
SET status = 'open'
WHERE status = 'active' OR status IS NULL;

-- Change default status
ALTER TABLE deals
    ALTER COLUMN status SET DEFAULT 'open';

-- MySQL 8.4 CHECK constraint
ALTER TABLE deals
    ADD CONSTRAINT deals_status_check
    CHECK (status IN ('open', 'won', 'lost'));