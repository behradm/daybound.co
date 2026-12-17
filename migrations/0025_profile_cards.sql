-- Personal booking pages. Existing accounts keep their round photo and need no bio.
ALTER TABLE users ADD COLUMN profile_description TEXT
  CHECK (profile_description IS NULL OR length(profile_description) <= 400);
ALTER TABLE users ADD COLUMN profile_card TEXT NOT NULL DEFAULT 'studio'
  CHECK (profile_card IN ('studio','folio','editorial','portrait','minimal'));
ALTER TABLE users ADD COLUMN avatar_shape TEXT NOT NULL DEFAULT 'circle'
  CHECK (avatar_shape IN ('circle','rounded','square','arch','portrait'));
