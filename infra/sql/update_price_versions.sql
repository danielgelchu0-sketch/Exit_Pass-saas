-- Idempotent price version alignment for Exit_Pass (ETB minor units)
-- Flagship departments (10+ exams / 1000+ questions): 249 ETB
-- Standard departments (4-9 exams): 199 ETB
-- Compact departments (1-3 exams): 129 ETB
-- Group / Class-Rep Batch Bundle (5+ seats): 169 ETB/student

UPDATE price_versions SET amount_minor = 24900 WHERE tier = 'FLAGSHIP';
UPDATE price_versions SET amount_minor = 19900 WHERE tier = 'STANDARD';
UPDATE price_versions SET amount_minor = 12900 WHERE tier = 'COMPACT';
UPDATE price_versions SET amount_minor = 16900 WHERE tier = 'GROUP_BATCH';
