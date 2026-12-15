-- Starting options. Admins edit these under Event Settings.
INSERT INTO "ShirtSize" ("id", "label", "sort") VALUES
  ('size_xs', 'XS', 0), ('size_s', 'S', 1), ('size_m', 'M', 2), ('size_l', 'L', 3), ('size_xl', 'XL', 4), ('size_2xl', '2XL', 5), ('size_3xl', '3XL', 6)
ON CONFLICT DO NOTHING;
INSERT INTO "ShirtColour" ("id", "name", "hex", "tone", "sort") VALUES
  ('colour_navy', 'Navy', '#1b2a4a', 'DARK', 0), ('colour_black', 'Black', '#17181c', 'DARK', 1),
  ('colour_white', 'White', '#f7f8fa', 'LIGHT', 2), ('colour_sky', 'Sky Blue', '#b9dcf2', 'LIGHT', 3)
ON CONFLICT DO NOTHING;
