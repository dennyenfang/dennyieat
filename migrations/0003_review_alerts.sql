CREATE TABLE review_alerts (
  id INTEGER PRIMARY KEY CHECK(id=1),
  digest TEXT NOT NULL,
  created TEXT DEFAULT CURRENT_TIMESTAMP
);
UPDATE restaurants SET data=json_set(data,'$.source','推薦餐廳'),version=version+1 WHERE json_extract(data,'$.source')='友善推薦';
