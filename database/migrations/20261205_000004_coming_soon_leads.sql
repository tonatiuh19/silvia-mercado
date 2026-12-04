-- "Próximamente" waitlist: leads captured on the teaser page while COMING_SOON=true.
ALTER TABLE leads MODIFY COLUMN source ENUM('free_chapter','newsletter','checkout','contact','coming_soon') NOT NULL;
