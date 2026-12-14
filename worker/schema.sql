-- One row per finished game. Nothing about who played it.
CREATE TABLE IF NOT EXISTS games (
  id     TEXT PRIMARY KEY,           -- random, so a resent game is not counted twice
  at     INTEGER NOT NULL,           -- when it was reported, in milliseconds
  mode   TEXT NOT NULL,              -- ai, two or online
  level  TEXT NOT NULL,              -- computer strength, '' without a computer
  first  TEXT NOT NULL,
  winner TEXT NOT NULL,
  moves  INTEGER NOT NULL
);

-- Running totals, so that showing the table does not read every game.
CREATE TABLE IF NOT EXISTS totals (
  mode   TEXT NOT NULL,
  level  TEXT NOT NULL,
  winner TEXT NOT NULL,
  games  INTEGER NOT NULL,
  PRIMARY KEY (mode, level, winner)
);

CREATE TRIGGER IF NOT EXISTS count_game AFTER INSERT ON games
BEGIN
  INSERT INTO totals VALUES (NEW.mode, NEW.level, NEW.winner, 1)
  ON CONFLICT (mode, level, winner) DO UPDATE SET games = games + 1;
END;
