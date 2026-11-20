-- Fold contacts into the roster: each player carries their parent/guardian and email addresses.
-- emails: comma-separated, lowercase. (The standalone contacts table from 0003 is no longer used.)
ALTER TABLE players ADD COLUMN parent TEXT NOT NULL DEFAULT '';
ALTER TABLE players ADD COLUMN emails TEXT NOT NULL DEFAULT '';
