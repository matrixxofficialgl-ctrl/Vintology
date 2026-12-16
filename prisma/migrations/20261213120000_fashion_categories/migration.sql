-- AUD-03: expand the Fashion taxonomy (data only, additive).
-- Adds sub-categories under existing parents, looked up by slug. Existing rows are
-- never changed: a slug that already exists is skipped (ON CONFLICT DO NOTHING), and
-- if a parent is missing (fresh database before seeding) nothing is inserted for it —
-- the seed creates the same rows from src/domain/categories.ts.
INSERT INTO "categories" ("id", "parentId", "slug", "name", "depth", "sortOrder", "isActive")
SELECT 'cat' || substr(md5('vintology-category:' || v.slug), 1, 22), p."id", v.slug, v.name, p."depth" + 1, v.sort_order, true
FROM (VALUES
  ('clothing', 'shirts', 'Shirts', 2),
  ('clothing', 't-shirts', 'T-Shirts', 3),
  ('clothing', 'trousers', 'Trousers', 4),
  ('clothing', 'jeans', 'Jeans', 5),
  ('clothing', 'dresses', 'Dresses', 6),
  ('clothing', 'jackets', 'Jackets', 7),
  ('clothing', 'outerwear', 'Outerwear', 8),
  ('shoes', 'sneakers', 'Sneakers', 0),
  ('shoes', 'formal-shoes', 'Formal Shoes', 1),
  ('shoes', 'boots', 'Boots', 2),
  ('shoes', 'loafers', 'Loafers', 3),
  ('shoes', 'sandals', 'Sandals', 4),
  ('bags', 'handbags', 'Handbags', 0),
  ('bags', 'backpacks', 'Backpacks', 1),
  ('bags', 'shoulder-bags', 'Shoulder Bags', 2),
  ('bags', 'travel-bags', 'Travel Bags', 3),
  ('accessories', 'belts', 'Belts', 2),
  ('accessories', 'cufflinks', 'Cufflinks', 3),
  ('accessories', 'ties', 'Ties', 4),
  ('accessories', 'scarves', 'Scarves', 5)
) AS v(parent_slug, slug, name, sort_order)
JOIN "categories" p ON p."slug" = v.parent_slug AND p."depth" < 2
ON CONFLICT ("slug") DO NOTHING;
