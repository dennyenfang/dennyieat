CREATE TABLE restaurants(id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(json_valid(data)), active INTEGER DEFAULT 1, version INTEGER DEFAULT 1);
CREATE TABLE submissions(id TEXT PRIMARY KEY, data TEXT NOT NULL, status TEXT DEFAULT '待審', created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE audit_log(id INTEGER PRIMARY KEY, restaurant TEXT, previous TEXT, changed TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TRIGGER history BEFORE UPDATE ON restaurants BEGIN INSERT INTO audit_log(restaurant,previous) VALUES(old.id,old.data); END;
CREATE TABLE sessions(token TEXT PRIMARY KEY, role TEXT, generation TEXT);
CREATE TABLE attempts(ip TEXT PRIMARY KEY, count INTEGER, expires INTEGER);
CREATE TABLE sources(restaurant TEXT,url TEXT,checked TEXT);
CREATE TABLE notifications(id TEXT PRIMARY KEY, sent INTEGER DEFAULT 0);
CREATE TRIGGER queue AFTER INSERT ON submissions BEGIN INSERT INTO notifications(id) VALUES(new.id); END;
