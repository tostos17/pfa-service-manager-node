-- Reset the sequence for categories in case of manual insert out-of-sync
SELECT setval(pg_get_serial_sequence('categories', 'id'), COALESCE(max(id), 1)) FROM categories;

-- 1. Ensure default categories from the old enum exist in the categories table
INSERT INTO categories (name, description)
VALUES ('U10', 'Under 10 Category'),
       ('U13', 'Under 13 Category'),
       ('U15', 'Under 15 Category')
ON CONFLICT (name) DO NOTHING;

-- 2. Add category_id column to player_profiles
ALTER TABLE player_profiles ADD COLUMN category_id BIGINT;

-- 3. Migrate existing category text data to category_id
UPDATE player_profiles pp
SET category_id = c.id
FROM categories c
WHERE UPPER(TRIM(pp.category)) = UPPER(TRIM(c.name));

-- 4. Add the foreign key constraint referencing the categories table
ALTER TABLE player_profiles
ADD CONSTRAINT fk_player_profiles_category FOREIGN KEY (category_id)
REFERENCES categories(id) ON DELETE SET NULL;

-- 5. Drop the old category string column
ALTER TABLE player_profiles DROP COLUMN category;
