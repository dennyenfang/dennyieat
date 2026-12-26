UPDATE restaurants SET data=json_set(data,'$.source','友善推薦'),version=version+1 WHERE json_extract(data,'$.source')='推薦餐廳';
