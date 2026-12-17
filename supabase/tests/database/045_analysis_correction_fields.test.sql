-- Cada análisis conserva la mano y la perspectiva con las que se evaluó.
begin;
select plan(2);
select has_column('public', 'vision_analyses', 'laterality', 'el análisis guarda la mano dominante con la que se evaluó');
select has_column('public', 'vision_analyses', 'perspective_deg', 'el análisis guarda la perspectiva con la que se evaluó');
select * from finish();
rollback;
