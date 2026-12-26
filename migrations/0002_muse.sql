CREATE TABLE muse_requests (
 nonce TEXT PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL,
 resource TEXT, expires INTEGER NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX muse_expiry ON muse_requests(expires);
ALTER TABLE notifications ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE notifications ADD COLUMN lease INTEGER NOT NULL DEFAULT 0;
ALTER TABLE notifications ADD COLUMN last_attempt TEXT;
