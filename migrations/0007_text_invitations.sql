-- Personal texts never enter the scheduled email queue.
CREATE TABLE text_invitations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  sent_at INTEGER
);

CREATE TABLE text_template (
  id INTEGER PRIMARY KEY CHECK(id=1),
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 500)
);
INSERT INTO text_template VALUES(1,'All aboard! Join us for EO''s 2nd birthday at Balboa Park. No gifts needed or expected. Details and RSVP with your email:');
